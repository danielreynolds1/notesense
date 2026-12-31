using System.Security.Cryptography.X509Certificates;
using System.Xml.Linq;
using Microsoft.AspNetCore.DataProtection.KeyManagement;
using Microsoft.AspNetCore.DataProtection.Repositories;
using Microsoft.AspNetCore.DataProtection;
using NoteSense.Infrastructure;

namespace NoteSense.Api;

public sealed class RepositoryService : BackgroundService, IAsyncDisposable
{
    private readonly Database database;
    private readonly S3Journal store;
    private readonly Journal journal;
    private readonly IKeyManager keys;
    private volatile bool ready;
    private int generation;
    public bool Ready => ready;
    public bool Preview => database.Preview;
    public Installation Identity => database.Identity;
    public Pool Read { get; }
    public Pool Write { get; }
    public Pool Sessions { get; }
    public Mutations Operations { get; }

    public RepositoryService(Database database, IKeyManager keys)
    {
        this.database = database;
        this.keys = keys;
        store = S3Journal.Load(database.Development);
        journal = new(store, Identity);
        Operations = new(journal, Identity);
        Read = new(database, Installation.Limit("READERS", 12, 100), 32, Check);
        Write = new(database, Installation.Limit("WRITERS", 3, 20), 12, Check);
        Sessions = new(database, Installation.Limit("SESSIONS", 6, 40), 64, Check);
    }

    private async Task Inspect(Db db, bool startup = false)
    {
        var state = await Schema.Verify(db, database, catalog: startup, isolated: Preview);
        if (Preview)
        {
            await Recovery.Preview(db, state);
            await journal.Verify(db, isolated: true);
        }
        else if (startup || state.Position != state.Confirmed) await journal.Drain(db);
        else await journal.Verify(db);
    }

    private async Task Check(Db db)
    {
        try
        {
            await Inspect(db);
        }
        catch { Uncertain(); throw; }
    }

    public void Uncertain()
    {
        ready = false;
        Interlocked.Increment(ref generation);
        Read.Clear();
        Write.Clear();
        Sessions.Clear();
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                int before = generation;
                using var timeout = CancellationTokenSource.CreateLinkedTokenSource(stoppingToken);
                timeout.CancelAfter(TimeSpan.FromSeconds(45));
                if (!ready)
                {
                    await using var db = await database.Direct(timeout.Token);
                    await store.CheckVersioning(timeout.Token);
                    await Inspect(db, startup: true);
                    // Avoid two simultaneous first-start keys being cached on different pods.
                    await db.Atomic(async () =>
                    {
                        await db.Execute("SELECT pg_advisory_xact_lock(372010,3)");
                        var now = DateTimeOffset.UtcNow;
                        if (keys.GetAllKeys().All(k => k.IsRevoked || k.ExpirationDate <= now))
                            keys.CreateNewKey(now, now.AddDays(90));
                        return true;
                    });
                }
                else
                {
                    await using var db = await Write.Open(timeout.Token);
                    await Inspect(db);
                }
                if (generation == before && !stoppingToken.IsCancellationRequested) ready = true;
            }
            catch (Exception e) when (!stoppingToken.IsCancellationRequested)
            {
                if (ready) Uncertain();
                Console.Error.WriteLine("Repository not ready (" + e.GetType().Name + ").");
            }
            await Task.Delay(ready ? 5000 : 1500, stoppingToken);
        }
    }

    public override Task StopAsync(CancellationToken cancellationToken)
    {
        ready = false;
        return base.StopAsync(cancellationToken);
    }

    public async ValueTask DisposeAsync()
    {
        await Sessions.DisposeAsync();
        await Read.DisposeAsync();
        await Write.DisposeAsync();
        store.Dispose();
        Dispose();
    }
}

public sealed class KeyRing(Database database) : IXmlRepository
{
    // ASP.NET's XML repository API is synchronous. It is used at key-ring
    // load and rotation only, on a separate bounded administration connection.
    private readonly object gate = new();
    private T WithConnection<T>(Func<Db, Task<T>> work)
    {
        async Task<T> Run()
        {
            using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(10));
            await using var db = await database.Direct(timeout.Token);
            var state = await Schema.Verify(db, database, isolated: database.Preview);
            if (database.Preview) await Recovery.Preview(db, state);
            return await work(db);
        }
        lock (gate) return Run().GetAwaiter().GetResult();
    }

    public IReadOnlyCollection<XElement> GetAllElements() => WithConnection(async db =>
        (await db.Rows("SELECT document FROM login.keys")).Select(row => XElement.Parse(row["document"].Str())).ToArray());

    public void StoreElement(XElement element, string friendlyName) =>
        WithConnection(db => db.Execute("INSERT INTO login.keys VALUES($1,$2)", friendlyName, element.ToString(SaveOptions.DisableFormatting)));

    public static void Configure(IServiceCollection services, Database db)
    {
        static X509Certificate2 Certificate(string path) => X509Certificate2.CreateFromPemFile(path, path);
        var cert = Certificate(Installation.Setting("PROTECTION_PEM"));
        var protection = services.AddDataProtection()
            .SetApplicationName("NoteSense:" + db.Identity.Lineage + ":" + db.Identity.Epoch + (db.Preview ? ":verify" : ""))
            .ProtectKeysWithCertificate(cert);
        var old = Installation.Optional("PREVIOUS_PROTECTION_PEM");
        protection.UnprotectKeysWithAnyCertificate(old == null ? [cert] : [cert, Certificate(old)]);
        services.Configure<KeyManagementOptions>(options => options.XmlRepository = new KeyRing(db));
    }
}
