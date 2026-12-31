namespace NoteSense.Interfaces;

public sealed record Stored(string Value, string Tag);

public interface IJournalStore
{
    Task CheckVersioning(CancellationToken token);
    Task<Stored?> Read(string path, CancellationToken token);
    // No tag means create-only. An existing object must never be overwritten unconditionally.
    Task<bool> Write(string path, string value, string? tag, CancellationToken token);
}
