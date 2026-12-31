namespace NoteSense.Domain;

// Validate the stored v1 geometry and ProseMirror document before it crosses
// either the save or the recovery boundary. Never accept computed stroke bounds.
public sealed record Annotation(string Id, string Kind, Bounds Bounds, string? Reference, string? Key, Obj Data)
{
    private static readonly HashSet<string> Colours = new(StringComparer.OrdinalIgnoreCase)
    {
        "black","silver","gray","white","maroon","red","purple","fuchsia",
        "green","lime","olive","yellow","navy","blue","teal","aqua"
    };
    private static bool Hex(string colour) =>
        colour.Length == 7 && colour[0] == '#' && colour.Skip(1).All(char.IsAsciiHexDigit);

    private static Bounds Stroke(Obj item)
    {
        item.Fields("id kind brush points", "binding");
        var brush = item["brush"].Fields("tool colour width opacity");
        Require(brush["tool"].Str() is "pen" or "highlighter", "unsupported");
        string colour = brush["colour"].Str();
        Require(Hex(colour) || (colour.All(char.IsAsciiLetter) && Colours.Contains(colour)));
        double width = brush["width"].Number();
        Require(width > 0 && brush["opacity"].Number() is > 0 and <= 1);
        double left = double.MaxValue, right = double.MinValue, top = double.MaxValue, bottom = double.MinValue;
        foreach (var node in item["points"].ArrayOf(1))
        {
            var point = node.Fields("x y");
            double x = point["x"].Number(), y = point["y"].Number();
            left = Math.Min(left, x);
            right = Math.Max(right, x);
            top = Math.Min(top, y);
            bottom = Math.Max(bottom, y);
        }
        double r = width / 2;
        Require(double.IsFinite(left - r) && double.IsFinite(right + r) && double.IsFinite(top - r) && double.IsFinite(bottom + r));
        return new(left - r, top - r, right + r, bottom + r);
    }

    private static void Inline(Node? node, ref bool printable)
    {
        var inline = node.Fields("type", "marks text");
        string kind = inline["type"].Str();
        if (kind == "text")
        {
            var text = inline["text"].Str();
            Require(text.Length > 0);
            printable |= UnicodeText.Trim(text).Length > 0;
        }
        else
        {
            Require(kind == "hard_break", "unsupported");
            Require(!inline.ContainsKey("text"));
        }
        if (!inline.ContainsKey("marks")) return;
        var marks = inline["marks"].ArrayOf(0, 5);
        var seen = new HashSet<string>();
        foreach (var value in marks)
        {
            var mark = value.Fields("type", "attrs");
            var type = mark["type"].Str();
            Require(seen.Add(type));
            switch (type)
            {
                case "bold" or "italic" or "underline": mark.Fields("type"); break;
                case "colour": Require(Hex(mark["attrs"].Fields("colour")["colour"].Str())); break;
                case "size": Require(mark["attrs"].Fields("size")["size"].Number() is >= 8 and <= 96); break;
                default: throw new ProtocolException("unsupported");
            }
        }
    }

    private static void Blocks(Arr blocks, ref bool printable, bool listItem = false)
    {
        for (int i = 0; i < blocks.Count; i++)
        {
            var block = blocks[i].Fields("type", "attrs content");
            string kind = block["type"].Str();
            Require(!listItem || i > 0 || kind == "paragraph");
            if (kind is "paragraph" or "heading")
            {
                var attrs = block["attrs"].Fields(kind == "heading" ? "align level" : "align");
                Require(attrs["align"].Str() is "left" or "right" or "center" or "justify");
                if (kind == "heading") attrs["level"].ReadInteger(1, 6);
                if (block.ContainsKey("content"))
                    foreach (var child in block["content"].ArrayOf()) Inline(child, ref printable);
                continue;
            }
            Require(kind is "ordered_list" or "bullet_list", "unsupported");
            if (kind == "ordered_list")
            {
                double n = block["attrs"].Fields("order")["order"].Number();
                Require(n == Math.Truncate(n) && Math.Abs(n) <= SafeInteger);
            }
            else Require(!block.ContainsKey("attrs"));
            foreach (var entry in block["content"].ArrayOf(1))
            {
                var child = entry.Fields("type content");
                Require(child["type"].Str() == "list_item");
                Blocks(child["content"].ArrayOf(1), ref printable, true);
            }
        }
    }

    private static Bounds Text(Obj item)
    {
        item.Fields("kind version id bounds doc", "binding");
        Require(item["version"].ReadInteger(1) == 1, "unsupported");
        var raw = item["bounds"].Fields("left top right bottom");
        var b = new Bounds(raw["left"].Number(), raw["top"].Number(), raw["right"].Number(), raw["bottom"].Number());
        Require(b.Left < b.Right && b.Top < b.Bottom && double.IsFinite(b.Right - b.Left) && double.IsFinite(b.Bottom - b.Top));
        var doc = item["doc"].Fields("type content");
        Require(doc["type"].Str() == "doc");
        bool printable = false;
        Blocks(doc["content"].ArrayOf(1), ref printable);
        Require(printable);
        return b;
    }

    public static Annotation ParseItem(Node? raw, string layer)
    {
        Require(raw is Obj);
        var item = (Obj)raw;
        string id = item["id"].Key(), kind = item["kind"].Str();
        Require(id.StartsWith(layer + "_", StringComparison.Ordinal));
        var bounds = kind switch
        {
            "text" => Text(item),
            "stroke" => Stroke(item),
            _ => throw new ProtocolException("unsupported")
        };
        if (!item.ContainsKey("binding")) return new(id, kind, bounds, null, null, item);
        var binding = item["binding"].Fields("reference key");
        var key = binding["key"].Str();
        Require(key.Length <= 256 && UnicodeText.Trim(key).Length > 0);
        return new(id, kind, bounds, binding["reference"].Key(), key, item);
    }

    public void CheckPlacement(Bounds region)
    {
        double x = Bounds.Left / 2 + Bounds.Right / 2, y = Bounds.Top / 2 + Bounds.Bottom / 2;
        double u = (x - region.Left) / (region.Right - region.Left);
        double v = (y - region.Top) / (region.Bottom - region.Top);
        Require(double.IsFinite(Math.Abs(u) * 16448 + Math.Abs(x)) && double.IsFinite(Math.Abs(v) * 5_000_000 + Math.Abs(y)));
    }
}
