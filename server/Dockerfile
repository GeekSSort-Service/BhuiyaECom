# The server (geekcommerce) as a container image. Build: `pnpm app:up` / `pnpm infra:up` (image tag bhuiyaecom-api:local)
#
# There is no official rust:1.100.1 image (only 1.100.0), so the toolchain named in rust-toolchain.toml is installed
# with rustup on the same Debian release the program then runs on.

# ---- build ----
FROM debian:trixie-slim AS build
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl build-essential cmake pkg-config \
 && rm -rf /var/lib/apt/lists/*
ENV RUSTUP_HOME=/usr/local/rustup CARGO_HOME=/usr/local/cargo PATH=/usr/local/cargo/bin:$PATH
WORKDIR /app
COPY rust-toolchain.toml ./
RUN curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs \
      | sh -s -- -y --profile minimal --default-toolchain none \
 && rustup toolchain install 1.100.1 --profile minimal \
 && rustc --version

# Dependencies first: this layer is rebuilt only when Cargo.toml or Cargo.lock change, not on every code change.
COPY Cargo.toml Cargo.lock build.rs ./
RUN mkdir -p src migrations \
 && echo 'fn main() {}' > src/main.rs \
 && touch src/lib.rs \
 && cargo build --release --locked \
 && rm -rf src

# The real code. The migrations are built into the program (sqlx::migrate!).
COPY src ./src
COPY migrations ./migrations
# the storefront description is built into the program, for the /docs page
COPY openapi/store-phase1.yaml ./openapi/store-phase1.yaml
RUN touch src/main.rs src/lib.rs build.rs \
 && cargo build --release --locked \
 && cp target/release/geekcommerce /usr/local/bin/geekcommerce

# ---- run ----
FROM debian:trixie-slim
# ca-certificates: the couriers, SMS, e-mail and Meta are called over HTTPS
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates \
 && rm -rf /var/lib/apt/lists/* \
 && useradd --system --uid 10001 --home-dir /data --shell /usr/sbin/nologin shop \
 && mkdir -p /data/uploads \
 && chown -R shop:shop /data
COPY --from=build /usr/local/bin/geekcommerce /usr/local/bin/geekcommerce

# Inside a container the server must listen on every address, not only 127.0.0.1, or nothing outside can reach it.
ENV BIND_ADDR=0.0.0.0:9000 \
    UPLOAD_DIR=/data/uploads
USER shop
WORKDIR /data
VOLUME /data/uploads
EXPOSE 9000

# /health answers without the database. No curl in the image: bash's own /dev/tcp asks it.
HEALTHCHECK --interval=10s --timeout=3s --start-period=10s --retries=3 \
  CMD ["bash", "-c", "exec 3<>/dev/tcp/127.0.0.1/9000 && printf 'GET /health HTTP/1.0\\r\\nHost: localhost\\r\\n\\r\\n' >&3 && head -n 1 <&3 | grep -q ' 200 '"]

# No command: serve. Or: migrate · staff-add <email> <owner|cashier> <name> · staff-password <email>
ENTRYPOINT ["geekcommerce"]
