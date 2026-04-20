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

	seccompDataNrOffset   = 0
	seccompDataArchOffset = 4
)

var networkDeniedSyscalls = []uint32{
	41, // socket
	42, // connect
	43, // accept
	44, // sendto
	45, // recvfrom
	46, // sendmsg
	47, // recvmsg
	48, // shutdown
	49, // bind
	50, // listen
	51, // getsockname
	52, // getpeername
	53, // socketpair
	54, // setsockopt
	55, // getsockopt
}

var baseDeniedSyscalls = []uint32{
	101, // ptrace
	103, // syslog
	155, // pivot_root
	163, // acct
	161, // chroot
	165, // mount
	166, // umount2
	167, // swapon
	168, // swapoff
	169, // reboot
	172, // iopl
	173, // ioperm
	175, // init_module
	176, // delete_module
	246, // kexec_load
	248, // add_key
	249, // request_key
	250, // keyctl
	272, // unshare
	298, // perf_event_open
	303, // name_to_handle_at
	304, // open_by_handle_at
	308, // setns
	310, // process_vm_readv
	311, // process_vm_writev
	312, // kcmp
	313, // finit_module
	317, // seccomp
	320, // kexec_file_load
	321, // bpf
	323, // userfaultfd
	425, // io_uring_setup
	426, // io_uring_enter
	427, // io_uring_register
	428, // open_tree
	429, // move_mount
	430, // fsopen
	431, // fsconfig
	432, // fsmount
	433, // fspick
	438, // pidfd_getfd
	442, // mount_setattr
}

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
	deniedSyscalls := append([]uint32(nil), baseDeniedSyscalls...)
	if policy == "runtime" {
		deniedSyscalls = append(deniedSyscalls, networkDeniedSyscalls...)
	}
	filters := []syscall.SockFilter{
		stmt(bpfLd|bpfW|bpfAbs, seccompDataArchOffset),
		jump(bpfJmp|bpfJeq|bpfK, auditArchX86_64, 1, 0),
		stmt(bpfRet|bpfK, seccompRetKillProcess),
		stmt(bpfLd|bpfW|bpfAbs, seccompDataNrOffset),
	}
	for _, syscallNumber := range deniedSyscalls {
		filters = append(filters,
			jump(bpfJmp|bpfJeq|bpfK, syscallNumber, 0, 1),
			stmt(bpfRet|bpfK, seccompRetErrno|uint32(syscall.EPERM)),
		)
	}
	filters = append(filters, stmt(bpfRet|bpfK, seccompRetAllow))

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

func stmt(code uint16, k uint32) syscall.SockFilter {
	return syscall.SockFilter{Code: code, K: k}
}

func jump(code uint16, k uint32, jt uint8, jf uint8) syscall.SockFilter {
	return syscall.SockFilter{Code: code, K: k, Jt: jt, Jf: jf}
}
