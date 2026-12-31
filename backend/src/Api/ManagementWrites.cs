using NoteSense.Domain;
using NoteSense.Infrastructure;

namespace NoteSense.Api;

public sealed partial class Management
{
    private static string Required(HttpRequest request, string field)
    {
        var values = request.Headers[field];
        Require(values.Count > 0, "precondition", 428, field);
        Require(values.Count == 1 && values[0] is { Length: > 0 }, "invalid", 400, field);
        return values[0]!;
    }

    private static string? Condition(HttpRequest request, bool canCreate)
    {
        if (request.Headers.ContainsKey("If-None-Match"))
        {
            Require(canCreate && !request.Headers.ContainsKey("If-Match") && Required(request, "If-None-Match") == "*",
                "invalid", 400, "If-None-Match");
            return null;
        }
        var value = Required(request, "If-Match");
        Require(value.Length >= 3 && value[0] == '"' && value[^1] == '"', "invalid", 400, "If-Match");
        return Id(value[1..^1]);
    }

    private Mutation Operation(HttpRequest request, Machine caller, object input)
    {
        var epoch = ObjectId(Required(request, "Repository-Epoch"));
        Require(repository.Identity.Epoch == epoch, "epoch", 409, "Repository-Epoch");
        var key = Id(Required(request, "Idempotency-Key"));
        var digest = Mutation.FingerprintOf(JsonSerializer.SerializeToNode(input, Json)!);
        return new("application", caller.Actor, epoch, key, digest);
    }

    private Task Authorize(Machine caller, string role)
    {
        caller.Demand(role);
        Require(repository.Ready, "unavailable");
        return Task.CompletedTask;
    }

    private static IResult Success(HttpContext h, Outcome outcome, string field)
    {
        h.Response.Headers.ETag = ETag(outcome.Result[field].Key());
        return Results.Json(outcome.Result, Json, statusCode: outcome.Status);
    }

    private async Task<IResult> Replace(HttpContext h, string analysis)
    {
        var req = h.Request;
        var ct = h.RequestAborted;
        var caller = await authority.Authenticate(req, Machine.Grants, ct);
        Id(analysis);
        var expected = Condition(req, false)!;
        Require(req.HasJsonContentType(), "unsupported", 415, "Content-Type");
        var data = Parse(await Bounded.Read(req.Body, 128 * 1024, ct)).Fields("groups");
        var groups = data["groups"].ArrayOf(0, 2000).Select(g => ObjectId(g.Str())).Order(StringComparer.Ordinal).ToArray();
        Require(groups.Distinct().Count() == groups.Length, "invalid", 400, "groups");
        var op = Operation(req, caller, new { action = "grants", analysis, expected, groups });
        await using var db = await repository.Write.Open(ct);
        var result = await repository.Operations.Commit(db, op, _ => Authorize(caller, Machine.Grants),
            c => Publication.Grants(c, caller.Actor, analysis, expected, groups));
        return Success(h, result, "grantVersion");
    }

    private async Task<IResult> Submit(HttpContext h, string analysis, string page, ReportClient client)
    {
        var req = h.Request;
        var ct = h.RequestAborted;
        var caller = await authority.Authenticate(req, Machine.Publish, ct);
        Id(analysis);
        Id(page);
        var expected = Condition(req, true);
        var grants = Id(Required(req, "Grant-Version"));
        return await client.Upload(async () =>
        {
            var file = await Uploads.Read(req, ct);
            var op = Operation(req, caller, new
            {
                action = "report",
                analysis,
                page,
                expected,
                grants,
                file.Title,
                file.Format,
                digest = Hash(file.Source)
            });
            Task Permit(Db _) => Authorize(caller, Machine.Publish);
            await using (var probe = await repository.Write.Open(ct))
            {
                var prior = await repository.Operations.Retry(probe, op, Permit);
                if (prior != null) return Success(h, prior, "revision");
            }

            // Conversion holds no database connection. The writer lock protects
            // both the revision and grant preconditions when the result returns.
            var converted = await client.Convert(file.Format, file.Source, ct);
            await Authorize(caller, Machine.Publish);
            await using var db = await repository.Write.Open(ct);
            var result = await repository.Operations.Commit(db, op, Permit,
                c => Publication.Publish(c, caller.Actor, analysis, page, expected, grants, file, converted));
            return Success(h, result, "revision");
        });
    }

    private static void MapWrites(WebApplication app)
    {
        app.MapPut(Root + "/grants", (HttpContext h, string analysis, Management service) => service.Replace(h, analysis));
        app.MapPut(Page + "/report", (HttpContext h, string analysis, string page, Management service, ReportClient client) =>
            service.Submit(h, analysis, page, client));
    }
}
