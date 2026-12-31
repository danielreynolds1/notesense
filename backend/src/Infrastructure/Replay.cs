namespace NoteSense.Infrastructure;

// The table and column names in generated SQL come only from this versioned
// allow-list. Journal JSON is always data. Sequence values are explicit.
internal static class Replay
{
    private sealed record Relation(string Key, string Mutable = "", bool Deletable = false, string? Blob = null);
    private static readonly Dictionary<string, Relation> Relations = new(StringComparer.Ordinal)
    {
        ["analyses"] = new("id", "grant_version"),
        ["grants"] = new("analysis group_id", Deletable: true),
        ["people"] = new("id"),
        ["pages"] = new("id", "title latest edited_at version"),
        ["reports"] = new("page id", Blob: "source"),
        ["resources"] = new("page revision id", Blob: "bytes"),
        ["layers"] = new("page id", "name folded version previous retained removed"),
        ["items"] = new("page layer id", "position version data", Deletable: true),
        ["personal"] = new("page author", "edited_at version"),
        ["events"] = new("sequence"),
        ["receipts"] = new("kind actor epoch mutation"),
        ["audit"] = new("id")
    };

    private static (Relation Definition, string Table, string Operation, Obj Entry) Row(Node? raw)
    {
        var change = raw.Fields("table_name operation entry");
        var table = change["table_name"].Str();
        var op = change["operation"].Str();
        Require(Relations.TryGetValue(table, out var relation), "unavailable");
        Require(op == "INSERT" || op == "UPDATE" && relation.Mutable.Length > 0 || op == "DELETE" && relation.Deletable,
            "unavailable");
        var entry = change["entry"]!.AsObject();
        Require(relation.Key.Split(' ').All(key => entry[key] != null), "unavailable");
        if (relation.Blob != null) Require(!entry.ContainsKey(relation.Blob), "unavailable");
        return (relation, table, op, entry);
    }

    // Walk backwards from a pinned external digest before applying a suffix.
    // Keep only the suffix digests, never the full operation stream in RAM.
    public static async Task<Dictionary<long, string>> VerifyHistory(Db db, Journal journal, Checkpoint point, State local)
    {
        Require(local.Identity == point.Identity && local.Position <= point.Position, "unavailable");
        Require(await db.Value<bool>("""
            SELECT count(*)=$1 AND coalesce(max(position),0)=$1 FROM history
            """, local.Position), "unavailable");
        var later = new Dictionary<long, string>();
        string digest = point.Tip;
        var verified = new HashSet<string>();
        for (long at = point.Position; at > 0; at--)
        {
            string record = await journal.Entry(at, digest, db.Token);
            var previous = Parse(record)["previous"].Str();
            var body = journal.Decode(record, at, previous);
            int receipts = 0;
            foreach (var raw in body["changes"].ArrayOf())
            {
                var (definition, table, _, entry) = Row(raw);
                if (table == "receipts")
                {
                    Require(entry["position"]!.GetValue<long>() == at && entry["epoch"].Str() == body["epoch"].Str(), "unavailable");
                    receipts++;
                }
                // A valid digest chain alone says nothing about missing or
                // altered receipts, retained revisions or audit rows on disk.
                if (at <= local.Position && definition.Mutable.Length == 0 && !definition.Deletable)
                {
                    string canonical = definition.Blob == null ? "to_jsonb(t)" : $"to_jsonb(t)-'{definition.Blob}'";
                    var predicate = string.Join(" AND ", definition.Key.Split(' ').Select(k => $"t.{k}=r.{k}"));
                    Require(await db.Value<bool>($"""
                        SELECT EXISTS(SELECT FROM {table} t, jsonb_populate_record(NULL::{table},$1) r
                            WHERE {predicate} AND {canonical}=$1)
                        """, entry), "unavailable");
                }
                if (definition.Blob != null && verified.Add(entry["digest"].Str()))
                    await journal.Blob(entry["digest"].Str(), db.Token);
            }
            Require(receipts == 1, "unavailable");
            if (at > local.Position) later.Add(at, digest);
            else
            {
                if (at == local.Position) Require(digest == local.Tip, "unavailable");
                Require(await db.Value<bool>("""
                    SELECT h.previous=$2 AND h.digest=$3 AND (o.position IS NULL OR o.record=$4)
                    FROM history h LEFT JOIN outbox o USING(position) WHERE h.position=$1
                    """, at, previous, digest, record), "unavailable");
            }
            digest = previous;
        }
        Require(digest == "" && (local.Position > 0 || local.Tip == ""), "unavailable");
        return later;
    }

    private static async Task Apply(Db db, Node? raw, byte[]? blob)
    {
        var (definition, table, op, entry) = Row(raw);
        var from = $"jsonb_populate_record(NULL::{table},$1)";
        var on = string.Join(" AND ", definition.Key.Split(' ').Select(k => $"t.{k}=r.{k}"));
        int changed;
        if (op == "INSERT")
        {
            if (definition.Blob == null)
                changed = await db.Execute($"INSERT INTO {table} SELECT * FROM {from}", entry);
            else
            {
                Require(blob != null, "unavailable");
                changed = await db.Execute($"""
                    INSERT INTO {table} SELECT * FROM jsonb_populate_record(NULL::{table},
                        $1::jsonb || jsonb_build_object('{definition.Blob}',$2::bytea))
                    """, entry, blob);
            }
        }
        else if (op == "DELETE")
            changed = await db.Execute($"DELETE FROM {table} t USING {from} r WHERE {on} AND to_jsonb(t)=$1", entry);
        else
        {
            string updates = string.Join(",", definition.Mutable.Split(' ').Select(col => $"{col}=r.{col}"));
            changed = await db.Execute($"UPDATE {table} t SET {updates} FROM {from} r WHERE {on}", entry);
        }
        Require(changed == 1, "unavailable");
    }

    public static async Task Next(Db db, Journal journal, State before, string digest)
    {
        var position = before.Position + 1;
        string record = await journal.Entry(position, digest, db.Token);
        var body = journal.Decode(record, position, before.Tip);
        var changes = body["changes"].ArrayOf();
        var data = new Dictionary<string, byte[]>();
        foreach (var raw in changes)
        {
            var (definition, _, _, entry) = Row(raw);
            if (definition.Blob != null)
            {
                var key = entry["digest"].Str();
                if (!data.ContainsKey(key)) data.Add(key, await journal.Blob(key, db.Token));
            }
        }
        await db.Atomic(async () =>
        {
            Require(!before.Ready && await Schema.Read(db, locked: true) == before, "unavailable");
            foreach (var raw in changes)
            {
                var (definition, _, _, entry) = Row(raw);
                await Apply(db, raw, definition.Blob == null ? null : data[entry["digest"].Str()]);
            }
            await db.Execute("INSERT INTO history VALUES ($1,$2,$3)", position, before.Tip, digest);
            await db.Execute("UPDATE repository SET position=$1,tip=$2,confirmed=$1", position, digest);
            return true;
        });
    }

    // Seal the canonical rows independently of heap order, login state and
    // the derived search index. Large bytes are checked against their own
    // digests separately. A different live row set prevents cutover.
    public static async Task<string> Seal(Db db)
    {
        var seals = new List<string>();
        foreach (var (table, definition) in Relations)
        {
            var row = definition.Blob == null ? "to_jsonb(t)" :
                table == "resources" ? "jsonb_build_array(page,revision,id,digest)" :
                "jsonb_build_array(page,id,ordinal,descriptor,blocks,regions,format,digest,converter,title,warnings)";
            var order = string.Join(",", definition.Key.Split(' ').Select(k => $"t.{k}"));
            seals.Add(table + ":" + await db.Value<string>($"""
                SELECT encode(sha256(coalesce(string_agg(sha256(convert_to(({row})::text,'UTF8')),
                    ''::bytea ORDER BY {order}),''::bytea)),'hex') FROM {table} t
                """));
        }
        return Hash(string.Join("\n", seals));
    }
}
