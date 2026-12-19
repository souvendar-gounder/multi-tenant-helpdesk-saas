<?php

declare(strict_types=1);

namespace App\Jobs;

use App\Models\Ticket;
use App\Repositories\Contracts\TicketRepositoryInterface;
use App\Services\AiTriageResult;
use App\Services\AiTriageService;
use Carbon\CarbonImmutable;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\Middleware\RateLimited;
use Illuminate\Queue\SerializesModels;
use Illuminate\Support\Facades\Log;
use Throwable;

final class TriageTicketJob implements ShouldQueue
{
    use Dispatchable, InteractsWithQueue, Queueable, SerializesModels;

    public int $tries = 3;

    /**
     * @var array<int, int>
     */
    public array $backoff = [30, 120, 300];

    /**
     * Kept well below the queue's retry_after window.
     */
    public int $timeout = 30;

    public bool $failOnTimeout = true;

    public function __construct(
        public readonly int $ticketId,
        public readonly int $companyId,
    ) {}

    /**
     * @return array<int, object>
     */
    public function middleware(): array
    {
        return [new RateLimited('gemini')];
    }

    public function handle(AiTriageService $triage, TicketRepositoryInterface $tickets): void
    {
        $ticket = $this->findTicket();

        if ($ticket === null || $ticket->ai_summary !== null) {
            return;
        }

        $this->persist($ticket, $triage->triage($ticket), $tickets);
    }

    public function failed(?Throwable $exception = null): void
    {
        Log::error('AI ticket triage failed.', [
            'ticket_id' => $this->ticketId,
            'company_id' => $this->companyId,
            'error' => $exception?->getMessage(),
        ]);

        $ticket = $this->findTicket();

        if ($ticket === null || $ticket->ai_summary !== null) {
            return;
        }

        $triage = app(AiTriageService::class);

        $this->persist($ticket, $triage->fallback($ticket), app(TicketRepositoryInterface::class));
    }

    private function findTicket(): ?Ticket
    {
        $ticket = Ticket::query()
            ->withoutGlobalScopes()
            ->where('company_id', $this->companyId)
            ->with(['messages' => function (HasMany $query): void {
                $query->where('ticket_messages.company_id', $this->companyId)
                    ->orderBy('ticket_messages.created_at');
            }])
            ->find($this->ticketId);

        if ($ticket === null || (int) $ticket->company_id !== $this->companyId) {
            return null;
        }

        return $ticket;
    }

    private function persist(Ticket $ticket, AiTriageResult $result, TicketRepositoryInterface $tickets): void
    {
        $priority = $result->urgency->value;

        $attributes = [
            'ai_summary' => $result->summary,
            'ai_sentiment' => $result->sentiment->value,
            'priority' => $priority,
        ];

        if ($ticket->priority !== $priority) {
            $this->applySlaDeadlines($ticket, $priority, $tickets, $attributes);
        }

        Ticket::query()
            ->withoutGlobalScopes()
            ->whereKey($ticket->id)
            ->where('company_id', $this->companyId)
            ->update($attributes);
    }

    /**
     * @param  array<string, mixed>  $attributes
     */
    private function applySlaDeadlines(
        Ticket $ticket,
        string $priority,
        TicketRepositoryInterface $tickets,
        array &$attributes,
    ): void {
        $policy = $tickets->findSlaPolicy($this->companyId, $priority);

        if ($policy === null) {
            return;
        }

        $base = $ticket->created_at !== null
            ? CarbonImmutable::instance($ticket->created_at)
            : CarbonImmutable::now();

        $attributes['first_response_due_at'] = $base->addMinutes($policy->first_response_minutes);
        $attributes['resolution_due_at'] = $base->addMinutes($policy->resolution_minutes);
    }
}
