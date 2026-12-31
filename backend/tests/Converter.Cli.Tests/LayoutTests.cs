using System.Text;
using Xunit;

namespace NoteSense.Converter.Cli.Tests;

public partial class ConversionTests
{
    private static void CompareBox(Node? expected, Bounds actual, string label)
    {
        foreach (var (key, value) in new Dictionary<string, double> { ["left"] = actual.Left, ["top"] = actual.Top, ["right"] = actual.Right, ["bottom"] = actual.Bottom })
        {
            double reference = expected![key].Number();
            Assert.True(Math.Abs(value - reference) < .0001, $"{label} {key} expected {reference}, got {value}");
        }
    }
    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public void MatchEveryDrawingAndAnchor(bool markdown)
    {
        string format = markdown ? "markdown" : "html";
        var reference = Parse(File.ReadAllText(FileName("conversion.json")))[markdown ? "correction.md" : "bearing.html"]!;
        var expected = reference["layout"]!;
        var content = Content.Read(Source(markdown), format);
        using var typesetter = new PageLayout(content);
        var layout = typesetter.Render();
        var fragments = ReportConverter.Readable(content.Blocks, layout);
        Assert.Equal(reference["fragments"].ArrayOf().Select(n => n.Str()), fragments);
        Assert.Equal(expected["regions"].ArrayOf().Select(r => r!["key"].Str()), layout.Regions.Select(r => r.Key));
        CompareBox(expected["bounds"], layout.Bounds, "area");
        foreach (var pair in layout.Regions.Zip(expected["regions"].ArrayOf()))
            CompareBox(pair.Second!["bounds"], pair.First.Bounds, pair.First.Key);
        Assert.Equal(expected["drawings"].ArrayOf().Count, layout.Drawings.Count);
        foreach (var pair in layout.Drawings.Zip(expected["drawings"].ArrayOf()))
        {
            string kind = pair.Second!["kind"].Str();
            switch (pair.First)
            {
                case Picture picture:
                    Assert.Equal("image", kind);
                    Assert.Equal(pair.Second["alt"].Str(), picture.Alt);
                    break;
                case Rectangle rect:
                    Assert.Equal("rect", kind);
                    Assert.Equal(pair.Second["colour"].Str(), rect.Colour);
                    break;
                case Run run:
                    Assert.Equal("run", kind);
                    Assert.Equal(pair.Second["text"].Str(), run.Text);
                    Assert.Equal(pair.Second["colour"].Str(), run.Colour);
                    Assert.Equal(pair.Second["size"].Number(), run.Size);
                    break;
            }
            CompareBox(pair.Second["bounds"], pair.First.Bounds, pair.Second["text"]?.ToString() ?? kind);
        }
        var result = ReportConverter.Convert(Source(markdown), format);
        Assert.Equal(JsonSerializer.Serialize(layout, Json), JsonSerializer.Serialize(result.Layout, Json));
        Assert.NotEmpty(layout.Outlines);
        Assert.Contains(layout.Outlines, outline => outline.Count > 0);
    }

    private static Converted Native(string text, string format = "html") => ReportConverter.Convert(Encoding.UTF8.GetBytes(text), format);

    [Fact]
    public void ExactAmbiguousAndLiteralTargets()
    {
        var html = Native("""
            <p data-id="a">One</p><p data-id="a">Two</p>
            <p data-id="A">Dol<b>phin</b><br>next</p><p data-id=" spaced ">Space</p>
            <table><tr><td>first</td><td>second</td></tr></table>
            """);
        Assert.Equal(["A", " spaced "], html.Layout.Regions.Select(r => r.Key));
        Assert.Equal(["One", "Two", "Dolphin", "next", "Space", "first", "second"], html.Fragments);
        var md = Native("""
            {#immediate}
            # Value

            {#detached}

            Label

            \{#escaped}
            `{#inline}`

            ```
            {#inside}
            ```

            {#other}
            Word\
            next
            """, "markdown");
        Assert.Equal(["immediate", "other"], md.Layout.Regions.Select(r => r.Key));
        Assert.Contains("{#inside}", md.Fragments);
        Assert.Contains(md.Fragments, f => f.Contains("{#escaped}") && f.Contains("{#inline}"));
        Assert.Equal(["Word", "next"], md.Fragments.TakeLast(2));
        var changed = html with { Fragments = ["invented"] };
        Assert.Throws<ProtocolException>(() => changed.Validate(changed.Digest));
        var node = Read("<p>measurement</p>");
        Assert.Throws<ProtocolException>(() => ReportConverter.Readable(node.Blocks, html.Layout));
    }
}
