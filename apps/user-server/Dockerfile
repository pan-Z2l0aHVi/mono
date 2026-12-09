# syntax=docker/dockerfile:1.7

# Multi-arch OCI Image Index digests (linux/amd64 + linux/arm64).
# Keep the Go version aligned with `.mise.toml` ([tools].go).
# Never pass secrets via ARG because Buildx provenance (mode=max) records build-args;
# use `--mount=type=secret` if private module credentials are ever needed.
FROM --platform=$BUILDPLATFORM golang:1.26.4-alpine@sha256:3ad57304ad93bbec8548a0437ad9e06a455660655d9af011d58b993f6f615648 AS builder

ENV GOTOOLCHAIN=local
ARG TARGETOS
ARG TARGETARCH

WORKDIR /src

COPY go.mod go.sum ./
RUN --mount=type=cache,target=/go/pkg/mod \
    go mod download

COPY . .

ARG VERSION=dev
ARG COMMIT=none

RUN --mount=type=cache,target=/go/pkg/mod \
    --mount=type=cache,id=gocache-${TARGETARCH},target=/root/.cache/go-build \
    CGO_ENABLED=0 GOOS=${TARGETOS} GOARCH=${TARGETARCH} \
    go build -trimpath \
    -ldflags="-s -w -X main.version=${VERSION} -X main.commit=${COMMIT}" \
    -o /out/server ./cmd/server

FROM gcr.io/distroless/static-debian12:nonroot@sha256:afa5c872c891853ca7fcf1f12c3edb23f7eeef36189728842dd51042ff57f7ab

COPY --from=builder /out/server /server

EXPOSE 8080 9090

ENTRYPOINT ["/server"]
