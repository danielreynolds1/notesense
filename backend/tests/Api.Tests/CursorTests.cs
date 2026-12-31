using Microsoft.AspNetCore.DataProtection;
using NoteSense.Tests.Helpers;
using Xunit;

namespace NoteSense.Api.Tests;

public class CursorTests
{
    private sealed class Clock : TimeProvider
    {
        public int Seconds;
        public override DateTimeOffset GetUtcNow() => DateTimeOffset.UnixEpoch.AddSeconds(Seconds);
    }

    [PostgresFact]
    public async Task ProtectedWindowsExpireAndCannotCrossSessionEpochOrOperation()
    {
        await using var test = await TestDatabase.Create();
        await using var db = await test.Open();
        var one = new Login(new("sam", "Sam"), Id(), Id(), test.Identity.Epoch, Id(), Now() + 600000, new("", 0, null));
        var viewer = new Viewer(one, ["group"], Now() + 15000, 0);
        var clock = new Clock();
        var keys = new EphemeralDataProtectionProvider();
        var catalogue = new Catalogue(keys, clock);
        var second = new Catalogue(keys, clock);
        const string query = "search/dolphin";
        Task<List<Obj>> Rows(Position p) => Task.FromResult(Enumerable.Range(1, 21)
            .Select(i => new Obj { ["id"] = "p" + i, ["editedAt"] = 25L - i }).ToList());
        string cursor = (await catalogue.Window(db, viewer, query, null, Rows))["after"].Str();
        string since = (await catalogue.Changes(db, viewer, null))["since"].Str();
        static async Task Reject(Func<Task> work) => Assert.Equal("cursor", (await Assert.ThrowsAsync<ProtocolException>(work)).Code);
        foreach (var changed in new[] { one with { Epoch = Id() }, one with { Context = Id() }, one with { Author = new("mei", "Mei") } })
        {
            await Reject(() => second.Window(db, viewer with { Session = changed }, query, cursor, Rows));
            await Reject(() => second.Changes(db, viewer with { Session = changed }, since));
        }
        await Reject(() => second.Window(db, viewer, "list", cursor, Rows));
        await Reject(() => second.Window(db, viewer, "search/olph", cursor, Rows));
        clock.Seconds = 299;
        await second.Window(db, viewer, query, cursor, Rows);
        await second.Changes(db, viewer, since);
        clock.Seconds = 300;
        await Reject(() => second.Window(db, viewer, query, cursor, Rows));
        await Reject(() => second.Changes(db, viewer, since));
    }
}
