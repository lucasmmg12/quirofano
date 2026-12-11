-- ============================================================================
-- 094_cirugias_os_particularidades.sql
-- Submódulo de Control de Cirugías: Particularidades de Obras Sociales
-- Permite registrar alertas generales por Obra Social o específicas por
-- Obra Social + Cirugía/Procedimiento (opcional), protegidas con RLS estricto.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.cirugias_os_particularidades (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    obra_social TEXT NOT NULL,
    cirugia_patron TEXT NULL,
    titulo TEXT NOT NULL,
    detalle TEXT NOT NULL,
    severidad TEXT NOT NULL DEFAULT 'alta' CHECK (severidad IN ('alta', 'media', 'info')),
    activa BOOLEAN NOT NULL DEFAULT true,
    created_by TEXT NULL,
    updated_by TEXT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_cirugias_os_part_os
    ON public.cirugias_os_particularidades (obra_social)
    WHERE activa = true;

CREATE OR REPLACE FUNCTION public.trg_cirugias_os_part_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS set_cirugias_os_part_updated_at ON public.cirugias_os_particularidades;
CREATE TRIGGER set_cirugias_os_part_updated_at
    BEFORE UPDATE ON public.cirugias_os_particularidades
    FOR EACH ROW
    EXECUTE FUNCTION public.trg_cirugias_os_part_updated_at();

ALTER TABLE public.cirugias_os_particularidades ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "admqui_session_select_cirugias_os_part" ON public.cirugias_os_particularidades;
CREATE POLICY "admqui_session_select_cirugias_os_part"
    ON public.cirugias_os_particularidades
    FOR SELECT
    TO anon, authenticated
    USING (public.is_valid_admqui_session());

DROP POLICY IF EXISTS "admqui_session_insert_cirugias_os_part" ON public.cirugias_os_particularidades;
CREATE POLICY "admqui_session_insert_cirugias_os_part"
    ON public.cirugias_os_particularidades
    FOR INSERT
    TO anon, authenticated
    WITH CHECK (public.is_valid_admqui_session());

DROP POLICY IF EXISTS "admqui_session_update_cirugias_os_part" ON public.cirugias_os_particularidades;
CREATE POLICY "admqui_session_update_cirugias_os_part"
    ON public.cirugias_os_particularidades
    FOR UPDATE
    TO anon, authenticated
    USING (public.is_valid_admqui_session())
    WITH CHECK (public.is_valid_admqui_session());

DROP POLICY IF EXISTS "admqui_session_delete_cirugias_os_part" ON public.cirugias_os_particularidades;
CREATE POLICY "admqui_session_delete_cirugias_os_part"
    ON public.cirugias_os_particularidades
    FOR DELETE
    TO anon, authenticated
    USING (public.is_valid_admqui_session());

GRANT SELECT, INSERT, UPDATE, DELETE ON public.cirugias_os_particularidades TO anon, authenticated;
