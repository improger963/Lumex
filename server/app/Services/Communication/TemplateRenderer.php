<?php

namespace App\Services\Communication;

use App\Enums\NotificationChannel;
use App\Enums\OrderStatus;
use App\Models\NotificationTemplate;
use Illuminate\Support\Facades\Lang;

/**
 * Renders notification copy (V9 §3).
 *
 * A port of renderNotificationTemplate()/renderNotificationTemplateText() in
 * client/src/lib/notifications.ts, and the ONLY place substitute values are
 * resolved. Two properties are load-bearing:
 *
 *  - Substitution is `{{token}}` against the fixed map below, then the raw
 *    caller-supplied vars, and anything neither offers becomes the empty string.
 *    A customer must never receive the literal `{{orderId}}`, and must never
 *    receive a value that was not explicitly offered to the template. The raw
 *    passthrough exists for the staff-facing Telegram channel, whose tokens
 *    (orderNumber, adminUrl, …) are owned by its own enum, not this map.
 *  - Locale falls back to the requested locale, then Armenian, then any non-empty
 *    value — the client's `body[locale] || body.hy` rule, so a half-translated
 *    template sends real copy instead of a blank subject line.
 *
 * Output is plain text: email bodies are sent with `Mail::text()` and SMS is
 * inherently plain, so nothing here produces markup.
 */
final class TemplateRenderer
{
    /**
     * @param  array<string, mixed>  $vars
     * @return array{subject: string|null, body: string}
     */
    public function render(
        NotificationTemplate $template,
        NotificationChannel $channel,
        string $locale,
        array $vars,
    ): array {
        if ($channel === NotificationChannel::Sms) {
            return [
                'subject' => null,
                'body' => $this->renderText($this->pick($template->sms_body, $locale), $locale, $vars),
            ];
        }

        return [
            'subject' => $this->renderText($this->pick($template->email_subject, $locale), $locale, $vars),
            'body' => $this->renderText($this->pick($template->email_body, $locale), $locale, $vars),
        ];
    }

    /**
     * @param  array<string, mixed>  $vars
     */
    public function renderText(string $text, string $locale, array $vars): string
    {
        $map = $this->variables($locale, $vars);

        return (string) preg_replace_callback(
            '/\{\{(\w+)\}\}/u',
            static fn (array $m): string => (string) ($map[$m[1]] ?? $vars[$m[1]] ?? ''),
            $text,
        );
    }

    /**
     * The substitution map, computed exactly as the client computes it.
     *
     * `status` prefers an explicit label, then a translated order-status token, so a
     * caller that already knows the customer's language can pass a string and one
     * that only knows the enum still gets the right word. `total` accepts a
     * pre-formatted string or MINOR units (every amount column on this server is
     * `*_minor`), never a float.
     *
     * @return array<string, string>
     */
    public function variables(string $locale, array $vars): array
    {
        $status = isset($vars['status']) && $vars['status'] !== ''
            ? (string) $vars['status']
            : $this->statusLabel($vars['orderStatus'] ?? null, $locale);

        return [
            'customerName' => (string) ($vars['customerName'] ?? ''),
            'orderId' => (string) ($vars['orderId'] ?? ''),
            'total' => $this->amount($vars['total'] ?? null),
            'status' => $status,
            'trackingUrl' => (string) ($vars['trackingUrl'] ?? ''),
            'productName' => (string) ($vars['productName'] ?? ''),
            'sku' => (string) ($vars['sku'] ?? ''),
            'productUrl' => (string) ($vars['productUrl'] ?? ''),
            'promisedRange' => (string) ($vars['promisedRange'] ?? ''),
            'reason' => (string) ($vars['reason'] ?? ''),
        ];
    }

    /**
     * Localized column reader: requested locale, then Armenian (the store's primary
     * language), then any non-empty value. Never returns null, so a partially
     * translated template cannot send an empty body.
     *
     * @param  array<string, string|null>|null  $map
     */
    private function pick(?array $map, string $locale): string
    {
        $map = (array) $map;
        foreach ([$locale, 'hy'] as $candidate) {
            $value = trim((string) ($map[$candidate] ?? ''));
            if ($value !== '') {
                return $value;
            }
        }

        foreach ($map as $value) {
            $value = trim((string) $value);
            if ($value !== '') {
                return $value;
            }
        }

        return '';
    }

    private function statusLabel(mixed $status, string $locale): string
    {
        if ($status === null || $status === '') {
            return '';
        }

        $value = $status instanceof OrderStatus ? $status->value : (string) $status;
        $label = Lang::get("orders.order_statuses.{$value}", [], $locale);

        // Lang::get() echoes the key back when nothing is translated; a customer
        // should not read "orders.order_statuses.foo" in an email.
        return $label === "orders.order_statuses.{$value}" ? $value : (string) $label;
    }

    private function amount(mixed $total): string
    {
        if ($total === null || $total === '') {
            return '';
        }

        if (is_string($total) && ! preg_match('/^-?\d+$/', $total)) {
            return $total;
        }

        return $this->formatAmd((int) $total);
    }

    /**
     * formatAmd() parity: round half-up, group with non-breaking spaces, append the
     * dram sign. Input is MINOR units (luma), so 1_250_000 renders as "12 500 ֏" —
     * the same string the storefront shows for that order.
     */
    public function formatAmd(int $minorUnits): string
    {
        $major = (int) floor((abs($minorUnits) + 50) / 100) * ($minorUnits < 0 ? -1 : 1);
        $grouped = str_replace(',', "\u{00A0}", number_format((float) abs($major), 0, '.', ','));

        return ($major < 0 ? '-' : '').$grouped."\u{00A0}\u{058F}";
    }
}
