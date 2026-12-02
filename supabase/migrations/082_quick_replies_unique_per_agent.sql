-- 082_quick_replies_unique_per_agent.sql
-- Permite que cada agente tenga su propia versión personalizada de un atajo institucional
-- (ej: shortcut='confirmo' con agent_id=NULL global y shortcut='confirmo' con agent_id='vjacques' personal).

ALTER TABLE public.contact_center_quick_replies
DROP CONSTRAINT IF EXISTS contact_center_quick_replies_shortcut_key;

DROP INDEX IF EXISTS public.contact_center_quick_replies_shortcut_key;

CREATE UNIQUE INDEX IF NOT EXISTS uq_contact_center_quick_replies_shortcut_agent
ON public.contact_center_quick_replies (LOWER(shortcut), COALESCE(LOWER(agent_id), ''));
