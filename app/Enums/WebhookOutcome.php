<?php

declare(strict_types=1);

namespace App\Enums;

enum WebhookOutcome: string
{
    case Processed = 'processed';
    case Duplicate = 'duplicate';
    case Ignored = 'ignored';
    case InvalidSignature = 'invalid_signature';
    case InvalidPayload = 'invalid_payload';
    case TenantMismatch = 'tenant_mismatch';
    case Failure = 'failure';

    public function httpStatus(): int
    {
        return match ($this) {
            self::Processed, self::Duplicate, self::Ignored => 200,
            self::InvalidSignature, self::InvalidPayload => 400,
            self::TenantMismatch => 403,
            self::Failure => 500,
        };
    }

    public function isSuccessful(): bool
    {
        return $this->httpStatus() < 400;
    }
}
