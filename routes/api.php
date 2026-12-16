<?php

declare(strict_types=1);

use App\Http\Controllers\Api\V1\AgentController;
use App\Http\Controllers\Api\V1\AuthController;
use App\Http\Controllers\Api\V1\BillingWebhookController;
use App\Http\Controllers\Api\V1\DashboardController;
use App\Http\Controllers\Api\V1\DepartmentController;
use App\Http\Controllers\Api\V1\TicketController;
use Illuminate\Support\Facades\Route;

Route::prefix('v1')->group(function (): void {
    Route::post('auth/login', [AuthController::class, 'login']);
    Route::post('auth/demo-login', [AuthController::class, 'demoLogin']);

    Route::post('webhooks/stripe', [BillingWebhookController::class, 'stripe']);
    Route::post('webhooks/razorpay', [BillingWebhookController::class, 'razorpay']);

    Route::middleware('auth:sanctum')->group(function (): void {
        Route::get('auth/me', [AuthController::class, 'me']);
        Route::post('auth/logout', [AuthController::class, 'logout']);

        Route::get('tickets', [TicketController::class, 'index']);
        Route::post('tickets', [TicketController::class, 'store']);
        Route::get('tickets/{ticket}', [TicketController::class, 'show']);
        Route::patch('tickets/{ticket}', [TicketController::class, 'update']);
        Route::post('tickets/{ticket}/messages', [TicketController::class, 'storeMessage']);

        Route::get('departments', [DepartmentController::class, 'index']);
        Route::get('agents', [AgentController::class, 'index']);
        Route::get('dashboard/stats', [DashboardController::class, 'stats']);
    });
});
