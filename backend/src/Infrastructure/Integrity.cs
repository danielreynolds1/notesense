using NoteSense.Domain;

namespace NoteSense.Infrastructure;

// Recovery checks run on an isolated database. Validate bytes for every
// resource. Decode identical passive reports once per distinct manifest.
public static class Integrity
{
    private static async Task None(Db db, string violations)
    {
        // Healthy repositories exhaust the scan. Planning EXISTS for the first
        // failure can produce a quadratic nested loop across pages and reports.
        Require(await db.Value<bool>("SELECT count(*)=0 FROM (" + violations + ") violations"), "unavailable");
    }

    private static async Task Reports(Db db)
    {
        await None(db, """
            SELECT 1 FROM pages p JOIN reports r ON r.page=p.id
            GROUP BY p.id HAVING min(ordinal)<>1 OR max(ordinal)<>count(*) OR
                max(ordinal) FILTER (WHERE r.id=p.latest) IS DISTINCT FROM max(ordinal)
                OR NOT bool_and(r.id<>p.latest OR r.title=p.title)
            """);
        await None(db, """
            SELECT 1 FROM reports r WHERE encode(sha256(source),'hex')<>digest
              OR octet_length(source) NOT BETWEEN 1 AND 16777216
              OR descriptor->>'id' IS DISTINCT FROM id
              OR descriptor->'ordinal' IS DISTINCT FROM to_jsonb(ordinal)
              OR descriptor->'layout'->>'id' IS DISTINCT FROM 'layout'
              OR jsonb_typeof(descriptor->'images') IS DISTINCT FROM 'array'
              OR (descriptor - ARRAY['id','ordinal','layout','images'])<>'{}'::jsonb
            """);
        await None(db, """
            SELECT 1 FROM resources WHERE encode(sha256(bytes),'hex')<>digest
            """);
        await None(db, """
            WITH required AS (
              SELECT r.page,r.id AS revision,d->>'id' AS id,d->>'digest' AS digest,d->'bytes' AS size
              FROM reports r CROSS JOIN LATERAL jsonb_array_elements(
                  (r.descriptor->'images') || jsonb_build_array(r.descriptor->'layout')) d
            )
            SELECT 1 FROM required d FULL JOIN resources b USING(page,revision,id)
            WHERE b.page IS NULL OR d.page IS NULL OR d.digest IS DISTINCT FROM b.digest
               OR d.size IS DISTINCT FROM to_jsonb(octet_length(b.bytes))
            """);
        await db.Execute("""
            DECLARE layouts NO SCROLL CURSOR FOR
            WITH templates AS (
                SELECT page,id,sha256(convert_to(jsonb_build_array(digest,format,converter,warnings,
                    descriptor-'ordinal'-'id',regions,blocks)::text,'UTF8')) AS identity
                FROM reports
            )
            SELECT DISTINCT ON (identity) page,id FROM templates ORDER BY identity,page,id
            """);
        while (true)
        {
            var keys = await db.Rows("FETCH 128 FROM layouts");
            if (keys.Count == 0) break;
            foreach (var key in keys) await Layout(db, key["page"].Key(), key["id"].Key());
        }
    }

    private static async Task Layout(Db db, string page, string revision)
    {
        var report = await db.One("""
            SELECT descriptor,regions,blocks,converter,digest,warnings FROM reports WHERE page=$1 AND id=$2
            """, page, revision);
        Require(report != null, "unavailable");
        var descriptor = report["descriptor"]!;
        descriptor["layout"].Fields("id bytes digest");
        async Task<byte[]> Bytes(string id) => await db.Value<byte[]>(
            "SELECT bytes FROM resources WHERE page=$1 AND revision=$2 AND id=$3", page, revision, id);
        var bytes = await Bytes("layout");
        Require(bytes.Length <= Converted.MaxOutput, "unavailable");
        var layout = JsonSerializer.Deserialize<Layout>(bytes, Converted.Strict)!;
        Require(Node.DeepEquals(report["regions"], JsonSerializer.SerializeToNode(layout.Regions, Json)), "unavailable");
        var assets = new List<Asset>();
        foreach (var item in descriptor["images"].ArrayOf())
        {
            var image = item.Fields("id width height bytes digest");
            string id = image["id"].Key();
            assets.Add(new(id, image["width"].ReadInteger(1), image["height"].ReadInteger(1), await Bytes(id)));
        }
        var result = new Converted(report["converter"].Str(), report["digest"].Str(), layout, assets,
            report["blocks"].ArrayOf().Select(value => value.Str()).ToList(),
            report["warnings"].ArrayOf().Select(value => value.Str()).ToList());
        result.Validate(report["digest"].Str());
    }

    private static async Task Notes(Db db)
    {
        await None(db, """
            SELECT 1 FROM items GROUP BY page,layer HAVING min(position)<>0 OR max(position)+1<>count(*)
            """);
        await None(db, """
            SELECT 1 FROM layers WHERE left(id,length(author)+1)<>author||'_' OR label='' OR version=''
            """);
        foreach (var row in await db.Rows("SELECT DISTINCT name,folded FROM layers"))
        {
            string name = row["name"].Label();
            Require(UnicodeText.LayerKey(name) == row["folded"].Str() && row["folded"].Str() != "background", "unavailable");
        }
        await db.Execute("""
            DECLARE annotations NO SCROLL CURSOR FOR
            SELECT i.layer,i.id,i.data,r.regions FROM items i
            LEFT JOIN reports r ON i.page=r.page AND r.id=i.data->'binding'->>'reference'
            """);
        while (true)
        {
            var rows = await db.Rows("FETCH 256 FROM annotations");
            if (rows.Count == 0) break;
            foreach (var row in rows)
            {
                var item = Annotation.ParseItem(row["data"], row["layer"].Key());
                Require(row["id"].Key() == item.Id, "unavailable");
                if (item.Reference == null) continue;
                var region = row["regions"].ArrayOf().SingleOrDefault(r => r!["key"].Str() == item.Key);
                Require(region != null, "unavailable");
                item.CheckPlacement(region["bounds"]!.Deserialize<Bounds>(Converted.Strict)!);
            }
        }
    }

    public static Task<bool> Verify(Db db) => db.Atomic(async () =>
    {
        await None(db, """
            SELECT 1 FROM audit WHERE outcome<>'accepted' OR operation NOT IN ('publish','correct','grants')
             OR accepted NOT BETWEEN 1 AND 9007199254740991
             OR (operation='grants') IS DISTINCT FROM (page IS NULL AND revision IS NULL)
             OR (operation<>'grants' AND (page IS NULL OR revision IS NULL))
            """);
        await None(db, """
            SELECT 1 FROM history h LEFT JOIN receipts r USING(position)
            GROUP BY h.position HAVING count(*)<>1 OR count(r.mutation)<>1
            """);
        await None(db, """
            SELECT 1 FROM receipts WHERE request !~ '^[0-9a-f]{64}$' OR status NOT IN (200,201)
              OR (kind='engineer' AND (result->>'mutation' IS DISTINCT FROM mutation
                 OR jsonb_typeof(result->'versions') IS DISTINCT FROM 'array'))
              OR (kind='application' AND (result->>'analysis' IS NULL
                 OR (result->>'revision' IS NULL AND result->>'grantVersion' IS NULL)))
            """);
        await None(db, """
            SELECT 1 FROM pages p WHERE NOT EXISTS
              (SELECT FROM events WHERE page=p.id AND viewer='' AND stamp=p.version)
            UNION ALL SELECT 1 FROM personal m WHERE NOT EXISTS
              (SELECT FROM events WHERE page=m.page AND viewer=m.author AND stamp=m.version)
            """);
        foreach (var row in await db.Rows("SELECT DISTINCT group_id FROM grants")) ObjectId(row["group_id"].Str());
        await Reports(db);
        await Notes(db);
        return true;
    }, read: true);
}
