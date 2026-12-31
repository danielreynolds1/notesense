using Amazon.Runtime;
using NoteSense.Infrastructure;
using Npgsql;

namespace NoteSense.Api;

public static class ApiServer
{
    public static WebApplication Build(string[] args, Action<IServiceCollection>? configure = null)
    {
        var builder = WebApplication.CreateSlimBuilder(args);
        builder.Logging.ClearProviders();
        builder.WebHost.ConfigureKestrel(options =>
        {
            options.AddServerHeader = false;
            options.Limits.MaxRequestBodySize = 17 * 1024 * 1024;
            options.Limits.RequestHeadersTimeout = TimeSpan.FromSeconds(15);
        });
        builder.Services.Configure<HostOptions>(options => options.ShutdownTimeout = TimeSpan.FromSeconds(35));
        var database = Database.Load();
        var services = builder.Services;
        services.Configure<RouteHandlerOptions>(options => options.ThrowOnBadRequest = true);
        services.AddSingleton(database);
        services.AddSingleton(TimeProvider.System);
        KeyRing.Configure(services, database);
        services.AddSingleton(IdentityOptions.Load(database));
        services.AddSingleton<Authority>();
        services.AddSingleton<RepositoryService>();
        services.AddHostedService(s => s.GetRequiredService<RepositoryService>());
        services.AddSingleton<Sessions>();
        services.AddSingleton<Membership>();
        services.AddSingleton<Catalogue>();
        services.AddSingleton<Search>();
        services.AddSingleton<Management>();
        services.AddSingleton<ReportClient>();
        configure?.Invoke(services);
        var app = builder.Build();

        app.Use(async (context, next) =>
        {
            var request = context.Request;
            var response = context.Response;
            response.Headers.XContentTypeOptions = "nosniff";
            response.Headers["Referrer-Policy"] = "no-referrer";
            bool api = request.Path.StartsWithSegments("/api");
            if (api) response.Headers.CacheControl = "private, no-store";
            var repository = app.Services.GetRequiredService<RepositoryService>();
            try
            {
                if (api && !request.Path.StartsWithSegments(Prefix + "/health"))
                {
                    Require(request.Path.StartsWithSegments(Prefix), "missing");
                    Require(repository.Ready, "unavailable");
                    if (repository.Preview)
                        Require(!request.Path.StartsWithSegments(Prefix + "/management") &&
                            !(request.Path.Value?.TrimEnd('/').EndsWith("/commits", StringComparison.OrdinalIgnoreCase) ?? false),
                            "unavailable");
                    if (!request.Path.StartsWithSegments(Prefix + "/management"))
                        Require(!request.Headers.ContainsKey("Authorization"), "forbidden");
                }
                await next(context);
                if (api && !response.HasStarted && response.StatusCode is 404 or 405) throw new ProtocolException("missing");
            }
            catch (Exception e) when (!response.HasStarted)
            {
                if (e is NpgsqlException and not PostgresException or AmazonServiceException or AmazonClientException)
                    repository.Uncertain();
                if (context.RequestAborted.IsCancellationRequested) return;
                var failure = e switch
                {
                    ProtocolException f => f,
                    JsonException => new ProtocolException("invalid"),
                    BadHttpRequestException b when b.StatusCode == 413 => new ProtocolException("too_large", 413),
                    BadHttpRequestException => new ProtocolException("invalid"),
                    _ => new ProtocolException("unavailable")
                };
                if (failure.Status == 503) Console.Error.WriteLine("Request unavailable (" + e.GetType().Name + (e is PostgresException pg ? " " + pg.SqlState : "") + ").");
                response.Headers.Remove("ETag");
                response.Headers.Remove("Content-Disposition");
                response.StatusCode = failure.Status;
                var envelope = new Obj { ["code"] = failure.Code };
                if (failure.Field != null) envelope["field"] = failure.Field;
                await response.WriteAsJsonAsync(envelope, Json, context.RequestAborted);
            }
        });

        app.MapGet(Prefix + "/health/live", () => Results.Ok());
        app.MapGet(Prefix + "/health", (RepositoryService r) => Results.Json(new { ready = r.Ready }, statusCode: r.Ready ? 200 : 503));
        app.MapPost(Prefix + "/sign-in", (HttpContext h, Sessions s, CancellationToken ct) => s.Begin(h, ct));
        app.MapGet(Prefix + "/callback", (HttpContext h, Sessions s, CancellationToken ct) => s.Callback(h, ct));
        app.MapGet(Prefix + "/session", (HttpRequest r, Sessions s, CancellationToken ct) => s.Session(r, ct));
        app.MapPost(Prefix + "/sign-out", (HttpContext h, Sessions s, CancellationToken ct) => s.Logout(h, ct));
        Catalogue.Map(app);
        Pages.Map(app);
        Search.Map(app);
        Editor.Map(app);
        Management.Map(app);
        return app;
    }
}
