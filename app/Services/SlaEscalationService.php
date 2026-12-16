<?php

declare(strict_types=1);

namespace App\Services;

use App\Enums\SlaBreachMetric;
use App\Models\Ticket;
use App\Repositories\Contracts\SlaEscalationRepositoryInterface;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Throwable;

final class SlaEscalationService
{
    /**
     * One escalation step per breached metric, capped at critical.
     *
     * @var array<string, string>
     */
    private const NEXT_PRIORITY = [
        'low' => 'medium',
        'medium' => 'high',
        'high' => 'critical',
        'critical' => 'critical',
    ];

    public function __construct(
        private readonly SlaEscalationRepositoryInterface $escalations,
    ) {}

    /**
     * @return array{examined: int, escalated: int, skipped: int, failed: int}
     */
    public function run(CarbonImmutable $now): array
    {
        $summary = [
            'examined' => 0,
            'escalated' => 0,
            'skipped' => 0,
            'failed' => 0,
        ];

        foreach ($this->escalations->escalationCandidates($now) as $candidate) {
            $summary['examined']++;

            try {
                $outcome = DB::transaction(
                    fn (): string => $this->escalateTicket($candidate, $now),
                );

                $summary[$outcome]++;
            } catch (Throwable $exception) {
                $summary['failed']++;

                Log::error('SLA escalation failed for ticket.', [
                    'ticket_id' => $candidate->id,
                    'company_id' => $candidate->company_id,
                    'error' => $exception->getMessage(),
                ]);
            }
        }

        return $summary;
    }

    private function escalateTicket(Ticket $candidate, CarbonImmutable $now): string
    {
        $companyId = (int) $candidate->company_id;

        $ticket = $this->escalations->lockTicket((int) $candidate->id, $companyId);

        if ($ticket === null || ! in_array($ticket->status, ['open', 'in_progress'], true)) {
            return 'skipped';
        }

        $alreadyEscalated = $ticket->escalations
            ->map(static fn ($escalation): string => $escalation->metric instanceof SlaBreachMetric
                ? $escalation->metric->value
                : (string) $escalation->metric)
            ->all();

        $escalated = false;

        foreach (SlaBreachMetric::cases() as $metric) {
            if (in_array($metric->value, $alreadyEscalated, true)) {
                continue;
            }

            $dueAt = $this->dueAtFor($ticket, $metric);

            if ($dueAt === null || ! $dueAt->lt($now)) {
                continue;
            }

            $oldPriority = (string) $ticket->priority;
            $newPriority = self::NEXT_PRIORITY[$oldPriority] ?? $oldPriority;

            $inserted = $this->escalations->recordEscalation([
                'company_id' => $companyId,
                'ticket_id' => (int) $ticket->id,
                'metric' => $metric->value,
                'old_priority' => $oldPriority,
                'new_priority' => $newPriority,
                'due_at' => $dueAt,
                'breached_minutes' => (int) floor(($now->getTimestamp() - $dueAt->getTimestamp()) / 60),
                'triggered_by' => 'scheduler',
                'created_at' => $now,
                'updated_at' => $now,
            ]);

            if (! $inserted) {
                continue;
            }

            if ($newPriority !== $oldPriority) {
                $this->escalations->updatePriority((int) $ticket->id, $companyId, $newPriority);
                $ticket->priority = $newPriority;
            }

            $escalated = true;

            Log::info('SLA ticket escalated.', [
                'ticket_id' => $ticket->id,
                'company_id' => $companyId,
                'metric' => $metric->value,
                'old_priority' => $oldPriority,
                'new_priority' => $newPriority,
            ]);
        }

        return $escalated ? 'escalated' : 'skipped';
    }

    private function dueAtFor(Ticket $ticket, SlaBreachMetric $metric): ?CarbonImmutable
    {
        $dueAt = match ($metric) {
            SlaBreachMetric::FirstResponse => $ticket->first_response_due_at,
            SlaBreachMetric::Resolution => $ticket->resolution_due_at,
        };

        return $dueAt === null ? null : CarbonImmutable::instance($dueAt);
    }
}
