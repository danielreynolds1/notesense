namespace NoteSense.Interfaces;

public static class Bounded
{
    public static async Task<byte[]> Read(Stream source, int maximum, CancellationToken token)
    {
        using var bytes = new MemoryStream();
        byte[] buffer = new byte[Math.Min(maximum, 65536)];
        while (true)
        {
            int length = await source.ReadAsync(buffer, token);
            if (length == 0) return bytes.ToArray();
            Require(bytes.Length + length <= maximum, "too_large", 413, "file");
            bytes.Write(buffer, 0, length);
        }
    }
}
