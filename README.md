# High-Scale Energy Ingestion Engine

**Backend Developer Assignment — Zynetic**  
NestJS + PostgreSQL ingestion and analytics layer for Fleet EV and Smart Meter telemetry.

---

## Quick Start

```bash
# With Docker (app + PostgreSQL)
cp .env.example .env
docker-compose up --build

# Or local dev (requires PostgreSQL running)
cp .env.example .env
npm install
npm run start:dev
```

- **Ingest:** `POST http://localhost:3000/v1/ingest` (meter or vehicle JSON)
- **Analytics:** `GET http://localhost:3000/v1/analytics/performance/:vehicleId`

---

## System Design Diagram

```mermaid
flowchart TB
    subgraph External["External (every 60s)"]
        MeterStream["Meter Stream\nmeterId, kwhConsumedAc, voltage, timestamp"]
        VehicleStream["Vehicle Stream\nvehicleId, soc, kwhDeliveredDc, batteryTemp, timestamp"]
    end

    subgraph API["NestJS API"]
        Ingest["POST /v1/ingest\n(polymorphic)"]
        Analytics["GET /v1/analytics/performance/:vehicleId"]
        Correlation["POST /v1/correlation\n(link vehicle ↔ meter)"]
    end

    subgraph Ingestion["Ingestion Layer"]
        Detect["Detect type\n(meterId vs vehicleId)"]
        Validate["Validate DTO\n(meter or vehicle)"]
        Persist["Persist: Cold + Hot + Hourly"]
    end

    subgraph PostgreSQL["PostgreSQL"]
        subgraph Cold["Cold (Historical) — INSERT only"]
            MT["meter_telemetry"]
            VT["vehicle_telemetry"]
        end
        subgraph Hot["Hot (Live) — UPSERT by device"]
            ML["meter_live"]
            VL["vehicle_live"]
        end
        subgraph Agg["Aggregated — UPSERT by bucket"]
            MH["meter_hourly"]
            VH["vehicle_hourly"]
        end
        VM["vehicle_meter\n(correlation)"]
    end

    MeterStream --> Ingest
    VehicleStream --> Ingest
    Ingest --> Detect --> Validate --> Persist
    Persist --> MT
    Persist --> VT
    Persist --> ML
    Persist --> VL
    Persist --> MH
    Persist --> VH
    Correlation --> VM

    Analytics --> VH
    Analytics --> MH
    Analytics --> VM
    VH -.->|"no read"| VT
    MH -.->|"no read"| MT
```

**Data flow (write):** Meter/vehicle payloads → `/v1/ingest` → type detection & validation → one **INSERT** to cold, one **UPSERT** to hot, one atomic **UPSERT** to hourly bucket.

**Data flow (read):** `/v1/analytics/performance/:vehicleId` reads only from `vehicle_hourly`, `meter_hourly`, and `vehicle_meter`. Cold tables are never queried (dashed “no read” in diagram).

---

## Architecture Explained

### Goal

The system must (1) **ingest** two independent telemetry streams (smart meters and EVs) at scale, (2) **store** them so we keep a full history and still serve "current status" and "24h analytics" fast, and (3) **correlate** meter (AC) and vehicle (DC) data to compute **efficiency** (DC/AC) without scanning billions of rows.

### Three storage tiers

We use three tiers in the same PostgreSQL database so that each tier is optimized for a different access pattern:

| Tier | What it holds | Write pattern | Read pattern | Why it exists |
|------|----------------|---------------|--------------|----------------|
| **Cold** | Every raw event (meter + vehicle) | Append-only **INSERT** | Almost never (audit/replay only) | Full history for compliance and replay; append-only keeps write throughput high (14.4M+/day). |
| **Hot** | One row per device (latest state) | **UPSERT** by device id | "Current SoC", "last voltage" | Dashboards need "what is this car's battery % now?" without scanning the cold table. |
| **Aggregated** | Hourly buckets per device (totals, counts) | **UPSERT** by (device, hour) | 24h rollups for analytics | Analytics need "total AC/DC in last 24h" from a small, fixed number of rows (e.g. 24 per vehicle), not from millions of raw rows. |

Cold stays write-optimized and is never used for real-time or analytics reads. Hot and aggregated stay small and index-friendly so reads are fast.

### Write path (ingestion)

1. **Single entry point:** Every meter or vehicle payload hits `POST /v1/ingest`. The payload is **polymorphic**: we decide the type by the presence of `meterId` (meter) or `vehicleId` (vehicle). Unknown shapes are rejected.
2. **Validation:** The body is validated with the right DTO (meter vs vehicle). Missing or invalid fields return 400 with clear errors.
3. **Persistence:** For each valid event we do three things in sequence:
   - **INSERT** one row into the cold table (`meter_telemetry` or `vehicle_telemetry`). No updates, no deletes — append-only.
   - **UPSERT** the hot row for that device (`meter_live` or `vehicle_live`) so "current" state is always the latest event.
   - **UPSERT** the hourly bucket (`meter_hourly` or `vehicle_hourly`) for that device and hour using a single atomic `INSERT ... ON CONFLICT DO UPDATE` (increment totals/counts). One round-trip, no read-then-write, so it scales under 167+ writes/sec.

Correlation is separate: `POST /v1/correlation` writes which meter(s) feed which vehicle(s) into `vehicle_meter`. That is configuration/metadata, not per-event ingestion.

### Read path (analytics)

- **Endpoint:** `GET /v1/analytics/performance/:vehicleId` returns the last 24 hours: total AC consumed, total DC delivered, efficiency ratio (DC/AC), and average battery temperature.
- **Data sources:** The handler **only** reads:
  - `vehicle_hourly` — buckets for that `vehicleId` in the 24h window (DC and battery temp).
  - `vehicle_meter` — which meter(s) are linked to that vehicle.
  - `meter_hourly` — buckets for those meter(s) in the same 24h window (AC).
- **No cold tables:** `meter_telemetry` and `vehicle_telemetry` are **never** read by this endpoint. Analytics latency does not grow as history grows; we avoid full table scans and keep the SLA (e.g. &lt; 100 ms) feasible.

### Correlation (AC vs DC)

- Meter and vehicle streams are **independent**: they can arrive in any order and from different systems. We do **not** join them at ingest time.
- **At read time:** For a given vehicle we need "AC that fed this vehicle." The `vehicle_meter` table encodes "vehicle V1 is supplied by meter M1 (and possibly others)." We sum AC from `meter_hourly` for those meters over the same 24h, and DC from `vehicle_hourly` for that vehicle. Efficiency = total DC / total AC.
- If a vehicle has no linked meter, we still return DC and average battery temp; AC is 0 and efficiency ratio is null.

### Summary

- **Ingestion:** One polymorphic endpoint, validate per type, then INSERT (cold) + UPSERT (hot) + atomic UPSERT (hourly). Correlation is maintained via a separate link table and endpoint.
- **Analytics:** Only aggregated + correlation tables; cold is for audit/replay, not for serving requests.
- **Scale:** Append-only cold + indexed hot/aggregated + atomic hourly updates let the system handle 14.4M+ events per day while keeping analytics fast and predictable.

---

## Architectural Decisions

### 1. Hot / Cold / Aggregated Data Strategy

| Store | Tables | Operation | Purpose |
|-------|--------|-----------|---------|
| **Cold (historical)** | `meter_telemetry`, `vehicle_telemetry` | **INSERT only** | Append-only audit trail; optimized for high write throughput. |
| **Hot (live)** | `meter_live`, `vehicle_live` | **UPSERT** by device id | Current status for dashboards without scanning history. |
| **Aggregated** | `meter_hourly`, `vehicle_hourly` | **UPSERT** by (device_id, hour bucket) | Pre-computed hourly rollups so analytics never touch cold tables. |

- **Why append-only for cold:** Sustains 14.4M+ inserts/day with minimal lock contention; indexes are kept minimal (e.g. on `(meterId, timestamp)` and `timestamp` for future partitioning).
- **Why UPSERT for hot:** Single row per device; dashboards read “latest SoC” or “last voltage” in one indexed lookup.
- **Why hourly aggregation:** Analytics (e.g. 24h efficiency) are served from a small set of bucket rows (e.g. 24 per vehicle) instead of millions of raw rows.

### 2. Polymorphic Ingestion

- **Single endpoint:** `POST /v1/ingest` accepts one JSON body.
- **Type detection:** Presence of `meterId` → meter stream; `vehicleId` → vehicle stream. Unknown payloads are rejected with a clear error.
- **Validation:** Separate DTOs and `class-validator` rules for meter vs vehicle; invalid payloads return 400 with validation details.

### 3. Data Correlation (AC vs DC for Efficiency)

- Meter and vehicle streams are **independent**; they are not joined at ingest time.
- **Correlation table:** `vehicle_meter` links `vehicleId` to `meterId`(s). This defines which meter(s) supply AC for a given vehicle (e.g. one charger per vehicle or shared site meter).
- **At analytics time:** For `GET /v1/analytics/performance/:vehicleId`, we (1) sum DC from `vehicle_hourly` for that vehicle, (2) resolve meter(s) from `vehicle_meter`, (3) sum AC from `meter_hourly` for those meters over the same 24h window. Efficiency = DC / AC.
- **Linking vehicles to meters:** Populate `vehicle_meter` via a small admin endpoint or migration (e.g. `IngestionService.linkVehicleToMeter(vehicleId, meterId)`). If no link exists, the API still returns DC and average battery temp; `totalKwhConsumedAc` is 0 and `efficiencyRatio` is null.

### 4. No Full Table Scan on Analytics

- The performance endpoint **only** queries:
  - `vehicle_hourly` (indexed by `vehicleId`, `bucketStart`)
  - `meter_hourly` (indexed by `meterId`, `bucketStart`)
  - `vehicle_meter` (primary key `vehicleId`, `meterId`)
- Cold tables `meter_telemetry` and `vehicle_telemetry` are **never** read by the analytics path. All 24h rollups come from pre-aggregated hourly buckets, so query time is bounded by index lookups and a small number of rows (e.g. 24 + 24 × number of linked meters).

---

## How the System Handles 14.4M+ Records per Day

**14.4M events/day ≈ 167 writes/second** (14,400,000 ÷ 86,400). The design handles this as follows:

- **Cold store (history):** Append-only **INSERT** only — no updates, minimal indexes. Maximizes write throughput and avoids lock contention; cold tables are never read by analytics.
- **Hot store (live):** One row per device (10k meters + 10k vehicles). **UPSERT** by primary key — at most 20k rows updated per minute; no scan of history.
- **Aggregated store (hourly):** **Atomic** `INSERT ... ON CONFLICT DO UPDATE` per event — single round-trip to the DB, no read-then-write contention. At 167 writes/sec this keeps latency low and avoids row-level lock contention on the same hour bucket.
- **Read path (analytics):** Queries hit only `vehicle_hourly`, `meter_hourly`, and `vehicle_meter`. Cold tables are never scanned; 24h summary = at most 24 + 24 × (linked meters) rows per request.

So **yes, the system is designed to handle 14.4M+ records per day**: append-only cold writes, indexed hot/aggregated upserts, and analytics that never touch the historical tables.

---

## API Summary

| Method | Path | Description |
|--------|------|-------------|
| POST | `/v1/ingest` | Ingest one meter or vehicle telemetry payload (polymorphic). |
| GET | `/v1/analytics/performance/:vehicleId` | 24h summary: total AC, total DC, efficiency ratio (DC/AC), average battery temp. |

**Meter payload (ISO-8601 timestamp):**
```json
{ "meterId": "M1", "kwhConsumedAc": 10.5, "voltage": 240, "timestamp": "2026-02-09T12:00:00Z" }
```

**Vehicle payload:**
```json
{ "vehicleId": "V1", "soc": 85, "kwhDeliveredDc": 9.2, "batteryTemp": 28.5, "timestamp": "2026-02-09T12:00:00Z" }
```

---

## Project Structure

- `src/ingestion` — Polymorphic ingest controller and service; cold insert, hot upsert, hourly aggregation.
- `src/analytics` — Performance endpoint; reads from aggregated + correlation only.
- `src/data/entities` — Cold, hot, aggregated, and correlation entities (TypeORM).
- `src/common/dto` — Meter and vehicle DTOs and validation.
- `src/config` — TypeORM config (env-based).

---

## Environment

See `.env.example`. Key variables: `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, `PORT`.

---

## Submission

- **Repository:** [GitHub link]
- **Run:** `docker-compose up --build` then use `/v1/ingest` and `/v1/analytics/performance/:vehicleId` as above.
