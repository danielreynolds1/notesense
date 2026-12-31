using System.Text;

namespace NoteSense.Infrastructure;

public sealed record Checkpoint(Installation Identity, long Position, string Tip, string? Fence = null);
public sealed record Head(Checkpoint Point, string Tag);

public sealed class Journal(IJournalStore store, Installation identity)
{
    public const int MaxBytes = 128 * 1024 * 1024;
    public const string HeadName = "head.json";
    public static string PathFor(long position) => $"entries/{position:D16}.json";
    public static string BlobPath(string digest)
    {
        Require(digest.Length == 64 && digest.All(char.IsAsciiHexDigitLower), "unavailable");
        return "blobs/" + digest;
    }

    public async Task Initialize(Db db)
    {
        await store.CheckVersioning(db.Token);
        var state = await Schema.Read(db);
        Require(state.Identity == identity && state.Ready, "unavailable");
        if (await store.Read(HeadName, db.Token) == null)
        {
            Require(state.Position == 0 && state.Tip == "" && await store.Read(PathFor(1), db.Token) == null, "unavailable");
            await store.Write(HeadName, JsonSerializer.Serialize(new Checkpoint(identity, 0, ""), Json), null, db.Token);
        }
        await Drain(db);
    }

    public async Task<Head> Latest(CancellationToken token, bool allowFenced = false)
    {
        var head = await store.Read(HeadName, token);
        Require(head != null, "unavailable");
        var point = JsonSerializer.Deserialize<Checkpoint>(head.Value, Json);
        Require(point != null && point.Identity == identity && point.Position is >= 0 and <= SafeInteger
                && (point.Position == 0 ? point.Tip == "" : point.Tip.Length == 64), "unavailable");
        Require(allowFenced || point.Fence == null, "unavailable");
        return new(point, head.Tag);
    }

    public async Task<bool> Advance(Head before, Checkpoint next, CancellationToken token)
    {
        Require(before.Point.Fence == null && next.Fence == null && next.Identity == identity && next.Position == before.Point.Position + 1, "unavailable");
        return await store.Write(HeadName, JsonSerializer.Serialize(next, Json), before.Tag, token);
    }

    public async Task<byte[]> Blob(string digest, CancellationToken token)
    {
        var obj = await store.Read(BlobPath(digest), token);
        Require(obj != null, "unavailable");
        var bytes = Convert.FromBase64String(obj.Value);
        Require(Hash(bytes) == digest, "unavailable");
        return bytes;
    }

    public async Task<string> Entry(long position, string expected, CancellationToken token)
    {
        var obj = await store.Read(PathFor(position), token);
        Require(obj != null && Hash(obj.Value) == expected, "unavailable");
        return obj.Value;
    }

    public Obj Decode(string record, long position, string previous)
    {
        var value = Parse(record).Fields("tenant lineage epoch position previous changes");
        Require(value["tenant"].Str() == identity.Tenant && value["lineage"].Str() == identity.Lineage
                && value["position"]!.GetValue<long>() == position && value["previous"].Str() == previous, "unavailable");
        ObjectId(value["epoch"].Str());
        value["changes"].ArrayOf(1);
        return value;
    }

    private async Task SaveReferencedBytes(Db db, Obj record)
    {
        foreach (var item in record["changes"].ArrayOf())
        {
            var table = item!["table_name"].Str();
            if (table is not ("reports" or "resources")) continue;
            Require(item["operation"].Str() == "INSERT", "unavailable");
            var entry = item["entry"]!;
            string digest = entry["digest"].Str(), page = entry["page"].Str(), id = entry["id"].Str();
            var bytes = table == "reports"
                ? await db.Value<byte[]>("SELECT source FROM reports WHERE page=$1 AND id=$2", page, id)
                : await db.Value<byte[]>("SELECT bytes FROM resources WHERE page=$1 AND revision=$2 AND id=$3", page, entry["revision"].Str(), id);
            Require(bytes is { Length: > 0 and <= 96 * 1024 * 1024 } && Hash(bytes) == digest, "unavailable");
            await store.Write(BlobPath(digest), Convert.ToBase64String(bytes), null, db.Token);
            await Blob(digest, db.Token);
        }
    }

    // A promotion can replace a connection with an older timeline. Compare the
    // independently retained prefix, even when PostgreSQL has an unflushed tail.
    public async Task<Head> Verify(Db db, bool isolated = false)
    {
        for (var attempt = 0; attempt < 3; attempt++)
        {
            var head = await Latest(db.Token);
            var point = head.Point;
            var state = await Schema.Read(db);
            Require(state.Identity == identity && state.Ready != isolated && point.Position <= state.Position, "unavailable");
            if (point.Position < state.Confirmed) continue; // raced another drainer
            if (point.Position > 0)
            {
                Require(point.Tip == await db.Value<string>("SELECT digest FROM history WHERE position=$1", point.Position), "unavailable");
                await Entry(point.Position, point.Tip, db.Token);
            }
            if (point.Position == state.Position) Require(point.Tip == state.Tip, "unavailable");
            else if (await db.Value<long>("SELECT count(*) FROM outbox WHERE position>$1 AND position<=$2",
                point.Position, state.Position) != state.Position - point.Position) continue;
            return head;
        }
        throw new ProtocolException("unavailable");
    }

    public async Task<Checkpoint> Drain(Db db, long? through = null)
    {
        var goal = through ?? (await Schema.Read(db)).Position;
        while (true)
        {
            db.Token.ThrowIfCancellationRequested();
            var head = await Verify(db);
            var point = head.Point;
            if (point.Position >= goal)
            {
                // A crash after the remote CAS is recoverable from the durable
                // digest. Never discard the pending row before this point.
                await db.Atomic(async () =>
                {
                    await db.Execute("""
                        UPDATE repository SET confirmed=$1 WHERE confirmed<$1 AND epoch=$2 AND lineage=$3
                        """, point.Position, identity.Epoch, identity.Lineage);
                    await db.Execute("DELETE FROM outbox WHERE position<=$1 AND position<=(SELECT confirmed FROM repository)", point.Position);
                    return true;
                });
                return point;
            }
            var next = point.Position + 1;
            var pending = await db.One("""
                SELECT previous,digest,record FROM outbox JOIN history USING(position) WHERE position=$1
                """, next);
            if (pending == null)
            {
                Require((await Latest(db.Token)).Point.Position >= next, "unavailable");
                continue;
            }
            string record = pending["record"].Str(), digest = pending["digest"].Str();
            Require(pending["previous"].Str() == point.Tip && Hash(record) == digest, "unavailable");
            var parsed = Decode(record, next, point.Tip);
            Require(parsed["epoch"].Str() == identity.Epoch, "unavailable");
            await SaveReferencedBytes(db, parsed);
            await store.Write(PathFor(next), record, null, db.Token);
            await Entry(next, digest, db.Token);
            // Lost replies and 409/412 races are resolved by reading the head
            // again. A conflicting immutable object is a hard failure above.
            if (!await Advance(head, new(identity, next, digest), db.Token))
                Require((await Latest(db.Token)).Point.Position >= next, "unavailable");
        }
    }

    public static async Task StartCapture(Db db)
    {
        await db.Execute("""
            CREATE TEMP TABLE changes (
                n bigint GENERATED ALWAYS AS IDENTITY, table_name text, operation text, entry jsonb
            ) ON COMMIT DROP;
            SET LOCAL notesense.journal='on';
            """);
    }

    public static async Task Record(Db db, State state)
    {
        long position = state.Position + 1;
        var record = await db.Value<string>("""
            SELECT jsonb_build_object('tenant',$1::text,'lineage',$2::text,'epoch',$3::text,
                    'position',$4::bigint,'previous',$5::text,'changes',
                    jsonb_agg(to_jsonb(c)-'n' ORDER BY n))::text FROM pg_temp.changes c
            """, state.Identity.Tenant, state.Identity.Lineage, state.Identity.Epoch, position, state.Tip);
        Require(Encoding.UTF8.GetByteCount(record) <= MaxBytes, "invalid");
        var digest = Hash(record);
        await db.Execute("INSERT INTO history VALUES ($1,$2,$3)", position, state.Tip, digest);
        await db.Execute("INSERT INTO outbox VALUES ($1,$2)", position, record);
        await db.Execute("UPDATE repository SET position=$1,tip=$2", position, digest);
    }
}
