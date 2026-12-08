use sqlx::{postgres::PgPoolOptions, migrate::Migrator};
use std::env;

static MIGRATOR: Migrator = sqlx::migrate!("../database/migrations");

#[tokio::test]
async fn migrations_apply_to_a_fresh_postgres_database() {
    let Ok(database_url) = env::var("DATABASE_URL") else {
        eprintln!("DATABASE_URL is not set; skipping PostgreSQL migration integration test");
        return;
    };

    let pool = PgPoolOptions::new()
        .max_connections(2)
        .connect(&database_url)
        .await
        .expect("connect to PostgreSQL test database");

    MIGRATOR
        .run(&pool)
        .await
        .expect("all SQLx migrations should apply cleanly");

    let versions: Vec<i64> = sqlx::query_scalar(
        "SELECT version FROM _sqlx_migrations ORDER BY version",
    )
    .fetch_all(&pool)
    .await
    .expect("read SQLx migration history");

    assert_eq!(versions, vec![1, 2, 3, 4, 5]);

    let api_keys_exists: bool = sqlx::query_scalar(
        "SELECT to_regclass('app.api_keys') IS NOT NULL",
    )
    .fetch_one(&pool)
    .await
    .expect("check managed API key table");

    let settings_exists: bool = sqlx::query_scalar(
        "SELECT to_regclass('app.system_settings') IS NOT NULL",
    )
    .fetch_one(&pool)
    .await
    .expect("check system settings table");

    assert!(api_keys_exists, "managed API key table must exist");
    assert!(settings_exists, "system settings table must exist");

    pool.close().await;
}
