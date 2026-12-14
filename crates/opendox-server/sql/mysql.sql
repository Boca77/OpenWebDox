-- opendox sync server tables for MySQL 8 / MariaDB 10.5+ (schema version 1).
-- `opendox-server setup-db` runs this for you; it's here for DBAs and migration tools.
-- Safe to run again: every statement is IF NOT EXISTS / INSERT IGNORE.
--
-- Document ids are compared byte for byte (ascii_bin): "Report" and "report" are two
-- documents, as on PostgreSQL and SQLite.

-- One row per document: the latest snapshot and the last update it contains.
CREATE TABLE IF NOT EXISTS opendox_snapshots (
    doc       VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
    data      LONGBLOB NOT NULL,
    watermark BIGINT   NOT NULL
) ENGINE = InnoDB;

-- Edits received since the snapshot, replayed in `seq` order on load.
CREATE TABLE IF NOT EXISTS opendox_updates (
    seq  BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    doc  VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    data LONGBLOB NOT NULL,
    KEY opendox_updates_by_doc (doc, seq)
) ENGINE = InnoDB;

-- Which schema version these tables are, so later versions can upgrade them.
CREATE TABLE IF NOT EXISTS opendox_meta (
    name  VARCHAR(64)  CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
    value VARCHAR(255) NOT NULL
) ENGINE = InnoDB;

INSERT IGNORE INTO opendox_meta (name, value) VALUES ('schema_version', '1');
