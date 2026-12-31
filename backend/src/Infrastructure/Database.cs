using System.Data;
using System.Diagnostics;
using System.Threading.RateLimiting;
using Npgsql;
using NpgsqlTypes;

namespace NoteSense.Infrastructure;

public sealed record Installation(string Tenant, string Lineage, string Epoch)
{
    public static Installation Load() => new(ObjectId(Setting("TENANT")), ObjectId(Setting("LINEAGE")), ObjectId(Setting("EPOCH")));

    public static string Setting(string name) => Optional(name) ?? throw new InvalidOperationException("Missing NOTESENSE_" + name);
    public static string? Optional(string name) => Environment.GetEnvironmentVariable("NOTESENSE_" + name) is { Length: > 0 } value ? value : null;
    public static int Limit(string key, int defaultValue, int max) =>
        Optional(key) is not { } raw ? defaultValue : int.TryParse(raw, out int n) && n > 0 && n <= max ? n : throw new InvalidOperationException("Invalid limit " + key);
}

public sealed record Database(string Connection, Installation Identity, bool Development = false, bool Preview = false)
{
    public static Database Load() => new(Installation.Setting("DATABASE"), Installation.Load(), Installation.Optional("DEVELOPMENT") == "1", Installation.Optional("VERIFY_ONLY") == "1");
    public NpgsqlConnectionStringBuilder Configure(int capacity = 0)
    {
        var options = new NpgsqlConnectionStringBuilder(Connection);
        Require(!string.IsNullOrWhiteSpace(options.Database) && options.Database is not ("postgres" or "template0" or "template1"), "unsupported");
        Require(!string.IsNullOrEmpty(options.Host) && !options.Host.Contains(',') && !options.Multiplexing, "unsupported");
        if (Development) Require(options.Host is "127.0.0.1" or "localhost" or "::1", "forbidden");
        Require(options.SslMode == SslMode.VerifyFull || (Development && options.SslMode == SslMode.Disable), "forbidden");
        if (Installation.Optional("DATABASE_PASSWORD") is { } password) options.Password = password;
        // Use verified TLS directly. No Kerberos probe or alternate transport.
        options.GssEncryptionMode = GssEncryptionMode.Disable;
        options.ApplicationName = "notesense";
        options.SearchPath = "public,pg_catalog";
        options.Options = "-c bytea_output=hex -c timezone=UTC";
        options.Pooling = capacity > 0;
        options.Timeout = 5;
        options.CommandTimeout = 30;
        options.KeepAlive = 10;
        options.IncludeErrorDetail = false;
        options.LogParameters = false;
        options.NoResetOnClose = false;
        if (capacity > 0)
        {
            options.MinPoolSize = 0;
            options.MaxPoolSize = capacity;
        }
        return options;
    }

    // Check TLS on the newly opened connection while still the login role.
    // SET ROLE used by recovery jobs hides that login's pg_stat_ssl row.
    internal async Task CheckTransport(Db db)
    {
        if (!Development)
            Require(await db.Value<bool>("SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()"), "unavailable");
    }

    public async Task<Db> Direct(CancellationToken token, int commandTimeout = 30)
    {
        var connection = new NpgsqlConnection(Configure().ConnectionString);
        try
        {
            await connection.OpenAsync(token);
            var db = new Db(connection, token) { CommandTimeout = commandTimeout };
            await CheckTransport(db);
            return db;
        }
        catch { await connection.DisposeAsync(); throw; }
    }
}

public sealed class Db(NpgsqlConnection connection, CancellationToken token, IDisposable? slot = null) : IAsyncDisposable
{
    public NpgsqlConnection Connection => connection;
    public CancellationToken Token => token;
    public double QueueMilliseconds { get; init; }
    public int CommandTimeout { get; init; } = 30;
    public async ValueTask DisposeAsync()
    {
        try { await connection.DisposeAsync(); }
        finally { slot?.Dispose(); }
    }

    private NpgsqlCommand Command(string sql, object?[] values)
    {
        var command = new NpgsqlCommand(sql, connection) { CommandTimeout = CommandTimeout };
        foreach (var value in values)
        {
            var p = new NpgsqlParameter { Value = value ?? DBNull.Value };
            if (value is Node node)
            {
                p.NpgsqlDbType = NpgsqlDbType.Jsonb;
                p.Value = node.ToJsonString();
            }
            command.Parameters.Add(p);
        }
        return command;
    }

    public async Task<int> Execute(string sql, params object?[] values)
    {
        await using var command = Command(sql, values);
        return await command.ExecuteNonQueryAsync(token);
    }

    public async Task<T> Value<T>(string sql, params object?[] values)
    {
        await using var command = Command(sql, values);
        object? result = await command.ExecuteScalarAsync(token);
        if (result is null or DBNull) return default!;
        return (T)result;
    }

    public async Task<List<Obj>> Rows(string sql, params object?[] values)
    {
        await using var command = Command(sql, values);
        await using var reader = await command.ExecuteReaderAsync(token);
        var results = new List<Obj>();
        while (await reader.ReadAsync(token))
        {
            var row = new Obj();
            for (int i = 0; i < reader.FieldCount; i++)
                row[reader.GetName(i)] = reader.IsDBNull(i) ? null : reader.GetDataTypeName(i) switch
                {
                    "jsonb" or "json" => Parse(reader.GetString(i)),
                    "bigint" => reader.GetInt64(i),
                    "integer" => reader.GetInt32(i),
                    "boolean" => reader.GetBoolean(i),
                    "double precision" => reader.GetDouble(i),
                    _ => reader.GetString(i)
                };
            results.Add(row);
        }
        return results;
    }
    public async Task<Obj?> One(string sql, params object?[] values) => (await Rows(sql, values)).SingleOrDefault();
    public async Task<T> Atomic<T>(Func<Task<T>> action, bool read = false)
    {
        await using var tx = await connection.BeginTransactionAsync(read ? IsolationLevel.RepeatableRead : IsolationLevel.ReadCommitted, token);
        if (read) await Execute("SET TRANSACTION READ ONLY");
        var result = await action();
        await tx.CommitAsync(token);
        return result;
    }
}

// The read queue, write queue and session pool each own their connections.
// Reader pressure cannot occupy the last writer or prevent logout.
public sealed class Pool : IAsyncDisposable
{
    private readonly ConcurrencyLimiter queue;
    private readonly NpgsqlDataSource source;
    public Pool(Database database, int capacity, int waiting, Func<Db, Task> initialise)
    {
        queue = new(new() { PermitLimit = capacity, QueueLimit = waiting, QueueProcessingOrder = QueueProcessingOrder.OldestFirst });
        var builder = new NpgsqlDataSourceBuilder(database.Configure(capacity).ConnectionString);
        builder.UsePhysicalConnectionInitializer(_ => throw new InvalidOperationException(), async connection =>
        {
            using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(15));
            var db = new Db(connection, timeout.Token);
            await database.CheckTransport(db);
            await initialise(db);
        });
        source = builder.Build();
    }

    public async Task<Db> Open(CancellationToken token)
    {
        long start = Stopwatch.GetTimestamp();
        var lease = await queue.AcquireAsync(1, token);
        try
        {
            Require(lease.IsAcquired, "busy");
            var elapsed = Stopwatch.GetElapsedTime(start).TotalMilliseconds;
            return new Db(await source.OpenConnectionAsync(token), token, lease) { QueueMilliseconds = elapsed };
        }
        catch { lease.Dispose(); throw; }
    }
    public void Clear() => source.Clear();
    public async ValueTask DisposeAsync()
    {
        await queue.DisposeAsync();
        await source.DisposeAsync();
    }
}
