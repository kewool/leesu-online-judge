//go:build !linux

package host

import (
	"fmt"
	"runtime"

	"github.com/ohxorud-dev/puri/infra/loj-fastrunner/internal/config"
)

func runPreflightPlatform(_ config.Config, report PreflightReport) PreflightReport {
	report.add("platform", CheckFailed, fmt.Sprintf("unsupported platform %s; production runner requires Linux", runtime.GOOS))
	return report
}
