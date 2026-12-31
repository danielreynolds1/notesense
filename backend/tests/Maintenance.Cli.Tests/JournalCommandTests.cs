using System.Diagnostics;
using NoteSense.Infrastructure;
using NoteSense.Tests.Helpers;
using Xunit;

namespace NoteSense.Maintenance.Cli.Tests;

public class BothStoresFactAttribute : PostgresFactAttribute
{
    public BothStoresFactAttribute()
    {
        if (Installation.Optional("TEST_STORE") != "1") Skip = "Run pnpm --dir integration test with Docker";
    }
}

public class JournalCommandTests
{
    private static async Task<long> Maintain(TestDatabase test, string operation)
    {
        var start = new ProcessStartInfo("dotnet") { RedirectStandardOutput = true, RedirectStandardError = true };
        start.ArgumentList.Add(Path.Combine(AppContext.BaseDirectory, "NoteSense.Maintenance.Cli.dll"));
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
        await Assert.ThrowsAsync<IOException>(() => TestStore.WriteAnalysis(journal, a, test.Identity, "first"));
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
        await Assert.ThrowsAsync<IOException>(() => TestStore.WriteAnalysis(journal, b, test.Identity, "second"));
        Assert.Equal(2, (await journal.Latest(default)).Point.Position);
        Assert.Equal(1, (await Schema.Read(b)).Confirmed);
        Assert.Equal(2, await Maintain(test, "drain"));
        Assert.Equal(2, await Maintain(test, "checkpoint"));
        var restarted = new Journal(real, test.Identity);
        Assert.Equal(201, (await TestStore.WriteAnalysis(restarted, a, test.Identity, "second")).Status);
        Assert.Equal(2, await a.Value<long>("SELECT count(*) FROM analyses"));
        Assert.Equal(2, (await Schema.Read(a)).Confirmed);
        Assert.True(await real.Write(Journal.PathFor(3), "conflicting data", null, default));
        await Assert.ThrowsAsync<ProtocolException>(() => TestStore.WriteAnalysis(restarted, b, test.Identity, "third"));
        Assert.Equal(2, (await restarted.Latest(default)).Point.Position);
    }
}
