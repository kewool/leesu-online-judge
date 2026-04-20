package runner

import (
	"strings"
	"testing"
)

func TestJobRequestRejectsStorageKeyOnlyAssets(t *testing.T) {
	request := JobRequest{
		SubmissionID: "sub-1",
		LanguageKey:  "cpp17",
		Source: SourceRef{
			StorageKey: "submissions/sub-1.cpp",
			Sha256:     strings.Repeat("0", 64),
		},
		Limits: Limits{
			TimeLimitMs:        1000,
			MemoryLimitKb:      262144,
			OutputLimitKb:      1024,
			WallTimeMultiplier: 2,
		},
		Checker: CheckerSpec{
			Type:   "default",
			Policy: "loj-default-v1",
		},
		Cases: []CaseSpec{
			{
				Index:         0,
				Score:         1,
				InputKey:      "problems/p/cases/0.in",
				InputSha256:   strings.Repeat("1", 64),
				OutputKey:     "problems/p/cases/0.out",
				OutputSha256:  strings.Repeat("2", 64),
				TimeLimitMs:   1000,
				MemoryLimitKb: 262144,
			},
		},
	}

	errors := request.Validate()
	joined := strings.Join(errors, "\n")
	for _, expected := range []string{
		"source.downloadUrl or source.contentBase64 is required",
		"cases[0].inputDownloadUrl or inputContentBase64 is required",
		"cases[0].outputDownloadUrl or outputContentBase64 is required",
	} {
		if !strings.Contains(joined, expected) {
			t.Fatalf("expected validation error %q, got %v", expected, errors)
		}
	}
}
