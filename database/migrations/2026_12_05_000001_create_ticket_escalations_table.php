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
        Schema::create('ticket_escalations', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('company_id')->constrained('companies')->cascadeOnDelete();
            $table->foreignId('ticket_id')->constrained('tickets')->cascadeOnDelete();
            $table->enum('metric', ['first_response', 'resolution']);
            $table->string('old_priority');
            $table->string('new_priority');
            $table->timestamp('due_at')->nullable();
            $table->unsignedInteger('breached_minutes')->default(0);
            $table->string('triggered_by')->default('scheduler');
            $table->timestamps();

            $table->unique(['ticket_id', 'metric']);
            $table->index(['company_id', 'created_at']);
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('ticket_escalations');
    }
};
