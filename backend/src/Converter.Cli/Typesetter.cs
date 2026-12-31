using Meziantou.Framework.Fonts;
using Meziantou.Framework;

namespace NoteSense.Converter.Cli;

internal sealed record Piece(double Width, double Ascent, double Descent, Part? Image = null,
    string Text = "", double Size = 0, Style? Style = null, double[][]? Glyphs = null);

internal sealed class Typesetter : IDisposable
{
    private static readonly FontResourceLimits Limits = FontResourceLimits.Default;
    private static readonly PooledFontEnvironment Environment = new(Limits, 64 * 1024 * 1024);
    private static readonly FontFace[] Faces =
    [
        Load("noto-sans-latin-400-normal"), Load("noto-sans-latin-700-normal"),
        Load("noto-sans-latin-400-italic"), Load("noto-sans-latin-700-italic"),
        Load("noto-sans-mono-latin-400-normal")
    ];
    private static FontFace Load(string name)
    {
        using var stream = typeof(Typesetter).Assembly.GetManifestResourceStream(typeof(Typesetter), "Fonts." + name + ".woff2")
            ?? throw new InvalidOperationException("Missing bundled face.");
        return FontLoader.Load(stream, Environment).Single();
    }

    private sealed class Sink(double units) : OutlineSink
    {
        public Arr Path { get; } = [];
        public override void MoveTo(double x, double y) => Path.Add(new Arr("M", x / units, y / units));
        public override void LineTo(double x, double y) => Path.Add(new Arr("L", x / units, y / units));
        public override void QuadraticTo(double cx, double cy, double x, double y) =>
            Path.Add(new Arr("Q", cx / units, cy / units, x / units, y / units));
        public override void CubicTo(double a, double b, double c, double d, double x, double y) =>
            Path.Add(new Arr("C", a / units, b / units, c / units, d / units, x / units, y / units));
        public override void Close() => Path.Add(new Arr("Z"));
    }

    private readonly GlyphScratch scratch = new(Environment.CreateAllocator("report"));
    private readonly GlyphBuffer buffer = new(Limits);
    private readonly Dictionary<(int face, int glyph), int> registered = [];
    private readonly Dictionary<(int face, double size, string? script, string text), Piece> cache = [];
    public List<Arr> Outlines { get; } = [];
    private int commands, written;
    private int Register(int face, int glyph)
    {
        Require(glyph != 0, "glyph", 422, "file");
        if (registered.TryGetValue((face, glyph), out int index)) return index;
        var sink = new Sink(Faces[face].UnitsPerEm);
        var budget = new GlyphBudget(Limits);
        scratch.Reset();
        Faces[face].DecodeOutline(glyph, sink, scratch, ref budget);
        Require((commands += sink.Path.Count) <= 500_000);
        registered[(face, glyph)] = index = Outlines.Count;
        Outlines.Add(sink.Path);
        return index;
    }

    public Piece Measure(string text, Style style)
    {
        int n = style.Mono == true ? 4 : (style.Bold == true ? 1 : 0) + (style.Italic == true ? 2 : 0);
        var face = Faces[n];
        double normal = style.Size ?? 16, size = style.Script == null ? normal : normal * .75;
        var key = (n, size, style.Script, text);
        if (cache.TryGetValue(key, out var word)) return word with { Style = style };
        Require(text.Length is > 0 and <= 200_000);
        buffer.Clear();
        TextShaper.AddText(buffer, text);
        TextShaper.Shape(buffer, face, UnicodeScript.Latin, [], false, []);
        Require(buffer.Length is > 0 and <= 200_000);
        double x = 0, scale = size / face.UnitsPerEm;
        double shift = style.Script switch { "sub" => normal * .2, "sup" => -normal * .35, _ => 0 };
        var glyphs = new double[buffer.Length][];
        for (int i = 0; i < glyphs.Length; i++)
        {
            var pos = buffer.Positions[i];
            glyphs[i] = [Register(n, buffer.Info[i].Glyph), x + pos.XOffset * scale, shift - pos.YOffset * scale];
            x += pos.XAdvance * scale;
        }
        word = new(x, Math.Max(normal, face.HorizontalAscender * scale - shift), Math.Max(normal * .3, -face.HorizontalDescender * scale + shift),
            Text: text, Size: size, Style: style, Glyphs: glyphs);
        if (cache.Count < 4096 && text.Length <= 128) cache[key] = word;
        return word;
    }

    public void Paint(Piece word, double x, double baseline, Action<Drawing> draw)
    {
        Require((written += word.Glyphs!.Length) <= 200_000);
        var box = new Bounds(x, baseline - word.Ascent, x + word.Width, baseline + word.Descent);
        string colour = word.Style!.Colour ?? "#202337";
        if (word.Style.Fill != null && word.Width > 0) draw(new Rectangle(box, word.Style.Fill));
        draw(new Run(box, word.Text, word.Size, colour, word.Glyphs.Select(p => new[] { p[0], x + p[1], baseline + p[2] }).ToArray()));
        void Rule(double y) => draw(new Rectangle(box with { Top = y, Bottom = y + word.Size / 16 }, colour));
        if (word.Style.Underline == true && word.Width > 0) Rule(baseline + word.Size * .12);
        if (word.Style.Strike == true && word.Width > 0) Rule(baseline - word.Size * .3);
    }

    public void Dispose() => scratch.Dispose();
}
