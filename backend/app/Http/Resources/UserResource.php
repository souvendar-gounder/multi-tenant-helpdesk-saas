<?php

declare(strict_types=1);

namespace App\Http\Resources;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

class UserResource extends JsonResource
{
    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'name' => $this->name,
            'email' => $this->email,
            'avatar' => $this->avatar,
            'is_online' => (bool) $this->is_online,
            'company_id' => $this->company_id,
            'roles' => $this->whenLoaded('roles', fn () => $this->getRoleNames()),
            'company' => $this->whenLoaded(
                'company',
                fn () => $this->company === null ? null : new CompanyResource($this->company),
            ),
            'created_at' => $this->created_at?->toISOString(),
        ];
    }
}
