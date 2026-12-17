-- ============================================================================
-- Migración 106: Gobernanza de Datos — Servicios de Traumatología y Cardiología
-- Tablas agregadas mensuales desde SALUS + configuración de franjas horarias
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.gob_servicio_produccion_mensual (
    id BIGSERIAL PRIMARY KEY,
    servicio TEXT NOT NULL CHECK (servicio IN ('TRAUMATOLOGIA', 'CARDIOLOGIA')),
    anio_mes TEXT NOT NULL, -- formato 'YYYY-MM'
    prestador TEXT NOT NULL,
    sede TEXT NOT NULL DEFAULT 'GENERAL',
    categoria TEXT NOT NULL, -- TRAUMA: CONSULTA, RX_DERIVADA, TAC_DERIVADA, KINESIO_DERIVADA | CARDIO: CONSULTA, ECG, ECG_CHEQUEO, ECODOPPLER_CARDIO, ERGOMETRIA, HOLTER_MAPA, INTERCONSULTA
    asistidos_presente INTEGER NOT NULL DEFAULT 0,
    asistidos_sobreturno INTEGER NOT NULL DEFAULT 0,
    ausentes INTEGER NOT NULL DEFAULT 0,
    sin_registrar INTEGER NOT NULL DEFAULT 0,
    pacientes_unicos INTEGER NOT NULL DEFAULT 0,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_gob_serv_prod_mensual UNIQUE (servicio, anio_mes, prestador, sede, categoria)
);

CREATE INDEX IF NOT EXISTS idx_gob_serv_prod_serv_mes
    ON public.gob_servicio_produccion_mensual (servicio, anio_mes);

CREATE INDEX IF NOT EXISTS idx_gob_serv_prod_prestador
    ON public.gob_servicio_produccion_mensual (servicio, prestador);

CREATE TABLE IF NOT EXISTS public.gob_servicio_franjas_config (
    id BIGSERIAL PRIMARY KEY,
    servicio TEXT NOT NULL CHECK (servicio IN ('TRAUMATOLOGIA', 'CARDIOLOGIA')),
    prestador TEXT NOT NULL,
    franjas_semanales NUMERIC(6,2) NOT NULL DEFAULT 1,
    sede_principal TEXT,
    subespecialidad TEXT,
    activo BOOLEAN NOT NULL DEFAULT TRUE,
    notas TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_gob_serv_franjas UNIQUE (servicio, prestador)
);

-- RLS consistente con el resto de tablas de Gobernanza (acceso vía cliente app anon/authenticated)
ALTER TABLE public.gob_servicio_produccion_mensual ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gob_servicio_franjas_config ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "gob_serv_prod_select_auth" ON public.gob_servicio_produccion_mensual;
DROP POLICY IF EXISTS "gob_serv_prod_select_all" ON public.gob_servicio_produccion_mensual;
CREATE POLICY "gob_serv_prod_select_all"
    ON public.gob_servicio_produccion_mensual
    FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "gob_serv_prod_all_service" ON public.gob_servicio_produccion_mensual;
CREATE POLICY "gob_serv_prod_all_service"
    ON public.gob_servicio_produccion_mensual
    FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "gob_serv_franjas_select_auth" ON public.gob_servicio_franjas_config;
DROP POLICY IF EXISTS "gob_serv_franjas_write_auth" ON public.gob_servicio_franjas_config;
DROP POLICY IF EXISTS "gob_serv_franjas_all_public" ON public.gob_servicio_franjas_config;
CREATE POLICY "gob_serv_franjas_all_public"
    ON public.gob_servicio_franjas_config
    FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "gob_serv_franjas_all_service" ON public.gob_servicio_franjas_config;
CREATE POLICY "gob_serv_franjas_all_service"
    ON public.gob_servicio_franjas_config
    FOR ALL TO service_role USING (true) WITH CHECK (true);

-- Seed inicial de franjas semanales de Traumatología (informadas Mayo 2026 en Excel oficial)
INSERT INTO public.gob_servicio_franjas_config (servicio, prestador, franjas_semanales, sede_principal, subespecialidad)
VALUES
    ('TRAUMATOLOGIA', 'MOLINA MAURICIO', 2, 'SAN LUIS SEDE 3', 'Cadera / Rodilla'),
    ('TRAUMATOLOGIA', 'PONS BELMONTE, ADOLFO RODRIGO', 2, 'SAN LUIS NORTE', 'Columna'),
    ('TRAUMATOLOGIA', 'MOMBELLO FRANCO', 1, 'SAN LUIS NORTE', 'Pie y Tobillo'),
    ('TRAUMATOLOGIA', 'MUÑOZ CARRATU MATIAS', 1, 'SAN LUIS SEDE 3', 'Artroscopía / Rodilla'),
    ('TRAUMATOLOGIA', 'REINOSO MARTIN', 1, 'SAN LUIS NORTE', 'Traumatología General'),
    ('TRAUMATOLOGIA', 'ALVAREZ GONZALEZ, CRISTIAN', 1, 'SAN LUIS NORTE', 'Traumatología General'),
    ('TRAUMATOLOGIA', 'GIMENEZ, JUAN IGNACIO', 1, 'SAN LUIS NORTE', 'Traumatología General'),
    ('TRAUMATOLOGIA', 'FURLOTTI LEONARDO', 1, 'SAN LUIS NORTE', 'Traumatología General'),
    ('TRAUMATOLOGIA', 'FRACK, MARTIN', 1, 'SAN LUIS NORTE', 'Traumatología General')
ON CONFLICT (servicio, prestador) DO NOTHING;
