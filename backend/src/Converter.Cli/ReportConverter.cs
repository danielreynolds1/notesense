using System.Text;

namespace NoteSense.Converter.Cli;

public static class ReportConverter
{
    public static Converted Convert(byte[] source, string format)
    {
        try
        {
            var content = Content.Read(source, format);
            using var page = new PageLayout(content);
            var layout = page.Render();
            var report = new Converted(Converted.Current, Hash(source), layout, content.Assets,
                Readable(content.Blocks, layout), content.Warnings);
            report.Validate(report.Digest);
            return report;
        }
        catch (ProtocolException f) when (f.Status is 415 or 422) { throw; }
        catch (Exception e) when (e is not (OutOfMemoryException or OperationCanceledException))
        {
            throw new ProtocolException("conversion", 422, "file");
        }
    }

    // Walk the logical block tree independently against printable records.
    // Wrapped spaces may be absent, and a long token may span several runs.
    internal static List<string> Readable(List<Part> blocks, Layout layout)
    {
        var printed = layout.Drawings.Where(d => d is Run or Picture).ToArray();
        var fragments = new List<string>();
        var line = new StringBuilder();
        int cursor = 0;
        bool space = false;
        void Finish()
        {
            string text = line.ToString();
            if (!string.IsNullOrWhiteSpace(text)) fragments.Add(text);
            line.Clear();
            space = false;
        }
        void Gap()
        {
            if (!space) return;
            if (cursor < printed.Length && printed[cursor] is Run { Text: " " }) cursor++;
            if (line.Length > 0) line.Append(' ');
            space = false;
        }
        void Word(string word)
        {
            Gap();
            int offset = 0;
            while (offset < word.Length)
            {
                Require(cursor < printed.Length && printed[cursor] is Run);
                var text = ((Run)printed[cursor++]).Text;
                Require(text.Length > 0 && word.AsSpan(offset).StartsWith(text, StringComparison.Ordinal));
                offset += text.Length;
            }
            line.Append(word);
        }
        void Visit(Part part, bool inherited)
        {
            bool preserve = part.Style.Preserve ?? inherited;
            switch (part.Kind)
            {
                case "text":
                    foreach (string chunk in part.Chunks(preserve))
                    {
                        if (!preserve && Part.White(chunk)) space = true;
                        else if (chunk == "\n") Finish();
                        else Word(chunk.Replace("\t", "    ", StringComparison.Ordinal));
                    }
                    break;
                case "break": Finish(); break;
                case "image":
                    Gap();
                    Finish();
                    Require(cursor < printed.Length && printed[cursor++] is Picture p && p.Asset == part.Image!.Id && p.Alt == part.Text);
                    break;
                default:
                    if (!part.Inline) Finish();
                    if (part.Marker != null) { Word(part.Marker); Finish(); }
                    foreach (var child in part.Children) Visit(child, preserve);
                    if (!part.Inline) Finish();
                    break;
            }
        }
        foreach (var node in blocks) Visit(node, false);
        Finish();
        Require(cursor == printed.Length);
        return fragments;
    }
}
