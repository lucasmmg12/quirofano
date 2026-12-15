-- Migration 102: Auditoría de Historias Clínicas conectada a SALUS
-- Diseño optimizado de bajo consumo:
--   * Listado consulta solo columnas escalares (sin descargar detalle_json)
--   * detalle_json se descarga bajo demanda al desplegar cada admisión
--   * Workflow de gestión (estado_gestion, observaciones_auditor) se preserva entre sincronizaciones

CREATE TABLE IF NOT EXISTS public.hc_salus_auditoria (
    id_admision BIGINT PRIMARY KEY,
    numero_admision TEXT NOT NULL,
    nhc TEXT,
    dni TEXT,
    paciente TEXT NOT NULL,
    edad INT,
    obra_social TEXT,
    servicio TEXT,
    especialidad TEXT,
    habitacion TEXT,
    medico_cabecera TEXT,
    proceso TEXT,
    fecha_ingreso TIMESTAMPTZ,
    fecha_alta TIMESTAMPTZ,
    motivo_alta TEXT,
    dias_estadia INT DEFAULT 0,
    es_internado_activo BOOLEAN DEFAULT false,
    es_uci BOOLEAN DEFAULT false,
    es_quirurgica BOOLEAN DEFAULT false,
    es_video_endoscopia BOOLEAN DEFAULT false,

    -- Contadores y banderas de inconsistencias (para filtrado SQL rápido sin leer JSONB)
    evoluciones_count INT DEFAULT 0,
    gaps_count INT DEFAULT 0,
    duplicados_count INT DEFAULT 0,
    fojas_count INT DEFAULT 0,
    foja_faltante BOOLEAN DEFAULT false,
    foja_incompleta BOOLEAN DEFAULT false,
    alta_medica_faltante BOOLEAN DEFAULT false,
    epicrisis_faltante BOOLEAN DEFAULT false,
    total_inconsistencias INT DEFAULT 0,
    nivel_riesgo TEXT DEFAULT 'OK', -- 'CRITICO' | 'MEDIO' | 'OK'
    inconsistencias_resumen TEXT[] DEFAULT '{}',
    responsable_asignado TEXT,

    -- Detalle bajo demanda (timeline día por día, fojas, cirugías, alta médica/epicrisis)
    detalle_json JSONB DEFAULT '{}'::jsonb,

    -- Workflow de auditoría (preservado por el sync)
    estado_gestion TEXT DEFAULT 'En Revisión', -- 'En Revisión' | 'Notificado' | 'Corregido' | 'Aprobado'
    observaciones_auditor TEXT,
    gestionado_por TEXT,
    gestionado_at TIMESTAMPTZ,

    synced_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_hc_salus_aud_activo ON public.hc_salus_auditoria (es_internado_activo, fecha_ingreso DESC);
CREATE INDEX IF NOT EXISTS idx_hc_salus_aud_riesgo ON public.hc_salus_auditoria (nivel_riesgo, total_inconsistencias DESC);
CREATE INDEX IF NOT EXISTS idx_hc_salus_aud_os ON public.hc_salus_auditoria (obra_social);
CREATE INDEX IF NOT EXISTS idx_hc_salus_aud_estado ON public.hc_salus_auditoria (estado_gestion);
CREATE INDEX IF NOT EXISTS idx_hc_salus_aud_num ON public.hc_salus_auditoria (numero_admision);

ALTER TABLE public.hc_salus_auditoria ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "hc_salus_aud_select" ON public.hc_salus_auditoria;
CREATE POLICY "hc_salus_aud_select" ON public.hc_salus_auditoria FOR SELECT TO public USING (true);

DROP POLICY IF EXISTS "hc_salus_aud_insert" ON public.hc_salus_auditoria;
CREATE POLICY "hc_salus_aud_insert" ON public.hc_salus_auditoria FOR INSERT TO public WITH CHECK (true);

DROP POLICY IF EXISTS "hc_salus_aud_update" ON public.hc_salus_auditoria;
CREATE POLICY "hc_salus_aud_update" ON public.hc_salus_auditoria FOR UPDATE TO public USING (true) WITH CHECK (true);
