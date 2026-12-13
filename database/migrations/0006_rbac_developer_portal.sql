-- RBAC Developer Portal: users, sessions, and user-owned API keys
-- Roles: developer (default), pro, moderator, admin

CREATE TABLE IF NOT EXISTS app.users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email VARCHAR(160) NOT NULL UNIQUE,
    username VARCHAR(80) NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role VARCHAR(24) NOT NULL DEFAULT 'developer'
        CHECK (role IN ('developer', 'pro', 'moderator', 'admin')),
    status VARCHAR(16) NOT NULL DEFAULT 'active'
        CHECK (status IN ('active', 'suspended')),
    max_keys INTEGER NOT NULL DEFAULT 3 CHECK (max_keys BETWEEN 1 AND 500),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_login_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS users_role_idx ON app.users(role);
CREATE INDEX IF NOT EXISTS users_created_at_idx ON app.users(created_at DESC);

CREATE TABLE IF NOT EXISTS app.user_sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES app.users(id) ON DELETE CASCADE,
    token_hash CHAR(64) NOT NULL UNIQUE,
    csrf_token_hash CHAR(64) NOT NULL,
    user_agent VARCHAR(512),
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    revoked_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS user_sessions_user_id_idx ON app.user_sessions(user_id);
CREATE INDEX IF NOT EXISTS user_sessions_expires_at_idx ON app.user_sessions(expires_at);

ALTER TABLE app.api_keys
    ADD COLUMN IF NOT EXISTS owner_user_id UUID REFERENCES app.users(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS api_keys_owner_user_id_idx ON app.api_keys(owner_user_id);
