<?php

declare(strict_types=1);

namespace App\Services;

use App\Models\User;
use Illuminate\Support\Facades\Hash;
use Illuminate\Validation\ValidationException;
use Laravel\Sanctum\PersonalAccessToken;

final class AuthService
{
    /**
     * Demo accounts seeded by DatabaseSeeder, mapped to the requested role.
     *
     * @var array<string, string>
     */
    private const DEMO_ACCOUNTS = [
        'super_admin' => 'superadmin@demo.com',
        'company_admin' => 'admin@acme.com',
        'agent' => 'agent1@acme.com',
        'customer' => 'customer1@acme.com',
    ];

    /**
     * @param  array{email: string, password: string}  $credentials
     * @return array{token: string, token_type: string, user: User}
     */
    public function login(array $credentials): array
    {
        $user = User::query()
            ->withoutGlobalScopes()
            ->where('email', $credentials['email'])
            ->first();

        if ($user === null || ! Hash::check($credentials['password'], $user->password)) {
            throw ValidationException::withMessages([
                'email' => ['The provided credentials are incorrect.'],
            ]);
        }

        return $this->issueToken($user);
    }

    /**
     * @return array{token: string, token_type: string, user: User}
     */
    public function demoLogin(string $role): array
    {
        $email = self::DEMO_ACCOUNTS[$role] ?? null;

        if ($email === null) {
            throw ValidationException::withMessages([
                'role' => ['The selected demo role is not supported.'],
            ]);
        }

        $user = User::query()
            ->withoutGlobalScopes()
            ->where('email', $email)
            ->first();

        if ($user === null) {
            throw ValidationException::withMessages([
                'role' => ['The demo account for this role has not been seeded.'],
            ]);
        }

        return $this->issueToken($user);
    }

    public function logout(User $user): void
    {
        $token = $user->currentAccessToken();

        if ($token instanceof PersonalAccessToken) {
            $token->delete();
        }
    }

    /**
     * @return array{token: string, token_type: string, user: User}
     */
    private function issueToken(User $user): array
    {
        $token = $user->createToken('api')->plainTextToken;

        $user->loadMissing(['company', 'roles']);

        return [
            'token' => $token,
            'token_type' => 'Bearer',
            'user' => $user,
        ];
    }
}
