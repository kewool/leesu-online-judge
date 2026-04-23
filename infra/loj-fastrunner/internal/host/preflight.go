package host

import "github.com/ohxorud-dev/puri/infra/loj-fastrunner/internal/config"

type CheckStatus string

const (
	CheckOK      CheckStatus = "ok"
	CheckWarning CheckStatus = "warning"
	CheckFailed  CheckStatus = "failed"
)

type Check struct {
	Name    string      `json:"name"`
	Status  CheckStatus `json:"status"`
	Message string      `json:"message"`
}

type PreflightReport struct {
	Ready  bool    `json:"ready"`
	Checks []Check `json:"checks"`
}

func RunPreflight(cfg config.Config) PreflightReport {
	report := PreflightReport{Ready: true}
	return runPreflightPlatform(cfg, report)
}

func (report *PreflightReport) add(name string, status CheckStatus, message string) {
	if status == CheckFailed {
		report.Ready = false
	}
	report.Checks = append(report.Checks, Check{
		Name:    name,
		Status:  status,
		Message: message,
	})
}

func (report *PreflightReport) Add(name string, status CheckStatus, message string) {
	report.add(name, status, message)
}
