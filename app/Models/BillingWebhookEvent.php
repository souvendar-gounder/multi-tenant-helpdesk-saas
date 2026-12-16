<?php

declare(strict_types=1);

namespace App\Models;

use App\Enums\BillingProvider;
use App\Enums\BillingWebhookStatus;
use App\Models\Concerns\BelongsToTenant;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;

class BillingWebhookEvent extends Model
{
    use BelongsToTenant, HasFactory;

    protected $fillable = [
        'company_id',
        'provider',
        'provider_event_id',
        'event_type',
        'provider_event_created_at',
        'payload',
        'signature_verified',
        'status',
        'error',
        'processed_at',
    ];

    protected function casts(): array
    {
        return [
            'provider' => BillingProvider::class,
            'provider_event_created_at' => 'datetime',
            'payload' => 'array',
            'signature_verified' => 'boolean',
            'status' => BillingWebhookStatus::class,
            'processed_at' => 'datetime',
        ];
    }
}
