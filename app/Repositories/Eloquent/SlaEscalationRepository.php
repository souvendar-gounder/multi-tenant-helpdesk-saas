<?php

declare(strict_types=1);

namespace App\Repositories\Eloquent;

use App\Enums\SlaBreachMetric;
use App\Models\Ticket;
use App\Models\TicketEscalation;
use App\Repositories\Contracts\SlaEscalationRepositoryInterface;
use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\LazyCollection;

final class SlaEscalationRepository implements SlaEscalationRepositoryInterface
{
    /**
     * Relationships eager loaded for every escalation candidate.
     *
     * @var array<int, string>
     */
    private const RELATIONS = [
        'company:id,name',
        'department:id,name',
        'assignedAgent:id,name,email',
    ];

    public function escalationCandidates(CarbonImmutable $now, int $chunkSize = 200): LazyCollection
    {
        return Ticket::query()
            ->withoutGlobalScopes()
            ->select([
                'tickets.id',
                'tickets.company_id',
                'tickets.department_id',
                'tickets.assigned_agent_id',
                'tickets.ticket_number',
                'tickets.status',
                'tickets.priority',
                'tickets.first_response_due_at',
                'tickets.resolution_due_at',
            ])
            ->whereIn('tickets.status', ['open', 'in_progress'])
            ->where(function (Builder $query) use ($now): void {
                $query->where(function (Builder $query) use ($now): void {
                    $query->whereNotNull('tickets.first_response_due_at')
                        ->where('tickets.first_response_due_at', '<', $now)
                        ->whereDoesntHave('escalations', function (Builder $escalations): void {
                            $escalations
                                ->whereColumn('ticket_escalations.company_id', 'tickets.company_id')
                                ->where('ticket_escalations.metric', SlaBreachMetric::FirstResponse->value);
                        });
                })->orWhere(function (Builder $query) use ($now): void {
                    $query->whereNotNull('tickets.resolution_due_at')
                        ->where('tickets.resolution_due_at', '<', $now)
                        ->whereDoesntHave('escalations', function (Builder $escalations): void {
                            $escalations
                                ->whereColumn('ticket_escalations.company_id', 'tickets.company_id')
                                ->where('ticket_escalations.metric', SlaBreachMetric::Resolution->value);
                        });
                });
            })
            ->with(self::RELATIONS)
            ->with(['escalations' => function (HasMany $query): void {
                $query->select(['id', 'company_id', 'ticket_id', 'metric']);
            }])
            ->lazyById($chunkSize);
    }

    public function lockTicket(int $ticketId, int $companyId): ?Ticket
    {
        return Ticket::query()
            ->withoutGlobalScopes()
            ->with(['escalations' => function (HasMany $query) use ($companyId): void {
                $query
                    ->where('ticket_escalations.company_id', $companyId)
                    ->select(['id', 'company_id', 'ticket_id', 'metric']);
            }])
            ->whereKey($ticketId)
            ->where('tickets.company_id', $companyId)
            ->lockForUpdate()
            ->first();
    }

    public function recordEscalation(array $attributes): bool
    {
        return DB::table((new TicketEscalation)->getTable())
            ->insertOrIgnore($attributes) > 0;
    }

    public function updatePriority(int $ticketId, int $companyId, string $priority): void
    {
        Ticket::query()
            ->withoutGlobalScopes()
            ->whereKey($ticketId)
            ->where('tickets.company_id', $companyId)
            ->update(['priority' => $priority]);
    }
}
