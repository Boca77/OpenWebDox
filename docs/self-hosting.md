# Self-hosting the sync server

`opendox-server` is the one backend piece opendox needs. Your users' browsers connect to it
for real-time editing, and it stores every document in **your** database. Nothing goes to a
third party: you run the server, you own the database, and your application decides who may
open what.

```
browser (@opendox/editor) ──WebSocket──▶ opendox-server ──▶ your PostgreSQL / MySQL / SQLite
        ▲                                       ▲
        │ token                                 │ same secret
        └──────────── your application ─────────┘
```

## 1. Get the server

Pick one:

- **Docker:** `docker build -t opendox-server .` from the repository root. The image holds
  the binary and the fonts PDF exports need.
- **Release archive:** download `opendox-server-<version>-<platform>` from the GitHub
  releases. Each archive holds the binary, `fonts/` and `sql/`.
- **From source:** `cargo build --release -p opendox-server` builds
  `target/release/opendox-server`.

## 2. Create the tables

Point the server at an empty database, or one you already use. Every table is prefixed
`opendox_`, so nothing clashes with yours. Then run **once**:

```sh
opendox-server setup-db --database-url "postgres://user:pass@db.example.com:5432/myapp"
# or
docker run --rm -e DATABASE_URL="mysql://user:pass@db.example.com:3306/myapp" opendox-server setup-db
# or, from this repository
npm run setup-db -- --database-url "mysql://user:pass@localhost:3306/myapp"
```

It is safe to run again: tables that exist are left alone. Run it after each server upgrade
too. If a new version needs a schema change, the server refuses to start until you do, and
says so.

If you'd rather run the SQL yourself, through your own migrations or a DBA,
print it:

```sh
opendox-server schema postgres    # or: schema mysql
```

The same scripts are in `crates/opendox-server/sql/` and in each release archive.

**Why there is no automatic install script:** `npm install` and `cargo build` often run where
there is no database at all, such as CI or a Docker build. Creating tables is a deliberate
step against a real database, so it is a command. In Docker Compose it runs as a one-shot
service before the server starts: see `deploy/compose.postgres.yml` and
`deploy/compose.mysql.yml`.

### Database URLs

| Database | URL |
|---|---|
| PostgreSQL 12+ | `postgres://user:pass@host:5432/dbname` |
| MySQL 8+ | `mysql://user:pass@host:3306/dbname` |
| MariaDB 10.5+ | `mariadb://user:pass@host:3306/dbname` (same as `mysql://`) |
| SQLite file | `sqlite:/var/lib/opendox/docs.sqlite3` (tables are made on open) |

- **TLS:** add `?sslmode=require` (PostgreSQL) or `?ssl-mode=required` (MySQL). Managed
  databases usually need it.
- **Passwords with `@ : / ?`** must be percent-encoded, for example `p@ss` becomes `p%40ss`.
- **The database user needs** `CREATE` for `setup-db`. To run the server it needs
  `SELECT, INSERT, UPDATE, DELETE` on the `opendox_*` tables.

### What is stored

| Table | Holds |
|---|---|
| `opendox_snapshots` | one row per document: its full state, compacted |
| `opendox_updates` | recent edits not yet folded into the snapshot |
| `opendox_meta` | the schema version |

Document state is a binary CRDT blob (Loro). It is not readable as text in SQL. To read a
document from your backend, use the export endpoint below. Never write to these tables
yourself.

## 3. Run it

```sh
OPENDOX_SECRET="$(openssl rand -hex 32)" \
DATABASE_URL="postgres://user:pass@db:5432/myapp" \
OPENDOX_HOST=0.0.0.0 \
opendox-server
```

Every option can be a flag or an environment variable. Flags win.

| Flag | Environment | Default | |
|---|---|---|---|
| `--host` | `OPENDOX_HOST` | `127.0.0.1` (`0.0.0.0` in Docker) | interface to listen on |
| `--port` | `OPENDOX_PORT`, `PORT` | `5175` | |
| `--database-url` | `OPENDOX_DATABASE_URL`, `DATABASE_URL` | SQLite in the temp folder | see above |
| `--db PATH` | | | short for `--database-url sqlite:PATH` |
| `--memory` | | | keep nothing (testing) |
| `--secret` | `OPENDOX_SECRET` | none | require signed tokens; 32+ random characters |
| `--insecure` | | | allow no secret on a public interface (never in production) |
| `--fonts DIR` | `OPENDOX_FONTS` | none (`/fonts` in Docker) | fonts for PDF exports |
| `--font-family` | `OPENDOX_FONT_FAMILY` | `Noto Sans, Noto Sans Arabic, Noto Emoji` | default export font |
| `--font-size` | `OPENDOX_FONT_SIZE` | `11` | default export size, in points |

Without a secret, anyone who can reach the server may edit every document. The server
therefore only listens on localhost unless you also pass `--insecure`.

**Behind a reverse proxy** (nginx, Caddy, a load balancer), terminate TLS there and forward
WebSocket upgrades. Browsers on an `https://` page must connect with `wss://`. With nginx:

```nginx
location /opendox/ {
    proxy_pass http://127.0.0.1:5175/;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_read_timeout 1h;
}
```

**Run one instance per database.** Each document's live session lives in one server
process. Two servers writing the same document would not see each other's edits live. For
more capacity, route by document id to a fixed instance.

`GET /health` answers `ok`, for load balancers and container health checks.

## 4. Give users tokens

The sync server keeps no user list. Your application decides who may open a document, then
hands the browser a token signed with the shared secret:

```
{documentId}.{view|edit}.{expiresUnixSeconds}.{hexHmacSha256OfEverythingBefore}
```

- `documentId` may use letters, digits, `-` and `_` (1–128 characters), or `*` for every
  document.
- `view` lets the user read and see others' carets. Their edits are ignored.

**PHP** (plain or Laravel):

```php
function opendox_token(string $docId, string $access, int $ttlSeconds, string $secret): string
{
    $payload = $docId . '.' . $access . '.' . (time() + $ttlSeconds);
    return $payload . '.' . hash_hmac('sha256', $payload, $secret);
}

// In the controller that renders the editor page, after your own permission check:
$token = opendox_token($document->id, $user->can('edit', $document) ? 'edit' : 'view',
                       12 * 3600, env('OPENDOX_SECRET'));
```

**Node.js:**

```js
import { createHmac } from "node:crypto";
const opendoxToken = (doc, access, ttl, secret) => {
  const payload = `${doc}.${access}.${Math.floor(Date.now() / 1000) + ttl}`;
  return `${payload}.${createHmac("sha256", secret).update(payload).digest("hex")}`;
};
```

**Python:** `payload + "." + hmac.new(secret.encode(), payload.encode(), "sha256").hexdigest()`.

To check a token by hand: `opendox-server issue DOC edit 3600 --secret S` prints one.

Then in the page:

```ts
const collab = new Collaboration(editor, view, `wss://docs.example.com/opendox/doc/${docId}`, {
  name: user.name, color: user.color, token,
});
collab.connect();
```

The token is checked when a connection opens, including each reconnect. So give it a
lifetime longer than a working session, such as a working day. When it expires, the page
must fetch a new token and create a new `Collaboration`.

## 5. Read documents from your backend

```
GET /doc/{id}/export?format=pdf|docx|txt[&title=Quarterly%20report]
Authorization: Bearer <token>          (or ?token=<token>)
```

Any `view` or `edit` token for the document works. A `*` token issued only to your backend is
the usual choice. Answers:

| Status | Meaning |
|---|---|
| 200 | the file, as an attachment |
| 400 | unknown format, or a document id with characters outside `A-Z a-z 0-9 - _` |
| 403 | missing, wrong or expired token |
| 404 | the document has never been written |
| 501 | PDF asked for but the server has no fonts (`--fonts`) |

`txt` gives the plain text, which is useful for search indexing. `.docx` needs no fonts.
**PDFs are laid out on the server with the fonts in `--fonts`**. For a PDF that matches the
editor, give the server the same font files the editor page loads. The Docker image and the
release archives include the bundled Noto fonts. Chinese, Japanese and Korean fonts are
not included because of their size: add them to the fonts folder (`npm run fetch-fonts` gets
them) if your documents use those scripts. Fonts your app's font library adds to the editor
(`extraFonts`, the toolbar's Add font) belong in that folder too, or exports draw text in
them with a stand-in font; the server reads the folder when it starts.

```php
$pdf = file_get_contents("https://docs.example.com/opendox/doc/{$id}/export?format=pdf", false,
    stream_context_create(['http' => ['header' => "Authorization: Bearer {$backendToken}"]]));
```

## When the database is down

People keep editing and still see each other's changes. The server holds what it couldn't save
in memory, tries again every few seconds, and logs `not saved yet, will try again` until it
works, then `every document is saved again`. **Don't restart the server while it logs that**:
the unsaved edits would then exist only in the browsers that made them (they are sent again if
those people come back).

MySQL and MariaDB refuse a write larger than `max_allowed_packet`. MariaDB's default is 16 MB
and a document with several photos can pass that: set it to `64M` or more.

## Backups and deleting documents

Back up the `opendox_*` tables with the rest of your database. With SQLite, the newest edits
are in the `-wal` file beside the database: stop the server before copying, or use
`sqlite3 docs.sqlite3 ".backup copy.sqlite3"`, which is safe while it runs. To delete a document, stop
serving it and delete its rows from `opendox_snapshots` and `opendox_updates` while no one
has it open. An open session would write it back.
