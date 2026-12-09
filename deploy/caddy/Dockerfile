# syntax=docker/dockerfile:1.7

# Multi-arch OCI Image Index digests (linux/amd64 + linux/arm64).
# Builds Caddy 2 with the pinned `github.com/mholt/caddy-ratelimit` module
# required for per-IP rate limiting in `deploy/Caddyfile`.
FROM caddy:2-builder@sha256:debf8261e1329521375b2b780e854f0fd0f34d47d866df1cd31647f21b139257 AS builder

RUN xcaddy build --with github.com/mholt/caddy-ratelimit@v0.1.0

FROM caddy:2-alpine@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0

COPY --from=builder /usr/bin/caddy /usr/bin/caddy
