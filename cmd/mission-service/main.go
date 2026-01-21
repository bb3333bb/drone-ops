package main

import (
	"context"
	"log"
	"net/http"

	"drone-ops/internal/common/config"
	"drone-ops/internal/common/httpx"
	"drone-ops/internal/common/mongo"
	ncwrap "drone-ops/internal/common/nats"
	"drone-ops/internal/services/mission"
)

func main() {
	cfg := config.Load("mission-service")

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

	svc := mission.NewService(mc.DB, nc)
	if err := svc.Ensure(ctx); err != nil {
		log.Fatal(err)
	}

	if err := svc.StartStatusConsumer(ctx); err != nil {
		log.Fatal(err)
	}

	h := mission.NewHandler(svc)

	mux := http.NewServeMux()
	mission.RegisterRoutes(mux, h)

	log.Println("mission-service listening on", cfg.HTTPAddr)
	log.Fatal(http.ListenAndServe(cfg.HTTPAddr, httpx.WithCORS(mux)))
}
