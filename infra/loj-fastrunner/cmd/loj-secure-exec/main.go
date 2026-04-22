//go:build linux

package main

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"syscall"
	"time"
	"unsafe"
)

const (
	usageStartFDEnv   = "LOJ_SECURE_EXEC_USAGE_START_FD"
	targetCgroupFDEnv = "LOJ_SECURE_EXEC_TARGET_CGROUP_PROCS_FD"
	usageTokenEnv     = "LOJ_SECURE_EXEC_USAGE_TOKEN"
	usageTrailerEnv   = "LOJ_SECURE_EXEC_USAGE_TRAILER"
	usageTrailerMark  = "@@LOJ_SECURE_EXEC_USAGE_V1"

	prSetNoNewPrivs = 38
	prSetDumpable   = 4
	prSetSeccomp    = 22

	seccompModeFilter = 2

	seccompRetKillProcess = 0x80000000
	seccompRetErrno       = 0x00050000
	seccompRetAllow       = 0x7fff0000

	auditArchX86_64 = 0xc000003e

	bpfLd  = 0x00
	bpfW   = 0x00
	bpfAbs = 0x20
	bpfJmp = 0x05
	bpfJeq = 0x10
	bpfK   = 0x00
	bpfRet = 0x06
	bpfAlu = 0x04
	bpfAnd = 0x50

	seccompDataNrOffset   = 0
	seccompDataArchOffset = 4
	seccompDataArg0Offset = 16
	seccompDataArg1Offset = 24
	seccompDataArg2Offset = 32

	cloneSyscall    = 56
	execveSyscall   = 59
	clone3Syscall   = 435
	execveatSyscall = 322
	cloneThread     = 0x00010000
)

var runtimeAllowedSyscalls = []uint32{
	0,   // read
	1,   // write
	2,   // open
	3,   // close
	4,   // stat
	5,   // fstat
	6,   // lstat
	7,   // poll
	8,   // lseek
	9,   // mmap
	10,  // mprotect
	11,  // munmap
	12,  // brk
	13,  // rt_sigaction
	14,  // rt_sigprocmask
	15,  // rt_sigreturn
	16,  // ioctl
	17,  // pread64
	18,  // pwrite64
	19,  // readv
	20,  // writev
	21,  // access
	22,  // pipe
	23,  // select
	24,  // sched_yield
	25,  // mremap
	26,  // msync
	27,  // mincore
	28,  // madvise
	32,  // dup
	33,  // dup2
	34,  // pause
	35,  // nanosleep
	36,  // getitimer
	37,  // alarm
	38,  // setitimer
	39,  // getpid
	40,  // sendfile
	60,  // exit
	61,  // wait4
	62,  // kill
	63,  // uname
	72,  // fcntl
	73,  // flock
	74,  // fsync
	75,  // fdatasync
	77,  // ftruncate
	78,  // getdents
	79,  // getcwd
	80,  // chdir
	81,  // fchdir
	82,  // rename
	83,  // mkdir
	84,  // rmdir
	85,  // creat
	86,  // link
	87,  // unlink
	88,  // symlink
	89,  // readlink
	90,  // chmod
	91,  // fchmod
	95,  // umask
	96,  // gettimeofday
	97,  // getrlimit
	98,  // getrusage
	99,  // sysinfo
	100, // times
	102, // getuid
	104, // getgid
	107, // geteuid
	108, // getegid
	110, // getppid
	111, // getpgrp
	115, // getgroups
	118, // getresuid
	120, // getresgid
	121, // getpgid
	124, // getsid
	125, // capget
	127, // rt_sigpending
	128, // rt_sigtimedwait
	129, // rt_sigqueueinfo
	130, // rt_sigsuspend
	131, // sigaltstack
	132, // utime
	137, // statfs
	138, // fstatfs
	140, // getpriority
	142, // sched_setparam
	143, // sched_getparam
	144, // sched_setscheduler
	145, // sched_getscheduler
	146, // sched_get_priority_max
	147, // sched_get_priority_min
	148, // sched_rr_get_interval
	157, // prctl
	158, // arch_prctl
	160, // setrlimit
	186, // gettid
	187, // readahead
	200, // tkill
	202, // futex
	203, // sched_setaffinity
	204, // sched_getaffinity
	217, // getdents64
	218, // set_tid_address
	219, // restart_syscall
	221, // fadvise64
	228, // clock_gettime
	229, // clock_getres
	230, // clock_nanosleep
	231, // exit_group
	232, // epoll_wait
	233, // epoll_ctl
	234, // tgkill
	235, // utimes
	257, // openat
	258, // mkdirat
	261, // futimesat
	262, // newfstatat
	263, // unlinkat
	264, // renameat
	265, // linkat
	266, // symlinkat
	267, // readlinkat
	268, // fchmodat
	269, // faccessat
	270, // pselect6
	271, // ppoll
	273, // set_robust_list
	274, // get_robust_list
	275, // splice
	276, // tee
	277, // sync_file_range
	278, // vmsplice
	280, // utimensat
	281, // epoll_pwait
	282, // signalfd
	283, // timerfd_create
	284, // eventfd
	285, // fallocate
	286, // timerfd_settime
	287, // timerfd_gettime
	289, // signalfd4
	290, // eventfd2
	291, // epoll_create1
	292, // dup3
	293, // pipe2
	295, // preadv
	296, // pwritev
	302, // prlimit64
	309, // getcpu
	315, // sched_getattr
	316, // renameat2
	318, // getrandom
	319, // memfd_create
	324, // membarrier
	326, // copy_file_range
	327, // preadv2
	328, // pwritev2
	329, // pkey_mprotect
	332, // statx
	334, // rseq
	436, // close_range
	437, // openat2
	439, // faccessat2
	441, // epoll_pwait2
	449, // futex_waitv
}

var compileAllowedSyscalls = appendUniqueSyscalls(runtimeAllowedSyscalls, []uint32{
	41,  // socket
	42,  // connect
	43,  // accept
	44,  // sendto
	45,  // recvfrom
	46,  // sendmsg
	47,  // recvmsg
	48,  // shutdown
	49,  // bind
	50,  // listen
	51,  // getsockname
	52,  // getpeername
	53,  // socketpair
	54,  // setsockopt
	55,  // getsockopt
	56,  // clone
	57,  // fork
	58,  // vfork
	59,  // execve
	76,  // truncate
	92,  // chown
	93,  // fchown
	94,  // lchown
	109, // setpgid
	135, // personality
	188, // setxattr
	189, // lsetxattr
	190, // fsetxattr
	191, // getxattr
	192, // lgetxattr
	193, // fgetxattr
	194, // listxattr
	195, // llistxattr
	196, // flistxattr
	197, // removexattr
	198, // lremovexattr
	199, // fremovexattr
	201, // time
	247, // waitid
	259, // mknodat
	260, // fchownat
	297, // rt_tgsigqueueinfo
	322, // execveat
	325, // mlock2
	330, // pkey_alloc
	331, // pkey_free
	333, // io_pgetevents
	424, // pidfd_send_signal
	434, // pidfd_open
	435, // clone3
	452, // fchmodat2
})

type options struct {
	uid               uint32
	gid               uint32
	workDir           string
	policy            string
	rlimitFsize       uint64
	rlimitNofile      uint64
	rlimitCPU         uint64
	cpuLimitMs        uint64
	targetCgroupProcs string
	child             bool
	command           []string
}

type cpuUsage struct {
	userUsec    int64
	systemUsec  int64
	runtimeUsec int64
	maxRSSKb    int64
}

type childUsageSample struct {
	startUsage cpuUsage
	maxRSSKb   int64
}

type execveGuard struct {
	path uintptr
	argv uintptr
	envp uintptr
}

func (guard execveGuard) enabled() bool {
	return guard.path != 0 && guard.argv != 0 && guard.envp != 0
}

func main() {
	opts, err := parseOptions(os.Args[1:])
	if err != nil {
		_, _ = fmt.Fprintf(os.Stderr, "loj-secure-exec: %v\n", err)
		os.Exit(127)
	}
	if len(opts.command) == 0 {
		_, _ = fmt.Fprintln(os.Stderr, "usage: loj-secure-exec -- command [args...]")
		os.Exit(127)
	}

	if opts.child {
		if err := runChild(opts); err != nil {
			_, _ = fmt.Fprintf(os.Stderr, "loj-secure-exec: %v\n", err)
			os.Exit(127)
		}
		return
	}

	exitCode, err := runSupervisor(opts)
	if err != nil {
		_, _ = fmt.Fprintf(os.Stderr, "loj-secure-exec: %v\n", err)
		os.Exit(127)
	}
	os.Exit(exitCode)
}

func parseOptions(args []string) (options, error) {
	opts := options{}
	for len(args) > 0 {
		arg := args[0]
		if arg == "--" {
			opts.command = args[1:]
			break
		}
		switch {
		case arg == "--uid":
			if len(args) < 2 {
				return options{}, fmt.Errorf("--uid requires a value")
			}
			value, err := parseUint32(args[1])
			if err != nil {
				return options{}, fmt.Errorf("invalid --uid: %w", err)
			}
			opts.uid = value
			args = args[2:]
		case strings.HasPrefix(arg, "--uid="):
			value, err := parseUint32(strings.TrimPrefix(arg, "--uid="))
			if err != nil {
				return options{}, fmt.Errorf("invalid --uid: %w", err)
			}
			opts.uid = value
			args = args[1:]
		case arg == "--gid":
			if len(args) < 2 {
				return options{}, fmt.Errorf("--gid requires a value")
			}
			value, err := parseUint32(args[1])
			if err != nil {
				return options{}, fmt.Errorf("invalid --gid: %w", err)
			}
			opts.gid = value
			args = args[2:]
		case strings.HasPrefix(arg, "--gid="):
			value, err := parseUint32(strings.TrimPrefix(arg, "--gid="))
			if err != nil {
				return options{}, fmt.Errorf("invalid --gid: %w", err)
			}
			opts.gid = value
			args = args[1:]
		case arg == "--work-dir":
			if len(args) < 2 {
				return options{}, fmt.Errorf("--work-dir requires a value")
			}
			opts.workDir = args[1]
			args = args[2:]
		case strings.HasPrefix(arg, "--work-dir="):
			opts.workDir = strings.TrimPrefix(arg, "--work-dir=")
			args = args[1:]
		case arg == "--seccomp-policy":
			if len(args) < 2 {
				return options{}, fmt.Errorf("--seccomp-policy requires a value")
			}
			opts.policy = args[1]
			args = args[2:]
		case strings.HasPrefix(arg, "--seccomp-policy="):
			opts.policy = strings.TrimPrefix(arg, "--seccomp-policy=")
			args = args[1:]
		case arg == "--rlimit-fsize":
			if len(args) < 2 {
				return options{}, fmt.Errorf("--rlimit-fsize requires a value")
			}
			value, err := parseUint64(args[1])
			if err != nil {
				return options{}, fmt.Errorf("invalid --rlimit-fsize: %w", err)
			}
			opts.rlimitFsize = value
			args = args[2:]
		case strings.HasPrefix(arg, "--rlimit-fsize="):
			value, err := parseUint64(strings.TrimPrefix(arg, "--rlimit-fsize="))
			if err != nil {
				return options{}, fmt.Errorf("invalid --rlimit-fsize: %w", err)
			}
			opts.rlimitFsize = value
			args = args[1:]
		case arg == "--rlimit-nofile":
			if len(args) < 2 {
				return options{}, fmt.Errorf("--rlimit-nofile requires a value")
			}
			value, err := parseUint64(args[1])
			if err != nil {
				return options{}, fmt.Errorf("invalid --rlimit-nofile: %w", err)
			}
			opts.rlimitNofile = value
			args = args[2:]
		case strings.HasPrefix(arg, "--rlimit-nofile="):
			value, err := parseUint64(strings.TrimPrefix(arg, "--rlimit-nofile="))
			if err != nil {
				return options{}, fmt.Errorf("invalid --rlimit-nofile: %w", err)
			}
			opts.rlimitNofile = value
			args = args[1:]
		case arg == "--rlimit-cpu":
			if len(args) < 2 {
				return options{}, fmt.Errorf("--rlimit-cpu requires a value")
			}
			value, err := parseUint64(args[1])
			if err != nil {
				return options{}, fmt.Errorf("invalid --rlimit-cpu: %w", err)
			}
			opts.rlimitCPU = value
			args = args[2:]
		case strings.HasPrefix(arg, "--rlimit-cpu="):
			value, err := parseUint64(strings.TrimPrefix(arg, "--rlimit-cpu="))
			if err != nil {
				return options{}, fmt.Errorf("invalid --rlimit-cpu: %w", err)
			}
			opts.rlimitCPU = value
			args = args[1:]
		case arg == "--cpu-time-limit-ms":
			if len(args) < 2 {
				return options{}, fmt.Errorf("--cpu-time-limit-ms requires a value")
			}
			value, err := parseUint64(args[1])
			if err != nil {
				return options{}, fmt.Errorf("invalid --cpu-time-limit-ms: %w", err)
			}
			opts.cpuLimitMs = value
			args = args[2:]
		case strings.HasPrefix(arg, "--cpu-time-limit-ms="):
			value, err := parseUint64(strings.TrimPrefix(arg, "--cpu-time-limit-ms="))
			if err != nil {
				return options{}, fmt.Errorf("invalid --cpu-time-limit-ms: %w", err)
			}
			opts.cpuLimitMs = value
			args = args[1:]
		case arg == "--target-cgroup-procs":
			if len(args) < 2 {
				return options{}, fmt.Errorf("--target-cgroup-procs requires a value")
			}
			opts.targetCgroupProcs = args[1]
			args = args[2:]
		case strings.HasPrefix(arg, "--target-cgroup-procs="):
			opts.targetCgroupProcs = strings.TrimPrefix(arg, "--target-cgroup-procs=")
			args = args[1:]
		case arg == "--sandbox-child":
			opts.child = true
			args = args[1:]
		default:
			return options{}, fmt.Errorf("unknown option %s", arg)
		}
	}
	if opts.uid == 0 || opts.gid == 0 {
		return options{}, fmt.Errorf("non-zero --uid and --gid are required")
	}
	if strings.TrimSpace(opts.workDir) == "" {
		return options{}, fmt.Errorf("--work-dir is required")
	}
	if opts.policy == "" {
		opts.policy = "runtime"
	}
	switch opts.policy {
	case "none", "compile", "runtime":
	default:
		return options{}, fmt.Errorf("unsupported --seccomp-policy %q", opts.policy)
	}
	return opts, nil
}

func parseUint32(value string) (uint32, error) {
	parsed, err := strconv.ParseUint(value, 10, 32)
	if err != nil {
		return 0, err
	}
	return uint32(parsed), nil
}

func parseUint64(value string) (uint64, error) {
	return strconv.ParseUint(value, 10, 64)
}

func runSupervisor(opts options) (int, error) {
	var targetCgroupProcsFile *os.File
	if opts.targetCgroupProcs != "" {
		file, err := os.OpenFile(opts.targetCgroupProcs, os.O_WRONLY, 0)
		if err != nil {
			return 127, fmt.Errorf("open target cgroup: %w", err)
		}
		targetCgroupProcsFile = file
	}

	if err := prepareSandbox(opts); err != nil {
		closeUsagePipe(targetCgroupProcsFile)
		return 127, err
	}

	// Keep mount setup in the initial root process, then run the target through
	// a child that drops privileges and installs seccomp immediately before exec.
	command := exec.Command(os.Args[0], childArgs(opts)...)
	command.Stdin = os.Stdin
	command.Stdout = os.Stdout
	command.Stderr = os.Stderr
	command.Env = os.Environ()
	command.Dir = opts.workDir
	extraFiles := make([]*os.File, 0, 2)
	if targetCgroupProcsFile != nil {
		command.Env, extraFiles = appendExtraFile(command.Env, extraFiles, targetCgroupFDEnv, targetCgroupProcsFile)
	}

	usageToken := os.Getenv(usageTokenEnv)
	usageEnabled := os.Getenv(usageTrailerEnv) == "1" && usageToken != ""
	var usageStartReader *os.File
	var usageStartWriter *os.File
	if usageEnabled {
		reader, writer, err := os.Pipe()
		if err != nil {
			closeUsagePipe(targetCgroupProcsFile)
			return 127, fmt.Errorf("create usage pipe: %w", err)
		}
		usageStartReader = reader
		usageStartWriter = writer
		command.Env, extraFiles = appendExtraFile(command.Env, extraFiles, usageStartFDEnv, usageStartWriter)
	}
	command.ExtraFiles = extraFiles

	if err := command.Start(); err != nil {
		closeUsagePipe(targetCgroupProcsFile, usageStartReader, usageStartWriter)
		return 127, fmt.Errorf("start sandbox child: %w", err)
	}
	if targetCgroupProcsFile != nil {
		_ = targetCgroupProcsFile.Close()
		targetCgroupProcsFile = nil
	}
	if usageStartWriter != nil {
		_ = usageStartWriter.Close()
		usageStartWriter = nil
	}
	var usageSampleDone chan childUsageSample
	if usageEnabled {
		usageSampleDone = make(chan childUsageSample, 1)
		go func() {
			usageSampleDone <- sampleChildUsage(command.Process.Pid, usageStartReader)
		}()
	}

	if err := dropPrivileges(opts.uid, opts.gid); err != nil {
		_ = command.Process.Kill()
		_ = command.Wait()
		closeUsagePipe(targetCgroupProcsFile, usageStartReader, usageStartWriter)
		return 127, err
	}

	waitErr := command.Wait()
	if usageEnabled {
		usageSample := <-usageSampleDone
		total := usageFromProcessState(command.ProcessState)
		target := subtractUsage(total, usageSample.startUsage)
		target.maxRSSKb = usageSample.maxRSSKb
		cpuExceeded := opts.cpuLimitMs > 0 && uint64(target.runtimeUsec) > opts.cpuLimitMs*1000
		writeUsageTrailer(os.Stderr, target, cpuExceeded, usageToken)
	}
	closeUsagePipe(usageStartReader, usageStartWriter)
	return exitCodeFromWaitError(waitErr), nil
}

func appendExtraFile(env []string, extraFiles []*os.File, envName string, file *os.File) ([]string, []*os.File) {
	fd := 3 + len(extraFiles)
	extraFiles = append(extraFiles, file)
	env = append(env, envName+"="+strconv.Itoa(fd))
	return env, extraFiles
}

func childArgs(opts options) []string {
	args := []string{
		"--sandbox-child",
		"--uid=" + strconv.FormatUint(uint64(opts.uid), 10),
		"--gid=" + strconv.FormatUint(uint64(opts.gid), 10),
		"--work-dir=" + opts.workDir,
		"--seccomp-policy=" + opts.policy,
	}
	if opts.rlimitFsize > 0 {
		args = append(args, "--rlimit-fsize="+strconv.FormatUint(opts.rlimitFsize, 10))
	}
	if opts.rlimitNofile > 0 {
		args = append(args, "--rlimit-nofile="+strconv.FormatUint(opts.rlimitNofile, 10))
	}
	if opts.rlimitCPU > 0 {
		args = append(args, "--rlimit-cpu="+strconv.FormatUint(opts.rlimitCPU, 10))
	}
	if opts.cpuLimitMs > 0 {
		args = append(args, "--cpu-time-limit-ms="+strconv.FormatUint(opts.cpuLimitMs, 10))
	}
	args = append(args, "--")
	return append(args, opts.command...)
}

func runChild(opts options) error {
	runtime.LockOSThread()

	if err := os.Chdir(opts.workDir); err != nil {
		return fmt.Errorf("chdir work dir: %w", err)
	}
	if err := applyRlimits(opts); err != nil {
		return err
	}
	if err := hardenBaseProcess(); err != nil {
		return err
	}

	binary, err := exec.LookPath(opts.command[0])
	if err != nil {
		return err
	}

	binaryPtr, argvPtrs, envPtrs, guard, err := prepareExecve(binary, opts.command, targetEnvironment(os.Environ()))
	if err != nil {
		return err
	}

	if err := dropPrivileges(opts.uid, opts.gid); err != nil {
		return err
	}

	if os.Getenv("LOJ_SECURE_EXEC_SECCOMP") != "0" && opts.policy != "none" {
		switch opts.policy {
		case "runtime":
			if err := installRuntimeExecGuardFilter(guard); err != nil {
				return err
			}
		default:
			if err := installSeccompFilter(opts.policy); err != nil {
				return err
			}
		}
	}

	if err := moveToTargetCgroupIfRequested(); err != nil {
		return err
	}

	if err := emitUsageStartIfRequested(); err != nil {
		return err
	}

	if err := rawExecve(binary, binaryPtr, argvPtrs, envPtrs, guard); err != nil {
		return err
	}
	return nil
}

func targetEnvironment(env []string) []string {
	filtered := env[:0]
	for _, item := range env {
		if strings.HasPrefix(item, usageStartFDEnv+"=") ||
			strings.HasPrefix(item, targetCgroupFDEnv+"=") ||
			strings.HasPrefix(item, usageTokenEnv+"=") ||
			strings.HasPrefix(item, usageTrailerEnv+"=") {
			continue
		}
		filtered = append(filtered, item)
	}
	return filtered
}

func moveToTargetCgroupIfRequested() error {
	value := os.Getenv(targetCgroupFDEnv)
	if value == "" {
		return nil
	}
	fd, err := strconv.Atoi(value)
	if err != nil {
		return fmt.Errorf("invalid %s: %w", targetCgroupFDEnv, err)
	}
	file := os.NewFile(uintptr(fd), "loj-secure-exec-target-cgroup")
	if file == nil {
		return fmt.Errorf("open target cgroup fd %d", fd)
	}
	_, writeErr := fmt.Fprintf(file, "%d\n", os.Getpid())
	closeErr := file.Close()
	if writeErr != nil {
		return fmt.Errorf("move to target cgroup: %w", writeErr)
	}
	if closeErr != nil {
		return fmt.Errorf("close target cgroup fd: %w", closeErr)
	}
	return nil
}

func applyRlimits(opts options) error {
	if opts.rlimitFsize > 0 {
		if err := syscall.Setrlimit(syscall.RLIMIT_FSIZE, &syscall.Rlimit{Cur: opts.rlimitFsize, Max: opts.rlimitFsize}); err != nil {
			return fmt.Errorf("set rlimit fsize: %w", err)
		}
	}
	if opts.rlimitNofile > 0 {
		if err := syscall.Setrlimit(syscall.RLIMIT_NOFILE, &syscall.Rlimit{Cur: opts.rlimitNofile, Max: opts.rlimitNofile}); err != nil {
			return fmt.Errorf("set rlimit nofile: %w", err)
		}
	}
	if opts.rlimitCPU > 0 {
		if err := syscall.Setrlimit(syscall.RLIMIT_CPU, &syscall.Rlimit{Cur: opts.rlimitCPU, Max: opts.rlimitCPU}); err != nil {
			return fmt.Errorf("set rlimit cpu: %w", err)
		}
	}
	return nil
}

func prepareExecve(binary string, argv []string, env []string) (*byte, []*byte, []*byte, execveGuard, error) {
	binaryPtr, err := syscall.BytePtrFromString(binary)
	if err != nil {
		return nil, nil, nil, execveGuard{}, fmt.Errorf("prepare exec path: %w", err)
	}
	argvPtrs, err := syscall.SlicePtrFromStrings(argv)
	if err != nil {
		return nil, nil, nil, execveGuard{}, fmt.Errorf("prepare exec argv: %w", err)
	}
	envPtrs, err := syscall.SlicePtrFromStrings(env)
	if err != nil {
		return nil, nil, nil, execveGuard{}, fmt.Errorf("prepare exec env: %w", err)
	}
	if len(argvPtrs) == 0 || len(envPtrs) == 0 {
		return nil, nil, nil, execveGuard{}, fmt.Errorf("prepare exec vectors")
	}
	guard := execveGuard{
		path: uintptr(unsafe.Pointer(binaryPtr)),
		argv: uintptr(unsafe.Pointer(&argvPtrs[0])),
		envp: uintptr(unsafe.Pointer(&envPtrs[0])),
	}
	return binaryPtr, argvPtrs, envPtrs, guard, nil
}

func rawExecve(binary string, binaryPtr *byte, argvPtrs []*byte, envPtrs []*byte, guard execveGuard) error {
	_, _, errno := syscall.RawSyscall(syscall.SYS_EXECVE, guard.path, guard.argv, guard.envp)
	runtime.KeepAlive(binaryPtr)
	runtime.KeepAlive(argvPtrs)
	runtime.KeepAlive(envPtrs)
	if errno != 0 {
		return fmt.Errorf("exec %s: %w", binary, errno)
	}
	return nil
}

func emitUsageStartIfRequested() error {
	value := os.Getenv(usageStartFDEnv)
	if value == "" {
		return nil
	}
	fd, err := strconv.Atoi(value)
	if err != nil {
		return fmt.Errorf("invalid %s: %w", usageStartFDEnv, err)
	}
	usage, err := currentSelfUsage()
	if err != nil {
		return err
	}
	file := os.NewFile(uintptr(fd), "loj-secure-exec-usage-start")
	if file == nil {
		return fmt.Errorf("open usage start fd %d", fd)
	}
	_, writeErr := fmt.Fprintf(file, "%d %d %d\n", usage.userUsec, usage.systemUsec, usage.maxRSSKb)
	closeErr := file.Close()
	if writeErr != nil {
		return fmt.Errorf("write usage start: %w", writeErr)
	}
	if closeErr != nil {
		return fmt.Errorf("close usage start: %w", closeErr)
	}
	return nil
}

func currentSelfUsage() (cpuUsage, error) {
	var usage syscall.Rusage
	if err := syscall.Getrusage(syscall.RUSAGE_SELF, &usage); err != nil {
		return cpuUsage{}, fmt.Errorf("get self rusage: %w", err)
	}
	return usageFromRusage(&usage), nil
}

func usageFromProcessState(state *os.ProcessState) cpuUsage {
	if state == nil {
		return cpuUsage{}
	}
	usage, ok := state.SysUsage().(*syscall.Rusage)
	if !ok || usage == nil {
		return cpuUsage{}
	}
	return usageFromRusage(usage)
}

func usageFromRusage(usage *syscall.Rusage) cpuUsage {
	userUsec := usage.Utime.Sec*1_000_000 + int64(usage.Utime.Usec)
	systemUsec := usage.Stime.Sec*1_000_000 + int64(usage.Stime.Usec)
	return cpuUsage{
		userUsec:    userUsec,
		systemUsec:  systemUsec,
		runtimeUsec: userUsec + systemUsec,
		maxRSSKb:    usage.Maxrss,
	}
}

func readUsageStart(file *os.File) (cpuUsage, error) {
	if file == nil {
		return cpuUsage{}, nil
	}
	buffer := make([]byte, 128)
	n, readErr := file.Read(buffer)
	if readErr != nil && n == 0 {
		return cpuUsage{}, readErr
	}
	return parseUsageStart(string(buffer[:n]))
}

func sampleChildUsage(pid int, usageStartReader *os.File) childUsageSample {
	sample := childUsageSample{}
	startUsage, err := readUsageStart(usageStartReader)
	if err == nil {
		sample.startUsage = startUsage
	}

	fastSamplingDeadline := time.Now().Add(20 * time.Millisecond)
	for {
		name, vmHWMKb, err := readProcStatusMemory(pid)
		if err != nil {
			return sample
		}
		if name != "" && name != "loj-secure-exec" && vmHWMKb > sample.maxRSSKb {
			sample.maxRSSKb = vmHWMKb
		}
		if time.Now().Before(fastSamplingDeadline) {
			time.Sleep(100 * time.Microsecond)
		} else {
			time.Sleep(time.Millisecond)
		}
	}
}

func readProcStatusMemory(pid int) (string, int64, error) {
	content, err := os.ReadFile(filepath.Join("/proc", strconv.Itoa(pid), "status"))
	if err != nil {
		return "", 0, err
	}

	name := ""
	vmHWMKb := int64(0)
	for _, line := range strings.Split(string(content), "\n") {
		switch {
		case strings.HasPrefix(line, "Name:"):
			name = strings.TrimSpace(strings.TrimPrefix(line, "Name:"))
		case strings.HasPrefix(line, "VmHWM:"):
			fields := strings.Fields(line)
			if len(fields) >= 2 {
				if value, err := strconv.ParseInt(fields[1], 10, 64); err == nil {
					vmHWMKb = value
				}
			}
		}
	}
	return name, vmHWMKb, nil
}

func parseUsageStart(value string) (cpuUsage, error) {
	fields := strings.Fields(value)
	if len(fields) < 2 {
		return cpuUsage{}, fmt.Errorf("usage start payload is incomplete")
	}
	userUsec, err := strconv.ParseInt(fields[0], 10, 64)
	if err != nil {
		return cpuUsage{}, err
	}
	systemUsec, err := strconv.ParseInt(fields[1], 10, 64)
	if err != nil {
		return cpuUsage{}, err
	}
	maxRSSKb := int64(0)
	if len(fields) >= 3 {
		maxRSSKb, _ = strconv.ParseInt(fields[2], 10, 64)
	}
	return cpuUsage{
		userUsec:    userUsec,
		systemUsec:  systemUsec,
		runtimeUsec: userUsec + systemUsec,
		maxRSSKb:    maxRSSKb,
	}, nil
}

func subtractUsage(total cpuUsage, start cpuUsage) cpuUsage {
	userUsec := total.userUsec - start.userUsec
	if userUsec < 0 {
		userUsec = 0
	}
	systemUsec := total.systemUsec - start.systemUsec
	if systemUsec < 0 {
		systemUsec = 0
	}
	return cpuUsage{
		userUsec:    userUsec,
		systemUsec:  systemUsec,
		runtimeUsec: userUsec + systemUsec,
		maxRSSKb:    total.maxRSSKb,
	}
}

func writeUsageTrailer(file *os.File, usage cpuUsage, cpuExceeded bool, token string) {
	if file == nil {
		return
	}
	exceeded := "0"
	if cpuExceeded {
		exceeded = "1"
	}
	_, _ = fmt.Fprintf(
		file,
		"\n%s token=%s runtime_usec=%d user_usec=%d system_usec=%d maxrss_kb=%d cpu_exceeded=%s\n",
		usageTrailerMark,
		token,
		usage.runtimeUsec,
		usage.userUsec,
		usage.systemUsec,
		usage.maxRSSKb,
		exceeded,
	)
}

func closeUsagePipe(files ...*os.File) {
	for _, file := range files {
		if file != nil {
			_ = file.Close()
		}
	}
}

func prepareSandbox(opts options) error {
	if os.Geteuid() != 0 {
		return fmt.Errorf("sandbox setup must start as root")
	}
	workDir, err := filepath.Abs(opts.workDir)
	if err != nil {
		return fmt.Errorf("resolve work dir: %w", err)
	}
	if _, err := os.Stat(workDir); err != nil {
		return fmt.Errorf("stat work dir: %w", err)
	}
	if _, _, errno := syscall.Syscall6(syscall.SYS_PRCTL, prSetDumpable, 0, 0, 0, 0, 0); errno != 0 {
		return fmt.Errorf("set dumpable=0 before sandbox setup: %w", errno)
	}
	if err := syscall.Mount("", "/", "", syscall.MS_REC|syscall.MS_PRIVATE, ""); err != nil {
		return fmt.Errorf("make mounts private: %w", err)
	}
	if err := bindMount(workDir, workDir); err != nil {
		return err
	}
	if err := remountRootReadOnly(); err != nil {
		return err
	}
	if err := remountWorkDirWritable(workDir); err != nil {
		return err
	}
	if err := mountTmpfs("/tmp", "mode=1777,size=64m"); err != nil {
		return err
	}
	if err := mountTmpfs("/dev/shm", "mode=1777,size=64m"); err != nil {
		return err
	}
	if err := mountProc(); err != nil {
		return err
	}
	if err := hidePath("/proc/sys"); err != nil {
		return err
	}
	if err := hidePath("/proc/irq"); err != nil {
		return err
	}
	if err := hidePath("/proc/bus"); err != nil {
		return err
	}
	if err := hidePath("/proc/fs"); err != nil {
		return err
	}
	if err := hideFile("/proc/kcore"); err != nil {
		return err
	}
	if err := hidePath("/sys/fs/cgroup"); err != nil {
		return err
	}
	if err := hidePath("/var/lib/loj/testcase-cache"); err != nil {
		return err
	}
	if err := hidePath("/run/secrets"); err != nil {
		return err
	}
	if err := hidePath("/var/run/secrets"); err != nil {
		return err
	}
	if err := os.Chdir(workDir); err != nil {
		return fmt.Errorf("chdir work dir: %w", err)
	}
	return nil
}

func bindMount(source string, target string) error {
	if err := syscall.Mount(source, target, "", syscall.MS_BIND|syscall.MS_REC, ""); err != nil {
		return fmt.Errorf("bind mount %s on %s: %w", source, target, err)
	}
	return nil
}

func remountRootReadOnly() error {
	if err := syscall.Mount("/", "/", "", syscall.MS_BIND|syscall.MS_REC, ""); err != nil {
		return fmt.Errorf("bind root before remount: %w", err)
	}
	flags := uintptr(syscall.MS_BIND | syscall.MS_REC | syscall.MS_REMOUNT | syscall.MS_RDONLY)
	if err := syscall.Mount("", "/", "", flags, ""); err != nil {
		return fmt.Errorf("remount root read-only: %w", err)
	}
	return nil
}

func remountWorkDirWritable(path string) error {
	flags := uintptr(syscall.MS_BIND | syscall.MS_REMOUNT | syscall.MS_NOSUID | syscall.MS_NODEV)
	if err := syscall.Mount("", path, "", flags, ""); err != nil {
		return fmt.Errorf("remount work dir writable: %w", err)
	}
	return nil
}

func mountTmpfs(path string, options string) error {
	if _, err := os.Stat(path); err != nil {
		if os.IsNotExist(err) {
			return nil
		}
		return fmt.Errorf("stat %s: %w", path, err)
	}
	if err := syscall.Mount("tmpfs", path, "tmpfs", syscall.MS_NOSUID|syscall.MS_NODEV, options); err != nil {
		return fmt.Errorf("mount tmpfs on %s: %w", path, err)
	}
	return nil
}

func mountProc() error {
	if _, err := os.Stat("/proc"); err != nil {
		if os.IsNotExist(err) {
			return nil
		}
		return fmt.Errorf("stat /proc: %w", err)
	}
	if err := syscall.Mount("proc", "/proc", "proc", syscall.MS_NOSUID|syscall.MS_NODEV|syscall.MS_NOEXEC, "hidepid=2"); err != nil {
		return fmt.Errorf("mount sandbox /proc: %w", err)
	}
	return nil
}

func hidePath(path string) error {
	if _, err := os.Stat(path); err != nil {
		if os.IsNotExist(err) {
			return nil
		}
		return fmt.Errorf("stat %s: %w", path, err)
	}
	if err := syscall.Mount("tmpfs", path, "tmpfs", syscall.MS_NOSUID|syscall.MS_NODEV|syscall.MS_NOEXEC, "mode=0555,size=4k"); err != nil {
		return fmt.Errorf("hide %s: %w", path, err)
	}
	return nil
}

func hideFile(path string) error {
	info, err := os.Stat(path)
	if err != nil {
		if os.IsNotExist(err) {
			return nil
		}
		return fmt.Errorf("stat %s: %w", path, err)
	}
	if info.IsDir() {
		return hidePath(path)
	}
	if err := syscall.Mount("/dev/null", path, "", syscall.MS_BIND, ""); err != nil {
		return fmt.Errorf("hide %s: %w", path, err)
	}
	return nil
}

func dropPrivileges(uid uint32, gid uint32) error {
	if err := syscall.Setgroups([]int{}); err != nil {
		return fmt.Errorf("clear supplementary groups: %w", err)
	}
	if err := syscall.Setgid(int(gid)); err != nil {
		return fmt.Errorf("setgid %d: %w", gid, err)
	}
	if err := syscall.Setuid(int(uid)); err != nil {
		return fmt.Errorf("setuid %d: %w", uid, err)
	}
	if os.Geteuid() != int(uid) || os.Getegid() != int(gid) {
		return fmt.Errorf("failed to drop privileges to %d:%d", uid, gid)
	}
	return nil
}

func hardenBaseProcess() error {
	if _, _, errno := syscall.Syscall6(syscall.SYS_PRCTL, prSetDumpable, 0, 0, 0, 0, 0); errno != 0 {
		return fmt.Errorf("set dumpable=0: %w", errno)
	}
	if _, _, errno := syscall.Syscall6(syscall.SYS_PRCTL, prSetNoNewPrivs, 1, 0, 0, 0, 0); errno != 0 {
		return fmt.Errorf("set no_new_privs: %w", errno)
	}
	return nil
}

func installSeccompFilter(policy string) error {
	if runtime.GOARCH != "amd64" {
		return fmt.Errorf("seccomp filter currently supports linux/amd64 only, got %s", runtime.GOARCH)
	}
	switch policy {
	case "compile":
		return installAllowlistFilter(compileAllowedSyscalls, false, execveGuard{})
	case "runtime":
		return fmt.Errorf("runtime seccomp requires an exec guard")
	default:
		return fmt.Errorf("unsupported seccomp policy %q", policy)
	}
}

func installRuntimeExecGuardFilter(guard execveGuard) error {
	if runtime.GOARCH != "amd64" {
		return fmt.Errorf("seccomp exec guard currently supports linux/amd64 only, got %s", runtime.GOARCH)
	}
	if !guard.enabled() {
		return fmt.Errorf("seccomp exec guard was not initialized")
	}
	return installAllowlistFilter(runtimeAllowedSyscalls, true, guard)
}

func installAllowlistFilter(allowedSyscalls []uint32, threadOnlyClone bool, guard execveGuard) error {
	filters := buildAllowlistFilter(allowedSyscalls, threadOnlyClone, guard)
	return installSockFilter(filters)
}

func buildAllowlistFilter(allowedSyscalls []uint32, threadOnlyClone bool, guard execveGuard) []syscall.SockFilter {
	filters := []syscall.SockFilter{
		stmt(bpfLd|bpfW|bpfAbs, seccompDataArchOffset),
		jump(bpfJmp|bpfJeq|bpfK, auditArchX86_64, 1, 0),
		stmt(bpfRet|bpfK, seccompRetKillProcess),
		stmt(bpfLd|bpfW|bpfAbs, seccompDataNrOffset),
	}
	if threadOnlyClone {
		filters = append(filters,
			jump(bpfJmp|bpfJeq|bpfK, clone3Syscall, 0, 1),
			stmt(bpfRet|bpfK, seccompRetErrno|uint32(syscall.ENOSYS)),
		)
	}
	if guard.enabled() {
		filters = appendExecveGuard(filters, guard)
		filters = appendExecveatDeny(filters)
	}
	for _, syscallNumber := range allowedSyscalls {
		if threadOnlyClone && (syscallNumber == cloneSyscall || syscallNumber == clone3Syscall) {
			continue
		}
		if guard.enabled() && (syscallNumber == execveSyscall || syscallNumber == execveatSyscall) {
			continue
		}
		filters = append(filters,
			jump(bpfJmp|bpfJeq|bpfK, syscallNumber, 0, 1),
			stmt(bpfRet|bpfK, seccompRetAllow),
		)
	}
	if threadOnlyClone {
		filters = append(filters,
			jump(bpfJmp|bpfJeq|bpfK, cloneSyscall, 0, 5),
			stmt(bpfLd|bpfW|bpfAbs, seccompDataArg0Offset),
			stmt(bpfAlu|bpfAnd|bpfK, cloneThread),
			jump(bpfJmp|bpfJeq|bpfK, cloneThread, 0, 1),
			stmt(bpfRet|bpfK, seccompRetAllow),
			stmt(bpfRet|bpfK, seccompRetErrno|uint32(syscall.EPERM)),
		)
	}
	filters = append(filters, stmt(bpfRet|bpfK, seccompRetErrno|uint32(syscall.EPERM)))
	return filters
}

func appendExecveGuard(filters []syscall.SockFilter, guard execveGuard) []syscall.SockFilter {
	// Allow exactly the raw execve prepared by loj-secure-exec. After the
	// process image changes, later execve calls cannot reproduce these vector
	// pointers without knowing the launcher's previous address space.
	const blockLen = 14
	filters = append(filters,
		jump(bpfJmp|bpfJeq|bpfK, execveSyscall, 0, blockLen),
	)
	return appendPointerTripleGuard(filters, guard.path, guard.argv, guard.envp)
}

func appendPointerTripleGuard(filters []syscall.SockFilter, path uintptr, argv uintptr, envp uintptr) []syscall.SockFilter {
	values := []struct {
		offset uint32
		value  uintptr
	}{
		{offset: seccompDataArg0Offset, value: path},
		{offset: seccompDataArg1Offset, value: argv},
		{offset: seccompDataArg2Offset, value: envp},
	}
	for index, item := range values {
		remainingPairs := len(values) - index - 1
		lowFailJump := uint8(remainingPairs*4 + 3)
		highFailJump := uint8(remainingPairs*4 + 1)
		low, high := splitUintptr(item.value)
		filters = append(filters,
			stmt(bpfLd|bpfW|bpfAbs, item.offset),
			jump(bpfJmp|bpfJeq|bpfK, low, 0, lowFailJump),
			stmt(bpfLd|bpfW|bpfAbs, item.offset+4),
			jump(bpfJmp|bpfJeq|bpfK, high, 0, highFailJump),
		)
	}
	filters = append(filters,
		stmt(bpfRet|bpfK, seccompRetAllow),
		stmt(bpfRet|bpfK, seccompRetErrno|uint32(syscall.EPERM)),
	)
	return filters
}

func appendExecveatDeny(filters []syscall.SockFilter) []syscall.SockFilter {
	return append(filters,
		jump(bpfJmp|bpfJeq|bpfK, execveatSyscall, 0, 1),
		stmt(bpfRet|bpfK, seccompRetErrno|uint32(syscall.EPERM)),
	)
}

func splitUintptr(value uintptr) (uint32, uint32) {
	raw := uint64(value)
	return uint32(raw & 0xffffffff), uint32(raw >> 32)
}

func installSockFilter(filters []syscall.SockFilter) error {
	if len(filters) == 0 {
		return fmt.Errorf("empty seccomp filter")
	}
	program := syscall.SockFprog{
		Len:    uint16(len(filters)),
		Filter: &filters[0],
	}

	if _, _, errno := syscall.Syscall6(
		syscall.SYS_PRCTL,
		prSetSeccomp,
		seccompModeFilter,
		uintptr(unsafe.Pointer(&program)),
		0,
		0,
		0,
	); errno != 0 {
		return fmt.Errorf("install seccomp filter: %w", errno)
	}
	return nil
}

func exitCodeFromWaitError(err error) int {
	if err == nil {
		return 0
	}
	if exitErr, ok := err.(*exec.ExitError); ok {
		if status, ok := exitErr.Sys().(syscall.WaitStatus); ok {
			if status.Exited() {
				return status.ExitStatus()
			}
			if status.Signaled() {
				return 128 + int(status.Signal())
			}
		}
	}
	return 127
}

func appendUniqueSyscalls(base []uint32, extra []uint32) []uint32 {
	seen := make(map[uint32]struct{}, len(base)+len(extra))
	combined := make([]uint32, 0, len(base)+len(extra))
	for _, syscallNumber := range base {
		if _, ok := seen[syscallNumber]; ok {
			continue
		}
		seen[syscallNumber] = struct{}{}
		combined = append(combined, syscallNumber)
	}
	for _, syscallNumber := range extra {
		if _, ok := seen[syscallNumber]; ok {
			continue
		}
		seen[syscallNumber] = struct{}{}
		combined = append(combined, syscallNumber)
	}
	return combined
}

func stmt(code uint16, k uint32) syscall.SockFilter {
	return syscall.SockFilter{Code: code, K: k}
}

func jump(code uint16, k uint32, jt uint8, jf uint8) syscall.SockFilter {
	return syscall.SockFilter{Code: code, K: k, Jt: jt, Jf: jf}
}
