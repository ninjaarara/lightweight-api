-- Stable tie-breakers keep offset pagination deterministic.
CREATE INDEX IF NOT EXISTS resources_created_at_id_idx
    ON app.resources (created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS admin_audit_events_created_at_id_idx
    ON app.admin_audit_events (created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS admin_sessions_admin_created_idx
    ON app.admin_sessions (admin_id, created_at DESC, id DESC);

-- The new composite indexes cover the leftmost keys of these older indexes.
DROP INDEX IF EXISTS app.resources_created_at_idx;
DROP INDEX IF EXISTS app.admin_audit_events_created_at_idx;
DROP INDEX IF EXISTS app.admin_sessions_admin_id_idx;
