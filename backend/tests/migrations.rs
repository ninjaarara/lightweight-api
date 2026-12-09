use sqlx::{migrate::Migrator, postgres::PgPoolOptions};
use std::env;

static MIGRATOR: Migrator = sqlx::migrate!("../database/migrations");

#[tokio::test]
async fn migrations_apply_to_a_fresh_postgres_database() {
    let database_url = env::var("DATABASE_URL")
        .expect("DATABASE_URL must be set for the PostgreSQL migration integration test");

    let pool = PgPoolOptions::new()
        .max_connections(2)
        .connect(&database_url)
        .await
        .expect("connect to PostgreSQL test database");

    MIGRATOR
        .run(&pool)
        .await
        .expect("all SQLx migrations should apply cleanly");

    let versions: Vec<i64> =
        sqlx::query_scalar("SELECT version FROM _sqlx_migrations ORDER BY version")
            .fetch_all(&pool)
            .await
            .expect("read SQLx migration history");

    assert_eq!(versions, vec![1, 2, 3, 4, 5]);

    let api_keys_exists: bool =
        sqlx::query_scalar("SELECT to_regclass('app.api_keys') IS NOT NULL")
            .fetch_one(&pool)
            .await
            .expect("check managed API key table");

    let settings_exists: bool =
        sqlx::query_scalar("SELECT to_regclass('app.system_settings') IS NOT NULL")
            .fetch_one(&pool)
            .await
            .expect("check system settings table");

    let api_key_required_default: bool = sqlx::query_scalar(
        "SELECT (setting_value #>> '{}')::boolean FROM app.system_settings WHERE setting_key = 'api_key_required'",
    )
    .fetch_one(&pool)
    .await
    .expect("check default API key enforcement setting");

    let stable_resource_index: bool =
        sqlx::query_scalar("SELECT to_regclass('app.resources_created_at_id_idx') IS NOT NULL")
            .fetch_one(&pool)
            .await
            .expect("check stable resource pagination index");

    let admin_session_index_definition: String = sqlx::query_scalar(
        "SELECT indexdef FROM pg_indexes WHERE schemaname = 'app' AND indexname = 'admin_sessions_admin_created_idx'",
    )
    .fetch_one(&pool)
    .await
    .expect("read admin session pagination index definition");

    assert!(api_keys_exists, "managed API key table must exist");
    assert!(settings_exists, "system settings table must exist");
    assert!(
        api_key_required_default,
        "API key enforcement must default to enabled"
    );
    assert!(
        stable_resource_index,
        "stable resource pagination index must exist"
    );
    assert!(
        admin_session_index_definition.contains("admin_id, created_at DESC, id DESC"),
        "admin session pagination index must include the id tie-breaker",
    );

    pool.close().await;
}
