package main

import (
	"context"
	"log"
	"net/http"

	"drone-ops/internal/common/config"
	"drone-ops/internal/common/httpx"
	"drone-ops/internal/common/mongo"
	"drone-ops/internal/services/asset"
)

func main() {
	cfg := config.Load("asset-service")

	ctx := context.Background()

	mc, err := mongo.Connect(ctx, cfg.MongoURI, cfg.MongoDB)
	if err != nil {
		log.Fatal(err)
	}

	svc := asset.NewService(mc.DB)
	_ = svc.Ensure(ctx)

	h := asset.NewHandler(svc)

	mux := http.NewServeMux()
	asset.RegisterRoutes(mux, h)

	log.Println("asset-service listening on", cfg.HTTPAddr)
	log.Fatal(http.ListenAndServe(cfg.HTTPAddr, httpx.WithCORS(mux)))
}
