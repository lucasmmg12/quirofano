-- =============================================================================
-- Migración 091: Blindaje de Seguridad (Fase 2 — 09/12/2026)
-- =============================================================================
-- Objetivo:
--   1. Revocar acceso anon/authenticated en RPCs SECURITY DEFINER de solo backend:
--      - public.execute_readonly_query(text)   (solo Beto Edge Function via service_role)
--      - public.get_schema_info()              (solo Beto Edge Function via service_role)
--      - public.send_whatsapp(text,text,text,text) (solo service_role)
--      - public.verify_login(text,text)        (legado v1 sin 2FA/bloqueo; frontend usa verify_login_v2)
--   2. Exigir validación de sesión/admin en RPCs SECURITY DEFINER usadas por frontend:
--      - public.create_user(...)                       -> require_admqui_admin()
--      - public.bulk_close_contact_center_chats(...)   -> is_valid_admqui_session()
--   3. Reemplazar políticas abiertas USING (true) en las 8 tablas de Guardia Operativa
--      creadas después de la migración 077 por public.is_valid_admqui_session().
--
-- Impacto operativo: CERO cortes para usuarios logueados (envían x-session-token)
-- y para sync-server / Edge Functions (usan service_role, que bypassea RLS).
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. Revocar EXECUTE a PUBLIC / anon / authenticated en RPCs solo-backend
-- -----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.execute_readonly_query(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.execute_readonly_query(text) TO service_role;

REVOKE ALL ON FUNCTION public.get_schema_info() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_schema_info() TO service_role;

REVOKE ALL ON FUNCTION public.send_whatsapp(text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.send_whatsapp(text, text, text, text) TO service_role;

REVOKE ALL ON FUNCTION public.verify_login(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.verify_login(text, text) TO service_role;

-- -----------------------------------------------------------------------------
-- 2. Blindar create_user() -> solo administradores autenticados
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_user(
    p_usuario text,
    p_nombre text,
    p_password text,
    p_iniciales text DEFAULT NULL::text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
    new_id UUID;
BEGIN
    PERFORM public.require_admqui_admin();

    INSERT INTO public.admqui_usuarios (usuario, nombre, password_hash, iniciales)
    VALUES (
        LOWER(TRIM(p_usuario)),
        TRIM(p_nombre),
        crypt(p_password, gen_salt('bf')),
        COALESCE(p_iniciales, UPPER(LEFT(TRIM(p_nombre), 1)))
    )
    RETURNING id INTO new_id;
    RETURN new_id;
END;
$function$;

-- -----------------------------------------------------------------------------
-- 3. Blindar bulk_close_contact_center_chats() -> solo sesión activa válida
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.bulk_close_contact_center_chats(
    p_phones text[],
    p_reason text,
    p_agent_id text DEFAULT NULL::text,
    p_agent_name text DEFAULT NULL::text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
    IF NOT public.is_valid_admqui_session() THEN
        RAISE EXCEPTION 'Sesión no autorizada para cierre masivo de chats'
            USING ERRCODE = '42501';
    END IF;

    UPDATE public.contact_center_conversations
    SET status = 'archivado',
        resolution_reason = p_reason,
        closed_at = NOW(),
        closed_by_agent_id = p_agent_id,
        closed_by_agent_name = p_agent_name,
        assigned_agent_id = NULL,
        assigned_agent_name = NULL,
        bot_active = true,
        bot_stage = 'inicio',
        updated_at = NOW()
    WHERE phone = ANY(p_phones);
END;
$function$;

-- -----------------------------------------------------------------------------
-- 4. Blindar RLS en las 8 tablas de Guardia Operativa (reemplazar USING (true))
-- -----------------------------------------------------------------------------
DO $$
DECLARE
    v_tbl text;
    v_tables text[] := ARRAY[
        'guardia_dxi_estudios',
        'guardia_dxi_gestion',
        'guardia_dxi_usuarios_whitelist',
        'guardia_feriados',
        'guardia_internado_cama_historial',
        'guardia_internado_camas',
        'guardia_internado_gestion',
        'guardia_salus_usuarios_catalogo'
    ];
BEGIN
    FOREACH v_tbl IN ARRAY v_tables LOOP
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', v_tbl);
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', 'allow_all_' || v_tbl, v_tbl);
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', 'rls_session_all_' || v_tbl, v_tbl);
        EXECUTE format(
            'CREATE POLICY %I ON public.%I FOR ALL TO public USING ((SELECT public.is_valid_admqui_session())) WITH CHECK ((SELECT public.is_valid_admqui_session()));',
            'rls_session_all_' || v_tbl,
            v_tbl
        );
    END LOOP;
END $$;

COMMIT;
