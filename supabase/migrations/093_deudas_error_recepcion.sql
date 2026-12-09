-- =============================================================================
-- Migración 093: Etiqueta "Error de Recepción" en Deudas de Pacientes
-- =============================================================================
-- Agrega columnas filtrables y auditables en public.deudas_pacientes para
-- identificar, filtrar y exportar en Excel deudas originadas por errores de
-- recepción (sin afectar ninguna fila ni consulta existente).
-- =============================================================================

BEGIN;

ALTER TABLE public.deudas_pacientes
    ADD COLUMN IF NOT EXISTS error_recepcion BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS error_recepcion_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS error_recepcion_por TEXT,
    ADD COLUMN IF NOT EXISTS error_recepcion_detalle TEXT;

CREATE INDEX IF NOT EXISTS idx_deudas_pacientes_error_recepcion
    ON public.deudas_pacientes (error_recepcion)
    WHERE error_recepcion = TRUE;

COMMIT;
