package main

import (
	"context"
	"log"
	"net/http"
	"time"

	"drone-ops/internal/common/config"
	"drone-ops/internal/common/httpx"
	"drone-ops/internal/common/mongo"
	ncwrap "drone-ops/internal/common/nats"
	"drone-ops/internal/services/planning"
)

func main() {
	cfg := config.Load("planning-service")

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

	svc, err := planning.NewService(mc.DB, nc, cfg.TimeZone)
	if err != nil {
		log.Fatal(err)
	}
	if err := svc.Ensure(ctx); err != nil {
		log.Fatal(err)
	}

	h := planning.NewHandler(svc)
	mux := http.NewServeMux()
	planning.RegisterRoutes(mux, h)

	// MVP: generate tasks every minute for next 7 days
	go func() {
		ticker := time.NewTicker(1 * time.Minute)
		defer ticker.Stop()
		for range ticker.C {
			if _, err := svc.GenerateTasks(ctx, time.Now(), 7); err != nil {
				log.Println("GenerateTasks error:", err)
			}
		}
	}()

	log.Println("planning-service listening on", cfg.HTTPAddr)
	log.Fatal(http.ListenAndServe(cfg.HTTPAddr, httpx.WithCORS(mux)))
}
