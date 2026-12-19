<?php

declare(strict_types=1);

namespace Database\Seeders;

use Illuminate\Database\Seeder;
use Spatie\Permission\Models\Permission;
use Spatie\Permission\Models\Role;
use Spatie\Permission\PermissionRegistrar;

class RolesAndPermissionsSeeder extends Seeder
{
    /**
     * Seed the application's roles and permissions.
     */
    public function run(): void
    {
        app(PermissionRegistrar::class)->forgetCachedPermissions();

        $permissions = [
            'view tickets',
            'create tickets',
            'update tickets',
            'delete tickets',
            'manage departments',
            'manage sla policies',
            'manage users',
            'view reports',
        ];

        foreach ($permissions as $permission) {
            Permission::firstOrCreate(['name' => $permission, 'guard_name' => 'web']);
        }

        $superAdmin = Role::firstOrCreate(['name' => 'SuperAdmin', 'guard_name' => 'web']);
        $companyAdmin = Role::firstOrCreate(['name' => 'CompanyAdmin', 'guard_name' => 'web']);
        $supportAgent = Role::firstOrCreate(['name' => 'SupportAgent', 'guard_name' => 'web']);
        $customer = Role::firstOrCreate(['name' => 'Customer', 'guard_name' => 'web']);

        $superAdmin->syncPermissions(Permission::all());
        $companyAdmin->syncPermissions($permissions);
        $supportAgent->syncPermissions([
            'view tickets',
            'create tickets',
            'update tickets',
            'view reports',
        ]);
        $customer->syncPermissions(['view tickets', 'create tickets']);
    }
}
