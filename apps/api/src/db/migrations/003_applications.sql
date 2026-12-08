CREATE TABLE IF NOT EXISTS server_applications (
  id UUID PRIMARY KEY,
  minecraft_username TEXT NOT NULL,
  discord_tag TEXT NOT NULL,
  age INTEGER,
  about_text TEXT NOT NULL,
  plans_text TEXT NOT NULL,
  pass_type TEXT NOT NULL DEFAULT 'free_application',
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_server_applications_created ON server_applications (created_at DESC);
