package runner

import (
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestAssetStorePreservesUnicodeBase64Content(t *testing.T) {
	content := []byte("\ud55c\uae00\U0001f642\n\u6f22\u5b57\n")
	sum := sha256.Sum256(content)

	store := newAssetStore(t.TempDir())
	path, err := store.ensureCached(context.Background(), assetRef{
		ContentBase64: base64.StdEncoding.EncodeToString(content),
		Sha256:        hex.EncodeToString(sum[:]),
	})
	if err != nil {
		t.Fatalf("ensureCached failed: %v", err)
	}

	stored, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("read cached asset: %v", err)
	}
	if string(stored) != string(content) {
		t.Fatalf("cached content mismatch: got %q, want %q", string(stored), string(content))
	}
}

func TestAssetStoreRejectsLocalStorageKeyFallback(t *testing.T) {
	store := newAssetStore(t.TempDir())
	err := store.writeAsset(context.Background(), assetRef{
		Key:    "/etc/passwd",
		Sha256: strings.Repeat("0", sha256.Size*2),
	}, filepath.Join(t.TempDir(), "out"))
	if err == nil {
		t.Fatal("expected storageKey-only asset to be rejected")
	}
	if !strings.Contains(err.Error(), "metadata only") {
		t.Fatalf("unexpected error: %v", err)
	}
}
