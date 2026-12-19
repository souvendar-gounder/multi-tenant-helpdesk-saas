<?php

declare(strict_types=1);

namespace App\Services;

use App\Enums\TicketSentiment;
use App\Enums\TicketUrgency;

final readonly class AiTriageResult
{
    public function __construct(
        public string $summary,
        public TicketUrgency $urgency,
        public TicketSentiment $sentiment,
        public bool $isFallback = false,
    ) {}
}
