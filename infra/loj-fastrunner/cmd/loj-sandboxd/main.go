package main

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"strings"
	"syscall"
	"time"

	"github.com/ohxorud-dev/puri/infra/loj-fastrunner/internal/config"
	"github.com/ohxorud-dev/puri/infra/loj-fastrunner/internal/host"
	"github.com/ohxorud-dev/puri/infra/loj-fastrunner/internal/runner"
)

const version = "loj-sandboxd-v0"

type execResponse struct {
	Result runner.ExecResult `json:"result"`
	Error  string            `json:"error,omitempty"`
}

type server struct {
	cfg  config.Config
	exec runner.Executor
}

func main() {
	cfg, err := config.Load()
	if err != nil {
		log.Fatalf("configuration error: %v", err)
	}
	if cfg.SandboxdSocket == "" {
		cfg.SandboxdSocket = filepath.Join(cfg.WorkDir, "sandboxd.sock")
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
	case "health":
		runHealth(cfg)
	case "version":
		fmt.Println(version)
	default:
		log.Fatalf("unknown command %q", command)
	}
}

func serve(cfg config.Config) {
	directCfg := cfg
	directCfg.SandboxdSocket = ""
	report := host.RunPreflight(directCfg)
	if encoded, err := json.Marshal(report); err == nil {
		log.Printf("loj-sandboxd preflight ready=%t report=%s", report.Ready, encoded)
	}
	if !report.Ready {
		log.Fatalf("loj-sandboxd preflight failed")
	}

	listener, err := listenUnixSocket(cfg)
	if err != nil {
		log.Fatalf("listen %s: %v", cfg.SandboxdSocket, err)
	}
	defer listener.Close()
	defer os.Remove(cfg.SandboxdSocket)

	srv := &http.Server{
		Handler:           newServer(directCfg),
		ReadHeaderTimeout: 5 * time.Second,
	}
	go stopOnSignal(srv, cfg.SandboxdSocket)

	log.Printf("loj-sandboxd listening on unix://%s", cfg.SandboxdSocket)
	if err := srv.Serve(listener); err != nil && err != http.ErrServerClosed {
		log.Fatalf("sandboxd stopped: %v", err)
	}
}

func runPreflight(cfg config.Config) {
	cfg.SandboxdSocket = ""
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

func runHealth(cfg config.Config) {
	response, err := sandboxdHealth(cfg.SandboxdSocket)
	if err != nil {
		log.Fatalf("sandboxd health failed: %v", err)
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		log.Fatalf("sandboxd health returned HTTP %d", response.StatusCode)
	}
}

func sandboxdHealth(socket string) (*http.Response, error) {
	dialer := &net.Dialer{Timeout: 500 * time.Millisecond}
	client := &http.Client{
		Timeout: 750 * time.Millisecond,
		Transport: &http.Transport{
			DialContext: func(ctx context.Context, _, _ string) (net.Conn, error) {
				return dialer.DialContext(ctx, "unix", socket)
			},
			DisableCompression: true,
		},
	}
	return client.Get("http://sandboxd/healthz")
}

func listenUnixSocket(cfg config.Config) (net.Listener, error) {
	if err := os.MkdirAll(filepath.Dir(cfg.SandboxdSocket), 0o700); err != nil {
		return nil, err
	}
	if err := os.Remove(cfg.SandboxdSocket); err != nil && !os.IsNotExist(err) {
		return nil, err
	}

	listener, err := net.Listen("unix", cfg.SandboxdSocket)
	if err != nil {
		return nil, err
	}
	if err := os.Chown(cfg.SandboxdSocket, int(cfg.RunUID), int(cfg.RunGID)); err != nil {
		_ = listener.Close()
		return nil, err
	}
	if err := os.Chmod(cfg.SandboxdSocket, 0o660); err != nil {
		_ = listener.Close()
		return nil, err
	}
	return listener, nil
}

func newServer(cfg config.Config) http.Handler {
	mux := http.NewServeMux()
	srv := server{
		cfg:  cfg,
		exec: runner.NewDirectExecutor(cfg),
	}
	mux.HandleFunc("GET /healthz", srv.handleHealth)
	mux.HandleFunc("POST /v1/exec", srv.handleExec)
	return mux
}

func (srv server) handleHealth(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{
		"ok":      true,
		"version": version,
	})
}

func (srv server) handleExec(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
	defer r.Body.Close()

	var spec runner.ExecSpec
	decoder := json.NewDecoder(r.Body)
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&spec); err != nil {
		writeJSON(w, http.StatusBadRequest, execResponse{Error: err.Error()})
		return
	}
	if err := validateExecSpec(srv.cfg, spec); err != nil {
		writeJSON(w, http.StatusUnprocessableEntity, execResponse{Error: err.Error()})
		return
	}

	result, err := srv.exec.Run(r.Context(), spec)
	if err != nil {
		log.Printf(
			"loj-sandboxd exec_error name=%s dir=%s work_dir=%s command=%q error=%v",
			spec.Name,
			spec.Dir,
			srv.cfg.WorkDir,
			spec.Command,
			err,
		)
		writeJSON(w, http.StatusOK, execResponse{Result: result, Error: err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, execResponse{Result: result})
}

func validateExecSpec(cfg config.Config, spec runner.ExecSpec) error {
	if strings.TrimSpace(spec.Name) == "" {
		return fmt.Errorf("name is required")
	}
	if len(spec.Command) == 0 {
		return fmt.Errorf("command is required")
	}
	if err := validatePathUnder("dir", spec.Dir, cfg.WorkDir); err != nil {
		return err
	}
	if spec.StdinPath != "" {
		if err := validatePathUnder("stdinPath", spec.StdinPath, cfg.WorkDir); err != nil {
			return err
		}
	}
	if spec.UID < cfg.RunUID || spec.UID >= cfg.RunUID+uint32(cfg.MaxParallelJobs) {
		return fmt.Errorf("uid %d is outside delegated range", spec.UID)
	}
	if spec.GID < cfg.RunGID || spec.GID >= cfg.RunGID+uint32(cfg.MaxParallelJobs) {
		return fmt.Errorf("gid %d is outside delegated range", spec.GID)
	}
	if spec.WallTimeLimit <= 0 {
		return fmt.Errorf("wall time limit must be positive")
	}
	if spec.CPUTimeLimitMs <= 0 {
		return fmt.Errorf("cpu time limit must be positive")
	}
	if spec.MemoryLimitKb <= 0 {
		return fmt.Errorf("memory limit must be positive")
	}
	if spec.OutputLimitKb <= 0 {
		return fmt.Errorf("output limit must be positive")
	}
	if spec.ProcessLimit <= 0 {
		return fmt.Errorf("process limit must be positive")
	}
	if !spec.SeccompEnabled {
		return fmt.Errorf("seccomp must be enabled")
	}
	switch spec.SeccompPolicy {
	case "compile", "runtime":
		return nil
	default:
		return fmt.Errorf("unsupported seccomp policy %q", spec.SeccompPolicy)
	}
}

func validatePathUnder(name string, value string, root string) error {
	if strings.TrimSpace(value) == "" {
		return fmt.Errorf("%s is required", name)
	}
	cleanRoot, err := filepath.Abs(filepath.Clean(root))
	if err != nil {
		return fmt.Errorf("resolve work root: %w", err)
	}
	cleanValue, err := filepath.Abs(filepath.Clean(value))
	if err != nil {
		return fmt.Errorf("resolve %s: %w", name, err)
	}
	relative, err := filepath.Rel(cleanRoot, cleanValue)
	if err != nil {
		return fmt.Errorf("resolve %s relative to work root: %w", name, err)
	}
	if relative == "." || (!strings.HasPrefix(relative, ".."+string(filepath.Separator)) && relative != ".." && !filepath.IsAbs(relative)) {
		return nil
	}
	return fmt.Errorf("%s must be under %s", name, cleanRoot)
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func stopOnSignal(srv *http.Server, socket string) {
	signals := make(chan os.Signal, 1)
	signal.Notify(signals, syscall.SIGINT, syscall.SIGTERM)
	<-signals
	_ = os.Remove(socket)
	_ = srv.Close()
}
