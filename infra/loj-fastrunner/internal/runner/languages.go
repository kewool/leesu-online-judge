package runner

import "sort"

type LanguageProfile struct {
	Key                  string   `json:"key"`
	SourceFilename       string   `json:"sourceFilename"`
	ExecutableFilename   string   `json:"executableFilename"`
	ArtifactPatterns     []string `json:"artifactPatterns"`
	CompileCommand       []string `json:"compileCommand"`
	RunCommand           []string `json:"runCommand"`
	CompileTimeoutS      int      `json:"compileTimeoutSeconds"`
	CompileMemoryLimitKb int      `json:"compileMemoryLimitKb"`
	CompileOutputLimitKb int      `json:"compileOutputLimitKb"`
	CompileProcessLimit  int      `json:"compileProcessLimit"`
	RunProcessLimit      int      `json:"runProcessLimit"`
}

var LanguageProfiles = map[string]LanguageProfile{
	"c": {
		Key:                  "c",
		SourceFilename:       "Main.c",
		ExecutableFilename:   "main",
		CompileCommand:       []string{"gcc", "-std=c17", "-O2", "-pipe", "-DONLINE_JUDGE", "-o", "main", "Main.c"},
		RunCommand:           []string{"./main"},
		CompileTimeoutS:      10,
		CompileMemoryLimitKb: 1048576,
		CompileOutputLimitKb: 65536,
		CompileProcessLimit:  64,
		RunProcessLimit:      16,
	},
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
		RunProcessLimit:      16,
	},
	"csharp": {
		Key:                  "csharp",
		SourceFilename:       "Main.cs",
		ExecutableFilename:   "main.exe",
		CompileCommand:       []string{"mcs", "-optimize+", "-out:main.exe", "Main.cs"},
		RunCommand:           []string{"mono", "main.exe"},
		CompileTimeoutS:      20,
		CompileMemoryLimitKb: 1048576,
		CompileOutputLimitKb: 65536,
		CompileProcessLimit:  128,
		RunProcessLimit:      128,
	},
	"go": {
		Key:                  "go",
		SourceFilename:       "Main.go",
		ExecutableFilename:   "main",
		CompileCommand:       []string{"go", "build", "-o", "main", "Main.go"},
		RunCommand:           []string{"./main"},
		CompileTimeoutS:      20,
		CompileMemoryLimitKb: 1048576,
		CompileOutputLimitKb: 65536,
		CompileProcessLimit:  128,
		RunProcessLimit:      128,
	},
	"java17": {
		Key:                  "java17",
		SourceFilename:       "Main.java",
		ExecutableFilename:   "Main.class",
		ArtifactPatterns:     []string{"*.class"},
		CompileCommand:       []string{"javac", "Main.java"},
		RunCommand:           []string{"java", "-Xss64m", "-DONLINE_JUDGE=1", "Main"},
		CompileTimeoutS:      20,
		CompileMemoryLimitKb: 1572864,
		CompileOutputLimitKb: 65536,
		CompileProcessLimit:  256,
		RunProcessLimit:      256,
	},
	"nasm64": {
		Key:                  "nasm64",
		SourceFilename:       "Main.asm",
		ExecutableFilename:   "main",
		CompileCommand:       []string{"sh", "-lc", "nasm -f elf64 Main.asm -o main.o && ld -o main main.o"},
		RunCommand:           []string{"./main"},
		CompileTimeoutS:      10,
		CompileMemoryLimitKb: 1048576,
		CompileOutputLimitKb: 65536,
		CompileProcessLimit:  64,
		RunProcessLimit:      16,
	},
	"javascript": {
		Key:                  "javascript",
		SourceFilename:       "Main.js",
		ExecutableFilename:   "Main.js",
		ArtifactPatterns:     []string{"Main.js"},
		CompileCommand:       []string{"node", "--check", "Main.js"},
		RunCommand:           []string{"node", "Main.js"},
		CompileTimeoutS:      5,
		CompileMemoryLimitKb: 524288,
		CompileOutputLimitKb: 65536,
		CompileProcessLimit:  64,
		RunProcessLimit:      64,
	},
	"kotlin": {
		Key:                  "kotlin",
		SourceFilename:       "Main.kt",
		ExecutableFilename:   "main.jar",
		ArtifactPatterns:     []string{"main.jar"},
		CompileCommand:       []string{"kotlinc", "Main.kt", "-include-runtime", "-d", "main.jar"},
		RunCommand:           []string{"java", "-jar", "main.jar"},
		CompileTimeoutS:      30,
		CompileMemoryLimitKb: 1572864,
		CompileOutputLimitKb: 65536,
		CompileProcessLimit:  256,
		RunProcessLimit:      256,
	},
	"php": {
		Key:                  "php",
		SourceFilename:       "Main.php",
		ExecutableFilename:   "Main.php",
		ArtifactPatterns:     []string{"Main.php"},
		CompileCommand:       []string{"php", "-l", "Main.php"},
		RunCommand:           []string{"php", "Main.php"},
		CompileTimeoutS:      5,
		CompileMemoryLimitKb: 524288,
		CompileOutputLimitKb: 65536,
		CompileProcessLimit:  64,
		RunProcessLimit:      64,
	},
	"pypy3": {
		Key:                  "pypy3",
		SourceFilename:       "Main.py",
		ExecutableFilename:   "Main.py",
		ArtifactPatterns:     []string{"Main.py"},
		CompileCommand:       []string{"pypy3", "-m", "py_compile", "Main.py"},
		RunCommand:           []string{"pypy3", "Main.py"},
		CompileTimeoutS:      10,
		CompileMemoryLimitKb: 524288,
		CompileOutputLimitKb: 65536,
		CompileProcessLimit:  64,
		RunProcessLimit:      64,
	},
	"python3": {
		Key:                  "python3",
		SourceFilename:       "Main.py",
		ExecutableFilename:   "Main.py",
		ArtifactPatterns:     []string{"Main.py"},
		CompileCommand:       []string{"python3", "-m", "py_compile", "Main.py"},
		RunCommand:           []string{"python3", "Main.py"},
		CompileTimeoutS:      10,
		CompileMemoryLimitKb: 524288,
		CompileOutputLimitKb: 65536,
		CompileProcessLimit:  64,
		RunProcessLimit:      64,
	},
	"ruby": {
		Key:                  "ruby",
		SourceFilename:       "Main.rb",
		ExecutableFilename:   "Main.rb",
		ArtifactPatterns:     []string{"Main.rb"},
		CompileCommand:       []string{"ruby", "-c", "Main.rb"},
		RunCommand:           []string{"ruby", "Main.rb"},
		CompileTimeoutS:      5,
		CompileMemoryLimitKb: 524288,
		CompileOutputLimitKb: 65536,
		CompileProcessLimit:  64,
		RunProcessLimit:      64,
	},
	"rust": {
		Key:                  "rust",
		SourceFilename:       "Main.rs",
		ExecutableFilename:   "main",
		CompileCommand:       []string{"rustc", "-O", "-o", "main", "Main.rs"},
		RunCommand:           []string{"./main"},
		CompileTimeoutS:      20,
		CompileMemoryLimitKb: 1048576,
		CompileOutputLimitKb: 65536,
		CompileProcessLimit:  128,
		RunProcessLimit:      128,
	},
	"swift": {
		Key:                  "swift",
		SourceFilename:       "Main.swift",
		ExecutableFilename:   "main",
		CompileCommand:       []string{"swiftc", "-O", "-o", "main", "Main.swift"},
		RunCommand:           []string{"./main"},
		CompileTimeoutS:      30,
		CompileMemoryLimitKb: 1572864,
		CompileOutputLimitKb: 65536,
		CompileProcessLimit:  256,
		RunProcessLimit:      256,
	},
	"typescript": {
		Key:                  "typescript",
		SourceFilename:       "Main.ts",
		ExecutableFilename:   "Main.js",
		ArtifactPatterns:     []string{"Main.js"},
		CompileCommand:       []string{"tsc", "--target", "ES2020", "--module", "commonjs", "--outDir", ".", "Main.ts"},
		RunCommand:           []string{"node", "Main.js"},
		CompileTimeoutS:      10,
		CompileMemoryLimitKb: 524288,
		CompileOutputLimitKb: 65536,
		CompileProcessLimit:  64,
		RunProcessLimit:      64,
	},
}

func (profile LanguageProfile) ArtifactGlobs() []string {
	if len(profile.ArtifactPatterns) > 0 {
		return profile.ArtifactPatterns
	}
	return []string{profile.ExecutableFilename}
}

func SupportedLanguageKeys() []string {
	keys := make([]string, 0, len(LanguageProfiles))
	for key := range LanguageProfiles {
		keys = append(keys, key)
	}
	sort.Strings(keys)
	return keys
}
