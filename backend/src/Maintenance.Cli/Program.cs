using NoteSense.Infrastructure;
using NoteSense.Maintenance.Cli;

using var shutdown = new CancellationTokenSource();
Console.CancelKeyPress += (_, e) => { e.Cancel = true; shutdown.Cancel(); };
try
{
    switch (args)
    {
        case ["identity"]:
            Console.WriteLine(JsonSerializer.Serialize(new { lineage = Id(), epoch = Id() }));
            break;
        case ["restore"] or ["fence"] or ["activate"]:
            {
                var database = Database.Load();
                var target = database.Configure();
                Require(Installation.Setting("MAINTENANCE_TARGET") == target.Host + "/" + target.Database, "forbidden");
                using var store = S3Journal.Load(database.Development);
                var recovery = new Recovery(store, database, Recovery.Pin(database.Identity));
                await using var db = await database.Direct(shutdown.Token, commandTimeout: 1800);
                if (!database.Development)
                {
                    Require(await db.Value<bool>("SELECT session_user='ns_restore' AND current_database()='notesense'"), "forbidden");
                    await db.Execute("SET ROLE ns_setup");
                }
                object result = args[0] switch
                {
                    "restore" => await recovery.Restore(db),
                    "fence" => new { seal = await recovery.Fence(db, Installation.Setting("APPROVED_SEAL")) },
                    _ => await recovery.Activate(db, Installation.Setting("NEXT_EPOCH"), Installation.Setting("APPROVED_SEAL"))
                };
                Console.WriteLine(JsonSerializer.Serialize(result, Json));
                break;
            }
        case ["setup"] or ["drain"] or ["checkpoint"] or ["rebuild"] or ["monitor"]:
            {
                var database = Database.Load();
                using var store = S3Journal.Load(database.Development);
                var journal = new Journal(store, database.Identity);
                if (args[0] == "setup")
                {
                    if (database.Development && Installation.Optional("TEST_STORE") == "1")
                        await store.CreateDisposableBucket(shutdown.Token);
                    await store.CheckVersioning(shutdown.Token);
                    await Schema.Initialize(database, shutdown.Token);
                }
                await using var db = await database.Direct(shutdown.Token, commandTimeout: 1800);
                await Schema.Verify(db, database, catalog: true);
                if (args[0] == "setup")
                {
                    await journal.Initialize(db);
                    if (database.Development && Installation.Optional("SAMPLE_GROUP") is { } group)
                        await SampleData.Seed(db, database, journal, ObjectId(group));
                }
                if (args[0] == "drain") await journal.Drain(db);
                var checkpoint = (await journal.Verify(db)).Point;
                if (args[0] == "monitor")
                {
                    await store.CheckVersioning(shutdown.Token);
                    // A busy writer can be between SQL commit and remote CAS.
                    // Fail only if a confirmed head cannot catch this sample.
                    long position = (await Schema.Read(db)).Position;
                    if (checkpoint.Position < position)
                    {
                        await Task.Delay(TimeSpan.FromSeconds(10), shutdown.Token);
                        checkpoint = (await journal.Verify(db)).Point;
                    }
                    Require(checkpoint.Position >= position, "unavailable");
                    Require(await db.Value<bool>("""
                        SELECT last_archived_time >= clock_timestamp()-interval '5 minutes'
                            AND (last_failed_time IS NULL OR last_failed_time<=last_archived_time)
                        FROM pg_stat_archiver
                        """), "unavailable");
                    Console.WriteLine("{\"healthy\":true}");
                    break;
                }
                if (args[0] == "checkpoint")
                {
                    await store.CheckVersioning(shutdown.Token);
                    var current = await Schema.Read(db);
                    Require(current.Position == current.Confirmed && current.Position == checkpoint.Position
                        && current.Tip == checkpoint.Tip && !await db.Value<bool>("SELECT EXISTS(SELECT FROM outbox)")
                        && await store.Read(Journal.PathFor(checkpoint.Position + 1), shutdown.Token) == null, "unavailable");
                }
                if (args[0] == "rebuild")
                {
                    var count = await Projection.Rebuild(db);
                    await Schema.Verify(db, database, catalog: true);
                    Console.WriteLine(JsonSerializer.Serialize(new { fragments = count }));
                    break;
                }
                Console.WriteLine(JsonSerializer.Serialize(new { position = checkpoint.Position, digest = checkpoint.Tip }));
                break;
            }
        default:
            Console.Error.WriteLine("Expected identity, setup, checkpoint, monitor, drain, rebuild, restore, fence or activate.");
            return 2;
    }
    return 0;
}
catch (Exception e)
{
    Console.Error.WriteLine(e switch
    {
        ProtocolException fault => fault.Code,
        Npgsql.PostgresException pg => "PostgreSQL " + pg.SqlState,
        Amazon.S3.AmazonS3Exception s3 => "Journal request failed " + (int)s3.StatusCode,
        _ => "Maintenance failed (" + e.GetType().Name + "). Verify environment and dependency health."
    });
    return 1;
}
