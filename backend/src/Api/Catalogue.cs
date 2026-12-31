using Microsoft.AspNetCore.DataProtection;
using NoteSense.Infrastructure;

namespace NoteSense.Api;

public record Position(string Id, long EditedAt)
{
    public static Position From(Obj row) => new(row["id"].Key(), row["editedAt"]!.GetValue<long>());
}

public sealed class Catalogue(IDataProtectionProvider keys, TimeProvider clock)
{
    public const int Batch = 20;
    public const string Allowed = "EXISTS(SELECT 1 FROM grants g WHERE g.analysis=p.analysis AND g.group_id=ANY($1))";
    public const string Visible = "(l.audience='shared' OR l.author=$2) AND NOT l.removed";
    public const string FieldsSql = """
        p.id,p.analysis,p.title,p.latest,greatest(p.edited_at,m.edited_at) AS "editedAt",
        p.version||coalesce(m.version,'') AS version
        """;
    public const string Personal = "LEFT JOIN personal m ON m.page=p.id AND m.author=$2";
    public const string Recent = $"""
        SELECT * FROM (
          (SELECT {FieldsSql} FROM pages p {Personal}
           WHERE p.edited_at<=$3 AND (p.edited_at<$3 OR p.id>$4) AND (m.edited_at IS NULL OR p.edited_at>=m.edited_at)
             AND {Allowed} ORDER BY p.edited_at DESC,p.id LIMIT $5)
          UNION ALL
          (SELECT {FieldsSql} FROM personal m JOIN pages p ON p.id=m.page
           WHERE m.author=$2 AND m.edited_at<=$3 AND (m.edited_at<$3 OR m.page>$4)
             AND m.edited_at>p.edited_at AND {Allowed} ORDER BY m.edited_at DESC,m.page LIMIT $5)
        ) authorised ORDER BY "editedAt" DESC,id LIMIT $5
        """;

    private static async Task<string> Latest(Db db, Viewer v) => await db.Value<string>("""
        SELECT e.stamp FROM events e WHERE (e.viewer='' OR e.viewer=$2)
            AND EXISTS(SELECT 1 FROM grants g WHERE g.analysis=e.analysis AND g.group_id=ANY($1))
            ORDER BY e.sequence DESC LIMIT 1
        """, v.Groups, v.Author.Id) ?? "";

    private async Task<IDataProtector> Scope(Db db, Viewer v, string operation, bool changes = false)
    {
        string grants = await db.Value<string>("""
            SELECT encode(sha256(convert_to(coalesce(string_agg(id,',' ORDER BY id),''),'UTF8')),'hex')
            FROM analyses a WHERE EXISTS (SELECT 1 FROM grants g WHERE g.analysis=a.id AND g.group_id=ANY($1))
            """, (object)v.Groups);
        var binding = JsonSerializer.Serialize(new[] { v.Session.Epoch, v.Session.Context, v.Author.Id, operation,
            grants, changes ? "" : await Latest(db, v) });
        return keys.CreateProtector("cursor:v2", Hash(binding));
    }

    private string Sign(IDataProtector key, Obj data)
    {
        data["expires"] = clock.GetUtcNow().ToUnixTimeMilliseconds() + 300_000;
        return key.Protect(data.ToJsonString());
    }
    private Obj Open(IDataProtector key, string value)
    {
        Require(value.Length is > 0 and <= 2048, "cursor");
        try
        {
            var data = Parse(key.Unprotect(value)).AsObject();
            Require(data["expires"]!.GetValue<long>() > clock.GetUtcNow().ToUnixTimeMilliseconds(), "cursor");
            return data;
        }
        catch (Exception e) when (e is System.Security.Cryptography.CryptographicException or FormatException) { throw new ProtocolException("cursor"); }
    }

    public async Task<Obj> Window(Db db, Viewer viewer, string purpose, string? after, Func<Position, Task<List<Obj>>> select)
    {
        IDataProtector? key = null;
        var position = new Position("", SafeInteger);
        if (after != null)
        {
            key = await Scope(db, viewer, purpose);
            position = Position.From(Open(key, after));
        }
        var rows = await select(position);
        string? next = null;
        if (rows.Count > Batch)
        {
            key ??= await Scope(db, viewer, purpose);
            var last = Position.From(rows[Batch - 1]);
            next = Sign(key, new Obj { ["id"] = last.Id, ["editedAt"] = last.EditedAt });
        }
        return new Obj { ["rows"] = rows.Take(Batch).Collect(r => r), ["after"] = next };
    }

    public Task<Obj> List(Db db, Viewer v, string? after) =>
        db.Atomic(() => Window(db, v, "list", after, p => db.Rows(Recent, v.Groups, v.Author.Id, p.EditedAt, p.Id, Batch + 1)), read: true);

    public Task<Obj> Changes(Db db, Viewer v, string? since) => db.Atomic(async () =>
    {
        var key = await Scope(db, v, "changes", true);
        string? prior = since == null ? null : Open(key, since)["stamp"].Str();
        long at = 0;
        if (!string.IsNullOrEmpty(prior))
        {
            at = await db.Value<long>("SELECT sequence FROM events WHERE stamp=$1", prior);
            Require(at > 0, "cursor");
        }
        List<Obj> events = since == null ? [] : await db.Rows($"""
            SELECT e.stamp,e.page FROM events e JOIN pages p ON p.id=e.page
            WHERE e.sequence>$3 AND (e.viewer='' OR e.viewer=$2) AND {Allowed} ORDER BY e.sequence LIMIT 101
            """, v.Groups, v.Author.Id, at);
        var ids = events.Take(100).Select(row => row["page"].Str()).Distinct().ToArray();
        string stamp = events.Count > 0 ? events[Math.Min(100, events.Count) - 1]["stamp"].Str() : prior ?? await Latest(db, v);
        var updates = ids.Length == 0 ? new Arr() : (await db.Rows($"""
            SELECT {FieldsSql} FROM pages p {Personal} WHERE {Allowed} AND p.id=ANY($3)
            ORDER BY array_position($3,p.id)
            """, v.Groups, v.Author.Id, ids)).Collect(row => row);
        return new Obj
        {
            ["rows"] = updates,
            ["more"] = events.Count > 100,
            ["since"] = prior == stamp ? since : Sign(key, new Obj { ["stamp"] = stamp })
        };
    }, read: true);

    public static void Map(WebApplication app)
    {
        app.MapGet(Prefix + "/pages", (HttpContext h, Membership membership, Catalogue catalogue, string? after) =>
            membership.Run(h, false, async (v, db) => Results.Json(await catalogue.List(db, v, after))));
        app.MapGet(Prefix + "/changes", (HttpContext h, Membership membership, Catalogue catalogue, string? since) =>
            membership.Run(h, false, async (v, db) => Results.Json(await catalogue.Changes(db, v, since))));
    }
}
