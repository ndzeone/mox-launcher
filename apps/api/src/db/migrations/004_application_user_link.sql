ALTER TABLE server_applications
ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_server_applications_user ON server_applications (user_id);
