-- Migration 103: Bloque Quirúrgico para Quirófano + Instrucciones ADM -> Quirófano
-- Extiende `public.surgeries` sin duplicar tablas ni generar doble carga.

ALTER TABLE public.surgeries
    ADD COLUMN IF NOT EXISTS id_visita_salus BIGINT,
    ADD COLUMN IF NOT EXISTS sala_quirofano TEXT,
    ADD COLUMN IF NOT EXISTS hora_inicio TEXT,
    ADD COLUMN IF NOT EXISTS duracion_minutos INT DEFAULT 60,
    ADD COLUMN IF NOT EXISTS instrucciones_quirofano TEXT,
    ADD COLUMN IF NOT EXISTS instrucciones_quirofano_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS instrucciones_quirofano_por TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_surgeries_id_visita_salus_unique
    ON public.surgeries (id_visita_salus)
    WHERE id_visita_salus IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_surgeries_fecha_sala
    ON public.surgeries (fecha_cirugia, grupo_agendas, sala_quirofano);
