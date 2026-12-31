using NoteSense.Infrastructure;

namespace NoteSense.Api;

public sealed partial class Management(Authority authority, RepositoryService repository)
{
    public const string Root = Prefix + "/management/analyses/{analysis}";
    public const string Page = Root + "/pages/{page}";

    private async Task<IResult> Read(HttpContext h, string? role, Func<Db, Task<IResult>> query)
    {
        var caller = await authority.Authenticate(h.Request, role, h.RequestAborted);
        await using var db = await repository.Read.Open(h.RequestAborted);
        var result = await db.Atomic(() => query(db), read: true);
        caller.Demand(role);
        Require(repository.Ready, "unavailable");
        return result;
    }

    private static string ETag(string value) => "\"" + Id(value) + "\"";

    public static void Map(WebApplication app)
    {
        MapWrites(app);
        app.MapGet(Root + "/context", (HttpContext h, string analysis, Management service, RepositoryService repo) =>
            service.Read(h, null, async db =>
            {
                var version = await db.Value<string>("SELECT grant_version FROM analyses WHERE id=$1", Id(analysis));
                return Results.Json(new { analysis, epoch = repo.Identity.Epoch, grantVersion = version ?? "absent" });
            }));
        app.MapGet(Root + "/grants", (HttpContext h, string analysis, Management service) =>
            service.Read(h, Machine.Grants, async db =>
            {
                var version = await db.Value<string>("SELECT grant_version FROM analyses WHERE id=$1", Id(analysis));
                Require(version != null, "missing");
                var groups = await db.Value<string[]>("SELECT ARRAY(SELECT group_id FROM grants WHERE analysis=$1 ORDER BY group_id)", analysis);
                h.Response.Headers.ETag = ETag(version);
                return Results.Json(new { analysis, groups, grantVersion = version });
            }));
        app.MapGet(Page + "/report", (HttpContext h, string analysis, string page, Management service) =>
            service.Read(h, Machine.Publish, async db =>
            {
                var row = await db.One("""
                    SELECT p.analysis,p.id AS page,p.title,p.latest AS revision,r.ordinal,r.format,r.digest,r.converter,r.warnings
                    FROM pages p JOIN reports r ON r.page=p.id AND r.id=p.latest WHERE p.analysis=$1 AND p.id=$2
                    """, Id(analysis), Id(page));
                Require(row != null, "missing");
                h.Response.Headers.ETag = ETag(row["revision"].Str());
                return Results.Json(row);
            }));
        app.MapGet(Page + "/revisions", (HttpContext h, string analysis, string page, Management service, int? before) =>
            service.Read(h, Machine.Publish, async db =>
            {
                Require(before is null or > 0);
                Require(await db.Value<bool>("SELECT EXISTS(SELECT 1 FROM pages WHERE analysis=$1 AND id=$2)", Id(analysis), Id(page)), "missing");
                var rows = await db.Rows("""
                    SELECT id AS revision,ordinal,title,format,digest,converter,warnings FROM reports
                    WHERE page=$1 AND ordinal<$2 ORDER BY ordinal DESC LIMIT 51
                    """, page, before ?? int.MaxValue);
                return Results.Json(new { analysis, page, rows = rows.Take(50), before = rows.Count > 50 ? rows[49]["ordinal"] : null });
            }));
        app.MapGet(Root + "/audit", (HttpContext h, string analysis, Management service, long? before) =>
            service.Read(h, null, async db =>
            {
                Require(before is null or > 0);
                Require(await db.Value<bool>("SELECT EXISTS(SELECT 1 FROM analyses WHERE id=$1)", Id(analysis)), "missing");
                var rows = await db.Rows("""
                    SELECT id,actor,operation,analysis,page,accepted,outcome,revision FROM audit
                    WHERE analysis=$1 AND id<$2 ORDER BY id DESC LIMIT 51
                    """, analysis, before ?? SafeInteger);
                return Results.Json(new { analysis, rows = rows.Take(50), before = rows.Count > 50 ? rows[49]["id"] : null });
            }));
    }
}
