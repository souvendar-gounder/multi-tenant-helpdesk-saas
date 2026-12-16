<?php

declare(strict_types=1);

namespace App\Services\Billing;

final class WebhookSignatureVerifier
{
    public function verifyStripe(string $payload, ?string $signatureHeader): bool
    {
        $secret = (string) config('services.stripe.webhook_secret');

        if ($secret === '' || $signatureHeader === null || $signatureHeader === '') {
            return false;
        }

        $timestamp = null;
        $signatures = [];

        foreach (explode(',', $signatureHeader) as $part) {
            $pair = explode('=', $part, 2);

            if (count($pair) !== 2) {
                continue;
            }

            [$key, $value] = $pair;

            if ($key === 't') {
                $timestamp = $value;
            } elseif ($key === 'v1' && $value !== '') {
                $signatures[] = $value;
            }
        }

        if ($timestamp === null || ! ctype_digit($timestamp) || $signatures === []) {
            return false;
        }

        $tolerance = (int) config('services.stripe.webhook_tolerance', 300);

        if (abs(time() - (int) $timestamp) > $tolerance) {
            return false;
        }

        $expected = hash_hmac('sha256', $timestamp.'.'.$payload, $secret);

        foreach ($signatures as $signature) {
            if (hash_equals($expected, $signature)) {
                return true;
            }
        }

        return false;
    }

    public function verifyRazorpay(string $payload, ?string $signatureHeader): bool
    {
        $secret = (string) config('services.razorpay.webhook_secret');

        if ($secret === '' || $signatureHeader === null || $signatureHeader === '') {
            return false;
        }

        return hash_equals(hash_hmac('sha256', $payload, $secret), $signatureHeader);
    }
}
