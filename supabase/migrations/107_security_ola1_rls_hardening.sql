-- =====================================================================================
-- MIGRACIÓN 107: HARDENING DE CIBERSEGURIDAD OLA 1 (RLS CON SESIÓN ADM-QUI)
-- Fecha: 2026-12-18
-- Alcance:
--   Cierra políticas abiertas (USING true para anon) en las tablas recientes de
--   Auditoría de Historias Clínicas (PHI) y Gobernanza de Datos (Traumatología,
--   Cardiología e Indicadores por Sector), exigiendo public.is_valid_admqui_session().
--   - sync-server sigue escribiendo vía service_role (bypasses RLS).
--   - El frontend ADM-QUI envía x-session-token automáticamente vía src/lib/supabase.js.
--   - NO toca tablas de aplicaciones satélite (hub_*, alq_*, enf_*, fichadas_*).
-- =====================================================================================

DO $$
DECLARE
    v_table TEXT;
    v_pol RECORD;

    -- Solo lectura desde navegador con sesión válida (sync-server escribe con service_role)
    v_readonly_tables TEXT[] := ARRAY[
        'gob_servicio_produccion_mensual',
        'gob_indicadores_salus_mensual',
        'gob_sectores_catalogo'
    ];

    -- Lectura y escritura desde navegador con sesión válida
    v_rw_tables TEXT[] := ARRAY[
        'hc_salus_auditoria',
        'gob_servicio_franjas_config'
    ];
BEGIN
    FOREACH v_table IN ARRAY v_readonly_tables LOOP
        IF EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = v_table) THEN
            EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', v_table);
            FOR v_pol IN SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = v_table LOOP
                EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', v_pol.policyname, v_table);
            END LOOP;
            EXECUTE format(
                'CREATE POLICY %I ON public.%I FOR SELECT TO anon, authenticated USING ((SELECT public.is_valid_admqui_session()))',
                'rls_readonly_session_' || v_table,
                v_table
            );
        END IF;
    END LOOP;

    FOREACH v_table IN ARRAY v_rw_tables LOOP
        IF EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = v_table) THEN
            EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', v_table);
            FOR v_pol IN SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = v_table LOOP
                EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', v_pol.policyname, v_table);
            END LOOP;
            EXECUTE format(
                'CREATE POLICY %I ON public.%I FOR ALL TO anon, authenticated USING ((SELECT public.is_valid_admqui_session())) WITH CHECK ((SELECT public.is_valid_admqui_session()))',
                'rls_admqui_session_' || v_table,
                v_table
            );
        END IF;
    END LOOP;
END;
$$;

NOTIFY pgrst, 'reload schema';
