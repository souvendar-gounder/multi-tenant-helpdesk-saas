<?php

declare(strict_types=1);

namespace App\Http\Requests\Ticket;

use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class StoreTicketRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user() !== null;
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        $companyId = $this->user()?->company_id;

        $departmentRule = Rule::exists('departments', 'id');
        $customerRule = Rule::exists('users', 'id');

        if ($companyId !== null) {
            $departmentRule->where('company_id', $companyId);
            $customerRule->where('company_id', $companyId);
        }

        return [
            'subject' => ['required', 'string', 'max:255'],
            'description' => ['required', 'string', 'max:10000'],
            'priority' => ['sometimes', 'string', Rule::in(['low', 'medium', 'high', 'critical'])],
            'department_id' => ['required', 'integer', $departmentRule],
            'customer_id' => ['sometimes', 'nullable', 'integer', $customerRule],
        ];
    }
}
