using NoteSense.Tests.Helpers;
using Xunit;

namespace NoteSense.Infrastructure.Tests;

public class JournalRecoveryTests
{
    [PostgresFact]
    public async Task AStalledTailBlocksNewWritesUntilReconciledAndCannotBeReplaced()
    {
        await using var test = await TestDatabase.Create();
        await using var db = await test.Open();
        var store = new TestStore();
        var journal = new Journal(store, test.Identity);
        await journal.Initialize(db);
        var genesis = store.Items[Journal.HeadName];
        store.Interrupt = (path, writing, _) => path == Journal.HeadName && writing;
        await Assert.ThrowsAsync<IOException>(() => TestStore.WriteAnalysis(journal, db, test.Identity, "first"));
        await Assert.ThrowsAsync<IOException>(() => TestStore.WriteAnalysis(journal, db, test.Identity, "second"));
        Assert.Equal(1, await db.Value<long>("SELECT count(*) FROM analyses"));
        Assert.Equal(0, (await Schema.Read(db)).Confirmed);
        store.Interrupt = null;
        var path = Journal.PathFor(1);
        var actual = store.Items[path];
        store.Items[path] = new("divergent", "tag");
        await Assert.ThrowsAsync<ProtocolException>(() => journal.Drain(db));
        store.Items[path] = actual;
        Assert.Equal(1, (await new Journal(store, test.Identity).Drain(db)).Position);
        var valid = store.Items[Journal.HeadName];
        store.Items[Journal.HeadName] = genesis;
        await Assert.ThrowsAsync<ProtocolException>(() => journal.Drain(db));
        store.Items[Journal.HeadName] = valid;
        await Assert.ThrowsAsync<ProtocolException>(() => new Journal(store, test.Identity with { Lineage = Id() }).Verify(db));
        store.Items.TryRemove(path, out _);
        await Assert.ThrowsAsync<ProtocolException>(() => journal.Verify(db));
        store.Items[path] = actual;
        await db.Execute("UPDATE history SET digest='bad' WHERE position=1");
        await Assert.ThrowsAsync<ProtocolException>(() => journal.Verify(db));
        store.Items.TryRemove(Journal.HeadName, out _);
        await Assert.ThrowsAsync<ProtocolException>(() => journal.Initialize(db));
    }
}
