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
	"unsafe"
)

const (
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

	cloneSyscall  = 56
	clone3Syscall = 435
	cloneThread   = 0x00010000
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
	59,  // execve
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
	uid     uint32
	gid     uint32
	workDir string
	policy  string
	command []string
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

	if err := prepareSandbox(opts); err != nil {
		_, _ = fmt.Fprintf(os.Stderr, "loj-secure-exec: %v\n", err)
		os.Exit(127)
	}
	if err := dropPrivileges(opts.uid, opts.gid); err != nil {
		_, _ = fmt.Fprintf(os.Stderr, "loj-secure-exec: %v\n", err)
		os.Exit(127)
	}
	if err := hardenProcess(opts.policy); err != nil {
		_, _ = fmt.Fprintf(os.Stderr, "loj-secure-exec: %v\n", err)
		os.Exit(127)
	}

	binary, err := exec.LookPath(opts.command[0])
	if err != nil {
		_, _ = fmt.Fprintf(os.Stderr, "loj-secure-exec: %v\n", err)
		os.Exit(127)
	}

	if err := syscall.Exec(binary, opts.command, os.Environ()); err != nil {
		_, _ = fmt.Fprintf(os.Stderr, "loj-secure-exec: exec %s: %v\n", binary, err)
		os.Exit(127)
	}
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

func hardenProcess(policy string) error {
	if _, _, errno := syscall.Syscall6(syscall.SYS_PRCTL, prSetDumpable, 0, 0, 0, 0, 0); errno != 0 {
		return fmt.Errorf("set dumpable=0: %w", errno)
	}
	if _, _, errno := syscall.Syscall6(syscall.SYS_PRCTL, prSetNoNewPrivs, 1, 0, 0, 0, 0); errno != 0 {
		return fmt.Errorf("set no_new_privs: %w", errno)
	}
	if os.Getenv("LOJ_SECURE_EXEC_SECCOMP") == "0" || policy == "none" {
		return nil
	}
	return installSeccompFilter(policy)
}

func installSeccompFilter(policy string) error {
	if runtime.GOARCH != "amd64" {
		return fmt.Errorf("seccomp filter currently supports linux/amd64 only, got %s", runtime.GOARCH)
	}
	switch policy {
	case "compile":
		return installAllowlistFilter(compileAllowedSyscalls, false)
	case "runtime":
		return installAllowlistFilter(runtimeAllowedSyscalls, true)
	default:
		return fmt.Errorf("unsupported seccomp policy %q", policy)
	}
}

func installAllowlistFilter(allowedSyscalls []uint32, threadOnlyClone bool) error {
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
	for _, syscallNumber := range allowedSyscalls {
		if threadOnlyClone && (syscallNumber == cloneSyscall || syscallNumber == clone3Syscall) {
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

	return installSockFilter(filters)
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
