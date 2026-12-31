using NoteSense.Domain;

namespace NoteSense.Infrastructure;

public sealed class Mutations(Journal journal, Installation identity)
{
    private static async Task<Outcome?> Receipt(Db db, Mutation op)
    {
        var row = await db.One("""
            SELECT request,result,status FROM receipts WHERE kind=$1 AND actor=$2 AND epoch=$3 AND mutation=$4
            """, op.Kind, op.Actor, op.Epoch, op.Key);
        if (row == null) return null;
        Require(row["request"].Str() == op.Fingerprint, "replay");
        return new(row["result"]!.AsObject(), row["status"].ReadInteger());
    }

    private void Check(State state, Mutation op)
    {
        Require(state.Identity == identity && state.Ready, "unavailable");
        Require(op.Epoch == identity.Epoch, "epoch");
        Id(op.Key);
    }

    public async Task<Outcome?> Retry(Db db, Mutation op, Func<Db, Task> authorize)
    {
        var state = await Schema.Read(db);
        Check(state, op);
        await authorize(db);
        var result = await Receipt(db, op);
        if (result is null) return null;
        await journal.Drain(db);
        await authorize(db);
        return result;
    }

    public async Task<Outcome> Commit(Db db, Mutation op, Func<Db, Task> authorize, Func<Db, Task<Outcome>> apply)
    {
        Require(op.Epoch == identity.Epoch, "epoch");
        // No remote operation runs inside the transaction. Only one position
        // can await external confirmation, even when two processes race.
        while (true)
        {
            var head = await journal.Verify(db);
            var (result, position) = await db.Atomic(async () =>
            {
                var state = await Schema.Read(db, locked: true);
                Check(state, op);
                await authorize(db);
                if (state.Position != state.Confirmed || state.Position != head.Point.Position)
                    return ((Outcome?)null, state.Position);
                var receipt = await Receipt(db, op);
                if (receipt != null) return (receipt, state.Position);
                await Journal.StartCapture(db);
                var response = await apply(db);
                await authorize(db);
                await db.Execute("""
                    INSERT INTO receipts(kind,actor,epoch,mutation,request,result,status,position)
                    VALUES($1,$2,$3,$4,$5,$6,$7,$8)
                    """, op.Kind, op.Actor, op.Epoch, op.Key, op.Fingerprint, response.Result, response.Status, state.Position + 1);
                await Journal.Record(db, state);
                return (response, state.Position + 1);
            });
            await journal.Drain(db, position);
            if (result == null) continue;
            await authorize(db);
            return result;
        }
    }
}
