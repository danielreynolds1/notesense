using System.Text;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.Net.Http.Headers;
using NoteSense.Domain;
using NoteSense.Infrastructure;

namespace NoteSense.Api;

internal static class Uploads
{
    private static readonly UTF8Encoding Utf8 = new(false, true);
    private static string Value(Microsoft.Extensions.Primitives.StringSegment raw) =>
        HeaderUtilities.RemoveQuotes(raw).Value ?? "";

    public static async Task<Submission> Read(HttpRequest request, CancellationToken ct)
    {
        Require(request.ContentLength is null or <= 17 * 1024 * 1024, "too_large", 413, "file");
        Require(MediaTypeHeaderValue.TryParse(request.ContentType, out var header) &&
            header.MediaType.Equals("multipart/form-data", StringComparison.OrdinalIgnoreCase), "unsupported", 415, "Content-Type");
        string boundary = Value(header.Boundary);
        Require(boundary.Length is > 0 and <= 70 && boundary.All(c => char.IsAscii(c) && !char.IsControl(c)), "invalid", 400, "boundary");
        string? title = null, format = null;
        byte[]? source = null;
        try
        {
            var reader = new MultipartReader(boundary, request.Body) { HeadersCountLimit = 8, HeadersLengthLimit = 4096 };
            while (await reader.ReadNextSectionAsync(ct) is { } section)
            {
                Require(section.Headers != null && section.Headers.All(p =>
                    p.Value.Count == 1 && (p.Key.Equals("Content-Disposition", StringComparison.OrdinalIgnoreCase) ||
                                           p.Key.Equals("Content-Type", StringComparison.OrdinalIgnoreCase))), "invalid", 400, "file");
                Require(ContentDispositionHeaderValue.TryParse(section.ContentDisposition, out var part)
                    && part.DispositionType.Equals("form-data", StringComparison.OrdinalIgnoreCase)
                    && part.Parameters.Select(p => p.Name.Value).Distinct(StringComparer.OrdinalIgnoreCase).Count() == part.Parameters.Count,
                    "invalid", 400, "Content-Disposition");
                string key = Value(part.Name);
                var isFile = part.FileName.HasValue || part.FileNameStar.HasValue;
                if (key == "title")
                {
                    Require(title == null && !isFile, "invalid", 400, "title");
                    title = Utf8.GetString(await Bounded.Read(section.Body, 2048, ct));
                    Require(title.Length is > 0 and <= 512 && UnicodeText.Trim(title) == title && title.All(c => !char.IsControl(c)),
                        "invalid", 400, "title");
                    continue;
                }
                Require(key == "file" && isFile && source == null, "invalid", 400, "file");
                Require(MediaTypeHeaderValue.TryParse(section.ContentType, out var media) &&
                    media.Parameters.All(p => p.Name.Equals("charset", StringComparison.OrdinalIgnoreCase) &&
                        Value(p.Value).Equals("utf-8", StringComparison.OrdinalIgnoreCase)), "unsupported", 415, "file");
                format = media.MediaType.Value?.ToLowerInvariant() switch
                {
                    "text/html" => "html",
                    "text/markdown" => "markdown",
                    _ => throw new ProtocolException("unsupported", 415, "file")
                };
                source = await Bounded.Read(section.Body, Converted.MaxSourceBytes, ct);
                Require(source.Length > 0, "empty", 422, "file");
            }
        }
        catch (DecoderFallbackException) { throw new ProtocolException("invalid", 400, "title"); }
        catch (Exception e) when (e is InvalidDataException || e is IOException and not BadHttpRequestException)
        { throw new ProtocolException("invalid", 400, "file"); }
        Require(title != null, "invalid", 400, "title");
        Require(format != null && source != null, "invalid", 400, "file");
        return new(title, format, source);
    }
}
