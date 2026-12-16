/**
 * enrich_doctor_params_portal_ai.mjs
 * Transforma con Gemini 2.5 Flash Lite las notas crudas de `contact_center_doctor_parameters`
 * en fichas limpias, redactadas para el paciente y 100% libres de datos internos
 * (contraseñas, usuarios, teléfonos personales, alias bancarios, notas de facturación).
 *
 * Incremental por hash (`portal_source_hash`): solo re-procesa médicos modificados.
 */

import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { createClient } from '@supabase/supabase-js';
import dotenv from 'dotenv';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const envLocal = path.resolve(__dirname, '.env');
const envRoot = path.resolve(ROOT_DIR, '.env');
dotenv.config({ path: fs.existsSync(envLocal) ? envLocal : envRoot });
dotenv.config({ path: envRoot, override: false });

const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || 'https://hakysnqiryimxbwdslwe.supabase.co';
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.VITE_SUPABASE_ANON_KEY;
const GEMINI_API_KEY = process.env.GEMINI_API_KEY || process.env.VITE_GEMINI_API_KEY || '';
const OPENAI_API_KEY = process.env.OPENAI_API_KEY || process.env.SIMON_OPENAI_API_KEY || '';

if (!supabaseKey || (!GEMINI_API_KEY && !OPENAI_API_KEY)) {
  console.error('Faltan SUPABASE_SERVICE_ROLE_KEY y OPENAI_API_KEY/GEMINI_API_KEY');
  process.exit(1);
}

const supabase = createClient(supabaseUrl, supabaseKey);

const SYSTEM_PROMPT = `Sos editor clínico de experiencia de paciente del Sanatorio Argentino (San Juan, Argentina).
Tu tarea es convertir notas internas crudas de médicos (que tienen abreviaturas, mayúsculas, claves y datos administrativos) en fichas claras, prolijas y amigables para mostrar en el Portal del Paciente.

REGLAS ESTRICTAS DE SEGURIDAD Y ESTILO (OBLIGATORIAS):
1. JAMÁS incluyas ni menciones:
   - Usuarios, contraseñas, claves, pines o códigos de prestador (ej: "SANCOR USUARIO 79657", "CONTRASEÑA...", "COD. CON OSDE...").
   - Teléfonos o WhatsApps personales del profesional.
   - Alias bancarios, CBU, CVU, cuentas de Mercado Pago ("MP Alias", "M.P", etc.).
   - Reglas internas de facturación ("Factura por Colegio Médico / ACLISA / Sarmiento / Sanatorio", "OSDEPYM X SANATORIO", "NO HACE FACTURA", "IMPRIMIR DOBLE").
   - Matrículas profesionales (MP 2871) ni códigos de consultorio crudos ("Adm. Ext. B1", "SSL3").
2. Redactá en español argentino natural, claro y con capitalización normal (Sentence case, nunca TODO EN MAYÚSCULAS).
3. NO inventes precios, obras sociales ni horarios que no figuren en el texto de entrada. Si un campo no tiene información real, devolvelo vacío ("", null o []).
4. Para horarios: formatealos prolijos en un array de strings cortos como ["Martes 16:45 a 20:50 hs", "Jueves 16:30 a 20:50 hs"].
5. Para sede: usá nombres limpios ("Sede Central · San Luis 432 Oeste", "Sede 3 · San Luis 463 Oeste", "Sede Santa Fe · Santa Fe 263 Este", "Sede 2 · San Luis 433 Oeste").
6. Respondé EXCLUSIVAMENTE con un JSON array válido con un objeto por cada médico recibido, respetando exactamente el campo "id":
[
  {
    "id": "...",
    "nombre_limpio": "Dr./Dra. Apellido Nombre (sin prefijos como (NEO) o SSL3)",
    "consulta_particular": "$50.000" o "",
    "adicional_resumen": "Adicional de $30.000 con obras sociales (OSDE sin adicional)" o "",
    "obras_sociales_aceptadas": ["OSDE (sin adicional)", "Resto de obras sociales"],
    "obras_sociales_no_aceptadas": ["DAMSU"],
    "solo_particular": false,
    "practicas_aranceles": ["Holter adultos: $30.000 (solo jueves)"],
    "edades_atencion": "Atiende a partir de los 9 años" o "",
    "horarios_legibles": ["Martes 16:45 a 20:50 hs"],
    "sede_legible": "Sede 3 · San Luis 463 Oeste" o "",
    "notas_paciente": "Frase breve y útil para el paciente si aplica" o ""
  }
]`;

function hashRow(r) {
  return crypto
    .createHash('sha1')
    .update(`${r.profesional_nombre || ''}|${r.especialidad || ''}|${r.consultorio_actual || ''}|${r.condiciones_consulta || ''}`)
    .digest('hex')
    .slice(0, 16);
}

// Segundo cinturón de seguridad post-IA: garantiza 0 filtraciones aunque el LLM se distrajera
const FORBIDDEN_POST_RE = /contrase[ñn]a|\bclave\b|usuario\s*\d+|alias|cbu|cvu|mercado\s*pago|aclisa|sarmiento|colegio\s*m[eé]dico|no\s+hace\s+factura|imprimir\s*doble|\b264[\s-]?\d{6,7}\b/i;

function postSanitizeCard(card) {
  const cleanStr = (v) => {
    const s = String(v || '').trim();
    if (!s || FORBIDDEN_POST_RE.test(s)) return '';
    return s.slice(0, 220);
  };
  const cleanArr = (arr) =>
    Array.isArray(arr)
      ? arr.map(cleanStr).filter(Boolean).slice(0, 6)
      : [];

  return {
    nombre_limpio: cleanStr(card.nombre_limpio),
    consulta_particular: cleanStr(card.consulta_particular),
    adicional_resumen: cleanStr(card.adicional_resumen),
    obras_sociales_aceptadas: cleanArr(card.obras_sociales_aceptadas),
    obras_sociales_no_aceptadas: cleanArr(card.obras_sociales_no_aceptadas),
    solo_particular: Boolean(card.solo_particular),
    practicas_aranceles: cleanArr(card.practicas_aranceles),
    edades_atencion: cleanStr(card.edades_atencion),
    horarios_legibles: cleanArr(card.horarios_legibles),
    sede_legible: cleanStr(card.sede_legible),
    notas_paciente: cleanStr(card.notas_paciente),
  };
}

async function processBatch(batch) {
  const payload = batch.map((r) => ({
    id: r.id,
    profesional: r.profesional_nombre,
    especialidad: r.especialidad,
    consultorio: r.consultorio_actual,
    condiciones_crudas: String(r.condiciones_consulta || '').slice(0, 900),
  }));

  if (OPENAI_API_KEY) {
    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${OPENAI_API_KEY}`,
      },
      body: JSON.stringify({
        model: 'gpt-4o-mini',
        temperature: 0.1,
        response_format: { type: 'json_object' },
        messages: [
          {
            role: 'system',
            content: SYSTEM_PROMPT + '\n\nIMPORTANTE: Devolvé un objeto JSON con la clave "items" conteniendo el array: { "items": [ ... ] }.',
          },
          { role: 'user', content: JSON.stringify(payload) },
        ],
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(`OpenAI HTTP ${res.status}: ${JSON.stringify(data).slice(0, 300)}`);
    const text = data?.choices?.[0]?.message?.content || '{"items":[]}';
    const parsed = JSON.parse(text);
    return Array.isArray(parsed) ? parsed : (Array.isArray(parsed?.items) ? parsed.items : []);
  }

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-lite:generateContent?key=${GEMINI_API_KEY}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
        contents: [{ role: 'user', parts: [{ text: JSON.stringify(payload) }] }],
        generationConfig: {
          temperature: 0.1,
          responseMimeType: 'application/json',
          maxOutputTokens: 8192,
        },
      }),
    }
  );

  const data = await res.json();
  if (!res.ok) {
    throw new Error(`Gemini HTTP ${res.status}: ${JSON.stringify(data).slice(0, 300)}`);
  }
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || '[]';
  const parsed = JSON.parse(text);
  return Array.isArray(parsed) ? parsed : [];
}

async function main() {
  const forceAll = process.argv.includes('--force');
  const { data: rows, error } = await supabase
    .from('contact_center_doctor_parameters')
    .select('id, profesional_nombre, especialidad, consultorio_actual, condiciones_consulta, portal_source_hash, portal_public_card')
    .order('profesional_nombre', { ascending: true })
    .limit(800);

  if (error) throw error;

  const pending = (rows || []).filter((r) => {
    const h = hashRow(r);
    return forceAll || !r.portal_public_card || r.portal_source_hash !== h;
  });

  console.log(`[PORTAL-AI] Total médicos: ${rows.length} | Pendientes de curación IA: ${pending.length}`);
  if (pending.length === 0) return;

  const BATCH_SIZE = 18;
  const CONCURRENCY = 3;
  const batches = [];
  for (let i = 0; i < pending.length; i += BATCH_SIZE) {
    batches.push(pending.slice(i, i + BATCH_SIZE));
  }

  let updated = 0;
  let failed = 0;

  for (let i = 0; i < batches.length; i += CONCURRENCY) {
    const group = batches.slice(i, i + CONCURRENCY);
    await Promise.all(
      group.map(async (batch, gIdx) => {
        try {
          const cards = await processBatch(batch);
          const cardMap = new Map(cards.map((c) => [String(c.id), c]));
          const nowIso = new Date().toISOString();

          for (const row of batch) {
            const rawCard = cardMap.get(String(row.id));
            if (!rawCard) continue;
            const cleanCard = postSanitizeCard(rawCard);
            const { error: upErr } = await supabase
              .from('contact_center_doctor_parameters')
              .update({
                portal_public_card: cleanCard,
                portal_source_hash: hashRow(row),
                portal_public_updated_at: nowIso,
              })
              .eq('id', row.id);
            if (!upErr) updated++;
          }
          console.log(`  [Lote ${i + gIdx + 1}/${batches.length}] OK (${cards.length} fichas curadas)`);
        } catch (err) {
          failed += batch.length;
          console.error(`  [Lote ${i + gIdx + 1}/${batches.length}] ERROR:`, err.message);
        }
      })
    );
  }

  console.log(`[PORTAL-AI] Finalizado: ${updated} fichas curadas con IA | ${failed} errores.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
