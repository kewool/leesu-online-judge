package runner

import "strings"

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
