using NoteSense.Domain;
using NoteSense.Tests.Helpers;
using Xunit;

namespace NoteSense.Infrastructure.Tests;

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
        Assert.Equal("replay", (await Assert.ThrowsAsync<ProtocolException>(() => service.Commit(a, op with { Fingerprint = "other" }, Permit, Change))).Code);
        Assert.Equal("epoch", (await Assert.ThrowsAsync<ProtocolException>(() => service.Commit(a, op with { Epoch = Id() }, Permit, Change))).Code);
        await Assert.ThrowsAsync<ProtocolException>(() => service.Commit(a, op, _ => throw new ProtocolException("missing"), Change));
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
