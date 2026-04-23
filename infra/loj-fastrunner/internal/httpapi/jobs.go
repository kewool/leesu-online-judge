package httpapi

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"os"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/redis/go-redis/v9"

	"github.com/ohxorud-dev/puri/infra/loj-fastrunner/internal/config"
	"github.com/ohxorud-dev/puri/infra/loj-fastrunner/internal/runner"
)

type JobStatus string

const (
	JobQueued    JobStatus = "QUEUED"
	JobRunning   JobStatus = "RUNNING"
	JobCompleted JobStatus = "COMPLETED"
	JobFailed    JobStatus = "FAILED"
	JobCanceled  JobStatus = "CANCELED"
)

type CaseStatus string

const (
	CasePending   CaseStatus = "PENDING"
	CaseRunning   CaseStatus = "RUNNING"
	CaseCompleted CaseStatus = "COMPLETED"
)

type jobBackend interface {
	Submit(request runner.JobRequest) (JobSnapshot, error)
	Get(jobID string) (JobSnapshot, bool)
	Cancel(jobID string) (JobSnapshot, bool)
	Stats() JobStats
	RunSync(ctx context.Context, request runner.JobRequest) (runner.JobResponse, error)
	Ready(ctx context.Context) error
}

type JobManager struct {
	backend jobBackend
}

type managedCase struct {
	CaseIndex int                `json:"caseIndex"`
	Status    CaseStatus         `json:"status"`
	Result    *runner.CaseResult `json:"result,omitempty"`
}

type JobSnapshot struct {
	JobID       string              `json:"jobId"`
	Status      JobStatus           `json:"status"`
	Phase       string              `json:"phase,omitempty"`
	CreatedAt   time.Time           `json:"createdAt"`
	StartedAt   *time.Time          `json:"startedAt,omitempty"`
	CompletedAt *time.Time          `json:"completedAt,omitempty"`
	Response    *runner.JobResponse `json:"response,omitempty"`
	Error       string              `json:"error,omitempty"`
	Cases       []managedCase       `json:"cases"`
}

type JobStats struct {
	ActiveJobs int `json:"activeJobs"`
	QueuedJobs int `json:"queuedJobs"`
	StoredJobs int `json:"storedJobs"`
}

func NewJobManager(cfg config.Config, version string) *JobManager {
	if strings.TrimSpace(cfg.RedisURL) != "" {
		backend, err := newRedisJobManager(cfg, version)
		if err != nil {
			panic(fmt.Errorf("initialize redis job manager: %w", err))
		}
		return &JobManager{backend: backend}
	}
	return &JobManager{backend: newMemoryJobManager(cfg, version)}
}

func (manager *JobManager) Submit(request runner.JobRequest) (JobSnapshot, error) {
	return manager.backend.Submit(request)
}

func (manager *JobManager) Get(jobID string) (JobSnapshot, bool) {
	return manager.backend.Get(jobID)
}

func (manager *JobManager) Cancel(jobID string) (JobSnapshot, bool) {
	return manager.backend.Cancel(jobID)
}

func (manager *JobManager) Stats() JobStats {
	return manager.backend.Stats()
}

func (manager *JobManager) RunSync(ctx context.Context, request runner.JobRequest) (runner.JobResponse, error) {
	return manager.backend.RunSync(ctx, request)
}

func (manager *JobManager) Ready(ctx context.Context) error {
	return manager.backend.Ready(ctx)
}

type memoryJobManager struct {
	mu        sync.Mutex
	cfg       config.Config
	engine    *runner.Engine
	slots     chan int
	maxQueue  int
	retention time.Duration
	jobs      map[string]*managedJob
}

type managedJob struct {
	ID          string
	Status      JobStatus
	Phase       string
	CreatedAt   time.Time
	StartedAt   *time.Time
	CompletedAt *time.Time
	Request     runner.JobRequest
	Response    *runner.JobResponse
	Error       string
	Cases       map[int]managedCase
	cancel      context.CancelFunc
}

func newMemoryJobManager(cfg config.Config, version string) *memoryJobManager {
	manager := &memoryJobManager{
		cfg:       cfg,
		engine:    runner.NewEngine(cfg, version),
		slots:     make(chan int, cfg.MaxParallelJobs),
		maxQueue:  cfg.MaxQueueSize,
		retention: time.Duration(cfg.JobRetentionSeconds) * time.Second,
		jobs:      make(map[string]*managedJob),
	}
	for slot := 0; slot < cfg.MaxParallelJobs; slot++ {
		manager.slots <- slot
	}
	go manager.cleanupLoop()
	return manager
}

func (manager *memoryJobManager) Submit(request runner.JobRequest) (JobSnapshot, error) {
	manager.mu.Lock()
	if manager.maxQueue > 0 && manager.queuedLocked() >= manager.maxQueue {
		manager.mu.Unlock()
		return JobSnapshot{}, fmt.Errorf("runner queue is full")
	}

	jobID := newJobID(request.SubmissionID)
	ctx, cancel := context.WithCancel(context.Background())
	job := &managedJob{
		ID:        jobID,
		Status:    JobQueued,
		Phase:     "QUEUED",
		CreatedAt: time.Now().UTC(),
		Request:   request,
		Cases:     make(map[int]managedCase, len(request.Cases)),
		cancel:    cancel,
	}
	for _, c := range request.Cases {
		job.Cases[c.Index] = managedCase{CaseIndex: c.Index, Status: CasePending}
	}
	manager.jobs[jobID] = job
	snapshot := job.snapshot()
	manager.mu.Unlock()

	go manager.run(ctx, jobID)
	return snapshot, nil
}

func (manager *memoryJobManager) Get(jobID string) (JobSnapshot, bool) {
	manager.mu.Lock()
	defer manager.mu.Unlock()

	job, ok := manager.jobs[jobID]
	if !ok {
		return JobSnapshot{}, false
	}
	return job.snapshot(), true
}

func (manager *memoryJobManager) Cancel(jobID string) (JobSnapshot, bool) {
	manager.mu.Lock()
	defer manager.mu.Unlock()

	job, ok := manager.jobs[jobID]
	if !ok {
		return JobSnapshot{}, false
	}
	if job.Status == JobCompleted || job.Status == JobFailed || job.Status == JobCanceled {
		return job.snapshot(), true
	}

	now := time.Now().UTC()
	job.Status = JobCanceled
	job.Phase = "COMPLETED"
	job.CompletedAt = &now
	job.Error = "Job canceled."
	if job.cancel != nil {
		job.cancel()
	}
	return job.snapshot(), true
}

func (manager *memoryJobManager) Stats() JobStats {
	manager.mu.Lock()
	defer manager.mu.Unlock()

	stats := JobStats{StoredJobs: len(manager.jobs)}
	for _, job := range manager.jobs {
		switch job.Status {
		case JobQueued:
			stats.QueuedJobs++
		case JobRunning:
			stats.ActiveJobs++
		}
	}
	return stats
}

func (manager *memoryJobManager) RunSync(ctx context.Context, request runner.JobRequest) (runner.JobResponse, error) {
	var slot int
	select {
	case slot = <-manager.slots:
	case <-ctx.Done():
		return runner.JobResponse{}, ctx.Err()
	}
	defer func() {
		manager.slots <- slot
	}()

	response, err := manager.engine.ExecuteWithSandbox(ctx, request, manager.engine.SandboxIdentity(slot), nil)
	if err != nil {
		manager.logExecutionError("sync", request, err)
		return response, err
	}
	manager.logSystemErrorResponse("sync", request, response)
	return response, nil
}

func (manager *memoryJobManager) Ready(_ context.Context) error {
	return nil
}

func (manager *memoryJobManager) run(ctx context.Context, jobID string) {
	var slot int
	select {
	case slot = <-manager.slots:
	case <-ctx.Done():
		return
	}
	defer func() {
		manager.slots <- slot
	}()

	now := time.Now().UTC()
	manager.mu.Lock()
	job, ok := manager.jobs[jobID]
	if !ok {
		manager.mu.Unlock()
		return
	}
	if job.Status == JobCanceled {
		manager.mu.Unlock()
		return
	}
	job.Status = JobRunning
	job.Phase = "COMPILING_SUBMISSION"
	job.StartedAt = &now
	request := job.Request
	manager.mu.Unlock()

	response, err := manager.engine.ExecuteWithSandbox(
		ctx,
		request,
		manager.engine.SandboxIdentity(slot),
		func(event runner.Event) {
			manager.recordEvent(jobID, event)
		},
	)

	completedAt := time.Now().UTC()
	manager.mu.Lock()
	defer manager.mu.Unlock()

	job, ok = manager.jobs[jobID]
	if !ok {
		return
	}
	if job.Status == JobCanceled {
		return
	}
	job.CompletedAt = &completedAt
	if err != nil {
		manager.logExecutionError(jobID, request, err)
		job.Status = JobFailed
		job.Phase = "COMPLETED"
		job.Error = err.Error()
		return
	}
	manager.logSystemErrorResponse(jobID, request, response)
	job.Status = JobCompleted
	job.Phase = "COMPLETED"
	job.Response = &response
}

func (manager *memoryJobManager) logExecutionError(jobID string, request runner.JobRequest, err error) {
	log.Printf(
		"loj-fastrunner execution_error job_id=%s submission_id=%s language=%s work_dir=%s sandboxd_socket=%s error=%v",
		jobID,
		request.SubmissionID,
		request.LanguageKey,
		manager.cfg.WorkDir,
		manager.cfg.SandboxdSocket,
		err,
	)
}

func (manager *memoryJobManager) logSystemErrorResponse(jobID string, request runner.JobRequest, response runner.JobResponse) {
	if response.Verdict != "SYSTEM_ERROR" {
		return
	}
	log.Printf(
		"loj-fastrunner system_error job_id=%s submission_id=%s language=%s work_dir=%s sandboxd_socket=%s message=%q cases=%d",
		jobID,
		request.SubmissionID,
		request.LanguageKey,
		manager.cfg.WorkDir,
		manager.cfg.SandboxdSocket,
		response.Message,
		len(response.Cases),
	)
}

func (manager *memoryJobManager) recordEvent(jobID string, event runner.Event) {
	manager.mu.Lock()
	defer manager.mu.Unlock()

	job, ok := manager.jobs[jobID]
	if !ok {
		return
	}
	if job.Status == JobCanceled {
		return
	}

	switch event.Type {
	case runner.EventCompileStarted:
		job.Phase = "COMPILING_SUBMISSION"
	case runner.EventCheckerPrepareStarted:
		job.Phase = "PREPARING_CHECKER"
	case runner.EventCaseStarted:
		job.Phase = "RUNNING_CASES"
		job.Cases[event.CaseIndex] = managedCase{CaseIndex: event.CaseIndex, Status: CaseRunning}
	case runner.EventCaseFinished:
		if event.Result == nil {
			return
		}
		result := *event.Result
		job.Cases[event.CaseIndex] = managedCase{CaseIndex: event.CaseIndex, Status: CaseCompleted, Result: &result}
	}
}

func (manager *memoryJobManager) queuedLocked() int {
	queued := 0
	for _, job := range manager.jobs {
		if job.Status == JobQueued {
			queued++
		}
	}
	return queued
}

func (manager *memoryJobManager) cleanupLoop() {
	ticker := time.NewTicker(time.Minute)
	defer ticker.Stop()

	for range ticker.C {
		manager.cleanupCompleted()
	}
}

func (manager *memoryJobManager) cleanupCompleted() {
	cutoff := time.Now().UTC().Add(-manager.retention)

	manager.mu.Lock()
	defer manager.mu.Unlock()

	for jobID, job := range manager.jobs {
		if job.CompletedAt == nil {
			continue
		}
		if job.CompletedAt.Before(cutoff) {
			delete(manager.jobs, jobID)
		}
	}
}

type redisJobManager struct {
	cfg           config.Config
	version       string
	engine        *runner.Engine
	client        *redis.Client
	managerID     string
	queueKey      string
	processingKey string
	leaseKey      string
	jobsKey       string
	maxQueue      int
	maxAttempts   int
	retention     time.Duration
	activeTTL     time.Duration
	lease         time.Duration
}

type redisJobRecord struct {
	ID              string              `json:"id"`
	Status          JobStatus           `json:"status"`
	Phase           string              `json:"phase,omitempty"`
	CreatedAt       time.Time           `json:"createdAt"`
	StartedAt       *time.Time          `json:"startedAt,omitempty"`
	CompletedAt     *time.Time          `json:"completedAt,omitempty"`
	Request         runner.JobRequest   `json:"request"`
	Response        *runner.JobResponse `json:"response,omitempty"`
	Error           string              `json:"error,omitempty"`
	Cases           map[int]managedCase `json:"cases"`
	Owner           string              `json:"owner,omitempty"`
	LeaseExpiresAt  *time.Time          `json:"leaseExpiresAt,omitempty"`
	Attempts        int                 `json:"attempts"`
	CancelRequested bool                `json:"cancelRequested,omitempty"`
}

func newRedisJobManager(cfg config.Config, version string) (*redisJobManager, error) {
	options, err := redis.ParseURL(cfg.RedisURL)
	if err != nil {
		return nil, fmt.Errorf("parse FAST_RUNNER_REDIS_URL: %w", err)
	}
	client := redis.NewClient(options)
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	if err := client.Ping(ctx).Err(); err != nil {
		_ = client.Close()
		return nil, fmt.Errorf("connect redis: %w", err)
	}

	prefix := strings.TrimRight(cfg.RedisKeyPrefix, ":")
	manager := &redisJobManager{
		cfg:           cfg,
		version:       version,
		engine:        runner.NewEngine(cfg, version),
		client:        client,
		managerID:     newManagerID(),
		queueKey:      prefix + ":queue",
		processingKey: prefix + ":processing",
		leaseKey:      prefix + ":leases",
		jobsKey:       prefix + ":jobs",
		maxQueue:      cfg.MaxQueueSize,
		maxAttempts:   cfg.JobMaxAttempts,
		retention:     time.Duration(cfg.JobRetentionSeconds) * time.Second,
		activeTTL:     time.Duration(cfg.JobRetentionSeconds)*time.Second + 24*time.Hour,
		lease:         time.Duration(cfg.JobLeaseSeconds) * time.Second,
	}
	for slot := 0; slot < cfg.MaxParallelJobs; slot++ {
		go manager.workerLoop(slot)
	}
	go manager.recoverLoop()
	go manager.cleanupLoop()
	return manager, nil
}

func (manager *redisJobManager) Submit(request runner.JobRequest) (JobSnapshot, error) {
	ctx, cancel := redisOperationContext()
	defer cancel()

	if manager.maxQueue > 0 {
		queued, err := manager.client.LLen(ctx, manager.queueKey).Result()
		if err != nil {
			return JobSnapshot{}, err
		}
		if queued >= int64(manager.maxQueue) {
			return JobSnapshot{}, fmt.Errorf("runner queue is full")
		}
	}

	jobID := newJobID(request.SubmissionID)
	record := &redisJobRecord{
		ID:        jobID,
		Status:    JobQueued,
		Phase:     "QUEUED",
		CreatedAt: time.Now().UTC(),
		Request:   request,
		Cases:     make(map[int]managedCase, len(request.Cases)),
	}
	for _, c := range request.Cases {
		record.Cases[c.Index] = managedCase{CaseIndex: c.Index, Status: CasePending}
	}

	payload, err := json.Marshal(record)
	if err != nil {
		return JobSnapshot{}, err
	}
	if _, err := manager.client.TxPipelined(ctx, func(pipe redis.Pipeliner) error {
		pipe.Set(ctx, manager.jobKey(jobID), payload, manager.activeTTL)
		pipe.SAdd(ctx, manager.jobsKey, jobID)
		pipe.RPush(ctx, manager.queueKey, jobID)
		return nil
	}); err != nil {
		return JobSnapshot{}, err
	}
	return record.snapshot(), nil
}

func (manager *redisJobManager) Get(jobID string) (JobSnapshot, bool) {
	ctx, cancel := redisOperationContext()
	defer cancel()

	record, ok, err := manager.loadRecord(ctx, jobID)
	if err != nil {
		log.Printf("loj-fastrunner redis get failed job_id=%s error=%v", jobID, err)
		return JobSnapshot{}, false
	}
	if !ok {
		return JobSnapshot{}, false
	}
	return record.snapshot(), true
}

func (manager *redisJobManager) Cancel(jobID string) (JobSnapshot, bool) {
	var snapshot JobSnapshot
	found := false
	ctx, cancel := redisOperationContext()
	defer cancel()

	err := manager.updateRecordWithTTL(ctx, jobID, manager.retention, func(record *redisJobRecord) (bool, error) {
		found = true
		if isTerminalJobStatus(record.Status) {
			snapshot = record.snapshot()
			return false, nil
		}
		now := time.Now().UTC()
		record.Status = JobCanceled
		record.Phase = "COMPLETED"
		record.CompletedAt = &now
		record.Error = "Job canceled."
		record.CancelRequested = true
		record.Owner = ""
		record.LeaseExpiresAt = nil
		snapshot = record.snapshot()
		return true, nil
	}, func(pipe redis.Pipeliner) {
		pipe.LRem(ctx, manager.queueKey, 0, jobID)
		pipe.LRem(ctx, manager.processingKey, 0, jobID)
		pipe.ZRem(ctx, manager.leaseKey, jobID)
	})
	if err != nil {
		log.Printf("loj-fastrunner redis cancel failed job_id=%s error=%v", jobID, err)
		return JobSnapshot{}, false
	}
	return snapshot, found
}

func (manager *redisJobManager) Stats() JobStats {
	ctx, cancel := redisOperationContext()
	defer cancel()

	queued, _ := manager.client.LLen(ctx, manager.queueKey).Result()
	active, _ := manager.client.ZCard(ctx, manager.leaseKey).Result()
	stored, _ := manager.client.SCard(ctx, manager.jobsKey).Result()
	return JobStats{
		ActiveJobs: int(active),
		QueuedJobs: int(queued),
		StoredJobs: int(stored),
	}
}

func (manager *redisJobManager) RunSync(ctx context.Context, request runner.JobRequest) (runner.JobResponse, error) {
	response, err := manager.engine.ExecuteWithSandbox(ctx, request, manager.engine.SandboxIdentity(0), nil)
	if err != nil {
		manager.logExecutionError("sync", request, err)
		return response, err
	}
	manager.logSystemErrorResponse("sync", request, response)
	return response, nil
}

func (manager *redisJobManager) Ready(ctx context.Context) error {
	return manager.client.Ping(ctx).Err()
}

func (manager *redisJobManager) workerLoop(slot int) {
	for {
		ctx := context.Background()
		jobID, err := manager.client.BRPopLPush(ctx, manager.queueKey, manager.processingKey, time.Second).Result()
		if err != nil {
			if errors.Is(err, redis.Nil) {
				continue
			}
			log.Printf("loj-fastrunner redis queue pop failed error=%v", err)
			time.Sleep(time.Second)
			continue
		}

		owner := manager.ownerToken(slot)
		record, started, err := manager.startJob(context.Background(), jobID, owner)
		if err != nil {
			log.Printf("loj-fastrunner redis start failed job_id=%s error=%v", jobID, err)
			_ = manager.removeProcessing(jobID)
			time.Sleep(time.Second)
			continue
		}
		if !started {
			_ = manager.removeProcessing(jobID)
			continue
		}
		manager.runOwnedJob(slot, owner, record)
	}
}

func (manager *redisJobManager) startJob(ctx context.Context, jobID string, owner string) (*redisJobRecord, bool, error) {
	var started *redisJobRecord
	err := manager.updateRecord(ctx, jobID, func(record *redisJobRecord) (bool, error) {
		if record.Status != JobQueued {
			return false, nil
		}
		now := time.Now().UTC()
		leaseExpiresAt := now.Add(manager.lease)
		record.Status = JobRunning
		record.Phase = "COMPILING_SUBMISSION"
		record.StartedAt = &now
		record.Owner = owner
		record.LeaseExpiresAt = &leaseExpiresAt
		record.Attempts++
		started = cloneRedisJobRecord(record)
		return true, nil
	}, func(pipe redis.Pipeliner) {
		pipe.ZAdd(ctx, manager.leaseKey, redis.Z{
			Score:  float64(time.Now().UTC().Add(manager.lease).UnixMilli()),
			Member: jobID,
		})
	})
	if err != nil {
		return nil, false, err
	}
	return started, started != nil, nil
}

func (manager *redisJobManager) runOwnedJob(slot int, owner string, record *redisJobRecord) {
	execCtx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go manager.heartbeatLoop(record.ID, owner, cancel, done)

	response, err := manager.engine.ExecuteWithSandbox(
		execCtx,
		record.Request,
		manager.engine.SandboxIdentity(slot),
		func(event runner.Event) {
			if err := manager.recordEvent(record.ID, owner, event); err != nil {
				log.Printf("loj-fastrunner redis progress failed job_id=%s error=%v", record.ID, err)
			}
		},
	)
	close(done)
	cancel()

	if err != nil {
		manager.logExecutionError(record.ID, record.Request, err)
		if completeErr := manager.completeFailed(record.ID, owner, err.Error()); completeErr != nil {
			log.Printf("loj-fastrunner redis complete failed job_id=%s error=%v", record.ID, completeErr)
		}
		return
	}
	manager.logSystemErrorResponse(record.ID, record.Request, response)
	if err := manager.completeResponse(record.ID, owner, response); err != nil {
		log.Printf("loj-fastrunner redis complete response failed job_id=%s error=%v", record.ID, err)
	}
}

func (manager *redisJobManager) heartbeatLoop(jobID string, owner string, cancel context.CancelFunc, done <-chan struct{}) {
	interval := manager.lease / 4
	if interval < time.Second {
		interval = time.Second
	}
	if interval > 5*time.Second {
		interval = 5 * time.Second
	}
	ticker := time.NewTicker(interval)
	defer ticker.Stop()

	for {
		select {
		case <-done:
			return
		case <-ticker.C:
			owned, shouldCancel, err := manager.extendLease(jobID, owner)
			if err != nil {
				log.Printf("loj-fastrunner redis heartbeat failed job_id=%s error=%v", jobID, err)
				continue
			}
			if shouldCancel || !owned {
				cancel()
				return
			}
		}
	}
}

func (manager *redisJobManager) extendLease(jobID string, owner string) (bool, bool, error) {
	ctx, cancel := redisOperationContext()
	defer cancel()

	owned := false
	shouldCancel := false
	err := manager.updateRecord(ctx, jobID, func(record *redisJobRecord) (bool, error) {
		if record.Owner != owner {
			return false, nil
		}
		owned = true
		if record.Status == JobCanceled || record.CancelRequested {
			shouldCancel = true
			return false, nil
		}
		if record.Status != JobRunning {
			return false, nil
		}
		leaseExpiresAt := time.Now().UTC().Add(manager.lease)
		record.LeaseExpiresAt = &leaseExpiresAt
		return true, nil
	}, func(pipe redis.Pipeliner) {
		pipe.ZAdd(ctx, manager.leaseKey, redis.Z{
			Score:  float64(time.Now().UTC().Add(manager.lease).UnixMilli()),
			Member: jobID,
		})
	})
	return owned, shouldCancel, err
}

func (manager *redisJobManager) recordEvent(jobID string, owner string, event runner.Event) error {
	ctx, cancel := redisOperationContext()
	defer cancel()

	return manager.updateRecord(ctx, jobID, func(record *redisJobRecord) (bool, error) {
		if record.Status != JobRunning || record.Owner != owner {
			return false, nil
		}
		switch event.Type {
		case runner.EventCompileStarted:
			record.Phase = "COMPILING_SUBMISSION"
		case runner.EventCheckerPrepareStarted:
			record.Phase = "PREPARING_CHECKER"
		case runner.EventCaseStarted:
			record.Phase = "RUNNING_CASES"
			record.Cases[event.CaseIndex] = managedCase{CaseIndex: event.CaseIndex, Status: CaseRunning}
		case runner.EventCaseFinished:
			if event.Result == nil {
				return false, nil
			}
			result := *event.Result
			record.Cases[event.CaseIndex] = managedCase{CaseIndex: event.CaseIndex, Status: CaseCompleted, Result: &result}
		default:
			return false, nil
		}
		return true, nil
	}, nil)
}

func (manager *redisJobManager) completeResponse(jobID string, owner string, response runner.JobResponse) error {
	ctx, cancel := redisOperationContext()
	defer cancel()

	return manager.updateRecordWithTTL(ctx, jobID, manager.retention, func(record *redisJobRecord) (bool, error) {
		if record.Status != JobRunning || record.Owner != owner {
			return false, nil
		}
		now := time.Now().UTC()
		record.Status = JobCompleted
		record.Phase = "COMPLETED"
		record.CompletedAt = &now
		record.Response = &response
		record.Owner = ""
		record.LeaseExpiresAt = nil
		return true, nil
	}, func(pipe redis.Pipeliner) {
		pipe.LRem(ctx, manager.processingKey, 0, jobID)
		pipe.ZRem(ctx, manager.leaseKey, jobID)
	})
}

func (manager *redisJobManager) completeFailed(jobID string, owner string, message string) error {
	ctx, cancel := redisOperationContext()
	defer cancel()

	return manager.updateRecordWithTTL(ctx, jobID, manager.retention, func(record *redisJobRecord) (bool, error) {
		if record.Status != JobRunning || record.Owner != owner {
			return false, nil
		}
		now := time.Now().UTC()
		record.Status = JobFailed
		record.Phase = "COMPLETED"
		record.CompletedAt = &now
		record.Error = message
		record.Owner = ""
		record.LeaseExpiresAt = nil
		return true, nil
	}, func(pipe redis.Pipeliner) {
		pipe.LRem(ctx, manager.processingKey, 0, jobID)
		pipe.ZRem(ctx, manager.leaseKey, jobID)
	})
}

func (manager *redisJobManager) recoverLoop() {
	ticker := time.NewTicker(5 * time.Second)
	defer ticker.Stop()
	for range ticker.C {
		if err := manager.recoverExpiredLeases(); err != nil {
			log.Printf("loj-fastrunner redis lease recovery failed error=%v", err)
		}
		if err := manager.recoverQueuedProcessingJobs(); err != nil {
			log.Printf("loj-fastrunner redis processing recovery failed error=%v", err)
		}
	}
}

func (manager *redisJobManager) recoverExpiredLeases() error {
	ctx, cancel := redisOperationContext()
	defer cancel()

	jobIDs, err := manager.client.ZRangeByScore(ctx, manager.leaseKey, &redis.ZRangeBy{
		Min:   "-inf",
		Max:   fmt.Sprintf("%d", time.Now().UTC().UnixMilli()),
		Count: 100,
	}).Result()
	if err != nil {
		return err
	}
	for _, jobID := range jobIDs {
		if err := manager.recoverExpiredLease(jobID); err != nil {
			log.Printf("loj-fastrunner redis recover job failed job_id=%s error=%v", jobID, err)
		}
	}
	return nil
}

func (manager *redisJobManager) recoverExpiredLease(jobID string) error {
	ctx, cancel := redisOperationContext()
	defer cancel()

	action := ""
	var refreshScore int64
	err := manager.updateRecord(ctx, jobID, func(record *redisJobRecord) (bool, error) {
		if record.Status != JobRunning {
			action = "cleanup"
			return false, nil
		}
		if record.LeaseExpiresAt != nil && record.LeaseExpiresAt.After(time.Now().UTC()) {
			action = "refresh"
			refreshScore = record.LeaseExpiresAt.UnixMilli()
			return false, nil
		}
		now := time.Now().UTC()
		record.Owner = ""
		record.LeaseExpiresAt = nil
		if record.Attempts >= manager.maxAttempts {
			action = "fail"
			record.Status = JobFailed
			record.Phase = "COMPLETED"
			record.CompletedAt = &now
			record.Error = "Runner lease expired."
			return true, nil
		}
		action = "requeue"
		record.Status = JobQueued
		record.Phase = "QUEUED"
		record.Error = "Requeued after runner lease expired."
		return true, nil
	}, func(pipe redis.Pipeliner) {
		pipe.ZRem(ctx, manager.leaseKey, jobID)
		pipe.LRem(ctx, manager.processingKey, 0, jobID)
		if action == "requeue" {
			pipe.RPush(ctx, manager.queueKey, jobID)
		}
	})
	if err != nil {
		return err
	}
	if action == "cleanup" {
		_, err := manager.client.TxPipelined(ctx, func(pipe redis.Pipeliner) error {
			pipe.ZRem(ctx, manager.leaseKey, jobID)
			pipe.LRem(ctx, manager.processingKey, 0, jobID)
			return nil
		})
		return err
	}
	if action == "refresh" && refreshScore > 0 {
		return manager.client.ZAdd(ctx, manager.leaseKey, redis.Z{
			Score:  float64(refreshScore),
			Member: jobID,
		}).Err()
	}
	if action == "fail" {
		return manager.client.Expire(ctx, manager.jobKey(jobID), manager.retention).Err()
	}
	return nil
}

func (manager *redisJobManager) recoverQueuedProcessingJobs() error {
	ctx, cancel := redisOperationContext()
	defer cancel()

	jobIDs, err := manager.client.LRange(ctx, manager.processingKey, 0, 99).Result()
	if err != nil {
		return err
	}
	for _, jobID := range jobIDs {
		record, ok, err := manager.loadRecord(ctx, jobID)
		if err != nil {
			return err
		}
		if !ok || isTerminalJobStatus(record.Status) {
			_ = manager.removeProcessing(jobID)
			continue
		}
		if record.Status != JobQueued {
			continue
		}
		_ = manager.removeProcessing(jobID)
		if err := manager.client.RPush(ctx, manager.queueKey, jobID).Err(); err != nil {
			return err
		}
	}
	return nil
}

func (manager *redisJobManager) cleanupLoop() {
	ticker := time.NewTicker(time.Minute)
	defer ticker.Stop()
	for range ticker.C {
		manager.cleanupJobSet()
	}
}

func (manager *redisJobManager) cleanupJobSet() {
	ctx, cancel := redisOperationContext()
	defer cancel()

	jobIDs, err := manager.client.SRandMemberN(ctx, manager.jobsKey, 100).Result()
	if err != nil {
		return
	}
	for _, jobID := range jobIDs {
		exists, err := manager.client.Exists(ctx, manager.jobKey(jobID)).Result()
		if err == nil && exists == 0 {
			_ = manager.client.SRem(ctx, manager.jobsKey, jobID).Err()
		}
	}
}

func (manager *redisJobManager) removeProcessing(jobID string) error {
	ctx, cancel := redisOperationContext()
	defer cancel()
	return manager.client.LRem(ctx, manager.processingKey, 0, jobID).Err()
}

func (manager *redisJobManager) updateRecord(
	ctx context.Context,
	jobID string,
	mutate func(*redisJobRecord) (bool, error),
	extra func(redis.Pipeliner),
) error {
	return manager.updateRecordWithTTL(ctx, jobID, manager.activeTTL, mutate, extra)
}

func (manager *redisJobManager) updateRecordWithTTL(
	ctx context.Context,
	jobID string,
	ttl time.Duration,
	mutate func(*redisJobRecord) (bool, error),
	extra func(redis.Pipeliner),
) error {
	key := manager.jobKey(jobID)
	for attempts := 0; attempts < 8; attempts++ {
		err := manager.client.Watch(ctx, func(tx *redis.Tx) error {
			record, ok, err := manager.loadRecordTx(ctx, tx, jobID)
			if err != nil || !ok {
				return err
			}
			changed, err := mutate(record)
			if err != nil || !changed {
				return err
			}
			payload, err := json.Marshal(record)
			if err != nil {
				return err
			}
			_, err = tx.TxPipelined(ctx, func(pipe redis.Pipeliner) error {
				pipe.Set(ctx, key, payload, ttl)
				if extra != nil {
					extra(pipe)
				}
				return nil
			})
			return err
		}, key)
		if errors.Is(err, redis.TxFailedErr) {
			continue
		}
		return err
	}
	return redis.TxFailedErr
}

func (manager *redisJobManager) loadRecord(ctx context.Context, jobID string) (*redisJobRecord, bool, error) {
	value, err := manager.client.Get(ctx, manager.jobKey(jobID)).Bytes()
	if errors.Is(err, redis.Nil) {
		return nil, false, nil
	}
	if err != nil {
		return nil, false, err
	}
	record := redisJobRecord{}
	if err := json.Unmarshal(value, &record); err != nil {
		return nil, false, err
	}
	if record.Cases == nil {
		record.Cases = map[int]managedCase{}
	}
	return &record, true, nil
}

func (manager *redisJobManager) loadRecordTx(ctx context.Context, tx *redis.Tx, jobID string) (*redisJobRecord, bool, error) {
	value, err := tx.Get(ctx, manager.jobKey(jobID)).Bytes()
	if errors.Is(err, redis.Nil) {
		return nil, false, nil
	}
	if err != nil {
		return nil, false, err
	}
	record := redisJobRecord{}
	if err := json.Unmarshal(value, &record); err != nil {
		return nil, false, err
	}
	if record.Cases == nil {
		record.Cases = map[int]managedCase{}
	}
	return &record, true, nil
}

func (manager *redisJobManager) jobKey(jobID string) string {
	return strings.TrimRight(manager.cfg.RedisKeyPrefix, ":") + ":job:" + jobID
}

func (manager *redisJobManager) ownerToken(slot int) string {
	return fmt.Sprintf("%s:%d:%d", manager.managerID, slot, time.Now().UnixNano())
}

func (manager *redisJobManager) logExecutionError(jobID string, request runner.JobRequest, err error) {
	log.Printf(
		"loj-fastrunner execution_error job_id=%s submission_id=%s language=%s work_dir=%s sandboxd_socket=%s error=%v",
		jobID,
		request.SubmissionID,
		request.LanguageKey,
		manager.cfg.WorkDir,
		manager.cfg.SandboxdSocket,
		err,
	)
}

func (manager *redisJobManager) logSystemErrorResponse(jobID string, request runner.JobRequest, response runner.JobResponse) {
	if response.Verdict != "SYSTEM_ERROR" {
		return
	}
	log.Printf(
		"loj-fastrunner system_error job_id=%s submission_id=%s language=%s work_dir=%s sandboxd_socket=%s message=%q cases=%d",
		jobID,
		request.SubmissionID,
		request.LanguageKey,
		manager.cfg.WorkDir,
		manager.cfg.SandboxdSocket,
		response.Message,
		len(response.Cases),
	)
}

func (record *redisJobRecord) snapshot() JobSnapshot {
	cases := make([]managedCase, 0, len(record.Cases))
	for _, c := range record.Cases {
		cases = append(cases, c)
	}
	sort.Slice(cases, func(i int, j int) bool {
		return cases[i].CaseIndex < cases[j].CaseIndex
	})

	return JobSnapshot{
		JobID:       record.ID,
		Status:      record.Status,
		Phase:       record.Phase,
		CreatedAt:   record.CreatedAt,
		StartedAt:   record.StartedAt,
		CompletedAt: record.CompletedAt,
		Response:    record.Response,
		Error:       record.Error,
		Cases:       cases,
	}
}

func (job *managedJob) snapshot() JobSnapshot {
	cases := make([]managedCase, 0, len(job.Cases))
	for _, c := range job.Cases {
		cases = append(cases, c)
	}
	sort.Slice(cases, func(i int, j int) bool {
		return cases[i].CaseIndex < cases[j].CaseIndex
	})

	return JobSnapshot{
		JobID:       job.ID,
		Status:      job.Status,
		Phase:       job.Phase,
		CreatedAt:   job.CreatedAt,
		StartedAt:   job.StartedAt,
		CompletedAt: job.CompletedAt,
		Response:    job.Response,
		Error:       job.Error,
		Cases:       cases,
	}
}

func cloneRedisJobRecord(record *redisJobRecord) *redisJobRecord {
	clone := *record
	clone.Cases = make(map[int]managedCase, len(record.Cases))
	for key, value := range record.Cases {
		clone.Cases[key] = value
	}
	return &clone
}

func isTerminalJobStatus(status JobStatus) bool {
	return status == JobCompleted || status == JobFailed || status == JobCanceled
}

func redisOperationContext() (context.Context, context.CancelFunc) {
	return context.WithTimeout(context.Background(), 3*time.Second)
}

func newJobID(submissionID string) string {
	prefix := safeID(submissionID)
	if prefix == "" {
		prefix = "job"
	}
	return fmt.Sprintf("%s-%d", prefix, time.Now().UnixNano())
}

func safeID(value string) string {
	runes := make([]rune, 0, len(value))
	for _, r := range value {
		if r >= 'a' && r <= 'z' || r >= 'A' && r <= 'Z' || r >= '0' && r <= '9' || r == '-' || r == '_' {
			runes = append(runes, r)
		}
	}
	return string(runes)
}

func newManagerID() string {
	var random [8]byte
	if _, err := rand.Read(random[:]); err != nil {
		copy(random[:], []byte(fmt.Sprintf("%d", time.Now().UnixNano())))
	}
	hostname, _ := os.Hostname()
	hostname = safeID(hostname)
	if hostname == "" {
		hostname = "runner"
	}
	return fmt.Sprintf("%s-%d-%s", hostname, os.Getpid(), hex.EncodeToString(random[:]))
}
