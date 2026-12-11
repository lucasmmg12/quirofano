import { supabase } from '../lib/supabase';

const TABLE = 'cirugias_os_particularidades';

/**
 * Normaliza texto para comparación insensible a mayúsculas, tildes y espacios extra.
 */
export function normalizeText(str) {
    return String(str || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toUpperCase()
        .replace(/\s+/g, ' ')
        .trim();
}

/**
 * Quita el prefijo numérico de código SALUS si existe (ej: "005 - OSDE BINARIO" -> "OSDE BINARIO").
 */
function stripOsCode(str) {
    return normalizeText(str).replace(/^\d+\s*-\s*/, '').trim();
}

/**
 * Evalúa qué particularidades activas aplican a una cirugía concreta.
 * - Regla general (sin cirugia_patron): aplica a todas las cirugías de esa Obra Social.
 * - Regla específica (con cirugia_patron): aplica si el patrón coincide con modulo o descripcion.
 * Devuelve primero las específicas (OS + Cirugía) y luego las generales de la OS,
 * ordenadas por severidad (alta -> media -> info).
 */
export function getMatchingParticularidades(surgery, rules = []) {
    if (!surgery || !Array.isArray(rules) || rules.length === 0) return [];

    const sOsFull = normalizeText(surgery.obra_social);
    const sOsClean = stripOsCode(surgery.obra_social);
    if (!sOsFull) return [];

    const sProc = normalizeText(`${surgery.modulo || ''} ${surgery.descripcion || ''}`);
    const sevWeight = { alta: 3, media: 2, info: 1 };

    const matched = [];

    for (const rule of rules) {
        if (!rule || rule.activa === false) continue;

        const rOsFull = normalizeText(rule.obra_social);
        const rOsClean = stripOsCode(rule.obra_social);
        if (!rOsFull) continue;

        // Match de Obra Social: exacto o por nombre limpio / contenido
        const osMatches =
            sOsFull === rOsFull ||
            (rOsClean.length >= 3 && (sOsClean === rOsClean || sOsClean.includes(rOsClean) || rOsClean.includes(sOsClean)));

        if (!osMatches) continue;

        const rCir = normalizeText(rule.cirugia_patron);
        if (!rCir) {
            matched.push({ ...rule, _isSpecific: false });
        } else if (sProc && sProc.includes(rCir)) {
            matched.push({ ...rule, _isSpecific: true });
        }
    }

    matched.sort((a, b) => {
        if (a._isSpecific !== b._isSpecific) return a._isSpecific ? -1 : 1;
        return (sevWeight[b.severidad] || 1) - (sevWeight[a.severidad] || 1);
    });

    return matched;
}

/**
 * Obtiene todas las particularidades (activas o todas para el ABM).
 */
export async function fetchParticularidadesOS({ onlyActive = false } = {}) {
    let query = supabase
        .from(TABLE)
        .select('*')
        .order('activa', { ascending: false })
        .order('obra_social', { ascending: true })
        .order('updated_at', { ascending: false });

    if (onlyActive) {
        query = query.eq('activa', true);
    }

    const { data, error } = await query;
    if (error) throw error;
    return data || [];
}

/**
 * Crea una nueva particularidad de Obra Social (con cirugía opcional).
 */
export async function createParticularidadOS(payload, currentUser) {
    const actor = currentUser?.nombre || currentUser?.usuario || 'Sistema';
    const row = {
        obra_social: String(payload.obra_social || '').trim(),
        cirugia_patron: payload.cirugia_patron ? String(payload.cirugia_patron).trim() : null,
        titulo: String(payload.titulo || '').trim(),
        detalle: String(payload.detalle || '').trim(),
        severidad: ['alta', 'media', 'info'].includes(payload.severidad) ? payload.severidad : 'alta',
        activa: payload.activa !== false,
        created_by: actor,
        updated_by: actor,
    };

    const { data, error } = await supabase
        .from(TABLE)
        .insert(row)
        .select()
        .single();

    if (error) throw error;
    return data;
}

/**
 * Actualiza una particularidad existente.
 */
export async function updateParticularidadOS(id, payload, currentUser) {
    const actor = currentUser?.nombre || currentUser?.usuario || 'Sistema';
    const row = {
        obra_social: String(payload.obra_social || '').trim(),
        cirugia_patron: payload.cirugia_patron ? String(payload.cirugia_patron).trim() : null,
        titulo: String(payload.titulo || '').trim(),
        detalle: String(payload.detalle || '').trim(),
        severidad: ['alta', 'media', 'info'].includes(payload.severidad) ? payload.severidad : 'alta',
        activa: payload.activa !== false,
        updated_by: actor,
    };

    const { data, error } = await supabase
        .from(TABLE)
        .update(row)
        .eq('id', id)
        .select()
        .single();

    if (error) throw error;
    return data;
}

/**
 * Activa o pausa rápidamente una particularidad.
 */
export async function toggleParticularidadOS(id, activa, currentUser) {
    const actor = currentUser?.nombre || currentUser?.usuario || 'Sistema';
    const { data, error } = await supabase
        .from(TABLE)
        .update({ activa: Boolean(activa), updated_by: actor })
        .eq('id', id)
        .select()
        .single();

    if (error) throw error;
    return data;
}

/**
 * Elimina una particularidad.
 */
export async function deleteParticularidadOS(id) {
    const { error } = await supabase.from(TABLE).delete().eq('id', id);
    if (error) throw error;
    return true;
}

/**
 * Trae catálogos reales de Obras Sociales y Cirugías/Módulos desde `surgeries`
 * para autocompletar en el formulario de carga sin errores de tipeo.
 */
export async function fetchCatalogosParaParticularidades() {
    const { data, error } = await supabase
        .from('surgeries')
        .select('obra_social, modulo, descripcion')
        .order('fecha_cirugia', { ascending: false })
        .limit(1500);

    if (error) {
        console.warn('[ParticularidadesOS] No se pudieron cargar catálogos:', error.message);
        return { obrasSociales: [], cirugias: [] };
    }

    const osSet = new Set();
    const cirSet = new Set();

    for (const r of (data || [])) {
        if (r.obra_social && r.obra_social.trim()) osSet.add(r.obra_social.trim());
        if (r.modulo && r.modulo.trim()) cirSet.add(r.modulo.trim());
        if (r.descripcion && r.descripcion.trim()) cirSet.add(r.descripcion.trim());
    }

    return {
        obrasSociales: Array.from(osSet).sort((a, b) => a.localeCompare(b, 'es')),
        cirugias: Array.from(cirSet).sort((a, b) => a.localeCompare(b, 'es')),
    };
}
