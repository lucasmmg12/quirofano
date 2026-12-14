-- Migration 101: Portal del Paciente Enhancements
-- 1) Private Storage Bucket for patient medical orders (photos / PDFs)
-- 2) Extra metadata columns on portal_orders_wallet for file preview & AI extraction

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'portal-order-docs',
  'portal-order-docs',
  false,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf']
)
ON CONFLICT (id) DO UPDATE
SET
  public = false,
  file_size_limit = 5242880,
  allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf'];

ALTER TABLE public.portal_orders_wallet
  ADD COLUMN IF NOT EXISTS archivo_nombre TEXT,
  ADD COLUMN IF NOT EXISTS archivo_mime TEXT,
  ADD COLUMN IF NOT EXISTS conversacion_id UUID;

CREATE INDEX IF NOT EXISTS idx_portal_orders_wallet_dni
  ON public.portal_orders_wallet (patient_dni, created_at DESC);
