/**
 * _shared/requireAdmquiSession.ts
 * Guard reutilizable de sesión ADM-QUI y CORS estricto para Edge Functions internas.
 */
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.48.1';

export const ALLOWED_ORIGINS = [
    'https://quirofano.vercel.app',
    'https://sanatorioargentino.app',
    'https://www.sanatorioargentino.app',
    'https://mi.sanatorioargentino.com.ar',
    'http://localhost:5173',
    'http://localhost:3000',
];

export function getStrictCorsHeaders(req: Request, methods = 'POST, OPTIONS'): Record<string, string> {
    const origin = req.headers.get('origin') || '';
    const allowed = ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
    return {
        'Access-Control-Allow-Origin': allowed,
        'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-session-token, x-device-token',
        'Access-Control-Allow-Methods': methods,
        'Vary': 'Origin',
        'X-Content-Type-Options': 'nosniff',
    };
}

/**
 * Valida que el request provenga de:
 *  a) Una llamada interna server-to-server con SUPABASE_SERVICE_ROLE_KEY en Authorization, o
 *  b) Un usuario ADM-QUI autenticado con header `x-session-token` activo en `user_sessions`.
 */
export async function requireAdmquiSession(req: Request): Promise<{ ok: boolean; isServiceRole?: boolean; userId?: string; error?: string }> {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';

    // 1. Permitir llamadas internas autenticadas con service_role
    const authHeader = req.headers.get('authorization') || '';
    if (serviceRoleKey && authHeader === `Bearer ${serviceRoleKey}`) {
        return { ok: true, isServiceRole: true };
    }

    // 2. Validar x-session-token contra user_sessions
    const sessionToken = (req.headers.get('x-session-token') || '').trim();
    if (!sessionToken || sessionToken.length < 16) {
        return { ok: false, error: 'Sesión ADM-QUI requerida (x-session-token faltante).' };
    }

    if (!supabaseUrl || !serviceRoleKey) {
        return { ok: false, error: 'Configuración de servidor incompleta.' };
    }

    const admin = createClient(supabaseUrl, serviceRoleKey);
    const nowIso = new Date().toISOString();
    const { data, error } = await admin
        .from('user_sessions')
        .select('id, user_id, expires_at, revoked_at')
        .eq('session_token', sessionToken)
        .is('revoked_at', null)
        .gt('expires_at', nowIso)
        .maybeSingle();

    if (error || !data) {
        return { ok: false, error: 'Sesión ADM-QUI inválida o expirada.' };
    }

    return { ok: true, userId: String(data.user_id || '') };
}
