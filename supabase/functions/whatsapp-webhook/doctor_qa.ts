/**
 * doctor_qa.ts — Respuesta Inteligente de Parámetros de Prestadores con Principio de Mínima Divulgación.
 * Compartido entre Betina v1 (index.ts) y Betina v2 (betina_v2.ts).
 *
 * Reglas estrictas:
 * 1. Resuelve el profesional por mención explícita o contexto reciente (último turno confirmado / agenda elegida).
 * 2. Pre-sanitiza los parámetros del médico eliminando alias bancarios, CBU, códigos internos y notas administrativas.
 * 3. Responde ÚNICAMENTE lo que el paciente preguntó (sin volcar el resto del parámetro).
 * 4. Si el dato consultado no consta con certeza, retorna `canAnswer: false` para derivar a agente sin inventar.
 */

let cachedDoctorParams: { rows: any[]; ts: number } | null = null;

function normStr(s: string): string {
    return String(s || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

export function sanitizePatientFirstName(raw: string | null | undefined): string {
    const clean = String(raw || '')
        .replace(/[^\p{L}\s]/gu, '')
        .trim()
        .split(/\s+/)[0] || '';
    if (clean.length < 2) return '';
    return clean.charAt(0).toUpperCase() + clean.slice(1).toLowerCase();
}

export function isDoctorParameterQuestion(text: string): boolean {
    const t = String(text || '').trim();
    if (!t || t.length < 6) return false;
    // Debe contener una consulta concreta sobre cobertura, pago/adicional, particular, edad o sede del médico
    const hasParamQuestion =
        /\b(recibe|atiende|acepta|trabaja\s*con|adicional|coseguro|plus|pagar\s*algo|hay\s*que\s*pagar|cu[aá]nto\s*(?:sale|cobra|cuesta|hay\s*que\s*pagar|es\s*el\s*adicional|sale\s*la\s*consulta)|consulta\s*particular|valor\s*particular|cobra\s*(?:plus|adicional|algo)|atiende\s*ni[ñn]os|desde\s*qu[eé]\s*edad|en\s*qu[eé]\s*sede|d[oó]nde\s*atiende)\b/i.test(t) ||
        (/\b(obra\s*social|provincia|ospe|osde|sancor|damsu|swiss|galeno|iosfa|medife|avalian|particular)\b/i.test(t) &&
            /(\?|recibe|atiende|acepta|pagar|cobra|sale|cuesta|adicional|doctora|doctor|dr\.?|dra\.?|m[eé]dic[oa])/i.test(t));

    if (!hasParamQuestion) return false;
    // Evitar interceptar pedidos puros de cancelación/reprogramación sin pregunta de cobertura/pago
    if (/\b(cancelar|anular|reprogramar|cambiar\s*(el|mi)\s*turno)\b/i.test(t) && !/\b(recibe|pagar|adicional|coseguro|cobra|particular)\b/i.test(t)) {
        return false;
    }
    return true;
}

/**
 * Pre-sanitiza `condiciones_consulta` ANTES de enviarlo al LLM:
 * elimina alias bancarios, CBU, códigos internos de facturación, teléfonos privados y notas de cómo sacar la orden.
 */
export function sanitizeDoctorConditionsForPatient(raw: string): string {
    if (!raw) return '';
    const lines = String(raw).split(/\r?\n/);
    const cleanLines: string[] = [];

    for (let line of lines) {
        const low = line.toLowerCase();
        // Descartar líneas con datos bancarios / alias / CBU / matrícula / códigos internos Sancor
        if (/\b(alias|cbu|cvu|mercadopago|mp\s*\(|matr[ií]cula|mp:|cuit)\b/i.test(low)) continue;
        if (/^\s*\*?\s*sancor\s*:\s*\d+/i.test(line)) continue;

        // Quitar fragmentos internos dentro de líneas válidas
        line = line
            .replace(/\b(?:con\s+ops\s+)?c[oó]d(?:igo)?\.?\s*:?\s*\d{4,8}\b/gi, '')
            .replace(/\bsacar\s+con\s+["']?[^"'\n]+["']?/gi, '')
            .replace(/\(por\s+sanatorio[^)]*\)/gi, '')
            .replace(/\b(?:cel|tel|wsp|whatsapp)\s*:?\s*[\d\s\-+()]{7,}/gi, '')
            .replace(/\s{2,}/g, ' ')
            .trim();

        if (line && line !== '*' && line !== '-') {
            cleanLines.push(line);
        }
    }
    return cleanLines.join('\n').trim();
}

async function getDoctorParametersPool(supabase: any): Promise<any[]> {
    const now = Date.now();
    if (cachedDoctorParams && now - cachedDoctorParams.ts < 300000 && cachedDoctorParams.rows.length > 0) {
        return cachedDoctorParams.rows;
    }
    try {
        const { data } = await supabase
            .from('contact_center_doctor_parameters')
            .select('id, profesional_nombre, especialidad, consultorio_actual, condiciones_consulta');
        if (Array.isArray(data) && data.length > 0) {
            cachedDoctorParams = { rows: data, ts: now };
            return data;
        }
    } catch (e) {
        console.warn('[doctor_qa] Error cargando contact_center_doctor_parameters:', e);
    }
    return cachedDoctorParams?.rows || [];
}

function extractDoctorNameFromMessages(recentMessages: Array<{ content?: string; direction?: string }> = []): string | null {
    // Recorrer del más reciente al más antiguo buscando confirmaciones de turno ("Profesional: CASTUMA, ALEJANDRA" o "Dr./Dra. ...")
    for (let i = recentMessages.length - 1; i >= 0; i--) {
        const txt = String(recentMessages[i]?.content || '');
        if (!txt) continue;
        const profMatch = txt.match(/Profesional:\s*\*?([A-ZÁÉÍÓÚÑ][A-ZÁÉÍÓÚÑa-záéíóúñ\s,.-]{3,60}?)\*?(?:\n|$)/i);
        if (profMatch?.[1]) return profMatch[1].trim();
        const drMatch = txt.match(/\b(?:Dr\.?|Dra\.?)\s+([A-ZÁÉÍÓÚÑ][a-záéíóúñA-ZÁÉÍÓÚÑ]+(?:\s+[A-ZÁÉÍÓÚÑ][a-záéíóúñA-ZÁÉÍÓÚÑ]+){0,2})/);
        if (drMatch?.[1]) return drMatch[1].trim();
    }
    return null;
}

function matchDoctorInPool(queryName: string, pool: any[]): any | null {
    const qNorm = normStr(queryName).replace(/\b(dr|dra|doctor|doctora|lic|prof)\b/g, '').trim();
    if (!qNorm || qNorm.length < 3) return null;
    const tokens = qNorm.split(' ').filter((w) => w.length >= 3);
    if (tokens.length === 0) return null;

    let best: any = null;
    let bestScore = 0;
    for (const d of pool) {
        const dNorm = normStr(d.profesional_nombre || '');
        if (!dNorm) continue;
        const dTokens = dNorm.split(' ').filter((w) => w.length >= 3);
        let hits = 0;
        for (const t of tokens) {
            if (dTokens.some((dt) => dt === t || (t.length >= 5 && dt.startsWith(t)))) hits++;
        }
        if (hits === 0) continue;
        const score = hits * 10 + (dTokens[0] === tokens[0] ? 5 : 0);
        if (score > bestScore) {
            bestScore = score;
            best = d;
        }
    }
    return bestScore >= 10 ? best : null;
}

function findDoctorMentionedInText(text: string, pool: any[]): any | null {
    const tNorm = normStr(text);
    const words = new Set(tNorm.split(' ').filter((w) => w.length >= 4));
    const STOP = new Set([
        'hola', 'tengo', 'obra', 'social', 'provincia', 'ospe', 'osde', 'sancor', 'damsu', 'swiss',
        'recibe', 'atiende', 'doctora', 'doctor', 'pagar', 'algo', 'cuanto', 'sale', 'consulta',
        'particular', 'adicional', 'turno', 'para', 'quiero', 'saber', 'coseguro', 'plus', 'sede',
        'santa', 'luis', 'buenas', 'tardes', 'dias', 'gracias', 'favor', 'medico', 'medica',
    ]);
    const candidates = Array.from(words).filter((w) => !STOP.has(w));
    if (candidates.length === 0) return null;

    let best: any = null;
    let bestScore = 0;
    for (const d of pool) {
        const dTokens = normStr(d.profesional_nombre || '').split(' ').filter((w) => w.length >= 4);
        if (dTokens.length === 0) continue;
        // Exigir coincidencia con el apellido (primer token)
        const surname = dTokens[0];
        if (!candidates.includes(surname)) continue;
        let score = 10;
        for (const dt of dTokens.slice(1)) {
            if (candidates.includes(dt)) score += 5;
        }
        if (score > bestScore) {
            bestScore = score;
            best = d;
        }
    }
    return best;
}

function prettyDoctorName(raw: string): string {
    const clean = String(raw || '').trim();
    if (!clean) return 'el profesional';
    // Convertir "CASTUMA, MARIA ALEJANDRA" o "CASTUMA ALEJANDRA" a Title Case legible
    const parts = clean.includes(',')
        ? clean.split(',').reverse().map((s) => s.trim()).join(' ')
        : clean;
    return parts
        .toLowerCase()
        .split(/\s+/)
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(' ');
}

export interface DoctorQaResult {
    handled: boolean;
    canAnswer: boolean;
    answerText?: string;
    doctorName?: string;
    reason?: string;
}

/**
 * Intenta responder una pregunta puntual sobre parámetros del profesional bajo Principio de Mínima Divulgación.
 */
export async function answerDoctorParameterQuestion({
    supabase,
    geminiApiKey,
    text,
    patientFirstName = '',
    explicitDoctorName = null,
    recentMessages = [],
    convDoctor = null,
    upcomingTurnos = [],
}: {
    supabase: any;
    geminiApiKey: string;
    text: string;
    patientFirstName?: string;
    explicitDoctorName?: string | null;
    recentMessages?: Array<{ content?: string; direction?: string }>;
    convDoctor?: string | null;
    upcomingTurnos?: Array<{ medico?: string; fechaLabel?: string; fecha?: string; hora?: string; sede?: string }>;
}): Promise<DoctorQaResult> {
    if (!isDoctorParameterQuestion(text)) {
        return { handled: false, canAnswer: false };
    }

    const pool = await getDoctorParametersPool(supabase);
    if (!pool.length) {
        return { handled: false, canAnswer: false, reason: 'empty_pool' };
    }

    // 1. Resolver el profesional en orden de prioridad
    let doctorRow =
        findDoctorMentionedInText(text, pool) ||
        (explicitDoctorName ? matchDoctorInPool(explicitDoctorName, pool) : null) ||
        (() => {
            const fromMsgs = extractDoctorNameFromMessages(recentMessages);
            return fromMsgs ? matchDoctorInPool(fromMsgs, pool) : null;
        })() ||
        (convDoctor ? matchDoctorInPool(convDoctor, pool) : null) ||
        (upcomingTurnos?.[0]?.medico ? matchDoctorInPool(upcomingTurnos[0].medico, pool) : null);

    if (!doctorRow || !doctorRow.condiciones_consulta) {
        return { handled: false, canAnswer: false, reason: 'doctor_not_resolved' };
    }

    const sanitizedParams = sanitizeDoctorConditionsForPatient(doctorRow.condiciones_consulta);
    if (!sanitizedParams) {
        return { handled: false, canAnswer: false, reason: 'empty_sanitized_params' };
    }

    if (!geminiApiKey) {
        return { handled: false, canAnswer: false, reason: 'no_gemini_key' };
    }

    const docDisplay = prettyDoctorName(doctorRow.profesional_nombre);
    const cleanName = sanitizePatientFirstName(patientFirstName);
    const matchedTurno = upcomingTurnos?.find((t) =>
        matchDoctorInPool(t.medico || '', [doctorRow])
    ) || null;

    const systemPrompt = `Sos el asistente virtual de Sanatorio Argentino (San Juan).
Tu única tarea es responder la consulta puntual del paciente usando EXCLUSIVAMENTE los parámetros sanitizados del profesional.

REGLAS ESTRICTAS DE MÍNIMA DIVULGACIÓN (OBLIGATORIAS):
1. Respondé ÚNICAMENTE lo que el paciente preguntó explícitamente. NADA MÁS.
2. Si el paciente preguntó por una o dos obras sociales puntuales (ej. Provincia y OSPE), respondé SOLO por esas obras sociales. PROHIBIDO listar otras obras sociales que el médico recibe o no recibe.
3. Si el paciente preguntó si hay que pagar algo teniendo obra social, informá ÚNICAMENTE el adicional/coseguro con obra social. PROHIBIDO mencionar el precio de consulta particular si no preguntó por particular.
4. Si el paciente preguntó por consulta particular, informá ÚNICAMENTE el valor particular, sin mencionar adicionales de obra social.
5. PROHIBIDO agregar indicaciones administrativas de cómo sacar la orden, códigos de facturación, matrículas, alias bancarios, CBU o datos que el paciente no pidió.
6. CERO INVENCIÓN: si la obra social o el dato específico que preguntó el paciente NO está explícitamente confirmado o negado en los parámetros del profesional, devolvé canAnswer: false.
7. Tono cálido, argentino y ultra conciso (máximo 2 o 3 líneas, usando *negritas* de WhatsApp). No incluyas saludo ni pie de menú (los agregamos por fuera).

Devolvé SOLO un JSON válido:
{"canAnswer": true|false, "answer": "texto conciso o vacío si canAnswer=false"}`;

    const userPrompt = `PROFESIONAL: ${docDisplay} (${doctorRow.especialidad || ''})
SEDE/CONSULTORIO: ${doctorRow.consultorio_actual || ''}
PARÁMETROS SANITIZADOS:
${sanitizedParams}

PREGUNTA DEL PACIENTE:
${text}`;

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5000);
    try {
        const resp = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-lite:generateContent?key=${geminiApiKey}`,
            {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                signal: ctrl.signal,
                body: JSON.stringify({
                    contents: [{ role: 'user', parts: [{ text: `${systemPrompt}\n\n${userPrompt}` }] }],
                    generationConfig: {
                        temperature: 0.0,
                        maxOutputTokens: 220,
                        responseMimeType: 'application/json',
                    },
                }),
            }
        );
        clearTimeout(timer);
        if (!resp.ok) return { handled: false, canAnswer: false, reason: `http_${resp.status}` };
        const json = await resp.json();
        const rawOut = json?.candidates?.[0]?.content?.parts?.[0]?.text || '';
        const parsed = JSON.parse(rawOut);

        if (!parsed?.canAnswer || !parsed?.answer || String(parsed.answer).trim().length < 6) {
            return { handled: true, canAnswer: false, doctorName: docDisplay, reason: 'info_not_in_params' };
        }

        const saludo = cleanName ? `¡Hola *${cleanName}*! 😊 ` : `¡Hola! 😊 `;
        let finalReply = `${saludo}${String(parsed.answer).trim()}`;
        if (matchedTurno && (matchedTurno.fechaLabel || matchedTurno.fecha)) {
            const fTxt = matchedTurno.fechaLabel || matchedTurno.fecha;
            const hTxt = matchedTurno.hora ? ` a las ${String(matchedTurno.hora).slice(0, 5)} hs` : '';
            finalReply += `\n\nTu turno del *${fTxt}${hTxt}* sigue confirmado.`;
        }

        return {
            handled: true,
            canAnswer: true,
            answerText: finalReply,
            doctorName: docDisplay,
        };
    } catch (e: any) {
        clearTimeout(timer);
        console.warn('[doctor_qa] Error Gemini:', e?.message || e);
        return { handled: false, canAnswer: false, reason: 'llm_error' };
    }
}
