<?php

declare(strict_types=1);

namespace App\Http\Resources;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

class TicketResource extends JsonResource
{
    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'ticket_number' => $this->ticket_number,
            'subject' => $this->subject,
            'status' => $this->status,
            'priority' => $this->priority,
            'ai_summary' => $this->ai_summary,
            'ai_sentiment' => $this->ai_sentiment,
            'first_response_due_at' => $this->first_response_due_at?->toISOString(),
            'resolution_due_at' => $this->resolution_due_at?->toISOString(),
            'resolved_at' => $this->resolved_at?->toISOString(),
            'is_overdue' => $this->resolution_due_at !== null
                && ! in_array($this->status, ['resolved', 'closed'], true)
                && $this->resolution_due_at->isPast(),
            'department' => $this->whenLoaded('department', fn (): DepartmentResource => new DepartmentResource($this->department)),
            'customer' => $this->whenLoaded('customer', fn (): UserResource => new UserResource($this->customer)),
            'assigned_agent' => $this->whenLoaded(
                'assignedAgent',
                fn () => $this->assignedAgent === null ? null : new UserResource($this->assignedAgent),
            ),
            'messages' => TicketMessageResource::collection($this->whenLoaded('messages')),
            'created_at' => $this->created_at?->toISOString(),
            'updated_at' => $this->updated_at?->toISOString(),
        ];
    }
}
