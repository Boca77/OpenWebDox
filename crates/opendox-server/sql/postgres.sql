-- opendox sync server tables for PostgreSQL (schema version 1).
-- `opendox-server setup-db` runs this for you; it's here for DBAs and migration tools.
-- Safe to run again: every statement is IF NOT EXISTS.

-- One row per document: the latest snapshot and the last update it contains.
CREATE TABLE IF NOT EXISTS opendox_snapshots (
    doc       VARCHAR(128) PRIMARY KEY,
    data      BYTEA        NOT NULL,
    watermark BIGINT       NOT NULL
);

-- Edits received since the snapshot, replayed in `seq` order on load.
CREATE TABLE IF NOT EXISTS opendox_updates (
    seq  BIGSERIAL    PRIMARY KEY,
    doc  VARCHAR(128) NOT NULL,
    data BYTEA        NOT NULL
);

CREATE INDEX IF NOT EXISTS opendox_updates_by_doc ON opendox_updates (doc, seq);

-- Which schema version these tables are, so later versions can upgrade them.
CREATE TABLE IF NOT EXISTS opendox_meta (
    name  VARCHAR(64)  PRIMARY KEY,
    value VARCHAR(255) NOT NULL
);

INSERT INTO opendox_meta (name, value) VALUES ('schema_version', '1')
    ON CONFLICT (name) DO NOTHING;
