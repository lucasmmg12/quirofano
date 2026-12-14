import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.48.1';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';

const ALLOWED_ORIGINS = [
    'https://sanatorioargentino.app',
    'https://www.sanatorioargentino.app',
    'https://quirofano.vercel.app',
    'https://mi.sanatorioargentino.com.ar',
    'http://localhost:5173',
    'http://localhost:3000',
];

function getCorsHeaders(req: Request): Record<string, string> {
    const origin = req.headers.get('origin') || '';
    const allowed = ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
    return {
        'Access-Control-Allow-Origin': allowed,
        'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-portal-token',
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
        'Cache-Control': 'no-store, private',
        'X-Content-Type-Options': 'nosniff',
        'X-Robots-Tag': 'noindex, nofollow',
    };
}

async function sha256Hex(input: string): Promise<string> {
    const bytes = new TextEncoder().encode(input);
    const hash = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(hash)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

function generateSecureTokenHex(byteLen = 32): string {
    const arr = new Uint8Array(byteLen);
    crypto.getRandomValues(arr);
    return Array.from(arr).map((b) => b.toString(16).padStart(2, '0')).join('');
}

function generateOtp6(): string {
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    return String(100000 + (arr[0] % 900000));
}

function normalizePhoneArg(raw: string): string {
    const str = String(raw || '').trim();
    if (!str) return '';
    // Si SALUS trae múltiples teléfonos o texto (ej: "155810404 / 4211234" o "264-5810404-PACIENTE"),
    // probar cada bloque numérico y quedarse con el primer celular válido
    const segments = str.split(/[\/;|,]+/).map((s) => s.replace(/\D/g, '')).filter(Boolean);
    const candidates = segments.length > 0 ? segments : [str.replace(/\D/g, '')];

    for (let digits of candidates) {
        if (!digits) continue;
        if (digits.startsWith('00')) digits = digits.slice(2);
        if (digits.startsWith('0')) digits = digits.slice(1);

        // Formato internacional completo 549 + 10 dígitos
        if (digits.length === 13 && digits.startsWith('549')) return digits;
        // 54 + característica + 15 + número (ej: 54264155810404 -> 5492645810404)
        if (digits.length === 14 && digits.startsWith('54') && digits.slice(5, 7) === '15') {
            return `549${digits.slice(2, 5)}${digits.slice(7)}`;
        }
        // 54 + 10 dígitos sin el 9 (ej: 542645810404)
        if (digits.length === 12 && digits.startsWith('54') && !digits.startsWith('549')) {
            return `549${digits.slice(2)}`;
        }
        // Característica 3 dígitos + 15 + 7 dígitos (ej: 264155810404 -> 5492645810404)
        if (digits.length === 12 && digits.slice(3, 5) === '15') {
            return `549${digits.slice(0, 3)}${digits.slice(5)}`;
        }
        // Característica 2 dígitos (ej: 11) + 15 + 8 dígitos (ej: 111555551234 -> 5491155551234)
        if (digits.length === 12 && digits.slice(2, 4) === '15') {
            return `549${digits.slice(0, 2)}${digits.slice(4)}`;
        }
        // 10 dígitos nacionales (ej: 2645810404)
        if (digits.length === 10) return `549${digits}`;
        // Local San Juan con "15" adelante sin característica (ej: 155810404 -> 5492645810404)
        if (digits.length === 9 && digits.startsWith('15')) {
            return `549264${digits.slice(2)}`;
        }
        // Local San Juan 7 dígitos celular sin "15" ni "264" (ej: 5810404 -> 5492645810404)
        if (digits.length === 7 && /^[456]/.test(digits)) {
            return `549264${digits}`;
        }
        // Si ya tiene >= 10 dígitos en otro formato internacional
        if (digits.length >= 10) return digits;
    }

    return '';
}

function maskPhone(raw: string): string {
    const d = String(raw || '').replace(/\D/g, '');
    if (d.length < 4) return '****';
    return `***-***-${d.slice(-4)}`;
}

async function sendWhatsAppOtp(phone: string, message: string) {
    const res = await fetch(`${SUPABASE_URL}/functions/v1/send-whatsapp`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
        },
        body: JSON.stringify({
            number: normalizePhoneArg(phone),
            content: message,
            lineId: 'contact_center',
        }),
    });
    return res.ok;
}

async function auditLog(supabase: any, { actorType, actorRef, patientDni, action, metadata, ipHash, userAgent }: any) {
    try {
        await supabase.from('portal_audit_logs').insert({
            actor_type: actorType || 'patient',
            actor_ref: actorRef || null,
            patient_dni: patientDni || null,
            action,
            metadata: metadata || null,
            ip_hash: ipHash || null,
            user_agent: (userAgent || '').slice(0, 200),
        });
    } catch (_) { /* non-blocking */ }
}

async function findPatientWithSalusLiveFallback(supabase: any, dni: string) {
    const cleanDni = String(dni || '').replace(/\D/g, '');
    const { data: localPat } = await supabase
        .from('hospital_pacientes')
        .select('id_paciente, nhc, nombre, dni, telefono, email, coseguro, fecha_nacimiento, edad')
        .eq('dni', cleanDni)
        .maybeSingle();

    if (localPat) return localPat;

    // Si no está en hospital_pacientes, consultarlo en vivo en SALUS (:2450) vía puente salus_sync_requests
    const { data: reqRow } = await supabase
        .from('salus_sync_requests')
        .insert({
            mode: `portal_live:${cleanDni}`,
            status: 'pending',
            requested_at: new Date().toISOString(),
        })
        .select('id')
        .single();

    if (reqRow?.id) {
        const deadline = Date.now() + 7000;
        while (Date.now() < deadline) {
            await new Promise((r) => setTimeout(r, 450));
            const { data: check } = await supabase
                .from('salus_sync_requests')
                .select('status, results')
                .eq('id', reqRow.id)
                .maybeSingle();

            if (check?.status === 'completed' && check?.results?.found && check?.results?.patient) {
                const p = check.results.patient;
                return {
                    id_paciente: p.idSalus,
                    nhc: p.nhc || null,
                    nombre: p.nombre || '',
                    dni: String(p.dni || cleanDni).trim(),
                    telefono: p.telefono || null,
                    email: null,
                    coseguro: p.obraSocial || null,
                    fecha_nacimiento: p.fechaNacimiento || null,
                    edad: p.edad ?? null,
                };
            }
            if (check?.status === 'completed' || check?.status === 'error') break;
        }
    }
    return null;
}

async function getSessionAccount(supabase: any, req: Request) {
    const rawToken = req.headers.get('x-portal-token') || '';
    if (!rawToken || rawToken.length < 32) return null;
    const tokenHash = await sha256Hex(rawToken);
    const nowIso = new Date().toISOString();

    const { data: sess } = await supabase
        .from('portal_sessions')
        .select('id, account_id, expires_at, revoked_at')
        .eq('token_hash', tokenHash)
        .is('revoked_at', null)
        .gt('expires_at', nowIso)
        .maybeSingle();

    if (!sess) return null;

    await supabase.from('portal_sessions').update({ last_seen_at: nowIso }).eq('id', sess.id);

    const { data: account } = await supabase
        .from('portal_accounts')
        .select('*')
        .eq('id', sess.account_id)
        .eq('estado', 'active')
        .maybeSingle();

    if (!account) return null;
    return { session: sess, account };
}

Deno.serve(async (req) => {
    const cors = getCorsHeaders(req);
    if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });

    const json = (body: any, status = 200) =>
        new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

    try {
        const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
        const body = await req.json().catch(() => ({}));
        const action = String(body.action || '').trim();
        const ipRaw = req.headers.get('x-forwarded-for') || req.headers.get('cf-connecting-ip') || 'unknown';
        const ipHash = await sha256Hex(ipRaw.split(',')[0].trim());
        const userAgent = req.headers.get('user-agent') || '';

        // ── 1. REQUEST OTP (DNI -> WhatsApp registrado en SALUS) ──
        if (action === 'request_otp') {
            const dni = String(body.dni || '').replace(/\D/g, '');
            if (dni.length < 6 || dni.length > 9) {
                return json({ error: 'Ingresá un DNI válido sin puntos (7 u 8 dígitos).' }, 400);
            }

            // Rate limit: máximo 5 OTP por DNI en la última hora
            const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
            const { count: recentCount } = await supabase
                .from('portal_otp_codes')
                .select('id', { count: 'exact', head: true })
                .eq('dni', dni)
                .gte('created_at', oneHourAgo);

            if ((recentCount || 0) >= 5) {
                return json({ error: 'Alcanzaste el límite de códigos por hora. Intentá nuevamente en unos minutos.' }, 429);
            }

            const pat = await findPatientWithSalusLiveFallback(supabase, dni);

            if (!pat) {
                return json({ error: 'No encontramos ese DNI en el padrón de Sanatorio Argentino. Verificá el número o acercate a recepción.' }, 404);
            }

            const phoneToUse = normalizePhoneArg(pat.telefono || '');
            if (!phoneToUse || phoneToUse.length < 10) {
                return json({ error: 'Tu ficha no tiene un celular WhatsApp registrado en SALUS. Actualizalo en recepción o por Contact Center.' }, 422);
            }

            const otp = generateOtp6();
            const codeHash = await sha256Hex(`${dni}:${otp}:login`);
            const expiresAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();

            await supabase.from('portal_otp_codes').insert({
                dni,
                purpose: 'login',
                code_hash: codeHash,
                target_phone: phoneToUse,
                expires_at: expiresAt,
                ip_hash: ipHash,
            });

            const firstName = String(pat.nombre || '').split(',')[1]?.trim().split(' ')[0] || pat.nombre;
            const sent = await sendWhatsAppOtp(
                phoneToUse,
                `🔐 *Portal del Paciente — Sanatorio Argentino*\n\nHola ${firstName}, tu código de acceso seguro es:\n\n*${otp}*\n\n⏱️ Válido por 5 minutos. No compartas este código con nadie.`
            );

            await auditLog(supabase, {
                actorType: 'patient',
                actorRef: dni,
                patientDni: dni,
                action: 'otp_requested',
                metadata: { sent, maskedPhone: maskPhone(phoneToUse) },
                ipHash,
                userAgent,
            });

            if (!sent) {
                return json({ error: 'No pudimos enviar el código por WhatsApp en este momento. Reintentá en unos segundos.' }, 502);
            }

            return json({
                ok: true,
                maskedPhone: maskPhone(phoneToUse),
                expiresInSeconds: 300,
            });
        }

        // ── 2. VERIFY OTP -> CREA SESIÓN SEGURA 256-BIT ──
        if (action === 'verify_otp') {
            const dni = String(body.dni || '').replace(/\D/g, '');
            const code = String(body.code || '').replace(/\D/g, '');
            if (!dni || code.length !== 6) {
                return json({ error: 'Ingresá el código de 6 dígitos.' }, 400);
            }

            const nowIso = new Date().toISOString();
            const { data: otpRow } = await supabase
                .from('portal_otp_codes')
                .select('*')
                .eq('dni', dni)
                .eq('purpose', 'login')
                .is('consumed_at', null)
                .gt('expires_at', nowIso)
                .order('created_at', { ascending: false })
                .limit(1)
                .maybeSingle();

            if (!otpRow) {
                return json({ error: 'El código venció o no existe. Solicitá uno nuevo.' }, 401);
            }
            if (otpRow.attempts >= otpRow.max_attempts) {
                return json({ error: 'Superaste los 3 intentos permitidos. Solicitá un nuevo código.' }, 429);
            }

            const expectedHash = await sha256Hex(`${dni}:${code}:login`);
            if (expectedHash !== otpRow.code_hash) {
                await supabase.from('portal_otp_codes').update({ attempts: otpRow.attempts + 1 }).eq('id', otpRow.id);
                await auditLog(supabase, { actorType: 'patient', actorRef: dni, patientDni: dni, action: 'otp_failed', ipHash, userAgent });
                return json({ error: `Código incorrecto. Te quedan ${Math.max(0, otpRow.max_attempts - (otpRow.attempts + 1))} intentos.` }, 401);
            }

            // Consumir OTP
            await supabase.from('portal_otp_codes').update({ consumed_at: nowIso }).eq('id', otpRow.id);

            const { data: pat } = await supabase
                .from('hospital_pacientes')
                .select('id_paciente, nhc, nombre, dni, telefono, email, coseguro, fecha_nacimiento')
                .eq('dni', dni)
                .maybeSingle();

            // Upsert cuenta titular
            const { data: account, error: accErr } = await supabase
                .from('portal_accounts')
                .upsert({
                    dni,
                    id_paciente_salus: pat?.id_paciente || null,
                    nhc: pat?.nhc || null,
                    nombre_completo: pat?.nombre || `DNI ${dni}`,
                    telefono_verificado: otpRow.target_phone || normalizePhoneArg(pat?.telefono || ''),
                    email: pat?.email || null,
                    obra_social: pat?.coseguro || null,
                    fecha_nacimiento: pat?.fecha_nacimiento || null,
                    last_login_at: nowIso,
                    updated_at: nowIso,
                }, { onConflict: 'dni' })
                .select('*')
                .single();

            if (accErr || !account) {
                return json({ error: 'Error creando cuenta del portal.' }, 500);
            }

            // Crear sesión opaca 256-bit (TTL 24h)
            const rawToken = generateSecureTokenHex(32);
            const tokenHash = await sha256Hex(rawToken);
            const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

            await supabase.from('portal_sessions').insert({
                account_id: account.id,
                token_hash: tokenHash,
                device_label: String(body.deviceLabel || 'Navegador Web').slice(0, 80),
                ip_hash: ipHash,
                expires_at: expiresAt,
            });

            const { data: familyLinks } = await supabase
                .from('portal_family_links')
                .select('*')
                .eq('titular_account_id', account.id)
                .neq('status', 'revoked')
                .order('created_at', { ascending: true });

            await auditLog(supabase, {
                actorType: 'patient',
                actorRef: account.id,
                patientDni: dni,
                action: 'login_success',
                ipHash,
                userAgent,
            });

            return json({
                ok: true,
                sessionToken: rawToken,
                account,
                familyLinks: familyLinks || [],
            });
        }

        // ── ACCIONES AUTENTICADAS ──
        const auth = await getSessionAccount(supabase, req);
        if (!auth) {
            return json({ error: 'Sesión inválida o expirada. Volvé a iniciar sesión.' }, 401);
        }
        const { session, account } = auth;

        if (action === 'me') {
            const { data: familyLinks } = await supabase
                .from('portal_family_links')
                .select('*')
                .eq('titular_account_id', account.id)
                .neq('status', 'revoked')
                .order('created_at', { ascending: true });
            return json({ ok: true, account, familyLinks: familyLinks || [] });
        }

        if (action === 'logout') {
            await supabase.from('portal_sessions').update({ revoked_at: new Date().toISOString() }).eq('id', session.id);
            await auditLog(supabase, { actorType: 'patient', actorRef: account.id, patientDni: account.dni, action: 'logout', ipHash, userAgent });
            return json({ ok: true });
        }

        if (action === 'logout_all') {
            await supabase.from('portal_sessions').update({ revoked_at: new Date().toISOString() }).eq('account_id', account.id).is('revoked_at', null);
            await auditLog(supabase, { actorType: 'patient', actorRef: account.id, patientDni: account.dni, action: 'logout_all', ipHash, userAgent });
            return json({ ok: true });
        }

        if (action === 'update_profile') {
            const patch: any = { updated_at: new Date().toISOString() };
            if (body.grupo_sanguineo !== undefined) patch.grupo_sanguineo = String(body.grupo_sanguineo || '').slice(0, 10) || null;
            if (body.alergias_declaradas !== undefined) patch.alergias_declaradas = String(body.alergias_declaradas || '').slice(0, 500) || null;
            if (body.medicacion_habitual !== undefined) patch.medicacion_habitual = String(body.medicacion_habitual || '').slice(0, 500) || null;
            if (body.contacto_emergencia_nombre !== undefined) patch.contacto_emergencia_nombre = String(body.contacto_emergencia_nombre || '').slice(0, 120) || null;
            if (body.contacto_emergencia_tel !== undefined) patch.contacto_emergencia_tel = String(body.contacto_emergencia_tel || '').slice(0, 40) || null;

            const { data: updated } = await supabase
                .from('portal_accounts')
                .update(patch)
                .eq('id', account.id)
                .select('*')
                .single();

            await auditLog(supabase, { actorType: 'patient', actorRef: account.id, patientDni: account.dni, action: 'profile_updated', ipHash, userAgent });
            return json({ ok: true, account: updated });
        }

        // ── CONSENTIMIENTO INFORMADO DIGITAL (LEY 25.326 ART. 5, 6 Y 7 + RES. AAIP 240/2022) ──
        if (action === 'accept_privacy_consent') {
            const version = String(body.version || 'v1.0-2026').slice(0, 32);
            const acceptedAt = new Date().toISOString();
            const { data: updated, error: updErr } = await supabase
                .from('portal_accounts')
                .update({
                    privacy_consent_version: version,
                    privacy_consent_accepted_at: acceptedAt,
                    privacy_consent_ip_hash: ipHash,
                })
                .eq('id', account.id)
                .select('*')
                .single();

            if (updErr) return json({ error: updErr.message }, 500);

            await auditLog(supabase, {
                actorType: 'patient',
                actorRef: account.id,
                patientDni: account.dni,
                action: 'privacy_consent_accepted',
                metadata: { version, acceptedAt },
                ipHash,
                userAgent,
            });
            return json({ ok: true, account: updated });
        }

        // ── NÚCLEO FAMILIAR: ASOCIAR FAMILIAR (MENOR DIRECTO O ADULTO CON OTP CONSENTIMIENTO) ──
        if (action === 'add_family_request') {
            const famDni = String(body.familiar_dni || '').replace(/\D/g, '');
            const parentesco = String(body.parentesco || 'Familiar').trim().slice(0, 40);
            const esMenor = Boolean(body.es_menor);

            if (famDni.length < 6 || famDni.length > 9) {
                return json({ error: 'Ingresá un DNI válido para el familiar.' }, 400);
            }
            if (famDni === account.dni) {
                return json({ error: 'Ese DNI ya corresponde a tu cuenta titular.' }, 400);
            }

            const famPat = await findPatientWithSalusLiveFallback(supabase, famDni);

            if (!famPat) {
                return json({ error: 'No encontramos ese DNI en el padrón del Sanatorio.' }, 404);
            }

            const famEdad = Number(famPat.edad || 99);
            const famPhone = normalizePhoneArg(famPat.telefono || '');
            const samePhoneAsTitular = famPhone && account.telefono_verificado && famPhone.slice(-8) === account.telefono_verificado.slice(-8);
            const autoVerify = (esMenor && famEdad < 18) || samePhoneAsTitular;

            const { data: link, error: linkErr } = await supabase
                .from('portal_family_links')
                .upsert({
                    titular_account_id: account.id,
                    familiar_dni: famDni,
                    familiar_nombre: famPat.nombre,
                    familiar_id_salus: famPat.id_paciente,
                    familiar_nhc: famPat.nhc,
                    familiar_obra_social: famPat.coseguro,
                    familiar_fecha_nacimiento: famPat.fecha_nacimiento,
                    parentesco,
                    es_menor: esMenor || famEdad < 18,
                    status: autoVerify ? 'verified' : 'pending',
                    verified_via: autoVerify ? (samePhoneAsTitular ? 'same_phone_salus' : 'minor_guardian') : null,
                    verified_at: autoVerify ? new Date().toISOString() : null,
                    revoked_at: null,
                }, { onConflict: 'titular_account_id,familiar_dni' })
                .select('*')
                .single();

            if (linkErr) return json({ error: linkErr.message }, 500);

            if (!autoVerify) {
                if (!famPhone || famPhone.length < 10) {
                    return json({ error: 'El familiar mayor de edad no tiene celular registrado en SALUS para confirmar su consentimiento.' }, 422);
                }
                const otp = generateOtp6();
                const codeHash = await sha256Hex(`${famDni}:${otp}:family_consent`);
                await supabase.from('portal_otp_codes').insert({
                    dni: famDni,
                    purpose: 'family_consent',
                    code_hash: codeHash,
                    target_phone: famPhone,
                    metadata: { link_id: link.id, titular_dni: account.dni },
                    expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
                    ip_hash: ipHash,
                });
                await sendWhatsAppOtp(
                    famPhone,
                    `👨‍👩‍👧 *Portal del Paciente — Sanatorio Argentino*\n\n*${account.nombre_completo}* solicitó asociarte como *${parentesco}* para gestionar turnos y estudios.\n\nSi autorizás el acceso, pasale este código de confirmación:\n*${otp}*\n\n⏱️ Válido por 10 minutos. Si no reconocés esta solicitud, ignorá este mensaje.`
                );
            }

            await auditLog(supabase, {
                actorType: 'patient',
                actorRef: account.id,
                patientDni: famDni,
                action: autoVerify ? 'family_link_verified' : 'family_link_otp_sent',
                metadata: { parentesco, autoVerify },
                ipHash,
                userAgent,
            });

            return json({
                ok: true,
                link,
                requiresConsentOtp: !autoVerify,
                maskedPhone: famPhone ? maskPhone(famPhone) : null,
            });
        }

        if (action === 'verify_family_otp') {
            const famDni = String(body.familiar_dni || '').replace(/\D/g, '');
            const code = String(body.code || '').replace(/\D/g, '');
            const nowIso = new Date().toISOString();

            const { data: otpRow } = await supabase
                .from('portal_otp_codes')
                .select('*')
                .eq('dni', famDni)
                .eq('purpose', 'family_consent')
                .is('consumed_at', null)
                .gt('expires_at', nowIso)
                .order('created_at', { ascending: false })
                .limit(1)
                .maybeSingle();

            if (!otpRow || otpRow.attempts >= otpRow.max_attempts) {
                return json({ error: 'Código vencido o sin intentos. Reenviá la solicitud.' }, 401);
            }

            const expectedHash = await sha256Hex(`${famDni}:${code}:family_consent`);
            if (expectedHash !== otpRow.code_hash) {
                await supabase.from('portal_otp_codes').update({ attempts: otpRow.attempts + 1 }).eq('id', otpRow.id);
                return json({ error: 'Código de consentimiento incorrecto.' }, 401);
            }

            await supabase.from('portal_otp_codes').update({ consumed_at: nowIso }).eq('id', otpRow.id);
            const { data: updatedLink } = await supabase
                .from('portal_family_links')
                .update({ status: 'verified', verified_via: 'family_whatsapp_otp', verified_at: nowIso })
                .eq('titular_account_id', account.id)
                .eq('familiar_dni', famDni)
                .select('*')
                .single();

            await auditLog(supabase, { actorType: 'patient', actorRef: account.id, patientDni: famDni, action: 'family_link_verified', ipHash, userAgent });
            return json({ ok: true, link: updatedLink });
        }

        if (action === 'revoke_family') {
            const linkId = String(body.link_id || '');
            await supabase
                .from('portal_family_links')
                .update({ status: 'revoked', revoked_at: new Date().toISOString() })
                .eq('id', linkId)
                .eq('titular_account_id', account.id);
            await auditLog(supabase, { actorType: 'patient', actorRef: account.id, patientDni: account.dni, action: 'family_link_revoked', metadata: { linkId }, ipHash, userAgent });
            return json({ ok: true });
        }

        return json({ error: 'Acción no reconocida.' }, 400);
    } catch (err: any) {
        console.error('[portal-auth] Error:', err);
        return json({ error: 'Error interno en autenticación del portal.' }, 500);
    }
});
