using AngleSharp.Dom;
using AngleSharp.Html.Dom;
using AngleSharp.Html.Parser;

namespace NoteSense.Converter.Cli;

internal sealed class Html(Content content)
{
    private static readonly HashSet<string> Targets = new("h1 h2 h3 h4 h5 h6 div p section article main header footer pre ul ol li blockquote img table tr th td".Split(' '), StringComparer.Ordinal);
    public List<Part> Parse(string text)
    {
        // No browsing context, loader, CSS engine or script engine. Count even
        // discarded subtrees and template contents before accepting the tree.
        var parser = new HtmlParser(new HtmlParserOptions { IsScripting = false, MaximumDepth = 65 });
        using var dom = parser.ParseDocument(text);
        void Count(INode node, int depth)
        {
            content.Count(depth);
            foreach (var child in node.ChildNodes) Count(child, depth + 1);
            if (node is IHtmlTemplateElement template) Count(template.Content, depth + 1);
        }
        Count(dom, 0);
        return Children(dom);
    }

    private List<Part> Children(INode parent)
    {
        var output = new List<Part>();
        foreach (var node in parent.ChildNodes)
        {
            if (node is IText text) output.Add(Part.Literal(text.Data));
            if (node is IElement element) Add(element, output);
        }
        return output;
    }

    private void Add(IElement element, List<Part> output)
    {
        string tag = element.LocalName;
        string? key = element.GetAttribute("data-id");
        void Declare(Part? part) => content.Anchor(key, Targets.Contains(tag) ? part : null);
        if (element.Attributes.Any(a => a.Name.StartsWith("on", StringComparison.OrdinalIgnoreCase) ||
            a.Name is "href" or "srcset" or "action" or "background" or "formaction" or "srcdoc" or "poster"))
            content.Warn("Removed a link, resource reference or interactive attribute.");
        if (tag is "script" or "style" or "link" or "base" or "meta" or "title" or "template" or "noscript")
        {
            if (tag is not ("title" or "meta")) content.Warn("Discarded non-printable markup.");
            Declare(null);
            return;
        }
        // Reject content whose measurement or chart could disappear in a passive rendition.
        Require(element.NamespaceUri == "http://www.w3.org/1999/xhtml" && !element.HasAttribute("hidden")
            && tag is not ("svg" or "math" or "canvas" or "iframe" or "object" or "embed" or "audio" or "video" or "input"
                or "form" or "button" or "select" or "textarea" or "portal" or "source" or "frame" or "frameset" or "picture"),
            "markup", 422, "file");
        if (tag == "head") { Children(element); return; }
        var style = Styles.Read(element, content);
        if (tag is "html" or "body")
        {
            Declare(null);
            var inner = Children(element);
            if (style == new Style()) output.AddRange(inner);
            else output.Add(new Part("flow", inner, style));
            return;
        }
        if (tag == "img")
        {
            var image = content.Image(element.GetAttribute("src"), element.GetAttribute("alt") ?? "", style);
            Declare(image);
            output.Add(image);
            return;
        }
        if (tag is "br" or "hr" or "col" or "colgroup")
        {
            Declare(null);
            if (tag == "br") output.Add(new Part("break"));
            if (tag == "hr") content.Warn("Omitted a horizontal rule.");
            return;
        }
        if (tag is "td" or "th")
            Require(element.GetAttribute("rowspan") is null or "1" && element.GetAttribute("colspan") is null or "1", "table", 422, "file");
        var children = Children(element);
        if (tag is "tbody" or "thead" or "tfoot")
        {
            Declare(null);
            foreach (var row in children.Where(c => c.Kind == "row"))
                row.Style = row.Style.Inherit(style) with
                {
                    Fill = row.Style.Fill ?? style.Fill,
                    Height = row.Style.Height ?? style.Height,
                    Border = row.Style.Border ?? style.Border,
                    Edge = row.Style.Edge ?? style.Edge
                };
            output.AddRange(children);
            return;
        }
        Part part;
        if (tag == "table")
        {
            Require(children.All(p => p.Kind is "row" or "paragraph" || !p.Visible), "table", 422, "file");
            var rows = children.Where(p => p.Kind == "row").ToList();
            Require(rows.Count > 0 && rows[0].Children.Count is > 0 and <= 256);
            int count = rows[0].Children.Count;
            Require(rows.All(r => r.Children.Count == count), "table", 422, "file");
            part = new("table", rows, style);
            foreach (var col in element.Children.Where(e => e.LocalName == "colgroup").SelectMany(e => e.Children).Where(e => e.LocalName == "col"))
            {
                Require(int.TryParse(col.GetAttribute("span") ?? "1", out int span) && span > 0 && span <= count - part.Columns.Count);
                part.Columns.AddRange(Enumerable.Repeat(Styles.Read(col, content).Width, span));
            }
            output.AddRange(children.Where(p => p.Kind == "paragraph"));
        }
        else if (tag == "tr")
        {
            Require(children.All(p => p.Kind == "cell" || !p.Visible));
            part = new("row", children.Where(p => p.Kind == "cell").ToList(), style);
        }
        else
        {
            string kind = tag switch
            {
                "h1" or "h2" or "h3" or "h4" or "h5" or "h6" => "heading",
                "td" or "th" => "cell",
                "p" or "pre" or "caption" => "paragraph",
                "li" => "item",
                "blockquote" => "quote",
                _ => Targets.Contains(tag) || tag == "address" || !children.All(c => c.Inline) ? "flow" : "inline"
            };
            if (tag is "ul" or "ol")
            {
                if (!long.TryParse(element.GetAttribute("start"), out long start) || start is < -SafeInteger or > SafeInteger) start = 1;
                foreach (var item in children.Where(n => n.Kind == "item")) item.Marker = tag == "ul" ? "•" : (start++) + ".";
            }
            if (!Targets.Contains(tag) && tag is not ("address" or "caption" or "a" or "b" or "i" or "em" or "strong" or "u" or "del" or "s"
                or "strike" or "sub" or "sup" or "span" or "font" or "code" or "small"))
                content.Warn("Retained only the printable contents of unsupported markup.");
            part = new(kind, children, style);
        }
        Declare(part);
        output.Add(part);
    }
}
