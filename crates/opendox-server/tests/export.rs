//! `GET /doc/{id}/export` over real HTTP: access checks, every format, and the answers for
//! unknown documents, bad formats and PDFs without fonts. Also `/health`.
#![allow(clippy::unwrap_used)] // test helpers, not only #[test] fns

use std::sync::Arc;

use opendox_model::Document;
use opendox_server::export::ExportFonts;
use opendox_server::{Access, Hub, HubConfig, MemoryStorage, ServerOptions, SignedTokens, Storage};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};

const SECRET: &str = "a test secret of at least sixteen characters";

fn fonts() -> ExportFonts {
    let dir = concat!(env!("CARGO_MANIFEST_DIR"), "/../../fonts/noto/");
    let files = [
        "NotoSans-Regular.ttf",
        "NotoSans-Bold.ttf",
        "NotoSansSymbols2-Regular.ttf",
    ]
    .iter()
    .map(|f| std::fs::read(format!("{dir}{f}")).unwrap())
    .collect();
    ExportFonts::from_files(files)
}

/// A server holding one document, "report"; returns its address.
async fn start(fonts: ExportFonts) -> String {
    let storage = Arc::new(MemoryStorage::new());
    let doc = Document::new();
    let before = doc.version();
    doc.insert(0, "Quarterly report\nSales went up.").unwrap();
    storage
        .append("report", &doc.export_updates_since(&before).unwrap())
        .unwrap();
    let hub = Arc::new(Hub::new(storage, HubConfig::default()));
    let mut options = ServerOptions::new(Arc::new(SignedTokens::new(SECRET)));
    options.fonts = Arc::new(fonts);
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap().to_string();
    tokio::spawn(opendox_server::serve_with_options(listener, hub, options));
    addr
}

fn token(doc: &str, access: Access) -> String {
    SignedTokens::new(SECRET).issue(doc, access, u64::MAX / 2)
}

/// Status, headers (lower-cased) and body of a GET.
async fn get(addr: &str, path: &str, bearer: Option<&str>) -> (u16, String, Vec<u8>) {
    let mut s = TcpStream::connect(addr).await.unwrap();
    let auth = bearer.map_or(String::new(), |t| format!("Authorization: Bearer {t}\r\n"));
    let req = format!("GET {path} HTTP/1.1\r\nHost: test\r\n{auth}Connection: close\r\n\r\n");
    s.write_all(req.as_bytes()).await.unwrap();
    let mut raw = Vec::new();
    s.read_to_end(&mut raw).await.unwrap();
    let split = raw.windows(4).position(|w| w == b"\r\n\r\n").unwrap();
    let head = String::from_utf8_lossy(&raw[..split]).to_lowercase();
    let status = head[9..12].parse().unwrap();
    (status, head, raw[split + 4..].to_vec())
}

#[tokio::test]
async fn health_answers_ok() {
    let addr = start(ExportFonts::default()).await;
    let (status, _, body) = get(&addr, "/health", None).await;
    assert_eq!((status, body.as_slice()), (200, b"ok".as_slice()));
}

#[tokio::test]
async fn exports_need_a_token_for_that_document() {
    let addr = start(fonts()).await;
    assert_eq!(
        get(&addr, "/doc/report/export?format=txt", None).await.0,
        403
    );
    let other = token("other", Access::Edit);
    assert_eq!(
        get(&addr, "/doc/report/export?format=txt", Some(&other))
            .await
            .0,
        403
    );
    // A view token is enough, by header or by query parameter.
    let view = token("report", Access::View);
    assert_eq!(
        get(&addr, "/doc/report/export?format=txt", Some(&view))
            .await
            .0,
        200
    );
    let path = format!("/doc/report/export?format=txt&token={view}");
    assert_eq!(get(&addr, &path, None).await.0, 200);
    // So is one for every document.
    let all = token("*", Access::View);
    assert_eq!(
        get(&addr, "/doc/report/export?format=txt", Some(&all))
            .await
            .0,
        200
    );
}

#[tokio::test]
async fn every_format_comes_out() {
    let addr = start(fonts()).await;
    let t = token("*", Access::View);

    let (status, head, body) = get(&addr, "/doc/report/export?format=txt", Some(&t)).await;
    assert_eq!(status, 200);
    assert!(head.contains("content-type: text/plain"));
    assert_eq!(
        String::from_utf8(body).unwrap(),
        "Quarterly report\nSales went up."
    );

    let (status, head, body) = get(&addr, "/doc/report/export?format=docx", Some(&t)).await;
    assert_eq!(status, 200);
    assert!(head.contains("wordprocessingml"));
    assert!(head.contains("filename=\"report.docx\""));
    assert!(head.contains("cache-control: private, no-store"));
    assert_eq!(&body[..2], b"PK", "a zip");

    // PDF is the default format.
    let (status, head, body) = get(&addr, "/doc/report/export", Some(&t)).await;
    assert_eq!(status, 200);
    assert!(head.contains("content-type: application/pdf"));
    assert!(body.starts_with(b"%PDF-"));
    let pdf = lopdf::Document::load_mem(&body).unwrap();
    assert_eq!(pdf.get_pages().len(), 1);
    let text = pdf.extract_text(&[1]).unwrap();
    assert!(text.contains("Quarterly report"), "{text:?}");
}

#[tokio::test]
async fn unknown_documents_bad_formats_and_missing_fonts() {
    let addr = start(ExportFonts::default()).await;
    let t = token("*", Access::View);
    assert_eq!(
        get(&addr, "/doc/nothing/export?format=txt", Some(&t))
            .await
            .0,
        404
    );
    assert_eq!(
        get(&addr, "/doc/report/export?format=odt", Some(&t))
            .await
            .0,
        400
    );
    assert_eq!(
        get(&addr, "/doc/bad.id/export?format=txt", Some(&t))
            .await
            .0,
        400
    );
    // No fonts: .docx still works, PDF says what's missing.
    assert_eq!(
        get(&addr, "/doc/report/export?format=docx", Some(&t))
            .await
            .0,
        200
    );
    let (status, _, body) = get(&addr, "/doc/report/export?format=pdf", Some(&t)).await;
    assert_eq!(status, 501);
    assert!(String::from_utf8(body).unwrap().contains("--fonts"));
}
