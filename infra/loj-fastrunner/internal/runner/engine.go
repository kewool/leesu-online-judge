package runner

import (
	"context"
	"errors"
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
	exec    Executor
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

type SandboxIdentity struct {
	Slot int
	UID  uint32
	GID  uint32
}

const (
	specialCheckerCPUTimeLimitMs = 2000
	specialCheckerMemoryLimitKb  = 262144
	specialCheckerOutputLimitKb  = 4096
)

func NewEngine(cfg config.Config, version string) *Engine {
	return &Engine{
		cfg:     cfg,
		version: version,
		assets:  newAssetStore(cfg.CacheDir),
		exec:    newExecutor(cfg),
	}
}

func ResetWorkDirs(cfg config.Config) error {
	if err := ensureSandboxRootDir(cfg.WorkDir); err != nil {
		return err
	}
	for _, name := range []string{"build", "run"} {
		path := filepath.Join(cfg.WorkDir, name)
		if err := recreateSandboxRootDir(path); err != nil {
			return err
		}
	}
	return nil
}

func (engine *Engine) Execute(ctx context.Context, request JobRequest) (JobResponse, error) {
	return engine.ExecuteWithEvents(ctx, request, nil)
}

func (engine *Engine) ExecuteWithEvents(ctx context.Context, request JobRequest, onEvent EventHandler) (JobResponse, error) {
	return engine.ExecuteWithSandbox(ctx, request, engine.SandboxIdentity(0), onEvent)
}

func (engine *Engine) ExecuteWithSandbox(ctx context.Context, request JobRequest, sandbox SandboxIdentity, onEvent EventHandler) (JobResponse, error) {
	profile := LanguageProfiles[request.LanguageKey]
	jobID := safePathComponent(request.SubmissionID)
	if jobID == "" {
		jobID = fmt.Sprintf("job-%d", time.Now().UnixNano())
	}

	buildRoot := filepath.Join(engine.cfg.WorkDir, "build")
	if err := ensureSandboxRootDir(buildRoot); err != nil {
		return systemError(engine.version, err), nil
	}
	buildDir := filepath.Join(buildRoot, jobID)
	if err := recreateDir(buildDir, sandbox.UID, sandbox.GID); err != nil {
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
	_ = os.Chown(sourcePath, int(sandbox.UID), int(sandbox.GID))

	emit(onEvent, Event{Type: EventCompileStarted})
	compileResult, err := engine.exec.Run(ctx, ExecSpec{
		Name:           jobID + "-compile",
		Dir:            buildDir,
		Command:        profile.CompileCommand,
		UID:            sandbox.UID,
		GID:            sandbox.GID,
		WallTimeLimit:  time.Duration(profile.CompileTimeoutS) * time.Second,
		CPUTimeLimitMs: int64(profile.CompileTimeoutS * 1000),
		MemoryLimitKb:  profile.CompileMemoryLimitKb,
		OutputLimitKb:  profile.CompileOutputLimitKb,
		ProcessLimit:   profile.CompileProcessLimit,
		SeccompEnabled: true,
		SeccompPolicy:  "compile",
	})
	if err != nil {
		if errors.Is(err, context.Canceled) {
			return systemError(engine.version, err), err
		}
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

	requiredArtifactPath := filepath.Join(buildDir, profile.ExecutableFilename)
	if _, err := os.Stat(requiredArtifactPath); err != nil {
		return systemError(engine.version, fmt.Errorf("compiled executable missing: %w", err)), nil
	}

	checkerBuildDir := ""
	checkerProfile := LanguageProfile{}
	if request.Checker.Type == "custom" {
		checkerProfile = LanguageProfiles[request.Checker.LanguageKey]
		checkerBuildDir = filepath.Join(buildDir, "checker")
		if err := recreateDir(checkerBuildDir, sandbox.UID, sandbox.GID); err != nil {
			return systemError(engine.version, err), nil
		}

		checkerSourcePath := filepath.Join(checkerBuildDir, checkerProfile.SourceFilename)
		checkerSourceRef := assetRef{
			Key:           request.Checker.Source.StorageKey,
			DownloadURL:   request.Checker.Source.DownloadURL,
			ContentBase64: request.Checker.Source.ContentBase64,
			Sha256:        request.Checker.Source.Sha256,
		}
		if err := engine.assets.fetchSource(ctx, checkerSourceRef, checkerSourcePath); err != nil {
			return systemError(engine.version, fmt.Errorf("fetch checker source: %w", err)), nil
		}
		_ = os.Chown(checkerSourcePath, int(sandbox.UID), int(sandbox.GID))

		checkerCompileResult, err := engine.exec.Run(ctx, ExecSpec{
			Name:           jobID + "-checker-compile",
			Dir:            checkerBuildDir,
			Command:        checkerProfile.CompileCommand,
			UID:            sandbox.UID,
			GID:            sandbox.GID,
			WallTimeLimit:  time.Duration(checkerProfile.CompileTimeoutS) * time.Second,
			CPUTimeLimitMs: int64(checkerProfile.CompileTimeoutS * 1000),
			MemoryLimitKb:  checkerProfile.CompileMemoryLimitKb,
			OutputLimitKb:  checkerProfile.CompileOutputLimitKb,
			ProcessLimit:   checkerProfile.CompileProcessLimit,
			SeccompEnabled: true,
			SeccompPolicy:  "compile",
		})
		if err != nil {
			if errors.Is(err, context.Canceled) {
				return systemError(engine.version, err), err
			}
			return systemError(engine.version, fmt.Errorf("checker compile execution: %w", err)), nil
		}
		if checkerCompileResult.CPUTimeExceeded || checkerCompileResult.WallTimeExceeded {
			return systemError(engine.version, fmt.Errorf("checker compilation timed out")), nil
		}
		if checkerCompileResult.MemoryExceeded {
			return systemError(engine.version, fmt.Errorf("checker compilation exceeded memory limit")), nil
		}
		if checkerCompileResult.OutputExceeded {
			return systemError(engine.version, fmt.Errorf("checker compilation output exceeded limit")), nil
		}
		if checkerCompileResult.ExitCode == nil || *checkerCompileResult.ExitCode != 0 {
			return systemError(engine.version, fmt.Errorf("checker compilation failed: %s", truncateString(checkerCompileResult.Stderr, 4096))), nil
		}

		requiredCheckerArtifactPath := filepath.Join(checkerBuildDir, checkerProfile.ExecutableFilename)
		if _, err := os.Stat(requiredCheckerArtifactPath); err != nil {
			return systemError(engine.version, fmt.Errorf("compiled checker executable missing: %w", err)), nil
		}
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
		caseResult := engine.executeCase(ctx, sandbox, jobID, profile, buildDir, checkerProfile, checkerBuildDir, testcase, request.Checker, request.Limits)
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

func (engine *Engine) SandboxIdentity(slot int) SandboxIdentity {
	if slot < 0 {
		slot = 0
	}
	return SandboxIdentity{
		Slot: slot,
		UID:  engine.cfg.RunUID + uint32(slot),
		GID:  engine.cfg.RunGID + uint32(slot),
	}
}

func emit(handler EventHandler, event Event) {
	if handler != nil {
		handler(event)
	}
}

func (engine *Engine) executeCase(ctx context.Context, sandbox SandboxIdentity, jobID string, profile LanguageProfile, buildDir string, checkerProfile LanguageProfile, checkerBuildDir string, testcase CaseSpec, checker CheckerSpec, limits Limits) CaseResult {
	inputPath, err := engine.assets.ensureCached(ctx, assetRef{
		Key:           testcase.InputKey,
		DownloadURL:   testcase.InputDownloadURL,
		ContentBase64: testcase.InputContentBase64,
		Sha256:        testcase.InputSha256,
	})
	if err != nil {
		return infrastructureCaseResult(testcase.Index, fmt.Errorf("fetch input: %w", err))
	}

	expected := ""
	if hasOutputAsset(testcase) {
		expectedPath, err := engine.assets.ensureCached(ctx, assetRef{
			Key:           testcase.OutputKey,
			DownloadURL:   testcase.OutputDownloadURL,
			ContentBase64: testcase.OutputContentBase64,
			Sha256:        testcase.OutputSha256,
		})
		if err != nil {
			return infrastructureCaseResult(testcase.Index, fmt.Errorf("fetch output: %w", err))
		}

		expectedBytes, err := os.ReadFile(expectedPath)
		if err != nil {
			return infrastructureCaseResult(testcase.Index, fmt.Errorf("read expected output: %w", err))
		}
		expected = string(expectedBytes)
	}

	runRoot := filepath.Join(engine.cfg.WorkDir, "run")
	if err := ensureSandboxRootDir(runRoot); err != nil {
		return infrastructureCaseResult(testcase.Index, err)
	}
	jobRunRoot := filepath.Join(runRoot, jobID)
	if err := ensureSandboxRootDir(jobRunRoot); err != nil {
		return infrastructureCaseResult(testcase.Index, err)
	}
	runDir := filepath.Join(jobRunRoot, fmt.Sprintf("%06d", testcase.Index))
	if err := recreateDir(runDir, sandbox.UID, sandbox.GID); err != nil {
		return infrastructureCaseResult(testcase.Index, err)
	}
	defer os.RemoveAll(runDir)

	if err := copyRunArtifacts(buildDir, runDir, profile.ArtifactGlobs(), sandbox.UID, sandbox.GID); err != nil {
		return infrastructureCaseResult(testcase.Index, err)
	}
	runInputPath := filepath.Join(runDir, "input.txt")
	if err := copyRegularFile(inputPath, runInputPath, sandbox.UID, sandbox.GID, 0o400); err != nil {
		return infrastructureCaseResult(testcase.Index, fmt.Errorf("prepare input: %w", err))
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
		StdinPath:      runInputPath,
		UID:            sandbox.UID,
		GID:            sandbox.GID,
		WallTimeLimit:  time.Duration(testcase.TimeLimitMs*wallMultiplier) * time.Millisecond,
		CPUTimeLimitMs: int64(testcase.TimeLimitMs),
		MemoryLimitKb:  testcase.MemoryLimitKb,
		OutputLimitKb:  outputLimitKb,
		ProcessLimit:   profile.RunProcessLimit,
		SeccompEnabled: true,
		SeccompPolicy:  "runtime",
	})
	if err != nil {
		if errors.Is(err, context.Canceled) {
			return infrastructureCaseResult(testcase.Index, err)
		}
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

	outputCheck := OutputCheckResult{Accepted: true, Message: "OK"}
	if checker.Type != "custom" {
		outputCheck = CheckOutput(execResult.Stdout, expected, checker)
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
	case checker.Type == "custom":
		engine.runSpecialChecker(ctx, sandbox, jobID, checkerProfile, checkerBuildDir, runDir, testcase, inputPath, expected, execResult.Stdout, &caseResult)
	case !outputCheck.Accepted:
		caseResult.Verdict = "WRONG_ANSWER"
		caseResult.CheckerMessage = outputCheck.Message
	default:
		caseResult.Verdict = "ACCEPTED"
		caseResult.CheckerMessage = outputCheck.Message
	}
	if caseResult.Verdict != "ACCEPTED" {
		caseResult.StdoutPreview = truncateString(execResult.Stdout, 4096)
		caseResult.StderrPreview = truncateString(execResult.Stderr, 4096)
	}

	return caseResult
}

func (engine *Engine) runSpecialChecker(ctx context.Context, sandbox SandboxIdentity, jobID string, checkerProfile LanguageProfile, checkerBuildDir string, runDir string, testcase CaseSpec, inputPath string, expected string, actual string, caseResult *CaseResult) {
	if checkerBuildDir == "" || checkerProfile.Key == "" {
		caseResult.Verdict = "SYSTEM_ERROR"
		caseResult.CheckerMessage = "Special checker is not compiled."
		return
	}

	checkerRunDir := filepath.Join(runDir, "checker")
	if err := recreateDir(checkerRunDir, sandbox.UID, sandbox.GID); err != nil {
		caseResult.Verdict = "SYSTEM_ERROR"
		caseResult.CheckerMessage = err.Error()
		return
	}

	if err := copyRunArtifacts(checkerBuildDir, checkerRunDir, checkerProfile.ArtifactGlobs(), sandbox.UID, sandbox.GID); err != nil {
		caseResult.Verdict = "SYSTEM_ERROR"
		caseResult.CheckerMessage = fmt.Sprintf("prepare checker: %v", err)
		return
	}
	if err := copyRegularFile(inputPath, filepath.Join(checkerRunDir, "input.txt"), sandbox.UID, sandbox.GID, 0o400); err != nil {
		caseResult.Verdict = "SYSTEM_ERROR"
		caseResult.CheckerMessage = fmt.Sprintf("prepare checker input: %v", err)
		return
	}
	expectedPath := filepath.Join(checkerRunDir, "expected.txt")
	if err := writeOwnedFile(expectedPath, []byte(expected), sandbox.UID, sandbox.GID, 0o400); err != nil {
		caseResult.Verdict = "SYSTEM_ERROR"
		caseResult.CheckerMessage = fmt.Sprintf("prepare checker expected output: %v", err)
		return
	}
	actualPath := filepath.Join(checkerRunDir, "actual.txt")
	if err := writeOwnedFile(actualPath, []byte(actual), sandbox.UID, sandbox.GID, 0o400); err != nil {
		caseResult.Verdict = "SYSTEM_ERROR"
		caseResult.CheckerMessage = fmt.Sprintf("prepare checker actual output: %v", err)
		return
	}
	feedbackDir := filepath.Join(checkerRunDir, "feedback")
	if err := ensureOwnedDir(feedbackDir, sandbox.UID, sandbox.GID); err != nil {
		caseResult.Verdict = "SYSTEM_ERROR"
		caseResult.CheckerMessage = fmt.Sprintf("prepare checker feedback dir: %v", err)
		return
	}

	checkerResult, err := engine.exec.Run(ctx, ExecSpec{
		Name:           fmt.Sprintf("%s-checker-%06d", jobID, testcase.Index),
		Dir:            checkerRunDir,
		Command:        appendCommandArgs(checkerProfile.RunCommand, "input.txt", "expected.txt", "feedback"),
		StdinPath:      actualPath,
		UID:            sandbox.UID,
		GID:            sandbox.GID,
		WallTimeLimit:  time.Duration(specialCheckerCPUTimeLimitMs*2) * time.Millisecond,
		CPUTimeLimitMs: specialCheckerCPUTimeLimitMs,
		MemoryLimitKb:  specialCheckerMemoryLimitKb,
		OutputLimitKb:  specialCheckerOutputLimitKb,
		ProcessLimit:   checkerProfile.RunProcessLimit,
		SeccompEnabled: true,
		SeccompPolicy:  "runtime",
	})
	if err != nil && errors.Is(err, context.Canceled) {
		caseResult.Verdict = "SYSTEM_ERROR"
		caseResult.CheckerMessage = err.Error()
		return
	}
	if checkerResult.CPUTimeExceeded || checkerResult.WallTimeExceeded {
		caseResult.Verdict = "SYSTEM_ERROR"
		caseResult.CheckerMessage = "Special checker timed out."
		return
	}
	if checkerResult.MemoryExceeded {
		caseResult.Verdict = "SYSTEM_ERROR"
		caseResult.CheckerMessage = "Special checker exceeded memory limit."
		return
	}
	if checkerResult.OutputExceeded {
		caseResult.Verdict = "SYSTEM_ERROR"
		caseResult.CheckerMessage = "Special checker output exceeded limit."
		return
	}
	if err != nil {
		caseResult.Verdict = "SYSTEM_ERROR"
		caseResult.CheckerMessage = fmt.Sprintf("Special checker execution failed: %v", err)
		return
	}
	if checkerResult.ExitCode == nil {
		caseResult.Verdict = "SYSTEM_ERROR"
		caseResult.CheckerMessage = "Special checker did not exit normally."
		return
	}

	message := specialCheckerFeedbackMessage(feedbackDir, checkerResult)
	switch *checkerResult.ExitCode {
	case 42:
		caseResult.Verdict = "ACCEPTED"
		if message == "" {
			message = "OK"
		}
	case 43:
		caseResult.Verdict = "WRONG_ANSWER"
		if message == "" {
			message = "Special checker rejected output."
		}
	default:
		caseResult.Verdict = "SYSTEM_ERROR"
		if message == "" {
			message = fmt.Sprintf("Special checker exited with code %d; expected 42 for accepted or 43 for wrong answer.", *checkerResult.ExitCode)
		}
	}
	caseResult.CheckerMessage = truncateString(message, 4096)
}

func appendCommandArgs(command []string, args ...string) []string {
	next := append([]string(nil), command...)
	return append(next, args...)
}

func specialCheckerFeedbackMessage(feedbackDir string, result ExecResult) string {
	parts := []string{}
	if content, err := os.ReadFile(filepath.Join(feedbackDir, "judgemessage.txt")); err == nil && strings.TrimSpace(string(content)) != "" {
		parts = append(parts, strings.TrimSpace(string(content)))
	}
	if content, err := os.ReadFile(filepath.Join(feedbackDir, "judgeerror.txt")); err == nil && strings.TrimSpace(string(content)) != "" {
		parts = append(parts, strings.TrimSpace(string(content)))
	}
	if strings.TrimSpace(result.Stdout) != "" {
		parts = append(parts, strings.TrimSpace(result.Stdout))
	}
	if strings.TrimSpace(result.Stderr) != "" {
		parts = append(parts, strings.TrimSpace(result.Stderr))
	}
	return strings.Join(parts, "\n")
}

func hasOutputAsset(testcase CaseSpec) bool {
	return strings.TrimSpace(testcase.OutputDownloadURL) != "" ||
		strings.TrimSpace(testcase.OutputContentBase64) != ""
}

func ensureOwnedDir(path string, uid uint32, gid uint32) error {
	if err := os.MkdirAll(path, 0o700); err != nil {
		return err
	}
	if err := os.Chown(path, int(uid), int(gid)); err != nil {
		return err
	}
	return os.Chmod(path, 0o700)
}

func ensureSandboxRootDir(path string) error {
	if err := os.MkdirAll(path, 0o711); err != nil {
		return err
	}
	if err := os.Chown(path, 0, 0); err != nil {
		return err
	}
	return os.Chmod(path, 0o711)
}

func recreateSandboxRootDir(path string) error {
	if err := os.RemoveAll(path); err != nil {
		return err
	}
	return ensureSandboxRootDir(path)
}

func recreateDir(path string, uid uint32, gid uint32) error {
	if err := os.RemoveAll(path); err != nil {
		return err
	}
	if err := os.MkdirAll(path, 0o700); err != nil {
		return err
	}
	if err := os.Chown(path, int(uid), int(gid)); err != nil {
		return err
	}
	return os.Chmod(path, 0o700)
}

func copyRunArtifacts(buildDir string, runDir string, patterns []string, uid uint32, gid uint32) error {
	copied := make(map[string]struct{})

	for _, pattern := range patterns {
		matches, err := filepath.Glob(filepath.Join(buildDir, pattern))
		if err != nil {
			return fmt.Errorf("invalid artifact pattern %q: %w", pattern, err)
		}

		for _, sourcePath := range matches {
			info, err := os.Stat(sourcePath)
			if err != nil {
				return err
			}
			if !info.Mode().IsRegular() {
				continue
			}

			destPath := filepath.Join(runDir, filepath.Base(sourcePath))
			if _, ok := copied[destPath]; ok {
				continue
			}
			if err := copyExecutable(sourcePath, destPath, uid, gid); err != nil {
				return err
			}
			copied[destPath] = struct{}{}
		}
	}

	if len(copied) == 0 {
		return fmt.Errorf("no runnable artifacts matched %s", strings.Join(patterns, ", "))
	}

	return nil
}

func copyExecutable(sourcePath string, destPath string, uid uint32, gid uint32) error {
	return copyRegularFile(sourcePath, destPath, uid, gid, 0o500)
}

func copyRegularFile(sourcePath string, destPath string, uid uint32, gid uint32, mode os.FileMode) error {
	source, err := os.Open(sourcePath)
	if err != nil {
		return err
	}
	defer source.Close()

	dest, err := os.OpenFile(destPath, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, mode)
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
	return os.Chmod(destPath, mode)
}

func writeOwnedFile(path string, content []byte, uid uint32, gid uint32, mode os.FileMode) error {
	if err := os.WriteFile(path, content, mode); err != nil {
		return err
	}
	if err := os.Chown(path, int(uid), int(gid)); err != nil {
		return err
	}
	return os.Chmod(path, mode)
}

func systemError(version string, err error) JobResponse {
	return JobResponse{
		RunnerVersion: version,
		Verdict:       "SYSTEM_ERROR",
		Message:       err.Error(),
		Cases:         []CaseResult{},
	}
}

func compilationError(version string, message string, compileOutput string) JobResponse {
	return JobResponse{
		RunnerVersion: version,
		Verdict:       "COMPILATION_ERROR",
		Message:       message,
		CompileOutput: truncateString(compileOutput, 65536),
		Cases:         []CaseResult{},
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
