<?php

declare(strict_types=1);

namespace App\Models;

use App\Enums\SlaBreachMetric;
use App\Models\Concerns\BelongsToTenant;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class TicketEscalation extends Model
{
    use BelongsToTenant, HasFactory;

    protected $fillable = [
        'company_id',
        'ticket_id',
        'metric',
        'old_priority',
        'new_priority',
        'due_at',
        'breached_minutes',
        'triggered_by',
    ];

    protected function casts(): array
    {
        return [
            'metric' => SlaBreachMetric::class,
            'due_at' => 'datetime',
            'breached_minutes' => 'integer',
        ];
    }

    public function ticket(): BelongsTo
    {
        return $this->belongsTo(Ticket::class);
    }
}
