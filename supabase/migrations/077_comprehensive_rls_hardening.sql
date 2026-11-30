-- =====================================================================================
-- MIGRACIÓN 077: BLINDAJE MASIVO DE RLS EN TODO EL ESQUEMA PUBLIC (CERO-IMPACTO)
-- Fecha: 2026-11-30
-- Objetivo:
--   1. Garantizar que el 100% de las tablas del esquema `public` tengan
--      ROW LEVEL SECURITY habilitado (eliminando cualquier tabla nueva o legada
--      con RLS desactivado).
--   2. Eliminar TODAS las políticas permisivas abiertas (`USING (true)` / `WITH CHECK (true)`)
--      que permiten acceso o CRUD libre con la `anon_key` pública.
--   3. Separar tablas de telemetría/SALUS/Gobernanza (que solo escribe `sync-server`
--      con `service_role`) en políticas `FOR SELECT` únicamente, impidiendo INSERT/UPDATE/DELETE
--      desde navegadores incluso con sesión válida.
--   4. Preservar el 100% de la operación actual de ADM-QUI, Gobernanza, Contact Center,
--      Realtime, Portales de Laboratorio, Tótem /turno y solicitudes públicas de alta.
--   5. Endurecer `admqui_usuarios` (protección de columnas sensibles) y
--      `admqui_solicitudes_usuarios` (solo INSERT público para solicitar alta).
--
-- NOTA DE SEGURIDAD (FASE SIGUIENTE - MIGRACIÓN 078):
--   Esta migración mantiene `public.is_valid_admqui_session()` compatible con
--   las apps satélite actuales para garantizar 0% de interrupción. Una vez verificadas
--   las vistas públicas (/turno, /recepcion/equipo/:id, /lab/:slug y recepciones.vercel.app)
--   con tokens reales o RPCs mínimas, ejecutar la Migración 078 para remover el fallback
--   por `Origin/Referer`.
-- =====================================================================================

-- -------------------------------------------------------------------------------------
-- 1. REFORZAR PROTECCIÓN DE COLUMNAS SENSIBLES EN admqui_usuarios
-- -------------------------------------------------------------------------------------
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = 'admqui_usuarios') THEN
        REVOKE SELECT ON public.admqui_usuarios FROM anon, authenticated;
        GRANT SELECT (
            id, usuario, nombre, iniciales, email, telefono_whatsapp, rol, activo,
            must_change_password, password_changed_at, mfa_enabled, mfa_method,
            ultimo_login, created_at, updated_at, avatar_url, dni, area_sector, cargo,
            datos_contacto_confirmados, datos_contacto_confirmados_at
        ) ON public.admqui_usuarios TO anon, authenticated;

        -- Impedir DELETE directo sobre usuarios desde clientes web
        REVOKE DELETE ON public.admqui_usuarios FROM anon, authenticated;
    END IF;
END;
$$;

-- -------------------------------------------------------------------------------------
-- 2. BARRIDO DINÁMICO SOBRE EL 100% DE LAS TABLAS DE `public`
-- -------------------------------------------------------------------------------------
DO $$
DECLARE
    v_tbl RECORD;
    v_pol RECORD;
    v_is_readonly_telemetry BOOLEAN;
    v_is_special_public_insert BOOLEAN;

    -- Tablas con prefijo gob_/salus_/calidad_ que SÍ son editables desde el frontend
    v_frontend_writable_telemetry TEXT[] := ARRAY[
        'salus_sync_requests',
        'gob_internacion_camas_config',
        'gob_internacion_inquilinos',
        'gob_reuniones_informes',
        'gob_reuniones_objetivos',
        'gob_reuniones_revision'
    ];

    -- Tablas que requieren política especial (INSERT público controlado, lectura solo con sesión)
    v_special_insert_tables TEXT[] := ARRAY[
        'admqui_solicitudes_usuarios',
        'system_outage_reports'
    ];
BEGIN
    FOR v_tbl IN
        SELECT tablename
        FROM pg_tables
        WHERE schemaname = 'public'
          -- Excluir tablas internas de extensiones si existieran
          AND tablename NOT IN ('spatial_ref_sys', 'schema_migrations')
        ORDER BY tablename
    LOOP
        -- A. Activar RLS obligatoriamente en la tabla
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', v_tbl.tablename);

        -- B. Eliminar TODAS las políticas previas (incluyendo USING (true) / abiertas a anon)
        FOR v_pol IN
            SELECT policyname
            FROM pg_policies
            WHERE schemaname = 'public'
              AND tablename = v_tbl.tablename
        LOOP
            EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', v_pol.policyname, v_tbl.tablename);
        END LOOP;

        -- C. Clasificar el tipo de tabla
        v_is_special_public_insert := v_tbl.tablename = ANY(v_special_insert_tables);

        v_is_readonly_telemetry := (
            (
                v_tbl.tablename LIKE 'gob_%'
                OR v_tbl.tablename LIKE 'calidad_%'
                OR v_tbl.tablename LIKE 'salus_%'
                OR v_tbl.tablename LIKE 'guardia_%'
                OR v_tbl.tablename IN (
                    'hospital_de_dia_actividad',
                    'internado_seguimiento_clinico_resumen',
                    'contact_center_daily_metrics',
                    'contact_center_ai_usage_logs'
                )
            )
            AND NOT (v_tbl.tablename = ANY(v_frontend_writable_telemetry))
        );

        -- D. Aplicar políticas estrictas según clasificación
        IF v_tbl.tablename = 'admqui_usuarios' THEN
            -- Usuarios: lectura/actualización solo con sesión válida (columnas secretas ya revocadas arriba)
            EXECUTE format(
                'CREATE POLICY %I ON public.%I FOR ALL USING ((SELECT public.is_valid_admqui_session())) WITH CHECK ((SELECT public.is_valid_admqui_session()))',
                'rls_admqui_session_' || v_tbl.tablename,
                v_tbl.tablename
            );

        ELSIF v_is_special_public_insert THEN
            -- Solicitudes de alta y reportes de caída: permiten INSERT desde Login/Simon,
            -- pero SELECT/UPDATE/DELETE requieren sesión autenticada válida.
            EXECUTE format(
                'CREATE POLICY %I ON public.%I FOR INSERT WITH CHECK (true)',
                'rls_public_insert_' || v_tbl.tablename,
                v_tbl.tablename
            );
            EXECUTE format(
                'CREATE POLICY %I ON public.%I FOR SELECT USING ((SELECT public.is_valid_admqui_session()))',
                'rls_session_select_' || v_tbl.tablename,
                v_tbl.tablename
            );
            EXECUTE format(
                'CREATE POLICY %I ON public.%I FOR UPDATE USING ((SELECT public.is_valid_admqui_session())) WITH CHECK ((SELECT public.is_valid_admqui_session()))',
                'rls_session_update_' || v_tbl.tablename,
                v_tbl.tablename
            );
            EXECUTE format(
                'CREATE POLICY %I ON public.%I FOR DELETE USING ((SELECT public.is_valid_admqui_session()))',
                'rls_session_delete_' || v_tbl.tablename,
                v_tbl.tablename
            );

        ELSIF v_is_readonly_telemetry THEN
            -- Telemetría SALUS / Gobernanza: SOLO LECTURA desde navegador con sesión válida.
            -- sync-server y Edge Functions siguen escribiendo sin restricciones vía service_role.
            EXECUTE format(
                'CREATE POLICY %I ON public.%I FOR SELECT USING ((SELECT public.is_valid_admqui_session()))',
                'rls_readonly_session_' || v_tbl.tablename,
                v_tbl.tablename
            );

        ELSE
            -- Tablas operativas y clínicas estándar: CRUD solo con sesión válida.
            EXECUTE format(
                'CREATE POLICY %I ON public.%I FOR ALL USING ((SELECT public.is_valid_admqui_session())) WITH CHECK ((SELECT public.is_valid_admqui_session()))',
                'rls_admqui_session_' || v_tbl.tablename,
                v_tbl.tablename
            );
        END IF;
    END LOOP;
END;
$$;

-- -------------------------------------------------------------------------------------
-- 3. ACTUALIZAR CACHÉ DE POSTGREST
-- -------------------------------------------------------------------------------------
NOTIFY pgrst, 'reload schema';
