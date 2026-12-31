using System.Net.Http.Headers;
using System.Security.Cryptography;
using System.Text;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.IdentityModel.JsonWebTokens;
using Microsoft.IdentityModel.Tokens;
using NoteSense.Infrastructure;

namespace NoteSense.Api;

public sealed record LoginAttempt(string State, string Verifier, string Nonce);
public sealed record AccessToken(string Bearer, long Expires, string? Refresh);
public sealed record Engineer(string Id, string Name);
public sealed record Machine(string Tenant, string App, string Principal, string[] Roles, long Expires)
{
    public const string Publish = "Reports.Publish", Grants = "Grants.Manage";
    public string Actor => App + "/" + Principal;
    public void Demand(string? role = null)
    {
        Require(Expires > Now(), "sign_in");
        Require(role == null ? Roles.Any(r => r is Publish or Grants) : Roles.Contains(role), "forbidden");
    }
}

public sealed record IdentityOptions(string Tenant, string Origin, string Client, string SecretValue, string Audience,
    string Issuer, Uri Graph, int TimeoutMs)
{
    public string Callback => Origin + Prefix + "/callback";
    public static IdentityOptions Load(Database db)
    {
        string tenant = db.Identity.Tenant;
        var origin = new Uri(Installation.Setting("ORIGIN"));
        Require(origin.GetLeftPart(UriPartial.Authority) == Installation.Setting("ORIGIN") && origin.UserInfo == ""
            && (origin.Scheme == "https" || (db.Development && origin.IsLoopback && origin.Scheme == "http")));
        string issuer = $"https://login.microsoftonline.com/{tenant}/v2.0";
        Uri graph = new("https://graph.microsoft.com/v1.0/me/transitiveMemberOf");
        if (db.Development && Installation.Optional("TEST_ISSUER") is { } local)
        {
            var loopback = new Uri(local);
            Require(loopback.IsLoopback && loopback.Scheme == "http" && loopback.GetLeftPart(UriPartial.Authority) == local);
            issuer = local;
            graph = new(local + "/v1.0/me/transitiveMemberOf");
        }
        string client = Installation.Setting("CLIENT_ID"), audience = ObjectId(Installation.Setting("AUDIENCE"));
        Require(client != audience);
        return new(tenant, origin.GetLeftPart(UriPartial.Authority), client, Installation.Setting("CLIENT_SECRET"),
            audience, issuer, graph, Installation.Limit("GRAPH_TIMEOUT_MS", 5000, 10000));
    }
}

public sealed class Authority(IdentityOptions options) : IDisposable
{
    public HttpClient Http { get; } = new(new SocketsHttpHandler
    {
        AllowAutoRedirect = false,
        UseCookies = false,
        PooledConnectionLifetime = TimeSpan.FromMinutes(5),
        ConnectTimeout = TimeSpan.FromSeconds(4),
        MaxConnectionsPerServer = 64
    })
    { MaxResponseContentBufferSize = 2_097_152, Timeout = TimeSpan.FromSeconds(10) };
    private sealed record Discovery(string Authorization, string Token, IList<SecurityKey> Keys, long Fetched);
    private readonly SemaphoreSlim loading = new(1, 1);
    private readonly JsonWebTokenHandler handler = new() { MapInboundClaims = false, MaximumTokenSizeInBytes = 65_536 };
    private volatile Discovery? cached;

    private async Task<Discovery> Configuration(CancellationToken ct, bool rollover = false)
    {
        var ttl = rollover ? 30_000 : 3_600_000;
        if (cached is { } fresh && Now() - fresh.Fetched < ttl) return fresh;
        await loading.WaitAsync(ct);
        try
        {
            if (cached is { } existing && Now() - existing.Fetched < ttl) return existing;
            var metadata = Parse(await Http.GetByteArrayAsync(options.Issuer + "/.well-known/openid-configuration", ct));
            Require(metadata["issuer"].Str() == options.Issuer, "unavailable");
            string Endpoint(string name)
            {
                var endpoint = new Uri(metadata[name].Str());
                Require(endpoint.UserInfo == "" && endpoint.Fragment == "" &&
                    endpoint.GetLeftPart(UriPartial.Authority) == new Uri(options.Issuer).GetLeftPart(UriPartial.Authority), "unavailable");
                return endpoint.AbsoluteUri;
            }
            var jwks = new JsonWebKeySet(await Http.GetStringAsync(Endpoint("jwks_uri"), ct));
            return cached = new(Endpoint("authorization_endpoint"), Endpoint("token_endpoint"), jwks.GetSigningKeys(), Now());
        }
        finally { loading.Release(); }
    }

    public async Task<string> Location(LoginAttempt pending, CancellationToken ct)
    {
        string challenge = WebEncoders.Base64UrlEncode(SHA256.HashData(Encoding.ASCII.GetBytes(pending.Verifier)));
        return QueryHelpers.AddQueryString((await Configuration(ct)).Authorization, new Dictionary<string, string?>
        {
            ["client_id"] = options.Client,
            ["redirect_uri"] = options.Callback,
            ["response_type"] = "code",
            ["response_mode"] = "query",
            ["scope"] = "openid profile offline_access https://graph.microsoft.com/User.Read",
            ["nonce"] = pending.Nonce,
            ["state"] = pending.State,
            ["code_challenge"] = challenge,
            ["code_challenge_method"] = "S256",
            ["prompt"] = "select_account"
        });
    }

    private async Task<Node> Validate(string raw, string audience, CancellationToken ct)
    {
        var discovery = await Configuration(ct);
        try
        {
            Require(raw.Length <= 65_536 && handler.CanReadToken(raw), "sign_in");
            var pieces = raw.Split('.');
            Require(pieces.Length == 3, "sign_in");
            var header = Parse(WebEncoders.Base64UrlDecode(pieces[0]));
            Require(header["alg"].Str() == "RS256" && !string.IsNullOrEmpty(header["kid"].Str()), "sign_in");
            if (!discovery.Keys.Any(k => k.KeyId == header["kid"].Str())) discovery = await Configuration(ct, true);
            var result = await handler.ValidateTokenAsync(raw, new TokenValidationParameters
            {
                RequireSignedTokens = true,
                ValidateIssuerSigningKey = true,
                IssuerSigningKeys = discovery.Keys,
                ValidAlgorithms = [SecurityAlgorithms.RsaSha256],
                TryAllIssuerSigningKeys = false,
                ValidateIssuer = true,
                ValidIssuer = options.Issuer,
                ValidateAudience = true,
                ValidAudience = audience,
                IgnoreTrailingSlashWhenValidatingAudience = false,
                ValidateLifetime = true,
                RequireExpirationTime = true,
                ClockSkew = TimeSpan.Zero,
                IncludeTokenOnFailedValidation = false,
                LogValidationExceptions = false
            });
            Require(result.IsValid && result.SecurityToken is JsonWebToken, "sign_in");
            var payload = Parse(WebEncoders.Base64UrlDecode(pieces[1]));
            Require(payload["aud"].Str() == audience && payload["iss"].Str() == options.Issuer
                    && ObjectId(payload["tid"].Str()) == options.Tenant, "sign_in");
            ObjectId(payload["oid"].Str());
            return payload;
        }
        catch (Exception e) when (e is not (OperationCanceledException or HttpRequestException)) { throw new ProtocolException("sign_in"); }
    }

    public async Task<Machine> Authenticate(HttpRequest request, string? role, CancellationToken ct)
    {
        Require(!request.Cookies.ContainsKey(Sessions.Cookie) && !request.Cookies.ContainsKey(Sessions.Pending)
            && !request.Headers.ContainsKey("X-Context") && !request.Headers.ContainsKey("X-CSRF"), "forbidden");
        Require(request.Headers.Authorization.Count == 1 && AuthenticationHeaderValue.TryParse(request.Headers.Authorization, out _), "sign_in");
        var header = AuthenticationHeaderValue.Parse(request.Headers.Authorization.ToString());
        Require(string.Equals(header.Scheme, "Bearer", StringComparison.OrdinalIgnoreCase) && header.Parameter != null, "sign_in");
        var claims = await Validate(header.Parameter, options.Audience, ct);
        Require(claims["idtyp"]?.ToString() == "app" && claims["ver"]?.ToString() == "2.0" && !claims.AsObject().ContainsKey("scp"), "forbidden");
        Require(claims["roles"] is Arr && claims["azp"] != null, "forbidden");
        var caller = new Machine(options.Tenant, ObjectId(claims["azp"].Str()), ObjectId(claims["oid"].Str()),
            claims["roles"].ArrayOf().Select(role => role.Str()).ToArray(), checked(claims["exp"]!.GetValue<long>() * 1000));
        caller.Demand(role);
        return caller;
    }

    private async Task<Node> Redeem(Dictionary<string, string> fields, CancellationToken ct)
    {
        var configuration = await Configuration(ct);
        fields.Add("client_id", options.Client);
        fields.Add("client_secret", options.SecretValue);
        using var form = new FormUrlEncodedContent(fields);
        using var reply = await Http.PostAsync(configuration.Token, form, ct);
        Require(reply.IsSuccessStatusCode, (int)reply.StatusCode < 500 ? "sign_in" : "unavailable");
        var response = Parse(await reply.Content.ReadAsByteArrayAsync(ct));
        Require(response["token_type"].Str().Equals("Bearer", StringComparison.OrdinalIgnoreCase), "sign_in");
        return response;
    }

    private static AccessToken Access(Node tokens, string? prior = null) =>
        new(tokens["access_token"].LabelToken(), Now() + 1000L * (tokens["expires_in"]?.ReadInteger(0, 86400) ?? 3600),
            tokens["refresh_token"]?.Str() ?? prior);

    public async Task<(Engineer, AccessToken)> Login(string code, LoginAttempt attempt, CancellationToken ct)
    {
        var tokens = await Redeem(new()
        {
            ["code"] = code,
            ["grant_type"] = "authorization_code",
            ["code_verifier"] = attempt.Verifier,
            ["redirect_uri"] = options.Callback
        }, ct);
        var claims = await Validate(tokens["id_token"].Str(), options.Client, ct);
        Require(claims["sub"].Str().Length > 0 && Same(claims["nonce"].Str(), attempt.Nonce) && claims["idtyp"]?.ToString() != "app", "sign_in");
        string id = ObjectId(claims["oid"].Str());
        var name = claims["name"]?.Str().Trim();
        if (string.IsNullOrEmpty(name)) name = "Engineer " + id[..8];
        return (new(id, string.Concat(name.EnumerateRunes().Take(100))), Access(tokens));
    }

    public async Task<AccessToken> Renew(Engineer engineer, AccessToken old, CancellationToken ct)
    {
        Require(old.Refresh != null, "sign_in");
        var tokens = await Redeem(new() { ["grant_type"] = "refresh_token", ["refresh_token"] = old.Refresh }, ct);
        if (tokens["id_token"] != null)
        {
            var claims = await Validate(tokens["id_token"].Str(), options.Client, ct);
            Require(ObjectId(claims["oid"].Str()) == engineer.Id, "sign_in");
        }
        return Access(tokens, old.Refresh);
    }

    public void Dispose() { Http.Dispose(); loading.Dispose(); }
}

internal static class Credentials
{
    public static string LabelToken(this Node? raw)
    {
        string token = raw.Str();
        Require(token.Length is > 0 and <= 131072 && !token.Any(char.IsWhiteSpace), "sign_in");
        return token;
    }
}
