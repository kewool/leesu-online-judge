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
