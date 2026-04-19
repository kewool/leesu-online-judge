package runner

import (
	"fmt"
	"strings"
)

type SourceRef struct {
	StorageKey    string `json:"storageKey"`
	DownloadURL   string `json:"downloadUrl,omitempty"`
	ContentBase64 string `json:"contentBase64,omitempty"`
	Sha256        string `json:"sha256"`
}

type Limits struct {
	TimeLimitMs        int `json:"timeLimitMs"`
	MemoryLimitKb      int `json:"memoryLimitKb"`
	OutputLimitKb      int `json:"outputLimitKb"`
	WallTimeMultiplier int `json:"wallTimeMultiplier"`
}

type CheckerSpec struct {
	Type   string `json:"type"`
	Policy string `json:"policy"`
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
	SubmissionID string      `json:"submissionId"`
	LanguageKey  string      `json:"languageKey"`
	Source       SourceRef   `json:"source"`
	Limits       Limits      `json:"limits"`
	Checker      CheckerSpec `json:"checker"`
	Cases        []CaseSpec  `json:"cases"`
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
	if _, ok := LanguageProfiles[request.LanguageKey]; !ok {
		errors = append(errors, fmt.Sprintf("unsupported languageKey %q", request.LanguageKey))
	}
	if strings.TrimSpace(request.Source.StorageKey) == "" && strings.TrimSpace(request.Source.DownloadURL) == "" && strings.TrimSpace(request.Source.ContentBase64) == "" {
		errors = append(errors, "source.storageKey, source.downloadUrl, or source.contentBase64 is required")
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
	if request.Checker.Type != "default" {
		errors = append(errors, "checker.type must be default")
	}
	if request.Checker.Policy != "loj-default-v1" {
		errors = append(errors, "checker.policy must be loj-default-v1")
	}
	if len(request.Cases) == 0 {
		errors = append(errors, "cases must not be empty")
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
		if strings.TrimSpace(c.InputKey) == "" && strings.TrimSpace(c.InputDownloadURL) == "" && strings.TrimSpace(c.InputContentBase64) == "" {
			errors = append(errors, fmt.Sprintf("cases[%d].inputKey, inputDownloadUrl, or inputContentBase64 is required", index))
		}
		if strings.TrimSpace(c.InputSha256) == "" {
			errors = append(errors, fmt.Sprintf("cases[%d].inputSha256 is required", index))
		}
		if strings.TrimSpace(c.OutputKey) == "" && strings.TrimSpace(c.OutputDownloadURL) == "" && strings.TrimSpace(c.OutputContentBase64) == "" {
			errors = append(errors, fmt.Sprintf("cases[%d].outputKey, outputDownloadUrl, or outputContentBase64 is required", index))
		}
		if strings.TrimSpace(c.OutputSha256) == "" {
			errors = append(errors, fmt.Sprintf("cases[%d].outputSha256 is required", index))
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
