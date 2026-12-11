-- 096_cirugias_os_part_medico.sql
-- Agrega asociación opcional por Médico / Profesional a cirugias_os_particularidades

ALTER TABLE public.cirugias_os_particularidades
    ADD COLUMN IF NOT EXISTS medico_patron TEXT NULL;
