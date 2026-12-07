# systemd deployment

Create a dedicated unprivileged service account, install the release binary at `/opt/lightweight-api/bin/lightweight-api`, place secrets in `/etc/lightweight-api/api.env` (mode 0600), and install `api.service` under `/etc/systemd/system/`. Review paths and hardening directives for the target distribution before enabling.

The backup script is a template: configure a protected environment file and backup destination, verify PostgreSQL role permissions, and test restore procedures before production use.
