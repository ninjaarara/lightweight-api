-- Stable tie-breakers keep offset pagination deterministic.
CREATE INDEX IF NOT EXISTS resources_created_at_id_idx
    ON app.resources (created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS admin_audit_events_created_at_id_idx
    ON app.admin_audit_events (created_at DESC, id DESC);

-- Migration 0003 created this name with fewer columns; replace it explicitly.
DROP INDEX IF EXISTS app.admin_sessions_admin_created_idx;

CREATE INDEX IF NOT EXISTS admin_sessions_admin_created_idx
    ON app.admin_sessions (admin_id, created_at DESC, id DESC);

-- The new composite indexes cover the leftmost keys of these older indexes.
DROP INDEX IF EXISTS app.resources_created_at_idx;
DROP INDEX IF EXISTS app.admin_audit_events_created_at_idx;
DROP INDEX IF EXISTS app.admin_sessions_admin_id_idx;

CREATE INDEX IF NOT EXISTS resources_name_prefix_idx
    ON app.resources (lower(name) text_pattern_ops);

CREATE INDEX IF NOT EXISTS resources_name_id_idx
    ON app.resources (name ASC, id ASC);
