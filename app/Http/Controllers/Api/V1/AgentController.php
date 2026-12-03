<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Resources\UserResource;
use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;

class AgentController extends Controller
{
    public function index(Request $request): AnonymousResourceCollection
    {
        $query = User::query()
            ->with('roles')
            ->whereHas('roles', fn ($roleQuery) => $roleQuery->whereIn('name', ['SupportAgent', 'CompanyAdmin']));

        if ($request->user()->company_id !== null) {
            $query->where('company_id', $request->user()->company_id);
        }

        return UserResource::collection($query->orderBy('name')->get());
    }
}
