-- ============================================================================
-- 086_fix_cortes_mes_fecha_alta.sql
-- Propaga automáticamente fecha_alta y motivo_alta desde la admisión base SALUS
-- hacia sus registros hijos de Corte de Mes (-P1, -P2, etc.) y sanea el histórico.
-- ============================================================================

-- 1. Función reutilizable para sanear y propagar altas a hijos -P*
CREATE OR REPLACE FUNCTION public.propagar_altas_a_cortes_mes(p_base_admision TEXT DEFAULT NULL)
RETURNS INTEGER
LANGUAGE plpgsql
AS $$
DECLARE
    v_updated INTEGER := 0;
    v_cnt INTEGER := 0;
BEGIN
    -- A) Tramos intermedios (-P*) que YA tienen un tramo posterior creado en un mes siguiente:
    --    cerrarlos al último día de su propio mes para que no figuren como "Paciente internado".
    WITH intermedios AS (
        SELECT
            c.id,
            (date_trunc('month', c.fecha_ingreso::timestamp) + interval '1 month - 1 day')::date AS fin_mes
        FROM public.altas_administrativas c
        WHERE c.numero_admision ~ '-P[0-9]+$'
          AND c.fecha_alta IS NULL
          AND (p_base_admision IS NULL OR regexp_replace(c.numero_admision, '-P[0-9]+$', '') = p_base_admision)
          AND EXISTS (
              SELECT 1
              FROM public.altas_administrativas sig
              WHERE regexp_replace(sig.numero_admision, '-P[0-9]+$', '') = regexp_replace(c.numero_admision, '-P[0-9]+$', '')
                AND sig.numero_admision ~ '-P[0-9]+$'
                AND date_trunc('month', sig.fecha_ingreso::timestamp) > date_trunc('month', c.fecha_ingreso::timestamp)
          )
    )
    UPDATE public.altas_administrativas t
    SET
        fecha_alta = i.fin_mes,
        motivo_alta = COALESCE(t.motivo_alta, 'Corte de mes'),
        updated_at = now()
    FROM intermedios i
    WHERE t.id = i.id;

    GET DIAGNOSTICS v_cnt = ROW_COUNT;
    v_updated := v_updated + v_cnt;

    -- B) Tramos finales (-P*) cuyo padre SALUS ya tiene fecha_alta registrada:
    --    propagar la fecha_alta real, motivo_alta y control_adm_finalizado del padre.
    UPDATE public.altas_administrativas c
    SET
        fecha_alta = GREATEST(p.fecha_alta, c.fecha_ingreso),
        motivo_alta = COALESCE(c.motivo_alta, p.motivo_alta),
        control_adm_finalizado = COALESCE(p.control_adm_finalizado, c.control_adm_finalizado),
        updated_at = now()
    FROM public.altas_administrativas p
    WHERE c.numero_admision ~ '-P[0-9]+$'
      AND c.fecha_alta IS NULL
      AND p.numero_admision = regexp_replace(c.numero_admision, '-P[0-9]+$', '')
      AND p.fecha_alta IS NOT NULL
      AND (p_base_admision IS NULL OR p.numero_admision = p_base_admision);

    GET DIAGNOSTICS v_cnt = ROW_COUNT;
    v_updated := v_updated + v_cnt;

    RETURN v_updated;
END;
$$;

-- 2. Trigger automático al insertar o actualizar una admisión base con fecha_alta
CREATE OR REPLACE FUNCTION public.trg_fn_propagar_alta_padre_a_hijos()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    IF NEW.numero_admision !~ '-P[0-9]+$' AND NEW.fecha_alta IS NOT NULL THEN
        IF TG_OP = 'INSERT' OR OLD.fecha_alta IS DISTINCT FROM NEW.fecha_alta OR OLD.motivo_alta IS DISTINCT FROM NEW.motivo_alta THEN
            PERFORM public.propagar_altas_a_cortes_mes(NEW.numero_admision);
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_propagar_alta_padre_a_hijos ON public.altas_administrativas;
CREATE TRIGGER trg_propagar_alta_padre_a_hijos
AFTER INSERT OR UPDATE OF fecha_alta, motivo_alta, control_adm_finalizado
ON public.altas_administrativas
FOR EACH ROW
EXECUTE FUNCTION public.trg_fn_propagar_alta_padre_a_hijos();

-- 3. Ejecutar saneamiento retroactivo inmediato sobre toda la tabla
SELECT public.propagar_altas_a_cortes_mes(NULL) AS registros_saneados;
