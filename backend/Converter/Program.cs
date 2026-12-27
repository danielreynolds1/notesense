var app = WebApplication.CreateSlimBuilder(args).Build();
app.MapGet("/live", () => Results.Ok());
app.Run();
