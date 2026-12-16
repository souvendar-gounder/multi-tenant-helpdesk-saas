<?php

declare(strict_types=1);

namespace App\Console\Commands;

use App\Services\SlaEscalationService;
use Carbon\CarbonImmutable;
use Illuminate\Console\Command;

final class EscalateSlaBreaches extends Command
{
    protected $signature = 'sla:escalate-breaches';

    protected $description = 'Escalate open tickets that have breached their first-response or resolution SLA.';

    public function handle(SlaEscalationService $service): int
    {
        $summary = $service->run(CarbonImmutable::now());

        $this->info(sprintf(
            'SLA escalation complete: examined=%d escalated=%d skipped=%d failed=%d',
            $summary['examined'],
            $summary['escalated'],
            $summary['skipped'],
            $summary['failed'],
        ));

        return $summary['failed'] > 0 ? self::FAILURE : self::SUCCESS;
    }
}
