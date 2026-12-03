-- ============================================================================
-- 089_rename_user_nvera_to_nsena.sql
-- Cambia usuario 'nvera' -> 'nsena' y nombre 'Nicolas Vera' -> 'Nicolás Sena'
-- en todas las tablas de autenticación, permisos, telemetría y auditoría,
-- preservando intactos contraseña, MFA, sesión activa y módulos asignados.
-- ============================================================================

DO $$
DECLARE
    v_uid UUID := '71fac51e-6e24-474a-84d8-f89e1c8007f9';
BEGIN
    -- 1. Cuenta principal de usuario
    UPDATE public.admqui_usuarios
    SET
        usuario = 'nsena',
        nombre = 'Nicolás Sena',
        iniciales = 'NS',
        updated_at = NOW()
    WHERE id = v_uid OR LOWER(usuario) = 'nvera';

    -- 2. Módulos y preferencias personalizadas del usuario
    UPDATE public.user_module_preferences
    SET
        usuario = 'nsena',
        updated_at = NOW()
    WHERE user_id = v_uid OR LOWER(usuario) = 'nvera';

    -- 3. Historial de uso de módulos y sesiones
    UPDATE public.user_module_usage
    SET usuario = 'nsena'
    WHERE user_id = v_uid OR LOWER(usuario) = 'nvera';

    UPDATE public.user_sessions
    SET usuario = 'nsena'
    WHERE user_id = v_uid OR LOWER(usuario) = 'nvera';

    -- 4. Auditoría del sistema
    UPDATE public.audit_log
    SET
        usuario = 'nsena',
        nombre = 'Nicolás Sena'
    WHERE user_id = v_uid
       OR LOWER(usuario) = 'nvera'
       OR LOWER(COALESCE(nombre, '')) IN ('nicolas vera', 'nicolás vera');

    -- 5. Tablas operativas por si registró movimientos con su nombre o usuario anterior
    UPDATE public.whatsapp_messages
    SET sender_name = CASE
        WHEN LOWER(sender_name) = 'nvera@sanatorioargentino.com.ar' THEN 'nsena@sanatorioargentino.com.ar'
        WHEN LOWER(sender_name) = 'nvera' THEN 'nsena'
        ELSE 'Nicolás Sena'
    END
    WHERE LOWER(COALESCE(sender_name, '')) IN ('nvera', 'nvera@sanatorioargentino.com.ar', 'nicolas vera', 'nicolás vera');

    UPDATE public.garantias_historial
    SET usuario = 'Nicolás Sena'
    WHERE LOWER(COALESCE(usuario, '')) IN ('nvera', 'nicolas vera', 'nicolás vera');

    UPDATE public.altas_administrativas
    SET carrito_traspaso_por = 'Nicolás Sena'
    WHERE LOWER(COALESCE(carrito_traspaso_por, '')) IN ('nvera', 'nicolas vera', 'nicolás vera');

    UPDATE public.altas_administrativas
    SET traspasada_por = 'Nicolás Sena'
    WHERE LOWER(COALESCE(traspasada_por, '')) IN ('nvera', 'nicolas vera', 'nicolás vera');

    UPDATE public.altas_administrativas
    SET devuelta_por = 'Nicolás Sena'
    WHERE LOWER(COALESCE(devuelta_por, '')) IN ('nvera', 'nicolas vera', 'nicolás vera');
END $$;

-- 6. Incluir usuario, nombre e iniciales en el heartbeat para refrescar sesiones abiertas en vivo
CREATE OR REPLACE FUNCTION public.heartbeat_and_verify_user_session(
    p_user_id uuid,
    p_session_token text DEFAULT NULL::text,
    p_device_token text DEFAULT NULL::text,
    p_device_label text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
    v_user RECORD;
    v_is_same_pc BOOLEAN := FALSE;
BEGIN
    SELECT *
    INTO v_user
    FROM public.admqui_usuarios
    WHERE id = p_user_id;

    IF NOT FOUND OR COALESCE(v_user.activo, TRUE) = FALSE THEN
        RETURN jsonb_build_object(
            'active', FALSE,
            'status', 'account_disabled',
            'rol', v_user.rol
        );
    END IF;

    IF p_session_token IS NULL OR LENGTH(TRIM(p_session_token)) < 12 OR v_user.active_session_token IS NULL THEN
        RETURN jsonb_build_object(
            'active', FALSE,
            'status', 'invalid_session',
            'rol', v_user.rol
        );
    END IF;

    IF COALESCE(TRIM(p_device_label), '') = 'Recepciones Web' AND v_user.active_session_token = p_session_token THEN
        UPDATE public.admqui_usuarios
        SET active_session_heartbeat = NOW()
        WHERE id = p_user_id;

        RETURN jsonb_build_object(
            'active', TRUE,
            'status', 'ok',
            'session_token', v_user.active_session_token,
            'usuario', v_user.usuario,
            'nombre', v_user.nombre,
            'iniciales', v_user.iniciales,
            'rol', v_user.rol,
            'must_change_password', COALESCE(v_user.must_change_password, FALSE),
            'mfa_enabled', COALESCE(v_user.mfa_enabled, FALSE)
        );
    END IF;

    IF (p_device_token IS NOT NULL
        AND LENGTH(TRIM(p_device_token)) >= 15
        AND v_user.active_device_token IS NOT NULL
        AND v_user.active_device_token = p_device_token) THEN
        v_is_same_pc := TRUE;
    END IF;

    IF v_user.active_session_token = p_session_token OR v_is_same_pc THEN
        UPDATE public.admqui_usuarios
        SET active_session_heartbeat = NOW(),
            active_device_label = COALESCE(NULLIF(TRIM(p_device_label), ''), active_device_label)
        WHERE id = p_user_id;

        RETURN jsonb_build_object(
            'active', TRUE,
            'status', 'ok',
            'session_token', v_user.active_session_token,
            'usuario', v_user.usuario,
            'nombre', v_user.nombre,
            'iniciales', v_user.iniciales,
            'rol', v_user.rol,
            'must_change_password', COALESCE(v_user.must_change_password, FALSE),
            'mfa_enabled', COALESCE(v_user.mfa_enabled, FALSE)
        );
    END IF;

    RETURN jsonb_build_object(
        'active', TRUE,
        'status', 'displaced',
        'other_device_label', COALESCE(v_user.active_device_label, 'Otra PC / Dispositivo'),
        'other_started_at', v_user.active_session_started_at,
        'other_last_heartbeat', v_user.active_session_heartbeat,
        'rol', v_user.rol
    );
END;
$function$;
