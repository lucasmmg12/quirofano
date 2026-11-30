-- =====================================================================================
-- MIGRACIÓN 078: TABLA DE ESTUDIOS DE GUARDIA DxI (TOMOGRAFÍA · RADIOLOGÍA · ECOGRAFÍA)
-- Sincronizada automáticamente desde SALUS (VLISE_Visitas · San Luis Sur)
-- Agendas: TOMOGRAFIA, RADIOLOGIA, GUARDIAS ECOGRAFIAS
-- Seguridad: RLS activado desde el día 1 (solo SELECT con sesión válida; escritura vía service_role)
-- =====================================================================================

CREATE TABLE IF NOT EXISTS public.gob_dxi_guardia_estudios (
    salus_visita_id BIGINT PRIMARY KEY,
    fecha DATE NOT NULL,
    hora TEXT,
    periodo TEXT NOT NULL,
    modalidad TEXT NOT NULL,
    agenda_salus TEXT NOT NULL,
    centro TEXT,
    paciente TEXT NOT NULL,
    dni TEXT,
    nhc TEXT,
    sexo TEXT,
    edad INTEGER,
    obra_social TEXT,
    tipo_financiador TEXT,
    codigo_estudio TEXT,
    estudio TEXT NOT NULL,
    comentarios TEXT,
    asistencia TEXT,
    responsable TEXT,
    solicitante TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_gob_dxi_guardia_fecha ON public.gob_dxi_guardia_estudios (fecha DESC);
CREATE INDEX IF NOT EXISTS idx_gob_dxi_guardia_periodo_mod ON public.gob_dxi_guardia_estudios (periodo, modalidad);
CREATE INDEX IF NOT EXISTS idx_gob_dxi_guardia_dni ON public.gob_dxi_guardia_estudios (dni);
CREATE INDEX IF NOT EXISTS idx_gob_dxi_guardia_nhc ON public.gob_dxi_guardia_estudios (nhc);

ALTER TABLE public.gob_dxi_guardia_estudios ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "rls_readonly_session_gob_dxi_guardia_estudios" ON public.gob_dxi_guardia_estudios;
CREATE POLICY "rls_readonly_session_gob_dxi_guardia_estudios"
ON public.gob_dxi_guardia_estudios
FOR SELECT
USING ((SELECT public.is_valid_admqui_session()));

NOTIFY pgrst, 'reload schema';
