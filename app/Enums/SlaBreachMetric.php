<?php

declare(strict_types=1);

namespace App\Enums;

enum SlaBreachMetric: string
{
    case FirstResponse = 'first_response';
    case Resolution = 'resolution';

    /**
     * @return array<int, string>
     */
    public static function values(): array
    {
        return array_map(static fn (self $case): string => $case->value, self::cases());
    }
}
