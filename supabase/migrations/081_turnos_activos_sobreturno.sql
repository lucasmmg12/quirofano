-- 081_turnos_activos_sobreturno.sql
-- Agrega detección de sobreturnos (doble validación SALUS: RestriccionesAgendas + histórico real HoraIniciReal)
-- y horario real de atención del profesional para informar con claridad al paciente por WhatsApp.

ALTER TABLE public.turnos_activos_pacientes
ADD COLUMN IF NOT EXISTS es_sobreturno BOOLEAN DEFAULT FALSE,
ADD COLUMN IF NOT EXISTS horario_atencion_real TEXT DEFAULT NULL;

COMMENT ON COLUMN public.turnos_activos_pacientes.es_sobreturno IS
  'TRUE cuando el turno fue confirmado como sobreturno (marca explícita Forzada/SOBRETURNO o doble validación: franja cerrada en SALUS + histórico real HoraIniciReal confirma que el médico no atiende en esa hora).';

COMMENT ON COLUMN public.turnos_activos_pacientes.horario_atencion_real IS
  'Franja horaria real de atención del profesional ese día (ej. "08:30 a 12:30 hs"), utilizada para orientar al paciente en caso de sobreturno.';

-- Actualizar RPC buscar_turnos_proximos para exponer es_sobreturno y horario_atencion_real al bot de WhatsApp
DROP FUNCTION IF EXISTS public.buscar_turnos_proximos(TEXT, TEXT);

CREATE OR REPLACE FUNCTION public.buscar_turnos_proximos(
    p_dni TEXT DEFAULT NULL,
    p_telefono TEXT DEFAULT NULL
)
RETURNS TABLE (
    id TEXT,
    dni VARCHAR,
    paciente_nombre TEXT,
    nhc VARCHAR,
    telefono VARCHAR,
    fecha DATE,
    hora VARCHAR,
    medico TEXT,
    especialidad TEXT,
    sede TEXT,
    obra_social TEXT,
    tipo_visita TEXT,
    motivo TEXT,
    tipo_agenda TEXT,
    origen VARCHAR,
    es_sobreturno BOOLEAN,
    horario_atencion_real TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
    v_clean_dni TEXT := NULL;
    v_clean_tel TEXT := NULL;
BEGIN
    IF p_dni IS NOT NULL AND length(trim(p_dni)) > 0 THEN
        v_clean_dni := regexp_replace(p_dni, '[^\d]', '', 'g');
    END IF;

    IF p_telefono IS NOT NULL AND length(trim(p_telefono)) > 0 THEN
        v_clean_tel := regexp_replace(p_telefono, '[^\d]', '', 'g');
        IF length(v_clean_tel) >= 7 THEN
            v_clean_tel := right(v_clean_tel, 8);
        END IF;
    END IF;

    RETURN QUERY
    SELECT 
        t.id,
        t.dni,
        t.paciente_nombre,
        t.nhc,
        t.telefono,
        t.fecha,
        t.hora,
        t.medico,
        t.especialidad,
        t.sede,
        t.obra_social,
        t.tipo_visita,
        t.motivo,
        t.tipo_agenda,
        t.origen,
        COALESCE(t.es_sobreturno, FALSE) AS es_sobreturno,
        t.horario_atencion_real
    FROM public.turnos_activos_pacientes t
    WHERE t.fecha >= CURRENT_DATE
      AND (
          (v_clean_dni IS NOT NULL AND length(v_clean_dni) >= 6 AND t.dni = v_clean_dni)
          OR
          (v_clean_dni IS NULL AND v_clean_tel IS NOT NULL AND (
              t.telefono ILIKE '%' || v_clean_tel || '%' OR
              t.telefono2 ILIKE '%' || v_clean_tel || '%'
          ))
      )
    ORDER BY t.fecha ASC, t.hora ASC
    LIMIT 10;
END;
$$;
