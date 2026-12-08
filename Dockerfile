ARG GO_IMAGE=golang:1.23-alpine
FROM ${GO_IMAGE} AS build

WORKDIR /src
COPY go.mod ./
COPY *.go ./
COPY web/ ./web/

ARG VERSION=1.0.1
ARG COMMIT=unknown
ARG TARGETOS=linux
ARG TARGETARCH=amd64

RUN CGO_ENABLED=0 GOOS=${TARGETOS} GOARCH=${TARGETARCH} \
    go build -trimpath \
    -ldflags="-s -w -X main.version=${VERSION} -X main.commit=${COMMIT}" \
    -o /out/netspeed .

FROM scratch

COPY --from=build /out/netspeed /netspeed

ENV PORT=8080
EXPOSE 8080

HEALTHCHECK --interval=10s --timeout=3s --start-period=5s --retries=3 \
    CMD ["/netspeed", "-health"]

USER 65532:65532
ENTRYPOINT ["/netspeed"]
