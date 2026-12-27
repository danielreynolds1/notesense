using NoteSense;

using var shutdown = new CancellationTokenSource();
Console.CancelKeyPress += (_, e) => { e.Cancel = true; shutdown.Cancel(); };
try
{
    switch (args)
    {
        case ["identity"]:
            Console.WriteLine(JsonSerializer.Serialize(new { lineage = Id(), epoch = Id() }));
            break;
        case ["setup"] or ["drain"] or ["checkpoint"]:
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
                await using var db = await database.Direct(shutdown.Token);
                await Schema.Verify(db, database, catalog: true);
                if (args[0] == "setup") await journal.Initialize(db);
                if (args[0] == "drain") await journal.Drain(db);
                var checkpoint = (await journal.Verify(db)).Point;
                Console.WriteLine(JsonSerializer.Serialize(new { position = checkpoint.Position, digest = checkpoint.Tip }));
                break;
            }
        default:
            Console.Error.WriteLine("Expected identity, setup, checkpoint or drain.");
            return 2;
    }
    return 0;
}
catch (Exception e)
{
    Console.Error.WriteLine(e switch
    {
        Fault fault => fault.Code,
        Npgsql.PostgresException pg => "PostgreSQL " + pg.SqlState,
        Amazon.S3.AmazonS3Exception s3 => "Journal request failed " + (int)s3.StatusCode,
        _ => "Maintenance failed (" + e.GetType().Name + "). Verify environment and dependency health."
    });
    return 1;
}
