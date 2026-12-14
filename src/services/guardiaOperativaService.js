import { supabase } from '../lib/supabase';

const SYNC_SERVER_BASE = import.meta.env.VITE_SYNC_SERVER_URL || 'http://localhost:3456';
const ADMQUI_CLIENT_TOKEN = import.meta.env.VITE_ADMQUI_CLIENT_TOKEN || 'admqui-web-v1';

export function getArgTodayISO(daysOffset = 0) {
    const d = new Date(Date.now() - 3 * 3600000 + daysOffset * 86400000);
    return d.toISOString().slice(0, 10);
}

export function cleanDniKey(raw) {
    return String(raw || '').replace(/[^\d]/g, '').trim();
}

export function normalizePacienteKey(raw) {
    return String(raw || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toUpperCase()
        .replace(/[^A-Z0-9,\s]/g, ' ')
        .replace(/\s+/g, ' ')
        .replace(/\s*,\s*/g, ', ')
        .trim();
}

// Clasificación oficial de habitaciones (Planta Baja y Planta Alta)
export const HABITACIONES_SUITE = new Set(['209', '210', '216']);
export const HABITACIONES_INDIVIDUAL = new Set([
    '120', '122', '124',
    '207', '208', '215', '217', '218', '219', '220',
]);

/**
 * Devuelve 'SUITE' | 'INDIVIDUAL' | 'ESTANDAR' según número de habitación y sector.
 */
export function getHabitacionCategoria(nombreHabitacion, nombrePlanta = '') {
    const plantaUpper = String(nombrePlanta || '').toUpperCase();
    if (
        plantaUpper.includes('UCI') ||
        plantaUpper.includes('PEDIATR') ||
        plantaUpper.includes('NEO') ||
        plantaUpper.includes('SHOCK')
    ) {
        return 'ESTANDAR';
    }
    const hab = String(nombreHabitacion || '').trim();
    if (HABITACIONES_SUITE.has(hab)) return 'SUITE';
    if (HABITACIONES_INDIVIDUAL.has(hab)) return 'INDIVIDUAL';
    return 'ESTANDAR';
}

export function formatCamaCodigo(nombreCama) {
    const clean = String(nombreCama || '').replace(/,/g, '').trim();
    return clean;
}

/**
 * Dispara exclusivamente el script de Node.js `sync_guardia_operativa.mjs` contra SALUS (:2450):
 *  1) Vía directa localhost:3456 si estamos en HTTP local.
 *  2) Vía cola universal `salus_sync_requests` (`guardia_operativa:*`) para PCs remotas o Vercel HTTPS.
 */
export async function triggerGuardiaSalusSync({ mode = 'all', fechaDesde, fechaHasta, includeCatalog = false, requestedBy = 'Guardia Operativa' } = {}) {
    const canTryDirect = typeof window !== 'undefined' && window.location.protocol !== 'https:';
    if (canTryDirect) {
        try {
            const res = await fetch(`${SYNC_SERVER_BASE}/api/salus/guardia-operativa/sync`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'x-admqui-client': ADMQUI_CLIENT_TOKEN,
                },
                body: JSON.stringify({ mode, fechaDesde, fechaHasta, includeCatalog }),
                signal: AbortSignal.timeout(90000),
            });
            if (res.ok) {
                return res.json();
            }
        } catch (_) {
            // Si localhost:3456 no está en esta PC, cae automáticamente a la cola Supabase
        }
    }

    const queueMode = [
        'guardia_operativa',
        mode || 'all',
        fechaDesde || '',
        fechaHasta || '',
    ].join(':').replace(/:+$/, '');

    const { data: reqRow, error: insErr } = await supabase
        .from('salus_sync_requests')
        .insert({
            mode: queueMode,
            status: 'pending',
            requested_by: requestedBy,
        })
        .select('id')
        .single();

    if (insErr) {
        throw new Error(`No se pudo encolar la actualización de Guardia Operativa: ${insErr.message}`);
    }

    const deadline = Date.now() + 120000;
    while (Date.now() < deadline) {
        await new Promise(r => setTimeout(r, 1400));
        const { data: stRow, error: stErr } = await supabase
            .from('salus_sync_requests')
            .select('status, error, results, elapsed')
            .eq('id', reqRow.id)
            .single();
        if (stErr || !stRow) continue;
        if (stRow.status === 'completed') {
            const r = stRow.results || {};
            const intRes = r.internado || r;
            const dxiRes = r.dxi || r;
            return {
                success: true,
                elapsed: stRow.elapsed,
                ...r,
                ocupadas: intRes?.ocupadas ?? r?.ocupadas,
                total_camas: intRes?.total_camas ?? r?.total_camas,
                total: dxiRes?.total ?? r?.total,
            };
        }
        if (stRow.status === 'error') {
            throw new Error(stRow.error || 'Falló el script sync_guardia_operativa.mjs en el servidor.');
        }
    }

    throw new Error('Tiempo de espera agotado aguardando al servidor SALUS.');
}

/**
 * Garantías desde el módulo oficial (altas_administrativas) indexadas por:
 * numero_admision, DNI limpio y nombre normalizado del paciente.
 */
export async function fetchGarantiasIndex() {
    let all = [];
    let from = 0;
    const step = 1000;
    while (true) {
        const { data, error } = await supabase
            .from('altas_administrativas')
            .select('id, numero_admision, id_paciente, paciente, cliente, especialidad, fecha_ingreso, garantia_estado, garantia_ubicacion, en_carrito_rendicion, rendicion_garantia_id')
            .not('garantia_estado', 'is', null)
            .order('fecha_ingreso', { ascending: false })
            .range(from, from + step - 1);
        if (error) throw error;
        const batch = data || [];
        all = all.concat(batch);
        if (batch.length < step) break;
        from += step;
    }

    const byAdmision = new Map();
    const byDni = new Map();
    const byPaciente = new Map();
    for (const g of all) {
        if (g.numero_admision) {
            const key = String(g.numero_admision).trim().toUpperCase();
            if (!byAdmision.has(key)) byAdmision.set(key, g);
        }
        const dni = cleanDniKey(g.id_paciente);
        if (dni) {
            if (!byDni.has(dni)) byDni.set(dni, []);
            byDni.get(dni).push(g);
        }
        const pacKey = normalizePacienteKey(g.paciente);
        if (pacKey) {
            if (!byPaciente.has(pacKey)) byPaciente.set(pacKey, []);
            byPaciente.get(pacKey).push(g);
        }
    }
    return { byAdmision, byDni, byPaciente };
}

/**
 * Busca garantías del módulo oficial por N° Admisión, DNI o Nombre de Paciente normalizado.
 */
export function lookupGarantias(garantiasIndex, { numeroAdmision, dni, paciente } = {}) {
    if (!garantiasIndex) return [];
    const seen = new Set();
    const out = [];
    const pushUnique = (g) => {
        if (!g || !g.id || seen.has(g.id)) return;
        seen.add(g.id);
        out.push(g);
    };

    if (numeroAdmision) {
        const admKey = String(numeroAdmision).trim().toUpperCase();
        pushUnique(garantiasIndex.byAdmision?.get(admKey));
    }
    const dniKey = cleanDniKey(dni);
    if (dniKey && garantiasIndex.byDni?.has(dniKey)) {
        for (const g of garantiasIndex.byDni.get(dniKey)) pushUnique(g);
    }
    const pacKey = normalizePacienteKey(paciente);
    if (pacKey && garantiasIndex.byPaciente?.has(pacKey)) {
        for (const g of garantiasIndex.byPaciente.get(pacKey)) pushUnique(g);
    }
    return out;
}

// ═══════════════════════════════════════════════════════════════════════
// GUARDIA DxI (SEDE 2) + WHITELIST DINÁMICA DE USUARIOS CREACIÓN
// ═══════════════════════════════════════════════════════════════════════

export async function fetchGuardiaDxiWhitelist() {
    const { data, error } = await supabase
        .from('guardia_dxi_usuarios_whitelist')
        .select('*')
        .order('nombre_salus', { ascending: true });
    if (error) throw error;
    return data || [];
}

export async function searchSalusPersonalCatalog(queryStr) {
    const q = String(queryStr || '').trim();
    if (q.length < 2) return [];
    const { data, error } = await supabase
        .from('guardia_salus_usuarios_catalogo')
        .select('salus_personal_id, nombre')
        .ilike('nombre', `%${q}%`)
        .order('nombre', { ascending: true })
        .limit(30);
    if (error) throw error;
    return data || [];
}

export async function addUserToDxiWhitelist({ nombreSalus, salusPersonalId = null, agregadoPor = 'Operador' }) {
    const { data, error } = await supabase
        .from('guardia_dxi_usuarios_whitelist')
        .upsert(
            {
                nombre_salus: String(nombreSalus).trim().toUpperCase(),
                alias_corto: String(nombreSalus).trim(),
                salus_personal_id: salusPersonalId,
                activo: true,
                agregado_por: agregadoPor,
            },
            { onConflict: 'nombre_salus' }
        )
        .select()
        .single();
    if (error) throw error;
    return data;
}

export async function toggleUserInDxiWhitelist(id, activo) {
    const { error } = await supabase
        .from('guardia_dxi_usuarios_whitelist')
        .update({ activo })
        .eq('id', id);
    if (error) throw error;
}

export async function removeUserFromDxiWhitelist(id) {
    const { error } = await supabase
        .from('guardia_dxi_usuarios_whitelist')
        .delete()
        .eq('id', id);
    if (error) throw error;
}

export async function fetchGuardiaDxiEstudios({ fechaDesde, fechaHasta }) {
    // Paginar si supera 1000 filas (límite PostgREST)
    let all = [];
    let from = 0;
    const step = 1000;
    while (true) {
        const { data, error } = await supabase
            .from('guardia_dxi_estudios')
            .select('*')
            .gte('fecha', fechaDesde)
            .lte('fecha', fechaHasta)
            .order('fecha', { ascending: false })
            .order('hora', { ascending: false })
            .range(from, from + step - 1);
        if (error) throw error;
        const batch = data || [];
        all = all.concat(batch);
        if (batch.length < step) break;
        from += step;
    }

    const ids = all.map(r => r.salus_visita_id);
    const gestionMap = new Map();
    for (let i = 0; i < ids.length; i += 400) {
        const { data: gData } = await supabase
            .from('guardia_dxi_gestion')
            .select('*')
            .in('salus_visita_id', ids.slice(i, i + 400));
        for (const g of (gData || [])) {
            gestionMap.set(g.salus_visita_id, g);
        }
    }

    return all.map(r => {
        const g = gestionMap.get(r.salus_visita_id);
        return {
            ...r,
            estado_cobro: g?.estado_cobro || (r.es_osp_sin_coseguro ? 'Pendiente' : 'No Aplica'),
            monto_cobrado: g?.monto_cobrado ?? null,
            nota_gestion: g?.nota_gestion || '',
            gestionado_por: g?.gestionado_por || null,
        };
    });
}

export async function saveGuardiaDxiGestion({ salusVisitaId, estadoCobro, montoCobrado, notaGestion, gestionadoPor }) {
    const { error } = await supabase
        .from('guardia_dxi_gestion')
        .upsert(
            {
                salus_visita_id: salusVisitaId,
                estado_cobro: estadoCobro || 'Pendiente',
                monto_cobrado: montoCobrado === '' || montoCobrado === null || montoCobrado === undefined ? null : Number(montoCobrado),
                nota_gestion: notaGestion || null,
                gestionado_por: gestionadoPor || 'Operador',
                updated_at: new Date().toISOString(),
            },
            { onConflict: 'salus_visita_id' }
        );
    if (error) throw error;
}

// ═══════════════════════════════════════════════════════════════════════
// INTERNADO EN TIEMPO REAL (MAPA DE CAMAS + HISTORIAL + GESTIÓN EXCEL)
// ═══════════════════════════════════════════════════════════════════════

export async function fetchInternadoCamas() {
    const [{ data: camas, error: cErr }, { data: gestiones, error: gErr }] = await Promise.all([
        supabase
            .from('guardia_internado_camas')
            .select('*')
            .order('nombre_planta', { ascending: true })
            .order('orden', { ascending: true }),
        supabase
            .from('guardia_internado_gestion')
            .select('*'),
    ]);
    if (cErr) throw cErr;
    if (gErr) throw gErr;

    const gestionMap = new Map();
    for (const g of (gestiones || [])) {
        gestionMap.set(g.numero_admision, g);
    }

    return {
        camas: camas || [],
        gestionMap,
    };
}

export async function fetchCamaHistorial({ idCama, fechaDesde, fechaHasta }) {
    const startISO = `${fechaDesde}T00:00:00-03:00`;
    const endISO = `${fechaHasta}T23:59:59-03:00`;
    // Traer todos los registros de la cama que se superpongan con [fechaDesde, fechaHasta]
    const { data, error } = await supabase
        .from('guardia_internado_cama_historial')
        .select('*')
        .eq('id_cama', idCama)
        .lte('fecha_inicio', endISO)
        .or(`fecha_fin.is.null,fecha_fin.gte.${startISO}`)
        .order('fecha_inicio', { ascending: false });
    if (error) throw error;
    return data || [];
}

/**
 * Trae la ficha entera de una admisión puntual (actual o histórica / dada de alta)
 * desde SALUS en tiempo real (via sync-server / cola salus_sync_requests), con respaldo
 * en altas_administrativas si SALUS no respondiera.
 */
export async function fetchAdmisionFichaCompleta(historyRow, bedMeta = null) {
    const numAdm = String(historyRow?.numero_admision || '').trim();
    const dniClean = cleanDniKey(historyRow?.dni);

    let salusFicha = null;
    try {
        const res = await triggerGuardiaSalusSync({
            mode: 'admision_ficha',
            fechaDesde: numAdm || '',
            fechaHasta: dniClean || '',
            requestedBy: 'Historial Cama',
        });
        if (res?.ficha) salusFicha = res.ficha;
    } catch (err) {
        console.warn('[fetchAdmisionFichaCompleta] Fallback a Supabase por error SALUS:', err?.message);
    }

    // Respaldo complementario desde altas_administrativas si SALUS no devolvió datos
    let altaRow = null;
    if (!salusFicha && numAdm) {
        const { data } = await supabase
            .from('altas_administrativas')
            .select('*')
            .eq('numero_admision', numAdm)
            .maybeSingle();
        altaRow = data || null;
    }

    return {
        id_cama: historyRow?.id_cama ?? bedMeta?.id_cama ?? null,
        nombre_planta: historyRow?.nombre_planta || bedMeta?.nombre_planta || '',
        nombre_habitacion: historyRow?.nombre_habitacion || bedMeta?.nombre_habitacion || '',
        nombre_cama: historyRow?.nombre_cama || bedMeta?.nombre_cama || '',
        estado: historyRow?.fecha_fin ? 'ALTA / HISTÓRICO' : 'OCUPADA',
        id_hospitalizacion: salusFicha?.id_hospitalizacion ?? historyRow?.id_hospitalizacion ?? null,
        numero_admision: salusFicha?.numero_admision || numAdm || altaRow?.numero_admision || null,
        paciente: salusFicha?.paciente || historyRow?.paciente || altaRow?.paciente || 'Paciente sin identificar',
        dni: salusFicha?.dni || historyRow?.dni || altaRow?.id_paciente || null,
        nhc: salusFicha?.nhc || historyRow?.nhc || null,
        edad: salusFicha?.edad ?? null,
        telefono1: salusFicha?.telefono1 || null,
        telefono2: salusFicha?.telefono2 || null,
        obra_social: salusFicha?.obra_social || historyRow?.obra_social || altaRow?.cliente || 'Particular',
        coseguro: salusFicha?.coseguro || null,
        es_osp_sin_coseguro: Boolean(salusFicha?.es_osp_sin_coseguro),
        servicio: salusFicha?.servicio || historyRow?.servicio || altaRow?.especialidad || null,
        especialidad: salusFicha?.especialidad || altaRow?.especialidad || null,
        doctor: salusFicha?.doctor || altaRow?.medico || null,
        proceso: salusFicha?.proceso || altaRow?.prestacion || null,
        fecha_ingreso: salusFicha?.fecha_ingreso || historyRow?.fecha_inicio || altaRow?.fecha_ingreso || null,
        fecha_alta: salusFicha?.fecha_alta || historyRow?.fecha_fin || altaRow?.fecha_alta || null,
        cama_desde: historyRow?.fecha_inicio || null,
        cama_hasta: historyRow?.fecha_fin || null,
        es_historico: true,
        total_facturado: salusFicha?.total_facturado ?? 0,
        total_cobrado: salusFicha?.total_cobrado ?? 0,
        total_deuda: salusFicha?.total_deuda ?? 0,
        cantidad_facturas: salusFicha?.cantidad_facturas ?? 0,
        total_depositos_sin_imputar: salusFicha?.total_depositos_sin_imputar ?? 0,
        facturas_json: salusFicha?.facturas_json || [],
        cobros_json: salusFicha?.cobros_json || [],
    };
}

export async function saveInternadoGestion({ numeroAdmision, estadoCobroAlta, montoEstimadoAlta, notaGuardia, actualizadoPor }) {
    if (!numeroAdmision) return;
    const { error } = await supabase
        .from('guardia_internado_gestion')
        .upsert(
            {
                numero_admision: String(numeroAdmision).trim(),
                estado_cobro_alta: estadoCobroAlta || 'Pendiente',
                monto_estimado_alta: montoEstimadoAlta === '' || montoEstimadoAlta === null || montoEstimadoAlta === undefined ? null : Number(montoEstimadoAlta),
                nota_guardia: notaGuardia || null,
                actualizado_por: actualizadoPor || 'Operador',
                updated_at: new Date().toISOString(),
            },
            { onConflict: 'numero_admision' }
        );
    if (error) throw error;
}
