using System.Reflection;

namespace NoteSense;

public sealed record State(Installation Identity, long Position, string Tip, long Confirmed, bool Ready);

public static class Schema
{
    public const int Version = 2;
    private static readonly string Migration = ReadScript("001_repository.sql");
    private static string ReadScript(string file)
    {
        using var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream("NoteSense." + file)!;
        using var reader = new StreamReader(stream);
        return reader.ReadToEnd().ReplaceLineEndings("\n");
    }

    // Check the installed shape too, so a half-applied migration or a missing
    // constraint cannot pass just by advertising a compatible version number.
    private static async Task<string> Catalog(Db db) => Hash(await db.Value<string>("""
        WITH relations AS (
            SELECT c.oid, n.nspname || '.' || c.relname AS name FROM pg_class c
            JOIN pg_namespace n ON n.oid=c.relnamespace
            WHERE n.nspname IN ('public','login') AND c.relkind IN ('r','p')
        ), definitions AS (
            SELECT name || ':' || a.attname || ':' || format_type(a.atttypid, a.atttypmod)
                   || ':' || a.attnotnull || ':' || a.attnum AS value
            FROM relations JOIN pg_attribute a ON attrelid=oid WHERE attnum>0 AND NOT attisdropped
            UNION ALL SELECT name || ':' || pg_get_constraintdef(c.oid) FROM relations r
                JOIN pg_constraint c ON conrelid=r.oid
            UNION ALL SELECT name || ':' || pg_get_indexdef(indexrelid) FROM relations
                JOIN pg_index ON indrelid=oid WHERE indisvalid
            UNION ALL SELECT name || ':' || pg_get_triggerdef(t.oid) || ':' || t.tgenabled::text
                FROM relations r JOIN pg_trigger t ON tgrelid=r.oid WHERE NOT tgisinternal
            UNION ALL SELECT pg_get_functiondef(p.oid) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
                WHERE n.nspname='public' AND p.proname='record_change'
        ) SELECT string_agg(value, E'\n' ORDER BY value COLLATE "C") FROM definitions
        """));

    private const string Occupied = """
        SELECT EXISTS (
            SELECT 1 FROM pg_namespace WHERE nspname NOT IN ('pg_catalog','public','information_schema')
                AND nspname NOT LIKE 'pg_%'
            UNION ALL SELECT 1 FROM pg_class WHERE relnamespace='public'::regnamespace
            UNION ALL SELECT 1 FROM pg_proc p WHERE pronamespace='public'::regnamespace AND
                NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid='pg_proc'::regclass
                            AND d.objid=p.oid AND d.deptype='e')
            UNION ALL SELECT 1 FROM pg_extension WHERE extname NOT IN ('plpgsql','pg_trgm')
        )
        """;

    public static async Task<State> Initialize(Database database, CancellationToken token)
    {
        await using var db = await database.Direct(token);
        return await db.Atomic(async () =>
        {
            await db.Execute("SELECT pg_advisory_xact_lock(372010,2)");
            if (!await db.Value<bool>("SELECT to_regclass('public.repository') IS NOT NULL"))
            {
                Require(!await db.Value<bool>(Occupied), "unsupported");
                await db.Execute(Migration);
                var i = database.Identity;
                await db.Execute("""
                    INSERT INTO repository(schema_version,schema_digest,catalog_digest,tenant,lineage,epoch)
                    VALUES ($1,$2,$3,$4,$5,$6)
                    """, Version, Hash(Migration), await Catalog(db), ObjectId(i.Tenant), ObjectId(i.Lineage), ObjectId(i.Epoch));
            }
            var state = await Verify(db, database, catalog: true);
            if (!database.Development)
            {
                Require(await db.Value<bool>("SELECT current_database()='notesense' AND current_user='ns_setup'"), "forbidden");
                await db.Execute(ReadScript("roles.sql"));
            }
            return state;
        });
    }

    public static async Task<State> Read(Db db, bool locked = false)
    {
        var row = await db.One("""
            SELECT tenant,lineage,epoch,position,tip,confirmed,ready
            FROM public.repository WHERE singleton AND schema_version=$1 AND schema_digest=$2
            """ + (locked ? " FOR UPDATE" : ""), Version, Hash(Migration));
        Require(row != null, "unavailable");
        return new(new(row["tenant"].Str(), row["lineage"].Str(), row["epoch"].Str()),
            row["position"]!.GetValue<long>(), row["tip"].Str(), row["confirmed"]!.GetValue<long>(), row["ready"]!.GetValue<bool>());
    }

    public static async Task<State> Verify(Db db, Database settings, bool catalog = false, bool isolated = false)
    {
        Require(await db.Value<bool>("""
            SELECT current_setting('server_version_num')::int / 10000 = 18
                AND NOT pg_is_in_recovery() AND current_setting('transaction_read_only')='off'
                AND current_setting('fsync')='on' AND current_setting('full_page_writes')='on'
                AND current_setting('synchronous_commit') IN ('on','remote_apply')
                AND current_setting('wal_level') IN ('replica','logical')
                AND current_setting('server_encoding')='UTF8'
                AND ($1 OR (current_setting('synchronous_standby_names')<>''
                            AND EXISTS (SELECT 1 FROM pg_stat_ssl WHERE pid=pg_backend_pid() AND ssl)))
                AND EXISTS (SELECT 1 FROM pg_extension WHERE extname='pg_trgm')
                AND EXISTS (SELECT 1 FROM pg_index WHERE indexrelid=to_regclass('public.fragment_infix')
                            AND indisvalid AND indisready AND indrelid=to_regclass('public.fragments')
                            AND pg_get_indexdef(indexrelid) LIKE '%USING gin (normal gin_trgm_ops)%')
            """, settings.Development), "unavailable");
        var state = await Read(db);
        Require(state.Identity == settings.Identity, "forbidden");
        Require(state.Ready || isolated, "unavailable");
        if (catalog)
            Require(await db.Value<string>("SELECT catalog_digest FROM repository") == await Catalog(db), "unavailable");
        return state;
    }
}
