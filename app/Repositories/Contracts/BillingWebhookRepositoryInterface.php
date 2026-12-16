<?php

declare(strict_types=1);

namespace App\Repositories\Contracts;

use App\Enums\BillingProvider;
use App\Enums\BillingWebhookStatus;
use App\Models\BillingWebhookEvent;
use App\Models\Company;
use Carbon\CarbonImmutable;

interface BillingWebhookRepositoryInterface
{
    /**
     * Insert the webhook event only when the (provider, provider_event_id)
     * pair is new. Returns true when the row was inserted.
     *
     * @param  array<string, mixed>  $attributes
     */
    public function insertEvent(array $attributes): bool;

    public function lockEvent(BillingProvider $provider, string $eventId): ?BillingWebhookEvent;

    public function markEvent(
        BillingWebhookEvent $event,
        BillingWebhookStatus $status,
        ?int $companyId,
        ?string $error,
        CarbonImmutable $processedAt,
    ): void;

    public function markEventFailed(BillingProvider $provider, string $eventId, string $error): void;

    public function findCompanyById(int $companyId): ?Company;

    public function findCompanyByProviderCustomerId(BillingProvider $provider, string $customerId): ?Company;

    public function lockCompany(int $companyId): ?Company;

    /**
     * @param  array<string, mixed>  $attributes
     */
    public function updateCompany(int $companyId, array $attributes): void;
}
