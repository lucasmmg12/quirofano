-- ============================================================================
-- 085_guardia_operativa_module.sql
-- Módulo Independiente: Guardia Operativa (Guardia DxI Sede 2 + Internado Real-Time)
-- ============================================================================

-- 1. Catálogo de Personal SALUS (para buscador dinámico de Usuario Creación)
CREATE TABLE IF NOT EXISTS public.guardia_salus_usuarios_catalogo (
    salus_personal_id INTEGER PRIMARY KEY,
    nombre TEXT NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_guardia_salus_usuarios_nombre
    ON public.guardia_salus_usuarios_catalogo (UPPER(nombre));

-- 2. Whitelist dinámica de Usuario Creación para Guardia DxI Sede 2
CREATE TABLE IF NOT EXISTS public.guardia_dxi_usuarios_whitelist (
    id SERIAL PRIMARY KEY,
    nombre_salus TEXT NOT NULL UNIQUE,
    alias_corto TEXT,
    salus_personal_id INTEGER,
    activo BOOLEAN NOT NULL DEFAULT true,
    agregado_por TEXT DEFAULT 'Sistema',
    created_at TIMESTAMPTZ DEFAULT now()
);

INSERT INTO public.guardia_dxi_usuarios_whitelist (nombre_salus, alias_corto, activo, agregado_por)
VALUES
    ('VERA, LUCAS EDUARDO', 'VERA LUCAS', true, 'Seed Inicial'),
    ('ACOSTA, BERNARDO GABRIEL', 'ACOSTA GABRIEL', true, 'Seed Inicial'),
    ('SENA, NICOLAS (SLS)', 'SENA NICOLAS', true, 'Seed Inicial'),
    ('GUERRA, DIEGO ARIEL', 'GUERRA DIEGO', true, 'Seed Inicial'),
    ('MALLEA, NESTOR FABRICIO', 'MALLEA FABRICIO', true, 'Seed Inicial'),
    ('PAGES BLANCO, EMILIANO ENRIQUE', 'PAGUES EMILIANO', true, 'Seed Inicial'),
    ('PAGES BLANCO, EMILIANO ENRIQUE (SLSA)', 'PAGUES EMILIANO (SLSA)', true, 'Seed Inicial'),
    ('MORINO ELIZONDO, AMARO NICOLAS', 'MORINO AMARO', true, 'Seed Inicial'),
    ('DELGADO, GUSTAVO MAXIMILIANO', 'DELGADO GUSTAVO', true, 'Seed Inicial'),
    ('MONTAÑA, FRANCO EMANUEL', 'MONTAÑA FRANCO', true, 'Seed Inicial'),
    ('FURQUE, GONZALO RAMIRO', 'FURQUE GONZALO', true, 'Seed Inicial')
ON CONFLICT (nombre_salus) DO NOTHING;

-- 3. Calendario de Feriados (para indicador opcional de franja horaria 13:00-07:00)
CREATE TABLE IF NOT EXISTS public.guardia_feriados (
    fecha DATE PRIMARY KEY,
    descripcion TEXT NOT NULL,
    created_at TIMESTAMPTZ DEFAULT now()
);

INSERT INTO public.guardia_feriados (fecha, descripcion)
VALUES
    ('2026-01-01', 'Año Nuevo'),
    ('2026-02-16', 'Carnaval'),
    ('2026-02-17', 'Carnaval'),
    ('2026-03-24', 'Día Nacional de la Memoria'),
    ('2026-04-02', 'Día del Veterano y de los Caídos en Malvinas'),
    ('2026-04-03', 'Viernes Santo'),
    ('2026-05-01', 'Día del Trabajador'),
    ('2026-05-25', 'Día de la Revolución de Mayo'),
    ('2026-06-15', 'Paso a la Inmortalidad Gral. Güemes'),
    ('2026-06-20', 'Paso a la Inmortalidad Gral. Belgrano'),
    ('2026-07-09', 'Día de la Independencia'),
    ('2026-08-17', 'Paso a la Inmortalidad Gral. San Martín'),
    ('2026-10-12', 'Día del Respeto a la Diversidad Cultural'),
    ('2026-11-23', 'Día de la Soberanía Nacional'),
    ('2026-12-08', 'Inmaculada Concepción de María'),
    ('2026-12-25', 'Navidad')
ON CONFLICT (fecha) DO NOTHING;

-- 4. Estudios de Guardia DxI (Sede 2 - SAN LUIS SUR: TC, RX, ECO)
CREATE TABLE IF NOT EXISTS public.guardia_dxi_estudios (
    salus_visita_id BIGINT PRIMARY KEY,
    fecha DATE NOT NULL,
    hora TEXT,
    periodo TEXT NOT NULL,
    modalidad TEXT NOT NULL,
    agenda_salus TEXT,
    centro TEXT,
    id_paciente BIGINT,
    paciente TEXT NOT NULL,
    dni TEXT,
    nhc TEXT,
    sexo TEXT,
    edad INTEGER,
    telefono1 TEXT,
    telefono2 TEXT,
    obra_social TEXT,
    coseguro TEXT,
    tipo_financiador TEXT,
    es_osp_sin_coseguro BOOLEAN NOT NULL DEFAULT false,
    codigo_estudio TEXT,
    estudio TEXT,
    comentarios TEXT,
    asistencia TEXT,
    responsable TEXT,
    solicitante TEXT,
    usuario_creacion TEXT,
    es_horario_guardia BOOLEAN NOT NULL DEFAULT false,
    updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_guardia_dxi_estudios_fecha ON public.guardia_dxi_estudios (fecha DESC);
CREATE INDEX IF NOT EXISTS idx_guardia_dxi_estudios_usuario ON public.guardia_dxi_estudios (usuario_creacion);
CREATE INDEX IF NOT EXISTS idx_guardia_dxi_estudios_osp ON public.guardia_dxi_estudios (es_osp_sin_coseguro) WHERE es_osp_sin_coseguro = true;

-- Gestión manual de cobro sobre estudios DxI (separada para que el sync SALUS no pise ediciones)
CREATE TABLE IF NOT EXISTS public.guardia_dxi_gestion (
    salus_visita_id BIGINT PRIMARY KEY REFERENCES public.guardia_dxi_estudios(salus_visita_id) ON DELETE CASCADE,
    estado_cobro TEXT NOT NULL DEFAULT 'Pendiente',
    monto_cobrado NUMERIC(14,2),
    nota_gestion TEXT,
    gestionado_por TEXT,
    updated_at TIMESTAMPTZ DEFAULT now()
);

-- 5. Censo de Internado en Tiempo Real (todas las camas activas de SALUS)
CREATE TABLE IF NOT EXISTS public.guardia_internado_camas (
    id_cama INTEGER PRIMARY KEY,
    id_habitacion INTEGER,
    nombre_planta TEXT NOT NULL,
    nombre_habitacion TEXT NOT NULL,
    nombre_cama TEXT NOT NULL,
    orden INTEGER NOT NULL DEFAULT 0,
    estado TEXT NOT NULL DEFAULT 'LIBRE',
    id_hospitalizacion BIGINT,
    numero_admision TEXT,
    id_paciente BIGINT,
    paciente TEXT,
    dni TEXT,
    nhc TEXT,
    edad INTEGER,
    sexo TEXT,
    telefono1 TEXT,
    telefono2 TEXT,
    obra_social TEXT,
    coseguro TEXT,
    es_osp_sin_coseguro BOOLEAN NOT NULL DEFAULT false,
    servicio TEXT,
    especialidad TEXT,
    doctor TEXT,
    proceso TEXT,
    fecha_ingreso TIMESTAMPTZ,
    fecha_asignacion_cama TIMESTAMPTZ,
    total_facturado NUMERIC(14,2) NOT NULL DEFAULT 0,
    total_cobrado NUMERIC(14,2) NOT NULL DEFAULT 0,
    total_deuda NUMERIC(14,2) NOT NULL DEFAULT 0,
    total_depositos_sin_imputar NUMERIC(14,2) NOT NULL DEFAULT 0,
    cantidad_facturas INTEGER NOT NULL DEFAULT 0,
    cantidad_cobros INTEGER NOT NULL DEFAULT 0,
    facturas_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    cobros_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_guardia_internado_camas_planta ON public.guardia_internado_camas (nombre_planta, orden);
CREATE INDEX IF NOT EXISTS idx_guardia_internado_camas_estado ON public.guardia_internado_camas (estado);

-- 6. Historial de Ocupación por Cama (últimos 30 días desde HP_AsignacionUbicaciones)
CREATE TABLE IF NOT EXISTS public.guardia_internado_cama_historial (
    id_asignacion BIGINT PRIMARY KEY,
    id_cama INTEGER NOT NULL,
    nombre_planta TEXT,
    nombre_habitacion TEXT,
    nombre_cama TEXT,
    id_hospitalizacion BIGINT,
    numero_admision TEXT,
    paciente TEXT,
    dni TEXT,
    nhc TEXT,
    obra_social TEXT,
    servicio TEXT,
    fecha_inicio TIMESTAMPTZ NOT NULL,
    fecha_fin TIMESTAMPTZ,
    es_bloqueo BOOLEAN NOT NULL DEFAULT false,
    updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_guardia_cama_hist_cama_fecha
    ON public.guardia_internado_cama_historial (id_cama, fecha_inicio DESC);

-- 7. Gestión operativa tipo Excel de Internado (preservada entre syncs cada 60s)
CREATE TABLE IF NOT EXISTS public.guardia_internado_gestion (
    numero_admision TEXT PRIMARY KEY,
    estado_cobro_alta TEXT NOT NULL DEFAULT 'Pendiente',
    monto_estimado_alta NUMERIC(14,2),
    nota_guardia TEXT,
    actualizado_por TEXT,
    updated_at TIMESTAMPTZ DEFAULT now()
);

-- RLS Policies (mismo estándar abierto/autenticado de los módulos operativos internos)
ALTER TABLE public.guardia_salus_usuarios_catalogo ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.guardia_dxi_usuarios_whitelist ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.guardia_feriados ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.guardia_dxi_estudios ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.guardia_dxi_gestion ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.guardia_internado_camas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.guardia_internado_cama_historial ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.guardia_internado_gestion ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
    t TEXT;
BEGIN
    FOREACH t IN ARRAY ARRAY[
        'guardia_salus_usuarios_catalogo',
        'guardia_dxi_usuarios_whitelist',
        'guardia_feriados',
        'guardia_dxi_estudios',
        'guardia_dxi_gestion',
        'guardia_internado_camas',
        'guardia_internado_cama_historial',
        'guardia_internado_gestion'
    ]
    LOOP
        EXECUTE format('DROP POLICY IF EXISTS "allow_all_%s" ON public.%I', t, t);
        EXECUTE format('CREATE POLICY "allow_all_%s" ON public.%I FOR ALL USING (true) WITH CHECK (true)', t, t);
    END LOOP;
END $$;
