using NoteSense.Infrastructure;
using Npgsql;
using Xunit;

namespace NoteSense.Tests.Helpers;

public class PostgresFactAttribute : FactAttribute
{
    public PostgresFactAttribute()
    {
        if (Environment.GetEnvironmentVariable("NOTESENSE_TEST_URL") is null)
            Skip = "Use pnpm --dir integration test for disposable PostgreSQL tests";
    }
}

public sealed class TestDatabase(NpgsqlConnection admin, Database settings, string name) : IAsyncDisposable
{
    public Database Settings => settings;
    public Installation Identity => settings.Identity;
    public static async Task<TestDatabase> Create(bool setup = true)
    {
        var endpoint = new Uri(Installation.Setting("TEST_URL"));
        Require(endpoint.IsLoopback && endpoint.Scheme is "postgresql" or "postgres");
        var auth = endpoint.UserInfo.Split(':', 2);
        var cert = Installation.Optional("TEST_CA");
        var connection = new NpgsqlConnectionStringBuilder
        {
            Host = endpoint.Host,
            Port = endpoint.Port,
            Username = Uri.UnescapeDataString(auth[0]),
            Password = Uri.UnescapeDataString(auth[1]),
            Pooling = false,
            Database = "postgres",
            SslMode = cert == null ? SslMode.Disable : SslMode.VerifyFull,
            RootCertificate = cert
        };
        var admin = new NpgsqlConnection(connection.ConnectionString);
        await admin.OpenAsync();
        var name = "ns_" + Guid.NewGuid().ToString("N");
        await using var cmd = admin.CreateCommand();
        cmd.CommandText = $"CREATE DATABASE {name} TEMPLATE template0 ENCODING 'UTF8'";
        await cmd.ExecuteNonQueryAsync();
        connection.Database = name;
        var test = new TestDatabase(admin, new(connection.ConnectionString, new(Id(), Id(), Id()), true), name);
        try
        {
            if (setup) await Schema.Initialize(test.Settings, default);
            return test;
        }
        catch { await test.DisposeAsync(); throw; }
    }

    public Task<Db> Open(CancellationToken token = default) => settings.Direct(token);
    public async ValueTask DisposeAsync()
    {
        await using var cmd = admin.CreateCommand();
        cmd.CommandText = $"DROP DATABASE {name} WITH (FORCE)";
        try { await cmd.ExecuteNonQueryAsync(); }
        finally { await admin.DisposeAsync(); }
    }
}
