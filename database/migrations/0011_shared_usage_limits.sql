CREATE TABLE IF NOT EXISTS telemetry.api_usage_limits (
    user_id UUID PRIMARY KEY REFERENCES identity.users(id) ON DELETE CASCADE,
    minute_epoch BIGINT NOT NULL,
    minute_count BIGINT NOT NULL DEFAULT 0,
    day_epoch BIGINT NOT NULL,
    day_count BIGINT NOT NULL DEFAULT 0
);
