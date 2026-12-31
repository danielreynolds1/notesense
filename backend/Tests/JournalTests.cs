using System.Collections.Concurrent;
using Xunit;

namespace NoteSense.Tests;

public class BothStoresFactAttribute : PostgresFactAttribute
{
    public BothStoresFactAttribute()
    {
        if (Installation.Optional("TEST_STORE") != "1") Skip = "Run pnpm --dir integration test with Docker";
    }
}

internal sealed class TestStore(IJournalStore? upstream = null) : IJournalStore
{
    public ConcurrentDictionary<string, Stored> Items { get; } = new();
    public Func<string, bool, bool, bool>? Interrupt { get; set; }
    public Func<string, Task>? BeforeWrite { get; set; }
    public Task CheckVersioning(CancellationToken token) => upstream?.CheckVersioning(token) ?? Task.CompletedTask;
    public async Task<Stored?> Read(string path, CancellationToken token)
    {
        if (Interrupt?.Invoke(path, false, false) == true) throw new IOException();
        return upstream != null ? await upstream.Read(path, token) : Items.GetValueOrDefault(path);
    }
    public async Task<bool> Write(string path, string value, string? tag, CancellationToken token)
    {
        if (Interrupt?.Invoke(path, true, false) == true) throw new IOException();
        if (BeforeWrite != null) await BeforeWrite(path);
        var item = new Stored(value, Id());
        bool result = upstream != null ? await upstream.Write(path, value, tag, token)
            : tag == null ? Items.TryAdd(path, item)
            : Items.TryGetValue(path, out var old) && old.Tag == tag && Items.TryUpdate(path, item, old);
        if (Interrupt?.Invoke(path, true, true) == true) throw new IOException();
        return result;
    }
}

public class JournalTests
{
    private static Task Permit(Db db) => Task.CompletedTask;
    private static Mutation Key(TestDatabase test) => new("engineer", "sam", test.Identity.Epoch, Id(), Hash("body"));
    private static async Task<Outcome> Change(Db db)
    {
        var id = Id();
        await db.Execute("INSERT INTO analyses VALUES($1,'v')", id);
        return new(new Obj { ["id"] = id });
    }

    [PostgresFact]
    public async Task LockedReceiptsSurviveConcurrencyButDoNotBypassAuthority()
    {
        await using var test = await TestDatabase.Create();
        await using var a = await test.Open();
        await using var b = await test.Open();
        var store = new TestStore();
        var journal = new Journal(store, test.Identity);
        await journal.Initialize(a);
        var op = Key(test);
        var service = new Mutations(journal, test.Identity);
        var results = await Task.WhenAll(service.Commit(a, op, Permit, Change), service.Commit(b, op, Permit, Change));
        Assert.True(Node.DeepEquals(results[0].Result, results[1].Result));
        Assert.Equal(1, await a.Value<long>("SELECT count(*) FROM analyses"));
        Assert.Equal(1, (await journal.Verify(a)).Point.Position);
        Assert.Equal("replay", (await Assert.ThrowsAsync<Fault>(() => service.Commit(a, op with { Fingerprint = "other" }, Permit, Change))).Code);
        Assert.Equal("epoch", (await Assert.ThrowsAsync<Fault>(() => service.Commit(a, op with { Epoch = Id() }, Permit, Change))).Code);
        await Assert.ThrowsAsync<Fault>(() => service.Commit(a, op, _ => throw new Fault("missing"), Change));
        await service.Commit(a, op with { Actor = "mei" }, Permit, Change);
        await service.Commit(a, op with { Kind = "application" }, Permit, Change);
        Assert.Equal(3, await a.Value<long>("SELECT count(*) FROM receipts"));
        await Assert.ThrowsAsync<OperationCanceledException>(() => service.Commit(a, Key(test), Permit, async db =>
        {
            await Change(db);
            throw new OperationCanceledException();
        }));
        Assert.Equal(3, await a.Value<long>("SELECT count(*) FROM analyses"));
        Assert.Equal(3, (await Schema.Read(a)).Confirmed);
        Assert.Equal(0, await a.Value<long>("SELECT count(*) FROM outbox"));
    }

    [Fact]
    public void FingerprintsPreserveContentAndIgnorePropertyOrder()
    {
        static string Compute(string json) => Mutation.FingerprintOf(Parse(json));
        var first = Compute("""{"kind":"edit","order":[1,2]}""");
        Assert.Equal(first, Compute("""{"order":[1.0,2],"kind":"edit"}"""));
        Assert.NotEqual(first, Compute("""{"kind":"edit","order":[2,1]}"""));
    }

    [PostgresFact]
    public async Task CaptureReferencesEveryByteAndExcludesEphemeralAndDerivedData()
    {
        await using var test = await TestDatabase.Create();
        await using var db = await test.Open();
        var store = new TestStore();
        var journal = new Journal(store, test.Identity);
        await journal.Initialize(db);
        store.Interrupt = (_, writing, _) => writing;
        await Assert.ThrowsAsync<IOException>(() => new Mutations(journal, test.Identity).Commit(db, Key(test), Permit, async c =>
        {
            await StorageTests.Reports(c);
            await c.Execute("""
                INSERT INTO resources VALUES ('p','r1','layout','bytes',encode(sha256('bytes'::bytea),'hex'));
                INSERT INTO grants VALUES('a','g');
                INSERT INTO personal VALUES('p','sam',1,'v');
                INSERT INTO events(analysis,page,viewer,stamp) VALUES('a','p','sam','change');
                INSERT INTO audit(actor,operation,analysis,page,accepted,outcome) VALUES('pipeline','report','a','p',1,'ok');
                DELETE FROM items;
                INSERT INTO fragments VALUES ('p',NULL,'title','title',0,'derived','derived');
                INSERT INTO login.attempts VALUES('k',1,'secret');
                """);
            return new(new Obj { ["result"] = true });
        }));
        var record = await db.Value<string>("SELECT record FROM outbox");
        var data = journal.Decode(record, 1, "");
        var changes = data["changes"].ArrayOf();
        var names = changes.Select(row => row!["table_name"].Str()).Distinct().Order().ToArray();
        Assert.Equal(["analyses", "audit", "events", "grants", "items", "layers", "pages", "people", "personal", "receipts", "reports", "resources"], names);
        Assert.Contains(changes, row => row!["operation"].Str() == "DELETE");
        Assert.DoesNotContain("derived", record);
        Assert.DoesNotContain("secret", record);
        Assert.Equal(Hash(record), (await Schema.Read(db)).Tip);
        Assert.Equal(0, (await Schema.Read(db)).Confirmed);
        store.Interrupt = null;
        await journal.Drain(db);
        Assert.Equal("bytes"u8.ToArray(), await journal.Blob(Hash("bytes"), default));
        Assert.Equal(new byte[] { 1 }, await journal.Blob(Hash(new byte[] { 1 }), default));
    }
}
