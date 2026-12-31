namespace NoteSense.Infrastructure;

public sealed record VerifiedCopy(long Position, long Replayed, long Fragments, string NextEpoch, string Seal);

// All commands run against a dedicated maintenance connection. Only the
// recovery identity can change the staged state or switch the journal epoch.
public sealed class Recovery(IJournalStore store, Database settings, Checkpoint trusted)
{
    private readonly Journal journal = new(store, settings.Identity);

    public static Checkpoint Pin(Installation identity)
    {
        Require(long.TryParse(Installation.Setting("TRUST_POSITION"), out var position) && position is >= 0 and <= SafeInteger);
        string digest = Installation.Setting("TRUST_DIGEST");
        if (position == 0) Require(digest == "-");
        else Require(digest.Length == 64 && digest.All(char.IsAsciiHexDigitLower));
        return new(identity, position, position == 0 ? "" : digest);
    }

    private async Task<Head> Match(Db db, bool allowFenced = false)
    {
        var head = await journal.Latest(db.Token, allowFenced);
        Require(head.Point with { Fence = null } == trusted, "unavailable");
        Require(await store.Read(Journal.PathFor(trusted.Position + 1), db.Token) == null, "unavailable");
        return head;
    }

    private static Task<int> Purge(Db db) => db.Execute("""
        TRUNCATE login.sessions,login.attempts,login.keys;
        UPDATE login.throttle SET until_ms=0
        """);

    private async Task Lock(Db db)
    {
        Require(await db.Value<bool>("SELECT pg_try_advisory_lock(372010,4)"), "busy");
        await store.CheckVersioning(db.Token);
    }

    private static Task<int> Unlock(Db db) => db.Execute("SELECT pg_advisory_unlock(372010,4)");

    private async Task Stage(Db db, State local)
    {
        await db.Atomic(async () =>
        {
            Require(await Schema.Read(db, locked: true) == local, "stale");
            if (local.Ready)
            {
                Require(!await db.Value<bool>("SELECT EXISTS(SELECT FROM recovery)"), "unavailable");
                await db.Execute("""
                    INSERT INTO recovery(next_epoch,position,tip) VALUES($1,$2,$3)
                    """, Id(), trusted.Position, trusted.Tip);
            }
            else
            {
                Require(await db.Execute("""
                    UPDATE recovery SET verified=false,seal=NULL WHERE position=$1 AND tip=$2
                    """, trusted.Position, trusted.Tip) == 1, "unavailable");
            }
            await db.Execute("UPDATE repository SET ready=false,confirmed=position");
            await db.Execute("DELETE FROM outbox");
            await Purge(db);
            return true;
        });
    }

    // A committed position is the restart boundary. Download bytes before
    // entering the replay transaction and never replay a confirmed prefix.
    public async Task<VerifiedCopy> Restore(Db db)
    {
        await Lock(db);
        try
        {
            var local = await Schema.Verify(db, settings, catalog: true, isolated: true);
            await Match(db, true);
            var later = await Replay.VerifyHistory(db, journal, trusted, local);
            await Stage(db, local);
            var prior = await Schema.Read(db);
            for (long n = prior.Position + 1; n <= trusted.Position; n++)
            {
                await Replay.Next(db, journal, prior, later[n]);
                prior = await Schema.Read(db);
            }
            Require(prior.Position == trusted.Position && prior.Confirmed == prior.Position && prior.Tip == trusted.Tip, "unavailable");
            await db.Execute("""
                SELECT setval(pg_get_serial_sequence('events','sequence'),coalesce(max(sequence),1),count(*)>0) FROM events;
                SELECT setval(pg_get_serial_sequence('audit','id'),coalesce(max(id),1),count(*)>0) FROM audit
                """);
            await Integrity.Verify(db);
            long fragments = await Projection.Rebuild(db);
            await Schema.Verify(db, settings, catalog: true, isolated: true);
            var seal = await Replay.Seal(db);
            var head = await Match(db, true);
            Require(head.Point.Fence == null || head.Point.Fence == seal, "unavailable");
            var next = await db.Value<string>("""
                UPDATE recovery SET verified=true,seal=$1 WHERE position=$2 AND tip=$3 RETURNING next_epoch
                """, seal, prior.Position, prior.Tip);
            return new(prior.Position, later.Count, fragments, ObjectId(next), seal);
        }
        finally { await Unlock(db); }
    }

    public static async Task Preview(Db db, State state)
    {
        Require(!state.Ready && state.Confirmed == state.Position && await db.Value<bool>("""
            SELECT EXISTS (SELECT FROM recovery WHERE verified AND seal IS NOT NULL AND position=$1 AND tip=$2)
            """, state.Position, state.Tip), "unavailable");
    }

    public async Task<string> Fence(Db db, string approvedSeal)
    {
        await Lock(db);
        try
        {
            var local = await Schema.Verify(db, settings, catalog: true, isolated: true);
            var head = await Match(db, true);
            Require(local.Position == local.Confirmed && local.Position == trusted.Position && local.Tip == trusted.Tip
                && !await db.Value<bool>("SELECT EXISTS(SELECT FROM recovery) OR EXISTS(SELECT FROM outbox)"), "unavailable");
            await Replay.VerifyHistory(db, journal, trusted, local);
            await Integrity.Verify(db);
            var seal = await db.Atomic(async () =>
            {
                Require(await Schema.Read(db, locked: true) == local, "stale");
                var hash = await Replay.Seal(db);
                Require(hash == approvedSeal, "forbidden");
                await db.Execute("UPDATE repository SET ready=false");
                return hash;
            });
            if (head.Point.Fence == null)
            {
                var frozen = trusted with { Fence = seal };
                await store.Write(Journal.HeadName, JsonSerializer.Serialize(frozen, Json), head.Tag, db.Token);
            }
            Require((await Match(db, true)).Point.Fence == seal, "unavailable");
            return seal;
        }
        finally { await Unlock(db); }
    }

    public async Task<Installation> Activate(Db db, string nextEpoch, string approvedSeal)
    {
        var next = settings.Identity with { Epoch = ObjectId(nextEpoch) };
        Require(next != settings.Identity, "invalid");
        var replacement = new Journal(store, next);
        await Lock(db);
        try
        {
            var state = await Schema.Read(db);
            if (state.Ready && state.Identity == next)
            {
                await Schema.Verify(db, settings with { Identity = next }, catalog: true);
                await replacement.Verify(db);
                return next;
            }
            await Schema.Verify(db, settings, catalog: true, isolated: true);
            await Preview(db, state);
            Require(await db.Value<bool>("SELECT EXISTS (SELECT FROM recovery WHERE next_epoch=$1 AND seal=$2)", next.Epoch, approvedSeal), "forbidden");
            Require(state.Position == trusted.Position && state.Tip == trusted.Tip, "unavailable");
            // Reject premature activation before another full scan and index build.
            // Check again immediately before switching the external checkpoint.
            var after = trusted with { Identity = next };
            var staged = await store.Read(Journal.HeadName, db.Token);
            Require(staged != null, "unavailable");
            var prior = JsonSerializer.Deserialize<Checkpoint>(staged.Value, Json);
            Require(prior == after || prior == (trusted with { Fence = approvedSeal }), "unavailable");
            await Replay.VerifyHistory(db, journal, trusted, state);
            await Integrity.Verify(db);
            Require(await Replay.Seal(db) == approvedSeal, "unavailable");
            await Projection.Rebuild(db);
            var current = await store.Read(Journal.HeadName, db.Token);
            Require(current != null, "unavailable");
            // If the process died after the conditional write, only the same
            // staged candidate can resume. Never move a new head backwards.
            if (JsonSerializer.Deserialize<Checkpoint>(current.Value, Json) != after)
            {
                var frozen = await Match(db, true);
                Require(frozen.Point.Fence == approvedSeal, "unavailable");
                await store.Write(Journal.HeadName, JsonSerializer.Serialize(after, Json), frozen.Tag, db.Token);
            }
            Require((await replacement.Latest(db.Token)).Point == after, "unavailable");
            await db.Atomic(async () =>
            {
                Require(await Schema.Read(db, locked: true) == state, "stale");
                await Purge(db);
                await db.Execute("DELETE FROM recovery");
                await db.Execute("UPDATE repository SET epoch=$1,ready=true", next.Epoch);
                return true;
            });
            await replacement.Verify(db);
            return next;
        }
        finally { await Unlock(db); }
    }
}
