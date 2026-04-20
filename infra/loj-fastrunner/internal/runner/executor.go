package runner

import (
	"context"
	"time"

	"github.com/ohxorud-dev/puri/infra/loj-fastrunner/internal/config"
)

type ExecSpec struct {
	Name           string
	Dir            string
	Command        []string
	StdinPath      string
	UID            uint32
	GID            uint32
	WallTimeLimit  time.Duration
	CPUTimeLimitMs int64
	MemoryLimitKb  int
	OutputLimitKb  int
	ProcessLimit   int
	SeccompEnabled bool
	SeccompPolicy  string
}

type ExecResult struct {
	RuntimeMs        int64
	WallTimeMs       int64
	MemoryKb         int64
	ExitCode         *int
	Signal           *int
	Stdout           string
	Stderr           string
	CPUTimeExceeded  bool
	WallTimeExceeded bool
	MemoryExceeded   bool
	OutputExceeded   bool
	Canceled         bool
}

type executor interface {
	Run(ctx context.Context, spec ExecSpec) (ExecResult, error)
}

func newExecutor(cfg config.Config) executor {
	return newPlatformExecutor(cfg)
}
