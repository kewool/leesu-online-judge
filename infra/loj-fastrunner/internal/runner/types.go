package runner

import (
	"fmt"
	"math"
	"strings"
)

type SourceRef struct {
	StorageKey    string `json:"storageKey"`
	DownloadURL   string `json:"downloadUrl,omitempty"`
	ContentBase64 string `json:"contentBase64,omitempty"`
	Sha256        string `json:"sha256"`
}

type BundleRef struct {
	StorageKey    string `json:"storageKey,omitempty"`
	DownloadURL   string `json:"downloadUrl,omitempty"`
	ContentBase64 string `json:"contentBase64,omitempty"`
	Format        string `json:"format"`
}

type Limits struct {
	TimeLimitMs        int `json:"timeLimitMs"`
	MemoryLimitKb      int `json:"memoryLimitKb"`
	OutputLimitKb      int `json:"outputLimitKb"`
	WallTimeMultiplier int `json:"wallTimeMultiplier"`
}

type CheckerSpec struct {
	Type           string    `json:"type"`
	Policy         string    `json:"policy"`
	AbsEps         *float64  `json:"absEps,omitempty"`
	RelEps         *float64  `json:"relEps,omitempty"`
	LanguageKey    string    `json:"languageKey,omitempty"`
	CheckerBuildID string    `json:"checkerBuildId,omitempty"`
	Source         SourceRef `json:"source,omitempty"`
	Artifact       SourceRef `json:"artifact,omitempty"`
}

type CaseSpec struct {
	Index               int    `json:"index"`
	Score               int    `json:"score"`
	InputKey            string `json:"inputKey"`
	InputDownloadURL    string `json:"inputDownloadUrl,omitempty"`
	InputContentBase64  string `json:"inputContentBase64,omitempty"`
	InputSha256         string `json:"inputSha256"`
	OutputKey           string `json:"outputKey"`
	OutputDownloadURL   string `json:"outputDownloadUrl,omitempty"`
	OutputContentBase64 string `json:"outputContentBase64,omitempty"`
	OutputSha256        string `json:"outputSha256"`
	TimeLimitMs         int    `json:"timeLimitMs"`
	MemoryLimitKb       int    `json:"memoryLimitKb"`
}

type JobRequest struct {
	SubmissionID   string      `json:"submissionId"`
	Strategy       string      `json:"strategy,omitempty"`
	LanguageKey    string      `json:"languageKey"`
	Source         SourceRef   `json:"source"`
	Limits         Limits      `json:"limits"`
	Checker        CheckerSpec `json:"checker"`
	TestcaseBundle *BundleRef  `json:"testcaseBundle,omitempty"`
	Cases          []CaseSpec  `json:"cases"`
}

type CheckerToolchain struct {
	LanguageKey          string `json:"languageKey"`
	ToolchainFingerprint string `json:"toolchainFingerprint"`
}

type CheckerBuildRequest struct {
	LanguageKey string    `json:"languageKey"`
	Source      SourceRef `json:"source"`
}

type CheckerBuildResponse struct {
	LanguageKey           string `json:"languageKey"`
	ToolchainFingerprint  string `json:"toolchainFingerprint"`
	ArtifactSchemaVersion string `json:"artifactSchemaVersion"`
	ArtifactBase64        string `json:"artifactBase64"`
	ArtifactSha256        string `json:"artifactSha256"`
	ArtifactSizeBytes     int64  `json:"artifactSizeBytes"`
	CompileOutput         string `json:"compileOutput,omitempty"`
}

type CaseResult struct {
	CaseIndex      int    `json:"caseIndex"`
	Verdict        string `json:"verdict"`
	RuntimeMs      int64  `json:"runtimeMs"`
	WallTimeMs     int64  `json:"wallTimeMs"`
	MemoryKb       int64  `json:"memoryKb"`
	ExitCode       *int   `json:"exitCode"`
	Signal         *int   `json:"signal"`
	CheckerMessage string `json:"checkerMessage"`
	StdoutPreview  string `json:"stdoutPreview,omitempty"`
	StderrPreview  string `json:"stderrPreview,omitempty"`
}

type JobResponse struct {
	RunnerVersion string       `json:"runnerVersion"`
	Verdict       string       `json:"verdict"`
	RuntimeMs     int64        `json:"runtimeMs"`
	MemoryKb      int64        `json:"memoryKb"`
	Message       string       `json:"message,omitempty"`
	CompileOutput string       `json:"compileOutput,omitempty"`
	Cases         []CaseResult `json:"cases"`
}

func (request JobRequest) Validate() []string {
	var errors []string

	if strings.TrimSpace(request.SubmissionID) == "" {
		errors = append(errors, "submissionId is required")
	}
	strategy := request.EffectiveStrategy()
	if strategy != "STANDARD" && strategy != "SPECIAL" {
		errors = append(errors, "strategy must be STANDARD or SPECIAL")
	}
	if strategy == "SPECIAL" && request.Checker.Type != "custom" {
		errors = append(errors, "SPECIAL strategy requires checker.type custom")
	}
	if strategy == "STANDARD" && request.Checker.Type == "custom" {
		errors = append(errors, "custom checker requires SPECIAL strategy")
	}
	if _, ok := LanguageProfiles[request.LanguageKey]; !ok {
		errors = append(errors, fmt.Sprintf("unsupported languageKey %q", request.LanguageKey))
	}
	if strings.TrimSpace(request.Source.DownloadURL) == "" && strings.TrimSpace(request.Source.ContentBase64) == "" {
		errors = append(errors, "source.downloadUrl or source.contentBase64 is required")
	}
	if strings.TrimSpace(request.Source.Sha256) == "" {
		errors = append(errors, "source.sha256 is required")
	}
	if request.Limits.TimeLimitMs <= 0 {
		errors = append(errors, "limits.timeLimitMs must be positive")
	}
	if request.Limits.MemoryLimitKb <= 0 {
		errors = append(errors, "limits.memoryLimitKb must be positive")
	}
	if request.Limits.OutputLimitKb <= 0 {
		errors = append(errors, "limits.outputLimitKb must be positive")
	}
	if request.Limits.WallTimeMultiplier < 1 {
		errors = append(errors, "limits.wallTimeMultiplier must be >= 1")
	}
	switch request.Checker.Type {
	case "default":
		if request.Checker.Policy != DefaultCheckerPolicy {
			errors = append(errors, fmt.Sprintf("checker.policy must be %s", DefaultCheckerPolicy))
		}
	case "numeric":
		if request.Checker.Policy != NumericCheckerPolicy {
			errors = append(errors, fmt.Sprintf("checker.policy must be %s", NumericCheckerPolicy))
		}
		errors = append(errors, validateNumericEps("checker.absEps", request.Checker.AbsEps)...)
		errors = append(errors, validateNumericEps("checker.relEps", request.Checker.RelEps)...)
		if request.Checker.AbsEps != nil && request.Checker.RelEps != nil &&
			*request.Checker.AbsEps == 0 && *request.Checker.RelEps == 0 {
			errors = append(errors, "checker.absEps and checker.relEps cannot both be 0")
		}
	case "custom":
		if request.Checker.Policy != SpecialCheckerPolicy {
			errors = append(errors, fmt.Sprintf("checker.policy must be %s", SpecialCheckerPolicy))
		}
		if _, ok := LanguageProfiles[request.Checker.LanguageKey]; !ok {
			errors = append(errors, fmt.Sprintf("unsupported checker.languageKey %q", request.Checker.LanguageKey))
		}
		if strings.TrimSpace(request.Checker.Artifact.DownloadURL) == "" && strings.TrimSpace(request.Checker.Artifact.ContentBase64) == "" {
			errors = append(errors, "checker.artifact.downloadUrl or checker.artifact.contentBase64 is required")
		}
		if strings.TrimSpace(request.Checker.Artifact.Sha256) == "" {
			errors = append(errors, "checker.artifact.sha256 is required")
		}
	default:
		errors = append(errors, "checker.type must be default, numeric, or custom")
	}
	if len(request.Cases) == 0 {
		errors = append(errors, "cases must not be empty")
	}
	usesBundle := request.usesTestcaseBundle()
	if request.TestcaseBundle != nil {
		if request.TestcaseBundle.Format != "zip" {
			errors = append(errors, "testcaseBundle.format must be zip")
		}
		if strings.TrimSpace(request.TestcaseBundle.DownloadURL) == "" && strings.TrimSpace(request.TestcaseBundle.ContentBase64) == "" {
			errors = append(errors, "testcaseBundle.downloadUrl or testcaseBundle.contentBase64 is required")
		}
	}

	seenCaseIndexes := make(map[int]struct{}, len(request.Cases))
	for index, c := range request.Cases {
		if c.Index < 0 {
			errors = append(errors, fmt.Sprintf("cases[%d].index must be >= 0", index))
		}
		if _, ok := seenCaseIndexes[c.Index]; ok {
			errors = append(errors, fmt.Sprintf("duplicate case index %d", c.Index))
		}
		seenCaseIndexes[c.Index] = struct{}{}
		if !usesBundle && strings.TrimSpace(c.InputDownloadURL) == "" && strings.TrimSpace(c.InputContentBase64) == "" {
			errors = append(errors, fmt.Sprintf("cases[%d].inputDownloadUrl or inputContentBase64 is required", index))
		}
		if !usesBundle && strings.TrimSpace(c.InputSha256) == "" {
			errors = append(errors, fmt.Sprintf("cases[%d].inputSha256 is required", index))
		}
		if !usesBundle && request.Checker.Type != "custom" && strings.TrimSpace(c.OutputDownloadURL) == "" && strings.TrimSpace(c.OutputContentBase64) == "" {
			errors = append(errors, fmt.Sprintf("cases[%d].outputDownloadUrl or outputContentBase64 is required", index))
		}
		if !usesBundle && request.Checker.Type != "custom" && strings.TrimSpace(c.OutputSha256) == "" {
			errors = append(errors, fmt.Sprintf("cases[%d].outputSha256 is required", index))
		}
		if usesBundle && request.Checker.Type != "custom" && strings.TrimSpace(c.OutputKey) == "" {
			errors = append(errors, fmt.Sprintf("cases[%d].outputKey is required when testcaseBundle is used for STANDARD judging", index))
		}
		if c.TimeLimitMs <= 0 {
			errors = append(errors, fmt.Sprintf("cases[%d].timeLimitMs must be positive", index))
		}
		if c.MemoryLimitKb <= 0 {
			errors = append(errors, fmt.Sprintf("cases[%d].memoryLimitKb must be positive", index))
		}
	}

	return errors
}

func (request JobRequest) EffectiveStrategy() string {
	strategy := strings.ToUpper(strings.TrimSpace(request.Strategy))
	if strategy == "" {
		return "STANDARD"
	}
	return strategy
}

func (request JobRequest) usesTestcaseBundle() bool {
	return request.TestcaseBundle != nil &&
		request.TestcaseBundle.Format == "zip" &&
		(strings.TrimSpace(request.TestcaseBundle.DownloadURL) != "" ||
			strings.TrimSpace(request.TestcaseBundle.ContentBase64) != "")
}

func (checker CheckerSpec) EffectiveAbsEps() float64 {
	if checker.AbsEps != nil {
		return *checker.AbsEps
	}
	return DefaultNumericEps
}

func (checker CheckerSpec) EffectiveRelEps() float64 {
	if checker.RelEps != nil {
		return *checker.RelEps
	}
	return DefaultNumericEps
}

func validateNumericEps(label string, value *float64) []string {
	if value == nil {
		return nil
	}
	if math.IsNaN(*value) || math.IsInf(*value, 0) || *value < 0 || *value > 1 {
		return []string{fmt.Sprintf("%s must be a finite number between 0 and 1", label)}
	}
	return nil
}
