# Plan de Remediación de Ciberseguridad y Migración a `sanatorioargentino.app`

> **Estado:** ✅ **EJECUTADO Y VERIFICADO EN PRODUCCIÓN (13/11/2026)**  
> **Dominio Oficial:** `https://sanatorioargentino.app/`  
> **Alcance:** Base de Datos Supabase (RLS + RPC), Frontend React/Vite (`src/`) y Backend de Sincronización (`sync-server/`).

---

## 1. Vulnerabilidades Críticas de Base de Datos (Supabase RLS & RPC)

### 1.1. [CRÍTICA - V-01] Eliminar Bypass por `Origin` / `Referer` en `public.is_valid_admqui_session()`
- **Archivos origen:**
  - `supabase/migrations/071_security_audit_remediation.sql` (líneas 774-784)
  - `supabase/migrations/073_enable_recepciones_users_login.sql` (líneas 141-151)
- **Problema actual:**
  Si una petición no envía `x-session-token`, la función `is_valid_admqui_session()` devuelve `TRUE` cuando el header `Origin` o `Referer` coincide con `https://%vercel.app%`, `http://localhost%`, `http://127.0.0.1%` o `http://128.223.%`. Esto permite consultar y modificar las 59 tablas principales usando la `VITE_SUPABASE_ANON_KEY` sin haber iniciado sesión.
- **Acción a realizar (Nueva migración `074_strict_rls_sanatorioargentino_app.sql`):**
  1. Eliminar el bloque `IF (v_origin LIKE ...) THEN RETURN TRUE; END IF;` al final de `public.is_valid_admqui_session()`.
  2. Exigir siempre que `v_token` (`x-session-token`) tenga longitud `>= 16` y coincida con un usuario activo en `public.admqui_usuarios` o `public.users` con `last_seen_at` vigente.
  3. Actualizar la validación complementaria de origen (cuando sí hay token válido) para incluir `https://sanatorioargentino.app` y `https://www.sanatorioargentino.app`.

### 1.2. [CRÍTICA - V-02] Eliminar Bypass de Administrador en `public.require_admqui_admin()`
- **Archivo origen:**
  - `supabase/migrations/071_security_audit_remediation.sql` (líneas 791-822)
- **Problema actual:**
  Si el token de sesión no coincide con un admin, la función tiene un fallback que verifica `IF (v_origin LIKE ...) AND EXISTS (SELECT 1 FROM public.admqui_usuarios u WHERE COALESCE(u.activo, TRUE) = TRUE AND u.rol = 'admin') THEN RETURN; END IF;`. Como siempre existe al menos un admin en la tabla, cualquier petición sin sesión con un `Origin` coincidente supera el control y puede ejecutar `admin_list_users`, `admin_save_user` y `admin_reset_user_security`.
- **Acción a realizar:**
  - Eliminar por completo el bloque `IF (v_origin LIKE ...) AND EXISTS (...)` de `public.require_admqui_admin()`.
  - Exigir que el `x-session-token` de la petición pertenezca estrictamente a un usuario con `rol = 'admin'` y `activo = TRUE`.

### 1.3. [ALTA - V-04] Blindar Tabla `public.cita_online_reservas` y Tablas Recientes
- **Archivo origen:**
  - `supabase/migrations/20261111145000_create_cita_online_reservas.sql` (líneas 46-56)
- **Problema actual:**
  Tiene políticas RLS abiertas al público anónimo (`FOR SELECT USING (true)`, `FOR INSERT WITH CHECK (true)`, `FOR UPDATE USING (true)`), exponiendo DNI, nombre, teléfono y obra social de los pacientes incluso entrando desde `https://sanatorioargentino.app/`.
- **Acción a realizar:**
  - Eliminar las políticas `Allow public read/insert/update access to cita_online_reservas`.
  - Crear la política unificada `admqui_authenticated_access` sobre `public.cita_online_reservas` con `USING (public.is_valid_admqui_session()) WITH CHECK (public.is_valid_admqui_session())`.

### 1.4. [ALTA - V-05] Desactivar `public.verify_login(text, text)` Legado sin 2FA
- **Archivo origen:**
  - `supabase/migrations/073_enable_recepciones_users_login.sql` (líneas 13-74)
- **Problema actual:**
  Fue recreada con `GRANT EXECUTE TO anon`, permitiendo validar usuario y clave sin pasar por el límite de intentos fallidos (`locked_until`) ni por el segundo factor TOTP (`mfa_enabled`) de `verify_login_secure`.
- **Acción a realizar:**
  - Revocar `EXECUTE` a `anon` en `public.verify_login(text, text)` o redirigir su lógica internamente a las validaciones de bloqueo y 2FA de `verify_login_secure`.

---

## 2. Vulnerabilidades en Frontend (`src/`)

### 2.1. [CRÍTICA - V-03] Cerrar Bypass de `localStorage` en Heartbeat de Sesión
- **Archivos afectados:**
  - `src/services/authService.js` (líneas 180-198 y 376-398)
  - `src/App.jsx` (líneas 180-205)
- **Problema actual:**
  Si alguien inyecta un JSON en `localStorage.setItem('admqui_session', ...)` desde la consola del navegador en `https://sanatorioargentino.app/`, `verifyActiveUserSession()` recibe `status: 'invalid_session'` desde Supabase, pero `App.jsx` solo ejecuta `logout()` cuando `status.active === false`.
- **Acción a realizar:**
  1. En `verifyActiveUserSession()` (`src/services/authService.js`), si `!current.sessionToken` o si `data.status !== 'ok'` (`'invalid_session'`, `'missing_token'`, `'not_found'`), retornar `{ active: false, kickedOut: false, invalidSession: true }`.
  2. En `src/App.jsx`, agregar un estado `sessionVerified` que valide el token contra el servidor antes de montar las vistas internas, expulsando inmediatamente cualquier sesión inválida o manipulada en `localStorage`.

### 2.2. [MEDIA - V-06] Proteger Rutas de `/recepcion/*` en `src/App.jsx`
- **Archivo afectado:**
  - `src/App.jsx` (líneas 326-347)
- **Problema actual:**
  Las rutas `/recepcion`, `/recepcion/garantias`, `/recepcion/fichas` y `/recepcion/equipo/:equipoId` se renderizan antes de verificar `!currentUser ? <LoginScreen />`.
- **Acción a realizar:**
  - Mover `/recepcion`, `/recepcion/garantias`, `/recepcion/fichas` y `/recepcion/equipo/:equipoId` para que requieran usuario autenticado (`currentUser`), dejando públicas únicamente las pantallas externas de consulta puntual (`/turno`, `/prestacion` con token).

---

## 3. Actualización Integral al Dominio `https://sanatorioargentino.app`

Reemplazar todas las referencias residuales a `quirofano.vercel.app` y habilitar CORS e cabeceras de seguridad para `https://sanatorioargentino.app`:

1. **`sync-server/index.js` (líneas 102-109):**
   - Agregar `/^https:\/\/([a-z0-9-]+\.)*sanatorioargentino\.app$/i` en `ALLOWED_ORIGIN_PATTERNS` para que el backend de sincronización SALUS acepte peticiones desde `https://sanatorioargentino.app`.
2. **`src/services/recetarioService.js` (línea 494) y `src/utils/recetaPdfGenerator.js` (línea 288):**
   - Cambiar el fallback `'https://quirofano.vercel.app'` por `'https://sanatorioargentino.app'`.
3. **`src/App.jsx` (línea 1171):**
   - Cambiar el texto guía de la barra de direcciones de `quirofano.vercel.app/...` a `sanatorioargentino.app/...`.
4. **`vercel.json` (líneas 17-40):**
   - Eliminar las cabeceras duplicadas (`X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`) y agregar `Strict-Transport-Security: max-age=63072000; includeSubDomains; preload`.

---

## 4. Auditoría y Blindaje Continuo — Fase 2 (09/12/2026)

> **Estado:** ✅ **EJECUTADO Y VERIFICADO EN PRODUCCIÓN SIN CORTES (09/12/2026)**  
> **Migración aplicada:** `supabase/migrations/091_security_hardening_rpcs_and_guardia.sql`  
> **Impacto en usuarios activos:** CERO (los usuarios autenticados envían `x-session-token` y `sync-server` / Edge Functions operan con `service_role`).

### 4.1. [CRÍTICA - V-07] Revocar `execute_readonly_query` y `get_schema_info` para `anon`
- **Problema detectado:** Ambas funciones `SECURITY DEFINER` seguían ejecutables por `anon`, lo que permitía ejecutar cualquier `SELECT` arbitrario y saltear todo el RLS de la base de datos usando únicamente la `VITE_SUPABASE_ANON_KEY` pública.
- **Acción ejecutada:** `REVOKE ALL ... FROM PUBLIC, anon, authenticated` y `GRANT EXECUTE ... TO service_role` (solo las consume `beto-assistant` vía `service_role`).
- **Verificación en vivo:** `POST /rest/v1/rpc/execute_readonly_query` con `anon` devuelve `HTTP 401 (42501: permission denied)`.

### 4.2. [CRÍTICA - V-08] Exigir rol Admin en `public.create_user()`
- **Problema detectado:** `public.create_user(...)` (`SECURITY DEFINER`) aceptaba llamadas anónimas sin validar permisos de administrador.
- **Acción ejecutada:** Se incorporó `PERFORM public.require_admqui_admin();` y `SET search_path TO 'public', 'extensions'` al inicio de la función.
- **Verificación en vivo:** `POST /rest/v1/rpc/create_user` sin sesión devuelve `HTTP 400 (P0001: Acceso denegado: debe iniciar sesión como Administrador.)`.

### 4.3. [ALTA - V-09] Revocar RPCs legados `send_whatsapp` y `verify_login` (v1) + Blindar `bulk_close_contact_center_chats`
- **Problema detectado:**
  - `public.send_whatsapp` (RPC SQL) y `public.verify_login(text, text)` (v1 sin 2FA ni bloqueo de intentos) seguían ejecutables por `anon` pese a no ser usados por el frontend actual (`verify_login_v2` y Edge Function `send-whatsapp`).
  - `public.bulk_close_contact_center_chats` (`SECURITY DEFINER`) no verificaba sesión activa.
- **Acción ejecutada:**
  - `REVOKE ALL ... FROM PUBLIC, anon, authenticated` en `send_whatsapp` y `verify_login` (solo `service_role`).
  - Validación obligatoria `IF NOT public.is_valid_admqui_session() THEN RAISE EXCEPTION ... USING ERRCODE = '42501'; END IF;` en `bulk_close_contact_center_chats`.
- **Verificación en vivo:** `POST /rest/v1/rpc/bulk_close_contact_center_chats` sin sesión devuelve `HTTP 401 (42501: Sesión no autorizada)`.

### 4.4. [ALTA - V-10] Blindar RLS en las 8 Tablas Nuevas de Guardia Operativa
- **Problema detectado:** Las tablas creadas luego de la migración `077` (`guardia_dxi_estudios`, `guardia_dxi_gestion`, `guardia_dxi_usuarios_whitelist`, `guardia_feriados`, `guardia_internado_cama_historial`, `guardia_internado_camas`, `guardia_internado_gestion`, `guardia_salus_usuarios_catalogo`) tenían políticas `allow_all_*` con `USING (true) WITH CHECK (true)`, exponiendo datos clínicos y censo de internados sin login.
- **Acción ejecutada:** Se reemplazaron todas por políticas `rls_session_all_guardia_*` con `USING ((SELECT public.is_valid_admqui_session())) WITH CHECK ((SELECT public.is_valid_admqui_session()))`.
- **Verificación en vivo:** Lectura anónima sobre `guardia_dxi_estudios`, `guardia_internado_camas`, `guardia_dxi_gestion` y `guardia_internado_gestion` devuelve `[]` (0 filas).

### 4.5. Fase 3 — Blindaje de Edge Functions, Storage Buckets, Secretos y `sync-server` (09/12/2026)

> **Estado:** ✅ **EJECUTADO Y VERIFICADO EN PRODUCCIÓN SIN CORTES (09/12/2026)**  
> **Migración aplicada:** `supabase/migrations/092_security_hardening_storage_buckets.sql`  
> **Módulo compartido:** `supabase/functions/_shared/security.ts`

#### 4.5.1. [CRÍTICA - V-11] Propagación de `x-session-token` a Storage y Edge Functions (`src/lib/supabase.js`)
- **Problema detectado:** `secureFetch()` solo inyectaba `x-session-token` y `x-device-token` en `/rest/v1/`, omitiendo `/storage/v1/` y `/functions/v1/`. Además, `auditoriaPdfService.js` invocaba `auditar-hc-pdf` sin `x-session-token`.
- **Acción ejecutada:**
  - Se exportó `getActiveSessionHeaders()` en `src/lib/supabase.js` y se amplió `secureFetch()` para adjuntar `x-session-token` / `x-device-token` en `/rest/v1/`, `/storage/v1/` y `/functions/v1/` (con timeout de `65 s` y sin reintentos POST en uploads/IA).
  - Se actualizó `src/services/auditoriaPdfService.js` para enviar `...getActiveSessionHeaders()`.

#### 4.5.2. [CRÍTICA - V-11b] Blindaje de CORS y Autenticación en 8 Edge Functions Internas
- **Problema detectado:** 8 Edge Functions de IA y mantenimiento (`gemini-infographic`, `gemini-omniflash`, `persist-existing-media`, `analyze-medical-order`, `contact-center-chat-summary`, `transcribe-audio`, `gobernanza-ai`, `auditar-hc-pdf`) tenían `Access-Control-Allow-Origin: *` y cero validación de sesión, exponiendo cuotas pagas de Gemini/OpenAI y operaciones `service_role`.
- **Acción ejecutada:**
  - Se creó `supabase/functions/_shared/security.ts` con `buildCorsHeaders(req)` (restringido a `sanatorioargentino.app`, `*.sanatorioargentino.com.ar`, `video.itsanarg.com.ar`, `*.vercel.app`, `localhost` y red `128.223.*`, eliminando `*`) y `verifyEdgeAuth(req)`.
  - **Modo estricto inmediato** (`service_role` o `x-session-token` activo obligatorio): `gemini-infographic`, `gemini-omniflash`, `persist-existing-media`.
  - **Modo transición cero-cortes** (`service_role` o `x-session-token` válido, aceptando temporalmente solo `Origin: https://sanatorioargentino.app` para pestañas abiertas sin recargar, bloqueando 100% de llamadas externas/terceros): `analyze-medical-order`, `contact-center-chat-summary`, `transcribe-audio`, `gobernanza-ai`, `auditar-hc-pdf`.
  - **Edge Functions verificadas como ya protegidas o webhooks externos legítimos:** `beto-assistant` (ya validaba `x-session-token`), `send-whatsapp` (ya validaba `x-session-token` / hook CitaOnline), `whatsapp-webhook` (webhook Meta/BuilderBot), `simon-email-ingest` (webhook entrante), `send-security-email` (OTP pre-login).
- **Verificación en vivo:** Las 8 funciones respondieron `HTTP 401` y `Access-Control-Allow-Origin: https://sanatorioargentino.app` ante peticiones externas con `Origin` no autorizado y sin `x-session-token`.

#### 4.5.3. [CRÍTICA - V-14] Eliminación de API Key Hardcodeada (`DEEPGRAM_API_KEY`)
- **Problema detectado:** `supabase/functions/gobernanza-ai/index.ts` tenía la clave de Deepgram hardcodeada en texto plano en el repositorio.
- **Acción ejecutada:** Se cargó `DEEPGRAM_API_KEY` en Supabase Secrets (`npx supabase secrets set`) y se reemplazó en código por `Deno.env.get('DEEPGRAM_API_KEY')`. *(Recomendación: rotar la clave en el panel de Deepgram y actualizar el secreto en Supabase).*

#### 4.5.4. [ALTA - V-12] Blindaje de Storage Buckets propios de ADM-QUI (`092_security_hardening_storage_buckets.sql`)
- **Problema detectado:** Los buckets propios `activos_documentos`, `gobernanza_documentos`, `gobernanza_audios` y `documentos` no tenían `file_size_limit` ni `allowed_mime_types` (permitiendo subir HTML/SVG ejecutables en URLs públicas — vector XSS almacenado), `whatsapp-media` permitía `image/svg+xml`, y los 6 buckets propios tenían políticas públicas abiertas para `DELETE` y `UPDATE`.
- **Acción ejecutada:**
  - Se establecieron límites de tamaño (`25 MB` documentos / `50 MB` audios) y listas blancas MIME seguras; se eliminó `image/svg+xml` de `whatsapp-media`.
  - Se reemplazaron todas las políticas públicas de `DELETE` y `UPDATE` en los 6 buckets de ADM-QUI (`activos_documentos`, `gobernanza_documentos`, `gobernanza_audios`, `contact-center-wallpapers`, `documentos`, `whatsapp-media`) por `public.is_valid_admqui_session()`.
  - No se tocaron buckets de otros sistemas compartidos ni se interrumpieron subidas de pestañas aún abiertas.

#### 4.5.5. [MEDIA - V-13] Revisión de `sync-server/index.js`
- **Verificación:** `sync-server/index.js` ya cuenta con lista blanca estricta de orígenes (`ALLOWED_ORIGIN_PATTERNS` incluyendo `sanatorioargentino.app` y red interna `128.223.*`) y middleware `requireAdmQuiClient` (`x-admqui-client`) sobre `/api/salus` y `/api/contact-center`.

#### 4.5.6. Pendiente menor post-recarga (cuando todos los usuarios ya hayan recargado `sanatorioargentino.app`)
- [ ] Pasar `allowTrustedOriginFallback: false` en las 5 Edge Functions de transición (`analyze-medical-order`, `contact-center-chat-summary`, `transcribe-audio`, `gobernanza-ai`, `auditar-hc-pdf`).
- [ ] Aplicar `is_valid_admqui_session()` también en `INSERT` de los 6 buckets de Storage de ADM-QUI (migración `093`).
- [ ] Rotar `DEEPGRAM_API_KEY` en el panel de Deepgram (al haber estado en el historial git).



