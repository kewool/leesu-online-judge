package runner

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"github.com/ohxorud-dev/puri/infra/loj-fastrunner/internal/config"
)

type Engine struct {
	cfg     config.Config
	version string
	assets  assetStore
	exec    executor
}

type EventType string

const (
	EventCompileStarted EventType = "compile_started"
	EventCaseStarted    EventType = "case_started"
	EventCaseFinished   EventType = "case_finished"
)

type Event struct {
	Type      EventType
	CaseIndex int
	Result    *CaseResult
}

type EventHandler func(Event)

func NewEngine(cfg config.Config, version string) *Engine {
	return &Engine{
		cfg:     cfg,
		version: version,
		assets:  newAssetStore(cfg.CacheDir),
		exec:    newExecutor(cfg),
	}
}

func (engine *Engine) Execute(ctx context.Context, request JobRequest) (JobResponse, error) {
	return engine.ExecuteWithEvents(ctx, request, nil)
}

func (engine *Engine) ExecuteWithEvents(ctx context.Context, request JobRequest, onEvent EventHandler) (JobResponse, error) {
	profile := LanguageProfiles[request.LanguageKey]
	jobID := safePathComponent(request.SubmissionID)
	if jobID == "" {
		jobID = fmt.Sprintf("job-%d", time.Now().UnixNano())
	}

	buildDir := filepath.Join(engine.cfg.WorkDir, "build", jobID)
	if err := recreateDir(buildDir, engine.cfg.RunUID, engine.cfg.RunGID); err != nil {
		return systemError(engine.version, err), nil
	}
	defer os.RemoveAll(buildDir)

	sourcePath := filepath.Join(buildDir, profile.SourceFilename)
	sourceRef := assetRef{
		Key:           request.Source.StorageKey,
		DownloadURL:   request.Source.DownloadURL,
		ContentBase64: request.Source.ContentBase64,
		Sha256:        request.Source.Sha256,
	}
	if err := engine.assets.fetchSource(ctx, sourceRef, sourcePath); err != nil {
		return systemError(engine.version, fmt.Errorf("fetch source: %w", err)), nil
	}
	_ = os.Chown(sourcePath, int(engine.cfg.RunUID), int(engine.cfg.RunGID))

	emit(onEvent, Event{Type: EventCompileStarted})
	compileResult, err := engine.exec.Run(ctx, ExecSpec{
		Name:           jobID + "-compile",
		Dir:            buildDir,
		Command:        profile.CompileCommand,
		WallTimeLimit:  time.Duration(profile.CompileTimeoutS) * time.Second,
		CPUTimeLimitMs: int64(profile.CompileTimeoutS * 1000),
		MemoryLimitKb:  profile.CompileMemoryLimitKb,
		OutputLimitKb:  profile.CompileOutputLimitKb,
		ProcessLimit:   profile.CompileProcessLimit,
	})
	if err != nil {
		return systemError(engine.version, fmt.Errorf("compile execution: %w", err)), nil
	}
	if compileResult.CPUTimeExceeded || compileResult.WallTimeExceeded {
		return compilationError(engine.version, "Compilation timed out.", compileResult.Stderr), nil
	}
	if compileResult.MemoryExceeded {
		return compilationError(engine.version, "Compilation exceeded memory limit.", compileResult.Stderr), nil
	}
	if compileResult.OutputExceeded {
		return compilationError(engine.version, "Compilation output exceeded limit.", compileResult.Stderr), nil
	}
	if compileResult.ExitCode == nil || *compileResult.ExitCode != 0 {
		return compilationError(engine.version, "Compilation failed.", compileResult.Stderr), nil
	}

	executablePath := filepath.Join(buildDir, profile.ExecutableFilename)
	if _, err := os.Stat(executablePath); err != nil {
		return systemError(engine.version, fmt.Errorf("compiled executable missing: %w", err)), nil
	}

	cases := append([]CaseSpec(nil), request.Cases...)
	sort.Slice(cases, func(i int, j int) bool {
		return cases[i].Index < cases[j].Index
	})

	response := JobResponse{
		RunnerVersion: engine.version,
		Verdict:       "ACCEPTED",
		Cases:         make([]CaseResult, 0, len(cases)),
	}

	for _, testcase := range cases {
		emit(onEvent, Event{Type: EventCaseStarted, CaseIndex: testcase.Index})
		caseResult := engine.executeCase(ctx, jobID, profile, executablePath, testcase, request.Limits)
		emit(onEvent, Event{Type: EventCaseFinished, CaseIndex: testcase.Index, Result: &caseResult})
		response.Cases = append(response.Cases, caseResult)
		if caseResult.RuntimeMs > response.RuntimeMs {
			response.RuntimeMs = caseResult.RuntimeMs
		}
		if caseResult.MemoryKb > response.MemoryKb {
			response.MemoryKb = caseResult.MemoryKb
		}
		if caseResult.Verdict != "ACCEPTED" {
			response.Verdict = caseResult.Verdict
			break
		}
	}

	return response, nil
}

func emit(handler EventHandler, event Event) {
	if handler != nil {
		handler(event)
	}
}

func (engine *Engine) executeCase(ctx context.Context, jobID string, profile LanguageProfile, executablePath string, testcase CaseSpec, limits Limits) CaseResult {
	inputPath, err := engine.assets.ensureCached(ctx, assetRef{
		Key:           testcase.InputKey,
		DownloadURL:   testcase.InputDownloadURL,
		ContentBase64: testcase.InputContentBase64,
		Sha256:        testcase.InputSha256,
	})
	if err != nil {
		return infrastructureCaseResult(testcase.Index, fmt.Errorf("fetch input: %w", err))
	}

	expectedPath, err := engine.assets.ensureCached(ctx, assetRef{
		Key:           testcase.OutputKey,
		DownloadURL:   testcase.OutputDownloadURL,
		ContentBase64: testcase.OutputContentBase64,
		Sha256:        testcase.OutputSha256,
	})
	if err != nil {
		return infrastructureCaseResult(testcase.Index, fmt.Errorf("fetch output: %w", err))
	}

	expected, err := os.ReadFile(expectedPath)
	if err != nil {
		return infrastructureCaseResult(testcase.Index, fmt.Errorf("read expected output: %w", err))
	}

	runDir := filepath.Join(engine.cfg.WorkDir, "run", jobID, fmt.Sprintf("%06d", testcase.Index))
	if err := recreateDir(runDir, engine.cfg.RunUID, engine.cfg.RunGID); err != nil {
		return infrastructureCaseResult(testcase.Index, err)
	}
	defer os.RemoveAll(runDir)

	runExecutablePath := filepath.Join(runDir, profile.ExecutableFilename)
	if err := copyExecutable(executablePath, runExecutablePath, engine.cfg.RunUID, engine.cfg.RunGID); err != nil {
		return infrastructureCaseResult(testcase.Index, err)
	}

	wallMultiplier := limits.WallTimeMultiplier
	if wallMultiplier < 1 {
		wallMultiplier = 2
	}
	outputLimitKb := limits.OutputLimitKb
	if outputLimitKb <= 0 {
		outputLimitKb = 65536
	}

	execResult, err := engine.exec.Run(ctx, ExecSpec{
		Name:           fmt.Sprintf("%s-case-%06d", jobID, testcase.Index),
		Dir:            runDir,
		Command:        profile.RunCommand,
		StdinPath:      inputPath,
		WallTimeLimit:  time.Duration(testcase.TimeLimitMs*wallMultiplier) * time.Millisecond,
		CPUTimeLimitMs: int64(testcase.TimeLimitMs),
		MemoryLimitKb:  testcase.MemoryLimitKb,
		OutputLimitKb:  outputLimitKb,
		ProcessLimit:   profile.RunProcessLimit,
	})
	if err != nil {
		return infrastructureCaseResult(testcase.Index, err)
	}

	caseResult := CaseResult{
		CaseIndex:  testcase.Index,
		RuntimeMs:  execResult.RuntimeMs,
		WallTimeMs: execResult.WallTimeMs,
		MemoryKb:   execResult.MemoryKb,
		ExitCode:   execResult.ExitCode,
		Signal:     execResult.Signal,
	}

	switch {
	case execResult.CPUTimeExceeded || execResult.WallTimeExceeded:
		caseResult.Verdict = "TIME_LIMIT_EXCEEDED"
		caseResult.CheckerMessage = "Time limit exceeded."
	case execResult.MemoryExceeded:
		caseResult.Verdict = "MEMORY_LIMIT_EXCEEDED"
		caseResult.CheckerMessage = "Memory limit exceeded."
	case execResult.OutputExceeded:
		caseResult.Verdict = "OUTPUT_LIMIT_EXCEEDED"
		caseResult.CheckerMessage = "Output limit exceeded."
	case execResult.ExitCode == nil || *execResult.ExitCode != 0:
		caseResult.Verdict = "RUNTIME_ERROR"
		caseResult.CheckerMessage = "Program exited abnormally."
	case !CompareDefault(execResult.Stdout, string(expected)):
		caseResult.Verdict = "WRONG_ANSWER"
		caseResult.CheckerMessage = "Output differs."
	default:
		caseResult.Verdict = "ACCEPTED"
		caseResult.CheckerMessage = "OK"
	}

	return caseResult
}

func recreateDir(path string, uid uint32, gid uint32) error {
	if err := os.RemoveAll(path); err != nil {
		return err
	}
	if err := os.MkdirAll(path, 0o700); err != nil {
		return err
	}
	return os.Chown(path, int(uid), int(gid))
}

func copyExecutable(sourcePath string, destPath string, uid uint32, gid uint32) error {
	source, err := os.Open(sourcePath)
	if err != nil {
		return err
	}
	defer source.Close()

	dest, err := os.OpenFile(destPath, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o500)
	if err != nil {
		return err
	}
	if _, err := dest.ReadFrom(source); err != nil {
		_ = dest.Close()
		return err
	}
	if err := dest.Close(); err != nil {
		return err
	}
	if err := os.Chown(destPath, int(uid), int(gid)); err != nil {
		return err
	}
	return os.Chmod(destPath, 0o500)
}

func systemError(version string, err error) JobResponse {
	return JobResponse{
		RunnerVersion: version,
		Verdict:       "SYSTEM_ERROR",
		Message:       err.Error(),
	}
}

func compilationError(version string, message string, compileOutput string) JobResponse {
	return JobResponse{
		RunnerVersion: version,
		Verdict:       "COMPILATION_ERROR",
		Message:       message,
		CompileOutput: truncateString(compileOutput, 65536),
	}
}

func infrastructureCaseResult(caseIndex int, err error) CaseResult {
	return CaseResult{
		CaseIndex:      caseIndex,
		Verdict:        "SYSTEM_ERROR",
		CheckerMessage: err.Error(),
	}
}

func safePathComponent(value string) string {
	var builder strings.Builder
	for _, r := range value {
		if r >= 'a' && r <= 'z' || r >= 'A' && r <= 'Z' || r >= '0' && r <= '9' || r == '-' || r == '_' {
			builder.WriteRune(r)
		}
	}
	return builder.String()
}

func truncateString(value string, maxBytes int) string {
	if len(value) <= maxBytes {
		return value
	}
	return value[:maxBytes]
}
