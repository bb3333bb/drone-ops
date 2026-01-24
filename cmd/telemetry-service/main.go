package main

import (
	"context"
	"log"
	"net/http"

	"drone-ops/internal/common/config"
	"drone-ops/internal/common/httpx"
	"drone-ops/internal/common/mongo"
	ncwrap "drone-ops/internal/common/nats"
	"drone-ops/internal/services/telemetry"
)

func main() {
	cfg := config.Load("telemetry-service")
	ctx := context.Background()

	mc, err := mongo.Connect(ctx, cfg.MongoURI, cfg.MongoDB)
	if err != nil {
		log.Fatal(err)
	}

	nc, err := ncwrap.Connect(cfg.NatsURL)
	if err != nil {
		log.Fatal(err)
	}
	defer nc.Close()

	svc := telemetry.NewService(mc.DB, nc)
	if err := svc.Ensure(ctx); err != nil {
		log.Fatal(err)
	}

	h := telemetry.NewHandler(svc)
	mux := http.NewServeMux()
	telemetry.RegisterRoutes(mux, h)

	log.Println("telemetry-service listening on", cfg.HTTPAddr)
	log.Fatal(http.ListenAndServe(cfg.HTTPAddr, httpx.WithCORS(mux)))
}
