//! PostgreSQL and MySQL/MariaDB storage, for running the sync server against an application's
//! own database. The tables are all prefixed `opendox_` so they can share a database with the
//! application; create them with [`setup_database`] (`opendox-server setup-db`) or run
//! `sql/postgres.sql` / `sql/mysql.sql` yourself.
//!
//! The drivers are async while [`Storage`] is not (the hub calls it with a document's room
//! locked), so each store owns a small runtime and blocks on it. Call these stores from
//! ordinary or blocking threads (`tokio::task::spawn_blocking`, as the server does), never from
//! inside an async task.

use std::future::Future;
use std::time::Duration;

use tokio::runtime::Runtime;

use crate::storage::{Storage, StorageError, Stored};

/// The schema version this build reads and writes (`opendox_meta.schema_version`).
pub const SCHEMA_VERSION: u32 = 1;

/// The PostgreSQL schema, as `setup-db` runs it.
pub const POSTGRES_SCHEMA: &str = include_str!("../sql/postgres.sql");
/// The MySQL/MariaDB schema, as `setup-db` runs it.
pub const MYSQL_SCHEMA: &str = include_str!("../sql/mysql.sql");

/// Connections kept open per store. Each open document's edits go through one at a time.
const MAX_CONNECTIONS: u32 = 8;
const CONNECT_TIMEOUT: Duration = Duration::from_secs(10);
/// PostgreSQL advisory lock key setups take turns on ("opendox" in ASCII).
#[cfg(feature = "postgres")]
const SETUP_LOCK: i64 = 0x006f_7065_6e64_6f78;

/// Which database a URL names.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Dialect {
    Postgres,
    MySql,
}

impl Dialect {
    /// The dialect of `url` (`postgres://`, `postgresql://`, `mysql://` or `mariadb://`) and the
    /// URL the driver expects (`mariadb://` becomes `mysql://`).
    pub fn of(url: &str) -> Option<(Dialect, String)> {
        let (scheme, rest) = url.split_once("://")?;
        match scheme.to_ascii_lowercase().as_str() {
            "postgres" | "postgresql" => Some((Dialect::Postgres, url.to_owned())),
            "mysql" => Some((Dialect::MySql, url.to_owned())),
            "mariadb" => Some((Dialect::MySql, format!("mysql://{rest}"))),
            _ => None,
        }
    }

    /// The schema script for this dialect.
    pub fn schema(self) -> &'static str {
        match self {
            Dialect::Postgres => POSTGRES_SCHEMA,
            Dialect::MySql => MYSQL_SCHEMA,
        }
    }
}

/// The statements of a schema script, comments removed.
pub fn statements(script: &str) -> Vec<String> {
    let code: String = script
        .lines()
        .filter(|l| !l.trim_start().starts_with("--"))
        .collect::<Vec<_>>()
        .join("\n");
    code.split(';')
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_owned)
        .collect()
}

/// A runtime of its own for an async driver, shut down without blocking when dropped (a store
/// may be dropped inside the server's own runtime, where blocking isn't allowed).
struct Driver {
    rt: Option<Runtime>,
}

impl Driver {
    fn new() -> Result<Self, StorageError> {
        let rt = tokio::runtime::Builder::new_multi_thread()
            .worker_threads(1)
            .thread_name("opendox-db")
            .enable_all()
            .build()
            .map_err(|e| StorageError::Backend(format!("database runtime: {e}")))?;
        Ok(Self { rt: Some(rt) })
    }

    fn run<F: Future>(&self, f: F) -> Result<F::Output, StorageError> {
        let rt = self
            .rt
            .as_ref()
            .ok_or_else(|| StorageError::Backend("database runtime stopped".into()))?;
        Ok(rt.block_on(f))
    }
}

impl Drop for Driver {
    fn drop(&mut self) {
        if let Some(rt) = self.rt.take() {
            rt.shutdown_background();
        }
    }
}

fn backend(e: sqlx::Error) -> StorageError {
    StorageError::Backend(e.to_string())
}

/// Opens the store a URL names. Fails if the tables are missing or from another schema
/// version, saying to run `setup-db`.
pub fn connect(url: &str) -> Result<Box<dyn Storage>, StorageError> {
    let (dialect, url) = Dialect::of(url).ok_or_else(|| {
        StorageError::Backend(
            "the database URL must start with postgres://, postgresql://, mysql:// or mariadb://"
                .into(),
        )
    })?;
    match dialect {
        #[cfg(feature = "postgres")]
        Dialect::Postgres => Ok(Box::new(PostgresStorage::connect(&url)?)),
        #[cfg(feature = "mysql")]
        Dialect::MySql => Ok(Box::new(MySqlStorage::connect(&url)?)),
        #[allow(unreachable_patterns)]
        _ => Err(StorageError::Backend(format!(
            "this build has no {dialect:?} support (cargo feature)"
        ))),
    }
}

/// Creates the tables (and records the schema version) in the database a URL names. Safe to
/// run again: existing tables and data are left as they are. Returns the schema version found
/// afterwards.
pub fn setup_database(url: &str) -> Result<u32, StorageError> {
    let (dialect, url) = Dialect::of(url).ok_or_else(|| {
        StorageError::Backend(
            "the database URL must start with postgres://, postgresql://, mysql:// or mariadb://"
                .into(),
        )
    })?;
    let driver = Driver::new()?;
    match dialect {
        #[cfg(feature = "postgres")]
        Dialect::Postgres => driver.run(async {
            let pool = pg::pool(&url, 1).await?;
            // Two setups at once (replicas starting together) would both create the tables'
            // row types and one would fail, as `IF NOT EXISTS` isn't safe against a race. So
            // they take turns: one transaction, behind a lock held until it commits.
            let mut tx = pool.begin().await.map_err(backend)?;
            sqlx::query("SELECT pg_advisory_xact_lock($1)")
                .bind(SETUP_LOCK)
                .execute(&mut *tx)
                .await
                .map_err(backend)?;
            for s in statements(POSTGRES_SCHEMA) {
                // The statements come from the schema scripts compiled into this binary.
                sqlx::query(sqlx::AssertSqlSafe(s))
                    .execute(&mut *tx)
                    .await
                    .map_err(backend)?;
            }
            tx.commit().await.map_err(backend)?;
            pg::schema_version(&pool).await
        })?,
        #[cfg(feature = "mysql")]
        Dialect::MySql => driver.run(async {
            let pool = my::pool(&url, 1).await?;
            // As above, setups take turns; MySQL commits each CREATE on its own, so a named
            // lock on this connection does what PostgreSQL's transaction does.
            let mut conn = pool.acquire().await.map_err(backend)?;
            let got: Option<i64> = sqlx::query_scalar("SELECT GET_LOCK('opendox_setup', 60)")
                .fetch_one(&mut *conn)
                .await
                .map_err(backend)?;
            if got != Some(1) {
                return Err(StorageError::Backend(
                    "another setup-db held the setup lock for a minute".into(),
                ));
            }
            let mut result = Ok(());
            for s in statements(MYSQL_SCHEMA) {
                // The statements come from the schema scripts compiled into this binary.
                result = sqlx::query(sqlx::AssertSqlSafe(s))
                    .execute(&mut *conn)
                    .await
                    .map(drop)
                    .map_err(backend);
                if result.is_err() {
                    break;
                }
            }
            sqlx::query("DO RELEASE_LOCK('opendox_setup')")
                .execute(&mut *conn)
                .await
                .map_err(backend)?;
            result?;
            drop(conn);
            my::schema_version(&pool).await
        })?,
        #[allow(unreachable_patterns)]
        _ => Err(StorageError::Backend(format!(
            "this build has no {dialect:?} support (cargo feature)"
        ))),
    }
}

fn check_version(found: Result<u32, StorageError>) -> Result<(), StorageError> {
    match found {
        Ok(SCHEMA_VERSION) => Ok(()),
        Ok(v) => Err(StorageError::Backend(format!(
            "the opendox tables are schema version {v}; this server needs {SCHEMA_VERSION}: \
             run `opendox-server setup-db`"
        ))),
        Err(e) => Err(StorageError::Backend(format!(
            "the opendox tables are missing or unreadable ({e}): run `opendox-server setup-db`"
        ))),
    }
}

fn parse_version(v: Option<String>) -> Result<u32, StorageError> {
    let v = v.ok_or_else(|| StorageError::Backend("no schema_version in opendox_meta".into()))?;
    v.parse()
        .map_err(|_| StorageError::Backend(format!("bad schema_version {v:?}")))
}

// --- PostgreSQL ----------------------------------------------------------------------------

#[cfg(feature = "postgres")]
mod pg {
    use super::*;
    use sqlx::postgres::{PgPool, PgPoolOptions};
    use sqlx::Row;

    pub(super) async fn pool(url: &str, max: u32) -> Result<PgPool, StorageError> {
        PgPoolOptions::new()
            .max_connections(max)
            .acquire_timeout(CONNECT_TIMEOUT)
            .connect(url)
            .await
            .map_err(backend)
    }

    pub(super) async fn schema_version(pool: &PgPool) -> Result<u32, StorageError> {
        let v: Option<String> =
            sqlx::query_scalar("SELECT value FROM opendox_meta WHERE name = 'schema_version'")
                .fetch_optional(pool)
                .await
                .map_err(backend)?;
        parse_version(v)
    }

    /// PostgreSQL storage. Create the tables first with [`setup_database`].
    pub struct PostgresStorage {
        pool: PgPool,
        driver: Driver,
    }

    impl PostgresStorage {
        /// Connects to `url` (`postgres://user:pass@host/db`, add `?sslmode=require` for TLS)
        /// and checks the tables.
        pub fn connect(url: &str) -> Result<Self, StorageError> {
            let driver = Driver::new()?;
            let pool = driver.run(pool(url, MAX_CONNECTIONS))??;
            check_version(driver.run(schema_version(&pool))?)?;
            Ok(Self { pool, driver })
        }
    }

    impl Storage for PostgresStorage {
        fn load(&self, doc: &str) -> Result<Stored, StorageError> {
            self.driver.run(async {
                // One snapshot of the database for both reads, so a compaction can't land
                // between them.
                let mut tx = self.pool.begin().await.map_err(backend)?;
                sqlx::query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY")
                    .execute(&mut *tx)
                    .await
                    .map_err(backend)?;
                let snap = sqlx::query(
                    "SELECT data, watermark FROM opendox_snapshots WHERE doc = $1",
                )
                .bind(doc)
                .fetch_optional(&mut *tx)
                .await
                .map_err(backend)?;
                let (snapshot, watermark) = match snap {
                    Some(r) => (
                        Some(r.try_get::<Vec<u8>, _>(0).map_err(backend)?),
                        r.try_get::<i64, _>(1).map_err(backend)?,
                    ),
                    None => (None, 0),
                };
                let rows = sqlx::query(
                    "SELECT seq, data FROM opendox_updates WHERE doc = $1 AND seq > $2 ORDER BY seq",
                )
                .bind(doc)
                .bind(watermark)
                .fetch_all(&mut *tx)
                .await
                .map_err(backend)?;
                tx.commit().await.map_err(backend)?;
                let updates = rows
                    .iter()
                    .map(|r| Ok((r.try_get::<i64, _>(0)? as u64, r.try_get::<Vec<u8>, _>(1)?)))
                    .collect::<Result<Vec<_>, sqlx::Error>>()
                    .map_err(backend)?;
                Ok(Stored { snapshot, updates })
            })?
        }

        fn append(&self, doc: &str, update: &[u8]) -> Result<u64, StorageError> {
            self.driver.run(async {
                let seq: i64 = sqlx::query_scalar(
                    "INSERT INTO opendox_updates (doc, data) VALUES ($1, $2) RETURNING seq",
                )
                .bind(doc)
                .bind(update)
                .fetch_one(&self.pool)
                .await
                .map_err(backend)?;
                Ok(seq as u64)
            })?
        }

        fn compact(&self, doc: &str, snapshot: &[u8], watermark: u64) -> Result<(), StorageError> {
            let w = watermark as i64;
            self.driver.run(async {
                let mut tx = self.pool.begin().await.map_err(backend)?;
                let stored: Option<i64> = sqlx::query_scalar(
                    "SELECT watermark FROM opendox_snapshots WHERE doc = $1 FOR UPDATE",
                )
                .bind(doc)
                .fetch_optional(&mut *tx)
                .await
                .map_err(backend)?;
                if stored.is_some_and(|s| s > w) {
                    return tx.commit().await.map_err(backend);
                }
                sqlx::query(
                    "INSERT INTO opendox_snapshots (doc, data, watermark) VALUES ($1, $2, $3)
                     ON CONFLICT (doc) DO UPDATE SET data = EXCLUDED.data, watermark = EXCLUDED.watermark",
                )
                .bind(doc)
                .bind(snapshot)
                .bind(w)
                .execute(&mut *tx)
                .await
                .map_err(backend)?;
                sqlx::query("DELETE FROM opendox_updates WHERE doc = $1 AND seq <= $2")
                    .bind(doc)
                    .bind(w)
                    .execute(&mut *tx)
                    .await
                    .map_err(backend)?;
                tx.commit().await.map_err(backend)
            })?
        }
    }
}

#[cfg(feature = "postgres")]
pub use pg::PostgresStorage;

// --- MySQL / MariaDB -----------------------------------------------------------------------

#[cfg(feature = "mysql")]
mod my {
    use super::*;
    use sqlx::mysql::{MySqlPool, MySqlPoolOptions};
    use sqlx::Row;

    pub(super) async fn pool(url: &str, max: u32) -> Result<MySqlPool, StorageError> {
        MySqlPoolOptions::new()
            .max_connections(max)
            .acquire_timeout(CONNECT_TIMEOUT)
            .connect(url)
            .await
            .map_err(backend)
    }

    pub(super) async fn schema_version(pool: &MySqlPool) -> Result<u32, StorageError> {
        let v: Option<String> =
            sqlx::query_scalar("SELECT value FROM opendox_meta WHERE name = 'schema_version'")
                .fetch_optional(pool)
                .await
                .map_err(backend)?;
        parse_version(v)
    }

    /// MySQL 8 / MariaDB 10.5+ storage (InnoDB). Create the tables first with
    /// [`setup_database`].
    pub struct MySqlStorage {
        pool: MySqlPool,
        driver: Driver,
    }

    impl MySqlStorage {
        /// Connects to `url` (`mysql://user:pass@host/db`, add `?ssl-mode=required` for TLS)
        /// and checks the tables.
        pub fn connect(url: &str) -> Result<Self, StorageError> {
            let driver = Driver::new()?;
            let pool = driver.run(pool(url, MAX_CONNECTIONS))??;
            check_version(driver.run(schema_version(&pool))?)?;
            Ok(Self { pool, driver })
        }
    }

    impl Storage for MySqlStorage {
        fn load(&self, doc: &str) -> Result<Stored, StorageError> {
            self.driver.run(async {
                let mut tx = self.pool.begin().await.map_err(backend)?;
                // InnoDB's default isolation (REPEATABLE READ) reads both tables from one
                // snapshot, so a compaction can't land between the two reads.
                let snap =
                    sqlx::query("SELECT data, watermark FROM opendox_snapshots WHERE doc = ?")
                        .bind(doc)
                        .fetch_optional(&mut *tx)
                        .await
                        .map_err(backend)?;
                let (snapshot, watermark) = match snap {
                    Some(r) => (
                        Some(r.try_get::<Vec<u8>, _>(0).map_err(backend)?),
                        r.try_get::<i64, _>(1).map_err(backend)?,
                    ),
                    None => (None, 0),
                };
                let rows = sqlx::query(
                    "SELECT seq, data FROM opendox_updates WHERE doc = ? AND seq > ? ORDER BY seq",
                )
                .bind(doc)
                .bind(watermark)
                .fetch_all(&mut *tx)
                .await
                .map_err(backend)?;
                tx.commit().await.map_err(backend)?;
                let updates = rows
                    .iter()
                    .map(|r| Ok((r.try_get::<i64, _>(0)? as u64, r.try_get::<Vec<u8>, _>(1)?)))
                    .collect::<Result<Vec<_>, sqlx::Error>>()
                    .map_err(backend)?;
                Ok(Stored { snapshot, updates })
            })?
        }

        fn append(&self, doc: &str, update: &[u8]) -> Result<u64, StorageError> {
            self.driver.run(async {
                let done = sqlx::query("INSERT INTO opendox_updates (doc, data) VALUES (?, ?)")
                    .bind(doc)
                    .bind(update)
                    .execute(&self.pool)
                    .await
                    .map_err(backend)?;
                Ok(done.last_insert_id())
            })?
        }

        fn compact(&self, doc: &str, snapshot: &[u8], watermark: u64) -> Result<(), StorageError> {
            let w = watermark as i64;
            self.driver.run(async {
                let mut tx = self.pool.begin().await.map_err(backend)?;
                let stored: Option<i64> = sqlx::query_scalar(
                    "SELECT watermark FROM opendox_snapshots WHERE doc = ? FOR UPDATE",
                )
                .bind(doc)
                .fetch_optional(&mut *tx)
                .await
                .map_err(backend)?;
                if stored.is_some_and(|s| s > w) {
                    return tx.commit().await.map_err(backend);
                }
                // VALUES() rather than an alias: MariaDB has no `AS new` row alias.
                sqlx::query(
                    "INSERT INTO opendox_snapshots (doc, data, watermark) VALUES (?, ?, ?)
                     ON DUPLICATE KEY UPDATE data = VALUES(data), watermark = VALUES(watermark)",
                )
                .bind(doc)
                .bind(snapshot)
                .bind(w)
                .execute(&mut *tx)
                .await
                .map_err(backend)?;
                sqlx::query("DELETE FROM opendox_updates WHERE doc = ? AND seq <= ?")
                    .bind(doc)
                    .bind(w)
                    .execute(&mut *tx)
                    .await
                    .map_err(backend)?;
                tx.commit().await.map_err(backend)
            })?
        }
    }
}

#[cfg(feature = "mysql")]
pub use my::MySqlStorage;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn urls_pick_the_dialect() {
        assert_eq!(
            Dialect::of("postgres://u@h/db").map(|d| d.0),
            Some(Dialect::Postgres)
        );
        assert_eq!(
            Dialect::of("postgresql://u@h/db").map(|d| d.0),
            Some(Dialect::Postgres)
        );
        assert_eq!(
            Dialect::of("mysql://u@h/db").map(|d| d.0),
            Some(Dialect::MySql)
        );
        assert_eq!(
            Dialect::of("mariadb://u:p@h:3306/db"),
            Some((Dialect::MySql, "mysql://u:p@h:3306/db".into()))
        );
        assert_eq!(Dialect::of("sqlite:x.db"), None);
        assert_eq!(Dialect::of("redis://h"), None);
    }

    #[test]
    fn schema_scripts_split_into_statements() {
        for script in [POSTGRES_SCHEMA, MYSQL_SCHEMA] {
            let s = statements(script);
            assert_eq!(s.len(), if script == POSTGRES_SCHEMA { 5 } else { 4 });
            assert!(s.iter().all(|x| !x.contains("--")));
            assert!(s.iter().any(|x| x.contains("schema_version")));
        }
    }
}
