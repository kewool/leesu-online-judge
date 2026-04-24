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

func TestJobRequestAcceptsNumericChecker(t *testing.T) {
	absEps := 1e-6
	relEps := 1e-6
	request := validJobRequest()
	request.Checker = CheckerSpec{
		Type:   "numeric",
		Policy: NumericCheckerPolicy,
		AbsEps: &absEps,
		RelEps: &relEps,
	}

	if errors := request.Validate(); len(errors) != 0 {
		t.Fatalf("expected numeric checker to be valid, got %v", errors)
	}
}

func TestJobRequestAcceptsCustomChecker(t *testing.T) {
	request := validJobRequest()
	request.Strategy = "SPECIAL"
	request.Checker = CheckerSpec{
		Type:        "custom",
		Policy:      SpecialCheckerPolicy,
		LanguageKey: "cpp17",
		Artifact: SourceRef{
			ContentBase64: "aW50IG1haW4oKXtyZXR1cm4gNDI7fQ==",
			Sha256:        strings.Repeat("3", 64),
		},
	}

	if errors := request.Validate(); len(errors) != 0 {
		t.Fatalf("expected custom checker to be valid, got %v", errors)
	}
}

func TestJobRequestAcceptsTestcaseBundleWithoutPerCaseDownloads(t *testing.T) {
	request := validJobRequest()
	request.TestcaseBundle = &BundleRef{
		StorageKey:  "problems/100/judge-revisions/1/bundle.zip",
		DownloadURL: "https://example.com/problems/100/bundle.zip",
		Format:      "zip",
	}
	request.Cases[0].InputContentBase64 = ""
	request.Cases[0].InputSha256 = ""
	request.Cases[0].OutputContentBase64 = ""
	request.Cases[0].OutputSha256 = ""

	if errors := request.Validate(); len(errors) != 0 {
		t.Fatalf("expected testcase bundle request to be valid, got %v", errors)
	}
}

func TestJobRequestRejectsCustomCheckerForStandardStrategy(t *testing.T) {
	request := validJobRequest()
	request.Checker = CheckerSpec{
		Type:        "custom",
		Policy:      SpecialCheckerPolicy,
		LanguageKey: "cpp17",
		Artifact: SourceRef{
			ContentBase64: "aW50IG1haW4oKXtyZXR1cm4gNDI7fQ==",
			Sha256:        strings.Repeat("3", 64),
		},
	}

	errors := request.Validate()
	joined := strings.Join(errors, "\n")
	if !strings.Contains(joined, "custom checker requires SPECIAL strategy") {
		t.Fatalf("expected strategy validation error, got %v", errors)
	}
}

func TestJobRequestRejectsUnsupportedChecker(t *testing.T) {
	request := validJobRequest()
	request.Checker = CheckerSpec{
		Type:   "unknown",
		Policy: "custom",
	}

	errors := request.Validate()
	joined := strings.Join(errors, "\n")
	if !strings.Contains(joined, "checker.type must be default, numeric, or custom") {
		t.Fatalf("expected checker validation error, got %v", errors)
	}
}

func validJobRequest() JobRequest {
	return JobRequest{
		SubmissionID: "sub-1",
		Strategy:     "STANDARD",
		LanguageKey:  "cpp17",
		Source: SourceRef{
			ContentBase64: "aW50IG1haW4oKXt9",
			Sha256:        strings.Repeat("0", 64),
		},
		Limits: Limits{
			TimeLimitMs:        1000,
			MemoryLimitKb:      262144,
			OutputLimitKb:      1024,
			WallTimeMultiplier: 2,
		},
		Checker: CheckerSpec{
			Type:   "default",
			Policy: DefaultCheckerPolicy,
		},
		Cases: []CaseSpec{
			{
				Index:               0,
				Score:               1,
				InputKey:            "problems/p/cases/0.in",
				InputContentBase64:  "MQo=",
				InputSha256:         strings.Repeat("1", 64),
				OutputKey:           "problems/p/cases/0.out",
				OutputContentBase64: "MQo=",
				OutputSha256:        strings.Repeat("2", 64),
				TimeLimitMs:         1000,
				MemoryLimitKb:       262144,
			},
		},
	}
}
