-- ============================================================================
-- SKEMA BASIS DATA AGGREGATOR GEMPA BUMI (POSTGRESQL 16)
-- ============================================================================

-- 1. Tabel Arsip Mentah (Diisi oleh Archive Worker dari kb.raw)
CREATE TABLE IF NOT EXISTS raw_archive (
    id BIGSERIAL PRIMARY KEY,
    source VARCHAR(20) NOT NULL,
    format VARCHAR(20) NOT NULL,
    received_at TIMESTAMPTZ DEFAULT NOW(),
    payload JSONB NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_raw_archive_source ON raw_archive (source, received_at DESC);

-- 2. Tabel Kejadian Gempa Tunggal (Hasil Entity Matching oleh Load Worker)
CREATE TABLE IF NOT EXISTS events (
    event_id BIGSERIAL PRIMARY KEY,
    event_time TIMESTAMPTZ NOT NULL,
    lat DOUBLE PRECISION NOT NULL,
    lon DOUBLE PRECISION NOT NULL,
    depth_km DOUBLE PRECISION,
    magnitude DOUBLE PRECISION NOT NULL,
    region TEXT,
    mmi_max SMALLINT,
    tsunami BOOLEAN DEFAULT FALSE,
    severity VARCHAR(10) NOT NULL CHECK (severity IN ('rendah', 'sedang', 'tinggi')),
    source_count SMALLINT DEFAULT 1,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Indeks krusial untuk mempercepat pencarian kandidat Haversine (+/- 120 detik)
CREATE INDEX IF NOT EXISTS idx_events_time ON events (event_time);

-- 3. Tabel Laporan Per Lembaga (Terhubung ke events, bersifat idempoten)
CREATE TABLE IF NOT EXISTS event_reports (
    report_id BIGSERIAL PRIMARY KEY,
    event_id BIGINT NOT NULL REFERENCES events(event_id) ON DELETE CASCADE,
    source VARCHAR(20) NOT NULL,
    source_id VARCHAR(100) NOT NULL,
    event_time TIMESTAMPTZ NOT NULL,
    lat DOUBLE PRECISION NOT NULL,
    lon DOUBLE PRECISION NOT NULL,
    depth_km DOUBLE PRECISION,
    magnitude DOUBLE PRECISION,
    region TEXT,
    mmi_max SMALLINT,
    ingested_at TIMESTAMPTZ DEFAULT NOW(),
    latency_ms DOUBLE PRECISION,
    CONSTRAINT uq_source_report UNIQUE (source, source_id)
);

-- 4. Tabel Notifikasi Peringatan Tinggi (Diisi oleh Alert Worker dari kb.clean)
CREATE TABLE IF NOT EXISTS alerts (
    alert_id BIGSERIAL PRIMARY KEY,
    source VARCHAR(20) NOT NULL,
    source_id VARCHAR(100) NOT NULL,
    event_time TIMESTAMPTZ NOT NULL,
    magnitude DOUBLE PRECISION,
    region TEXT,
    severity VARCHAR(10) NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    CONSTRAINT uq_alert_source UNIQUE (source, source_id)
);

-- 5. View Ringkasan Harian untuk Analis / Pusdalops (Reporting)
CREATE OR REPLACE VIEW v_daily_earthquake_summary AS
SELECT
    DATE(event_time AT TIME ZONE 'UTC') AS event_date_utc,
    COUNT(*) AS total_events,
    MAX(magnitude) AS max_magnitude,
    COUNT(*) FILTER (WHERE source_count > 1) AS multi_source_confirmed,
    COUNT(*) FILTER (WHERE severity = 'tinggi') AS high_severity_count
FROM events e
-- Hanya gempa: kejadian banjir/siklon/gunung api GDACS (source_id bukan EQ_) tidak ikut dihitung
WHERE NOT EXISTS (
    SELECT 1 FROM event_reports er
    WHERE er.event_id = e.event_id AND er.source = 'gdacs' AND er.source_id !~ '^EQ_'
)
GROUP BY DATE(event_time AT TIME ZONE 'UTC')
ORDER BY event_date_utc DESC;
