// These are the authoritative tables, in parent-before-child order. FTS and
// display fragments are projections, rebuilt from verified data on restore.
export const tracked = [
  "analyses",
  "grants",
  "people",
  "pages",
  "reports",
  "resources",
  "layers",
  "items",
  "personal",
  "events",
  "receipts",
  "audit",
] as const;
export const schema = `
 CREATE TABLE repository(
  singleton INTEGER PRIMARY KEY CHECK(singleton=1), tenant TEXT NOT NULL, epoch TEXT NOT NULL,
  lineage TEXT NOT NULL, position INTEGER NOT NULL DEFAULT 0, tip TEXT NOT NULL DEFAULT ''
 ) STRICT;
 CREATE TABLE outbox(position INTEGER PRIMARY KEY, previous TEXT NOT NULL, digest TEXT NOT NULL, record BLOB NOT NULL) STRICT;
 CREATE TABLE analyses(id TEXT PRIMARY KEY, grantVersion TEXT NOT NULL) STRICT;
 CREATE TABLE grants(
  analysis TEXT NOT NULL REFERENCES analyses(id), groupId TEXT NOT NULL,
  PRIMARY KEY(analysis,groupId)
 ) STRICT;
 CREATE INDEX by_group ON grants(groupId,analysis);
 CREATE TABLE people(id TEXT PRIMARY KEY) STRICT;
 CREATE TABLE pages(
  id TEXT PRIMARY KEY, analysis TEXT NOT NULL REFERENCES analyses(id), title TEXT NOT NULL,
  latest TEXT NOT NULL, editedAt INTEGER NOT NULL, version TEXT NOT NULL,
  FOREIGN KEY(id,latest) REFERENCES reports(page,id) DEFERRABLE INITIALLY DEFERRED
 ) STRICT;
 CREATE INDEX recent ON pages(editedAt DESC,id);
 CREATE INDEX in_analysis ON pages(analysis,id);
 CREATE TABLE reports(
  page TEXT NOT NULL REFERENCES pages(id), id TEXT NOT NULL, ordinal INTEGER NOT NULL,
  descriptor TEXT NOT NULL, blocks TEXT NOT NULL, regions TEXT NOT NULL,
  source BLOB NOT NULL, format TEXT NOT NULL, digest TEXT NOT NULL,
  PRIMARY KEY(page,id), UNIQUE(page,ordinal)
 ) STRICT;
 CREATE TABLE resources(
  page TEXT NOT NULL, revision TEXT NOT NULL, id TEXT NOT NULL, bytes BLOB NOT NULL, digest TEXT NOT NULL,
  PRIMARY KEY(page,revision,id), FOREIGN KEY(page,revision) REFERENCES reports(page,id)
 ) STRICT;
 CREATE TABLE layers(
  page TEXT NOT NULL REFERENCES pages(id), id TEXT NOT NULL, author TEXT NOT NULL REFERENCES people(id),
  label TEXT NOT NULL, audience TEXT NOT NULL CHECK(audience IN ('shared','private')),
  name TEXT NOT NULL, folded TEXT NOT NULL, version TEXT NOT NULL, created INTEGER NOT NULL,
  previous TEXT, retained INTEGER NOT NULL DEFAULT 0,
  removed INTEGER NOT NULL DEFAULT 0 CHECK(removed IN (0,1)), PRIMARY KEY(page,id)
 ) STRICT;
 CREATE UNIQUE INDEX layer_name ON layers(page,author,folded) WHERE removed=0;
 CREATE TABLE items(
  page TEXT NOT NULL, layer TEXT NOT NULL, id TEXT NOT NULL, version TEXT NOT NULL,
  position INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY(page,layer,id),
  FOREIGN KEY(page,layer) REFERENCES layers(page,id)
 ) STRICT;
 CREATE INDEX item_order ON items(page,layer,position);
 CREATE TABLE personal(
  page TEXT NOT NULL REFERENCES pages(id), author TEXT NOT NULL REFERENCES people(id),
  editedAt INTEGER NOT NULL, version TEXT NOT NULL, PRIMARY KEY(page,author)
 ) STRICT;
 CREATE INDEX mine ON personal(author,editedAt DESC,page);
 CREATE TABLE events(
  sequence INTEGER PRIMARY KEY, analysis TEXT NOT NULL REFERENCES analyses(id), page TEXT NOT NULL REFERENCES pages(id),
  viewer TEXT NOT NULL, stamp TEXT NOT NULL UNIQUE
 ) STRICT;
 CREATE INDEX latest_change ON events(analysis,viewer,sequence DESC);
 CREATE TABLE receipts(
  actor TEXT NOT NULL, epoch TEXT NOT NULL, mutation TEXT NOT NULL, request TEXT NOT NULL, result TEXT NOT NULL,
  PRIMARY KEY(actor,epoch,mutation)
 ) STRICT;
 CREATE TABLE audit(
  id INTEGER PRIMARY KEY, actor TEXT NOT NULL, operation TEXT NOT NULL, analysis TEXT NOT NULL,
  page TEXT, accepted INTEGER NOT NULL, outcome TEXT NOT NULL DEFAULT 'committed'
 ) STRICT;
 CREATE TABLE fragments(
  id INTEGER PRIMARY KEY, page TEXT NOT NULL REFERENCES pages(id), layer TEXT,
  field TEXT NOT NULL CHECK(field IN ('title','report','note')),
  source TEXT NOT NULL, part INTEGER NOT NULL, display TEXT NOT NULL, normal TEXT NOT NULL,
  CHECK((field='note')=(layer IS NOT NULL)), FOREIGN KEY(page,layer) REFERENCES layers(page,id),
  UNIQUE(page,field,source,part)
 ) STRICT;
 CREATE VIRTUAL TABLE lookup USING fts5(
  normal,content='fragments',content_rowid='id',tokenize='trigram case_sensitive 1',detail=none,columnsize=0
 );
 CREATE TRIGGER index_fragment AFTER INSERT ON fragments BEGIN
  INSERT INTO lookup(rowid,normal) VALUES(new.id,new.normal);
 END;
 CREATE TRIGGER unindex_fragment AFTER DELETE ON fragments BEGIN
  INSERT INTO lookup(lookup,rowid,normal) VALUES('delete',old.id,old.normal);
 END;
 CREATE TRIGGER update_fragment AFTER UPDATE OF normal ON fragments WHEN old.normal<>new.normal BEGIN
  INSERT INTO lookup(lookup,rowid,normal) VALUES('delete',old.id,old.normal);
  INSERT INTO lookup(rowid,normal) VALUES(new.id,new.normal);
 END;
`;
