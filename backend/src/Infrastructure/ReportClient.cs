using System.Net;
using System.Security.Cryptography.X509Certificates;

namespace NoteSense.Infrastructure;

public sealed class ReportClient : IDisposable
{
    private readonly HttpClient client;
    private readonly string secret;
    private readonly SemaphoreSlim slots;

    public ReportClient(Database database)
    {
        var origin = new Uri(Installation.Setting("CONVERTER_URL"));
        Require(origin.UserInfo == "" && origin.AbsolutePath == "/" && origin.Query == "" &&
            (origin.Scheme == "https" || (database.Development && origin.IsLoopback && origin.Scheme == "http")));
        secret = Installation.Setting("CONVERTER_SECRET");
        Require(secret.Length >= 32);
        var handler = new SocketsHttpHandler
        {
            AllowAutoRedirect = false,
            UseCookies = false,
            ConnectTimeout = TimeSpan.FromSeconds(4),
            PooledConnectionLifetime = TimeSpan.FromMinutes(2)
        };
        if (Installation.Optional("CONVERTER_CA") is { } path)
        {
            var roots = new X509Certificate2Collection();
            roots.ImportFromPemFile(path);
            handler.SslOptions.CertificateChainPolicy = new X509ChainPolicy
            {
                TrustMode = X509ChainTrustMode.CustomRootTrust,
                DisableCertificateDownloads = true,
                RevocationMode = X509RevocationMode.NoCheck
            };
            handler.SslOptions.CertificateChainPolicy.CustomTrustStore.AddRange(roots);
        }
        client = new(handler) { BaseAddress = origin, Timeout = Timeout.InfiniteTimeSpan };
        slots = new(Installation.Limit("UPLOAD_SLOTS", 2, 12));
    }

    public async Task<T> Upload<T>(Func<Task<T>> handle)
    {
        Require(slots.Wait(0), "busy");
        try { return await handle(); }
        finally { slots.Release(); }
    }

    public async Task<Converted> Convert(string format, byte[] bytes, CancellationToken ct)
    {
        using var deadline = CancellationTokenSource.CreateLinkedTokenSource(ct);
        deadline.CancelAfter(TimeSpan.FromSeconds(32));
        using var request = new HttpRequestMessage(HttpMethod.Post, "/convert/" + format) { Content = new ByteArrayContent(bytes) };
        request.Content.Headers.ContentType = new("application/octet-stream");
        request.Headers.Authorization = new("Bearer", secret);
        using var reply = await client.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, deadline.Token);
        await using var stream = await reply.Content.ReadAsStreamAsync(deadline.Token);
        try
        {
            if (reply.StatusCode == HttpStatusCode.UnprocessableEntity)
            {
                var error = Parse(await Bounded.Read(stream, 2048, deadline.Token)).Fields("code field");
                var code = error["code"].Str();
                throw new ProtocolException(code is "image" or "layout" or "width" or "glyph" or "text" or "table" or "structure"
                    or "empty" or "size" or "visibility" or "markup" or "output" ? code : "conversion", 422, "file");
            }
            Require(reply.StatusCode == HttpStatusCode.OK && reply.Content.Headers.ContentType?.MediaType == "application/json"
                && reply.Content.Headers.ContentLength is null or <= Converted.MaxOutput, "unavailable");
            var data = await Bounded.Read(stream, Converted.MaxOutput, deadline.Token);
            var report = JsonSerializer.Deserialize<Converted>(data, Converted.Strict);
            Require(report != null);
            report.Validate(Hash(bytes));
            return report;
        }
        catch (Exception e) when (e is not (OperationCanceledException or ProtocolException { Status: 422 })) { throw new ProtocolException("unavailable"); }
    }

    public void Dispose() { client.Dispose(); slots.Dispose(); }
}
