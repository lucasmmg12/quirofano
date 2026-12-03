-- 090_compras_familias_salus.sql
-- Incorpora la jerarquía oficial de SALUS (FM_Secciones -> FM_Familias -> FM_Subfamilias)
-- a todas las tablas y funciones analíticas de Compras, Consumo y Stock.

ALTER TABLE public.gob_ccs_stock_actual
    ADD COLUMN IF NOT EXISTS seccion text DEFAULT 'Sin clasificar',
    ADD COLUMN IF NOT EXISTS subfamilia text DEFAULT 'Sin clasificar';

ALTER TABLE public.gob_ccs_compras_detalle
    ADD COLUMN IF NOT EXISTS seccion text DEFAULT 'Sin clasificar',
    ADD COLUMN IF NOT EXISTS familia text DEFAULT 'Sin clasificar',
    ADD COLUMN IF NOT EXISTS subfamilia text DEFAULT 'Sin clasificar';

ALTER TABLE public.gob_ccs_sectores_articulos_mensual
    ADD COLUMN IF NOT EXISTS seccion text DEFAULT 'Sin clasificar',
    ADD COLUMN IF NOT EXISTS familia text DEFAULT 'Sin clasificar',
    ADD COLUMN IF NOT EXISTS subfamilia text DEFAULT 'Sin clasificar';

ALTER TABLE public.gob_ccs_consumo_upc_mensual
    ADD COLUMN IF NOT EXISTS familia text DEFAULT 'Sin clasificar',
    ADD COLUMN IF NOT EXISTS subfamilia text DEFAULT 'Sin clasificar';

CREATE INDEX IF NOT EXISTS idx_gob_ccs_compras_detalle_familia ON public.gob_ccs_compras_detalle (familia);
CREATE INDEX IF NOT EXISTS idx_gob_ccs_stock_actual_familia ON public.gob_ccs_stock_actual (familia);
CREATE INDEX IF NOT EXISTS idx_gob_ccs_sectores_art_familia ON public.gob_ccs_sectores_articulos_mensual (familia);
CREATE INDEX IF NOT EXISTS idx_gob_ccs_consumo_upc_familia ON public.gob_ccs_consumo_upc_mensual (familia);

-- Reemplazar funciones RPC existentes para devolver y filtrar por Sección / Familia / Subfamilia
DROP FUNCTION IF EXISTS public.get_gob_ccs_articulos_compras(integer, integer, boolean);
DROP FUNCTION IF EXISTS public.get_gob_ccs_articulos_compras(integer, integer, boolean, text, text);

CREATE OR REPLACE FUNCTION public.get_gob_ccs_articulos_compras(
    p_desde_ym integer,
    p_hasta_ym integer,
    p_solo_clinicos boolean DEFAULT false,
    p_familia text DEFAULT NULL,
    p_seccion text DEFAULT NULL
)
RETURNS TABLE(
    id_articulo integer,
    articulo text,
    seccion text,
    familia text,
    subfamilia text,
    proveedores_count bigint,
    cantidad numeric,
    importe_total numeric,
    precio_prom_periodo numeric,
    precio_min_hist numeric,
    precio_max_hist numeric,
    variacion_pct numeric
)
LANGUAGE sql
STABLE
AS $function$
    WITH periodo AS (
        SELECT
            c.id_articulo,
            MAX(c.articulo) AS articulo,
            COALESCE(MAX(NULLIF(c.seccion, '')), 'Sin clasificar') AS seccion,
            COALESCE(MAX(NULLIF(c.familia, '')), 'Sin clasificar') AS familia,
            COALESCE(MAX(NULLIF(c.subfamilia, '')), 'Sin clasificar') AS subfamilia,
            COUNT(DISTINCT c.id_proveedor)::BIGINT AS proveedores_count,
            SUM(c.cantidad) AS cantidad,
            SUM(c.importe_total) AS importe_total,
            CASE WHEN SUM(c.cantidad) > 0 THEN SUM(c.importe_total) / SUM(c.cantidad) ELSE AVG(c.precio_prom) END AS precio_prom_periodo
        FROM public.gob_ccs_compras_detalle c
        WHERE c.ym >= p_desde_ym AND c.ym <= p_hasta_ym
          AND (NOT p_solo_clinicos OR c.grupo_almacen IN ('CENTRAL', 'CLINICO'))
          AND (p_seccion IS NULL OR p_seccion = '' OR p_seccion = 'TODAS' OR c.seccion = p_seccion)
          AND (p_familia IS NULL OR p_familia = '' OR p_familia = 'TODAS' OR c.familia = p_familia)
        GROUP BY c.id_articulo
    ),
    hist AS (
        SELECT
            c.id_articulo,
            MIN(NULLIF(c.precio_min, 0)) AS precio_min_hist,
            MAX(c.precio_max) AS precio_max_hist
        FROM public.gob_ccs_compras_detalle c
        WHERE c.precio_prom > 0
        GROUP BY c.id_articulo
    )
    SELECT
        p.id_articulo,
        p.articulo,
        p.seccion,
        p.familia,
        p.subfamilia,
        p.proveedores_count,
        ROUND(p.cantidad::NUMERIC, 2) AS cantidad,
        ROUND(p.importe_total::NUMERIC, 2) AS importe_total,
        ROUND(COALESCE(p.precio_prom_periodo, 0)::NUMERIC, 2) AS precio_prom_periodo,
        ROUND(COALESCE(h.precio_min_hist, 0)::NUMERIC, 2) AS precio_min_hist,
        ROUND(COALESCE(h.precio_max_hist, 0)::NUMERIC, 2) AS precio_max_hist,
        CASE
            WHEN COALESCE(h.precio_min_hist, 0) > 0 THEN
                ROUND(((p.precio_prom_periodo - h.precio_min_hist) / h.precio_min_hist * 100)::NUMERIC, 1)
            ELSE 0
        END AS variacion_pct
    FROM periodo p
    LEFT JOIN hist h ON h.id_articulo = p.id_articulo
    ORDER BY p.importe_total DESC
    LIMIT 1500;
$function$;

DROP FUNCTION IF EXISTS public.get_gob_ccs_proveedores(integer, integer, boolean);
DROP FUNCTION IF EXISTS public.get_gob_ccs_proveedores(integer, integer, boolean, text, text);

CREATE OR REPLACE FUNCTION public.get_gob_ccs_proveedores(
    p_desde_ym integer,
    p_hasta_ym integer,
    p_solo_clinicos boolean DEFAULT false,
    p_familia text DEFAULT NULL,
    p_seccion text DEFAULT NULL
)
RETURNS TABLE(
    id_proveedor integer,
    proveedor text,
    remitos bigint,
    articulos_unicos bigint,
    familias_unicas bigint,
    unidades numeric,
    importe_total numeric
)
LANGUAGE sql
STABLE
AS $function$
    SELECT
        c.id_proveedor,
        c.proveedor,
        SUM(c.remitos)::BIGINT AS remitos,
        COUNT(DISTINCT c.id_articulo)::BIGINT AS articulos_unicos,
        COUNT(DISTINCT c.familia)::BIGINT AS familias_unicas,
        ROUND(SUM(c.cantidad)::NUMERIC, 2) AS unidades,
        ROUND(SUM(c.importe_total)::NUMERIC, 2) AS importe_total
    FROM public.gob_ccs_compras_detalle c
    WHERE c.ym >= p_desde_ym AND c.ym <= p_hasta_ym
      AND (NOT p_solo_clinicos OR c.grupo_almacen IN ('CENTRAL', 'CLINICO'))
      AND (p_seccion IS NULL OR p_seccion = '' OR p_seccion = 'TODAS' OR c.seccion = p_seccion)
      AND (p_familia IS NULL OR p_familia = '' OR p_familia = 'TODAS' OR c.familia = p_familia)
    GROUP BY c.id_proveedor, c.proveedor
    ORDER BY importe_total DESC
    LIMIT 200;
$function$;

DROP FUNCTION IF EXISTS public.get_gob_ccs_derivaciones_articulos(integer, integer, text);
DROP FUNCTION IF EXISTS public.get_gob_ccs_derivaciones_articulos(integer, integer, text, text, text);

CREATE OR REPLACE FUNCTION public.get_gob_ccs_derivaciones_articulos(
    p_desde_ym integer,
    p_hasta_ym integer,
    p_sector text DEFAULT NULL::text,
    p_familia text DEFAULT NULL::text,
    p_seccion text DEFAULT NULL::text
)
RETURNS TABLE(
    id_articulo integer,
    articulo text,
    seccion text,
    familia text,
    subfamilia text,
    sector text,
    pedidos_count bigint,
    unidades_pedidas numeric,
    traspasos_count bigint,
    unidades_derivadas numeric,
    importe_derivado numeric
)
LANGUAGE sql
STABLE
AS $function$
    SELECT
        a.id_articulo,
        MAX(a.articulo) AS articulo,
        COALESCE(MAX(NULLIF(a.seccion, '')), 'Sin clasificar') AS seccion,
        COALESCE(MAX(NULLIF(a.familia, '')), 'Sin clasificar') AS familia,
        COALESCE(MAX(NULLIF(a.subfamilia, '')), 'Sin clasificar') AS subfamilia,
        COALESCE(p_sector, 'TODOS LOS SECTORES') AS sector,
        SUM(a.pedidos_count)::BIGINT AS pedidos_count,
        ROUND(SUM(a.unidades_pedidas)::NUMERIC, 2) AS unidades_pedidas,
        SUM(a.traspasos_count)::BIGINT AS traspasos_count,
        ROUND(SUM(a.unidades_derivadas)::NUMERIC, 2) AS unidades_derivadas,
        ROUND(SUM(a.importe_derivado)::NUMERIC, 2) AS importe_derivado
    FROM public.gob_ccs_sectores_articulos_mensual a
    WHERE a.ym >= p_desde_ym AND a.ym <= p_hasta_ym
      AND (p_sector IS NULL OR p_sector = '' OR p_sector = 'TODOS' OR a.sector = p_sector)
      AND (p_seccion IS NULL OR p_seccion = '' OR p_seccion = 'TODAS' OR a.seccion = p_seccion)
      AND (p_familia IS NULL OR p_familia = '' OR p_familia = 'TODAS' OR a.familia = p_familia)
    GROUP BY a.id_articulo
    ORDER BY importe_derivado DESC, unidades_derivadas DESC, unidades_pedidas DESC
    LIMIT 1000;
$function$;

CREATE OR REPLACE FUNCTION public.get_gob_ccs_familias_compras(
    p_desde_ym integer,
    p_hasta_ym integer,
    p_solo_clinicos boolean DEFAULT false
)
RETURNS TABLE(
    seccion text,
    familia text,
    subfamilia text,
    articulos_unicos bigint,
    proveedores_unicos bigint,
    remitos bigint,
    unidades numeric,
    importe_total numeric
)
LANGUAGE sql
STABLE
AS $function$
    SELECT
        COALESCE(NULLIF(c.seccion, ''), 'Sin clasificar') AS seccion,
        COALESCE(NULLIF(c.familia, ''), 'Sin clasificar') AS familia,
        COALESCE(NULLIF(c.subfamilia, ''), 'Sin clasificar') AS subfamilia,
        COUNT(DISTINCT c.id_articulo)::BIGINT AS articulos_unicos,
        COUNT(DISTINCT c.id_proveedor)::BIGINT AS proveedores_unicos,
        SUM(c.remitos)::BIGINT AS remitos,
        ROUND(SUM(c.cantidad)::NUMERIC, 2) AS unidades,
        ROUND(SUM(c.importe_total)::NUMERIC, 2) AS importe_total
    FROM public.gob_ccs_compras_detalle c
    WHERE c.ym >= p_desde_ym AND c.ym <= p_hasta_ym
      AND (NOT p_solo_clinicos OR c.grupo_almacen IN ('CENTRAL', 'CLINICO'))
    GROUP BY
        COALESCE(NULLIF(c.seccion, ''), 'Sin clasificar'),
        COALESCE(NULLIF(c.familia, ''), 'Sin clasificar'),
        COALESCE(NULLIF(c.subfamilia, ''), 'Sin clasificar')
    ORDER BY importe_total DESC;
$function$;

GRANT EXECUTE ON FUNCTION public.get_gob_ccs_articulos_compras(integer, integer, boolean, text, text) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_gob_ccs_proveedores(integer, integer, boolean, text, text) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_gob_ccs_derivaciones_articulos(integer, integer, text, text, text) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_gob_ccs_familias_compras(integer, integer, boolean) TO anon, authenticated, service_role;
