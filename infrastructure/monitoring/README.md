# Monitoring integration

Netdata should monitor host CPU, memory, disk, network and systemd services. Scrape the API's `/metrics` endpoint from localhost or a private collector network only. Configure retention and collector frequency to fit the host's memory and disk budget.

The current application metrics are deliberately small: API availability and SQLx pool size/idle connections. Request counters, latency histograms and security event metrics remain follow-up implementation work; do not infer traffic analytics from the current endpoint.
