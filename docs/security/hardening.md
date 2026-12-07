# Security deployment checklist

- Keep the API bound to loopback behind Nginx; enable TLS and configure correct trusted proxy handling.
- Keep PostgreSQL on loopback/private networking with a dedicated role and strong credentials.
- Keep `/metrics` private to the collector; never publish admin routes without backend authentication.
- Generate a random bootstrap Bearer token (32+ characters) and protect environment files with mode 0600.
- Configure host firewall defaults, SSH restrictions, automatic security updates and provider-level DDoS protection.
- Integrate CrowdSec with the actual Nginx log format and test decisions before enabling remediation.
- Use off-host encrypted backups and perform restore drills.
- Add per-user authentication, authorization roles, audit logging, token rotation and tenant isolation before serving multiple users.
