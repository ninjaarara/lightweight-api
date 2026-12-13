-- Migration 0007: Simplify RBAC roles to free / pro / team (+ admin),
-- enforce 1 API key per user, and add per-minute & daily request quotas.

DO $$
DECLARE
    constraint_name text;
BEGIN
    SELECT conname INTO constraint_name
    FROM pg_constraint
    WHERE conrelid = 'app.users'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%role%';
    IF constraint_name IS NOT NULL THEN
        EXECUTE format('ALTER TABLE app.users DROP CONSTRAINT %I', constraint_name);
    END IF;
END $$;

-- Migrate legacy role names to new tier names
UPDATE app.users SET role = 'free' WHERE role = 'developer';
UPDATE app.users SET role = 'team' WHERE role = 'moderator';

ALTER TABLE app.users
    ALTER COLUMN role SET DEFAULT 'free',
    ALTER COLUMN max_keys SET DEFAULT 1;

ALTER TABLE app.users
    ADD CONSTRAINT users_role_check CHECK (role IN ('free', 'pro', 'team', 'admin'));

ALTER TABLE app.users
    ADD COLUMN IF NOT EXISTS rate_limit_per_min INTEGER NOT NULL DEFAULT 60 CHECK (rate_limit_per_min >= 1),
    ADD COLUMN IF NOT EXISTS daily_quota INTEGER NOT NULL DEFAULT 1000 CHECK (daily_quota >= 1);

-- Normalize existing accounts to 1 API key and role-based request quotas
UPDATE app.users
SET max_keys = 1,
    rate_limit_per_min = CASE role
        WHEN 'admin' THEN 10000
        WHEN 'team' THEN 1000
        WHEN 'pro' THEN 300
        ELSE 60
    END,
    daily_quota = CASE role
        WHEN 'admin' THEN 1000000
        WHEN 'team' THEN 150000
        WHEN 'pro' THEN 25000
        ELSE 1000
    END;
