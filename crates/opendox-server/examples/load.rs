//! A load test for a running sync server: many documents, each with one person typing and
//! others watching, over real WebSockets.
//!
//! ```text
//! cargo run --release -p opendox-server --example load -- \
//!     ws://127.0.0.1:5199 [documents] [people per document] [pages] [seconds] [keys per second]
//! ```
//!
//! Prints how long an edit takes to reach the others. Watch the server's memory and CPU from
//! outside; this process holds a copy of the document per person, so it needs more of both than
//! the server does.
#![allow(clippy::unwrap_used, clippy::expect_used)] // a tool: failing loudly is fine

use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use futures_util::{SinkExt, StreamExt};
use opendox_model::Document;
use opendox_sync::SyncClient;
use tokio::net::TcpStream;
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::{MaybeTlsStream, WebSocketStream};

/// About a page of 11pt text.
const PAGE: usize = 3000;

struct Person {
    doc: Document,
    sync: SyncClient,
    ws: WebSocketStream<MaybeTlsStream<TcpStream>>,
}

impl Person {
    async fn join(url: &str) -> Person {
        let (ws, _) = tokio_tungstenite::connect_async(url)
            .await
            .expect("the server isn't there");
        let mut p = Person {
            doc: Document::new(),
            sync: SyncClient::new(),
            ws,
        };
        let hello = p.sync.connect(&p.doc);
        p.ws.send(Message::Binary(hello.into())).await.unwrap();
        while !p.sync.is_synced() {
            p.receive().await;
        }
        p
    }

    async fn receive(&mut self) {
        let m = self.ws.next().await.expect("disconnected").unwrap();
        if let Message::Binary(b) = m {
            if let Some(reply) = self.sync.receive(&self.doc, &b).unwrap().reply {
                self.ws.send(Message::Binary(reply.into())).await.unwrap();
            }
        }
    }

    async fn flush(&mut self) {
        if let Some(m) = self.sync.flush(&self.doc).unwrap() {
            self.ws.send(Message::Binary(m.into())).await.unwrap();
        }
    }
}

#[tokio::main]
async fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let url = args.first().expect("give the server's ws:// address");
    let n = |i: usize, default: usize| args.get(i).map_or(default, |a| a.parse().unwrap());
    let (docs, people, pages) = (n(1, 20), n(2, 3), n(3, 20));
    let (seconds, rate) = (n(4, 20), n(5, 5));
    let run = std::process::id();
    let late: Arc<Mutex<Vec<f64>>> = Arc::default();
    let start = Instant::now();

    let mut rooms = Vec::new();
    for d in 0..docs {
        let url = format!("{url}/doc/load-{run}-{d}");
        let mut typist = Person::join(&url).await;
        let line = "Some ordinary words that fill up a line of the page, more or less. ";
        let text: String = line.chars().cycle().take(pages * PAGE).collect();
        typist.doc.insert(0, &text).unwrap();
        typist.flush().await;
        let mut watchers = Vec::new();
        for _ in 1..people {
            let mut w = Person::join(&url).await;
            while w.doc.len() < pages * PAGE {
                w.receive().await;
            }
            watchers.push(w);
        }
        rooms.push((typist, watchers));
    }
    println!(
        "{docs} documents of {pages} pages, {people} people each, open in {:.1} s",
        start.elapsed().as_secs_f64()
    );

    let keys = seconds * rate;
    let mut tasks = Vec::new();
    for (d, (mut typist, watchers)) in rooms.into_iter().enumerate() {
        // When each key was pressed.
        let pressed: Arc<Mutex<Vec<Instant>>> = Arc::default();
        for mut w in watchers {
            let (pressed, late) = (pressed.clone(), late.clone());
            tasks.push(tokio::spawn(async move {
                let mut seen = 0;
                while seen < keys {
                    w.receive().await;
                    let now = Instant::now();
                    let got = w.doc.len() - pages * PAGE;
                    let pressed = pressed.lock().unwrap();
                    let mut late = late.lock().unwrap();
                    late.extend(
                        pressed[seen..got]
                            .iter()
                            .map(|t| (now - *t).as_secs_f64() * 1000.0),
                    );
                    seen = got;
                }
            }));
        }
        tasks.push(tokio::spawn(async move {
            // Not everyone in step.
            tokio::time::sleep(Duration::from_millis((d * 37 % 1000) as u64)).await;
            let mut tick = tokio::time::interval(Duration::from_secs_f64(1.0 / rate as f64));
            for _ in 0..keys {
                tick.tick().await;
                let at = typist.doc.len();
                pressed.lock().unwrap().push(Instant::now());
                typist.doc.insert(at, "a").unwrap();
                typist.flush().await;
            }
            // Stay until the others have everything.
            tokio::time::sleep(Duration::from_secs(1)).await;
        }));
    }
    for t in tasks {
        t.await.unwrap();
    }
    let mut late = late.lock().unwrap().clone();
    late.sort_by(f64::total_cmp);
    let at = |p: f64| late[((late.len() - 1) as f64 * p) as usize];
    println!(
        "{} edits a second; reached the others in {:.1} ms (half), {:.1} ms (95%), {:.1} ms (99%), {:.1} ms (worst)",
        docs * rate,
        at(0.5),
        at(0.95),
        at(0.99),
        at(1.0)
    );
}
