using NoteSense.Domain;
using NoteSense.Infrastructure;

namespace NoteSense.Api;

public static class Pages
{
    public const string Route = Prefix + "/pages/{page}";

    public static async Task<Node> Body(HttpRequest request, int limit = 1 << 20)
    {
        Require(request.HasJsonContentType() && !request.Headers.ContainsKey("Content-Encoding"));
        return Parse(await Bounded.Read(request.Body, limit, request.HttpContext.RequestAborted));
    }

    private static async Task<Obj> Head(Db db, Viewer v, string page)
    {
        var row = await db.One($"""
            SELECT {Catalogue.FieldsSql} FROM pages p {Catalogue.Personal} WHERE p.id=$3 AND {Catalogue.Allowed}
            """, v.Groups, v.Author.Id, Id(page));
        return row ?? throw new ProtocolException("missing");
    }

    private static async Task<List<Obj>> Layers(Db db, Viewer v, string page, Obj? previous = null, string? layer = null)
    {
        // A matching version retains all references. For one incremental
        // change the editor only needs the suffix after the unchanged prefix.
        var layers = await db.Rows($"""
            SELECT l.id, l.name, l.audience, l.version,
                jsonb_build_object('id',l.author,'name',l.label) AS author,
                CASE WHEN k.version=l.version THEN '"all"'::jsonb
                     WHEN k.version=l.previous AND l.retained>0 THEN to_jsonb(l.retained) END AS retain,
                CASE WHEN k.version=l.version THEN '[]'::jsonb ELSE (
                    SELECT coalesce(jsonb_agg(jsonb_build_array(i.id,i.version) ORDER BY i.position),'[]'::jsonb)
                    FROM items i WHERE i.page=l.page AND i.layer=l.id
                    AND i.position >= CASE WHEN k.version=l.previous THEN l.retained ELSE 0 END
                ) END AS items
            FROM layers l CROSS JOIN LATERAL (SELECT $3::jsonb->>l.id AS version) k
            WHERE l.page=$1 AND {Catalogue.Visible} AND ($4::text IS NULL OR l.id=$4)
            ORDER BY l.created,l.id
            """, page, v.Author.Id, previous ?? new Obj(), layer);
        foreach (var row in layers) if (row["retain"] == null) row.Remove("retain");
        return layers;
    }

    private static async Task<IResult> View(Db db, Viewer v, string page, string? known, Obj? previous = null)
    {
        var result = await Head(db, v, page);
        if (known == result["version"].Str()) return Results.Json(new { unchanged = true });
        result["revisions"] = (await db.Rows("SELECT descriptor FROM reports WHERE page=$1 ORDER BY ordinal", page))
            .Collect(r => r["descriptor"]!.DeepClone());
        result["layers"] = (await Layers(db, v, page, previous)).Collect(l => l);
        return Results.Json(result);
    }

    private static IEnumerable<(string, string)> Pairs(Node? values, int min = 0, int max = int.MaxValue)
    {
        foreach (var entry in values.ArrayOf(min, max))
        {
            var pair = entry.ArrayOf(2, 2);
            yield return (pair[0].Key(), pair[1].Key());
        }
    }

    private static async Task<IResult> Items(Db db, Viewer v, string page, Node request)
    {
        var body = request.Fields("items version");
        var keys = Pairs(body["items"], 1, 4096).ToArray();
        Require(body["version"].Key() == (await Head(db, v, page))["version"].Str(), "stale");
        var rows = await db.Rows($"""
            SELECT i.layer, i.data
            FROM unnest($3::text[],$4::text[]) WITH ORDINALITY AS x(layer,item,n)
            JOIN items i ON i.page=$1 AND i.layer=x.layer AND i.id=x.item
            JOIN layers l ON l.page=i.page AND l.id=i.layer
            WHERE {Catalogue.Visible} ORDER BY x.n
            """, page, v.Author.Id, keys.Select(k => k.Item1).ToArray(), keys.Select(k => k.Item2).ToArray());
        Require(rows.Count == keys.Length, "missing");
        return Results.Json(rows.Select(r => new[] { r["layer"], r["data"] }));
    }

    private static async Task<IResult> Resource(HttpContext h, Db db, Viewer v, string page, string revision, string asset)
    {
        await v.Permit(db, Id(page));
        var bytes = await db.Value<byte[]>("""
            SELECT CASE WHEN encode(sha256(bytes),'hex')=digest THEN bytes ELSE ''::bytea END
            FROM resources WHERE page=$1 AND revision=$2 AND id=$3
            """, page, Id(revision), Id(asset));
        Require(bytes != null, "missing");
        Require(bytes.Length > 0, "unavailable");
        h.Response.Headers.ContentDisposition = "attachment";
        return Results.Bytes(bytes, "application/octet-stream");
    }

    private static Task<IResult> Read(HttpContext h, Membership service, Func<Viewer, Db, Task<IResult>> load) =>
        service.Run(h, false, (v, db) => db.Atomic(() => load(v, db), read: true));

    public static void Map(WebApplication app)
    {
        app.MapGet(Route, (HttpContext h, string page, string? known, Membership m) =>
            Read(h, m, (v, db) => View(db, v, page, known)));
        app.MapPost(Route + "/refresh", (HttpContext h, string page, Membership m) =>
            m.Post(h, false, 1 << 20, (v, db, request) => db.Atomic(async () =>
            {
                var body = request.Fields("version layers");
                var previous = new Obj();
                foreach (var (layer, version) in Pairs(body["layers"]))
                    Require(previous.TryAdd(layer, version));
                return await View(db, v, page, body["version"].Key(), previous);
            }, read: true)));
        app.MapGet(Route + "/layers/{layer}", (HttpContext h, string page, string layer, Membership m) =>
            Read(h, m, async (v, db) =>
            {
                await v.Permit(db, Id(page));
                var rows = await Layers(db, v, page, layer: Id(layer));
                return Results.Json(rows.SingleOrDefault() ?? throw new ProtocolException("missing"));
            }));
        app.MapGet(Route + "/revisions/{revision}", (HttpContext h, string page, string revision, Membership m) =>
            Read(h, m, async (v, db) =>
            {
                await v.Permit(db, Id(page));
                var row = await db.One("SELECT descriptor FROM reports WHERE page=$1 AND id=$2", page, Id(revision));
                return Results.Json(row?["descriptor"] ?? throw new ProtocolException("missing"));
            }));
        app.MapPost(Route + "/commits", (HttpContext h, string page, Membership m, RepositoryService service) =>
            m.Post(h, true, 16 << 20, async (v, db, body) =>
            {
                var edits = Edits.Read(body);
                string fingerprint = Mutation.FingerprintOf(new Obj { ["page"] = Id(page), ["body"] = body });
                var op = new Mutation("engineer", v.Author.Id, edits.Epoch, edits.Key, fingerprint);
                var outcome = await service.Operations.Commit(db, op, c => v.Permit(c, page),
                    c => EditStore.Save(c, edits, page, v.Author.Id, v.Author.Name));
                return Results.Json(outcome.Result);
            }));
        app.MapPost(Route + "/items", (HttpContext h, string page, Membership m) =>
            m.Post(h, false, 3 << 20, (v, db, body) => db.Atomic(() => Items(db, v, page, body), read: true)));
        app.MapGet(Route + "/revisions/{revision}/resources/{asset}",
            (HttpContext h, string page, string revision, string asset, Membership m) =>
                Read(h, m, (v, db) => Resource(h, db, v, page, revision, asset)));
    }
}
