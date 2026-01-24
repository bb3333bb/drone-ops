package main

import (
	"context"
	"log"
	"net/http"

	"drone-ops/internal/common/config"
	"drone-ops/internal/common/httpx"
	"drone-ops/internal/common/mongo"
	ncwrap "drone-ops/internal/common/nats"
	"drone-ops/internal/services/alert"
)

func main() {
	cfg := config.Load("alert-service")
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

	svc := alert.NewService(mc.DB, nc)
	if err := svc.Ensure(ctx); err != nil {
		log.Fatal(err)
	}
	if err := svc.StartConsumers(ctx); err != nil {
		log.Fatal(err)
	}

	h := alert.NewHandler(svc)
	mux := http.NewServeMux()
	alert.RegisterRoutes(mux, h)

	log.Println("alert-service listening on", cfg.HTTPAddr)
	log.Fatal(http.ListenAndServe(cfg.HTTPAddr, httpx.WithCORS(mux)))
}
