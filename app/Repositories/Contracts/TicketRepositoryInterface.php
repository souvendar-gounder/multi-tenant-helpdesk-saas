<?php

declare(strict_types=1);

namespace App\Repositories\Contracts;

use App\Models\SlaPolicy;
use App\Models\Ticket;
use App\Models\TicketMessage;
use App\Models\User;
use Illuminate\Contracts\Pagination\LengthAwarePaginator;

interface TicketRepositoryInterface
{
    /**
     * @param  array<string, mixed>  $filters
     */
    public function paginateForUser(User $user, array $filters, int $perPage = 15): LengthAwarePaginator;

    public function findForUser(int $ticketId, User $user): Ticket;

    /**
     * @param  array<string, mixed>  $attributes
     */
    public function create(array $attributes): Ticket;

    /**
     * @param  array<string, mixed>  $attributes
     */
    public function update(Ticket $ticket, array $attributes): Ticket;

    /**
     * @param  array<string, mixed>  $attributes
     */
    public function addMessage(Ticket $ticket, array $attributes): TicketMessage;

    public function nextTicketNumber(): string;

    public function findDepartmentCompanyId(int $departmentId): ?int;

    public function findSlaPolicy(int $companyId, string $priority): ?SlaPolicy;

    public function userBelongsToCompany(int $userId, int $companyId): bool;

    /**
     * @return array{total_tickets: int, open_tickets: int, sla_breached: int, tickets_by_priority: array<string, int>}
     */
    public function statsForUser(User $user): array;
}
