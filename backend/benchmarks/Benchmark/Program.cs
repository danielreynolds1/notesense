using System.Text;
using NoteSense.Api;
using NoteSense.Infrastructure;

if (args is ["plans"])
{
    Console.WriteLine(JsonSerializer.Serialize(new { Search.Indexed, Search.Scan }, Json));
    return;
}
Require(Installation.Optional("DEVELOPMENT") == "1");
ApiServer.Build(args, services => services.AddSingleton<ICandidates, Elastic>()).Run();

// Only the disposable benchmark host can register this implementation. A
// single writer publishes the checkpoint file atomically after refreshing
// the entire batch. PostgreSQL and this file must agree across the request.
internal sealed class Elastic : ICandidates, IDisposable
{
    private readonly string path = Installation.Setting("BENCHMARK_CHECKPOINT");
    private readonly HttpClient http = new(new SocketsHttpHandler { AllowAutoRedirect = false, UseProxy = false })
    {
        BaseAddress = new Uri(Installation.Setting("BENCHMARK_ENDPOINT")),
        Timeout = TimeSpan.FromSeconds(2),
        MaxResponseContentBufferSize = 2 << 20
    };

    public async Task<string[]?> Find(string query, State state, CancellationToken token)
    {
        Require(http.BaseAddress is { Host: "127.0.0.1", Scheme: "http" });
        var original = await File.ReadAllTextAsync(path, token);
        var current = Parse(original);
        if (current["epoch"].Str() != state.Identity.Epoch || current["lineage"].Str() != state.Identity.Lineage ||
            current["position"].Str() != state.Position.ToString(System.Globalization.CultureInfo.InvariantCulture)
            || current["tip"].Str() != state.Tip) return null;
        var chars = query.EnumerateRunes().ToArray();
        HashSet<string> grams = [];
        for (int n = 0; n < chars.Length - 2 && grams.Count < 16; n++)
            grams.Add(chars[n].ToString() + chars[n + 1] + chars[n + 2]);
        var filter = grams.Select(gram => (object)new { term = new { grams = gram } }).ToList();
        var value = "*" + query.Replace("\\", "\\\\").Replace("*", "\\*").Replace("?", "\\?") + "*";
        filter.Add(new { wildcard = new { normal = new { value } } });
        var body = new
        {
            track_total_hits = true,
            size = 4096,
            _source = false,
            sort = new[] { "_doc" },
            query = new { @bool = new { filter } }
        };
        using var payload = new StringContent(JsonSerializer.Serialize(body), Encoding.UTF8, "application/json");
        using var response = await http.PostAsync("/library/_search?request_cache=false", payload, token);
        if (!response.IsSuccessStatusCode || original != await File.ReadAllTextAsync(path, token)) return null;
        var data = Parse(await response.Content.ReadAsByteArrayAsync(token));
        var results = data["hits"]!;
        var hits = results["hits"].ArrayOf(0, 4096);
        if (data["timed_out"]!.GetValue<bool>() || data["_shards"]!["failed"].ReadInteger() != 0 ||
            data["_shards"]!["successful"].ReadInteger() != 1 || results["total"]!["relation"].Str() != "eq" ||
            results["total"]!["value"].ReadInteger() != hits.Count) return null;
        var ids = hits.Select(h => h!["_id"].Key()).ToArray();
        return ids.Distinct().Count() == ids.Length ? ids : null;
    }
    public void Dispose() => http.Dispose();
}
