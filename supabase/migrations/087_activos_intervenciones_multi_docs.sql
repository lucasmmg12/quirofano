-- ============================================================================
-- 087_activos_intervenciones_multi_docs.sql
-- Habilita múltiples documentos adjuntos por intervención y edición desde Historial
-- ============================================================================

ALTER TABLE public.activos_intervenciones
    ADD COLUMN IF NOT EXISTS documentos JSONB NOT NULL DEFAULT '[]'::jsonb,
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT now();

-- Backfill idempotente de los doc_url existentes hacia documentos JSONB
UPDATE public.activos_intervenciones
SET documentos = jsonb_build_array(
    jsonb_build_object(
        'url', doc_url,
        'nombre', 'Registro Adjunto',
        'uploaded_at', COALESCE(created_at, now())
    )
)
WHERE doc_url IS NOT NULL
  AND btrim(doc_url) <> ''
  AND (documentos IS NULL OR jsonb_array_length(documentos) = 0);
