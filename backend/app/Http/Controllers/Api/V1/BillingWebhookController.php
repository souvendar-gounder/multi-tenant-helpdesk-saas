<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api\V1;

use App\Enums\WebhookOutcome;
use App\Http\Controllers\Controller;
use App\Services\Billing\BillingWebhookService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

final class BillingWebhookController extends Controller
{
    public function __construct(private readonly BillingWebhookService $billing) {}

    public function stripe(Request $request): JsonResponse
    {
        return $this->respond($this->billing->handleStripe($request));
    }

    public function razorpay(Request $request): JsonResponse
    {
        return $this->respond($this->billing->handleRazorpay($request));
    }

    private function respond(WebhookOutcome $outcome): JsonResponse
    {
        return response()->json(['status' => $outcome->value], $outcome->httpStatus());
    }
}
