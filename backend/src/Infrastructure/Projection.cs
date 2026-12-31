using NoteSense.Domain;
using NpgsqlTypes;

namespace NoteSense.Infrastructure;

public static class Projection
{
    private static readonly bool[] RebuildPasses = [false, true];

    public static async Task Insert(Db db, IEnumerable<Fragment> fragments)
    {
        foreach (var batch in fragments.Chunk(500))
            await db.Execute("""
                INSERT INTO fragments SELECT * FROM jsonb_populate_recordset(null::fragments,$1::jsonb)
                ON CONFLICT(page,field,source,part) DO UPDATE SET display=excluded.display,normal=excluded.normal
                WHERE fragments.display<>excluded.display OR fragments.normal<>excluded.normal
                """, JsonSerializer.Serialize(batch, Json));
    }
    public static async Task Publish(Db db, string page, string title, string revision, IEnumerable<string> blocks)
    {
        await db.Execute("DELETE FROM fragments WHERE page=$1 AND field='report'", page);
        await Insert(db, Fragment.Report(page, title, revision, blocks));
    }
    public static async Task Edit(Db db, string page, string layer, IEnumerable<string> changed, IEnumerable<Node> replacement)
    {
        string[] sources = changed.Select(id => Fragment.NoteSource(layer, id)).ToArray();
        if (sources.Length > 0)
            await db.Execute("DELETE FROM fragments WHERE page=$1 AND field='note' AND source=ANY($2)", page, sources);
        await Insert(db, replacement.SelectMany(item => Fragment.Note(page, layer, item)));
    }

    public static async Task Layer(Db db, string page, string layer, bool removed)
    {
        if (removed)
            await db.Execute("DELETE FROM fragments WHERE page=$1 AND layer=$2", page, layer);
        else
        {
            var items = await db.Rows("SELECT data FROM items WHERE page=$1 AND layer=$2 AND data->>'kind'='text'", page, layer);
            await Insert(db, items.SelectMany(row => Fragment.Note(page, layer, row["data"]!)));
        }
    }

    public static Task<long> Rebuild(Db db) => db.Atomic(async () =>
    {
        await Schema.Read(db, locked: true);
        await db.Execute("""
            SET LOCAL statement_timeout='30min';
            TRUNCATE fragments;
            DROP INDEX fragment_infix;
            DECLARE published CURSOR FOR
                SELECT p.id,p.title,p.latest,r.blocks FROM pages p JOIN reports r ON r.page=p.id AND r.id=p.latest;
            DECLARE typed CURSOR FOR
                SELECT i.page,i.layer,i.data FROM items i JOIN layers l ON i.page=l.page AND i.layer=l.id
                WHERE NOT l.removed AND i.data->>'kind'='text';
            """);
        long count = 0;
        foreach (bool notes in RebuildPasses)
        {
            while (true)
            {
                var batch = await db.Rows(notes ? "FETCH 500 FROM typed" : "FETCH 250 FROM published");
                if (batch.Count == 0) break;
                await using var copy = await db.Connection.BeginBinaryImportAsync(
                    "COPY fragments(page,layer,field,source,part,display,normal) FROM STDIN (FORMAT BINARY)", db.Token);
                foreach (var row in batch)
                {
                    var fragments = notes ? Fragment.Note(row["page"].Str(), row["layer"].Str(), row["data"]!)
                        : Fragment.Report(row["id"].Str(), row["title"].Str(), row["latest"].Str(), row["blocks"].ArrayOf().Select(line => line.Str()));
                    foreach (var f in fragments)
                    {
                        await copy.StartRowAsync(db.Token);
                        await copy.WriteAsync(f.Page, NpgsqlDbType.Text, db.Token);
                        if (f.Layer == null) await copy.WriteNullAsync(db.Token);
                        else await copy.WriteAsync(f.Layer, NpgsqlDbType.Text, db.Token);
                        await copy.WriteAsync(f.Field, NpgsqlDbType.Text, db.Token);
                        await copy.WriteAsync(f.Source, NpgsqlDbType.Text, db.Token);
                        await copy.WriteAsync(f.Part, NpgsqlDbType.Integer, db.Token);
                        await copy.WriteAsync(f.Display, NpgsqlDbType.Text, db.Token);
                        await copy.WriteAsync(f.Normal, NpgsqlDbType.Text, db.Token);
                        count++;
                    }
                }
                await copy.CompleteAsync(db.Token);
            }
        }
        await using var index = db.Connection.CreateCommand();
        index.CommandTimeout = 1800;
        index.CommandText = "CREATE INDEX fragment_infix ON fragments USING gin(normal gin_trgm_ops); ANALYZE fragments;";
        await index.ExecuteNonQueryAsync(db.Token);
        Require(await db.Value<bool>("SELECT indisvalid AND indisready FROM pg_index WHERE indexrelid='fragment_infix'::regclass"), "unavailable");
        return count;
    });
}
