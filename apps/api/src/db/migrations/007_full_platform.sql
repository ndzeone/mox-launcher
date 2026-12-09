ALTER TABLE users
  ADD COLUMN IF NOT EXISTS is_admin BOOLEAN NOT NULL DEFAULT FALSE;

UPDATE users SET is_admin = TRUE WHERE LOWER(username) = 'ndze';

CREATE TABLE IF NOT EXISTS job_applications (
  id UUID PRIMARY KEY,
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  role_wanted TEXT NOT NULL,
  minecraft_username TEXT NOT NULL,
  discord_tag TEXT NOT NULL,
  age INTEGER,
  experience_text TEXT NOT NULL,
  portfolio_url TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS payment_orders (
  id UUID PRIMARY KEY,
  order_code TEXT NOT NULL UNIQUE,
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  minecraft_username TEXT NOT NULL,
  discord_tag TEXT NOT NULL,
  item_id TEXT NOT NULL,
  item_title TEXT NOT NULL,
  amount_rub INTEGER NOT NULL,
  provider TEXT NOT NULL DEFAULT 'tbank_tpay',
  tbank_payment_id TEXT,
  payment_url TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
