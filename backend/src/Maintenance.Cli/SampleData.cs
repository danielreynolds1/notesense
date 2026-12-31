using System.Text;
using NoteSense.Domain;
using NoteSense.Infrastructure;

namespace NoteSense.Maintenance.Cli;

internal static class SampleData
{
    private sealed record Sample(string Analysis, string Page, string Title, string Body);

    private static readonly Sample[] Reports =
    [
        new("VIB-17", "bearing", "Bearing vibration", """
            Drive-end bearing at 1,800 rpm. Each reading covers a 100-second run.

            | Run | Sensor A | Sensor B |
            | --- | --- | --- |
            | 1 | 2.1 mm/s | 2.0 mm/s |
            | 2 | 2.2 mm/s | 2.1 mm/s |
            | 3 | 4.8 mm/s | 2.2 mm/s |

            ## Review
            Only sensor A recorded a spike on the third run. Mark the reading and
            compare the sensor mounting positions before repeating the test.
            """),
        new("THERM-04", "cooling", "Cooling loop performance", """
            The pump ran at a fixed speed while the chamber warmed up.

            | Elapsed | Inlet | Outlet |
            | --- | --- | --- |
            | 0 min | 20 °C | 21 °C |
            | 10 min | 22 °C | 29 °C |
            | 20 min | 23 °C | 34 °C |
            | 30 min | 23 °C | 34 °C |

            ## Review
            The temperature difference settled at 11 °C. The previous trial
            reached 8 °C at the same load. Which reading would you check first?
            """),
        new("LOAD-08", "bracket", "Bracket deflection", """
            The test rig applied a load at the free end of the support bracket.
            The dial gauge was zeroed with the fixture clamped.

            | Load | First pass | Second pass |
            | --- | --- | --- |
            | 50 N | 0.24 mm | 0.25 mm |
            | 100 N | 0.49 mm | 0.50 mm |
            | 150 N | 0.78 mm | 0.81 mm |

            ## Review
            The gauge returned to 0.03 mm after unloading. Highlight the largest
            difference between passes and note a possible source of residual offset.
            """)
    ];

    public static async Task Seed(Db db, Database database, Journal journal, string group)
    {
        if ((await Schema.Read(db)).Position != 0 || await db.Value<bool>("SELECT EXISTS (SELECT FROM analyses)")) return;

        // Finish conversion before taking the writer lock. Publish reports and access together.
        using var client = new ReportClient(database);
        var reports = new List<(Sample Sample, Submission Upload, Converted Report)>();
        foreach (var sample in Reports)
        {
            var source = Encoding.UTF8.GetBytes($"# {sample.Title}\n\n{sample.Body}");
            var upload = new Submission(sample.Title, "markdown", source);
            reports.Add((sample, upload, await client.Convert(upload.Format, source, db.Token)));
        }

        const string actor = "aspire-setup";
        var fingerprint = Mutation.FingerprintOf(JsonSerializer.SerializeToNode(new { group, Reports }, Json)!);
        var operation = new Mutation("application", actor, database.Identity.Epoch, "samples", fingerprint);
        var mutations = new Mutations(journal, database.Identity);
        await mutations.Commit(db, operation, _ => Task.CompletedTask, async writer =>
        {
            Require((await Schema.Read(writer)).Position == 0, "stale");
            foreach (var (sample, upload, report) in reports)
            {
                await Publication.Publish(writer, actor, sample.Analysis, sample.Page, null, "absent", upload, report);
                var version = await writer.Value<string>("SELECT grant_version FROM analyses WHERE id=$1", sample.Analysis);
                await Publication.Grants(writer, actor, sample.Analysis, version, [group]);
            }
            return new Outcome(new Obj { ["reports"] = reports.Count });
        });
    }
}
