<?php

declare(strict_types=1);

namespace App\Repositories\Eloquent;

use App\Models\Department;
use App\Models\SlaPolicy;
use App\Models\Ticket;
use App\Models\TicketMessage;
use App\Models\User;
use App\Repositories\Contracts\TicketRepositoryInterface;
use Illuminate\Contracts\Pagination\LengthAwarePaginator;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\ModelNotFoundException;

final class TicketRepository implements TicketRepositoryInterface
{
    /**
     * Relationships eager loaded for every ticket listing/detail response.
     *
     * @var array<int, string>
     */
    private const RELATIONS = [
        'department:id,name',
        'customer:id,name,email,avatar',
        'assignedAgent:id,name,email,avatar',
    ];

    public function paginateForUser(User $user, array $filters, int $perPage = 15): LengthAwarePaginator
    {
        $query = $this->scopeForUser(Ticket::query()->with(self::RELATIONS), $user);

        if (! empty($filters['status'])) {
            $query->where('tickets.status', $filters['status']);
        }

        if (! empty($filters['priority'])) {
            $query->where('tickets.priority', $filters['priority']);
        }

        if (! empty($filters['department_id'])) {
            $query->where('tickets.department_id', (int) $filters['department_id']);
        }

        if (! empty($filters['search'])) {
            $search = trim((string) $filters['search']);

            $query->where(function (Builder $builder) use ($search): void {
                $builder->where('tickets.subject', 'like', "%{$search}%")
                    ->orWhere('tickets.ticket_number', 'like', "%{$search}%")
                    ->orWhereHas('customer', function (Builder $customerQuery) use ($search): void {
                        $customerQuery->where('name', 'like', "%{$search}%")
                            ->orWhere('email', 'like', "%{$search}%");
                    });
            });
        }

        return $query
            ->orderByDesc('tickets.created_at')
            ->paginate($perPage)
            ->withQueryString();
    }

    public function findForUser(int $ticketId, User $user): Ticket
    {
        $ticket = $this->scopeForUser(Ticket::query()->with(self::RELATIONS), $user)
            ->whereKey($ticketId)
            ->first();

        if ($ticket === null) {
            throw (new ModelNotFoundException)->setModel(Ticket::class, [$ticketId]);
        }

        return $ticket;
    }

    public function create(array $attributes): Ticket
    {
        return Ticket::query()->create($attributes);
    }

    public function update(Ticket $ticket, array $attributes): Ticket
    {
        $ticket->fill($attributes)->save();

        return $ticket->refresh();
    }

    public function addMessage(Ticket $ticket, array $attributes): TicketMessage
    {
        return $ticket->messages()->create($attributes);
    }

    public function nextTicketNumber(): string
    {
        $highest = Ticket::query()
            ->withoutGlobalScopes()
            ->pluck('ticket_number')
            ->map(function (string $ticketNumber): int {
                $separator = strrpos($ticketNumber, '-');
                $suffix = $separator === false ? $ticketNumber : substr($ticketNumber, $separator + 1);

                return (int) $suffix;
            })
            ->max();

        $next = max(1000, (int) $highest) + 1;

        return sprintf('TCK-%d', $next);
    }

    public function findDepartmentCompanyId(int $departmentId): ?int
    {
        $companyId = Department::query()
            ->withoutGlobalScopes()
            ->whereKey($departmentId)
            ->value('company_id');

        return $companyId === null ? null : (int) $companyId;
    }

    public function findSlaPolicy(int $companyId, string $priority): ?SlaPolicy
    {
        return SlaPolicy::query()
            ->withoutGlobalScopes()
            ->where('company_id', $companyId)
            ->where('priority', $priority)
            ->first();
    }

    public function userBelongsToCompany(int $userId, int $companyId): bool
    {
        return User::query()
            ->withoutGlobalScopes()
            ->whereKey($userId)
            ->where('company_id', $companyId)
            ->exists();
    }

    public function statsForUser(User $user): array
    {
        $base = $this->scopeForUser(Ticket::query(), $user);

        $total = (clone $base)->count();

        $open = (clone $base)
            ->whereIn('tickets.status', ['open', 'in_progress'])
            ->count();

        $breached = (clone $base)
            ->whereNotIn('tickets.status', ['resolved', 'closed'])
            ->whereNotNull('tickets.resolution_due_at')
            ->where('tickets.resolution_due_at', '<', now())
            ->count();

        $grouped = (clone $base)
            ->selectRaw('priority, count(*) as total')
            ->groupBy('priority')
            ->pluck('total', 'priority');

        $ticketsByPriority = [];

        foreach (['low', 'medium', 'high', 'critical'] as $priority) {
            $ticketsByPriority[$priority] = (int) ($grouped[$priority] ?? 0);
        }

        return [
            'total_tickets' => $total,
            'open_tickets' => $open,
            'sla_breached' => $breached,
            'tickets_by_priority' => $ticketsByPriority,
        ];
    }

    /**
     * Apply company and customer visibility rules to a ticket query.
     */
    private function scopeForUser(Builder $query, User $user): Builder
    {
        if ($user->company_id !== null) {
            $query->where('tickets.company_id', $user->company_id);
        }

        if ($user->hasRole('Customer')) {
            $query->where('tickets.customer_id', $user->id);
        }

        return $query;
    }
}
