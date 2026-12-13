use sqlx::PgPool;
use std::env;

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    dotenvy::dotenv().ok();
    let database_url = env::var("DATABASE_URL")?;
    println!("Connecting to: {}", database_url);
    
    let pool = PgPoolOptions::new()
        .max_connections(1)
        .connect(&database_url)
        .await?;
    
    let result = sqlx::query_scalar::<_, i32>("SELECT 1").fetch_one(&pool).await?;
    println!("Query result: {}", result);
    
    Ok(())
}
