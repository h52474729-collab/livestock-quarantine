CREATE TABLE IF NOT EXISTS cattle_stats (
  province TEXT NOT NULL, district TEXT NOT NULL, lat REAL, lon REAL,
  hanwoo_farms INTEGER NOT NULL DEFAULT 0, hanwoo_heads INTEGER NOT NULL DEFAULT 0,
  beef_farms INTEGER NOT NULL DEFAULT 0, beef_heads INTEGER NOT NULL DEFAULT 0,
  total_heads INTEGER GENERATED ALWAYS AS (hanwoo_heads + beef_heads) VIRTUAL,
  period TEXT NOT NULL, source TEXT NOT NULL, updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (province, district)
);
CREATE TABLE IF NOT EXISTS simulation_logs (
  id INTEGER PRIMARY KEY, disease TEXT NOT NULL CHECK (disease IN ('FMD','LSD')),
  province TEXT NOT NULL, district TEXT NOT NULL, farms INTEGER NOT NULL,
  cull_heads INTEGER NOT NULL, doses INTEGER NOT NULL, vials INTEGER NOT NULL,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS ingestion_logs (
  id INTEGER PRIMARY KEY, kind TEXT NOT NULL, source TEXT NOT NULL,
  raw_rows INTEGER NOT NULL, affected INTEGER NOT NULL, status TEXT NOT NULL,
  message TEXT NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS weather_snapshots (
  province TEXT NOT NULL, district TEXT NOT NULL, payload TEXT NOT NULL,
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY (province,district)
);
