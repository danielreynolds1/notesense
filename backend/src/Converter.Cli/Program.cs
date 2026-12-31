using NoteSense.Converter.Cli;

if (args is ["worker", "html" or "markdown"]) return await Worker.Run(args[1]);

var builder = WebApplication.CreateSlimBuilder(args);
builder.Logging.ClearProviders();
builder.WebHost.UseKestrelHttpsConfiguration();
builder.WebHost.ConfigureKestrel(options =>
{
    options.AddServerHeader = false;
    options.Limits.MaxRequestBodySize = Converted.MaxSourceBytes;
    options.Limits.RequestHeadersTimeout = TimeSpan.FromSeconds(8);
});
var secret = Environment.GetEnvironmentVariable("NOTESENSE_CONVERTER_SECRET");
Require(secret is { Length: >= 32 });
int Limit(string key, int fallback, int upper)
{
    string? value = Environment.GetEnvironmentVariable("NOTESENSE_" + key);
    if (value == null) return fallback;
    Require(int.TryParse(value, out var n) && n > 0 && n <= upper);
    return n;
}
var slots = new SemaphoreSlim(Limit("CONVERSION_SLOTS", 1, 8));
var timeout = TimeSpan.FromMilliseconds(Limit("CONVERSION_TIMEOUT_MS", 30000, 30000));
builder.Services.Configure<HostOptions>(options => options.ShutdownTimeout = TimeSpan.FromSeconds(35));
var app = builder.Build();
app.MapGet("/live", () => Results.Ok());
app.MapPost("/convert/{format}", async (string format, HttpContext http) =>
{
    http.Response.Headers.CacheControl = "private, no-store";
    try
    {
        Require(Same(http.Request.Headers.Authorization, "Bearer " + secret), "sign_in");
        Require(format is "html" or "markdown", "unsupported", 415);
        Require(http.Request.ContentType == "application/octet-stream", "unsupported", 415);
        Require(slots.Wait(0), "busy");
        try
        {
            using var deadline = CancellationTokenSource.CreateLinkedTokenSource(http.RequestAborted, app.Lifetime.ApplicationStopping);
            deadline.CancelAfter(timeout);
            byte[] bytes = await Bounded.Read(http.Request.Body, Converted.MaxSourceBytes, deadline.Token);
            return await Worker.Execute(format, bytes, deadline.Token);
        }
        finally { slots.Release(); }
    }
    catch (Exception e)
    {
        var fault = e as ProtocolException ?? (e is BadHttpRequestException { StatusCode: 413 } ? new ProtocolException("too_large", 413) : new ProtocolException("unavailable"));
        return Results.Json(new { code = fault.Code, field = "file" }, statusCode: fault.Status);
    }
});
await app.RunAsync();
return 0;
