/**
 * cita_online_sandbox.ts
 * Piloto 100% AISLADO de Autogestión de Turnos WhatsApp conectado a Cita Online (WSSalus REST).
 *
 * REGLA DE AISLAMIENTO ESTRICTO:
 * Solo se ejecuta para teléfonos en SANDBOX_PHONES_SUFFIX (`2645438114`).
 * Ningún otro paciente del Sanatorio entra a este módulo ni ve ningún cambio.
 */

const WSSALUS_BASE = 'https://ws.itsanarg.com.ar/WSSalus';
const WSSALUS_CLIENT_ID = '7F7FD8D85A5A545447475C5C6D0C768B0D9B2C2CD9E54BBA61A05831';
const WSSALUS_MYURL = `https://video.itsanarg.com.ar/citanueva/home/${WSSALUS_CLIENT_ID}/es`;
const WSSALUS_AUTH2 = 'Basic Q2l0YVdlYlNhbHVzOlBBU0RGSmFrc2RsZjk4LmxsLmFzZGZqYXNrZGY4';
const SANDBOX_PHONES_SUFFIX = ['2645438114'];

function buildWsHeaders(token?: string | null): Record<string, string> {
    const h: Record<string, string> = {
        'Content-Type': 'application/json',
        'myurl': WSSALUS_MYURL,
        'clientid': WSSALUS_CLIENT_ID,
        'Authorization2': WSSALUS_AUTH2,
    };
    if (token) h['Authorization'] = `Bearer ${token}`;
    return h;
}

export function isCitaOnlineSandboxPhone(phone: string | null | undefined): boolean {
    const digits = String(phone || '').replace(/\D/g, '');
    if (!digits) return false;
    return SANDBOX_PHONES_SUFFIX.some((sfx) => digits.endsWith(sfx));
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
        {
            method: 'POST',
            headers: buildWsHeaders(),
            body: 'null',
        }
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

async function loginPatientInWsSalus(userName: string, password: string) {
    // WSSalus exige el Bearer token anónimo de GetConfiguration también en /Login
    const ctx = await getWsSalusContext(true);
    const r = await fetch(`${WSSALUS_BASE}/api/citaonline/Login`, {
        method: 'POST',
        headers: buildWsHeaders(ctx.token),
        body: JSON.stringify({
            User: {
                Name: userName.trim(),
                Password: password,
            },
        }),
    });
    const txt = await r.text();
    let data: any = null;
    try { data = txt ? JSON.parse(txt) : null; } catch (_) { data = null; }
    if (!r.ok || !data || !data.token) {
        // Un login fallido invalida el token de sesión en WSSalus -> limpiar caché
        wsCache = null;
        return { ok: false, status: r.status, data };
    }
    const p = data.response || data;
    return {
        ok: true,
        status: r.status,
        wsAuth: {
            token: data.token,
            patientId: Number(p.Id ?? p.id ?? 0) || null,
            idCliente: p.IdCliente ?? null,
            nombre: p.Nombre || '',
            apellido1: p.Apellido1 || '',
            apellido2: p.Apellido2 || '',
            email: p.EMail || '',
            dni: p.NIF || p.DNI || '',
            payers: Array.isArray(p.ListaPagadores) ? p.ListaPagadores : [],
            loggedInAt: Date.now(),
        },
        initialVisits: Array.isArray(p.ListaVisitas) ? p.ListaVisitas : [],
    };
}

function hasValidWsAuth(state: any): boolean {
    if (!state?.wsAuth?.token || !state?.wsAuth?.patientId) return false;
    const ageMs = Date.now() - Number(state.wsAuth.loggedInAt || 0);
    return ageMs < 24 * 60 * 1000;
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

async function fetchAvailableSlots(
    ctx: { token: string; centers: any[] },
    {
        virtualGroupId,
        visitTypeId,
        insuranceId,
        startDateOffsetDays = 0,
        numberDaysSearch = 14,
    }: {
        virtualGroupId: number;
        visitTypeId: number;
        insuranceId: number | null;
        startDateOffsetDays?: number;
        numberDaysSearch?: number;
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
    return slots;
}

async function createReservationInWsSalus(
    ctx: { token: string },
    params: {
        wsAuth?: {
            token: string;
            patientId: number;
            idCliente?: number | null;
            nombre?: string;
            apellido1?: string;
            email?: string;
            payers?: any[];
        } | null;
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
    const auth = params.wsAuth || null;
    const statusObj = {
        selectedcenter: { id: params.centerId, name: params.centerName, direction: params.centerDirection },
        selecteddate: params.selecteddate,
        selectedvisittype: { visittypeid: params.visitTypeId, name: params.visitTypeName, articleid: params.articleId },
        selectedvirtualgroup: { id: params.virtualGroupId, name: params.virtualGroupName },
        selectedtask: null,
        selectedSpeciality: { id: params.specialityId, name: params.specialityName },
        insurancepayer: params.insuranceName,
        requestfromapp: '0',
    };

    // Replicar exactamente el mapeo de Angular (main.04171f247fc6f66a78eb.js) para paciente logueado vs anónimo
    let clientId: number | null = null;
    let insuranceId: number | null = null;
    if (auth?.patientId) {
        const payers = Array.isArray(auth.payers) ? auth.payers : [];
        const matchedPayer = params.insuranceId
            ? payers.find((p: any) => Number(p.id) === Number(params.insuranceId))
            : null;
        if (!params.insuranceId) {
            clientId = auth.patientId;
            insuranceId = null;
        } else if (matchedPayer) {
            clientId = Number(matchedPayer.id);
            insuranceId = null;
        } else {
            clientId = null;
            insuranceId = params.insuranceId;
        }
    } else {
        insuranceId = params.insuranceId || null;
    }

    const payload = {
        Hour: params.selecteddate,
        Date: params.selecteddate,
        IdBd: params.centerId,
        Reason: params.reason || 'Autogestión WhatsApp (Piloto)',
        SpecialityId: params.specialityId,
        VirtualGroupId: params.virtualGroupId,
        VisitTypeId: params.visitTypeId,
        LoginId: auth?.patientId ?? null,
        ArticleId: params.articleId ?? null,
        DoctorRequestName: '',
        AuthoauthorizationDetailId: null,
        ClientId: clientId,
        PatientId: auth?.patientId ?? null,
        InsuranceId: insuranceId,
        MutualityId: null,
        NIF: auth?.patientId ? '' : params.dni,
        PatientEMail: auth?.patientId ? (auth.email || params.email || '') : (params.email || 'sinemail@sanatorioargentino.com.ar'),
        PatientName: auth?.patientId ? (auth.nombre || params.nombre) : params.nombre,
        PatientPhone: auth?.patientId ? '' : params.phone10,
        PatientSecondSurname: '',
        PatientSurname: auth?.patientId ? '' : params.apellido,
        Language: 'es',
        Status: JSON.stringify(statusObj),
    };

    const activeToken = auth?.token || ctx.token;
    const r = await fetch(`${WSSALUS_BASE}/api/citaonline/AddReservation`, {
        method: 'POST',
        headers: buildWsHeaders(activeToken),
        body: JSON.stringify(payload),
    });
    const txt = await r.text();
    let json: any = {};
    try { json = txt ? JSON.parse(txt) : {}; } catch (_) { json = { raw: txt }; }
    return { status: r.status, ok: r.ok, data: json };
}

async function deleteVisitInWsSalus(token: string, visitId: number, patientId: number | null) {
    const r = await fetch(`${WSSALUS_BASE}/api/citaonline/DeleteVisit`, {
        method: 'POST',
        headers: buildWsHeaders(token),
        body: JSON.stringify({ Id: visitId, PatientId: patientId }),
    });
    const txt = await r.text();
    let json: any = {};
    try { json = txt ? JSON.parse(txt) : {}; } catch (_) { json = { raw: txt }; }
    return { status: r.status, ok: r.ok, data: json };
}

async function fetchPatientVisits(supabase: any, token: string, dni: string, patientId: number | null, sessionCreatedVisits: any[] = []) {
    const visits: any[] = [];
    const seenIds = new Set<string>();

    // 1. Consultar WSSalus GetAllPatientVisits si tenemos patientId de SALUS y token autenticado
    if (patientId && token) {
        try {
            const now = new Date();
            const end = new Date(Date.now() + 90 * 86400000);
            const r = await fetch(`${WSSALUS_BASE}/api/citaonline/GetAllPatientVisits`, {
                method: 'POST',
                headers: buildWsHeaders(token),
                body: JSON.stringify({
                    Id: patientId,
                    startDate: now.toISOString(),
                    endDate: end.toISOString(),
                    onlyPlanified: false,
                }),
            });
            if (r.ok) {
                const raw = await r.json();
                const list = Array.isArray(raw) ? raw : (raw?.response || raw?.ListaVisitas || []);
                for (const v of list) {
                    const vid = String(v.Id ?? v.id ?? v.IdVisita ?? '');
                    if (!vid || seenIds.has(vid)) continue;
                    if (v.Caducada || v.Anulada) continue;
                    seenIds.add(vid);
                    visits.push({
                        visitId: Number(vid),
                        patientId,
                        fecha: v.Fecha || v.Date || '',
                        hora: v.Hora || v.Hour || '',
                        medico: v.Doctor || v.Medico || v.GrupoVirtual || v.Profesional || 'Profesional SALUS',
                        especialidad: v.Especialidad || v.Speciality || '',
                        sede: v.Centro || v.Center || '',
                        tipoVisita: v.TipoVisita || '',
                        source: 'wssalus',
                    });
                }
            }
        } catch (e) {
            console.warn('[cita-sandbox] Error en GetAllPatientVisits:', e);
        }
    }

    // 2. Complementar con turnos_activos_pacientes (Supabase sincronizado desde SALUS)
    if (dni) {
        try {
            const todayIso = new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
            const { data: rows } = await supabase
                .from('turnos_activos_pacientes')
                .select('id, fecha, hora, medico, especialidad, sede, tipo_visita, obra_social, asistencia')
                .eq('dni', dni)
                .gte('fecha', todayIso)
                .order('fecha', { ascending: true })
                .limit(10);
            for (const row of (rows || [])) {
                const vid = String(row.id || '');
                if (!vid || seenIds.has(vid)) continue;
                seenIds.add(vid);
                visits.push({
                    visitId: Number(vid) || vid,
                    patientId,
                    fecha: row.fecha || '',
                    hora: row.hora || '',
                    medico: row.medico || 'Profesional',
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

    // 3. Incluir turnos recién creados en esta sesión sandbox (por si sync aún no corrió)
    for (const sv of (sessionCreatedVisits || [])) {
        const vid = String(sv.visitId || '');
        if (!vid || seenIds.has(vid)) continue;
        seenIds.add(vid);
        visits.push({ ...sv, source: 'sandbox_session' });
    }

    return visits;
}

async function lookupPatientByDni(supabase: any, dni: string) {
    const clean = String(dni || '').replace(/\D/g, '');
    if (!clean) return null;
    try {
        const { data } = await supabase
            .from('hospital_pacientes')
            .select('id_paciente, nombre, dni, email, telefono, fecha_nacimiento, coseguro')
            .eq('dni', clean)
            .limit(1)
            .maybeSingle();
        if (!data) return null;
        // Formato SALUS suele ser "APELLIDO, NOMBRE"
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
        return {
            patientId: data.id_paciente ? Number(data.id_paciente) : null,
            dni: clean,
            nombre,
            apellido: apellido || nombre,
            fullName: rawNom,
            email: data.email || '',
            fechaNacimiento: data.fecha_nacimiento || null,
        };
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
    return { step: 'menu', createdVisits: [] };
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

const POPULAR_INSURANCES = [
    { id: 1001, name: '001 - PROVINCIA' },
    { id: 1005, name: '005 - OSDE BINARIO' },
    { id: 1004, name: '004 - DAMSU' },
    { id: 1033, name: '038 - AVALIAN SALUD' },
    { id: null, name: 'PARTICULAR / SIN OBRA SOCIAL' },
];

function buildMainMenuText(patientName?: string, isLoggedIn = false) {
    const saludo = patientName ? ` *${patientName}*` : '';
    const authBadge = isLoggedIn
        ? `🔐 _Sesión Cita Online activa (listo para crear/modificar/cancelar en SALUS)_`
        : `🔓 _Cita Online requiere login de paciente para confirmar/cancelar turnos_`;
    return (
        `🧪 *[ENTORNO DE PRUEBA · AUTOGESTIÓN CITA ONLINE]*\n` +
        `¡Hola${saludo}! Estás probando el nuevo motor conectado en vivo a *SALUS Cita Online* (solo activo para tu número).\n` +
        `${authBadge}\n\n` +
        `Elegí una opción respondiendo con el número:\n` +
        `1️⃣ *Sacar un nuevo turno médico* 📅\n` +
        `2️⃣ *Ver, Reprogramar o Cancelar mis turnos* 🔄\n` +
        `3️⃣ *Simular derivación a Agente* 👤 _(ver cómo llega el resumen)_\n` +
        `4️⃣ *Iniciar sesión en Cita Online* 🔐 _(usuario + contraseña)_\n\n` +
        `💡 _En cualquier momento escribí *Menú* para volver o *Reset* para reiniciar la prueba._`
    );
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
    const rawText = String(text || '').trim();
    const low = rawText.toLowerCase();
    const tStart = Date.now();
    let state = await loadSandboxState(supabase, phone);
    if (!Array.isArray(state.createdVisits)) state.createdVisits = [];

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

    try {
        // Comandos globales de reinicio / menú
        if (/^(reset|reiniciar)$/i.test(low)) {
            return await reply(buildMainMenuText(undefined, false), { step: 'menu', createdVisits: [] });
        }
        if (/^(menu|menú|inicio|volver|hola|buen\s*d[ií]a|buenas)$/i.test(low) && (state.step === 'menu' || /^(menu|menú|inicio)$/i.test(low))) {
            return await reply(buildMainMenuText(state.patient?.nombre, hasValidWsAuth(state)), {
                ...state,
                step: 'menu',
                reprogramOldVisit: null,
                pendingAfterLogin: null,
            });
        }

        // ─── PASOS DE LOGIN CITA ONLINE (WSSALUS exige JWT de paciente cuando AccessWithoutValidate = false) ───
        if (state.step === 'login_user') {
            const loginUser = rawText.trim();
            if (loginUser.length < 4) {
                return await reply(`Ingresá tu *usuario de Cita Online* (tu *email en minúscula* o *DNI* con el que entrás al portal web):`, state);
            }
            return await reply(
                `🔐 Usuario: *${loginUser}*\n\nAhora ingresá tu *contraseña de Cita Online* _(no la guardamos, solo pedimos el token temporal a SALUS)_:`,
                { ...state, pendingLoginUser: loginUser, step: 'login_pass' }
            );
        }

        if (state.step === 'login_pass') {
            const loginUser = state.pendingLoginUser || state.patient?.email || state.patient?.dni || '';
            const loginRes = await loginPatientInWsSalus(loginUser, rawText);
            if (!loginRes.ok || !loginRes.wsAuth) {
                return await reply(
                    `❌ *SALUS rechazó el login* (HTTP ${loginRes.status}).\n` +
                    `Verificá que el usuario (email en minúscula o DNI) y la contraseña sean los mismos de *Cita Online Web*.\n\n` +
                    `Escribí nuevamente tu *usuario de Cita Online* para reintentar (o *Menú* para volver):`,
                    { ...state, pendingLoginUser: null, step: 'login_user' }
                );
            }

            const auth = loginRes.wsAuth;
            const mergedPatient = {
                patientId: auth.patientId || state.patient?.patientId || null,
                dni: auth.dni || state.patient?.dni || '',
                nombre: auth.nombre || state.patient?.nombre || '',
                apellido: auth.apellido1 || state.patient?.apellido || '',
                fullName: auth.apellido1
                    ? `${auth.apellido1}${auth.apellido2 ? ' ' + auth.apellido2 : ''}, ${auth.nombre}`.trim()
                    : (state.patient?.fullName || auth.nombre),
                email: auth.email || state.patient?.email || '',
            };
            const authedState = {
                ...state,
                wsAuth: auth,
                patient: mergedPatient,
                pendingLoginUser: null,
            };

            const resume = state.pendingAfterLogin;
            if (resume === 'confirm_reservation' && state.chosenSlot && state.chosenVg && state.chosenVt) {
                const ctx = await getWsSalusContext();
                const res = await createReservationInWsSalus(ctx, {
                    wsAuth: auth,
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
                    dni: mergedPatient.dni,
                    nombre: mergedPatient.nombre,
                    apellido: mergedPatient.apellido,
                    email: mergedPatient.email,
                    phone10: normalizeLocalPhone10(phone),
                    reason: state.reprogramOldVisit
                        ? `Reprogramado desde WhatsApp (ex #${state.reprogramOldVisit.visitId})`
                        : 'Turno autogestionado por WhatsApp (Piloto)',
                });

                const visitId = res.data?.VisitId ?? res.data?.response?.VisitId ?? null;
                if (!res.ok || !visitId || res.data?.ErrorLimitPlannedVisits || res.data?.ErrorLimitSpecialityVisits) {
                    const errDetail = res.data?.ErrorLimitPlannedVisits
                        ? 'Límite de turnos planificados alcanzado para este paciente.'
                        : res.data?.ErrorLimitSpecialityVisits
                            ? 'Ya tenés un turno activo para esta especialidad.'
                            : `Respuesta WSSalus (${res.status}): ${JSON.stringify(res.data).slice(0, 220)}`;
                    return await reply(
                        `✅ *Sesión iniciada como ${mergedPatient.fullName}*, pero SALUS devolvió:\n${errDetail}\n\nEscribí *Menú* para elegir otro horario o especialidad.`,
                        { ...authedState, step: 'menu', pendingAfterLogin: null, reprogramOldVisit: null }
                    );
                }

                let cancelNote = '';
                let nextCreated = [
                    ...(state.createdVisits || []),
                    {
                        visitId: Number(visitId),
                        patientId: mergedPatient.patientId,
                        fecha: state.chosenSlot.ddmmyyyy,
                        hora: state.chosenSlot.hour,
                        medico: state.chosenVg.name,
                        especialidad: state.chosenVg.specialityName,
                        sede: state.chosenSlot.centerName,
                        tipoVisita: state.chosenVt.name,
                    },
                ];
                if (state.reprogramOldVisit?.visitId) {
                    const delRes = await deleteVisitInWsSalus(auth.token, Number(state.reprogramOldVisit.visitId), mergedPatient.patientId);
                    if (delRes.ok) {
                        cancelNote = `\n🗑️ Turno anterior *#${state.reprogramOldVisit.visitId}* anulado automáticamente en SALUS.`;
                        nextCreated = nextCreated.filter((v: any) => String(v.visitId) !== String(state.reprogramOldVisit.visitId));
                    } else {
                        cancelNote = `\n⚠️ El turno nuevo se creó OK, pero el anterior *#${state.reprogramOldVisit.visitId}* devolvió HTTP ${delRes.status} al anular.`;
                    }
                }
                return await reply(
                    `🎉 *¡TURNO CREADO EN SALUS EN TIEMPO REAL!* (${Date.now() - tStart} ms)\n\n` +
                    `🔐 *Sesión Cita Online:* ${mergedPatient.fullName}\n` +
                    `🆔 *N° Visita SALUS:* #${visitId}\n` +
                    `👨‍⚕️ *Profesional:* ${state.chosenVg.name}\n` +
                    `📅 *Fecha:* ${state.chosenSlot.labelEs} (${state.chosenSlot.ddmmyyyy}) — *${state.chosenSlot.hour} hs*\n` +
                    `📍 *Sede:* ${state.chosenSlot.centerName}${cancelNote}\n\n` +
                    `💡 _Escribí *2* para ver tus turnos en vivo y probar *Reprogramar* o *Cancelar*._`,
                    { ...authedState, step: 'menu', createdVisits: nextCreated, pendingAfterLogin: null, reprogramOldVisit: null }
                );
            }

            if (resume === 'my_visits') {
                const visits = await fetchPatientVisits(supabase, auth.token, mergedPatient.dni, mergedPatient.patientId, state.createdVisits);
                if (visits.length === 0) {
                    return await reply(
                        `✅ *Sesión iniciada como ${mergedPatient.fullName}*.\nNo tenés turnos futuros vigentes registrados en SALUS.\n\nRespondé *1* para sacar un turno nuevo o *Menú*.`,
                        { ...authedState, step: 'menu', pendingAfterLogin: null }
                    );
                }
                const listTxt = visits.slice(0, 8).map((v, i) =>
                    `${i + 1}️⃣ *${v.fecha} ${v.hora}* — ${v.medico}${v.especialidad ? ` (${v.especialidad})` : ''}${v.sede ? ` · ${v.sede}` : ''} _(ID #${v.visitId})_`
                ).join('\n');
                return await reply(
                    `✅ *Sesión iniciada como ${mergedPatient.fullName}*\n\n📋 *Tus turnos vigentes en SALUS:*\n\n${listTxt}\n\n` +
                    `Respondé con el *número* del turno para *Reprogramar o Cancelar* (o *Menú*).`,
                    { ...authedState, step: 'seleccionar_mi_turno', myVisits: visits.slice(0, 8), pendingAfterLogin: null }
                );
            }

            if (resume === 'confirm_cancel' && state.selectedVisit) {
                const v = state.selectedVisit;
                const delRes = await deleteVisitInWsSalus(auth.token, Number(v.visitId), mergedPatient.patientId);
                if (!delRes.ok) {
                    return await reply(
                        `⚠️ Sesión OK, pero WSSalus devolvió *HTTP ${delRes.status}* al cancelar el turno #${v.visitId}: ${JSON.stringify(delRes.data).slice(0, 180)}\n\nEscribí *Menú*.`,
                        { ...authedState, step: 'menu', pendingAfterLogin: null }
                    );
                }
                const nextCreated = (state.createdVisits || []).filter((x: any) => String(x.visitId) !== String(v.visitId));
                return await reply(
                    `✅ *¡Turno #${v.visitId} cancelado y liberado en SALUS!* (${Date.now() - tStart} ms)\n\nEscribí *Menú* para hacer otra prueba.`,
                    { ...authedState, step: 'menu', createdVisits: nextCreated, selectedVisit: null, pendingAfterLogin: null }
                );
            }

            return await reply(
                `✅ *¡Sesión de Cita Online iniciada!*\n👤 *${mergedPatient.fullName}* (ID SALUS #${mergedPatient.patientId})\n\n` +
                buildMainMenuText(mergedPatient.nombre, true),
                { ...authedState, step: 'menu', pendingAfterLogin: null }
            );
        }

        // ─── PASO: MENÚ PRINCIPAL ───
        if (state.step === 'menu' || !state.step) {
            if (low === '1' || /sacar|nuevo\s*turno|pedir\s*turno|solicitar/i.test(low)) {
                if (state.patient?.dni) {
                    const osList = POPULAR_INSURANCES.map((o, i) => `${i + 1}️⃣ *${o.name}*`).join('\n');
                    return await reply(
                        `👤 Paciente identificado: *${state.patient.fullName}* (DNI ${state.patient.dni})\n\n` +
                        `Elegí tu *Obra Social* (o escribí el nombre para buscar entre las 38 habilitadas):\n${osList}`,
                        { ...state, step: 'elegir_os', mode: 'create', reprogramOldVisit: null }
                    );
                }
                return await reply(
                    `📅 *Nuevo Turno Online (SALUS en vivo)*\n\nPara empezar, ingresá tu *DNI* (solo números, sin puntos):`,
                    { ...state, step: 'pedir_dni', mode: 'create', reprogramOldVisit: null }
                );
            }

            if (low === '2' || /mis\s*turnos|ver\s*turno|cancelar|reprogramar|modificar/i.test(low)) {
                if (!hasValidWsAuth(state)) {
                    return await reply(
                        `🔐 *Ver / Reprogramar / Cancelar turnos en SALUS*\n\n` +
                        `Para consultar y modificar tus turnos en vivo, *WSSalus* requiere iniciar sesión con tu cuenta de *Cita Online*.\n\n` +
                        `Ingresá tu *usuario de Cita Online* _(email en minúscula o DNI)_:`,
                        { ...state, step: 'login_user', mode: 'my_visits', pendingAfterLogin: 'my_visits' }
                    );
                }
                const visits = await fetchPatientVisits(supabase, state.wsAuth.token, state.patient?.dni || '', state.wsAuth.patientId, state.createdVisits);
                if (visits.length === 0) {
                    return await reply(
                        `📋 No encontré turnos futuros vigentes en SALUS para *${state.patient.fullName}*.\n\n` +
                        `Respondé *1* si querés sacar un turno nuevo o *Menú* para volver.`,
                        { ...state, step: 'menu' }
                    );
                }
                const listTxt = visits.slice(0, 8).map((v, i) =>
                    `${i + 1}️⃣ *${v.fecha} ${v.hora}* — ${v.medico}${v.especialidad ? ` (${v.especialidad})` : ''}${v.sede ? ` · ${v.sede}` : ''} _(ID #${v.visitId})_`
                ).join('\n');
                return await reply(
                    `📋 *Tus turnos vigentes en SALUS (${state.patient.fullName}):*\n\n${listTxt}\n\n` +
                    `Respondé con el *número* del turno que querés *Reprogramar o Cancelar* (o escribí *Menú*).`,
                    { ...state, step: 'seleccionar_mi_turno', myVisits: visits.slice(0, 8) }
                );
            }

            if (low === '4' || /login|sesion|sesión|ingresar|clave|contrase/i.test(low)) {
                return await reply(
                    `🔐 *Iniciar sesión en SALUS Cita Online*\n\n` +
                    `Ingresá tu *usuario de Cita Online* _(tu email en minúscula o DNI con el que ingresás a la web)_:`,
                    { ...state, step: 'login_user', pendingAfterLogin: 'menu' }
                );
            }

            if (low === '3' || /agente|humano|deriv/i.test(low)) {
                return await reply(
                    `👤 *Simulación de Derivación Inteligente (Warm Handoff):*\n\n` +
                    `En producción, si un paciente pide una práctica fuera de Cita Online o solicita un humano, el chat pasa a *En Espera* con esta ficha ya armada para la agente:\n` +
                    `• *Paciente:* ${state.patient?.fullName || 'Sin identificar aún'}\n` +
                    `• *DNI:* ${state.patient?.dni || '—'}\n` +
                    `• *Cobertura:* ${state.insurance?.name || '—'}\n` +
                    `• *Contexto:* Sin preguntas repetitivas.\n\n` +
                    `_(En este modo prueba tu chat NO se deriva a ninguna agente real.)_\n` +
                    `Escribí *Menú* para seguir probando.`,
                    { ...state, step: 'menu' }
                );
            }

            return await reply(buildMainMenuText(state.patient?.nombre, hasValidWsAuth(state)), { ...state, step: 'menu' });
        }

        // ─── PASO: PEDIR DNI ───
        if (state.step === 'pedir_dni') {
            const dni = rawText.replace(/\D/g, '');
            if (dni.length < 6 || dni.length > 9) {
                return await reply(`Por favor ingresá un *DNI válido* (solo números, entre 7 y 8 dígitos).`, state);
            }
            const found = await lookupPatientByDni(supabase, dni);
            if (!found) {
                if (state.mode === 'my_visits') {
                    return await reply(
                        `No encontré una ficha previa en SALUS para el DNI *${dni}*.\nEscribí *1* para sacar un turno nuevo o *Menú* para volver.`,
                        { ...state, step: 'menu', patient: { dni, nombre: 'Paciente', apellido: 'Prueba', fullName: 'Paciente Prueba', patientId: null, email: '' } }
                    );
                }
                return await reply(
                    `No encontré el DNI *${dni}* en el padrón local.\nEscribí tu *Nombre y Apellido* para continuar (ej: *Juan Pérez*):`,
                    { ...state, step: 'pedir_nombre', pendingDni: dni }
                );
            }

            const nextState = { ...state, patient: found };
            if (state.mode === 'my_visits') {
                const tokenToUse = hasValidWsAuth(state) ? state.wsAuth.token : '';
                const visits = await fetchPatientVisits(supabase, tokenToUse, found.dni, found.patientId, state.createdVisits);
                if (visits.length === 0) {
                    return await reply(
                        `👤 *${found.fullName}* (DNI ${found.dni})\nNo tenés turnos futuros vigentes registrados en SALUS.\n\nRespondé *1* para sacar un turno nuevo o *Menú*.`,
                        { ...nextState, step: 'menu' }
                    );
                }
                const listTxt = visits.slice(0, 8).map((v, i) =>
                    `${i + 1}️⃣ *${v.fecha} ${v.hora}* — ${v.medico}${v.especialidad ? ` (${v.especialidad})` : ''} _(ID #${v.visitId})_`
                ).join('\n');
                return await reply(
                    `📋 *Turnos vigentes para ${found.fullName}:*\n\n${listTxt}\n\n` +
                    `Respondé con el *número* del turno para *Reprogramar o Cancelar* (o *Menú*).`,
                    { ...nextState, step: 'seleccionar_mi_turno', myVisits: visits.slice(0, 8) }
                );
            }

            const osList = POPULAR_INSURANCES.map((o, i) => `${i + 1}️⃣ *${o.name}*`).join('\n');
            return await reply(
                `✅ ¡Te encontré en SALUS, *${found.fullName}*!\n\n` +
                `Elegí tu *Obra Social* (o escribí el nombre para buscar entre las 38 habilitadas):\n${osList}`,
                { ...nextState, step: 'elegir_os' }
            );
        }

        // ─── PASO: PEDIR NOMBRE (si DNI no estaba en padrón) ───
        if (state.step === 'pedir_nombre') {
            const parts = rawText.trim().split(/\s+/);
            const nombre = parts[0] || 'Paciente';
            const apellido = parts.slice(1).join(' ') || nombre;
            const patient = {
                dni: state.pendingDni,
                nombre,
                apellido,
                fullName: `${apellido.toUpperCase()}, ${nombre.toUpperCase()}`,
                patientId: null,
                email: '',
            };
            const osList = POPULAR_INSURANCES.map((o, i) => `${i + 1}️⃣ *${o.name}*`).join('\n');
            return await reply(
                `¡Perfecto, *${nombre}*! Ahora elegí tu *Obra Social* (o escribí el nombre):\n${osList}`,
                { ...state, patient, step: 'elegir_os' }
            );
        }

        // ─── PASO: ELEGIR OBRA SOCIAL ───
        if (state.step === 'elegir_os') {
            const ctx = await getWsSalusContext();
            let chosen: { id: number | null; name: string } | null = null;
            const num = parseInt(rawText, 10);
            if (!isNaN(num) && num >= 1 && num <= POPULAR_INSURANCES.length) {
                chosen = POPULAR_INSURANCES[num - 1];
            } else if (/particular|privad|sin\s*obra/i.test(low)) {
                chosen = { id: null, name: 'PARTICULAR / SIN OBRA SOCIAL' };
            } else {
                const q = normStr(rawText);
                const hit = (ctx.insurances || []).find((ins: any) => normStr(ins.name).includes(q));
                if (hit) chosen = { id: hit.id, name: hit.name };
            }

            if (!chosen) {
                return await reply(
                    `No encontré la obra social *"${rawText}"*. Elegí un número del *1 al 5* o escribí parte del nombre (ej: *Provincia*, *OSDE*, *DAMSU*, *Swiss*, *Particular*).`,
                    state
                );
            }

            return await reply(
                `💳 Cobertura: *${chosen.name}*\n\n` +
                `¿Qué *especialidad o médico* estás buscando?\n` +
                `_(Escribí por ejemplo: *Ginecología*, *Cardiología*, *Clínica*, *Pediatría*, *Traumatología*, *Ecografía* o el apellido del médico)_`,
                { ...state, insurance: chosen, step: 'buscar_especialidad_o_medico' }
            );
        }

        // ─── PASO: BUSCAR ESPECIALIDAD O MÉDICO EN WSSALUS (274 AGENDAS REALES) ───
        if (state.step === 'buscar_especialidad_o_medico') {
            const ctx = await getWsSalusContext();
            const q = normStr(rawText);
            if (q.length < 3) {
                return await reply(`Escribí al menos 3 letras de la especialidad o apellido del médico (ej: *Cardio*, *Gine*, *Clínica*).`, state);
            }

            const matchedVgs = (ctx.virtualGroups || []).filter((vg: any) => {
                const nameMatch = normStr(vg.name).includes(q);
                const specMatch = (vg.specialties || []).some((sp: any) => normStr(sp.name).includes(q));
                const vtMatch = (vg.visittypes || []).some((vt: any) => normStr(vt.name).includes(q));
                return (nameMatch || specMatch || vtMatch) && Array.isArray(vg.visittypes) && vg.visittypes.length > 0;
            });

            if (matchedVgs.length === 0) {
                return await reply(
                    `No encontré agendas habilitadas en Cita Online para *"${rawText}"*.\n\n` +
                    `_(En producción, acá el bot derivaría automáticamente a una agente con tu DNI ya cargado.)_\n` +
                    `Probá escribiendo otra especialidad (ej: *Ginecología*, *Clínica*, *Cardiología*, *Pediatría*, *Ecografía*) o *Menú*.`,
                    state
                );
            }

            const top = matchedVgs.slice(0, 10).map((vg: any) => ({
                id: vg.id,
                name: vg.name,
                centerId: vg.centers?.[0]?.id ?? 1,
                centerName: vg.centers?.[0]?.name || 'Sanatorio Argentino',
                centerDirection: vg.centers?.[0]?.direction || '',
                specialityId: vg.specialties?.[0]?.id ?? 0,
                specialityName: vg.specialties?.[0]?.name || rawText.toUpperCase(),
                visittypes: (vg.visittypes || []).slice(0, 8).map((vt: any) => ({
                    visittypeid: vt.visittypeid,
                    name: vt.name,
                    articleid: vt.articleid ?? null,
                })),
            }));

            const listTxt = top.map((vg: any, i: number) =>
                `${i + 1}️⃣ *${vg.name}*\n   _${vg.specialityName} · ${vg.centerName}_`
            ).join('\n');

            return await reply(
                `👨‍⚕️ Encontré *${matchedVgs.length}* agendas en Cita Online para *"${rawText}"* (mostrando ${top.length}):\n\n${listTxt}\n\n` +
                `Respondé con el *número* del profesional (o escribí otra búsqueda).`,
                { ...state, candidateVgs: top, step: 'elegir_medico' }
            );
        }

        // ─── PASO: ELEGIR MÉDICO ───
        if (state.step === 'elegir_medico') {
            const num = parseInt(rawText, 10);
            const list = state.candidateVgs || [];
            if (isNaN(num) || num < 1 || num > list.length) {
                // Permitir escribir una nueva búsqueda directamente
                state.step = 'buscar_especialidad_o_medico';
                return await handleCitaOnlineSandboxPilot({ supabase, phone, text: rawText, lineId, sendReply });
            }
            const chosenVg = list[num - 1];
            const vts = chosenVg.visittypes || [];

            if (vts.length === 1) {
                const ctx = await getWsSalusContext();
                const slots = await fetchAvailableSlots(ctx, {
                    virtualGroupId: chosenVg.id,
                    visitTypeId: vts[0].visittypeid,
                    insuranceId: state.insurance?.id ?? null,
                    startDateOffsetDays: 0,
                    numberDaysSearch: 14,
                });
                if (slots.length === 0) {
                    return await reply(
                        `😕 *${chosenVg.name}* no tiene horarios libres en Cita Online en los próximos 14 días para *${state.insurance?.name}*.\n\n` +
                        `Escribí el número de *otro médico* de la lista anterior o *Menú* para buscar otra especialidad.`,
                        state
                    );
                }
                const topSlots = slots.slice(0, 8);
                const slotTxt = topSlots.map((s, i) =>
                    `${i + 1}️⃣ *${s.labelEs} · ${s.hour} hs* _(${s.centerName})_`
                ).join('\n');
                return await reply(
                    `🕒 *Próximos horarios reales libres* para *${chosenVg.name}* (${vts[0].name}):\n\n${slotTxt}\n\n` +
                    `Respondé con el *número* del horario elegido (o escribí *M* para buscar más adelante).`,
                    { ...state, chosenVg, chosenVt: vts[0], candidateSlots: topSlots, slotOffsetDays: 0, step: 'elegir_horario' }
                );
            }

            const vtTxt = vts.map((vt: any, i: number) => `${i + 1}️⃣ *${vt.name}*`).join('\n');
            return await reply(
                `📋 *${chosenVg.name}* atiende estos tipos de turno. Elegí el número:\n\n${vtTxt}`,
                { ...state, chosenVg, step: 'elegir_tipo_visita' }
            );
        }

        // ─── PASO: ELEGIR TIPO DE VISITA ───
        if (state.step === 'elegir_tipo_visita') {
            const num = parseInt(rawText, 10);
            const vts = state.chosenVg?.visittypes || [];
            if (isNaN(num) || num < 1 || num > vts.length) {
                return await reply(`Respondé con un número del *1 al ${vts.length}* para elegir el tipo de turno.`, state);
            }
            const chosenVt = vts[num - 1];
            const ctx = await getWsSalusContext();
            const slots = await fetchAvailableSlots(ctx, {
                virtualGroupId: state.chosenVg.id,
                visitTypeId: chosenVt.visittypeid,
                insuranceId: state.insurance?.id ?? null,
                startDateOffsetDays: 0,
                numberDaysSearch: 14,
            });
            if (slots.length === 0) {
                return await reply(
                    `😕 No hay horarios libres en los próximos 14 días para *${state.chosenVg.name}* (${chosenVt.name}).\n` +
                    `Escribí *M* para buscar en 15–30 días o *Menú* para cambiar de profesional.`,
                    { ...state, chosenVt, candidateSlots: [], slotOffsetDays: 0, step: 'elegir_horario' }
                );
            }
            const topSlots = slots.slice(0, 8);
            const slotTxt = topSlots.map((s, i) =>
                `${i + 1}️⃣ *${s.labelEs} · ${s.hour} hs* _(${s.centerName})_`
            ).join('\n');
            return await reply(
                `🕒 *Próximos horarios reales libres* para *${state.chosenVg.name}* (${chosenVt.name}):\n\n${slotTxt}\n\n` +
                `Respondé con el *número* del horario (o *M* para ver más fechas).`,
                { ...state, chosenVt, candidateSlots: topSlots, slotOffsetDays: 0, step: 'elegir_horario' }
            );
        }

        // ─── PASO: ELEGIR HORARIO ───
        if (state.step === 'elegir_horario') {
            if (/^(m|mas|más)$/i.test(low)) {
                const nextOffset = (state.slotOffsetDays || 0) + 14;
                const ctx = await getWsSalusContext();
                const slots = await fetchAvailableSlots(ctx, {
                    virtualGroupId: state.chosenVg.id,
                    visitTypeId: state.chosenVt.visittypeid,
                    insuranceId: state.insurance?.id ?? null,
                    startDateOffsetDays: nextOffset,
                    numberDaysSearch: 14,
                });
                if (slots.length === 0) {
                    return await reply(`No encontré horarios en las siguientes 2 semanas. Escribí *Menú* para probar otro profesional.`, state);
                }
                const topSlots = slots.slice(0, 8);
                const slotTxt = topSlots.map((s, i) =>
                    `${i + 1}️⃣ *${s.labelEs} · ${s.hour} hs* _(${s.centerName})_`
                ).join('\n');
                return await reply(
                    `🕒 *Más horarios disponibles* para *${state.chosenVg.name}*:\n\n${slotTxt}\n\nElegí el *número* del horario:`,
                    { ...state, candidateSlots: topSlots, slotOffsetDays: nextOffset, step: 'elegir_horario' }
                );
            }

            const num = parseInt(rawText, 10);
            const slots = state.candidateSlots || [];
            if (isNaN(num) || num < 1 || num > slots.length) {
                return await reply(`Respondé con un número del *1 al ${slots.length}* (o *M* para ver más fechas).`, state);
            }
            const chosenSlot = slots[num - 1];
            const isReprog = Boolean(state.reprogramOldVisit);
            return await reply(
                `${isReprog ? '🔄 *Confirmar Reprogramación de Turno*' : '✅ *Confirmar Reserva en SALUS*'}\n\n` +
                `👤 *Paciente:* ${state.patient.fullName} (DNI ${state.patient.dni})\n` +
                `👨‍⚕️ *Profesional:* ${state.chosenVg.name}\n` +
                `🩺 *Turno:* ${state.chosenVt.name}\n` +
                `📅 *Fecha y Hora:* ${chosenSlot.labelEs} (${chosenSlot.ddmmyyyy}) a las *${chosenSlot.hour} hs*\n` +
                `📍 *Sede:* ${chosenSlot.centerName}\n` +
                `💳 *Cobertura:* ${state.insurance?.name || 'Particular'}\n` +
                (isReprog ? `\n_(Al confirmar, primero reservamos este nuevo horario y luego anulamos automáticamente tu turno anterior #${state.reprogramOldVisit.visitId}.)_\n` : '') +
                `\nRespondé:\n1️⃣ *Sí, confirmar en SALUS*\n2️⃣ *Cancelar y volver al Menú*`,
                { ...state, chosenSlot, step: 'confirmar_reserva' }
            );
        }

        // ─── PASO: CONFIRMAR RESERVA (EJECUCIÓN REAL EN WSSALUS) ───
        if (state.step === 'confirmar_reserva') {
            if (low === '2' || /no|cancel/i.test(low)) {
                return await reply(`Reserva cancelada antes de enviar a SALUS.\n\n` + buildMainMenuText(state.patient?.nombre, hasValidWsAuth(state)), {
                    ...state,
                    step: 'menu',
                    reprogramOldVisit: null,
                });
            }
            if (low !== '1' && !/si|sí|confirm/i.test(low)) {
                return await reply(`Respondé *1* para confirmar el turno en SALUS o *2* para cancelar.`, state);
            }

            // Si todavía no hay sesión autenticada en Cita Online (AccessWithoutValidate = false en WSSalus), pedir login y reanudar automáticamente
            if (!hasValidWsAuth(state)) {
                return await reply(
                    `🔐 *Un último paso para confirmar en SALUS:*\n` +
                    `El portal de Cita Online exige sesión de paciente para grabar el turno.\n\n` +
                    `Ingresá tu *usuario de Cita Online* _(email en minúscula o DNI)_ y apenas te validemos confirmamos automáticamente este turno de *${state.chosenVg.name}* (${state.chosenSlot.labelEs} ${state.chosenSlot.hour} hs):`,
                    { ...state, step: 'login_user', pendingAfterLogin: 'confirm_reservation' }
                );
            }

            const ctx = await getWsSalusContext();
            const res = await createReservationInWsSalus(ctx, {
                wsAuth: state.wsAuth,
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
                reason: state.reprogramOldVisit
                    ? `Reprogramado desde WhatsApp (ex #${state.reprogramOldVisit.visitId})`
                    : 'Turno autogestionado por WhatsApp (Piloto)',
            });

            if (res.status === 401) {
                return await reply(
                    `🔐 Tu sesión temporal de Cita Online venció. Ingresá nuevamente tu *usuario de Cita Online* _(email en minúscula o DNI)_ para re-autenticar y confirmar este turno:`,
                    { ...state, wsAuth: null, step: 'login_user', pendingAfterLogin: 'confirm_reservation' }
                );
            }

            const visitId = res.data?.VisitId ?? res.data?.response?.VisitId ?? null;
            if (!res.ok || !visitId || res.data?.ErrorLimitPlannedVisits || res.data?.ErrorLimitSpecialityVisits) {
                const errDetail = res.data?.ErrorLimitPlannedVisits
                    ? 'Límite de turnos planificados alcanzado para este paciente.'
                    : res.data?.ErrorLimitSpecialityVisits
                        ? 'Ya tenés un turno activo para esta especialidad.'
                        : `Respuesta WSSalus (${res.status}): ${JSON.stringify(res.data).slice(0, 180)}`;
                return await reply(
                    `⚠️ *SALUS no permitió crear el turno:*\n${errDetail}\n\nEscribí *Menú* para intentar con otro horario o especialidad.`,
                    { ...state, step: 'menu', reprogramOldVisit: null }
                );
            }

            // Si era una reprogramación, ahora eliminamos el turno anterior de forma segura
            let cancelNote = '';
            let nextCreated = [
                ...(state.createdVisits || []),
                {
                    visitId: Number(visitId),
                    patientId: state.wsAuth.patientId ?? state.patient.patientId,
                    fecha: state.chosenSlot.ddmmyyyy,
                    hora: state.chosenSlot.hour,
                    medico: state.chosenVg.name,
                    especialidad: state.chosenVg.specialityName,
                    sede: state.chosenSlot.centerName,
                    tipoVisita: state.chosenVt.name,
                },
            ];

            if (state.reprogramOldVisit?.visitId) {
                const delRes = await deleteVisitInWsSalus(
                    state.wsAuth.token,
                    Number(state.reprogramOldVisit.visitId),
                    state.wsAuth.patientId ?? state.reprogramOldVisit.patientId ?? state.patient.patientId ?? null
                );
                if (delRes.ok) {
                    cancelNote = `\n🗑️ Turno anterior *#${state.reprogramOldVisit.visitId}* anulado automáticamente en SALUS.`;
                    nextCreated = nextCreated.filter((v: any) => String(v.visitId) !== String(state.reprogramOldVisit.visitId));
                } else {
                    cancelNote = `\n⚠️ El turno nuevo se creó OK, pero el anterior *#${state.reprogramOldVisit.visitId}* devolvió HTTP ${delRes.status} al anular.`;
                }
            }

            return await reply(
                `🎉 *¡TURNO CREADO EN SALUS EN TIEMPO REAL!* (${Date.now() - tStart} ms)\n\n` +
                `🆔 *N° Visita SALUS:* #${visitId}\n` +
                `👨‍⚕️ *Profesional:* ${state.chosenVg.name}\n` +
                `📅 *Fecha:* ${state.chosenSlot.labelEs} (${state.chosenSlot.ddmmyyyy}) — *${state.chosenSlot.hour} hs*\n` +
                `📍 *Sede:* ${state.chosenSlot.centerName}${cancelNote}\n\n` +
                `💡 _Podés escribir *2* ahora mismo para ver este turno y probar *Reprogramarlo* o *Cancelarlo* en SALUS._`,
                { ...state, step: 'menu', createdVisits: nextCreated, reprogramOldVisit: null }
            );
        }

        // ─── PASO: SELECCIONAR MI TURNO (VER / REPROGRAMAR / CANCELAR) ───
        if (state.step === 'seleccionar_mi_turno') {
            const num = parseInt(rawText, 10);
            const visits = state.myVisits || [];
            if (isNaN(num) || num < 1 || num > visits.length) {
                return await reply(`Respondé con un número del *1 al ${visits.length}* (o *Menú*).`, state);
            }
            const chosenVisit = visits[num - 1];
            return await reply(
                `📅 *Turno seleccionado (ID #${chosenVisit.visitId}):*\n` +
                `• *Fecha:* ${chosenVisit.fecha} ${chosenVisit.hora}\n` +
                `• *Profesional:* ${chosenVisit.medico}\n` +
                (chosenVisit.sede ? `• *Sede:* ${chosenVisit.sede}\n` : '') +
                `\n¿Qué querés hacer?\n` +
                `1️⃣ *Reprogramar este turno* 🔄\n` +
                `2️⃣ *Cancelar / Eliminar en SALUS* ❌\n` +
                `3️⃣ *Volver al Menú* 🔙`,
                { ...state, selectedVisit: chosenVisit, step: 'accion_mi_turno' }
            );
        }

        // ─── PASO: ACCIÓN SOBRE MI TURNO ───
        if (state.step === 'accion_mi_turno') {
            const v = state.selectedVisit;
            if (low === '3') {
                return await reply(buildMainMenuText(state.patient?.nombre, hasValidWsAuth(state)), { ...state, step: 'menu' });
            }
            if (low === '2' || /cancel|elimin/i.test(low)) {
                return await reply(
                    `⚠️ ¿Confirmás *ELIMINAR* el turno *#${v.visitId}* (${v.fecha} ${v.hora} — ${v.medico}) en SALUS?\n\n` +
                    `1️⃣ *Sí, cancelar turno en SALUS*\n2️⃣ *No, mantenerlo*`,
                    { ...state, step: 'confirmar_cancelacion' }
                );
            }
            if (low === '1' || /reprog|cambi|modif/i.test(low)) {
                const osList = POPULAR_INSURANCES.map((o, i) => `${i + 1}️⃣ *${o.name}*`).join('\n');
                return await reply(
                    `🔄 *Reprogramando turno #${v.visitId}* (${v.medico})\n\n` +
                    `Elegí tu *Obra Social* para buscar el nuevo horario:\n${osList}`,
                    { ...state, reprogramOldVisit: v, step: 'elegir_os', mode: 'reprogram' }
                );
            }
            return await reply(`Respondé *1* (Reprogramar), *2* (Cancelar) o *3* (Menú).`, state);
        }

        // ─── PASO: CONFIRMAR CANCELACIÓN REAL EN WSSALUS ───
        if (state.step === 'confirmar_cancelacion') {
            if (low === '2' || /no|manten/i.test(low)) {
                return await reply(`Perfecto, tu turno sigue vigente.\n\n` + buildMainMenuText(state.patient?.nombre, hasValidWsAuth(state)), { ...state, step: 'menu' });
            }
            if (low !== '1' && !/si|sí|confirm/i.test(low)) {
                return await reply(`Respondé *1* para confirmar la cancelación en SALUS o *2* para mantener el turno.`, state);
            }
            const v = state.selectedVisit;
            if (!hasValidWsAuth(state)) {
                return await reply(
                    `🔐 Para cancelar el turno *#${v.visitId}* en SALUS, ingresá tu *usuario de Cita Online* _(email en minúscula o DNI)_:`,
                    { ...state, step: 'login_user', pendingAfterLogin: 'confirm_cancel' }
                );
            }
            const delRes = await deleteVisitInWsSalus(state.wsAuth.token, Number(v.visitId), state.wsAuth.patientId ?? v.patientId ?? state.patient?.patientId ?? null);
            if (delRes.status === 401) {
                return await reply(
                    `🔐 Tu sesión temporal venció. Ingresá tu *usuario de Cita Online* para cancelar el turno #${v.visitId}:`,
                    { ...state, wsAuth: null, step: 'login_user', pendingAfterLogin: 'confirm_cancel' }
                );
            }
            if (!delRes.ok) {
                return await reply(
                    `⚠️ WSSalus devolvió *HTTP ${delRes.status}* al intentar cancelar el turno #${v.visitId}: ${JSON.stringify(delRes.data).slice(0, 180)}\n\nEscribí *Menú* para volver.`,
                    { ...state, step: 'menu' }
                );
            }
            const nextCreated = (state.createdVisits || []).filter((x: any) => String(x.visitId) !== String(v.visitId));
            return await reply(
                `✅ *¡Turno #${v.visitId} cancelado y liberado en SALUS!* (${Date.now() - tStart} ms)\n\n` +
                `Escribí *Menú* para hacer otra prueba.`,
                { ...state, step: 'menu', createdVisits: nextCreated, selectedVisit: null }
            );
        }

        return await reply(buildMainMenuText(state.patient?.nombre, hasValidWsAuth(state)), { ...state, step: 'menu' });
    } catch (err: any) {
        console.error('[cita-sandbox] Error:', err);
        return await reply(
            `⚠️ Ocurrió un error técnico en el entorno de prueba: _${err?.message || err}_\nEscribí *Reset* para reiniciar.`,
            { ...state, step: 'menu' }
        );
    }
}
