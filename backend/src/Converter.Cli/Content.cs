using System.Text.RegularExpressions;
using System.Text;

namespace NoteSense.Converter.Cli;

internal record Width(double Amount, bool Percent = false)
{
    public double Of(double basis) => Percent ? basis * Amount / 100 : Amount;
}

internal record Style
{
    public Width? Width { get; set; }
    public double? Height { get; set; }
    public double? Padding { get; set; }
    public double? Border { get; set; }
    public string? Edge { get; set; }
    public string? Fill { get; set; }
    public double? Size { get; set; }
    public string? Align { get; set; }
    public string? Colour { get; set; }
    public string? Script { get; set; }
    public bool? Bold { get; set; }
    public bool? Italic { get; set; }
    public bool? Mono { get; set; }
    public bool? Preserve { get; set; }
    public bool? Underline { get; set; }
    public bool? Strike { get; set; }

    public static Style Heading(int level) => new() { Bold = true, Size = level switch { 1 => 32, 2 => 26, 3 => 22, 4 => 20, 5 => 18, _ => 16 } };
    public Style Inherit(Style parent, bool inline = false) => new()
    {
        Bold = Bold ?? parent.Bold,
        Italic = Italic ?? parent.Italic,
        Mono = Mono ?? parent.Mono,
        Size = Size ?? parent.Size,
        Colour = Colour ?? parent.Colour,
        Align = Align ?? parent.Align,
        Underline = Underline ?? parent.Underline,
        Strike = Strike ?? parent.Strike,
        Script = Script ?? parent.Script,
        Preserve = Preserve ?? parent.Preserve,
        Fill = inline ? Fill ?? parent.Fill : null
    };
}

internal sealed class Part(string kind, List<Part>? children = null, Style? style = null)
{
    public string Kind => kind;
    public List<Part> Children { get; } = children ?? [];
    public Style Style { get; set; } = style ?? new();
    public string? Key { get; set; }
    public string Text { get; init; } = "";
    public Asset? Image { get; set; }
    public string? Marker { get; set; }
    public List<Width?> Columns { get; } = [];
    public bool Inline => Kind is "inline" or "text" or "break" or "image";
    public static Part Literal(string text, Style? style = null) => new("text", style: style) { Text = text };
    public bool Visible => Kind is "image" or "cell" || !string.IsNullOrWhiteSpace(Text) || Children.Any(n => n.Visible);
    public IEnumerable<string> Chunks(bool preserve)
    {
        Require(Text.Length <= 1_000_000);
        return Regex.Matches(Text, preserve ? @"[^\n]+|\n" : @"[^ \t\r\n\f]+|[ \t\r\n\f]+", RegexOptions.NonBacktracking)
            .Select(match => match.Value);
    }
    public static bool White(string part) => part[0] is ' ' or '\t' or '\n' or '\r' or '\f';
}

internal sealed class Content
{
    public List<Part> Blocks { get; private set; } = [];
    public List<Asset> Assets { get; } = [];
    public List<string> Warnings { get; } = [];
    private readonly Dictionary<string, Part?> anchors = new(StringComparer.Ordinal);
    private int nodes, pixels;
    public void Count(int depth)
    {
        Require(++nodes <= 50000 && depth <= 64, "structure", 422, "file");
    }

    public void Warn(string message)
    {
        if (Warnings.Count < 100 && !Warnings.Contains(message)) Warnings.Add(message);
    }

    public void Anchor(string? key, Part? part)
    {
        if (key == null) return;
        if (string.IsNullOrWhiteSpace(key) || key.Length > 256) { Warn("Ignored an invalid anchor."); return; }
        if (anchors.TryGetValue(key, out var first))
        {
            if (first != null) first.Key = null;
            anchors[key] = null;
            Warn("Ignored a duplicate anchor.");
        }
        else
        {
            anchors[key] = part;
            if (part != null) part.Key = key;
            else Warn("Ignored an anchor without an immediate supported target.");
        }
    }

    public Part Image(string? source, string alt, Style? style = null)
    {
        Require(alt.Length <= 1024 && !string.IsNullOrWhiteSpace(source), "image", 422, "file");
        var asset = Images.Decode(source, Assets.Count, ref pixels);
        Assets.Add(asset);
        return new Part("image", style: style) { Text = alt, Image = asset };
    }

    public static Content Read(byte[] source, string format)
    {
        Require(source.Length is > 0 and <= Converted.MaxSourceBytes, "size", 422, "file");
        string text = new UTF8Encoding(false, true).GetString(source).TrimStart('\uFEFF').ReplaceLineEndings("\n");
        Require(!string.IsNullOrWhiteSpace(text) && !text.Contains('\0'), "text", 422, "file");
        var content = new Content();
        content.Blocks = format switch
        {
            "html" => new Html(content).Parse(text),
            "markdown" => new MarkdownSource(content).Parse(text),
            _ => throw new ProtocolException("unsupported", 415, "file")
        };
        Require(content.Blocks.Any(n => n.Visible), "empty", 422, "file");
        return content;
    }
}
