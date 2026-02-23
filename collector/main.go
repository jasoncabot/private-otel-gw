package main

import (
	"compress/gzip"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
)

func main() {
	port := os.Getenv("PORT")
	if port == "" {
		port = "4318"
	}

	http.HandleFunc("/v1/traces", handleOTLP("traces"))
	http.HandleFunc("/v1/logs", handleOTLP("logs"))
	http.HandleFunc("/", handleHealth)

	addr := ":" + port
	log.Printf("OTLP receiver listening on %s", addr)
	log.Printf("  POST /v1/traces")
	log.Printf("  POST /v1/logs")

	if err := http.ListenAndServe(addr, nil); err != nil {
		log.Fatalf("server error: %v", err)
	}
}

func handleHealth(w http.ResponseWriter, r *http.Request) {
	if r.URL.Path != "/" {
		http.NotFound(w, r)
		return
	}
	w.WriteHeader(http.StatusOK)
	fmt.Fprintln(w, "ok")
}

const maxBodySize = 4 * 1024 * 1024 // 4MB

func handleOTLP(signal string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}

		r.Body = http.MaxBytesReader(w, r.Body, maxBodySize)
		var reader io.Reader = r.Body
		if r.Header.Get("Content-Encoding") == "gzip" {
			gz, err := gzip.NewReader(r.Body)
			if err != nil {
				log.Printf("[%s] gzip error: %v", signal, err)
				http.Error(w, "bad gzip", http.StatusBadRequest)
				return
			}
			defer gz.Close()
			reader = gz
		}

		body, err := io.ReadAll(reader)
		if err != nil {
			log.Printf("[%s] read error: %v", signal, err)
			http.Error(w, "read error", http.StatusBadRequest)
			return
		}

		log.Printf("[%s] received %d bytes from %s:\n%s",
			signal, len(body), r.RemoteAddr, body)

		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusOK)
		w.Write([]byte("{}"))
	}
}
