-- 080_cc_ai_usage_summary_rpc.sql
-- Agregación exacta en tiempo real de consumo de tokens OpenAI y costos USD
-- sobre contact_center_ai_usage_logs en huso horario Argentina (America/Argentina/San_Juan, UTC-3).
-- Reemplaza los roll-ups estáticos en app_config y elimina el truncamiento a 100/1000 filas.

CREATE OR REPLACE FUNCTION public.get_contact_center_ai_usage_summary(
    p_start TIMESTAMPTZ,
    p_end   TIMESTAMPTZ
)
RETURNS JSONB
LANGUAGE SQL
STABLE
SECURITY DEFINER
AS $$
WITH scoped AS (
    SELECT
        COALESCE(prompt_tokens, 0)::BIGINT AS prompt_tokens,
        COALESCE(completion_tokens, 0)::BIGINT AS completion_tokens,
        COALESCE(total_tokens, COALESCE(prompt_tokens, 0) + COALESCE(completion_tokens, 0))::BIGINT AS total_tokens,
        COALESCE(estimated_cost_usd, 0)::NUMERIC AS cost_usd,
        COALESCE(execution_ms, 0)::NUMERIC AS execution_ms,
        COALESCE(NULLIF(TRIM(service_name), ''), 'conversational_bot') AS service_name,
        COALESCE(NULLIF(TRIM(model), ''), 'gpt-4o-mini') AS model,
        NULLIF(TRIM(phone), '') AS phone,
        TO_CHAR(created_at AT TIME ZONE 'America/Argentina/San_Juan', 'YYYY-MM-DD') AS local_date
    FROM public.contact_center_ai_usage_logs
    WHERE created_at >= p_start
      AND created_at <= p_end
),
totals AS (
    SELECT
        COUNT(*)::BIGINT AS total_calls,
        COALESCE(SUM(prompt_tokens), 0)::BIGINT AS total_prompt,
        COALESCE(SUM(completion_tokens), 0)::BIGINT AS total_completion,
        COALESCE(SUM(total_tokens), 0)::BIGINT AS total_tokens,
        COALESCE(SUM(cost_usd), 0)::NUMERIC AS total_cost_usd,
        COALESCE(ROUND(AVG(NULLIF(execution_ms, 0))), 0)::BIGINT AS avg_latency_ms,
        COUNT(DISTINCT phone)::BIGINT AS unique_patients
    FROM scoped
),
by_service AS (
    SELECT
        service_name,
        COUNT(*)::BIGINT AS calls,
        COALESCE(SUM(prompt_tokens), 0)::BIGINT AS prompt_tokens,
        COALESCE(SUM(completion_tokens), 0)::BIGINT AS completion_tokens,
        COALESCE(SUM(total_tokens), 0)::BIGINT AS total_tokens,
        COALESCE(SUM(cost_usd), 0)::NUMERIC AS cost_usd
    FROM scoped
    GROUP BY service_name
),
by_model AS (
    SELECT
        model,
        COUNT(*)::BIGINT AS calls,
        COALESCE(SUM(total_tokens), 0)::BIGINT AS total_tokens,
        COALESCE(SUM(cost_usd), 0)::NUMERIC AS cost_usd
    FROM scoped
    GROUP BY model
),
by_day AS (
    SELECT
        local_date,
        COUNT(*)::BIGINT AS calls,
        COALESCE(SUM(prompt_tokens), 0)::BIGINT AS prompt_tokens,
        COALESCE(SUM(completion_tokens), 0)::BIGINT AS completion_tokens,
        COALESCE(SUM(total_tokens), 0)::BIGINT AS total_tokens,
        COALESCE(SUM(cost_usd), 0)::NUMERIC AS cost_usd
    FROM scoped
    GROUP BY local_date
)
SELECT jsonb_build_object(
    'totalCalls', t.total_calls,
    'totalPrompt', t.total_prompt,
    'totalCompletion', t.total_completion,
    'totalTokens', t.total_tokens,
    'totalCostUsd', ROUND(t.total_cost_usd, 6),
    'avgLatencyMs', t.avg_latency_ms,
    'uniquePatientsCount', t.unique_patients,
    'serviceBreakdown', COALESCE((
        SELECT jsonb_object_agg(
            service_name,
            jsonb_build_object(
                'service', service_name,
                'calls', calls,
                'promptTokens', prompt_tokens,
                'completionTokens', completion_tokens,
                'totalTokens', total_tokens,
                'costUsd', ROUND(cost_usd, 6)
            )
        )
        FROM by_service
    ), '{}'::jsonb),
    'modelBreakdown', COALESCE((
        SELECT jsonb_object_agg(
            model,
            jsonb_build_object(
                'model', model,
                'calls', calls,
                'totalTokens', total_tokens,
                'costUsd', ROUND(cost_usd, 6)
            )
        )
        FROM by_model
    ), '{}'::jsonb),
    'dailyMap', COALESCE((
        SELECT jsonb_object_agg(
            local_date,
            jsonb_build_object(
                'date', local_date,
                'calls', calls,
                'prompt', prompt_tokens,
                'completion', completion_tokens,
                'total', total_tokens,
                'costUsd', ROUND(cost_usd, 6)
            )
        )
        FROM by_day
    ), '{}'::jsonb)
)
FROM totals t;
$$;

GRANT EXECUTE ON FUNCTION public.get_contact_center_ai_usage_summary(TIMESTAMPTZ, TIMESTAMPTZ)
    TO anon, authenticated, service_role;
