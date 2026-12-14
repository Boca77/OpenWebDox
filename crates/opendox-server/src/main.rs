//! The `opendox-server` command: run the sync server, create its database tables, print their
//! SQL, or issue a test token. `opendox-server --help` lists everything.

use std::path::PathBuf;
use std::process::ExitCode;
use std::sync::Arc;
use std::time::Duration;

use opendox_server::{
    Access, AllowAll, Authorizer, Hub, HubConfig, MemoryStorage, ServerOptions, SignedTokens,
    SqliteStorage, Storage,
};
use tokio::net::TcpListener;

const USAGE: &str = "opendox sync server

usage:
  opendox-server [serve] [OPTIONS]        run the server
  opendox-server setup-db [--database-url URL]
                                          create the opendox_* tables (safe to run again)
  opendox-server schema postgres|mysql    print the tables' SQL, to run yourself
  opendox-server issue DOC view|edit SECONDS [--secret S]
                                          print a signed token (for testing)

options (each also read from the environment variable shown):
  --host ADDR          interface to listen on (OPENDOX_HOST, default 127.0.0.1)
  --port N             port (OPENDOX_PORT or PORT, default 5175)
  --database-url URL   where documents live (OPENDOX_DATABASE_URL or DATABASE_URL):
                         postgres://user:pass@host:5432/db   (?sslmode=require for TLS)
                         mysql://user:pass@host:3306/db      (also mariadb://; ?ssl-mode=required)
                         sqlite:PATH                          a local file
  --db PATH            same as --database-url sqlite:PATH
  --memory             keep documents in memory only (lost on exit)
  --secret S           require signed tokens made with this secret (OPENDOX_SECRET).
                       Use 32+ random characters.
  --insecure           without a secret, let anyone edit anything even on a public interface
  --fonts DIR          font files for PDF exports (OPENDOX_FONTS); use the editor page's fonts
  --font-family LIST   default font for exports (OPENDOX_FONT_FAMILY,
                       default \"Noto Sans, Noto Sans Arabic, Noto Emoji\")
  --font-size PT       default size for exports (OPENDOX_FONT_SIZE, default 11)

With no database option documents go to a SQLite file in the system temp folder. Without a
secret everyone may edit every document, so the server then only listens on localhost unless
--insecure is given.";

#[tokio::main]
async fn main() -> ExitCode {
    match run().await {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            eprintln!("opendox-server: {e}");
            ExitCode::FAILURE
        }
    }
}

/// Settings from the environment, then the command line (which wins).
#[derive(Default)]
struct Settings {
    host: Option<String>,
    port: Option<u16>,
    database_url: Option<String>,
    memory: bool,
    secret: Option<String>,
    insecure: bool,
    fonts: Option<PathBuf>,
    font_family: Option<String>,
    font_size: Option<f32>,
    /// Arguments that aren't options (a subcommand's own).
    rest: Vec<String>,
}

fn env(name: &str) -> Option<String> {
    std::env::var(name).ok().filter(|s| !s.trim().is_empty())
}

impl Settings {
    fn read() -> Result<Self, String> {
        let port = |s: String| s.parse::<u16>().map_err(|_| format!("bad port {s:?}"));
        let mut s = Settings {
            host: env("OPENDOX_HOST"),
            port: env("OPENDOX_PORT")
                .or_else(|| env("PORT"))
                .map(port)
                .transpose()?,
            database_url: env("OPENDOX_DATABASE_URL").or_else(|| env("DATABASE_URL")),
            secret: env("OPENDOX_SECRET"),
            fonts: env("OPENDOX_FONTS").map(PathBuf::from),
            font_family: env("OPENDOX_FONT_FAMILY"),
            font_size: env("OPENDOX_FONT_SIZE")
                .map(|v| {
                    v.parse()
                        .map_err(|_| format!("bad OPENDOX_FONT_SIZE {v:?}"))
                })
                .transpose()?,
            ..Settings::default()
        };
        let mut args = std::env::args().skip(1);
        while let Some(a) = args.next() {
            let mut value = || args.next().ok_or_else(|| format!("{a} needs a value"));
            match a.as_str() {
                "--host" => s.host = Some(value()?),
                "--port" => s.port = Some(port(value()?)?),
                "--database-url" => s.database_url = Some(value()?),
                "--db" => s.database_url = Some(format!("sqlite:{}", value()?)),
                "--memory" => s.memory = true,
                "--secret" => s.secret = Some(value()?),
                "--insecure" => s.insecure = true,
                "--fonts" => s.fonts = Some(value()?.into()),
                "--font-family" => s.font_family = Some(value()?),
                "--font-size" => {
                    let v = value()?;
                    s.font_size = Some(v.parse().map_err(|_| format!("bad --font-size {v:?}"))?);
                }
                // The old spelling of `issue`.
                "--issue" => {
                    s.rest.push("issue".into());
                    for _ in 0..3 {
                        s.rest.push(value()?);
                    }
                }
                "-h" | "--help" => s.rest.insert(0, "help".into()),
                _ if a.starts_with("--") => return Err(format!("unknown option {a}")),
                _ => s.rest.push(a),
            }
        }
        Ok(s)
    }
}

async fn run() -> Result<(), String> {
    let settings = Settings::read().map_err(|e| format!("{e}\n\n{USAGE}"))?;
    let rest: Vec<&str> = settings.rest.iter().map(String::as_str).collect();
    match rest.as_slice() {
        ["help", ..] => {
            println!("{USAGE}");
            Ok(())
        }
        [] | ["serve"] => serve(settings).await,
        ["setup-db"] => setup_db(&settings),
        ["schema", dialect] => schema(dialect),
        ["issue", doc, access, seconds] => issue(&settings, doc, access, seconds),
        _ => Err(format!(
            "unknown command {:?}\n\n{USAGE}",
            settings.rest.join(" ")
        )),
    }
}

/// `setup-db`: creates the tables in the configured database.
fn setup_db(s: &Settings) -> Result<(), String> {
    let url = s
        .database_url
        .as_deref()
        .ok_or("setup-db needs --database-url (or DATABASE_URL)")?;
    if let Some(path) = url.strip_prefix("sqlite:") {
        // SQLite files make their tables on open.
        open_sqlite(path)?;
        println!("opendox: SQLite tables ready in {path}");
        return Ok(());
    }
    #[cfg(any(feature = "postgres", feature = "mysql"))]
    {
        let version =
            opendox_server::sql::setup_database(url).map_err(|e| format!("setup-db: {e}"))?;
        println!(
            "opendox: tables ready (schema version {version}) in {}",
            redact(url)
        );
        Ok(())
    }
    #[cfg(not(any(feature = "postgres", feature = "mysql")))]
    Err("this build has no PostgreSQL or MySQL support".into())
}

/// `schema postgres|mysql`: prints the tables' SQL.
fn schema(dialect: &str) -> Result<(), String> {
    #[cfg(any(feature = "postgres", feature = "mysql"))]
    {
        let script = match dialect.to_ascii_lowercase().as_str() {
            "postgres" | "postgresql" => opendox_server::sql::POSTGRES_SCHEMA,
            "mysql" | "mariadb" => opendox_server::sql::MYSQL_SCHEMA,
            _ => return Err(format!("schema is for postgres or mysql, not {dialect:?}")),
        };
        print!("{script}");
        Ok(())
    }
    #[cfg(not(any(feature = "postgres", feature = "mysql")))]
    Err(format!("this build has no {dialect} support"))
}

/// `issue DOC view|edit SECONDS`: prints a token, as the application's backend would make it.
fn issue(s: &Settings, doc: &str, access: &str, seconds: &str) -> Result<(), String> {
    let secret = s
        .secret
        .as_ref()
        .ok_or("issue needs a secret (--secret or OPENDOX_SECRET)")?;
    let access = match access {
        "view" => Access::View,
        "edit" => Access::Edit,
        _ => return Err("access is view or edit".into()),
    };
    let seconds: u64 = seconds
        .parse()
        .map_err(|_| format!("bad SECONDS {seconds:?}"))?;
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_err(|e| e.to_string())?
        .as_secs();
    println!(
        "{}",
        SignedTokens::new(secret.as_bytes()).issue(doc, access, now + seconds)
    );
    Ok(())
}

fn open_sqlite(path: &str) -> Result<SqliteStorage, String> {
    let path = PathBuf::from(path);
    if let Some(dir) = path.parent().filter(|d| !d.as_os_str().is_empty()) {
        std::fs::create_dir_all(dir).map_err(|e| format!("{}: {e}", dir.display()))?;
    }
    SqliteStorage::open(&path).map_err(|e| format!("{}: {e}", path.display()))
}

/// A database URL without its password, for logs.
fn redact(url: &str) -> String {
    match (url.find("://"), url.rfind('@')) {
        (Some(scheme), Some(at)) if at > scheme => {
            let creds = &url[scheme + 3..at];
            let user = creds.split(':').next().unwrap_or("");
            format!("{}{user}:***{}", &url[..scheme + 3], &url[at..])
        }
        _ => url.to_owned(),
    }
}

async fn serve(s: Settings) -> Result<(), String> {
    let host = s.host.clone().unwrap_or_else(|| "127.0.0.1".into());
    let port = s.port.unwrap_or(5175);

    let auth: Arc<dyn Authorizer> = match &s.secret {
        Some(secret) if secret.len() < 16 => {
            return Err("the secret is too short: it needs at least 16 characters (32+ random ones recommended)".into())
        }
        Some(secret) => {
            println!("access: signed tokens required");
            Arc::new(SignedTokens::new(secret.as_bytes()))
        }
        None => {
            let local = host == "127.0.0.1" || host == "::1" || host == "localhost";
            if !local && !s.insecure {
                return Err(format!(
                    "refusing to listen on {host} with no access control: pass --secret (or \
                     --insecure to let anyone edit anything)"
                ));
            }
            println!("access: anyone may edit any document (no --secret)");
            Arc::new(AllowAll)
        }
    };

    let storage: Arc<dyn Storage> = if s.memory {
        println!("storage: in memory (lost on exit)");
        Arc::new(MemoryStorage::new())
    } else {
        match s.database_url.as_deref() {
            None => {
                let path = std::env::temp_dir().join("opendox").join("opendox.sqlite3");
                println!("storage: {}", path.display());
                Arc::new(open_sqlite(&path.to_string_lossy())?)
            }
            Some(url) if url.starts_with("sqlite:") => {
                let path = &url["sqlite:".len()..];
                println!("storage: {path}");
                Arc::new(open_sqlite(path)?)
            }
            #[cfg(any(feature = "postgres", feature = "mysql"))]
            Some(url) => {
                println!("storage: {}", redact(url));
                let url = url.to_owned();
                // The driver blocks while it connects: off the async threads.
                let store = tokio::task::spawn_blocking(move || opendox_server::sql::connect(&url))
                    .await
                    .map_err(|e| e.to_string())?
                    .map_err(|e| e.to_string())?;
                Arc::from(store)
            }
            #[cfg(not(any(feature = "postgres", feature = "mysql")))]
            Some(url) => return Err(format!("unsupported database URL {url:?}")),
        }
    };

    #[allow(unused_mut)]
    let mut options = ServerOptions::new(auth);
    #[cfg(feature = "export")]
    {
        use opendox_server::export::ExportFonts;
        let mut fonts = match &s.fonts {
            Some(dir) => {
                let f = ExportFonts::load_dir(dir)?;
                println!("exports: {} font files from {}", f.count(), dir.display());
                f
            }
            None => {
                println!("exports: .docx and text (PDF needs --fonts)");
                ExportFonts::default()
            }
        };
        if let Some(family) = &s.font_family {
            fonts.family = family.clone();
        }
        if let Some(size) = s.font_size {
            fonts.size = size;
        }
        options.fonts = Arc::new(fonts);
    }

    let hub = Arc::new(Hub::new(storage, HubConfig::default()));
    let listener = TcpListener::bind((host.as_str(), port))
        .await
        .map_err(|e| format!("cannot listen on {host}:{port}: {e}"))?;
    println!("opendox sync server: ws://{host}:{port}/doc/<id>");
    tokio::select! {
        r = opendox_server::serve_with_options(listener, hub.clone(), options) => r.map_err(|e| e.to_string()),
        _ = shutdown() => last_save(hub).await,
    }
}

/// One more try at edits the database refused, before stopping. Normally there are none and
/// this does nothing. Short, as whoever asked the server to stop kills it after a while
/// (`docker stop`: 10 seconds).
async fn last_save(hub: Arc<Hub>) -> Result<(), String> {
    let save = tokio::task::spawn_blocking(move || hub.save_pending());
    match tokio::time::timeout(Duration::from_secs(5), save).await {
        Ok(Ok(failed)) if failed.is_empty() => Ok(()),
        Ok(Ok(failed)) => {
            let docs: Vec<_> = failed.iter().map(|(doc, _)| doc.as_str()).collect();
            Err(format!(
                "stopped with edits the database wouldn't take, in: {}",
                docs.join(", ")
            ))
        }
        Ok(Err(e)) => Err(e.to_string()),
        Err(_) => {
            eprintln!("opendox-server: stopped with unsaved edits: the database isn't answering");
            // Not a return: the runtime would wait for the database on its way out.
            std::process::exit(1);
        }
    }
}

/// Ctrl+C, or SIGTERM where there is one (`docker stop`, Kubernetes).
async fn shutdown() {
    #[cfg(unix)]
    {
        use tokio::signal::unix::{signal, SignalKind};
        if let Ok(mut term) = signal(SignalKind::terminate()) {
            tokio::select! {
                _ = tokio::signal::ctrl_c() => {}
                _ = term.recv() => {}
            }
            return;
        }
    }
    let _ = tokio::signal::ctrl_c().await;
}
