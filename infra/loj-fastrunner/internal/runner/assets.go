package runner

import (
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"
)

type assetRef struct {
	Key           string
	DownloadURL   string
	ContentBase64 string
	Sha256        string
}

type assetStore struct {
	cacheDir string
	client   *http.Client
}

func newAssetStore(cacheDir string) assetStore {
	return assetStore{
		cacheDir: cacheDir,
		client: &http.Client{
			Timeout: 30 * time.Second,
		},
	}
}

func (store assetStore) fetchSource(ctx context.Context, ref assetRef, destPath string) error {
	if err := os.MkdirAll(filepath.Dir(destPath), 0o700); err != nil {
		return err
	}
	return store.writeAsset(ctx, ref, destPath)
}

func (store assetStore) ensureCached(ctx context.Context, ref assetRef) (string, error) {
	hash, err := normalizeSha256(ref.Sha256)
	if err != nil {
		return "", err
	}

	cachePath := filepath.Join(store.cacheDir, "sha256", hash[:2], hash+".blob")
	if err := verifyFileSha256(cachePath, hash); err == nil {
		now := time.Now()
		_ = os.Chtimes(cachePath, now, now)
		return cachePath, nil
	}

	if err := os.Remove(cachePath); err != nil && !os.IsNotExist(err) {
		return "", err
	}
	if err := os.MkdirAll(filepath.Dir(cachePath), 0o700); err != nil {
		return "", err
	}

	tmpFile, err := os.CreateTemp(filepath.Dir(cachePath), ".download-*")
	if err != nil {
		return "", err
	}
	tmpPath := tmpFile.Name()
	_ = tmpFile.Close()
	defer os.Remove(tmpPath)

	if err := store.writeAsset(ctx, ref, tmpPath); err != nil {
		return "", err
	}
	if err := verifyFileSha256(tmpPath, hash); err != nil {
		return "", err
	}
	if err := os.Rename(tmpPath, cachePath); err != nil {
		return "", err
	}
	return cachePath, nil
}

func (store assetStore) ensureCachedByKey(ctx context.Context, namespace string, ref assetRef) (string, error) {
	cacheKey := strings.TrimSpace(ref.Key)
	if cacheKey == "" {
		return "", fmt.Errorf("storageKey is required for keyed cache")
	}
	keyHashBytes := sha256.Sum256([]byte(namespace + "\x00" + cacheKey))
	keyHash := hex.EncodeToString(keyHashBytes[:])
	cachePath := filepath.Join(store.cacheDir, "keyed", safePathComponent(namespace), keyHash[:2], keyHash+".blob")
	if info, err := os.Stat(cachePath); err == nil && info.Mode().IsRegular() {
		now := time.Now()
		_ = os.Chtimes(cachePath, now, now)
		return cachePath, nil
	} else if err != nil && !os.IsNotExist(err) {
		return "", err
	}

	if err := os.Remove(cachePath); err != nil && !os.IsNotExist(err) {
		return "", err
	}
	if err := os.MkdirAll(filepath.Dir(cachePath), 0o700); err != nil {
		return "", err
	}

	tmpFile, err := os.CreateTemp(filepath.Dir(cachePath), ".download-*")
	if err != nil {
		return "", err
	}
	tmpPath := tmpFile.Name()
	_ = tmpFile.Close()
	defer os.Remove(tmpPath)

	if err := store.writeOpaqueAsset(ctx, ref, tmpPath); err != nil {
		return "", err
	}
	if err := os.Rename(tmpPath, cachePath); err != nil {
		return "", err
	}
	return cachePath, nil
}

func (store assetStore) writeAsset(ctx context.Context, ref assetRef, destPath string) error {
	hash, err := normalizeSha256(ref.Sha256)
	if err != nil {
		return err
	}

	tmpPath := destPath + ".tmp"
	out, err := os.OpenFile(tmpPath, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o600)
	if err != nil {
		return err
	}

	writeErr := store.copyAsset(ctx, ref, out)
	closeErr := out.Close()
	if writeErr != nil {
		_ = os.Remove(tmpPath)
		return writeErr
	}
	if closeErr != nil {
		_ = os.Remove(tmpPath)
		return closeErr
	}
	if err := verifyFileSha256(tmpPath, hash); err != nil {
		_ = os.Remove(tmpPath)
		return err
	}
	if err := os.Rename(tmpPath, destPath); err != nil {
		_ = os.Remove(tmpPath)
		return err
	}
	return nil
}

func (store assetStore) writeOpaqueAsset(ctx context.Context, ref assetRef, destPath string) error {
	tmpPath := destPath + ".tmp"
	out, err := os.OpenFile(tmpPath, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o600)
	if err != nil {
		return err
	}

	writeErr := store.copyAsset(ctx, ref, out)
	closeErr := out.Close()
	if writeErr != nil {
		_ = os.Remove(tmpPath)
		return writeErr
	}
	if closeErr != nil {
		_ = os.Remove(tmpPath)
		return closeErr
	}
	if err := os.Rename(tmpPath, destPath); err != nil {
		_ = os.Remove(tmpPath)
		return err
	}
	return nil
}

func (store assetStore) copyAsset(ctx context.Context, ref assetRef, out io.Writer) error {
	if ref.ContentBase64 != "" {
		decoder := base64.NewDecoder(base64.StdEncoding, strings.NewReader(ref.ContentBase64))
		_, err := io.Copy(out, decoder)
		return err
	}

	if ref.DownloadURL != "" {
		request, err := http.NewRequestWithContext(ctx, http.MethodGet, ref.DownloadURL, nil)
		if err != nil {
			return err
		}
		response, err := store.client.Do(request)
		if err != nil {
			return err
		}
		defer response.Body.Close()
		if response.StatusCode < 200 || response.StatusCode >= 300 {
			return fmt.Errorf("download failed with status %d", response.StatusCode)
		}
		_, err = io.Copy(out, response.Body)
		return err
	}

	if ref.Key != "" {
		return fmt.Errorf("storageKey is metadata only; provide downloadUrl or contentBase64")
	}

	return fmt.Errorf("asset has no supported source")
}

func normalizeSha256(value string) (string, error) {
	normalized := strings.ToLower(strings.TrimSpace(value))
	if len(normalized) != sha256.Size*2 {
		return "", fmt.Errorf("invalid sha256 length")
	}
	if _, err := hex.DecodeString(normalized); err != nil {
		return "", fmt.Errorf("invalid sha256 hex: %w", err)
	}
	return normalized, nil
}

func verifyFileSha256(path string, expected string) error {
	file, err := os.Open(path)
	if err != nil {
		return err
	}
	defer file.Close()

	hasher := sha256.New()
	if _, err := io.Copy(hasher, file); err != nil {
		return err
	}
	actual := hex.EncodeToString(hasher.Sum(nil))
	if actual != expected {
		return fmt.Errorf("sha256 mismatch for %s: expected %s, got %s", path, expected, actual)
	}
	return nil
}
