# Host firewall and DDoS boundary

Use the hosting provider's security group/firewall as the first boundary. For a public web deployment, allow only TCP 80/443 and a management path restricted to a trusted VPN or administrator CIDR. PostgreSQL, Rust API, Next.js internal listener, Prometheus, Node Exporter, Nginx Exporter and CrowdSec Local API must remain private.

## nftables policy template

The following is a policy example, not an automatically applied configuration. Replace the example management network and SSH port with the real values before loading it. If you use IPv6 for administration, add an explicit trusted IPv6 management prefix as well.

```nft
define management_ipv4 = 198.51.100.0/24
define ssh_port = 22

table inet lightweight_api {
    chain input {
        type filter hook input priority filter; policy drop;

        iifname "lo" accept
        ct state established,related accept
        ct state invalid drop

        ip protocol icmp accept
        meta l4proto ipv6-icmp accept

        ip saddr $management_ipv4 tcp dport $ssh_port ct state new accept
        tcp dport { 80, 443 } ct state new accept
    }
}
```

Do not load the example unchanged: `198.51.100.0/24` is a documentation-only range and will not match your management address.

## Safe rollout

1. Keep an existing provider console or out-of-band recovery path open.
2. Record the current SSH port, active management CIDR(s), current ruleset and provider firewall policy.
3. Save the current ruleset: `sudo nft list ruleset > /root/nftables.before`.
4. Validate the candidate file without applying it: `sudo nft -c -f /root/nftables.candidate`.
5. Schedule a rollback before applying the candidate, for example with a systemd transient timer that restores `/root/nftables.before` after two minutes.
6. Apply the candidate, open a second terminal and verify a fresh SSH connection plus HTTP/HTTPS reachability.
7. Cancel the rollback only after confirming access and service health.

Never flush an existing production ruleset blindly. Coordinate nftables with Docker, CrowdSec firewall bouncers and the hosting provider firewall; multiple managers can overwrite one another's chains.

## DDoS limits

Host firewall rules and Nginx rate limits can reduce connection abuse and application-layer noise. They cannot absorb a volumetric attack that saturates the upstream network. Enable provider/edge DDoS protection and consider CDN/WAF origin allowlisting. Monitor Nginx active/waiting connections, request rate, 4xx/429 security logs and CrowdSec decisions together.
