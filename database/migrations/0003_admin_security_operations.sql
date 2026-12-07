ALTER TABLE app.admin_sessions
    ADD COLUMN IF NOT EXISTS ip_address INET,
    ADD COLUMN IF NOT EXISTS user_agent VARCHAR(512);

CREATE INDEX IF NOT EXISTS admin_sessions_admin_created_idx
    ON app.admin_sessions(admin_id, created_at DESC);

CREATE INDEX IF NOT EXISTS admin_audit_events_type_created_idx
    ON app.admin_audit_events(event_type, created_at DESC);
