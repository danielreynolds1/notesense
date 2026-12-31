using System.Globalization;
using System.Text.RegularExpressions;
using AngleSharp.Dom;

namespace NoteSense.Converter.Cli;

internal static class Styles
{
    private static readonly Dictionary<string, string> Colours = new()
    {
        ["black"] = "#000000",
        ["white"] = "#ffffff",
        ["red"] = "#ff0000",
        ["blue"] = "#0000ff",
        ["green"] = "#008000",
        ["yellow"] = "#ffff00",
        ["gray"] = "#808080",
        ["grey"] = "#808080",
        ["silver"] = "#c0c0c0",
        ["navy"] = "#000080",
        ["maroon"] = "#800000",
        ["purple"] = "#800080",
        ["teal"] = "#008080",
        ["olive"] = "#808000",
        ["lime"] = "#00ff00",
        ["aqua"] = "#00ffff",
        ["fuchsia"] = "#ff00ff",
        ["orange"] = "#ffa500",
        ["transparent"] = "#00000000"
    };
    private static string? Colour(string value)
    {
        if (value.StartsWith('#') && value.Length is 4 or 7 or 9 && value.Skip(1).All(char.IsAsciiHexDigit))
            return value.Length == 4 ? "#" + string.Concat(value.Skip(1).Select(c => new string(c, 2))) : value;
        if (value.StartsWith("rgb(", StringComparison.Ordinal) && value.EndsWith(')'))
        {
            string[] parts = value[4..^1].Split(',');
            if (parts.Length == 3 && parts.All(p => byte.TryParse(p, CultureInfo.InvariantCulture, out _)))
                return "#" + string.Concat(parts.Select(p => byte.Parse(p, CultureInfo.InvariantCulture).ToString("x2", CultureInfo.InvariantCulture)));
        }
        return Colours.GetValueOrDefault(value);
    }
    private static double Size(string value, double max = 16384)
    {
        var m = Regex.Match(value, @"^([0-9]{1,6}(?:\.[0-9]{1,6})?)(px|pt)?$");
        Require(m.Success);
        var size = double.Parse(m.Groups[1].Value, CultureInfo.InvariantCulture) * (m.Groups[2].Value == "pt" ? 4.0 / 3 : 1);
        Require(size <= max);
        return size;
    }

    public static Style Read(IElement element, Content content)
    {
        var style = element.LocalName switch
        {
            "h1" or "h2" or "h3" or "h4" or "h5" or "h6" => Style.Heading(element.LocalName[1] - '0'),
            "b" or "strong" or "th" => new Style { Bold = true },
            "em" or "i" => new Style { Italic = true },
            "u" => new Style { Underline = true },
            "s" or "del" or "strike" => new Style { Strike = true },
            "sub" or "sup" => new Style { Script = element.LocalName },
            "pre" => new Style { Mono = true, Preserve = true },
            "code" => new Style { Mono = true },
            "small" => new Style { Size = 13 },
            _ => new Style()
        };
        void Set(string name, string raw)
        {
            string v = raw.Trim().ToLowerInvariant();
            if (v.Length > 512 || v.Contains("url", StringComparison.Ordinal) || v.IndexOfAny(['\\', '{', '}', '@']) >= 0)
            {
                content.Warn("Ignored an unsupported style."); return;
            }
            switch (name)
            {
                case "width":
                    bool percent = v.EndsWith('%');
                    style.Width = new(percent ? Size(v[..^1], 100) : Size(v), percent);
                    Require(style.Width.Amount > 0);
                    return;
                case "height": case "min-height": style.Height = Size(v); Require(style.Height > 0); return;
                case "padding": style.Padding = Size(v, 128); return;
                case "border":
                case "border-width":
                    var parts = v.Split(' ', StringSplitOptions.RemoveEmptyEntries);
                    Require(parts.Length != 0);
                    style.Border = v == "none" ? 0 : Size(parts[0], 16);
                    style.Edge = Colour(parts[^1]) ?? style.Edge;
                    return;
                case "background": case "background-color": style.Fill = Colour(v); if (style.Fill != null) return; break;
                case "border-color": style.Edge = Colour(v); if (style.Edge != null) return; break;
                case "color":
                    style.Colour = Colour(v);
                    Require(style.Colour?.Length is not 9 || style.Colour.EndsWith("ff", StringComparison.Ordinal));
                    if (style.Colour != null) return;
                    break;
                case "font-size": style.Size = Size(v, 144); Require(style.Size >= 4); return;
                case "font-weight": style.Bold = v == "bold" || (int.TryParse(v, out int n) && n >= 600); return;
                case "font-style": style.Italic = v is "italic" or "oblique"; return;
                case "font-family":
                    string font = v.Split(',')[0].Trim().Trim('\'', '"');
                    style.Mono = font is "monospace" or "courier" or "courier new" or "consolas" or "noto sans mono";
                    if (font is not ("noto sans" or "sans-serif" or "monospace" or "noto sans mono"))
                        content.Warn("Substituted a bundled Noto font.");
                    return;
                case "text-align" when v is "left" or "right" or "center": style.Align = v; return;
                case "text-decoration":
                case "text-decoration-line":
                    style.Underline = v.Contains("underline", StringComparison.Ordinal);
                    style.Strike = v.Contains("line-through", StringComparison.Ordinal);
                    return;
                case "vertical-align" when v is "super" or "sub": style.Script = v == "super" ? "sup" : "sub"; return;
                case "white-space" when v is "pre" or "pre-wrap" or "normal": style.Preserve = v != "normal"; return;
                case "border-collapse" when v == "collapse": return;
                case "display" when v == "none": case "visibility" when v == "hidden": case "opacity": throw new ProtocolException("visibility", 422, "file");
            }
            content.Warn("Ignored an unsupported style.");
        }
        foreach (var key in new[] { "width", "height", "align", "bgcolor", "border", "color" })
            if (element.GetAttribute(key) is { } v) Set(key switch { "align" => "text-align", "bgcolor" => "background", _ => key }, v);
        foreach (var rule in (element.GetAttribute("style") ?? "").Split(';', StringSplitOptions.RemoveEmptyEntries))
        {
            int colon = rule.IndexOf(':');
            if (colon > 0) Set(rule[..colon].Trim().ToLowerInvariant(), rule[(colon + 1)..]);
            else if (!string.IsNullOrWhiteSpace(rule)) content.Warn("Ignored an invalid style.");
        }
        return style;
    }
}
