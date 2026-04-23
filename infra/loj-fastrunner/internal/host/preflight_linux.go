//go:build linux

package host

import (
	"context"
	"fmt"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"

	"github.com/ohxorud-dev/puri/infra/loj-fastrunner/internal/config"
)

const tmpfsMagic = 0x01021994

var secureExecSmokeCache struct {
	mu      sync.Mutex
	ready   bool
	ok      bool
	message string
}

func runPreflightPlatform(cfg config.Config, report PreflightReport) PreflightReport {
	ensureDirectory(&report, "work_dir", cfg.WorkDir)
	ensureDirectory(&report, "cache_dir", cfg.CacheDir)
	if cfg.SandboxdSocket != "" {
		checkSandboxdSocket(&report, cfg)
	} else {
		checkExecutable(&report, "secure_exec_binary", "/usr/local/bin/loj-secure-exec")
		checkCgroupV2(&report, cfg)
		checkCgroupRoot(&report, cfg)
		checkSecureExecSpawn(&report, cfg)
	}
	checkTmpfsWorkdir(&report, cfg)
	checkDiskSpace(&report, "cache_dir_disk", cfg.CacheDir, cfg.MinFreeDiskMB)
	checkCPUCapacity(&report, cfg)
	checkNetworkPolicy(&report, cfg)
	return report
}

func checkSandboxdSocket(report *PreflightReport, cfg config.Config) {
	dialer := &net.Dialer{Timeout: 500 * time.Millisecond}
	client := &http.Client{
		Timeout: 750 * time.Millisecond,
		Transport: &http.Transport{
			DialContext: func(ctx context.Context, _, _ string) (net.Conn, error) {
				return dialer.DialContext(ctx, "unix", cfg.SandboxdSocket)
			},
			DisableCompression: true,
		},
	}
	response, err := client.Get("http://sandboxd/healthz")
	if err != nil {
		report.add("sandboxd_socket", CheckFailed, fmt.Sprintf("cannot query %s health: %v", cfg.SandboxdSocket, err))
		return
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		report.add("sandboxd_socket", CheckFailed, fmt.Sprintf("%s returned HTTP %d", cfg.SandboxdSocket, response.StatusCode))
		return
	}
	report.add("sandboxd_socket", CheckOK, cfg.SandboxdSocket)
}

func checkExecutable(report *PreflightReport, name string, path string) {
	info, err := os.Stat(path)
	if err != nil {
		report.add(name, CheckFailed, fmt.Sprintf("cannot stat %s: %v", path, err))
		return
	}
	if info.IsDir() {
		report.add(name, CheckFailed, fmt.Sprintf("%s is a directory", path))
		return
	}
	if info.Mode()&0o111 == 0 {
		report.add(name, CheckFailed, fmt.Sprintf("%s is not executable", path))
		return
	}
	report.add(name, CheckOK, path)
}

func checkSecureExecSpawn(report *PreflightReport, cfg config.Config) {
	secureExecSmokeCache.mu.Lock()
	if secureExecSmokeCache.ready {
		ok := secureExecSmokeCache.ok
		message := secureExecSmokeCache.message
		secureExecSmokeCache.mu.Unlock()
		if ok {
			report.add("secure_exec_spawn", CheckOK, message)
		} else {
			report.add("secure_exec_spawn", CheckFailed, message)
		}
		return
	}
	secureExecSmokeCache.mu.Unlock()

	ok, message := runSecureExecSpawnSmoke(cfg)

	secureExecSmokeCache.mu.Lock()
	secureExecSmokeCache.ready = true
	secureExecSmokeCache.ok = ok
	secureExecSmokeCache.message = message
	secureExecSmokeCache.mu.Unlock()

	if ok {
		report.add("secure_exec_spawn", CheckOK, message)
	} else {
		report.add("secure_exec_spawn", CheckFailed, message)
	}
}

func runSecureExecSpawnSmoke(cfg config.Config) (bool, string) {
	workDir, err := os.MkdirTemp(cfg.WorkDir, ".secure-exec-smoke-")
	if err != nil {
		return false, fmt.Sprintf("create work dir: %v", err)
	}
	defer os.RemoveAll(workDir)
	if err := os.MkdirAll(filepath.Join(workDir, ".tmp"), 0o700); err != nil {
		return false, fmt.Sprintf("create tmp dir: %v", err)
	}

	cgroupDir := filepath.Join(cfg.CgroupRoot, fmt.Sprintf(".secure-exec-smoke-%d", time.Now().UnixNano()))
	if err := os.MkdirAll(cgroupDir, 0o755); err != nil {
		return false, fmt.Sprintf("create cgroup: %v", err)
	}
	defer os.Remove(cgroupDir)
	fd, err := os.Open(cgroupDir)
	if err != nil {
		return false, fmt.Sprintf("open cgroup: %v", err)
	}
	defer fd.Close()

	cmd := exec.Command(
		"/usr/local/bin/loj-secure-exec",
		"--uid="+strconv.FormatUint(uint64(cfg.RunUID), 10),
		"--gid="+strconv.FormatUint(uint64(cfg.RunGID), 10),
		"--work-dir="+workDir,
		"--seccomp-policy=none",
		"--rlimit-fsize=1048576",
		"--rlimit-nofile=1024",
		"--rlimit-cpu=1",
		"--",
		"/bin/true",
	)
	cmd.Dir = workDir
	cmd.Env = []string{
		"PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
		"HOME=" + workDir,
		"TMPDIR=" + filepath.Join(workDir, ".tmp"),
		"LANG=C.UTF-8",
		"LC_ALL=C.UTF-8",
	}
	cmd.SysProcAttr = &syscall.SysProcAttr{
		Setpgid:     true,
		Pdeathsig:   syscall.SIGKILL,
		Cloneflags:  syscall.CLONE_NEWNET | syscall.CLONE_NEWNS | syscall.CLONE_NEWIPC | syscall.CLONE_NEWUTS | syscall.CLONE_NEWPID,
		UseCgroupFD: true,
		CgroupFD:    int(fd.Fd()),
	}

	output, err := cmd.CombinedOutput()
	if err != nil {
		message := strings.TrimSpace(string(output))
		if message != "" {
			return false, fmt.Sprintf("%v (%s)", err, message)
		}
		return false, err.Error()
	}
	return true, "secure-exec spawn smoke passed"
}

func ensureDirectory(report *PreflightReport, name string, path string) {
	if err := os.MkdirAll(path, 0o700); err != nil {
		report.add(name, CheckFailed, fmt.Sprintf("cannot create %s: %v", path, err))
		return
	}
	info, err := os.Stat(path)
	if err != nil {
		report.add(name, CheckFailed, fmt.Sprintf("cannot stat %s: %v", path, err))
		return
	}
	if !info.IsDir() {
		report.add(name, CheckFailed, fmt.Sprintf("%s is not a directory", path))
		return
	}
	report.add(name, CheckOK, path)
}

func checkCgroupV2(report *PreflightReport, cfg config.Config) {
	if !cfg.RequireCgroupV2 {
		report.add("cgroup_v2", CheckWarning, "cgroup v2 requirement disabled; production should not run this way")
		return
	}
	if _, err := os.Stat("/sys/fs/cgroup/cgroup.controllers"); err != nil {
		report.add("cgroup_v2", CheckFailed, "missing /sys/fs/cgroup/cgroup.controllers")
		return
	}
	report.add("cgroup_v2", CheckOK, "unified cgroup hierarchy detected")
}

func checkCgroupRoot(report *PreflightReport, cfg config.Config) {
	if !cfg.RequireCgroupV2 {
		report.add("cgroup_root", CheckWarning, "cgroup root check skipped because cgroup v2 requirement is disabled")
		return
	}
	if _, err := os.Stat("/sys/fs/cgroup/cgroup.controllers"); err != nil {
		report.add("cgroup_root", CheckFailed, "cannot validate cgroup root without unified cgroup v2")
		return
	}

	if err := os.MkdirAll(cfg.CgroupRoot, 0o755); err != nil {
		report.add("cgroup_root", CheckFailed, fmt.Sprintf("cannot create %s: %v", cfg.CgroupRoot, err))
		return
	}
	if err := enableRequiredCgroupControllers(cfg.CgroupRoot, len(cfg.CPUAffinity) > 0); err != nil {
		report.add("cgroup_root", CheckFailed, err.Error())
		return
	}

	testPath, err := os.MkdirTemp(cfg.CgroupRoot, ".write-test-")
	if err != nil {
		report.add("cgroup_root", CheckFailed, fmt.Sprintf("%s is not writable: %v", cfg.CgroupRoot, err))
		return
	}
	_ = os.Remove(testPath)

	report.add("cgroup_root", CheckOK, cfg.CgroupRoot)
}

func enableRequiredCgroupControllers(root string, requireCpuset bool) error {
	availableContent, err := os.ReadFile(filepath.Join(root, "cgroup.controllers"))
	if err != nil {
		return fmt.Errorf("cannot read %s cgroup.controllers: %v", root, err)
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
			return fmt.Errorf("cannot enable cgroup controller %q in %s: %v", controller, root, err)
		}
	}
	return nil
}

func checkTmpfsWorkdir(report *PreflightReport, cfg config.Config) {
	if !cfg.RequireTmpfsWorkdir {
		report.add("tmpfs_workdir", CheckWarning, "tmpfs workdir requirement disabled; production should not run this way")
		return
	}

	var stat syscall.Statfs_t
	if err := syscall.Statfs(cfg.WorkDir, &stat); err != nil {
		report.add("tmpfs_workdir", CheckFailed, fmt.Sprintf("cannot statfs %s: %v", cfg.WorkDir, err))
		return
	}
	if uint64(stat.Type) != tmpfsMagic {
		report.add("tmpfs_workdir", CheckFailed, fmt.Sprintf("%s is not tmpfs", cfg.WorkDir))
		return
	}
	totalMB := (stat.Blocks * uint64(stat.Bsize)) / 1024 / 1024
	freeMB := (stat.Bavail * uint64(stat.Bsize)) / 1024 / 1024
	report.add("tmpfs_workdir", CheckOK, fmt.Sprintf("%s is tmpfs with %dMB total, %dMB free", cfg.WorkDir, totalMB, freeMB))
}

func checkDiskSpace(report *PreflightReport, name string, path string, minFreeMB int) {
	if minFreeMB == 0 {
		report.add(name, CheckWarning, "free-space guard disabled")
		return
	}

	var stat syscall.Statfs_t
	if err := syscall.Statfs(path, &stat); err != nil {
		report.add(name, CheckFailed, fmt.Sprintf("cannot statfs %s: %v", path, err))
		return
	}

	freeBytes := stat.Bavail * uint64(stat.Bsize)
	freeMB := freeBytes / 1024 / 1024
	if freeMB < uint64(minFreeMB) {
		report.add(name, CheckFailed, fmt.Sprintf("free space %dMB below required %dMB", freeMB, minFreeMB))
		return
	}
	report.add(name, CheckOK, fmt.Sprintf("free space %dMB", freeMB))
}

func checkCPUCapacity(report *PreflightReport, cfg config.Config) {
	availableCPUs := runtime.NumCPU()
	slotCapacity := availableCPUs

	if len(cfg.CPUAffinity) > 0 {
		slotCapacity = len(cfg.CPUAffinity)
		for _, cpu := range cfg.CPUAffinity {
			if cpu >= availableCPUs {
				report.add("cpu_affinity", CheckFailed, fmt.Sprintf("CPU %d is outside available range 0..%d", cpu, availableCPUs-1))
				return
			}
		}
		report.add("cpu_affinity", CheckOK, fmt.Sprintf("configured CPUs: %v", cfg.CPUAffinity))
	} else {
		report.add("cpu_affinity", CheckWarning, "FAST_RUNNER_CPU_AFFINITY is empty; production should pin worker slots")
	}

	if cfg.MaxParallelJobs > slotCapacity {
		report.add("worker_slots", CheckFailed, fmt.Sprintf("max parallel jobs %d exceeds CPU slot capacity %d", cfg.MaxParallelJobs, slotCapacity))
		return
	}
	report.add("worker_slots", CheckOK, fmt.Sprintf("max parallel jobs %d within CPU slot capacity %d", cfg.MaxParallelJobs, slotCapacity))
}

func checkNetworkPolicy(report *PreflightReport, cfg config.Config) {
	if !cfg.NetworkDisabled {
		report.add("network_policy", CheckFailed, "FAST_RUNNER_NETWORK_DISABLED must be true")
		return
	}
	report.add("network_policy", CheckOK, "network denial is required for execution")
}
