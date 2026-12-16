-- ============================================================================
-- 105_doctor_params_portal_ai.sql
-- Campos estructurados y sanitizados por IA para la Cartilla del Portal del Paciente
-- ============================================================================

ALTER TABLE public.contact_center_doctor_parameters
    ADD COLUMN IF NOT EXISTS portal_public_card JSONB DEFAULT NULL,
    ADD COLUMN IF NOT EXISTS portal_source_hash TEXT DEFAULT NULL,
    ADD COLUMN IF NOT EXISTS portal_public_updated_at TIMESTAMPTZ DEFAULT NULL;
