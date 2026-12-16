/**
 * seed_reuniones_all_sectors.mjs
 * Ingesta masiva idempotente desde S:\Reuniones de Servicio\ hacia Supabase:
 *  1. Pobla gob_sectores_catalogo (38 sectores canónicos del Sanatorio Argentino)
 *  2. Parsea en loop los 35 Inf Ejec *.xlsx -> gob_reuniones_informes (preservando DXI)
 *  3. Parsea en loop los Excels de Objetivos 2027 -> gob_reuniones_objetivos (preservando DXI)
 *  4. Parsea en loop los 33 Rev 2026 *.docx + 25 Resumenes en Word -> gob_reuniones_revision
 *     (para DXI solo agrega resumen_word_2026_* sin sobreescribir su revisión existente)
 */

import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import { createClient } from '@supabase/supabase-js';
import dotenv from 'dotenv';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const requireWs = createRequire(path.join(ROOT_DIR, 'package.json'));
const XLSX = requireWs('xlsx');
const JSZip = requireWs('jszip');

const envLocal = path.resolve(__dirname, '.env');
const envRoot = path.resolve(ROOT_DIR, '.env');
dotenv.config({ path: fs.existsSync(envLocal) ? envLocal : envRoot });
dotenv.config({ path: envRoot, override: false });

const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || 'https://hakysnqiryimxbwdslwe.supabase.co';
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.VITE_SUPABASE_ANON_KEY;
if (!supabaseKey) {
  console.error('Falta SUPABASE_SERVICE_ROLE_KEY en sync-server/.env');
  process.exit(1);
}
const supabase = createClient(supabaseUrl, supabaseKey);

const DIR_EJEC = 'S:\\Reuniones de Servicio\\INFORMES EJECUTIVOS';
const DIR_WORD = path.join(DIR_EJEC, 'Resumenes en Word');
const DIR_REV = 'S:\\Reuniones de Servicio\\Informes de Revision 11-2026';

const OBJETIVO_RDIR04 =
  'Presentar a la Dirección el estado mensual del servicio para facilitar el seguimiento del Plan de Acción, el análisis de oportunidades de mejora, la evaluación de los Indicadores del Servicio y la toma de decisiones.';

// ============================================================================
// CATÁLOGO MAESTRO DE SECTORES INSTITUCIONALES (38 CANÓNICOS)
// ============================================================================
export const SECTORES_CATALOGO = [
  // 1. Asistencial Crítico y Guardia
  { sector_id: 'UCI', nombre: 'Terapia Intensiva Adultos (UCI)', grupo: 'Asistencial Crítico y Guardia', tiene_tablero_salus: true, tablero_route_id: 'UCI', fuente_automatizacion: 'SALUS', orden: 10 },
  { sector_id: 'NEO', nombre: 'Neonatología (UCIN)', grupo: 'Asistencial Crítico y Guardia', tiene_tablero_salus: true, tablero_route_id: 'INTERNACION', fuente_automatizacion: 'SALUS', orden: 11 },
  { sector_id: 'UTIP', nombre: 'UTIP / Internación Pediátrica', grupo: 'Asistencial Crítico y Guardia', tiene_tablero_salus: true, tablero_route_id: 'INTERNACION', fuente_automatizacion: 'SALUS', orden: 12 },
  { sector_id: 'INT_SR', nombre: 'Internado y Shock Room', grupo: 'Asistencial Crítico y Guardia', tiene_tablero_salus: true, tablero_route_id: 'INTERNACION', fuente_automatizacion: 'SALUS', orden: 13 },
  { sector_id: 'GUARDIA', nombre: 'Guardia Clínica Médica (GCM)', grupo: 'Asistencial Crítico y Guardia', tiene_tablero_salus: true, tablero_route_id: 'GUARDIA', fuente_automatizacion: 'SALUS', orden: 14 },
  { sector_id: 'GUARDIA_GGO', nombre: 'Guardia Gineco-Obstétrica (GGO/GCO)', grupo: 'Asistencial Crítico y Guardia', tiene_tablero_salus: true, tablero_route_id: 'GUARDIA_GGO', fuente_automatizacion: 'SALUS', orden: 15 },
  { sector_id: 'INTERNACION', nombre: 'Internación (Tablero Integral)', grupo: 'Asistencial Crítico y Guardia', tiene_tablero_salus: true, tablero_route_id: 'INTERNACION', fuente_automatizacion: 'SALUS', orden: 16 },

  // 2. Diagnóstico, Quirófano y Apoyo Clínico
  { sector_id: 'DXI', nombre: 'Diagnóstico por Imágenes (DxI)', grupo: 'Diagnóstico, Quirófano y Apoyo Clínico', responsable_default: 'Valeria Mercado', tutor_default: 'Sergio Femenia', tiene_tablero_salus: true, tablero_route_id: 'DXI', fuente_automatizacion: 'SALUS', orden: 20 },
  { sector_id: 'QUIROFANO', nombre: 'Quirófano Central y Hospital de Día', grupo: 'Diagnóstico, Quirófano y Apoyo Clínico', tiene_tablero_salus: true, tablero_route_id: 'QUIROFANO', fuente_automatizacion: 'SALUS', orden: 21 },
  { sector_id: 'ANEST', nombre: 'Anestesiología', grupo: 'Diagnóstico, Quirófano y Apoyo Clínico', tiene_tablero_salus: false, fuente_automatizacion: 'SALUS', orden: 22 },
  { sector_id: 'CARDIO', nombre: 'Cardiología', grupo: 'Diagnóstico, Quirófano y Apoyo Clínico', tiene_tablero_salus: false, fuente_automatizacion: 'SALUS', orden: 23 },
  { sector_id: 'LAB', nombre: 'Laboratorio', grupo: 'Diagnóstico, Quirófano y Apoyo Clínico', tiene_tablero_salus: false, fuente_automatizacion: 'SALUS', orden: 24 },
  { sector_id: 'HEMO', nombre: 'Hemodinamia', grupo: 'Diagnóstico, Quirófano y Apoyo Clínico', tiene_tablero_salus: false, fuente_automatizacion: 'SALUS', orden: 25 },
  { sector_id: 'HEMOT', nombre: 'Hemoterapia', grupo: 'Diagnóstico, Quirófano y Apoyo Clínico', tiene_tablero_salus: false, fuente_automatizacion: 'MANUAL', orden: 26 },
  { sector_id: 'FERT', nombre: 'Centro de Fertilidad', grupo: 'Diagnóstico, Quirófano y Apoyo Clínico', tiene_tablero_salus: false, fuente_automatizacion: 'MANUAL', orden: 27 },
  { sector_id: 'KINESIO', nombre: 'Kinesiología (UCI e Intermedia)', grupo: 'Diagnóstico, Quirófano y Apoyo Clínico', tiene_tablero_salus: true, tablero_route_id: 'UCI', fuente_automatizacion: 'SALUS', orden: 28 },
  { sector_id: 'NUT', nombre: 'Alimentación y Nutrición', grupo: 'Diagnóstico, Quirófano y Apoyo Clínico', tiene_tablero_salus: false, fuente_automatizacion: 'MANUAL', orden: 29 },
  { sector_id: 'APS', nombre: 'Asistencia Psicológica', grupo: 'Diagnóstico, Quirófano y Apoyo Clínico', tiene_tablero_salus: false, fuente_automatizacion: 'MANUAL', orden: 30 },
  { sector_id: 'CCI', nombre: 'Comité de Control de Infecciones (CCI)', grupo: 'Diagnóstico, Quirófano y Apoyo Clínico', tiene_tablero_salus: true, tablero_route_id: 'EPIDEMIOLOGIA', fuente_automatizacion: 'MIXTO', orden: 31 },
  { sector_id: 'EPIDEMIOLOGIA', nombre: 'Vigilancia Epidemiológica', grupo: 'Diagnóstico, Quirófano y Apoyo Clínico', responsable_default: 'Dr. Francisco Romano', tiene_tablero_salus: true, tablero_route_id: 'EPIDEMIOLOGIA', fuente_automatizacion: 'SALUS', orden: 32 },
  { sector_id: 'RESI', nombre: 'Residencias Médicas', grupo: 'Diagnóstico, Quirófano y Apoyo Clínico', tiene_tablero_salus: false, fuente_automatizacion: 'MANUAL', orden: 33 },
  { sector_id: 'CHEQUEO', nombre: 'Chequeo Preventivo y Medicina Preventiva', grupo: 'Diagnóstico, Quirófano y Apoyo Clínico', tiene_tablero_salus: true, tablero_route_id: 'CHEQUEO', fuente_automatizacion: 'SALUS', orden: 34 },

  // 3. Administración, Facturación y Contact Center
  { sector_id: 'ADM', nombre: 'Administración', grupo: 'Administración, Facturación y Contact Center', tiene_tablero_salus: false, fuente_automatizacion: 'SUPABASE', orden: 40 },
  { sector_id: 'CONTACT', nombre: 'Contact Center', grupo: 'Administración, Facturación y Contact Center', tiene_tablero_salus: false, fuente_automatizacion: 'SUPABASE', orden: 41 },
  { sector_id: 'REC_AMB', nombre: 'Recepciones Ambulatorias', grupo: 'Administración, Facturación y Contact Center', tiene_tablero_salus: true, tablero_route_id: 'CHEQUEO', fuente_automatizacion: 'SALUS', orden: 42 },
  { sector_id: 'REC_INT', nombre: 'Recepción de Internado', grupo: 'Administración, Facturación y Contact Center', tiene_tablero_salus: false, fuente_automatizacion: 'SALUS', orden: 43 },
  { sector_id: 'FACT_AMB', nombre: 'Facturación Ambulatoria', grupo: 'Administración, Facturación y Contact Center', tiene_tablero_salus: false, fuente_automatizacion: 'SALUS', orden: 44 },
  { sector_id: 'FACT_INT', nombre: 'Facturación de Internados', grupo: 'Administración, Facturación y Contact Center', tiene_tablero_salus: false, fuente_automatizacion: 'MIXTO', orden: 45 },
  { sector_id: 'LYC', nombre: 'Convenios, Liquidaciones y Débitos', grupo: 'Administración, Facturación y Contact Center', tiene_tablero_salus: false, fuente_automatizacion: 'MANUAL', orden: 46 },
  { sector_id: 'PYT', nombre: 'Pagos y Tesorería', grupo: 'Administración, Facturación y Contact Center', tiene_tablero_salus: false, fuente_automatizacion: 'MANUAL', orden: 47 },
  { sector_id: 'FARM', nombre: 'Farmacia', grupo: 'Administración, Facturación y Contact Center', tiene_tablero_salus: true, tablero_route_id: 'COMPRAS_STOCK', fuente_automatizacion: 'SALUS', orden: 48 },
  { sector_id: 'COMPRAS_STOCK', nombre: 'Compras y Suministros (Stock)', grupo: 'Administración, Facturación y Contact Center', tiene_tablero_salus: true, tablero_route_id: 'COMPRAS_STOCK', fuente_automatizacion: 'SALUS', orden: 49 },

  // 4. Soporte, Calidad, RRHH y Fundación
  { sector_id: 'SGC', nombre: 'Calidad y Seguridad del Paciente (SGC)', grupo: 'Soporte, Calidad, RRHH y Fundación', responsable_default: 'Claudia Cortez', tiene_tablero_salus: false, fuente_automatizacion: 'SUPABASE', orden: 60 },
  { sector_id: 'RRHH', nombre: 'Recursos Humanos', grupo: 'Soporte, Calidad, RRHH y Fundación', tiene_tablero_salus: false, fuente_automatizacion: 'MANUAL', orden: 61 },
  { sector_id: 'TYS', nombre: 'Tecnología y Sistemas (T&S)', grupo: 'Soporte, Calidad, RRHH y Fundación', tiene_tablero_salus: false, fuente_automatizacion: 'MANUAL', orden: 62 },
  { sector_id: 'MAN', nombre: 'Mantenimiento Edilicio', grupo: 'Soporte, Calidad, RRHH y Fundación', tiene_tablero_salus: false, fuente_automatizacion: 'MANUAL', orden: 63 },
  { sector_id: 'AGC', nombre: 'AGC – Ingeniería Clínica', grupo: 'Soporte, Calidad, RRHH y Fundación', tiene_tablero_salus: false, fuente_automatizacion: 'MANUAL', orden: 64 },
  { sector_id: 'AUX_HOT', nombre: 'Auxiliares de Hotelería', grupo: 'Soporte, Calidad, RRHH y Fundación', tiene_tablero_salus: false, fuente_automatizacion: 'MANUAL', orden: 65 },
  { sector_id: 'FUNDAC', nombre: 'Fundación Sanatorio Argentino', grupo: 'Soporte, Calidad, RRHH y Fundación', tiene_tablero_salus: false, fuente_automatizacion: 'MANUAL', orden: 66 },
];

const SECTOR_BY_ID = new Map(SECTORES_CATALOGO.map(s => [s.sector_id, s]));

function normalizeKey(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim();
}

function mapTokenToSectorId(raw) {
  const n = normalizeKey(raw);
  if (!n) return null;
  if (/\bDXI\b|DIAGNOSTICO POR IMAGEN|IMAGENES/.test(n)) return 'DXI';
  if (/\bUTIP\b|PEDIATRI/.test(n)) return 'UTIP';
  if (/\bUCI\b|TERAPIA INTENSIVA|CUIDADOS CRITICOS/.test(n)) return 'UCI';
  if (/\bNEO\b|NEONATOLOG/.test(n)) return 'NEO';
  if (/INT Y S R|INT SR|INTERNADO Y SHOCK|SHOCK ROOM/.test(n)) return 'INT_SR';
  if (/\bGCM\b|GUARDIA CLINICA/.test(n)) return 'GUARDIA';
  if (/\bGCO\b|\bGGO\b|GINECO/.test(n)) return 'GUARDIA_GGO';
  if (/\bQUIR\b|\bQUI\b|QUIROFANO/.test(n)) return 'QUIROFANO';
  if (/\bANES\b|\bANEST\b|ANESTESI/.test(n)) return 'ANEST';
  if (/\bCARDIO\b|CARDIOLOG/.test(n)) return 'CARDIO';
  if (/\bLAB\b|LABORATORIO/.test(n)) return 'LAB';
  if (/\bHEMOT\b|HEMOTERAP/.test(n)) return 'HEMOT';
  if (/\bHEMO\b|\bHEMOD\b|HEMODINAM/.test(n)) return 'HEMO';
  if (/\bFER\b|\bFERT\b|\bFERTI\b|FERTILID/.test(n)) return 'FERT';
  if (/KINESIO/.test(n)) return 'KINESIO';
  if (/\bNUT\b|NUTRICION|ALIMENTACION/.test(n)) return 'NUT';
  if (/\bAPS\b|\bAPSI\b|PSICOLOG/.test(n)) return 'APS';
  if (/\bCCI\b|CONTROL DE INFECC/.test(n)) return 'CCI';
  if (/EPIDEMIOLOG/.test(n)) return 'EPIDEMIOLOGIA';
  if (/\bRESI\b|\bRES\b|RESIDENCI/.test(n)) return 'RESI';
  if (/CHEQUEO/.test(n)) return 'CHEQUEO';
  if (/FACT AMB|FACTURACION AMBULAT/.test(n)) return 'FACT_AMB';
  if (/FACT INT|FACTURACION DE INTERNAD|FACTURACION INTERNAD/.test(n)) return 'FACT_INT';
  if (/REC AMB|RECEPCION.*AMBULAT/.test(n)) return 'REC_AMB';
  if (/REC INT|RECEPCION.*INTERNAD/.test(n)) return 'REC_INT';
  if (/\bADM\b|ADMINISTRACION/.test(n)) return 'ADM';
  if (/\bCONTACT\b/.test(n)) return 'CONTACT';
  if (/\bLYC\b|CONVENIOS|LIQUIDACIONES/.test(n)) return 'LYC';
  if (/\bPYT\b|PAGOS Y TESORER/.test(n)) return 'PYT';
  if (/\bFARM\b|\bFAR\b|FARMACIA/.test(n)) return 'FARM';
  if (/\bCYS\b|COMPRAS Y SUMINISTROS/.test(n)) return 'COMPRAS_STOCK';
  if (/\bSGC\b|CALIDAD Y SEGURIDAD/.test(n)) return 'SGC';
  if (/\bRRHH\b|RECURSOS HUMANOS/.test(n)) return 'RRHH';
  if (/\bTYS\b|TECNOLOGIA Y SISTEMAS/.test(n)) return 'TYS';
  if (/\bMAN\b|MANTENIMIENTO/.test(n)) return 'MAN';
  if (/\bAGC\b|INGENIERIA CLINICA/.test(n)) return 'AGC';
  if (/AUX HOT|\bAUX\b|HOTELERIA/.test(n)) return 'AUX_HOT';
  if (/\bFUND\b|\bFUNDAC\b|FUNDACION/.test(n)) return 'FUNDAC';
  return null;
}

function clean(s) {
  return String(s ?? '').replace(/\s+/g, ' ').trim();
}

function parsePeriodoFromSheetName(sheetName) {
  const s = clean(sheetName).toLowerCase();
  const mNum = s.match(/(\d{1,2})\s*[-_/]\s*(202\d)/);
  if (mNum) {
    const mm = String(parseInt(mNum[1], 10)).padStart(2, '0');
    return `${mNum[2]}-${mm}`;
  }
  const months = [
    ['enero', '01'], ['febrero', '02'], ['marzo', '03'], ['abril', '04'],
    ['mayo', '05'], ['junio', '06'], ['julio', '07'], ['agosto', '08'],
    ['septi', '09'], ['setiem', '09'], ['octub', '10'], ['noviem', '11'], ['diciem', '12'],
  ];
  for (const [label, mm] of months) {
    if (s.includes(label)) {
      const yMatch = s.match(/202\d/);
      return `${yMatch ? yMatch[0] : '2026'}-${mm}`;
    }
  }
  if (s.includes('informe ejecutivo')) return '2026-10';
  return null;
}

function parseNumOrNull(val) {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'number' && Number.isFinite(val)) return Math.round(val * 10000) / 10000;
  const str = String(val).trim().replace(/%/g, '').replace(/\./g, '').replace(',', '.');
  if (/^-?\d+(\.\d+)?$/.test(str)) {
    const n = Number(str);
    return Number.isFinite(n) ? Math.round(n * 10000) / 10000 : null;
  }
  return null;
}

async function parseDocxParagraphs(filePath) {
  const buf = fs.readFileSync(filePath);
  const zip = await JSZip.loadAsync(buf);
  const xmlFile = zip.file('word/document.xml');
  if (!xmlFile) return [];
  const xml = await xmlFile.async('string');
  const rawParas = xml.split(/<\/w:p>/);
  const out = [];
  for (const p of rawParas) {
    const texts = [];
    const re = /<w:t[^>]*>([\s\S]*?)<\/w:t>/g;
    let m;
    while ((m = re.exec(p)) !== null) texts.push(m[1]);
    const line = clean(
      texts.join('')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
    );
    if (line) out.push(line);
  }
  return out;
}

function walkFiles(dir, exts) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('~$')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full, exts));
    else if (!exts || exts.includes(path.extname(entry.name).toLowerCase())) out.push(full);
  }
  return out;
}

// ============================================================================
// PARSER DE INFORME EJECUTIVO MENSUAL (RDIR 04)
// ============================================================================
function parseInformeSheet(ws, sectorId, periodo) {
  const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
  const meta = SECTOR_BY_ID.get(sectorId) || { nombre: sectorId };

  let responsable = meta.responsable_default || '';
  let tutor = meta.tutor_default || 'Dirección';
  let fecha_reunion = '';
  let participantes = '';
  let estado_general = 'Favorable, con oportunidades de mejora';
  const resumenLines = [];
  const plan_accion = [];
  const oportunidades_mejora = [];
  const indicadores = [];
  const necesidades_direccion = [];
  const compromisos_acordados = [];

  let section = 0; // 1=Resumen, 2=PA, 3=OM, 4=Indicadores, 5=Necesidades, 6=Compromisos
  let captureResumenNext = false;

  for (let i = 0; i < rows.length; i++) {
    const rawRow = rows[i];
    const r = rawRow.map(clean);
    const nonEmpty = r.filter(Boolean);
    if (nonEmpty.length === 0) continue;
    const first = nonEmpty[0];

    // Section transitions
    if (/^1\.\s+IDENTIFICACI/i.test(first)) { section = 1; continue; }
    if (/^2\.\s+(SEGUIMIENTO|L[IÍ]NEAS)/i.test(first)) { section = 2; captureResumenNext = false; continue; }
    if (/^3\.\s+(REPORTE|OPORTUNIDADES)/i.test(first)) { section = 3; continue; }
    if (/^4\.\s+INDICADORES/i.test(first)) { section = 4; continue; }
    if (/^5\.\s+NECESIDADES/i.test(first)) { section = 5; continue; }
    if (/^6\.\s+(COMPROMISOS|M[ÉE]TRICAS)/i.test(first)) { section = 6; continue; }
    if (/^1\.\s+Diagn[oó]stico/i.test(first)) { section = 99; continue; } // stop notes in ADM

    if (section === 1) {
      for (let c = 0; c < r.length; c++) {
        const cell = r[c];
        const next = r.slice(c + 1).find(Boolean) || '';
        if (/^responsable/i.test(cell) && next && !/responsable/i.test(next)) responsable = next.slice(0, 120);
        else if (/^tutor/i.test(cell) && next) tutor = next.slice(0, 120);
        else if (/^fecha/i.test(cell) && next) fecha_reunion = next.slice(0, 60);
        else if (/^participantes/i.test(cell) && next) participantes = next.slice(0, 240);
        else if (/^estado general/i.test(cell) && next) estado_general = next.slice(0, 120);
      }
      if (/resumen ejecutivo del per[ií]odo/i.test(first)) {
        captureResumenNext = true;
        if (nonEmpty.length > 1) resumenLines.push(nonEmpty.slice(1).join(' '));
        continue;
      }
      if (captureResumenNext && first.length > 12) {
        resumenLines.push(nonEmpty.join(' '));
      }
    } else if (section === 2) {
      if (/^(c[oó]digo|acci[oó]n|#|nro)/i.test(r[0] || '') || /^acci[oó]n\s*\//i.test(r[1] || '')) continue;
      const codigo = r[0] || `PA-${String(plan_accion.length + 1).padStart(2, '0')}`;
      const accion = r[1] || r[0];
      if (!accion || accion.length < 4) continue;
      plan_accion.push({
        codigo: codigo.slice(0, 24),
        accion: accion.slice(0, 300),
        responsable: (r[2] || '').slice(0, 120),
        fecha_objetivo: (r[3] || '').slice(0, 40),
        estado: (r[4] || 'En curso').slice(0, 60),
        avance_mes: (r[5] || '').slice(0, 400),
        dificultad: (r[6] || '').slice(0, 300),
        vinculo_bitrix: '',
      });
    } else if (section === 3) {
      if (/^(c[oó]digo|oportunidad|#|nro|tipo)/i.test(r[0] || '') || /^oportunidad/i.test(r[1] || '')) continue;
      const opp = r[1] || r[0];
      if (!opp || opp.length < 4) continue;
      oportunidades_mejora.push({
        codigo: (r[0] && r[0].length <= 16 ? r[0] : `OM-${String(oportunidades_mejora.length + 1).padStart(2, '0')}`),
        oportunidad: opp.slice(0, 300),
        origen: (r[2] || '').slice(0, 200),
        accion_propuesta: (r[3] || '').slice(0, 300),
        responsable: (r[4] || '').slice(0, 120),
        estado: (r[5] || 'En curso').slice(0, 60),
      });
    } else if (section === 4) {
      if (/^(indicador|eje|dimensi[oó]n|c[oó]digo|#|nro|septiembre|octubre)$/i.test(r[0] || '') || /^indicador$/i.test(r[1] || '')) continue;
      // Detect if col0 is category (like FERT: Actividad | Procedimientos...)
      const hasCategory = r[0] && r[1] && r[2] && /^(actividad|laboratorio|cl[ií]nico|calidad|seguridad|gesti[oó]n|producci[oó]n)$/i.test(r[0]);
      const indName = hasCategory ? `${r[0]} · ${r[1]}` : (r[0] || r[1]);
      if (!indName || indName.length < 3) continue;
      const offset = hasCategory ? 1 : 0;
      const unidad = (r[1 + offset] || '').slice(0, 40);
      const metaVal = (r[2 + offset] || '').slice(0, 120);
      const resAntRaw = rawRow[3 + offset];
      const resActRaw = rawRow[4 + offset];
      const resAnt = parseNumOrNull(resAntRaw);
      const resAct = parseNumOrNull(resActRaw);
      const varNum = parseNumOrNull(rawRow[5 + offset]);
      const tendRaw = clean(r[5 + offset] || r[6 + offset] || '');
      let tendencia = 'Estable';
      if (/mejora|crec|↑/i.test(tendRaw)) tendencia = 'Mejora';
      else if (/deterior|desc|↓/i.test(tendRaw)) tendencia = 'Deterioro';
      else if (resAct === null && resAnt === null) tendencia = 'Sin dato';

      const comentarioParts = [];
      if (resAnt === null && clean(resAntRaw)) comentarioParts.push(`Ant: ${clean(resAntRaw)}`);
      if (resAct === null && clean(resActRaw)) comentarioParts.push(`Act: ${clean(resActRaw)}`);
      if (r[6 + offset]) comentarioParts.push(r[6 + offset]);
      if (r[7 + offset]) comentarioParts.push(r[7 + offset]);

      indicadores.push({
        codigo_salus: '',
        indicador: indName.slice(0, 180),
        unidad,
        meta: metaVal,
        resultado_anterior: resAnt,
        resultado_actual: resAct,
        variacion: varNum,
        tendencia,
        comentario: comentarioParts.join(' · ').slice(0, 400),
      });
    } else if (section === 5) {
      if (/^(tipo|necesidad|#|nro)/i.test(r[0] || '')) continue;
      const nec = r[1] || r[0];
      if (!nec || nec.length < 4) continue;
      necesidades_direccion.push({
        tipo: (r[0] && r[0].length <= 40 ? r[0] : 'Apoyo / decisión'),
        necesidad: nec.slice(0, 300),
        fundamento: (r[2] || '').slice(0, 300),
        decision_requerida: (r[3] || '').slice(0, 300),
        responsable_resolucion: (r[4] || 'Dirección').slice(0, 120),
      });
    } else if (section === 6) {
      if (/^(#|nro|compromiso|servicio)/i.test(r[0] || '')) continue;
      const comp = r[1] || r[0];
      if (!comp || comp.length < 4) continue;
      compromisos_acordados.push({
        nro: compromisos_acordados.length + 1,
        compromiso: comp.slice(0, 300),
        responsable: (r[2] || '').slice(0, 120),
        fecha_seguimiento: (r[3] || 'Próxima reunión').slice(0, 60),
      });
    }
  }

  return {
    sector_id: sectorId,
    servicio_nombre: meta.nombre,
    periodo,
    codigo_registro: 'RDIR 04',
    objetivo_informe: OBJETIVO_RDIR04,
    responsable,
    tutor,
    fecha_reunion: fecha_reunion || 'Registrado desde Excel RDIR 04',
    participantes,
    estado_general,
    resumen_ejecutivo: resumenLines.join('\n\n').slice(0, 4000),
    compromisos_acordados,
    compromisos_sugeridos: [],
    plan_accion,
    oportunidades_mejora,
    indicadores,
    necesidades_direccion,
    hallazgos_notas: [],
    fotos: [],
    insights_clave: [],
  };
}

// ============================================================================
// PARSER DE OBJETIVOS 2027 (Plantilla Institucional)
// ============================================================================
function parseObjetivos2027File(filePath, sectorId) {
  const wb = XLSX.readFile(filePath, { cellDates: true });
  const ws = wb.Sheets[wb.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' }).map(r => r.map(clean));
  const meta = SECTOR_BY_ID.get(sectorId) || { nombre: sectorId };

  let fechaPresentacion = 'Noviembre 2026';
  let headerIdx = -1;
  for (let i = 0; i < Math.min(rows.length, 25); i++) {
    const line = rows[i].join(' ');
    if (/fecha de presentaci[oó]n/i.test(line)) {
      const val = rows[i].find((c, idx) => idx > 0 && c && !/fecha|servicio|sector/i.test(c));
      if (val) fechaPresentacion = val.slice(0, 40);
    }
    if (/objetivo propuesto 2027/i.test(line)) {
      headerIdx = i;
      break;
    }
  }
  if (headerIdx === -1) return [];

  // Skip optional guide row right below header ("¿Qué cambio prioritario...?")
  let startIdx = headerIdx + 1;
  if (rows[startIdx] && /qu[eé] cambio prioritario|gu[ií]a breve/i.test(rows[startIdx].join(' '))) {
    startIdx += 1;
  }

  const objectives = [];
  for (let i = startIdx; i < rows.length; i++) {
    const r = rows[i];
    const nonEmpty = r.filter(Boolean);
    if (nonEmpty.length === 0) continue;
    const joined = nonEmpty.join(' ');
    if (/gu[ií]a breve para completar|nota:|completar entre 3 y 5/i.test(joined)) break;

    // Columns typically: [Nro/OBJ?, Objetivo, Línea base, Resultado esperado, Indicador, Fórmula, Meta, Plazo, Responsable, Acciones, Necesidades]
    // Or col0 = Objetivo directly. Detect by checking if col0 is short code like "1", "OBJ 1"
    const isCol0Num = /^(\d+|obj[\s.-]*\d+)$/i.test(r[0] || '');
    const off = isCol0Num ? 1 : 0;
    const objText = r[0 + off] || '';
    if (!objText || objText.length < 6 || /^ejemplo/i.test(objText)) continue;

    // Split acciones into checklist array
    const rawAcciones = r[7 + off] || r[8 + off] || '';
    const accionesArr = rawAcciones
      ? rawAcciones
          .split(/\n|(?=\b\d+\)\s)|(?=\b\d+\.\s)|;\s+/)
          .map(a => a.replace(/^\d+[.)]\s*/, '').trim())
          .filter(a => a.length >= 4)
          .slice(0, 8)
          .map((texto, idx) => ({ id: `acc_${idx + 1}`, texto, cumplida: false }))
      : [];

    objectives.push({
      sector_id: sectorId,
      servicio_nombre: meta.nombre,
      anio_ejercicio: 2027,
      periodo_etiqueta: 'Noviembre 2026 – Octubre 2027',
      fecha_presentacion: fechaPresentacion,
      orden: objectives.length + 1,
      objetivo: objText.slice(0, 500),
      linea_base: (r[1 + off] || '').slice(0, 500),
      resultado_esperado: (r[2 + off] || '').slice(0, 500),
      indicador: (r[3 + off] || '').slice(0, 300),
      formula_medicion: (r[4 + off] || '').slice(0, 300),
      meta: (r[5 + off] || '').slice(0, 250),
      plazo: (r[6 + off] || 'Octubre 2027').slice(0, 80),
      responsable: meta.responsable_default || meta.nombre,
      acciones_principales: accionesArr,
      necesidades_apoyo: (r[8 + off] || r[9 + off] || '').slice(0, 400),
      estado: 'En formulación',
      progreso_pct: 0,
      vinculo_bitrix: '',
      valor_actual: '',
      notas_seguimiento: `Importado automáticamente desde ${path.basename(filePath)}`,
    });
  }
  return objectives;
}

// ============================================================================
// PARSER DE DOCUMENTO WORD (Revisión 2026 y Resumen Ejecutivo 2026)
// ============================================================================
function structureWordSections(paragraphs) {
  const sections = [];
  let current = { titulo: 'Síntesis Ejecutiva', parrafos: [] };
  const HEADING_RE = /^(s[ií]ntesis ejecutiva|resumen ejecutivo|principales logros|logros del per[ií]odo|desv[ií]os|pendientes|alertas|oportunidades de mejora|indicadores|plan de acci[oó]n|prioridades|conclusi[oó]n|compromisos|recomendaciones|pr[oó]ximos pasos|estado general)/i;

  for (const p of paragraphs) {
    if (p.length <= 95 && HEADING_RE.test(p)) {
      if (current.parrafos.length > 0) sections.push(current);
      current = { titulo: p.replace(/:$/, ''), parrafos: [] };
    } else {
      current.parrafos.push(p);
    }
  }
  if (current.parrafos.length > 0) sections.push(current);
  return sections;
}

async function main() {
  console.log('=== FASE 2: INGESTA MASIVA 36+ SECTORES ===');

  // 1. Seed gob_sectores_catalogo
  console.log(`1. Upserting ${SECTORES_CATALOGO.length} sectores en gob_sectores_catalogo...`);
  const catRows = SECTORES_CATALOGO.map(s => ({
    ...s,
    responsable_default: s.responsable_default || '',
    tutor_default: s.tutor_default || 'Dirección',
    updated_at: new Date().toISOString(),
  }));
  const { error: catErr } = await supabase
    .from('gob_sectores_catalogo')
    .upsert(catRows, { onConflict: 'sector_id' });
  if (catErr) throw new Error('Error catalogo: ' + catErr.message);

  // 2. Parse & seed Informes Ejecutivos (35 xlsx, preserving DXI!)
  const ejecFiles = fs.readdirSync(DIR_EJEC)
    .filter(f => !f.startsWith('~$') && f.toLowerCase().endsWith('.xlsx'))
    .sort();

  let infInserted = 0;
  const templatesBySector = new Map();

  for (const file of ejecFiles) {
    const rawSector = file.replace(/^Inf Ejec\s*/i, '').replace(/\.xlsx$/i, '').trim();
    const sectorId = mapTokenToSectorId(rawSector);
    if (!sectorId) {
      console.warn('  [SKIP Inf Ejec] No mapeado:', file);
      continue;
    }
    if (sectorId === 'DXI') {
      console.log('  [PRESERVED] DXI informes existentes intactos.');
      continue;
    }

    const wb = XLSX.readFile(path.join(DIR_EJEC, file), { cellDates: true });
    for (const sheetName of wb.SheetNames) {
      if (/instructivo|definici|seguimiento/i.test(sheetName)) continue;
      const periodo = parsePeriodoFromSheetName(sheetName);
      if (!periodo) continue;

      const parsed = parseInformeSheet(wb.Sheets[sheetName], sectorId, periodo);
      // Save latest template indicators for catalog
      if (parsed.indicadores.length > 0) {
        templatesBySector.set(
          sectorId,
          parsed.indicadores.map(ind => ({
            codigo_salus: ind.codigo_salus || '',
            indicador: ind.indicador,
            unidad: ind.unidad || 'Cantidad',
            meta: ind.meta || 'Seguimiento mensual',
          }))
        );
      }

      // Check if exists (sector_id + periodo) to upsert cleanly without duplicates
      const { data: existing } = await supabase
        .from('gob_reuniones_informes')
        .select('id')
        .eq('sector_id', sectorId)
        .eq('periodo', periodo)
        .maybeSingle();

      if (existing?.id) {
        const { error } = await supabase
          .from('gob_reuniones_informes')
          .update({ ...parsed, updated_at: new Date().toISOString() })
          .eq('id', existing.id);
        if (error) console.error('  Err update inf', sectorId, periodo, error.message);
        else infInserted++;
      } else {
        const { error } = await supabase
          .from('gob_reuniones_informes')
          .insert(parsed);
        if (error) console.error('  Err insert inf', sectorId, periodo, error.message);
        else infInserted++;
      }
    }
  }
  console.log(`2. Informes Ejecutivos procesados (excl. DXI preservado): ${infInserted}`);

  // Update plantilla_indicadores in gob_sectores_catalogo
  for (const [sectorId, tpl] of templatesBySector.entries()) {
    await supabase
      .from('gob_sectores_catalogo')
      .update({ plantilla_indicadores: tpl, updated_at: new Date().toISOString() })
      .eq('sector_id', sectorId);
  }

  // 3. Parse & seed Objetivos 2027 (deduplicated per sector, preserving DXI!)
  const objFiles = walkFiles(DIR_REV, ['.xlsx'])
    .filter(f => /objetivo/i.test(path.basename(f)) && !/plantilla/i.test(path.basename(f)))
    .sort();

  const objBySector = new Map();
  for (const f of objFiles) {
    const base = path.basename(f).replace(/objetivos?/i, '').replace(/2027.*$/i, '').trim();
    const sectorId = mapTokenToSectorId(base);
    if (!sectorId || sectorId === 'DXI') continue;
    const parsed = parseObjetivos2027File(f, sectorId);
    // Keep the file with more parsed objectives if duplicate files exist
    const prev = objBySector.get(sectorId) || [];
    if (parsed.length >= prev.length && parsed.length > 0) {
      objBySector.set(sectorId, parsed);
    }
  }

  let objInserted = 0;
  for (const [sectorId, list] of objBySector.entries()) {
    // Delete previous 2027 auto-seeded rows for this sector to keep idempotent
    await supabase
      .from('gob_reuniones_objetivos')
      .delete()
      .eq('sector_id', sectorId)
      .eq('anio_ejercicio', 2027);

    const { error } = await supabase
      .from('gob_reuniones_objetivos')
      .insert(list);
    if (error) console.error('  Err insert obj', sectorId, error.message);
    else objInserted += list.length;
  }
  console.log(`3. Objetivos 2027 cargados: ${objInserted} objetivos en ${objBySector.size} sectores (+ DXI preservado)`);

  // 4. Parse Rev 2026 *.docx + Resumenes en Word 2026 -> gob_reuniones_revision
  const revDocs = fs.readdirSync(DIR_REV)
    .filter(f => !f.startsWith('~$') && /^rev 2026/i.test(f) && f.toLowerCase().endsWith('.docx'))
    .sort();

  const revBySector = new Map();
  for (const file of revDocs) {
    const token = file.replace(/^rev 2026\s*/i, '').replace(/\.docx$/i, '').trim();
    const sectorId = mapTokenToSectorId(token);
    if (!sectorId) continue;
    const paras = await parseDocxParagraphs(path.join(DIR_REV, file));
    revBySector.set(sectorId, { file, paras });
  }

  const wordDocs = walkFiles(DIR_WORD, ['.docx']).sort();
  const wordBySector = new Map();
  for (const full of wordDocs) {
    const file = path.basename(full);
    const token = file.replace(/^Resumen_Ejecutivo_/i, '').replace(/\.docx$/i, '').replace(/_/g, ' ').trim();
    const sectorId = mapTokenToSectorId(token);
    if (!sectorId) continue;
    const paras = await parseDocxParagraphs(full);
    const prev = wordBySector.get(sectorId);
    // Prefer the richer summary (50 paras over 13 paras template if two exist)
    if (!prev || paras.length > prev.paras.length) {
      wordBySector.set(sectorId, { file, paras });
    }
  }

  const allRevSectors = new Set([...revBySector.keys(), ...wordBySector.keys()]);
  let revUpserted = 0;
  let wordAttached = 0;

  for (const sectorId of allRevSectors) {
    const meta = SECTOR_BY_ID.get(sectorId) || { nombre: sectorId };
    const revDoc = revBySector.get(sectorId);
    const wordDoc = wordBySector.get(sectorId);

    const { data: existing } = await supabase
      .from('gob_reuniones_revision')
      .select('id')
      .eq('sector_id', sectorId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    const wordFields = wordDoc
      ? {
          resumen_word_2026_titulo: `Resumen Ejecutivo 2026 — ${meta.nombre}`,
          resumen_word_2026_contenido: structureWordSections(wordDoc.paras),
          resumen_word_2026_texto: wordDoc.paras.join('\n\n').slice(0, 18000),
          resumen_word_2026_archivo_origen: wordDoc.file,
          resumen_word_2026_updated_at: new Date().toISOString(),
        }
      : {};

    if (wordDoc) wordAttached++;

    // Preserve DXI's existing Revision text; only attach Resumen Word 2026!
    if (sectorId === 'DXI' && existing?.id) {
      if (wordDoc) {
        await supabase
          .from('gob_reuniones_revision')
          .update({ ...wordFields, updated_at: new Date().toISOString() })
          .eq('id', existing.id);
      }
      console.log('  [PRESERVED] DXI revisión intacta (+ Resumen Word 2026 adjuntado).');
      continue;
    }

    const revParas = revDoc?.paras || [];
    const sintesis = revParas.slice(0, 6).join('\n\n').slice(0, 2500);
    const payload = {
      sector_id: sectorId,
      servicio_nombre: meta.nombre,
      periodo_evaluado: 'Julio – Octubre 2026',
      periodos_incluidos: ['2026-07', '2026-08', '2026-09', '2026-10'],
      sintesis_ejecutiva: sintesis || (wordDoc ? wordDoc.paras.slice(0, 4).join('\n\n').slice(0, 2000) : ''),
      metodologia: `Revisión por la Dirección 2026 consolidada a partir de ${revDoc?.file || wordDoc?.file || 'documentación oficial'}.`,
      conclusion_direccion: revParas.slice(-4).join('\n\n').slice(0, 1500),
      ...wordFields,
      updated_at: new Date().toISOString(),
    };

    if (existing?.id) {
      const { error } = await supabase
        .from('gob_reuniones_revision')
        .update(payload)
        .eq('id', existing.id);
      if (error) console.error('  Err update rev', sectorId, error.message);
      else revUpserted++;
    } else {
      const { error } = await supabase
        .from('gob_reuniones_revision')
        .insert(payload);
      if (error) console.error('  Err insert rev', sectorId, error.message);
      else revUpserted++;
    }
  }

  console.log(`4. Revisiones 2026 procesadas: ${revUpserted} | Resúmenes Word 2026 adjuntados: ${wordAttached}`);
  console.log('=== FASE 2 COMPLETADA ===');
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
