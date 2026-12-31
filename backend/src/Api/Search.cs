using System.Diagnostics;
using System.Text;
using NoteSense.Domain;
using NoteSense.Infrastructure;

namespace NoteSense.Api;

// Registered only by the benchmark host. An incomplete candidate set cannot
// be used. PostgreSQL always checks text, visibility, order and pagination.
public interface ICandidates
{
    Task<string[]?> Find(string query, State state, CancellationToken token);
}

public sealed class Search(Catalogue catalogue, IEnumerable<ICandidates> candidates)
{
    private readonly ICandidates? engine = candidates.SingleOrDefault();
    private const string Eligible = $"""
        (f.layer IS NULL OR (SELECT {Catalogue.Visible} FROM layers l
            WHERE l.page=f.page COLLATE "default" AND l.id=f.layer))
        """;
    private const string Priority = "CASE f.field WHEN 'title' THEN 0 WHEN 'note' THEN 1 ELSE 2 END,f.source,f.part";
    private const string Columns = "f.field,f.source,f.display,f.normal";
    // OFFSET 0 keeps the matching fragments on the driving side of the join.
    // Apply authorisation before selecting a single best fragment per page.
    private static string Matching(string predicate) => $"""
        SELECT * FROM (
          SELECT DISTINCT ON (p.id) {Catalogue.FieldsSql},{Columns}
          FROM fragments f JOIN LATERAL
            (SELECT * FROM pages WHERE id=f.page OFFSET 0) p ON true {Catalogue.Personal}
          WHERE {predicate} AND {Eligible} AND {Catalogue.Allowed}
            AND (greatest(p.edited_at,m.edited_at)<$3 OR (greatest(p.edited_at,m.edited_at)=$3 AND p.id>$4))
          ORDER BY p.id,{Priority}
        ) AS matches ORDER BY "editedAt" DESC,id LIMIT {Catalogue.Batch + 1}
        """;
    public static readonly string Indexed = Matching("f.normal LIKE $5 ESCAPE '!'");
    private static readonly string Secondary = Matching("f.page=ANY($6::text[]) AND strpos(f.normal,$5)>0");
    public const string Scan = $"""
        SELECT h.*,best.* FROM ({Catalogue.Recent}) AS h
        LEFT JOIN LATERAL (
            SELECT {Columns} FROM fragments f WHERE f.page=h.id AND {Eligible} AND strpos(f.normal,$6)>0
            ORDER BY {Priority} LIMIT 1
        ) AS best ON true ORDER BY h."editedAt" DESC,h.id
        """;

    public static string Pattern(string text) => "%" + text.Replace("!", "!!").Replace("%", "!%").Replace("_", "!_") + "%";
    private static bool Indexable(string query)
    {
        int run = 0;
        foreach (var rune in query.EnumerateRunes())
        {
            if (!Rune.IsLetterOrDigit(rune)) run = 0;
            else if (++run == 3) return true;
        }
        return false;
    }

    private static Obj Hit(Obj row, string query)
    {
        row["excerpt"] = UnicodeText.Excerpt(row["display"].Str(), row["normal"].Str(), query);
        if (row["field"].Str() == "report") row["revision"] = row["source"].Str();
        row.Remove("source");
        row.Remove("normal");
        row.Remove("display");
        return row;
    }

    private sealed class Timings
    {
        public double Directory, Queue, Database, Secondary;
        public bool Used, Fallback;
        public string Header(long start)
        {
            static string Time(string name, double milliseconds) => FormattableString.Invariant($"{name};dur={milliseconds:F3}");
            List<string> fields = [Time("directory", Directory), Time("queue", Queue), Time("database", Database)];
            if (Used || Fallback) fields.Add(Time(Used ? "secondary" : "fallback", Secondary));
            fields.Add(Time("service", Stopwatch.GetElapsedTime(start).TotalMilliseconds));
            return string.Join(", ", fields);
        }
    }

    private async Task<List<Obj>> Find(Db db, Viewer v, string query, Position key, Timings timing)
    {
        void Check()
        {
            db.Token.ThrowIfCancellationRequested();
            Require(v.Until > Now(), "sign_in");
        }
        bool indexed = Indexable(query);
        int count = indexed ? 96 : 512;
        var position = key;
        List<Obj> hits = [];
        do
        {
            Check();
            var rows = await db.Rows(Scan, v.Groups, v.Author.Id, position.EditedAt, position.Id, count, query);
            Check();
            foreach (var row in rows)
            {
                if (row["field"] != null) hits.Add(Hit(row, query));
                if (hits.Count > Catalogue.Batch) return hits;
            }
            if (rows.Count < count) return hits;
            position = Position.From(rows[^1]);
        } while (!indexed);

        string[]? ids = null;
        if (engine != null)
        {
            var state = await Schema.Read(db);
            long start = Stopwatch.GetTimestamp();
            try { ids = await engine.Find(query, state, db.Token); }
            catch (Exception) when (!db.Token.IsCancellationRequested) { ids = null; }
            timing.Secondary = Stopwatch.GetElapsedTime(start).TotalMilliseconds;
            timing.Used = ids != null;
            timing.Fallback = ids == null;
            Check();
        }
        var found = ids == null
            ? await db.Rows(Indexed, v.Groups, v.Author.Id, key.EditedAt, key.Id, Pattern(query))
            : await db.Rows(Secondary, v.Groups, v.Author.Id, key.EditedAt, key.Id, query, ids);
        Check();
        return found.Select(row => Hit(row, query)).ToList();
    }

    private async Task<IResult> Run(HttpContext h, Membership membership)
    {
        long start = Stopwatch.GetTimestamp();
        var timing = new Timings();
        var response = await membership.Post(h, false, 1 << 20, async (v, db, input) =>
        {
            var body = input.Fields("query", "after");
            var text = body["query"].Str();
            Require(text.Length <= 4096);
            var query = UnicodeText.Fold(UnicodeText.Trim(text));
            string? after = null;
            if (body.ContainsKey("after"))
            {
                Require(body["after"]?.GetValueKind() == JsonValueKind.String, "cursor");
                after = body["after"].Str();
                Require(after.Length is > 0 and <= 2048, "cursor");
            }
            timing.Directory = v.DirectoryMs;
            timing.Queue = db.QueueMilliseconds;
            long sql = Stopwatch.GetTimestamp();
            var result = query.Length == 0 ? await catalogue.List(db, v, after)
                : await db.Atomic(() => catalogue.Window(db, v, "search/" + query, after, p => Find(db, v, query, p, timing)), read: true);
            timing.Database = Stopwatch.GetElapsedTime(sql).TotalMilliseconds - timing.Secondary;
            return Results.Json(result);
        });
        h.RequestAborted.ThrowIfCancellationRequested();
        h.Response.Headers["Server-Timing"] = timing.Header(start);
        return response;
    }

    public static void Map(WebApplication app) =>
        app.MapPost(Prefix + "/search", (HttpContext h, Membership m, Search search) => search.Run(h, m));
}
