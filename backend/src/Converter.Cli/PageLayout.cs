using System.Globalization;

namespace NoteSense.Converter.Cli;

internal sealed partial class PageLayout(Content content) : IDisposable
{
    private readonly Typesetter type = new();
    private readonly List<List<Drawing>> paint = [];
    private readonly List<Region> regions = [];
    private List<Drawing>? current;
    private int count;

    private void Draw(Drawing drawing)
    {
        Require(++count <= 400_000);
        if (current == null) paint.Add(current = []);
        current.Add(drawing);
    }

    private void Anchor(Part node, Bounds bounds)
    {
        if (node.Key == null) return;
        if (bounds.Right > bounds.Left && bounds.Bottom > bounds.Top) regions.Add(new(node.Key, bounds));
        else content.Warn("Ignored an anchor without a usable area.");
    }

    // Reserve background paint before laying out the children. Close all the
    // cells on a row only after the tallest measurement is known.
    private Action<Bounds, Style> Reserve(Part part)
    {
        var group = new List<Drawing>();
        paint.Add(group);
        current = null;
        return (bounds, style) =>
        {
            Anchor(part, bounds);
            if (bounds.Right <= bounds.Left || bounds.Bottom <= bounds.Top) return;
            if (style.Fill != null) group.Add(new Rectangle(bounds, style.Fill));
            if (style.Border is > 0)
            {
                string edge = style.Edge ?? "#98a0af";
                double t = style.Border.Value;
                group.Add(new Rectangle(bounds with { Bottom = bounds.Top + t }, edge));
                group.Add(new Rectangle(bounds with { Top = bounds.Bottom - t }, edge));
                group.Add(new Rectangle(bounds with { Right = bounds.Left + t }, edge));
                group.Add(new Rectangle(bounds with { Left = bounds.Right - t }, edge));
            }
            Require((count += group.Count) <= 400_000);
        };
    }

    private sealed class Lines(PageLayout layout, double left, double start, double available, Style basis)
    {
        private readonly List<Piece> pieces = [];
        private double width, top = start;
        private Style? space;
        private bool trailingBreak;

        public void Add(Part node, Style? parent = null)
        {
            var style = node.Style.Inherit(parent ?? basis, true);
            if (node.Kind == "inline") foreach (var child in node.Children) Add(child, style);
            else if (node.Kind == "break") Break();
            else if (node.Image is { } image)
            {
                double w = node.Style.Width?.Of(available) ?? (node.Style.Height is double h ? image.Width * h / image.Height : image.Width);
                double height = node.Style.Height ?? image.Height * w / image.Width;
                double scale = Math.Min(1, available / w);
                AddPiece(new(w * scale, height * scale, 0, node));
            }
            else if (node.Kind == "text")
            {
                foreach (var chunk in node.Chunks(style.Preserve == true))
                {
                    if (style.Preserve != true && Part.White(chunk)) { space = style; continue; }
                    if (chunk == "\n") { Break(); continue; }
                    string token = chunk.Replace("\t", "    ", StringComparison.Ordinal);
                    var word = layout.type.Measure(token, style);
                    if (word.Width <= available) { AddPiece(word); continue; }
                    var elements = StringInfo.GetTextElementEnumerator(token);
                    while (elements.MoveNext())
                    {
                        var cluster = layout.type.Measure(elements.GetTextElement(), style);
                        Require(cluster.Width <= available, "width", 422, "file");
                        AddPiece(cluster);
                    }
                }
            }
        }

        private void Break() { Flush(true); trailingBreak = true; }
        private void AddPiece(Piece piece)
        {
            var gap = space != null && pieces.Count > 0 ? layout.type.Measure(" ", space) : null;
            if (pieces.Count > 0 && width + (gap?.Width ?? 0) + piece.Width > available) Flush(false);
            else if (gap != null) { pieces.Add(gap); width += gap.Width; }
            pieces.Add(piece);
            width += piece.Width;
            space = null;
            trailingBreak = false;
        }
        private void Flush(bool force)
        {
            space = null;
            if (pieces.Count == 0 && !force) return;
            double size = basis.Size ?? 16;
            double up = pieces.Count == 0 ? size * 1.1 : pieces.Max(p => p.Ascent);
            double down = pieces.Count == 0 ? size * .3 : pieces.Max(p => p.Descent);
            double baseline = top + up, spare = available - width;
            double x = left + (basis.Align switch { "center" => spare / 2, "right" => spare, _ => 0 });
            foreach (var piece in pieces)
            {
                if (piece.Image is { } image)
                {
                    Bounds bounds = new(x, baseline - piece.Ascent, x + piece.Width, baseline);
                    layout.Draw(new Picture(bounds, image.Image!.Id, image.Text));
                    layout.Anchor(image, bounds);
                }
                else layout.type.Paint(piece, x, baseline, layout.Draw);
                x += piece.Width;
            }
            top = baseline + down;
            width = 0;
            pieces.Clear();
        }
        public double Finish() { Flush(trailingBreak); return top; }
    }

    private double Flow(List<Part> nodes, double left, double y, double width, Style parent)
    {
        var lines = new Lines(this, left, y, width, parent);
        foreach (var node in nodes)
        {
            if (node.Inline) { lines.Add(node); continue; }
            y = lines.Finish();
            var style = node.Style;
            var basis = style.Inherit(parent);
            if (node.Kind == "table") y = Table(node, left, y, width, basis) + 10;
            else
            {
                var close = Reserve(node);
                double span = Math.Min(style.Width?.Of(width) ?? width, width), start = y;
                double padding = (style.Padding ?? 0) + (style.Border ?? 0);
                double indent = node.Marker != null ? Math.Max(28, type.Measure(node.Marker, basis).Width + 8)
                    : node.Kind == "quote" ? 20 : 0;
                double available = span - indent - 2 * padding;
                Require(available > 0, "width", 422, "file");
                if (node.Marker != null)
                {
                    var marker = new Lines(this, left + padding, start + padding, indent, basis);
                    marker.Add(Part.Literal(node.Marker));
                    y = marker.Finish();
                }
                double last = Flow(node.Children, left + padding + indent, start + padding, available, basis);
                bool paragraph = node.Kind is "paragraph" or "heading";
                double minimum = paragraph ? (basis.Size ?? 16) * 1.4 : 0;
                y = Math.Max(Math.Max(y, last) + padding, start + Math.Max(minimum + 2 * padding, style.Height ?? 0));
                Bounds bounds = new(left, start, left + span, y);
                close(bounds, style);
                if (node.Kind == "quote" && y > start) Draw(new Rectangle(bounds with { Right = left + 3 }, "#9a9db4"));
                if (paragraph) y += node.Kind == "heading" ? 14 : 8;
                if (node.Kind == "item") y += 3;
            }
            lines = new(this, left, y, width, parent);
        }
        return lines.Finish();
    }

    public Layout Render()
    {
        double width = RequiredWidth(content.Blocks);
        double bottom = Flow(content.Blocks, -width / 2, 32, width, new()) + 32;
        Require(double.IsFinite(bottom) && bottom <= 5_000_000 && count > 0, "layout", 422, "file");
        return new(1, new Bounds(-width / 2 - 32, 0, width / 2 + 32, bottom), paint.SelectMany(p => p).ToList(), type.Outlines, regions);
    }
    public void Dispose() => type.Dispose();
}
