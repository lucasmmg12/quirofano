-- ============================================================================
-- 088_contact_center_quick_replies_soft_delete.sql
-- Permite a los agentes eliminar de forma persistente cualquier plantilla /
-- respuesta rápida del Contact Center (incluyendo las precargadas por defecto),
-- tanto a nivel personal ('me') como institucional ('all').
-- ============================================================================

ALTER TABLE public.contact_center_quick_replies
    ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN NOT NULL DEFAULT false;
