-- ============================================================================
-- 104_gob_reuniones_36_sectores.sql
-- Escalamiento de Gobernanza de Datos y Reuniones de Servicio a 36 Sectores:
--   1. gob_sectores_catalogo: Catálogo maestro de los 36 sectores institucionales
--   2. gob_indicadores_salus_mensual: Caché mensual de KPIs automatizados (SALUS + Supabase)
--   3. Extensión de gob_reuniones_revision para Resúmenes Ejecutivos Word 2026
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.gob_sectores_catalogo (
    sector_id TEXT PRIMARY KEY,
    nombre TEXT NOT NULL,
    grupo TEXT NOT NULL DEFAULT 'Otros',
    responsable_default TEXT DEFAULT '',
    tutor_default TEXT DEFAULT 'Dirección',
    tiene_tablero_salus BOOLEAN NOT NULL DEFAULT FALSE,
    tablero_route_id TEXT DEFAULT NULL,
    fuente_automatizacion TEXT NOT NULL DEFAULT 'MANUAL', -- 'SALUS' | 'SUPABASE' | 'MIXTO' | 'MANUAL'
    plantilla_indicadores JSONB NOT NULL DEFAULT '[]'::jsonb,
    orden INTEGER NOT NULL DEFAULT 100,
    activo BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.gob_indicadores_salus_mensual (
    id BIGSERIAL PRIMARY KEY,
    sector_id TEXT NOT NULL,
    periodo TEXT NOT NULL, -- 'YYYY-MM'
    codigo_indicador TEXT NOT NULL,
    nombre_indicador TEXT DEFAULT '',
    valor_numerico NUMERIC,
    valor_texto TEXT,
    unidad TEXT DEFAULT '',
    detalle_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    fuente TEXT NOT NULL DEFAULT 'SALUS', -- 'SALUS' | 'SUPABASE'
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (sector_id, periodo, codigo_indicador)
);

CREATE INDEX IF NOT EXISTS idx_gob_ind_salus_sector_periodo
    ON public.gob_indicadores_salus_mensual (sector_id, periodo);

-- Extensión para gestión de Resúmenes Ejecutivos en Word 2026
ALTER TABLE public.gob_reuniones_revision
    ADD COLUMN IF NOT EXISTS resumen_word_2026_titulo TEXT,
    ADD COLUMN IF NOT EXISTS resumen_word_2026_contenido JSONB DEFAULT '[]'::jsonb,
    ADD COLUMN IF NOT EXISTS resumen_word_2026_texto TEXT,
    ADD COLUMN IF NOT EXISTS resumen_word_2026_archivo_origen TEXT,
    ADD COLUMN IF NOT EXISTS resumen_word_2026_updated_at TIMESTAMPTZ;

-- RLS permisivo consistente con el resto de tablas gob_reuniones_*
ALTER TABLE public.gob_sectores_catalogo ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gob_indicadores_salus_mensual ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public' AND tablename = 'gob_sectores_catalogo' AND policyname = 'gob_sectores_catalogo_all'
    ) THEN
        CREATE POLICY gob_sectores_catalogo_all ON public.gob_sectores_catalogo
            FOR ALL USING (true) WITH CHECK (true);
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public' AND tablename = 'gob_indicadores_salus_mensual' AND policyname = 'gob_indicadores_salus_mensual_all'
    ) THEN
        CREATE POLICY gob_indicadores_salus_mensual_all ON public.gob_indicadores_salus_mensual
            FOR ALL USING (true) WITH CHECK (true);
    END IF;
END $$;
