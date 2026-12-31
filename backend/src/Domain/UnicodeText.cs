using System.Globalization;
using System.Text;

namespace NoteSense.Domain;

public static class UnicodeText
{
    private static readonly Dictionary<int, string> Folding = [], Lower = [];
    private static readonly HashSet<int> Cased = [], Ignorable = [];
    static UnicodeText()
    {
        using var stream = typeof(UnicodeText).Assembly.GetManifestResourceStream(typeof(UnicodeText), "Unicode.txt")!;
        using var table = new StreamReader(stream);
        static int Hex(string s) => int.Parse(s, NumberStyles.HexNumber, CultureInfo.InvariantCulture);
        static string Decode(string s) => string.Concat(s.Split(',').Select(n => char.ConvertFromUtf32(Hex(n))));
        while (table.ReadLine() is { } row)
        {
            if (row.StartsWith('#')) continue;
            var fields = row.Split(' ');
            if (fields[0] is "cased" or "ignorable")
            {
                var range = fields[0] == "cased" ? Cased : Ignorable;
                range.UnionWith(Enumerable.Range(Hex(fields[1]), Hex(fields[2]) - Hex(fields[1]) + 1));
            }
            else
            {
                int scalar = Hex(fields[0]);
                Folding[scalar] = Decode(fields[1]);
                Lower[scalar] = Decode(fields[2]);
            }
        }
    }

    public static string Fold(string text)
    {
        if (Ascii.IsValid(text)) return text.ToLowerInvariant();
        var result = new StringBuilder(text.Length);
        foreach (var rune in text.Normalize(NormalizationForm.FormC).EnumerateRunes())
        {
            if (Folding.TryGetValue(rune.Value, out var mapped)) result.Append(mapped);
            else result.Append(rune);
        }
        return result.ToString().Normalize(NormalizationForm.FormC);
    }

    // ECMAScript trim includes the byte order mark and excludes NEL.
    public static string Trim(string text)
    {
        static bool Space(char c) => c == '\ufeff' || (char.IsWhiteSpace(c) && c != '\u0085');
        int start = 0, end = text.Length;
        while (start < end && Space(text[start])) start++;
        while (start < end && Space(text[end - 1])) end--;
        return text[start..end];
    }

    public static string LayerKey(string name)
    {
        name = Trim(name);
        if (Ascii.IsValid(name)) return name.ToLowerInvariant();
        var runes = name.EnumerateRunes().ToArray();
        bool HasCase(int i, int direction)
        {
            for (int p = i + direction; p >= 0 && p < runes.Length; p += direction)
                if (!Ignorable.Contains(runes[p].Value)) return Cased.Contains(runes[p].Value);
            return false;
        }
        var result = new StringBuilder();
        for (int i = 0; i < runes.Length; i++)
        {
            int n = runes[i].Value;
            if (n == 0x03a3 && HasCase(i, -1) && !HasCase(i, 1)) result.Append('ς');
            else if (Lower.TryGetValue(n, out string? mapped)) result.Append(mapped);
            else result.Append(runes[i]);
        }
        return result.ToString();
    }

    // Match offsets are UTF-16 offsets into the folded form. Reconstruct
    // original grapheme boundaries only for the returned rows.
    public static string Excerpt(string display, string normal, string query)
    {
        int at = normal.IndexOf(query, StringComparison.Ordinal);
        Require(at >= 0, "unavailable");
        if (display.Length <= 160) return display;
        int start = at, end = at + query.Length;
        var boundaries = StringInfo.ParseCombiningCharacters(display);
        if (!Ascii.IsValid(display))
        {
            int folded = 0;
            bool found = false;
            for (int i = 0; i < boundaries.Length; i++)
            {
                int next = i + 1 == boundaries.Length ? display.Length : boundaries[i + 1];
                folded += Fold(display[boundaries[i]..next]).Length;
                if (!found && folded > at) { found = true; start = boundaries[i]; }
                if (folded >= at + query.Length) { end = next; break; }
            }
        }
        int Containing(int offset)
        {
            int index = Array.BinarySearch(boundaries, offset);
            return index >= 0 ? index : ~index - 1;
        }
        int left = boundaries[Containing(Math.Max(0, start - 44))];
        int last = Containing(Math.Min(display.Length - 1, Math.Min(start + 112, end + 44)));
        int right = last + 1 == boundaries.Length ? display.Length : boundaries[last + 1];
        if (right - left > 158) right = boundaries[Containing(left + 158)];
        return right <= left ? "…" : (left > 0 ? "…" : "") + display[left..right] + (right < display.Length ? "…" : "");
    }
}
