package httpapi

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"

	"github.com/ohxorud-dev/puri/infra/loj-fastrunner/internal/config"
	"github.com/ohxorud-dev/puri/infra/loj-fastrunner/internal/host"
	"github.com/ohxorud-dev/puri/infra/loj-fastrunner/internal/runner"
)

type Server struct {
	cfg     config.Config
	version string
	jobs    *JobManager
	engine  *runner.Engine
	mux     *http.ServeMux
}

func NewServer(cfg config.Config, version string) *Server {
	if err := runner.ResetWorkDirs(cfg); err != nil {
		panic(err)
	}

	server := &Server{
		cfg:     cfg,
		version: version,
		jobs:    NewJobManager(cfg, version),
		engine:  runner.NewEngine(cfg, version),
		mux:     http.NewServeMux(),
	}

	server.mux.HandleFunc("GET /healthz", server.handleHealth)
	server.mux.HandleFunc("GET /readyz", server.handleReady)
	server.mux.HandleFunc("GET /v1/capacity", server.handleCapacity)
	server.mux.HandleFunc("GET /v1/checkers/toolchains/", server.handleCheckerToolchain)
	server.mux.HandleFunc("POST /v1/checkers:build", server.handleBuildChecker)
	server.mux.HandleFunc("POST /v1/jobs", server.handleSubmitJob)
	server.mux.HandleFunc("GET /v1/jobs/", server.handleGetJob)
	server.mux.HandleFunc("DELETE /v1/jobs/", server.handleCancelJob)
	server.mux.HandleFunc("POST /v1/jobs/", server.handleCancelJob)
	server.mux.HandleFunc("POST /v1/jobs:run", server.handleRunJob)
	runner.StartCacheCleanupLoop(context.Background(), cfg)

	return server
}

func (server *Server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	server.mux.ServeHTTP(w, r)
}

func (server *Server) handleHealth(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{
		"ok":      true,
		"version": server.version,
	})
}

func (server *Server) handleReady(w http.ResponseWriter, r *http.Request) {
	report := host.RunPreflight(server.cfg)
	if err := server.jobs.Ready(r.Context()); err != nil {
		report.Add("job_store", host.CheckFailed, err.Error())
	} else if strings.TrimSpace(server.cfg.RedisURL) != "" {
		report.Add("job_store", host.CheckOK, "redis")
	} else {
		report.Add("job_store", host.CheckWarning, "memory")
	}
	status := http.StatusOK
	if !report.Ready {
		status = http.StatusServiceUnavailable
	}
	writeJSON(w, status, report)
}

func (server *Server) handleCapacity(w http.ResponseWriter, r *http.Request) {
	if !server.requireAuthorized(w, r) {
		return
	}
	stats := server.jobs.Stats()
	writeJSON(w, http.StatusOK, map[string]any{
		"version":            server.version,
		"maxParallelJobs":    server.cfg.MaxParallelJobs,
		"maxQueueSize":       server.cfg.MaxQueueSize,
		"supportedLanguages": runner.SupportedLanguageKeys(),
		"checkerPolicies":    []string{runner.DefaultCheckerPolicy, runner.NumericCheckerPolicy, runner.SpecialCheckerPolicy},
		"executionEnabled":   server.cfg.ExecutionEnabled,
		"jobs":               stats,
		"config":             server.cfg,
	})
}

func (server *Server) handleCheckerToolchain(w http.ResponseWriter, r *http.Request) {
	if !server.requireAuthorized(w, r) {
		return
	}

	languageKey := strings.TrimPrefix(r.URL.Path, "/v1/checkers/toolchains/")
	if strings.TrimSpace(languageKey) == "" {
		writeJSON(w, http.StatusNotFound, map[string]any{"error": "checker_language_not_found"})
		return
	}

	toolchain, err := server.engine.CheckerToolchain(languageKey)
	if err != nil {
		writeJSON(w, http.StatusNotFound, map[string]any{
			"error":  "checker_language_not_found",
			"detail": err.Error(),
		})
		return
	}
	writeJSON(w, http.StatusOK, toolchain)
}

func (server *Server) handleBuildChecker(w http.ResponseWriter, r *http.Request) {
	if !server.requireAuthorized(w, r) {
		return
	}
	if !server.requireReadyForSandbox(w) {
		return
	}

	request, ok := server.decodeCheckerBuildRequest(w, r)
	if !ok {
		return
	}

	response, err := server.engine.BuildCheckerArtifact(r.Context(), request)
	if err != nil {
		writeJSON(w, http.StatusUnprocessableEntity, map[string]any{
			"error":  "checker_build_failed",
			"detail": err.Error(),
		})
		return
	}
	writeJSON(w, http.StatusOK, response)
}

func (server *Server) handleSubmitJob(w http.ResponseWriter, r *http.Request) {
	if !server.requireAuthorized(w, r) {
		return
	}
	request, ok := server.decodeAndValidateJob(w, r)
	if !ok {
		return
	}
	if !server.requireReadyForExecution(w) {
		return
	}

	snapshot, err := server.jobs.Submit(request)
	if err != nil {
		writeJSON(w, http.StatusTooManyRequests, map[string]any{
			"error":  "queue_full",
			"detail": err.Error(),
		})
		return
	}
	writeJSON(w, http.StatusAccepted, snapshot)
}

func (server *Server) handleGetJob(w http.ResponseWriter, r *http.Request) {
	if !server.requireAuthorized(w, r) {
		return
	}
	jobID := strings.TrimPrefix(r.URL.Path, "/v1/jobs/")
	if strings.Contains(jobID, ":") {
		writeJSON(w, http.StatusNotFound, map[string]any{"error": "job_not_found"})
		return
	}
	if strings.TrimSpace(jobID) == "" {
		writeJSON(w, http.StatusNotFound, map[string]any{"error": "job_not_found"})
		return
	}
	snapshot, ok := server.jobs.Get(jobID)
	if !ok {
		writeJSON(w, http.StatusNotFound, map[string]any{"error": "job_not_found"})
		return
	}
	writeJSON(w, http.StatusOK, snapshot)
}

func (server *Server) handleCancelJob(w http.ResponseWriter, r *http.Request) {
	if !server.requireAuthorized(w, r) {
		return
	}
	jobID := strings.TrimPrefix(r.URL.Path, "/v1/jobs/")
	if strings.HasSuffix(jobID, ":cancel") {
		jobID = strings.TrimSuffix(jobID, ":cancel")
	} else if r.Method != http.MethodDelete {
		writeJSON(w, http.StatusNotFound, map[string]any{"error": "job_not_found"})
		return
	}
	if strings.TrimSpace(jobID) == "" {
		writeJSON(w, http.StatusNotFound, map[string]any{"error": "job_not_found"})
		return
	}

	snapshot, ok := server.jobs.Cancel(jobID)
	if !ok {
		writeJSON(w, http.StatusNotFound, map[string]any{"error": "job_not_found"})
		return
	}
	writeJSON(w, http.StatusOK, snapshot)
}

func (server *Server) handleRunJob(w http.ResponseWriter, r *http.Request) {
	if !server.requireAuthorized(w, r) {
		return
	}
	request, ok := server.decodeAndValidateJob(w, r)
	if !ok {
		return
	}
	if !server.requireReadyForExecution(w) {
		return
	}
	response, err := server.jobs.RunSync(r.Context(), request)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{
			"error":  "execution_failed",
			"detail": err.Error(),
		})
		return
	}
	writeJSON(w, http.StatusOK, response)
}

func (server *Server) decodeAndValidateJob(w http.ResponseWriter, r *http.Request) (runner.JobRequest, bool) {
	r.Body = http.MaxBytesReader(w, r.Body, 4<<20)
	defer r.Body.Close()

	var request runner.JobRequest
	decoder := json.NewDecoder(r.Body)
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&request); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{
			"error":  "invalid_json",
			"detail": err.Error(),
		})
		return runner.JobRequest{}, false
	}

	if validationErrors := request.Validate(); len(validationErrors) > 0 {
		writeJSON(w, http.StatusUnprocessableEntity, map[string]any{
			"error":  "invalid_job_request",
			"detail": validationErrors,
		})
		return runner.JobRequest{}, false
	}

	return request, true
}

func (server *Server) decodeCheckerBuildRequest(w http.ResponseWriter, r *http.Request) (runner.CheckerBuildRequest, bool) {
	r.Body = http.MaxBytesReader(w, r.Body, 2<<20)
	defer r.Body.Close()

	var request runner.CheckerBuildRequest
	decoder := json.NewDecoder(r.Body)
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&request); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{
			"error":  "invalid_json",
			"detail": err.Error(),
		})
		return runner.CheckerBuildRequest{}, false
	}

	if _, ok := runner.LanguageProfiles[request.LanguageKey]; !ok {
		writeJSON(w, http.StatusUnprocessableEntity, map[string]any{
			"error":  "invalid_checker_build_request",
			"detail": []string{`unsupported languageKey`},
		})
		return runner.CheckerBuildRequest{}, false
	}
	if strings.TrimSpace(request.Source.DownloadURL) == "" && strings.TrimSpace(request.Source.ContentBase64) == "" {
		writeJSON(w, http.StatusUnprocessableEntity, map[string]any{
			"error":  "invalid_checker_build_request",
			"detail": []string{"source.downloadUrl or source.contentBase64 is required"},
		})
		return runner.CheckerBuildRequest{}, false
	}
	if strings.TrimSpace(request.Source.Sha256) == "" {
		writeJSON(w, http.StatusUnprocessableEntity, map[string]any{
			"error":  "invalid_checker_build_request",
			"detail": []string{"source.sha256 is required"},
		})
		return runner.CheckerBuildRequest{}, false
	}
	return request, true
}

func (server *Server) requireReadyForExecution(w http.ResponseWriter) bool {
	report := host.RunPreflight(server.cfg)
	if !report.Ready {
		writeJSON(w, http.StatusServiceUnavailable, map[string]any{
			"error":     "runner_not_ready",
			"preflight": report,
		})
		return false
	}

	if !server.cfg.ExecutionEnabled {
		writeJSON(w, http.StatusServiceUnavailable, map[string]any{
			"error":   "execution_disabled",
			"message": "FAST_RUNNER_EXECUTION_ENABLED is false; production routing must remain disabled until the runner acceptance criteria are satisfied",
		})
		return false
	}

	return true
}

func (server *Server) requireReadyForSandbox(w http.ResponseWriter) bool {
	report := host.RunPreflight(server.cfg)
	if !report.Ready {
		writeJSON(w, http.StatusServiceUnavailable, map[string]any{
			"error":     "runner_not_ready",
			"preflight": report,
		})
		return false
	}
	return true
}

func (server *Server) requireAuthorized(w http.ResponseWriter, r *http.Request) bool {
	if server.cfg.AuthToken == "" {
		return true
	}
	token := r.Header.Get("X-Fast-Runner-Token")
	if token == "" {
		token = strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")
	}
	if token != server.cfg.AuthToken {
		writeJSON(w, http.StatusUnauthorized, map[string]any{
			"error": "unauthorized",
		})
		return false
	}
	return true
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}
