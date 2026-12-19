<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Run the migrations.
     */
    public function up(): void
    {
        Schema::table('companies', function (Blueprint $table): void {
            $table->string('billing_provider')->nullable()->after('stripe_or_razorpay_customer_id');
            $table->string('subscription_status')->nullable()->after('billing_provider');
            $table->timestamp('current_period_end')->nullable()->after('subscription_status');
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::table('companies', function (Blueprint $table): void {
            $table->dropColumn(['billing_provider', 'subscription_status', 'current_period_end']);
        });
    }
};
