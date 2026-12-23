/**
 * hcSalusAuditoriaService.js
 * Cliente Supabase de ultra-bajo consumo para el Auditor de Historias Clínicas conectado a SALUS.
 *
 * Optimización clave:
 *  - `fetchAuditoriaHCList` trae SOLO columnas escalares (NO descarga `detalle_json`)
 *  - `fetchAuditoriaHCDetalle` descarga `detalle_json` bajo demanda solo cuando el auditor despliega una admisión
 */
import { supabase } from '../lib/supabase';

const SCALAR_COLS = [
    'id_admision',
    'numero_admision',
    'nhc',
    'dni',
    'paciente',
    'edad',
    'obra_social',
    'servicio',
    'especialidad',
    'habitacion',
    'medico_cabecera',
    'proceso',
    'fecha_ingreso',
    'fecha_alta',
    'motivo_alta',
    'dias_estadia',
    'es_internado_activo',
    'es_uci',
    'es_quirurgica',
    'es_video_endoscopia',
    'evoluciones_count',
    'gaps_count',
    'duplicados_count',
    'fojas_count',
    'foja_faltante',
    'foja_incompleta',
    'alta_medica_faltante',
    'epicrisis_faltante',
    'total_inconsistencias',
    'nivel_riesgo',
    'inconsistencias_resumen',
    'responsable_asignado',
    'estado_gestion',
    'observaciones_auditor',
    'gestionado_por',
    'gestionado_at',
    'synced_at',
].join(',');

export async function fetchAuditoriaHCScope(scope = 'activos') {
    let q = supabase
        .from('hc_salus_auditoria')
        .select(SCALAR_COLS);

    if (scope === 'activos') q = q.eq('es_internado_activo', true);
    else if (scope === 'altas60') q = q.eq('es_internado_activo', false);

    const { data, error } = await q
        .order('total_inconsistencias', { ascending: false })
        .order('fecha_ingreso', { ascending: false })
        .limit(2500);

    if (error) throw error;
    return data || [];
}

export async function fetchAuditoriaHCList({
    scope = 'activos', // 'activos' | 'altas60' | 'todos'
    riesgo = 'inconsistencias', // 'inconsistencias' | 'CRITICO' | 'MEDIO' | 'OK' | 'todos'
    inconsistenciaTipo = 'todas', // 'todas' | 'gaps' | 'duplicados' | 'foja_faltante' | 'foja_incompleta' | 'alta_medica' | 'endoscopia'
    obraSocial = 'todas',
    estadoGestion = 'todos',
    search = '',
    page = 1,
    pageSize = 30,
} = {}) {
    let q = supabase
        .from('hc_salus_auditoria')
        .select(SCALAR_COLS, { count: 'exact' });

    if (scope === 'activos') q = q.eq('es_internado_activo', true);
    else if (scope === 'altas60') q = q.eq('es_internado_activo', false);

    if (riesgo === 'inconsistencias') q = q.gt('total_inconsistencias', 0);
    else if (riesgo === 'CRITICO' || riesgo === 'MEDIO' || riesgo === 'OK') q = q.eq('nivel_riesgo', riesgo);

    if (inconsistenciaTipo === 'gaps') q = q.gt('gaps_count', 0);
    else if (inconsistenciaTipo === 'duplicados') q = q.gt('duplicados_count', 0);
    else if (inconsistenciaTipo === 'foja_faltante') q = q.eq('foja_faltante', true);
    else if (inconsistenciaTipo === 'foja_incompleta') q = q.eq('foja_incompleta', true);
    else if (inconsistenciaTipo === 'alta_medica') q = q.or('alta_medica_faltante.eq.true,epicrisis_faltante.eq.true');
    else if (inconsistenciaTipo === 'endoscopia') q = q.eq('es_video_endoscopia', true);

    if (obraSocial && obraSocial !== 'todas') q = q.eq('obra_social', obraSocial);
    if (estadoGestion && estadoGestion !== 'todos') q = q.eq('estado_gestion', estadoGestion);

    const s = String(search || '').trim();
    if (s) {
        q = q.or(`paciente.ilike.%${s}%,numero_admision.ilike.%${s}%,dni.ilike.%${s}%,medico_cabecera.ilike.%${s}%,obra_social.ilike.%${s}%`);
    }

    q = q
        .order('total_inconsistencias', { ascending: false })
        .order('fecha_ingreso', { ascending: false });

    const from = (page - 1) * pageSize;
    const to = from + pageSize - 1;
    q = q.range(from, to);

    const { data, error, count } = await q;
    if (error) throw error;
    return { rows: data || [], total: count || 0 };
}

export async function fetchAuditoriaHCDetalle(idAdmision) {
    const { data, error } = await supabase
        .from('hc_salus_auditoria')
        .select('id_admision, detalle_json')
        .eq('id_admision', idAdmision)
        .single();
    if (error) throw error;
    return data?.detalle_json || {};
}

export async function fetchAuditoriaHCMetadata() {
    // Trae solo columnas mínimas para poblar filtros (Obras Sociales) y Ranking de Médicos sin bajar detalle_json
    const { data, error } = await supabase
        .from('hc_salus_auditoria')
        .select('obra_social, medico_cabecera, gaps_count, duplicados_count, foja_faltante, foja_incompleta, alta_medica_faltante, total_inconsistencias, synced_at')
        .order('synced_at', { ascending: false })
        .limit(3000);
    if (error) throw error;

    const rows = data || [];
    const osSet = new Set();
    const medMap = new Map();
    let lastSyncedAt = null;

    for (const r of rows) {
        if (!lastSyncedAt && r.synced_at) lastSyncedAt = r.synced_at;
        if (r.obra_social) osSet.add(r.obra_social);

        const med = r.medico_cabecera || 'Sin médico asignado';
        if (!medMap.has(med)) {
            medMap.set(med, {
                medico: med,
                admisiones: 0,
                conInconsistencias: 0,
                gaps: 0,
                duplicados: 0,
                fojasFaltantes: 0,
                fojasIncompletas: 0,
                altasFaltantes: 0,
            });
        }
        const m = medMap.get(med);
        m.admisiones += 1;
        if (r.total_inconsistencias > 0) m.conInconsistencias += 1;
        m.gaps += Number(r.gaps_count || 0);
        m.duplicados += Number(r.duplicados_count || 0);
        if (r.foja_faltante) m.fojasFaltantes += 1;
        if (r.foja_incompleta) m.fojasIncompletas += 1;
        if (r.alta_medica_faltante) m.altasFaltantes += 1;
    }

    const rankingMedicos = Array.from(medMap.values())
        .filter((m) => m.conInconsistencias > 0)
        .sort((a, b) => (b.gaps + b.fojasFaltantes * 2 + b.duplicados + b.fojasIncompletas) - (a.gaps + a.fojasFaltantes * 2 + a.duplicados + a.fojasIncompletas))
        .slice(0, 25);

    return {
        obrasSociales: Array.from(osSet).sort((a, b) => a.localeCompare(b, 'es')),
        rankingMedicos,
        lastSyncedAt,
    };
}

export async function fetchAllForExcelExport(filters = {}) {
    // Exporta las filas filtradas (hasta 2500, solo escalares + resumen de inconsistencias, súper liviano)
    let q = supabase
        .from('hc_salus_auditoria')
        .select(SCALAR_COLS);

    if (filters.scope === 'activos') q = q.eq('es_internado_activo', true);
    else if (filters.scope === 'altas60') q = q.eq('es_internado_activo', false);

    if (filters.riesgo === 'inconsistencias') q = q.gt('total_inconsistencias', 0);
    else if (['CRITICO', 'MEDIO', 'OK'].includes(filters.riesgo)) q = q.eq('nivel_riesgo', filters.riesgo);

    if (filters.inconsistenciaTipo === 'gaps') q = q.gt('gaps_count', 0);
    else if (filters.inconsistenciaTipo === 'duplicados') q = q.gt('duplicados_count', 0);
    else if (filters.inconsistenciaTipo === 'foja_faltante') q = q.eq('foja_faltante', true);
    else if (filters.inconsistenciaTipo === 'foja_incompleta') q = q.eq('foja_incompleta', true);
    else if (filters.inconsistenciaTipo === 'alta_medica') q = q.or('alta_medica_faltante.eq.true,epicrisis_faltante.eq.true');
    else if (filters.inconsistenciaTipo === 'endoscopia') q = q.eq('es_video_endoscopia', true);

    if (filters.obraSocial && filters.obraSocial !== 'todas') q = q.eq('obra_social', filters.obraSocial);
    if (filters.estadoGestion && filters.estadoGestion !== 'todos') q = q.eq('estado_gestion', filters.estadoGestion);

    const s = String(filters.search || '').trim();
    if (s) {
        q = q.or(`paciente.ilike.%${s}%,numero_admision.ilike.%${s}%,dni.ilike.%${s}%,medico_cabecera.ilike.%${s}%,obra_social.ilike.%${s}%`);
    }

    const { data, error } = await q
        .order('total_inconsistencias', { ascending: false })
        .order('fecha_ingreso', { ascending: false })
        .limit(2500);

    if (error) throw error;
    return data || [];
}

export async function updateAuditoriaGestion(idAdmision, { estado_gestion, observaciones_auditor, gestionado_por }) {
    const { data, error } = await supabase
        .from('hc_salus_auditoria')
        .update({
            estado_gestion,
            observaciones_auditor,
            gestionado_por: gestionado_por || 'Auditor',
            gestionado_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
        })
        .eq('id_admision', idAdmision)
        .select(SCALAR_COLS)
        .single();
    if (error) throw error;
    return data;
}

export async function triggerSalusAuditoriaSync(requestedBy = 'Auditoría HC') {
    const { data: reqRow, error } = await supabase
        .from('salus_sync_requests')
        .insert({
            mode: 'auditoria_hc',
            status: 'pending',
            requested_by: requestedBy,
            requested_at: new Date().toISOString(),
        })
        .select('id')
        .single();
    if (error) throw error;
    return reqRow?.id;
}

export async function pollSalusSyncStatus(reqId) {
    const { data, error } = await supabase
        .from('salus_sync_requests')
        .select('id, status, elapsed, results, error')
        .eq('id', reqId)
        .maybeSingle();
    if (error) throw error;
    return data;
}
