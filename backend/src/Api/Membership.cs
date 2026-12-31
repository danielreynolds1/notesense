using System.Diagnostics;
using System.Net;
using NoteSense.Infrastructure;

namespace NoteSense.Api;

public sealed class Membership(Authority authority, IdentityOptions options, Sessions sessions, RepositoryService repository)
{
    private async Task<string[]> Groups(Login login, CancellationToken ct)
    {
        var groups = new HashSet<string>(StringComparer.Ordinal);
        var seen = new HashSet<string>(StringComparer.Ordinal);
        var first = options.Graph;
        var page = new UriBuilder(first) { Query = "$select=id&$top=999" }.Uri;
        while (true)
        {
            Require(page.IsAbsoluteUri && page.GetLeftPart(UriPartial.Authority) == first.GetLeftPart(UriPartial.Authority)
                && page.UserInfo == "" && page.Fragment == "" && page.OriginalString.Length <= 16384
                && (page.AbsolutePath == first.AbsolutePath || page.AbsolutePath == "/v1.0/users/" + login.Author.Id + "/transitiveMemberOf")
                && seen.Count < 512 && seen.Add(page.AbsoluteUri), "unavailable");
            using var request = new HttpRequestMessage(HttpMethod.Get, page);
            request.Headers.Authorization = new("Bearer", login.Access.Bearer);
            using var reply = await authority.Http.SendAsync(request, ct);
            if (reply.StatusCode == HttpStatusCode.Unauthorized) throw new ProtocolException("sign_in");
            if (reply.StatusCode is HttpStatusCode.TooManyRequests or HttpStatusCode.ServiceUnavailable)
            {
                var retry = reply.Headers.RetryAfter;
                double seconds = retry?.Delta?.TotalSeconds ?? (retry?.Date - DateTimeOffset.UtcNow)?.TotalSeconds ?? 1;
                await using var db = await repository.Sessions.Open(ct);
                await db.Execute("UPDATE login.throttle SET until_ms=greatest(until_ms,$1)", Now() + (long)(Math.Clamp(seconds, 1, 3600) * 1000));
            }
            Require(reply.StatusCode == HttpStatusCode.OK, "unavailable");
            var response = Parse(await reply.Content.ReadAsByteArrayAsync(ct)).AsObject();
            Require(!response.ContainsKey("error") && response["value"] is Arr, "unavailable");
            foreach (var item in response["value"].ArrayOf(0, 999))
            {
                var kind = item!["@odata.type"].Str();
                Require(kind.StartsWith("#microsoft.graph.", StringComparison.Ordinal), "unavailable");
                if (kind == "#microsoft.graph.group") groups.Add(ObjectId(item["id"].Str()));
            }
            if (!response.ContainsKey("@odata.nextLink")) break;
            page = new Uri(response["@odata.nextLink"].Str(), UriKind.Absolute);
        }
        return groups.Order(StringComparer.Ordinal).ToArray();
    }

    public async Task<Viewer> Resolve(HttpRequest request, CancellationToken token)
    {
        long start = Stopwatch.GetTimestamp();
        var login = await sessions.Current(request, token);
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(token);
        timeout.CancelAfter(options.TimeoutMs);
        var ct = timeout.Token;
        try
        {
            await using (var check = await repository.Sessions.Open(ct))
                Require(await check.Value<bool>("SELECT until_ms<=$1 FROM login.throttle", Now()), "unavailable");
            bool renewed = login.Access.Expires <= Now() + 30000;
            if (renewed) login = await sessions.Refresh(login).WaitAsync(ct);
            string[] groups;
            try { groups = await Groups(login, ct); }
            catch (ProtocolException f) when (f.Code == "sign_in" && !renewed)
            {
                login = await sessions.Refresh(login).WaitAsync(ct);
                groups = await Groups(login, ct);
            }
            return new(login, groups, Math.Min(Math.Min(login.Expires, login.Access.Expires), Now() + 15000),
                Stopwatch.GetElapsedTime(start).TotalMilliseconds, repository.Preview);
        }
        catch (Exception e) when (!token.IsCancellationRequested && e is not ProtocolException { Code: "sign_in" }) { throw new ProtocolException("unavailable"); }
    }

    public Task<IResult> Post(HttpContext http, bool writing, int limit, Func<Viewer, Db, Node, Task<IResult>> handle)
    {
        Node? body = null;
        return Run(http, writing, (v, db) => handle(v, db, body!), async () =>
        {
            body = await Pages.Body(http.Request, limit);
        });
    }

    public async Task<IResult> Run(HttpContext http, bool writing, Func<Viewer, Db, Task<IResult>> handle, Func<Task>? prepare = null)
    {
        Require(!writing || !repository.Preview, "unavailable");
        var ct = http.RequestAborted;
        var viewer = await Resolve(http.Request, ct);
        if (prepare != null) await prepare();
        IResult result;
        await using (var db = await (writing ? repository.Write : repository.Read).Open(ct))
        {
            // Membership may have changed while waiting behind other operations.
            if (db.QueueMilliseconds >= 1) viewer = await Resolve(http.Request, ct);
            await viewer.CheckAccess(db);
            result = await handle(viewer, db);
        }
        await using var final = await repository.Sessions.Open(ct);
        await viewer.CheckAccess(final);
        Require(repository.Ready, "unavailable");
        return result;
    }
}
