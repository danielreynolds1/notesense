using NoteSense.Converter.Cli;
using NoteSense.Domain;
using NoteSense.Tests.Helpers;
using Xunit;

namespace NoteSense.Infrastructure.Tests;

public class RecoveryTests
{
    private static async Task<Checkpoint> History(Db db, TestStore store, Installation identity)
    {
        var journal = new Journal(store, identity);
        var changes = new Mutations(journal, identity);
        await journal.Initialize(db);
        string actor = Id(), group = Id();
        Task<Outcome> Commit(Func<Db, Task<Outcome>> apply) =>
            changes.Commit(db, new("application", actor, identity.Epoch, Id(), Hash("body")), _ => Task.CompletedTask, apply);
        async Task Publish(string? revision, string grants)
        {
            byte[] bytes = File.ReadAllBytes(Path.Combine(AppContext.BaseDirectory, "fixtures", "bearing-vibration.md"));
            var document = ReportConverter.Convert(bytes, "markdown");
            Assert.NotEmpty(document.Assets);
            await Commit(d => Publication.Publish(d, actor, "a", "p", revision, grants,
                new(revision == null ? "Initial" : "Latest", "markdown", bytes), document));
        }
        await Publish(null, "absent");
        var version = await db.Value<string>("SELECT grant_version FROM analyses");
        var granted = await Commit(d => Publication.Grants(d, actor, "a", version, [group]));
        version = granted.Result["grantVersion"].Key();
        await Publish(await db.Value<string>("SELECT latest FROM pages"), version);
        await Commit(d => Publication.Grants(d, actor, "a", version, []));
        return (await journal.Verify(db)).Point;
    }

    [PostgresFact]
    public async Task ResumeOnlyAtCommittedPositionsAndRejectMissingOrAlteredEvidence()
    {
        await using var live = await TestDatabase.Create();
        await using var original = await live.Open();
        var store = new TestStore();
        var pin = await History(original, store, live.Identity);
        await using var target = await TestDatabase.Create(false);
        var settings = target.Settings with { Identity = live.Identity };
        await Schema.Initialize(settings, default);
        await using var db = await target.Open();
        var recovery = new Recovery(store, settings, pin);

        await Assert.ThrowsAsync<ProtocolException>(() => new Recovery(store, target.Settings, pin).Restore(db));
        await Assert.ThrowsAsync<ProtocolException>(() => new Recovery(store, settings, pin with { Tip = Hash("wrong") }).Restore(db));
        foreach (string path in new[] { Journal.PathFor(2), store.Items.Keys.First(k => k.StartsWith("blobs/", StringComparison.Ordinal)) })
        {
            Assert.True(store.Items.TryRemove(path, out var entry));
            await Assert.ThrowsAsync<ProtocolException>(() => recovery.Restore(db));
            store.Items[path] = entry;
        }
        Assert.Equal(0, (await Schema.Read(db)).Position);
        int seen = 0;
        store.Interrupt = (path, write, _) => !write && path == Journal.PathFor(2) && ++seen == 2;
        await Assert.ThrowsAsync<IOException>(() => recovery.Restore(db));
        store.Interrupt = null;
        Assert.Equal(1, (await Schema.Read(db)).Position);
        await Assert.ThrowsAsync<ProtocolException>(() => Schema.Verify(db, settings));
        await Assert.ThrowsAsync<ProtocolException>(async () => await Recovery.Preview(db, await Schema.Read(db)));
        var copy = await recovery.Restore(db);
        Assert.Equal(3, copy.Replayed);
        Assert.Equal(4, copy.Position);
        Assert.Equal(2, await db.Value<long>("SELECT count(*) FROM reports"));
        Assert.Equal(0, await db.Value<long>("SELECT count(*) FROM grants"));
        Assert.Equal("Latest", await db.Value<string>("SELECT display FROM fragments WHERE field='title'"));
        Assert.Equal(copy with { Replayed = 0 }, await recovery.Restore(db));
        Assert.Equal(3, await db.Value<long>("SELECT nextval('events_sequence_seq')"));
        Assert.Equal(5, await db.Value<long>("SELECT nextval('audit_id_seq')"));
        Assert.Equal(4, await db.Value<long>("SELECT count(*) FROM receipts"));

        Task<Installation> Activate() => recovery.Activate(db, copy.NextEpoch, copy.Seal);
        await Assert.ThrowsAsync<ProtocolException>(Activate); // no fence
        string tail = Journal.PathFor(5);
        store.Items[tail] = new("pending", Id());
        await Assert.ThrowsAsync<ProtocolException>(() => recovery.Restore(db));
        await Assert.ThrowsAsync<ProtocolException>(() => new Recovery(store, live.Settings, pin).Fence(original, copy.Seal));
        store.Items.TryRemove(tail, out _);

        // A candidate cannot approve itself or take the current writer down.
        var writer = new Recovery(store, live.Settings, pin);
        await Assert.ThrowsAsync<ProtocolException>(() => writer.Fence(original, Hash("wrong")));
        Assert.True((await Schema.Read(original)).Ready);
        await new Journal(store, live.Identity).Verify(original);
        await db.Execute("UPDATE receipts SET result=result||'{\"revision\":\"changed\"}'::jsonb WHERE position=1");
        await Assert.ThrowsAsync<ProtocolException>(() => recovery.Restore(db));
        await Assert.ThrowsAsync<ProtocolException>(Activate);
        Assert.Equal(4, (await Schema.Read(original)).Confirmed);
        Assert.Equal(4, await original.Value<long>("SELECT count(*) FROM audit"));
    }

    [PostgresFact]
    public async Task NoActivationOnDamageEvenAfterApprovalAndResumeLostFenceOrEpochAcknowledgements()
    {
        await using var live = await TestDatabase.Create();
        await using var writer = await live.Open();
        var store = new TestStore();
        var pin = await History(writer, store, live.Identity);
        await using var target = await TestDatabase.Create(false);
        var settings = target.Settings with { Identity = live.Identity };
        await Schema.Initialize(settings, default);
        await using var db = await target.Open();
        var recovery = new Recovery(store, settings, pin);
        var original = new Recovery(store, live.Settings, pin);
        var copy = await recovery.Restore(db);
        store.Interrupt = (path, writing, after) => writing && after && path == Journal.HeadName;
        await Assert.ThrowsAsync<IOException>(() => original.Fence(writer, copy.Seal));
        store.Interrupt = null;
        Assert.Equal(copy.Seal, await original.Fence(writer, copy.Seal));
        Assert.False((await Schema.Read(writer)).Ready);
        await Assert.ThrowsAsync<ProtocolException>(() => new Journal(store, live.Identity).Verify(writer));

        Task<Installation> Activate() => recovery.Activate(db, copy.NextEpoch, copy.Seal);
        await Assert.ThrowsAsync<ProtocolException>(() => recovery.Activate(db, live.Identity.Epoch, copy.Seal));
        await Assert.ThrowsAsync<ProtocolException>(() => recovery.Activate(db, Id(), copy.Seal));
        await Assert.ThrowsAsync<ProtocolException>(() => recovery.Activate(db, copy.NextEpoch, Hash("different")));
        foreach (var (damage, repair) in new[] {
            ("UPDATE resources SET bytes=reverse(encode(bytes,'hex'))::bytea WHERE id<>'layout'",
             "UPDATE resources SET bytes=decode(reverse(convert_from(bytes,'UTF8')),'hex') WHERE id<>'layout'"),
            ("UPDATE reports SET source=source||'x'::bytea WHERE ordinal=1",
             "UPDATE reports SET source=substring(source for octet_length(source)-1) WHERE ordinal=1"),
            ("UPDATE audit SET operation='correct' WHERE id=1", "UPDATE audit SET operation='publish' WHERE id=1"),
            ("UPDATE events SET stamp='corrupt' WHERE sequence=1",
             "UPDATE events SET stamp=(SELECT previous_stamp FROM saved) WHERE sequence=1")
        })
        {
            await db.Execute("CREATE TEMP TABLE saved AS SELECT stamp AS previous_stamp FROM events WHERE sequence=1");
            Assert.True(await db.Execute(damage) > 0);
            await Assert.ThrowsAsync<ProtocolException>(Activate);
            Assert.False((await Schema.Read(db)).Ready);
            await db.Execute(repair);
            await db.Execute("DROP TABLE saved");
        }
        store.Interrupt = (path, writing, after) => writing && after && path == Journal.HeadName;
        await Assert.ThrowsAsync<IOException>(Activate);
        Assert.False((await Schema.Read(db)).Ready);
        store.Interrupt = null;
        var activated = await Activate();
        Assert.Equal(live.Identity with { Epoch = copy.NextEpoch }, activated);
        Assert.Equal(activated, await Activate());
        await new Journal(store, activated).Verify(db);
        await Schema.Verify(db, settings with { Identity = activated }, catalog: true);
        await Assert.ThrowsAsync<ProtocolException>(() => new Journal(store, live.Identity).Verify(writer));
        Assert.Equal(0, await db.Value<long>("SELECT count(*) FROM recovery"));
    }
}
