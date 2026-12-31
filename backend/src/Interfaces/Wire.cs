using System.Diagnostics.CodeAnalysis;
using System.Globalization;
using System.Security.Cryptography;
using System.Text.Json.Nodes;
using System.Text;

namespace NoteSense.Interfaces;

public sealed class ProtocolException(string code, int? status = null, string? field = null) : Exception(code)
{
    public string Code { get; } = code;
    public string? Field { get; } = field;
    public int Status { get; } = status ?? code switch
    {
        "sign_in" => 401,
        "forbidden" => 403,
        "missing" => 404,
        "stale" or "epoch" or "replay" or "cursor" => 409,
        "busy" or "unavailable" => 503,
        _ => 400
    };
}

public static class Wire
{
    public const string Prefix = "/api/v2";
    public const long SafeInteger = 9_007_199_254_740_991;
    public static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        AllowDuplicateProperties = false,
        PropertyNameCaseInsensitive = false,
        MaxDepth = 96,
        NumberHandling = System.Text.Json.Serialization.JsonNumberHandling.Strict
    };
    private static readonly JsonDocumentOptions Strict = new() { AllowDuplicateProperties = false, MaxDepth = 96 };
    public static void Require([DoesNotReturnIf(false)] bool condition, string code = "invalid", int? status = null, string? field = null)
    {
        if (!condition) throw new ProtocolException(code, status, field);
    }

    public static string Id() => Guid.NewGuid().ToString("D");
    public static string Id(string? value)
    {
        Require(value is { Length: > 0 and <= 256 } && value.All(c => char.IsAsciiLetterOrDigit(c) || c is '_' or '-'));
        return value;
    }
    public static string ObjectId(string? value)
    {
        Require(Guid.TryParseExact(value, "D", out var parsed) && parsed != Guid.Empty);
        return parsed.ToString("D");
    }
    public static string Secret() => System.Buffers.Text.Base64Url.EncodeToString(RandomNumberGenerator.GetBytes(32));
    public static long Now() => DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
    public static string Hash(ReadOnlySpan<byte> bytes) => Convert.ToHexStringLower(SHA256.HashData(bytes));
    public static string Hash(string text) => Hash(Encoding.UTF8.GetBytes(text));
    public static bool Same(string? a, string b) => a != null &&
        CryptographicOperations.FixedTimeEquals(Encoding.UTF8.GetBytes(a), Encoding.UTF8.GetBytes(b));

    public static Node Parse(string data) => Parse(Encoding.UTF8.GetBytes(data));
    public static Node Parse(ReadOnlySpan<byte> data)
    {
        try { return Node.Parse(data, documentOptions: Strict) ?? throw new ProtocolException("invalid"); }
        catch (JsonException) { throw new ProtocolException("invalid"); }
    }

    public static Obj Fields(this Node? node, string required, string optional = "")
    {
        Require(node is Obj);
        var obj = (Obj)node;
        var keys = required.Split(' ', StringSplitOptions.RemoveEmptyEntries);
        var allowed = optional.Split(' ', StringSplitOptions.RemoveEmptyEntries);
        Require(obj.All(kv => keys.Contains(kv.Key) || allowed.Contains(kv.Key)), "unsupported");
        Require(keys.All(obj.ContainsKey));
        return obj;
    }
    public static Arr ArrayOf(this Node? node, int min = 0, int max = int.MaxValue)
    {
        Require(node is Arr && ((Arr)node).Count >= min && ((Arr)node).Count <= max);
        return (Arr)node;
    }
    public static string Str(this Node? node)
    {
        Require(node is JsonValue && node.GetValueKind() == JsonValueKind.String);
        try
        {
            var text = node.GetValue<string>();
            Require(!text.Contains('\0'));
            return text;
        }
        catch (InvalidOperationException) { throw new ProtocolException("invalid"); }
    }
    public static string Key(this Node? node) => Id(node.Str());
    public static string Label(this Node? node)
    {
        var s = node.Str();
        Require(s.Length is > 0 and <= 512 && s == s.Trim() && s.All(c => c >= ' '));
        return s;
    }
    public static double Number(this Node? node)
    {
        Require(node is JsonValue && node.GetValueKind() == JsonValueKind.Number);
        Require(double.TryParse(node.ToJsonString(), NumberStyles.Float, CultureInfo.InvariantCulture, out var n) && double.IsFinite(n));
        return n;
    }
    public static int ReadInteger(this Node? node, int min = 0, int max = int.MaxValue)
    {
        var n = node.Number();
        Require(n >= min && n <= max && n == Math.Truncate(n));
        return (int)n;
    }
    public static Arr Collect<T>(this IEnumerable<T> items, Func<T, Node?> convert)
    {
        var result = new Arr();
        foreach (var item in items) result.Add(convert(item));
        return result;
    }
}
