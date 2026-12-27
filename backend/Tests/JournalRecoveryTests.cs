using Xunit;
using System.Diagnostics;

namespace NoteSense.Tests;

public class JournalRecoveryTests
{
    private static Task<Outcome> Write(Journal journal, Db db, Installation identity, string operation) =>
        new Mutations(journal, identity).Commit(db, new Mutation("application", "publisher", identity.Epoch, operation, Hash("data")),
            _ => Task.CompletedTask, async c =>
            {
                await c.Execute("INSERT INTO analyses VALUES ($1,'new')", operation);
                return new(new Obj { ["operation"] = operation }, 201);
            });

    private static async Task<long> Maintain(TestDatabase test, string operation)
    {
        var start = new ProcessStartInfo("dotnet") { RedirectStandardOutput = true, RedirectStandardError = true };
        var output = new DirectoryInfo(AppContext.BaseDirectory);
        start.ArgumentList.Add(Path.GetFullPath(Path.Combine(output.FullName, "../../../../Maintenance/bin",
            output.Parent!.Name, output.Name, "NoteSense.Maintenance.dll")));
        start.ArgumentList.Add(operation);
        start.Environment["NOTESENSE_DEVELOPMENT"] = "1";
        start.Environment["NOTESENSE_TENANT"] = test.Identity.Tenant;
        start.Environment["NOTESENSE_LINEAGE"] = test.Identity.Lineage;
        start.Environment["NOTESENSE_EPOCH"] = test.Identity.Epoch;
        start.Environment["NOTESENSE_DATABASE"] = test.Settings.Connection;
        using var child = Process.Start(start)!;
        await child.WaitForExitAsync();
        Assert.True(child.ExitCode == 0, await child.StandardError.ReadToEndAsync());
        return Parse(await child.StandardOutput.ReadToEndAsync())["position"]!.GetValue<long>();
    }

    [BothStoresFact]
    public async Task ConcurrentS3DrainAndLostResponsesRespectConditionalCreationAndCheckpointTags()
    {
        await using var test = await TestDatabase.Create();
        await using var a = await test.Open();
        await using var b = await test.Open();
        using var real = S3Journal.Load(true);
        Assert.Equal(0, await Maintain(test, "setup"));
        Assert.Equal(0, await Maintain(test, "setup"));
        var store = new TestStore(real);
        var journal = new Journal(store, test.Identity);
        await journal.Initialize(a);
        var origin = await journal.Latest(default);
        Assert.False(await real.Write(Journal.HeadName, "invalid", null, default));
        store.Interrupt = (path, write, after) => path == Journal.PathFor(1) && write && after;
        await Assert.ThrowsAsync<IOException>(() => Write(journal, a, test.Identity, "first"));
        Assert.Equal(0, (await journal.Latest(default)).Point.Position);
        Assert.Equal(1, await b.Value<long>("SELECT count(*) FROM outbox"));
        store.Interrupt = null;
        var barrier = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        int count = 0;
        store.BeforeWrite = async path =>
        {
            if (path != Journal.HeadName) return;
            if (Interlocked.Increment(ref count) == 2) barrier.TrySetResult();
            await barrier.Task.WaitAsync(TimeSpan.FromSeconds(10));
        };
        var results = await Task.WhenAll(journal.Drain(a), new Journal(store, test.Identity).Drain(b));
        Assert.Equal(results[0], results[1]);
        Assert.Equal(1, results[0].Position);
        Assert.Equal(2, count);
        Assert.False(await real.Write(Journal.HeadName, "invalid", origin.Tag, default));
        Assert.Equal(0, await a.Value<long>("SELECT count(*) FROM outbox"));
        store.BeforeWrite = null;
        store.Interrupt = (path, writing, after) => path == Journal.HeadName && writing && after;
        await Assert.ThrowsAsync<IOException>(() => Write(journal, b, test.Identity, "second"));
        Assert.Equal(2, (await journal.Latest(default)).Point.Position);
        Assert.Equal(1, (await Schema.Read(b)).Confirmed);
        Assert.Equal(2, await Maintain(test, "drain"));
        Assert.Equal(2, await Maintain(test, "checkpoint"));
        var restarted = new Journal(real, test.Identity);
        Assert.Equal(201, (await Write(restarted, a, test.Identity, "second")).Status);
        Assert.Equal(2, await a.Value<long>("SELECT count(*) FROM analyses"));
        Assert.Equal(2, (await Schema.Read(a)).Confirmed);
        Assert.True(await real.Write(Journal.PathFor(3), "conflicting data", null, default));
        await Assert.ThrowsAsync<Fault>(() => Write(restarted, b, test.Identity, "third"));
        Assert.Equal(2, (await restarted.Latest(default)).Point.Position);
    }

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
        await Assert.ThrowsAsync<IOException>(() => Write(journal, db, test.Identity, "first"));
        await Assert.ThrowsAsync<IOException>(() => Write(journal, db, test.Identity, "second"));
        Assert.Equal(1, await db.Value<long>("SELECT count(*) FROM analyses"));
        Assert.Equal(0, (await Schema.Read(db)).Confirmed);
        store.Interrupt = null;
        var path = Journal.PathFor(1);
        var actual = store.Items[path];
        store.Items[path] = new("divergent", "tag");
        await Assert.ThrowsAsync<Fault>(() => journal.Drain(db));
        store.Items[path] = actual;
        Assert.Equal(1, (await new Journal(store, test.Identity).Drain(db)).Position);
        var valid = store.Items[Journal.HeadName];
        store.Items[Journal.HeadName] = genesis;
        await Assert.ThrowsAsync<Fault>(() => journal.Drain(db));
        store.Items[Journal.HeadName] = valid;
        await Assert.ThrowsAsync<Fault>(() => new Journal(store, test.Identity with { Lineage = Id() }).Verify(db));
        store.Items.TryRemove(path, out _);
        await Assert.ThrowsAsync<Fault>(() => journal.Verify(db));
        store.Items[path] = actual;
        await db.Execute("UPDATE history SET digest='bad' WHERE position=1");
        await Assert.ThrowsAsync<Fault>(() => journal.Verify(db));
        store.Items.TryRemove(Journal.HeadName, out _);
        await Assert.ThrowsAsync<Fault>(() => journal.Initialize(db));
    }
}
