# Power Live Viewer

Live web UI to monitor power consumption via MQTT. Shows current total and per-phase values, daily energy, and a time-series chart with selectable ranges. Data persists 24h in a local NDJSON file.

## Features
- Live MQTT subscription (SSE bridge) with ~1s updates.
- Current total + L1/L2/L3, daily energy total + per phase.
- Chart with Sum, L1, L2, L3 (toggle per series), ranges: 5m, 1h, 24h rolling, today (00:00–24:00). Chart click cycles ranges.
- UI remembers last range and visible series (localStorage).
- 24h history buffer served on load; persisted to `data/history.ndjson` (batch-appended every 5s).

## Configuration
Environment variables:
- `MQTT_HOST` (default `192.168.178.2`)
- `MQTT_PORT` (default `1883`)
- `MQTT_TOPIC` (default `/power`)
- `PORT` (default `3000`)

## Local run
```bash
npm install
npm start
# open http://localhost:3133
```
Dev with live reload:
```bash
npm run dev:server   # nodemon server
npm run dev          # browser-sync proxy on :3001
```

## Docker
```bash
```

## Docker Compose
```bash
# UI: http://localhost:3133
```
Adjust MQTT envs in `docker-compose.yml` as needed. The `data/` volume keeps the 24h history across restarts.

## MQTT payload expectations
- Total power: any of `total_power`, `total`, `sum`, `power`, `watt`, or first numeric value.
- Phases: `L1/L2/L3` (or `phase1/2/3`, `p1/2/3`) with `power` inside; arrays map index 0/1/2 to L1/L2/L3.
- Daily energy: `total_day` (and per phase `total_day`) in Wh.

## Files of interest
- `server.js` – MQTT bridge, SSE, history persistence (24h, NDJSON, batched writes).
- `public/` – UI (HTML/CSS/JS), chart, controls, localStorage state.
- `data/history.ndjson` – persisted 24h history (auto-created).
