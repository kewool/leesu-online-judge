package runner

import (
	"fmt"
	"math"
	"strconv"
	"strings"
)

const (
	DefaultCheckerPolicy = "loj-default-v1"
	NumericCheckerPolicy = "loj-numeric-v1"
	SpecialCheckerPolicy = "loj-special-v1"
	DefaultNumericEps    = 1e-6
)

type OutputCheckResult struct {
	Accepted bool
	Message  string
}

func CheckOutput(actual string, expected string, checker CheckerSpec) OutputCheckResult {
	switch checker.Type {
	case "numeric":
		return CompareNumeric(actual, expected, checker.EffectiveAbsEps(), checker.EffectiveRelEps())
	default:
		if CompareDefault(actual, expected) {
			return OutputCheckResult{Accepted: true, Message: "OK"}
		}
		return OutputCheckResult{Accepted: false, Message: "Output differs."}
	}
}

func CompareDefault(actual string, expected string) bool {
	actualLines := NormalizeDefaultOutput(actual)
	expectedLines := NormalizeDefaultOutput(expected)
	if len(actualLines) != len(expectedLines) {
		return false
	}
	for index := range actualLines {
		if actualLines[index] != expectedLines[index] {
			return false
		}
	}
	return true
}

func NormalizeDefaultOutput(output string) []string {
	output = strings.ReplaceAll(output, "\r\n", "\n")
	output = strings.ReplaceAll(output, "\r", "\n")

	lines := strings.Split(output, "\n")
	for index := range lines {
		lines[index] = strings.TrimRight(lines[index], " \t")
	}

	for len(lines) > 0 && lines[len(lines)-1] == "" {
		lines = lines[:len(lines)-1]
	}

	return lines
}

func CompareNumeric(actual string, expected string, absEps float64, relEps float64) OutputCheckResult {
	actualTokens := strings.Fields(actual)
	expectedTokens := strings.Fields(expected)
	if len(actualTokens) != len(expectedTokens) {
		return OutputCheckResult{
			Accepted: false,
			Message:  fmt.Sprintf("Token count differs: expected %d, got %d.", len(expectedTokens), len(actualTokens)),
		}
	}

	for index := range expectedTokens {
		expectedValue, ok := parseFiniteFloat(expectedTokens[index])
		if !ok {
			return OutputCheckResult{
				Accepted: false,
				Message:  fmt.Sprintf("Expected token %d is not a finite number.", index+1),
			}
		}

		actualValue, ok := parseFiniteFloat(actualTokens[index])
		if !ok {
			return OutputCheckResult{
				Accepted: false,
				Message:  fmt.Sprintf("Actual token %d is not a finite number.", index+1),
			}
		}

		diff := math.Abs(actualValue - expectedValue)
		allowed := math.Max(absEps, relEps*math.Max(1, math.Abs(expectedValue)))
		if diff > allowed {
			return OutputCheckResult{
				Accepted: false,
				Message: fmt.Sprintf(
					"Token %d differs: expected %.17g, got %.17g, diff %.3g > allowed %.3g.",
					index+1,
					expectedValue,
					actualValue,
					diff,
					allowed,
				),
			}
		}
	}

	return OutputCheckResult{Accepted: true, Message: "OK"}
}

func parseFiniteFloat(token string) (float64, bool) {
	value, err := strconv.ParseFloat(token, 64)
	if err != nil || math.IsNaN(value) || math.IsInf(value, 0) {
		return 0, false
	}
	return value, true
}
