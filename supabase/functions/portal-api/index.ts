import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.48.1';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const GEMINI_API_KEY = Deno.env.get('GEMINI_API_KEY') ?? '';

const WSSALUS_BASE = 'https://ws.itsanarg.com.ar/WSSalus';
const WSSALUS_CLIENT_ID = '7F7FD8D85A5A545447475C5C6D0C768B0D9B2C2CD9E54BBA61A05831';
const WSSALUS_MYURL = `https://video.itsanarg.com.ar/citanueva/home/${WSSALUS_CLIENT_ID}/es`;
const WSSALUS_AUTH2 = 'Basic Q2l0YVdlYlNhbHVzOlBBU0RGSmFrc2RsZjk4LmxsLmFzZGZqYXNrZGY4';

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

function generateSecureHex(byteLen = 32): string {
    const arr = new Uint8Array(byteLen);
    crypto.getRandomValues(arr);
    return Array.from(arr).map((b) => b.toString(16).padStart(2, '0')).join('');
}

function generatePin6(): string {
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    return String(100000 + (arr[0] % 900000));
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

    const { data: account } = await supabase
        .from('portal_accounts')
        .select('*')
        .eq('id', sess.account_id)
        .eq('estado', 'active')
        .maybeSingle();
    if (!account) return null;

    return { session: sess, account };
}

/**
 * Validación Anti-IDOR estricta:
 * Solo permite operar sobre el titular o sobre un familiar con vínculo `verified`.
 */
async function resolveAuthorizedProfile(supabase: any, account: any, requestedDni?: string) {
    const targetDni = String(requestedDni || account.dni).replace(/\D/g, '');
    if (targetDni === account.dni) {
        return {
            authorized: true,
            isTitular: true,
            dni: account.dni,
            nombre: account.nombre_completo,
            nhc: account.nhc,
            idSalus: account.id_paciente_salus,
            obraSocial: account.obra_social,
            fechaNacimiento: account.fecha_nacimiento,
            grupoSanguineo: account.grupo_sanguineo,
            alergias: account.alergias_declaradas,
            medicacion: account.medicacion_habitual,
            contactoEmergenciaNombre: account.contacto_emergencia_nombre,
            contactoEmergenciaTel: account.contacto_emergencia_tel,
            perms: { can_turnos: true, can_estudios: true, can_hc: true },
        };
    }

    const { data: link } = await supabase
        .from('portal_family_links')
        .select('*')
        .eq('titular_account_id', account.id)
        .eq('familiar_dni', targetDni)
        .eq('status', 'verified')
        .maybeSingle();

    if (!link) return { authorized: false };

    return {
        authorized: true,
        isTitular: false,
        dni: link.familiar_dni,
        nombre: link.familiar_nombre,
        nhc: link.familiar_nhc,
        idSalus: link.familiar_id_salus,
        obraSocial: link.familiar_obra_social,
        fechaNacimiento: link.familiar_fecha_nacimiento,
        parentesco: link.parentesco,
        grupoSanguineo: null,
        alergias: null,
        medicacion: null,
        perms: {
            can_turnos: link.can_turnos,
            can_estudios: link.can_estudios,
            can_hc: link.can_hc,
        },
    };
}

/**
 * Consulta en tiempo real a SALUS (:2450) vía puente `salus_sync_requests` + `portal_clinical_cache` (Zero Trust).
 */
async function fetchSalusLiveSnapshot(supabase: any, dni: string, forceLive = false) {
    const cleanDni = String(dni || '').replace(/\D/g, '');
    if (!cleanDni) return null;

    // 1. Verificar caché fresca (TTL 3 min)
    const { data: cached } = await supabase
        .from('portal_clinical_cache')
        .select('payload, fetched_at')
        .eq('dni', cleanDni)
        .maybeSingle();

    const cacheAgeMs = cached?.fetched_at ? Date.now() - new Date(cached.fetched_at).getTime() : Infinity;
    if (!forceLive && cached?.payload && cacheAgeMs < 3 * 60 * 1000) {
        return { ...cached.payload, fromCache: true };
    }

    // 2. Disparar solicitud en vivo al sync-server conectado a SALUS (:2450)
    try {
        const { data: reqRow } = await supabase
            .from('salus_sync_requests')
            .insert({
                mode: `portal_live:${cleanDni}`,
                status: 'pending',
                requested_by: `portal_dni_${cleanDni}`,
                requested_at: new Date().toISOString(),
            })
            .select('id')
            .single();

        if (reqRow?.id) {
            const deadline = Date.now() + 5500;
            while (Date.now() < deadline) {
                await new Promise((r) => setTimeout(r, 400));
                const { data: chk } = await supabase
                    .from('salus_sync_requests')
                    .select('status, results')
                    .eq('id', reqRow.id)
                    .maybeSingle();
                if (chk?.status === 'completed' && chk?.results) {
                    return { ...chk.results, fromCache: false };
                }
                if (chk?.status === 'error') break;
            }
        }
    } catch (_) { /* fallback to cache */ }

    // 3. Fallback seguro al último snapshot cacheado si el sync-server está reiniciando
    return cached?.payload ? { ...cached.payload, fromCache: true, stale: true } : null;
}

/**
 * Recolecta datos clínicos reales del paciente combinando SALUS en vivo (:2450) + Supabase.
 */
async function collectClinicalBundle(supabase: any, profile: any, forceLive = false) {
    const dni = profile.dni;
    const nhc = profile.nhc || '';

    const [salusLive, turnosRes, surgeriesRes, altasRes, deudasRes, dxiRes, kineRes, checkinsRes, walletRes, biopsiasRes, cancelRes] = await Promise.all([
        fetchSalusLiveSnapshot(supabase, dni, forceLive),
        supabase
            .from('turnos_activos_pacientes')
            .select('*')
            .eq('dni', dni)
            .order('fecha', { ascending: true })
            .limit(20),
        supabase
            .from('surgeries')
            .select('id, fecha_cirugia, modulo, descripcion, medico, obra_social, status, grupo_agendas')
            .eq('dni', dni)
            .order('fecha_cirugia', { ascending: false })
            .limit(20),
        nhc
            ? supabase
                .from('altas_administrativas')
                .select('id, numero_admision, fecha_ingreso, fecha_alta, proceso, especialidad, doctor, cliente, motivo_alta, procedimientos_detalle')
                .eq('nhc', nhc)
                .order('fecha_ingreso', { ascending: false })
                .limit(15)
            : Promise.resolve({ data: [] }),
        nhc
            ? supabase
                .from('deudas_pacientes')
                .select('id, nhc, nombre, obra_social, deuda_total, monto_cobrado, estado, cantidad_facturas, updated_at')
                .eq('nhc', nhc)
                .limit(10)
            : Promise.resolve({ data: [] }),
        supabase
            .from('guardia_dxi_estudios')
            .select('id, fecha_estudio, modalidad, estudio, medico_solicitante, estado, sede')
            .eq('dni', dni)
            .order('fecha_estudio', { ascending: false })
            .limit(25),
        nhc
            ? supabase
                .from('calidad_uci_kinesiologia')
                .select('fecha_hora, protocolo_nombre, parametro, valor_texto, valor_numerico, valor_combo, unidades, profesional')
                .eq('nhc', nhc)
                .order('fecha_hora', { ascending: false })
                .limit(25)
            : Promise.resolve({ data: [] }),
        supabase
            .from('portal_checkins')
            .select('*')
            .eq('patient_dni', dni)
            .order('checked_in_at', { ascending: false })
            .limit(10),
        supabase
            .from('portal_orders_wallet')
            .select('*')
            .eq('patient_dni', dni)
            .order('created_at', { ascending: false })
            .limit(25),
        supabase
            .from('laboratorios_anatomia_patologica')
            .select('id, fecha_visita, laboratorio, biopsia_congelacion, biopsia_simple, material_biopsia_simple, biopsia_ampliada, material_biopsia_ampliada, modulo_asignado, clasificado_at, entregado_at, n_admision')
            .eq('dni', dni)
            .order('fecha_visita', { ascending: false })
            .limit(20),
        supabase
            .from('contact_center_cancelaciones')
            .select('id, fecha_turno, hora_turno, medico, especialidad, sede, motivo_paciente, estado, created_at')
            .eq('dni', dni)
            .order('created_at', { ascending: false })
            .limit(15),
    ]);

    const liveTurnos = Array.isArray(salusLive?.turnosProximos) ? salusLive.turnosProximos : [];
    const supaTurnos = turnosRes.data || [];
    const mergedTurnos = liveTurnos.length > 0 ? liveTurnos : supaTurnos;

    const liveInt = Array.isArray(salusLive?.internaciones) ? salusLive.internaciones : [];
    const mergedInt = (altasRes.data || []).length > 0 ? altasRes.data : liveInt;

    return {
        salusLiveStatus: {
            connected: Boolean(salusLive?.found),
            fromCache: Boolean(salusLive?.fromCache),
            fetchedAt: salusLive?.fetchedAt || null,
        },
        turnos: mergedTurnos,
        historialVisitas: Array.isArray(salusLive?.historialVisitas) ? salusLive.historialVisitas : [],
        evoluciones: Array.isArray(salusLive?.evoluciones) ? salusLive.evoluciones : [],
        documentos: Array.isArray(salusLive?.documentos) ? salusLive.documentos : [],
        recetas: Array.isArray(salusLive?.recetas) ? salusLive.recetas : [],
        cirugias: surgeriesRes.data || [],
        internaciones: mergedInt,
        deudas: deudasRes.data || [],
        deudasSalus: Array.isArray(salusLive?.deudasSalus) ? salusLive.deudasSalus : [],
        facturas: Array.isArray(salusLive?.facturas) ? salusLive.facturas : [],
        peticionesPruebas: Array.isArray(salusLive?.peticionesPruebas) ? salusLive.peticionesPruebas : [],
        recursosPdf: Array.isArray(salusLive?.recursosPdf) ? salusLive.recursosPdf : [],
        informesEstudiosHc: Array.isArray(salusLive?.informesEstudiosHc) ? salusLive.informesEstudiosHc : [],
        estudiosDxi: dxiRes.data || [],
        kinesiologiaUci: kineRes.data || [],
        checkins: checkinsRes.data || [],
        billetera: walletRes.data || [],
        biopsias: biopsiasRes.data || [],
        cancelacionesPendientes: cancelRes.data || [],
    };
}

/**
 * Construye un Bundle estándar HL7 FHIR R4 — International Patient Summary (IPS)
 * listo para importar en otros HIS o compartir con profesionales externos.
 */
function buildFhirR4IpsBundle(profile: any, clinical: any) {
    const nowIso = new Date().toISOString();
    const patId = `pat-${profile.dni}`;
    const [apellido = '', nombre = ''] = String(profile.nombre || '').split(',').map((s) => s.trim());

    const entries: any[] = [];

    // 1. Patient
    entries.push({
        fullUrl: `urn:uuid:${patId}`,
        resource: {
            resourceType: 'Patient',
            id: patId,
            identifier: [
                {
                    system: 'urn:oid:2.16.840.1.113883.2.10.24', // OID oficial DNI Argentina
                    value: profile.dni,
                },
                ...(profile.nhc ? [{ system: 'https://sanatorioargentino.app/nhc', value: String(profile.nhc) }] : []),
            ],
            name: [{ use: 'official', family: apellido || profile.nombre, given: nombre ? [nombre] : [] }],
            birthDate: profile.fechaNacimiento || undefined,
        },
    });

    // 2. AllergyIntolerance
    const allergyRefs: any[] = [];
    if (profile.alergias) {
        const algId = `allergy-${profile.dni}-1`;
        allergyRefs.push({ reference: `AllergyIntolerance/${algId}` });
        entries.push({
            fullUrl: `urn:uuid:${algId}`,
            resource: {
                resourceType: 'AllergyIntolerance',
                id: algId,
                clinicalStatus: { coding: [{ system: 'http://terminology.hl7.org/CodeSystem/allergyintolerance-clinical', code: 'active' }] },
                criticality: 'high',
                code: { text: profile.alergias },
                patient: { reference: `Patient/${patId}` },
            },
        });
    }

    // 3. MedicationStatement
    const medRefs: any[] = [];
    if (profile.medicacion) {
        const medId = `med-${profile.dni}-1`;
        medRefs.push({ reference: `MedicationStatement/${medId}` });
        entries.push({
            fullUrl: `urn:uuid:${medId}`,
            resource: {
                resourceType: 'MedicationStatement',
                id: medId,
                status: 'active',
                medicationCodeableConcept: { text: profile.medicacion },
                subject: { reference: `Patient/${patId}` },
            },
        });
    }

    // 4. Procedures (Cirugías previas + Procesos de internación)
    const procRefs: any[] = [];
    (clinical.cirugias || []).slice(0, 10).forEach((c: any, idx: number) => {
        const pId = `proc-cx-${idx + 1}`;
        procRefs.push({ reference: `Procedure/${pId}` });
        entries.push({
            fullUrl: `urn:uuid:${pId}`,
            resource: {
                resourceType: 'Procedure',
                id: pId,
                status: 'completed',
                code: { text: c.descripcion || c.modulo || 'Procedimiento Quirúrgico' },
                subject: { reference: `Patient/${patId}` },
                performedDateTime: c.fecha_cirugia || undefined,
                performer: c.medico ? [{ actor: { display: c.medico } }] : undefined,
            },
        });
    });

    // 5. DiagnosticReport (Estudios DxI)
    const diagRefs: any[] = [];
    (clinical.estudiosDxi || []).slice(0, 10).forEach((d: any, idx: number) => {
        const dId = `diag-dxi-${idx + 1}`;
        diagRefs.push({ reference: `DiagnosticReport/${dId}` });
        entries.push({
            fullUrl: `urn:uuid:${dId}`,
            resource: {
                resourceType: 'DiagnosticReport',
                id: dId,
                status: 'final',
                category: [{ coding: [{ system: 'http://terminology.hl7.org/CodeSystem/v2-0074', code: 'RAD', display: d.modalidad || 'Diagnóstico por Imágenes' }] }],
                code: { text: d.estudio || d.modalidad || 'Estudio de Imágenes' },
                subject: { reference: `Patient/${patId}` },
                effectiveDateTime: d.fecha_estudio || undefined,
            },
        });
    });

    // 6. Composition (IPS Header) al inicio del Bundle
    const composition = {
        fullUrl: `urn:uuid:ips-comp-${profile.dni}`,
        resource: {
            resourceType: 'Composition',
            id: `ips-comp-${profile.dni}`,
            status: 'final',
            type: {
                coding: [{ system: 'http://loinc.org', code: '60591-5', display: 'Patient summary Document' }],
            },
            subject: { reference: `Patient/${patId}` },
            date: nowIso,
            author: [{ display: 'Sanatorio Argentino — Portal del Paciente (FHIR R4 IPS)' }],
            title: `Resumen Clínico Internacional (IPS) — ${profile.nombre}`,
            section: [
                { title: 'Alergias e Intolerancias', code: { coding: [{ system: 'http://loinc.org', code: '48765-2' }] }, entry: allergyRefs },
                { title: 'Medicación Activa', code: { coding: [{ system: 'http://loinc.org', code: '10160-0' }] }, entry: medRefs },
                { title: 'Cirugías y Procedimientos', code: { coding: [{ system: 'http://loinc.org', code: '47519-4' }] }, entry: procRefs },
                { title: 'Estudios Diagnósticos', code: { coding: [{ system: 'http://loinc.org', code: '30954-2' }] }, entry: diagRefs },
            ],
        },
    };

    return {
        resourceType: 'Bundle',
        id: `sanarg-ips-${profile.dni}-${Date.now()}`,
        meta: {
            profile: ['http://hl7.org/fhir/uv/ips/StructureDefinition/Bundle-uv-ips'],
            lastUpdated: nowIso,
        },
        type: 'document',
        timestamp: nowIso,
        entry: [composition, ...entries],
    };
}

// ─── WSSALUS HELPERS (CITA ONLINE EN VIVO) ───
function buildWsHeaders(token?: string | null): Record<string, string> {
    const h: Record<string, string> = {
        'Accept': 'application/json, text/plain, */*',
        'Content-Type': 'application/json',
        'Origin': 'https://video.itsanarg.com.ar',
        'Referer': 'https://video.itsanarg.com.ar/',
        'myurl': WSSALUS_MYURL,
        'clientid': WSSALUS_CLIENT_ID,
        'Authorization2': WSSALUS_AUTH2,
    };
    if (token) h['Authorization'] = `Bearer ${token}`;
    return h;
}

async function getWsSalusTokenAndData() {
    const r1 = await fetch(`${WSSALUS_BASE}/api/citaonline/GetConfiguration?lang=es&clientid=${WSSALUS_CLIENT_ID}&status=`, {
        method: 'POST',
        headers: buildWsHeaders(),
    });
    const rawCfg = await r1.json();
    const token = rawCfg.token;
    const cfg = rawCfg.response || rawCfg;
    const r2 = await fetch(`${WSSALUS_BASE}/api/citaonline/GetVirtualGroups`, {
        method: 'POST',
        headers: buildWsHeaders(token),
        body: JSON.stringify({ Id: null, IdEspecialidad: null, SoloVideo: false, TipoCanal: 0, CargarPagadoresTipoVisita: false, IdCentro: null }),
    });
    const vgRaw = await r2.json();
    const vgs = Array.isArray(vgRaw) ? vgRaw : (vgRaw.response?.VirtualGroups || vgRaw.VirtualGroups || vgRaw.response || []);
    return { token, centers: cfg.Centers || [], insurances: cfg.Insurances || [], virtualGroups: vgs };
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
        const ipRaw = req.headers.get('x-forwarded-for') || 'unknown';
        const ipHash = await sha256Hex(ipRaw.split(',')[0].trim());
        const userAgent = req.headers.get('user-agent') || '';

        // ── MODO MÉDICO PÚBLICO CON TOKEN EFÍMERO (QR / PIN 30 MIN) ──
        if (action === 'doctor_brief' || action === 'doctor_brief_fhir') {
            const shareToken = String(body.shareToken || '').trim();
            if (!shareToken || shareToken.length < 16) {
                return json({ error: 'Enlace clínico inválido.' }, 400);
            }
            const tokenHash = await sha256Hex(shareToken);
            const nowIso = new Date().toISOString();

            const { data: share } = await supabase
                .from('portal_clinical_shares')
                .select('*')
                .eq('token_hash', tokenHash)
                .is('revoked_at', null)
                .gt('expires_at', nowIso)
                .maybeSingle();

            if (!share) {
                return json({ error: 'Este acceso temporal expiró o fue revocado por el paciente.' }, 410);
            }

            // Incrementar contador y registrar auditoría forense inmutable
            await supabase
                .from('portal_clinical_shares')
                .update({ view_count: (share.view_count || 0) + 1, last_viewed_at: nowIso })
                .eq('id', share.id);

            const { data: acc } = await supabase
                .from('portal_accounts')
                .select('*')
                .eq('id', share.account_id)
                .maybeSingle();

            const { data: pat } = await supabase
                .from('hospital_pacientes')
                .select('*')
                .eq('dni', share.patient_dni)
                .maybeSingle();

            const isTitular = acc?.dni === share.patient_dni;
            const profile = {
                dni: share.patient_dni,
                nombre: pat?.nombre || share.patient_nombre,
                nhc: pat?.nhc || acc?.nhc || null,
                obraSocial: pat?.coseguro || acc?.obra_social || 'Particular / A confirmar',
                fechaNacimiento: pat?.fecha_nacimiento || acc?.fecha_nacimiento || null,
                edad: pat?.edad || null,
                sexo: pat?.sexo || null,
                grupoSanguineo: isTitular ? acc?.grupo_sanguineo : null,
                alergias: isTitular ? acc?.alergias_declaradas : null,
                medicacion: isTitular ? acc?.medicacion_habitual : null,
                contactoEmergenciaNombre: isTitular ? acc?.contacto_emergencia_nombre : null,
                contactoEmergenciaTel: isTitular ? acc?.contacto_emergencia_tel : null,
            };

            const clinical = await collectClinicalBundle(supabase, profile);

            await auditLog(supabase, {
                actorType: 'doctor_qr',
                actorRef: share.id,
                patientDni: share.patient_dni,
                action: action === 'doctor_brief_fhir' ? 'doctor_fhir_exported' : 'doctor_qr_viewed',
                metadata: { view_count: (share.view_count || 0) + 1 },
                ipHash,
                userAgent,
            });

            if (action === 'doctor_brief_fhir') {
                return json({ ok: true, fhirBundle: buildFhirR4IpsBundle(profile, clinical) });
            }

            return json({
                ok: true,
                expiresAt: share.expires_at,
                allowFhirExport: share.allow_fhir_export,
                profile,
                clinical,
            });
        }

        // ── ACCIONES AUTENTICADAS DEL PACIENTE ──
        const auth = await getSessionAccount(supabase, req);
        if (!auth) {
            return json({ error: 'Sesión inválida o expirada.' }, 401);
        }
        const { account } = auth;
        const profile = await resolveAuthorizedProfile(supabase, account, body.targetDni);
        if (!profile.authorized) {
            await auditLog(supabase, {
                actorType: 'patient',
                actorRef: account.id,
                patientDni: String(body.targetDni || ''),
                action: 'idor_blocked',
                metadata: { attemptedAction: action },
                ipHash,
                userAgent,
            });
            return json({ error: 'No tenés permiso verificado para acceder a este perfil.' }, 403);
        }

        // 1. OVERVIEW CLÍNICO COMPLETO (con soporte forceLive para refrescar SALUS :2450 en el acto)
        if (action === 'clinical_overview') {
            const clinical = await collectClinicalBundle(supabase, profile, Boolean(body.forceLive));
            const { data: activeShares } = await supabase
                .from('portal_clinical_shares')
                .select('id, patient_dni, pin_code, expires_at, view_count, last_viewed_at, created_at')
                .eq('account_id', account.id)
                .eq('patient_dni', profile.dni)
                .is('revoked_at', null)
                .gt('expires_at', new Date().toISOString())
                .order('created_at', { ascending: false });

            return json({
                ok: true,
                profile,
                clinical,
                activeShares: activeShares || [],
            });
        }

        // 2. EXPORTAR BUNDLE HL7 FHIR R4 IPS
        if (action === 'fhir_summary') {
            if (!profile.perms.can_hc) return json({ error: 'Sin permiso de Historia Clínica para este perfil.' }, 403);
            const clinical = await collectClinicalBundle(supabase, profile);
            await auditLog(supabase, { actorType: 'patient', actorRef: account.id, patientDni: profile.dni, action: 'fhir_ips_exported', ipHash, userAgent });
            return json({ ok: true, fhirBundle: buildFhirR4IpsBundle(profile, clinical) });
        }

        // 3. CREAR / REVOCAR ACCESO TEMPORAL MODO MÉDICO (QR / PIN 30 MIN)
        if (action === 'create_doctor_share') {
            if (!profile.perms.can_hc) return json({ error: 'Sin permiso para compartir Historia Clínica de este perfil.' }, 403);
            const rawShareToken = generateSecureHex(24);
            const tokenHash = await sha256Hex(rawShareToken);
            const pinCode = generatePin6();
            const ttlMins = Math.min(120, Math.max(10, Number(body.ttlMinutes || 30)));
            const expiresAt = new Date(Date.now() + ttlMins * 60 * 1000).toISOString();

            const { data: share } = await supabase
                .from('portal_clinical_shares')
                .insert({
                    account_id: account.id,
                    patient_dni: profile.dni,
                    patient_nombre: profile.nombre,
                    token_hash: tokenHash,
                    pin_code: pinCode,
                    allow_fhir_export: body.allowFhirExport !== false,
                    expires_at: expiresAt,
                })
                .select('id, pin_code, expires_at, allow_fhir_export')
                .single();

            await auditLog(supabase, { actorType: 'patient', actorRef: account.id, patientDni: profile.dni, action: 'doctor_share_created', metadata: { ttlMins }, ipHash, userAgent });
            return json({ ok: true, shareToken: rawShareToken, share });
        }

        if (action === 'revoke_doctor_share') {
            await supabase
                .from('portal_clinical_shares')
                .update({ revoked_at: new Date().toISOString() })
                .eq('id', String(body.shareId || ''))
                .eq('account_id', account.id);
            await auditLog(supabase, { actorType: 'patient', actorRef: account.id, patientDni: profile.dni, action: 'doctor_share_revoked', ipHash, userAgent });
            return json({ ok: true });
        }

        // 4. CHECK-IN DIGITAL
        if (action === 'checkin_turno') {
            const { data: ci } = await supabase
                .from('portal_checkins')
                .insert({
                    account_id: account.id,
                    patient_dni: profile.dni,
                    visit_ref: String(body.visitRef || 'turno'),
                    sede: body.sede || null,
                    profesional: body.profesional || null,
                    fecha_turno: body.fecha || null,
                    hora_turno: body.hora || null,
                })
                .select('*')
                .single();
            await auditLog(supabase, { actorType: 'patient', actorRef: account.id, patientDni: profile.dni, action: 'digital_checkin', metadata: { visitRef: body.visitRef }, ipHash, userAgent });
            return json({ ok: true, checkin: ci });
        }

        // 4B. CANCELAR TURNO (Ingresa directamente a la Bolsa de Cancelaciones del Contact Center)
        if (action === 'cancel_turno') {
            if (!profile.perms.can_turnos) {
                return json({ error: 'Sin permiso para gestionar turnos en este perfil.' }, 403);
            }
            const fechaTurno = String(body.fecha || '').trim().slice(0, 40);
            const horaTurno = String(body.hora || '').trim().slice(0, 20);
            const medico = String(body.medico || body.profesional || '').trim().slice(0, 140);
            const especialidad = String(body.especialidad || '').trim().slice(0, 120);
            const sede = String(body.sede || '').trim().slice(0, 100);
            const motivo = String(body.motivo || 'Cancelación solicitada desde Portal del Paciente').trim().slice(0, 400);

            if (!medico && !fechaTurno) {
                return json({ error: 'Faltan datos del turno a cancelar.' }, 400);
            }

            const { data: cancelRow, error: cErr } = await supabase
                .from('contact_center_cancelaciones')
                .insert({
                    phone: account.telefono_e164 || null,
                    dni: profile.dni,
                    paciente_nombre: profile.nombre || account.nombre_completo || `DNI ${profile.dni}`,
                    turno_id: body.turnoId ? String(body.turnoId).slice(0, 80) : null,
                    fecha_turno: fechaTurno || null,
                    hora_turno: horaTurno || null,
                    medico: medico || null,
                    especialidad: especialidad || null,
                    sede: sede || null,
                    motivo_paciente: motivo,
                    origen: 'portal_paciente',
                    estado: 'pendiente',
                })
                .select('id, fecha_turno, hora_turno, medico, especialidad, sede, motivo_paciente, estado, created_at')
                .single();

            if (cErr) return json({ error: cErr.message || 'No se pudo registrar la cancelación.' }, 500);

            await auditLog(supabase, {
                actorType: 'patient',
                actorRef: account.id,
                patientDni: profile.dni,
                action: 'turno_cancel_requested',
                metadata: { medico, fechaTurno, horaTurno, especialidad, sede, cancelId: cancelRow?.id },
                ipHash,
                userAgent,
            });

            return json({ ok: true, cancelacion: cancelRow });
        }

        // 5. BILLETERA DE ÓRDENES MÉDICAS (CON SOPORTE DE FOTO/PDF + LECTURA IA + ENVÍO A CONTACT CENTER)
        if (action === 'add_order_wallet') {
            const { data: ord } = await supabase
                .from('portal_orders_wallet')
                .insert({
                    account_id: account.id,
                    patient_dni: profile.dni,
                    titulo: String(body.titulo || 'Orden Médica').slice(0, 140),
                    obra_social: body.obra_social || profile.obraSocial || null,
                    profesional_solicitante: body.profesional_solicitante || null,
                    notas: body.notas ? String(body.notas).slice(0, 500) : null,
                    estado: 'pendiente',
                })
                .select('*')
                .single();
            return json({ ok: true, order: ord });
        }

        if (action === 'upload_order_wallet') {
            const rawBase64 = String(body.fileBase64 || '').trim();
            const mimeType = String(body.mimeType || 'image/jpeg').trim();
            const allowedMimes = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf'];
            let archivoPath: string | null = null;
            let archivoNombre: string | null = body.fileName ? String(body.fileName).slice(0, 120) : null;
            let extractedAi: any = null;

            if (rawBase64) {
                if (!allowedMimes.includes(mimeType)) {
                    return json({ error: 'Formato no permitido. Subí una foto (JPG, PNG, WEBP) o un archivo PDF.' }, 400);
                }
                const cleanB64 = rawBase64.includes(',') ? rawBase64.split(',')[1] : rawBase64;
                const binaryStr = atob(cleanB64);
                if (binaryStr.length > 4.8 * 1024 * 1024) {
                    return json({ error: 'El archivo supera el tamaño máximo de 4,5 MB.' }, 400);
                }
                const bytes = new Uint8Array(binaryStr.length);
                for (let i = 0; i < binaryStr.length; i++) bytes[i] = binaryStr.charCodeAt(i);

                const ext = mimeType === 'application/pdf' ? 'pdf' : (mimeType.split('/')[1] || 'jpg');
                const safeName = (archivoNombre || `orden.${ext}`).replace(/[^a-zA-Z0-9._-]/g, '_');
                archivoPath = `${account.id}/${profile.dni}/${Date.now()}_${safeName}`;

                const { error: upErr } = await supabase.storage
                    .from('portal-order-docs')
                    .upload(archivoPath, bytes, { contentType: mimeType, upsert: false });

                if (upErr) {
                    return json({ error: `No se pudo guardar el archivo: ${upErr.message}` }, 500);
                }

                // Lectura asistida con Gemini Vision si es imagen y falta el título o el profesional
                if (GEMINI_API_KEY && mimeType.startsWith('image/') && (!body.titulo || !body.profesional_solicitante)) {
                    try {
                        const gRes = await fetch(
                            `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-lite:generateContent?key=${GEMINI_API_KEY}`,
                            {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({
                                    contents: [{
                                        parts: [
                                            {
                                                text: 'Analizá esta orden médica o receta argentina y devolvé SOLO un JSON válido sin markdown con las claves: {"titulo":"práctica o estudio principal (máx 80 chars)","profesional":"nombre del médico solicitante o vacío","obra_social":"obra social si aparece o vacío"}.',
                                            },
                                            { inline_data: { mime_type: mimeType, data: cleanB64 } },
                                        ],
                                    }],
                                    generationConfig: { temperature: 0.1, maxOutputTokens: 180 },
                                }),
                            },
                        );
                        if (gRes.ok) {
                            const gJson = await gRes.json();
                            const rawTxt = gJson?.candidates?.[0]?.content?.parts?.[0]?.text || '';
                            const match = rawTxt.match(/\{[\s\S]*\}/);
                            if (match) extractedAi = JSON.parse(match[0]);
                        }
                    } catch (_) { /* non-blocking AI */ }
                }
            }

            const finalTitulo = String(body.titulo || extractedAi?.titulo || 'Orden Médica').trim().slice(0, 140);
            const finalProf = String(body.profesional_solicitante || extractedAi?.profesional || '').trim().slice(0, 120) || null;
            const finalOs = String(body.obra_social || extractedAi?.obra_social || profile.obraSocial || '').trim().slice(0, 120) || null;
            const finalNotas = body.notas ? String(body.notas).trim().slice(0, 500) : null;
            const requestAuth = Boolean(body.requestAuthorization);

            let conversationId: string | null = null;
            if (requestAuth) {
                const nowIso = new Date().toISOString();
                const { data: existingConv } = await supabase
                    .from('portal_agent_conversations')
                    .select('*')
                    .eq('account_id', account.id)
                    .eq('patient_dni', profile.dni)
                    .in('status', ['waiting', 'assigned'])
                    .order('last_message_at', { ascending: false })
                    .limit(1)
                    .maybeSingle();

                const msgContent = [
                    `📋 SOLICITUD DE AUTORIZACIÓN DE ORDEN MÉDICA (Portal del Paciente)`,
                    `• Práctica / Estudio: ${finalTitulo}`,
                    finalProf ? `• Profesional solicitante: ${finalProf}` : null,
                    finalOs ? `• Obra Social: ${finalOs}` : null,
                    finalNotas ? `• Observaciones: ${finalNotas}` : null,
                    archivoPath ? `• Adjunto cargado en Billetera Digital (${archivoNombre || 'archivo'})` : null,
                ].filter(Boolean).join('\n');

                let conv = existingConv;
                if (!conv) {
                    const { data: createdConv } = await supabase
                        .from('portal_agent_conversations')
                        .insert({
                            account_id: account.id,
                            account_dni: account.dni,
                            account_nombre: account.nombre_completo || null,
                            patient_dni: profile.dni,
                            patient_nhc: profile.nhc || null,
                            patient_nombre: profile.nombre || account.nombre_completo || `DNI ${profile.dni}`,
                            patient_obra_social: finalOs,
                            patient_telefono: account.telefono_e164 || null,
                            patient_email: account.email || null,
                            patient_fecha_nacimiento: profile.fechaNacimiento || null,
                            parentesco: profile.isTitular ? 'Titular' : (profile.parentesco || 'Familiar'),
                            status: 'waiting',
                            last_message_text: msgContent,
                            last_message_sender: 'patient',
                            last_message_at: nowIso,
                            unread_agent_count: 1,
                            unread_patient_count: 0,
                            updated_at: nowIso,
                        })
                        .select('*')
                        .single();
                    conv = createdConv;
                } else {
                    await supabase
                        .from('portal_agent_conversations')
                        .update({
                            last_message_text: msgContent,
                            last_message_sender: 'patient',
                            last_message_at: nowIso,
                            unread_agent_count: (conv.unread_agent_count || 0) + 1,
                            updated_at: nowIso,
                        })
                        .eq('id', conv.id);
                }
                if (conv?.id) {
                    conversationId = conv.id;
                    await supabase.from('portal_agent_messages').insert({
                        conversation_id: conv.id,
                        sender_type: 'patient',
                        sender_id: account.dni,
                        sender_name: account.nombre_completo || profile.nombre || `DNI ${profile.dni}`,
                        content: msgContent,
                        is_read: false,
                    });
                }
            }

            const { data: ord, error: ordErr } = await supabase
                .from('portal_orders_wallet')
                .insert({
                    account_id: account.id,
                    patient_dni: profile.dni,
                    titulo: finalTitulo,
                    obra_social: finalOs,
                    profesional_solicitante: finalProf,
                    notas: finalNotas,
                    archivo_path: archivoPath,
                    archivo_nombre: archivoNombre,
                    archivo_mime: archivoPath ? mimeType : null,
                    estado: requestAuth ? 'en_gestion' : 'pendiente',
                    conversacion_id: conversationId,
                })
                .select('*')
                .single();

            if (ordErr) return json({ error: ordErr.message }, 500);

            await auditLog(supabase, {
                actorType: 'patient',
                actorRef: account.id,
                patientDni: profile.dni,
                action: 'order_wallet_uploaded',
                metadata: { orderId: ord?.id, hasFile: Boolean(archivoPath), requestAuth, aiExtracted: Boolean(extractedAi) },
                ipHash,
                userAgent,
            });

            return json({ ok: true, order: ord, extractedAi, conversationId });
        }

        if (action === 'get_order_file_url') {
            const orderId = String(body.orderId || '').trim();
            if (!orderId) return json({ error: 'ID de orden inválido.' }, 400);
            const { data: ord } = await supabase
                .from('portal_orders_wallet')
                .select('id, archivo_path, archivo_nombre, archivo_mime')
                .eq('id', orderId)
                .eq('account_id', account.id)
                .maybeSingle();

            if (!ord?.archivo_path) return json({ error: 'Esta orden no tiene un archivo adjunto.' }, 404);

            const { data: signed, error: signErr } = await supabase.storage
                .from('portal-order-docs')
                .createSignedUrl(ord.archivo_path, 300);

            if (signErr || !signed?.signedUrl) {
                return json({ error: 'No se pudo generar el enlace temporal del archivo.' }, 500);
            }
            return json({ ok: true, signedUrl: signed.signedUrl, fileName: ord.archivo_nombre, mimeType: ord.archivo_mime });
        }

        if (action === 'delete_order_wallet') {
            const { data: ord } = await supabase
                .from('portal_orders_wallet')
                .select('id, archivo_path')
                .eq('id', String(body.orderId || ''))
                .eq('account_id', account.id)
                .maybeSingle();
            if (ord?.archivo_path) {
                try { await supabase.storage.from('portal-order-docs').remove([ord.archivo_path]); } catch (_) { /* ignore */ }
            }
            await supabase.from('portal_orders_wallet').delete().eq('id', String(body.orderId || '')).eq('account_id', account.id);
            return json({ ok: true });
        }

        // 5B. SOLICITUD GUIADA DE PRÁCTICAS ESPECIALES (Chequeo Preventivo Mujer, TAC/RMN, Eco Obstétrica, Presupuesto Quirúrgico)
        if (action === 'create_special_request') {
            const tipo = String(body.tipo || '').trim().slice(0, 100);
            const detalle = String(body.detalle || '').trim().slice(0, 800);
            const preferencia = String(body.preferenciaHorario || '').trim().slice(0, 120);
            const obraSocial = String(body.obraSocial || profile.obraSocial || 'A confirmar').trim().slice(0, 120);

            if (!tipo) return json({ error: 'Seleccioná el tipo de práctica a solicitar.' }, 400);

            const nowIso = new Date().toISOString();
            const msgContent = [
                `🏥 SOLICITUD DE PRÁCTICA ESPECIAL (Portal del Paciente)`,
                `• Servicio: ${tipo}`,
                `• Paciente: ${profile.nombre || account.nombre_completo} (DNI ${profile.dni})`,
                `• Cobertura: ${obraSocial}`,
                preferencia ? `• Preferencia horaria: ${preferencia}` : null,
                detalle ? `• Detalle / Indicación: ${detalle}` : null,
            ].filter(Boolean).join('\n');

            const { data: existingConv } = await supabase
                .from('portal_agent_conversations')
                .select('*')
                .eq('account_id', account.id)
                .eq('patient_dni', profile.dni)
                .in('status', ['waiting', 'assigned'])
                .order('last_message_at', { ascending: false })
                .limit(1)
                .maybeSingle();

            let conv = existingConv;
            if (!conv) {
                const { data: createdConv, error: cErr } = await supabase
                    .from('portal_agent_conversations')
                    .insert({
                        account_id: account.id,
                        account_dni: account.dni,
                        account_nombre: account.nombre_completo || null,
                        patient_dni: profile.dni,
                        patient_nhc: profile.nhc || null,
                        patient_nombre: profile.nombre || account.nombre_completo || `DNI ${profile.dni}`,
                        patient_obra_social: obraSocial,
                        patient_telefono: account.telefono_e164 || null,
                        patient_email: account.email || null,
                        patient_fecha_nacimiento: profile.fechaNacimiento || null,
                        parentesco: profile.isTitular ? 'Titular' : (profile.parentesco || 'Familiar'),
                        status: 'waiting',
                        last_message_text: msgContent,
                        last_message_sender: 'patient',
                        last_message_at: nowIso,
                        unread_agent_count: 1,
                        unread_patient_count: 0,
                        updated_at: nowIso,
                    })
                    .select('*')
                    .single();
                if (cErr || !createdConv) return json({ error: cErr?.message || 'No se pudo registrar la solicitud.' }, 500);
                conv = createdConv;
            } else {
                await supabase
                    .from('portal_agent_conversations')
                    .update({
                        last_message_text: msgContent,
                        last_message_sender: 'patient',
                        last_message_at: nowIso,
                        unread_agent_count: (conv.unread_agent_count || 0) + 1,
                        updated_at: nowIso,
                    })
                    .eq('id', conv.id);
            }

            await supabase.from('portal_agent_messages').insert({
                conversation_id: conv.id,
                sender_type: 'patient',
                sender_id: account.dni,
                sender_name: account.nombre_completo || profile.nombre || `DNI ${profile.dni}`,
                content: msgContent,
                is_read: false,
            });

            await auditLog(supabase, {
                actorType: 'patient',
                actorRef: account.id,
                patientDni: profile.dni,
                action: 'special_request_created',
                metadata: { tipo, obraSocial, conversationId: conv.id },
                ipHash,
                userAgent,
            });

            return json({ ok: true, conversationId: conv.id });
        }

        // 6. BUSCAR CATÁLOGO Y HORARIOS EN VIVO EN WSSALUS
        if (action === 'turnos_catalog') {
            const ws = await getWsSalusTokenAndData();
            const vgs = ws.virtualGroups
                .filter((vg: any) => Array.isArray(vg.visittypes) && vg.visittypes.length > 0)
                .map((vg: any) => ({
                    id: vg.id,
                    name: vg.name,
                    specialityId: vg.specialties?.[0]?.id ?? 0,
                    specialityName: vg.specialties?.[0]?.name || 'Consulta',
                    centerId: vg.centers?.[0]?.id ?? 1,
                    centerName: vg.centers?.[0]?.name || 'Santa Fe',
                    visittypes: (vg.visittypes || []).slice(0, 6).map((vt: any) => ({
                        visittypeid: vt.visittypeid,
                        name: vt.name,
                        articleid: vt.articleid ?? null,
                    })),
                }));
            return json({
                ok: true,
                insurances: ws.insurances.map((i: any) => ({ id: i.id, name: i.name })),
                virtualGroups: vgs,
            });
        }

        if (action === 'turnos_slots') {
            const ws = await getWsSalusTokenAndData();
            const nowArg = new Date(Date.now() - 3 * 3600000 + Number(body.offsetDays || 0) * 86400000);
            const dateIso = new Date(Date.UTC(nowArg.getUTCFullYear(), nowArg.getUTCMonth(), nowArg.getUTCDate(), 0, 0, 0)).toISOString();
            const r = await fetch(`${WSSALUS_BASE}/api/citaonline/GetHoursVirtualGroups`, {
                method: 'POST',
                headers: buildWsHeaders(ws.token),
                body: JSON.stringify({
                    Date: dateIso,
                    MinDate: null,
                    NumberDaysSearch: 14,
                    InsuranceId: body.insuranceId || null,
                    MutualityId: null,
                    HourType: 0,
                    VirtualGroups: [{ VirtualGroupId: Number(body.virtualGroupId), VisitTypeId: Number(body.visitTypeId) }],
                }),
            });
            const txt = await r.text();
            const data = txt ? JSON.parse(txt) : {};
            const avails = data?.availabilities?.[String(body.virtualGroupId)] || [];
            const centerMap = new Map(ws.centers.map((c: any) => [c.id, c]));
            const slots: any[] = [];
            for (const day of avails) {
                const [mm, dd, yyyy] = String(day.date || '').split('/').map(Number);
                const ddmmyyyy = `${String(dd).padStart(2, '0')}/${String(mm).padStart(2, '0')}/${yyyy}`;
                const cId = day?.center?.id ?? 1;
                const cObj: any = centerMap.get(cId) || day?.center || { name: 'Santa Fe', direction: '' };
                for (const h of (day.hours || [])) {
                    slots.push({
                        ddmmyyyy,
                        iso: `${yyyy}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`,
                        hour: h,
                        selecteddate: `${ddmmyyyy} ${h}`,
                        centerId: cId,
                        centerName: cObj.name || 'Santa Fe',
                        centerDirection: cObj.direction || '',
                    });
                }
            }
            return json({ ok: true, slots: slots.slice(0, 24) });
        }

        if (action === 'turnos_book') {
            if (!profile.perms.can_turnos) {
                return json({ error: 'Sin permiso para agendar turnos en este perfil.' }, 403);
            }
            const virtualGroupId = Number(body.virtualGroupId);
            const visitTypeId = Number(body.visitTypeId);
            const selecteddate = String(body.selecteddate || '').trim();
            if (!virtualGroupId || !visitTypeId || !selecteddate) {
                return json({ error: 'Faltan datos del profesional o el horario elegido.' }, 400);
            }

            const ws = await getWsSalusTokenAndData();
            const fullVg = (ws.virtualGroups || []).find((v: any) => Number(v.id) === virtualGroupId);
            if (!fullVg) {
                return json({ error: 'No encontramos la agenda seleccionada en SALUS.' }, 404);
            }
            const fullCenter = fullVg.centers?.find((c: any) => Number(c.id) === Number(body.centerId))
                || fullVg.centers?.[0]
                || { id: Number(body.centerId || 1), name: body.centerName || 'Santa Fe', direction: body.centerDirection || '', location: 'San Juan', latitude: '', longitude: '' };
            const fullVt = fullVg.visittypes?.find((vt: any) => Number(vt.visittypeid) === visitTypeId)
                || fullVg.visittypes?.[0]
                || { visittypeid: visitTypeId, name: body.visitTypeName || 'Consulta', articleid: null };
            const fullSpec = fullVg.specialties?.[0]
                || { id: Number(body.specialityId || 0), name: body.specialityName || 'Consulta' };

            const insObj = body.insuranceId
                ? (ws.insurances || []).find((i: any) => Number(i.id) === Number(body.insuranceId))
                : null;
            const insuranceId = insObj ? insObj.id : (body.insuranceId ? Number(body.insuranceId) : null);
            const insuranceName = insObj?.name || body.insuranceName || profile.obraSocial || 'Particular';

            // Separar "APELLIDO, NOMBRE" del padrón
            const rawName = String(profile.nombre || '').trim();
            let apellido = rawName;
            let nombre = rawName;
            if (rawName.includes(',')) {
                const parts = rawName.split(',').map((s) => s.trim());
                apellido = parts[0] || rawName;
                nombre = parts[1] || parts[0] || rawName;
            } else {
                const parts = rawName.split(/\s+/);
                apellido = parts[0] || rawName;
                nombre = parts.slice(1).join(' ') || parts[0] || rawName;
            }

            const phoneDigits = String(account.telefono_e164 || profile.telefono || '').replace(/\D/g, '');
            const phone10 = phoneDigits.length >= 10 ? phoneDigits.slice(-10) : (phoneDigits || '2640000000');

            const statusObj = {
                selectedcenter: fullCenter,
                selecteddate,
                selectedvisittype: fullVt,
                selectedvirtualgroup: fullVg,
                selectedtask: null,
                selectedSpeciality: fullSpec,
                insurancepayer: insuranceName,
                requestfromapp: '0',
            };

            const payload = {
                Hour: selecteddate,
                IdBd: fullCenter.id,
                Reason: String(body.reason || 'Agendado desde Portal del Paciente'),
                SpecialityId: fullSpec.id,
                VirtualGroupId: virtualGroupId,
                VisitTypeId: fullVt.visittypeid,
                ArticleId: fullVt.articleid ?? null,
                DoctorRequestName: '',
                AuthoauthorizationDetailId: null,
                ClientId: null,
                Date: selecteddate,
                PatientId: null,
                InsuranceId: insuranceId,
                NIF: profile.dni,
                PatientEMail: profile.email || 'sinemail@sanatorioargentino.com.ar',
                PatientName: nombre,
                PatientPhone: phone10,
                PatientSecondSurname: apellido,
                PatientSurname: apellido,
                Language: 'es',
                Status: JSON.stringify(statusObj),
            };

            const r = await fetch(`${WSSALUS_BASE}/api/citaonline/AddReservation`, {
                method: 'POST',
                headers: buildWsHeaders(ws.token),
                body: JSON.stringify(payload),
            });
            const txt = await r.text();
            let resData: any = {};
            try { resData = txt ? JSON.parse(txt) : {}; } catch (_) { resData = { raw: txt }; }

            if (!r.ok || resData?.error || resData?.ErrorMessage) {
                const errMsg = resData?.ErrorMessage || resData?.error || resData?.message || `No se pudo confirmar el turno en SALUS (HTTP ${r.status}).`;
                return json({ error: errMsg }, 400);
            }

            await auditLog(supabase, {
                actorType: 'patient',
                actorRef: account.id,
                patientDni: profile.dni,
                action: 'turno_booked_salus',
                metadata: {
                    profesional: fullVg.name,
                    especialidad: fullSpec.name,
                    sede: fullCenter.name,
                    selecteddate,
                    insuranceName,
                },
                ipHash,
                userAgent,
            });

            return json({
                ok: true,
                reservation: {
                    profesional: fullVg.name,
                    especialidad: fullSpec.name,
                    tipoVisita: fullVt.name,
                    sede: fullCenter.name,
                    direccion: fullCenter.direction || '',
                    fechaHora: selecteddate,
                    cobertura: insuranceName,
                    paciente: profile.nombre,
                    raw: resData,
                },
            });
        }

        // 7. AUDIT LOGS PROPIOS (Transparencia Ley 26.529: el paciente ve quién accedió a su HC)
        if (action === 'my_audit_logs') {
            const { data: logs } = await supabase
                .from('portal_audit_logs')
                .select('id, actor_type, action, metadata, created_at')
                .eq('patient_dni', profile.dni)
                .order('created_at', { ascending: false })
                .limit(25);
            return json({ ok: true, logs: logs || [] });
        }

        // 8. SOLICITUDES LEGALES FORMALES (LEY 26.529 ART. 14 - 48 HS / LEY 25.326 DERECHOS ARCO)
        if (action === 'list_legal_requests') {
            const { data: requests } = await supabase
                .from('portal_legal_requests')
                .select('id, patient_dni, request_type, ticket_code, detalle, status, due_at, resolved_at, created_at')
                .eq('account_id', account.id)
                .eq('patient_dni', profile.dni)
                .order('created_at', { ascending: false })
                .limit(20);
            return json({ ok: true, requests: requests || [] });
        }

        if (action === 'create_legal_request') {
            const allowedTypes = ['copia_hc_48h', 'rectificacion_arco', 'actualizacion_datos', 'consulta_privacidad'];
            const reqType = String(body.requestType || '').trim();
            const detalle = String(body.detalle || '').trim().slice(0, 800);
            if (!allowedTypes.includes(reqType)) {
                return json({ error: 'Tipo de solicitud legal no válido.' }, 400);
            }
            if (detalle.length < 5) {
                return json({ error: 'Indicá brevemente el motivo o detalle de tu solicitud.' }, 400);
            }

            const now = new Date();
            const ymd = now.toISOString().slice(0, 10).replace(/-/g, '');
            const rand = generateSecureHex(2).toUpperCase();
            const ticketCode = `LEG-${ymd}-${rand}`;
            // Ley 26.529 Art. 14: 48 hs para entrega de copia autenticada; Ley 25.326 Art. 16: 5 días hábiles rectificación
            const dueHours = reqType === 'copia_hc_48h' ? 48 : 120;
            const dueAt = new Date(now.getTime() + dueHours * 3600 * 1000).toISOString();

            const { data: created, error: insErr } = await supabase
                .from('portal_legal_requests')
                .insert({
                    account_id: account.id,
                    patient_dni: profile.dni,
                    request_type: reqType,
                    ticket_code: ticketCode,
                    detalle,
                    status: 'pendiente',
                    due_at: dueAt,
                })
                .select('id, patient_dni, request_type, ticket_code, detalle, status, due_at, created_at')
                .single();

            if (insErr) return json({ error: insErr.message }, 500);

            await auditLog(supabase, {
                actorType: 'patient',
                actorRef: account.id,
                patientDni: profile.dni,
                action: 'legal_request_created',
                metadata: { reqType, ticketCode, dueAt },
                ipHash,
                userAgent,
            });

            return json({ ok: true, request: created });
        }

        // 9B. VISUALIZACIÓN Y DESCARGA SEGURA DE DOCUMENTO CLÍNICO (DOC_DocumentosPaciente -> HTML Preview + Signed URL 5 min)
        if (action === 'download_salus_doc') {
            if (!profile.perms.can_hc) return json({ error: 'Sin permiso para descargar documentos de este perfil.' }, 403);
            const docId = Number(body.docId);
            if (!docId) return json({ error: 'ID de documento inválido.' }, 400);

            const { data: reqRow } = await supabase
                .from('salus_sync_requests')
                .insert({
                    mode: `portal_doc:${profile.dni}:${docId}`,
                    status: 'pending',
                    requested_at: new Date().toISOString(),
                })
                .select('id')
                .single();

            if (!reqRow?.id) return json({ error: 'No se pudo iniciar la carga del documento.' }, 500);

            const deadline = Date.now() + 12000;
            while (Date.now() < deadline) {
                await new Promise((r) => setTimeout(r, 450));
                const { data: check } = await supabase
                    .from('salus_sync_requests')
                    .select('status, results, error')
                    .eq('id', reqRow.id)
                    .maybeSingle();

                if (check?.status === 'completed' && check?.results?.signedUrl) {
                    await auditLog(supabase, {
                        actorType: 'patient',
                        actorRef: account.id,
                        patientDni: profile.dni,
                        action: 'salus_doc_viewed',
                        metadata: { docId, fileName: check.results.fileName },
                        ipHash,
                        userAgent,
                    });
                    return json({
                        ok: true,
                        signedUrl: check.results.signedUrl,
                        fileName: check.results.fileName,
                        contentType: check.results.contentType,
                        isPdf: Boolean(check.results.isPdf),
                        previewHtml: check.results.previewHtml || null,
                        titulo: check.results.titulo || '',
                    });
                }
                if (check?.status === 'error') {
                    return json({ error: check.error || 'No se pudo obtener el documento clínico.' }, 404);
                }
            }
            return json({ error: 'El servidor de Historia Clínica tardó demasiado en responder. Reintentá en unos segundos.' }, 504);
        }

        // 9. DESCARGA SEGURA DE PDF DE ESTUDIO DESDE SALUS (\\salusnew\Salus$\imagenes -> Signed URL 5 min)
        if (action === 'download_salus_pdf') {
            if (!profile.perms.can_hc) return json({ error: 'Sin permiso para descargar estudios de este perfil.' }, 403);
            const idImagen = Number(body.idImagen);
            if (!idImagen) return json({ error: 'ID de estudio inválido.' }, 400);

            const { data: reqRow } = await supabase
                .from('salus_sync_requests')
                .insert({
                    mode: `portal_pdf:${profile.dni}:${idImagen}`,
                    status: 'pending',
                    requested_at: new Date().toISOString(),
                })
                .select('id')
                .single();

            if (!reqRow?.id) return json({ error: 'No se pudo iniciar la descarga del estudio.' }, 500);

            const deadline = Date.now() + 10000;
            while (Date.now() < deadline) {
                await new Promise((r) => setTimeout(r, 450));
                const { data: check } = await supabase
                    .from('salus_sync_requests')
                    .select('status, results, error')
                    .eq('id', reqRow.id)
                    .maybeSingle();

                if (check?.status === 'completed' && check?.results?.signedUrl) {
                    await auditLog(supabase, {
                        actorType: 'patient',
                        actorRef: account.id,
                        patientDni: profile.dni,
                        action: 'salus_pdf_downloaded',
                        metadata: { idImagen, fileName: check.results.fileName },
                        ipHash,
                        userAgent,
                    });
                    return json({
                        ok: true,
                        signedUrl: check.results.signedUrl,
                        fileName: check.results.fileName,
                    });
                }
                if (check?.status === 'error') {
                    return json({ error: check.error || 'No se pudo obtener el PDF del estudio.' }, 404);
                }
            }
            return json({ error: 'Tiempo de espera agotado al descargar el estudio desde SALUS.' }, 504);
        }

        // 10. CHAT EN VIVO CON AGENTES DEL CONTACT CENTER (CANAL PORTAL DEL PACIENTE)
        if (action === 'agent_chat_status' || action === 'agent_chat_send') {
            const getScheduleInfo = () => {
                const now = new Date();
                const timeStr = now.toLocaleString('en-US', { timeZone: 'America/Argentina/San_Juan' });
                const local = new Date(timeStr);
                const day = local.getDay();
                const currentMin = local.getHours() * 60 + local.getMinutes();

                let isOpen = false;
                let nextOpeningText = 'el próximo día hábil a partir de las 7:30 hs';
                if (day >= 1 && day <= 5) {
                    if (currentMin >= 450 && currentMin < 1260) {
                        isOpen = true;
                    } else if (currentMin < 450) {
                        nextOpeningText = 'hoy a partir de las 7:30 hs';
                    } else {
                        nextOpeningText = day === 5
                            ? 'mañana sábado a partir de las 8:00 hs'
                            : 'mañana a partir de las 7:30 hs';
                    }
                } else if (day === 6) {
                    if (currentMin >= 480 && currentMin < 720) {
                        isOpen = true;
                    } else if (currentMin < 480) {
                        nextOpeningText = 'hoy sábado a partir de las 8:00 hs';
                    } else {
                        nextOpeningText = 'el próximo lunes a partir de las 7:30 hs';
                    }
                } else {
                    nextOpeningText = 'el próximo lunes a partir de las 7:30 hs';
                }

                return {
                    isOpen,
                    nextOpeningText,
                    hoursSummary: 'Lunes a Viernes de 7:30 a 21:00 hs · Sábados de 8:00 a 12:00 hs',
                    closedNote: 'Domingos y Feriados cerrado (Guardia Médica 24 hs en Sede Central — San Luis 432 Oeste)',
                };
            };

            const schedule = getScheduleInfo();

            if (action === 'agent_chat_status') {
                // Buscar conversación activa primero; si no existe, traer la última cerrada reciente
                const { data: openConv } = await supabase
                    .from('portal_agent_conversations')
                    .select('*')
                    .eq('account_id', account.id)
                    .eq('patient_dni', profile.dni)
                    .in('status', ['waiting', 'assigned'])
                    .order('last_message_at', { ascending: false })
                    .limit(1)
                    .maybeSingle();

                let conv = openConv;
                if (!conv) {
                    const { data: lastClosed } = await supabase
                        .from('portal_agent_conversations')
                        .select('*')
                        .eq('account_id', account.id)
                        .eq('patient_dni', profile.dni)
                        .eq('status', 'closed')
                        .order('closed_at', { ascending: false })
                        .limit(1)
                        .maybeSingle();
                    conv = lastClosed || null;
                }

                let messages: any[] = [];
                if (conv?.id) {
                    const { data: msgRows } = await supabase
                        .from('portal_agent_messages')
                        .select('id, sender_type, sender_name, content, is_read, created_at')
                        .eq('conversation_id', conv.id)
                        .order('created_at', { ascending: true })
                        .limit(100);
                    messages = msgRows || [];

                    if (body.markRead === true && (conv.unread_patient_count || 0) > 0) {
                        await supabase
                            .from('portal_agent_conversations')
                            .update({ unread_patient_count: 0 })
                            .eq('id', conv.id);
                        conv.unread_patient_count = 0;
                    }
                }

                return json({ ok: true, schedule, conversation: conv, messages });
            }

            // agent_chat_send
            const content = String(body.content || '').trim().slice(0, 1500);
            if (!content) return json({ error: 'Escribí un mensaje antes de enviar.' }, 400);

            // Buscar conversación abierta o crear una nueva pre-cargada con datos del paciente
            const { data: existingConv } = await supabase
                .from('portal_agent_conversations')
                .select('*')
                .eq('account_id', account.id)
                .eq('patient_dni', profile.dni)
                .in('status', ['waiting', 'assigned'])
                .order('last_message_at', { ascending: false })
                .limit(1)
                .maybeSingle();

            let conv = existingConv;
            let isNewConv = false;
            const nowIso = new Date().toISOString();

            if (!conv) {
                isNewConv = true;
                // Enriquecer cobertura/nhc desde caché o padrón si falta
                let obraSocial = profile.obraSocial || null;
                let nhc = profile.nhc || null;
                let telefono = account.telefono_e164 || null;
                if (!obraSocial || !nhc) {
                    const { data: hp } = await supabase
                        .from('hospital_pacientes')
                        .select('obra_social, nhc, telefono')
                        .eq('dni', profile.dni)
                        .maybeSingle();
                    if (hp) {
                        obraSocial = obraSocial || hp.obra_social || null;
                        nhc = nhc || hp.nhc || null;
                        telefono = telefono || hp.telefono || null;
                    }
                }

                const { data: createdConv, error: convErr } = await supabase
                    .from('portal_agent_conversations')
                    .insert({
                        account_id: account.id,
                        account_dni: account.dni,
                        account_nombre: account.nombre_completo || null,
                        patient_dni: profile.dni,
                        patient_nhc: nhc,
                        patient_nombre: profile.nombre || account.nombre_completo || `DNI ${profile.dni}`,
                        patient_obra_social: obraSocial,
                        patient_telefono: telefono,
                        patient_email: account.email || null,
                        patient_fecha_nacimiento: profile.fechaNacimiento || null,
                        parentesco: profile.isTitular ? 'Titular' : (profile.parentesco || 'Familiar'),
                        status: 'waiting',
                        last_message_text: content,
                        last_message_sender: 'patient',
                        last_message_at: nowIso,
                        unread_agent_count: 1,
                        unread_patient_count: 0,
                        updated_at: nowIso,
                    })
                    .select('*')
                    .single();

                if (convErr || !createdConv) {
                    return json({ error: convErr?.message || 'No se pudo iniciar la conversación.' }, 500);
                }
                conv = createdConv;
            } else {
                const { data: updatedConv } = await supabase
                    .from('portal_agent_conversations')
                    .update({
                        last_message_text: content,
                        last_message_sender: 'patient',
                        last_message_at: nowIso,
                        unread_agent_count: (conv.unread_agent_count || 0) + 1,
                        updated_at: nowIso,
                    })
                    .eq('id', conv.id)
                    .select('*')
                    .single();
                if (updatedConv) conv = updatedConv;
            }

            const { data: msgRow, error: msgErr } = await supabase
                .from('portal_agent_messages')
                .insert({
                    conversation_id: conv.id,
                    sender_type: 'patient',
                    sender_id: account.dni,
                    sender_name: account.nombre_completo || profile.nombre || `DNI ${account.dni}`,
                    content,
                    is_read: false,
                })
                .select('id, sender_type, sender_name, content, is_read, created_at')
                .single();

            if (msgErr) return json({ error: msgErr.message }, 500);

            // Si es conversación nueva y estamos fuera de horario, dejar aviso automático cordial
            let autoSystemMsg = null;
            if (isNewConv && !schedule.isOpen) {
                const sysText = `Nuestro equipo de Contact Center se encuentra fuera del horario laboral (${schedule.hoursSummary}). Tu consulta ya quedó registrada con tus datos de paciente y una agente te responderá ${schedule.nextOpeningText}.`;
                const { data: sMsg } = await supabase
                    .from('portal_agent_messages')
                    .insert({
                        conversation_id: conv.id,
                        sender_type: 'system',
                        sender_id: 'system',
                        sender_name: 'Contact Center',
                        content: sysText,
                        is_read: true,
                    })
                    .select('id, sender_type, sender_name, content, is_read, created_at')
                    .single();
                autoSystemMsg = sMsg || null;
            }

            await auditLog(supabase, {
                actorType: 'patient',
                actorRef: account.id,
                patientDni: profile.dni,
                action: 'agent_chat_message_sent',
                metadata: { conversationId: conv.id, isNewConv, isOpen: schedule.isOpen },
                ipHash,
                userAgent,
            });

            return json({ ok: true, schedule, conversation: conv, message: msgRow, autoSystemMsg });
        }

        // =========================================================================
        // 8. CARTILLA MÉDICA, OBRAS SOCIALES Y ARANCELES (SANITIZADO PARA PACIENTES)
        // =========================================================================
        if (action === 'doctors_directory') {
            const SENSITIVE_LINE_RE = /contrase[ñn]a|\bclave\b|\bpass(word)?\b|usuario\s*y\s*contrase|cod\.\s*con|c[oó]digo\s*(de\s*)?prestador|\bpin\b|alias|\bcbu\b|\bcvu\b|mercado\s*pago|\bm\.?\s*p\.?\s*[:/]|cuenta\s+a\s+nombre|ambas\s+cuentas|\btel[eé]?f?\.?\s*[:\d]|\bcel\.?\s*[:\d]|whatsapp\s*personal|\b264[\s-]?\d{6,7}\b|factura\s*(x|por)\s*(aclisa|sarmiento|sanatorio)|no\s+hace\s+factura|imprimir\s*doble|planilla\s*interna|sancor\s+\d{4,}/i;

            const sanitizeDoctorRow = (row: any) => {
                // Si ya tiene ficha curada por IA (portal_public_card), usarla prioritariamente
                const ai = row.portal_public_card && typeof row.portal_public_card === 'object' ? row.portal_public_card : null;
                if (ai && (ai.nombre_limpio || ai.sede_legible || ai.horarios_legibles?.length || ai.consulta_particular || ai.obras_sociales_aceptadas?.length)) {
                    const horariosList = Array.isArray(ai.horarios_legibles) ? ai.horarios_legibles.filter(Boolean) : [];
                    return {
                        id: row.id,
                        nombre: String(ai.nombre_limpio || row.profesional_nombre || '').trim(),
                        nombreOriginal: String(row.profesional_nombre || '').trim(),
                        especialidad: String(row.especialidad || 'Sin especificar').trim(),
                        consultorio: '',
                        sedes: String(ai.sede_legible || '').trim(),
                        horarios: horariosList.join(' · '),
                        horariosList,
                        practicas: Array.isArray(ai.practicas_aranceles) ? ai.practicas_aranceles.join(' · ') : '',
                        practicasList: Array.isArray(ai.practicas_aranceles) ? ai.practicas_aranceles.filter(Boolean) : [],
                        consultaParticular: String(ai.consulta_particular || '').trim(),
                        adicionalPlus: String(ai.adicional_resumen || '').trim(),
                        soloParticular: Boolean(ai.solo_particular),
                        obrasSociales: Array.isArray(ai.obras_sociales_aceptadas) ? ai.obras_sociales_aceptadas.filter(Boolean) : [],
                        obrasSocialesNoAceptadas: Array.isArray(ai.obras_sociales_no_aceptadas) ? ai.obras_sociales_no_aceptadas.filter(Boolean) : [],
                        edadesCondiciones: String(ai.edades_atencion || '').trim(),
                        notasPublicas: ai.notas_paciente ? [String(ai.notas_paciente).trim()] : [],
                        curatedByAi: true,
                        updatedAt: row.portal_public_updated_at || row.updated_at || null,
                    };
                }

                const rawText = String(row.condiciones_consulta || '');
                const lines = rawText
                    .split(/\r?\n/)
                    .map((l) => l.replace(/^[•♠\-*]+\s*/, '').trim())
                    .filter(Boolean);

                let consultaParticular = '';
                let adicionalPlus = '';
                let horarios = '';
                let sedes = '';
                let practicas = '';
                let edadesCondiciones = '';
                const obrasSocialesLines: string[] = [];
                const notasPublicas: string[] = [];

                for (const line of lines) {
                    if (/^\[Datos Operativos SALUS/i.test(line)) continue;
                    if (/^Especialidad SALUS:/i.test(line)) continue;
                    if (/^Matr[ií]cula\s*\(MP\):/i.test(line)) continue;
                    if (/^Duraci[oó]n est[aá]ndar/i.test(line)) continue;
                    if (/^Consultorio\s*\/\s*Sector:/i.test(line)) continue;

                    if (/^D[ií]as y Horarios habituales en SALUS:/i.test(line)) {
                        horarios = line.replace(/^D[ií]as y Horarios habituales en SALUS:\s*/i, '').trim();
                        continue;
                    }
                    if (/^Sedes de Atenci[oó]n:/i.test(line)) {
                        sedes = line.replace(/^Sedes de Atenci[oó]n:\s*/i, '').trim();
                        continue;
                    }
                    if (/^Pr[aá]cticas\s*\/\s*Tipos de turno frecuentes:/i.test(line)) {
                        practicas = line.replace(/^Pr[aá]cticas\s*\/\s*Tipos de turno frecuentes:\s*/i, '').trim();
                        continue;
                    }

                    // Bloqueo estricto de líneas con datos internos, contraseñas, teléfonos o alias bancarios
                    if (SENSITIVE_LINE_RE.test(line)) continue;
                    // Descartar líneas que son solo matrícula suelta (ej: "MP 5034" o "4584MP")
                    if (/^(m\.?p\.?\s*[:.]?\s*\d+|\d+\s*m\.?p\.?)$/i.test(line)) continue;

                    // Extraer campos estructurados útiles para el paciente
                    if (!consultaParticular && /particular\s*[:=]?\s*\$?\s*[\d.,]+/i.test(line)) {
                        const m = line.match(/particular\s*[:=]?\s*(\$?\s*[\d.,]+(?:\s*mil)?)/i);
                        if (m) consultaParticular = m[1].startsWith('$') ? m[1] : `$${m[1]}`;
                    }
                    if (!adicionalPlus && /(adicional|plus|coseguro|cobra\s*\$)/i.test(line)) {
                        adicionalPlus = line.slice(0, 140);
                    }
                    if (/(obra\s*social|obras\s*sociales|osde|swiss|provincia|\bosp\b|damsu|sancor|medife|galeno|jer[aá]rquic|boreal|sin\s+plus|no\s+trabaja|solo\s+particular|recibe\s+todas)/i.test(line)) {
                        obrasSocialesLines.push(line.slice(0, 160));
                    } else if (/(menores|mayores|a[ñn]os|ni[ñn]os|pediatr|embaraz|adultos|sobreturno)/i.test(line)) {
                        edadesCondiciones = edadesCondiciones ? `${edadesCondiciones} · ${line}` : line;
                    } else if (line.length >= 6 && notasPublicas.length < 4) {
                        notasPublicas.push(line.slice(0, 160));
                    }
                }

                const soloParticular = /no\s+trabaja\s+con\s+(ninguna\s+)?obra\s+social|solo\s+particular/i.test(
                    obrasSocialesLines.join(' ') + ' ' + notasPublicas.join(' ')
                );

                return {
                    id: row.id,
                    nombre: String(row.profesional_nombre || '').trim(),
                    especialidad: String(row.especialidad || 'Sin especificar').trim(),
                    consultorio: String(row.consultorio_actual || '').trim(),
                    sedes: sedes || String(row.consultorio_actual || '').split('·')[0]?.trim() || '',
                    horarios,
                    practicas,
                    consultaParticular,
                    adicionalPlus,
                    soloParticular,
                    obrasSociales: Array.from(new Set(obrasSocialesLines)).slice(0, 4),
                    edadesCondiciones: edadesCondiciones.slice(0, 160),
                    notasPublicas,
                    updatedAt: row.updated_at || null,
                };
            };

            const { data: rows, error: docErr } = await supabase
                .from('contact_center_doctor_parameters')
                .select('id, profesional_nombre, especialidad, consultorio_actual, condiciones_consulta, portal_public_card, portal_public_updated_at, updated_at')
                .order('profesional_nombre', { ascending: true })
                .limit(700);

            if (docErr) return json({ error: docErr.message }, 500);

            const sanitized = (rows || [])
                .map(sanitizeDoctorRow)
                .filter((d) => d.nombre && d.nombre.length >= 3);

            const q = String(body.query || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
            const espFilter = String(body.especialidad || '').trim().toLowerCase();
            const osFilter = String(body.obraSocial || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

            const filtered = sanitized.filter((d) => {
                if (espFilter && espFilter !== 'todas' && !d.especialidad.toLowerCase().includes(espFilter)) return false;
                if (osFilter && osFilter !== 'todas') {
                    const hayOs = `${d.obrasSociales.join(' ')} ${d.adicionalPlus} ${d.notasPublicas.join(' ')}`
                        .toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
                    if (osFilter === 'particular') {
                        if (!d.consultaParticular && !d.soloParticular) return false;
                    } else {
                        if (d.soloParticular) return false;
                        const matchDirect = hayOs.includes(osFilter) || hayOs.includes('todas');
                        if (!matchDirect) return false;
                    }
                }
                if (q) {
                    const hay = `${d.nombre} ${d.especialidad} ${d.sedes} ${d.horarios} ${d.practicas} ${d.obrasSociales.join(' ')} ${d.adicionalPlus} ${d.consultaParticular} ${d.notasPublicas.join(' ')}`
                        .toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
                    const tokens = q.split(/\s+/).filter(Boolean);
                    if (!tokens.every((t) => hay.includes(t))) return false;
                }
                return true;
            });

            const richnessScore = (d: any) =>
                (d.consultaParticular ? 4 : 0) +
                (d.adicionalPlus ? 3 : 0) +
                (d.obrasSociales?.length ? 2 : 0) +
                (d.practicasList?.length ? 2 : 0) +
                (d.edadesCondiciones ? 1 : 0);

            filtered.sort((a: any, b: any) => {
                const diff = richnessScore(b) - richnessScore(a);
                if (diff !== 0) return diff;
                return a.nombre.localeCompare(b.nombre, 'es');
            });

            const especialidades = Array.from(
                new Set(sanitized.map((d) => d.especialidad).filter((e) => e && e !== 'Sin especificar'))
            ).sort((a, b) => a.localeCompare(b, 'es'));

            return json({
                ok: true,
                total: filtered.length,
                especialidades,
                doctors: filtered.slice(0, 120),
                disclaimer: 'Valores y coberturas orientativos sujetos a confirmación en recepción al momento de la atención.',
            });
        }

        return json({ error: 'Acción no reconocida.' }, 400);
    } catch (err: any) {
        console.error('[portal-api] Error:', err);
        return json({ error: 'Error interno en el Portal del Paciente.' }, 500);
    }
});
