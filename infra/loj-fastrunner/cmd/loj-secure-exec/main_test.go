//go:build linux

package main

import "testing"

func TestParseOptionsRequiresSandboxIdentity(t *testing.T) {
	if _, err := parseOptions([]string{"--", "true"}); err == nil {
		t.Fatal("expected missing uid/gid to fail")
	}
}

func TestParseOptionsAcceptsIdentityAndCommand(t *testing.T) {
	opts, err := parseOptions([]string{
		"--uid=50001",
		"--gid",
		"50002",
		"--work-dir=/tmp/job",
		"--seccomp-policy=compile",
		"--target-cgroup-procs=/sys/fs/cgroup/job/target/cgroup.procs",
		"--",
		"echo",
		"ok",
	})
	if err != nil {
		t.Fatalf("parseOptions failed: %v", err)
	}
	if opts.uid != 50001 || opts.gid != 50002 {
		t.Fatalf("unexpected identity %d:%d", opts.uid, opts.gid)
	}
	if opts.workDir != "/tmp/job" {
		t.Fatalf("unexpected workDir %q", opts.workDir)
	}
	if opts.policy != "compile" {
		t.Fatalf("unexpected seccomp policy %q", opts.policy)
	}
	if opts.targetCgroupProcs != "/sys/fs/cgroup/job/target/cgroup.procs" {
		t.Fatalf("unexpected target cgroup %q", opts.targetCgroupProcs)
	}
	if len(opts.command) != 2 || opts.command[0] != "echo" || opts.command[1] != "ok" {
		t.Fatalf("unexpected command %#v", opts.command)
	}
}

func TestParseOptionsRejectsUnknownSeccompPolicy(t *testing.T) {
	_, err := parseOptions([]string{
		"--uid=50001",
		"--gid=50002",
		"--work-dir=/tmp/job",
		"--seccomp-policy=wide-open",
		"--",
		"true",
	})
	if err == nil {
		t.Fatal("expected invalid seccomp policy to fail")
	}
}
