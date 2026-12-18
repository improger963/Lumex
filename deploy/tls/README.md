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
