# LUMEX TLS material — DO NOT COMMIT REAL CERTS/KEYS.

This directory is mounted read-only into the nginx edge at `/etc/nginx/tls`.
Nginx expects exactly:

    deploy/tls/fullchain.pem   # leaf + intermediate chain (public)
    deploy/tls/privkey.pem     # private key (secret — never committed)

`*.pem` and `*.key` are git-ignored repository-wide, so real material is never
tracked. Supply one of:

1. Let's Encrypt (recommended). Issue with certbot on the host (webroot mode —
   the `/.well-known/acme-challenge/` location in lumex.conf serves it), then copy
   the live cert in, or bind-mount `/etc/letsencrypt/live/<domain>/` here:

       sudo certbot certonly --webroot -w ./deploy/certbot -d your-domain.example
       cp /etc/letsencrypt/live/your-domain.example/fullchain.pem deploy/tls/
       cp /etc/letsencrypt/live/your-domain.example/privkey.pem   deploy/tls/

2. Your CA / hosting cert — drop the two files here with the names above.

3. Throwaway self-signed (testing only, browsers will warn):

       openssl req -x509 -newkey rsa:2043 -nodes -days 30 \
         -keyout deploy/tls/privkey.pem -out deploy/tls/fullchain.pem \
         -subj "/CN=your-domain.example"

Update `server_name` in deploy/nginx/lumex.conf and the domain values in
deploy/.env.prod + deploy/server.prod.env to match the certificate.

## Renewal (Let's Encrypt)

Certbot renews on its own timer; LUMEX only needs the renewed material copied
into this directory and the edge reloaded. Create the hook once:

    sudo tee /etc/letsencrypt/renewal-hooks/deploy/lumex.sh >/dev/null <<'EOF'
    #!/bin/sh
    set -e
    DOMAIN=your-domain.example
    cp /etc/letsencrypt/live/$DOMAIN/fullchain.pem /path/to/Lumex/deploy/tls/fullchain.pem
    cp /etc/letsencrypt/live/$DOMAIN/privkey.pem   /path/to/Lumex/deploy/tls/privkey.pem
    cd /path/to/Lumex && docker compose --env-file deploy/.env.prod -f compose.prod.yaml exec -T nginx nginx -s reload
    EOF
    sudo chmod +x /etc/letsencrypt/renewal-hooks/deploy/lumex.sh

Verify the whole chain with `sudo certbot renew --dry-run` after setting it up.
The deploy script refuses to start without certs in this directory (audit F05),
so an expired/missing cert surfaces as a deploy failure, never as silent 502s.

## Hosting-panel mode (panel already owns 80/443)

If the server runs an existing hosting panel (aaPanel/cPanel/etc.) that already
binds ports 80 and 443, do NOT stop it and do NOT fight it for the ports:

1. Give LUMEX loopback-only ports in `deploy/.env.prod`:

       EDGE_BIND_IP=127.0.0.1
       HTTP_PORT=8080
       HTTPS_PORT=8443

2. In the panel, create a reverse-proxy site for the LUMEX domain pointing at
   `127.0.0.1:8080` (HTTP) and `127.0.0.1:8443` (HTTPS), preserving the
   `Host` header and forwarding `X-Forwarded-Proto`/`X-Forwarded-For`.

3. Certbot keeps working: issue with the panel's own ACME flow, or keep the
   webroot flow by proxying `/.well-known/acme-challenge/` to LUMEX's HTTP port.

4. Trust the extra hop: in `deploy/server.prod.env` extend
   `TRUSTED_PROXIES` to include the panel/proxy address (comma-separated
   CIDRs), otherwise Laravel logs client IPs behind the panel.

The stack never touches the panel's services — only its own loopback ports are
published (audit: no existing server service is removed or disabled).
