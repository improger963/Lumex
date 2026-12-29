# syntax=docker/dockerfile:1
# LUMEX — Phase 02 app-tier PHP runtime (production VPS, reuse-first topology).
#
# Why this file exists instead of reusing deploy/docker/Dockerfile.php directly:
#   * the existing image runs the FPM pool as www-data (uid 33), but the
#     persistent storage path on the VPS is owned by the unprivileged deployment
#     user, so bind-mounted writes would fail without a root chown at every boot;
#     here the whole runtime uses uid/gid 10001, which the deploy script owns the
#     shared paths with.
#   * the pool config ships as a LUMEX-specific file instead of overwriting the
#     image's stock `www.conf`, so nothing about the base image is silently
#     redefined.
#   * migrations are NEVER run from this image. The stock entrypoint runs
#     `artisan migrate --force` and warms every cache on each boot; in this stack
#     five services share one image and one bootstrap/cache mount, so the deploy
#     always passes LUMEX_SKIP_MIGRATE=1 / LUMEX_SKIP_CACHES=1 and a single one-shot
#     `migrate` run (deploy/prod-vps/release-init.sh) owns schema and cache changes
#     exactly once per release.
#
# Everything else (PHP version, extensions, opcache, composer --no-dev) is
# inherited from the reviewed repository image — no parallel runtime is invented.
ARG PHP_VERSION=8.5
FROM php:${PHP_VERSION}-fpm-bookworm AS app

RUN apt-get update && apt-get install -y --no-install-recommends \
        ca-certificates curl unzip git \
        libpng-dev libjpeg-dev libwebp-dev libfreetype6-dev libzip-dev \
        libonig-dev libicu-dev \
    && docker-php-ext-configure gd --with-freetype --with-jpeg --with-webp \
    && docker-php-ext-install -j"$(nproc)" \
        pdo_mysql bcmath gd intl zip opcache pcntl \
    && pecl install redis \
    && docker-php-ext-enable redis \
    && apt-get clean && rm -rf /var/lib/apt/lists/*

COPY --from=composer:2 /usr/bin/composer /usr/bin/composer
ENV COMPOSER_ALLOW_SUPERUSER=1

# Deployment user: fixed numeric ids so host bind mounts can be chowned without
# depending on host /etc/passwd. `nobody`-class uid, never root.
RUN groupadd --gid 10001 lumex \
    && useradd --uid 10001 --gid 10001 --home-dir /var/www/html --shell /usr/sbin/nologin lumex

WORKDIR /var/www/html

# Dependencies first: this layer is cached across source changes.
# The install MUST fail the build on error: a trailing `|| true` on the whole
# `install && clear-cache` chain would let a broken/partial vendor tree build
# successfully and only surface at runtime. Cache cleanup is therefore scoped so it
# can never swallow an install failure.
COPY server/composer.json server/composer.lock ./
RUN composer install --no-dev --no-scripts --no-interaction --prefer-dist \
        --optimize-autoloader --no-progress \
    && test -f vendor/autoload.php \
    && (composer clear-cache || true)

COPY server/ ./
COPY deploy/docker/php.ini /usr/local/etc/php/conf.d/99-lumex.ini
COPY deploy/prod-vps/www-lumex.conf /usr/local/etc/php-fpm.d/zz-lumex.conf
# Deployment-owned entrypoint (see deploy/prod-vps/entrypoint.sh): it honours
# LUMEX_SKIP_MIGRATE / _CACHES / _CHOWN / _LINK, which the revision shipped in git
# does not. The build context is assembled by deploy/prod-vps/deploy.sh.
COPY deploy/prod-vps/entrypoint.sh /usr/local/bin/lumex-entrypoint

RUN rm -rf /usr/local/etc/php-fpm.d/www.conf \
    && mkdir -p storage/app/public storage/app/private storage/app/tmp \
         storage/framework/cache/data storage/framework/sessions \
         storage/framework/views storage/framework/testing storage/logs \
    && chown -R lumex:lumex /var/www/html \
    && chmod 0755 /usr/local/bin/lumex-entrypoint \
    && bash -n /usr/local/bin/lumex-entrypoint

ENV APP_ENV=production \
    PHP_OPCACHE_ENABLE=1 \
    PHP_OPCACHE_VALIDATE_TIMESTAMPS=0 \
    PHP_MEMORY_LIMIT=256M \
    PHP_MAX_EXECUTION_TIME=60 \
    LUMEX_SKIP_MIGRATE=1 \
    LUMEX_SKIP_CACHES=1 \
    HOME=/var/www/html

USER 10001:10001
ENTRYPOINT ["/usr/local/bin/lumex-entrypoint"]
CMD ["php-fpm"]

EXPOSE 9000
