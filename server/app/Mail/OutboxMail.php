<?php

namespace App\Mail;

use Illuminate\Mail\Mailable;
use Illuminate\Mail\Mailables\Address;
use Illuminate\Mail\Mailables\Content;
use Illuminate\Mail\Mailables\Envelope;

/**
 * One outbox row handed to the real mailer (V9 §3).
 *
 * The subject and body are NOT composed here: they were rendered at enqueue time by
 * {@see TemplateRenderer} from the template an editor owns, and they are exactly what
 * the admin outbox says the customer was sent. Re-rendering on delivery would let the
 * log and the received email disagree, which defeats the log.
 *
 * The body is delivered as a single text part. Notification copy is plain text in
 * both languages (no markup lives in `notification_templates.email_body`), so wrapping
 * it in an HTML template would add a design layer nobody authored.
 */
final class OutboxMail extends Mailable
{
    public function __construct(
        public readonly string $outboxUuid,
        string $recipient,
        public readonly string $subjectLine,
        public readonly string $body,
        ?string $fromAddress = null,
        ?string $fromName = null,
    ) {
        $this->fromAddress = $fromAddress;
        $this->fromName = $fromName;

        // Set on the mailable rather than through Mail::to() so the row's recipient
        // travels with the message: a queued send cannot retarget itself, and the
        // recipient assertion in the feature test reads the same field.
        $this->to($recipient);
        $this->with(['body' => $this->body]);
    }

    private readonly ?string $fromAddress;

    private readonly ?string $fromName;

    public function envelope(): Envelope
    {
        $subject = mb_substr($this->subjectLine, 0, 255);

        // An empty From falls through to config/mail.php's `from`, and a message the
        // transport refuses is recorded as a failure — the outbox never reports a
        // delivery that did not happen (§3).
        if ($this->fromAddress === null || $this->fromAddress === '') {
            return new Envelope(subject: $subject);
        }

        return new Envelope(
            from: new Address($this->fromAddress, (string) $this->fromName),
            subject: $subject,
        );
    }

    public function content(): Content
    {
        return new Content(text: 'mail/outbox');
    }

    /** @return array<int, mixed> */
    public function attachments(): array
    {
        return [];
    }
}
