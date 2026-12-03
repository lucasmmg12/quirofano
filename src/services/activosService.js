import { supabase } from '../lib/supabase';

/**
 * Módulo de Gestión de Activos y Mantenimiento (CMMS)
 */

export function normalizeIntervencionDocs(item) {
    if (!item) return [];
    const seen = new Set();
    const result = [];

    if (Array.isArray(item.documentos)) {
        for (const d of item.documentos) {
            if (d && d.url && !seen.has(d.url)) {
                seen.add(d.url);
                result.push({
                    url: d.url,
                    nombre: d.nombre || 'Registro Adjunto',
                    uploaded_at: d.uploaded_at || item.created_at || null,
                });
            }
        }
    }

    if (item.doc_url && !seen.has(item.doc_url)) {
        seen.add(item.doc_url);
        result.push({
            url: item.doc_url,
            nombre: 'Registro Adjunto',
            uploaded_at: item.created_at || null,
        });
    }

    return result;
}

export async function uploadActivoFiles(equipoId, fileOrFiles) {
    if (!fileOrFiles) return [];
    const list = Array.isArray(fileOrFiles)
        ? fileOrFiles
        : (fileOrFiles instanceof FileList ? Array.from(fileOrFiles) : [fileOrFiles]);
    const validFiles = list.filter(Boolean);
    if (validFiles.length === 0) return [];

    const uploaded = [];
    for (const file of validFiles) {
        const parts = String(file.name || 'archivo').split('.');
        const fileExt = parts.length > 1 ? parts.pop() : 'bin';
        const fileName = `${Date.now()}_${Math.random().toString(36).substring(2, 8)}.${fileExt}`;
        const filePath = `${equipoId}/${fileName}`;

        const { error: uploadError } = await supabase.storage
            .from('activos_documentos')
            .upload(filePath, file);

        if (uploadError) {
            throw new Error(`Error al subir "${file.name}": ${uploadError.message}`);
        }

        const { data: publicUrlData } = supabase.storage
            .from('activos_documentos')
            .getPublicUrl(filePath);

        uploaded.push({
            url: publicUrlData.publicUrl,
            nombre: file.name || 'Documento Adjunto',
            uploaded_at: new Date().toISOString(),
        });
    }
    return uploaded;
}

export async function fetchSedes() {
    const { data, error } = await supabase
        .from('activos_sedes')
        .select('*')
        .eq('activo', true)
        .order('nombre');
    
    if (error) throw new Error(error.message);
    return data;
}

export async function fetchEquipos(sedeId = null) {
    let query = supabase
        .from('activos_equipos')
        .select('*, activos_sedes(nombre)')
        .order('fecha_alta', { ascending: false });
    
    if (sedeId) {
        query = query.eq('sede_id', sedeId);
    }

    const { data, error } = await query;
    if (error) throw new Error(error.message);
    return data;
}

export async function fetchEquipoById(id) {
    const { data, error } = await supabase
        .from('activos_equipos')
        .select('*, activos_sedes(nombre)')
        .eq('id', id)
        .single();
    
    if (error) throw new Error(error.message);
    return data;
}

export async function crearEquipo(equipoData) {
    const { data, error } = await supabase
        .from('activos_equipos')
        .insert([{
            nombre: equipoData.nombre,
            marca: equipoData.marca,
            modelo: equipoData.modelo,
            sede_id: equipoData.sede_id,
            estado_operativo: equipoData.estado_operativo || 'Operativo',
            proximo_mantenimiento: equipoData.proximo_mantenimiento || null,
            observaciones: equipoData.observaciones,
            created_by: equipoData.created_by
        }])
        .select()
        .single();
    
    if (error) throw new Error(error.message);
    return data;
}

export async function actualizarEquipo(id, equipoData) {
    const { data, error } = await supabase
        .from('activos_equipos')
        .update({
            nombre: equipoData.nombre,
            marca: equipoData.marca,
            modelo: equipoData.modelo,
            sede_id: equipoData.sede_id,
            estado_operativo: equipoData.estado_operativo,
            proximo_mantenimiento: equipoData.proximo_mantenimiento || null,
            observaciones: equipoData.observaciones
        })
        .eq('id', id)
        .select()
        .single();
    
    if (error) throw new Error(error.message);
    return data;
}

export async function actualizarEstadoEquipo(equipoId, estado, proximoMantenimiento = undefined) {
    const payload = { estado_operativo: estado };
    if (proximoMantenimiento !== undefined) {
        payload.proximo_mantenimiento = proximoMantenimiento || null;
    }
    const { error } = await supabase
        .from('activos_equipos')
        .update(payload)
        .eq('id', equipoId);
    
    if (error) throw new Error(error.message);
}

export async function fetchIntervenciones(equipoId) {
    const { data, error } = await supabase
        .from('activos_intervenciones')
        .select('*')
        .eq('equipo_id', equipoId)
        .order('fecha_intervencion', { ascending: false })
        .order('created_at', { ascending: false });
    
    if (error) throw new Error(error.message);
    return data;
}

export async function registrarIntervencion(intervencionData, fileOrFiles = null) {
    const uploadedDocs = await uploadActivoFiles(intervencionData.equipo_id, fileOrFiles);
    const primaryUrl = uploadedDocs[0]?.url || null;

    const { data, error } = await supabase
        .from('activos_intervenciones')
        .insert([{
            equipo_id: intervencionData.equipo_id,
            tipo_tarea: intervencionData.tipo_tarea,
            responsable: intervencionData.responsable,
            fecha_intervencion: intervencionData.fecha_intervencion || new Date().toISOString().slice(0, 10),
            proximo_mantenimiento: intervencionData.proximo_mantenimiento || null,
            estado_post: intervencionData.estado_post,
            notas: intervencionData.notas,
            doc_url: primaryUrl,
            documentos: uploadedDocs,
            created_by: intervencionData.created_by
        }])
        .select()
        .single();
    
    if (error) throw new Error(error.message);
    
    if (intervencionData.estado_post || intervencionData.proximo_mantenimiento) {
        await actualizarEstadoEquipo(
            intervencionData.equipo_id, 
            intervencionData.estado_post, 
            intervencionData.proximo_mantenimiento
        );
    }
    
    return data;
}

export async function actualizarIntervencion(intervencionId, {
    equipoId,
    tipo_tarea,
    responsable,
    fecha_intervencion,
    proximo_mantenimiento,
    estado_post,
    notas,
    existingDocs = [],
    newFiles = [],
    syncEquipoEstado = false,
}) {
    const newlyUploaded = await uploadActivoFiles(equipoId, newFiles);
    const finalDocs = [...existingDocs, ...newlyUploaded];
    const primaryUrl = finalDocs[0]?.url || null;

    const payload = {
        tipo_tarea,
        responsable,
        fecha_intervencion: fecha_intervencion || null,
        proximo_mantenimiento: proximo_mantenimiento || null,
        estado_post,
        notas: notas || null,
        doc_url: primaryUrl,
        documentos: finalDocs,
        updated_at: new Date().toISOString(),
    };

    const { data, error } = await supabase
        .from('activos_intervenciones')
        .update(payload)
        .eq('id', intervencionId)
        .select()
        .single();

    if (error) throw new Error(error.message);

    if (syncEquipoEstado && equipoId && estado_post) {
        await actualizarEstadoEquipo(equipoId, estado_post, proximo_mantenimiento);
    }

    return data;
}

export async function agregarDocumentosAIntervencion(intervencion, files) {
    const currentDocs = normalizeIntervencionDocs(intervencion);
    const newlyUploaded = await uploadActivoFiles(intervencion.equipo_id, files);
    const finalDocs = [...currentDocs, ...newlyUploaded];
    const primaryUrl = finalDocs[0]?.url || null;

    const { data, error } = await supabase
        .from('activos_intervenciones')
        .update({
            doc_url: primaryUrl,
            documentos: finalDocs,
            updated_at: new Date().toISOString(),
        })
        .eq('id', intervencion.id)
        .select()
        .single();

    if (error) throw new Error(error.message);
    return data;
}
