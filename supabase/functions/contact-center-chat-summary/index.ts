// Supabase Edge Function: contact-center-chat-summary
// Sanatorio Argentino - Contact Center AI Assistant & Provider Matcher
// Genera resumen ejecutivo de la solicitud del paciente, datos detectados y parámetros automáticos del prestador

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { buildCorsHeaders, verifyEdgeAuth } from '../_shared/security.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const OPENAI_API_KEY = Deno.env.get('OPENAI_API_KEY') ?? '';
const GEMINI_API_KEY = Deno.env.get('GEMINI_API_KEY') ?? '';

Deno.serve(async (req) => {
    const corsHeaders = buildCorsHeaders(req);

    if (req.method === 'OPTIONS') {
        return new Response('ok', { headers: corsHeaders });
    }

    if (req.method !== 'POST') {
        return new Response(JSON.stringify({ error: 'Method not allowed' }), {
            status: 405,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
    }

    const auth = await verifyEdgeAuth(req, { allowTrustedOriginFallback: true });
    if (!auth.ok) {
        return new Response(JSON.stringify({ error: auth.error }), {
            status: 401,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
    }

    try {
        const body = await req.json();
        const { phone, force = false } = body;

        if (!phone) {
            return new Response(JSON.stringify({ error: 'phone is required' }), {
                status: 400,
                headers: { ...corsHeaders, 'Content-Type': 'application/json' },
            });
        }

        if (!OPENAI_API_KEY && !GEMINI_API_KEY) {
            return new Response(JSON.stringify({ error: 'Neither OPENAI_API_KEY nor GEMINI_API_KEY configured' }), {
                status: 500,
                headers: { ...corsHeaders, 'Content-Type': 'application/json' },
            });
        }

        const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

        // 1. Obtener conversación actual
        const { data: conv } = await supabase
            .from('contact_center_conversations')
            .select('*')
            .eq('phone', phone)
            .maybeSingle();

        // GUARDA DE AHORRO DE TOKENS #1:
        // Si la llamada es automática (!force) y el paciente todavía está interactuando con el Bot (aún no terminó de pedir ni pasó a Sin Asignar),
        // NO gastar tokens de OpenAI en cada paso intermedio del menú.
        if (!force && conv && (conv.status === 'bot' || (conv.bot_active === true && conv.bot_stage !== 'esperando_agente' && !conv.assigned_agent_id))) {
            console.log(`[chat-summary] ⏭️ Omitiendo resumen automático para ${phone}: paciente aún escribiendo en flujo del bot (stage: ${conv.bot_stage}).`);
            return new Response(
                JSON.stringify({
                    ok: true,
                    skipped: true,
                    reason: 'still_in_bot_flow',
                    summary: conv.ai_summary || null,
                }),
                { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
            );
        }

        // 1.1 Consultar si el paciente tiene turnos online agendados por DNI
        let turnosOnlineInfo = 'Sin turnos online agendados.';
        if (conv?.dni) {
            try {
                const { data: tOnline } = await supabase
                    .from('contact_center_turnos_online')
                    .select('*')
                    .eq('dni', conv.dni)
                    .limit(2);
                if (tOnline && tOnline.length > 0) {
                    turnosOnlineInfo = tOnline.map((t: any) => {
                        const first = Array.isArray(t.turnos) && t.turnos.length > 0 ? t.turnos[0] : null;
                        return `• Profesional: ${t.prestador_nombre || 'Asignado'} | Fecha: ${first?.fechaTurno || t.fechas_resumen} ${first?.horaInicio || ''} hs | Agenda: ${t.agenda_nombre || first?.agenda || ''}`;
                    }).join('\n');
                }
            } catch (tErr) {
                console.warn('[chat-summary] Error consultando turnos online:', tErr);
            }
        }

        // 2. Obtener los mensajes más RECIENTES del chat (orden descendente para tomar los últimos)
        const { data: slimMsgs } = await supabase
            .from('whatsapp_messages')
            .select('id, content, direction, sender_name, media_type, created_at, order_analysis:raw_payload->order_analysis')
            .eq('phone', phone)
            .eq('line_id', 'contact_center')
            .order('created_at', { ascending: false })
            .limit(50);
        const rawMessages = (slimMsgs || []).map((m: any) => ({ ...m, raw_payload: { order_analysis: m.order_analysis } }));

        // Delimitar la sesión activa actual:
        // No incluir mensajes de conversaciones o consultas finalizadas semanas o meses atrás.
        const sessionMsgs: any[] = [];
        for (const msg of (rawMessages || [])) {
            const content = (msg.content || '').toLowerCase();
            // Si ya recolectamos mensajes de la sesión actual y topamos con un mensaje de cierre previo del sanatorio, cortamos
            if (sessionMsgs.length > 0 && (
                content.includes('damos por finalizada esta conversación') ||
                content.includes('nos sumarías un montón dejándonos 5 estrellas') ||
                content.includes('finalizar atención') ||
                content.includes('cualquier otra consulta estamos a tu disposición') ||
                content.includes('encuesta de satisfacción')
            )) {
                break;
            }
            // Si hay un salto temporal mayor a 4 días con respecto al mensaje más reciente recolectado, es una sesión anterior
            if (sessionMsgs.length > 0) {
                const newestDate = new Date(sessionMsgs[0].created_at).getTime();
                const msgDate = new Date(msg.created_at).getTime();
                if (!isNaN(newestDate) && !isNaN(msgDate) && (newestDate - msgDate) > 4 * 24 * 60 * 60 * 1000) {
                    break;
                }
            }
            sessionMsgs.push(msg);
        }

        // Invertir para presentar la conversación en orden cronológico real a OpenAI
        const messages = sessionMsgs.reverse();

        if (messages.length === 0 && !conv) {
            return new Response(JSON.stringify({ error: 'No messages or conversation found for this phone' }), {
                status: 404,
                headers: { ...corsHeaders, 'Content-Type': 'application/json' },
            });
        }

        // GUARDA DE AHORRO DE TOKENS #2 (IDEMPOTENCIA Y ANTI-DUPLICADOS):
        // Identificar el último mensaje entrante del paciente. Si ya fue resumido en conv.ai_summary.last_summarized_msg_id
        // y no es una ejecución manual forzada (force=true), devolver el resumen en caché con 0 tokens consumidos.
        const incomingMessages = messages.filter((m: any) => m.direction === 'incoming');
        const latestIncomingMsg = incomingMessages.length > 0 ? incomingMessages[incomingMessages.length - 1] : null;
        const latestIncomingMsgId = latestIncomingMsg?.id ? String(latestIncomingMsg.id) : null;

        if (
            !force &&
            conv?.ai_summary?.resumen_solicitud &&
            latestIncomingMsgId &&
            String(conv.ai_summary.last_summarized_msg_id || '') === latestIncomingMsgId
        ) {
            console.log(`[chat-summary] ⚡ Resumen ya actualizado para ${phone} (msg_id: ${latestIncomingMsgId}). Retornando caché (0 tokens).`);
            return new Response(
                JSON.stringify({
                    ok: true,
                    cached: true,
                    summary: conv.ai_summary,
                }),
                { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
            );
        }

        // Formatear transcripción para OpenAI
        const chatTranscript = messages.map(m => {
            const role = m.direction === 'incoming' ? 'Paciente' : (m.direction === 'note' ? 'Nota Interna' : (m.sender_name || 'Agente'));
            let text = m.content || `[${m.media_type || 'archivo'}]`;
            const analysis = m.raw_payload?.order_analysis || m.order_analysis;
            if (analysis) {
                text += `\n[FOTO DE ORDEN MÉDICA ANALIZADA:\nEstudio solicitado en la orden: ${analysis.estudio || ''}\nMédico Solicitante (profesional que prescribió la orden en papel, NO es el prestador a consultar): ${analysis.solicitante || ''}\nMatrícula Solicitante: ${analysis.matricula || ''}\nDiagnóstico: ${analysis.diagnostico || ''}\nFecha: ${analysis.fecha_solicitud || ''}]`;
            }
            return `${role}: ${text}`;
        }).join('\n\n');

        // 2.1 Búsqueda inteligente y optimizada de candidatos a prestadores médicos en el texto del chat
        // Para nutrir el contexto del prompt con altísima fidelidad y consumo mínimo de tokens (<40 tokens)
        const STOPWORDS_PRESTADORES = new Set([
            'hola', 'buen', 'dia', 'dias', 'tarde', 'tardes', 'noche', 'noches',
            'turno', 'turnos', 'para', 'cuando', 'tiene', 'cualquier', 'horario',
            'es', 'mi', 'con', 'quien', 'le', 'coordino', 'gracias', 'por', 'favor',
            'atencion', 'consulta', 'saber', 'necesito', 'quiero', 'pedir', 'sacar',
            'sanatorio', 'argentino', 'erica', 'leal', 'flor', 'datos', 'dni', 'solicito',
            'paciente', 'hacer', 'hacerme', 'ver', 'verme', 'atender', 'atenderme',
            'buenos', 'buenas', 'informacion', 'social', 'obra', 'provincia', 'control',
            'anual', 'numero', 'comunicarme', 'tengo', 'este', 'esta', 'tenia', 'leer'
        ]);

        // Nombres de las agentes del Contact Center: el paciente suele saludarlas por su nombre
        // ("Hola Daniela") y eso NO es un pedido de turno con un médico homónimo.
        const normalizeWord = (w: string) => (w || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        const agentNameTokens = new Set<string>();
        for (const m of messages) {
            if (m.direction === 'incoming') continue;
            (m.sender_name || '').split(/[^A-Za-zÁÉÍÓÚáéíóúÑñ]+/).forEach((t: string) => { if (t.length >= 3) agentNameTokens.add(normalizeWord(t)); });
            const soyMatch = normalizeWord(m.content || '').match(/\bsoy\s+([a-z]{3,})/g) || [];
            soyMatch.forEach((s: string) => agentNameTokens.add(s.replace(/^soy\s+/, '')));
        }
        for (const m of messages) {
            if (m.direction !== 'incoming') continue;
            const vocatives = normalizeWord(m.content || '').match(/\b(hola|gracias|buen dia|buenos dias|buenas tardes|buenas)\s*,?\s+([a-z]{3,})/g) || [];
            vocatives.forEach((v: string) => { const last = v.split(/[\s,]+/).pop(); if (last) agentNameTokens.add(last); });
        }
        agentNameTokens.forEach(t => STOPWORDS_PRESTADORES.add(t));

        const fullIncomingText = messages
            .filter(m => m.direction === 'incoming' && m.content)
            .map(m => m.content)
            .join(' ');

        const cleanIncoming = (fullIncomingText || '')
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '');

        const incomingTokens = cleanIncoming.split(/[\s,.\-_/]+/).filter(Boolean);
        const bigrams: [string, string][] = [];
        for (let i = 0; i < incomingTokens.length - 1; i++) {
            const w1 = incomingTokens[i];
            const w2 = incomingTokens[i + 1];
            if (w1.length >= 3 && w2.length >= 3 && !STOPWORDS_PRESTADORES.has(w1) && !STOPWORDS_PRESTADORES.has(w2) && !/^\d+$/.test(w1) && !/^\d+$/.test(w2)) {
                bigrams.push([w1, w2]);
            }
        }

        const candidateDoctorsMap = new Map<string, any>();

        // a) Probar bigramas (máxima prioridad y especificidad: ej. "daniela saldivar")
        for (const [w1, w2] of bigrams) {
            try {
                const { data: bDocs } = await supabase
                    .from('contact_center_doctor_parameters')
                    .select('id, profesional_nombre, especialidad, condiciones_consulta, consultorio_actual')
                    .ilike('profesional_nombre', `%${w1}%`)
                    .ilike('profesional_nombre', `%${w2}%`)
                    .limit(3);

                if (bDocs && bDocs.length > 0) {
                    for (const doc of bDocs) {
                        candidateDoctorsMap.set(doc.id, {
                            ...doc,
                            score: 10,
                            matchedTerm: `${w1} ${w2}`
                        });
                    }
                }
            } catch (_) {}
        }

        // b) Si no hay bigramas encontrados, probar palabras individuales (longitud >= 4)
        if (candidateDoctorsMap.size === 0) {
            const candidateWords = Array.from(new Set(
                cleanIncoming.split(/[^a-z]+/).filter(w => w.length >= 4 && !STOPWORDS_PRESTADORES.has(w))
            ));
            for (const w of candidateWords.slice(0, 5)) {
                try {
                    const { data: wDocs } = await supabase
                        .from('contact_center_doctor_parameters')
                        .select('id, profesional_nombre, especialidad, condiciones_consulta, consultorio_actual')
                        .ilike('profesional_nombre', `%${w}%`)
                        .limit(2);

                    if (wDocs && wDocs.length > 0) {
                        for (const doc of wDocs) {
                            if (!candidateDoctorsMap.has(doc.id)) {
                                candidateDoctorsMap.set(doc.id, {
                                    ...doc,
                                    score: 3,
                                    matchedTerm: w
                                });
                            }
                        }
                    }
                } catch (_) {}
            }
        }

        const candidateDoctorsList = Array.from(candidateDoctorsMap.values())
            .filter((c: any) => !/\b(guardia|vacunatorio|laboratorio|citologia|curaciones)\b/i.test(c.profesional_nombre))
            .sort((a: any, b: any) => b.score - a.score)
            .slice(0, 3);

        // Formatear bloque para el prompt
        let doctorsContextPrompt = '';
        if (candidateDoctorsList.length > 0) {
            const doctorsLines = candidateDoctorsList.map((d: any) => {
                let esp = d.especialidad || 'Consulta Médica';
                if (d.condiciones_consulta) {
                    const cUpper = d.condiciones_consulta.toUpperCase();
                    if (cUpper.includes('GINECOL') || cUpper.includes('OBSTETR')) esp = 'Ginecología / Obstetricia';
                    else if (cUpper.includes('PEDIATR')) esp = 'Pediatría';
                    else if (cUpper.includes('CARDIOL')) esp = 'Cardiología';
                    else if (cUpper.includes('CLINIC')) esp = 'Medicina Clínica';
                    else if (cUpper.includes('TRAUMAT')) esp = 'Traumatología';
                    else if (cUpper.includes('DERMAT')) esp = 'Dermatología';
                }
                return `• Prestador en Cartilla: ${d.profesional_nombre} | Especialidad: ${esp} (Coincide con texto del paciente: "${d.matchedTerm}")`;
            }).join('\n');

            if (candidateDoctorsList[0].score < 10) {
                doctorsContextPrompt = `\nPOSIBLES COINCIDENCIAS DE BAJA CONFIANZA EN CARTILLA (solo una palabra suelta):\n${doctorsLines}\n\nATENCIÓN: estas coincidencias pueden ser falsas (ej: el paciente saluda a la agente por su nombre de pila). Úsalas SOLO si el paciente pide claramente turno con ese profesional; en caso contrario ignóralas y deja "doctor_detectado.nombre_aproximado" en null.\n`;
            } else
            doctorsContextPrompt = `\nPRESTADORES MÉDICOS DE SANATORIO ARGENTINO DETECTADOS EN LA CONVERSACIÓN:\n${doctorsLines}\n\nREGLA ESTRICTA SOBRE PRESTADORES DETECTADOS:\nEl paciente ha mencionado a uno de los profesionales médicos arriba listados. DEBES identificarlo sin dudar en "doctor_detectado.nombre_aproximado" (usa el nombre común del médico), asignarle su especialidad correspondiente en "doctor_detectado.especialidad_mencionada", y en "resumen_solicitud" especificar con claridad que solicita turno con dicho profesional (incluso si no dijo la palabra "doctor/a" ni "médico/a").\n`;
        }

        // 3. Ejecutar análisis con OpenAI GPT-4o
        console.log(`[chat-summary] Analizando conversación para ${phone} con los ${messages.length} mensajes de la sesión activa (${candidateDoctorsList.length} médicos candidatos)...`);

        const prompt = `Eres el Asistente Clínico y Administrativo de Inteligencia Artificial del Contact Center de Sanatorio Argentino en San Juan, Argentina.
Tu misión es asistir al OPERADOR humano (las agentes de atención) resumiendo de forma EXACTA y FIEL qué necesita el paciente en su consulta ACTUAL, qué datos aportó y qué médico o estudio solicita.

IMPORTANTE: El paciente NO verá este texto; es exclusivamente para la pantalla de la operadora.
Prioriza ESTRICTAMENTE los mensajes de la consulta actual. NUNCA inventes necesidades ni asumas trámites que el paciente no solicitó en esta conversación.

Analiza el siguiente historial de conversación y los datos del paciente:

DATOS ACTUALES REGISTRADOS EN FICHA:
- Nombre: ${conv?.nombre_completo || 'No informado'}
- DNI: ${conv?.dni || 'No informado'}
- Obra Social: ${conv?.obra_social || 'No informada'}
- Motivo Registrado: ${conv?.motivo_consulta || 'No especificado'}
- Médico/Especialidad en Ficha: ${conv?.medico_o_especialidad || 'No especificado'}
- Teléfono: ${phone}
- TURNOS ONLINE AGENDADOS EN EL SISTEMA:
${turnosOnlineInfo}
${doctorsContextPrompt}
HISTORIAL DE LA CONSULTA ACTUAL (Cronológico):
${chatTranscript || 'Sin mensajes de texto todavía.'}

REGLAS CRÍTICAS DE EXTRACCIÓN:
1. NUNCA interpretes verbos, pronombres ni palabras comunes como doctores (ej: 'hacerme', 'hacer', 'sacarme', 'sacar', 'pedirme', 'pedir', 'verme', 'ver', 'atenderme').
2. NUNCA fuerces "Chequeo Preventivo de Salud" a menos que el paciente lo pida con esas palabras exactas ("chequeo preventivo", "circuito preventivo", "chequeo de salud"). Si el paciente solicita un turno médico para una especialidad o profesional, o si solo saluda y aporta datos para un turno sin nombrar el circuito de chequeo, clasifícalo como "Turno nuevo".
3. Si el paciente pide un turno pero no especificó médico ni especialidad, descríbelo con fidelidad. PERO si mencionó a un profesional médico o se listó arriba en los prestadores detectados, DEBES nombrarlo y asignarlo.
4. Si el paciente menciona explícitamente "chequeo preventivo" o "circuito preventivo":
   - "tipo_tramite": "Chequeo Preventivo de Salud"
   - "doctor_detectado.nombre_aproximado": null
   - "doctor_detectado.estudio_solicitado": "Chequeo Preventivo de Salud"
   - "resumen_solicitud": "El paciente solicita coordinar turno para el Circuito de Chequeo Preventivo de Salud."
5. Si el paciente menciona "prevenir", "programa prevenir", "turno para prevenir":
   - "tipo_tramite": "Programa Prevenir (OSP)"
   - "doctor_detectado.nombre_aproximado": null
   - "doctor_detectado.estudio_solicitado": "Programa Prevenir (Ginecología + Mamografía OSP)"
   - "resumen_solicitud": "El paciente solicita coordinar turno para el Programa Prevenir de Obra Social Provincia (OSP)."
6. Si el paciente confirma o informa su obra social o prepaga y su plan (ej: "sigo con sancor salud plan 1500" o "tengo osde 210"), extrae la entidad en "obra_social" y el plan específico en "plan_obra_social".
7. REGLA ESTRICTA SOBRE ÓRDENES MÉDICAS Y MÉDICO SOLICITANTE:
   En las fotos de órdenes médicas o prescripciones analizadas, el profesional médico que firma o figura como "Solicitante" o "Médico Solicitante" (ej: "Dra. Paola G. García") es quien prescribió el estudio, NO es el prestador solicitado por el paciente.
   NUNCA coloques al médico solicitante de la orden médica en "doctor_detectado.nombre_aproximado".
   El campo "doctor_detectado.nombre_aproximado" DEBE SER ÚNICA Y EXCLUSIVAMENTE el profesional médico o especialista por el cual el PACIENTE pregunte o solicite turno explícitamente en el texto de sus mensajes en el chat (por ejemplo, si el paciente escribe "quiero turno con el Dr. Correa" o "con la Dra. Gómez").
   Si el paciente solo envió la orden médica para autorizar o coordinar un turno del estudio prescripto y NO pidió expresamente a ningún médico en sus mensajes de texto, "doctor_detectado.nombre_aproximado" DEBE SER estrictamente null.
8. REGLA ESTRICTA SOBRE DNI Y FECHAS/HORARIOS:
   - Si la ficha registrada ya posee un DNI válido (${conv?.dni}), DEBES mantener ese DNI en "datos_paciente.dni" a menos que el paciente en el chat haya informado explícitamente una corrección o DNI diferente.
   - NUNCA inventes o concatenes fechas y horas de turnos (como 'el día 21/10 a las 13 hs', '21/10 10 am', etc.) para formar un DNI. '21101300' o cualquier combinación similar de día, mes y hora NO es un DNI.
   - Un DNI argentino es estrictamente un número de 7 u 8 dígitos provisto explícitamente por el paciente para identificarse. Si el paciente no brindó su documento en el chat y no figura en la ficha, deja "datos_paciente.dni": null.

Debes responder ÚNICAMENTE un objeto JSON válido con la siguiente estructura exacta:
{
  "resumen_solicitud": "Resumen conciso, fiel y directo en 1 o 2 oraciones de qué necesita el paciente en esta consulta actual y qué trámite está solicitando",
  "tipo_tramite": "Turno nuevo | Reprogramación de turno | Autorización de estudio | Chequeo Preventivo de Salud | Programa Prevenir (OSP) | Consulta por guardia | Información general | Otro",
  "datos_paciente": {
    "nombre_completo": "Nombre y apellido del paciente detectado o null",
    "dni": "DNI del paciente (solo números) o null",
    "obra_social": "Obra Social o Prepaga (ej: OSP, DAMSUP, OSDE, Sancor Salud, Particular) o null",
    "plan_obra_social": "Plan informado por el paciente (ej: 'Plan 1500', '210', 'Plata', etc.) o null",
    "fecha_nacimiento": "DD/MM/AAAA o null",
    "telefono": "${phone}",
    "departamento": "Departamento de San Juan (ej: Capital, Rawson, Rivadavia, etc.) o null",
    "es_paciente_existente": true/false/null
  },
  "doctor_detectado": {
    "nombre_aproximado": "Nombre o apellido del médico mencionado explícitamente por el paciente en el texto del chat (ej: 'Correa', 'Correa Gustavo', 'Mariana Godoy', 'Orlando Gomez', 'Daniela Saldivar') o null si no se menciona ningún doctor",
    "especialidad_mencionada": "Especialidad médica mencionada (ej: Ginecología, Medicina Familiar, Cardiología, Ecografía, Pediatría) o null",
    "estudio_solicitado": "Nombre de la práctica o estudio solicitada (ej: Programa Prevenir, Chequeo Preventivo de Salud, Consulta médica, Ecodoppler, etc.) o null"
  }
} `;

        const summaryStartTime = Date.now();
        let rawContent = '{}';
        let usedModel = 'gpt-4o-mini';
        let summaryExecMs = 0;

        if (OPENAI_API_KEY) {
            try {
                const aiRes = await fetch('https://api.openai.com/v1/chat/completions', {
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
                            { role: 'user', content: prompt }
                        ]
                    }),
                });

                if (aiRes.ok) {
                    const aiJson = await aiRes.json();
                    summaryExecMs = Date.now() - summaryStartTime;
                    rawContent = aiJson.choices?.[0]?.message?.content || '{}';

                    // Log de telemetría de tokens y costo
                    if (aiJson.usage) {
                        const promptTok = aiJson.usage.prompt_tokens || 0;
                        const compTok = aiJson.usage.completion_tokens || 0;
                        const cost = ((promptTok * 0.15) + (compTok * 0.60)) / 1_000_000;
                        supabase.from('contact_center_ai_usage_logs').insert({
                            phone: phone || null,
                            service_name: 'chat_summary',
                            model: 'gpt-4o-mini',
                            prompt_tokens: promptTok,
                            completion_tokens: compTok,
                            total_tokens: aiJson.usage.total_tokens || (promptTok + compTok),
                            estimated_cost_usd: cost,
                            execution_ms: summaryExecMs,
                            metadata: { message_count: messages.length }
                        }).then(({ error }: any) => {
                            if (error) console.warn('[chat-summary] Error guardando log de uso:', error.message);
                        }).catch(() => {});
                    }
                } else {
                    const errText = await aiRes.text();
                    console.warn(`[chat-summary] OpenAI falló (${aiRes.status}): ${errText}. Activando fallback a Gemini...`);
                }
            } catch (err: any) {
                console.warn(`[chat-summary] Error conectando con OpenAI: ${err.message}. Activando fallback a Gemini...`);
            }
        }

        // Fallback automático de alta velocidad a Google Gemini Flash si OpenAI falló o no tiene saldo
        if ((!rawContent || rawContent === '{}') && GEMINI_API_KEY) {
            try {
                const geminiStartTime = Date.now();
                const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent?key=${GEMINI_API_KEY}`;
                const geminiRes = await fetch(geminiUrl, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        contents: [{ role: 'user', parts: [{ text: prompt }] }],
                        generationConfig: {
                            temperature: 0.1,
                            response_mime_type: 'application/json'
                        }
                    })
                });

                if (geminiRes.ok) {
                    const gData = await geminiRes.json();
                    summaryExecMs = Date.now() - geminiStartTime;
                    rawContent = gData.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
                    usedModel = 'gemini-flash-latest';
                    console.log(`[chat-summary] ✅ Resumen generado exitosamente vía Gemini Flash en ${summaryExecMs}ms.`);
                } else {
                    const gErr = await geminiRes.text();
                    console.error(`[chat-summary] Gemini falló (${geminiRes.status}): ${gErr}`);
                    throw new Error(`Proveedores de IA no disponibles: OpenAI y Gemini (${geminiRes.status})`);
                }
            } catch (gEx: any) {
                console.error(`[chat-summary] Excepción en llamada a Gemini: ${gEx.message}`);
                throw gEx;
            }
        }

        if (!rawContent || rawContent === '{}') {
            throw new Error('No se pudo obtener respuesta de ningún modelo de IA disponible');
        }

        const parsed = JSON.parse(rawContent);

        // 4. Recopilar médicos solicitantes de órdenes médicas adjuntas en el chat
        const orderSolicitantes: string[] = [];
        for (const m of messages) {
            const analysis = m.raw_payload?.order_analysis || m.order_analysis;
            if (analysis?.solicitante && typeof analysis.solicitante === 'string') {
                const solClean = analysis.solicitante
                    .replace(/\b(dr|dra|doctor|doctora|m\.?p\.?|\d+)\b\.?/gi, '')
                    .trim()
                    .toLowerCase();
                if (solClean.length >= 3) {
                    orderSolicitantes.push(solClean);
                }
            }
        }

        // Recopilar texto explícito enviado por el paciente (para validar si nombró al médico en el chat)
        const patientTextMessages = messages
            .filter(m => m.direction === 'incoming' && m.content && !['[image]', '[audio]', '[document]', '[archivo]'].includes(m.content.trim()))
            .map(m => m.content.toLowerCase())
            .join(' ');

        // Búsqueda automática de parámetros del prestador si se detectó médico
        let matchedDoctor = null;
        let detectedDoctorName = parsed.doctor_detectado?.nombre_aproximado;

        // Salvaguarda determinística: Si OpenAI no asignó doctor_detectado pero el pre-matching detectó con alta confianza a un prestador de cartilla
        const isProgramTramite = /prevenir|chequeo preventivo/i.test(parsed.tipo_tramite || '');
        const hasHighConfidenceCandidate = candidateDoctorsList.length > 0 && candidateDoctorsList[0].score >= 10;

        // Programa Prevenir / Chequeo: no hay prestador salvo que el paciente lo nombre con nombre y apellido
        if (isProgramTramite && !hasHighConfidenceCandidate && parsed.doctor_detectado) {
            parsed.doctor_detectado.nombre_aproximado = null;
            detectedDoctorName = null;
        }

        // Descartar doctores cuyo nombre solo coincide con el nombre de una agente (saludo al operador)
        if (detectedDoctorName && !hasHighConfidenceCandidate) {
            const dWords = normalizeWord(detectedDoctorName).replace(/\b(dr|dra|doctor|doctora)\b\.?/g, '').split(/\s+/).filter((w: string) => w.length >= 3);
            const nonAgentWords = dWords.filter((w: string) => !agentNameTokens.has(w) && normalizeWord(patientTextMessages).includes(w));
            if (nonAgentWords.length === 0) {
                console.log(`[chat-summary] Descartando doctor '${detectedDoctorName}': solo coincide con nombre de agente o no figura en el texto del paciente.`);
                detectedDoctorName = null;
                if (parsed.doctor_detectado) parsed.doctor_detectado.nombre_aproximado = null;
            }
        }

        // Salvaguarda determinística: solo con coincidencia de alta confianza (nombre + apellido)
        if (!detectedDoctorName && hasHighConfidenceCandidate && !isProgramTramite) {
            const topCandidate = candidateDoctorsList[0];
            const cleanName = topCandidate.profesional_nombre.replace(/\s+SLS.*$/i, '').replace(/^(dr|dra)\.?\s+/i, '').trim();
            detectedDoctorName = cleanName;
            if (parsed.doctor_detectado) {
                parsed.doctor_detectado.nombre_aproximado = cleanName;
                if (!parsed.doctor_detectado.especialidad_mencionada) {
                    let esp = topCandidate.especialidad || 'Consulta Médica';
                    if (topCandidate.condiciones_consulta) {
                        const cUpper = topCandidate.condiciones_consulta.toUpperCase();
                        if (cUpper.includes('GINECOL') || cUpper.includes('OBSTETR')) esp = 'Ginecología';
                        else if (cUpper.includes('PEDIATR')) esp = 'Pediatría';
                        else if (cUpper.includes('CARDIOL')) esp = 'Cardiología';
                        else if (cUpper.includes('CLINIC')) esp = 'Medicina Clínica';
                        else if (cUpper.includes('TRAUMAT')) esp = 'Traumatología';
                    }
                    parsed.doctor_detectado.especialidad_mencionada = esp;
                }
            }
            if (parsed.resumen_solicitud && (parsed.resumen_solicitud.includes('no especificó') || parsed.resumen_solicitud.includes('aún no'))) {
                parsed.resumen_solicitud = `El paciente solicita coordinar un turno médico con la profesional ${cleanName} (${parsed.doctor_detectado?.especialidad_mencionada || 'Especialista'}).`;
            }
        }

        if (!detectedDoctorName && !isProgramTramite && conv?.medico_o_especialidad && !/circuito|programa|guardia/i.test(conv.medico_o_especialidad)) {
            detectedDoctorName = conv.medico_o_especialidad;
        }

        const BLOCKED_NAMES = ['hacerme', 'hacer', 'sacar', 'sacarme', 'pedir', 'pedirme', 'ver', 'verme', 'chequeo', 'preventivo', 'prevenir'];
        if (detectedDoctorName && BLOCKED_NAMES.some(b => detectedDoctorName.toLowerCase().includes(b))) {
            detectedDoctorName = null;
            if (parsed.doctor_detectado) parsed.doctor_detectado.nombre_aproximado = null;
        }

        // VALIDACIÓN ESTRICTA: El médico solicitante de la orden médica NUNCA debe ser el prestador detectado
        // a menos que el paciente lo haya solicitado explícitamente en el texto del chat
        if (detectedDoctorName && orderSolicitantes.length > 0) {
            const cleanCheck = detectedDoctorName.replace(/\b(dr|dra|doctor|doctora)\b\.?/gi, '').trim().toLowerCase();
            const docWords = cleanCheck.split(/\s+/).filter((w: string) => w.length >= 3);
            const isMatchSolicitante = orderSolicitantes.some(sol => docWords.some((w: string) => sol.includes(w)));
            const isMentionedInChatText = docWords.some((w: string) => patientTextMessages.includes(w));

            if (isMatchSolicitante && !isMentionedInChatText) {
                console.log(`[chat-summary] Descartando prestador '${detectedDoctorName}' porque es el médico solicitante de la orden médica y no fue consultado en el texto del chat.`);
                detectedDoctorName = null;
                if (parsed.doctor_detectado) parsed.doctor_detectado.nombre_aproximado = null;
            }
        }

        if (detectedDoctorName && detectedDoctorName.length >= 3) {
            const isDoctorFemale = /\b(doctora|dra\.?)\b/i.test(detectedDoctorName) || /\b(doctora|dra\.?)\b/i.test(chatTranscript);
            const isDoctorMale = (/\b(doctor|dr\.?)\b/i.test(detectedDoctorName) || /\b(doctor|dr\.?)\b/i.test(chatTranscript)) && !isDoctorFemale;

            // Limpiar palabras comunes ("dr", "dra", "doctor", "doctora")
            const cleanDocSearch = detectedDoctorName
                .replace(/\b(dr|dra|doctor|doctora)\b\.?/gi, '')
                .replace(/^\([^)]+\)\s*/, '')
                .replace(/\s*\([^)]+\)$/, '')
                .trim();

            const words = cleanDocSearch.split(/\s+/).filter((w: string) => w.length >= 3 && !['ssln', 'sanatorio'].includes(w.toLowerCase()));

            // 1. Prioridad: Búsqueda compuesta con todos los tokens (ej: "Correa" AND "Gustavo")
            if (words.length >= 2) {
                try {
                    let compQuery = supabase
                        .from('contact_center_doctor_parameters')
                        .select('id, profesional_nombre, especialidad, consultorio_actual, condiciones_consulta');

                    for (const w of words) {
                        compQuery = compQuery.ilike('profesional_nombre', `%${w}%`);
                    }

                    const { data: compDocs } = await compQuery.limit(5);
                    if (compDocs && compDocs.length > 0) {
                        const best = compDocs.find((d: any) => d.condiciones_consulta) || compDocs[0];
                        matchedDoctor = {
                            id: best.id,
                            profesional_nombre: best.profesional_nombre,
                            especialidad: best.especialidad,
                            consultorio_actual: best.consultorio_actual,
                            condiciones_consulta: best.condiciones_consulta,
                            coincidencia: words.join(' ')
                        };
                    }
                } catch (compErr) {
                    console.warn('[chat-summary] Error en búsqueda compuesta de doctor:', compErr);
                }
            }

            // 2. Fallback: búsqueda palabra por palabra respetando género
            if (!matchedDoctor) {
                for (const word of words) {
                    const { data: docs } = await supabase
                        .from('contact_center_doctor_parameters')
                        .select('id, profesional_nombre, especialidad, consultorio_actual, condiciones_consulta')
                        .ilike('profesional_nombre', `%${word}%`)
                        .limit(10);

                    if (docs && docs.length > 0) {
                        let best = docs[0];
                        if (isDoctorMale) {
                            best = docs.find((d: any) => !d.profesional_nombre.toUpperCase().includes('DRA.') && d.condiciones_consulta) || 
                                   docs.find((d: any) => !d.profesional_nombre.toUpperCase().includes('DRA.')) || docs[0];
                        } else if (isDoctorFemale) {
                            best = docs.find((d: any) => d.profesional_nombre.toUpperCase().includes('DRA.') && d.condiciones_consulta) || 
                                   docs.find((d: any) => d.profesional_nombre.toUpperCase().includes('DRA.')) || docs[0];
                        } else {
                            best = docs.find((d: any) => d.condiciones_consulta) || docs[0];
                        }

                        matchedDoctor = {
                            id: best.id,
                            profesional_nombre: best.profesional_nombre,
                            especialidad: best.especialidad,
                            consultorio_actual: best.consultorio_actual,
                            condiciones_consulta: best.condiciones_consulta,
                            coincidencia: word
                        };
                        break;
                    }
                }
            }
        }

        // Si no se encontró por médico pero sí por especialidad
        if (!matchedDoctor && parsed.doctor_detectado?.especialidad_mencionada) {
            const spec = parsed.doctor_detectado.especialidad_mencionada.trim();
            if (spec.length >= 4 && !/^consulta( m[eé]dica)?$/i.test(spec)) {
                const { data: docsBySpec } = await supabase
                    .from('contact_center_doctor_parameters')
                    .select('id, profesional_nombre, especialidad, consultorio_actual, condiciones_consulta')
                    .ilike('especialidad', `%${spec}%`)
                    .not('condiciones_consulta', 'is', null)
                    .limit(1);

                if (docsBySpec && docsBySpec.length > 0) {
                    matchedDoctor = {
                        id: docsBySpec[0].id,
                        profesional_nombre: docsBySpec[0].profesional_nombre,
                        especialidad: docsBySpec[0].especialidad,
                        consultorio_actual: docsBySpec[0].consultorio_actual,
                        condiciones_consulta: docsBySpec[0].condiciones_consulta,
                        coincidencia: `Especialidad: ${spec}`
                    };
                }
            }
        }

        // Sanitizar y validar DNI aportado por IA o en el texto del chat
        const isDateHourArtifact = (val: any) => {
            if (!val) return false;
            const clean = String(val).replace(/\D/g, '');
            // Detecta concatenaciones DDMMHHMM (ej: 21101300 -> 21/10 13:00)
            return /^(?:0[1-9]|[12]\d|3[01])(?:0[1-9]|1[0-2])(?:[01]\d|2[0-3])(?:00|15|30|45)$/.test(clean);
        };

        // Detectar si el paciente escribió explícitamente un DNI válido de 7-8 dígitos en los mensajes de la sesión actual
        const explicitDniMatches = (patientTextMessages.match(/\b\d{7,8}\b/g) || []).filter((d: string) => {
            const n = parseInt(d, 10);
            return n >= 3000000 && n <= 99999999 && !isDateHourArtifact(d);
        });
        const explicitDniFromChat = explicitDniMatches.length > 0 ? explicitDniMatches[explicitDniMatches.length - 1] : null;

        let matchedPatientFromChat: any = null;
        if (parsed.datos_paciente) {
            let aiDni = parsed.datos_paciente.dni ? String(parsed.datos_paciente.dni).replace(/\D/g, '').trim() : null;
            if (aiDni && isDateHourArtifact(aiDni)) {
                console.warn(`[chat-summary] Descartando DNI espurio/artefacto de fecha y hora: ${aiDni}`);
                aiDni = null;
            }
            // Si el paciente informó un DNI explícito en el chat actual, ese DNI tiene prioridad sobre cualquier DNI previo de otro familiar en el mismo teléfono
            const targetDni = explicitDniFromChat || (aiDni && patientTextMessages.includes(aiDni) ? aiDni : null) || (conv?.dni && conv.dni !== 'A verificar' && !/^[A-Za-z]/.test(conv.dni) ? String(conv.dni).trim() : aiDni);
            parsed.datos_paciente.dni = targetDni || null;

            if (targetDni) {
                try {
                    const { data: pByDni } = await supabase
                        .from('hospital_pacientes')
                        .select('id_paciente, dni, nombre, coseguro, nhc, fecha_nacimiento, centro')
                        .eq('dni', targetDni)
                        .limit(1)
                        .maybeSingle();
                    if (pByDni) {
                        matchedPatientFromChat = pByDni;
                        parsed.datos_paciente.nombre_completo = pByDni.nombre;
                        parsed.datos_paciente.obra_social = parsed.datos_paciente.obra_social || pByDni.coseguro || null;
                        parsed.datos_paciente.fecha_nacimiento = pByDni.fecha_nacimiento || parsed.datos_paciente.fecha_nacimiento || null;
                        parsed.datos_paciente.es_paciente_existente = true;
                    }
                } catch (_) {}
            }
        }

        const finalSummary = {
            ...(conv?.ai_summary || {}),
            ...parsed,
            prestador_matched: matchedDoctor || null,
            last_summarized_msg_id: latestIncomingMsgId,
            generated_at: new Date().toISOString(),
        };

        // 5. Persistir en contact_center_conversations
        const updates: Record<string, any> = {
            ai_summary: finalSummary,
            updated_at: new Date().toISOString(),
        };

        // Si en el chat se identificó un DNI explícito (ej. esposa/familiar que comparte teléfono), asociar la conversación a ese paciente
        if (matchedPatientFromChat) {
            updates.dni = matchedPatientFromChat.dni;
            updates.nombre_completo = matchedPatientFromChat.nombre;
            if (matchedPatientFromChat.coseguro) updates.obra_social = matchedPatientFromChat.coseguro;
            if (matchedPatientFromChat.nhc) updates.nhc = matchedPatientFromChat.nhc;
            if (matchedPatientFromChat.fecha_nacimiento) updates.fecha_nacimiento = matchedPatientFromChat.fecha_nacimiento;
            updates.es_paciente_existente = true;
        } else {
            // Actualizar campos que la IA detectó y estaban vacíos
            if (parsed.datos_paciente?.nombre_completo && (!conv?.nombre_completo || conv?.nombre_completo.includes('@') || conv?.nombre_completo.startsWith('Paciente'))) {
                updates.nombre_completo = parsed.datos_paciente.nombre_completo;
            }
            if (parsed.datos_paciente?.dni && (!conv?.dni || conv?.dni === 'A verificar' || explicitDniFromChat) && !isDateHourArtifact(parsed.datos_paciente.dni)) {
                updates.dni = parsed.datos_paciente.dni;
            }
        }
        if (parsed.datos_paciente?.obra_social && (!conv?.obra_social || conv?.obra_social === 'A consultar' || conv?.obra_social.toLowerCase().includes('particular'))) {
            const planSuffix = parsed.datos_paciente.plan_obra_social ? ` (${parsed.datos_paciente.plan_obra_social})` : '';
            updates.obra_social = `${parsed.datos_paciente.obra_social}${planSuffix}`.trim();
        }
        if (parsed.datos_paciente?.fecha_nacimiento && (!conv?.fecha_nacimiento || conv?.fecha_nacimiento === 'No informada')) {
            updates.fecha_nacimiento = parsed.datos_paciente.fecha_nacimiento;
        }
        if (parsed.datos_paciente?.departamento && !conv?.departamento) {
            updates.departamento = parsed.datos_paciente.departamento;
        }
        if (parsed.resumen_solicitud && (!conv?.motivo_consulta || conv?.motivo_consulta === 'Consulta general')) {
            updates.motivo_consulta = parsed.resumen_solicitud.substring(0, 150);
        }
        if (matchedDoctor?.profesional_nombre && !conv?.medico_o_especialidad) {
            updates.medico_o_especialidad = matchedDoctor.profesional_nombre;
        }

        // Si la conversación tenía previamente registrado a un médico que en realidad era el solicitante de la orden, limpiarlo
        if (conv?.medico_o_especialidad && orderSolicitantes.length > 0) {
            const cleanConvDoc = conv.medico_o_especialidad.replace(/\b(dr|dra|doctor|doctora)\b\.?/gi, '').trim().toLowerCase();
            const convWords = cleanConvDoc.split(/\s+/).filter((w: string) => w.length >= 3);
            const convIsSolicitante = orderSolicitantes.some(sol => convWords.some((w: string) => sol.includes(w)));
            const convInText = convWords.some((w: string) => patientTextMessages.includes(w));
            if (convIsSolicitante && !convInText) {
                console.log(`[chat-summary] Limpiando medico_o_especialidad previo (${conv.medico_o_especialidad}) porque correspondía al médico solicitante de la orden.`);
                updates.medico_o_especialidad = null;
            }
        }

        await supabase
            .from('contact_center_conversations')
            .update(updates)
            .eq('phone', phone);

        console.log(`[chat-summary] ✅ Resumen generado y guardado para ${phone}:`, parsed.resumen_solicitud);

        return new Response(
            JSON.stringify({
                ok: true,
                summary: finalSummary,
            }),
            {
                status: 200,
                headers: { ...corsHeaders, 'Content-Type': 'application/json' },
            }
        );
    } catch (error: any) {
        console.error('[chat-summary] Error fatal:', error);
        return new Response(
            JSON.stringify({ ok: false, error: error.message || 'Error generando resumen' }),
            {
                status: 500,
                headers: { ...corsHeaders, 'Content-Type': 'application/json' },
            }
        );
    }
});
