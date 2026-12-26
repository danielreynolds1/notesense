export const pages = `
  CREATE TABLE pages (
    id TEXT PRIMARY KEY, title TEXT NOT NULL, version TEXT NOT NULL, revision INTEGER NOT NULL,
    generation INTEGER NOT NULL, sequence INTEGER NOT NULL, editedAt INTEGER NOT NULL, expiresAt INTEGER
  ) STRICT;
  CREATE INDEX recent ON pages(editedAt DESC,id) WHERE expiresAt IS NULL;
  CREATE INDEX deadlines ON pages(expiresAt,id) WHERE expiresAt IS NOT NULL;
  CREATE TABLE revisions (
    page TEXT NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
    revision INTEGER NOT NULL, manifest TEXT NOT NULL,
    PRIMARY KEY(page,revision)
  ) STRICT, WITHOUT ROWID;
  CREATE TABLE items (
    page TEXT NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
    layer TEXT NOT NULL, item TEXT NOT NULL, mutation TEXT NOT NULL, data TEXT NOT NULL,
    PRIMARY KEY(page,layer,item,mutation)
  ) STRICT, WITHOUT ROWID;
  CREATE TABLE editions (
    page TEXT NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
    id TEXT NOT NULL, ordinal INTEGER NOT NULL, descriptor TEXT NOT NULL,
    PRIMARY KEY(page,id), UNIQUE(page,ordinal)
  ) STRICT, WITHOUT ROWID;
  CREATE TABLE resources (
    id TEXT PRIMARY KEY, page TEXT NOT NULL, edition TEXT NOT NULL, kind TEXT NOT NULL,
    bytes INTEGER NOT NULL, digest TEXT NOT NULL, contents BLOB, expires INTEGER,
    published TEXT REFERENCES pages(id) ON DELETE CASCADE,
    CHECK ((published IS NULL AND expires IS NOT NULL) OR
      (published IS NOT NULL AND published=page AND expires IS NULL AND contents IS NOT NULL))
  ) STRICT;
  CREATE INDEX owned ON resources(page,edition);
  CREATE INDEX staging ON resources(expires) WHERE expires IS NOT NULL;
  CREATE INDEX published ON resources(published);
  CREATE TABLE parts (
    upload TEXT NOT NULL REFERENCES resources(id) ON DELETE CASCADE,
    part INTEGER NOT NULL, data BLOB NOT NULL, PRIMARY KEY(upload,part)
  ) STRICT, WITHOUT ROWID;
`;

export const searchIndex = `
  CREATE TABLE fragments (
    id INTEGER PRIMARY KEY, page TEXT NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
    field TEXT NOT NULL, source TEXT NOT NULL, part INTEGER NOT NULL, position INTEGER NOT NULL,
    display TEXT NOT NULL, normal TEXT NOT NULL, UNIQUE(page,field,source,part)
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

export const publicationLog = `
  CREATE TABLE receipts(
    mutation TEXT PRIMARY KEY, target TEXT NOT NULL, action TEXT NOT NULL,
    digest TEXT NOT NULL, result TEXT NOT NULL
  ) STRICT;
  CREATE TABLE events(
    sequence INTEGER PRIMARY KEY AUTOINCREMENT, page TEXT NOT NULL, generation INTEGER NOT NULL,
    action TEXT NOT NULL, accepted INTEGER NOT NULL, expires INTEGER
  ) STRICT;
  CREATE INDEX event_page ON events(page);
  CREATE TABLE retired(id TEXT PRIMARY KEY, generation INTEGER NOT NULL, sequence INTEGER NOT NULL) STRICT;
  CREATE UNIQUE INDEX changed_pages ON pages(sequence,id);
  CREATE INDEX changed_retired ON retired(sequence);
  CREATE TABLE anchors(
    page TEXT NOT NULL, edition TEXT NOT NULL, key TEXT NOT NULL, bounds TEXT NOT NULL,
    PRIMARY KEY(page,edition,key),
    FOREIGN KEY(page,edition) REFERENCES editions(page,id) ON DELETE CASCADE
  ) STRICT, WITHOUT ROWID;
  CREATE TABLE cursors(secret BLOB NOT NULL) STRICT;
  INSERT INTO cursors VALUES(randomblob(32));
`;
