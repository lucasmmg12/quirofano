-- ============================================================================
-- Migración 100: Asociación de Facturas y Cobros SALUS en Guardia DxI
-- Permite verificar en tiempo real si cada estudio de Guardia DxI está
-- facturado y cobrado en SALUS (TABLEAU_Facturas Con Detalle Cobros + VLISE_Cobros).
-- ============================================================================

ALTER TABLE public.guardia_dxi_estudios
    ADD COLUMN IF NOT EXISTS estado_factura_salus TEXT DEFAULT 'SIN_FACTURA',
    ADD COLUMN IF NOT EXISTS total_facturado NUMERIC(14,2) DEFAULT 0,
    ADD COLUMN IF NOT EXISTS total_cobrado NUMERIC(14,2) DEFAULT 0,
    ADD COLUMN IF NOT EXISTS total_deuda NUMERIC(14,2) DEFAULT 0,
    ADD COLUMN IF NOT EXISTS cantidad_facturas INTEGER DEFAULT 0,
    ADD COLUMN IF NOT EXISTS facturas_json JSONB DEFAULT '[]'::jsonb,
    ADD COLUMN IF NOT EXISTS cobros_json JSONB DEFAULT '[]'::jsonb;

CREATE INDEX IF NOT EXISTS idx_guardia_dxi_estado_factura
    ON public.guardia_dxi_estudios (estado_factura_salus, fecha DESC);
