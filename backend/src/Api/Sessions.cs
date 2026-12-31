using Microsoft.AspNetCore.DataProtection;
using NoteSense.Infrastructure;

namespace NoteSense.Api;

public sealed record Login(Engineer Author, string Context, string Csrf, string Epoch, string Key, long Expires, AccessToken Access)
{
    public object Public => new { Author, Context, Csrf, Epoch };
}
public sealed record Viewer(Login Session, string[] Groups, long Until, double DirectoryMs, bool Preview = false)
{
    public Engineer Author => Session.Author;

    private string? access;
    // Check the effective set before dispatch and again outside the read
    // snapshot, even if the request was queued on another API instance.
    public async Task CheckAccess(Db db)
    {
        var current = await db.Value<string>("""
            SELECT encode(sha256(convert_to(coalesce((
                SELECT string_agg(a.id,',' ORDER BY a.id) FROM analyses a
                WHERE EXISTS (SELECT FROM grants g WHERE g.analysis=a.id AND g.group_id=ANY($5))
            ),''),'UTF8')),'hex')
            FROM login.sessions s JOIN repository r ON r.singleton
            WHERE s.id=$1 AND s.author=$2 AND s.context=$3 AND s.expires>$4
              AND r.ready<>$7 AND r.epoch=$6 AND (NOT $7 OR EXISTS (SELECT FROM recovery WHERE verified))
            """, Session.Key, Author.Id, Session.Context, Now(), Groups, Session.Epoch, Preview);
        Require(current != null && Until > Now(), "sign_in");
        access ??= current;
        Require(current == access, "missing");
    }

    public async Task Active(Db db)
    {
        Require(Until > Now() && await db.Value<bool>("""
            SELECT EXISTS (SELECT 1 FROM login.sessions WHERE id=$1 AND author=$2 AND context=$3 AND expires>$4)
            """, Session.Key, Author.Id, Session.Context, Now()), "sign_in");
    }

    public async Task Permit(Db db, string page)
    {
        await Active(db);
        Require(await db.Value<bool>("""
            SELECT EXISTS (SELECT 1 FROM pages p JOIN grants g ON g.analysis=p.analysis
                           WHERE p.id=$1 AND g.group_id=ANY($2))
            """, page, Groups), "missing");
    }
}

public sealed class Sessions(RepositoryService repository, IdentityOptions options, Authority authority,
    IDataProtectionProvider protection, IHostApplicationLifetime lifetime)
{
    public const string Cookie = "__Host-notesense-repository", Pending = Cookie + "-login";
    private const int Seconds = 8 * 3600;
    private readonly IDataProtector attempts = protection.CreateProtector("login-attempt:v2");
    private readonly IDataProtector sessions = protection.CreateProtector("reader-session:v2");

    private static CookieOptions Flags(int seconds) => new()
    {
        HttpOnly = true,
        Secure = true,
        SameSite = Microsoft.AspNetCore.Http.SameSiteMode.Lax,
        Path = "/",
        MaxAge = TimeSpan.FromSeconds(seconds),
        IsEssential = true
    };
    private static string Key(HttpRequest request, string cookie = Cookie) => Hash(request.Cookies[cookie] ?? "");
    private void Origin(HttpRequest request) => Require(request.Headers.Origin.Count == 1 && request.Headers.Origin == options.Origin, "forbidden");

    private static T Unseal<T>(IDataProtector protector, byte[] bytes)
    {
        try { return JsonSerializer.Deserialize<T>(protector.Unprotect(bytes), Json) ?? throw new ProtocolException("sign_in"); }
        catch (System.Security.Cryptography.CryptographicException) { throw new ProtocolException("sign_in"); }
    }
    private byte[] Seal(Login session) => sessions.Protect(JsonSerializer.SerializeToUtf8Bytes(session, Json));

    public async Task<IResult> Begin(HttpContext http, CancellationToken ct)
    {
        Origin(http.Request);
        var attempt = new LoginAttempt(Secret(), Secret(), Secret());
        var location = await authority.Location(attempt, ct);
        var cookie = Secret();
        await using var db = await repository.Sessions.Open(ct);
        await db.Execute("DELETE FROM login.attempts WHERE expires<=$1", Now());
        await db.Execute("DELETE FROM login.sessions WHERE expires<=$1", Now());
        Require(await db.Value<bool>("SELECT (SELECT count(*) FROM login.attempts)<1024 AND (SELECT count(*) FROM login.sessions)<10000"), "busy");
        await db.Execute("INSERT INTO login.attempts VALUES($1,$2,$3)", Hash(cookie), Now() + 300_000,
            attempts.Protect(JsonSerializer.SerializeToUtf8Bytes(attempt, Json)));
        http.Response.Cookies.Append(Pending, cookie, Flags(300));
        return Results.Json(new { location });
    }

    public async Task<IResult> Callback(HttpContext http, CancellationToken ct)
    {
        http.Response.Cookies.Delete(Pending, Flags(0));
        string target = "/?signin=failed";
        try
        {
            var request = http.Request;
            byte[]? bytes;
            await using (var db = await repository.Sessions.Open(ct))
                bytes = await db.Value<byte[]?>("DELETE FROM login.attempts WHERE id=$1 AND expires>$2 RETURNING payload", Key(request, Pending), Now());
            Require(bytes != null && request.Query["state"].Count == 1 && request.Query["code"].Count == 1
                    && !request.Query.ContainsKey("error"), "sign_in");
            var attempt = Unseal<LoginAttempt>(attempts, bytes);
            Require(Same(request.Query["state"], attempt.State), "sign_in");
            var (author, access) = await authority.Login(request.Query["code"].ToString(), attempt, ct);
            var cookie = Secret();
            var login = new Login(author, Secret(), Secret(), repository.Identity.Epoch, Hash(cookie), Now() + Seconds * 1000L, access);
            await using var writer = await repository.Sessions.Open(ct);
            await writer.Atomic(async () =>
            {
                await writer.Execute("DELETE FROM login.sessions WHERE id=$1", Key(request));
                await writer.Execute("INSERT INTO login.sessions VALUES($1,$2,$3,$4,$5)", login.Key, login.Expires,
                    author.Id, login.Context, Seal(login));
                return true;
            });
            http.Response.Cookies.Append(Cookie, cookie, Flags(Seconds));
            target = "/?signin=complete";
        }
        catch (Exception e) when (e is ProtocolException or HttpRequestException or JsonException or OperationCanceledException)
        {
            // Do not return a provider error, token or callback parameter to the editor.
        }
        http.Response.Headers.Location = target;
        return Results.StatusCode(303);
    }

    private async Task<Login?> Lookup(Db db, string key, bool locked = false)
    {
        var bytes = await db.Value<byte[]?>("SELECT payload FROM login.sessions WHERE id=$1 AND expires>$2" +
            (locked ? " FOR UPDATE" : ""), key, Now());
        if (bytes == null) return null;
        var session = Unseal<Login>(sessions, bytes);
        Require(session.Epoch == repository.Identity.Epoch && session.Key == key && session.Expires > Now(), "sign_in");
        return session;
    }

    public async Task<IResult> Session(HttpRequest request, CancellationToken ct)
    {
        Login? login = null;
        if (request.Cookies.ContainsKey(Cookie))
        {
            await using var db = await repository.Sessions.Open(ct);
            login = await Lookup(db, Key(request));
        }
        return Results.Json(new { enabled = true, session = login?.Public }, Json);
    }

    public async Task<Login> Current(HttpRequest request, CancellationToken ct)
    {
        await using var db = await repository.Sessions.Open(ct);
        var login = await Lookup(db, Key(request));
        Require(login != null && Same(request.Headers["X-Context"], login.Context), "sign_in");
        if (!HttpMethods.IsGet(request.Method) && !HttpMethods.IsHead(request.Method))
        {
            Origin(request);
            Require(Same(request.Headers["X-CSRF"], login.Csrf), "forbidden");
        }
        return login;
    }

    public async Task<IResult> Logout(HttpContext context, CancellationToken ct)
    {
        var session = await Current(context.Request, ct);
        await using var db = await repository.Sessions.Open(ct);
        await db.Execute("DELETE FROM login.sessions WHERE id=$1", session.Key);
        context.Response.Cookies.Delete(Cookie, Flags(0));
        return Results.NoContent();
    }

    // One transaction owns rotation of a one-use refresh token. A superseded
    // search stops waiting without cancelling another pod's grant.
    public async Task<Login> Refresh(Login prior)
    {
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(lifetime.ApplicationStopping);
        timeout.CancelAfter(TimeSpan.FromSeconds(12));
        await using var db = await repository.Sessions.Open(timeout.Token);
        return await db.Atomic(async () =>
        {
            var latest = await Lookup(db, prior.Key, true);
            Require(latest?.Context == prior.Context && latest.Author.Id == prior.Author.Id, "sign_in");
            if (latest.Access.Bearer != prior.Access.Bearer) return latest;
            var renewed = latest with { Access = await authority.Renew(latest.Author, latest.Access, timeout.Token) };
            await db.Execute("UPDATE login.sessions SET payload=$1 WHERE id=$2", Seal(renewed), latest.Key);
            return renewed;
        });
    }
}
