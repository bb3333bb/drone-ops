package nats

import (
	"time"

	"github.com/nats-io/nats.go"
)

func Connect(url string) (*nats.Conn, error) {
	return nats.Connect(url,
		nats.Timeout(5*time.Second),
		nats.RetryOnFailedConnect(true),
		nats.MaxReconnects(-1),
	)
}

func JetStream(nc *nats.Conn) (nats.JetStreamContext, error) {
	return nc.JetStream()
}
