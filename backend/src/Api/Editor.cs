using System.Security.Cryptography;
using System.Text.RegularExpressions;
using System.Text;
using Microsoft.AspNetCore.StaticFiles;
using NoteSense.Infrastructure;

namespace NoteSense.Api;

internal static class Editor
{
    private static string Digest(byte[] value) => Convert.ToBase64String(SHA256.HashData(value));

    public static void Map(WebApplication app)
    {
        if (Installation.Optional("WEB_ROOT") is not { } root) return;
        var html = File.ReadAllText(Path.Combine(root, "index.html"));
        Require(html.Contains("</head>", StringComparison.Ordinal));
        var index = Encoding.UTF8.GetBytes(html.Replace("</head>", "<meta name=\"notesense-service\" content=\"v2\"></head>", StringComparison.Ordinal));
        var files = new SortedDictionary<string, string>(StringComparer.Ordinal) { ["/"] = Digest(index) };
        var assets = JsonSerializer.Deserialize<string[]>(File.ReadAllBytes(Path.Combine(root, "shell.json")), Json);
        Require(assets is { Length: > 0 } && assets.All(path => Regex.IsMatch(path,
            @"\Aassets/[A-Za-z0-9_.-]+\.(js|css|woff2?|svg|png)\z", RegexOptions.CultureInvariant)));
        var types = new FileExtensionContentTypeProvider();
        foreach (string path in assets.Concat(["eraser.svg", "notesense.svg", "shell.json", "licences/noto-sans.txt", "licences/noto-sans-mono.txt"]))
        {
            Require(types.TryGetContentType(path, out var mime));
            string url = "/" + path;
            var data = File.ReadAllBytes(Path.Combine(root, path));
            if (path.StartsWith("assets/", StringComparison.Ordinal) || path.EndsWith(".svg", StringComparison.Ordinal))
                files.Add(url, Digest(data));
            app.MapGet(url, (HttpContext h) =>
            {
                h.Response.Headers.CacheControl = path.StartsWith("assets/", StringComparison.Ordinal)
                    ? "public, max-age=31536000, immutable" : "no-cache";
                return Results.Bytes(data, mime);
            });
        }
        // The worker runs in the browser. Only the build manifest, icons and
        // identical public HTML participate in the integrity-checked cache.
        var worker = File.ReadAllText(Path.Combine(root, "offline.js"));
        var version = Digest(Encoding.UTF8.GetBytes(JsonSerializer.Serialize(files, Json) + worker));
        var script = Encoding.UTF8.GetBytes("const shell = " + JsonSerializer.Serialize(new { version, files }, Json) + ";\n" + worker);
        foreach (string path in new[] { "/", "/index.html", "/notesense-sw.js" })
            app.MapGet(path, (HttpContext h) =>
            {
                h.Response.Headers.CacheControl = "no-cache";
                return path == "/notesense-sw.js" ? Results.Bytes(script, "text/javascript; charset=utf-8")
                    : Results.Bytes(index, "text/html; charset=utf-8");
            });
    }
}
