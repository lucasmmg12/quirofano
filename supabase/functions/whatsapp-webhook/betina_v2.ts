/**
 * betina_v2.ts
 * Betina v2 — Asistente Conversacional de Turnos y Atención de Sanatorio Argentino (PILOTO AISLADO).
 *
 * REGLA DE AISLAMIENTO ESTRICTO:
 * Solo se ejecuta para teléfonos en BETINA_V2_TEST_PHONES (`2645438114`).
 * Betina v1 (`handleChatbotTriage` en index.ts) NO se modifica y sigue atendiendo al resto de pacientes.
 *
 * CAPACIDADES:
 * - Paridad 100% con Betina v1 (5 opciones: Turnos, Mis Turnos, Autorizaciones/Órdenes, Guardia 24 hs, Más Info).
 * - Opción 1 mejorada: búsqueda en vivo en las 274 agendas de WSSalus, horarios reales, creación real
 *   de turno en SALUS (~2–3s) y fallback inteligente para prácticas fuera de Cita Online.
 * - Opción 2 mejorada: consulta deduplicada de turnos (propios o familiar por DNI), confirmar asistencia,
 *   reprogramar en vivo y cancelar (link 1-click DeleteVisitByKey o solicitud con #ID).
 * - Debounce multi-mensaje (~2.5s): une ráfagas como "hola" + "quiero un turno" + "con albacar por sancor".
 * - Tono natural de secretaria humana: respuestas cortas, claras y resolutivas.
 */

import { answerDoctorParameterQuestion, isDoctorParameterQuestion } from './doctor_qa.ts';

const WSSALUS_BASE = 'https://ws.itsanarg.com.ar/WSSalus';
const WSSALUS_CLIENT_ID = '7F7FD8D85A5A545447475C5C6D0C768B0D9B2C2CD9E54BBA61A05831';
const WSSALUS_MYURL = `https://video.itsanarg.com.ar/citanueva/home/${WSSALUS_CLIENT_ID}/es`;
const TURNOS_WEB_URL = 'https://www.sanatorioargentino.com.ar/turnos-online.html';
const WSSALUS_AUTH2 = 'Basic Q2l0YVdlYlNhbHVzOlBBU0RGSmFrc2RsZjk4LmxsLmFzZGZqYXNrZGY4';
const BETINA_V2_TEST_PHONES = [
    '2645438114', // Lucas Marinero (Innovación)
    '2645810404', // Pamela Araya (Jefa de Sistemas)
    '2644869999', // Prueba Piloto Betina v2
];

export function isBetinaV2TestPhone(phone: string | null | undefined): boolean {
    const digits = String(phone || '').replace(/\D/g, '');
    if (!digits) return false;
    return BETINA_V2_TEST_PHONES.some((sfx) => digits.endsWith(sfx));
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

const KEEP_UPPER_WORDS = new Set(['OSDE', 'OSP', 'DAMSU', 'PAMI', 'IOMA', 'APOS', 'UPCN', 'S.A.', 'SA', 'SRL', 'RX', 'ECG', 'TC', 'RMN', 'DNI', 'ART']);
const KEEP_LOWER_WORDS = new Set(['de', 'del', 'la', 'las', 'el', 'los', 'y', 'e', 'en', 'a', 'por', 'para', 'con', 'sin']);

function toPrettyLabel(raw: string): string {
    const clean = String(raw || '').replace(/\s+/g, ' ').trim();
    if (!clean) return '';
    return clean
        .split(' ')
        .map((word, idx) => {
            const stripped = word.replace(/[.,()]/g, '').toUpperCase();
            if (KEEP_UPPER_WORDS.has(stripped)) return word.toUpperCase();
            const low = word.toLowerCase();
            if (idx > 0 && KEEP_LOWER_WORDS.has(low)) return low;
            return low.charAt(0).toUpperCase() + low.slice(1);
        })
        .join(' ');
}

function cleanDoctorDisplayName(raw: string): string {
    return String(raw || '')
        .replace(/\s*\([^)]*\)/g, '')
        .replace(/\s*\([^)]*$/g, '') // también limpia paréntesis sin cerrar (ej. Montiveros Micaela)
        .replace(/\s+/g, ' ')
        .trim();
}

// #8: Extrae notas operativas del médico entre paréntesis (ej. "Atiende mayores de 18 años", "Pago solo efectivo")
function extractDoctorNote(raw: string): string | null {
    const s = String(raw || '');
    const m = s.match(/\((.+)\)?/);
    if (!m || !m[1]) return null;
    const note = m[1].replace(/[()]+/g, ' ').replace(/\s+/g, ' ').trim();
    return note.length >= 6 ? note : null;
}

// #4: Distancia de Levenshtein para tolerar errores de tipeo/fonéticos en apellidos (albakar -> albacar, frak -> frack)
function levenshtein(a: string, b: string): number {
    if (a === b) return 0;
    if (!a.length) return b.length;
    if (!b.length) return a.length;
    const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
        let cur = i;
        let diag = i - 1;
        for (let j = 1; j <= b.length; j++) {
            const temp = prev[j];
            const cost = a[i - 1] === b[j - 1] ? 0 : 1;
            cur = Math.min(prev[j] + 1, cur + 1, diag + cost);
            diag = temp;
            prev[j] = cur;
        }
    }
    return prev[b.length];
}

function formatInsuranceShort(name: string): string {
    return String(name || 'Particular').replace(/^\d+\s*-\s*/, '').trim();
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

    wsCache = { token, centers, insurances, virtualGroups, fetchedAt: Date.now() };
    return wsCache;
}

function parseWsUsDate(mmddyyyy: string): { ddmmyyyy: string; labelEs: string; iso: string } {
    const parts = String(mmddyyyy || '').split('/');
    if (parts.length !== 3) return { ddmmyyyy: mmddyyyy, labelEs: mmddyyyy, iso: mmddyyyy };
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
        minHour = null,
        maxHour = null,
        excludeDays = null,
        onlyDays = null,
        preferredCenter = null,
    }: {
        virtualGroupId: number;
        visitTypeId: number;
        insuranceId: number | null;
        startDateOffsetDays?: number;
        numberDaysSearch?: number;
        timePref?: 'morning' | 'afternoon' | null;
        minHour?: string | null;
        maxHour?: string | null;
        excludeDays?: string[] | null;
        onlyDays?: string[] | null;
        preferredCenter?: string | null;
    }
) {
    const hasCustomFilters = Boolean(minHour || maxHour || excludeDays?.length || onlyDays?.length || preferredCenter);
    const effectiveDays = hasCustomFilters ? Math.max(numberDaysSearch, 28) : numberDaysSearch;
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
            NumberDaysSearch: effectiveDays,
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

    // Aplicar filtros reales de disponibilidad (#2 y #3) sin devolver vacío si el filtro no matchea nada
    let filtered = slots;

    if (preferredCenter) {
        const cNorm = normStr(preferredCenter);
        const byCenter = filtered.filter((s) => normStr(s.centerName).includes(cNorm));
        if (byCenter.length > 0) filtered = byCenter;
    }
    if (Array.isArray(excludeDays) && excludeDays.length > 0) {
        const exSet = excludeDays.map((d) => normStr(d).slice(0, 3));
        const byDay = filtered.filter((s) => !exSet.includes(normStr(s.labelEs).slice(0, 3)));
        if (byDay.length > 0) filtered = byDay;
    }
    if (Array.isArray(onlyDays) && onlyDays.length > 0) {
        const incSet = onlyDays.map((d) => normStr(d).slice(0, 3));
        const byDay = filtered.filter((s) => incSet.includes(normStr(s.labelEs).slice(0, 3)));
        if (byDay.length > 0) filtered = byDay;
    }
    const toMins = (hhmm: string) => {
        const [h, m] = String(hhmm || '00:00').split(':').map(Number);
        return (h || 0) * 60 + (m || 0);
    };
    if (minHour && /^\d{1,2}:\d{2}$/.test(minHour)) {
        const minM = toMins(minHour);
        const byH = filtered.filter((s) => toMins(s.hour) >= minM);
        if (byH.length > 0) filtered = byH;
    }
    if (maxHour && /^\d{1,2}:\d{2}$/.test(maxHour)) {
        const maxM = toMins(maxHour);
        const byH = filtered.filter((s) => toMins(s.hour) <= maxM);
        if (byH.length > 0) filtered = byH;
    }
    if (timePref === 'morning') {
        const byPref = filtered.filter((s) => Number(s.hour.split(':')[0]) < 13);
        if (byPref.length > 0) filtered = byPref;
    } else if (timePref === 'afternoon') {
        const byPref = filtered.filter((s) => Number(s.hour.split(':')[0]) >= 13);
        if (byPref.length > 0) filtered = byPref;
    }
    return filtered;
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
    const todayIso = new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);

    if (dni) {
        try {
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
            console.warn('[betina-v2] Error leyendo turnos_activos_pacientes:', e);
        }
    }

    for (const sv of (sessionCreatedVisits || [])) {
        if (sv.dni && dni && sv.dni !== dni) continue;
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
        const [{ data: rows }, { data: waMsg }] = await Promise.all([
            supabase
                .from('hospital_pacientes')
                .select('id_paciente, nombre, dni, email, telefono')
                .ilike('telefono', `%${local10.slice(-8)}%`)
                .limit(6),
            supabase
                .from('whatsapp_messages')
                .select('sender_name')
                .ilike('phone', `%${local10.slice(-8)}%`)
                .eq('direction', 'incoming')
                .not('sender_name', 'is', null)
                .order('created_at', { ascending: false })
                .limit(1)
                .maybeSingle(),
        ]);
        const list = Array.isArray(rows) ? rows : [];
        if (list.length === 0) return null;
        if (list.length === 1) return parsePatientRow(list[0]);

        // Si varios familiares comparten celular, priorizar el que coincida con el nombre de WhatsApp (pushName)
        const waTokens = normStr(waMsg?.sender_name || '')
            .split(/[\s,.-]+/)
            .filter((t) => t.length >= 3);
        if (waTokens.length > 0) {
            let bestRow = list[0];
            let bestScore = -1;
            for (const row of list) {
                const nNorm = normStr(row.nombre || '');
                const score = waTokens.reduce((acc, t) => acc + (nNorm.includes(t) ? 1 : 0), 0);
                if (score > bestScore) {
                    bestScore = score;
                    bestRow = row;
                }
            }
            if (bestScore > 0) return parsePatientRow(bestRow);
        }
        return parsePatientRow(list[0]);
    } catch (_) {
        return null;
    }
}

async function loadState(supabase: any, phone: string) {
    const key = `cc_betina_v2_state_${String(phone).replace(/\D/g, '')}`;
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
    return { step: 'menu', createdVisits: [] };
}

async function saveState(supabase: any, phone: string, state: any) {
    const key = `cc_betina_v2_state_${String(phone).replace(/\D/g, '')}`;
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

// ─── DEBOUNCE MULTI-MENSAJE ADAPTATIVO (0s / 2.5s / 4.5s · TTL 30s) ───
async function collectBurstMessages(
    supabase: any,
    phone: string,
    text: string,
    currentStep: string
): Promise<{ proceed: boolean; combinedText: string }> {
    const trimmed = String(text || '').trim();
    const low = trimmed.toLowerCase();

    const isInstantReply =
        /^(reset|reiniciar|menu|menú|atras|atrás|volver|si|sí|no|dale|ok|confirmo|mas|más|m)$/i.test(low) ||
        /^\d{1,2}$/.test(trimmed) ||
        /^\d{1,2}[:.]\d{2}$/.test(trimmed) ||
        (/^\d{7,8}$/.test(trimmed.replace(/\D/g, '')) && currentStep === 'pedir_dni');

    if (isInstantReply) return { proceed: true, combinedText: trimmed };

    // Saludos o frases de apertura incompletas: esperar 4.5s porque suelen venir 2–5 mensajes detrás
    const wordCount = trimmed.split(/\s+/).filter(Boolean).length;
    const isLikelyIncomplete =
        /^(hola|holis|buen\s*d[ií]a|buenas|buenas\s*(tardes|noches)|disculp[aá]|perd[oó]n|una\s*consulta|consulta|hola\s+betina|quiero\s+(sacar\s+)?un\s+turno|necesito\s+(sacar\s+)?un\s+turno|te\s+consulto|queria\s+consultar|quer[ií]a\s+preguntar)[!.,?\s]*$/i.test(low) ||
        (currentStep === 'menu' && wordCount <= 3 && !/\d/.test(trimmed));

    const waitMs = isLikelyIncomplete ? 4500 : 2500;

    const bufKey = `cc_betina_v2_buf_${String(phone).replace(/\D/g, '')}`;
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
    // TTL 30s para unir hasta 5+ mensajes escritos pausadamente en una sola llamada al NLU
    const recentMsgs = existing.messages.filter((m: any) => now - Number(m.ts || 0) < 30000);
    recentMsgs.push({ id: myId, text: trimmed, ts: now });

    await supabase.from('app_config').upsert(
        {
            key: bufKey,
            value: JSON.stringify({ lastId: myId, messages: recentMsgs }),
            updated_at: new Date().toISOString(),
        },
        { onConflict: 'key' }
    );

    await new Promise((r) => setTimeout(r, waitMs));

    const latest = await readBuf();
    if (latest.lastId !== myId) return { proceed: false, combinedText: '' };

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

// ─── HISTORIAL RECIENTE (ÚLTIMOS 10 MENSAJES: PACIENTE + BETINA) ───
async function fetchRecentChatHistory(supabase: any, phone: string, limit = 10): Promise<string> {
    try {
        const phone10 = normalizeLocalPhone10(phone);
        if (!phone10) return '';
        const sixHoursAgo = new Date(Date.now() - 6 * 60 * 60 * 1000).toISOString();
        const { data } = await supabase
            .from('whatsapp_messages')
            .select('direction, content, created_at')
            .ilike('phone', `%${phone10}`)
            .gte('created_at', sixHoursAgo)
            .order('created_at', { ascending: false })
            .limit(limit);
        if (!Array.isArray(data) || data.length === 0) return '';
        return data
            .reverse()
            .map((m: any) => {
                const who = m.direction === 'incoming' ? 'PACIENTE' : 'BETINA';
                const clean = String(m.content || '').replace(/\s+/g, ' ').trim().slice(0, 280);
                return clean ? `${who}: ${clean}` : '';
            })
            .filter(Boolean)
            .join('\n');
    } catch (e) {
        console.warn('[betina-v2] Error leyendo historial reciente:', (e as any)?.message || e);
        return '';
    }
}

// ─── EXTRACTORES DE ENTIDADES (Obra Social, Médico/Especialidad, Horario) ───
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
    { rx: /\b(federada|prevencion|ospe|osdepym|iosfa|sadaic|osfatlyf|osprera|osseg|unimed|bramed)\b/i, query: '' },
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
    const words = norm.split(/[^A-Z0-9]+/).filter((w) => w.length >= 4);
    for (const ins of (insurances || [])) {
        const insNorm = normStr(ins.name);
        for (const w of words) {
            if (['OBRA', 'SOCIAL', 'SALUD', 'MUTUAL', 'ASOCIACION', 'TURNO', 'QUIERO', 'HOLA', 'PARA', 'DOCTOR', 'DOCTORA', 'CONSULTA', 'MEDICO', 'ATIENDEN', 'RECIBEN'].includes(w)) continue;
            if (insNorm.includes(w)) return { id: ins.id, name: ins.name, matchedWord: w };
        }
    }
    return null;
}

const STOPWORDS = new Set([
    'HOLA', 'BUEN', 'BUENOS', 'BUENAS', 'DIA', 'DIAS', 'TARDE', 'TARDES', 'NOCHE', 'NOCHES',
    'QUIERO', 'QUISIERA', 'NECESITO', 'BUSCO', 'PODRIA', 'PUEDO', 'SACAR', 'PEDIR', 'SOLICITAR', 'AGENDAR',
    'UN', 'UNA', 'EL', 'LA', 'LOS', 'LAS', 'DE', 'DEL', 'CON', 'POR', 'PARA', 'EN', 'AL', 'A', 'MI', 'ME', 'TE', 'SE', 'Y', 'O', 'QUE',
    'TURNO', 'TURNOS', 'CITA', 'CONSULTA', 'MEDICO', 'MEDICA', 'DOCTOR', 'DOCTORA', 'DR', 'DRA', 'PROFESIONAL', 'ESPECIALISTA', 'ESPECIALIDAD',
    'OBRA', 'SOCIAL', 'TENGO', 'SOY', 'ATENDERME', 'ATIENDO', 'ATIENDEN', 'RECIBEN', 'GRACIAS', 'FAVOR', 'PORFAVOR', 'PORFA', 'SALUDOS',
    'MANANA', 'ESTA', 'SEMANA', 'PROXIMA', 'HORARIO', 'HORARIOS', 'LIBRE', 'LIBRES', 'DISPONIBLE', 'DISPONIBLES',
    'SANATORIO', 'ARGENTINO', 'SEDE', 'SANTA', 'FE', 'SAN', 'LUIS', 'DNI', 'NUMERO', 'NUM', 'PARTICULAR', 'PRIVADO',
    'VER', 'MIS', 'CAMBIAR', 'REPROGRAMAR', 'CANCELAR', 'ANULAR', 'OTRO', 'OTRA', 'HACER', 'ESTUDIO', 'ESTUDIOS', 'BETINA',
    'COMO', 'ESTAS', 'TODO', 'BIEN', 'PUEDE', 'SER', 'PASO', 'PERO', 'PEDI', 'SABER', 'CHE', 'DISCULPA', 'PERDON',
    'LUNES', 'MARTES', 'MIERCOLES', 'JUEVES', 'VIERNES', 'SABADO', 'DOMINGO', 'HOY', 'AYER', 'MES', 'ENERO', 'FEBRERO',
    'MARZO', 'ABRIL', 'MAYO', 'JUNIO', 'JULIO', 'AGOSTO', 'SEPTIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE',
    'HIJO', 'HIJA', 'MAMA', 'PAPA', 'MARIDO', 'ESPOSO', 'ESPOSA', 'NENA', 'NENE', 'FAMILIAR', 'ALGUIEN',
    'ELLA', 'ELLOS', 'ELLAS', 'MEJOR', 'AH', 'NO', 'SI', 'SINO', 'OTRO', 'OTRA', 'OTROS', 'OTRAS',
    'CAMBIAR', 'PREFIERO', 'QUIERO', 'PUEDE', 'SERIA', 'VIENE', 'FIN', 'PRINCIPIO', 'MEDIADOS',
    'TENES', 'TIENES', 'TIENE', 'HAY', 'MAS', 'ALGO', 'CERCA', 'CREO', 'LLAMA', 'LLAMABA', 'CUAL', 'CUALES', 'VER'
]);

const SPECIALITY_ALIASES: Array<[RegExp, string]> = [
    [/\bGINEC[OÓ]LOG[OA]S?\b/gi, 'GINECOLOGIA'],
    [/\bCARDI[OÓ]LOG[OA]S?\b/gi, 'CARDIOLOGIA'],
    [/\bTRAUMAT[OÓ]LOG[OA]S?\b/gi, 'TRAUMATOLOGIA'],
    [/\bTRAUMATO\b/gi, 'TRAUMATOLOGIA'],
    [/\bGINECO\b/gi, 'GINECOLOGIA'],
    [/\bCARDIO\b/gi, 'CARDIOLOGIA'],
    [/\bPEDIATRAS?\b/gi, 'PEDIATRIA'],
    [/\bOFTALM[OÓ]LOG[OA]S?\b/gi, 'OFTALMOLOGIA'],
    [/\bOFTALMO\b/gi, 'OFTALMOLOGIA'],
    [/\bDERMAT[OÓ]LOG[OA]S?\b/gi, 'DERMATOLOGIA'],
    [/\bDERMATO\b/gi, 'DERMATOLOGIA'],
    [/\bNEUR[OÓ]LOG[OA]S?\b/gi, 'NEUROLOGIA'],
    [/\bUR[OÓ]LOG[OA]S?\b/gi, 'UROLOGIA'],
    [/\bOTORRINOS?\b/gi, 'OTORRINOLARINGOLOGIA'],
    [/\bOTORRINOLARING[OÓ]LOG[OA]S?\b/gi, 'OTORRINOLARINGOLOGIA'],
    [/\bCL[IÍ]NIC[OA]S?\b/gi, 'CLINICA MEDICA'],
    [/\bGASTROENTER[OÓ]LOG[OA]S?\b/gi, 'GASTROENTEROLOGIA'],
    [/\bGASTRO\b/gi, 'GASTROENTEROLOGIA'],
    [/\bENDOCRIN[OÓ]LOG[OA]S?\b/gi, 'ENDOCRINOLOGIA'],
    [/\bNEUMON[OÓ]LOG[OA]S?\b/gi, 'NEUMONOLOGIA'],
    [/\bNUTRICIONISTAS?\b/gi, 'NUTRICION'],
    [/\bPSIC[OÓ]LOG[OA]S?\b/gi, 'PSICOLOGIA'],
    [/\bKINESI[OÓ]LOG[OA]S?\b/gi, 'KINESIOLOGIA'],
    [/\bOBSTETRAS?\b/gi, 'OBSTETRICIA'],
    [/\bDIABET[OÓ]LOG[OA]S?\b/gi, 'DIABETOLOGIA'],
    [/\bFLEB[OÓ]LOG[OA]S?\b/gi, 'FLEBOLOGIA'],
    [/\bALERGISTAS?\b/gi, 'ALERGIA'],
    [/\bREUMAT[OÓ]LOG[OA]S?\b/gi, 'REUMATOLOGIA'],
    [/\bNEFR[OÓ]LOG[OA]S?\b/gi, 'NEFROLOGIA'],
    [/\bHEMAT[OÓ]LOG[OA]S?\b/gi, 'HEMATOLOGIA'],
];

function normalizeSpecialityAliases(text: string): string {
    let out = String(text || '');
    for (const [rx, repl] of SPECIALITY_ALIASES) {
        out = out.replace(rx, repl);
    }
    return out;
}

function findMatchingVirtualGroups(text: string, virtualGroups: any[], matchedInsuranceWord = ''): { query: string; matches: any[]; fuzzyMatches?: any[] } {
    let cleaned = normStr(normalizeSpecialityAliases(text))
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
    const scored: Array<{ vg: any; score: number }> = [];

    for (const vg of validVgs) {
        const nameNorm = normStr(cleanDoctorDisplayName(vg.name));
        const specsNorm = (vg.specialties || []).map((s: any) => normStr(s.name)).join(' ');
        const vtsNorm = (vg.visittypes || []).map((v: any) => normStr(v.name)).join(' ');

        const nameWords = nameNorm.split(/[^A-Z0-9]+/).filter(Boolean);
        const specWords = specsNorm.split(/[^A-Z0-9]+/).filter(Boolean);
        const vtWords = vtsNorm.split(/[^A-Z0-9]+/).filter(Boolean);

        let score = 0;
        let matchedTokens = 0;
        for (const tok of tokens) {
            // Match por palabra completa o prefijo de palabra (>=4 chars): evita que "FIN" matchee "DELFINA"/"JOSEFINA"
            const matchNameExact = nameWords.some((w) => w === tok);
            const matchNamePrefix = tok.length >= 4 && nameWords.some((w) => w.startsWith(tok));
            const matchSpec = specWords.some((w) => w === tok || (tok.length >= 4 && w.startsWith(tok)));
            const matchVt = tok.length >= 4 && vtWords.some((w) => w === tok || w.startsWith(tok));

            if (matchNameExact) {
                score += 12;
                matchedTokens++;
            } else if (matchNamePrefix) {
                score += 9;
                matchedTokens++;
            } else if (matchSpec) {
                score += 6;
                matchedTokens++;
            } else if (matchVt) {
                score += 4;
                matchedTokens++;
            }
        }
        if (matchedTokens > 0) {
            if (matchedTokens === tokens.length) score += 8;
            scored.push({ vg, score });
        }
    }

    if (scored.length === 0) {
        // #4: Fallback difuso (Levenshtein) para apellidos mal escritos fonéticamente (albakar, arece, frak, kiroga)
        const fuzzyScored: Array<{ vg: any; dist: number }> = [];
        const surnameTokens = tokens.filter((t) => t.length >= 4);
        if (surnameTokens.length > 0) {
            for (const vg of validVgs) {
                const nameWords = normStr(cleanDoctorDisplayName(vg.name)).split(/[^A-Z0-9]+/).filter((w) => w.length >= 4);
                let bestDist = 99;
                for (const tok of surnameTokens) {
                    const maxDist = tok.length >= 7 ? 2 : 1;
                    for (const w of nameWords) {
                        if (Math.abs(w.length - tok.length) > maxDist) continue;
                        const d = levenshtein(tok, w);
                        if (d <= maxDist && d < bestDist) bestDist = d;
                    }
                }
                if (bestDist <= 2) fuzzyScored.push({ vg, dist: bestDist });
            }
            fuzzyScored.sort((a, b) => a.dist - b.dist);
        }
        return {
            query: tokens.join(' '),
            matches: [],
            fuzzyMatches: fuzzyScored.slice(0, 6).map((x) => x.vg),
        };
    }
    scored.sort((a, b) => b.score - a.score);
    const topScore = scored[0].score;
    const best = topScore >= 10
        ? scored.filter((s) => s.score >= Math.max(10, topScore - 4)).map((s) => s.vg)
        : scored.filter((s) => s.score >= topScore - 2).map((s) => s.vg);

    return { query: tokens.join(' '), matches: best, fuzzyMatches: [] };
}

function mapVgLite(vg: any) {
    return {
        id: vg.id,
        name: vg.name,
        displayName: cleanDoctorDisplayName(vg.name),
        doctorNote: extractDoctorNote(vg.name),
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
    if (/\b(A LA MANANA|POR LA MANANA|DE MANANA|HS DE MANANA|HORARIO DE MANANA|TEMPRANO|MATUTIN[OA])\b/.test(low)) return 'morning';
    if (/\b(A LA TARDE|POR LA TARDE|DE TARDE|HS DE TARDE|HORARIO DE TARDE|DESPUES DEL MEDIODIA|VESPERTIN[OA]|SIESTA)\b/.test(low)) return 'afternoon';
    return null;
}

// ─── CAPA 2 HÍBRIDA: INTÉRPRETE NLU (GEMINI 2.5 FLASH-LITE EN JSON ESTRICTO) ───
// Solo se invoca para lenguaje humano libre (salta fast-path trivial). Nunca inventa turnos ni toca SALUS.
interface BetinaNluResult {
    intent:
        | 'book_turn'
        | 'select_option'
        | 'confirm_yes'
        | 'confirm_no'
        | 'more_dates'
        | 'change_insurance'
        | 'change_doctor'
        | 'switch_patient'
        | 'check_visits'
        | 'side_question'
        | 'symptom_suggestion'
        | 'pause_polite'
        | 'medical_emergency'
        | 'frustrated_human'
        | 'guardia'
        | 'laboratorio'
        | 'radiografia'
        | 'autorizaciones'
        | 'need_human'
        | 'greeting'
        | 'thanks'
        | 'unknown';
    optionIndex: number | null;
    doctorOrSpeciality: string | null;
    suggestedSpeciality: string | null;
    insurance: string | null;
    timePref: 'morning' | 'afternoon' | null;
    minHour: string | null;
    maxHour: string | null;
    excludeDays: string[] | null;
    onlyDays: string[] | null;
    targetMonthOffset: number | null;
    preferredCenter: string | null;
    patientDni: string | null;
    forSomeoneElse: boolean;
    secondaryRequest: string | null;
    sideQuestionAnswer: string | null;
}

// #5b: Transcripción de audios de WhatsApp (Deepgram Nova-2 es-419)
async function transcribeAudioFromUrl(mediaUrl: string): Promise<string | null> {
    const dgKey = Deno.env.get('DEEPGRAM_API_KEY') || '';
    if (!dgKey || !mediaUrl) return null;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
        const res = await fetch(
            'https://api.deepgram.com/v1/listen?model=nova-2&language=es-419&smart_format=true&punctuate=true',
            {
                method: 'POST',
                headers: {
                    'Authorization': `Token ${dgKey}`,
                    'Content-Type': 'application/json',
                },
                signal: controller.signal,
                body: JSON.stringify({ url: mediaUrl }),
            }
        );
        clearTimeout(timer);
        if (!res.ok) return null;
        const data = await res.json();
        const transcript = data?.results?.channels?.[0]?.alternatives?.[0]?.transcript || '';
        return transcript.trim() || null;
    } catch (e) {
        clearTimeout(timer);
        console.warn('[betina-v2 Audio] Error transcribiendo:', (e as any)?.message || e);
        return null;
    }
}

// #5b: Lectura de foto de orden médica con Gemini 2.5 Flash-Lite Vision
async function analyzeMedicalOrderImage(mediaUrl: string): Promise<{
    isMedicalOrder: boolean;
    doctorOrSpeciality: string | null;
    practice: string | null;
    insurance: string | null;
    patientDni: string | null;
} | null> {
    const apiKey = Deno.env.get('GEMINI_API_KEY') || '';
    if (!apiKey || !mediaUrl) return null;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
        const imgRes = await fetch(mediaUrl, { signal: controller.signal });
        if (!imgRes.ok) {
            clearTimeout(timer);
            return null;
        }
        const mime = imgRes.headers.get('content-type') || 'image/jpeg';
        const buf = new Uint8Array(await imgRes.arrayBuffer());
        if (buf.byteLength > 4 * 1024 * 1024) {
            clearTimeout(timer);
            return null;
        }
        let bin = '';
        for (let i = 0; i < buf.length; i++) bin += String.fromCharCode(buf[i]);
        const b64 = btoa(bin);

        const res = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-lite:generateContent?key=${apiKey}`,
            {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                signal: controller.signal,
                body: JSON.stringify({
                    contents: [{
                        role: 'user',
                        parts: [
                            {
                                text: `Analizá esta imagen enviada por un paciente de Sanatorio Argentino (San Juan). Devolvé SOLO JSON válido:
{"isMedicalOrder": boolean, "doctorOrSpeciality": string|null, "practice": string|null, "insurance": string|null, "patientDni": string|null}
Si es una orden médica, extraé la especialidad o médico sugerido, la práctica solicitada (ej: Ecografía abdominal, Resonancia, Consulta Cardiología), obra social y DNI si se lee.`,
                            },
                            { inlineData: { mimeType: mime.split(';')[0], data: b64 } },
                        ],
                    }],
                    generationConfig: {
                        temperature: 0.1,
                        maxOutputTokens: 200,
                        responseMimeType: 'application/json',
                    },
                }),
            }
        );
        clearTimeout(timer);
        if (!res.ok) return null;
        const data = await res.json();
        const rawJson = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
        if (!rawJson) return null;
        const parsed = JSON.parse(rawJson);
        return {
            isMedicalOrder: Boolean(parsed.isMedicalOrder),
            doctorOrSpeciality: parsed.doctorOrSpeciality || null,
            practice: parsed.practice || null,
            insurance: parsed.insurance || null,
            patientDni: parsed.patientDni ? String(parsed.patientDni).replace(/\D/g, '') || null : null,
        };
    } catch (e) {
        clearTimeout(timer);
        console.warn('[betina-v2 Vision] Error analizando imagen:', (e as any)?.message || e);
        return null;
    }
}

function isFastPathCommand(low: string): boolean {
    if (!low) return true;
    if (/^[1-9]$/.test(low)) return true;
    if (/^\d{7,8}$/.test(low)) return true;
    if (/^(reset|reiniciar|menu|menú|atras|atrás|volver|inicio|si|sí|no|dale|ok|confirmo|mas|más|m|hola|buenas)$/i.test(low)) return true;
    if (/^\d{1,2}[:.]\d{2}$/.test(low)) return true;
    return false;
}

async function interpretHumanMessageWithNlu(rawText: string, state: any, recentHistory = ''): Promise<BetinaNluResult | null> {
    const apiKey = Deno.env.get('GEMINI_API_KEY') || '';
    if (!apiKey) return null;

    const step = state.step || 'menu';
    let optionsContext = 'Ninguna lista activa en pantalla.';
    if (step === 'elegir_horario' && Array.isArray(state.candidateSlots) && state.candidateSlots.length > 0) {
        optionsContext = 'Horarios mostrados:\n' + state.candidateSlots
            .map((s: any, i: number) => `${i + 1}. ${s.labelEs} ${s.hour} hs (${s.centerName})`)
            .join('\n');
    } else if (step === 'elegir_medico' && Array.isArray(state.candidateVgs) && state.candidateVgs.length > 0) {
        optionsContext = 'Médicos mostrados:\n' + state.candidateVgs
            .map((vg: any, i: number) => `${i + 1}. ${vg.displayName} (${vg.specialityName} · ${vg.centerName})`)
            .join('\n');
    } else if (step === 'elegir_tipo_visita' && Array.isArray(state.chosenVg?.visittypes)) {
        optionsContext = 'Tipos de turno mostrados:\n' + state.chosenVg.visittypes
            .map((vt: any, i: number) => `${i + 1}. ${vt.name}`)
            .join('\n');
    } else if (step === 'seleccionar_mi_turno' && Array.isArray(state.myVisits) && state.myVisits.length > 0) {
        optionsContext = 'Turnos vigentes del paciente:\n' + state.myVisits
            .map((v: any, i: number) => `${i + 1}. ${v.fechaLabel} ${v.hora} hs - ${v.medico} (${v.sede || ''})`)
            .join('\n');
    } else if (step === 'confirmar_reserva' && state.chosenSlot) {
        optionsContext = `Turno pendiente de confirmación: ${state.chosenVg?.displayName} el ${state.chosenSlot.labelEs} a las ${state.chosenSlot.hour} hs en Sede ${state.chosenSlot.centerName} por ${state.insurance?.name || 'Particular'} para ${state.patient?.fullName || ''}.`;
    }

    const systemPrompt = `Sos el intérprete NLU de Betina, secretaria virtual de Sanatorio Argentino (San Juan, Argentina).
Analizá el mensaje del paciente en español argentino y devolvé ÚNICAMENTE un JSON válido (sin markdown ni texto extra).

BASE DE CONOCIMIENTO OFICIAL DEL SANATORIO (usá SOLO esto para sideQuestionAnswer):
- Sede 01 Central / Guardia 24 hs (todos los días, incluso sábados, domingos y feriados): San Luis 432 Oeste, Capital, San Juan.
- Sede Santa Fe: Santa Fe 263 Este, Capital, San Juan.
- Sede 3 / San Luis Sur: San Luis 463 Oeste, Capital, San Juan.
- Sede San Luis Norte: San Luis 432 Oeste (Consultorios).
- Requisitos para consulta común: llegar 15 min antes con DNI y credencial (física o digital de la app de la obra social). Las consultas comunes NO requieren orden médica; los estudios/prácticas (ecografías, laboratorio, rayos, tomografías) SÍ requieren orden médica.
- Radiografías / Rayos X: sin turno previo, por orden de llegada con orden médica.
- Laboratorio: sin turno previo por orden de llegada (consultar ayuno según estudio).
- Suturas, curaciones, retiro de puntos, inyectables o enfermería: se realizan en Guardia 24 hs en Sede 01 Central (San Luis 432 Oeste) por orden de llegada, o con turno de Cirugía General / Traumatología si es control programado.
- Precios particulares: nunca inventes un monto; respondé que el arancel particular actualizado se confirma en recepción al llegar o con una agente.

REGLAS DE INTERPRETACIÓN HUMANA:
1. SÍNTOMAS / ESTUDIOS SIN ESPECIALIDAD: si describe un síntoma o motivo (ej. "me duele el oído", "me torcí el tobillo", "me salió sarpullido", "necesito hacerme el PAP", "apto físico / electro"), devolvé intent="symptom_suggestion" y suggestedSpeciality (ej. "Otorrinolaringología", "Traumatología", "Dermatología", "Ginecología", "Cardiología"). NUNCA diagnostiques.
2. EMERGENCIA MÉDICA: si menciona urgencia grave ("40 de fiebre", "dolor de pecho", "no puede respirar", "desmayo", "convulsión", "hemorragia", "accidente"), devolvé intent="medical_emergency".
3. FRUSTRACIÓN / RECLAMO: si está enojado, reclama cobro/demora o exige una persona ya ("hace 2 horas espero", "no anda nada", "me cobraron mal", "pasame con una persona YA"), devolvé intent="frustrated_human".
4. PAUSA CORTÉS: si dice "dejame ver", "le pregunto a mi marido y te aviso", "esperá un segundo", "después veo", devolvé intent="pause_polite".
5. RESTRICCIONES DE HORARIO/DÍA/SEDE:
   - "después de las 17" -> minHour="17:00"; "antes de las 12" -> maxHour="12:00".
   - "menos los martes" -> excludeDays=["MAR"]; "solo miércoles o viernes" -> onlyDays=["MIE","VIE"]. (Usá siglas: LUN, MAR, MIE, JUE, VIE, SAB).
   - "para enero" / "el mes que viene" -> targetMonthOffset=1 (y intent="more_dates" si ya está viendo horarios).
   - "en sede Santa Fe" / "en San Luis" / "en Sede 3" -> preferredCenter="SANTA FE" | "SAN LUIS NORTE" | "SAN LUIS SUR" | "SEDE 3".
6. DOS PEDIDOS EN UN MENSAJE: si pide dos turnos distintos (ej. "cardio para mí y pediatra para mi nena"), poné el primero en doctorOrSpeciality y el segundo en secondaryRequest (ej. "pediatra para tu nena").
7. NORMALIZACIÓN ARGENTINA: "traumato"->"TRAUMATOLOGIA", "gineco"->"GINECOLOGIA", "cardio"->"CARDIOLOGIA", "oftalmo"->"OFTALMOLOGIA", "otorrino"->"OTORRINOLARINGOLOGIA", "dermato"->"DERMATOLOGIA", "uro"->"UROLOGIA", "neuro"->"NEUROLOGIA", "gastro"->"GASTROENTEROLOGIA", "eco"->"ECOGRAFIA", "pediatra"->"PEDIATRIA", "clinico"->"CLINICA MEDICA". "osp"/"provincia"->"PROVINCIA", "sancor"->"SANCOR", "osde"->"OSDE", "parti"/"sin obra social"->"PARTICULAR", "swiss"->"SWISS MEDICAL".
8. TERCEROS: si es para otra persona ("mi hijo", "mi mamá", "mi marido", "mi nena"), forSomeoneElse=true.
9. SELECCIÓN NATURAL: si elige un ítem de la lista en pantalla, intent="select_option" y optionIndex (1-based).
10. PREGUNTA LATERAL: si pregunta algo logístico sin cancelar ni elegir, intent="side_question" y completá sideQuestionAnswer (máx 1-2 oraciones breves y cálidas).

ESQUEMA JSON EXACTO:
{
  "intent": "book_turn|select_option|confirm_yes|confirm_no|more_dates|change_insurance|change_doctor|switch_patient|check_visits|side_question|symptom_suggestion|pause_polite|medical_emergency|frustrated_human|guardia|laboratorio|radiografia|autorizaciones|need_human|greeting|thanks|unknown",
  "optionIndex": number | null,
  "doctorOrSpeciality": string | null,
  "suggestedSpeciality": string | null,
  "insurance": string | null,
  "timePref": "morning" | "afternoon" | null,
  "minHour": string | null,
  "maxHour": string | null,
  "excludeDays": string[] | null,
  "onlyDays": string[] | null,
  "targetMonthOffset": number | null,
  "preferredCenter": string | null,
  "patientDni": string | null,
  "forSomeoneElse": boolean,
  "secondaryRequest": string | null,
  "sideQuestionAnswer": string | null
}`;

    const historyBlock = recentHistory
        ? `\nHISTORIAL RECIENTE (últimos 10 mensajes, del más antiguo al más nuevo — usalo para entender referencias como "ese", "el de antes", "la otra sede" o datos dichos en mensajes previos):\n${recentHistory}\n`
        : '';

    const userPrompt = `ESTADO ACTUAL: step="${step}" | médico="${state.chosenVg?.displayName || ''}" | obraSocial="${state.insurance?.name || ''}" | paciente="${state.patient?.fullName || ''}"
${optionsContext}${historyBlock}
MENSAJE ACTUAL DEL PACIENTE (puede combinar varios mensajes enviados en ráfaga):
"${rawText}"`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    try {
        const res = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-lite:generateContent?key=${apiKey}`,
            {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                signal: controller.signal,
                body: JSON.stringify({
                    contents: [{ role: 'user', parts: [{ text: `${systemPrompt}\n\n${userPrompt}` }] }],
                    generationConfig: {
                        temperature: 0.1,
                        maxOutputTokens: 280,
                        responseMimeType: 'application/json',
                    },
                }),
            }
        );
        clearTimeout(timer);
        if (!res.ok) {
            console.warn(`[betina-v2 NLU] Gemini HTTP ${res.status}`);
            return null;
        }
        const data = await res.json();
        const rawJson = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
        if (!rawJson) return null;
        const parsed = JSON.parse(rawJson);
        return {
            intent: parsed.intent || 'unknown',
            optionIndex: typeof parsed.optionIndex === 'number' ? parsed.optionIndex : null,
            doctorOrSpeciality: typeof parsed.doctorOrSpeciality === 'string' && parsed.doctorOrSpeciality.trim() ? parsed.doctorOrSpeciality.trim() : null,
            suggestedSpeciality: typeof parsed.suggestedSpeciality === 'string' && parsed.suggestedSpeciality.trim() ? parsed.suggestedSpeciality.trim() : null,
            insurance: typeof parsed.insurance === 'string' && parsed.insurance.trim() ? parsed.insurance.trim() : null,
            timePref: parsed.timePref === 'morning' || parsed.timePref === 'afternoon' ? parsed.timePref : null,
            minHour: typeof parsed.minHour === 'string' && /^\d{1,2}:\d{2}$/.test(parsed.minHour) ? parsed.minHour : null,
            maxHour: typeof parsed.maxHour === 'string' && /^\d{1,2}:\d{2}$/.test(parsed.maxHour) ? parsed.maxHour : null,
            excludeDays: Array.isArray(parsed.excludeDays) && parsed.excludeDays.length ? parsed.excludeDays.map(String) : null,
            onlyDays: Array.isArray(parsed.onlyDays) && parsed.onlyDays.length ? parsed.onlyDays.map(String) : null,
            targetMonthOffset: typeof parsed.targetMonthOffset === 'number' && parsed.targetMonthOffset > 0 ? parsed.targetMonthOffset : null,
            preferredCenter: typeof parsed.preferredCenter === 'string' && parsed.preferredCenter.trim() ? parsed.preferredCenter.trim() : null,
            patientDni: typeof parsed.patientDni === 'string' ? parsed.patientDni.replace(/\D/g, '') || null : null,
            forSomeoneElse: Boolean(parsed.forSomeoneElse),
            secondaryRequest: typeof parsed.secondaryRequest === 'string' && parsed.secondaryRequest.trim() ? parsed.secondaryRequest.trim() : null,
            sideQuestionAnswer: typeof parsed.sideQuestionAnswer === 'string' && parsed.sideQuestionAnswer.trim() ? parsed.sideQuestionAnswer.trim() : null,
        };
    } catch (e) {
        clearTimeout(timer);
        console.warn('[betina-v2 NLU] fallback determinístico:', (e as any)?.message || e);
        return null;
    }
}

function getStepReminderPrompt(state: any): string {
    if (state.step === 'confirmar_reserva' && state.chosenSlot) {
        return `¿Te confirmo entonces el turno con *${state.chosenVg?.displayName}* el *${state.chosenSlot.labelEs} a las ${state.chosenSlot.hour} hs*?`;
    }
    if (state.step === 'elegir_horario' && state.candidateSlots?.length) {
        return `¿Cuál de esos horarios te queda cómodo (o escribí *más* para ver otras fechas)?`;
    }
    if (state.step === 'elegir_medico' && state.candidateVgs?.length) {
        return `¿Con cuál de los profesionales preferís atenderte?`;
    }
    if (state.step === 'elegir_os') {
        return `¿Con qué *obra social* te atendés (o particular)?`;
    }
    if (state.step === 'pedir_dni') {
        return `¿Me pasás el *DNI* del paciente (sin puntos) para continuar?`;
    }
    if (state.step === 'pedir_datos_agente') {
        return `Para derivarte con una agente, pasame tu *DNI*, *Nombre y Apellido* y tu *obra social*.`;
    }
    return `¿Seguimos con tu turno? Decime qué necesitás.`;
}

function isContactCenterOpenAr(): boolean {
    const arNow = new Date(Date.now() - 3 * 3600000);
    const day = arNow.getUTCDay(); // 0=Dom, 1..5=Lun-Vie, 6=Sab
    const mins = arNow.getUTCHours() * 60 + arNow.getUTCMinutes();
    if (day === 0) return false;
    if (day === 6) return mins >= 8 * 60 && mins < 12 * 60;
    return mins >= 7 * 60 + 30 && mins < 21 * 60;
}

async function getAgentWaitTimeNotice(supabase: any): Promise<{ isOpen: boolean; queueCount: number; noticeText: string }> {
    const isOpen = isContactCenterOpenAr();
    if (!isOpen) {
        return {
            isOpen: false,
            queueCount: 0,
            noticeText:
                `🕒 *Horario de atención:* nuestro Contact Center atiende de *Lunes a Viernes de 7:30 a 21:00 hs* y *Sábados de 8:00 a 12:00 hs*. Tu consulta queda registrada para responderte a primera hora hábil.\n` +
                `🌐 Si necesitás sacar un turno ahora sin esperar, podés hacerlo las 24 hs desde nuestra web:\n👉 ${TURNOS_WEB_URL}`,
        };
    }

    let queueCount = 0;
    try {
        const { count } = await supabase
            .from('contact_center_conversations')
            .select('phone', { count: 'exact', head: true })
            .eq('status', 'sin_asignar');
        if (typeof count === 'number') queueCount = count;
    } catch (_) { /* non-blocking */ }

    if (queueCount <= 2) {
        return {
            isOpen: true,
            queueCount,
            noticeText: `⏱️ *Tiempo estimado de espera:* menos de *5 minutos* (atención normal).`,
        };
    }
    if (queueCount <= 5) {
        return {
            isOpen: true,
            queueCount,
            noticeText: `⏱️ *Tiempo estimado de espera:* aproximadamente *5 a 10 minutos*.`,
        };
    }
    if (queueCount <= 12) {
        return {
            isOpen: true,
            queueCount,
            noticeText:
                `⚠️ *Tiempo estimado de espera:* aproximadamente *15 a 25 minutos* _(hay ${queueCount} consultas en fila)_.\n` +
                `🌐 Si buscás un turno, también podés sacarlo al instante sin esperar en nuestra web:\n👉 ${TURNOS_WEB_URL}`,
        };
    }
    return {
        isOpen: true,
        queueCount,
        noticeText:
            `⚠️ *Alta demanda en este momento* _(${queueCount} consultas en fila)_. *Tiempo estimado de espera:* más de *25–30 minutos*.\n` +
            `🌐 Si necesitás sacar un turno, podés autogestionarlo al instante desde nuestra web:\n👉 ${TURNOS_WEB_URL}`,
    };
}

function hasCompletePatientData(patient: any): boolean {
    if (!patient?.dni) return false;
    const fullName = String(patient.fullName || '').trim();
    if (!fullName || /^sin identificar$/i.test(fullName) || /^dni\s*\d+$/i.test(fullName) || /^paciente$/i.test(fullName)) {
        return false;
    }
    return true;
}

// ─── TEXTOS INSTITUCIONALES OFICIALES DE BETINA V2 (CORTOS Y CLAROS) ───
function buildWelcomeMenu(firstName: string): string {
    const saludo = firstName ? ` ${firstName}` : '';
    return (
        `¡Hola${saludo}! 😊 Soy *Betina*, asistente de *Sanatorio Argentino*.\n` +
        `¿En qué te puedo ayudar hoy?\n\n` +
        `1. 📅 *Sacar un turno nuevo* _(por acá o por la web)_\n` +
        `2. 📋 *Ver, cambiar o cancelar mis turnos*\n` +
        `3. 📄 *Autorizaciones y órdenes médicas*\n` +
        `4. 🚨 *Guardia 24 hs y urgencias*\n` +
        `5. ℹ️ *Más info* _(Laboratorio, Rayos X, Obras Sociales o Agente)_\n\n` +
        `Respondé con el número o escribime directo lo que necesitás.`
    );
}

function buildMasInfoMenu(): string {
    return (
        `ℹ️ *¿Sobre qué tema necesitás información?*\n\n` +
        `1. 🧪 *Laboratorio* _(extracciones y resultados)_\n` +
        `2. 🩻 *Radiografías / Rayos X* _(sin turno previo)_\n` +
        `3. 🏥 *Obras Sociales habilitadas*\n` +
        `4. 💬 *Hablar con una agente*\n\n` +
        `Decime el número o escribí *Menú* para volver.`
    );
}

function buildGuardiaInfo(): string {
    return (
        `🚨 *Guardia Médica 24 hs — Sanatorio Argentino*\n` +
        `• *Lugar:* Sede 01 Central — *San Luis 432 Oeste* (Capital).\n` +
        `• *Especialidades activas 24 hs:* Clínica Médica, Pediatría, Ginecología/Obstetricia, Traumatología y Cardiología.\n` +
        `• Presentate con DNI y credencial de obra social.\n\n` +
        `¿Te quedó claro o necesitás algo más? _(Respondé *sí* para cerrar, *agente* o *Menú*)_`
    );
}

function buildLaboratorioInfo(): string {
    return (
        `🧪 *Laboratorio — Sanatorio Argentino*\n` +
        `• *Sedes:* Santa Fe 263 Este y Sede 01 (San Luis 432 Oeste).\n` +
        `• *Extracciones:* por orden de llegada con orden médica, DNI y credencial (respetar ayuno indicado).\n` +
        `• *Resultados:* se descargan online desde la web oficial con el usuario y clave entregados en la extracción.\n\n` +
        `¿Te quedó claro o necesitás algo más? _(Respondé *sí*, *agente* o *Menú*)_`
    );
}

function buildRadiografiaInfo(): string {
    return (
        `🩻 *Radiografías (Rayos X / RX)*\n` +
        `• *No necesitan turno previo* — se realizan por orden de llegada.\n` +
        `• *Lugar:* Sede 01 Central — *San Luis 432 Oeste (1° Piso)*.\n` +
        `• Recordá traer orden médica, DNI y credencial de obra social.\n\n` +
        `¿Te quedó claro o necesitás algo más? _(Respondé *sí*, *agente* o *Menú*)_`
    );
}

function buildSimulatedAgentHandoff(state: any, motivo: string, waitNoticeText = ''): string {
    return (
        `Perfecto, ya preparé tu consulta para pasarla a una agente con todos tus datos cargados:\n\n` +
        `• *Paciente:* ${state.patient?.fullName || 'Sin identificar'}${state.patient?.dni ? ` (DNI ${state.patient.dni})` : ''}\n` +
        `• *Cobertura:* ${state.insurance ? formatInsuranceShort(state.insurance.name) : 'A confirmar'}\n` +
        `• *Motivo:* ${motivo}\n\n` +
        (waitNoticeText ? `${waitNoticeText}\n\n` : '') +
        `_(Modo prueba Betina v2: en producción esto entra directo a la bandeja de Contact Center sin hacerte repetir preguntas.)_\n` +
        `Escribí *Menú* si querés seguir probando otra opción.`
    );
}

export async function handleBetinaV2({
    supabase,
    phone,
    text,
    lineId,
    mediaType = 'text',
    mediaUrl = null,
    sendReply,
}: {
    supabase: any;
    phone: string;
    text: string;
    lineId: string;
    mediaType?: string | null;
    mediaUrl?: string | null;
    sendReply: (supabase: any, phone: string, text: string, lineId: string | null) => Promise<void>;
}) {
    const tStart = Date.now();
    let state = await loadState(supabase, phone);
    if (!Array.isArray(state.createdVisits)) state.createdVisits = [];

    // #5b: Procesar AUDIO (Deepgram) o FOTO DE ORDEN MÉDICA (Gemini Vision) antes del motor conversacional
    let incomingText = String(text || '').trim();
    let mediaIntroPrefix = '';
    if (mediaType === 'audio' && mediaUrl) {
        const transcript = await transcribeAudioFromUrl(mediaUrl);
        if (transcript) {
            incomingText = transcript;
            mediaIntroPrefix = '🎤 _Escuché tu audio._ ';
        } else {
            incomingText = incomingText || '[audio]';
        }
    } else if (mediaType === 'image' && mediaUrl && !incomingText) {
        const orderInfo = await analyzeMedicalOrderImage(mediaUrl);
        if (orderInfo?.isMedicalOrder) {
            const parts: string[] = [];
            if (orderInfo.doctorOrSpeciality) parts.push(orderInfo.doctorOrSpeciality);
            if (orderInfo.practice && !parts.join(' ').toLowerCase().includes(orderInfo.practice.toLowerCase())) {
                parts.push(orderInfo.practice);
            }
            if (orderInfo.insurance) parts.push(`obra social ${orderInfo.insurance}`);
            if (orderInfo.patientDni) parts.push(`dni ${orderInfo.patientDni}`);
            if (parts.length > 0) {
                incomingText = `turno para ${parts.join(' ')}`;
                mediaIntroPrefix = `📄 _Leí tu orden médica (${orderInfo.practice || orderInfo.doctorOrSpeciality})._ `;
            }
        }
    }

    // 1. Debounce inteligente: une ráfagas de 2–5 mensajes del paciente
    const burst = await collectBurstMessages(supabase, phone, incomingText, state.step || 'menu');
    if (!burst.proceed) {
        return { betinaV2: true, debounced: true, skipped: true };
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
        await saveState(supabase, phone, nextState);
        await sendReply(supabase, phone, msg, lineId);
        return {
            betinaV2: true,
            step: nextState.step,
            elapsedMs: Date.now() - tStart,
            nextStage: 'betina_v2_sandbox',
        };
    };

    // Helper unificado de derivación a agente:
    // 1) Si faltan datos del paciente (DNI o Nombre y Apellido), los pide primero en 1 solo mensaje.
    // 2) Cuando tiene los datos, informa tiempos de espera en vivo (+ opción web si hay demora/fuera de horario).
    const triggerAgentHandoff = async (st: any, motivo: string, introPrefix = '', extraState: Record<string, any> = {}) => {
        if (!hasCompletePatientData(st.patient)) {
            const missingDni = !st.patient?.dni;
            const askText = missingDni
                ? `${introPrefix}Para pasarte con una agente y que no tengas que repetir nada, ¿me pasás tu *DNI* y *Nombre y Apellido*${!st.insurance ? ' _(y tu obra social si tenés)_' : ''}?`
                : `${introPrefix}Para dejarle todo listo a la agente, ¿me pasás tu *Nombre y Apellido*${!st.insurance ? ' y tu *obra social*' : ''}?`;
            return await reply(askText, {
                ...st,
                ...extraState,
                step: 'pedir_datos_agente',
                pendingHandoffMotivo: motivo,
                pendingHandoffIntro: introPrefix,
            });
        }

        const waitInfo = await getAgentWaitTimeNotice(supabase);
        return await reply(
            `${introPrefix}${buildSimulatedAgentHandoff(st, motivo, waitInfo.noticeText)}`,
            {
                ...st,
                ...extraState,
                step: 'menu',
                pendingHandoffMotivo: null,
                pendingHandoffIntro: null,
            }
        );
    };

    // Helper: avanzar automáticamente el flujo de Opción 1 (Turnos Online en vivo)
    const advanceBookingFlow = async (st: any, ctx: any, introPrefix = '') => {
        if (!st.patient?.dni) {
            return await reply(
                `${introPrefix}Para buscar y agendar tu turno, ¿me pasás tu *DNI* (sin puntos)?`,
                { ...st, step: 'pedir_dni', pendingIntent: 'booking' }
            );
        }

        if (!st.chosenVg && (!st.candidateVgs || st.candidateVgs.length === 0)) {
            return await reply(
                `${introPrefix}¿Para qué *especialidad o médico* estás buscando turno?`,
                { ...st, step: 'buscar_medico' }
            );
        }

        // #3: Si pidió preferencia de sede y hay varios candidatos, filtrar por esa sede si hay coincidencias
        if (!st.chosenVg && st.preferredCenter && Array.isArray(st.candidateVgs) && st.candidateVgs.length > 1) {
            const cNorm = normStr(st.preferredCenter);
            const inCenter = st.candidateVgs.filter((vg: any) => normStr(vg.centerName).includes(cNorm));
            if (inCenter.length > 0) {
                st = {
                    ...st,
                    candidateVgs: inCenter,
                    chosenVg: inCenter.length === 1 ? inCenter[0] : null,
                };
            }
        }

        if (!st.chosenVg && st.candidateVgs && st.candidateVgs.length > 1) {
            // Modo "cualquiera / el que tenga turno antes": buscar en paralelo los horarios más próximos entre los candidatos
            if (st.anyDoctor) {
                if (!st.insurance) {
                    const specLabel = st.candidateVgs[0]?.specialityName || 'esa especialidad';
                    return await reply(
                        `${introPrefix}¡Dale! Busco el primer turno disponible en *${toPrettyLabel(specLabel)}* 😊\n🏥 ¿Con qué *obra social* te atendés (o particular)?`,
                        { ...st, step: 'elegir_os' }
                    );
                }
                const subset = st.candidateVgs.slice(0, 8);
                const results = await Promise.all(
                    subset.map(async (vg: any) => {
                        const vt = (vg.visittypes || [])[0];
                        if (!vt) return [];
                        try {
                            const sList = await fetchAvailableSlots(ctx, {
                                virtualGroupId: vg.id,
                                visitTypeId: vt.visittypeid,
                                insuranceId: st.insurance.id ?? null,
                                startDateOffsetDays: st.slotOffsetDays || 0,
                                numberDaysSearch: 14,
                                timePref: st.timePref || null,
                                minHour: st.minHour || null,
                                maxHour: st.maxHour || null,
                                excludeDays: st.excludeDays || null,
                                onlyDays: st.onlyDays || null,
                                preferredCenter: st.preferredCenter || null,
                            });
                            return sList.slice(0, 2).map((s: any) => ({ ...s, vg, vt }));
                        } catch (_) {
                            return [];
                        }
                    })
                );
                const merged = results
                    .flat()
                    .sort((a: any, b: any) => `${a.iso} ${a.hour}`.localeCompare(`${b.iso} ${b.hour}`));
                if (merged.length === 0) {
                    return await reply(
                        `${introPrefix}No encontré lugares libres en los próximos días para esa especialidad por *${toPrettyLabel(formatInsuranceShort(st.insurance.name))}*. ¿Querés que busque *más adelante* (escribí *más*)?`,
                        { ...st, candidateSlots: [], step: 'elegir_horario' }
                    );
                }
                const topSlots = merged.slice(0, 6);
                const slotTxt = topSlots
                    .map((s: any, i: number) => `${i + 1}. *${s.labelEs} · ${s.hour} hs* — ${toPrettyLabel(s.vg.displayName)} _(${toPrettyLabel(s.centerName)})_`)
                    .join('\n');
                return await reply(
                    `${introPrefix}📅 *Turnos más próximos disponibles*\n🏥 Cobertura: *${toPrettyLabel(formatInsuranceShort(st.insurance.name))}*\n\n${slotTxt}\n\nDecime cuál te queda cómodo (o escribí *más* para ver otras fechas).`,
                    { ...st, candidateSlots: topSlots, slotsFetchedAt: Date.now(), step: 'elegir_horario' }
                );
            }

            const offset = Number(st.vgPageOffset || 0);
            const page = st.candidateVgs.slice(offset, offset + 8);
            const hasMore = st.candidateVgs.length > offset + 8;
            // Si hay agendas repetidas del mismo médico + misma sede, agregar el tipo de visita para diferenciarlas
            const dupKeyCount = new Map<string, number>();
            for (const vg of page) {
                const k = `${normStr(vg.displayName)}|${normStr(vg.centerName)}`;
                dupKeyCount.set(k, (dupKeyCount.get(k) || 0) + 1);
            }
            const listTxt = page
                .map((vg: any, i: number) => {
                    const k = `${normStr(vg.displayName)}|${normStr(vg.centerName)}`;
                    const specPart = vg.specialityName ? ` — ${toPrettyLabel(vg.specialityName)}` : '';
                    const vtHint = (dupKeyCount.get(k) || 0) > 1 && vg.visittypes?.[0]?.name
                        ? ` · ${toPrettyLabel(vg.visittypes[0].name)}`
                        : '';
                    return `${i + 1}. *${toPrettyLabel(vg.displayName)}*${specPart}${vtHint} _(${toPrettyLabel(vg.centerName)})_`;
                })
                .join('\n');
            const extraHint = hasMore ? ` · o *más* para ver otros ${st.candidateVgs.length - (offset + 8)}` : '';
            return await reply(
                `${introPrefix}🩺 *Profesionales disponibles:*\n\n${listTxt}\n\nDecime con cuál preferís (número o apellido), o escribí *cualquiera* para el turno más cercano${extraHint}.`,
                { ...st, shownVgs: page, step: 'elegir_medico' }
            );
        }

        if (!st.chosenVg && st.candidateVgs && st.candidateVgs.length === 1) {
            st = { ...st, chosenVg: st.candidateVgs[0] };
        }

        if (!st.insurance) {
            return await reply(
                `${introPrefix}Perfecto, con *${toPrettyLabel(st.chosenVg.displayName)}* 😊\n🏥 ¿Con qué *obra social* te atendés (o particular)?`,
                { ...st, step: 'elegir_os' }
            );
        }

        const vts = st.chosenVg.visittypes || [];
        if (!st.chosenVt) {
            if (vts.length === 1) {
                st = { ...st, chosenVt: vts[0] };
            } else {
                const vtTxt = vts.map((vt: any, i: number) => `${i + 1}. ${toPrettyLabel(vt.name)}`).join('\n');
                return await reply(
                    `${introPrefix}🩺 ¿Qué tipo de turno necesitás con *${toPrettyLabel(st.chosenVg.displayName)}*?\n\n${vtTxt}\n\nDecime el número o el nombre.`,
                    { ...st, step: 'elegir_tipo_visita' }
                );
            }
        }

        const slots = await fetchAvailableSlots(ctx, {
            virtualGroupId: st.chosenVg.id,
            visitTypeId: st.chosenVt.visittypeid,
            insuranceId: st.insurance.id ?? null,
            startDateOffsetDays: st.slotOffsetDays || 0,
            numberDaysSearch: 14,
            timePref: st.timePref || null,
            minHour: st.minHour || null,
            maxHour: st.maxHour || null,
            excludeDays: st.excludeDays || null,
            onlyDays: st.onlyDays || null,
            preferredCenter: st.preferredCenter || null,
        });

        if (slots.length === 0) {
            return await reply(
                `${introPrefix}Por ahora *${toPrettyLabel(st.chosenVg.displayName)}* no tiene lugares libres en los próximos días por *${toPrettyLabel(formatInsuranceShort(st.insurance.name))}*.\n¿Querés que busque *más adelante* (escribí *más*) o probamos con otro profesional?`,
                { ...st, candidateSlots: [], step: 'elegir_horario' }
            );
        }

        const topSlots = slots.slice(0, 6);
        const slotTxt = topSlots
            .map((s, i) => `${i + 1}. *${s.labelEs} · ${s.hour} hs* _(${toPrettyLabel(s.centerName)})_`)
            .join('\n');

        const headerLine = introPrefix ? `${introPrefix.trim()}\n` : '';
        return await reply(
            `${headerLine}🩺 *${toPrettyLabel(st.chosenVg.displayName)}* · ${toPrettyLabel(st.chosenVg.specialityName)}\n` +
            `🏥 Cobertura: *${toPrettyLabel(formatInsuranceShort(st.insurance.name))}*\n\n` +
            `📅 *Horarios disponibles:*\n${slotTxt}\n\n` +
            `Decime cuál te queda cómodo (o escribí *más* para ver otras fechas).`,
            { ...st, candidateSlots: topSlots, slotsFetchedAt: Date.now(), step: 'elegir_horario' }
        );
    };

    try {
        // Comandos globales: reset / menú / atrás
        if (/^(reset|reiniciar)$/i.test(low)) {
            return await reply(
                buildWelcomeMenu(firstName),
                { step: 'menu', patient: state.patient || null, createdVisits: [] }
            );
        }
        if (/^(menu|menú|atras|atrás|volver|inicio)$/i.test(low)) {
            return await reply(
                buildWelcomeMenu(firstName),
                {
                    patient: state.patient || null,
                    insurance: state.insurance || null,
                    createdVisits: state.createdVisits || [],
                    step: 'menu',
                }
            );
        }

        // Audio no transcripto / evento de nota de voz vacío -> pedir amablemente que escriba
        if (incomingText === '[audio]' || /^_event_voice_note_/i.test(rawText)) {
            return await reply(
                `No llegué a escuchar bien ese audio${saludoNombre} 😅 ¿Me lo podés escribir en un mensajito así te ayudo al toque?`,
                state
            );
        }

        // Saludo simple ("hola", "buenas") estando en un flujo viejo o en elegir_horario -> saludar y volver al menú sin error
        if (/^(hola+|buenas|buen\s*d[ií]a|buenas\s*tardes|buenas\s*noches)[!.,\s]*$/i.test(low) && state.step && state.step !== 'menu') {
            return await reply(
                buildWelcomeMenu(firstName),
                {
                    patient: state.patient || null,
                    insurance: state.insurance || null,
                    createdVisits: state.createdVisits || [],
                    lastMenuAt: Date.now(),
                    step: 'menu',
                }
            );
        }

        // Link de cancelación 1-click pegado por el paciente (DeleteVisitByKey real en SALUS)
        const delLinkMatch = rawText.match(/deleteexternal\/[^/]+\/[^/]+\/([A-Fa-f0-9]{20,64})/i);
        if (delLinkMatch) {
            const delRes = await deleteVisitByKeyInWsSalus(delLinkMatch[1]);
            if (delRes.ok) {
                return await reply(
                    `¡Listo${saludoNombre}! Tu turno ya quedó *cancelado* en SALUS 😊 ¿Necesitás sacar otro horario?`,
                    { ...state, step: 'menu' }
                );
            }
            return await reply(
                `No pude anular ese link (puede que el turno ya esté cancelado o vencido). Escribí *Menú* si querés revisar tus turnos.`,
                { ...state, step: 'menu' }
            );
        }

        // ─── CAPA 2 HÍBRIDA: INTERPRETAR LENGUAJE HUMANO LIBRE CON HISTORIAL DE 10 MENSAJES (PACIENTE + BETINA) ───
        const nlu: BetinaNluResult | null = isFastPathCommand(low)
            ? null
            : await interpretHumanMessageWithNlu(rawText, state, await fetchRecentChatHistory(supabase, phone, 10));

        const sidePrefix = `${mediaIntroPrefix}${nlu?.sideQuestionAnswer ? `${nlu.sideQuestionAnswer}\n\n` : ''}`;

        // Guardar restricciones de agenda o segundo pedido si el NLU los detectó (#2, #3, #9b)
        if (nlu) {
            const patch: any = {};
            if (nlu.minHour) patch.minHour = nlu.minHour;
            if (nlu.maxHour) patch.maxHour = nlu.maxHour;
            if (nlu.excludeDays) patch.excludeDays = nlu.excludeDays;
            if (nlu.onlyDays) patch.onlyDays = nlu.onlyDays;
            if (nlu.preferredCenter) patch.preferredCenter = nlu.preferredCenter;
            if (nlu.secondaryRequest) patch.queuedRequest = nlu.secondaryRequest;
            if (Object.keys(patch).length > 0) state = { ...state, ...patch };
        }

        // #7a: EMERGENCIA MÉDICA REAL — prioridad máxima, corta flujo e indica Guardia 24 hs + 107
        if (nlu?.intent === 'medical_emergency') {
            return await reply(
                `🚨 *Si es una urgencia médica, por favor acercate ya a nuestra Guardia 24 hs* en *Sede 01 Central (San Luis 432 Oeste)* o llamá al *107*.\n\n` +
                `Atendemos urgencias las 24 hs todos los días (Clínica Médica, Pediatría, Ginecología/Obstetricia, Traumatología y Cardiología).`,
                { ...state, step: 'menu' }
            );
        }

        // #7b: FRUSTRACIÓN / RECLAMO — disculpa inmediata y derivación directa a agente humana
        if (nlu?.intent === 'frustrated_human') {
            return await triggerAgentHandoff(
                state,
                `Prioridad / Reclamo: ${rawText}`,
                `Te pido mil disculpas por la molestia${saludoNombre} 🙏 Ya mismo paso tu caso con prioridad a una agente humana para que lo resuelva:\n\n`
            );
        }

        // #6: PAUSA CORTÉS ("dejame ver y te aviso", "le pregunto a mi marido")
        if (nlu?.intent === 'pause_polite') {
            return await reply(
                `¡Tranqui${saludoNombre}! 😊 Cuando lo confirmes escribime por acá y retomamos donde dejamos.`,
                state
            );
        }

        // #1: SÍNTOMAS / MOTIVO SIN ESPECIALIDAD -> sugerir especialidad sin diagnosticar y ofrecer buscar turno
        if (nlu?.intent === 'symptom_suggestion' && nlu.suggestedSpeciality) {
            const primarySpec = nlu.suggestedSpeciality.split(/\s+o\s+|,|\/|;/i)[0].trim();
            return await reply(
                `${sidePrefix}Para ese motivo podés atenderte en *${nlu.suggestedSpeciality}* 🩺\n¿Querés que busque turnos disponibles en *${primarySpec}*?`,
                { ...state, suggestedSpec: primarySpec, step: 'confirmar_especialidad_sugerida' }
            );
        }

        // Confirmación de especialidad sugerida (#1) o de apellido difuso (#4)
        if (state.step === 'confirmar_especialidad_sugerida' && state.suggestedSpec) {
            if (/^(1|si|sí|dale|ok|bueno|perfecto|porfa|👍|👌|✅)/i.test(low) || nlu?.intent === 'confirm_yes') {
                const ctxTmp = await getWsSalusContext();
                const vgSug = findMatchingVirtualGroups(state.suggestedSpec, ctxTmp.virtualGroups, '');
                if (vgSug.matches.length > 0) {
                    const mapped = vgSug.matches.slice(0, 24).map(mapVgLite);
                    return await advanceBookingFlow(
                        { ...state, suggestedSpec: null, candidateVgs: mapped, chosenVg: mapped.length === 1 ? mapped[0] : null, shownVgs: [], vgPageOffset: 0, slotOffsetDays: 0 },
                        ctxTmp
                    );
                }
            }
        }

        if (state.step === 'confirmar_medico_difuso' && Array.isArray(state.fuzzyVgs) && state.fuzzyVgs.length > 0) {
            if (/^(1|si|sí|dale|ok|ese|esa|exacto|👍|👌|✅)/i.test(low) || nlu?.intent === 'confirm_yes') {
                const ctxTmp = await getWsSalusContext();
                const chosen = state.fuzzyVgs[0];
                return await advanceBookingFlow(
                    { ...state, fuzzyVgs: null, candidateVgs: [chosen], chosenVg: chosen, chosenVt: null, slotOffsetDays: 0 },
                    ctxTmp
                );
            }
        }

        // ─── CONSULTA INTELIGENTE DE PARÁMETROS DE PRESTADOR (MÍNIMA DIVULGACIÓN) ───
        if (
            state.step !== 'pedir_datos_agente' &&
            !/^\d+$/.test(low) &&
            isDoctorParameterQuestion(rawText)
        ) {
            const phone10Qa = normalizeLocalPhone10(phone);
            let recentMsgsQa: Array<{ direction?: string; content?: string }> = [];
            if (phone10Qa) {
                const { data: msgRows } = await supabase
                    .from('whatsapp_messages')
                    .select('direction, content')
                    .ilike('phone', `%${phone10Qa}`)
                    .order('created_at', { ascending: false })
                    .limit(8);
                if (Array.isArray(msgRows)) recentMsgsQa = msgRows.reverse();
            }
            let upcomingQa: any[] = [];
            if (state.patient?.dni) {
                try {
                    const { data: tRows } = await supabase.rpc('buscar_turnos_proximos', {
                        p_dni: state.patient.dni,
                        p_telefono: null,
                    });
                    if (Array.isArray(tRows)) upcomingQa = tRows;
                } catch { /* silent */ }
            }

            const qaRes = await answerDoctorParameterQuestion({
                supabase,
                geminiApiKey: Deno.env.get('GEMINI_API_KEY') || '',
                text: rawText,
                patientFirstName: firstName || '',
                explicitDoctorName: state.chosenVg?.displayName || nlu?.doctorOrSpeciality || null,
                recentMessages: recentMsgsQa,
                convDoctor: state.chosenVg?.displayName || null,
                upcomingTurnos: upcomingQa,
            });

            if (qaRes.handled && qaRes.canAnswer && qaRes.answerText) {
                console.log(`[betina-v2] ✅ Doctor QA respondido (mínima divulgación) para ${qaRes.doctorName}`);
                const tail = state.step && state.step !== 'menu' && state.step !== 'info_respondida'
                    ? `\n\n${getStepReminderPrompt(state)}`
                    : `\n\n¿Te quedó claro o necesitás algo más? _(Respondé *sí*, *agente* o *Menú*)_`;
                const nextSt = state.step && state.step !== 'menu'
                    ? state
                    : { ...state, step: 'info_respondida', lastInfoTopic: `Parámetros ${qaRes.doctorName}` };
                return await reply(`${qaRes.answerText}${tail}`, nextSt);
            }

            if (qaRes.handled && !qaRes.canAnswer) {
                console.log(`[betina-v2] 🤝 Doctor QA sin certeza para ${qaRes.doctorName} (${qaRes.reason}) -> handoff`);
                return await triggerAgentHandoff(
                    state,
                    `Consulta cobertura/arancel (${qaRes.doctorName || 'Profesional'}): ${rawText}`,
                    `Para confirmarte con exactitud esa cobertura o arancel con *${qaRes.doctorName || 'el profesional'}*, te paso con una agente:\n\n`
                );
            }
        }

        // Si el paciente solo hizo una pregunta lateral en medio de un flujo, responder y retomar el paso actual sin perder nada
        if (nlu?.intent === 'side_question' && nlu.sideQuestionAnswer && state.step && state.step !== 'menu') {
            return await reply(`${nlu.sideQuestionAnswer}\n\n${getStepReminderPrompt(state)}`, state);
        }

        // ─── RECOLECCIÓN DE DATOS DEL PACIENTE ANTES DE DERIVAR A AGENTE ───
        if (state.step === 'pedir_datos_agente') {
            const ctxTmp = await getWsSalusContext();
            const dniFoundMatch = rawText.replace(/\./g, '').match(/\b(\d{7,8})\b/);
            const insFound = extractInsuranceFromText(rawText, ctxTmp.insurances);

            let updatedPatient = state.patient ? { ...state.patient } : null;
            if (dniFoundMatch) {
                const lookedUp = await lookupPatientByDni(supabase, dniFoundMatch[1]);
                if (lookedUp) {
                    updatedPatient = lookedUp;
                } else {
                    updatedPatient = {
                        dni: dniFoundMatch[1],
                        nombre: updatedPatient?.nombre || '',
                        firstName: updatedPatient?.firstName || '',
                        apellido: updatedPatient?.apellido || '',
                        fullName: updatedPatient?.fullName || '',
                        patientId: null,
                        email: '',
                    };
                }
            }

            // Si aún no tenemos nombre real desde SALUS, extraerlo limpiando DNI y obra social del texto
            if (!hasCompletePatientData(updatedPatient)) {
                let nameCandidate = rawText
                    .replace(/\b\d{1,2}\.?\d{3}\.?\d{3}\b/g, ' ')
                    .replace(/\b(dni|documento|doc|mi\s+dni|obra\s+social|soy|me\s+llamo|nombre|apellido|particular|sin\s+obra\s+social)\b/gi, ' ');
                if (insFound?.matchedWord) {
                    nameCandidate = nameCandidate.replace(new RegExp(insFound.matchedWord.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), ' ');
                }
                nameCandidate = nameCandidate.replace(/[,;:\-–—]+/g, ' ').replace(/\s+/g, ' ').trim();
                const words = nameCandidate.split(' ').filter((w) => w.length >= 2 && /^[a-zA-ZáéíóúÁÉÍÓÚñÑüÜ]+$/.test(w));
                if (words.length >= 1) {
                    const prettyName = words.map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ');
                    updatedPatient = {
                        dni: updatedPatient?.dni || null,
                        nombre: words[0],
                        firstName: words[0].charAt(0).toUpperCase() + words[0].slice(1).toLowerCase(),
                        apellido: words.slice(1).join(' '),
                        fullName: prettyName,
                        patientId: updatedPatient?.patientId || null,
                        email: updatedPatient?.email || '',
                    };
                }
            }

            const nextSt = {
                ...state,
                patient: updatedPatient,
                insurance: insFound ? { id: insFound.id, name: insFound.name } : (state.insurance || null),
            };

            if (!nextSt.patient?.dni) {
                return await reply(
                    `¡Gracias! Me faltaría solo tu *DNI* (sin puntos) para pasarte con una agente.`,
                    nextSt
                );
            }
            if (!hasCompletePatientData(nextSt.patient)) {
                return await reply(
                    `¡Gracias! Me faltaría tu *Nombre y Apellido*${!nextSt.insurance ? ' _(y obra social si tenés)_' : ''} para dejarte todo cargado para la agente.`,
                    nextSt
                );
            }

            return await triggerAgentHandoff(
                nextSt,
                state.pendingHandoffMotivo || 'Consulta con agente',
                state.pendingHandoffIntro || ''
            );
        }

        // Si pidió hablar con un humano/agente en cualquier momento
        if (nlu?.intent === 'need_human') {
            return await triggerAgentHandoff(state, rawText, sidePrefix);
        }

        // Si aclaró que el turno es para otra persona (hijo, mamá, etc.)
        if (nlu?.forSomeoneElse) {
            if (nlu.patientDni && nlu.patientDni.length >= 7) {
                const otherPat = await lookupPatientByDni(supabase, nlu.patientDni);
                state = {
                    ...state,
                    patient: otherPat || {
                        dni: nlu.patientDni,
                        nombre: 'Paciente',
                        firstName: '',
                        apellido: '',
                        fullName: `DNI ${nlu.patientDni}`,
                        patientId: null,
                        email: '',
                    },
                };
            } else if (!/\b\d{7,8}\b/.test(rawText)) {
                // Guardar lo que ya mencionó (médico/OS/franja) y pedir el DNI del tercero
                const ctxTmp = await getWsSalusContext();
                const insTmp = nlu.insurance ? extractInsuranceFromText(nlu.insurance, ctxTmp.insurances) : extractInsuranceFromText(rawText, ctxTmp.insurances);
                const vgTmp = nlu.doctorOrSpeciality
                    ? findMatchingVirtualGroups(nlu.doctorOrSpeciality, ctxTmp.virtualGroups, insTmp?.matchedWord || '')
                    : findMatchingVirtualGroups(rawText, ctxTmp.virtualGroups, insTmp?.matchedWord || '');
                const mappedTmp = vgTmp.matches.slice(0, 8).map(mapVgLite);
                return await reply(
                    `${sidePrefix}¡Perfecto! Como el turno es para otra persona, ¿me pasás su *DNI* (sin puntos) así lo agendamos a su nombre?`,
                    {
                        ...state,
                        patient: null,
                        insurance: insTmp ? { id: insTmp.id, name: insTmp.name } : state.insurance || null,
                        candidateVgs: mappedTmp.length > 0 ? mappedTmp : state.candidateVgs || [],
                        chosenVg: mappedTmp.length === 1 ? mappedTmp[0] : (mappedTmp.length > 1 ? null : state.chosenVg || null),
                        timePref: nlu.timePref || state.timePref || null,
                        step: 'pedir_dni',
                        pendingIntent: 'booking',
                    }
                );
            }
        }

        // Cambio de obra social a mitad del flujo ("mejor particular", "tengo osde al final")
        if (nlu?.intent === 'change_insurance' && nlu.insurance && state.chosenVg) {
            const ctxTmp = await getWsSalusContext();
            const newIns = extractInsuranceFromText(nlu.insurance, ctxTmp.insurances);
            if (newIns) {
                return await advanceBookingFlow(
                    { ...state, insurance: { id: newIns.id, name: newIns.name }, chosenSlot: null, slotOffsetDays: 0 },
                    ctxTmp,
                    `${sidePrefix}¡Dale! Cambié la cobertura a *${formatInsuranceShort(newIns.name)}*. `
                );
            }
        }

        // Cambio de médico o especialidad a mitad del flujo ("ah no mejor con frack", "mejor con otro cardiólogo")
        // IMPORTANTE: NO disparar cambio de médico si el paciente está pidiendo más fechas ("fin de mes", "otros días") o paginando más médicos ("no hay más ginecólogos?")
        const isAskingMoreDates = nlu?.intent === 'more_dates'
            || /\b(otros?\s+d[ií]as?|otras?\s+fechas?|fin\s+de\s+mes|otra\s+semana|m[aá]s\s+adelante|pr[oó]ximo\s+mes|mes\s+que\s+viene)\b/i.test(low);
        const isAskingMoreDoctors = state.step === 'elegir_medico'
            && /\b(m[aá]s|otros?|no\s+hay\s+m[aá]s|siguiente)\b/i.test(low);

        const isMidBookingStep = ['elegir_horario', 'elegir_tipo_visita', 'confirmar_reserva', 'elegir_medico'].includes(state.step || '');
        if (isMidBookingStep && !isAskingMoreDates && !isAskingMoreDoctors) {
            const ctxTmp = await getWsSalusContext();
            const nluDocQuery = nlu?.doctorOrSpeciality || null;
            let vgNew = nluDocQuery
                ? findMatchingVirtualGroups(nluDocQuery, ctxTmp.virtualGroups, '')
                : { query: '', matches: [] as any[] };
            // Fallback determinístico si el NLU no devolvió doctorOrSpeciality (ej. timeout o mensaje ambiguo)
            if (vgNew.matches.length === 0 && !/^\d{1,2}([:.]\d{2})?$/.test(low)) {
                vgNew = findMatchingVirtualGroups(rawText, ctxTmp.virtualGroups, '');
            }
            const currentVgId = state.chosenVg?.id ?? null;
            const currentVgNorm = normStr(state.chosenVg?.displayName || '');
            // Si ya tenemos médico elegido y todos los matches son el MISMO médico en otras sedes, no cambiar si no pidió otra sede
            const sameDoctorAsCurrent = currentVgId !== null && vgNew.matches.length > 0 && vgNew.matches.every((m: any) =>
                m.id === currentVgId || (currentVgNorm && normStr(cleanDoctorDisplayName(m.name)).split(/[\s,]+/)[0] === currentVgNorm.split(/[\s,]+/)[0])
            );
            const hasDifferentDoctor = vgNew.matches.length > 0 && !sameDoctorAsCurrent;
            if (hasDifferentDoctor) {
                const mapped = vgNew.matches.slice(0, 24).map(mapVgLite);
                const wantsAny = /\b(cualquiera|el que tenga antes|primero disponible|mas cercano|más cercano|el que atienda primero)\b/i.test(low);
                return await advanceBookingFlow(
                    {
                        ...state,
                        candidateVgs: mapped,
                        shownVgs: [],
                        vgPageOffset: 0,
                        anyDoctor: wantsAny,
                        chosenVg: mapped.length === 1 ? mapped[0] : null,
                        chosenVt: null,
                        chosenSlot: null,
                        slotOffsetDays: 0,
                        timePref: nlu?.timePref || state.timePref || null,
                    },
                    ctxTmp,
                    `${sidePrefix}¡Sin problema! `
                );
            }
            if (nlu?.intent === 'change_doctor' && nluDocQuery && vgNew.matches.length === 0) {
                return await reply(
                    `${sidePrefix}Busqué a *${nluDocQuery}* y no figura con agenda online habilitada en este momento. ¿Querés que te muestre otros profesionales disponibles o preferís que te derive con recepción?`,
                    state
                );
            }
            // Si dijo simplemente "otro", "otro profesional", "cambiar médico" sin nombrar uno nuevo -> mostrar otros de la misma especialidad o preguntar cuál busca
            const wantsAnotherGenericDoctor = (nlu?.intent === 'change_doctor' && !nluDocQuery)
                || /^(otro|otra|otro\s+m[eé]dico|otra\s+m[eé]dica|otro\s+profesional|otra\s+profesional|probar\s+con\s+otro|cambiar\s+de\s+m[eé]dico|cambiar\s+profesional)[!.\s]*$/i.test(low);
            if (wantsAnotherGenericDoctor) {
                const specName = state.chosenVg?.specialityName || '';
                const sameSpecAll = specName
                    ? findMatchingVirtualGroups(specName, ctxTmp.virtualGroups, '').matches.map(mapVgLite)
                    : [];
                const othersInSpec = sameSpecAll.filter((vg: any) => vg.id !== state.chosenVg?.id);
                if (othersInSpec.length > 0) {
                    return await advanceBookingFlow(
                        {
                            ...state,
                            candidateVgs: othersInSpec.slice(0, 24),
                            shownVgs: [],
                            vgPageOffset: 0,
                            anyDoctor: false,
                            chosenVg: null,
                            chosenVt: null,
                            chosenSlot: null,
                            slotOffsetDays: 0,
                        },
                        ctxTmp,
                        `${sidePrefix}¡Dale! Te muestro otras opciones en *${toPrettyLabel(specName)}*: `
                    );
                }
                return await reply(
                    `${sidePrefix}¡Sin problema! ¿Qué otra especialidad o profesional querés que busque?`,
                    {
                        ...state,
                        candidateVgs: [],
                        chosenVg: null,
                        chosenVt: null,
                        chosenSlot: null,
                        slotOffsetDays: 0,
                        step: 'buscar_medico',
                    }
                );
            }
        }

        // ─── CIERRE DE INFO RESPONDIDA (Guardia / Lab / Rayos X) ───
        if (state.step === 'info_respondida') {
            if (/^(1|si|sí|todo claro|gracias|muchas gracias|ok|dale|genial|perfecto)/i.test(low)) {
                return await reply(
                    `¡Me alegro${saludoNombre}! 😊 Cuando necesites algo más me escribís por acá. ¡Que tengas un lindo día!`,
                    { ...state, step: 'menu' }
                );
            }
            if (/^(2|agente|asesor|asesora|humano|persona)/i.test(low)) {
                return await triggerAgentHandoff(state, state.lastInfoTopic || 'Consulta con agente');
            }
        }

        // ─── SUBMENÚ OPCIÓN 5 (MÁS INFORMACIÓN) ───
        if (state.step === 'menu_mas_info') {
            if (low === '1' || /laborat|an[aá]lisis|sangre|extracci/i.test(low)) {
                return await reply(buildLaboratorioInfo(), { ...state, step: 'info_respondida', lastInfoTopic: 'Laboratorio' });
            }
            if (low === '2' || /radiograf|rayos|rx\b|placa/i.test(low)) {
                return await reply(buildRadiografiaInfo(), { ...state, step: 'info_respondida', lastInfoTopic: 'Radiografías' });
            }
            if (low === '3' || /obra\s*social|cobertura|prepaga|mutual/i.test(low)) {
                const ctx = await getWsSalusContext();
                const topOs = (ctx.insurances || [])
                    .slice(0, 12)
                    .map((i: any) => formatInsuranceShort(i.name))
                    .join(', ');
                return await reply(
                    `💳 Trabajamos con *${(ctx.insurances || []).length} obras sociales y prepagas* en Cita Online (entre ellas: ${topOs} y más), además de atención *Particular*.\n\nSi querés consultar por una puntual escribime el nombre, o decime qué turno necesitás.`,
                    { ...state, step: 'info_respondida', lastInfoTopic: 'Obras Sociales' }
                );
            }
            if (low === '4' || /agente|asesor|asesora|humano/i.test(low)) {
                return await triggerAgentHandoff(state, 'Solicitó hablar con una agente');
            }
        }

        // ─── OPCIÓN 3: AUTORIZACIONES Y ÓRDENES MÉDICAS ───
        if (state.step === 'autorizaciones_esperando') {
            const ctx = await getWsSalusContext();
            const extractedIns = extractInsuranceFromText(rawText, ctx.insurances);
            const nextSt = extractedIns ? { ...state, insurance: { id: extractedIns.id, name: extractedIns.name } } : state;
            // Si mencionó Ecografía u otra práctica con agenda online, ofrecer agendarla directo
            const vgCheck = findMatchingVirtualGroups(rawText, ctx.virtualGroups, extractedIns?.matchedWord || '');
            if (vgCheck.matches.length > 0 && /ecograf|cardio|holter|consulta/i.test(rawText)) {
                const mapped = vgCheck.matches.slice(0, 8).map(mapVgLite);
                return await advanceBookingFlow(
                    { ...nextSt, candidateVgs: mapped, chosenVg: mapped.length === 1 ? mapped[0] : null, chosenVt: null, slotOffsetDays: 0 },
                    ctx,
                    `¡Buena noticia! Para eso tenemos agenda online directa. `
                );
            }
            return await triggerAgentHandoff(
                nextSt,
                `Autorización / Orden médica: "${rawText.slice(0, 140)}"`
            );
        }

        // ─── OPCIÓN 1.3b: FALLBACK FUERA DE CITA ONLINE ───
        if (state.step === 'fallback_fuera_online') {
            const ctx = await getWsSalusContext();
            const extractedIns = extractInsuranceFromText(rawText, ctx.insurances);
            const nextSt = extractedIns ? { ...state, insurance: { id: extractedIns.id, name: extractedIns.name } } : state;
            return await triggerAgentHandoff(
                nextSt,
                `Práctica fuera de Cita Online (${state.fallbackQuery || 'Estudio / Especialidad'}) · Detalle: "${rawText.slice(0, 120)}"`,
                '',
                { fallbackQuery: null }
            );
        }

        // ─── OPCIÓN 1: CONFIRMACIÓN FINAL DE RESERVA EN WSSALUS ───
        if (state.step === 'confirmar_reserva') {
            if (/^(2|no|cancelar|dejalo|dejálo|espera|esperá)/i.test(low) || nlu?.intent === 'confirm_no') {
                if (nlu?.timePref) {
                    const ctxTmp = await getWsSalusContext();
                    return await advanceBookingFlow(
                        { ...state, chosenSlot: null, timePref: nlu.timePref, slotOffsetDays: 0 },
                        ctxTmp,
                        `${sidePrefix}Sin problema, busco horarios a la ${nlu.timePref === 'morning' ? 'mañana' : 'tarde'}: `
                    );
                }
                return await reply(
                    `${sidePrefix}Sin problema${saludoNombre}, no agendé nada. ¿Querés ver *otros horarios* o preferís cambiar de médico?`,
                    { ...state, chosenSlot: null, step: state.candidateSlots?.length ? 'elegir_horario' : 'menu' }
                );
            }
            if (/^(1|si|sí|dale|ok|confirmo|agendalo|agendálo|perfecto|listo|confirmar|joya|barbaro|bárbaro|de una|genial)/i.test(low) || /[👍👌✅🙏]/.test(rawText) || nlu?.intent === 'confirm_yes') {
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
                        `Uy${saludoNombre}, el sistema no me dejó confirmarlo porque ${reasonMsg} ¿Querés que miremos otro horario o especialidad?`,
                        { ...state, chosenSlot: null, step: 'menu' }
                    );
                }

                const nextCreated = [
                    ...(state.createdVisits || []),
                    {
                        visitId: String(visitId),
                        dni: state.patient.dni,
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
                    ? `\n\nAdemás dejé registrado el aviso para dar de baja tu turno anterior del *${state.reprogramOldVisit.fechaLabel} ${state.reprogramOldVisit.hora} hs* (#${state.reprogramOldVisit.visitId}).`
                    : '';
                const docNoteLine = state.chosenVg?.doctorNote
                    ? `\nℹ️ *Aclaración del profesional:* ${state.chosenVg.doctorNote}`
                    : '';
                const queuedFollowup = state.queuedRequest
                    ? `\n\n📌 Vi que también necesitabas *${state.queuedRequest}*. ¿Querés que sigamos con ese turno ahora?`
                    : `\n¿Te puedo ayudar con algo más?`;

                return await reply(
                    `✅ *¡Listo${saludoNombre}, ya quedó agendado!*\n\n` +
                    `🩺 *${toPrettyLabel(state.chosenVg.displayName)}* _(${toPrettyLabel(state.chosenVt.name)})_\n` +
                    `📅 *${state.chosenSlot.labelEs} · ${state.chosenSlot.hour} hs*\n` +
                    `📍 *Sede ${toPrettyLabel(state.chosenSlot.centerName)}*${dirTxt}\n` +
                    `🏥 *Cobertura:* ${toPrettyLabel(formatInsuranceShort(state.insurance?.name))}${docNoteLine}\n\n` +
                    `⏰ Recordá llegar 15 minutos antes con DNI y credencial.${reprogNote}${queuedFollowup}`,
                    {
                        patient: state.patient,
                        insurance: state.insurance,
                        createdVisits: nextCreated,
                        queuedRequest: null,
                        step: 'menu',
                    }
                );
            }
            return await reply(`Decime *sí* para agendarlo ahora, o *no* si preferís cambiar algo.`, state);
        }

        // ─── OPCIÓN 1: SELECCIÓN DE HORARIO ───
        if (state.step === 'elegir_horario') {
            if (/\b(m|mas|más|otra semana|otras? fechas?|otros?\s+d[ií]as?|fin\s+de\s+mes|pr[oó]ximo\s+mes|mes\s+que\s+viene|despues|después|siguiente)\b/i.test(low) || nlu?.intent === 'more_dates') {
                const ctx = await getWsSalusContext();
                const jumpDays = nlu?.targetMonthOffset ? nlu.targetMonthOffset * 28 : 14;
                return await advanceBookingFlow({ ...state, slotOffsetDays: (state.slotOffsetDays || 0) + jumpDays }, ctx, `${sidePrefix}Busqué más adelante: `);
            }
            // #2 y #3: Si pidió un filtro nuevo de hora/día/sede estando en elegir_horario ("después de las 17", "menos los martes", "en Santa Fe")
            const hasNewScheduleFilter = Boolean(nlu?.minHour || nlu?.maxHour || nlu?.excludeDays?.length || nlu?.onlyDays?.length || nlu?.preferredCenter);
            if (hasNewScheduleFilter && nlu?.intent !== 'select_option') {
                const ctx = await getWsSalusContext();
                return await advanceBookingFlow({ ...state, slotOffsetDays: 0 }, ctx, `${sidePrefix}Filtré los horarios según lo que me pediste: `);
            }
            const requestedTimePref = nlu?.timePref || (/\b(manana|mañana|temprano)\b/i.test(low) && !/\b\d{1,2}\b/.test(low) ? 'morning' : (/\b(tarde)\b/i.test(low) && !/\b\d{1,2}\b/.test(low) ? 'afternoon' : null));
            if (requestedTimePref && nlu?.intent !== 'select_option') {
                const ctx = await getWsSalusContext();
                return await advanceBookingFlow({ ...state, timePref: requestedTimePref, slotOffsetDays: 0 }, ctx, `${sidePrefix}Busqué horarios a la ${requestedTimePref === 'morning' ? 'mañana' : 'tarde'}: `);
            }
            const slots = state.candidateSlots || [];
            let chosenSlot = null;

            // 0) Si el NLU entendió en lenguaje humano qué opción de la lista eligió ("cualquiera después de las 18", "el del martes a las 7 y media")
            if (nlu?.intent === 'select_option' && nlu.optionIndex && nlu.optionIndex >= 1 && nlu.optionIndex <= slots.length) {
                chosenSlot = slots[nlu.optionIndex - 1];
            }

            // 1) Hora explícita: 19:30, 19.30, 19,30, 19h30, 19 30, 9:45, 7.30 (con soporte 12h -> +12)
            const timeRegex = /\b(\d{1,2})\s*[:.,h]\s*(\d{2})\b/i;
            const timeMatch = low.match(timeRegex);
            const halfMatch = !timeMatch ? low.match(/\b(\d{1,2})\s*y\s*(media|cuarto)\b/i) : null;
            const plainHourMatch = !timeMatch && !halfMatch ? low.match(/(?:a\s+las?|de\s+las?|las?)\s+(\d{1,2})(?:\s*(?:hs?|horas?))?\b/i) : null;

            const tryFindByHourMin = (hh: number, mm: number | null) => {
                const candidates: string[] = [];
                const pad = (n: number) => String(n).padStart(2, '0');
                if (mm !== null) {
                    candidates.push(`${pad(hh)}:${pad(mm)}`);
                    if (hh >= 1 && hh <= 11) candidates.push(`${pad(hh + 12)}:${pad(mm)}`);
                    return slots.find((s: any) => candidates.includes(String(s.hour || '').trim())) || null;
                }
                const hhCandidates = [pad(hh)];
                if (hh >= 1 && hh <= 11) hhCandidates.push(pad(hh + 12));
                return slots.find((s: any) => hhCandidates.includes(String(s.hour || '').slice(0, 2))) || null;
            };

            if (timeMatch) {
                chosenSlot = tryFindByHourMin(Number(timeMatch[1]), Number(timeMatch[2]));
            } else if (halfMatch) {
                const mm = halfMatch[2].toLowerCase() === 'media' ? 30 : 15;
                chosenSlot = tryFindByHourMin(Number(halfMatch[1]), mm);
            } else if (plainHourMatch) {
                chosenSlot = tryFindByHourMin(Number(plainHourMatch[1]), null);
            }

            // 2) Ordinales en español (primero, último, segundo, etc.)
            if (!chosenSlot && slots.length > 0) {
                if (/\b(primer[oa]?)\b/i.test(low)) chosenSlot = slots[0];
                else if (/\b(segund[oa]?)\b/i.test(low) && slots[1]) chosenSlot = slots[1];
                else if (/\b(tercer[oa]?)\b/i.test(low) && slots[2]) chosenSlot = slots[2];
                else if (/\b(cuart[oa]?)\b/i.test(low) && slots[3]) chosenSlot = slots[3];
                else if (/\b(quint[oa]?)\b/i.test(low) && slots[4]) chosenSlot = slots[4];
                else if (/\b(sext[oa]?)\b/i.test(low) && slots[5]) chosenSlot = slots[5];
                else if (/\b([uú]ltim[oa]?)\b/i.test(low)) chosenSlot = slots[slots.length - 1];
            }

            // 3) Número de opción (1..slots.length) — solo si no era una hora explícita
            if (!chosenSlot && !timeMatch && !halfMatch && !plainHourMatch) {
                const numMatch = low.match(/\b(\d{1,2})\b/);
                if (numMatch) {
                    const idx = Number(numMatch[1]) - 1;
                    if (idx >= 0 && idx < slots.length) chosenSlot = slots[idx];
                }
            }

            if (chosenSlot) {
                const slotVg = chosenSlot.vg || state.chosenVg;
                const slotVt = chosenSlot.vt || state.chosenVt;

                // #9a: Si pasaron > 25 min desde que mostramos los horarios, re-validar en vivo en WSSalus antes de confirmar
                const slotsAgeMs = state.slotsFetchedAt ? Date.now() - Number(state.slotsFetchedAt) : 0;
                if (slotsAgeMs > 25 * 60 * 1000 && slotVg?.id && slotVt?.visittypeid) {
                    const ctxCheck = await getWsSalusContext();
                    const freshSlots = await fetchAvailableSlots(ctxCheck, {
                        virtualGroupId: slotVg.id,
                        visitTypeId: slotVt.visittypeid,
                        insuranceId: state.insurance?.id ?? null,
                        startDateOffsetDays: state.slotOffsetDays || 0,
                        numberDaysSearch: 14,
                    });
                    const stillFree = freshSlots.some((s: any) => s.selecteddate === chosenSlot.selecteddate);
                    if (!stillFree) {
                        return await advanceBookingFlow(
                            { ...state, chosenVg: slotVg, chosenVt: slotVt, chosenSlot: null },
                            ctxCheck,
                            `Ese horario justo se ocupó hace un ratito 😊 Te paso los que siguen libres ahora:\n`
                        );
                    }
                }

                // #8: Mostrar nota operativa importante del profesional (edad mínima, solo efectivo, arancel fertilidad, etc.)
                const docNoteTxt = slotVg.doctorNote
                    ? `\nℹ️ *Aclaración del profesional:* ${slotVg.doctorNote}`
                    : '';

                return await reply(
                    `${sidePrefix}📋 *¿Te confirmo este turno?*\n\n` +
                    `🩺 *Profesional:* ${toPrettyLabel(slotVg.displayName)} _(${toPrettyLabel(slotVt.name)})_\n` +
                    `📅 *Fecha y hora:* ${chosenSlot.labelEs} · ${chosenSlot.hour} hs\n` +
                    `📍 *Sede:* ${toPrettyLabel(chosenSlot.centerName)}\n` +
                    `🏥 *Cobertura:* ${toPrettyLabel(formatInsuranceShort(state.insurance?.name))}\n` +
                    `👤 *Paciente:* ${toPrettyLabel(state.patient.fullName)} _(DNI ${state.patient.dni})_${docNoteTxt}\n\n` +
                    `Respondeme *sí* (o 👍) para agendarlo.`,
                    { ...state, chosenVg: slotVg, chosenVt: slotVt, chosenSlot, step: 'confirmar_reserva' }
                );
            }

            // Si mencionó un día/fecha (ej. "para el martes 15 si puede ser") sin decir hora exacta
            if (!chosenSlot && slots.length > 0 && /\b(lunes|martes|miercoles|miércoles|jueves|viernes|sabado|sábado|\d{1,2}\/\d{1,2})\b/i.test(low) && !timeMatch && !halfMatch && !plainHourMatch) {
                const dayWordMatch = low.match(/\b(lun|mar|mi[eé]|jue|vie|s[aá]b)/i);
                const dayNumMatch = low.match(/\b(\d{1,2})\b/);
                const matchingDateSlots = slots.filter((s: any) => {
                    const lbl = normStr(s.labelEs || '');
                    const okWord = !dayWordMatch || lbl.includes(normStr(dayWordMatch[1]).slice(0, 3));
                    const okNum = !dayNumMatch || lbl.includes(String(dayNumMatch[1]).padStart(2, '0'));
                    return okWord && okNum;
                });
                if (matchingDateSlots.length > 0) {
                    const sampleHours = matchingDateSlots.slice(0, 4).map((s: any) => `*${s.hour}*`).join(', ');
                    return await reply(
                        `${sidePrefix}¡Sí! Justamente esos horarios son del *${matchingDateSlots[0].labelEs}* 😊 ¿A qué hora te queda mejor (por ej. ${sampleHours})?`,
                        state
                    );
                }
            }

            // Si escribió una hora o algo ambiguo en elegir_horario, NO resetear al menú
            if (slots.length > 0 && !/\b(cancelar|menu|menú|volver|salir|otro medico|otro médico|otra especialidad)\b/i.test(low)) {
                return await reply(
                    `${sidePrefix}No ubiqué ese horario entre las opciones 😊 Decime el número (del *1 al ${slots.length}*) o la hora exacta (ej: *${slots[0].hour}*), o escribí *más* para ver otras fechas.`,
                    state
                );
            }
        }

        // ─── OPCIÓN 1: SELECCIÓN DE TIPO DE VISITA / MÉDICO ───
        if (state.step === 'elegir_tipo_visita') {
            const vts = state.chosenVg?.visittypes || [];
            let pickedVt = null;
            if (nlu?.intent === 'select_option' && nlu.optionIndex && nlu.optionIndex >= 1 && nlu.optionIndex <= vts.length) {
                pickedVt = vts[nlu.optionIndex - 1];
            }
            if (!pickedVt) {
                const numMatch = low.match(/\b(\d{1,2})\b/);
                if (numMatch) {
                    const idx = Number(numMatch[1]) - 1;
                    if (idx >= 0 && idx < vts.length) pickedVt = vts[idx];
                } else {
                    const q = normStr(rawText);
                    pickedVt = vts.find((vt: any) => normStr(vt.name).includes(q) || q.includes(normStr(vt.name)));
                }
            }
            if (pickedVt) {
                const ctx = await getWsSalusContext();
                return await advanceBookingFlow({ ...state, chosenVt: pickedVt, slotOffsetDays: 0 }, ctx, sidePrefix);
            }
            if (vts.length > 0) {
                return await reply(`${sidePrefix}Decime el número del tipo de turno (del *1 al ${vts.length}*) o su nombre para continuar.`, state);
            }
        }

        if (state.step === 'elegir_medico') {
            const list = (state.shownVgs && state.shownVgs.length > 0) ? state.shownVgs : (state.candidateVgs || []);
            // "cualquiera" / "el que tenga turno antes" -> buscar el primer turno libre entre todos los candidatos
            if (/\b(cualquiera|el que tenga|primero|antes|mas cercano|más cercano|indistinto|da igual|no conozco)\b/i.test(low)) {
                const ctx = await getWsSalusContext();
                return await advanceBookingFlow({ ...state, anyDoctor: true, chosenVg: null, slotOffsetDays: 0 }, ctx, sidePrefix);
            }
            // "más" / "no hay más ginecólogos?" -> paginar los siguientes 8 profesionales
            if (/\b(m|mas|más|ver mas|ver más|no hay m[aá]s|otros?|siguiente)\b/i.test(low)) {
                const nextOffset = Number(state.vgPageOffset || 0) + 8;
                if ((state.candidateVgs || []).length > nextOffset) {
                    const ctx = await getWsSalusContext();
                    return await advanceBookingFlow({ ...state, vgPageOffset: nextOffset }, ctx, sidePrefix);
                }
                return await reply(
                    `${sidePrefix}Esos son todos los profesionales disponibles por Cita Online para esa búsqueda 😊 Si buscás a alguien en particular, escribime su *apellido* y te lo chequeo.`,
                    state
                );
            }
            const numMatch = low.match(/^\D*(\d{1,2})\D*$/);
            let picked = null;
            if (nlu?.intent === 'select_option' && nlu.optionIndex && nlu.optionIndex >= 1 && nlu.optionIndex <= list.length) {
                picked = list[nlu.optionIndex - 1];
            } else if (numMatch) {
                const idx = Number(numMatch[1]) - 1;
                if (idx >= 0 && idx < list.length) picked = list[idx];
            } else {
                const q = normStr(nlu?.doctorOrSpeciality || rawText);
                picked = list.find((vg: any) => normStr(vg.name).includes(q) || normStr(vg.specialityName || '').includes(q))
                    || (state.candidateVgs || []).find((vg: any) => normStr(vg.name).includes(q));
            }
            if (picked) {
                const ctx = await getWsSalusContext();
                return await advanceBookingFlow({ ...state, anyDoctor: false, chosenVg: picked, chosenVt: null, slotOffsetDays: 0 }, ctx, sidePrefix);
            }
        }

        // ─── OPCIÓN 2: MIS TURNOS (SELECCIÓN Y ACCIÓN) ───
        if (state.step === 'seleccionar_mi_turno') {
            // Permitir consultar por el DNI de un familiar
            const otherDni = rawText.match(/\b(\d{7,8})\b/);
            if (otherDni && otherDni[1] !== state.patient?.dni) {
                const fam = await lookupPatientByDni(supabase, otherDni[1]);
                const famVisits = await fetchPatientVisitsDeduplicated(supabase, otherDni[1], fam?.patientId || null, state.createdVisits);
                const famLabel = fam?.fullName ? `${fam.fullName} (DNI ${otherDni[1]})` : `DNI ${otherDni[1]}`;
                if (famVisits.length === 0) {
                    return await reply(
                        `Revisé recién y no hay turnos próximos agendados para *${famLabel}*. ¿Querés sacarle uno? Decime la especialidad o médico.`,
                        { ...state, step: 'menu' }
                    );
                }
                const listTxt = famVisits.slice(0, 6).map((v, i) => `${i + 1}. *${v.fechaLabel} · ${v.hora} hs* — ${v.medico}${v.sede ? ` _(${v.sede})_` : ''}`).join('\n');
                return await reply(
                    `Estos son los turnos vigentes para *${famLabel}*:\n\n${listTxt}\n\nDecime el número si querés confirmar, cambiar o cancelar alguno.`,
                    { ...state, myVisits: famVisits.slice(0, 6), step: 'seleccionar_mi_turno' }
                );
            }

            const visits = state.myVisits || [];
            const numMatch = low.match(/\b(\d{1,2})\b/);
            if (numMatch) {
                const idx = Number(numMatch[1]) - 1;
                if (idx >= 0 && idx < visits.length) {
                    const v = visits[idx];
                    return await reply(
                        `Sobre tu turno con *${v.medico}* (*${v.fechaLabel} a las ${v.hora} hs*), ¿qué querés hacer?\n\n` +
                        `1. *Confirmar asistencia*\n` +
                        `2. *Cambiar horario*\n` +
                        `3. *Cancelar turno*`,
                        { ...state, selectedVisit: v, step: 'accion_mi_turno' }
                    );
                }
            }
        }

        if (state.step === 'accion_mi_turno' && state.selectedVisit) {
            const v = state.selectedVisit;
            if (low === '1' || /confirm|asist|voy|todo bien/i.test(low)) {
                return await reply(
                    `¡Genial${saludoNombre}! Queda confirmada tu asistencia con *${v.medico}* para el *${v.fechaLabel} a las ${v.hora} hs*. ¡Te esperamos! 😊`,
                    { ...state, selectedVisit: null, step: 'menu' }
                );
            }
            if (low === '2' || /cambi|reprog|mover|otro\s*hor/i.test(low)) {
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
            if (low === '3' || /cancel|anul|baja|elimin/i.test(low)) {
                return await reply(
                    `Para anular tu turno con *${v.medico}* (*${v.fechaLabel} ${v.hora} hs · Ref. #${v.visitId}*):\n` +
                    `• Si tenés el *link de cancelación* que llegó a tu mail, pegalo acá y te lo anulo al instante.\n` +
                    `• Si no lo tenés a mano, respondeme *confirmar baja* y le paso el código directo a recepción para liberarlo.`,
                    { ...state, step: 'confirmar_baja_manual' }
                );
            }
        }

        if (state.step === 'confirmar_baja_manual' && state.selectedVisit) {
            if (/confirm|si|sí|dale|ok|baja|cancel/i.test(low)) {
                const v = state.selectedVisit;
                return await reply(
                    `Listo${saludoNombre}, ya dejé registrada tu solicitud de baja del turno *#${v.visitId}* (*${v.medico}* · ${v.fechaLabel} ${v.hora} hs) para que recepción lo libere. ¿Necesitás sacar otro turno?`,
                    { ...state, selectedVisit: null, step: 'menu' }
                );
            }
        }

        // ─── SELECCIÓN NUMÉRICA DIRECTA EN MENÚ PRINCIPAL (1..5) ───
        if (state.step === 'menu' || !state.step) {
            if (low === '1') {
                return await reply(
                    `¡Claro${saludoNombre}! Podés sacar tu turno de dos formas:\n\n` +
                    `• *Por acá mismo:* decime qué *especialidad o médico* buscás _(y tu obra social si querés)_.\n` +
                    `• *Por nuestra página web (24 hs):*\n👉 ${TURNOS_WEB_URL}`,
                    { ...state, chosenVg: null, candidateVgs: [], chosenVt: null, chosenSlot: null, reprogramOldVisit: null, step: 'buscar_medico' }
                );
            }
            if (low === '2') {
                if (!state.patient?.dni) {
                    return await reply(
                        `Pasame tu *DNI* (sin puntos) así reviso tus turnos vigentes.`,
                        { ...state, step: 'pedir_dni', pendingIntent: 'my_visits' }
                    );
                }
                const visits = await fetchPatientVisitsDeduplicated(supabase, state.patient.dni, state.patient.patientId, state.createdVisits);
                if (visits.length === 0) {
                    return await reply(
                        `Revisé recién${saludoNombre} y no tenés turnos próximos agendados.\n¿Querés sacar uno? Decime qué especialidad o médico buscás *(o pasame otro DNI si consultás por un familiar)*.`,
                        { ...state, step: 'menu' }
                    );
                }
                const listTxt = visits.slice(0, 6).map((v, i) => `${i + 1}. *${v.fechaLabel} · ${v.hora} hs* — ${v.medico}${v.sede ? ` _(${v.sede})_` : ''}`).join('\n');
                return await reply(
                    `Estos son tus turnos vigentes${saludoNombre}:\n\n${listTxt}\n\nDecime el *número* si querés confirmar, cambiar o cancelar alguno _(o pasame otro DNI para consultar por un familiar)_.`,
                    { ...state, myVisits: visits.slice(0, 6), step: 'seleccionar_mi_turno' }
                );
            }
            if (low === '3') {
                return await reply(
                    `Para *autorizaciones u órdenes médicas*, enviame una *foto o PDF de la orden* (y decime tu *obra social* si ya la sabés). Así te indico cómo seguir o le paso todo completo a recepción.`,
                    { ...state, step: 'autorizaciones_esperando' }
                );
            }
            if (low === '4') {
                return await reply(buildGuardiaInfo(), { ...state, step: 'info_respondida', lastInfoTopic: 'Guardia 24 hs' });
            }
            if (low === '5') {
                return await reply(buildMasInfoMenu(), { ...state, step: 'menu_mas_info' });
            }
        }

        // ─── MOTOR CONVERSACIONAL GENERAL (UNE RÁFAGAS DE 1 A 3 MENSAJES + EXTRACCIÓN) ───
        const ctx = await getWsSalusContext();

        // Consultas informativas directas en cualquier momento (Web, Guardia, Rayos X, Laboratorio, Obras Sociales)
        if (/\b(p[aá]gina\s*web|por\s*(la\s*)?web|turno[s]?\s*(por\s*(la\s*)?|en\s*(la\s*)?)?web|link\s*(de\s*)?turnos?|autogestionar|autogesti[oó]n)\b/i.test(rawText)) {
            return await reply(
                `🌐 Podés sacar o gestionar tu turno las 24 hs desde nuestra página web oficial:\n👉 ${TURNOS_WEB_URL}\n\nSi preferís que lo agendemos por acá, decime qué *especialidad o médico* buscás _(o escribí *Menú*)_.`,
                { ...state, step: 'buscar_medico' }
            );
        }
        if (/\b(guardia|urgencia|emergencia)\b/i.test(rawText)) {
            return await reply(buildGuardiaInfo(), { ...state, step: 'info_respondida', lastInfoTopic: 'Guardia 24 hs' });
        }
        if (/\b(radiograf[ií]a[s]?|rayos\s*x|rx\b|espinograf[ií]a|placas?)\b/i.test(rawText)) {
            return await reply(buildRadiografiaInfo(), { ...state, step: 'info_respondida', lastInfoTopic: 'Radiografías' });
        }
        if (/\b(laboratorio|an[aá]lisis\s*de\s*sangre|extracci[oó]n|ayuno)\b/i.test(rawText) && !/\bturno\b/i.test(rawText)) {
            return await reply(buildLaboratorioInfo(), { ...state, step: 'info_respondida', lastInfoTopic: 'Laboratorio' });
        }
        if (/\b(autorizaci[oó]n|autorizar|orden\s*m[eé]dica|presupuesto)\b/i.test(rawText)) {
            return await reply(
                `Para *autorizaciones u órdenes médicas*, pasame una *foto o PDF de la orden* y tu *obra social* así te ayudo o le dejo todo listo a recepción.`,
                { ...state, step: 'autorizaciones_esperando' }
            );
        }

        // Extraer DNI, Obra Social, Preferencia Horaria y Médico/Especialidad (combinando regex + NLU normalizado)
        const dniMatch = rawText.match(/\b(\d{7,8})\b/) || (nlu?.patientDni ? [nlu.patientDni, nlu.patientDni] : null);
        let nextPatient = state.patient || null;
        if (dniMatch) {
            const found = await lookupPatientByDni(supabase, dniMatch[1]);
            nextPatient = found || {
                dni: dniMatch[1],
                nombre: firstName || 'Paciente',
                firstName: firstName || '',
                apellido: '',
                fullName: `DNI ${dniMatch[1]}`,
                patientId: null,
                email: '',
            };
        }

        const extractedIns = extractInsuranceFromText(rawText, ctx.insurances)
            || (nlu?.insurance ? extractInsuranceFromText(nlu.insurance, ctx.insurances) : null);
        const extractedTimePref = extractTimePreference(rawText) || nlu?.timePref || null;

        // Respetar el NLU: si es solo saludo/despedida o pedido genérico sin médico, NO buscar falsos positivos
        let vgSearch: { query: string; matches: any[] } = { query: '', matches: [] };
        if (nlu?.doctorOrSpeciality) {
            vgSearch = findMatchingVirtualGroups(nlu.doctorOrSpeciality, ctx.virtualGroups, extractedIns?.matchedWord || '');
        } else if (nlu?.intent !== 'greeting' && nlu?.intent !== 'thanks') {
            vgSearch = findMatchingVirtualGroups(rawText, ctx.virtualGroups, extractedIns?.matchedWord || '');
        }

        // Pregunta directa sobre si aceptan una obra social ("¿atienden OSDE?", "¿reciben Provincia?")
        if (extractedIns && /\b(atienden|reciben|aceptan|trabajan\s*con|tienen\s*convenio)\b/i.test(rawText) && vgSearch.matches.length === 0) {
            return await reply(
                `¡Sí${saludoNombre}! Trabajamos con *${formatInsuranceShort(extractedIns.name)}* 😊 ¿Querés sacar un turno con esta cobertura? Decime qué especialidad o médico buscás.`,
                { ...state, patient: nextPatient || state.patient, insurance: { id: extractedIns.id, name: extractedIns.name }, step: 'buscar_medico' }
            );
        }

        // Intenciones explícitas de consultar / cancelar / reprogramar turnos existentes
        const wantsMyVisits = /\b(mis\s*turnos|ver\s*(mis\s*)?turnos?|que\s*turnos?\s*tengo|tengo\s*algun\s*turno|consultar\s*(mi|el)?\s*turno)\b/i.test(rawText) || nlu?.intent === 'check_visits';
        const wantsCancelOrReprog = /\b(cancelar|anular|dar\s*de\s*baja|reprogramar|cambiar\s*(mi|el)\s*turno)\b/i.test(rawText);

        if ((wantsMyVisits || wantsCancelOrReprog) && vgSearch.matches.length === 0) {
            if (!nextPatient?.dni) {
                return await reply(
                    `¡Claro! Pasame tu *DNI* (sin puntos) así reviso tus turnos vigentes.`,
                    { ...state, step: 'pedir_dni', pendingIntent: 'my_visits' }
                );
            }
            const visits = await fetchPatientVisitsDeduplicated(supabase, nextPatient.dni, nextPatient.patientId, state.createdVisits);
            if (visits.length === 0) {
                return await reply(
                    `Revisé recién${saludoNombre} y no tenés turnos próximos agendados. ¿Querés sacar uno? Decime qué especialidad o médico buscás.`,
                    { ...state, patient: nextPatient, step: 'menu' }
                );
            }
            const listTxt = visits.slice(0, 6).map((v, i) => `${i + 1}. *${v.fechaLabel} · ${v.hora} hs* — ${v.medico}${v.sede ? ` _(${v.sede})_` : ''}`).join('\n');
            return await reply(
                `Estos son tus turnos vigentes${saludoNombre}:\n\n${listTxt}\n\nDecime el *número* si querés confirmar, cambiar o cancelar alguno.`,
                { ...state, patient: nextPatient, myVisits: visits.slice(0, 6), step: 'seleccionar_mi_turno' }
            );
        }

        // Si estaba esperando DNI y acaba de pasarlo
        if (state.step === 'pedir_dni' && nextPatient?.dni) {
            if (state.pendingIntent === 'my_visits') {
                const visits = await fetchPatientVisitsDeduplicated(supabase, nextPatient.dni, nextPatient.patientId, state.createdVisits);
                if (visits.length === 0) {
                    return await reply(
                        `¡Gracias ${nextPatient.firstName || ''}! No tenés turnos futuros registrados. ¿Querés sacar uno?`,
                        { ...state, patient: nextPatient, pendingIntent: null, step: 'menu' }
                    );
                }
                const listTxt = visits.slice(0, 6).map((v, i) => `${i + 1}. *${v.fechaLabel} · ${v.hora} hs* — ${v.medico}`).join('\n');
                return await reply(
                    `¡Gracias ${nextPatient.firstName || ''}! Estos son tus turnos vigentes:\n\n${listTxt}\n\nDecime el número si querés confirmar, cambiar o cancelar alguno.`,
                    { ...state, patient: nextPatient, myVisits: visits.slice(0, 6), pendingIntent: null, step: 'seleccionar_mi_turno' }
                );
            }
            return await advanceBookingFlow({ ...state, patient: nextPatient, pendingIntent: null }, ctx, `¡Gracias ${nextPatient.firstName || ''}! `);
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
            const mapped = vgSearch.matches.slice(0, 24).map(mapVgLite);
            const wantsAny = /\b(cualquiera|el que tenga antes|primero disponible|mas cercano|más cercano|el que atienda primero|el primero)\b/i.test(low);
            const nextSt = {
                ...state,
                patient: nextPatient || state.patient,
                insurance: extractedIns ? { id: extractedIns.id, name: extractedIns.name } : state.insurance || null,
                candidateVgs: mapped,
                shownVgs: [],
                vgPageOffset: 0,
                anyDoctor: wantsAny,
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

        // #4: Si no hubo match exacto pero sí sugerencia difusa de apellido (albakar -> Albacar, frak -> Frack)
        if (vgSearch.matches.length === 0 && vgSearch.fuzzyMatches && vgSearch.fuzzyMatches.length > 0) {
            const fuzzyMapped = vgSearch.fuzzyMatches.slice(0, 4).map(mapVgLite);
            if (fuzzyMapped.length === 1) {
                return await reply(
                    `${sidePrefix}No encontré exacto ese apellido, ¿te referís a *${toPrettyLabel(fuzzyMapped[0].displayName)}* (${toPrettyLabel(fuzzyMapped[0].specialityName)} · ${toPrettyLabel(fuzzyMapped[0].centerName)})? Respondeme *sí* para buscar horarios.`,
                    { ...state, patient: nextPatient || state.patient, fuzzyVgs: fuzzyMapped, step: 'confirmar_medico_difuso' }
                );
            }
            const fList = fuzzyMapped
                .map((vg: any, i: number) => `${i + 1}. *${toPrettyLabel(vg.displayName)}* — ${toPrettyLabel(vg.specialityName)} _(${toPrettyLabel(vg.centerName)})_`)
                .join('\n');
            return await reply(
                `${sidePrefix}¿Te referís a alguno de estos profesionales?\n\n${fList}\n\nDecime el número o el apellido completo.`,
                { ...state, patient: nextPatient || state.patient, candidateVgs: fuzzyMapped, shownVgs: fuzzyMapped, step: 'elegir_medico' }
            );
        }

        // Paso 1.3b: Si estaba buscando médico/especialidad (o pidió estudio fuera de Cita Online como resonancia/tomografía)
        if ((state.step === 'buscar_medico' && vgSearch.query) || /\b(resonancia|tomograf[ií]a|mamograf[ií]a|densitometr[ií]a|endoscop[ií]a|colonoscop[ií]a)\b/i.test(rawText)) {
            return await reply(
                `Esa práctica (*${rawText}*) la coordinamos con recepción.\nSi tenés la *orden médica*, pasame una foto o decime tu *obra social* y le paso todo listo a una agente.`,
                { ...state, patient: nextPatient || state.patient, fallbackQuery: rawText, step: 'fallback_fuera_online' }
            );
        }

        // Si dijo "quiero un turno" sin decir todavía médico ni especialidad
        if (/\b(turno|cita|consulta|atenderme|sacar|agendar)\b/i.test(rawText)) {
            const isGreetingIncluded = /\b(hola|buen|buenas)\b/i.test(rawText);
            const hi = isGreetingIncluded ? `¡Hola${saludoNombre}! 😊 ` : `¡Claro${saludoNombre}! `;
            const insAck = extractedIns ? `Anoté *${formatInsuranceShort(extractedIns.name)}*. ` : '';
            return await reply(
                `${hi}${insAck}¿Para qué *especialidad o médico* estás buscando turno?`,
                {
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
                }
            );
        }

        if (state.step === 'elegir_os') {
            return await reply(
                `No ubiqué esa obra social. Decime el nombre (ej: *Provincia*, *OSDE*, *Sancor*, *DAMSU*, *Avalian*, *Swiss Medical* o *Particular*).`,
                state
            );
        }

        if (/^(gracias|muchas gracias|chau|hasta luego|nos vemos)[!.\s]*$/i.test(low)) {
            return await reply(
                `¡De nada${saludoNombre}! 😊 Cuando necesites un turno me escribís por acá. ¡Que tengas un lindo día!`,
                { ...state, step: 'menu' }
            );
        }

        // Consultas directas de suturas / curaciones / retiro de puntos / enfermería
        if (/\b(suturas?|curaci[oó]n|curaciones|retiro\s+de\s+puntos|sacar\s+puntos|inyectables?|enfermer[ií]a)\b/i.test(rawText)) {
            return await reply(
                `🩹 Para *suturas, curaciones o retiro de puntos* podés acercarte directamente a nuestra *Guardia 24 hs* en *Sede 01 Central (San Luis 432 Oeste)* por orden de llegada con DNI y credencial.\n\n` +
                `Si buscás un control programado con *Cirugía General* o *Traumatología*, decime y te busco turno disponible 😊`,
                { ...state, patient: nextPatient || state.patient, step: 'menu' }
            );
        }

        // Si el NLU respondió una pregunta lateral / informativa, responder directamente en vez de pisarlo con el menú genérico
        if (nlu?.sideQuestionAnswer) {
            return await reply(
                `${mediaIntroPrefix}${nlu.sideQuestionAnswer}\n\n¿Te ayudo a sacar un turno o necesitás algo más?`,
                { ...state, patient: nextPatient || state.patient, step: 'menu' }
            );
        }

        // Saludo o entrada general -> Menú principal corto de Betina v2 (anti-repetición si ya se envió hace < 60s)
        const lastMenuAgeMs = state.lastMenuAt ? Date.now() - Number(state.lastMenuAt) : Infinity;
        if (lastMenuAgeMs < 60000 && (nlu?.intent === 'greeting' || /^(hola|buenas|buen\s*d[ií]a|como\s*va|c[oó]mo\s*est[aá]s?|todo\s*bien)[!.,?\s]*$/i.test(low))) {
            return { betinaV2: true, skippedDuplicateGreeting: true, elapsedMs: Date.now() - tStart };
        }
        return await reply(
            buildWelcomeMenu(firstName),
            { ...state, patient: nextPatient || state.patient, lastMenuAt: Date.now(), step: 'menu' }
        );
    } catch (err: any) {
        console.error('[betina-v2] Error:', err);
        return await reply(
            `Disculpame${saludoNombre}, tuve un inconveniente técnico momentáneo. ¿Me repetís qué necesitabas o escribís *Menú*?`,
            { ...state, step: 'menu' }
        );
    }
}
