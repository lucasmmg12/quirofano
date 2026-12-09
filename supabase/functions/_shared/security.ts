import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const ALLOWED_ORIGIN_PATTERNS: RegExp[] = [
    /^https:\/\/(www\.)?sanatorioargentino\.app$/i,
    /^https:\/\/([a-z0-9-]+\.)*sanatorioargentino\.com\.ar$/i,
    /^https:\/\/video\.itsanarg\.com\.ar$/i,
    /^https:\/\/[a-z0-9-]+\.vercel\.app$/i,
    /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i,
    /^http:\/\/128\.223\.\d{1,3}\.\d{1,3}(:\d+)?$/,
];

const STRICT_APP_ORIGIN_PATTERNS: RegExp[] = [
    /^https:\/\/(www\.)?sanatorioargentino\.app$/i,
    /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i,
    /^http:\/\/128\.223\.\d{1,3}\.\d{1,3}(:\d+)?$/,
];

export function isAllowedOrigin(origin: string | null): boolean {
    if (!origin) return false;
    return ALLOWED_ORIGIN_PATTERNS.some((re) => re.test(origin.trim()));
}

export function isStrictAppOrigin(origin: string | null): boolean {
    if (!origin) return false;
    return STRICT_APP_ORIGIN_PATTERNS.some((re) => re.test(origin.trim()));
}

export function buildCorsHeaders(req: Request, methods = 'POST, OPTIONS'): Record<string, string> {
    const origin = req.headers.get('origin');
    const allowedOrigin = isAllowedOrigin(origin) ? (origin as string) : 'https://sanatorioargentino.app';
    return {
        'Access-Control-Allow-Origin': allowedOrigin,
        'Vary': 'Origin',
        'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-session-token, x-device-token',
        'Access-Control-Allow-Methods': methods,
    };
}

export async function verifyEdgeAuth(
    req: Request,
    options: { allowTrustedOriginFallback?: boolean } = {}
): Promise<{ ok: boolean; via?: string; error?: string }> {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';

    // 1. Llamadas internas server-to-server con service_role
    const authHeader = req.headers.get('authorization') || '';
    const bearer = authHeader.replace(/^Bearer\s+/i, '').trim();
    if (serviceRoleKey && bearer && bearer === serviceRoleKey) {
        return { ok: true, via: 'service_role' };
    }

    // 2. Validación de sesión activa vía x-session-token
    const sessionToken = (req.headers.get('x-session-token') || '').trim();
    if (sessionToken.length >= 16 && supabaseUrl && serviceRoleKey) {
        try {
            const admin = createClient(supabaseUrl, serviceRoleKey);
            const { data: u1 } = await admin
                .from('admqui_usuarios')
                .select('id')
                .eq('active_session_token', sessionToken)
                .eq('activo', true)
                .limit(1)
                .maybeSingle();
            if (u1?.id) return { ok: true, via: 'admqui_session' };

            const { data: u2 } = await admin
                .from('users')
                .select('id')
                .eq('active_session_token', sessionToken)
                .eq('activo', true)
                .limit(1)
                .maybeSingle();
            if (u2?.id) return { ok: true, via: 'users_session' };
        } catch (err) {
            console.error('[edge-security] Error validando sesión:', err);
        }
        return { ok: false, error: 'Token de sesión inválido o expirado.' };
    }

    // 3. Fallback temporal de transición solo para pestañas abiertas en sanatorioargentino.app
    if (options.allowTrustedOriginFallback) {
        const origin = req.headers.get('origin');
        if (isStrictAppOrigin(origin)) {
            return { ok: true, via: 'trusted_origin_transition' };
        }
    }

    return { ok: false, error: 'Acceso denegado: se requiere sesión autenticada de Sistema ADM-QUI.' };
}
