using NoteSense.Tests.Helpers;
using Xunit;

namespace NoteSense.Infrastructure.Tests;

public class ProjectionTests
{
    [PostgresFact]
    public async Task IncrementalAndBulkAreEquivalentAndTransactional()
    {
        await using var test = await TestDatabase.Create();
        await using var db = await test.Open();
        await StorageTests.Reports(db);
        var original = TestNotes.Text("i", "Dol");
        var other = TestNotes.Text("j", "Kept");
        await db.Execute("""
            UPDATE reports SET blocks='["superseded"]' WHERE id='r1';
            UPDATE reports SET blocks='["", "Report", "Graph caption"]' WHERE id='r2';
            INSERT INTO resources VALUES ('p','r2','image','raster','digest');
            INSERT INTO items VALUES ('p','layer','ink','v',2,'{"kind":"stroke","id":"ink","text":"sketch"}');
            """);
        await db.Execute("UPDATE items SET data=$1 WHERE id='i'", original);
        await db.Execute("INSERT INTO items VALUES ('p','layer','j','v',1,$1)", other);
        await Projection.Publish(db, "q", "other", "z", []);
        await Projection.Publish(db, "p", "old title", "r1", ["superseded"]);
        await Projection.Publish(db, "p", "report", "r2", ["", "Report", "Graph caption"]);
        await Projection.Edit(db, "p", "layer", [], [original, other]);
        Task<string> Rows() => db.Value<string>("SELECT jsonb_agg(f ORDER BY page,field,source,part)::text FROM fragments f");
        Task<string> Unchanged() => db.Value<string>("SELECT ctid::text FROM fragments WHERE normal='keptphin'");
        var before = await Rows();
        Assert.DoesNotContain("superseded", before);
        Assert.DoesNotContain("old title", before);
        Assert.Contains("dolphin", before);
        Assert.Contains("strasse", before);
        var location = await Unchanged();
        var updated = TestNotes.Text("i", "Moved");
        await Assert.ThrowsAsync<OperationCanceledException>(() => db.Atomic<int>(async () =>
        {
            await Projection.Edit(db, "p", "layer", ["i"], [updated]);
            Assert.Contains("movedphin", await Rows());
            throw new OperationCanceledException();
        }));
        Assert.Equal(before, await Rows());
        await db.Execute("UPDATE items SET data=$1 WHERE id='i'", updated);
        await Projection.Edit(db, "p", "layer", ["i"], [updated]);
        Assert.Equal(location, await Unchanged());
        Assert.DoesNotContain("dolphin", await Rows());
        var after = await Rows();
        await db.Execute("UPDATE layers SET removed=true");
        await Projection.Layer(db, "p", "layer", true);
        Assert.DoesNotContain("strasse", await Rows());
        Assert.Equal(4, await Projection.Rebuild(db));
        await db.Execute("UPDATE layers SET removed=false");
        await Projection.Layer(db, "p", "layer", false);
        Assert.Equal(after, await Rows());
        Assert.Equal(8, await Projection.Rebuild(db));
        Assert.Equal(after, await Rows());
        await Schema.Verify(db, test.Settings, catalog: true);

        // An invalid canonical text document fails after TRUNCATE and DROP INDEX.
        await db.Execute("UPDATE items SET data='{\"kind\":\"text\"}' WHERE id='i'");
        await Assert.ThrowsAsync<ProtocolException>(() => Projection.Rebuild(db));
        Assert.Equal(after, await Rows());
        await Schema.Verify(db, test.Settings, catalog: true);
        Assert.Equal(1, await db.Value<long>("SELECT count(*) FROM fragments WHERE normal LIKE '%ovedp%'"));
    }
}
