-- =====================================================================================
-- MIGRACIÓN 077: BLINDAJE INTEGRAL DE RLS PARA TABLAS ADM-QUI Y GOBERNANZA (CERO-IMPACTO)
-- Fecha: 2026-11-30
-- Alcance:
--   Se aplica EXCLUSIVAMENTE a las tablas del ecosistema ADM-QUI / Gobernanza / SALUS /
--   Turnos / Recetas / Laboratorios / Contact Center, sin tocar tablas de otras apps
--   satélite que comparten el mismo proyecto Supabase (alq_*, hub_*, ch_*, enf_*,
--   fichadas_*, rrhh_*, calendar_*, auditorias*, programa_prevenir_leads, prode_*, etc.).
--
-- Acciones:
--   1. Habilita RLS en todas las tablas ADM-QUI que tenían rowsecurity = false
--      (incluyendo admqui_usuarios, altas_asignacion, asociaciones_*, calidad_*,
--      contact_center_quick_replies, crm_contacts, entregas_fichas_*, visitas_chequeo,
--      staging_nhc_sexo).
--   2. Elimina políticas abiertas USING (true) / WITH CHECK (true) en ~65 tablas ADM-QUI
--      (incluyendo recetas_electronicas, gob_ccs_*, gob_chequeo_*, gob_ggo_*,
--      gob_internacion_*, gob_reuniones_*, salus_*, audit_log, app_config, user_sessions,
--      laboratorios_*, consultas_guardia*, documentos, activos_*, turnos_*, etc.).
--   3. Tablas de telemetría SALUS / Gobernanza de solo-lectura quedan con política
--      FOR SELECT únicamente (impidiendo INSERT/UPDATE/DELETE desde el navegador;
--      sync-server sigue escribiendo vía service_role).
--   4. Tablas internas de staging (staging_nhc_sexo) quedan con RLS habilitado y SIN
--      política para anon/authenticated (acceso exclusivo service_role).
--   5. Protege columnas secretas de admqui_usuarios y revoca DELETE desde clientes web.
-- =====================================================================================

-- -------------------------------------------------------------------------------------
-- 1. PROTECCIÓN DE COLUMNAS SENSIBLES EN admqui_usuarios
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

        REVOKE DELETE ON public.admqui_usuarios FROM anon, authenticated;
    END IF;
END;
$$;

-- -------------------------------------------------------------------------------------
-- 2. BLINDAJE DE TABLAS ADM-QUI / GOBERNANZA / SALUS
-- -------------------------------------------------------------------------------------
DO $$
DECLARE
    v_table TEXT;
    v_pol RECORD;

    -- A. Tablas internas de staging (RLS ON, 0 acceso desde navegador, solo service_role)
    v_service_only_tables TEXT[] := ARRAY[
        'staging_nhc_sexo'
    ];

    -- B. Tablas de telemetría SALUS / Gobernanza (SOLO LECTURA desde navegador con sesión;
    --    sync-server y Edge Functions escriben con service_role)
    v_readonly_telemetry_tables TEXT[] := ARRAY[
        'calidad_admisiones_camas_historial',
        'calidad_admisiones_ocupacion',
        'calidad_censo_camas_uci',
        'calidad_ocupacion_diaria',
        'calidad_pacientes_diagnosticos',
        'calidad_peticiones_pruebas',
        'calidad_peticiones_resumen_gobernanza',
        'calidad_peticiones_resumen_origen',
        'calidad_uci_admisiones',
        'calidad_uci_kinesiologia',
        'contact_center_ai_usage_logs',
        'contact_center_daily_metrics',
        'gob_ccs_compras_detalle',
        'gob_ccs_mensual_agg',
        'gob_ccs_pedidos_internos',
        'gob_ccs_sectores_articulos_mensual',
        'gob_ccs_sectores_derivaciones_mensual',
        'gob_ccs_stock_actual',
        'gob_chequeo_mensual',
        'gob_chequeo_resumen',
        'gob_ggo_franjas_tiempos',
        'gob_ggo_quirofano_tiempos',
        'gob_ggo_resumen_mensual',
        'gob_guardia_admisiones_paola',
        'gob_guardia_ocupacion_diaria_box',
        'gob_internacion_admisiones',
        'gob_internacion_mensual_agg',
        'guardia_admisiones_clinicas_resumen',
        'guardia_cirugias_conversion',
        'guardia_consultas_tiempos',
        'guardia_epicrisis_altas',
        'guardia_franjas_tiempos',
        'guardia_indicadores_resumen',
        'guardia_triage_pacientes',
        'hospital_de_dia_actividad',
        'internado_seguimiento_clinico_resumen',
        'metricas_visitas_sf',
        'salus_sync_server_status',
        'salus_turnos_conversion',
        'salus_visitas',
        'salus_visitas_canales',
        'salus_visitas_historico',
        'visitas_chequeo',
        'visitas_sede'
    ];

    -- C. Tablas operativas / clínicas editables desde el frontend (FOR ALL con sesión válida)
    v_session_rw_tables TEXT[] := ARRAY[
        'activos_documentos',
        'activos_equipos',
        'activos_intervenciones',
        'activos_sedes',
        'admqui_usuarios',
        'altas_asignacion',
        'app_config',
        'asociaciones_cirugias',
        'asociaciones_constancias',
        'audit_log',
        'beto_interactions',
        'beto_memory',
        'consultas_guardia',
        'consultas_guardia_recibidas',
        'consultas_guardia_recibidas_diarias',
        'consultas_imports',
        'contact_center_quick_replies',
        'crm_contacts',
        'documento_categorias',
        'documentos',
        'encuestas_preventivos',
        'entregas_fichas_admisiones',
        'entregas_fichas_detalle',
        'gob_internacion_camas_config',
        'gob_internacion_inquilinos',
        'gob_reuniones_informes',
        'gob_reuniones_objetivos',
        'gob_reuniones_revision',
        'laboratorios_anatomia_patologica',
        'laboratorios_audit_log',
        'laboratorios_constancias',
        'nomenclador',
        'patients',
        'pedidos_modulos',
        'recepciones_visitas',
        'recetas_electronicas',
        'salus_sync_requests',
        'scheduled_checkups',
        'system_alerts',
        'turnos_activos_pacientes',
        'turnos_atencion',
        'turnos_boxes',
        'turnos_boxes_horarios',
        'turnos_cola',
        'turnos_config',
        'turnos_contador',
        'user_module_preferences',
        'user_module_usage',
        'user_sessions'
    ];

    -- D. Tablas con INSERT público controlado (solicitudes de alta y reporte de fallas)
    v_public_insert_tables TEXT[] := ARRAY[
        'admqui_solicitudes_usuarios',
        'system_outage_reports'
    ];
BEGIN
    -- A. Service-only (RLS ON, sin políticas para anon/authenticated)
    FOREACH v_table IN ARRAY v_service_only_tables LOOP
        IF EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = v_table) THEN
            EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', v_table);
            FOR v_pol IN SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = v_table LOOP
                EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', v_pol.policyname, v_table);
            END LOOP;
        END IF;
    END LOOP;

    -- B. Solo lectura desde navegador con sesión válida
    FOREACH v_table IN ARRAY v_readonly_telemetry_tables LOOP
        IF EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = v_table) THEN
            EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', v_table);
            FOR v_pol IN SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = v_table LOOP
                EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', v_pol.policyname, v_table);
            END LOOP;
            EXECUTE format(
                'CREATE POLICY %I ON public.%I FOR SELECT USING ((SELECT public.is_valid_admqui_session()))',
                'rls_readonly_session_' || v_table,
                v_table
            );
        END IF;
    END LOOP;

    -- C. Lectura y escritura con sesión válida
    FOREACH v_table IN ARRAY v_session_rw_tables LOOP
        IF EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = v_table) THEN
            EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', v_table);
            FOR v_pol IN SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = v_table LOOP
                EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', v_pol.policyname, v_table);
            END LOOP;
            EXECUTE format(
                'CREATE POLICY %I ON public.%I FOR ALL USING ((SELECT public.is_valid_admqui_session())) WITH CHECK ((SELECT public.is_valid_admqui_session()))',
                'rls_admqui_session_' || v_table,
                v_table
            );
        END IF;
    END LOOP;

    -- D. INSERT público controlado + SELECT/UPDATE/DELETE con sesión válida
    FOREACH v_table IN ARRAY v_public_insert_tables LOOP
        IF EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = v_table) THEN
            EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', v_table);
            FOR v_pol IN SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = v_table LOOP
                EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', v_pol.policyname, v_table);
            END LOOP;
            EXECUTE format(
                'CREATE POLICY %I ON public.%I FOR INSERT WITH CHECK (true)',
                'rls_public_insert_' || v_table,
                v_table
            );
            EXECUTE format(
                'CREATE POLICY %I ON public.%I FOR SELECT USING ((SELECT public.is_valid_admqui_session()))',
                'rls_session_select_' || v_table,
                v_table
            );
            EXECUTE format(
                'CREATE POLICY %I ON public.%I FOR UPDATE USING ((SELECT public.is_valid_admqui_session())) WITH CHECK ((SELECT public.is_valid_admqui_session()))',
                'rls_session_update_' || v_table,
                v_table
            );
            EXECUTE format(
                'CREATE POLICY %I ON public.%I FOR DELETE USING ((SELECT public.is_valid_admqui_session()))',
                'rls_session_delete_' || v_table,
                v_table
            );
        END IF;
    END LOOP;
END;
$$;

NOTIFY pgrst, 'reload schema';
