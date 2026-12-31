using System.Buffers.Binary;
using Meziantou.Framework.Imaging.Formats;
using Meziantou.Framework.Imaging;

namespace NoteSense.Converter.Cli;

internal static class Images
{
    private static readonly ImageConfiguration Config = new()
    {
        MaxDegreeOfParallelism = 1,
        Limits = new ImageResourceLimits
        {
            MaxWidth = 16384,
            MaxHeight = 16384,
            MaxFramePixels = 16_000_000,
            MaxFrames = 1,
            MaxTotalPixels = 16_000_000,
            MaxMetadataBytes = 4_194_304,
            MaxEncodedBytes = Converted.MaxSourceBytes,
            MaxLiveAllocationBytes = 384 * 1024 * 1024
        }
    };

    private static void SingleJpeg(ReadOnlySpan<byte> bytes)
    {
        Require(bytes.Length > 4 && bytes[0] == 255 && bytes[1] == 216);
        int frames = 0;
        for (int i = 2; i < bytes.Length - 1;)
        {
            if (bytes[i++] != 255) continue;
            while (i < bytes.Length - 1 && bytes[i] == 255) i++;
            int marker = bytes[i++];
            if (marker == 0 || marker is >= 0xd0 and <= 0xd7) continue;
            if (marker == 0xd9)
            {
                Require(i == bytes.Length && frames == 1);
                return;
            }
            Require(marker != 0xd8 && i <= bytes.Length - 2);
            int size = BinaryPrimitives.ReadUInt16BigEndian(bytes[i..]);
            Require(size >= 2 && i + size <= bytes.Length);
            if (marker is 0xc0 or 0xc1 or 0xc2) frames++;
            Require(marker != 0xe2 || size < 6 || !bytes.Slice(i + 2, 4).SequenceEqual("MPF\0"u8));
            i += size;
        }
        throw new ProtocolException("image");
    }

    public static Asset Decode(string data, int index, ref int pixels)
    {
        const string png = "data:image/png;base64,", jpeg = "data:image/jpeg;base64,";
        bool isPng = data.StartsWith(png, StringComparison.OrdinalIgnoreCase);
        Require(isPng || data.StartsWith(jpeg, StringComparison.OrdinalIgnoreCase), "image", 422, "file");
        var encoded = data[(isPng ? png.Length : jpeg.Length)..];
        Require(encoded.Length > 0 && encoded.Length % 4 == 0);
        var bytes = Convert.FromBase64String(encoded);
        Require(Convert.ToBase64String(bytes) == encoded);
        if (!isPng) SingleJpeg(bytes);
        Require(Image.DetectFormat(bytes) == (isPng ? ImageFormat.Png : ImageFormat.Jpeg));
        var info = Image.Identify(bytes, new ImageIdentifyOptions { Configuration = Config });
        Converted.Pixels(info.Width, info.Height);
        Require(info.FrameCount is null or 1 && (pixels += info.Width * info.Height) <= 32_000_000);
        if (isPng) Converted.Png(bytes, info.Width, info.Height);
        using var image = Image.Load<Rgba32>(bytes, new ImageDecodeOptions { Configuration = Config });
        Require(image.Width == info.Width && image.Height == info.Height && image.Frames.Count == 1);
        using var output = new MemoryStream();
        image.Save(output, new PngEncoder { MetadataHandling = MetadataHandling.Strip });
        var result = output.ToArray();
        Converted.Png(result, image.Width, image.Height);
        return new Asset("image-" + index, image.Width, image.Height, result);
    }
}
