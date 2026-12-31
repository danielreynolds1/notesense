namespace NoteSense.Converter.Cli;

internal sealed partial class PageLayout
{
    private static double RequiredWidth(List<Part> blocks)
    {
        double width = 800;
        foreach (var block in blocks)
        {
            if (block.Style.Width is { Percent: false } hint) width = Math.Max(width, hint.Amount);
            if (block.Kind != "table") width = Math.Max(width, RequiredWidth(block.Children));
            else if (block.Style.Width == null)
            {
                var columns = new double[block.Children[0].Children.Count];
                foreach (var row in block.Children)
                    for (int i = 0; i < columns.Length; i++)
                        if ((block.Columns.ElementAtOrDefault(i) ?? row.Children[i].Style.Width) is { Percent: false } cell)
                            columns[i] = Math.Max(columns[i], cell.Amount);
                width = Math.Max(width, columns.Sum());
            }
        }
        Require(width <= 16384);
        return width;
    }

    private double[] Columns(Part table, double available)
    {
        var sizes = new double[table.Children[0].Children.Count];
        var declared = table.Style.Width?.Of(available);
        double width = Math.Min(declared ?? available, available);
        if (declared > available) content.Warn("Reduced a nested table to its containing width.");
        void Set(int i, Width? hint)
        {
            if (hint == null) return;
            var amount = hint.Of(width);
            if (sizes[i] != 0 && sizes[i] != amount) content.Warn("Conflicting column sizes use the first declared width.");
            else sizes[i] = amount;
        }
        for (int i = 0; i < table.Columns.Count; i++) Set(i, table.Columns[i]);
        foreach (var row in table.Children)
            for (int i = 0; i < sizes.Length; i++) Set(i, row.Children[i].Style.Width);
        double assigned = sizes.Sum();
        int free = sizes.Count(d => d == 0);
        Require(assigned < width || free == 0, "table", 422, "file");
        if (assigned > width) content.Warn("Reduced columns proportionally to fit the table.");
        var factor = assigned > width || (declared != null && free == 0) ? width / assigned : 1;
        return sizes.Select(w => w > 0 ? w * factor : (width - assigned) / free).ToArray();
    }

    private double Table(Part table, double left, double top, double available, Style basis)
    {
        var finish = Reserve(table);
        var columns = Columns(table, available);
        double right = left + columns.Sum(), y = top;
        foreach (var row in table.Children)
        {
            var close = Reserve(row);
            var inherited = row.Style.Inherit(basis);
            double x = left, bottom = y + (row.Style.Height ?? 0);
            List<Action> cells = [];
            for (int i = 0; i < columns.Length; i++)
            {
                var cell = row.Children[i];
                var end = Reserve(cell);
                var style = cell.Style with { Border = cell.Style.Border ?? table.Style.Border ?? 1, Edge = cell.Style.Edge ?? table.Style.Edge ?? "#98a0af" };
                double padding = (style.Padding ?? 6) + style.Border.Value, space = columns[i] - 2 * padding;
                Require(space > 0, "table", 422, "file");
                double start = x;
                var textStyle = style.Inherit(inherited);
                double last = Flow(cell.Children, x + padding, y + padding, space, textStyle);
                double minimum = (textStyle.Size ?? 16) * 1.4 + 2 * padding;
                bottom = Math.Max(Math.Max(bottom, last + padding), y + Math.Max(minimum, style.Height ?? 0));
                x += columns[i];
                double edge = x;
                cells.Add(() => end(new(start, y, edge, bottom), style));
            }
            foreach (var cell in cells) cell();
            close(new(left, y, right, bottom), row.Style);
            y = bottom;
        }
        finish(new(left, top, right, y), table.Style);
        return y;
    }
}
