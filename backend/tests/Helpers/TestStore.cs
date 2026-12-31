using System.Collections.Concurrent;
using NoteSense.Domain;
using NoteSense.Infrastructure;

namespace NoteSense.Tests.Helpers;

internal sealed class TestStore(IJournalStore? upstream = null) : IJournalStore
{
    public ConcurrentDictionary<string, Stored> Items { get; } = new();
    public Func<string, bool, bool, bool>? Interrupt { get; set; }
    public Func<string, Task>? BeforeWrite { get; set; }
    public Task CheckVersioning(CancellationToken token) => upstream?.CheckVersioning(token) ?? Task.CompletedTask;
    public async Task<Stored?> Read(string path, CancellationToken token)
    {
        if (Interrupt?.Invoke(path, false, false) == true) throw new IOException();
        return upstream != null ? await upstream.Read(path, token) : Items.GetValueOrDefault(path);
    }
    public async Task<bool> Write(string path, string value, string? tag, CancellationToken token)
    {
        if (Interrupt?.Invoke(path, true, false) == true) throw new IOException();
        if (BeforeWrite != null) await BeforeWrite(path);
        var item = new Stored(value, Id());
        bool result = upstream != null ? await upstream.Write(path, value, tag, token)
            : tag == null ? Items.TryAdd(path, item)
            : Items.TryGetValue(path, out var old) && old.Tag == tag && Items.TryUpdate(path, item, old);
        if (Interrupt?.Invoke(path, true, true) == true) throw new IOException();
        return result;
    }

    public static Task<Outcome> WriteAnalysis(Journal journal, Db db, Installation identity, string operation) =>
        new Mutations(journal, identity).Commit(db, new Mutation("application", "publisher", identity.Epoch, operation, Hash("data")),
            _ => Task.CompletedTask, async c =>
            {
                await c.Execute("INSERT INTO analyses VALUES ($1,'new')", operation);
                return new(new Obj { ["operation"] = operation }, 201);
            });
}
