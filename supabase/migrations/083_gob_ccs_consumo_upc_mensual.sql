-- 083_gob_ccs_consumo_upc_mensual.sql
-- Consumo mensual valorizado a Último Precio de Compra (UPC) por Sector y Artículo,
-- replicando los 4 informes oficiales de Compras (Medicamentos 8 Clínicos, Descartables Directo/NC 8 Clínicos,
-- Otros Sectores Medicamentos y Otros Sectores Descartables) excluyendo TRÁNSITO (SLS).

CREATE TABLE IF NOT EXISTS public.gob_ccs_consumo_upc_mensual (
    id BIGSERIAL PRIMARY KEY,
    anio INTEGER NOT NULL,
    mes INTEGER NOT NULL,
    ym TEXT NOT NULL,
    seccion TEXT NOT NULL,         -- 'Medicamento' | 'Descartable'
    modalidad TEXT NOT NULL,       -- 'MED_TRASPASO' | 'DESC_DIRECTO_PACIENTE' | 'DESC_NO_APLICADO_NC' | 'OTROS_MED' | 'OTROS_DESC'
    grupo_sector TEXT NOT NULL,    -- 'CLINICO_8' | 'OTROS_SECTORES'
    id_almacen INTEGER NOT NULL,
    almacen TEXT NOT NULL,
    id_articulo INTEGER NOT NULL,
    articulo TEXT NOT NULL,
    codigobarras TEXT DEFAULT '',
    cantidad NUMERIC(14, 2) NOT NULL DEFAULT 0,
    upc NUMERIC(14, 4) NOT NULL DEFAULT 0,
    importe_upc NUMERIC(16, 2) NOT NULL DEFAULT 0,
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_gob_ccs_consumo_upc_mensual_key
ON public.gob_ccs_consumo_upc_mensual (anio, mes, modalidad, id_almacen, id_articulo);

CREATE INDEX IF NOT EXISTS idx_gob_ccs_consumo_upc_ym_grupo
ON public.gob_ccs_consumo_upc_mensual (ym, grupo_sector, modalidad);

ALTER TABLE public.gob_ccs_consumo_upc_mensual ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS rls_admqui_session_gob_ccs_consumo_upc_mensual ON public.gob_ccs_consumo_upc_mensual;
CREATE POLICY rls_admqui_session_gob_ccs_consumo_upc_mensual
ON public.gob_ccs_consumo_upc_mensual
FOR ALL
USING (public.is_valid_admqui_session())
WITH CHECK (public.is_valid_admqui_session());

GRANT SELECT, INSERT, UPDATE, DELETE ON public.gob_ccs_consumo_upc_mensual TO anon, authenticated, service_role;
GRANT USAGE, SELECT ON SEQUENCE public.gob_ccs_consumo_upc_mensual_id_seq TO anon, authenticated, service_role;
