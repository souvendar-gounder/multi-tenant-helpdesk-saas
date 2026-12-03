<?php

declare(strict_types=1);

namespace Database\Seeders;

use App\Models\Company;
use App\Models\Department;
use App\Models\SlaPolicy;
use App\Models\Ticket;
use App\Models\TicketMessage;
use App\Models\User;
use Carbon\Carbon;
use Illuminate\Database\Console\Seeds\WithoutModelEvents;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\Hash;

class DatabaseSeeder extends Seeder
{
    use WithoutModelEvents;

    private int $ticketCounter = 1;

    public function run(): void
    {
        $this->call(RolesAndPermissionsSeeder::class);

        $superAdmin = User::create([
            'company_id' => null,
            'name' => 'Platform SuperAdmin',
            'email' => 'superadmin@demo.com',
            'email_verified_at' => now(),
            'password' => Hash::make('password'),
            'is_online' => true,
        ]);
        $superAdmin->assignRole('SuperAdmin');

        $this->seedCompany(
            name: 'Acme Cloud',
            slug: 'acme-cloud',
            plan: 'pro',
            domain: 'acme.com',
            paymentCustomerId: 'cus_acme_cloud_001',
            departments: [
                ['name' => 'Technical Support', 'description' => 'Platform, API and authentication issues.'],
                ['name' => 'Billing & Subscription', 'description' => 'Invoices, plans and payment questions.'],
                ['name' => 'Product Engineering', 'description' => 'Bug reports and feature requests.'],
            ],
            tickets: $this->acmeTickets(),
        );

        $this->seedCompany(
            name: 'Nexus Retail',
            slug: 'nexus-retail',
            plan: 'free',
            domain: 'nexus.com',
            paymentCustomerId: null,
            departments: [
                ['name' => 'Customer Care', 'description' => 'General customer inquiries and loyalty.'],
                ['name' => 'Order Fulfillment', 'description' => 'Orders, shipping and delivery.'],
                ['name' => 'Returns & Refunds', 'description' => 'Returns, refunds and exchanges.'],
            ],
            tickets: $this->nexusTickets(),
        );
    }

    private function seedCompany(
        string $name,
        string $slug,
        string $plan,
        string $domain,
        ?string $paymentCustomerId,
        array $departments,
        array $tickets,
    ): void {
        $company = Company::create([
            'name' => $name,
            'slug' => $slug,
            'plan' => $plan,
            'stripe_or_razorpay_customer_id' => $paymentCustomerId,
            'trial_ends_at' => now()->addDays(14),
        ]);

        $admin = $this->createUser($company->id, 'Company Admin', "admin@{$domain}", 'CompanyAdmin');
        $agents = [
            $this->createUser($company->id, 'Support Agent 1', "agent1@{$domain}", 'SupportAgent'),
            $this->createUser($company->id, 'Support Agent 2', "agent2@{$domain}", 'SupportAgent'),
        ];
        $customers = [
            $this->createUser($company->id, 'Customer 1', "customer1@{$domain}", 'Customer'),
            $this->createUser($company->id, 'Customer 2', "customer2@{$domain}", 'Customer'),
            $this->createUser($company->id, 'Customer 3', "customer3@{$domain}", 'Customer'),
        ];

        $departmentModels = [];
        foreach ($departments as $department) {
            $departmentModels[] = Department::create([
                'company_id' => $company->id,
                'name' => $department['name'],
                'description' => $department['description'],
            ]);
        }

        $slaMinutes = [
            'low' => ['first' => 240, 'resolution' => 1440],
            'medium' => ['first' => 120, 'resolution' => 720],
            'high' => ['first' => 30, 'resolution' => 240],
            'critical' => ['first' => 15, 'resolution' => 120],
        ];

        $policies = [];
        foreach ($slaMinutes as $priority => $minutes) {
            $policies[$priority] = SlaPolicy::create([
                'company_id' => $company->id,
                'priority' => $priority,
                'first_response_minutes' => $minutes['first'],
                'resolution_minutes' => $minutes['resolution'],
            ]);
        }

        foreach ($tickets as $definition) {
            $priority = $definition['priority'];
            $policy = $policies[$priority];
            $createdAt = $definition['overdue']
                ? now()->subDays(2 + ($this->ticketCounter % 5))
                : now()->subMinutes(5 + ($this->ticketCounter % 90));

            $firstResponseDueAt = $createdAt->copy()->addMinutes($policy->first_response_minutes);
            $resolutionDueAt = $createdAt->copy()->addMinutes($policy->resolution_minutes);
            $isResolved = in_array($definition['status'], ['resolved', 'closed'], true);

            $ticket = Ticket::create([
                'company_id' => $company->id,
                'department_id' => $departmentModels[$definition['department']]->id,
                'customer_id' => $customers[$definition['customer']]->id,
                'assigned_agent_id' => $agents[$definition['agent']]->id,
                'ticket_number' => sprintf('TCK-%05d', $this->ticketCounter++),
                'subject' => $definition['subject'],
                'status' => $definition['status'],
                'priority' => $priority,
                'ai_summary' => $definition['summary'],
                'ai_sentiment' => $definition['sentiment'],
                'first_response_due_at' => $firstResponseDueAt,
                'resolution_due_at' => $resolutionDueAt,
                'resolved_at' => $isResolved
                    ? $createdAt->copy()->addMinutes((int) ($policy->resolution_minutes * 0.7))
                    : null,
                'created_at' => $createdAt,
                'updated_at' => $firstResponseDueAt,
            ]);

            $customer = $customers[$definition['customer']];
            $agent = $agents[$definition['agent']];

            $this->createMessage($ticket, $customer, $this->initialBody($definition['subject']), $createdAt);

            $agentReplyAt = $definition['overdue']
                ? $firstResponseDueAt->copy()->addMinutes(20)
                : $createdAt->copy()->addMinutes(max(5, (int) ($policy->first_response_minutes * 0.6)));
            $this->createMessage($ticket, $agent, $this->agentBody($definition['subject']), $agentReplyAt);

            if ($definition['overdue']) {
                $this->createMessage(
                    $ticket,
                    $customer,
                    'This is now overdue. Please provide an update as soon as possible.',
                    $firstResponseDueAt->copy()->addMinutes(60),
                );
            }

            if ($this->ticketCounter % 3 === 0) {
                $this->createMessage(
                    $ticket,
                    $agent,
                    'Internal note: escalated to the on-call engineer and linked to the incident tracker.',
                    $createdAt->copy()->addMinutes(45),
                    true,
                );
            }

            if ($isResolved) {
                $this->createMessage(
                    $ticket,
                    $agent,
                    'The issue has been resolved. Please confirm everything looks correct on your side.',
                    $ticket->resolved_at,
                );
            }
        }
    }

    private function createUser(int $companyId, string $name, string $email, string $role): User
    {
        $user = User::create([
            'company_id' => $companyId,
            'name' => $name,
            'email' => $email,
            'email_verified_at' => now(),
            'password' => Hash::make('password'),
            'is_online' => (bool) random_int(0, 1),
        ]);
        $user->assignRole($role);

        return $user;
    }

    private function createMessage(
        Ticket $ticket,
        User $user,
        string $body,
        Carbon $timestamp,
        bool $internalNote = false,
    ): void {
        TicketMessage::create([
            'company_id' => $ticket->company_id,
            'ticket_id' => $ticket->id,
            'user_id' => $user->id,
            'body' => $body,
            'is_internal_note' => $internalNote,
            'attachments' => null,
            'created_at' => $timestamp,
            'updated_at' => $timestamp,
        ]);
    }

    private function initialBody(string $subject): string
    {
        return "Hello, I am experiencing an issue with: {$subject}. Could you please look into this and advise on the next steps?";
    }

    private function agentBody(string $subject): string
    {
        return "Thanks for reaching out. We have received your report regarding \"{$subject}\" and are investigating it now. I will follow up shortly with our findings.";
    }

    private function acmeTickets(): array
    {
        return [
            ['subject' => 'Single sign-on (SSO) login failing for all employees', 'priority' => 'critical', 'status' => 'in_progress', 'sentiment' => 'frustrated', 'summary' => 'SAML SSO authentication is failing for the entire organisation after an identity provider certificate change; users cannot access the platform.', 'overdue' => true, 'department' => 0, 'customer' => 0, 'agent' => 0],
            ['subject' => 'API rate limit errors during peak traffic', 'priority' => 'high', 'status' => 'in_progress', 'sentiment' => 'urgent', 'summary' => 'Customer integration is receiving HTTP 429 responses during business hours despite being on the Pro plan.', 'overdue' => true, 'department' => 0, 'customer' => 1, 'agent' => 1],
            ['subject' => 'Invoice charged twice for annual plan', 'priority' => 'high', 'status' => 'open', 'sentiment' => 'frustrated', 'summary' => 'Duplicate charge appeared on the company card for the annual subscription renewal; refund requested.', 'overdue' => false, 'department' => 1, 'customer' => 2, 'agent' => 0],
            ['subject' => 'Unable to export reports to CSV', 'priority' => 'medium', 'status' => 'in_progress', 'sentiment' => 'neutral', 'summary' => 'CSV export button returns an empty file for reports with more than 10,000 rows.', 'overdue' => false, 'department' => 2, 'customer' => 0, 'agent' => 1],
            ['subject' => 'Dashboard loading slowly after latest release', 'priority' => 'medium', 'status' => 'open', 'sentiment' => 'neutral', 'summary' => 'Analytics dashboard takes over 30 seconds to load since the most recent product release.', 'overdue' => false, 'department' => 0, 'customer' => 1, 'agent' => 0],
            ['subject' => 'Webhook deliveries silently failing', 'priority' => 'critical', 'status' => 'in_progress', 'sentiment' => 'urgent', 'summary' => 'Outbound webhooks are not being delivered and the delivery log shows no attempts or errors.', 'overdue' => true, 'department' => 0, 'customer' => 2, 'agent' => 1],
            ['subject' => 'Need help adding new team members', 'priority' => 'low', 'status' => 'resolved', 'sentiment' => 'positive', 'summary' => 'Customer needed guidance on inviting additional users under their Pro plan seat allocation.', 'overdue' => false, 'department' => 1, 'customer' => 2, 'agent' => 0],
            ['subject' => 'Webhook retry policy documentation unclear', 'priority' => 'low', 'status' => 'closed', 'sentiment' => 'neutral', 'summary' => 'Documentation did not clearly explain the webhook retry schedule and maximum attempts.', 'overdue' => false, 'department' => 2, 'customer' => 1, 'agent' => 1],
            ['subject' => 'Data retention configuration question', 'priority' => 'low', 'status' => 'resolved', 'sentiment' => 'neutral', 'summary' => 'Customer asked how to configure a custom retention period for archived tickets.', 'overdue' => false, 'department' => 1, 'customer' => 0, 'agent' => 0],
            ['subject' => 'Mobile app crashes on iOS 18', 'priority' => 'high', 'status' => 'open', 'sentiment' => 'frustrated', 'summary' => 'iOS app crashes immediately on launch after upgrading to iOS 18; affects several field technicians.', 'overdue' => true, 'department' => 2, 'customer' => 1, 'agent' => 1],
            ['subject' => 'Billing address update not reflecting on invoice', 'priority' => 'medium', 'status' => 'in_progress', 'sentiment' => 'neutral', 'summary' => 'Updated billing address is saved in the portal but old address still appears on newly generated invoices.', 'overdue' => false, 'department' => 1, 'customer' => 2, 'agent' => 0],
            ['subject' => 'SAML certificate rotation guidance', 'priority' => 'medium', 'status' => 'resolved', 'sentiment' => 'positive', 'summary' => 'Customer required step-by-step instructions to rotate their SAML signing certificate without downtime.', 'overdue' => false, 'department' => 0, 'customer' => 0, 'agent' => 1],
            ['subject' => 'Unexpected downtime during maintenance window', 'priority' => 'critical', 'status' => 'closed', 'sentiment' => 'frustrated', 'summary' => 'Scheduled maintenance caused unscheduled downtime exceeding the agreed maintenance window.', 'overdue' => true, 'department' => 0, 'customer' => 1, 'agent' => 0],
            ['subject' => 'Custom domain SSL verification stuck', 'priority' => 'high', 'status' => 'in_progress', 'sentiment' => 'urgent', 'summary' => 'Custom domain SSL certificate verification has been pending for over 24 hours with no progress.', 'overdue' => true, 'department' => 2, 'customer' => 2, 'agent' => 1],
            ['subject' => 'Request for sandbox environment access', 'priority' => 'low', 'status' => 'resolved', 'sentiment' => 'positive', 'summary' => 'Customer requested access to a sandbox environment for integration testing.', 'overdue' => false, 'department' => 1, 'customer' => 0, 'agent' => 0],
        ];
    }

    private function nexusTickets(): array
    {
        return [
            ['subject' => 'Order #NX-4821 marked delivered but not received', 'priority' => 'high', 'status' => 'open', 'sentiment' => 'frustrated', 'summary' => 'Order shows as delivered in tracking but customer has not received the parcel; carrier investigation requested.', 'overdue' => true, 'department' => 1, 'customer' => 0, 'agent' => 0],
            ['subject' => 'Refund not appearing on card statement', 'priority' => 'high', 'status' => 'in_progress', 'sentiment' => 'frustrated', 'summary' => 'Approved refund has not been credited to the customer card after 10 business days.', 'overdue' => true, 'department' => 2, 'customer' => 1, 'agent' => 1],
            ['subject' => 'Checkout page returns 500 during flash sale', 'priority' => 'critical', 'status' => 'open', 'sentiment' => 'urgent', 'summary' => 'Checkout is returning HTTP 500 errors during a flash sale, blocking all purchases.', 'overdue' => true, 'department' => 0, 'customer' => 2, 'agent' => 0],
            ['subject' => 'Wrong item shipped in order #NX-4790', 'priority' => 'medium', 'status' => 'in_progress', 'sentiment' => 'neutral', 'summary' => 'Customer received a different item than ordered; replacement and return label requested.', 'overdue' => false, 'department' => 1, 'customer' => 0, 'agent' => 1],
            ['subject' => 'Loyalty points missing after purchase', 'priority' => 'low', 'status' => 'resolved', 'sentiment' => 'neutral', 'summary' => 'Loyalty points were not credited for a completed purchase and have now been manually added.', 'overdue' => false, 'department' => 0, 'customer' => 1, 'agent' => 0],
            ['subject' => 'Unable to apply discount code at checkout', 'priority' => 'medium', 'status' => 'open', 'sentiment' => 'neutral', 'summary' => 'Promo code is rejected at checkout despite meeting the minimum spend requirement.', 'overdue' => false, 'department' => 0, 'customer' => 2, 'agent' => 1],
            ['subject' => 'Return label generation failing', 'priority' => 'medium', 'status' => 'in_progress', 'sentiment' => 'frustrated', 'summary' => 'Returns portal fails to generate a shipping label for a prepaid return.', 'overdue' => false, 'department' => 2, 'customer' => 0, 'agent' => 0],
            ['subject' => 'Product images not loading on category pages', 'priority' => 'low', 'status' => 'closed', 'sentiment' => 'neutral', 'summary' => 'Category pages display placeholder images for several products after an image CDN change.', 'overdue' => false, 'department' => 0, 'customer' => 1, 'agent' => 1],
            ['subject' => 'Damaged packaging on arrival', 'priority' => 'low', 'status' => 'resolved', 'sentiment' => 'neutral', 'summary' => 'Parcel arrived with damaged outer packaging; contents were intact and a note was added to the account.', 'overdue' => false, 'department' => 1, 'customer' => 2, 'agent' => 0],
            ['subject' => 'Gift card balance shows zero after redemption', 'priority' => 'high', 'status' => 'open', 'sentiment' => 'urgent', 'summary' => 'Gift card balance was reset to zero after being applied to an order, with remaining funds unaccounted for.', 'overdue' => true, 'department' => 2, 'customer' => 1, 'agent' => 1],
            ['subject' => 'Subscription box skipped without request', 'priority' => 'medium', 'status' => 'in_progress', 'sentiment' => 'frustrated', 'summary' => 'Monthly subscription box was skipped automatically without a request from the customer.', 'overdue' => false, 'department' => 1, 'customer' => 0, 'agent' => 0],
            ['subject' => 'Track order page stuck on processing', 'priority' => 'medium', 'status' => 'open', 'sentiment' => 'neutral', 'summary' => 'Order tracking page has shown "processing" for several days with no carrier scan updates.', 'overdue' => false, 'department' => 1, 'customer' => 2, 'agent' => 1],
            ['subject' => 'Price mismatch between product page and cart', 'priority' => 'high', 'status' => 'resolved', 'sentiment' => 'frustrated', 'summary' => 'Product page showed a lower price than the cart; price cache was cleared and the customer was charged the lower price.', 'overdue' => false, 'department' => 0, 'customer' => 0, 'agent' => 0],
            ['subject' => 'Request to change delivery address after dispatch', 'priority' => 'low', 'status' => 'closed', 'sentiment' => 'neutral', 'summary' => 'Customer requested a delivery address change after dispatch; carrier redirect was processed successfully.', 'overdue' => false, 'department' => 1, 'customer' => 1, 'agent' => 1],
            ['subject' => 'Bulk order invoice required for accounting', 'priority' => 'low', 'status' => 'resolved', 'sentiment' => 'positive', 'summary' => 'Customer requested a consolidated VAT invoice for a bulk order, which has been issued.', 'overdue' => false, 'department' => 2, 'customer' => 2, 'agent' => 0],
        ];
    }
}
