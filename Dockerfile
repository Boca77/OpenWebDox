# The opendox sync server: real-time collaboration, document storage and exports.
#
#   docker build -t opendox-server .
#   docker run --rm -e DATABASE_URL=postgres://… opendox-server setup-db     # create tables once
#   docker run -p 5175:5175 -e DATABASE_URL=postgres://… -e OPENDOX_SECRET=… opendox-server
#
# See docs/self-hosting.md for every setting.

FROM rust:1-bookworm AS build
WORKDIR /src
COPY Cargo.toml Cargo.lock ./
COPY crates ./crates
RUN cargo build --release --locked -p opendox-server \
 && cp target/release/opendox-server /opendox-server

FROM debian:bookworm-slim
RUN useradd --system --uid 10001 --home-dir /data --create-home opendox
COPY --from=build /opendox-server /usr/local/bin/opendox-server
# The fonts PDF exports lay out with: the same ones the editor page uses. CJK fonts are
# not included (about 50 MB); mount them into /fonts if documents use Chinese, Japanese or Korean.
COPY fonts/noto/*.ttf fonts/noto/OFL.txt /fonts/
ENV OPENDOX_HOST=0.0.0.0 \
    OPENDOX_PORT=5175 \
    OPENDOX_FONTS=/fonts
USER opendox
WORKDIR /data
EXPOSE 5175
# bash's /dev/tcp, so the image needs no curl.
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD ["bash", "-c", "exec 3<>/dev/tcp/127.0.0.1/${OPENDOX_PORT:-5175} && printf 'GET /health HTTP/1.0\\r\\n\\r\\n' >&3 && grep -q ok <&3"]
ENTRYPOINT ["opendox-server"]
CMD ["serve"]
