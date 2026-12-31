using NoteSense.Domain;

namespace NoteSense.Infrastructure;

public static class ChangeLog
{
    public static async Task Touch(Db db, string page, string viewer, long now)
    {
        string stamp = Id();
        if (viewer.Length != 0)
            await db.Execute("""
                INSERT INTO personal VALUES($1,$2,$3,$4) ON CONFLICT(page,author)
                DO UPDATE SET edited_at=excluded.edited_at,version=excluded.version
                """, page, viewer, now, stamp);
        else
            await db.Execute("UPDATE pages SET edited_at=$2,version=$3 WHERE id=$1", page, now, stamp);
        Require(await db.Execute("""
            INSERT INTO events(analysis,page,viewer,stamp)
            SELECT analysis,id,$2,$3 FROM pages WHERE id=$1
            """, page, viewer, stamp) == 1, "missing");
    }
}

public record Submission(string Title, string Format, byte[] Source);

public static class Publication
{
    private static Task<int> Audit(Db db, string actor, string operation, string analysis, string? page = null, string? revision = null) =>
        db.Execute("""
            INSERT INTO audit(actor,operation,analysis,page,accepted,outcome,revision)
            VALUES($1,$2,$3,$4,$5,'accepted',$6)
            """, actor, operation, analysis, page, Now(), revision);

    public static async Task<Outcome> Grants(Db db, string actor, string analysis, string expected, string[] groups)
    {
        var current = await db.Value<string>("SELECT grant_version FROM analyses WHERE id=$1", analysis);
        Require(current != null, "missing");
        Require(current == expected, "stale", 412, "If-Match");
        string version = Id();
        await db.Execute("UPDATE analyses SET grant_version=$2 WHERE id=$1", analysis, version);
        await db.Execute("DELETE FROM grants WHERE analysis=$1", analysis);
        await db.Execute("INSERT INTO grants SELECT $1,unnest($2::text[])", analysis, groups);
        await Audit(db, actor, "grants", analysis);
        return new(new Obj { ["analysis"] = analysis, ["grantVersion"] = version });
    }

    public static async Task<Outcome> Publish(Db db, string actor, string analysis, string page, string? expected,
        string grants, Submission upload, Converted report)
    {
        var existing = await db.Value<string>("SELECT grant_version FROM analyses WHERE id=$1", analysis);
        Require((existing ?? "absent") == grants, "stale", 412, "Grant-Version");
        var previous = await db.One("""
            SELECT p.analysis,p.latest,r.ordinal FROM pages p JOIN reports r ON p.id=r.page AND p.latest=r.id WHERE p.id=$1
            """, page);
        if (expected == null)
            Require(previous == null, "stale", 412, "If-None-Match");
        else
        {
            Require(previous != null && previous["analysis"].Str() == analysis, "missing");
            Require(previous["latest"].Str() == expected, "stale", 412, "If-Match");
        }

        if (existing == null) await db.Execute("INSERT INTO analyses VALUES($1,$2)", analysis, Id());
        int ordinal = previous == null ? 1 : checked(previous["ordinal"].ReadInteger(1) + 1);
        string revision = Id();
        if (previous == null)
            await db.Execute("INSERT INTO pages VALUES($1,$2,$3,$4,0,'')", page, analysis, upload.Title, revision);
        else
            await db.Execute("UPDATE pages SET title=$2,latest=$3 WHERE id=$1", page, upload.Title, revision);

        var bytes = JsonSerializer.SerializeToUtf8Bytes(report.Layout, Json);
        var layout = new { id = "layout", bytes = bytes.Length, digest = Hash(bytes) };
        var images = report.Assets.Select(a => new { a.Id, a.Width, a.Height, bytes = a.Bytes.Length, digest = Hash(a.Bytes) }).ToArray();
        var descriptor = new { id = revision, ordinal, layout, images };
        await db.Execute("""
            INSERT INTO reports(page,id,ordinal,descriptor,blocks,regions,source,format,digest,converter,title,warnings)
            VALUES ($1,$2,$3,$4::jsonb,$5::jsonb,$6::jsonb,$7,$8,$9,$10,$11,$12::jsonb)
            """, page, revision, ordinal, JsonSerializer.Serialize(descriptor, Json),
            JsonSerializer.Serialize(report.Fragments, Json), JsonSerializer.Serialize(report.Layout.Regions, Json),
            upload.Source, upload.Format, report.Digest, report.Converter, upload.Title, JsonSerializer.Serialize(report.Warnings, Json));
        Task Save(string id, byte[] data, string digest) =>
            db.Execute("INSERT INTO resources VALUES($1,$2,$3,$4,$5)", page, revision, id, data, digest);
        await Save("layout", bytes, layout.digest);
        for (int i = 0; i < images.Length; i++) await Save(images[i].Id, report.Assets[i].Bytes, images[i].digest);
        await Projection.Publish(db, page, upload.Title, revision, report.Fragments);
        await ChangeLog.Touch(db, page, "", Now());
        await Audit(db, actor, previous == null ? "publish" : "correct", analysis, page, revision);
        return new(new Obj
        {
            ["analysis"] = analysis,
            ["page"] = page,
            ["revision"] = revision,
            ["ordinal"] = ordinal,
            ["warnings"] = JsonSerializer.SerializeToNode(report.Warnings, Json)
        }, previous == null ? 201 : 200);
    }
}
