-- ============================================================================
-- Migración 099: Chat en vivo Portal del Paciente <-> Contact Center
-- Canal exclusivo para que pacientes autenticados en /portal hablen con
-- agentes del Contact Center bajo la pestaña "Portal del Paciente",
-- pre-cargando automáticamente todos los datos del paciente (DNI, NHC,
-- Nombre, Obra Social, Teléfono, Perfil Familiar).
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.portal_agent_conversations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    account_id UUID NOT NULL REFERENCES public.portal_accounts(id) ON DELETE CASCADE,
    account_dni TEXT NOT NULL,
    account_nombre TEXT,
    patient_dni TEXT NOT NULL,
    patient_nhc TEXT,
    patient_nombre TEXT NOT NULL,
    patient_obra_social TEXT,
    patient_telefono TEXT,
    patient_email TEXT,
    patient_fecha_nacimiento TEXT,
    parentesco TEXT DEFAULT 'Titular',
    status TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'assigned', 'closed')),
    assigned_agent_id TEXT,
    assigned_agent_name TEXT,
    assigned_at TIMESTAMPTZ,
    closed_at TIMESTAMPTZ,
    closed_by_agent_id TEXT,
    closed_by_agent_name TEXT,
    resolution_reason TEXT,
    last_message_text TEXT,
    last_message_sender TEXT CHECK (last_message_sender IN ('patient', 'agent', 'system')),
    last_message_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    unread_agent_count INTEGER NOT NULL DEFAULT 0,
    unread_patient_count INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_portal_agent_conv_status_last
    ON public.portal_agent_conversations (status, last_message_at DESC);

CREATE INDEX IF NOT EXISTS idx_portal_agent_conv_account_patient
    ON public.portal_agent_conversations (account_id, patient_dni, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_portal_agent_conv_patient_dni
    ON public.portal_agent_conversations (patient_dni);

CREATE TABLE IF NOT EXISTS public.portal_agent_messages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    conversation_id UUID NOT NULL REFERENCES public.portal_agent_conversations(id) ON DELETE CASCADE,
    sender_type TEXT NOT NULL CHECK (sender_type IN ('patient', 'agent', 'system')),
    sender_id TEXT,
    sender_name TEXT,
    content TEXT NOT NULL,
    is_read BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_portal_agent_msg_conv_created
    ON public.portal_agent_messages (conversation_id, created_at ASC);

-- Row Level Security (Zero-Trust: solo sesiones válidas de ADM-QUI o service_role desde portal-api)
ALTER TABLE public.portal_agent_conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.portal_agent_messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS admqui_rls_session_portal_agent_conversations ON public.portal_agent_conversations;
CREATE POLICY admqui_rls_session_portal_agent_conversations
    ON public.portal_agent_conversations
    FOR ALL
    USING ((SELECT is_valid_admqui_session()))
    WITH CHECK ((SELECT is_valid_admqui_session()));

DROP POLICY IF EXISTS admqui_rls_session_portal_agent_messages ON public.portal_agent_messages;
CREATE POLICY admqui_rls_session_portal_agent_messages
    ON public.portal_agent_messages
    FOR ALL
    USING ((SELECT is_valid_admqui_session()))
    WITH CHECK ((SELECT is_valid_admqui_session()));

-- Publicación Realtime para notificaciones instantáneas en Contact Center
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime' AND tablename = 'portal_agent_conversations'
    ) THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.portal_agent_conversations;
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime' AND tablename = 'portal_agent_messages'
    ) THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.portal_agent_messages;
    END IF;
END $$;
