package config

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

type Config struct {
	ListenAddr           string `json:"listenAddr"`
	AuthToken            string `json:"-"`
	ExecutionEnabled     bool   `json:"executionEnabled"`
	MaxParallelJobs      int    `json:"maxParallelJobs"`
	MaxQueueSize         int    `json:"maxQueueSize"`
	JobRetentionSeconds  int    `json:"jobRetentionSeconds"`
	JobLeaseSeconds      int    `json:"jobLeaseSeconds"`
	JobMaxAttempts       int    `json:"jobMaxAttempts"`
	RedisURL             string `json:"-"`
	RedisKeyPrefix       string `json:"redisKeyPrefix,omitempty"`
	CacheDir             string `json:"cacheDir"`
	CacheMaxMB           int    `json:"cacheMaxMb"`
	CacheMaxAgeSeconds   int    `json:"cacheMaxAgeSeconds"`
	CacheEvictMinAgeSec  int    `json:"cacheEvictMinAgeSeconds"`
	CacheCleanupEverySec int    `json:"cacheCleanupIntervalSeconds"`
	WorkDir              string `json:"workDir"`
	CgroupRoot           string `json:"cgroupRoot"`
	SandboxdSocket       string `json:"sandboxdSocket,omitempty"`
	TaskIsolation        string `json:"taskIsolation,omitempty"`
	RunUID               uint32 `json:"runUid"`
	RunGID               uint32 `json:"runGid"`
	MinFreeDiskMB        int    `json:"minFreeDiskMb"`
	NetworkDisabled      bool   `json:"networkDisabled"`
	RequireCgroupV2      bool   `json:"requireCgroupV2"`
	RequireTmpfsWorkdir  bool   `json:"requireTmpfsWorkdir"`
	TargetUsageEnabled   bool   `json:"targetUsageEnabled"`
	CPUAffinity          []int  `json:"cpuAffinity"`
}

func Load() (Config, error) {
	cfg := Config{
		ListenAddr:           envString("FAST_RUNNER_LISTEN_ADDR", ":4020"),
		AuthToken:            envString("FAST_RUNNER_AUTH_TOKEN", ""),
		ExecutionEnabled:     envBool("FAST_RUNNER_EXECUTION_ENABLED", false),
		MaxParallelJobs:      envInt("FAST_RUNNER_MAX_PARALLEL_JOBS", 1),
		MaxQueueSize:         envInt("FAST_RUNNER_MAX_QUEUE_SIZE", 64),
		JobRetentionSeconds:  envInt("FAST_RUNNER_JOB_RETENTION_SECONDS", 3600),
		JobLeaseSeconds:      envInt("FAST_RUNNER_JOB_LEASE_SECONDS", 60),
		JobMaxAttempts:       envInt("FAST_RUNNER_JOB_MAX_ATTEMPTS", 3),
		RedisURL:             envString("FAST_RUNNER_REDIS_URL", envString("JUDGE_REDIS_URL", "")),
		RedisKeyPrefix:       envString("FAST_RUNNER_REDIS_KEY_PREFIX", "loj:fastrunner"),
		CacheDir:             envString("FAST_RUNNER_CACHE_DIR", "/var/lib/loj/testcase-cache"),
		CacheMaxMB:           envInt("FAST_RUNNER_CACHE_MAX_MB", 8192),
		CacheMaxAgeSeconds:   envInt("FAST_RUNNER_CACHE_MAX_AGE_SECONDS", 7*24*60*60),
		CacheEvictMinAgeSec:  envInt("FAST_RUNNER_CACHE_EVICT_MIN_AGE_SECONDS", 60*60),
		CacheCleanupEverySec: envInt("FAST_RUNNER_CACHE_CLEANUP_INTERVAL_SECONDS", 5*60),
		WorkDir:              envString("FAST_RUNNER_WORK_DIR", "/run/loj-fastrunner"),
		CgroupRoot:           envString("FAST_RUNNER_CGROUP_ROOT", "/sys/fs/cgroup/loj-fastrunner"),
		SandboxdSocket:       envString("FAST_RUNNER_SANDBOXD_SOCKET", ""),
		TaskIsolation:        envString("FAST_RUNNER_TASK_ISOLATION", ""),
		RunUID:               uint32(envInt("FAST_RUNNER_RUN_UID", 50000)),
		RunGID:               uint32(envInt("FAST_RUNNER_RUN_GID", 50000)),
		MinFreeDiskMB:        envInt("FAST_RUNNER_MIN_FREE_DISK_MB", 4096),
		NetworkDisabled:      envBool("FAST_RUNNER_NETWORK_DISABLED", true),
		RequireCgroupV2:      envBool("FAST_RUNNER_REQUIRE_CGROUP_V2", true),
		RequireTmpfsWorkdir:  envBool("FAST_RUNNER_REQUIRE_TMPFS_WORKDIR", true),
		TargetUsageEnabled:   envBool("FAST_RUNNER_TARGET_USAGE_ENABLED", true),
	}

	cpuAffinity, err := envCPUList("FAST_RUNNER_CPU_AFFINITY")
	if err != nil {
		return Config{}, err
	}
	cfg.CPUAffinity = cpuAffinity

	if err := applyTaskIsolation(&cfg); err != nil {
		return Config{}, err
	}

	if cfg.MaxParallelJobs < 1 {
		return Config{}, fmt.Errorf("FAST_RUNNER_MAX_PARALLEL_JOBS must be >= 1")
	}
	if cfg.RunUID == 0 || cfg.RunGID == 0 {
		return Config{}, fmt.Errorf("FAST_RUNNER_RUN_UID and FAST_RUNNER_RUN_GID must be non-zero")
	}
	if uint64(cfg.RunUID)+uint64(cfg.MaxParallelJobs)-1 > uint64(^uint32(0)) {
		return Config{}, fmt.Errorf("FAST_RUNNER_RUN_UID plus FAST_RUNNER_MAX_PARALLEL_JOBS overflows uint32")
	}
	if uint64(cfg.RunGID)+uint64(cfg.MaxParallelJobs)-1 > uint64(^uint32(0)) {
		return Config{}, fmt.Errorf("FAST_RUNNER_RUN_GID plus FAST_RUNNER_MAX_PARALLEL_JOBS overflows uint32")
	}
	if cfg.MaxQueueSize < 0 {
		return Config{}, fmt.Errorf("FAST_RUNNER_MAX_QUEUE_SIZE must be >= 0")
	}
	if cfg.JobRetentionSeconds < 60 {
		return Config{}, fmt.Errorf("FAST_RUNNER_JOB_RETENTION_SECONDS must be >= 60")
	}
	if cfg.JobLeaseSeconds < 10 {
		return Config{}, fmt.Errorf("FAST_RUNNER_JOB_LEASE_SECONDS must be >= 10")
	}
	if cfg.JobMaxAttempts < 1 {
		return Config{}, fmt.Errorf("FAST_RUNNER_JOB_MAX_ATTEMPTS must be >= 1")
	}
	if strings.TrimSpace(cfg.RedisKeyPrefix) == "" {
		return Config{}, fmt.Errorf("FAST_RUNNER_REDIS_KEY_PREFIX is required")
	}
	if cfg.MinFreeDiskMB < 0 {
		return Config{}, fmt.Errorf("FAST_RUNNER_MIN_FREE_DISK_MB must be >= 0")
	}
	if cfg.CacheMaxMB < 0 {
		return Config{}, fmt.Errorf("FAST_RUNNER_CACHE_MAX_MB must be >= 0")
	}
	if cfg.CacheMaxAgeSeconds < 0 {
		return Config{}, fmt.Errorf("FAST_RUNNER_CACHE_MAX_AGE_SECONDS must be >= 0")
	}
	if cfg.CacheEvictMinAgeSec < 0 {
		return Config{}, fmt.Errorf("FAST_RUNNER_CACHE_EVICT_MIN_AGE_SECONDS must be >= 0")
	}
	if cfg.CacheCleanupEverySec < 60 {
		return Config{}, fmt.Errorf("FAST_RUNNER_CACHE_CLEANUP_INTERVAL_SECONDS must be >= 60")
	}
	if strings.TrimSpace(cfg.CacheDir) == "" {
		return Config{}, fmt.Errorf("FAST_RUNNER_CACHE_DIR is required")
	}
	if strings.TrimSpace(cfg.WorkDir) == "" {
		return Config{}, fmt.Errorf("FAST_RUNNER_WORK_DIR is required")
	}
	if strings.TrimSpace(cfg.CgroupRoot) == "" {
		return Config{}, fmt.Errorf("FAST_RUNNER_CGROUP_ROOT is required")
	}

	return cfg, nil
}

func applyTaskIsolation(cfg *Config) error {
	switch strings.ToLower(strings.TrimSpace(cfg.TaskIsolation)) {
	case "", "none":
		return nil
	case "ecs-task":
		taskID, err := ecsTaskIDFromMetadata()
		if err != nil {
			return err
		}
		baseWorkDir := cfg.WorkDir
		cfg.WorkDir = filepath.Join(baseWorkDir, taskID)

		socketName := "sandboxd.sock"
		if strings.TrimSpace(cfg.SandboxdSocket) != "" {
			socketName = filepath.Base(cfg.SandboxdSocket)
		}
		cfg.SandboxdSocket = filepath.Join(cfg.WorkDir, socketName)
		return nil
	default:
		return fmt.Errorf("FAST_RUNNER_TASK_ISOLATION must be empty, none, or ecs-task")
	}
}

func ecsTaskIDFromMetadata() (string, error) {
	metadataURI := strings.TrimRight(os.Getenv("ECS_CONTAINER_METADATA_URI_V4"), "/")
	if metadataURI == "" {
		metadataURI = strings.TrimRight(os.Getenv("ECS_CONTAINER_METADATA_URI"), "/")
	}
	if metadataURI == "" {
		return "", fmt.Errorf("FAST_RUNNER_TASK_ISOLATION=ecs-task requires ECS_CONTAINER_METADATA_URI_V4")
	}

	ctx, cancel := context.WithTimeout(context.Background(), time.Second)
	defer cancel()

	request, err := http.NewRequestWithContext(ctx, http.MethodGet, metadataURI+"/task", nil)
	if err != nil {
		return "", err
	}

	response, err := http.DefaultClient.Do(request)
	if err != nil {
		return "", fmt.Errorf("read ECS task metadata: %w", err)
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return "", fmt.Errorf("read ECS task metadata: HTTP %d", response.StatusCode)
	}

	var payload struct {
		TaskARN string `json:"TaskARN"`
	}
	if err := json.NewDecoder(response.Body).Decode(&payload); err != nil {
		return "", fmt.Errorf("decode ECS task metadata: %w", err)
	}
	taskARN := strings.TrimSpace(payload.TaskARN)
	if taskARN == "" {
		return "", fmt.Errorf("ECS task metadata did not include TaskARN")
	}

	parts := strings.Split(taskARN, "/")
	taskID := sanitizeTaskID(parts[len(parts)-1])
	if taskID == "" {
		return "", fmt.Errorf("ECS task metadata TaskARN did not include a usable task id")
	}
	return taskID, nil
}

func sanitizeTaskID(value string) string {
	var builder strings.Builder
	for _, r := range value {
		if r >= 'a' && r <= 'z' ||
			r >= 'A' && r <= 'Z' ||
			r >= '0' && r <= '9' ||
			r == '-' ||
			r == '_' {
			builder.WriteRune(r)
		}
	}
	return builder.String()
}

func envString(name string, fallback string) string {
	value := strings.TrimSpace(os.Getenv(name))
	if value == "" {
		return fallback
	}
	return value
}

func envInt(name string, fallback int) int {
	value := strings.TrimSpace(os.Getenv(name))
	if value == "" {
		return fallback
	}
	parsed, err := strconv.Atoi(value)
	if err != nil {
		return fallback
	}
	return parsed
}

func envBool(name string, fallback bool) bool {
	value := strings.TrimSpace(strings.ToLower(os.Getenv(name)))
	if value == "" {
		return fallback
	}
	switch value {
	case "1", "true", "yes", "on":
		return true
	case "0", "false", "no", "off":
		return false
	default:
		return fallback
	}
}

func envCPUList(name string) ([]int, error) {
	value := strings.TrimSpace(os.Getenv(name))
	if value == "" {
		return nil, nil
	}

	parts := strings.Split(value, ",")
	cpus := make([]int, 0, len(parts))
	seen := make(map[int]struct{}, len(parts))

	for _, part := range parts {
		part = strings.TrimSpace(part)
		if part == "" {
			continue
		}
		cpu, err := strconv.Atoi(part)
		if err != nil {
			return nil, fmt.Errorf("%s contains invalid CPU id %q", name, part)
		}
		if cpu < 0 {
			return nil, fmt.Errorf("%s contains negative CPU id %d", name, cpu)
		}
		if _, ok := seen[cpu]; ok {
			return nil, fmt.Errorf("%s contains duplicate CPU id %d", name, cpu)
		}
		seen[cpu] = struct{}{}
		cpus = append(cpus, cpu)
	}

	return cpus, nil
}
