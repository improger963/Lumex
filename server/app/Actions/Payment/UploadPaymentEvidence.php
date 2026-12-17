<?php

namespace App\Actions\Payment;

use App\Models\PaymentEvidence;
use App\Models\PaymentIntent;
use App\Models\User;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Log;
use RuntimeException;

/**
 * V7 Upload payment evidence (§09).
 * Stores private bank transfer proofs on a non-public disk.
 *
 * Evidence upload is never payment confirmation (§09); the file path is never
 * exposed via any API response (§09).
 */
class UploadPaymentEvidence
{
    /** @var list<string> */
    protected const ALLOWED_MIMES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];

    public function __construct(
        protected int $maxBytes = 10 * 1024 * 1024
    ) {}

    public function handle(
        PaymentIntent $intent,
        ?User $uploader,
        UploadedFile $file,
        ?string $reference = null,
        array $notes = []
    ): PaymentEvidence {
        if (! $file->isValid()) {
            throw new RuntimeException('invalid_upload');
        }

        if ($file->getSize() > $this->maxBytes) {
            throw new RuntimeException('file_too_large');
        }

        if (! in_array($file->getMimeType(), self::ALLOWED_MIMES, true)) {
            throw new RuntimeException('invalid_file_type');
        }

        $disk = (string) config('lumex.payments.evidence_disk', 'local');

        $path = $file->store('payment-evidence/'.$intent->order_id, $disk);

        if ($path === false) {
            throw new RuntimeException('storage_failed');
        }

        $evidence = PaymentEvidence::create([
            'payment_intent_id' => $intent->id,
            'uploaded_by_id' => $uploader?->id,
            'file_disk' => $disk,
            'file_path' => $path,
            'mime_type' => $file->getMimeType(),
            'notes' => array_filter([
                'bank_reference' => $reference,
                'original_name' => $file->getClientOriginalName(),
                'size' => $file->getSize(),
            ] + $notes),
        ]);

        Log::info('Payment evidence uploaded', [
            'intent_id' => $intent->id,
            'evidence_id' => $evidence->id,
            'uploader_id' => $uploader?->id,
            'reference' => $reference,
        ]);

        return $evidence;
    }
}
