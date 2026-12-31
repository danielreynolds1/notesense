using Npgsql;
using NoteSense.Tests.Helpers;
using Xunit;

namespace NoteSense.Infrastructure.Tests;

public class StorageTests
{
    [PostgresFact]
    public async Task FirstStartIsEmptyAndConcurrentSetupIsIdempotent()
    {
        await using var test = await TestDatabase.Create(false);
        var tasks = Enumerable.Range(0, 4).Select(_ => Schema.Initialize(test.Settings, default));
        var expected = new State(test.Identity, 0, "", 0, true);
        Assert.All(await Task.WhenAll(tasks), s => Assert.Equal(expected, s));
        await using var db = await test.Open();
        foreach (string table in new[] { "analyses", "grants", "pages", "reports", "items", "login.keys", "login.sessions", "outbox", "history", "audit", "receipts" })
            Assert.Equal(0, await db.Value<long>($"SELECT count(*) FROM {table}"));
        await db.Execute("INSERT INTO analyses VALUES ('a', 'v')");
        Assert.Equal(expected, await Schema.Initialize(test.Settings, default));
        foreach (var foreign in new[] { test.Identity with { Epoch = Id() }, test.Identity with { Tenant = Id() }, test.Identity with { Lineage = Id() } })
            await Assert.ThrowsAsync<ProtocolException>(() => Schema.Initialize(test.Settings with { Identity = foreign }, default));
        Assert.Equal("v", await db.Value<string>("SELECT grant_version FROM analyses"));
        await db.Execute("DROP INDEX audit_history");
        await Assert.ThrowsAsync<ProtocolException>(() => Schema.Initialize(test.Settings, default));
        Assert.True(await db.Value<bool>("SELECT to_regclass('audit_history') IS NULL"));
    }

    [PostgresFact]
    public async Task OccupiedOrOldDatabasesAreUntouched()
    {
        await using var test = await TestDatabase.Create(false);
        await using var db = await test.Open();
        await db.Execute("CREATE TABLE legacy(id text); INSERT INTO legacy VALUES ('kept')");
        await Assert.ThrowsAsync<ProtocolException>(() => Schema.Initialize(test.Settings, default));
        await db.Execute("CREATE TABLE repository(schema_version int); INSERT INTO repository VALUES(1)");
        await Assert.ThrowsAsync<ProtocolException>(() => Schema.Initialize(test.Settings, default));
        Assert.Equal(1, await db.Value<int>("SELECT schema_version FROM repository"));
        Assert.Equal("kept", await db.Value<string>("SELECT id FROM legacy"));
        Assert.True(await db.Value<bool>("SELECT to_regclass('analyses') IS NULL"));
    }

    internal static async Task Reports(Db db)
    {
        await db.Execute("""
            INSERT INTO analyses VALUES ('a','v'),('b','w');
            INSERT INTO people VALUES ('sam'),('mei');
            INSERT INTO pages VALUES ('p','a','report','r2',1,'v'), ('q','b','other','z',1,'w');
            INSERT INTO reports SELECT page,id,n,'{}','[]','[]','\x01','html',encode(sha256('\x01'::bytea),'hex'),'c','test','[]' FROM
             (VALUES ('p','r1',1), ('p','r2',2), ('q','z',1)) rows(page,id,n);
            INSERT INTO layers(page,id,author,label,audience,name,folded,version,created)
                VALUES('p','layer','sam','Sam','private','Note','note','v',1);
            INSERT INTO items VALUES ('p','layer','i','v',0,'{}');
            """);
    }

    [PostgresFact]
    public async Task ReferencesAndOrdersIncludeTheirParent()
    {
        await using var test = await TestDatabase.Create();
        await using var db = await test.Open();
        await Reports(db);
        Assert.Equal(2, await db.Value<long>("SELECT count(*) FROM reports WHERE page='p'"));
        foreach (string bad in new[] {
            "UPDATE pages SET latest='z' WHERE id='p'",
            "INSERT INTO resources VALUES ('p','z','layout','x','digest')",
            "INSERT INTO items VALUES ('q','layer','j','v',1,'{}')",
            "INSERT INTO events(analysis,page,viewer,stamp) VALUES('b','p','','change')",
            "INSERT INTO fragments VALUES ('q','layer','note','n',0,'a','a')",
            "INSERT INTO items VALUES ('p','layer','j','v',0,'{}')",
            "INSERT INTO reports SELECT * FROM reports WHERE id='r1'",
            "INSERT INTO grants VALUES ('a','g'),('a','g')"
        })
        {
            var e = await Assert.ThrowsAsync<PostgresException>(() => db.Execute(bad));
            Assert.Contains(e.SqlState, new[] { PostgresErrorCodes.ForeignKeyViolation, PostgresErrorCodes.UniqueViolation });
        }
    }

    [PostgresFact]
    public async Task AdmissionIsBoundedAndWritesRemainAvailable()
    {
        await using var test = await TestDatabase.Create();
        Task Check(Db db) => Schema.Verify(db, test.Settings);
        await using var reads = new Pool(test.Settings, 1, 1, Check);
        await using var writes = new Pool(test.Settings, 1, 1, Check);
        await using var held = await reads.Open(default);
        using var cancel = new CancellationTokenSource();
        var queued = reads.Open(cancel.Token);
        Assert.Equal("busy", (await Assert.ThrowsAsync<ProtocolException>(() => reads.Open(default))).Code);
        await using var writer = await writes.Open(default);
        Assert.Equal(1, await writer.Execute("INSERT INTO analyses VALUES ('a','v')"));
        cancel.Cancel();
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => queued);
        using var timer = new CancellationTokenSource();
        await using var command = await test.Open(timer.Token);
        timer.CancelAfter(50);
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => command.Execute("SELECT pg_sleep(10)"));
    }

    [PostgresFact]
    public async Task TrustAndHealthChecksFailClosed()
    {
        await using var test = await TestDatabase.Create();
        var cfg = test.Settings;
        await using var db = await test.Open();
        if (Installation.Optional("TEST_CA") != null)
        {
            Assert.True(await db.Value<bool>("SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()"));
            var untrusted = cfg.Configure();
            untrusted.RootCertificate = null;
            await Assert.ThrowsAsync<NpgsqlException>(() => (cfg with { Connection = untrusted.ConnectionString }).Direct(default));
        }
        if (int.TryParse(Installation.Optional("TEST_STANDBY"), out int standby))
        {
            var replica = cfg.Configure();
            replica.Port = standby;
            // Start with the maintenance DB to check WAL progress before opening the newly created database.
            var primaryLsn = await db.Value<string>("SELECT pg_current_wal_flush_lsn()::text");
            var control = new NpgsqlConnectionStringBuilder(replica.ConnectionString) { Database = "postgres" };
            await using var connection = new NpgsqlConnection(control.ConnectionString);
            await connection.OpenAsync();
            using var deadline = new CancellationTokenSource(TimeSpan.FromSeconds(10));
            var monitor = new Db(connection, deadline.Token);
            while (!await monitor.Value<bool>("SELECT coalesce(pg_last_wal_replay_lsn()>=$1::pg_lsn,false)", primaryLsn))
                await Task.Delay(30, deadline.Token);
            await using var copy = await (cfg with { Connection = replica.ConnectionString }).Direct(default);
            Assert.True(await copy.Value<bool>("SELECT pg_is_in_recovery()"));
            await Assert.ThrowsAsync<ProtocolException>(() => Schema.Verify(copy, cfg));
        }
        var plain = cfg.Configure();
        plain.SslMode = SslMode.Disable;
        Assert.Throws<ProtocolException>(() => (cfg with { Development = false, Connection = plain.ConnectionString }).Configure());
        foreach (string unsafeSetting in new[] { "synchronous_commit=off", "default_transaction_read_only=on" })
        {
            await db.Execute("SET " + unsafeSetting);
            await Assert.ThrowsAsync<ProtocolException>(() => Schema.Verify(db, cfg));
            await db.Execute("RESET ALL");
        }
        await db.Execute("DROP INDEX fragment_infix");
        await Assert.ThrowsAsync<ProtocolException>(() => Schema.Verify(db, cfg));
    }
}
