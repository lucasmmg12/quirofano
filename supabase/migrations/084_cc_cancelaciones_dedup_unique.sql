-- 084_cc_cancelaciones_dedup_unique.sql
-- 1. Limpia duplicados en contact_center_cancelaciones (conservando primero 'procesado_salus' si ya fue gestionado, luego el más antiguo).
-- 2. Crea índice único en (dni, fecha_turno, hora_turno) para impedir duplicados definitivamente.

WITH ranked AS (
    SELECT
        id,
        ROW_NUMBER() OVER (
            PARTITION BY TRIM(COALESCE(dni, '')), fecha_turno, TRIM(COALESCE(hora_turno, ''))
            ORDER BY
                CASE WHEN estado = 'procesado_salus' THEN 0 WHEN estado = 'descartado' THEN 1 ELSE 2 END ASC,
                created_at ASC,
                id ASC
        ) AS rn
    FROM public.contact_center_cancelaciones
    WHERE dni IS NOT NULL AND fecha_turno IS NOT NULL AND hora_turno IS NOT NULL
)
DELETE FROM public.contact_center_cancelaciones
WHERE id IN (SELECT id FROM ranked WHERE rn > 1);

CREATE UNIQUE INDEX IF NOT EXISTS uq_cc_cancelaciones_dni_fecha_hora
ON public.contact_center_cancelaciones (dni, fecha_turno, hora_turno);
