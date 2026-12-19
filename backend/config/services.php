<?php

return [

    /*
    |--------------------------------------------------------------------------
    | Third Party Services
    |--------------------------------------------------------------------------
    |
    | This file is for storing the credentials for third party services such
    | as Resend, Postmark, AWS, and more. This file provides the de facto
    | location for this type of information, allowing packages to have
    | a conventional file to locate the various service credentials.
    |
    */

    'postmark' => [
        'key' => env('POSTMARK_API_KEY'),
    ],

    'resend' => [
        'key' => env('RESEND_API_KEY'),
    ],

    'ses' => [
        'key' => env('AWS_ACCESS_KEY_ID'),
        'secret' => env('AWS_SECRET_ACCESS_KEY'),
        'region' => env('AWS_DEFAULT_REGION', 'us-east-1'),
    ],

    'slack' => [
        'notifications' => [
            'bot_user_oauth_token' => env('SLACK_BOT_USER_OAUTH_TOKEN'),
            'channel' => env('SLACK_BOT_USER_DEFAULT_CHANNEL'),
        ],
    ],

    'gemini' => [
        'key' => env('GEMINI_API_KEY'),
        'model' => env('GEMINI_MODEL', 'gemini-2.0-flash'),
        'base_url' => env('GEMINI_BASE_URL', 'https://generativelanguage.googleapis.com/v1beta'),
        'timeout' => (int) env('GEMINI_TIMEOUT', 15),
        'connect_timeout' => (int) env('GEMINI_CONNECT_TIMEOUT', 5),
        'requests_per_minute' => (int) env('GEMINI_REQUESTS_PER_MINUTE', 10),
        'queue_connection' => env('GEMINI_QUEUE_CONNECTION', 'redis'),
        'queue' => env('GEMINI_QUEUE', 'triage'),
    ],

    'stripe' => [
        'webhook_secret' => env('STRIPE_WEBHOOK_SECRET'),
        'webhook_tolerance' => (int) env('STRIPE_WEBHOOK_TOLERANCE', 300),
        'plans' => [
            'free' => env('STRIPE_PRICE_FREE', 'price_free'),
            'pro' => env('STRIPE_PRICE_PRO', 'price_pro'),
            'enterprise' => env('STRIPE_PRICE_ENTERPRISE', 'price_enterprise'),
        ],
    ],

    'razorpay' => [
        'webhook_secret' => env('RAZORPAY_WEBHOOK_SECRET'),
        'plans' => [
            'free' => env('RAZORPAY_PLAN_FREE', 'plan_free'),
            'pro' => env('RAZORPAY_PLAN_PRO', 'plan_pro'),
            'enterprise' => env('RAZORPAY_PLAN_ENTERPRISE', 'plan_enterprise'),
        ],
    ],

];
