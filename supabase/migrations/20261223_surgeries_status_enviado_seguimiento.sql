-- ============================================================
-- 2026-12-23: Agregar estados 'enviado' (Mensaje Enviado) y
-- 'seguimiento' (Seguimiento Especial) al CHECK constraint de surgeries.status
-- ============================================================

ALTER TABLE public.surgeries DROP CONSTRAINT IF EXISTS surgeries_status_check;
ALTER TABLE public.surgeries ADD CONSTRAINT surgeries_status_check
    CHECK (status = ANY (ARRAY[
        'lila',
        'enviado',
        'amarillo',
        'seguimiento',
        'precaucion',
        'verde',
        'azul',
        'rojo',
        'fertilidad'
    ]));
