-- 097_portal_clinical_cache.sql
-- Caché segura (Zero Trust RLS DENY ALL) de snapshots en vivo desde SALUS (:2450)
-- para el Portal del Paciente, Modo Médico QR, Beto Paciente y HL7 FHIR R4 IPS.

CREATE TABLE IF NOT EXISTS public.portal_clinical_cache (
    dni TEXT PRIMARY KEY,
    payload JSONB NOT NULL,
    fetched_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.portal_clinical_cache ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.portal_clinical_cache FROM anon, authenticated;
