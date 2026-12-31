using Xunit;

namespace NoteSense.Tests;

public class ProjectionTests
{
    [Fact]
    public void EditorCaseMappingsAreDistinctFromLayerNames()
    {
        var path = Path.Combine(AppContext.BaseDirectory, "fixtures", "fold.json");
        var cases = JsonSerializer.Deserialize<string[][]>(File.ReadAllText(path))!;
        foreach (var row in cases)
        {
            Assert.Equal(row[1], UnicodeText.Fold(row[0]));
            Assert.Equal(row[2], UnicodeText.LayerKey("\ufeff " + row[0] + "\t"));
        }
        Assert.NotEqual(UnicodeText.LayerKey("ß"), UnicodeText.LayerKey("SS"));
        Assert.Equal("background", UnicodeText.LayerKey("  BACKGROUND "));
    }

    [Fact]
    public void ExcerptsMapExpandedAndComposedMatchesBackToIntactGraphemes()
    {
        string text = new string('ß', 115) + "A👷🏽‍♀️ Straße Cafe\u0301 " + new string('z', 204);
        foreach (var q in new[] { "strasse", "é", "👷", "FE\u0301" })
        {
            var snippet = UnicodeText.Excerpt(text, UnicodeText.Fold(text), UnicodeText.Fold(q));
            Assert.StartsWith("…", snippet);
            Assert.EndsWith("…", snippet);
            Assert.InRange(snippet.Length, 1, 160);
            Assert.Contains("A👷🏽‍♀️ Straße Cafe\u0301", snippet);
        }
        Assert.Throws<Fault>(() => UnicodeText.Excerpt(text, UnicodeText.Fold(text), "absent"));
    }

    private static Node Text(string id, string first) => Parse($$$"""
        {"kind":"text","id":"{{{id}}}","doc":{"type":"doc","content":[
          {"type":"ordered_list","content":[{"type":"list_item","content":[{"type":"paragraph","content":[
            {"type":"text","text":"{{{first}}}"},{"type":"text","text":"phin","marks":[{"type":"strong"}]},
            {"type":"hard_break"},{"type":"text","text":"Straße"}]}]}]}]}}
        """);

    [PostgresFact]
    public async Task IncrementalAndBulkAreEquivalentAndTransactional()
    {
        await using var test = await TestDatabase.Create();
        await using var db = await test.Open();
        await StorageTests.Reports(db);
        var original = Text("i", "Dol");
        var other = Text("j", "Kept");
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
        var updated = Text("i", "Moved");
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
        await Assert.ThrowsAsync<Fault>(() => Projection.Rebuild(db));
        Assert.Equal(after, await Rows());
        await Schema.Verify(db, test.Settings, catalog: true);
        Assert.Equal(1, await db.Value<long>("SELECT count(*) FROM fragments WHERE normal LIKE '%ovedp%'"));
    }
}
