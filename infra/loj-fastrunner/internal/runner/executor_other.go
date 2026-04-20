//go:build !linux

package runner

import (
	"context"
	"fmt"

	"github.com/ohxorud-dev/puri/infra/loj-fastrunner/internal/config"
)

type unsupportedExecutor struct{}

func newPlatformExecutor(_ config.Config) Executor {
	return unsupportedExecutor{}
}

func (unsupportedExecutor) Run(_ context.Context, _ ExecSpec) (ExecResult, error) {
	return ExecResult{}, fmt.Errorf("runner execution requires Linux")
}
