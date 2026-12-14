//! opendox sync server: clients connect a WebSocket to `/doc/{id}` and speak the
//! `opendox-sync` protocol. Documents are kept in memory while open and persisted through a
//! [`Storage`]: SQLite, PostgreSQL or MySQL/MariaDB ([`sql`]), or your own.
//!
//! Who may open and edit a document is an [`Authorizer`]'s decision, from a `token` (a query
//! parameter, or for HTTP requests an `Authorization: Bearer` header): [`serve`] lets everyone
//! in (for development on your own machine), [`serve_with`] takes the authorizer to use, e.g.
//! [`SignedTokens`].
//!
//! Routes: `GET /doc/{id}` (WebSocket), `GET /doc/{id}/export?format=pdf|docx|txt` (feature
//! `export`) and `GET /health`.

pub mod auth;
#[cfg(feature = "export")]
pub mod export;
mod hub;
#[cfg(any(feature = "postgres", feature = "mysql"))]
pub mod sql;
pub mod storage;

pub use auth::{Access, AllowAll, Authorizer, SignedTokens};
pub use hub::{Hub, HubConfig, HubError, Session};
pub use storage::{MemoryStorage, SqliteStorage, Storage, StorageError, Stored};

use std::convert::Infallible;
use std::sync::Arc;
use std::time::Duration;

use axum::extract::ws::{Message as WsMessage, WebSocket, WebSocketUpgrade};
use std::collections::HashMap;

use axum::extract::{Path, Query, State};
use axum::http::{header, HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use axum::Router;
use futures_util::{SinkExt, StreamExt};
use tokio::net::TcpListener;

/// Largest message accepted from a client. A paste of a long document is a few MB.
const MAX_MESSAGE: usize = 32 << 20;

/// How often edits the database refused are offered to it again.
const SAVE_EVERY: Duration = Duration::from_secs(5);

/// How the server answers: who may do what, and (feature `export`) what exports lay out with.
#[derive(Clone)]
pub struct ServerOptions {
    pub auth: Arc<dyn Authorizer>,
    #[cfg(feature = "export")]
    pub fonts: Arc<export::ExportFonts>,
}

impl ServerOptions {
    /// `auth` for access; exports without fonts (.docx and text work, PDF is refused).
    pub fn new(auth: Arc<dyn Authorizer>) -> Self {
        Self {
            auth,
            #[cfg(feature = "export")]
            fonts: Arc::new(export::ExportFonts::default()),
        }
    }
}

#[derive(Clone)]
struct AppState {
    hub: Arc<Hub>,
    options: ServerOptions,
}

/// The HTTP routes, letting everyone in. For development only; see [`router_with`].
pub fn router(hub: Arc<Hub>) -> Router {
    router_with(hub, Arc::new(AllowAll))
}

/// The HTTP routes, checking every request with `auth`: a sync WebSocket or export the token
/// doesn't allow answers 403.
pub fn router_with(hub: Arc<Hub>, auth: Arc<dyn Authorizer>) -> Router {
    router_with_options(hub, ServerOptions::new(auth))
}

/// The HTTP routes with every option.
///
/// When serving these yourself rather than through [`serve_with_options`], run [`keep_saving`]
/// beside them.
pub fn router_with_options(hub: Arc<Hub>, options: ServerOptions) -> Router {
    let router = Router::new()
        .route("/doc/{id}", get(upgrade))
        .route("/health", get(|| async { "ok" }));
    #[cfg(feature = "export")]
    let router = router.route("/doc/{id}/export", get(export_document));
    router.with_state(AppState { hub, options })
}

/// Serves sync connections on `listener`, letting everyone in (development only).
pub async fn serve(listener: TcpListener, hub: Arc<Hub>) -> std::io::Result<()> {
    serve_with(listener, hub, Arc::new(AllowAll)).await
}

/// Serves sync connections on `listener`, checking each with `auth`.
pub async fn serve_with(
    listener: TcpListener,
    hub: Arc<Hub>,
    auth: Arc<dyn Authorizer>,
) -> std::io::Result<()> {
    serve_with_options(listener, hub, ServerOptions::new(auth)).await
}

/// Serves every route on `listener` with `options`.
pub async fn serve_with_options(
    listener: TcpListener,
    hub: Arc<Hub>,
    options: ServerOptions,
) -> std::io::Result<()> {
    tokio::select! {
        r = axum::serve(listener, router_with_options(hub.clone(), options)) => r,
        never = keep_saving(hub) => match never {},
    }
}

/// Retries edits the database refused, every few seconds, for as long as it is polled. Says on
/// stderr which documents are affected and when all is well again.
pub async fn keep_saving(hub: Arc<Hub>) -> Infallible {
    let mut failing = false;
    loop {
        tokio::time::sleep(SAVE_EVERY).await;
        let h = hub.clone();
        let failed = match tokio::task::spawn_blocking(move || h.save_pending()).await {
            Ok(f) => f,
            Err(e) => {
                eprintln!("opendox-server: saving: {e}");
                continue;
            }
        };
        for (doc, e) in &failed {
            eprintln!("opendox-server: {doc}: not saved yet, will try again: {e}");
        }
        if failing && failed.is_empty() {
            eprintln!("opendox-server: every document is saved again");
        }
        failing = !failed.is_empty();
    }
}

/// The request's token: `Authorization: Bearer …`, else the `token` query parameter.
fn token<'a>(headers: &'a HeaderMap, query: &'a HashMap<String, String>) -> Option<&'a str> {
    headers
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.strip_prefix("Bearer "))
        .map(str::trim)
        .or_else(|| query.get("token").map(String::as_str))
}

async fn upgrade(
    ws: WebSocketUpgrade,
    Path(id): Path<String>,
    Query(query): Query<HashMap<String, String>>,
    headers: HeaderMap,
    State(state): State<AppState>,
) -> Response {
    let Some(access) = state.options.auth.authorize(&id, token(&headers, &query)) else {
        return (StatusCode::FORBIDDEN, "not allowed to open this document").into_response();
    };
    let hub = state.hub;
    ws.max_message_size(MAX_MESSAGE)
        .on_upgrade(move |socket| connection(socket, hub, id, access))
        .into_response()
}

/// `GET /doc/{id}/export?format=pdf|docx|txt[&title=…]`: the document as a file. Any token
/// that may open the document (view or edit) may export it.
#[cfg(feature = "export")]
async fn export_document(
    Path(id): Path<String>,
    Query(query): Query<HashMap<String, String>>,
    headers: HeaderMap,
    State(state): State<AppState>,
) -> Response {
    use export::{ExportFailure, ExportFormat};

    if state
        .options
        .auth
        .authorize(&id, token(&headers, &query))
        .is_none()
    {
        return (StatusCode::FORBIDDEN, "not allowed to open this document").into_response();
    }
    let format = match query.get("format").map(|f| ExportFormat::parse(f)) {
        None => ExportFormat::Pdf,
        Some(Some(f)) => f,
        Some(None) => {
            return (StatusCode::BAD_REQUEST, "format is pdf, docx or txt").into_response();
        }
    };
    let title = query.get("title").cloned().unwrap_or_else(|| id.clone());
    let (hub, fonts, doc) = (state.hub, state.options.fonts, id.clone());
    // Storage reads and layout block: off the async threads.
    let result = tokio::task::spawn_blocking(move || {
        let state = match hub.document_state(&doc) {
            Ok(Some(s)) => s,
            Ok(None) => return Err((StatusCode::NOT_FOUND, "no such document".to_owned())),
            Err(HubError::BadDocId) => {
                return Err((StatusCode::BAD_REQUEST, HubError::BadDocId.to_string()))
            }
            Err(e) => return Err((StatusCode::INTERNAL_SERVER_ERROR, e.to_string())),
        };
        export::export(&state, format, &fonts, &title).map_err(|e| match e {
            ExportFailure::NoFonts => (StatusCode::NOT_IMPLEMENTED, e.to_string()),
            _ => (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()),
        })
    })
    .await;
    match result {
        Ok(Ok(bytes)) => (
            [
                (header::CONTENT_TYPE, format.content_type().to_owned()),
                (
                    header::CONTENT_DISPOSITION,
                    format!("attachment; filename=\"{id}.{}\"", format.extension()),
                ),
                // Documents are private: never kept by a shared cache.
                (header::CACHE_CONTROL, "private, no-store".to_owned()),
            ],
            bytes,
        )
            .into_response(),
        Ok(Err((status, message))) => {
            if status == StatusCode::INTERNAL_SERVER_ERROR {
                eprintln!("opendox-server: {id}: export: {message}");
            }
            (status, message).into_response()
        }
        Err(e) => {
            eprintln!("opendox-server: {id}: export task: {e}");
            (StatusCode::INTERNAL_SERVER_ERROR, "export failed").into_response()
        }
    }
}

async fn connection(socket: WebSocket, hub: Arc<Hub>, doc: String, access: Access) {
    // Every hub call may wait on storage (a network database): run it on a blocking thread.
    let joined = {
        let (hub, doc) = (hub.clone(), doc.clone());
        tokio::task::spawn_blocking(move || hub.join_with(&doc, access)).await
    };
    let (session, mut outbox) = match joined {
        Ok(Ok(s)) => s,
        Ok(Err(e)) => {
            eprintln!("opendox-server: {doc}: join failed: {e}");
            return;
        }
        Err(e) => {
            eprintln!("opendox-server: {doc}: join failed: {e}");
            return;
        }
    };
    let session = Arc::new(session);
    let (mut sink, mut stream) = socket.split();
    let writer = async {
        while let Some(bytes) = outbox.recv().await {
            if sink.send(WsMessage::Binary(bytes.into())).await.is_err() {
                break;
            }
        }
        // The hub dropped us (too slow) or the socket failed: close so the client reconnects.
        let _ = sink.close().await;
    };
    let reader = async {
        while let Some(Ok(msg)) = stream.next().await {
            let bytes = match msg {
                WsMessage::Binary(b) => b,
                WsMessage::Close(_) => break,
                _ => continue,
            };
            // One message at a time, in order: the next is read only after this one is done.
            let (hub, s) = (hub.clone(), session.clone());
            match tokio::task::spawn_blocking(move || hub.receive(&s, &bytes)).await {
                Ok(Ok(())) => {}
                Ok(Err(HubError::Disconnected)) => break,
                // A bad message from one client shouldn't take the room down; log and go on.
                Ok(Err(e)) => eprintln!("opendox-server: {doc}: client {}: {e}", session.client),
                Err(e) => {
                    eprintln!("opendox-server: {doc}: client {}: {e}", session.client);
                    break;
                }
            }
        }
    };
    // Whichever side finishes first ends the connection.
    tokio::select! {
        () = writer => {}
        () = reader => {}
    }
    let left = tokio::task::spawn_blocking(move || hub.leave(&session)).await;
    match left {
        Ok(Ok(())) => {}
        Ok(Err(e)) => eprintln!("opendox-server: {doc}: {e}"),
        Err(e) => eprintln!("opendox-server: {doc}: {e}"),
    }
}
