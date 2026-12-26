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
