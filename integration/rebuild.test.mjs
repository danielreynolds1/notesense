import assert from "node:assert/strict";
import test from "node:test";
import pg from "pg";
import { job, service } from "./service.mjs";

test("maintenance reindexes only canonical, visible source material", async (t) => {
  const app = await service(t);
  const db = new pg.Client({ connectionString: app.database });
  await db.connect();
  app.after(() => db.end());
  await db.query(`
    BEGIN;
    INSERT INTO analyses VALUES('a','g');
    INSERT INTO people VALUES('s');
    INSERT INTO pages VALUES('p','a','Title','revision',1,'v');
    INSERT INTO reports
      SELECT 'p',id,n,'{}',blocks::jsonb,'[]','source only','html','d','c','Title','[]' FROM
      (VALUES ('original',1,'["old"]'),('revision',2,'["New"]')) r(id,n,blocks);
    INSERT INTO resources VALUES('p','revision','png','pixels','d');
    INSERT INTO layers(page,id,author,label,audience,name,folded,version,created,removed)
      VALUES('p','l','s','Sam','private','L','l','v',1,false),('p','r','s','Sam','shared','R','r','v',2,true);
    INSERT INTO items VALUES
      ('p','l','ink','v',0,'{"kind":"stroke","id":"ink","text":"handwriting"}'),
      ('p','l','i','v',1,'{"kind":"text","id":"i","doc":{"content":[{"type":"paragraph","content":[{"type":"text","text":"Straße"}]}]}}'),
      ('p','r','d','v',0,'{"kind":"text","id":"d","doc":{"content":[{"type":"paragraph","content":[{"type":"text","text":"deleted"}]}]}}');
    INSERT INTO fragments VALUES ('p',null,'title','',0,'draft','draft');
    COMMIT;
  `);
  for (let i = 0; i < 2; i++) {
    assert.deepEqual(await job(app.env, "rebuild"), { fragments: 3 });
    const { rows } = await db.query("SELECT normal FROM fragments ORDER BY normal");
    assert.deepEqual(
      rows.map((r) => r.normal),
      ["new", "strasse", "title"],
    );
    assert.equal((await job(app.env, "checkpoint")).position, 0);
  }
});
