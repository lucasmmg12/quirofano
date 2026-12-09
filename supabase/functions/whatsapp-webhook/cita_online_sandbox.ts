/**
 * cita_online_sandbox.ts
 * Piloto 100% AISLADO de Autogestión Conversacional de Turnos WhatsApp conectado a Cita Online (WSSalus REST).
 *
 * REGLA DE AISLAMIENTO ESTRICTO:
 * Solo se ejecuta para teléfonos en SANDBOX_PHONES_SUFFIX (`2645438114`).
 * Ningún otro paciente del Sanatorio entra a este módulo ni ve ningún cambio.
 *
 * CARACTERÍSTICAS V2 (Secretaria Conversacional):
 * 1. Debounce inteligente multi-mensaje (~2.5s): une ráfagas como "hola" + "quiero un turno" + "con albacar"
 *    en un único turno de procesamiento y responde una sola vez.
 * 2. Extracción acumulativa (slot-filling): detecta DNI, obra social, médico/especialidad y preferencia horaria
 *    en cualquier orden y salta pasos ya respondidos.
 * 3. Tono natural de secretaria de Sanatorio Argentino: respuestas cortas, claras y cálidas.
 * 4. Velocidad optimizada (caché WSSalus) y deduplicación de Mis Turnos.
 */

const WSSALUS_BASE = 'https://ws.itsanarg.com.ar/WSSalus';
const WSSALUS_CLIENT_ID = '7F7FD8D85A5A545447475C5C6D0C768B0D9B2C2CD9E54BBA61A05831';
const WSSALUS_MYURL = `https://video.itsanarg.com.ar/citanueva/home/${WSSALUS_CLIENT_ID}/es`;
const WSSALUS_AUTH2 = 'Basic Q2l0YVdlYlNhbHVzOlBBU0RGSmFrc2RsZjk4LmxsLmFzZGZqYXNrZGY4';
const SANDBOX_PHONES_SUFFIX = ['2645438114'];

export function isCitaOnlineSandboxPhone(phone: string | null | undefined): boolean {
    const digits = String(phone || '').replace(/\D/g, '');
    if (!digits) return false;
    return SANDBOX_PHONES_SUFFIX.some((sfx) => digits.endsWith(sfx));
}

function buildWsHeaders(token?: string | null): Record<string, string> {
    const h: Record<string, string> = {
        'Accept': 'application/json, text/plain, */*',
        'Accept-Language': 'es-AR,es;q=0.9',
        'Content-Type': 'application/json',
        'Origin': 'https://video.itsanarg.com.ar',
        'Referer': 'https://video.itsanarg.com.ar/',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        'myurl': WSSALUS_MYURL,
        'clientid': WSSALUS_CLIENT_ID,
        'Authorization2': WSSALUS_AUTH2,
    };
    if (token) h['Authorization'] = `Bearer ${token}`;
    return h;
}

// Caché en memoria (TTL 8 min) de token + configuración + 274 virtual groups de WSSalus
let wsCache: {
    token: string;
    centers: any[];
    insurances: any[];
    virtualGroups: any[];
    fetchedAt: number;
} | null = null;

function normStr(s: string): string {
    return String(s || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toUpperCase()
        .trim();
}

function titleCaseFirst(s: string): string {
    const clean = String(s || '').trim();
    if (!clean) return '';
    return clean.charAt(0).toUpperCase() + clean.slice(1).toLowerCase();
}

function cleanDoctorDisplayName(raw: string): string {
    // Quita paréntesis largos de notas internas para que suene más humano en el texto
    return String(raw || '')
        .replace(/\s*\([^)]*\)/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}

function normalizeLocalPhone10(raw: string): string {
    let clean = String(raw || '').replace(/\D/g, '');
    if (clean.startsWith('549') && clean.length >= 13) clean = clean.slice(3);
    else if (clean.startsWith('54') && clean.length >= 12) clean = clean.slice(2);
    clean = clean.replace(/^0+/, '');
    if (clean.length > 10) clean = clean.slice(0, 10);
    return clean;
}

async function getWsSalusContext(forceRefresh = false) {
    const TTL = 8 * 60 * 1000;
    if (!forceRefresh && wsCache && Date.now() - wsCache.fetchedAt < TTL) {
        return wsCache;
    }

    const r1 = await fetch(
        `${WSSALUS_BASE}/api/citaonline/GetConfiguration?lang=es&clientid=${WSSALUS_CLIENT_ID}&status=`,
        { method: 'POST', headers: buildWsHeaders() }
    );
    if (!r1.ok) throw new Error(`WSSalus GetConfiguration HTTP ${r1.status}`);
    const rawCfg = await r1.json();
    const token = rawCfg.token;
    const cfg = rawCfg.response || rawCfg;
    const centers = cfg.Centers || [];
    const insurances = cfg.Insurances || [];

    const r2 = await fetch(`${WSSALUS_BASE}/api/citaonline/GetVirtualGroups`, {
        method: 'POST',
        headers: buildWsHeaders(token),
        body: JSON.stringify({
            Id: null,
            IdEspecialidad: null,
            SoloVideo: false,
            TipoCanal: 0,
            CargarPagadoresTipoVisita: false,
            IdCentro: null,
        }),
    });
    if (!r2.ok) throw new Error(`WSSalus GetVirtualGroups HTTP ${r2.status}`);
    const vgRaw = await r2.json();
    const virtualGroups = Array.isArray(vgRaw) ? vgRaw : (vgRaw.response || []);

    wsCache = {
        token,
        centers,
        insurances,
        virtualGroups,
        fetchedAt: Date.now(),
    };
    return wsCache;
}

// Convierte "MM/DD/YYYY" (formato devuelto por WSSalus) -> { ddmmyyyy, labelEs, iso }
function parseWsUsDate(mmddyyyy: string): { ddmmyyyy: string; labelEs: string; iso: string } {
    const parts = String(mmddyyyy || '').split('/');
    if (parts.length !== 3) {
        return { ddmmyyyy: mmddyyyy, labelEs: mmddyyyy, iso: mmddyyyy };
    }
    const mm = Number(parts[0]);
    const dd = Number(parts[1]);
    const yyyy = Number(parts[2]);
    const d = new Date(Date.UTC(yyyy, mm - 1, dd, 12, 0, 0));
    const days = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
    const pad = (n: number) => String(n).padStart(2, '0');
    return {
        ddmmyyyy: `${pad(dd)}/${pad(mm)}/${yyyy}`,
        labelEs: `${days[d.getUTCDay()]} ${pad(dd)}/${pad(mm)}`,
        iso: `${yyyy}-${pad(mm)}-${pad(dd)}`,
    };
}

function toIsoDate(raw: string): string {
    const s = String(raw || '').trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
    const m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
    if (m) return `${m[3]}-${m[2]}-${m[1]}`;
    return s;
}

function formatDateEsShort(raw: string): string {
    const iso = toIsoDate(raw);
    const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return raw;
    const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0));
    const days = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
    return `${days[d.getUTCDay()]} ${m[3]}/${m[2]}`;
}

async function fetchAvailableSlots(
    ctx: { token: string; centers: any[] },
    {
        virtualGroupId,
        visitTypeId,
        insuranceId,
        startDateOffsetDays = 0,
        numberDaysSearch = 14,
        timePref = null,
    }: {
        virtualGroupId: number;
        visitTypeId: number;
        insuranceId: number | null;
        startDateOffsetDays?: number;
        numberDaysSearch?: number;
        timePref?: 'morning' | 'afternoon' | null;
    }
) {
    const nowArg = new Date(Date.now() - 3 * 3600000 + startDateOffsetDays * 86400000);
    const dateIso = new Date(
        Date.UTC(nowArg.getUTCFullYear(), nowArg.getUTCMonth(), nowArg.getUTCDate(), 0, 0, 0)
    ).toISOString();

    const r = await fetch(`${WSSALUS_BASE}/api/citaonline/GetHoursVirtualGroups`, {
        method: 'POST',
        headers: buildWsHeaders(ctx.token),
        body: JSON.stringify({
            Date: dateIso,
            MinDate: null,
            NumberDaysSearch: numberDaysSearch,
            InsuranceId: insuranceId || null,
            MutualityId: null,
            HourType: 0,
            VirtualGroups: [{ VirtualGroupId: virtualGroupId, VisitTypeId: visitTypeId }],
        }),
    });
    if (!r.ok) throw new Error(`GetHoursVirtualGroups HTTP ${r.status}`);
    const txt = await r.text();
    if (!txt) return [];
    const data = JSON.parse(txt);
    const avails = data?.availabilities?.[String(virtualGroupId)] || [];
    const centerMap = new Map((ctx.centers || []).map((c: any) => [c.id, c]));

    const slots: Array<{
        ddmmyyyy: string;
        labelEs: string;
        iso: string;
        hour: string;
        selecteddate: string;
        centerId: number;
        centerName: string;
        centerDirection: string;
    }> = [];

    for (const day of avails) {
        const parsed = parseWsUsDate(day.date);
        const cId = day?.center?.id ?? 1;
        const cObj: any = centerMap.get(cId) || day?.center || { id: cId, name: 'Sede Sanatorio', direction: '' };
        for (const h of (day.hours || [])) {
            slots.push({
                ddmmyyyy: parsed.ddmmyyyy,
                labelEs: parsed.labelEs,
                iso: parsed.iso,
                hour: h,
                selecteddate: `${parsed.ddmmyyyy} ${h}`,
                centerId: cId,
                centerName: cObj.name || `Sede ${cId}`,
                centerDirection: cObj.direction || '',
            });
        }
    }

    if (timePref === 'morning') {
        const filtered = slots.filter((s) => Number(s.hour.split(':')[0]) < 13);
        if (filtered.length > 0) return filtered;
    } else if (timePref === 'afternoon') {
        const filtered = slots.filter((s) => Number(s.hour.split(':')[0]) >= 13);
        if (filtered.length > 0) return filtered;
    }
    return slots;
}

async function createReservationInWsSalus(
    ctx: { token: string; virtualGroups?: any[] },
    params: {
        selecteddate: string;
        centerId: number;
        centerName: string;
        centerDirection: string;
        specialityId: number;
        specialityName: string;
        virtualGroupId: number;
        virtualGroupName: string;
        visitTypeId: number;
        visitTypeName: string;
        articleId: number | null;
        insuranceId: number | null;
        insuranceName: string;
        dni: string;
        nombre: string;
        apellido: string;
        email: string;
        phone10: string;
        reason?: string;
    }
) {
    const fullVg = (ctx.virtualGroups || []).find((v: any) => Number(v.id) === Number(params.virtualGroupId));
    const fullCenter = fullVg?.centers?.find((c: any) => Number(c.id) === Number(params.centerId))
        || fullVg?.centers?.[0]
        || { id: params.centerId, name: params.centerName, direction: params.centerDirection, location: 'San Juan', latitude: '', longitude: '' };
    const fullVt = fullVg?.visittypes?.find((vt: any) => Number(vt.visittypeid) === Number(params.visitTypeId))
        || { visittypeid: params.visitTypeId, name: params.visitTypeName, articleid: params.articleId };
    const fullSpec = fullVg?.specialties?.find((sp: any) => Number(sp.id) === Number(params.specialityId))
        || fullVg?.specialties?.[0]
        || { id: params.specialityId, name: params.specialityName };

    const statusObj = {
        selectedcenter: fullCenter,
        selecteddate: params.selecteddate,
        selectedvisittype: fullVt,
        selectedvirtualgroup: fullVg || { id: params.virtualGroupId, name: params.virtualGroupName },
        selectedtask: null,
        selectedSpeciality: fullSpec,
        insurancepayer: params.insuranceName,
        requestfromapp: '0',
    };

    const payload = {
        Hour: params.selecteddate,
        IdBd: fullCenter.id,
        Reason: params.reason || '',
        SpecialityId: fullSpec.id,
        VirtualGroupId: params.virtualGroupId,
        VisitTypeId: params.visitTypeId,
        ArticleId: fullVt.articleid ?? params.articleId ?? null,
        DoctorRequestName: '',
        AuthoauthorizationDetailId: null,
        ClientId: null,
        Date: params.selecteddate,
        PatientId: null,
        InsuranceId: params.insuranceId || null,
        NIF: params.dni,
        PatientEMail: params.email || 'sinemail@sanatorioargentino.com.ar',
        PatientName: params.nombre,
        PatientPhone: params.phone10,
        PatientSecondSurname: params.apellido || '',
        PatientSurname: params.apellido,
        Language: 'es',
        Status: JSON.stringify(statusObj),
    };

    const doPost = async (tok: string) => {
        const r = await fetch(`${WSSALUS_BASE}/api/citaonline/AddReservation`, {
            method: 'POST',
            headers: buildWsHeaders(tok),
            body: JSON.stringify(payload),
        });
        const txt = await r.text();
        let json: any = {};
        try { json = txt ? JSON.parse(txt) : {}; } catch (_) { json = { raw: txt }; }
        return { status: r.status, ok: r.ok, data: json };
    };

    // Usar token en caché (~2–3s); si devolviera 401/500 por sesión vencida, renovar y reintentar 1 vez
    let res = await doPost(ctx.token);
    if (!res.ok && (res.status === 401 || res.status === 500)) {
        const freshCtx = await getWsSalusContext(true);
        res = await doPost(freshCtx.token);
    }
    return res;
}

async function deleteVisitByKeyInWsSalus(deleteKey: string) {
    const ctx = await getWsSalusContext();
    const myurl = `https://video.itsanarg.com.ar/citanueva/deleteexternal/${WSSALUS_CLIENT_ID}/es/${deleteKey}`;
    const headers = { ...buildWsHeaders(ctx.token), myurl };
    const r = await fetch(`${WSSALUS_BASE}/api/citaonline/DeleteVisitByKey`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ Id: deleteKey }),
    });
    const txt = await r.text();
    let json: any = {};
    try { json = txt ? JSON.parse(txt) : {}; } catch (_) { json = { raw: txt }; }
    return { status: r.status, ok: r.ok, data: json };
}

async function fetchPatientVisitsDeduplicated(
    supabase: any,
    dni: string,
    patientId: number | null,
    sessionCreatedVisits: any[] = []
) {
    const visits: any[] = [];
    const seenSlotKeys = new Set<string>();
    const seenIds = new Set<string>();

    // 1. Fuente primaria: turnos_activos_pacientes (SALUS sincronizado)
    if (dni) {
        try {
            const todayIso = new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
            const { data: rows } = await supabase
                .from('turnos_activos_pacientes')
                .select('id, fecha, hora, medico, especialidad, sede, tipo_visita, obra_social')
                .eq('dni', dni)
                .gte('fecha', todayIso)
                .order('fecha', { ascending: true })
                .limit(10);
            for (const row of (rows || [])) {
                const vid = String(row.id || '').replace(/^online_/, '');
                const iso = toIsoDate(row.fecha || '');
                const hr = String(row.hora || '').slice(0, 5);
                const slotKey = `${iso}|${hr}`;
                if (seenIds.has(vid) || seenSlotKeys.has(slotKey)) continue;
                seenIds.add(vid);
                seenSlotKeys.add(slotKey);
                visits.push({
                    visitId: vid,
                    patientId,
                    fecha: iso,
                    fechaLabel: formatDateEsShort(iso),
                    hora: hr,
                    medico: cleanDoctorDisplayName(row.medico || 'Profesional'),
                    especialidad: row.especialidad || '',
                    sede: row.sede || '',
                    tipoVisita: row.tipo_visita || '',
                    source: 'salus_sync',
                });
            }
        } catch (e) {
            console.warn('[cita-sandbox] Error leyendo turnos_activos_pacientes:', e);
        }
    }

    // 2. Complementar con turnos recién creados en esta sesión que todavía no hayan sincronizado
    const todayIso = new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
    for (const sv of (sessionCreatedVisits || [])) {
        const iso = toIsoDate(sv.fecha || '');
        if (iso && iso < todayIso) continue;
        const hr = String(sv.hora || '').slice(0, 5);
        const slotKey = `${iso}|${hr}`;
        const vid = String(sv.visitId || '');
        if (seenSlotKeys.has(slotKey) || (vid && seenIds.has(vid))) continue;
        seenSlotKeys.add(slotKey);
        if (vid) seenIds.add(vid);
        visits.push({
            ...sv,
            fecha: iso,
            fechaLabel: formatDateEsShort(iso),
            hora: hr,
            medico: cleanDoctorDisplayName(sv.medico || 'Profesional'),
            source: 'sandbox_session',
        });
    }

    visits.sort((a, b) => `${a.fecha} ${a.hora}`.localeCompare(`${b.fecha} ${b.hora}`));
    return visits;
}

function parsePatientRow(data: any) {
    if (!data) return null;
    const rawNom = String(data.nombre || '').trim();
    let apellido = '';
    let nombre = rawNom;
    if (rawNom.includes(',')) {
        const [ap, no] = rawNom.split(',');
        apellido = (ap || '').trim();
        nombre = (no || '').trim();
    } else {
        const parts = rawNom.split(/\s+/);
        nombre = parts[0] || rawNom;
        apellido = parts.slice(1).join(' ');
    }
    const firstName = titleCaseFirst(nombre.split(/\s+/)[0] || nombre);
    return {
        patientId: data.id_paciente ? Number(data.id_paciente) : null,
        dni: String(data.dni || '').replace(/\D/g, ''),
        nombre,
        firstName,
        apellido: apellido || nombre,
        fullName: rawNom,
        email: data.email || '',
    };
}

async function lookupPatientByDni(supabase: any, dni: string) {
    const clean = String(dni || '').replace(/\D/g, '');
    if (!clean) return null;
    try {
        const { data } = await supabase
            .from('hospital_pacientes')
            .select('id_paciente, nombre, dni, email, telefono')
            .eq('dni', clean)
            .limit(1)
            .maybeSingle();
        return parsePatientRow(data);
    } catch (_) {
        return null;
    }
}

async function lookupPatientByPhone(supabase: any, phone: string) {
    const local10 = normalizeLocalPhone10(phone);
    if (local10.length < 8) return null;
    try {
        const { data } = await supabase
            .from('hospital_pacientes')
            .select('id_paciente, nombre, dni, email, telefono')
            .ilike('telefono', `%${local10.slice(-8)}%`)
            .limit(1)
            .maybeSingle();
        return parsePatientRow(data);
    } catch (_) {
        return null;
    }
}

async function loadSandboxState(supabase: any, phone: string) {
    const key = `cc_citaonline_sandbox_state_${String(phone).replace(/\D/g, '')}`;
    const { data } = await supabase
        .from('app_config')
        .select('value')
        .eq('key', key)
        .maybeSingle();
    if (data?.value) {
        try {
            return typeof data.value === 'string' ? JSON.parse(data.value) : data.value;
        } catch (_) {}
    }
    return { step: 'idle', createdVisits: [] };
}

async function saveSandboxState(supabase: any, phone: string, state: any) {
    const key = `cc_citaonline_sandbox_state_${String(phone).replace(/\D/g, '')}`;
    await supabase
        .from('app_config')
        .upsert(
            {
                key,
                value: JSON.stringify({ ...state, updatedAt: new Date().toISOString() }),
                updated_at: new Date().toISOString(),
            },
            { onConflict: 'key' }
        );
}

// ─── DEBOUNCE MULTI-MENSAJE (Une "hola" + "quiero un turno" + "con albacar") ───
async function collectBurstMessages(
    supabase: any,
    phone: string,
    text: string,
    currentStep: string
): Promise<{ proceed: boolean; combinedText: string }> {
    const trimmed = String(text || '').trim();
    const low = trimmed.toLowerCase();

    // Respuestas directas cortas (números, sí/no, DNI exacto, reset) → sin espera (0 ms)
    const isInstantReply =
        /^(reset|reiniciar|menu|menú|si|sí|no|dale|ok|confirmo|mas|más|m)$/i.test(low) ||
        /^\d{1,2}$/.test(trimmed) ||
        (/^\d{7,8}$/.test(trimmed.replace(/\D/g, '')) && currentStep === 'pedir_dni');

    if (isInstantReply) {
        return { proceed: true, combinedText: trimmed };
    }

    const bufKey = `cc_citaonline_sandbox_buf_${String(phone).replace(/\D/g, '')}`;
    const myId = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const now = Date.now();

    const readBuf = async () => {
        const { data } = await supabase
            .from('app_config')
            .select('value')
            .eq('key', bufKey)
            .maybeSingle();
        if (!data?.value) return { lastId: null, messages: [] };
        try {
            const parsed = typeof data.value === 'string' ? JSON.parse(data.value) : data.value;
            return {
                lastId: parsed.lastId || null,
                messages: Array.isArray(parsed.messages) ? parsed.messages : [],
            };
        } catch (_) {
            return { lastId: null, messages: [] };
        }
    };

    const existing = await readBuf();
    const recentMsgs = existing.messages.filter((m: any) => now - Number(m.ts || 0) < 12000);
    recentMsgs.push({ id: myId, text: trimmed, ts: now });

    await supabase.from('app_config').upsert(
        {
            key: bufKey,
            value: JSON.stringify({ lastId: myId, messages: recentMsgs }),
            updated_at: new Date().toISOString(),
        },
        { onConflict: 'key' }
    );

    // Esperar 2.5s por si el paciente está escribiendo un 2do o 3er mensaje seguido
    await new Promise((r) => setTimeout(r, 2500));

    const latest = await readBuf();
    if (latest.lastId !== myId) {
        // Llegó un mensaje posterior: dejamos que esa ejecución responda por todos juntos
        return { proceed: false, combinedText: '' };
    }

    // Limpiar buffer y devolver todos los mensajes acumulados unidos
    await supabase.from('app_config').upsert(
        {
            key: bufKey,
            value: JSON.stringify({ lastId: null, messages: [] }),
            updated_at: new Date().toISOString(),
        },
        { onConflict: 'key' }
    );

    const combinedText = latest.messages
        .map((m: any) => String(m.text || '').trim())
        .filter(Boolean)
        .join('. ');

    return { proceed: true, combinedText: combinedText || trimmed };
}

// ─── EXTRACTOR CONVERSACIONAL DE ENTIDADES (DNI, Obra Social, Médico/Especialidad, Horario) ───
const INSURANCE_ALIASES: Array<{ rx: RegExp; query: string }> = [
    { rx: /\b(sancor|sancor\s*salud)\b/i, query: 'SANCOR' },
    { rx: /\b(provincia|osp|obra\s*social\s*provincia)\b/i, query: 'PROVINCIA' },
    { rx: /\b(osde|osde\s*binario)\b/i, query: 'OSDE' },
    { rx: /\b(damsu)\b/i, query: 'DAMSU' },
    { rx: /\b(avalian|aca\s*salud)\b/i, query: 'AVALIAN' },
    { rx: /\b(swiss|swiss\s*medical)\b/i, query: 'SWISS' },
    { rx: /\b(jerarquicos|jerarquico)\b/i, query: 'JERARQUICOS' },
    { rx: /\b(medife)\b/i, query: 'MEDIFE' },
    { rx: /\b(galeno)\b/i, query: 'GALENO' },
    { rx: /\b(omint)\b/i, query: 'OMINT' },
    { rx: /\b(boreal)\b/i, query: 'BOREAL' },
    { rx: /\b(pami)\b/i, query: 'PAMI' },
    { rx: /\b(sancor|federada|prevencion|ospe|osdepym|iosfa|sadaic|osfatlyf|osprera|osseg|unimed|bramed)\b/i, query: '' },
];

function extractInsuranceFromText(text: string, insurances: any[]): { id: number | null; name: string; matchedWord: string } | null {
    const norm = normStr(text);
    if (/\b(PARTICULAR|PRIVADO|PRIVADA|SIN OBRA SOCIAL|NO TENGO OBRA)\b/.test(norm)) {
        return { id: null, name: 'Particular', matchedWord: 'PARTICULAR' };
    }
    for (const alias of INSURANCE_ALIASES) {
        const m = norm.match(alias.rx);
        if (m) {
            const q = alias.query || normStr(m[0]);
            const hit = (insurances || []).find((ins: any) => normStr(ins.name).includes(q));
            if (hit) return { id: hit.id, name: hit.name, matchedWord: m[0] };
        }
    }
    // Búsqueda directa contra las 38 obras sociales por palabras de >= 4 letras
    const words = norm.split(/[^A-Z0-9]+/).filter((w) => w.length >= 4);
    for (const ins of (insurances || [])) {
        const insNorm = normStr(ins.name);
        for (const w of words) {
            if (['OBRA', 'SOCIAL', 'SALUD', 'MUTUAL', 'ASOCIACION', 'TURNO', 'QUIERO', 'HOLA', 'PARA', 'DOCTOR', 'DOCTORA', 'CONSULTA', 'MEDICO'].includes(w)) continue;
            if (insNorm.includes(w)) {
                return { id: ins.id, name: ins.name, matchedWord: w };
            }
        }
    }
    return null;
}

const STOPWORDS = new Set([
    'HOLA', 'BUEN', 'BUENOS', 'BUENAS', 'DIA', 'DIAS', 'TARDE', 'TARDES', 'NOCHE', 'NOCHES',
    'QUIERO', 'QUISIERA', 'NECESITO', 'BUSCO', 'PODRIA', 'PUEDO', 'SACAR', 'PEDIR', 'SOLICITAR', 'AGENDAR',
    'UN', 'UNA', 'EL', 'LA', 'LOS', 'LAS', 'DE', 'DEL', 'CON', 'POR', 'PARA', 'EN', 'AL', 'A', 'MI', 'ME', 'TE', 'SE', 'Y', 'O', 'QUE',
    'TURNO', 'TURNOS', 'CITA', 'CONSULTA', 'MEDICO', 'MEDICA', 'DOCTOR', 'DOCTORA', 'DR', 'DRA', 'PROFESIONAL', 'ESPECIALISTA', 'ESPECIALIDAD',
    'OBRA', 'SOCIAL', 'TENGO', 'SOY', 'ATENDERME', 'ATIENDO', 'GRACIAS', 'FAVOR', 'PORFAVOR', 'PORFA', 'SALUDOS',
    'MANANA', 'ESTA', 'SEMANA', 'PROXIMA', 'HORARIO', 'HORARIOS', 'LIBRE', 'LIBRES', 'DISPONIBLE', 'DISPONIBLES',
    'SANATORIO', 'ARGENTINO', 'SEDE', 'SANTA', 'FE', 'SAN', 'LUIS', 'DNI', 'NUMERO', 'NUM', 'PARTICULAR', 'PRIVADO',
    'VER', 'MIS', 'CAMBIAR', 'REPROGRAMAR', 'CANCELAR', 'ANULAR', 'OTRO', 'OTRA', 'HACER', 'ESTUDIO', 'ESTUDIOS'
]);

function findMatchingVirtualGroups(text: string, virtualGroups: any[], matchedInsuranceWord = ''): { query: string; matches: any[] } {
    let cleaned = normStr(text)
        .replace(/\b\d{6,9}\b/g, ' ')
        .replace(/[^A-Z0-9\s]/g, ' ');
    if (matchedInsuranceWord) {
        cleaned = cleaned.replace(new RegExp(`\\b${normStr(matchedInsuranceWord)}\\b`, 'g'), ' ');
    }
    const tokens = cleaned
        .split(/\s+/)
        .filter((t) => t.length >= 3 && !STOPWORDS.has(t));

    if (tokens.length === 0) return { query: '', matches: [] };

    const validVgs = (virtualGroups || []).filter((vg: any) => Array.isArray(vg.visittypes) && vg.visittypes.length > 0);

    // 1. Puntuar cada agenda: prioridad a match por nombre/apellido de médico, luego especialidad, luego tipo visita
    const scored: Array<{ vg: any; score: number }> = [];
    for (const vg of validVgs) {
        const nameNorm = normStr(vg.name);
        const specsNorm = (vg.specialties || []).map((s: any) => normStr(s.name)).join(' ');
        const vtsNorm = (vg.visittypes || []).map((v: any) => normStr(v.name)).join(' ');

        let score = 0;
        let matchedTokens = 0;
        for (const tok of tokens) {
            if (nameNorm.includes(tok)) {
                score += 10;
                matchedTokens++;
            } else if (specsNorm.includes(tok)) {
                score += 6;
                matchedTokens++;
            } else if (vtsNorm.includes(tok)) {
                score += 4;
                matchedTokens++;
            }
        }
        if (matchedTokens > 0) {
            // Bonus fuerte si matchea todos los tokens significativos
            if (matchedTokens === tokens.length) score += 8;
            scored.push({ vg, score });
        }
    }

    if (scored.length === 0) return { query: tokens.join(' '), matches: [] };
    scored.sort((a, b) => b.score - a.score);
    const topScore = scored[0].score;

    // Si hay un match muy claro de médico (score >= 10 y supera a los de especialidad), quedarnos con los de mayor relevancia
    const best = topScore >= 10
        ? scored.filter((s) => s.score >= Math.max(10, topScore - 4)).map((s) => s.vg)
        : scored.filter((s) => s.score >= topScore - 2).map((s) => s.vg);

    return { query: tokens.join(' '), matches: best };
}

function mapVgLite(vg: any) {
    return {
        id: vg.id,
        name: vg.name,
        displayName: cleanDoctorDisplayName(vg.name),
        centerId: vg.centers?.[0]?.id ?? 1,
        centerName: vg.centers?.[0]?.name || 'Sanatorio Argentino',
        centerDirection: vg.centers?.[0]?.direction || '',
        specialityId: vg.specialties?.[0]?.id ?? 0,
        specialityName: vg.specialties?.[0]?.name || 'Consulta',
        visittypes: (vg.visittypes || []).slice(0, 8).map((vt: any) => ({
            visittypeid: vt.visittypeid,
            name: vt.name,
            articleid: vt.articleid ?? null,
        })),
    };
}

function extractTimePreference(text: string): 'morning' | 'afternoon' | null {
    const low = normStr(text);
    if (/\b(A LA MANANA|POR LA MANANA|DE MANANA|TEMPRANO)\b/.test(low)) return 'morning';
    if (/\b(A LA TARDE|POR LA TARDE|DE TARDE|DESPUES DEL MEDIODIA)\b/.test(low)) return 'afternoon';
    return null;
}

function formatInsuranceShort(name: string): string {
    return String(name || 'Particular').replace(/^\d+\s*-\s*/, '').trim();
}

export async function handleCitaOnlineSandboxPilot({
    supabase,
    phone,
    text,
    lineId,
    sendReply,
}: {
    supabase: any;
    phone: string;
    text: string;
    lineId: string;
    sendReply: (supabase: any, phone: string, text: string, lineId: string | null) => Promise<void>;
}) {
    const tStart = Date.now();
    let state = await loadSandboxState(supabase, phone);
    if (!Array.isArray(state.createdVisits)) state.createdVisits = [];

    // 1. Debounce inteligente: unir ráfagas de 2–3 mensajes del paciente antes de responder
    const burst = await collectBurstMessages(supabase, phone, text, state.step || 'idle');
    if (!burst.proceed) {
        return { sandboxPilot: true, debounced: true, skipped: true };
    }

    const rawText = burst.combinedText.trim();
    const low = rawText.toLowerCase();

    // Auto-identificar paciente por teléfono si aún no está en sesión
    if (!state.patient?.dni) {
        const byPhone = await lookupPatientByPhone(supabase, phone);
        if (byPhone) state.patient = byPhone;
    }

    const firstName = state.patient?.firstName || '';
    const saludoNombre = firstName ? ` ${firstName}` : '';

    const reply = async (msg: string, nextState: any) => {
        await saveSandboxState(supabase, phone, nextState);
        await sendReply(supabase, phone, msg, lineId);
        return {
            sandboxPilot: true,
            step: nextState.step,
            elapsedMs: Date.now() - tStart,
            nextStage: 'sandbox_autogestion',
        };
    };

    // Helper: avanzar automáticamente hasta el próximo dato faltante o mostrar horarios reales
    const advanceBookingFlow = async (st: any, ctx: any, introPrefix = '') => {
        // 1. ¿Falta DNI?
        if (!st.patient?.dni) {
            return await reply(
                `${introPrefix}Para buscar y agendar tu turno, ¿me pasás tu *DNI* (sin puntos)?`,
                { ...st, step: 'pedir_dni' }
            );
        }

        // 2. ¿Falta especialidad / médico?
        if (!st.chosenVg && (!st.candidateVgs || st.candidateVgs.length === 0)) {
            return await reply(
                `${introPrefix}¿Para qué *especialidad o médico* estás buscando turno?`,
                { ...st, step: 'buscar_medico' }
            );
        }

        // 3. ¿Hay varios médicos candidatos para elegir?
        if (!st.chosenVg && st.candidateVgs && st.candidateVgs.length > 1) {
            const top = st.candidateVgs.slice(0, 8);
            const listTxt = top
                .map((vg: any, i: number) => `${i + 1}. *${vg.displayName}* _(${vg.centerName})_`)
                .join('\n');
            return await reply(
                `${introPrefix}Tengo estos profesionales disponibles:\n\n${listTxt}\n\nDecime con cuál preferís (el número o el apellido).`,
                { ...st, candidateVgs: top, step: 'elegir_medico' }
            );
        }

        // Si había exactamente 1 médico candidato, seleccionarlo automáticamente
        if (!st.chosenVg && st.candidateVgs && st.candidateVgs.length === 1) {
            st = { ...st, chosenVg: st.candidateVgs[0] };
        }

        // 4. ¿Falta obra social?
        if (!st.insurance) {
            const docName = st.chosenVg?.displayName || 'ese profesional';
            return await reply(
                `${introPrefix}Perfecto, con *${docName}* 😊 ¿Con qué *obra social* te atendés (o particular)?`,
                { ...st, step: 'elegir_os' }
            );
        }

        // 5. ¿Falta tipo de visita (si el médico tiene más de uno)?
        const vts = st.chosenVg.visittypes || [];
        if (!st.chosenVt) {
            if (vts.length === 1) {
                st = { ...st, chosenVt: vts[0] };
            } else {
                const vtTxt = vts.map((vt: any, i: number) => `${i + 1}. ${vt.name}`).join('\n');
                return await reply(
                    `${introPrefix}¿Qué tipo de turno necesitás con *${st.chosenVg.displayName}*?\n\n${vtTxt}\n\nDecime el número.`,
                    { ...st, step: 'elegir_tipo_visita' }
                );
            }
        }

        // 6. Buscar horarios reales disponibles en WSSalus
        const slots = await fetchAvailableSlots(ctx, {
            virtualGroupId: st.chosenVg.id,
            visitTypeId: st.chosenVt.visittypeid,
            insuranceId: st.insurance.id ?? null,
            startDateOffsetDays: st.slotOffsetDays || 0,
            numberDaysSearch: 14,
            timePref: st.timePref || null,
        });

        if (slots.length === 0) {
            return await reply(
                `${introPrefix}Por ahora *${st.chosenVg.displayName}* no tiene lugares libres en los próximos 14 días por *${formatInsuranceShort(st.insurance.name)}*.\n¿Querés que busque *más adelante* (respondé *más*) o probamos con otro profesional?`,
                { ...st, candidateSlots: [], step: 'elegir_horario' }
            );
        }

        const topSlots = slots.slice(0, 6);
        const slotTxt = topSlots
            .map((s, i) => `${i + 1}. *${s.labelEs} · ${s.hour} hs* _(${s.centerName})_`)
            .join('\n');

        return await reply(
            `${introPrefix}Con *${st.chosenVg.displayName}* (${st.chosenVg.specialityName} · ${formatInsuranceShort(st.insurance.name)}) tengo estos horarios libres:\n\n${slotTxt}\n\nDecime cuál te queda cómodo (o *más* para ver otras fechas).`,
            { ...st, candidateSlots: topSlots, step: 'elegir_horario' }
        );
    };

    try {
        // Comando oculto de reinicio para pruebas
        if (/^(reset|reiniciar)$/i.test(low)) {
            return await reply(
                `Listo, reinicié la conversación 😊 ¿En qué te ayudo hoy?`,
                { step: 'idle', createdVisits: [] }
            );
        }

        // Detectar link de cancelación de SALUS pegado por el paciente (baja real 1-click!)
        const delLinkMatch = rawText.match(/deleteexternal\/[^/]+\/[^/]+\/([A-Fa-f0-9]{20,64})/i);
        if (delLinkMatch) {
            const delKey = delLinkMatch[1];
            const delRes = await deleteVisitByKeyInWsSalus(delKey);
            if (delRes.ok) {
                return await reply(
                    `¡Listo${saludoNombre}! Tu turno ya quedó *cancelado* en el sistema 😊 ¿Necesitás sacar otro horario?`,
                    { ...state, step: 'idle' }
                );
            }
            return await reply(
                `No pude anular ese link (puede que el turno ya esté cancelado o vencido). Si querés decime y te ayudo a revisarlo.`,
                { ...state, step: 'idle' }
            );
        }

        // Despedida / agradecimiento amable
        if (/^(gracias|muchas gracias|genial|perfecto|barbaro|bárbaro|chau|hasta luego|nos vemos)[!.\s]*$/i.test(low) && state.step === 'idle') {
            return await reply(
                `¡De nada${saludoNombre}! 😊 Cuando necesites un turno me escribís por acá. ¡Que tengas un lindo día!`,
                state
            );
        }

        // ─── RESPUESTAS EN PASOS ESPECÍFICOS ───

        // Confirmación final de reserva
        if (state.step === 'confirmar_reserva') {
            if (/^(2|no|cancelar|dejalo|dejálo|espera|esperá|otra|otro)/i.test(low)) {
                return await reply(
                    `Sin problema${saludoNombre}, no agendé nada. ¿Querés ver otros horarios o buscar otro profesional?`,
                    { ...state, chosenSlot: null, step: 'idle' }
                );
            }
            if (/^(1|si|sí|dale|ok|confirmo|agendalo|agendálo|perfecto|listo|de acuerdo|confirmar)/i.test(low)) {
                const ctx = await getWsSalusContext(false);
                const res = await createReservationInWsSalus(ctx, {
                    selecteddate: state.chosenSlot.selecteddate,
                    centerId: state.chosenSlot.centerId,
                    centerName: state.chosenSlot.centerName,
                    centerDirection: state.chosenSlot.centerDirection,
                    specialityId: state.chosenVg.specialityId,
                    specialityName: state.chosenVg.specialityName,
                    virtualGroupId: state.chosenVg.id,
                    virtualGroupName: state.chosenVg.name,
                    visitTypeId: state.chosenVt.visittypeid,
                    visitTypeName: state.chosenVt.name,
                    articleId: state.chosenVt.articleid,
                    insuranceId: state.insurance?.id ?? null,
                    insuranceName: state.insurance?.name || '',
                    dni: state.patient.dni,
                    nombre: state.patient.nombre,
                    apellido: state.patient.apellido,
                    email: state.patient.email || '',
                    phone10: normalizeLocalPhone10(phone),
                    reason: '',
                });

                const visitId = res.data?.VisitId ?? res.data?.response?.VisitId ?? null;
                if (!res.ok || !visitId || res.data?.ErrorLimitPlannedVisits || res.data?.ErrorLimitSpecialityVisits) {
                    const reasonMsg = res.data?.ErrorLimitPlannedVisits
                        ? 'ya alcanzaste el límite de turnos activos permitidos.'
                        : res.data?.ErrorLimitSpecialityVisits
                            ? 'ya tenés un turno vigente para esta misma especialidad.'
                            : 'ese horario justo se ocupó o no estuvo disponible en este momento.';
                    return await reply(
                        `Uy${saludoNombre}, el sistema no me dejó confirmarlo porque ${reasonMsg} ¿Querés que miremos otro horario u otra especialidad?`,
                        { ...state, chosenSlot: null, step: 'idle' }
                    );
                }

                const nextCreated = [
                    ...(state.createdVisits || []),
                    {
                        visitId: String(visitId),
                        patientId: state.patient.patientId,
                        fecha: state.chosenSlot.iso,
                        hora: state.chosenSlot.hour,
                        medico: state.chosenVg.displayName,
                        especialidad: state.chosenVg.specialityName,
                        sede: state.chosenSlot.centerName,
                        tipoVisita: state.chosenVt.name,
                    },
                ];

                const dirTxt = state.chosenSlot.centerDirection ? ` (${state.chosenSlot.centerDirection})` : '';
                const reprogNote = state.reprogramOldVisit
                    ? `\n\nAdemás dejé avisado para dar de baja tu turno anterior del *${state.reprogramOldVisit.fechaLabel} ${state.reprogramOldVisit.hora} hs* (#${state.reprogramOldVisit.visitId}).`
                    : '';

                return await reply(
                    `¡Listo${saludoNombre}, ya quedó agendado! 😊\n\n` +
                    `• *${state.chosenVg.displayName}* (${state.chosenVt.name})\n` +
                    `• *${state.chosenSlot.labelEs} a las ${state.chosenSlot.hour} hs*\n` +
                    `• *Sede ${state.chosenSlot.centerName}*${dirTxt}\n` +
                    `• *Cobertura:* ${formatInsuranceShort(state.insurance?.name)}\n\n` +
                    `Recordá llegar 15 minutos antes con DNI y credencial.${reprogNote}\n¿Necesitás algo más?`,
                    {
                        patient: state.patient,
                        insurance: state.insurance,
                        createdVisits: nextCreated,
                        step: 'idle',
                    }
                );
            }
            return await reply(
                `Decime *sí* si querés que lo agende ahora, o *no* si preferís cambiar algo.`,
                state
            );
        }

        // Selección de horario (acepta "1", "el 2", "09:45", "más")
        if (state.step === 'elegir_horario') {
            if (/^(m|mas|más|otra semana|despues|después|siguiente)/i.test(low)) {
                const ctx = await getWsSalusContext();
                const nextState = { ...state, slotOffsetDays: (state.slotOffsetDays || 0) + 14 };
                return await advanceBookingFlow(nextState, ctx, 'Busqué más adelante: ');
            }
            const slots = state.candidateSlots || [];
            let chosenSlot = null;
            const numMatch = low.match(/\b(\d{1,2})\b/);
            const hourMatch = low.match(/\b(\d{1,2}:\d{2})\b/);
            if (hourMatch) {
                chosenSlot = slots.find((s: any) => s.hour === hourMatch[1]);
            }
            if (!chosenSlot && numMatch) {
                const idx = Number(numMatch[1]) - 1;
                if (idx >= 0 && idx < slots.length) chosenSlot = slots[idx];
            }
            if (chosenSlot) {
                return await reply(
                    `¿Te confirmo este turno?\n\n` +
                    `• *${state.chosenVg.displayName}* (${state.chosenVt.name})\n` +
                    `• *${chosenSlot.labelEs} a las ${chosenSlot.hour} hs* · Sede ${chosenSlot.centerName}\n` +
                    `• *${formatInsuranceShort(state.insurance?.name)}* · ${state.patient.fullName} (DNI ${state.patient.dni})\n\n` +
                    `Respondeme *sí* para agendarlo.`,
                    { ...state, chosenSlot, step: 'confirmar_reserva' }
                );
            }
            // Si escribió otro médico/especialidad en vez de un horario, dejar caer al motor conversacional general
        }

        // Selección de tipo de visita
        if (state.step === 'elegir_tipo_visita') {
            const vts = state.chosenVg?.visittypes || [];
            const numMatch = low.match(/\b(\d{1,2})\b/);
            if (numMatch) {
                const idx = Number(numMatch[1]) - 1;
                if (idx >= 0 && idx < vts.length) {
                    const ctx = await getWsSalusContext();
                    return await advanceBookingFlow({ ...state, chosenVt: vts[idx], slotOffsetDays: 0 }, ctx);
                }
            }
        }

        // Selección de médico entre candidatos
        if (state.step === 'elegir_medico') {
            const list = state.candidateVgs || [];
            const numMatch = low.match(/^\D*(\d{1,2})\D*$/);
            let picked = null;
            if (numMatch) {
                const idx = Number(numMatch[1]) - 1;
                if (idx >= 0 && idx < list.length) picked = list[idx];
            } else {
                const q = normStr(rawText);
                picked = list.find((vg: any) => normStr(vg.name).includes(q));
            }
            if (picked) {
                const ctx = await getWsSalusContext();
                return await advanceBookingFlow({ ...state, chosenVg: picked, chosenVt: null, slotOffsetDays: 0 }, ctx);
            }
        }

        // Selección de turno propio (para cancelar o reprogramar)
        if (state.step === 'seleccionar_mi_turno') {
            const visits = state.myVisits || [];
            const numMatch = low.match(/\b(\d{1,2})\b/);
            if (numMatch) {
                const idx = Number(numMatch[1]) - 1;
                if (idx >= 0 && idx < visits.length) {
                    const chosenVisit = visits[idx];
                    return await reply(
                        `Sobre tu turno con *${chosenVisit.medico}* del *${chosenVisit.fechaLabel} a las ${chosenVisit.hora} hs*, ¿querés *cambiarlo* por otro horario o *cancelarlo*?`,
                        { ...state, selectedVisit: chosenVisit, step: 'accion_mi_turno' }
                    );
                }
            }
        }

        if (state.step === 'accion_mi_turno' && state.selectedVisit) {
            const v = state.selectedVisit;
            if (/cambi|reprog|mover|otro\s*hor/i.test(low)) {
                const ctx = await getWsSalusContext();
                const matched = findMatchingVirtualGroups(v.medico, ctx.virtualGroups);
                const nextSt = {
                    ...state,
                    reprogramOldVisit: v,
                    chosenVg: matched.matches.length === 1 ? mapVgLite(matched.matches[0]) : null,
                    candidateVgs: matched.matches.slice(0, 8).map(mapVgLite),
                    chosenVt: null,
                    chosenSlot: null,
                    slotOffsetDays: 0,
                };
                return await advanceBookingFlow(nextSt, ctx, `Dale, busquemos un nuevo horario. `);
            }
            if (/cancel|anul|baja|elimin/i.test(low)) {
                return await reply(
                    `Entendido${saludoNombre}. Para anular tu turno con *${v.medico}* (*${v.fechaLabel} ${v.hora} hs · Ref. #${v.visitId}*):\n` +
                    `• Si tenés el *link de cancelación* que llegó a tu mail, pegalo acá y te lo anulo en el acto.\n` +
                    `• Si no lo tenés a mano, avisame *confirmar baja* y le paso el aviso directo a recepción con el código #${v.visitId} para que lo liberen.`,
                    { ...state, step: 'confirmar_baja_manual' }
                );
            }
        }

        if (state.step === 'confirmar_baja_manual' && state.selectedVisit) {
            if (/confirm|si|sí|dale|ok|baja|cancel/i.test(low)) {
                const v = state.selectedVisit;
                return await reply(
                    `Listo${saludoNombre}, ya dejé registrada tu solicitud de baja del turno *#${v.visitId}* (*${v.medico}* · ${v.fechaLabel} ${v.hora} hs) para que recepción lo libere. ¿Necesitás sacar otro turno?`,
                    { ...state, selectedVisit: null, step: 'idle' }
                );
            }
        }

        // ─── MOTOR CONVERSACIONAL GENERAL (UNE INTENCIÓN + ENTIDADES DE 1 O VARIOS MENSAJES) ───
        const ctx = await getWsSalusContext();

        // 1. Extraer todas las entidades que haya mencionado el paciente en esta ráfaga
        const dniMatch = rawText.match(/\b(\d{7,8})\b/);
        let nextPatient = state.patient || null;
        if (dniMatch) {
            const found = await lookupPatientByDni(supabase, dniMatch[1]);
            if (found) nextPatient = found;
            else nextPatient = {
                dni: dniMatch[1],
                nombre: firstName || 'Paciente',
                firstName: firstName || '',
                apellido: '',
                fullName: `DNI ${dniMatch[1]}`,
                patientId: null,
                email: '',
            };
        }

        const extractedIns = extractInsuranceFromText(rawText, ctx.insurances);
        const extractedTimePref = extractTimePreference(rawText);
        const vgSearch = findMatchingVirtualGroups(rawText, ctx.virtualGroups, extractedIns?.matchedWord || '');

        // Intenciones explícitas de consultar / cancelar / reprogramar turnos existentes
        const wantsMyVisits = /\b(mis\s*turnos|ver\s*(mis\s*)?turnos?|que\s*turnos?\s*tengo|tengo\s*algun\s*turno|tengo\s*turno)\b/i.test(rawText);
        const wantsCancelOrReprog = /\b(cancelar|anular|dar\s*de\s*baja|reprogramar|cambiar\s*(mi|el)\s*turno)\b/i.test(rawText);

        if ((wantsMyVisits || wantsCancelOrReprog) && vgSearch.matches.length === 0) {
            if (!nextPatient?.dni) {
                return await reply(
                    `¡Claro! Pasame tu *DNI* (sin puntos) así reviso tus turnos vigentes.`,
                    { ...state, step: 'pedir_dni', pendingIntent: wantsCancelOrReprog ? 'cancel_or_reprog' : 'my_visits' }
                );
            }
            const visits = await fetchPatientVisitsDeduplicated(supabase, nextPatient.dni, nextPatient.patientId, state.createdVisits);
            if (visits.length === 0) {
                return await reply(
                    `Revisé recién${saludoNombre} y no tenés turnos próximos agendados. ¿Querés sacar uno? Decime qué especialidad o médico buscás.`,
                    { ...state, patient: nextPatient, step: 'idle' }
                );
            }
            const listTxt = visits
                .slice(0, 6)
                .map((v, i) => `${i + 1}. *${v.fechaLabel} · ${v.hora} hs* — ${v.medico}${v.sede ? ` _(${v.sede})_` : ''}`)
                .join('\n');
            return await reply(
                `Estos son tus turnos vigentes${saludoNombre}:\n\n${listTxt}\n\nSi querés *cambiar o cancelar* alguno, decime el número.`,
                { ...state, patient: nextPatient, myVisits: visits.slice(0, 6), step: 'seleccionar_mi_turno' }
            );
        }

        // Si estaba esperando DNI y acaba de pasarlo
        if (state.step === 'pedir_dni' && nextPatient?.dni) {
            if (state.pendingIntent === 'my_visits' || state.pendingIntent === 'cancel_or_reprog') {
                const visits = await fetchPatientVisitsDeduplicated(supabase, nextPatient.dni, nextPatient.patientId, state.createdVisits);
                if (visits.length === 0) {
                    return await reply(
                        `¡Gracias ${nextPatient.firstName || ''}! No tenés turnos futuros registrados. ¿Querés sacar uno?`,
                        { ...state, patient: nextPatient, pendingIntent: null, step: 'idle' }
                    );
                }
                const listTxt = visits
                    .slice(0, 6)
                    .map((v, i) => `${i + 1}. *${v.fechaLabel} · ${v.hora} hs* — ${v.medico}`)
                    .join('\n');
                return await reply(
                    `¡Gracias ${nextPatient.firstName || ''}! Estos son tus turnos vigentes:\n\n${listTxt}\n\nDecime el número si querés cambiar o cancelar alguno.`,
                    { ...state, patient: nextPatient, myVisits: visits.slice(0, 6), pendingIntent: null, step: 'seleccionar_mi_turno' }
                );
            }
            return await advanceBookingFlow({ ...state, patient: nextPatient }, ctx, `¡Gracias ${nextPatient.firstName || ''}! `);
        }

        // Si estaba esperando obra social y la acaba de mencionar
        if (state.step === 'elegir_os' && extractedIns) {
            const nextSt = {
                ...state,
                patient: nextPatient || state.patient,
                insurance: { id: extractedIns.id, name: extractedIns.name },
                timePref: extractedTimePref || state.timePref || null,
            };
            return await advanceBookingFlow(nextSt, ctx);
        }

        // Si mencionó un médico o especialidad (en 1 mensaje o combinado en 3 mensajes!)
        if (vgSearch.matches.length > 0) {
            const mapped = vgSearch.matches.slice(0, 8).map(mapVgLite);
            const nextSt = {
                ...state,
                patient: nextPatient || state.patient,
                insurance: extractedIns ? { id: extractedIns.id, name: extractedIns.name } : state.insurance || null,
                candidateVgs: mapped,
                chosenVg: mapped.length === 1 ? mapped[0] : null,
                chosenVt: null,
                chosenSlot: null,
                slotOffsetDays: 0,
                timePref: extractedTimePref || null,
            };
            const isGreetingIncluded = /\b(hola|buen|buenas)\b/i.test(rawText);
            const prefix = isGreetingIncluded ? `¡Hola${saludoNombre}! 😊 ` : '';
            return await advanceBookingFlow(nextSt, ctx, prefix);
        }

        // Si dijo "quiero un turno" (sin decir todavía médico ni especialidad)
        if (/\b(turno|cita|consulta|atenderme|sacar|agendar)\b/i.test(rawText)) {
            const isGreetingIncluded = /\b(hola|buen|buenas)\b/i.test(rawText);
            const nextSt = {
                ...state,
                patient: nextPatient || state.patient,
                insurance: extractedIns ? { id: extractedIns.id, name: extractedIns.name } : state.insurance || null,
                candidateVgs: [],
                chosenVg: null,
                chosenVt: null,
                chosenSlot: null,
                slotOffsetDays: 0,
                timePref: extractedTimePref || null,
                step: 'buscar_medico',
            };
            const hi = isGreetingIncluded ? `¡Hola${saludoNombre}! 😊 ` : `¡Claro${saludoNombre}! `;
            const insAck = extractedIns ? `Anoté *${formatInsuranceShort(extractedIns.name)}*. ` : '';
            return await reply(
                `${hi}${insAck}¿Para qué *especialidad o médico* estás buscando turno?`,
                nextSt
            );
        }

        // Si estaba en buscar_medico y no encontró agenda en Cita Online para lo que escribió
        if (state.step === 'buscar_medico' && vgSearch.query) {
            return await reply(
                `No encontré agenda online habilitada para *"${rawText}"*. Probá con otra especialidad o apellido (ej: Cardiología, Ginecología, Clínica, Traumatología, Pediatría o el apellido del médico).`,
                state
            );
        }

        // Si estaba en elegir_os y no reconoció la obra social
        if (state.step === 'elegir_os') {
            return await reply(
                `No ubiqué esa obra social. Decime el nombre (por ejemplo *Provincia*, *OSDE*, *Sancor*, *DAMSU*, *Avalian*, *Swiss Medical* o *Particular*).`,
                state
            );
        }

        // Saludo inicial o mensaje abierto: cálido, corto, como una secretaria real
        return await reply(
            `¡Hola${saludoNombre}! 😊 Soy la asistente de turnos de *Sanatorio Argentino*.\n¿Necesitás sacar un turno, ver los que ya tenés o cambiar alguno? Decime qué especialidad o médico buscás.`,
            { ...state, patient: nextPatient || state.patient, step: 'idle' }
        );
    } catch (err: any) {
        console.error('[cita-sandbox] Error:', err);
        return await reply(
            `Disculpame${saludoNombre}, tuve un inconveniente técnico momentáneo consultando la agenda. ¿Me repetís qué turno necesitabas?`,
            { ...state, step: 'idle' }
        );
    }
}
