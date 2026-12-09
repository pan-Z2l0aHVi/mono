CREATE TABLE raw_events (
  id           BIGINT GENERATED ALWAYS AS IDENTITY,
  txid         xid8 NOT NULL DEFAULT pg_current_xact_id(),
  event        TEXT NOT NULL,
  client_ts_ms BIGINT NOT NULL,
  payload      BYTEA NOT NULL,
  received_at  TIMESTAMPTZ NOT NULL,
  request_id   TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (received_at, id)
) PARTITION BY RANGE (received_at);

CREATE INDEX idx_raw_events_txid_id ON raw_events (txid, id);
CREATE INDEX idx_raw_events_id ON raw_events (id);
CREATE TABLE raw_events_default PARTITION OF raw_events DEFAULT;

CREATE TABLE cleaned_events (
  event_day       DATE NOT NULL,
  canonical_hash  TEXT NOT NULL,
  raw_id          BIGINT NOT NULL,
  event           TEXT NOT NULL,
  app             TEXT NOT NULL DEFAULT '',
  client_ts_ms    BIGINT NOT NULL,
  received_at     TIMESTAMPTZ NOT NULL,
  clock_skewed    BOOLEAN NOT NULL DEFAULT FALSE,
  payload         JSONB NOT NULL,
  cleaned_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (event_day, canonical_hash)
) PARTITION BY RANGE (event_day);

CREATE INDEX idx_cleaned_events_query
  ON cleaned_events (client_ts_ms DESC, canonical_hash DESC);
CREATE INDEX idx_cleaned_events_app_event
  ON cleaned_events (app, event, client_ts_ms DESC, canonical_hash DESC);

CREATE TABLE cleaned_events_default PARTITION OF cleaned_events DEFAULT;

CREATE TABLE raw_event_dead_letters (
  raw_id       BIGINT PRIMARY KEY,
  received_at  TIMESTAMPTZ NOT NULL,
  error_code   TEXT NOT NULL,
  error_detail TEXT NOT NULL,
  raw_event    TEXT NOT NULL,
  client_ts_ms BIGINT NOT NULL,
  raw_payload  BYTEA NOT NULL,
  failed_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE worker_checkpoints (
  consumer_name    TEXT PRIMARY KEY,
  last_txid        xid8 NOT NULL DEFAULT '0'::xid8,
  last_raw_id      BIGINT NOT NULL DEFAULT 0,
  last_received_at TIMESTAMPTZ NOT NULL DEFAULT '1970-01-01T00:00:00Z',
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO worker_checkpoints (consumer_name) VALUES ('clean_worker') ON CONFLICT DO NOTHING;

CREATE TABLE rollups_hourly (
  bucket_utc  TIMESTAMPTZ NOT NULL,
  app         TEXT NOT NULL DEFAULT '',
  event       TEXT NOT NULL,
  event_count BIGINT NOT NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (bucket_utc, app, event)
);

CREATE TABLE rollups_daily (
  bucket_date DATE NOT NULL,
  app         TEXT NOT NULL DEFAULT '',
  event       TEXT NOT NULL,
  event_count BIGINT NOT NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (bucket_date, app, event)
);
