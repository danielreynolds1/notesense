using System.Buffers.Binary;
using System.Text.Json.Serialization;

namespace NoteSense.Interfaces;

public record Bounds(double Left, double Top, double Right, double Bottom)
{
    public void Check(Bounds? parent = null, bool zeroWidth = false)
    {
        Require(Math.Abs(Left) <= 5_001_000 && Math.Abs(Right) <= 5_001_000 && Math.Abs(Top) <= 5_001_000 && Math.Abs(Bottom) <= 5_001_000);
        Require((zeroWidth ? Right >= Left : Right > Left) && Bottom > Top);
        Require(parent == null || (Left >= parent.Left && Top >= parent.Top && Right <= parent.Right && Bottom <= parent.Bottom));
    }
}

public record Region(string Key, Bounds Bounds);
public record Asset(string Id, int Width, int Height, byte[] Bytes);

[JsonPolymorphic(TypeDiscriminatorPropertyName = "kind")]
[JsonDerivedType(typeof(Rectangle), "rect")]
[JsonDerivedType(typeof(Run), "run")]
[JsonDerivedType(typeof(Picture), "image")]
public abstract record Drawing(Bounds Bounds);
public record Rectangle(Bounds Bounds, string Colour) : Drawing(Bounds);
public record Run(Bounds Bounds, string Text, double Size, string Colour, double[][] Glyphs) : Drawing(Bounds);
public record Picture(Bounds Bounds, string Asset, string Alt) : Drawing(Bounds);
public record Layout(int Version, Bounds Bounds, List<Drawing> Drawings, List<Arr> Outlines, List<Region> Regions);

public record Converted(string Converter, string Digest, Layout Layout, List<Asset> Assets, List<string> Fragments, List<string> Warnings)
{
    public const int MaxSourceBytes = 16 * 1024 * 1024, MaxOutput = 96 * 1024 * 1024;
    public const string Current = "native-1";
    public static readonly JsonSerializerOptions Strict = new(Json)
    {
        UnmappedMemberHandling = JsonUnmappedMemberHandling.Disallow,
        RespectNullableAnnotations = true,
        RespectRequiredConstructorParameters = true
    };
    public static void Pixels(int width, int height)
    {
        Require(width is > 0 and <= 16384 && height is > 0 and <= 16384 && width * height <= 16_000_000);
    }

    public static void Png(ReadOnlySpan<byte> data, int width, int height)
    {
        Require(data.Length is >= 45 and <= 65 * 1024 * 1024 && data[..8].SequenceEqual(new byte[] { 137, 80, 78, 71, 13, 10, 26, 10 }));
        Require(BinaryPrimitives.ReadInt32BigEndian(data[8..]) == 13 && data.Slice(12, 4).SequenceEqual("IHDR"u8) && BinaryPrimitives.ReadInt32BigEndian(data[16..]) == width &&
            BinaryPrimitives.ReadInt32BigEndian(data[20..]) == height);
        Pixels(width, height);
        int pos = 8;
        bool image = false;
        while (pos <= data.Length - 12)
        {
            int size = BinaryPrimitives.ReadInt32BigEndian(data[pos..]);
            Require(size >= 0 && size <= data.Length - pos - 12);
            var type = data.Slice(pos + 4, 4);
            Require(!type.SequenceEqual("acTL"u8) && !type.SequenceEqual("fcTL"u8) && !type.SequenceEqual("fdAT"u8));
            Require(pos == 8 || !type.SequenceEqual("IHDR"u8));
            image |= type.SequenceEqual("IDAT"u8);
            var bytes = data.Slice(pos + 4, size + 4);
            uint crc = uint.MaxValue;
            foreach (byte b in bytes) crc = Crc[(crc ^ b) & 255] ^ (crc >> 8);
            Require(~crc == BinaryPrimitives.ReadUInt32BigEndian(data[(pos + size + 8)..]));
            pos += 12 + size;
            if (type.SequenceEqual("IEND"u8))
            {
                Require(size == 0 && pos == data.Length && image);
                return;
            }
        }
        throw new ProtocolException("invalid");
    }
    private static readonly uint[] Crc = Enumerable.Range(0, 256).Select(n =>
    {
        uint v = (uint)n;
        for (int i = 0; i < 8; i++) v = (v & 1) != 0 ? 0xedb88320 ^ (v >> 1) : v >> 1;
        return v;
    }).ToArray();

    private static void Colour(string value) =>
        Require(value.Length is 7 or 9 && value[0] == '#' && value.Skip(1).All(char.IsAsciiHexDigit));

    public void Validate(string sourceDigest)
    {
        Require(Converter == Current && Digest == sourceDigest && Warnings.Count <= 101 && Warnings.All(s => s.Length <= 1024));
        var images = new HashSet<string>(StringComparer.Ordinal);
        long pixels = 0;
        foreach (var asset in Assets)
        {
            Require(images.Add(Id(asset.Id)) && asset.Id is not ("source" or "layout"));
            Png(asset.Bytes, asset.Width, asset.Height);
            Require((pixels += asset.Width * asset.Height) <= 32_000_000);
        }
        var area = Layout.Bounds;
        area.Check();
        Require(Layout.Version == 1 && area.Left == -area.Right && area.Top == 0 && area.Bottom <= 5_000_000 && area.Right <= 8224);
        var keys = new HashSet<string>(StringComparer.Ordinal);
        foreach (var region in Layout.Regions)
        {
            var box = region.Bounds;
            box.Check(area);
            Require(double.IsFinite(16448.0 * 16448 / (box.Right - box.Left)) && double.IsFinite(5e6 * 5e6 / (box.Bottom - box.Top)));
            Require(!string.IsNullOrWhiteSpace(region.Key) && region.Key.Length <= 256 && keys.Add(region.Key) && keys.Count <= 50000);
        }
        Require(Layout.Outlines.Count <= 200_000 && Layout.Drawings.Count is > 0 and <= 400_000);
        int commands = 0, glyphs = 0, characters = 0;
        foreach (var outline in Layout.Outlines)
            foreach (var instruction in outline)
            {
                Require(++commands <= 500_000);
                var command = instruction.ArrayOf(1, 7);
                Require(command.Count == (command[0].Str() switch { "M" or "L" => 3, "Q" => 5, "C" => 7, "Z" => 1, _ => -1 }));
                for (int i = 1; i < command.Count; i++) Require(Math.Abs(command[i].Number()) <= 16);
            }
        foreach (var draw in Layout.Drawings)
        {
            var box = draw.Bounds;
            box.Check(area, draw is Run);
            switch (draw)
            {
                case Rectangle rect: Colour(rect.Colour); break;
                case Picture picture:
                    Require(images.Remove(picture.Asset) && picture.Alt.Length <= 1024);
                    break;
                case Run run:
                    Colour(run.Colour);
                    Require(run.Size is > 0 and <= 144 && run.Text.Length is > 0 and <= 200_000 && run.Glyphs.Length > 0);
                    Require((characters += run.Text.Length) <= 1_000_000);
                    foreach (var point in run.Glyphs)
                    {
                        Require(++glyphs <= 200_000 && point.Length == 3 && point[0] == Math.Truncate(point[0])
                            && point[0] >= 0 && point[0] < Layout.Outlines.Count);
                        Require(point[1] >= box.Left - run.Size * 2 && point[1] <= box.Right + run.Size * 2 &&
                            point[2] >= box.Top - run.Size * 2 && point[2] <= box.Bottom + run.Size * 2);
                    }
                    break;
                default: throw new ProtocolException("invalid");
            }
        }
        Require(images.Count == 0 && Fragments.All(s => !string.IsNullOrWhiteSpace(s) && !s.Contains('\0')));
        // Layout can drop a wrap space. Every printable character must still
        // occur in the same order and multiplicity as the logical fragments.
        static IEnumerable<char> Letters(IEnumerable<string> values) => values.SelectMany(s => s).Where(c => c != ' ');
        Require(Letters(Layout.Drawings.OfType<Run>().Select(r => r.Text)).SequenceEqual(Letters(Fragments)));
    }
}
