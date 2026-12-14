//! Storage adapters: append, load, and compaction with a watermark. Every test runs against
//! the in-memory and SQLite adapters, and against PostgreSQL and MySQL/MariaDB when
//! `OPENDOX_TEST_POSTGRES_URL` / `OPENDOX_TEST_MYSQL_URL` name a database to use (its
//! `opendox_*` tables are created if missing; tests use fresh document ids, so other rows are
//! left alone).
#![allow(clippy::unwrap_used)] // test helpers, not only #[test] fns

use std::sync::atomic::{AtomicU32, Ordering};

use opendox_model::Document;
use opendox_server::{MemoryStorage, SqliteStorage, Storage, StorageError, Stored};

/// Gives every document id a prefix unique to this adapter, so tests running in parallel on
/// one shared database never see each other's documents.
struct Prefixed {
    inner: Box<dyn Storage>,
    prefix: String,
}

impl Storage for Prefixed {
    fn load(&self, doc: &str) -> Result<Stored, StorageError> {
        self.inner.load(&format!("{}{doc}", self.prefix))
    }
    fn append(&self, doc: &str, update: &[u8]) -> Result<u64, StorageError> {
        self.inner.append(&format!("{}{doc}", self.prefix), update)
    }
    fn compact(&self, doc: &str, snapshot: &[u8], watermark: u64) -> Result<(), StorageError> {
        self.inner
            .compact(&format!("{}{doc}", self.prefix), snapshot, watermark)
    }
}

fn unique_prefix() -> String {
    static NEXT: AtomicU32 = AtomicU32::new(0);
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    format!("t{nanos}_{}_", NEXT.fetch_add(1, Ordering::Relaxed))
}

/// The databases named by the environment, with their tables set up.
fn sql_urls() -> Vec<(&'static str, String)> {
    [
        ("postgres", "OPENDOX_TEST_POSTGRES_URL"),
        ("mysql", "OPENDOX_TEST_MYSQL_URL"),
    ]
    .into_iter()
    .filter_map(|(name, var)| {
        let url = std::env::var(var).ok().filter(|u| !u.is_empty())?;
        opendox_server::sql::setup_database(&url).unwrap();
        Some((name, url))
    })
    .collect()
}

fn adapters() -> Vec<(&'static str, Box<dyn Storage>)> {
    let mut all: Vec<(&'static str, Box<dyn Storage>)> = vec![
        ("memory", Box::new(MemoryStorage::new())),
        ("sqlite", Box::new(SqliteStorage::in_memory().unwrap())),
    ];
    for (name, url) in sql_urls() {
        let inner = opendox_server::sql::connect(&url).unwrap();
        all.push((
            name,
            Box::new(Prefixed {
                inner,
                prefix: unique_prefix(),
            }),
        ));
    }
    all
}

/// Rebuilds a document from what storage returns.
fn restore(s: &dyn Storage, id: &str) -> Document {
    let stored = s.load(id).unwrap();
    let d = Document::new();
    if let Some(snap) = &stored.snapshot {
        d.import(snap).unwrap();
    }
    for (_, u) in &stored.updates {
        d.import(u).unwrap();
    }
    d
}

/// Applies an edit to `doc` and stores just that edit; returns its sequence number.
fn edit(s: &dyn Storage, id: &str, doc: &Document, f: impl FnOnce(&Document)) -> u64 {
    let before = doc.version();
    f(doc);
    s.append(id, &doc.export_updates_since(&before).unwrap())
        .unwrap()
}

#[test]
fn unknown_document_loads_empty() {
    for (name, s) in adapters() {
        let stored = s.load("nope").unwrap();
        assert!(
            stored.snapshot.is_none() && stored.updates.is_empty(),
            "{name}"
        );
    }
}

#[test]
fn updates_replay_in_order() {
    for (name, s) in adapters() {
        let d = Document::new();
        let a = edit(&*s, "x", &d, |d| d.insert(0, "hello").unwrap());
        let b = edit(&*s, "x", &d, |d| d.insert(5, " world").unwrap());
        assert!(b > a, "{name}: sequence numbers grow");
        assert_eq!(restore(&*s, "x").text(), "hello world", "{name}");
        // Other documents are separate.
        assert_eq!(restore(&*s, "y").text(), "", "{name}");
    }
}

#[test]
fn compaction_keeps_updates_above_the_watermark() {
    for (name, s) in adapters() {
        let d = Document::new();
        edit(&*s, "x", &d, |d| d.insert(0, "one").unwrap());
        let w = edit(&*s, "x", &d, |d| d.insert(3, " two").unwrap());
        // The snapshot is taken here, at the watermark...
        let snapshot = d.export_snapshot().unwrap();
        // ...and an update lands before the compaction is written.
        edit(&*s, "x", &d, |d| d.insert(7, " three").unwrap());
        s.compact("x", &snapshot, w).unwrap();

        let stored = s.load("x").unwrap();
        assert!(stored.snapshot.is_some(), "{name}");
        assert_eq!(
            stored.updates.len(),
            1,
            "{name}: only the late update is left"
        );
        assert_eq!(restore(&*s, "x").text(), "one two three", "{name}");
    }
}

#[test]
fn an_older_compaction_never_replaces_a_newer_one() {
    for (name, s) in adapters() {
        let d = Document::new();
        let w1 = edit(&*s, "x", &d, |d| d.insert(0, "a").unwrap());
        let old = d.export_snapshot().unwrap();
        let w2 = edit(&*s, "x", &d, |d| d.insert(1, "b").unwrap());
        s.compact("x", &d.export_snapshot().unwrap(), w2).unwrap();
        // A slow compaction from earlier finishes last.
        s.compact("x", &old, w1).unwrap();
        assert_eq!(restore(&*s, "x").text(), "ab", "{name}");
        assert!(s.load("x").unwrap().updates.is_empty(), "{name}");
    }
}

#[test]
fn sqlite_persists_across_reopen() {
    let dir = std::env::temp_dir().join(format!("opendox-storage-test-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let path = dir.join("db.sqlite3");
    {
        let s = SqliteStorage::open(&path).unwrap();
        let d = Document::new();
        let w = edit(&s, "doc", &d, |d| d.insert(0, "kept").unwrap());
        s.compact("doc", &d.export_snapshot().unwrap(), w).unwrap();
        edit(&s, "doc", &d, |d| d.insert(4, " too").unwrap());
    }
    let s = SqliteStorage::open(&path).unwrap();
    assert_eq!(restore(&s, "doc").text(), "kept too");
    drop(s);
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn sql_setup_can_run_again_and_reconnects_see_the_data() {
    for (name, url) in sql_urls() {
        // A second setup leaves tables and rows alone.
        assert_eq!(
            opendox_server::sql::setup_database(&url).unwrap(),
            1,
            "{name}"
        );
        let id = format!("{}doc", unique_prefix());
        let d = Document::new();
        {
            let s = opendox_server::sql::connect(&url).unwrap();
            edit(&*s, &id, &d, |d| d.insert(0, "kept").unwrap());
        }
        opendox_server::sql::setup_database(&url).unwrap();
        let s = opendox_server::sql::connect(&url).unwrap();
        assert_eq!(restore(&*s, &id).text(), "kept", "{name}");
        // Ids are case-sensitive, as on SQLite (MySQL compares them byte for byte).
        assert_eq!(restore(&*s, &id.to_uppercase()).text(), "", "{name}");
    }
}

#[test]
fn large_snapshots_round_trip() {
    for (name, s) in adapters() {
        let d = Document::new();
        let text = "All work and no play. ".repeat(40_000); // ~0.9 MB
        let seq = edit(&*s, "big", &d, |d| d.insert(0, &text).unwrap());
        s.compact("big", &d.export_snapshot().unwrap(), seq)
            .unwrap();
        assert_eq!(restore(&*s, "big").text(), text, "{name}");
    }
}
