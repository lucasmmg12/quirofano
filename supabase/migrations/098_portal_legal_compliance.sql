-- 098_portal_legal_compliance.sql
-- Cumplimiento estricto Ley 26.529 (Art. 13 y 14), Ley 25.326 (Art. 5, 7, 9, 10, 14-16),
-- Res. AAIP 240/2022 y Ley 27.706 para el Portal del Paciente de Sanatorio Argentino.

ALTER TABLE public.portal_accounts
    ADD COLUMN IF NOT EXISTS privacy_consent_version TEXT,
    ADD COLUMN IF NOT EXISTS privacy_consent_accepted_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS privacy_consent_ip_hash TEXT;

CREATE TABLE IF NOT EXISTS public.portal_legal_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    account_id UUID NOT NULL REFERENCES public.portal_accounts(id) ON DELETE CASCADE,
    patient_dni TEXT NOT NULL,
    request_type TEXT NOT NULL CHECK (request_type IN ('copia_hc_48h', 'rectificacion_arco', 'actualizacion_datos', 'consulta_privacidad')),
    ticket_code TEXT NOT NULL UNIQUE,
    detalle TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pendiente' CHECK (status IN ('pendiente', 'en_proceso', 'completada', 'rechazada')),
    due_at TIMESTAMPTZ,
    resolved_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_portal_legal_requests_account ON public.portal_legal_requests(account_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_portal_legal_requests_dni ON public.portal_legal_requests(patient_dni);

ALTER TABLE public.portal_legal_requests ENABLE ROW LEVEL SECURITY;

-- Zero Trust: acceso exclusivo mediante service_role desde Edge Functions
DROP POLICY IF EXISTS "deny_all_portal_legal_requests" ON public.portal_legal_requests;
CREATE POLICY "deny_all_portal_legal_requests"
    ON public.portal_legal_requests
    FOR ALL
    USING (false)
    WITH CHECK (false);
