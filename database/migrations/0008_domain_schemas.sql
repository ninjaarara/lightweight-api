-- Migration 0008: Enterprise Multi-Schema Architecture
-- Separates database objects into four clean domain schemas:
--   identity  -> users, user_sessions, api_keys (+ 1-active-key partial unique index)
--   billing   -> plans, subscriptions
--   telemetry -> api_usage_daily (restart-safe daily usage aggregates)
--   ops       -> admin_users, admin_sessions, admin_audit_events, system_settings, resources

CREATE SCHEMA IF NOT EXISTS identity;
CREATE SCHEMA IF NOT EXISTS billing;
CREATE SCHEMA IF NOT EXISTS telemetry;
CREATE SCHEMA IF NOT EXISTS ops;

-- 1. Relocate existing tables from `app` into their respective domain schemas (zero data loss)
DO $$
BEGIN
    IF to_regclass('app.users') IS NOT NULL AND to_regclass('identity.users') IS NULL THEN
        ALTER TABLE app.users SET SCHEMA identity;
    END IF;
    IF to_regclass('app.user_sessions') IS NOT NULL AND to_regclass('identity.user_sessions') IS NULL THEN
        ALTER TABLE app.user_sessions SET SCHEMA identity;
    END IF;
    IF to_regclass('app.api_keys') IS NOT NULL AND to_regclass('identity.api_keys') IS NULL THEN
        ALTER TABLE app.api_keys SET SCHEMA identity;
    END IF;

    IF to_regclass('app.admin_users') IS NOT NULL AND to_regclass('ops.admin_users') IS NULL THEN
        ALTER TABLE app.admin_users SET SCHEMA ops;
    END IF;
    IF to_regclass('app.admin_sessions') IS NOT NULL AND to_regclass('ops.admin_sessions') IS NULL THEN
        ALTER TABLE app.admin_sessions SET SCHEMA ops;
    END IF;
    IF to_regclass('app.admin_audit_events') IS NOT NULL AND to_regclass('ops.admin_audit_events') IS NULL THEN
        ALTER TABLE app.admin_audit_events SET SCHEMA ops;
    END IF;
    IF to_regclass('app.system_settings') IS NOT NULL AND to_regclass('ops.system_settings') IS NULL THEN
        ALTER TABLE app.system_settings SET SCHEMA ops;
    END IF;
    IF to_regclass('app.resources') IS NOT NULL AND to_regclass('ops.resources') IS NULL THEN
        ALTER TABLE app.resources SET SCHEMA ops;
    END IF;
END $$;

-- 2. Enforce "max 1 active API key per user" at the PostgreSQL constraint level
CREATE UNIQUE INDEX IF NOT EXISTS uq_api_keys_one_active_per_user
    ON identity.api_keys (owner_user_id)
    WHERE owner_user_id IS NOT NULL AND status <> 'revoked';

-- 3. Billing domain: master plans & user subscriptions
CREATE TABLE IF NOT EXISTS billing.plans (
    code VARCHAR(24) PRIMARY KEY,
    name VARCHAR(60) NOT NULL,
    price_idr_monthly INTEGER NOT NULL DEFAULT 0 CHECK (price_idr_monthly >= 0),
    price_usd_monthly INTEGER NOT NULL DEFAULT 0 CHECK (price_usd_monthly >= 0),
    yearly_discount_pct SMALLINT NOT NULL DEFAULT 20 CHECK (yearly_discount_pct BETWEEN 0 AND 90),
    rate_limit_per_min INTEGER NOT NULL CHECK (rate_limit_per_min >= 1),
    daily_quota INTEGER NOT NULL CHECK (daily_quota >= 1),
    is_public BOOLEAN NOT NULL DEFAULT true,
    sort_order SMALLINT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO billing.plans (
    code, name, price_idr_monthly, price_usd_monthly, yearly_discount_pct,
    rate_limit_per_min, daily_quota, is_public, sort_order
)
VALUES
    ('free',  'Free',  0,      0,  20, 60,    1000,    true,  1),
    ('pro',   'Pro',   99000,  19, 20, 300,   25000,   true,  2),
    ('team',  'Team',  299000, 49, 20, 1000,  150000,  true,  3),
    ('admin', 'Admin', 0,      0,  0,  10000, 1000000, false, 99)
ON CONFLICT (code) DO UPDATE SET
    name = EXCLUDED.name,
    price_idr_monthly = EXCLUDED.price_idr_monthly,
    price_usd_monthly = EXCLUDED.price_usd_monthly,
    rate_limit_per_min = EXCLUDED.rate_limit_per_min,
    daily_quota = EXCLUDED.daily_quota,
    is_public = EXCLUDED.is_public,
    sort_order = EXCLUDED.sort_order,
    updated_at = now();

CREATE TABLE IF NOT EXISTS billing.subscriptions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
    plan_code VARCHAR(24) NOT NULL REFERENCES billing.plans(code),
    billing_cycle VARCHAR(16) NOT NULL DEFAULT 'monthly'
        CHECK (billing_cycle IN ('monthly', 'yearly', 'custom')),
    status VARCHAR(20) NOT NULL DEFAULT 'active'
        CHECK (status IN ('active', 'past_due', 'canceled', 'expired')),
    current_period_start TIMESTAMPTZ NOT NULL DEFAULT now(),
    current_period_end TIMESTAMPTZ,
    payment_provider VARCHAR(40),
    external_ref VARCHAR(120),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_subscriptions_user_id ON billing.subscriptions (user_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_subscriptions_one_active_per_user
    ON billing.subscriptions (user_id)
    WHERE status = 'active';

-- Backfill active subscription rows for existing users
INSERT INTO billing.subscriptions (user_id, plan_code, billing_cycle, status)
SELECT u.id, u.role, 'monthly', 'active'
FROM identity.users u
WHERE NOT EXISTS (
    SELECT 1 FROM billing.subscriptions s
    WHERE s.user_id = u.id AND s.status = 'active'
);

-- 4. Telemetry domain: restart-safe daily request aggregates per user & service
CREATE TABLE IF NOT EXISTS telemetry.api_usage_daily (
    user_id UUID NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
    usage_date DATE NOT NULL DEFAULT (now() AT TIME ZONE 'UTC')::date,
    service VARCHAR(48) NOT NULL,
    request_count BIGINT NOT NULL DEFAULT 0 CHECK (request_count >= 0),
    error_count BIGINT NOT NULL DEFAULT 0 CHECK (error_count >= 0),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT pk_api_usage_daily PRIMARY KEY (user_id, usage_date, service)
);

CREATE INDEX IF NOT EXISTS idx_api_usage_daily_date
    ON telemetry.api_usage_daily (usage_date DESC);
