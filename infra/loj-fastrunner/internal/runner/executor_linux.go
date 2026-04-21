//go:build linux

package runner

import (
	"bufio"
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"

	"github.com/ohxorud-dev/puri/infra/loj-fastrunner/internal/config"
)

type linuxExecutor struct {
	cfg config.Config
}

func newPlatformExecutor(cfg config.Config) Executor {
	return linuxExecutor{cfg: cfg}
}

func (executor linuxExecutor) Run(ctx context.Context, spec ExecSpec) (ExecResult, error) {
	if len(spec.Command) == 0 {
		return ExecResult{}, fmt.Errorf("command is required")
	}
	if spec.UID == 0 || spec.GID == 0 {
		return ExecResult{}, fmt.Errorf("sandbox uid/gid must be non-zero")
	}

	cg, err := createLinuxCgroup(executor.cfg, spec)
	if err != nil {
		return ExecResult{}, err
	}
	defer cg.Close()
	defer cg.Remove()

	tmpDir := filepath.Join(spec.Dir, ".tmp")
	if err := recreateDir(tmpDir, spec.UID, spec.GID); err != nil {
		return ExecResult{}, fmt.Errorf("prepare sandbox tmpdir: %w", err)
	}

	command := wrapWithSecureExec(spec)
	cmd := exec.CommandContext(ctx, command[0], command[1:]...)
	// loj-secure-exec receives the real sandbox work dir via --work-dir and
	// performs the chdir after setting up its mount namespace. Starting the
	// wrapper from "/" avoids conflating wrapper exec failures with pre-exec
	// chdir failures on host bind mounts.
	cmd.Dir = "/"
	cmd.Env = []string{
		"PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
		"HOME=" + spec.Dir,
		"TMPDIR=" + tmpDir,
		"XDG_CACHE_HOME=" + filepath.Join(tmpDir, "xdg-cache"),
		"LANG=C.UTF-8",
		"LC_ALL=C.UTF-8",
		"ONLINE_JUDGE=1",
	}
	if !spec.SeccompEnabled {
		cmd.Env = append(cmd.Env, "LOJ_SECURE_EXEC_SECCOMP=0")
	}

	if spec.StdinPath != "" {
		stdin, err := os.Open(spec.StdinPath)
		if err != nil {
			return ExecResult{}, err
		}
		defer stdin.Close()
		cmd.Stdin = stdin
	}

	stdoutFile, err := os.CreateTemp(spec.Dir, ".stdout-*")
	if err != nil {
		return ExecResult{}, err
	}
	defer stdoutFile.Close()
	defer os.Remove(stdoutFile.Name())
	stderrFile, err := os.CreateTemp(spec.Dir, ".stderr-*")
	if err != nil {
		_ = stdoutFile.Close()
		return ExecResult{}, err
	}
	defer stderrFile.Close()
	defer os.Remove(stderrFile.Name())
	cmd.Stdout = stdoutFile
	cmd.Stderr = stderrFile

	cmd.SysProcAttr = &syscall.SysProcAttr{
		Setpgid:     true,
		Pdeathsig:   syscall.SIGKILL,
		Cloneflags:  syscall.CLONE_NEWNET | syscall.CLONE_NEWNS | syscall.CLONE_NEWIPC | syscall.CLONE_NEWUTS | syscall.CLONE_NEWPID,
		UseCgroupFD: true,
		CgroupFD:    cg.FD(),
	}

	start := time.Now()
	if err := cmd.Start(); err != nil {
		dirInfo, dirStatErr := os.Stat(spec.Dir)
		if info, statErr := os.Stat(command[0]); statErr != nil {
			return ExecResult{}, fmt.Errorf("start %s failed after stat failed: %v; dir %s stat=%s: %w", command[0], statErr, spec.Dir, formatStatForError(dirInfo, dirStatErr), err)
		} else {
			return ExecResult{}, fmt.Errorf("start %s failed with mode %s size %d; dir %s stat=%s: %w", command[0], info.Mode(), info.Size(), spec.Dir, formatStatForError(dirInfo, dirStatErr), err)
		}
	}

	var killOnce sync.Once
	kill := func() {
		killOnce.Do(func() {
			_ = cg.Kill()
			if cmd.Process != nil {
				_ = syscall.Kill(-cmd.Process.Pid, syscall.SIGKILL)
				_ = cmd.Process.Kill()
			}
		})
	}

	stdoutLimit := int64(spec.OutputLimitKb) * 1024
	stderrLimit := stdoutLimit

	waitDone := make(chan error, 1)
	go func() {
		waitDone <- cmd.Wait()
	}()

	result := ExecResult{}
	wallTimer := time.NewTimer(spec.WallTimeLimit)
	defer wallTimer.Stop()
	cpuTicker := time.NewTicker(5 * time.Millisecond)
	defer cpuTicker.Stop()

	waitErr := waitWithLimits(ctx, waitDone, wallTimer.C, cpuTicker.C, cg, spec.CPUTimeLimitMs, spec.MemoryLimitKb, kill, &result)
	stdout, err := readLimitedFile(stdoutFile, stdoutLimit)
	if err != nil {
		return result, err
	}
	stderr, err := readLimitedFile(stderrFile, stderrLimit)
	if err != nil {
		return result, err
	}
	result.Stdout = stdout.Value
	result.Stderr = stderr.Value
	result.OutputExceeded = stdout.Exceeded || stderr.Exceeded
	result.WallTimeMs = time.Since(start).Milliseconds()

	if cmd.ProcessState != nil {
		fillExitStatus(&result, cmd.ProcessState)
		if result.RuntimeMs == 0 {
			result.RuntimeMs = rusageRuntimeMs(cmd.ProcessState)
		}
	}

	if cpuRuntimeMs, err := cg.CPURuntimeMs(); err == nil {
		result.RuntimeMs = cpuRuntimeMs
	}
	if memoryKb, err := cg.MemoryPeakKb(); err == nil && memoryKb > result.MemoryKb {
		result.MemoryKb = memoryKb
	}
	if exceeded, err := cg.MemoryExceeded(); err == nil && exceeded {
		result.MemoryExceeded = true
	}
	if spec.MemoryLimitKb > 0 && result.MemoryKb > int64(spec.MemoryLimitKb) {
		result.MemoryExceeded = true
	}

	if result.Canceled {
		return result, context.Canceled
	}

	if waitErr != nil {
		var exitErr *exec.ExitError
		if !errors.As(waitErr, &exitErr) && !result.CPUTimeExceeded && !result.WallTimeExceeded && !result.OutputExceeded && !result.MemoryExceeded {
			return result, waitErr
		}
	}

	return result, nil
}

func wrapWithSecureExec(spec ExecSpec) []string {
	fileSizeLimitBytes := int64(spec.OutputLimitKb) * 1024
	if fileSizeLimitBytes < 1024*1024 {
		fileSizeLimitBytes = 1024 * 1024
	}

	cpuLimitSeconds := (spec.CPUTimeLimitMs + 999) / 1000
	if cpuLimitSeconds < 1 {
		cpuLimitSeconds = 1
	}
	cpuLimitSeconds++

	args := []string{
		"/usr/local/bin/loj-secure-exec",
		"--uid=" + strconv.FormatUint(uint64(spec.UID), 10),
		"--gid=" + strconv.FormatUint(uint64(spec.GID), 10),
		"--work-dir=" + spec.Dir,
		"--seccomp-policy=" + seccompPolicy(spec),
		"--rlimit-fsize=" + strconv.FormatInt(fileSizeLimitBytes, 10),
		"--rlimit-nofile=1024",
		"--rlimit-cpu=" + strconv.FormatInt(cpuLimitSeconds, 10),
		"--",
	}
	return append(args, spec.Command...)
}

func seccompPolicy(spec ExecSpec) string {
	if spec.SeccompPolicy != "" {
		return spec.SeccompPolicy
	}
	if spec.SeccompEnabled {
		return "runtime"
	}
	return "none"
}

func formatStatForError(info os.FileInfo, err error) string {
	if err != nil {
		return err.Error()
	}
	return fmt.Sprintf("mode %s size %d", info.Mode(), info.Size())
}

func waitWithLimits(ctx context.Context, waitDone <-chan error, wallTimeout <-chan time.Time, resourceTicks <-chan time.Time, cg *linuxCgroup, cpuLimitMs int64, memoryLimitKb int, kill func(), result *ExecResult) error {
	ctxDone := ctx.Done()
	for {
		select {
		case <-ctxDone:
			result.Canceled = true
			kill()
			ctxDone = nil
		case err := <-waitDone:
			return err
		case <-wallTimeout:
			result.WallTimeExceeded = true
			kill()
		case <-resourceTicks:
			if cpuLimitMs > 0 {
				runtimeMs, err := cg.CPURuntimeMs()
				if err != nil {
					runtimeMs = 0
				}
				if runtimeMs > cpuLimitMs {
					result.CPUTimeExceeded = true
					kill()
				}
			}
			if memoryLimitKb <= 0 {
				continue
			}
			memoryKb, err := cg.MemoryCurrentKb()
			if err != nil {
				continue
			}
			if memoryKb > result.MemoryKb {
				result.MemoryKb = memoryKb
			}
			if memoryKb > int64(memoryLimitKb) {
				result.MemoryExceeded = true
				kill()
			}
		}
	}
}

type outputCapture struct {
	Value    string
	Exceeded bool
}

func readLimitedFile(file *os.File, limit int64) (outputCapture, error) {
	if limit < 0 {
		limit = 0
	}

	info, err := file.Stat()
	if err != nil {
		return outputCapture{}, err
	}
	exceeded := info.Size() > limit

	if _, err := file.Seek(0, io.SeekStart); err != nil {
		return outputCapture{}, err
	}

	content, err := io.ReadAll(io.LimitReader(file, limit))
	if err != nil {
		return outputCapture{}, err
	}
	return outputCapture{Value: string(content), Exceeded: exceeded}, nil
}

func fillExitStatus(result *ExecResult, state *os.ProcessState) {
	status, ok := state.Sys().(syscall.WaitStatus)
	if !ok {
		return
	}
	if status.Exited() {
		exitCode := status.ExitStatus()
		result.ExitCode = &exitCode
		return
	}
	if status.Signaled() {
		signal := int(status.Signal())
		result.Signal = &signal
	}
}

func rusageRuntimeMs(state *os.ProcessState) int64 {
	usage, ok := state.SysUsage().(*syscall.Rusage)
	if !ok || usage == nil {
		return 0
	}
	userMicros := usage.Utime.Sec*1_000_000 + int64(usage.Utime.Usec)
	sysMicros := usage.Stime.Sec*1_000_000 + int64(usage.Stime.Usec)
	return (userMicros + sysMicros) / 1000
}

type linuxCgroup struct {
	path string
	fd   *os.File
}

func createLinuxCgroup(cfg config.Config, spec ExecSpec) (*linuxCgroup, error) {
	name := safePathComponent(spec.Name)
	if name == "" {
		name = fmt.Sprintf("exec-%d", time.Now().UnixNano())
	}
	if err := enableCgroupControllers(cfg.CgroupRoot, len(cfg.CPUAffinity) > 0); err != nil {
		return nil, err
	}
	path := filepath.Join(cfg.CgroupRoot, name)
	if err := os.RemoveAll(path); err != nil {
		return nil, err
	}
	if err := os.MkdirAll(path, 0o755); err != nil {
		return nil, err
	}

	cg := &linuxCgroup{path: path}
	if len(cfg.CPUAffinity) > 0 {
		if err := cg.writeIfExists("cpuset.cpus", formatCPUSet(cfg.CPUAffinity)); err != nil {
			cg.Remove()
			return nil, fmt.Errorf("set cpuset.cpus: %w", err)
		}
	}
	if spec.MemoryLimitKb > 0 {
		if err := cg.write("memory.max", strconv.Itoa(spec.MemoryLimitKb*1024)); err != nil {
			cg.Remove()
			return nil, fmt.Errorf("set memory.max: %w", err)
		}
		if err := cg.writeIfExists("memory.swap.max", "0"); err != nil {
			cg.Remove()
			return nil, fmt.Errorf("set memory.swap.max: %w", err)
		}
		_ = cg.write("memory.oom.group", "1")
	}
	if spec.ProcessLimit > 0 {
		if err := cg.write("pids.max", strconv.Itoa(spec.ProcessLimit)); err != nil {
			cg.Remove()
			return nil, fmt.Errorf("set pids.max: %w", err)
		}
	}

	fd, err := os.Open(path)
	if err != nil {
		cg.Remove()
		return nil, err
	}
	cg.fd = fd
	return cg, nil
}

func enableCgroupControllers(root string, requireCpuset bool) error {
	availableContent, err := os.ReadFile(filepath.Join(root, "cgroup.controllers"))
	if err != nil {
		return fmt.Errorf("read cgroup controllers: %w", err)
	}
	available := make(map[string]struct{})
	for _, controller := range strings.Fields(string(availableContent)) {
		available[controller] = struct{}{}
	}

	required := []string{"cpu", "memory", "pids"}
	if requireCpuset {
		required = append(required, "cpuset")
	}
	for _, controller := range required {
		if _, ok := available[controller]; !ok {
			return fmt.Errorf("required cgroup controller %q is not available in %s", controller, root)
		}
		if err := os.WriteFile(filepath.Join(root, "cgroup.subtree_control"), []byte("+"+controller), 0o644); err != nil {
			return fmt.Errorf("enable cgroup controller %q in %s: %w", controller, root, err)
		}
	}
	return nil
}

func (cg *linuxCgroup) FD() int {
	if cg.fd == nil {
		return -1
	}
	return int(cg.fd.Fd())
}

func (cg *linuxCgroup) Close() {
	if cg.fd != nil {
		_ = cg.fd.Close()
		cg.fd = nil
	}
}

func (cg *linuxCgroup) Remove() {
	_ = cg.Kill()
	for i := 0; i < 20; i++ {
		if err := os.Remove(cg.path); err == nil || os.IsNotExist(err) {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
}

func (cg *linuxCgroup) Kill() error {
	if err := cg.write("cgroup.kill", "1"); err == nil {
		return nil
	}
	return nil
}

func (cg *linuxCgroup) CPURuntimeMs() (int64, error) {
	value, err := cg.readStatValue("cpu.stat", "usage_usec")
	if err != nil {
		return 0, err
	}
	return value / 1000, nil
}

func (cg *linuxCgroup) MemoryPeakKb() (int64, error) {
	value, err := cg.readIntFile("memory.peak")
	if err != nil {
		return cg.MemoryCurrentKb()
	}
	return value / 1024, nil
}

func (cg *linuxCgroup) MemoryCurrentKb() (int64, error) {
	value, err := cg.readIntFile("memory.current")
	if err != nil {
		return 0, err
	}
	return value / 1024, nil
}

func (cg *linuxCgroup) MemoryExceeded() (bool, error) {
	oomKills, err := cg.readStatValue("memory.events", "oom_kill")
	if err != nil {
		return false, err
	}
	return oomKills > 0, nil
}

func (cg *linuxCgroup) write(file string, value string) error {
	return os.WriteFile(filepath.Join(cg.path, file), []byte(value), 0o644)
}

func (cg *linuxCgroup) writeIfExists(file string, value string) error {
	path := filepath.Join(cg.path, file)
	if _, err := os.Stat(path); err != nil {
		if os.IsNotExist(err) {
			return nil
		}
		return err
	}
	return os.WriteFile(path, []byte(value), 0o644)
}

func formatCPUSet(cpus []int) string {
	values := make([]string, 0, len(cpus))
	for _, cpu := range cpus {
		values = append(values, strconv.Itoa(cpu))
	}
	return strings.Join(values, ",")
}

func (cg *linuxCgroup) readIntFile(file string) (int64, error) {
	content, err := os.ReadFile(filepath.Join(cg.path, file))
	if err != nil {
		return 0, err
	}
	value := strings.TrimSpace(string(content))
	if value == "max" {
		return 0, nil
	}
	return strconv.ParseInt(value, 10, 64)
}

func (cg *linuxCgroup) readStatValue(file string, key string) (int64, error) {
	handle, err := os.Open(filepath.Join(cg.path, file))
	if err != nil {
		return 0, err
	}
	defer handle.Close()

	scanner := bufio.NewScanner(handle)
	for scanner.Scan() {
		fields := strings.Fields(scanner.Text())
		if len(fields) != 2 || fields[0] != key {
			continue
		}
		return strconv.ParseInt(fields[1], 10, 64)
	}
	if err := scanner.Err(); err != nil {
		return 0, err
	}
	return 0, fmt.Errorf("%s not found in %s", key, file)
}
