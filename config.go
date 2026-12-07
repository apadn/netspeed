package main

import (
	"fmt"
	"os"
	"strconv"
)

type config struct {
	Port        int
	MaxBodySize int64
}

func loadConfig() (config, error) {
	cfg := config{
		Port:        8080,
		MaxBodySize: 1 << 30,
	}

	if raw := os.Getenv("PORT"); raw != "" {
		port, err := strconv.Atoi(raw)
		if err != nil || port < 1 || port > 65535 {
			return cfg, fmt.Errorf("PORT must be an integer between 1 and 65535, got %q", raw)
		}
		cfg.Port = port
	}

	return cfg, nil
}
