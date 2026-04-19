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

func newPlatformExecutor(cfg config.Config) executor {
	return linuxExecutor{cfg: cfg}
}

func (executor linuxExecutor) Run(ctx context.Context, spec ExecSpec) (ExecResult, error) {
	if len(spec.Command) == 0 {
		return ExecResult{}, fmt.Errorf("command is required")
	}

	cg, err := createLinuxCgroup(executor.cfg, spec)
	if err != nil {
		return ExecResult{}, err
	}
	defer cg.Close()
	defer cg.Remove()

	command := wrapWithPrlimit(spec)
	cmd := exec.CommandContext(ctx, command[0], command[1:]...)
	cmd.Dir = spec.Dir
	cmd.Env = []string{
		"PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
		"HOME=/tmp",
		"LANG=C.UTF-8",
		"LC_ALL=C.UTF-8",
		"ONLINE_JUDGE=1",
	}

	if spec.StdinPath != "" {
		stdin, err := os.Open(spec.StdinPath)
		if err != nil {
			return ExecResult{}, err
		}
		defer stdin.Close()
		cmd.Stdin = stdin
	}

	stdoutPipe, err := cmd.StdoutPipe()
	if err != nil {
		return ExecResult{}, err
	}
	stderrPipe, err := cmd.StderrPipe()
	if err != nil {
		return ExecResult{}, err
	}

	cmd.SysProcAttr = &syscall.SysProcAttr{
		Setpgid:     true,
		Pdeathsig:   syscall.SIGKILL,
		Cloneflags:  syscall.CLONE_NEWNET,
		Credential:  &syscall.Credential{Uid: executor.cfg.RunUID, Gid: executor.cfg.RunGID, NoSetGroups: true},
		UseCgroupFD: true,
		CgroupFD:    cg.FD(),
	}

	start := time.Now()
	if err := cmd.Start(); err != nil {
		return ExecResult{}, err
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
	stdoutDone := make(chan outputCapture, 1)
	stderrDone := make(chan outputCapture, 1)
	go captureLimited(stdoutPipe, stdoutLimit, kill, stdoutDone)
	go captureLimited(stderrPipe, stderrLimit, kill, stderrDone)

	waitDone := make(chan error, 1)
	go func() {
		waitDone <- cmd.Wait()
	}()

	result := ExecResult{}
	wallTimer := time.NewTimer(spec.WallTimeLimit)
	defer wallTimer.Stop()
	cpuTicker := time.NewTicker(5 * time.Millisecond)
	defer cpuTicker.Stop()

	waitErr := waitWithLimits(ctx, waitDone, wallTimer.C, cpuTicker.C, cg, spec.CPUTimeLimitMs, kill, &result)
	stdout := <-stdoutDone
	stderr := <-stderrDone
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
	if memoryKb, err := cg.MemoryPeakKb(); err == nil {
		result.MemoryKb = memoryKb
	}
	if exceeded, err := cg.MemoryExceeded(); err == nil && exceeded {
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

func wrapWithPrlimit(spec ExecSpec) []string {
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
		"prlimit",
		"--fsize=" + strconv.FormatInt(fileSizeLimitBytes, 10),
		"--nofile=1024",
		"--cpu=" + strconv.FormatInt(cpuLimitSeconds, 10),
		"--",
	}
	return append(args, spec.Command...)
}

func waitWithLimits(ctx context.Context, waitDone <-chan error, wallTimeout <-chan time.Time, cpuTicks <-chan time.Time, cg *linuxCgroup, cpuLimitMs int64, kill func(), result *ExecResult) error {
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
		case <-cpuTicks:
			if cpuLimitMs <= 0 {
				continue
			}
			runtimeMs, err := cg.CPURuntimeMs()
			if err != nil {
				continue
			}
			if runtimeMs > cpuLimitMs {
				result.CPUTimeExceeded = true
				kill()
			}
		}
	}
}

type outputCapture struct {
	Value    string
	Exceeded bool
}

func captureLimited(reader io.Reader, limit int64, onExceeded func(), done chan<- outputCapture) {
	defer close(done)

	if limit < 0 {
		limit = 0
	}

	var builder strings.Builder
	buffer := make([]byte, 32*1024)
	var written int64
	exceeded := false

	for {
		n, err := reader.Read(buffer)
		if n > 0 {
			chunk := buffer[:n]
			remaining := limit - written
			if remaining > 0 {
				if int64(len(chunk)) > remaining {
					builder.Write(chunk[:remaining])
					written += remaining
					exceeded = true
					onExceeded()
				} else {
					builder.Write(chunk)
					written += int64(len(chunk))
				}
			} else {
				exceeded = true
				onExceeded()
			}
		}
		if err != nil {
			done <- outputCapture{Value: builder.String(), Exceeded: exceeded}
			return
		}
	}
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
	path := filepath.Join(cfg.CgroupRoot, name)
	if err := os.RemoveAll(path); err != nil {
		return nil, err
	}
	if err := os.MkdirAll(path, 0o755); err != nil {
		return nil, err
	}

	cg := &linuxCgroup{path: path}
	if spec.MemoryLimitKb > 0 {
		if err := cg.write("memory.max", strconv.Itoa(spec.MemoryLimitKb*1024)); err != nil {
			cg.Remove()
			return nil, fmt.Errorf("set memory.max: %w", err)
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
		value, err = cg.readIntFile("memory.current")
	}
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
