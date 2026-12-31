using Markdig.Extensions.Tables;
using Markdig.Parsers;
using Markdig.Syntax.Inlines;
using Markdig.Syntax;
using Markdig;

namespace NoteSense.Converter.Cli;

internal sealed class MarkdownSource(Content content)
{
    private sealed class Anchor(BlockParser parser, string key) : LeafBlock(parser)
    {
        public string Key => key;
    }

    // A flow construct leaves escaped text, inline code and fenced blocks to
    // the CommonMark parsers. It cannot turn a literal marker into an anchor.
    private sealed class Marker : BlockParser
    {
        public Marker() => OpeningCharacters = ['{'];
        public override BlockState TryOpen(BlockProcessor processor)
        {
            if (processor.IsCodeIndent) return BlockState.None;
            var line = processor.Line.ToString().TrimEnd(' ', '\t');
            if (!line.StartsWith("{#", StringComparison.Ordinal) || !line.EndsWith('}') ||
                line[2..^1].AsSpan().IndexOfAny('{', '}') >= 0) return BlockState.None;
            processor.NewBlocks.Push(new Anchor(this, line[2..^1]) { Line = processor.LineIndex, Column = processor.Column });
            return BlockState.BreakDiscard;
        }
    }

    public List<Part> Parse(string text)
    {
        var builder = new MarkdownPipelineBuilder { MaximumNestingDepth = 64 };
        builder.UsePipeTables();
        builder.BlockParsers.Insert(0, new Marker());
        var tree = Markdown.Parse(text, builder.Build());
        return Children(tree, 1);
    }

    private List<Part> Children(IEnumerable<Block> nodes, int depth)
    {
        List<Part> output = [];
        Anchor? pending = null;
        foreach (var node in nodes)
        {
            content.Count(depth);
            Part? part = node switch
            {
                Anchor or LinkReferenceDefinitionGroup or LinkReferenceDefinition => null,
                CodeBlock code => new("paragraph", [Part.Literal(code.Lines.ToString())], new() { Preserve = true, Mono = true }),
                HtmlBlock html => Raw(html.Lines.ToString()),
                ParagraphBlock paragraph => Paragraph(Inlines(paragraph.Inline, depth + 1)),
                HeadingBlock heading => new("heading", Inlines(heading.Inline, depth + 1), Style.Heading(heading.Level)),
                QuoteBlock quote => new("quote", Children(quote, depth + 1)),
                ListBlock list => Items(list, depth),
                ListItemBlock item => new("item", Children(item, depth + 1)),
                Table table => Grid(table, depth),
                TableRow row => new("row", Children(row, depth + 1)),
                TableCell cell => new("cell", Cells(cell, depth + 1)),
                ThematicBreakBlock => Rule(),
                _ => throw new ProtocolException("markup", 422, "file")
            };
            if (pending != null)
            {
                bool supported = node is ParagraphBlock or HeadingBlock or ListBlock or QuoteBlock or Table;
                content.Anchor(pending.Key, node.Line == pending.Line + 1 && supported ? part : null);
            }
            pending = node as Anchor;
            if (part != null) output.Add(part);
        }
        if (pending != null) content.Anchor(pending.Key, null);
        return output;
    }

    private Part? Rule() { content.Warn("Omitted a horizontal rule."); return null; }
    private Part Raw(string text)
    {
        content.Warn("Raw HTML in Markdown is shown as literal text.");
        return Part.Literal(text, new() { Preserve = true });
    }
    private static Part Paragraph(List<Part> parts) => parts is [{ Kind: "image" }] ? parts[0] : new("paragraph", parts);
    private Part Items(ListBlock list, int depth)
    {
        var children = Children(list, depth + 1);
        int n = int.TryParse(list.OrderedStart, out int start) ? start : 1;
        foreach (var item in children) item.Marker = list.IsOrdered ? (n++) + "." : "•";
        return new("flow", children);
    }

    private Part Grid(Table table, int depth)
    {
        int n = table.ColumnDefinitions.Count;
        Require(n is > 0 and <= 256 && table.Count <= 50000 / n, "table", 422, "file");
        var rows = Children(table, depth + 1);
        for (int i = 0; i < rows.Count; i++)
        {
            var cells = rows[i].Children;
            Require(cells.Count <= n);
            while (cells.Count < n) cells.Add(new("cell"));
            for (int column = 0; column < n; column++)
                cells[column].Style = new Style { Bold = i == 0, Align = table.ColumnDefinitions[column].Alignment?.ToString().ToLowerInvariant() ?? "left" };
        }
        return new("table", rows);
    }
    private List<Part> Cells(TableCell cell, int depth)
    {
        Require(cell.Count <= 1);
        if (cell.Count == 0) return [];
        Require(cell[0] is ParagraphBlock);
        return Inlines(((ParagraphBlock)cell[0]).Inline, depth + 1);
    }
    private List<Part> Inlines(ContainerInline? source, int depth)
    {
        List<Part> result = [];
        if (source == null) return result;
        var literals = new System.Text.StringBuilder();
        void Flush()
        {
            if (literals.Length > 0) result.Add(Part.Literal(literals.ToString()));
            literals.Clear();
        }
        foreach (var node in source)
        {
            content.Count(depth);
            Part next = node switch
            {
                LiteralInline literal => Part.Literal(literal.Content.ToString()),
                HtmlEntityInline entity => Part.Literal(entity.Transcoded.ToString()),
                LineBreakInline line => line.IsHard ? new("break") : Part.Literal("\n"),
                CodeInline code => Part.Literal(code.Content, new() { Preserve = true, Mono = true }),
                HtmlInline html => Raw(html.Tag),
                EmphasisInline span => new("inline", Inlines(span, depth + 1), span.DelimiterCount == 2
                    ? new() { Bold = true } : new() { Italic = true }),
                LinkInline link => Link(link, depth),
                AutolinkInline auto => Part.Literal(auto.Url),
                _ => throw new ProtocolException("markup", 422, "file")
            };
            if (node is LiteralInline or HtmlEntityInline) literals.Append(next.Text);
            else { Flush(); result.Add(next); }
        }
        Flush();
        return result;
    }
    private Part Link(LinkInline link, int depth)
    {
        var label = Inlines(link, depth + 1);
        if (link.IsImage)
        {
            static string Words(Part node) => node.Text + string.Concat(node.Children.Select(Words));
            return content.Image(link.Url, string.Concat(label.Select(Words)));
        }
        content.Warn("Kept link labels without navigation.");
        return new("inline", label);
    }
}
