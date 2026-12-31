namespace NoteSense.Domain;

public sealed record LayerEdit(string Kind, string Layer, string? Base = null, string? Name = null, string? Audience = null)
{
    public string[] Remove { get; init; } = [];
    public (int At, Annotation Item)[] Put { get; init; } = [];

    public static LayerEdit Read(Node? raw)
    {
        var edit = raw.Fields("kind id", "base name audience put remove");
        var kind = edit["kind"].Str();
        var layer = edit["id"].Key();
        if (kind == "create")
        {
            edit.Fields("kind id name audience");
            string audience = edit["audience"].Str();
            Require(audience is "shared" or "private");
            return new(kind, layer, Name: edit["name"].Label(), Audience: audience);
        }
        var version = edit["base"].Key();
        if (kind is "remove" or "restore")
        {
            edit.Fields("kind id base");
            return new(kind, layer, version);
        }
        if (kind == "rename")
        {
            edit.Fields("kind id base name");
            return new(kind, layer, version, edit["name"].Label());
        }
        Require(kind == "items");
        edit.Fields("kind id base put remove");
        var removed = edit["remove"].ArrayOf().Select(id => id.Key()).ToArray();
        var put = edit["put"].ArrayOf().Select(raw =>
        {
            var pair = raw.ArrayOf(2, 2);
            return (At: pair[0].ReadInteger(), Item: Annotation.ParseItem(pair[1], layer));
        }).ToArray();
        int count = removed.Length + put.Length;
        Require(count > 0 && removed.Concat(put.Select(p => p.Item.Id)).Distinct().Count() == count);
        return new(kind, layer, version) { Remove = removed, Put = put };
    }
}

public sealed record Edits(string Epoch, string Key, LayerEdit[] Layers)
{
    public static Edits Read(Node body)
    {
        var commit = body.Fields("format epoch mutation edits");
        Require(commit["format"].Number() == 2, "unsupported");
        var layers = commit["edits"].ArrayOf(1, 256).Select(LayerEdit.Read).ToArray();
        Require(layers.Select(e => e.Layer).Distinct().Count() == layers.Length);
        return new(commit["epoch"].Key(), commit["mutation"].Key(), layers);
    }
}
