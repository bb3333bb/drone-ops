package telemetry

import (
	"testing"
)

// This test ensures that the service struct implements the Service interface defined in handler_http.go
func TestServiceImplementsInterface(t *testing.T) {
	var _ Service = (*service)(nil)
}
