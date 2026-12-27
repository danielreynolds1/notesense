using NoteSense;

var app = WebApplication.CreateSlimBuilder(args).Build();
app.MapGet(Prefix + "/health/live", () => Results.Ok());
app.Run();
