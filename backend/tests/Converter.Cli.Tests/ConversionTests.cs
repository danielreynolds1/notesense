using System.Text;
using Meziantou.Framework.Imaging;
using Xunit;

namespace NoteSense.Converter.Cli.Tests;

public partial class ConversionTests
{
    private static string FileName(string name) => Path.Combine(AppContext.BaseDirectory, "fixtures", name);
    private static byte[] Source(bool markdown) => markdown
        ? File.ReadAllBytes(FileName("bearing-vibration.md"))
        : Encoding.UTF8.GetBytes(File.ReadAllText(FileName("bearing-vibration.html")) + "<img src=\"data:image/png;base64,"
            + Convert.ToBase64String(File.ReadAllBytes(FileName("sensor-mount.png"))) + "\" alt=\"Sensor A on the bearing housing\" />");
    private static Content Read(string source, string format = "html") => Content.Read(Encoding.UTF8.GetBytes(source), format);
    private static byte[] Rgba(byte[] source)
    {
        using var image = Image.Load<Rgba32>(source);
        var pixels = new Rgba32[image.Width * image.Height];
        image.Frames[0].CopyPixelDataTo(pixels);
        return System.Runtime.InteropServices.MemoryMarshal.AsBytes(pixels.AsSpan()).ToArray();
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public void EmbeddedPixelsAndDimensionsMatchTheBrowser(bool markdown)
    {
        string key = markdown ? "correction.md" : "bearing.html";
        var reference = Parse(File.ReadAllText(FileName("conversion.json")))[key]!["images"].ArrayOf();
        var content = Content.Read(Source(markdown), markdown ? "markdown" : "html");
        Assert.Equal(reference.Count, content.Assets.Count);
        for (int i = 0; i < content.Assets.Count; i++)
        {
            var actual = content.Assets[i];
            Assert.Equal(reference[i]!["width"].ReadInteger(), actual.Width);
            Assert.Equal(reference[i]!["height"].ReadInteger(), actual.Height);
            var pixels = Rgba(actual.Bytes);
            var expected = Rgba(File.ReadAllBytes(FileName(key + "." + i + ".png")));
            Assert.Equal(reference[i]!["rgba"].Str(), Hash(expected));
            Assert.Equal(expected.Length, pixels.Length);
            if (!markdown) Assert.Equal(expected, pixels);
            else
            {
                var differences = expected.Zip(pixels, (a, b) => Math.Abs(a - b)).ToArray();
                Assert.True(differences.Max() <= 4 && differences.Average() < 0.5, $"max {differences.Max()}, mean {differences.Average()}");
            }
        }
    }

    [Fact]
    public void BoundedPassiveParsing()
    {
        Assert.ThrowsAny<Exception>(() => Content.Read([0xc3, 0x28], "markdown"));
        Assert.ThrowsAny<Exception>(() => Content.Read(new byte[Converted.MaxSourceBytes + 1], "html"));
        foreach (var text in new[] { "", "\0", " \n", "<script>only()</script>", "<canvas>chart</canvas>", "<svg>missing</svg>",
            new string('a',1) + string.Concat(Enumerable.Repeat("<div>", 65)) + "nested", string.Concat(Enumerable.Repeat("<br>", 50001)),
            "<table><tr><td colspan='2'>value</td></tr></table>", "<p hidden>1.4</p>", "<img src='https://example.invalid/g'>",
            "<img src='file:///tmp/missing'>", "<img src='data:image/png;base64,AAAA'>", "<img src='data:image/jpeg;base64,AAAA'>" })
            Assert.NotNull(Record.Exception(() => Read(text)));
        var passive = Read("""<script>fetch('http://example.invalid')</script><p onclick="go()">Value <a href="file:///tmp/input">7</a></p>""");
        Assert.Equal(2, passive.Warnings.Count);
        Assert.Empty(passive.Assets);
        Assert.NotNull(Record.Exception(() => Read("![image](file:///tmp/missing)", "markdown")));
    }

    [Fact]
    public void RejectCorruptionAnimationAndOversizedDecodedData()
    {
        var source = File.ReadAllBytes(FileName("sensor-mount.png"));
        static string Img(byte[] bytes) => "<img src='data:image/png;base64," + Convert.ToBase64String(bytes) + "'>";
        static byte[] Chunk(string tag, byte[] bytes)
        {
            var chunk = new byte[bytes.Length + 12];
            System.Buffers.Binary.BinaryPrimitives.WriteInt32BigEndian(chunk, bytes.Length);
            Encoding.ASCII.GetBytes(tag).CopyTo(chunk, 4);
            bytes.CopyTo(chunk, 8);
            uint crc = uint.MaxValue;
            foreach (var b in chunk.AsSpan(4, bytes.Length + 4))
            {
                crc ^= b;
                for (int i = 0; i < 8; i++) crc = (crc & 1) != 0 ? (crc >> 1) ^ 0xedb88320u : crc >> 1;
            }
            System.Buffers.Binary.BinaryPrimitives.WriteUInt32BigEndian(chunk.AsSpan(bytes.Length + 8), ~crc);
            return chunk;
        }
        var corrupt = source.ToArray();
        corrupt[^20] ^= 1;
        byte[] animated = [.. source[..33], .. Chunk("acTL", [0, 0, 0, 1, 0, 0, 0, 0]), .. source[33..]];
        byte[] large = [.. source[..8], .. Chunk("IHDR", [0, 0, 0x20, 0, 0, 0, 0x20, 0, .. source[24..29]]), .. source[33..]];
        foreach (var bytes in new[] { corrupt, animated, large, source[..^2] })
            Assert.Equal(422, Assert.Throws<ProtocolException>(() => Native(Img(bytes))).Status);
        int pixels = 32_000_000;
        Assert.Throws<ProtocolException>(() => Images.Decode("data:image/png;base64," + Convert.ToBase64String(source), 1, ref pixels));
        Assert.Equal("glyph", Assert.Throws<ProtocolException>(() => Native("<p>こんにちは</p>")).Code);
        var scaled = Native("<p style='width:80px'><img src='data:image/png;base64," + Convert.ToBase64String(source) + "'></p>");
        var box = Assert.Single(scaled.Layout.Drawings.OfType<Picture>()).Bounds;
        Assert.Equal(80, box.Right - box.Left, 6);
        Assert.Equal((double)scaled.Assets[0].Height * 80 / scaled.Assets[0].Width, box.Bottom - box.Top, 6);
    }
}
