<?php

declare(strict_types=1);

namespace App\Repositories\Contracts;

use App\Models\Ticket;
use Carbon\CarbonImmutable;
use Illuminate\Support\LazyCollection;

interface SlaEscalationRepositoryInterface
{
    /**
     * Open or in-progress tickets that have at least one unescalated breached
     * SLA metric. Relations are eager loaded to avoid N+1 queries.
     *
     * @return LazyCollection<int, Ticket>
     */
    public function escalationCandidates(CarbonImmutable $now, int $chunkSize = 200): LazyCollection;

    public function lockTicket(int $ticketId, int $companyId): ?Ticket;

    /**
     * Insert the escalation only when the (ticket_id, metric) pair is new.
     *
     * @param  array<string, mixed>  $attributes
     * @return bool True when the row was inserted, false when it already existed.
     */
    public function recordEscalation(array $attributes): bool;

    public function updatePriority(int $ticketId, int $companyId, string $priority): void;
}
