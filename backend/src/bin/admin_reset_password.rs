use argon2::{
    Argon2,
    password_hash::{PasswordHasher, SaltString, rand_core::OsRng},
};
use sqlx::postgres::PgPoolOptions;
use std::env;
use uuid::Uuid;

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let database_url = env::var("DATABASE_URL")?;
    let username = env::var("ADMIN_USERNAME")?.trim().to_ascii_lowercase();
    let password = env::var("ADMIN_PASSWORD")?;

    if username.is_empty() || username.len() > 80 {
        return Err("ADMIN_USERNAME must be 1-80 characters".into());
    }
    if password.len() < 12 || password.len() > 1024 {
        return Err("ADMIN_PASSWORD must be 12-1024 characters".into());
    }

    let db = PgPoolOptions::new()
        .max_connections(2)
        .connect(&database_url)
        .await?;

    let salt = SaltString::generate(&mut OsRng);
    let password_hash = Argon2::default()
        .hash_password(password.as_bytes(), &salt)?
        .to_string();

    let mut tx = db.begin().await?;
    let admin_id: Uuid = sqlx::query_scalar(
        "UPDATE app.admin_users SET password_hash=$2, updated_at=now() WHERE username=$1 RETURNING id"
    )
    .bind(&username)
    .bind(password_hash)
    .fetch_one(&mut *tx)
    .await?;

    let revoked = sqlx::query("DELETE FROM app.admin_sessions WHERE admin_id=$1")
        .bind(admin_id)
        .execute(&mut *tx)
        .await?
        .rows_affected();

    sqlx::query(
        "INSERT INTO app.admin_audit_events (admin_id, event_type, metadata) VALUES ($1, 'auth.password_reset', $2)"
    )
    .bind(admin_id)
    .bind(serde_json::json!({"revoked_sessions": revoked, "source": "offline_cli"}))
    .execute(&mut *tx)
    .await?;

    tx.commit().await?;
    println!("Administrator password updated; {revoked} active session(s) revoked.");
    Ok(())
}
