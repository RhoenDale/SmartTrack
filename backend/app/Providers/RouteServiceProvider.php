<?php

namespace App\Providers;

use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Foundation\Support\Providers\RouteServiceProvider as ServiceProvider;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Facades\Route;

class RouteServiceProvider extends ServiceProvider
{
    public const HOME = '/home';

    public function boot(): void
    {
        RateLimiter::for('api', function (Request $request) {
            $actor = $request->attributes->get('auth_user');
            $key = is_array($actor) && !empty($actor['id'])
                ? 'user:' . $actor['id']
                : 'ip:' . $request->ip();
            return Limit::perMinute(120)->by($key);
        });

        RateLimiter::for('login', function (Request $request) {
            $payload = json_decode((string)$request->getContent(), true);
            $email = is_array($payload) && is_string($payload['email'] ?? null)
                ? strtolower(trim($payload['email']))
                : '';

            return [
                Limit::perMinute(5)->by('login-acct:' . $email . '|' . $request->ip())->response(function () {
                    return response()->json([
                        'error' => 'Too many login attempts. Please wait a minute and try again.',
                    ], 429);
                }),
                Limit::perMinute(20)->by('login-ip:' . $request->ip())->response(function () {
                    return response()->json([
                        'error' => 'Too many login attempts from this network. Please try again later.',
                    ], 429);
                }),
            ];
        });

        RateLimiter::for('backup', function (Request $request) {
            $actor = $request->attributes->get('auth_user');
            $key = is_array($actor) && !empty($actor['id'])
                ? 'backup:' . $actor['id']
                : 'backup-ip:' . $request->ip();
            return Limit::perMinute(10)->by($key);
        });

        $this->routes(function () {
            Route::middleware('api')
                ->prefix('api')
                ->group(base_path('routes/api.php'));

            Route::middleware('web')
                ->group(base_path('routes/web.php'));
        });
    }
}
