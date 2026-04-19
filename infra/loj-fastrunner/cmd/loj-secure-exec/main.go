//go:build linux

package main

import (
	"fmt"
	"os"
	"os/exec"
	"runtime"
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

var deniedSyscalls = []uint32{
	101, // ptrace
	155, // pivot_root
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
	304, // open_by_handle_at
	308, // setns
	313, // finit_module
	317, // seccomp
	320, // kexec_file_load
	321, // bpf
	323, // userfaultfd
	428, // open_tree
	429, // move_mount
	430, // fsopen
	431, // fsconfig
	432, // fsmount
	433, // fspick
	438, // pidfd_getfd
	442, // mount_setattr
}

func main() {
	if len(os.Args) < 2 {
		_, _ = fmt.Fprintln(os.Stderr, "usage: loj-secure-exec -- command [args...]")
		os.Exit(127)
	}

	args := os.Args[1:]
	if args[0] == "--" {
		args = args[1:]
	}
	if len(args) == 0 {
		_, _ = fmt.Fprintln(os.Stderr, "usage: loj-secure-exec -- command [args...]")
		os.Exit(127)
	}

	if err := hardenProcess(); err != nil {
		_, _ = fmt.Fprintf(os.Stderr, "loj-secure-exec: %v\n", err)
		os.Exit(127)
	}

	binary, err := exec.LookPath(args[0])
	if err != nil {
		_, _ = fmt.Fprintf(os.Stderr, "loj-secure-exec: %v\n", err)
		os.Exit(127)
	}

	if err := syscall.Exec(binary, args, os.Environ()); err != nil {
		_, _ = fmt.Fprintf(os.Stderr, "loj-secure-exec: exec %s: %v\n", binary, err)
		os.Exit(127)
	}
}

func hardenProcess() error {
	if _, _, errno := syscall.Syscall6(syscall.SYS_PRCTL, prSetDumpable, 0, 0, 0, 0, 0); errno != 0 {
		return fmt.Errorf("set dumpable=0: %w", errno)
	}
	if _, _, errno := syscall.Syscall6(syscall.SYS_PRCTL, prSetNoNewPrivs, 1, 0, 0, 0, 0); errno != 0 {
		return fmt.Errorf("set no_new_privs: %w", errno)
	}
	if os.Getenv("LOJ_SECURE_EXEC_SECCOMP") == "0" {
		return nil
	}
	return installSeccompFilter()
}

func installSeccompFilter() error {
	if runtime.GOARCH != "amd64" {
		return fmt.Errorf("seccomp filter currently supports linux/amd64 only, got %s", runtime.GOARCH)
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
