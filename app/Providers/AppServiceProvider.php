<?php

declare(strict_types=1);

namespace App\Providers;

use App\Repositories\Contracts\BillingWebhookRepositoryInterface;
use App\Repositories\Contracts\SlaEscalationRepositoryInterface;
use App\Repositories\Contracts\TicketRepositoryInterface;
use App\Repositories\Eloquent\BillingWebhookRepository;
use App\Repositories\Eloquent\SlaEscalationRepository;
use App\Repositories\Eloquent\TicketRepository;
use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\ServiceProvider;

class AppServiceProvider extends ServiceProvider
{
    /**
     * Register any application services.
     */
    public function register(): void
    {
        $this->app->bind(TicketRepositoryInterface::class, TicketRepository::class);
        $this->app->bind(SlaEscalationRepositoryInterface::class, SlaEscalationRepository::class);
        $this->app->bind(BillingWebhookRepositoryInterface::class, BillingWebhookRepository::class);
    }

    /**
     * Bootstrap any application services.
     */
    public function boot(): void
    {
        RateLimiter::for('gemini', static function (): Limit {
            return Limit::perMinute(max(1, (int) config('services.gemini.requests_per_minute', 10)));
        });
    }
}
