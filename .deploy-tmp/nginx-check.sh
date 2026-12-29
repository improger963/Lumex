#!/usr/bin/env bash
# Offline nginx syntax validation for the Phase 02 fragments (runs as `lumex`,
# no sudo, no reload). It builds a throwaway prefix in /tmp whose http context
# mirrors the pieces bootstrap.sh will install:
#   * conf.d maps + rate-limit zones  (http context)
#   * the edge snippet inside a server block (server context)
#   * the internal gateway file (http context, as shipped in the web image)
# All temp/pid/log paths are redirected under the throwaway prefix so a
# non-root user can validate without touching the real /etc/nginx or its keys.
set -uo pipefail

T=/tmp/lumex-nginx-check
A=/opt/lumex/app
rm -rf "$T"
mkdir -p "$T/conf.d" "$T/body" "$T/proxy" "$T/fastcgi" "$T/uwsgi" "$T/scgi" "$T/logs"
# `include fastcgi_params;` inside gateway.conf is prefix-relative, exactly as it
# resolves inside the nginx image. Mirror the system file into the throwaway prefix
# so the check tests the fragment, not the missing temp prefix.
ln -sf /etc/nginx/fastcgi_params "$T/fastcgi_params" 2>/dev/null || true

cat > "$T/nginx.conf" <<EOF
pid         $T/nginx.pid;
error_log   $T/logs/error.log warn;
events { worker_connections 16; }
http {
    include       $A/host-lumex-maps.conf;
    include       $A/host-lumex-ratelimit.conf;

    client_body_temp_path   $T/body;
    proxy_temp_path         $T/proxy;
    fastcgi_temp_path       $T/fastcgi;
    uwsgi_temp_path         $T/uwsgi;
    scgi_temp_path          $T/scgi;
    access_log              $T/logs/access.log;

    # Mirrors how bootstrap.sh installs the edge: inside a real server block.
    server {
        listen 8089;
        server_name check.invalid;
        root /var/www/lumex;
        location / { try_files \$uri \$uri/ =404; }
        include $A/host-lumex-edge.conf;
    }
}
EOF

echo "================ host edge fragment ================"
nginx -t -p "$T" -c "$T/nginx.conf" 2>&1 | sed -n '1,12p'
EDGE=${PIPESTATUS[0]}

# The gateway file is a whole http-context fragment (map + server), exactly how
# the web image ships it in /etc/nginx/conf.d/.
# `nginx -t` also test-binds every `listen`, so the throwaway copy moves off port
# 80 — inside the container the check runs as root and 80 is correct.
sed -e 's/listen 80;/listen 8089;/' -e 's/listen \[::\]:80;/listen [::]:8089;/' \
    "$A/gateway.conf" > "$T/gateway-check.conf"
cat > "$T/gateway-main.conf" <<EOF
pid         $T/nginx.pid;
error_log   $T/logs/gw-error.log warn;
events { worker_connections 16; }
http {
    include       /etc/nginx/mime.types;
    client_body_temp_path   $T/body;
    proxy_temp_path         $T/proxy;
    fastcgi_temp_path       $T/fastcgi;
    uwsgi_temp_path         $T/uwsgi;
    scgi_temp_path          $T/scgi;
    include $T/gateway-check.conf;
}
EOF

echo "================ internal gateway ================"
nginx -t -p "$T" -c "$T/gateway-main.conf" 2>&1 | sed -n '1,12p'
GW=${PIPESTATUS[0]}

echo "=================================================="
echo "edge=$EDGE gateway=$GW  (0 = syntax accepted)"
rm -rf "$T"
[ "$EDGE" = "0" ] && [ "$GW" = "0" ]
