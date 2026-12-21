-- Tabla de detalle nominal de procedimientos (admisión + cirugía) para Gobernanza de Datos
-- Fuente: SALUS (VLISE_Visitas + TABLEAU_Admisiones + TABLEAU_Cirugias)
CREATE TABLE IF NOT EXISTS public.gob_servicio_procedimientos_detalle (
    id_visita BIGINT PRIMARY KEY,
    servicio TEXT NOT NULL,
    categoria TEXT NOT NULL,
    anio_mes TEXT NOT NULL,
    fecha DATE NOT NULL,
    hora_inicio TEXT,
    hora_fin TEXT,
    numero_admision TEXT,
    id_hospitalizacion BIGINT,
    id_ingreso BIGINT,
    nhc TEXT,
    dni TEXT,
    paciente TEXT,
    edad INTEGER,
    sexo TEXT,
    obra_social TEXT,
    numero_asegurado TEXT,
    prestador TEXT,
    procedimiento TEXT,
    agenda TEXT,
    grupo_agenda TEXT,
    sede TEXT,
    asistencia TEXT,
    comentarios TEXT,
    tipo_ingreso TEXT,
    fecha_ingreso TIMESTAMPTZ,
    fecha_alta TIMESTAMPTZ,
    dias_internacion INTEGER,
    habitacion TEXT,
    servicio_admision TEXT,
    num_autorizacion TEXT,
    estado_admision TEXT,
    cirujano TEXT,
    ayudante1 TEXT,
    anestesista TEXT,
    instrumentadora TEXT,
    tecnicos TEXT,
    duracion_min INTEGER,
    estado_cirugia TEXT,
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_gob_proc_det_serv_cat_fecha
    ON public.gob_servicio_procedimientos_detalle (servicio, categoria, fecha);

CREATE INDEX IF NOT EXISTS idx_gob_proc_det_prestador
    ON public.gob_servicio_procedimientos_detalle (servicio, prestador);

ALTER TABLE public.gob_servicio_procedimientos_detalle ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "gob_proc_det_select_auth" ON public.gob_servicio_procedimientos_detalle;
CREATE POLICY "gob_proc_det_select_auth"
    ON public.gob_servicio_procedimientos_detalle
    FOR SELECT
    TO authenticated, anon
    USING (true);

DROP POLICY IF EXISTS "gob_proc_det_service_all" ON public.gob_servicio_procedimientos_detalle;
CREATE POLICY "gob_proc_det_service_all"
    ON public.gob_servicio_procedimientos_detalle
    FOR ALL
    TO service_role
    USING (true)
    WITH CHECK (true);
