# Lightweight API

A resource-efficient, production-oriented REST API platform starter.

## Stack

- Backend: Rust, Axum, SQLx, PostgreSQL
- Frontend: Next.js (static export by default)
- Edge: Nginx
- Runtime: systemd
- Operations: Prometheus/OpenMetrics, Netdata, CrowdSec, nftables

## Architecture

Client → optional Cloudflare/provider edge → Nginx → static frontend / Rust API → PostgreSQL.

The API owns authentication, authorization, validation, database access, audit events and metrics. The admin UI is not a security boundary: all admin endpoints enforce backend authorization. `/metrics` must remain private to the collector/network.

## Repository status

This repository is an initial platform scaffold. Deployment templates and implementation contracts are included; production secrets, domain names, TLS certificates, firewall policy and environment-specific limits must be configured before deployment. Do not expose the admin API or metrics endpoint publicly without access controls.

## Planned commands

See `Makefile` and `docs/deployment/` for build, migration, backup, restore and deployment workflows.
