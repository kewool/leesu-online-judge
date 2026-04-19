package runner

import (
	"context"
	"log"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"github.com/ohxorud-dev/puri/infra/loj-fastrunner/internal/config"
)

type cacheFile struct {
	path    string
	size    int64
	modTime time.Time
}

type CacheCleanupStats struct {
	Files        int   `json:"files"`
	Bytes        int64 `json:"bytes"`
	DeletedFiles int   `json:"deletedFiles"`
	DeletedBytes int64 `json:"deletedBytes"`
}

func StartCacheCleanupLoop(ctx context.Context, cfg config.Config) {
	interval := time.Duration(cfg.CacheCleanupEverySec) * time.Second
	if interval < time.Minute {
		interval = time.Minute
	}

	go func() {
		runCacheCleanup(cfg)

		ticker := time.NewTicker(interval)
		defer ticker.Stop()

		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				runCacheCleanup(cfg)
			}
		}
	}()
}

func runCacheCleanup(cfg config.Config) {
	stats, err := CleanupCache(cfg)
	if err != nil {
		log.Printf("cache cleanup failed: %v", err)
		return
	}
	if stats.DeletedFiles > 0 {
		log.Printf("cache cleanup removed %d files (%d bytes), cache now has %d files (%d bytes)", stats.DeletedFiles, stats.DeletedBytes, stats.Files, stats.Bytes)
	}
}

func CleanupCache(cfg config.Config) (CacheCleanupStats, error) {
	maxBytes := int64(cfg.CacheMaxMB) * 1024 * 1024
	maxAge := time.Duration(cfg.CacheMaxAgeSeconds) * time.Second
	minEvictAge := time.Duration(cfg.CacheEvictMinAgeSec) * time.Second
	now := time.Now()

	stats := CacheCleanupStats{}
	files := make([]cacheFile, 0)

	err := filepath.WalkDir(cfg.CacheDir, func(path string, entry os.DirEntry, walkErr error) error {
		if walkErr != nil {
			if os.IsNotExist(walkErr) {
				return nil
			}
			return walkErr
		}
		if entry.IsDir() {
			return nil
		}
		if !isCacheBlobPath(path) {
			return nil
		}

		info, err := entry.Info()
		if err != nil {
			if os.IsNotExist(err) {
				return nil
			}
			return err
		}
		if !info.Mode().IsRegular() {
			return nil
		}

		file := cacheFile{path: path, size: info.Size(), modTime: info.ModTime()}
		if maxAge > 0 && now.Sub(file.modTime) > maxAge {
			if removeCacheFile(file.path) == nil {
				stats.DeletedFiles++
				stats.DeletedBytes += file.size
			}
			return nil
		}

		stats.Files++
		stats.Bytes += file.size
		files = append(files, file)
		return nil
	})
	if err != nil {
		if os.IsNotExist(err) {
			return stats, nil
		}
		return stats, err
	}

	if maxBytes > 0 && stats.Bytes > maxBytes {
		sort.Slice(files, func(i, j int) bool {
			return files[i].modTime.Before(files[j].modTime)
		})
		for _, file := range files {
			if stats.Bytes <= maxBytes {
				break
			}
			if minEvictAge > 0 && now.Sub(file.modTime) < minEvictAge {
				continue
			}
			if removeCacheFile(file.path) != nil {
				continue
			}
			stats.Files--
			stats.Bytes -= file.size
			stats.DeletedFiles++
			stats.DeletedBytes += file.size
		}
	}

	_ = pruneEmptyCacheDirs(filepath.Join(cfg.CacheDir, "sha256"))
	return stats, nil
}

func isCacheBlobPath(path string) bool {
	name := filepath.Base(path)
	return strings.HasSuffix(name, ".blob")
}

func removeCacheFile(path string) error {
	if err := os.Remove(path); err != nil && !os.IsNotExist(err) {
		return err
	}
	return nil
}

func pruneEmptyCacheDirs(root string) error {
	entries, err := os.ReadDir(root)
	if err != nil {
		if os.IsNotExist(err) {
			return nil
		}
		return err
	}

	for _, entry := range entries {
		if !entry.IsDir() {
			continue
		}
		path := filepath.Join(root, entry.Name())
		childEntries, err := os.ReadDir(path)
		if err != nil {
			continue
		}
		if len(childEntries) == 0 {
			_ = os.Remove(path)
		}
	}
	return nil
}
