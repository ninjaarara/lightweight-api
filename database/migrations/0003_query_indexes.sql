-- Stable tie-breakers keep offset pagination deterministic.
CREATE INDEX IF NOT EXISTS resources_created_at_id_idx
    ON app.resources (created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS admin_audit_events_created_at_id_idx
    ON app.admin_audit_events (created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS admin_sessions_admin_created_idx
    ON app.admin_sessions (admin_id, created_at DESC, id DESC);
