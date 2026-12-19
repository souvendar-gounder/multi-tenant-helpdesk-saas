<?php

declare(strict_types=1);

namespace App\Services;

use App\Jobs\TriageTicketJob;
use App\Models\Ticket;
use App\Models\TicketMessage;
use App\Models\User;
use App\Repositories\Contracts\TicketRepositoryInterface;
use Carbon\CarbonImmutable;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Contracts\Pagination\LengthAwarePaginator;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

final class TicketService
{
    /**
     * Relationships returned with a single ticket.
     *
     * @var array<int, string>
     */
    private const RELATIONS = [
        'department:id,name',
        'customer:id,name,email,avatar',
        'assignedAgent:id,name,email,avatar',
    ];

    public function __construct(private readonly TicketRepositoryInterface $tickets) {}

    /**
     * @param  array<string, mixed>  $filters
     */
    public function list(User $user, array $filters): LengthAwarePaginator
    {
        return $this->tickets->paginateForUser($user, $filters, (int) ($filters['per_page'] ?? 15));
    }

    public function show(User $user, int $ticketId): Ticket
    {
        $ticket = $this->tickets->findForUser($ticketId, $user);

        $isCustomer = $user->hasRole('Customer');

        $ticket->load([
            'messages' => function (HasMany $query) use ($isCustomer): void {
                $query
                    ->when(
                        $isCustomer,
                        fn (Builder $builder) => $builder->where('ticket_messages.is_internal_note', false),
                    )
                    ->with('user:id,name,email,avatar')
                    ->orderBy('ticket_messages.created_at');
            },
        ]);

        return $ticket;
    }

    /**
     * @param  array<string, mixed>  $data
     */
    public function create(User $user, array $data): Ticket
    {
        $priority = (string) ($data['priority'] ?? 'medium');
        $companyId = $this->resolveCompanyId($user, (int) $data['department_id']);
        $customerId = $this->resolveCustomerId($user, $data['customer_id'] ?? null, $companyId);

        $policy = $this->tickets->findSlaPolicy($companyId, $priority);

        if ($policy === null) {
            throw ValidationException::withMessages([
                'priority' => ['No SLA policy is configured for the selected priority.'],
            ]);
        }

        $now = CarbonImmutable::now();

        $attributes = [
            'company_id' => $companyId,
            'department_id' => (int) $data['department_id'],
            'customer_id' => $customerId,
            'ticket_number' => $this->tickets->nextTicketNumber(),
            'subject' => $data['subject'],
            'status' => 'open',
            'priority' => $priority,
            'first_response_due_at' => $now->addMinutes($policy->first_response_minutes),
            'resolution_due_at' => $now->addMinutes($policy->resolution_minutes),
        ];

        return DB::transaction(function () use ($attributes, $user, $data): Ticket {
            $ticket = $this->tickets->create($attributes);

            $this->tickets->addMessage($ticket, [
                'company_id' => $ticket->company_id,
                'user_id' => $user->id,
                'body' => $data['description'],
                'is_internal_note' => false,
                'attachments' => null,
            ]);

            TriageTicketJob::dispatch($ticket->id, (int) $ticket->company_id)
                ->onConnection((string) config('services.gemini.queue_connection', 'redis'))
                ->onQueue((string) config('services.gemini.queue', 'triage'))
                ->afterCommit();

            return $ticket->load(self::RELATIONS);
        });
    }

    /**
     * @param  array<string, mixed>  $data
     */
    public function update(User $user, int $ticketId, array $data): Ticket
    {
        if (! $this->isStaff($user)) {
            throw new AuthorizationException('Only support staff can update tickets.');
        }

        $ticket = $this->tickets->findForUser($ticketId, $user);
        $attributes = [];

        if (array_key_exists('priority', $data) && $data['priority'] !== null) {
            $attributes['priority'] = $data['priority'];
            $this->applySlaDeadlines($ticket, (string) $data['priority'], $attributes);
        }

        if (array_key_exists('status', $data) && $data['status'] !== null) {
            $attributes['status'] = $data['status'];

            $attributes['resolved_at'] = in_array($data['status'], ['resolved', 'closed'], true)
                ? ($ticket->resolved_at ?? now())
                : null;
        }

        if (array_key_exists('assigned_agent_id', $data)) {
            $agentId = $data['assigned_agent_id'] === null ? null : (int) $data['assigned_agent_id'];

            if ($agentId !== null && ! $this->tickets->userBelongsToCompany($agentId, $ticket->company_id)) {
                throw ValidationException::withMessages([
                    'assigned_agent_id' => ['The selected agent does not belong to this company.'],
                ]);
            }

            $attributes['assigned_agent_id'] = $agentId;
        }

        $this->tickets->update($ticket, $attributes);

        return $ticket->load(self::RELATIONS);
    }

    /**
     * @param  array<string, mixed>  $data
     */
    public function addMessage(User $user, int $ticketId, array $data): TicketMessage
    {
        $ticket = $this->tickets->findForUser($ticketId, $user);
        $isInternalNote = (bool) ($data['is_internal_note'] ?? false);

        if ($isInternalNote && $user->hasRole('Customer')) {
            throw new AuthorizationException('Customers cannot create internal notes.');
        }

        $message = $this->tickets->addMessage($ticket, [
            'company_id' => $ticket->company_id,
            'user_id' => $user->id,
            'body' => $data['body'],
            'is_internal_note' => $isInternalNote,
            'attachments' => $data['attachments'] ?? null,
        ]);

        return $message->load('user:id,name,email,avatar');
    }

    /**
     * Recalculate SLA due dates from the ticket creation time when priority changes.
     *
     * @param  array<string, mixed>  $attributes
     */
    private function applySlaDeadlines(Ticket $ticket, string $priority, array &$attributes): void
    {
        $policy = $this->tickets->findSlaPolicy($ticket->company_id, $priority);

        if ($policy === null) {
            return;
        }

        $base = $ticket->created_at !== null
            ? CarbonImmutable::instance($ticket->created_at)
            : CarbonImmutable::now();

        $attributes['first_response_due_at'] = $base->addMinutes($policy->first_response_minutes);
        $attributes['resolution_due_at'] = $base->addMinutes($policy->resolution_minutes);
    }

    private function resolveCompanyId(User $user, int $departmentId): int
    {
        $departmentCompanyId = $this->tickets->findDepartmentCompanyId($departmentId);

        if ($departmentCompanyId === null) {
            throw ValidationException::withMessages([
                'department_id' => ['The selected department does not exist.'],
            ]);
        }

        if ($user->company_id !== null && $user->company_id !== $departmentCompanyId) {
            throw ValidationException::withMessages([
                'department_id' => ['The selected department does not belong to your company.'],
            ]);
        }

        return $user->company_id ?? $departmentCompanyId;
    }

    private function resolveCustomerId(User $user, mixed $customerId, int $companyId): int
    {
        if ($user->hasRole('Customer')) {
            return $user->id;
        }

        $resolvedId = $customerId === null ? $user->id : (int) $customerId;

        if (! $this->tickets->userBelongsToCompany($resolvedId, $companyId)) {
            throw ValidationException::withMessages([
                'customer_id' => ['The selected customer is not part of this company.'],
            ]);
        }

        return $resolvedId;
    }

    private function isStaff(User $user): bool
    {
        return $user->hasAnyRole(['SuperAdmin', 'CompanyAdmin', 'SupportAgent']);
    }
}
