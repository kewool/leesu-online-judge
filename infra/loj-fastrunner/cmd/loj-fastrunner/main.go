package main

import (
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"os"

	"github.com/ohxorud-dev/puri/infra/loj-fastrunner/internal/config"
	"github.com/ohxorud-dev/puri/infra/loj-fastrunner/internal/host"
	"github.com/ohxorud-dev/puri/infra/loj-fastrunner/internal/httpapi"
)

const version = "standard-fast-runner-v0"

func main() {
	cfg, err := config.Load()
	if err != nil {
		log.Fatalf("configuration error: %v", err)
	}

	command := "serve"
	if len(os.Args) > 1 {
		command = os.Args[1]
	}

	switch command {
	case "serve":
		serve(cfg)
	case "preflight":
		runPreflight(cfg)
	case "version":
		fmt.Println(version)
	default:
		log.Fatalf("unknown command %q", command)
	}
}

func serve(cfg config.Config) {
	server := httpapi.NewServer(cfg, version)
	report := host.RunPreflight(cfg)
	if encoded, err := json.Marshal(report); err == nil {
		log.Printf("loj-fastrunner preflight ready=%t report=%s", report.Ready, encoded)
	}
	log.Printf("loj-fastrunner listening on %s", cfg.ListenAddr)
	if err := http.ListenAndServe(cfg.ListenAddr, server); err != nil {
		log.Fatalf("http server stopped: %v", err)
	}
}

func runPreflight(cfg config.Config) {
	report := host.RunPreflight(cfg)
	encoder := json.NewEncoder(os.Stdout)
	encoder.SetIndent("", "  ")
	if err := encoder.Encode(report); err != nil {
		log.Fatalf("failed to encode preflight report: %v", err)
	}
	if !report.Ready {
		os.Exit(1)
	}
}
