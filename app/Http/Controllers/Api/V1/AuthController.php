<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Requests\Auth\DemoLoginRequest;
use App\Http\Requests\Auth\LoginRequest;
use App\Http\Resources\UserResource;
use App\Models\User;
use App\Services\AuthService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class AuthController extends Controller
{
    public function __construct(private readonly AuthService $auth) {}

    public function login(LoginRequest $request): JsonResponse
    {
        return $this->tokenResponse($this->auth->login($request->validated()));
    }

    public function demoLogin(DemoLoginRequest $request): JsonResponse
    {
        return $this->tokenResponse($this->auth->demoLogin((string) $request->validated('role')));
    }

    public function logout(Request $request): JsonResponse
    {
        $this->auth->logout($request->user());

        return response()->json(['message' => 'Logged out successfully.']);
    }

    public function me(Request $request): UserResource
    {
        return new UserResource($request->user()->loadMissing(['company', 'roles']));
    }

    /**
     * @param  array{token: string, token_type: string, user: User}  $payload
     */
    private function tokenResponse(array $payload): JsonResponse
    {
        return response()->json([
            'data' => [
                'token' => $payload['token'],
                'token_type' => $payload['token_type'],
                'user' => (new UserResource($payload['user']))->resolve(),
            ],
        ]);
    }
}
