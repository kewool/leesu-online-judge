package runner

import "testing"

func TestCompareDefaultAcceptsEquivalentLineEndingsAndTrailingWhitespace(t *testing.T) {
	if !CompareDefault("1 2  \r\n3\t\r\n\r\n", "1 2\n3\n") {
		t.Fatal("expected outputs to match")
	}
}

func TestCompareDefaultRejectsInternalWhitespaceDifference(t *testing.T) {
	if CompareDefault("1  2\n", "1 2\n") {
		t.Fatal("expected internal whitespace difference to be rejected")
	}
}

func TestCompareDefaultRejectsMissingLine(t *testing.T) {
	if CompareDefault("1\n", "1\n2\n") {
		t.Fatal("expected missing line to be rejected")
	}
}

func TestCompareDefaultAcceptsUnicodeOutput(t *testing.T) {
	if !CompareDefault("\ud55c\uae00\U0001f642\n\u6f22\u5b57\t \n", "\ud55c\uae00\U0001f642\n\u6f22\u5b57\n") {
		t.Fatal("expected unicode outputs to match")
	}
}

func TestCompareNumericAcceptsAbsoluteAndRelativeError(t *testing.T) {
	result := CompareNumeric("0.3333334 1000000.5\n", "0.3333333 1000000\n", 1e-6, 1e-6)
	if !result.Accepted {
		t.Fatalf("expected numeric outputs to match, got %q", result.Message)
	}
}

func TestCompareNumericRejectsTokenCountDifference(t *testing.T) {
	result := CompareNumeric("1 2", "1 2 3", 1e-6, 1e-6)
	if result.Accepted {
		t.Fatal("expected token count difference to be rejected")
	}
}

func TestCompareNumericRejectsNaNAndInfinity(t *testing.T) {
	for _, actual := range []string{"nan", "+Inf", "-Infinity"} {
		result := CompareNumeric(actual, "1", 1e-6, 1e-6)
		if result.Accepted {
			t.Fatalf("expected %q to be rejected", actual)
		}
	}
}

func TestCompareNumericRejectsTooLargeDifference(t *testing.T) {
	result := CompareNumeric("0.34", "0.33", 1e-6, 1e-6)
	if result.Accepted {
		t.Fatal("expected numeric difference to be rejected")
	}
}
