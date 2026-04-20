package runner

import (
	"testing"

	"github.com/ohxorud-dev/puri/infra/loj-fastrunner/internal/config"
)

func TestSandboxIdentityUsesSlotOffset(t *testing.T) {
	engine := NewEngine(config.Config{
		RunUID:   50000,
		RunGID:   60000,
		CacheDir: t.TempDir(),
	}, "test")

	identity := engine.SandboxIdentity(3)
	if identity.UID != 50003 || identity.GID != 60003 {
		t.Fatalf("unexpected identity: %#v", identity)
	}
}
