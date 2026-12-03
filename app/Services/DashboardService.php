<?php

declare(strict_types=1);

namespace App\Services;

use App\Models\User;
use App\Repositories\Contracts\TicketRepositoryInterface;

final class DashboardService
{
    public function __construct(private readonly TicketRepositoryInterface $tickets) {}

    /**
     * @return array{total_tickets: int, open_tickets: int, sla_breached: int, tickets_by_priority: array<string, int>}
     */
    public function stats(User $user): array
    {
        return $this->tickets->statsForUser($user);
    }
}
