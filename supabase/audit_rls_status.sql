-- =====================================================================================
-- SCRIPT DE AUDITORÍA RLS (SOLO LECTURA — NO MODIFICA NINGÚN DATO)
-- Ejecutar en Supabase SQL Editor ANTES y DESPUÉS de aplicar la Migración 077.
-- =====================================================================================

-- 1. Tablas en `public` con RLS DESACTIVADO (DEBE DAR 0 FILAS tras Migración 077)
SELECT
    schemaname,
    tablename,
    rowsecurity AS rls_habilitado
FROM pg_tables
WHERE schemaname = 'public'
  AND rowsecurity = FALSE
ORDER BY tablename;

-- 2. Políticas abiertas peligrosas (`USING (true)` o `WITH CHECK (true)` en SELECT/UPDATE/DELETE/ALL)
--    (Solo deberían aparecer los INSERT controlados de `admqui_solicitudes_usuarios` y `system_outage_reports`)
SELECT
    tablename,
    policyname,
    cmd,
    roles,
    qual,
    with_check
FROM pg_policies
WHERE schemaname = 'public'
  AND (
      TRIM(COALESCE(qual, '')) IN ('true', '(true)')
      OR TRIM(COALESCE(with_check, '')) IN ('true', '(true)')
  )
ORDER BY tablename, cmd;

-- 3. Resumen general de cobertura RLS en `public`
SELECT
    COUNT(*) AS total_tablas_public,
    COUNT(*) FILTER (WHERE rowsecurity = TRUE) AS tablas_con_rls,
    COUNT(*) FILTER (WHERE rowsecurity = FALSE) AS tablas_sin_rls
FROM pg_tables
WHERE schemaname = 'public';

-- 4. Verificar si `is_valid_admqui_session()` todavía tiene bypass por Origin/Referer
SELECT
    proname,
    (pg_get_functiondef(oid) ILIKE '%v_origin%') AS tiene_bypass_origin
FROM pg_proc
WHERE pronamespace = 'public'::regnamespace
  AND proname = 'is_valid_admqui_session';
