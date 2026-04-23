package runner

import (
	"archive/tar"
	"bytes"
	"compress/gzip"
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"
)

const CheckerArtifactSchemaVersion = "checker-artifact-v1"

type checkerArtifactMetadata struct {
	ArtifactSchemaVersion string                    `json:"artifactSchemaVersion"`
	ToolchainFingerprint  string                    `json:"toolchainFingerprint"`
	LanguageKey           string                    `json:"languageKey"`
	Files                 []checkerArtifactFileMeta `json:"files"`
}

type checkerArtifactFileMeta struct {
	Path   string `json:"path"`
	Sha256 string `json:"sha256"`
	Mode   int64  `json:"mode"`
}

func (engine *Engine) CheckerToolchain(languageKey string) (CheckerToolchain, error) {
	profile, ok := LanguageProfiles[languageKey]
	if !ok {
		return CheckerToolchain{}, fmt.Errorf("unsupported checker language %q", languageKey)
	}
	return CheckerToolchain{
		LanguageKey:          languageKey,
		ToolchainFingerprint: checkerToolchainFingerprint(engine.version, profile),
	}, nil
}

func (engine *Engine) BuildCheckerArtifact(ctx context.Context, request CheckerBuildRequest) (CheckerBuildResponse, error) {
	profile, ok := LanguageProfiles[request.LanguageKey]
	if !ok {
		return CheckerBuildResponse{}, fmt.Errorf("unsupported checker language %q", request.LanguageKey)
	}

	buildRoot := filepath.Join(engine.cfg.WorkDir, "build")
	if err := ensureSandboxRootDir(buildRoot); err != nil {
		return CheckerBuildResponse{}, err
	}

	sandbox := engine.SandboxIdentity(0)
	jobID := safePathComponent(fmt.Sprintf("checker-build-%s-%d", request.LanguageKey, time.Now().UnixNano()))
	buildDir := filepath.Join(buildRoot, jobID)
	if err := recreateDir(buildDir, sandbox.UID, sandbox.GID); err != nil {
		return CheckerBuildResponse{}, err
	}
	defer os.RemoveAll(buildDir)

	sourcePath := filepath.Join(buildDir, profile.SourceFilename)
	sourceRef := assetRef{
		Key:           request.Source.StorageKey,
		DownloadURL:   request.Source.DownloadURL,
		ContentBase64: request.Source.ContentBase64,
		Sha256:        request.Source.Sha256,
	}
	if err := engine.assets.fetchSource(ctx, sourceRef, sourcePath); err != nil {
		return CheckerBuildResponse{}, fmt.Errorf("fetch checker source: %w", err)
	}
	_ = os.Chown(sourcePath, int(sandbox.UID), int(sandbox.GID))

	compileResult, err := engine.exec.Run(ctx, ExecSpec{
		Name:           jobID,
		Dir:            buildDir,
		Command:        profile.CompileCommand,
		UID:            sandbox.UID,
		GID:            sandbox.GID,
		WallTimeLimit:  time.Duration(profile.CompileTimeoutS) * time.Second,
		CPUTimeLimitMs: int64(profile.CompileTimeoutS * 1000),
		MemoryLimitKb:  profile.CompileMemoryLimitKb,
		OutputLimitKb:  profile.CompileOutputLimitKb,
		ProcessLimit:   profile.CompileProcessLimit,
		SeccompEnabled: true,
		SeccompPolicy:  "compile",
	})
	if err != nil {
		return CheckerBuildResponse{}, fmt.Errorf("checker compile execution: %w", err)
	}
	if compileResult.CPUTimeExceeded || compileResult.WallTimeExceeded {
		return CheckerBuildResponse{}, fmt.Errorf("checker compilation timed out")
	}
	if compileResult.MemoryExceeded {
		return CheckerBuildResponse{}, fmt.Errorf("checker compilation exceeded memory limit")
	}
	if compileResult.OutputExceeded {
		return CheckerBuildResponse{}, fmt.Errorf("checker compilation output exceeded limit")
	}
	if compileResult.ExitCode == nil || *compileResult.ExitCode != 0 {
		return CheckerBuildResponse{}, fmt.Errorf("checker compilation failed: %s", truncateString(checkerCompileOutput(compileResult), 4096))
	}

	requiredCheckerArtifactPath := filepath.Join(buildDir, profile.ExecutableFilename)
	if _, err := os.Stat(requiredCheckerArtifactPath); err != nil {
		return CheckerBuildResponse{}, fmt.Errorf("compiled checker executable missing: %w", err)
	}

	toolchainFingerprint := checkerToolchainFingerprint(engine.version, profile)
	archiveBytes, err := buildCheckerArtifactArchive(buildDir, profile, toolchainFingerprint)
	if err != nil {
		return CheckerBuildResponse{}, err
	}
	artifactHash := sha256.Sum256(archiveBytes)

	return CheckerBuildResponse{
		LanguageKey:           request.LanguageKey,
		ToolchainFingerprint:  toolchainFingerprint,
		ArtifactSchemaVersion: CheckerArtifactSchemaVersion,
		ArtifactBase64:        base64.StdEncoding.EncodeToString(archiveBytes),
		ArtifactSha256:        hex.EncodeToString(artifactHash[:]),
		ArtifactSizeBytes:     int64(len(archiveBytes)),
		CompileOutput:         truncateString(checkerCompileOutput(compileResult), 65536),
	}, nil
}

func (engine *Engine) prepareCheckerArtifact(ctx context.Context, sandbox SandboxIdentity, jobID string, checker CheckerSpec, checkerProfile LanguageProfile, buildDir string) (string, error) {
	artifactPath, err := engine.assets.ensureCached(ctx, assetRef{
		Key:           checker.Artifact.StorageKey,
		DownloadURL:   checker.Artifact.DownloadURL,
		ContentBase64: checker.Artifact.ContentBase64,
		Sha256:        checker.Artifact.Sha256,
	})
	if err != nil {
		return "", fmt.Errorf("fetch checker artifact: %w", err)
	}

	checkerBuildDir := filepath.Join(buildDir, "checker")
	if err := recreateDir(checkerBuildDir, sandbox.UID, sandbox.GID); err != nil {
		return "", err
	}

	if err := extractCheckerArtifact(
		artifactPath,
		checkerBuildDir,
		checkerProfile,
		checkerToolchainFingerprint(engine.version, checkerProfile),
		sandbox.UID,
		sandbox.GID,
	); err != nil {
		return "", err
	}

	return checkerBuildDir, nil
}

func checkerToolchainFingerprint(version string, profile LanguageProfile) string {
	payload, _ := json.Marshal(map[string]any{
		"artifactSchemaVersion": CheckerArtifactSchemaVersion,
		"runnerVersion":         version,
		"languageKey":           profile.Key,
		"sourceFilename":        profile.SourceFilename,
		"executableFilename":    profile.ExecutableFilename,
		"artifactPatterns":      profile.ArtifactGlobs(),
		"compileCommand":        profile.CompileCommand,
		"runCommand":            profile.RunCommand,
	})
	hash := sha256.Sum256(payload)
	return hex.EncodeToString(hash[:])
}

func buildCheckerArtifactArchive(buildDir string, profile LanguageProfile, toolchainFingerprint string) ([]byte, error) {
	type artifactFile struct {
		absPath  string
		relPath  string
		mode     int64
		contents []byte
		sha256   string
	}

	artifacts := make([]artifactFile, 0)
	seen := make(map[string]struct{})

	for _, pattern := range profile.ArtifactGlobs() {
		matches, err := filepath.Glob(filepath.Join(buildDir, pattern))
		if err != nil {
			return nil, fmt.Errorf("invalid artifact pattern %q: %w", pattern, err)
		}

		for _, absPath := range matches {
			info, err := os.Stat(absPath)
			if err != nil {
				return nil, err
			}
			if !info.Mode().IsRegular() {
				continue
			}

			relPath, err := filepath.Rel(buildDir, absPath)
			if err != nil {
				return nil, err
			}
			relPath = filepath.ToSlash(relPath)
			if relPath == "" || relPath == "." || strings.HasPrefix(relPath, "../") {
				return nil, fmt.Errorf("invalid artifact path %q", relPath)
			}
			if _, ok := seen[relPath]; ok {
				continue
			}

			contents, err := os.ReadFile(absPath)
			if err != nil {
				return nil, err
			}
			hash := sha256.Sum256(contents)
			artifacts = append(artifacts, artifactFile{
				absPath:  absPath,
				relPath:  relPath,
				mode:     0o400,
				contents: contents,
				sha256:   hex.EncodeToString(hash[:]),
			})
			seen[relPath] = struct{}{}
		}
	}

	if len(artifacts) == 0 {
		return nil, fmt.Errorf("no checker artifacts matched %s", strings.Join(profile.ArtifactGlobs(), ", "))
	}

	sort.Slice(artifacts, func(i int, j int) bool {
		return artifacts[i].relPath < artifacts[j].relPath
	})

	metadata := checkerArtifactMetadata{
		ArtifactSchemaVersion: CheckerArtifactSchemaVersion,
		ToolchainFingerprint:  toolchainFingerprint,
		LanguageKey:           profile.Key,
		Files:                 make([]checkerArtifactFileMeta, 0, len(artifacts)),
	}
	for _, artifact := range artifacts {
		metadata.Files = append(metadata.Files, checkerArtifactFileMeta{
			Path:   artifact.relPath,
			Sha256: artifact.sha256,
			Mode:   artifact.mode,
		})
	}
	metadataBytes, err := json.Marshal(metadata)
	if err != nil {
		return nil, err
	}

	var archive bytes.Buffer
	gzipWriter := gzip.NewWriter(&archive)
	tarWriter := tar.NewWriter(gzipWriter)

	writeEntry := func(name string, mode int64, body []byte) error {
		header := &tar.Header{
			Name:     name,
			Mode:     mode,
			Size:     int64(len(body)),
			Typeflag: tar.TypeReg,
		}
		if err := tarWriter.WriteHeader(header); err != nil {
			return err
		}
		_, err := tarWriter.Write(body)
		return err
	}

	if err := writeEntry("metadata.json", 0o400, metadataBytes); err != nil {
		return nil, err
	}
	for _, artifact := range artifacts {
		if err := writeEntry(artifact.relPath, artifact.mode, artifact.contents); err != nil {
			return nil, err
		}
	}

	if err := tarWriter.Close(); err != nil {
		return nil, err
	}
	if err := gzipWriter.Close(); err != nil {
		return nil, err
	}
	return archive.Bytes(), nil
}

func extractCheckerArtifact(
	artifactPath string,
	destDir string,
	profile LanguageProfile,
	expectedToolchainFingerprint string,
	uid uint32,
	gid uint32,
) error {
	file, err := os.Open(artifactPath)
	if err != nil {
		return err
	}
	defer file.Close()

	gzipReader, err := gzip.NewReader(file)
	if err != nil {
		return err
	}
	defer gzipReader.Close()

	tarReader := tar.NewReader(gzipReader)
	metadata := checkerArtifactMetadata{}
	extractedFiles := make(map[string]string)

	for {
		header, err := tarReader.Next()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return err
		}
		if header.Typeflag != tar.TypeReg {
			return fmt.Errorf("unsupported checker artifact entry %q", header.Name)
		}

		relPath := filepath.ToSlash(filepath.Clean(header.Name))
		if relPath == "." || strings.HasPrefix(relPath, "../") || filepath.IsAbs(relPath) {
			return fmt.Errorf("invalid checker artifact path %q", header.Name)
		}

		contents, err := io.ReadAll(tarReader)
		if err != nil {
			return err
		}

		if relPath == "metadata.json" {
			if err := json.Unmarshal(contents, &metadata); err != nil {
				return fmt.Errorf("decode checker metadata: %w", err)
			}
			continue
		}

		targetPath := filepath.Join(destDir, filepath.FromSlash(relPath))
		if err := os.MkdirAll(filepath.Dir(targetPath), 0o700); err != nil {
			return err
		}
		if err := writeOwnedFile(targetPath, contents, uid, gid, 0o400); err != nil {
			return err
		}

		hash := sha256.Sum256(contents)
		extractedFiles[relPath] = hex.EncodeToString(hash[:])
	}

	if metadata.ArtifactSchemaVersion != CheckerArtifactSchemaVersion {
		return fmt.Errorf("checker artifact schema mismatch: expected %s, got %s", CheckerArtifactSchemaVersion, metadata.ArtifactSchemaVersion)
	}
	if metadata.ToolchainFingerprint != expectedToolchainFingerprint {
		return fmt.Errorf("checker toolchain fingerprint mismatch")
	}
	if metadata.LanguageKey != profile.Key {
		return fmt.Errorf("checker artifact language mismatch: expected %s, got %s", profile.Key, metadata.LanguageKey)
	}
	if len(metadata.Files) == 0 {
		return fmt.Errorf("checker artifact has no files")
	}

	for _, fileMeta := range metadata.Files {
		actualHash, ok := extractedFiles[fileMeta.Path]
		if !ok {
			return fmt.Errorf("checker artifact missing %s", fileMeta.Path)
		}
		if actualHash != fileMeta.Sha256 {
			return fmt.Errorf("checker artifact hash mismatch for %s", fileMeta.Path)
		}
		targetPath := filepath.Join(destDir, filepath.FromSlash(fileMeta.Path))
		if err := os.Chown(targetPath, int(uid), int(gid)); err != nil {
			return err
		}
		if err := os.Chmod(targetPath, os.FileMode(fileMeta.Mode)); err != nil {
			return err
		}
	}

	requiredCheckerArtifactPath := filepath.Join(destDir, profile.ExecutableFilename)
	if _, err := os.Stat(requiredCheckerArtifactPath); err != nil {
		return fmt.Errorf("checker executable missing from artifact: %w", err)
	}

	return nil
}

func checkerCompileOutput(result ExecResult) string {
	parts := make([]string, 0, 2)
	if strings.TrimSpace(result.Stdout) != "" {
		parts = append(parts, strings.TrimSpace(result.Stdout))
	}
	if strings.TrimSpace(result.Stderr) != "" {
		parts = append(parts, strings.TrimSpace(result.Stderr))
	}
	return strings.Join(parts, "\n")
}
