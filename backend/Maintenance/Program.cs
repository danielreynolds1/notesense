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
        case ["setup"]:
            await Schema.Initialize(Database.Load(), shutdown.Token);
            Console.WriteLine("Repository schema verified.");
            break;
        default:
            Console.Error.WriteLine("Expected identity or setup.");
            return 2;
    }
    return 0;
}
catch (Exception e)
{
    Console.Error.WriteLine(e is Fault fault ? fault.Code : "Maintenance failed. Verify environment and dependency health.");
    return 1;
}
