//go:build linux

package runner

import (
	"os"
	"testing"
)

func TestSecureExecUsageTrailerStripsSupervisorLine(t *testing.T) {
	file := writeTempFile(t, "user stderr\n\n@@LOJ_SECURE_EXEC_USAGE_V1 token=test-token runtime_usec=12345 user_usec=12000 system_usec=345 maxrss_kb=456 cpu_exceeded=0\n")
	defer os.Remove(file.Name())
	defer file.Close()

	usage, err := parseSecureExecUsageTrailer(file, "test-token")
	if err != nil {
		t.Fatalf("parseSecureExecUsageTrailer failed: %v", err)
	}
	if !usage.Valid {
		t.Fatal("expected valid usage trailer")
	}
	if usage.RuntimeMs != 12 {
		t.Fatalf("unexpected runtime %d", usage.RuntimeMs)
	}
	if usage.CPUTimeExceeded {
		t.Fatal("did not expect cpu exceeded")
	}
	if usage.MaxRSSKb != 456 {
		t.Fatalf("unexpected maxrss %d", usage.MaxRSSKb)
	}

	capture, err := readLimitedFileWithLogicalSize(file, 1024, usage.UserStderrSize)
	if err != nil {
		t.Fatalf("readLimitedFileWithLogicalSize failed: %v", err)
	}
	if capture.Value != "user stderr\n" {
		t.Fatalf("unexpected stderr %q", capture.Value)
	}
	if capture.Exceeded {
		t.Fatal("usage trailer must not count toward output limit")
	}
}

func TestSecureExecUsageTrailerUsesLastMarker(t *testing.T) {
	file := writeTempFile(t, "@@LOJ_SECURE_EXEC_USAGE_V1 token=wrong runtime_usec=999999 cpu_exceeded=1\nspoof\n\n@@LOJ_SECURE_EXEC_USAGE_V1 token=test-token runtime_usec=7000 user_usec=6000 system_usec=1000 maxrss_kb=1 cpu_exceeded=0\n")
	defer os.Remove(file.Name())
	defer file.Close()

	usage, err := parseSecureExecUsageTrailer(file, "test-token")
	if err != nil {
		t.Fatalf("parseSecureExecUsageTrailer failed: %v", err)
	}
	if !usage.Valid {
		t.Fatal("expected valid usage trailer")
	}
	if usage.RuntimeMs != 7 {
		t.Fatalf("unexpected runtime %d", usage.RuntimeMs)
	}
	if usage.CPUTimeExceeded {
		t.Fatal("expected last supervisor marker to win")
	}
}

func TestSecureExecUsageTrailerRejectsSpoofedToken(t *testing.T) {
	file := writeTempFile(t, "@@LOJ_SECURE_EXEC_USAGE_V1 token=attacker runtime_usec=1 cpu_exceeded=0\n")
	defer os.Remove(file.Name())
	defer file.Close()

	usage, err := parseSecureExecUsageTrailer(file, "real-token")
	if err != nil {
		t.Fatalf("parseSecureExecUsageTrailer failed: %v", err)
	}
	if usage.Valid {
		t.Fatal("spoofed marker must not be trusted")
	}
}

func TestCgroupCPUEnforcementLimitAddsSmallSlack(t *testing.T) {
	if got := cgroupEnforcementCPUTimeLimitMs(50); got != 100 {
		t.Fatalf("unexpected small-limit slack: %d", got)
	}
	if got := cgroupEnforcementCPUTimeLimitMs(10_000); got != 10_500 {
		t.Fatalf("unexpected large-limit slack: %d", got)
	}
}

func writeTempFile(t *testing.T, content string) *os.File {
	t.Helper()
	file, err := os.CreateTemp(t.TempDir(), "stderr-*")
	if err != nil {
		t.Fatalf("CreateTemp failed: %v", err)
	}
	if _, err := file.WriteString(content); err != nil {
		t.Fatalf("WriteString failed: %v", err)
	}
	return file
}
