<?php

declare(strict_types=1);

namespace App\Repositories\Eloquent;

use App\Enums\BillingProvider;
use App\Enums\BillingWebhookStatus;
use App\Models\BillingWebhookEvent;
use App\Models\Company;
use App\Repositories\Contracts\BillingWebhookRepositoryInterface;
use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Facades\DB;

final class BillingWebhookRepository implements BillingWebhookRepositoryInterface
{
    public function insertEvent(array $attributes): bool
    {
        $now = CarbonImmutable::now();

        $attributes['payload'] = json_encode($attributes['payload'] ?? [], JSON_THROW_ON_ERROR);
        $attributes['created_at'] ??= $now;
        $attributes['updated_at'] ??= $now;

        return DB::table((new BillingWebhookEvent)->getTable())
            ->insertOrIgnore($attributes) > 0;
    }

    public function lockEvent(BillingProvider $provider, string $eventId): ?BillingWebhookEvent
    {
        return BillingWebhookEvent::query()
            ->withoutGlobalScopes()
            ->where('provider', $provider->value)
            ->where('provider_event_id', $eventId)
            ->lockForUpdate()
            ->first();
    }

    public function markEvent(
        BillingWebhookEvent $event,
        BillingWebhookStatus $status,
        ?int $companyId,
        ?string $error,
        CarbonImmutable $processedAt,
    ): void {
        $event->forceFill([
            'company_id' => $companyId,
            'status' => $status->value,
            'error' => $error === null ? null : mb_substr($error, 0, 2000),
            'processed_at' => $processedAt,
        ])->save();
    }

    public function markEventFailed(BillingProvider $provider, string $eventId, string $error): void
    {
        BillingWebhookEvent::query()
            ->withoutGlobalScopes()
            ->where('provider', $provider->value)
            ->where('provider_event_id', $eventId)
            ->whereNotIn('status', [
                BillingWebhookStatus::Processed->value,
                BillingWebhookStatus::Ignored->value,
            ])
            ->update([
                'status' => BillingWebhookStatus::Failed->value,
                'error' => mb_substr($error, 0, 2000),
                'updated_at' => CarbonImmutable::now(),
            ]);
    }

    public function findCompanyById(int $companyId): ?Company
    {
        return Company::query()
            ->withoutGlobalScopes()
            ->whereKey($companyId)
            ->first();
    }

    public function findCompanyByProviderCustomerId(BillingProvider $provider, string $customerId): ?Company
    {
        return Company::query()
            ->withoutGlobalScopes()
            ->where('stripe_or_razorpay_customer_id', $customerId)
            ->where(function (Builder $query) use ($provider): void {
                $query->whereNull('billing_provider')
                    ->orWhere('billing_provider', $provider->value);
            })
            ->first();
    }

    public function lockCompany(int $companyId): ?Company
    {
        return Company::query()
            ->withoutGlobalScopes()
            ->whereKey($companyId)
            ->lockForUpdate()
            ->first();
    }

    public function updateCompany(int $companyId, array $attributes): void
    {
        Company::query()
            ->withoutGlobalScopes()
            ->whereKey($companyId)
            ->update($attributes);
    }
}
