<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Enums\SlaBreachMetric;
use App\Models\Company;
use App\Models\Department;
use App\Models\Ticket;
use App\Models\TicketEscalation;
use App\Models\User;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

final class SlaEscalationCommandTest extends TestCase
{
    use RefreshDatabase;

    public function test_it_escalates_overdue_open_tickets_across_tenants_idempotently(): void
    {
        [$companyA, $departmentA, $customerA, $agentA] = $this->tenant('acme');
        [$companyB, $departmentB, $customerB, $agentB] = $this->tenant('nexus');

        $now = CarbonImmutable::now();

        $firstResponseTicket = Ticket::create([
            'company_id' => $companyA->id,
            'department_id' => $departmentA->id,
            'customer_id' => $customerA->id,
            'assigned_agent_id' => $agentA->id,
            'ticket_number' => 'TCK-A-1',
            'subject' => 'First response breach',
            'status' => 'open',
            'priority' => 'high',
            'first_response_due_at' => $now->subMinutes(30),
            'resolution_due_at' => $now->addDay(),
        ]);

        $resolutionTicket = Ticket::create([
            'company_id' => $companyB->id,
            'department_id' => $departmentB->id,
            'customer_id' => $customerB->id,
            'assigned_agent_id' => $agentB->id,
            'ticket_number' => 'TCK-B-1',
            'subject' => 'Resolution breach',
            'status' => 'in_progress',
            'priority' => 'low',
            'first_response_due_at' => $now->addHour(),
            'resolution_due_at' => $now->subMinutes(45),
        ]);

        $this->artisan('sla:escalate-breaches')->assertExitCode(0);

        $this->assertDatabaseHas('ticket_escalations', [
            'company_id' => $companyA->id,
            'ticket_id' => $firstResponseTicket->id,
            'metric' => SlaBreachMetric::FirstResponse->value,
            'old_priority' => 'high',
            'new_priority' => 'critical',
        ]);

        $this->assertDatabaseHas('ticket_escalations', [
            'company_id' => $companyB->id,
            'ticket_id' => $resolutionTicket->id,
            'metric' => SlaBreachMetric::Resolution->value,
            'old_priority' => 'low',
            'new_priority' => 'medium',
        ]);

        $this->assertSame(
            'critical',
            Ticket::query()->withoutGlobalScopes()->findOrFail($firstResponseTicket->id)->priority,
        );

        $this->assertSame(
            'medium',
            Ticket::query()->withoutGlobalScopes()->findOrFail($resolutionTicket->id)->priority,
        );

        $this->artisan('sla:escalate-breaches')->assertExitCode(0);

        $this->assertSame(2, TicketEscalation::query()->withoutGlobalScopes()->count());
    }

    public function test_it_ignores_resolved_and_non_overdue_tickets(): void
    {
        [$company, $department, $customer, $agent] = $this->tenant('quiet');

        $now = CarbonImmutable::now();

        Ticket::create([
            'company_id' => $company->id,
            'department_id' => $department->id,
            'customer_id' => $customer->id,
            'assigned_agent_id' => $agent->id,
            'ticket_number' => 'TCK-Q-1',
            'subject' => 'Resolved but overdue',
            'status' => 'resolved',
            'priority' => 'high',
            'first_response_due_at' => $now->subDay(),
            'resolution_due_at' => $now->subDay(),
            'resolved_at' => $now->subHours(12),
        ]);

        Ticket::create([
            'company_id' => $company->id,
            'department_id' => $department->id,
            'customer_id' => $customer->id,
            'assigned_agent_id' => $agent->id,
            'ticket_number' => 'TCK-Q-2',
            'subject' => 'Open but within SLA',
            'status' => 'open',
            'priority' => 'high',
            'first_response_due_at' => $now->addHour(),
            'resolution_due_at' => $now->addDay(),
        ]);

        $this->artisan('sla:escalate-breaches')->assertExitCode(0);

        $this->assertSame(0, TicketEscalation::query()->withoutGlobalScopes()->count());
    }

    /**
     * @return array{Company, Department, User, User}
     */
    private function tenant(string $slug): array
    {
        $company = Company::create([
            'name' => ucfirst($slug),
            'slug' => $slug,
            'plan' => 'pro',
        ]);

        $department = Department::create([
            'company_id' => $company->id,
            'name' => 'Support',
            'description' => 'Support department.',
        ]);

        $customer = User::factory()->create(['company_id' => $company->id]);
        $agent = User::factory()->create(['company_id' => $company->id]);

        return [$company, $department, $customer, $agent];
    }
}
