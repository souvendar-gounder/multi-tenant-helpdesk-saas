<?php

declare(strict_types=1);

namespace App\Enums;

enum BillingProvider: string
{
    case Stripe = 'stripe';
    case Razorpay = 'razorpay';

    /**
     * @return array<int, string>
     */
    public static function values(): array
    {
        return array_map(static fn (self $case): string => $case->value, self::cases());
    }
}
