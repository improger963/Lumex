# syntax=docker/dockerfile:1
# LUMEX backend — production PHP-FPM image (Laravel 12).
#
# Pinned to the project stack (PHP 8.5, Laravel 12, Sanctum, Reverb). The tag is
# an ARG so an operator can pin an exact published digest without editing this
# file. Build context is the repository root (so this image can also copy the
# client build output if the single-container variant is desired); for the
# split compose.prod.yaml stack only the server/ tree is used.
#
# Non-root, no dev tooling, opcache enabled, composer --no-dev.
ARG PHP_VERSION=8.5
FROM php:${PHP_VERSION}-fpm-bookworm AS app

# --- System + PHP extensions --------------------------------------------------
#   pdo_mysql  Laravel <-> MySQL 8.4
#   redis      session/cache/queue (phpredis, faster than predis)
#   bcmath     exact integer minor-unit money math
#   gd         non-destructive media previews (config/lumex.php content.media)
#   intl       locale/number formatting (hy/ru)
#   zip        CSV/stream exports
#   opcache    production performance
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

# --- Composer -----------------------------------------------------------------
COPY --from=composer:2 /usr/bin/composer /usr/bin/composer
ENV COMPOSER_ALLOW_SUPERUSER=1

WORKDIR /var/www/html

# Install dependencies first so the vendor layer is cached across source changes.
COPY server/composer.json server/composer.lock ./
RUN composer install --no-dev --no-scripts --no-interaction --prefer-dist --optimize-autoloader

# --- Application source -------------------------------------------------------
COPY server/ ./

# --- Runtime user + permissions ----------------------------------------------
# www-data owns the writable runtime paths (storage, bootstrap/cache). The
# persistent media volume is chown'd at first boot by the entrypoint.
RUN chown -R www-data:www-data storage bootstrap/cache 2>/dev/null || true \
    && mkdir -p storage/app/public storage/app/private storage/app/tmp storage/framework/cache/data storage/framework/sessions storage/framework/views storage/logs \
    && chmod +x deploy/docker/entrypoint.sh 2>/dev/null || true

# Production PHP/FPM tuning (overridable by env at runtime).
ENV APP_ENV=production \
    PHP_OPCACHE_ENABLE=1 \
    PHP_OPCACHE_VALIDATE_TIMESTAMPS=0 \
    PHP_MEMORY_LIMIT=256M \
    PHP_MAX_EXECUTION_TIME=60

COPY deploy/docker/php.ini /usr/local/etc/php/conf.d/99-lumex.ini
# Audit F01/resources: tuned worker pool for the 4 vCPU / 6 GB VPS. Pool files
# are not env-substituted by docker-php-env, so this ships as a static file.
COPY deploy/docker/www-lumex.conf /usr/local/etc/php-fpm.d/www.conf
COPY deploy/docker/entrypoint.sh /usr/local/bin/lumex-entrypoint
ENTRYPOINT ["/usr/local/bin/lumex-entrypoint"]
CMD ["php-fpm"]

EXPOSE 9000
