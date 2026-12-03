<?php

declare(strict_types=1);

namespace App\Http\Resources;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * @property array{total_tickets: int, open_tickets: int, sla_breached: int, tickets_by_priority: array<string, int>} $resource
 */
class DashboardStatsResource extends JsonResource
{
    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        return [
            'total_tickets' => $this->resource['total_tickets'],
            'open_tickets' => $this->resource['open_tickets'],
            'sla_breached' => $this->resource['sla_breached'],
            'tickets_by_priority' => $this->resource['tickets_by_priority'],
        ];
    }
}
