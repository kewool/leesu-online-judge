package runner

import "sort"

type LanguageProfile struct {
	Key                  string   `json:"key"`
	SourceFilename       string   `json:"sourceFilename"`
	ExecutableFilename   string   `json:"executableFilename"`
	CompileCommand       []string `json:"compileCommand"`
	RunCommand           []string `json:"runCommand"`
	CompileTimeoutS      int      `json:"compileTimeoutSeconds"`
	CompileMemoryLimitKb int      `json:"compileMemoryLimitKb"`
	CompileOutputLimitKb int      `json:"compileOutputLimitKb"`
	CompileProcessLimit  int      `json:"compileProcessLimit"`
	RunProcessLimit      int      `json:"runProcessLimit"`
}

var LanguageProfiles = map[string]LanguageProfile{
	"cpp17": {
		Key:                  "cpp17",
		SourceFilename:       "Main.cpp",
		ExecutableFilename:   "main",
		CompileCommand:       []string{"g++", "-std=gnu++17", "-O2", "-pipe", "-DONLINE_JUDGE", "-o", "main", "Main.cpp"},
		RunCommand:           []string{"./main"},
		CompileTimeoutS:      10,
		CompileMemoryLimitKb: 1048576,
		CompileOutputLimitKb: 65536,
		CompileProcessLimit:  64,
		RunProcessLimit:      1,
	},
}

func SupportedLanguageKeys() []string {
	keys := make([]string, 0, len(LanguageProfiles))
	for key := range LanguageProfiles {
		keys = append(keys, key)
	}
	sort.Strings(keys)
	return keys
}
