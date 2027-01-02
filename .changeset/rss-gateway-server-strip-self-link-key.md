---
'@greypan/rss-gateway-server': patch
---

Strip the injected `key` query parameter from RSSHub self-link URLs in `feedproxy` responses before running the fail-closed secret-echo scan, preventing RSSHub `<atom:link rel="self">` responses from being rejected with HTTP 502 while keeping unexpected secret leaks blocked. Also preserve Certbot ACME HTTP-01 challenge path in the sample Nginx config and document `container_name` and log rotation in README.
