//! Email codes (OTP) + SMTP delivery via Gmail.
//!
//! Two purposes share this module:
//! - email verification (register): identity.email_verifications
//! - password reset: identity.password_resets
//! Codes are 6 digits, hashed (SHA-256 with purpose|email salt), 10 min TTL,
//! 5 attempts max, resend throttled server-side to 1/minute.

use axum::{http::StatusCode, Json};
use sha2::{Digest, Sha256};
use sqlx::{PgPool, Row};
use uuid::Uuid;

use crate::err;

fn hash_code(salt: &str, code: &str) -> String {
    let mut h = Sha256::new();
    h.update(salt.as_bytes());
    h.update(b":");
    h.update(code.as_bytes());
    format!("{:x}", h.finalize())
}

fn random_code() -> String {
    let bytes = Uuid::new_v4().into_bytes();
    let n = u32::from_be_bytes([bytes[0], bytes[1], bytes[2], bytes[3]]) % 1_000_000;
    format!("{n:06}")
}

// ---------------------------------------------------------------------------
// email verification (register)
// ---------------------------------------------------------------------------

pub async fn issue_and_send_code(db: &PgPool, email: &str) -> Result<(), String> {
    let recent: Option<i64> = sqlx::query_scalar(
        "SELECT EXTRACT(EPOCH FROM (now() - created_at))::bigint \
         FROM identity.email_verifications WHERE email = $1 \
         ORDER BY created_at DESC LIMIT 1",
    )
    .bind(email)
    .fetch_optional(db)
    .await
    .map_err(|e| e.to_string())?;

    if let Some(secs) = recent {
        if secs < 60 {
            return Err("resend_throttled".into());
        }
    }

    let code = random_code();
    sqlx::query("DELETE FROM identity.email_verifications WHERE email = $1")
        .bind(email)
        .execute(db)
        .await
        .map_err(|e| e.to_string())?;

    sqlx::query(
        "INSERT INTO identity.email_verifications (user_id, email, code_hash, expires_at) \
         SELECT id, $1, $2, now() + interval '10 minutes' \
         FROM identity.users WHERE email = $1",
    )
    .bind(email)
    .bind(hash_code(email, &code))
    .execute(db)
    .await
    .map_err(|e| e.to_string())?;

    let to = email.to_string();
    let code2 = code;
    tokio::task::spawn_blocking(move || send_email_code(&to, &code2, false))
        .await
        .map_err(|e| e.to_string())?
}

pub async fn verify_code(
    db: &PgPool,
    email: &str,
    code: &str,
) -> Result<(), (StatusCode, Json<crate::ApiError>)> {
    let row = sqlx::query(
        "SELECT id, code_hash, attempts, (expires_at < now()) AS expired \
         FROM identity.email_verifications \
         WHERE email = $1 ORDER BY created_at DESC LIMIT 1",
    )
    .bind(email)
    .fetch_optional(db)
    .await
    .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "verification unavailable"))?;

    let Some(row) = row else {
        return Err(err(
            StatusCode::BAD_REQUEST,
            "no verification code pending — request a new one",
        ));
    };

    let id: Uuid = row.get("id");
    let code_hash: String = row.get("code_hash");
    let attempts: i32 = row.get("attempts");
    let expired: bool = row.get("expired");

    if expired {
        let _ = sqlx::query("DELETE FROM identity.email_verifications WHERE id = $1")
            .bind(id)
            .execute(db)
            .await;
        return Err(err(StatusCode::BAD_REQUEST, "code expired — request a new one"));
    }
    if attempts >= 5 {
        return Err(err(
            StatusCode::TOO_MANY_REQUESTS,
            "too many attempts — request a new code",
        ));
    }
    if hash_code(email, code) != code_hash {
        let _ = sqlx::query(
            "UPDATE identity.email_verifications SET attempts = attempts + 1 WHERE id = $1",
        )
        .bind(id)
        .execute(db)
        .await;
        return Err(err(StatusCode::BAD_REQUEST, "invalid code"));
    }

    let _ = sqlx::query("DELETE FROM identity.email_verifications WHERE id = $1")
        .bind(id)
        .execute(db)
        .await;
    sqlx::query("UPDATE identity.users SET email_verified = true WHERE email = $1")
        .bind(email)
        .execute(db)
        .await
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "verification failed"))?;
    Ok(())
}

// ---------------------------------------------------------------------------
// password reset
// ---------------------------------------------------------------------------

pub async fn issue_and_send_reset_code(db: &PgPool, email: &str) -> Result<(), String> {
    let recent: Option<i64> = sqlx::query_scalar(
        "SELECT EXTRACT(EPOCH FROM (now() - created_at))::bigint \
         FROM identity.password_resets WHERE email = $1 \
         ORDER BY created_at DESC LIMIT 1",
    )
    .bind(email)
    .fetch_optional(db)
    .await
    .map_err(|e| e.to_string())?;
    if let Some(secs) = recent {
        if secs < 60 {
            return Err("resend_throttled".into());
        }
    }

    let code = random_code();
    sqlx::query("DELETE FROM identity.password_resets WHERE email = $1")
        .bind(email)
        .execute(db)
        .await
        .map_err(|e| e.to_string())?;
    sqlx::query(
        "INSERT INTO identity.password_resets (email, code_hash, expires_at) \
         VALUES ($1, $2, now() + interval '10 minutes')",
    )
    .bind(email)
    .bind(hash_code("reset", &format!("{email}|{code}")))
    .execute(db)
    .await
    .map_err(|e| e.to_string())?;

    let to = email.to_string();
    let code2 = code;
    tokio::task::spawn_blocking(move || send_email_code(&to, &code2, true))
        .await
        .map_err(|e| e.to_string())?
}

pub async fn consume_reset_code(
    db: &PgPool,
    email: &str,
    code: &str,
    new_password_hash: &str,
) -> Result<(), (StatusCode, Json<crate::ApiError>)> {
    let row = sqlx::query(
        "SELECT id, code_hash, attempts, (expires_at < now()) AS expired \
         FROM identity.password_resets WHERE email = $1 ORDER BY created_at DESC LIMIT 1",
    )
    .bind(email)
    .fetch_optional(db)
    .await
    .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "reset unavailable"))?;

    let Some(row) = row else {
        return Err(err(StatusCode::BAD_REQUEST, "no reset code pending — request a new one"));
    };
    let id: Uuid = row.get("id");
    let code_hash: String = row.get("code_hash");
    let attempts: i32 = row.get("attempts");
    let expired: bool = row.get("expired");
    if expired {
        let _ = sqlx::query("DELETE FROM identity.password_resets WHERE id = $1")
            .bind(id)
            .execute(db)
            .await;
        return Err(err(StatusCode::BAD_REQUEST, "code expired — request a new one"));
    }
    if attempts >= 5 {
        return Err(err(StatusCode::TOO_MANY_REQUESTS, "too many attempts — request a new code"));
    }
    if hash_code("reset", &format!("{email}|{code}")) != code_hash {
        let _ = sqlx::query(
            "UPDATE identity.password_resets SET attempts = attempts + 1 WHERE id = $1",
        )
        .bind(id)
        .execute(db)
        .await;
        return Err(err(StatusCode::BAD_REQUEST, "invalid code"));
    }
    let _ = sqlx::query("DELETE FROM identity.password_resets WHERE id = $1")
        .bind(id)
        .execute(db)
        .await;
    let updated = sqlx::query("UPDATE identity.users SET password_hash = $2 WHERE email = $1")
        .bind(email)
        .bind(new_password_hash)
        .execute(db)
        .await
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "password update failed"))?;
    if updated.rows_affected() == 0 {
        return Err(err(StatusCode::BAD_REQUEST, "account not found"));
    }
    Ok(())
}

// ---------------------------------------------------------------------------
// SMTP delivery
// ---------------------------------------------------------------------------

fn smtp_config() -> Result<(String, u16, String, String, String), String> {
    let host = std::env::var("SMTP_HOST").map_err(|_| "SMTP_HOST missing".to_string())?;
    let port: u16 = std::env::var("SMTP_PORT")
        .ok()
        .and_then(|p| p.parse().ok())
        .unwrap_or(587);
    let user = std::env::var("SMTP_USER").map_err(|_| "SMTP_USER missing".to_string())?;
    let pass = std::env::var("SMTP_PASS").map_err(|_| "SMTP_PASS missing".to_string())?;
    let from = std::env::var("MAIL_FROM").unwrap_or_else(|_| user.clone());
    Ok((host, port, user, pass, from))
}

fn verification_email_html(code: &str, is_reset: bool) -> String {
    let headline = if is_reset { "Reset your password" } else { "Verify your email" };
    let blurb = if is_reset {
        "Someone requested a password reset for your account. Use the code below to continue."
    } else {
        "Welcome aboard! Use the verification code below to finish creating your account."
    };
    let digits: Vec<String> = code
        .chars()
        .map(|c| {
            format!(
                "<td style=\"padding:0 6px;\"><div style=\"width:52px;height:64px;line-height:64px;text-align:center;background:#111110;border-radius:12px;font-family:Consolas,Menlo,monospace;font-size:28px;font-weight:700;color:#f5d96b;\">{c}</div></td>"
            )
        })
        .collect();
    format!(
        r#"<div style="margin:0;padding:0;background:#f4f2ec;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f2ec;padding:32px 0;">
    <tr><td align="center">
      <table role="presentation" width="560" cellpadding="0" cellspacing="0" style="width:560px;max-width:92%;background:#ffffff;border:1px solid #e5e1d8;border-radius:16px;overflow:hidden;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;">
        <tr><td style="background:#111110;padding:22px 36px;">
          <span style="font-size:17px;font-weight:700;color:#ffffff;letter-spacing:0.02em;">Lightweight&nbsp;API</span>
          <span style="float:right;font-size:12px;color:#f5d96b;letter-spacing:0.12em;text-transform:uppercase;">Sura</span>
        </td></tr>
        <tr><td style="padding:36px 36px 8px 36px;">
          <h1 style="margin:0;font-size:22px;font-weight:700;color:#191917;">{headline}</h1>
          <p style="margin:12px 0 0 0;font-size:15px;line-height:1.6;color:#57534e;">{blurb}</p>
        </td></tr>
        <tr><td align="center" style="padding:24px 36px;">
          <table role="presentation" cellpadding="0" cellspacing="0"><tr>{digits}</tr></table>
          <p style="margin:14px 0 0 0;font-size:13px;color:#78716c;">This code expires in <strong style="color:#191917;">10 minutes</strong>.</p>
        </td></tr>
        <tr><td style="padding:0 36px 28px 36px;">
          <div style="padding:14px 18px;background:#faf9f5;border:1px dashed #e5e1d8;border-radius:10px;font-size:13px;line-height:1.6;color:#78716c;">
            Didn't request this? You can safely ignore this email — no changes will be made.
          </div>
        </td></tr>
        <tr><td style="padding:18px 36px 26px 36px;border-top:1px solid #eeebf2;">
          <p style="margin:0;font-size:12px;color:#a8a29e;line-height:1.6;">
            You are receiving this email because of an action at <a href="https://api.suraweb.tech" style="color:#b45309;text-decoration:none;font-weight:600;">api.suraweb.tech</a>.<br/>
            &copy; Lightweight API &middot; Powered by Sura
          </p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</div>"#,
        headline = headline,
        blurb = blurb,
        digits = digits.concat(),
    )
}

fn send_email_code(to: &str, code: &str, is_reset: bool) -> Result<(), String> {
    use lettre::message::MultiPart;
    use lettre::transport::smtp::authentication::Credentials;
    use lettre::{Message, SmtpTransport, Transport};

    let (host, port, user, pass, from) = smtp_config()?;

    let plain = format!(
        "Your Lightweight API verification code is: {code}\n\n\
         This code expires in 10 minutes. If you did not request it, ignore this email."
    );
    let html = verification_email_html(code, is_reset);

    let email = Message::builder()
        .from(from.parse().map_err(|e| format!("from: {e}"))?)
        .to(to.parse().map_err(|e| format!("to: {e}"))?)
        .subject(if is_reset {
            "Reset your password · Lightweight API"
        } else {
            "Verify your email · Lightweight API"
        })
        .multipart(MultiPart::alternative_plain_html(plain, html))
        .map_err(|e| e.to_string())?;

    let mailer = SmtpTransport::starttls_relay(&host)
        .map_err(|e| e.to_string())?
        .credentials(Credentials::new(user, pass))
        .port(port)
        .build();

    mailer.send(&email).map_err(|e| e.to_string()).map(|_| ())
}
