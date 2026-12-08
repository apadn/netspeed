package main

import (
	"embed"
	"io/fs"
	"mime"
	"net/http"
)

//go:embed all:web
var webAssets embed.FS

func init() {
	_ = mime.AddExtensionType(".webmanifest", "application/manifest+json")
}

func newHandler(cfg config, version, commit string) (http.Handler, error) {
	assets, err := fs.Sub(webAssets, "web")
	if err != nil {
		return nil, err
	}

	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", handleHealth)
	mux.HandleFunc("GET /readyz", handleHealth)
	mux.HandleFunc("GET /api/version", handleVersion(version, commit))
	mux.HandleFunc("GET /api/ping", handlePing)
	mux.HandleFunc("GET /api/download", handleDownload)
	mux.HandleFunc("POST /api/upload", makeHandleUpload(cfg.MaxBodySize))
	mux.Handle("/", http.FileServer(http.FS(assets)))

	return securityHeaders(mux), nil
}

func securityHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("Referrer-Policy", "no-referrer")
		h.Set("X-Frame-Options", "DENY")
		h.Set("Content-Security-Policy", "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; font-src 'self' data:; base-uri 'none'; frame-ancestors 'none'")
		next.ServeHTTP(w, r)
	})
}
