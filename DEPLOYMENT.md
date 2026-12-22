# Deploying Keylay

Keylay is a single Node.js WebSocket relay (`server.js`) plus a single static HTML app (`index.html`). There is no build step. This guide covers self-hosting the relay on your own server with TLS and a reverse proxy in front of it.

If you only want to *use* Keylay, you don't need to deploy anything — open `index.html` in your browser (downloaded from this repo or from `app.keylay.org`) and the app will connect to the public relay.

---

## Prerequisites

- A Linux server (Ubuntu/Debian assumed below; adapt package commands for other distros)
- A domain name pointing at the server's IP (for TLS)
- Node.js 18 or later
- `git` and `npm`

```bash
sudo apt update
sudo apt install -y git nodejs npm
node --version   # confirm >= 18
```

---

## Install the relay

```bash
sudo mkdir -p /var/keylay
sudo chown $USER /var/keylay
cd /var/keylay
git clone https://github.com/keylaybtc/keylay.git .
npm install --omit=dev
```

Confirm it starts:

```bash
node server.js
# Should print a line ending: listening on 127.0.0.1:15395
```

`Ctrl+C` to stop. You'll run it as a service in a moment.

---

## Run as a systemd service

Create `/etc/systemd/system/keylay.service`:

```ini
[Unit]
Description=Keylay WebSocket Relay
After=network.target

[Service]
Type=simple
WorkingDirectory=/var/keylay
ExecStart=/usr/bin/node /var/keylay/server.js
Restart=on-failure
RestartSec=5
User=keylay
StandardOutput=append:/var/log/keylay/server.log
StandardError=append:/var/log/keylay/server.log

[Install]
WantedBy=multi-user.target
```

Replace `keylay` with whatever local user account you want the relay to run as. Then:

```bash
sudo mkdir -p /var/log/keylay
sudo chown keylay /var/log/keylay
sudo systemctl daemon-reload
sudo systemctl enable --now keylay
sudo systemctl status keylay
```

`server.js` writes ISO-8601 timestamped log lines to stdout. The `StandardOutput=append:` line above sends them to `/var/log/keylay/server.log` directly — no shell redirect needed.

---

## Reverse proxy with TLS

The relay listens on `127.0.0.1:15395`, so only programs on the same machine can reach it. Browsers loaded over HTTPS require `wss://`, so you need a reverse proxy that terminates TLS (handles the HTTPS encryption) and proxies WebSocket upgrades to the relay. Point the proxy at `127.0.0.1:15395` rather than `localhost:15395`: on some systems `localhost` is tried as the IPv6 address `::1` first, where the relay is not listening.

**Upgrading from before 0.10.0.** The default port was 8080 until 0.10.0. If your proxy forwards to `127.0.0.1:8080`, either start the relay with `PORT=8080` (for pm2: `sudo -u keylay -H env PORT=8080 pm2 restart keylay --update-env`, adding any variables it already uses such as `TRUST_PROXY=1`, then `sudo -u keylay -H pm2 save`), or change the proxy to 15395. Do one of the two before you restart the relay on the new code.

**Listen address (`HOST`).** Leave the default unless clients must connect to the relay's port directly, for example a relay on a home network with no proxy. Then set `HOST=0.0.0.0` (all IPv4 addresses) or `HOST=::` (all addresses). Versions before 0.9.2 listened on all addresses by default; if you relied on that, set `HOST` when you upgrade.

**Client addresses (`TRUST_PROXY`).** Behind a proxy, every connection reaches the relay from the proxy's own address, so the per-IP connection cap counts all clients as one: with the default cap of 10, the whole relay admits only 10 connections. To fix that, make the proxy overwrite the `X-Real-IP` header with the client's address on every request (the lines are in each example below), and start the relay with `TRUST_PROXY=1`. Turn it on only when both are true: the proxy overwrites the header (not just adds to it), and the relay's port is not reachable from outside (the default `HOST` ensures that). Otherwise a client can connect directly, send its own header, and evade the cap.

Setting it, by process manager:

- **systemd:** add `Environment=TRUST_PROXY=1` under `[Service]`, then `sudo systemctl daemon-reload && sudo systemctl restart keylay`.
- **pm2:** `sudo -u keylay -H env TRUST_PROXY=1 pm2 restart keylay --update-env`, then `sudo -u keylay -H pm2 save` so it survives a reboot.

Check that the running relay has it: `sudo cat /proc/$(pgrep -u keylay -f server.js | head -1)/environ | tr '\0' '\n' | grep TRUST`. The relay also logs a NOTE at startup if it is listening on 127.0.0.1 with `TRUST_PROXY` off.

### Caddy (recommended — TLS is automatic)

`/etc/caddy/Caddyfile`:

```
app.keylay.org {
    root * /var/keylay
    file_server

    handle /ws {
        reverse_proxy 127.0.0.1:15395 {
            header_up X-Real-IP {remote_host}
        }
    }
}
```

Caddy serves `index.html` at the domain root and proxies `wss://app.keylay.org/ws` to the relay. It provisions a Let's Encrypt certificate automatically on first start.

```bash
sudo systemctl reload caddy
```

### Nginx

`/etc/nginx/sites-available/keylay`:

```nginx
server {
    listen 443 ssl http2;
    server_name app.keylay.org;

    ssl_certificate     /etc/letsencrypt/live/app.keylay.org/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/app.keylay.org/privkey.pem;

    root /var/keylay;
    index index.html;

    location / {
        try_files $uri $uri/ =404;
    }

    location /ws {
        proxy_pass http://127.0.0.1:15395;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_read_timeout 3600s;
    }
}
```

Use `certbot --nginx -d app.keylay.org` to provision the certificate, then enable the site:

```bash
sudo ln -s /etc/nginx/sites-available/keylay /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
```

### Apache

Inside the `<VirtualHost *:443>` block for the app's domain (needs `mod_proxy`, `mod_proxy_wstunnel`, `mod_headers` and, for the last three lines, `mod_rewrite`):

```apache
ProxyPass        "/ws" "ws://127.0.0.1:15395/"
ProxyPassReverse "/ws" "ws://127.0.0.1:15395/"
RequestHeader set X-Real-IP "expr=%{REMOTE_ADDR}"

# If the document root is the relay's own checkout, serve only the page's files.
# Otherwise server.js, tests/ and .git/ are downloadable.
RewriteEngine On
RewriteCond %{REQUEST_URI} !^/(index\.html|favicon\.(ico|png)|ws(/.*)?|\.well-known/acme-challenge/.*)?$
RewriteRule ^ - [F]
```

---

## Optional security headers

The HTTP layer can add headers the meta-tag CSP can't:

- `Strict-Transport-Security: max-age=63072000; includeSubDomains; preload`
- `X-Content-Type-Options: nosniff`
- `Referrer-Policy: no-referrer`
- `Permissions-Policy: camera=(self), geolocation=(), microphone=()`
- `frame-ancestors` directive (set via header, not meta tag) — `Content-Security-Policy: frame-ancestors 'none'`

Caddy:

```
app.keylay.org {
    header {
        Strict-Transport-Security "max-age=63072000; includeSubDomains; preload"
        X-Content-Type-Options "nosniff"
        Referrer-Policy "no-referrer"
        Permissions-Policy "camera=(self), geolocation=(), microphone=()"
        Content-Security-Policy "frame-ancestors 'none'"
    }
    # ... rest as above
}
```

Nginx:

```nginx
add_header Strict-Transport-Security "max-age=63072000; includeSubDomains; preload" always;
add_header X-Content-Type-Options "nosniff" always;
add_header Referrer-Policy "no-referrer" always;
add_header Permissions-Policy "camera=(self), geolocation=(), microphone=()" always;
add_header Content-Security-Policy "frame-ancestors 'none'" always;
```

---

## Pointing the app at your relay

`index.html` ships with two URLs in `getServerConfig()`:

- `WS_LOCAL_URL = ws://127.0.0.1:15395` — used when the page is opened from `localhost` or `127.0.0.1` (named by address: Chrome and Edge try `localhost` as IPv6 `::1` first)
- `WS_CLOUD_URL = wss://app.keylay.org/ws` — used otherwise

If you're hosting your own public relay, edit `index.html` to set `WS_CLOUD_URL` to your domain and update the `connect-src` entry in the `Content-Security-Policy` meta tag at the top of the file to allow your origin.

---

## Logs and rotation

The relay logs ISO-timestamped lines for connection lifecycle, message types, and rate-limit decisions. IP addresses are truncated to a /16 prefix (IPv4) or /32 hextet prefix (IPv6) before being written. No channel codes, channel hashes, message contents, or counters are logged.

Log rotation is the operator's responsibility. The simplest options:

**systemd journal (no file at all):** Drop the `StandardOutput=append:...` lines from the service unit. journald captures the output and rotates it automatically. View with `journalctl -u keylay`.

**logrotate (file-based):** Create `/etc/logrotate.d/keylay`:

```
/var/log/keylay/server.log {
    daily
    rotate 7
    compress
    missingok
    notifempty
    copytruncate
}
```

`copytruncate` is important — it lets you keep the `StandardOutput=append:` setup without restarting the relay on rotation.

---

## Updating

```bash
cd /var/keylay
git pull
npm install --omit=dev   # only if package.json changed
sudo systemctl restart keylay
sudo systemctl status keylay
```

Watch logs after restart:

```bash
journalctl -u keylay -f
# or, if logging to a file:
tail -f /var/log/keylay/server.log
```

---

## Verifying the deployment

From any machine:

```bash
curl -I https://app.keylay.org/         # 200, valid TLS
```

In a browser, open `https://app.keylay.org/`. The app should load and the connection indicator should report "Cloud" once you enter a channel code. Open the same URL in a second browser/window with the same code; both sides should connect and exchange a test message.

If the WebSocket fails, check:

- `sudo systemctl status keylay` — is the relay running?
- `journalctl -u keylay -n 50` — any errors at startup?
- `ss -ltnp | grep 15395` — is the relay listening? It should show `127.0.0.1:15395` (unless you set `HOST` or `PORT`).
- From another machine, `curl --max-time 5 http://<server>:15395/` should fail to connect. If it connects, the relay is reachable directly and `TRUST_PROXY=1` is unsafe.
- The reverse proxy's access/error log — is it reaching the upstream?

---

## Limits and tunables

Set by environment variable when the relay starts:

- `HOST` — address to listen on (default `127.0.0.1`; see "Reverse proxy with TLS")
- `PORT` — port to listen on (default `15395`; `8080` before 0.10.0). The page looks for a local relay only at `ws://127.0.0.1:15395`; a self-hosted page on another port needs `WS_LOCAL_URL` and `connect-src` edited to match
- `TRUST_PROXY` — `1` to take the client's address from a proxy header (default off)
- `TRUST_PROXY_HEADER` — which header (default `X-Real-IP`)

`server.js` enforces several limits as named constants at the top of the file. Adjust there if needed and restart:

- `MAX_PAYLOAD_BYTES` — WebSocket frame size cap (default 256 KB)
- `RATE_BUCKET_CAPACITY` / `RATE_REFILL_PER_SEC` — per-connection rate limit
- `MAX_CONNECTIONS_PER_IP` / `MAX_GLOBAL_CONNECTIONS` — concurrency caps
- `SESSION_IDLE_MS` / `SESSION_MAX_MS` — session lifetime
- `PING_INTERVAL_MS` / `PONG_TIMEOUT_MS` — liveness keepalives
