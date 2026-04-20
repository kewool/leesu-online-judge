package httpapi

import (
	"context"
	"fmt"
	"log"
	"sort"
	"sync"
	"time"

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

type JobManager struct {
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
	CreatedAt   time.Time
	StartedAt   *time.Time
	CompletedAt *time.Time
	Request     runner.JobRequest
	Response    *runner.JobResponse
	Error       string
	Cases       map[int]managedCase
	cancel      context.CancelFunc
}

type managedCase struct {
	CaseIndex int                `json:"caseIndex"`
	Status    CaseStatus         `json:"status"`
	Result    *runner.CaseResult `json:"result,omitempty"`
}

type JobSnapshot struct {
	JobID       string              `json:"jobId"`
	Status      JobStatus           `json:"status"`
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
	manager := &JobManager{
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

func (manager *JobManager) Submit(request runner.JobRequest) (JobSnapshot, error) {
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

func (manager *JobManager) Get(jobID string) (JobSnapshot, bool) {
	manager.mu.Lock()
	defer manager.mu.Unlock()

	job, ok := manager.jobs[jobID]
	if !ok {
		return JobSnapshot{}, false
	}
	return job.snapshot(), true
}

func (manager *JobManager) Cancel(jobID string) (JobSnapshot, bool) {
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
	job.CompletedAt = &now
	job.Error = "Job canceled."
	if job.cancel != nil {
		job.cancel()
	}
	return job.snapshot(), true
}

func (manager *JobManager) Stats() JobStats {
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

func (manager *JobManager) run(ctx context.Context, jobID string) {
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
		job.Error = err.Error()
		return
	}
	manager.logSystemErrorResponse(jobID, request, response)
	job.Status = JobCompleted
	job.Response = &response
}

func (manager *JobManager) RunSync(ctx context.Context, request runner.JobRequest) (runner.JobResponse, error) {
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

func (manager *JobManager) logExecutionError(jobID string, request runner.JobRequest, err error) {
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

func (manager *JobManager) logSystemErrorResponse(jobID string, request runner.JobRequest, response runner.JobResponse) {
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

func (manager *JobManager) recordEvent(jobID string, event runner.Event) {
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
	case runner.EventCaseStarted:
		job.Cases[event.CaseIndex] = managedCase{CaseIndex: event.CaseIndex, Status: CaseRunning}
	case runner.EventCaseFinished:
		if event.Result == nil {
			return
		}
		result := *event.Result
		job.Cases[event.CaseIndex] = managedCase{CaseIndex: event.CaseIndex, Status: CaseCompleted, Result: &result}
	}
}

func (manager *JobManager) queuedLocked() int {
	queued := 0
	for _, job := range manager.jobs {
		if job.Status == JobQueued {
			queued++
		}
	}
	return queued
}

func (manager *JobManager) cleanupLoop() {
	ticker := time.NewTicker(time.Minute)
	defer ticker.Stop()

	for range ticker.C {
		manager.cleanupCompleted()
	}
}

func (manager *JobManager) cleanupCompleted() {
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
		CreatedAt:   job.CreatedAt,
		StartedAt:   job.StartedAt,
		CompletedAt: job.CompletedAt,
		Response:    job.Response,
		Error:       job.Error,
		Cases:       cases,
	}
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
