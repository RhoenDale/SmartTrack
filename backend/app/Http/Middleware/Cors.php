<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;

class Cors
{
    private array $defaultAllowed = [
        'http://localhost:5173',
        'http://127.0.0.1:5173',
        'http://localhost',
        'http://localhost:80',
        'http://127.0.0.1',
        'http://127.0.0.1:80',
        'https://localhost',
        'https://127.0.0.1',
    ];

    private function isOriginAllowed(Request $request, string $origin): bool
    {
        if ($origin === '') {
            return false;
        }

        // Allow Electron file:// renderer origins (Chromium sends "null" or "file://")
        if ($origin === 'null' || str_starts_with($origin, 'file://')) {
            return true;
        }

        // Always allow exact same-origin requests (supports any deployed domain)
        $sameOrigin = $request->getSchemeAndHttpHost();
        if ($origin === $sameOrigin) {
            return true;
        }

        // Allow local LAN development origins and Cloudflare quick tunnels
        if (preg_match('#^https?://(10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})(:\d+)?$#i', $origin)) {
            return true;
        }
        if (preg_match('#^https://[a-z0-9-]+\.trycloudflare\.com$#i', $origin)) {
            return true;
        }

        $allowed = $this->defaultAllowed;
        $extra = trim((string) env('CORS_ALLOWED_ORIGINS', ''));
        if ($extra !== '') {
            foreach (explode(',', $extra) as $item) {
                $item = rtrim(trim($item), '/');
                if ($item !== '') {
                    $allowed[] = $item;
                }
            }
        }

        return in_array(rtrim($origin, '/'), $allowed, true);
    }

    public function handle(Request $request, Closure $next): mixed
    {
        $origin = trim((string) $request->header('Origin', ''));
        $originAllowed = $this->isOriginAllowed($request, $origin);

        if ($request->getMethod() === 'OPTIONS') {
            if ($origin !== '' && !$originAllowed) {
                return response()->json(['error' => 'Origin not allowed.'], 403);
            }

            $preflight = response('', 204)
                ->header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS')
                ->header('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With, X-Active-Role')
                ->header('Access-Control-Max-Age', '86400')
                ->header('Vary', 'Origin');

            if ($originAllowed) {
                $preflight->headers->set('Access-Control-Allow-Origin', $origin);
                $preflight->headers->set('Access-Control-Allow-Credentials', 'true');
            }

            return $preflight;
        }

        $response = $next($request);

        if ($originAllowed) {
            $response->headers->set('Access-Control-Allow-Origin', $origin);
            $response->headers->set('Access-Control-Allow-Credentials', 'true');
            $response->headers->set('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
            $response->headers->set('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With, X-Active-Role');
            $response->headers->set('Access-Control-Expose-Headers', 'Content-Disposition');
        }
        $response->headers->set('Vary', 'Origin');

        // Defensive security headers on every API response
        $response->headers->set('X-Content-Type-Options', 'nosniff');
        $response->headers->set('X-Frame-Options', 'DENY');
        $response->headers->set('Referrer-Policy', 'strict-origin-when-cross-origin');
        if (!$response->headers->has('Content-Disposition')) {
            $response->headers->set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
            $response->headers->set('Pragma', 'no-cache');
        }

        return $response;
    }
}
