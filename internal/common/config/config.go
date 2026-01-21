package config

import (
	"os"
	"strconv"
)

type Config struct {
	ServiceName string
	HTTPAddr    string

	MongoURI string
	MongoDB  string
	NatsURL  string
	LogLevel string
	TimeZone string
}

func getenv(k, def string) string {
	if v := os.Getenv(k); v != "" {
		return v
	}
	return def
}

func Load(serviceName string) Config {
	return Config{
		ServiceName: serviceName,
		HTTPAddr:    getenv("HTTP_ADDR", ":8080"),
		MongoURI:    getenv("MONGO_URI", "mongodb://localhost:27017"),
		MongoDB:     getenv("MONGO_DB", "droneops"),
		NatsURL:     getenv("NATS_URL", "nats://localhost:4222"),
		LogLevel:    getenv("LOG_LEVEL", "info"),
		TimeZone:    getenv("TZ", "Asia/Bangkok"),
	}
}

func GetInt(k string, def int) int {
	if v := os.Getenv(k); v != "" {
		i, err := strconv.Atoi(v)
		if err == nil {
			return i
		}
	}
	return def
}
