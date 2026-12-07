package main

import (
	"crypto/rand"
	"errors"
	"io"
	"net/http"
	"strconv"
	"time"
)

func handlePing(w http.ResponseWriter, r *http.Request) {
	clientTS := r.URL.Query().Get("t")
	if clientTS != "" {
		if _, err := strconv.ParseFloat(clientTS, 64); err != nil {
			writeAPIError(w, &apiError{Status: http.StatusBadRequest, Code: "invalid_timestamp", Message: "t must be a numeric timestamp"})
			return
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"client": clientTS,
		"server": time.Now().UnixMilli(),
	})
}

func handleDownload(w http.ResponseWriter, r *http.Request) {
	payload := make([]byte, 256*1024)
	if _, err := rand.Read(payload); err != nil {
		writeAPIError(w, &apiError{Status: http.StatusInternalServerError, Code: "entropy", Message: "failed to seed payload"})
		return
	}

	h := w.Header()
	h.Set("Content-Type", "application/octet-stream")
	h.Set("Cache-Control", "no-store, no-cache, max-age=0")
	h.Set("Pragma", "no-cache")

	const maxBytes = int64(4) << 30
	ctx := r.Context()
	for written := int64(0); written < maxBytes; {
		select {
		case <-ctx.Done():
			return
		default:
		}
		n, err := w.Write(payload)
		written += int64(n)
		if err != nil {
			return
		}
	}
}

func makeHandleUpload(maxBytes int64) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		r.Body = http.MaxBytesReader(w, r.Body, maxBytes)
		received, err := io.Copy(io.Discard, r.Body)
		if err != nil {
			var maxErr *http.MaxBytesError
			if errors.As(err, &maxErr) {
				writeAPIError(w, &apiError{Status: http.StatusRequestEntityTooLarge, Code: "payload_too_large", Message: "upload exceeded limit"})
				return
			}
			writeAPIError(w, &apiError{Status: http.StatusBadRequest, Code: "invalid_body", Message: "failed to read upload body"})
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"received": received})
	}
}
