<?php

declare(strict_types=1);

namespace App\Services\Billing;

use App\Enums\BillingProvider;
use App\Enums\BillingWebhookStatus;
use App\Enums\WebhookOutcome;
use App\Exceptions\TenantMismatchException;
use App\Repositories\Contracts\BillingWebhookRepositoryInterface;
use Carbon\CarbonImmutable;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use JsonException;
use RuntimeException;
use Throwable;

final class BillingWebhookService
{
    public function __construct(
        private readonly BillingWebhookRepositoryInterface $webhooks,
        private readonly WebhookSignatureVerifier $signatures,
    ) {}

    public function handleStripe(Request $request): WebhookOutcome
    {
        $rawBody = $request->getContent();

        if (! $this->signatures->verifyStripe($rawBody, $this->header($request, 'Stripe-Signature'))) {
            Log::warning('Rejected Stripe webhook with an invalid signature.', ['ip' => $request->ip()]);

            return WebhookOutcome::InvalidSignature;
        }

        try {
            $payload = json_decode($rawBody, true, 512, JSON_THROW_ON_ERROR);
        } catch (JsonException) {
            return WebhookOutcome::InvalidPayload;
        }

        if (! is_array($payload)) {
            return WebhookOutcome::InvalidPayload;
        }

        $eventId = $payload['id'] ?? null;
        $eventType = $payload['type'] ?? null;

        if (! is_string($eventId) || $eventId === '' || ! is_string($eventType) || $eventType === '') {
            return WebhookOutcome::InvalidPayload;
        }

        return $this->process(
            BillingProvider::Stripe,
            $eventId,
            $eventType,
            $payload,
            $this->timestamp($payload['created'] ?? null),
        );
    }

    public function handleRazorpay(Request $request): WebhookOutcome
    {
        $rawBody = $request->getContent();

        if (! $this->signatures->verifyRazorpay($rawBody, $this->header($request, 'X-Razorpay-Signature'))) {
            Log::warning('Rejected Razorpay webhook with an invalid signature.', ['ip' => $request->ip()]);

            return WebhookOutcome::InvalidSignature;
        }

        try {
            $payload = json_decode($rawBody, true, 512, JSON_THROW_ON_ERROR);
        } catch (JsonException) {
            return WebhookOutcome::InvalidPayload;
        }

        if (! is_array($payload)) {
            return WebhookOutcome::InvalidPayload;
        }

        $eventId = $this->header($request, 'X-Razorpay-Event-Id') ?? ($payload['event_id'] ?? null);
        $eventType = $payload['event'] ?? null;

        if (! is_string($eventId) || $eventId === '' || ! is_string($eventType) || $eventType === '') {
            return WebhookOutcome::InvalidPayload;
        }

        return $this->process(
            BillingProvider::Razorpay,
            $eventId,
            $eventType,
            $payload,
            $this->timestamp($payload['created_at'] ?? null),
        );
    }

    /**
     * @param  array<string, mixed>  $payload
     */
    private function process(
        BillingProvider $provider,
        string $eventId,
        string $eventType,
        array $payload,
        ?CarbonImmutable $eventCreatedAt,
    ): WebhookOutcome {
        try {
            $this->webhooks->insertEvent([
                'company_id' => null,
                'provider' => $provider->value,
                'provider_event_id' => $eventId,
                'event_type' => $eventType,
                'provider_event_created_at' => $eventCreatedAt,
                'payload' => $payload,
                'signature_verified' => true,
                'status' => BillingWebhookStatus::Received->value,
                'error' => null,
                'processed_at' => null,
            ]);

            return DB::transaction(function () use ($provider, $eventId, $eventType, $payload): WebhookOutcome {
                $event = $this->webhooks->lockEvent($provider, $eventId);

                if ($event === null) {
                    throw new RuntimeException('Webhook event could not be locked.');
                }

                if (in_array($event->status, [BillingWebhookStatus::Processed, BillingWebhookStatus::Ignored], true)) {
                    return WebhookOutcome::Duplicate;
                }

                $resolution = $this->resolveTenant($provider, $payload);

                if ($resolution['mismatch']) {
                    throw new TenantMismatchException('Webhook tenant metadata does not match the provider customer.');
                }

                if ($resolution['company_id'] === null) {
                    $this->webhooks->markEvent(
                        $event,
                        BillingWebhookStatus::Ignored,
                        null,
                        'Tenant could not be resolved.',
                        CarbonImmutable::now(),
                    );

                    return WebhookOutcome::Ignored;
                }

                $company = $this->webhooks->lockCompany($resolution['company_id']);

                if ($company === null) {
                    $this->webhooks->markEvent(
                        $event,
                        BillingWebhookStatus::Ignored,
                        null,
                        'Resolved company no longer exists.',
                        CarbonImmutable::now(),
                    );

                    return WebhookOutcome::Ignored;
                }

                $this->assertCustomerBelongsToCompany($provider, $payload, (int) $company->id);

                $changes = $this->billingChanges($provider, $eventType, $payload);

                if ($changes === null) {
                    $this->webhooks->markEvent(
                        $event,
                        BillingWebhookStatus::Ignored,
                        (int) $company->id,
                        sprintf('Unhandled or unmappable event type: %s', $eventType),
                        CarbonImmutable::now(),
                    );

                    return WebhookOutcome::Ignored;
                }

                $this->webhooks->updateCompany((int) $company->id, $changes);

                $this->webhooks->markEvent(
                    $event,
                    BillingWebhookStatus::Processed,
                    (int) $company->id,
                    null,
                    CarbonImmutable::now(),
                );

                Log::info('Billing webhook processed.', [
                    'provider' => $provider->value,
                    'event_id' => $eventId,
                    'event_type' => $eventType,
                    'company_id' => $company->id,
                ]);

                return WebhookOutcome::Processed;
            });
        } catch (TenantMismatchException $exception) {
            $this->failEvent($provider, $eventId, $exception);

            return WebhookOutcome::TenantMismatch;
        } catch (Throwable $exception) {
            $this->failEvent($provider, $eventId, $exception);

            return WebhookOutcome::Failure;
        }
    }

    private function failEvent(BillingProvider $provider, string $eventId, Throwable $exception): void
    {
        Log::error('Billing webhook processing failed.', [
            'provider' => $provider->value,
            'event_id' => $eventId,
            'error' => $exception->getMessage(),
        ]);

        try {
            $this->webhooks->markEventFailed($provider, $eventId, $exception->getMessage());
        } catch (Throwable $markException) {
            Log::error('Failed to mark billing webhook event as failed.', [
                'provider' => $provider->value,
                'event_id' => $eventId,
                'error' => $markException->getMessage(),
            ]);
        }
    }

    /**
     * @param  array<string, mixed>  $payload
     * @return array{company_id: int|null, mismatch: bool}
     */
    private function resolveTenant(BillingProvider $provider, array $payload): array
    {
        [$metadataCompanyId, $customerId] = match ($provider) {
            BillingProvider::Stripe => [
                $this->stringOrNull(data_get($payload, 'data.object.metadata.company_id')),
                $this->stringOrNull(data_get($payload, 'data.object.customer')),
            ],
            BillingProvider::Razorpay => [
                $this->stringOrNull(
                    data_get($payload, 'payload.subscription.entity.notes.company_id')
                    ?? data_get($payload, 'payload.payment.entity.notes.company_id'),
                ),
                $this->stringOrNull(
                    data_get($payload, 'payload.subscription.entity.customer_id')
                    ?? data_get($payload, 'payload.payment.entity.customer_id'),
                ),
            ],
        };

        $companyByMetadata = null;

        if ($metadataCompanyId !== null && ctype_digit($metadataCompanyId)) {
            $companyByMetadata = $this->webhooks->findCompanyById((int) $metadataCompanyId);
        }

        $companyByCustomer = $customerId === null
            ? null
            : $this->webhooks->findCompanyByProviderCustomerId($provider, $customerId);

        if ($companyByMetadata !== null
            && $companyByCustomer !== null
            && (int) $companyByMetadata->id !== (int) $companyByCustomer->id) {
            return ['company_id' => null, 'mismatch' => true];
        }

        $company = $companyByMetadata ?? $companyByCustomer;

        return [
            'company_id' => $company === null ? null : (int) $company->id,
            'mismatch' => false,
        ];
    }

    /**
     * @param  array<string, mixed>  $payload
     */
    private function assertCustomerBelongsToCompany(BillingProvider $provider, array $payload, int $companyId): void
    {
        $customerId = match ($provider) {
            BillingProvider::Stripe => $this->stringOrNull(data_get($payload, 'data.object.customer')),
            BillingProvider::Razorpay => $this->stringOrNull(
                data_get($payload, 'payload.subscription.entity.customer_id')
                ?? data_get($payload, 'payload.payment.entity.customer_id'),
            ),
        };

        if ($customerId === null) {
            return;
        }

        $owner = $this->webhooks->findCompanyByProviderCustomerId($provider, $customerId);

        if ($owner !== null && (int) $owner->id !== $companyId) {
            throw new TenantMismatchException('Provider customer belongs to another company.');
        }
    }

    /**
     * @param  array<string, mixed>  $payload
     * @return array<string, mixed>|null
     */
    private function billingChanges(BillingProvider $provider, string $eventType, array $payload): ?array
    {
        return match ($provider) {
            BillingProvider::Stripe => $this->stripeChanges($eventType, $payload),
            BillingProvider::Razorpay => $this->razorpayChanges($eventType, $payload),
        };
    }

    /**
     * @param  array<string, mixed>  $payload
     * @return array<string, mixed>|null
     */
    private function stripeChanges(string $eventType, array $payload): ?array
    {
        $object = data_get($payload, 'data.object');

        if (! is_array($object)) {
            return null;
        }

        return match ($eventType) {
            'checkout.session.completed' => $this->stripeCheckoutChanges($object),
            'customer.subscription.created',
            'customer.subscription.updated' => $this->stripeSubscriptionChanges($object),
            'customer.subscription.deleted' => [
                'plan' => 'free',
                'subscription_status' => 'canceled',
            ],
            'invoice.payment_failed' => [
                'subscription_status' => 'past_due',
            ],
            'invoice.paid' => [
                'subscription_status' => 'active',
            ],
            default => null,
        };
    }

    /**
     * @param  array<string, mixed>  $object
     * @return array<string, mixed>|null
     */
    private function stripeCheckoutChanges(array $object): ?array
    {
        $plan = $this->resolvePlan(
            BillingProvider::Stripe,
            $this->stringOrNull(data_get($object, 'metadata.price_id')),
            $this->stringOrNull(data_get($object, 'metadata.plan')),
        );

        if ($plan === null) {
            return null;
        }

        $changes = [
            'plan' => $plan,
            'subscription_status' => 'active',
            'trial_ends_at' => null,
        ];

        $customerId = $this->stringOrNull($object['customer'] ?? null);

        if ($customerId !== null) {
            $changes['stripe_or_razorpay_customer_id'] = $customerId;
            $changes['billing_provider'] = BillingProvider::Stripe->value;
        }

        return $changes;
    }

    /**
     * @param  array<string, mixed>  $object
     * @return array<string, mixed>|null
     */
    private function stripeSubscriptionChanges(array $object): ?array
    {
        $plan = $this->resolvePlan(
            BillingProvider::Stripe,
            $this->stringOrNull(
                data_get($object, 'items.data.0.price.id') ?? data_get($object, 'plan.id'),
            ),
            $this->stringOrNull(data_get($object, 'metadata.plan')),
        );

        if ($plan === null) {
            return null;
        }

        $changes = ['plan' => $plan];

        $status = $this->stringOrNull($object['status'] ?? null);

        if ($status !== null) {
            $changes['subscription_status'] = $status;
        }

        $customerId = $this->stringOrNull($object['customer'] ?? null);

        if ($customerId !== null) {
            $changes['stripe_or_razorpay_customer_id'] = $customerId;
            $changes['billing_provider'] = BillingProvider::Stripe->value;
        }

        $periodEnd = $object['current_period_end'] ?? null;

        if (is_numeric($periodEnd)) {
            $changes['current_period_end'] = CarbonImmutable::createFromTimestampUTC((int) $periodEnd);
        }

        return $changes;
    }

    /**
     * @param  array<string, mixed>  $payload
     * @return array<string, mixed>|null
     */
    private function razorpayChanges(string $eventType, array $payload): ?array
    {
        return match ($eventType) {
            'subscription.activated',
            'subscription.charged',
            'subscription.updated' => $this->razorpaySubscriptionChanges(
                data_get($payload, 'payload.subscription.entity'),
            ),
            'subscription.cancelled' => ['plan' => 'free', 'subscription_status' => 'cancelled'],
            'subscription.completed' => ['plan' => 'free', 'subscription_status' => 'completed'],
            'subscription.halted' => ['plan' => 'free', 'subscription_status' => 'halted'],
            'payment.failed' => ['subscription_status' => 'past_due'],
            default => null,
        };
    }

    /**
     * @return array<string, mixed>|null
     */
    private function razorpaySubscriptionChanges(mixed $subscription): ?array
    {
        if (! is_array($subscription)) {
            return null;
        }

        $plan = $this->resolvePlan(
            BillingProvider::Razorpay,
            $this->stringOrNull($subscription['plan_id'] ?? null),
            $this->stringOrNull(data_get($subscription, 'notes.plan')),
        );

        if ($plan === null) {
            return null;
        }

        $changes = ['plan' => $plan];

        $status = $this->stringOrNull($subscription['status'] ?? null);

        if ($status !== null) {
            $changes['subscription_status'] = $status;
        }

        $customerId = $this->stringOrNull($subscription['customer_id'] ?? null);

        if ($customerId !== null) {
            $changes['stripe_or_razorpay_customer_id'] = $customerId;
            $changes['billing_provider'] = BillingProvider::Razorpay->value;
        }

        $periodEnd = $subscription['current_end'] ?? null;

        if (is_numeric($periodEnd)) {
            $changes['current_period_end'] = CarbonImmutable::createFromTimestampUTC((int) $periodEnd);
        }

        return $changes;
    }

    private function resolvePlan(BillingProvider $provider, ?string $providerPlanId, ?string $metadataPlan): ?string
    {
        $plans = config(sprintf('services.%s.plans', $provider->value), []);
        $plans = is_array($plans) ? $plans : [];

        if ($providerPlanId !== null) {
            $internalPlan = array_search($providerPlanId, $plans, true);

            if (is_string($internalPlan)) {
                return $this->normalizePlan($internalPlan);
            }
        }

        return $metadataPlan === null ? null : $this->normalizePlan($metadataPlan);
    }

    private function normalizePlan(string $plan): ?string
    {
        return in_array($plan, ['free', 'pro', 'enterprise'], true) ? $plan : null;
    }

    private function timestamp(mixed $value): ?CarbonImmutable
    {
        return is_numeric($value) ? CarbonImmutable::createFromTimestampUTC((int) $value) : null;
    }

    private function stringOrNull(mixed $value): ?string
    {
        if (is_int($value)) {
            return (string) $value;
        }

        return is_string($value) && $value !== '' ? $value : null;
    }

    private function header(Request $request, string $name): ?string
    {
        $value = $request->header($name);

        return is_string($value) && $value !== '' ? $value : null;
    }
}
