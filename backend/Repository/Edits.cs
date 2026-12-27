namespace NoteSense;

public sealed record LayerEdit(string Kind, string Layer, string? Base = null, string? Name = null, string? Audience = null)
{
    public string[] Remove { get; init; } = [];
    public (int At, Annotation Item)[] Put { get; init; } = [];

    public static LayerEdit Read(Node? raw)
    {
        var edit = raw.Fields("kind id", "base name audience put remove");
        var kind = edit["kind"].Str();
        var layer = edit["id"].Key();
        if (kind == "create")
        {
            edit.Fields("kind id name audience");
            string audience = edit["audience"].Str();
            Require(audience is "shared" or "private");
            return new(kind, layer, Name: edit["name"].Label(), Audience: audience);
        }
        var version = edit["base"].Key();
        if (kind is "remove" or "restore")
        {
            edit.Fields("kind id base");
            return new(kind, layer, version);
        }
        if (kind == "rename")
        {
            edit.Fields("kind id base name");
            return new(kind, layer, version, edit["name"].Label());
        }
        Require(kind == "items");
        edit.Fields("kind id base put remove");
        var removed = edit["remove"].ArrayOf().Select(id => id.Key()).ToArray();
        var put = edit["put"].ArrayOf().Select(raw =>
        {
            var pair = raw.ArrayOf(2, 2);
            return (At: pair[0].Integer(), Item: Annotation.ParseItem(pair[1], layer));
        }).ToArray();
        int count = removed.Length + put.Length;
        Require(count > 0 && removed.Concat(put.Select(p => p.Item.Id)).Distinct().Count() == count);
        return new(kind, layer, version) { Remove = removed, Put = put };
    }
}

public sealed record Edits(string Epoch, string Key, LayerEdit[] Layers)
{
    public static Edits Read(Node body)
    {
        var commit = body.Fields("format epoch mutation edits");
        Require(commit["format"].Number() == 2, "unsupported");
        var layers = commit["edits"].ArrayOf(1, 256).Select(LayerEdit.Read).ToArray();
        Require(layers.Select(e => e.Layer).Distinct().Count() == layers.Length);
        return new(commit["epoch"].Key(), commit["mutation"].Key(), layers);
    }

    private static async Task<int> Items(Db db, string page, LayerEdit edit)
    {
        var layer = edit.Layer;
        string[] touched = [.. edit.Remove, .. edit.Put.Select(p => p.Item.Id)];
        var prior = (await db.Rows("""
            SELECT id,position,data FROM items WHERE page=$1 AND layer=$2 AND id=ANY($3)
            """, page, layer, touched)).ToDictionary(r => r["id"].Key());
        int length = await db.Value<int>("SELECT coalesce(max(position)+1,0) FROM items WHERE page=$1 AND layer=$2", page, layer);
        int size = checked(length + edit.Put.Length - prior.Count), retained = length;
        var occupied = new HashSet<int>();
        var removed = new List<string>();
        var indexed = new List<Node>();
        foreach (string id in edit.Remove)
        {
            Require(prior.TryGetValue(id, out var old), "missing");
            if (old["data"]!["kind"].Str() == "text") removed.Add(id);
            retained = Math.Min(retained, old["position"].Integer());
        }
        var reports = new Dictionary<string, Dictionary<string, Bounds>>();
        foreach (var (at, item) in edit.Put)
        {
            Require(at < size && occupied.Add(at));
            var old = prior.GetValueOrDefault(item.Id);
            Require(old == null || old["data"]!["kind"].Str() == item.Kind);
            retained = Math.Min(retained, Math.Min(at, old?["position"].Integer() ?? length));
            if (item.Reference is { } revision)
            {
                if (!reports.TryGetValue(revision, out var anchors))
                {
                    string regions = await db.Value<string>("SELECT regions::text FROM reports WHERE page=$1 AND id=$2", page, revision);
                    Require(regions != null, "missing");
                    anchors = JsonSerializer.Deserialize<Region[]>(regions, Json)!.ToDictionary(r => r.Key, r => r.Bounds);
                    reports.Add(revision, anchors);
                }
                Require(anchors.TryGetValue(item.Key!, out var region));
                item.CheckPlacement(region);
            }
            if (item.Kind == "text" && !Node.DeepEquals(old?["data"]?["doc"], item.Data["doc"]))
            {
                if (old != null) removed.Add(item.Id);
                indexed.Add(item.Data);
            }
        }

        // Preserve the order of omitted items. Appending to a large layer
        // never reads their data or rewrites their positions.
        if (retained < length)
        {
            int next = retained;
            var moves = new List<object>();
            foreach (var row in await db.Rows("""
                SELECT id,position FROM items WHERE page=$1 AND layer=$2 AND position>=$3 ORDER BY position
                """, page, layer, retained))
            {
                var id = row["id"].Key();
                if (prior.ContainsKey(id)) continue;
                while (occupied.Contains(next)) next++;
                if (next != row["position"].Integer()) moves.Add(new { id, position = next });
                next++;
            }
            if (moves.Count > 0)
                await db.Execute("""
                    UPDATE items i SET position=m.position FROM jsonb_to_recordset($3::jsonb) AS m(id text,position int)
                    WHERE i.page=$1 AND i.layer=$2 AND i.id=m.id
                    """, page, layer, JsonSerializer.Serialize(moves));
        }
        if (edit.Remove.Length != 0)
            await db.Execute("DELETE FROM items WHERE page=$1 AND layer=$2 AND id=ANY($3)", page, layer, edit.Remove);
        if (edit.Put.Length != 0)
        {
            var values = edit.Put.Select(p => new { page, layer, id = p.Item.Id, version = Id(), position = p.At, data = p.Item.Data });
            await db.Execute("""
                INSERT INTO items SELECT * FROM jsonb_populate_recordset(null::items,$1::jsonb)
                ON CONFLICT(page,layer,id) DO UPDATE SET version=excluded.version,position=excluded.position,data=excluded.data
                """, JsonSerializer.Serialize(values, Json));
        }
        await Projection.Edit(db, page, layer, removed, indexed);
        return retained;
    }
    private static async Task<(string Version, bool Shared)> Apply(Db db, string page, string author, string label, LayerEdit edit, long now)
    {
        var layer = edit.Layer;
        var row = await db.One("""
            SELECT name,version,removed,audience FROM layers WHERE page=$1 AND id=$2 AND author=$3 FOR UPDATE
            """, page, layer, author);
        var version = Id();
        async Task<string> CheckName(string name)
        {
            var folded = UnicodeText.LayerKey(name);
            Require(folded.Length > 0 && folded != "background" && UnicodeText.Trim(name) == name);
            Require(!await db.Value<bool>("""
                SELECT EXISTS(SELECT FROM layers WHERE page=$1 AND author=$2 AND id<>$3 AND folded=$4 AND NOT removed)
                """, page, author, layer, folded));
            return folded;
        }

        if (edit.Kind == "create")
        {
            Require(layer.StartsWith(author + "_", StringComparison.Ordinal));
            var suffix = layer[(author.Length + 1)..];
            Require(suffix.Length is > 0 and <= 96 && suffix.All(c => char.IsAsciiLetterOrDigit(c) || c == '-'));
            Require(row == null, "stale");
            await db.Execute("""
                INSERT INTO layers(page,id,author,label,audience,name,folded,version,created)
                VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)
                """, page, layer, author, label, edit.Audience, edit.Name, await CheckName(edit.Name!), version, now);
            return (version, edit.Audience == "shared");
        }
        Require(row != null, "missing");
        Require(row["version"].Str() == edit.Base && row["removed"]!.GetValue<bool>() == (edit.Kind == "restore"), "stale");
        int retained = 0;
        switch (edit.Kind)
        {
            case "items":
                retained = await Items(db, page, edit);
                break;
            case "rename":
                await db.Execute("UPDATE layers SET name=$1,folded=$2 WHERE page=$3 AND id=$4",
                    edit.Name, await CheckName(edit.Name!), page, layer);
                break;
            case "restore" or "remove":
                if (edit.Kind == "restore") await CheckName(row["name"].Str());
                await Projection.Layer(db, page, layer, edit.Kind == "remove");
                break;
        }
        await db.Execute("""
            UPDATE layers SET previous=version,retained=$1,removed=$2,version=$3 WHERE page=$4 AND id=$5
            """, retained, edit.Kind == "remove", version, page, layer);
        return (version, row["audience"].Str() == "shared");
    }

    public async Task<Outcome> Save(Db db, string page, string author, string label)
    {
        await db.Execute("INSERT INTO people VALUES($1) ON CONFLICT DO NOTHING", author);
        var now = Now();
        var viewers = new HashSet<string>();
        var versions = new Arr();
        foreach (var edit in Layers)
        {
            var (version, shared) = await Apply(db, page, author, label, edit, now);
            viewers.Add(shared ? "" : author);
            versions.Add(new Arr(edit.Layer, version));
        }
        foreach (var viewer in viewers) await ChangeLog.Touch(db, page, viewer, now);
        return new(new Obj { ["mutation"] = Key, ["versions"] = versions });
    }
}
