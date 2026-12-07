# CrowdSec integration

CrowdSec is an optional host-level detection and remediation layer. It complements, but does not replace, provider-level volumetric DDoS protection, Nginx rate limits, application authentication, or firewall policy.

## Install and enroll

1. Install CrowdSec using the official package repository for the target Linux distribution.
2. Install the Nginx collection: `cscli collections install crowdsecurity/nginx`.
3. Install the repository acquisition file at `/etc/crowdsec/acquis.d/lightweight-api.yaml`:

```sh
sudo install -m 0644 infrastructure/security/crowdsec/acquis.yaml /etc/crowdsec/acquis.d/lightweight-api.yaml
```

The acquisition file reads the standard Nginx access and error logs using the supported Nginx parser. The separate `security-events.log` is a compact local audit stream; do not feed it to the standard parser unless you install a matching custom parser.

4. Validate the acquisition configuration and restart CrowdSec.
5. Inspect decisions and parser health before enabling remediation:

```sh
sudo cscli metrics
sudo cscli decisions list
sudo cscli alerts list
```

## Remediation

Install the CrowdSec Nginx bouncer or firewall bouncer only after confirming the host's firewall and SSH access path. Keep the bouncer's API key in its local protected configuration, never in this repository.

Start in detection-only mode, review false positives, then enable blocking with a short initial ban duration. Maintain an allowlist for trusted management/VPN addresses and document an out-of-band recovery path.

## Operational boundary

- CrowdSec decisions are not a complete DDoS defense against large upstream floods.
- Use the hosting provider's network/edge protection for volumetric attacks.
- Do not publish CrowdSec's local API port.
- Monitor bouncer health and decision expiration.
- Test emergency unban and service restart procedures before production use.

The separate `security-events.log` records only HTTP 401/403/404/429/444 responses without query strings. Ensure log rotation is configured and keep these logs private because they contain client IP addresses.
