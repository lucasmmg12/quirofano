-- ============================================================================
-- 095_portal_paciente_core.sql
-- Portal del Paciente — Sanatorio Argentino (Arquitectura Standalone-Ready)
-- Prefijo exclusivo `portal_*` + Ciberseguridad Zero Trust (RLS DENY ALL)
-- Cumplimiento Ley 26.529 (Historia Clínica) y Ley 25.326 (Datos Personales)
-- ============================================================================

-- 1. Cuentas de pacientes titulares
CREATE TABLE IF NOT EXISTS public.portal_accounts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    dni TEXT NOT NULL UNIQUE,
    id_paciente_salus BIGINT NULL,
    nhc TEXT NULL,
    nombre_completo TEXT NOT NULL,
    telefono_verificado TEXT NULL,
    email TEXT NULL,
    obra_social TEXT NULL,
    fecha_nacimiento TEXT NULL,
    grupo_sanguineo TEXT NULL,
    alergias_declaradas TEXT NULL,
    medicacion_habitual TEXT NULL,
    contacto_emergencia_nombre TEXT NULL,
    contacto_emergencia_tel TEXT NULL,
    estado TEXT NOT NULL DEFAULT 'active' CHECK (estado IN ('active', 'suspended')),
    last_login_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Códigos OTP (hash SHA-256, TTL 5 min, máx 3 intentos)
CREATE TABLE IF NOT EXISTS public.portal_otp_codes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    dni TEXT NOT NULL,
    purpose TEXT NOT NULL DEFAULT 'login' CHECK (purpose IN ('login', 'family_consent')),
    code_hash TEXT NOT NULL,
    target_phone TEXT NULL,
    metadata JSONB NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    max_attempts INTEGER NOT NULL DEFAULT 3,
    expires_at TIMESTAMPTZ NOT NULL,
    consumed_at TIMESTAMPTZ NULL,
    ip_hash TEXT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_portal_otp_dni_created ON public.portal_otp_codes (dni, created_at DESC);

-- 3. Sesiones activas (token opaco 256-bit hasheado en SHA-256)
CREATE TABLE IF NOT EXISTS public.portal_sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    account_id UUID NOT NULL REFERENCES public.portal_accounts(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    device_label TEXT NULL,
    ip_hash TEXT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    revoked_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_portal_sessions_account ON public.portal_sessions (account_id, revoked_at);

-- 4. Núcleo Familiar (vínculos con permisos granulares y verificación)
CREATE TABLE IF NOT EXISTS public.portal_family_links (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    titular_account_id UUID NOT NULL REFERENCES public.portal_accounts(id) ON DELETE CASCADE,
    familiar_dni TEXT NOT NULL,
    familiar_nombre TEXT NOT NULL,
    familiar_id_salus BIGINT NULL,
    familiar_nhc TEXT NULL,
    familiar_obra_social TEXT NULL,
    familiar_fecha_nacimiento TEXT NULL,
    parentesco TEXT NOT NULL,
    es_menor BOOLEAN NOT NULL DEFAULT false,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'verified', 'revoked')),
    can_turnos BOOLEAN NOT NULL DEFAULT true,
    can_estudios BOOLEAN NOT NULL DEFAULT true,
    can_hc BOOLEAN NOT NULL DEFAULT true,
    verified_via TEXT NULL,
    verified_at TIMESTAMPTZ NULL,
    revoked_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (titular_account_id, familiar_dni)
);

-- 5. Modo Médico (QR / PIN temporal 30 min revocable + soporte FHIR R4 IPS)
CREATE TABLE IF NOT EXISTS public.portal_clinical_shares (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    account_id UUID NOT NULL REFERENCES public.portal_accounts(id) ON DELETE CASCADE,
    patient_dni TEXT NOT NULL,
    patient_nombre TEXT NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    pin_code TEXT NOT NULL,
    allow_fhir_export BOOLEAN NOT NULL DEFAULT true,
    expires_at TIMESTAMPTZ NOT NULL,
    revoked_at TIMESTAMPTZ NULL,
    view_count INTEGER NOT NULL DEFAULT 0,
    last_viewed_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_portal_shares_account ON public.portal_clinical_shares (account_id, created_at DESC);

-- 6. Check-in Digital
CREATE TABLE IF NOT EXISTS public.portal_checkins (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    account_id UUID NOT NULL REFERENCES public.portal_accounts(id) ON DELETE CASCADE,
    patient_dni TEXT NOT NULL,
    visit_ref TEXT NOT NULL,
    sede TEXT NULL,
    profesional TEXT NULL,
    fecha_turno TEXT NULL,
    hora_turno TEXT NULL,
    checked_in_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 7. Billetera de Órdenes Médicas y Autorizaciones
CREATE TABLE IF NOT EXISTS public.portal_orders_wallet (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    account_id UUID NOT NULL REFERENCES public.portal_accounts(id) ON DELETE CASCADE,
    patient_dni TEXT NOT NULL,
    titulo TEXT NOT NULL,
    obra_social TEXT NULL,
    profesional_solicitante TEXT NULL,
    estado TEXT NOT NULL DEFAULT 'en_revision' CHECK (estado IN ('en_revision', 'autorizada', 'requiere_info', 'utilizada')),
    notas TEXT NULL,
    archivo_path TEXT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 8. Interoperabilidad HL7 FHIR R4 (Clientes HIS + Consentimientos)
CREATE TABLE IF NOT EXISTS public.portal_fhir_clients (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    client_id TEXT NOT NULL UNIQUE,
    client_secret_hash TEXT NOT NULL,
    institution_name TEXT NOT NULL,
    allowed_scopes TEXT[] NOT NULL DEFAULT ARRAY['patient/$summary.read'],
    allowed_ips TEXT[] NULL,
    active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.portal_fhir_consents (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    patient_dni TEXT NOT NULL,
    fhir_client_id UUID NOT NULL REFERENCES public.portal_fhir_clients(id) ON DELETE CASCADE,
    scopes TEXT[] NOT NULL DEFAULT ARRAY['patient/$summary.read'],
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked', 'expired')),
    granted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ NULL,
    revoked_at TIMESTAMPTZ NULL
);

-- 9. Auditoría Forense Inmutable (append-only)
CREATE TABLE IF NOT EXISTS public.portal_audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    actor_type TEXT NOT NULL CHECK (actor_type IN ('patient', 'doctor_qr', 'fhir_client', 'system')),
    actor_ref TEXT NULL,
    patient_dni TEXT NULL,
    action TEXT NOT NULL,
    metadata JSONB NULL,
    ip_hash TEXT NULL,
    user_agent TEXT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_portal_audit_dni_time ON public.portal_audit_logs (patient_dni, created_at DESC);

-- ═══ ZERO TRUST RLS: DENY ALL para anon y authenticated ═══
-- Todo acceso ocurre exclusivamente a través de Edge Functions `portal-*` (service_role)
DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY[
        'portal_accounts',
        'portal_otp_codes',
        'portal_sessions',
        'portal_family_links',
        'portal_clinical_shares',
        'portal_checkins',
        'portal_orders_wallet',
        'portal_fhir_clients',
        'portal_fhir_consents',
        'portal_audit_logs'
    ]
    LOOP
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);
        EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated;', tbl);
    END LOOP;
END $$;
