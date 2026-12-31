using Xunit;

namespace NoteSense.Domain.Tests;

public class UnicodeTextTests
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
        Assert.Throws<ProtocolException>(() => UnicodeText.Excerpt(text, UnicodeText.Fold(text), "absent"));
    }
}
