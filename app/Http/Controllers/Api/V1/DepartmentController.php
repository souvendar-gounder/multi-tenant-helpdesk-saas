<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Resources\DepartmentResource;
use App\Models\Department;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;

class DepartmentController extends Controller
{
    public function index(Request $request): AnonymousResourceCollection
    {
        $query = Department::query()->withCount('tickets');

        if ($request->user()->company_id !== null) {
            $query->where('company_id', $request->user()->company_id);
        }

        return DepartmentResource::collection($query->orderBy('name')->get());
    }
}
