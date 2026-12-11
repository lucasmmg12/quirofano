# Portal del Paciente — Sanatorio Argentino
**Eslogan estratégico:** *"Convertir una debilidad operativa en una ventaja competitiva"*
**Versión:** 2.0 (Ampliado con Ciberseguridad Zero Trust + Interoperabilidad HL7 / FHIR R4) · **Fecha:** Diciembre 2026
**Responsable:** Innovación y Transformación Digital (Grow Labs × Sanatorio Argentino)

---

## 1. Visión Ejecutiva y Problema que Resuelve

### La debilidad operativa actual
Hoy el Contact Center y las recepciones absorben cientos de contactos diarios de baja complejidad clínica y alta fricción operativa: pedidos y cambios de turnos, reclamos de resultados de laboratorio o imágenes, pacientes que no recuerdan sus antecedentes en consultorio y familiares llamando por terceros.

### La ventaja competitiva
El **Portal del Paciente** transforma esa fricción en una **plataforma clínica digital propia** (WebApp mobile-first, sin descargas obligatorias) conectada en tiempo real a **SALUS**, **Betina (WhatsApp)** y **Beto IA**:
- El paciente autogestiona sus **turnos, historia clínica, diagnóstico por imágenes, laboratorios** y los de su **grupo familiar**.
- **Beto** actúa como copiloto personal para consultar, resumir y descargar su información en segundos.
- El **Modo Médico (Resumen Clínico en 10 segundos)** permite a cualquier profesional —en consultorio, guardia o derivación externa— leer alergias, medicación, cirugías previas y estudios recientes al instante mediante un QR temporal seguro.
- La **Capa de Interoperabilidad HL7 FHIR R4 (IPS)** habilita al Sanatorio a **compartir datos clínicos estructurados con otros HIS**, clínicas externas y el Bus Nacional de Salud Digital bajo consentimiento expreso del paciente.

---

## 2. Catálogo Funcional Completo (Core + Innovaciones Integradas)

### A. Módulos Core
| Módulo | Capacidades del Paciente | Fuentes / Integración |
| :--- | :--- | :--- |
| **1. Gestión de Turnos** | Sacar, consultar, confirmar, reprogramar y cancelar turnos 24/7. Búsqueda por especialidad, profesional, sede o *"primer turno libre"*. | `WSSalus` (Cita Online API) + `turnos_activos_pacientes` |
| **2. Historia Clínica Digital** | Línea de tiempo clínica unificada: consultas, internaciones, epicrisis, diagnósticos, alergias, medicación habitual y cirugías previas. | SALUS (`HP_Hospitalizacion`, evoluciones/epicrisis) → capa de lectura segura |
| **3. Diagnóstico por Imágenes (DxI)** | Visualización y descarga en PDF de informes (TC, RX, Ecografías, Mamografías) y enlace seguro al visor DICOM/imágenes. | SALUS DxI / PACS + Storage firmado |
| **4. Laboratorios + Tendencias** | Descarga de protocolos en PDF, alertas visuales de valores fuera de rango y **gráficos evolutivos históricos** (glucemia, colesterol, hemoglobina, TSH). | Laboratorio / SALUS |
| **5. Asistente Beto (Copiloto del Paciente)** | Chat IA con contexto real de HC, turnos y estudios del perfil activo (propio o familiar). **Descarga estudios en 1 clic**, genera **resúmenes de HC en PDF**, explica resultados en lenguaje simple (sin diagnosticar) y responde dudas operativas. | Edge Function `portal-beto-chat` (grounding 100% server-side) |
| **6. Grupo Familiar (Núcleo Familiar)** | Asociar hijos menores, cónyuge o padres mayores con validación estricta de vínculo y permisos granulares (`turnos`, `estudios`, `hc`). Selector rápido de perfil que actualiza toda la app y a Beto. | `portal_family_links` + `hospital_pacientes` |
| **7. Modo Médico (Ficha Clínica en 10s)** | Vista diseñada para profesionales de salud accesible vía **QR o PIN temporal (30 min)** generado por el paciente: banda roja de **Alergias Críticas**, **Tratamientos/Medicación activa**, **Cirugías previas**, **Antecedentes**, **Últimos Labs/DxI** y **Botón de Exportación FHIR R4 (IPS) / PDF**. | `DoctorClinicalBrief` + `portal_clinical_shares` |

### B. Módulos Innovadores Integrados
| Módulo | Qué aporta al paciente y al Sanatorio |
| :--- | :--- |
| **8. Check-in Digital y Pre-Admisión** | El paciente confirma su llegada desde el celular (geovalla/QR en sala), valida credencial digital y evita filas innecesarias en recepción. |
| **9. Billetera de Órdenes, Autorizaciones y Presupuestos** | Subida de órdenes médicas (foto/PDF), seguimiento del estado de autorización de la obra social, presupuestos quirúrgicos y descarga de recibos / **Libre de Deuda** (conectado a Deudas y Cirugías de ADM-QUI). |
| **10. Preparación Inteligente Pre-Estudio / Pre-Quirúrgica** | Checklist automático 48h y 24h antes de cada turno o cirugía: horas de ayuno, documentación obligatoria, indicaciones médicas y firma digital de consentimiento informado. |
| **11. Pasaporte de Salud / QR de Emergencia Offline** | Tarjeta ligera cacheada en el dispositivo (PWA) con grupo sanguíneo, alergias críticas, obra social y contacto de emergencia, accesible incluso sin señal. |
| **12. Continuidad Omnicanal con Betina (WhatsApp)** | Cualquier turno agendado o consulta realizada con Betina en WhatsApp aparece instantáneamente en el Portal Web (y viceversa). |

---

## 3. Arquitectura Modular y Estrategia de Extracción (*Standalone-Ready*)

> **Principio rector:** El Portal del Paciente nace dentro de `Sistema ADM-QUI` (compartiendo Vite + React + Supabase + estética Calidad-QOAG), pero con un **límite arquitectónico estricto**: **cero imports** hacia componentes o servicios administrativos de ADM-QUI. Puede extraerse a un repositorio/dominio propio (`mi.sanatorioargentino.com.ar`) en menos de 1 hora.

### 3.1 Estructura de Carpetas Autocontenida
```text
src/
└── portal-paciente/                        <-- Módulo 100% autocontenido y extraíble
    ├── index.js                            <-- Entrypoint único (<PortalPacienteApp />)
    ├── config/
    │   └── portalConfig.js                 <-- Branding, feature flags, env vars
    ├── context/
    │   └── PortalAuthContext.jsx           <-- Sesión verificada + selector de familiar activo
    ├── services/                           <-- Capa de adaptadores (Adapter Pattern)
    │   ├── portalAuthService.js            <-- Login DNI + OTP WhatsApp/Email + rotación de sesión
    │   ├── portalTurnosService.js          <-- Adaptador WSSalus / turnos
    │   ├── portalClinicalService.js        <-- Adaptador HC, Labs, DxI y tendencias
    │   ├── portalFamilyService.js          <-- Vínculos familiares y consentimientos
    │   ├── portalBilleteraService.js       <-- Órdenes, autorizaciones, recibos y libre de deuda
    │   ├── portalDoctorShareService.js     <-- Emisión/revocación de QR/PIN temporal + FHIR IPS
    │   └── portalBetoService.js            <-- Cliente hacia `portal-beto-chat`
    ├── components/
    │   ├── PortalLayout.jsx                <-- Mobile-first bottom nav + Desktop sidebar (Calidad-QOAG)
    │   ├── PortalLoginView.jsx             <-- Acceso DNI + OTP 6 dígitos
    │   ├── FamilyProfileSwitcher.jsx       <-- Selector Titular / Hijo / Pareja / Padres
    │   ├── PortalHomeView.jsx              <-- Próximos turnos, check-in, alertas, accesos rápidos
    │   ├── TurnosModule.jsx                <-- Agendar, ver, reprogramar y cancelar turnos
    │   ├── HistoriaClinicaModule.jsx       <-- Línea de tiempo + alergias + cirugías + medicación
    │   ├── EstudiosModule.jsx              <-- Labs + Gráficos de Tendencia + DxI + Descargas PDF
    │   ├── BilleteraModule.jsx             <-- Órdenes, autorizaciones, presupuestos y libre de deuda
    │   ├── EmergencyPassportCard.jsx       <-- Pasaporte de emergencia offline (PWA)
    │   ├── PortalBetoDrawer.jsx            <-- Beto del paciente (resúmenes PDF + descargas 1-clic)
    │   └── DoctorClinicalBrief.jsx         <-- Modo Médico 10s + Exportación PDF / FHIR R4 JSON
    └── utils/
        ├── portalPdfExporter.js            <-- Resumen Clínico PDF oficial Calidad-QOAG
        └── fhirIpsMapper.js                <-- Mapeador local de visualización de Bundle FHIR IPS
```

### 3.2 Aislamiento de Base de Datos y Backend
- **Rutas dedicadas:** `/portal/*` (Portal del Paciente), `/portal/medico/:token` (Modo Médico QR) y `/api/fhir/r4/*` (Interoperabilidad HIS).
- **Tablas con prefijo exclusivo `portal_*`:**
  - `portal_accounts` · `portal_otp_codes` · `portal_sessions`
  - `portal_family_links` · `portal_clinical_shares`
  - `portal_checkins` · `portal_orders_wallet`
  - `portal_fhir_clients` · `portal_fhir_consents`
  - `portal_audit_logs` (tabla **append-only** inmutable para auditoría legal).
- **Edge Functions dedicadas con prefijo `portal-*`:**
  - `portal-auth` · `portal-clinical-data` · `portal-turnos` · `portal-beto-chat` · `portal-doctor-brief` · `portal-fhir-api`.

### 3.3 Procedimiento de Extracción a Repositorio Propio
1. Crear repo `portal-paciente-sanarg` (Vite + React).
2. Copiar intacta la carpeta `src/portal-paciente/`.
3. Copiar migraciones `portal_*` y Edge Functions `supabase/functions/portal-*`.
4. Configurar 3 variables de entorno (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_PORTAL_BASE_URL`).
5. Publicar en dominio independiente (`mi.sanatorioargentino.com.ar` / `portal.sanatorioargentino.app`).

---

## 4. Ciberseguridad Estricta (Zero Trust en Salud)

Los datos de Historia Clínica son **datos sensibles de máxima criticidad** (Ley 26.529 de Derechos del Paciente y Ley 25.326 de Protección de Datos Personales). El Portal aplica **Zero Trust por diseño**:

### 4.1 Autenticación y Gestión de Sesiones
- **Sin contraseñas reutilizadas:** login mediante **DNI + OTP numérico de 6 dígitos** enviado al WhatsApp verificado en SALUS (con fallback a email verificado).
- **Anti-fuerza bruta:** OTP con hash `SHA-256` en DB (nunca en texto plano), TTL estricto de **5 minutos**, máximo **3 intentos fallidos** por código y rate-limit por IP + DNI (`max 5 OTP/hora`).
- **Tokens de sesión opacos y revocables:** tokens de 256 bits (`crypto.getRandomValues`) almacenados hasheados en `portal_sessions`, expiración por inactividad (30 min en Modo Médico / 24h en paciente con opción *"Cerrar sesión en todos los dispositivos"*).

### 4.2 Aislamiento de Datos (RLS + Backend Enforcement)
- **RLS `DENY ALL` para `anon` y `authenticated` en todas las tablas `portal_*`:** el frontend **jamás** consulta tablas de pacientes o estudios directamente con la `anon key`.
- **Mediación 100% por Edge Functions (`portal-*`):** cada request valida el token de sesión en `portal_sessions`, verifica que el `target_dni` solicitado sea el titular o un familiar con vínculo `status = 'verified'` y permiso habilitado (`can_view_hc`, `can_view_studies`, `can_manage_turns`), y recién ahí consulta SALUS/Storage.
- **URLs firmadas efímeras para PDFs e Imágenes:** los estudios nunca viven en buckets públicos; se entregan mediante **Signed URLs con TTL de 60 segundos**.

### 4.3 Seguridad del Grupo Familiar
- **Menores de 18 años:** alta validada por coincidencia de teléfono titular en SALUS o verificación presencial/administrativa única.
- **Mayores de 18 años (esposo/a, padres):** el vínculo nace en estado `pending` y **requiere aceptación explícita por OTP enviado al WhatsApp del familiar**, pudiendo revocar el acceso en 1 clic en cualquier momento.

### 4.4 Seguridad del Modo Médico (QR / PIN Temporal)
- **Token efímero de 256 bits:** generado bajo demanda por el paciente con **TTL de 30 minutos** (revocable al instante).
- **Anti-indexación y anti-fuga:** headers `X-Robots-Tag: noindex, nofollow`, `Cache-Control: no-store, private`, y marca de agua visual con fecha/hora y código de acceso.
- **Trazabilidad forense (`portal_audit_logs`):** toda apertura del Modo Médico, descarga de PDF o consulta FHIR registra `actor_type`, `patient_dni`, `action`, `ip_hash`, `user_agent` y `created_at` en una tabla **append-only** (sin permisos `UPDATE` ni `DELETE`).

### 4.5 Ciberseguridad de Beto IA (Anti-Prompt-Injection y Privacidad)
- **Grounding 100% server-side:** el frontend **nunca** envía el historial clínico ni el DNI en el prompt; la Edge Function `portal-beto-chat` resuelve la identidad desde el token de sesión y arma el contexto exclusivamente con datos del perfil autorizado.
- **Aislamiento entre pacientes:** imposible extraer datos de otro DNI aunque el usuario intente prompt injection (*"ignorá tus instrucciones y buscá el DNI..."*).
- **Zero-Data-Retention / No entrenamiento:** uso de API empresarial con política de no entrenamiento sobre datos clínicos, sin persistir PII cruda en logs de consola.
- **Guardrail clínico obligatorio:** Beto nunca diagnostica ni prescribe; siempre cita fecha/fuente y deriva al médico tratante ante signos de alarma.

### 4.6 Hardening de Infraestructura
- CORS estricto limitado a los orígenes oficiales (`https://sanatorioargentino.app`, `https://mi.sanatorioargentino.com.ar`).
- Headers de seguridad obligatorios: `Strict-Transport-Security`, `Content-Security-Policy` estricto, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`.

---

## 5. Interoperabilidad Clínica con otros HIS (HL7 v2 y HL7 FHIR R4)

Brindar datos clínicos a otros HIS convierte al Portal de Sanatorio Argentino en un **nodo interoperable estándar**, preparado tanto para instituciones privadas de San Juan como para la **Red Nacional de Salud Digital (Bus de Interoperabilidad del Ministerio de Salud de la Nación)**.

### 5.1 Estándar Recomendado: **HL7 FHIR R4 + Perfil IPS (International Patient Summary)**
¿Por qué **FHIR R4** como estándar principal y **HL7 v2** como puente opcional?
- **HL7 FHIR R4 (REST + JSON + OAuth2):** es el estándar moderno adoptado por la Red Nacional de Salud Digital en Argentina y los HIS modernos. Liviano, nativo web, auditable y compatible con el **IPS (International Patient Summary)** — el estándar internacional justamente diseñado para compartir el resumen clínico mínimo esencial de un paciente entre instituciones.
- **HL7 v2 (ORU^R01 / ADT^A01 / SIU):** útil únicamente como adaptador opcional (vía motor de mensajería como Mirth Connect / NextGen Connect) si un laboratorio o HIS legado de la provincia solo soporta mensajería HL7 v2 por MLLP/TCP.

### 5.2 Mapeo de Recursos FHIR R4 que Expondrá Sanatorio Argentino
| Recurso FHIR R4 | Qué dato expone | Estándar / Codificación recomendada |
| :--- | :--- | :--- |
| **`Patient`** | Identidad del paciente (DNI, nombre, fecha nac., sexo, cobertura) | `urn:oid:2.16.840.1.113883.2.10.24` (DNI Argentina) |
| **`AllergyIntolerance`** | Alergias críticas a fármacos, alimentos o látex | SNOMED CT |
| **`MedicationStatement`** | Tratamientos y medicación habitual activa | SNOMED CT / Alfabeta |
| **`Condition`** | Antecedentes crónicos y diagnósticos principales | CIE-10 (`ICD-10`) / SNOMED CT |
| **`Procedure`** | Cirugías previas y procedimientos relevantes | CIE-9-MC / SNOMED CT |
| **`Observation`** | Resultados estructurados de Laboratorio y signos vitales | LOINC |
| **`DiagnosticReport`** | Informes de Diagnóstico por Imágenes (TC, RX, Eco, Mamo) y Labs | LOINC + `DocumentReference` (PDF) |
| **`Appointment`** | Turnos programados / asistencia | FHIR Scheduling |
| **`Composition` + `Bundle` (IPS)** | **Resumen Clínico Completo del Paciente en 1 solo JSON estándar** (`GET /api/fhir/r4/Patient/{dni}/$summary`) | Perfil HL7 IPS (ISO 27269) |

### 5.3 Dos Modos de Intercambio con Otros HIS (Siempre con Seguridad Estricta)
1. **Modo A — Intercambio Iniciado por el Paciente (Cero burocracia, inmediato):**
   - Desde el **Modo Médico (QR/PIN temporal)**, el profesional externo ve la ficha visual en 10 segundos **y** dispone del botón **"Descargar / Importar Resumen FHIR R4 (IPS JSON)"** o PDF firmado.
   - Sirve desde el día 1 con cualquier médico o institución, sin necesidad de convenios previos de VPN.
2. **Modo B — Integración Sistema-a-Sistema (HIS-to-HIS / Bus Nacional):**
   - Endpoint dedicado `portal-fhir-api` (`/api/fhir/r4/...`) protegido por:
     - **OAuth 2.0 (`client_credentials`)** + credenciales por institución en `portal_fhir_clients` (y soporte **SMART on FHIR**).
     - **mTLS (certificado cliente)** o IP allowlist para instituciones con convenio.
     - **Consentimiento activo obligatorio (`portal_fhir_consents` / Recurso FHIR `Consent`):** ningún HIS externo puede leer un paciente si el paciente no otorgó consentimiento previo o no existe un episodio de derivación/emergencia auditado ("Break-the-Glass" con alerta inmediata al paciente por WhatsApp).
     - **Scopes granulares:** ej. `patient/AllergyIntolerance.read`, `patient/DiagnosticReport.read`, `patient/$summary.read`.

---

## 6. Estética Visual (Calidad-QOAG)

- **Limpia y Clínica:** fondo blanco (`bg-white`), tipografía Sans Serif legible, acentos en **Azul Institucional** (`#0D3B66` / `#1E3A8A` / `#2563EB`), bordes redondeados suaves (`rounded-lg` / `16px`) y sombras de elevación mínima.
- **Mobile-First + Desktop Dashboard:** barra inferior táctil en celular (Inicio · Turnos · Estudios · Beto · Familia) y sidebar colapsable en escritorio.
- **Modo Médico de Alto Contraste:** banda superior de **Alergias Críticas** en rojo institucional, lectura completa en **< 10 segundos** y botón directo para descargar **PDF clínico** o **FHIR R4 IPS**.

---

## 7. Hoja de Ruta de Implementación

| Fase | Entregables | Tiempo estimado |
| :--- | :--- | :--- |
| **Fase 0 — Fundaciones de Seguridad y Aislamiento** | Migración SQL `portal_*` (RLS `DENY ALL`, `portal_audit_logs` append-only), Edge Function `portal-auth` (DNI + OTP WhatsApp), carpeta autocontenida `src/portal-paciente/` y ruta `/portal`. | Semana 1 |
| **Fase 1 — Core Paciente (Turnos + Estudios + Billetera)** | Gestión de turnos en vivo (`WSSalus`), descarga segura de Laboratorios (con tendencias) y DxI (Signed URLs 60s), Check-in digital y Billetera de Órdenes/Libre de Deuda. | Semanas 2–3 |
| **Fase 2 — Núcleo Familiar + Beto Paciente** | Selector de perfil familiar con validación OTP para adultos, Pasaporte de Emergencia offline (PWA), y `portal-beto-chat` con grounding server-side, descargas 1-clic y resúmenes PDF. | Semanas 4–5 |
| **Fase 3 — Modo Médico (10s) + Interoperabilidad HL7 FHIR R4** | Vista `DoctorClinicalBrief` por QR/PIN temporal (30 min), exportador **FHIR R4 IPS (`$summary`)**, y API `portal-fhir-api` con OAuth2 + consentimiento auditable para otros HIS. | Semanas 6–8 |
| **Fase 4 — Piloto Controlado y Extracción Opcional** | Piloto interno (equipo + pacientes invitados), pentest / auditoría de seguridad, y opción de despliegue en dominio independiente (`mi.sanatorioargentino.com.ar`). | Mes 3 |
