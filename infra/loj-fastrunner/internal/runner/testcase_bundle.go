package runner

import (
	"archive/zip"
	"context"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
)

type preparedTestcaseBundle struct {
	rootDir string
}

func (bundle *preparedTestcaseBundle) inputPath(testcase CaseSpec) string {
	return filepath.Join(bundle.rootDir, "cases", fmt.Sprintf("%d.in", testcase.Index))
}

func (bundle *preparedTestcaseBundle) outputPath(testcase CaseSpec) string {
	return filepath.Join(bundle.rootDir, "cases", fmt.Sprintf("%d.out", testcase.Index))
}

func (engine *Engine) prepareTestcaseBundle(ctx context.Context, request JobRequest, sandbox SandboxIdentity, buildDir string) (*preparedTestcaseBundle, error) {
	if !request.usesTestcaseBundle() || request.TestcaseBundle == nil {
		return nil, nil
	}

	ref := assetRef{
		Key:           request.TestcaseBundle.StorageKey,
		DownloadURL:   request.TestcaseBundle.DownloadURL,
		ContentBase64: request.TestcaseBundle.ContentBase64,
	}

	var (
		bundlePath string
		err        error
	)
	if strings.TrimSpace(ref.Key) != "" {
		bundlePath, err = engine.assets.ensureCachedByKey(ctx, "testcase-bundles", ref)
	} else {
		bundlePath = filepath.Join(buildDir, "testcase-bundle.zip")
		err = engine.assets.writeOpaqueAsset(ctx, ref, bundlePath)
	}
	if err != nil {
		return nil, err
	}

	bundleDir := filepath.Join(buildDir, "testcases")
	if err := recreateDir(bundleDir, sandbox.UID, sandbox.GID); err != nil {
		return nil, err
	}
	if err := extractZipBundle(bundlePath, bundleDir, sandbox.UID, sandbox.GID); err != nil {
		return nil, err
	}
	return &preparedTestcaseBundle{rootDir: bundleDir}, nil
}

func extractZipBundle(archivePath string, destDir string, uid uint32, gid uint32) error {
	reader, err := zip.OpenReader(archivePath)
	if err != nil {
		return err
	}
	defer reader.Close()

	rootPrefix := destDir + string(os.PathSeparator)
	for _, file := range reader.File {
		normalizedName := strings.ReplaceAll(file.Name, "\\", "/")
		cleanName := filepath.Clean(normalizedName)
		if cleanName == "." || filepath.IsAbs(cleanName) || strings.HasPrefix(cleanName, ".."+string(os.PathSeparator)) || cleanName == ".." {
			return fmt.Errorf("invalid testcase bundle entry %q", file.Name)
		}
		destPath := filepath.Join(destDir, cleanName)
		if destPath != destDir && !strings.HasPrefix(destPath, rootPrefix) {
			return fmt.Errorf("invalid testcase bundle path %q", file.Name)
		}

		mode := file.Mode()
		if mode.IsDir() {
			if err := os.MkdirAll(destPath, 0o700); err != nil {
				return err
			}
			_ = os.Chown(destPath, int(uid), int(gid))
			continue
		}
		if mode&os.ModeType != 0 && !mode.IsRegular() {
			return fmt.Errorf("unsupported testcase bundle entry %q", file.Name)
		}

		if err := os.MkdirAll(filepath.Dir(destPath), 0o700); err != nil {
			return err
		}
		in, err := file.Open()
		if err != nil {
			return err
		}
		out, err := os.OpenFile(destPath, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o600)
		if err != nil {
			_ = in.Close()
			return err
		}
		_, copyErr := io.Copy(out, in)
		closeOutErr := out.Close()
		closeInErr := in.Close()
		if copyErr != nil {
			_ = os.Remove(destPath)
			return copyErr
		}
		if closeOutErr != nil {
			_ = os.Remove(destPath)
			return closeOutErr
		}
		if closeInErr != nil {
			_ = os.Remove(destPath)
			return closeInErr
		}
		_ = os.Chown(destPath, int(uid), int(gid))
	}

	return nil
}
