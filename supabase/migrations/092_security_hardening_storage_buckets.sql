-- =============================================================================
-- Migración 092: Blindaje de Storage Buckets propios de ADM-QUI (09/12/2026)
-- =============================================================================
-- Objetivo (CERO cortes para pestañas abiertas):
--   1. Fijar file_size_limit y allowed_mime_types seguros en los 4 buckets propios
--      que no tenían restricciones (previene XSS por HTML/SVG y abuso de cuota):
--      - activos_documentos     (PDF, imágenes, Word, Excel · máx 25 MB)
--      - gobernanza_documentos  (PDF, imágenes, Word, Excel, PPT, TXT/CSV · máx 25 MB)
--      - gobernanza_audios      (audio webm/ogg/mpeg/mp4/wav/opus · máx 50 MB)
--      - documentos             (PDF, imágenes, Word, Excel · máx 25 MB)
--   2. Quitar 'image/svg+xml' de whatsapp-media (vector XSS en buckets públicos).
--   3. Exigir public.is_valid_admqui_session() en DELETE y UPDATE de los 6 buckets
--      propios (activos_documentos, gobernanza_documentos, gobernanza_audios,
--      contact-center-wallpapers, documentos, whatsapp-media) para impedir
--      borrado o sobreescritura anónima de archivos institucionales.
--
-- Nota: NO se tocan buckets de otros sistemas compartidos (diagramas, outages,
-- player_photos, event_blog_media, calendar-attachments, etc.).
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. Límites de tamaño y MIME allowlists en buckets propios de ADM-QUI
-- -----------------------------------------------------------------------------
UPDATE storage.buckets
SET file_size_limit = 26214400, -- 25 MB
    allowed_mime_types = ARRAY[
        'application/pdf',
        'image/jpeg', 'image/png', 'image/webp', 'image/gif',
        'application/msword',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'application/vnd.ms-excel',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'text/plain', 'text/csv'
    ]
WHERE id IN ('activos_documentos', 'documentos');

UPDATE storage.buckets
SET file_size_limit = 26214400, -- 25 MB
    allowed_mime_types = ARRAY[
        'application/pdf',
        'image/jpeg', 'image/png', 'image/webp', 'image/gif',
        'application/msword',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'application/vnd.ms-excel',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'application/vnd.ms-powerpoint',
        'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        'text/plain', 'text/csv'
    ]
WHERE id = 'gobernanza_documentos';

UPDATE storage.buckets
SET file_size_limit = 52428800, -- 50 MB
    allowed_mime_types = ARRAY[
        'audio/webm', 'audio/ogg', 'audio/mpeg', 'audio/mp4',
        'audio/wav', 'audio/x-wav', 'audio/opus', 'audio/aac', 'audio/m4a', 'audio/x-m4a'
    ]
WHERE id = 'gobernanza_audios';

-- Eliminar image/svg+xml de whatsapp-media (prevención XSS almacenado)
UPDATE storage.buckets
SET allowed_mime_types = array_remove(allowed_mime_types, 'image/svg+xml')
WHERE id = 'whatsapp-media'
  AND allowed_mime_types IS NOT NULL;

-- -----------------------------------------------------------------------------
-- 2. Exigir sesión válida en DELETE y UPDATE sobre los 6 buckets de ADM-QUI
-- -----------------------------------------------------------------------------
-- activos_documentos
DROP POLICY IF EXISTS "Documentos Activos delete all" ON storage.objects;
DROP POLICY IF EXISTS "Documentos Activos update all" ON storage.objects;
CREATE POLICY "admqui_session_delete_activos_documentos"
    ON storage.objects FOR DELETE TO public
    USING (bucket_id = 'activos_documentos' AND (SELECT public.is_valid_admqui_session()));
CREATE POLICY "admqui_session_update_activos_documentos"
    ON storage.objects FOR UPDATE TO public
    USING (bucket_id = 'activos_documentos' AND (SELECT public.is_valid_admqui_session()))
    WITH CHECK (bucket_id = 'activos_documentos' AND (SELECT public.is_valid_admqui_session()));

-- gobernanza_documentos
DROP POLICY IF EXISTS "Todos pueden borrar documentos" ON storage.objects;
CREATE POLICY "admqui_session_delete_gobernanza_documentos"
    ON storage.objects FOR DELETE TO public
    USING (bucket_id = 'gobernanza_documentos' AND (SELECT public.is_valid_admqui_session()));

-- gobernanza_audios
DROP POLICY IF EXISTS "Todos los usuarios autenticados pueden eliminar audios" ON storage.objects;
DROP POLICY IF EXISTS "Todos los usuarios autenticados pueden actualizar audios" ON storage.objects;
CREATE POLICY "admqui_session_delete_gobernanza_audios"
    ON storage.objects FOR DELETE TO public
    USING (bucket_id = 'gobernanza_audios' AND (SELECT public.is_valid_admqui_session()));
CREATE POLICY "admqui_session_update_gobernanza_audios"
    ON storage.objects FOR UPDATE TO public
    USING (bucket_id = 'gobernanza_audios' AND (SELECT public.is_valid_admqui_session()))
    WITH CHECK (bucket_id = 'gobernanza_audios' AND (SELECT public.is_valid_admqui_session()));

-- contact-center-wallpapers
DROP POLICY IF EXISTS "Permitir eliminacion de wallpapers de contact center" ON storage.objects;
DROP POLICY IF EXISTS "Permitir actualizacion de wallpapers de contact center" ON storage.objects;
CREATE POLICY "admqui_session_delete_cc_wallpapers"
    ON storage.objects FOR DELETE TO public
    USING (bucket_id = 'contact-center-wallpapers' AND (SELECT public.is_valid_admqui_session()));
CREATE POLICY "admqui_session_update_cc_wallpapers"
    ON storage.objects FOR UPDATE TO public
    USING (bucket_id = 'contact-center-wallpapers' AND (SELECT public.is_valid_admqui_session()))
    WITH CHECK (bucket_id = 'contact-center-wallpapers' AND (SELECT public.is_valid_admqui_session()));

-- documentos
DROP POLICY IF EXISTS "documentos_storage_delete" ON storage.objects;
CREATE POLICY "admqui_session_delete_documentos"
    ON storage.objects FOR DELETE TO public
    USING (bucket_id = 'documentos' AND (SELECT public.is_valid_admqui_session()));

-- whatsapp-media
DROP POLICY IF EXISTS "public_update_whatsapp" ON storage.objects;
CREATE POLICY "admqui_session_update_whatsapp_media"
    ON storage.objects FOR UPDATE TO public
    USING (bucket_id = 'whatsapp-media' AND (SELECT public.is_valid_admqui_session()))
    WITH CHECK (bucket_id = 'whatsapp-media' AND (SELECT public.is_valid_admqui_session()));

COMMIT;
