package runner

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net"
	"net/http"
	"time"
)

type sandboxdExecutor struct {
	socket string
	client *http.Client
}

type sandboxdExecResponse struct {
	Result ExecResult `json:"result"`
	Error  string     `json:"error,omitempty"`
}

func newSandboxdExecutor(socket string) Executor {
	dialer := &net.Dialer{Timeout: 2 * time.Second}
	transport := &http.Transport{
		DialContext: func(ctx context.Context, _, _ string) (net.Conn, error) {
			return dialer.DialContext(ctx, "unix", socket)
		},
		DisableCompression: true,
	}
	return sandboxdExecutor{
		socket: socket,
		client: &http.Client{Transport: transport},
	}
}

func (executor sandboxdExecutor) Run(ctx context.Context, spec ExecSpec) (ExecResult, error) {
	var body bytes.Buffer
	if err := json.NewEncoder(&body).Encode(spec); err != nil {
		return ExecResult{}, err
	}

	request, err := http.NewRequestWithContext(ctx, http.MethodPost, "http://sandboxd/v1/exec", &body)
	if err != nil {
		return ExecResult{}, err
	}
	request.Header.Set("Content-Type", "application/json")

	response, err := executor.client.Do(request)
	if err != nil {
		return ExecResult{}, fmt.Errorf("sandboxd %s: %w", executor.socket, err)
	}
	defer response.Body.Close()

	var payload sandboxdExecResponse
	if err := json.NewDecoder(response.Body).Decode(&payload); err != nil {
		return ExecResult{}, fmt.Errorf("sandboxd %s returned invalid response: %w", executor.socket, err)
	}
	if response.StatusCode != http.StatusOK {
		if payload.Error != "" {
			return payload.Result, fmt.Errorf("sandboxd %s: %s", executor.socket, payload.Error)
		}
		return payload.Result, fmt.Errorf("sandboxd %s returned HTTP %d", executor.socket, response.StatusCode)
	}
	if payload.Error != "" {
		return payload.Result, fmt.Errorf("%s", payload.Error)
	}
	return payload.Result, nil
}
