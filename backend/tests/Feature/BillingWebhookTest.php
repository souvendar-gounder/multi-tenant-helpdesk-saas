<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Models\BillingWebhookEvent;
use App\Models\Company;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

final class BillingWebhookTest extends TestCase
{
    use RefreshDatabase;

    private const STRIPE_SECRET = 'whsec_test_secret';

    private const RAZORPAY_SECRET = 'rzp_test_secret';

    protected function setUp(): void
    {
        parent::setUp();

        config()->set('services.stripe.webhook_secret', self::STRIPE_SECRET);
        config()->set('services.stripe.webhook_tolerance', 300);
        config()->set('services.stripe.plans', [
            'free' => 'price_free',
            'pro' => 'price_pro',
            'enterprise' => 'price_enterprise',
        ]);

        config()->set('services.razorpay.webhook_secret', self::RAZORPAY_SECRET);
        config()->set('services.razorpay.plans', [
            'free' => 'plan_free',
            'pro' => 'plan_pro',
            'enterprise' => 'plan_enterprise',
        ]);
    }

    public function test_stripe_checkout_updates_the_tenant_and_duplicate_delivery_is_idempotent(): void
    {
        $company = $this->company('acme');

        $body = $this->stripeBody('evt_stripe_checkout_1', 'checkout.session.completed', [
            'id' => 'cs_test_1',
            'customer' => 'cus_test_1',
            'metadata' => [
                'company_id' => (string) $company->id,
                'plan' => 'pro',
            ],
        ]);

        $this->postStripe($body)->assertOk();

        $company->refresh();
        $this->assertSame('pro', $company->plan);
        $this->assertSame('cus_test_1', $company->stripe_or_razorpay_customer_id);
        $this->assertSame('stripe', $company->billing_provider);
        $this->assertSame('active', $company->subscription_status);

        $this->assertDatabaseHas('billing_webhook_events', [
            'provider' => 'stripe',
            'provider_event_id' => 'evt_stripe_checkout_1',
            'event_type' => 'checkout.session.completed',
            'status' => 'processed',
            'company_id' => $company->id,
        ]);

        $company->update(['plan' => 'enterprise']);

        $this->postStripe($body)->assertOk();

        $this->assertSame('enterprise', $company->refresh()->plan);
        $this->assertSame(
            1,
            BillingWebhookEvent::query()->withoutGlobalScopes()->count(),
        );
    }

    public function test_stripe_rejects_invalid_or_missing_signatures_without_side_effects(): void
    {
        $company = $this->company('acme');

        $body = $this->stripeBody('evt_stripe_bad_signature', 'checkout.session.completed', [
            'customer' => 'cus_test_2',
            'metadata' => [
                'company_id' => (string) $company->id,
                'plan' => 'pro',
            ],
        ]);

        $this->postStripe($body, 't='.time().',v1=deadbeef')->assertStatus(400);
        $this->postRaw('/api/v1/webhooks/stripe', $body)->assertStatus(400);

        $this->assertSame('free', $company->refresh()->plan);
        $this->assertSame(0, BillingWebhookEvent::query()->withoutGlobalScopes()->count());
    }

    public function test_stripe_rejects_tenant_metadata_that_conflicts_with_the_customer_owner(): void
    {
        $company = $this->company('acme');
        $otherCompany = $this->company('nexus', [
            'stripe_or_razorpay_customer_id' => 'cus_nexus',
            'billing_provider' => 'stripe',
        ]);

        $body = $this->stripeBody('evt_stripe_mismatch', 'checkout.session.completed', [
            'customer' => 'cus_nexus',
            'metadata' => [
                'company_id' => (string) $company->id,
                'plan' => 'pro',
            ],
        ]);

        $this->postStripe($body)->assertStatus(403);

        $this->assertSame('free', $company->refresh()->plan);
        $this->assertSame('free', $otherCompany->refresh()->plan);
        $this->assertDatabaseHas('billing_webhook_events', [
            'provider_event_id' => 'evt_stripe_mismatch',
            'status' => 'failed',
        ]);
    }

    public function test_razorpay_subscription_event_uses_event_header_and_updates_the_tenant(): void
    {
        $company = $this->company('acme', [
            'stripe_or_razorpay_customer_id' => 'cust_rzp_1',
            'billing_provider' => 'razorpay',
        ]);

        $body = json_encode([
            'event' => 'subscription.charged',
            'created_at' => time(),
            'payload' => [
                'subscription' => [
                    'entity' => [
                        'id' => 'sub_rzp_1',
                        'plan_id' => 'plan_pro',
                        'customer_id' => 'cust_rzp_1',
                        'status' => 'active',
                        'current_end' => time() + 86400,
                        'notes' => ['company_id' => (string) $company->id],
                    ],
                ],
            ],
        ], JSON_THROW_ON_ERROR);

        $this->postRaw('/api/v1/webhooks/razorpay', $body, [
            'X-Razorpay-Signature' => hash_hmac('sha256', $body, self::RAZORPAY_SECRET),
            'X-Razorpay-Event-Id' => 'rzp_evt_1',
        ])->assertOk();

        $company->refresh();
        $this->assertSame('pro', $company->plan);
        $this->assertSame('razorpay', $company->billing_provider);
        $this->assertSame('active', $company->subscription_status);
        $this->assertNotNull($company->current_period_end);

        $this->assertDatabaseHas('billing_webhook_events', [
            'provider' => 'razorpay',
            'provider_event_id' => 'rzp_evt_1',
            'event_type' => 'subscription.charged',
            'status' => 'processed',
            'company_id' => $company->id,
        ]);

        $this->postRaw('/api/v1/webhooks/razorpay', $body, [
            'X-Razorpay-Signature' => hash_hmac('sha256', $body, self::RAZORPAY_SECRET),
        ])->assertStatus(400);
    }

    public function test_unresolvable_tenant_is_acknowledged_and_recorded_as_ignored(): void
    {
        $company = $this->company('acme');

        $body = $this->stripeBody('evt_stripe_unknown_tenant', 'checkout.session.completed', [
            'customer' => 'cus_unknown',
            'metadata' => [
                'company_id' => '999999',
                'plan' => 'pro',
            ],
        ]);

        $this->postStripe($body)->assertOk();

        $this->assertSame('free', $company->refresh()->plan);
        $this->assertDatabaseHas('billing_webhook_events', [
            'provider_event_id' => 'evt_stripe_unknown_tenant',
            'status' => 'ignored',
        ]);
    }

    private function company(string $slug, array $attributes = []): Company
    {
        return Company::create(array_merge([
            'name' => ucfirst($slug),
            'slug' => $slug,
            'plan' => 'free',
        ], $attributes));
    }

    /**
     * @param  array<string, mixed>  $object
     */
    private function stripeBody(string $eventId, string $eventType, array $object): string
    {
        return json_encode([
            'id' => $eventId,
            'type' => $eventType,
            'created' => time(),
            'data' => ['object' => $object],
        ], JSON_THROW_ON_ERROR);
    }

    private function postStripe(string $body, ?string $signature = null): TestResponse
    {
        if ($signature === null) {
            $timestamp = time();
            $signature = sprintf(
                't=%d,v1=%s',
                $timestamp,
                hash_hmac('sha256', $timestamp.'.'.$body, self::STRIPE_SECRET),
            );
        }

        return $this->postRaw('/api/v1/webhooks/stripe', $body, [
            'Stripe-Signature' => $signature,
        ]);
    }

    /**
     * @param  array<string, string>  $headers
     */
    private function postRaw(string $uri, string $body, array $headers = []): TestResponse
    {
        $server = [
            'CONTENT_TYPE' => 'application/json',
            'HTTP_ACCEPT' => 'application/json',
        ];

        foreach ($headers as $name => $value) {
            $server['HTTP_'.strtoupper(str_replace('-', '_', $name))] = $value;
        }

        return $this->call('POST', $uri, [], [], [], $server, $body);
    }
}
