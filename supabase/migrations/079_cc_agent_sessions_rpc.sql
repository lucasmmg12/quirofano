-- Migration 079: RPC para contar sesiones reales atendidas por cada agente directamente desde whatsapp_messages
-- Elimina la pérdida de conteo por fila única (1 fila por teléfono) y por filtro created_at en contact_center_conversations.

CREATE OR REPLACE FUNCTION public.get_contact_center_agent_sessions(
    p_start timestamptz,
    p_end timestamptz,
    p_gap_hours numeric DEFAULT 1
)
RETURNS TABLE (
    agent_id text,
    unique_patients bigint,
    sessions_handled bigint,
    messages_sent bigint
)
LANGUAGE sql
STABLE
SECURITY DEFINER
AS $$
    WITH raw_agent_msgs AS (
        SELECT
            LOWER(SPLIT_PART(COALESCE(
                NULLIF(TRIM(raw_payload->>'agent'), ''),
                CASE
                    WHEN LOWER(COALESCE(sender_name, '')) LIKE '%daniela%' OR LOWER(COALESCE(sender_name, '')) LIKE '%aguilera%' THEN 'daguilera'
                    WHEN LOWER(COALESCE(sender_name, '')) LIKE '%virginia%' OR LOWER(COALESCE(sender_name, '')) LIKE '%jacques%' THEN 'vjacques'
                    WHEN LOWER(COALESCE(sender_name, '')) LIKE '%erica%' OR LOWER(COALESCE(sender_name, '')) LIKE '%leal%' THEN 'eleal'
                    WHEN LOWER(COALESCE(sender_name, '')) LIKE '%sofia%' OR LOWER(COALESCE(sender_name, '')) LIKE '%olivier%' THEN 'solivier'
                    ELSE NULL
                END
            ), '@', 1)) AS norm_agent,
            TRIM(phone) AS norm_phone,
            created_at
        FROM public.whatsapp_messages
        WHERE line_id = 'contact_center'
          AND direction = 'outgoing'
          AND created_at >= p_start
          AND created_at <= p_end
          AND COALESCE(sender_name, '') NOT ILIKE '%bot%'
          AND COALESCE(raw_payload->>'is_bot', 'false') <> 'true'
          AND phone IS NOT NULL
    ),
    filtered AS (
        SELECT
            CASE
                WHEN norm_agent IN ('daguilera', 'daniela', 'aguilera') THEN 'daguilera'
                WHEN norm_agent IN ('vjacques', 'virginia', 'jacques') THEN 'vjacques'
                WHEN norm_agent IN ('eleal', 'erica', 'leal') THEN 'eleal'
                WHEN norm_agent IN ('solivier', 'sofia', 'olivier', 'olivieri') THEN 'solivier'
                ELSE NULL
            END AS agent_id,
            norm_phone,
            created_at
        FROM raw_agent_msgs
        WHERE norm_agent IS NOT NULL
    ),
    sequenced AS (
        SELECT
            agent_id,
            norm_phone,
            created_at,
            LAG(created_at) OVER (PARTITION BY agent_id, norm_phone ORDER BY created_at) AS prev_at
        FROM filtered
        WHERE agent_id IS NOT NULL
    )
    SELECT
        agent_id,
        COUNT(DISTINCT norm_phone)::bigint AS unique_patients,
        SUM(
            CASE
                WHEN prev_at IS NULL OR EXTRACT(EPOCH FROM (created_at - prev_at)) >= (p_gap_hours * 3600)
                THEN 1 ELSE 0
            END
        )::bigint AS sessions_handled,
        COUNT(*)::bigint AS messages_sent
    FROM sequenced
    GROUP BY agent_id
    ORDER BY sessions_handled DESC;
$$;

GRANT EXECUTE ON FUNCTION public.get_contact_center_agent_sessions(timestamptz, timestamptz, numeric) TO anon, authenticated, service_role;
