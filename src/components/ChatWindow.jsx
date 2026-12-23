/**
 * ChatWindow — Mini CRM WhatsApp con estilo MSN Messenger moderno
 * Modal centrado tipo ventana de chat con burbujas, soporte de media y composer
 * Features: Emojis, envío de imágenes, grabación de audio, polling + realtime
 */

import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
    X, Send, Paperclip, Mic, Image as ImageIcon, Play, Pause,
    Phone, MessageSquare, Clock, CheckCheck, Check, Volume2,
    Download, Smile, Square, Loader, Loader2, Zap, Settings,
    Shield, AlertTriangle, FileText, FileSpreadsheet, File, RefreshCw, Copy, CheckCircle,
    ExternalLink, Eye,
} from 'lucide-react';
import { fetchMessages, markAsRead, saveOutgoingMessage, subscribeToMessages, upsertCrmContact, fetchWhatsAppLines, getAssignedLine, assignLine } from '../services/chatService';
import { sendWhatsAppMessage } from '../services/builderbotApi';
import { fetchShortcuts } from '../services/shortcutService';
import { fetchMetaTemplates, sendMetaTemplate } from '../services/metaTemplateService';
import { markTemplateSentIfPending } from '../services/surgeryService';
import { supabase } from '../lib/supabase';
import ShortcutManager from './ShortcutManager';

// Emojis populares organizados
const EMOJI_LIST = [
    '😀', '😂', '🤣', '😊', '😍', '🥰', '😘', '😎', '🤩', '🥳',
    '😅', '😆', '😉', '😋', '😜', '🤪', '😝', '🤑', '🤗', '🤭',
    '👍', '👎', '👏', '🙌', '🤝', '💪', '✌️', '🤞', '🫶', '❤️',
    '🔥', '⭐', '✅', '❌', '⚠️', '🏥', '💊', '🩺', '📋', '📞',
    '🙏', '💯', '🎉', '🎊', '👋', '👌', '🤙', '📌', '⏰', '🗓️',
];

// === META TEMPLATE VARIABLE SYSTEM v2 (heurísticas + localStorage mapping + auto-envío) ===

const META_VAR_STORAGE_KEY = 'meta_template_var_mappings';

// Labels humanos por fieldKey
const FIELD_LABELS = {
    nombre: 'Nombre del paciente',
    fecha_cirugia: 'Fecha de cirugía',
    medico: 'Médico / Profesional',
    obra_social: 'Obra Social / Cobertura',
    presupuesto: 'Presupuesto / Importe',
    deuda: 'Deuda / Saldo',
};

// Formatear fecha legible
const formatDateAR = (fecha) => {
    if (!fecha) return '';
    try {
        const d = new Date(fecha + 'T12:00:00');
        return d.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric' });
    } catch { return fecha; }
};

// Resolver valor concreto a partir de un fieldKey y el contexto del paciente
const resolveFieldFromContext = (fieldKey, context, patientName) => {
    const obraSocial = context?.obraSocial || context?.surgery?.obra_social || '';
    const medico = context?.medico || context?.surgery?.medico || '';
    const fechaCirugia = context?.fechaCirugia || context?.surgery?.fecha_cirugia || '';
    const totalPresupuesto = context?.presupuestoTotal || context?.budget?.importe_total || '';
    const deudaTotal = context?.deudaTotal || context?.debt?.deuda_total || '';

    const map = {
        nombre: patientName || '',
        fecha_cirugia: formatDateAR(fechaCirugia),
        medico: medico || '',
        obra_social: obraSocial || '',
        presupuesto: totalPresupuesto ? (typeof totalPresupuesto === 'number' ? `$${totalPresupuesto.toLocaleString('es-AR')}` : totalPresupuesto) : '',
        deuda: deudaTotal ? (typeof deudaTotal === 'number' ? `$${deudaTotal.toLocaleString('es-AR')}` : deudaTotal) : '',
    };
    return map[fieldKey] ?? '';
};

// Recuperar mapeo guardado para una plantilla específica
const getStoredMapping = (templateName) => {
    try {
        const stored = localStorage.getItem(META_VAR_STORAGE_KEY);
        if (!stored) return null;
        const mappings = JSON.parse(stored);
        return mappings[templateName] || null;
    } catch { return null; }
};

// Guardar mapeo variable→fieldKey para una plantilla
const saveTemplateMapping = (templateName, vars) => {
    try {
        const stored = localStorage.getItem(META_VAR_STORAGE_KEY);
        const mappings = stored ? JSON.parse(stored) : {};
        const mapping = {};
        vars.forEach(v => {
            if (v.fieldKey) mapping[v.index] = v.fieldKey;
        });
        if (Object.keys(mapping).length > 0) {
            mappings[templateName] = mapping;
            localStorage.setItem(META_VAR_STORAGE_KEY, JSON.stringify(mappings));
        }
    } catch { /* silent */ }
};

// Heurística mejorada para detectar el fieldKey de una variable por su contexto textual
const guessMetaVariableFieldKey = (index, templateText) => {
    if (!templateText) return null;
    const placeholder = `{{${index}}}`;
    const placeholderPos = templateText.indexOf(placeholder);
    if (placeholderPos === -1) return null;

    // Ventana de contexto amplia (80 chars a cada lado)
    const start = Math.max(0, placeholderPos - 80);
    const end = Math.min(templateText.length, placeholderPos + 80);
    const ctx = templateText.substring(start, end).toLowerCase();

    // 1. Nombre — saludos, menciones de paciente
    if (/hola|estimad[oa]|paciente|querid[oa]|bienvenid[oa]|se[ñn]or[a]?|nombre|sr[a]?\./.test(ctx)) return 'nombre';
    // 2. Fecha de cirugía — programado, turno, intervención, etc.
    if (/cirug[íi]a|fecha|turno|d[íi]a|programad[oa]|procedimiento|intervenci[oó]n|pr[oó]ximamente|agendad[oa]|cita|horario|jornada|estudio/.test(ctx)) return 'fecha_cirugia';
    // 3. Médico
    if (/m[ée]dic[oa]|dr[a]?\.|doctor[a]?|profesional|cirujano|especialista/.test(ctx)) return 'medico';
    // 4. Obra Social
    if (/obra social|prepaga|cobertura|mutual|osde|seguro|afiliaci[oó]n/.test(ctx)) return 'obra_social';
    // 5. Presupuesto/Dinero
    if (/importe|\$|presupuesto|monto|factura|pago|abonar|costo|valor/.test(ctx)) return 'presupuesto';
    // 6. Deuda
    if (/deuda|saldo|pendiente|adeuda/.test(ctx)) return 'deuda';

    // Fallback por índice convencional
    if (index === 1) return 'nombre';
    if (index === 2) return 'fecha_cirugia';
    if (index === 3) return 'medico';

    return null;
};

// Parser principal: extrae variables, aplica mapeo guardado > heurística > fallback
const getMetaTemplateVariables = (tpl, context, patientName) => {
    const bodyComponent = tpl.components?.find(c => c.type === 'BODY');
    const text = bodyComponent?.text || '';
    const matches = text.match(/\{\{(\d+)\}\}/g);
    if (!matches) return [];

    const indices = [];
    matches.forEach(m => {
        const idx = Number(m.replace(/\{\{|\}\}/g, ''));
        if (!indices.includes(idx)) indices.push(idx);
    });
    indices.sort((a, b) => a - b);

    const templateName = tpl.name || tpl.templateName || '';
    const storedMapping = getStoredMapping(templateName);

    return indices.map(idx => {
        // 1. Intentar mapeo guardado primero (fuente de verdad)
        if (storedMapping && storedMapping[idx]) {
            const fieldKey = storedMapping[idx];
            const value = resolveFieldFromContext(fieldKey, context, patientName);
            return { index: idx, value, fieldKey };
        }
        // 2. Heurística de detección de campo
        const fieldKey = guessMetaVariableFieldKey(idx, text);
        const value = fieldKey ? resolveFieldFromContext(fieldKey, context, patientName) : '';
        return { index: idx, value, fieldKey };
    });
};

/**
 * Identifica metadatos de documentos, imágenes y audios para renderizar
 * tarjetas visuales idénticas a Contact Center y WhatsApp
 */
function getDocumentMeta(url, explicitType = '', caption = '', text = '') {
    if (!url && !explicitType) return null;
    const cleanUrl = String(url || '').toLowerCase();
    const cleanCaption = String(caption || '').trim();
    const cleanText = String(text || '').trim();
    
    const isVoiceNoteEvent = cleanText.startsWith('_event_voice_note_') || cleanCaption.startsWith('_event_voice_note_');
    const isAudio = explicitType === 'audio' || explicitType === 'voice' || isVoiceNoteEvent || /\.(mp3|ogg|oga|opus|wav|m4a|aac|webm)($|\?)/i.test(cleanUrl) || cleanUrl.includes('/audio') || cleanUrl.includes('audio_') || cleanUrl.includes('voice');
    const isSticker = explicitType === 'sticker' || cleanText === '[sticker]' || cleanCaption === '[sticker]' || cleanUrl.includes('/sticker') || (cleanUrl.includes('.webp') && !explicitType);
    const isImage = !isAudio && !isSticker && (explicitType === 'image' || /\.(jpe?g|png|gif|bmp|svg)($|\?)/i.test(cleanUrl));
    const isPdf = !isAudio && !isImage && !isSticker && (cleanUrl.includes('.pdf') || explicitType === 'pdf' || cleanCaption.toLowerCase().endsWith('.pdf') || cleanText.toLowerCase().endsWith('.pdf'));
    const isWord = !isAudio && !isImage && !isSticker && (cleanUrl.includes('.docx') || cleanUrl.includes('.doc') || explicitType === 'word' || cleanCaption.toLowerCase().includes('.doc') || cleanText.toLowerCase().includes('.doc'));
    const isExcel = !isAudio && !isImage && !isSticker && (cleanUrl.includes('.xlsx') || cleanUrl.includes('.xls') || cleanUrl.includes('.csv') || explicitType === 'excel' || cleanCaption.toLowerCase().includes('.xls') || cleanText.toLowerCase().includes('.xls') || cleanCaption.toLowerCase().includes('.csv'));
    const isTxt = !isAudio && !isImage && !isSticker && !isPdf && !isWord && !isExcel && (cleanUrl.includes('.txt') || cleanCaption.toLowerCase().endsWith('.txt') || cleanText.toLowerCase().endsWith('.txt'));
    
    let fileType = 'document';
    let label = 'Documento Adjunto';
    let color = '#2563EB';
    let bgColor = '#EFF6FF';
    let borderColor = '#BFDBFE';
    let ext = 'DOC';
    
    if (isSticker) {
        fileType = 'sticker';
        label = 'Sticker WhatsApp';
        color = '#0284C7';
        bgColor = '#F0F9FF';
        borderColor = '#BAE6FD';
        ext = 'STK';
    } else if (isAudio) {
        fileType = 'audio';
        label = 'Audio / Mensaje de Voz';
        color = '#7C3AED';
        bgColor = '#FAF5FF';
        borderColor = '#DDD6FE';
        ext = 'AUDIO';
    } else if (isImage) {
        fileType = 'image';
        label = 'Imagen Médica / Orden';
        color = '#0284C7';
        bgColor = '#F0F9FF';
        borderColor = '#BAE6FD';
        ext = 'IMG';
    } else if (isPdf) {
        fileType = 'pdf';
        label = 'Documento PDF';
        color = '#DC2626';
        bgColor = '#FEF2F2';
        borderColor = '#FECACA';
        ext = 'PDF';
    } else if (isWord) {
        fileType = 'word';
        label = 'Documento Word';
        color = '#2563EB';
        bgColor = '#EFF6FF';
        borderColor = '#BFDBFE';
        ext = 'DOCX';
    } else if (isExcel) {
        fileType = 'excel';
        label = 'Planilla Excel';
        color = '#16A34A';
        bgColor = '#F0FDF4';
        borderColor = '#BBF7D0';
        ext = 'XLSX';
    } else if (isTxt) {
        fileType = 'txt';
        label = 'Archivo de Texto';
        color = '#475569';
        bgColor = '#F8FAFC';
        borderColor = '#CBD5E1';
        ext = 'TXT';
    }
    
    let filename = cleanCaption || (cleanText && !cleanText.startsWith('[') && !cleanText.startsWith('_event_') && cleanText.length < 80 ? cleanText : '');
    if (!filename && url) {
        try {
            const pathname = new URL(url).pathname;
            const parts = pathname.split('/');
            const lastPart = parts[parts.length - 1];
            if (lastPart && !lastPart.startsWith('_event_')) {
                filename = decodeURIComponent(lastPart);
            }
        } catch {
            filename = '';
        }
    }
    if (isAudio) {
        if (!filename || filename.startsWith('_event_') || /\.(jpe?g|png|bin)$/i.test(filename)) {
            filename = 'audio_whatsapp.ogg';
        } else if (!/\.(ogg|opus|mp3|m4a|wav|aac|weba|webm)$/i.test(filename)) {
            filename += '.ogg';
        }
    } else if (!filename) {
        filename = `${label}.${ext.toLowerCase()}`;
    }
    
    return {
        fileType,
        label,
        color,
        bgColor,
        borderColor,
        ext,
        filename
    };
}

export default function ChatWindow({ open, onClose, patientName, patientPhone, defaultLineId, lockLineId, patientContext = {}, addToast, onSurgeryStatusChanged, embedded = false }) {
    // Identificación estricta de contexto: Contact Center vs Cirugías
    const isContactCenter = lockLineId === 'contact_center' ||
        defaultLineId === 'contact_center' ||
        patientContext?.isContactCenter === true ||
        Boolean(patientContext?.especialidad || patientContext?.fechaTurno);

    // Cirugías: NUNCA se confunde con Contact Center y NUNCA depende solo de tener médico
    const isSurgery = !isContactCenter && (
        lockLineId === 'line_b' ||
        lockLineId === 'line_a' ||
        defaultLineId === 'line_b' ||
        patientContext?.isSurgery === true ||
        Boolean(patientContext?.fechaCirugia)
    );

    const [messages, setMessages] = useState([]);
    const [loading, setLoading] = useState(true);
    const [inputText, setInputText] = useState('');
    const [sending, setSending] = useState(false);
    const [lightboxUrl, setLightboxUrl] = useState(null);
    const [playingAudio, setPlayingAudio] = useState(null);
    const [showEmojis, setShowEmojis] = useState(false);
    const [isRecording, setIsRecording] = useState(false);
    const [recordingTime, setRecordingTime] = useState(0);
    const [uploadingMedia, setUploadingMedia] = useState(false);
    // Shortcuts state
    const [shortcuts, setShortcuts] = useState([]);
    const [showShortcuts, setShowShortcuts] = useState(false);
    const [shortcutFilter, setShortcutFilter] = useState('');
    const [shortcutIndex, setShortcutIndex] = useState(0);
    const [showShortcutManager, setShowShortcutManager] = useState(false);
    // Dual WhatsApp line state
    const [whatsappLines, setWhatsappLines] = useState([]);
    const [assignedLineId, setAssignedLineId] = useState(null);
    const [showLineSelector, setShowLineSelector] = useState(false);
    const [showChangeLineModal, setShowChangeLineModal] = useState(false);
    const [linesLoading, setLinesLoading] = useState(true);
    // Meta WhatsApp 24h window state
    const [metaTemplates, setMetaTemplates] = useState([]);
    const [metaTemplateError, setMetaTemplateError] = useState(null);
    const [showMetaTemplatePicker, setShowMetaTemplatePicker] = useState(false);
    const [pendingMetaTemplate, setPendingMetaTemplate] = useState(null);
    const [sendingMetaTemplate, setSendingMetaTemplate] = useState(false);
    const [templateJustSent, setTemplateJustSent] = useState(false);
    // Meta WhatsApp template variables states
    const [metaTemplateForVars, setMetaTemplateForVars] = useState(null);
    const [metaTemplateVars, setMetaTemplateVars] = useState([]);
    const autoSendPendingRef = useRef(false);


    // File & Media Attachment state (PDF, Word, Excel, Images, Audios)
    const [selectedFile, setSelectedFile] = useState(null);
    const [imagePreviewModal, setImagePreviewModal] = useState({
        isOpen: false,
        file: null,
        previewUrl: null,
        name: '',
        size: '',
        caption: '',
    });
    const [isDraggingOver, setIsDraggingOver] = useState(false);

    const messagesEndRef = useRef(null);
    const inputRef = useRef(null);
    const audioRefs = useRef({});
    const mediaRecorderRef = useRef(null);
    const recordingChunksRef = useRef([]);
    const recordingTimerRef = useRef(null);
    const fileInputRef = useRef(null);
    const attachmentInputRef = useRef(null);
    const imageInputRef = useRef(null);
    const imageCaptionInputRef = useRef(null);
    const shortcutPopupRef = useRef(null);

    // Filtro de línea según contexto (Contact Center exclusivo vs Cirugías)
    const targetLineFilter = useMemo(() => {
        if (isContactCenter) return 'contact_center';
        if (isSurgery) return ['line_b', 'line_a', 'line_c', 'line_meta'];
        if (lockLineId) return lockLineId;
        return null;
    }, [isContactCenter, isSurgery, lockLineId]);

    // ==========================================
    // CARGAR MENSAJES + REALTIME + POLLING
    // ==========================================
    useEffect(() => {
        if (!open || !patientPhone) return;

        let unsubscribe = () => { };
        let pollInterval = null;

        const loadMessages = async () => {
            setLoading(true);
            try {
                const msgs = await fetchMessages(patientPhone, targetLineFilter);
                setMessages(msgs);
                await markAsRead(patientPhone, targetLineFilter);
            } catch (err) {
                console.error('Error loading chat:', err);
                addToast?.('Error cargando chat', 'error');
            } finally {
                setLoading(false);
            }
        };

        loadMessages();

        // Auto-persist CRM contact for this patient (survives daily Excel updates)
        if (patientName && patientPhone) {
            upsertCrmContact({
                phone: patientPhone,
                nombre: patientName,
                id_paciente: patientContext?.idPaciente || null,
                dni: patientContext?.dni || null,
            }).catch(err => console.warn('[ChatWindow] CRM contact upsert error:', err));
        }

        // Suscribir a nuevos mensajes en tiempo real
        console.log('[ChatWindow] Subscribing to realtime for:', patientPhone, 'lineFilter:', targetLineFilter);
        unsubscribe = subscribeToMessages(patientPhone, (newMsg) => {
            console.log('[ChatWindow] Realtime message received:', newMsg);
            setMessages(prev => {
                const exists = prev.find(m => m.id === newMsg.id);
                if (exists) return prev;
                return [...prev, newMsg];
            });
            if (newMsg.direction === 'incoming') {
                markAsRead(patientPhone, targetLineFilter);
            }
        }, targetLineFilter);

        // Polling fallback cada 5s
        pollInterval = setInterval(async () => {
            try {
                const msgs = await fetchMessages(patientPhone, targetLineFilter);
                setMessages(prev => {
                    if (msgs.length !== prev.length) {
                        markAsRead(patientPhone, targetLineFilter);
                        return msgs;
                    }
                    return prev;
                });
            } catch (err) {
                console.error('[ChatWindow] Poll error:', err);
            }
        }, 5000);

        return () => {
            unsubscribe();
            if (pollInterval) clearInterval(pollInterval);
        };
    }, [open, patientPhone, targetLineFilter]);

    // Load WhatsApp lines + assigned line (sequential to avoid race condition)
    useEffect(() => {
        if (!open || !patientPhone) return;
        let cancelled = false;

        const loadLinesAndAssignment = async () => {
            setLinesLoading(true);
            try {
                // 0. Ensure CRM contact exists BEFORE checking assignment
                // This prevents the race condition where upsertCrmContact (fire-and-forget
                // in the other useEffect) hasn't completed yet
                if (patientName) {
                    await upsertCrmContact({
                        phone: patientPhone,
                        nombre: patientName,
                        id_paciente: patientContext?.idPaciente || null,
                        dni: patientContext?.dni || null,
                    }).catch(err => console.warn('[ChatWindow] Pre-load CRM upsert error:', err));
                }
                if (cancelled) return;

                // 1. Cargar líneas disponibles primero
                const lines = await fetchWhatsAppLines();
                if (cancelled) return;
                setWhatsappLines(lines);

                // Determinar asignación de línea
                let lineId;
                if (isSurgery) {
                    // En control de cirugías: usar SIEMPRE la línea oficial de cirugías 077 (line_b)
                    lineId = 'line_b';
                    assignLine(patientPhone, 'line_b').catch(err =>
                        console.warn('[ChatWindow] Surgery line_b assign error:', err)
                    );
                } else if (isContactCenter) {
                    // En Contact Center / Cancelaciones: usar SIEMPRE la línea oficial de Contact Center (contact_center)
                    lineId = 'contact_center';
                    assignLine(patientPhone, 'contact_center').catch(err =>
                        console.warn('[ChatWindow] Contact Center assign error:', err)
                    );
                } else if (lockLineId && lockLineId !== 'line_a') {
                    // Línea fija obligatoria según módulo (ej: Deudas -> line_c)
                    lineId = lockLineId;
                    assignLine(patientPhone, lockLineId).catch(err =>
                        console.warn('[ChatWindow] Locked line assign error:', err)
                    );
                } else {
                    const fallback = (defaultLineId && defaultLineId !== 'line_a') ? defaultLineId : 'contact_center';
                    lineId = await getAssignedLine(patientPhone, fallback);
                    if (cancelled) return;

                    // line_a (c3fd918b) es exclusiva para mensajes de autenticación, nunca para chats
                    const available = lines.filter(l => l.id !== 'line_recepciones' && l.id !== 'line_a');

                    // Si no tiene línea válida asignada (o tenía la vieja line_a), asignar la línea por defecto
                    if (!lineId || lineId === 'line_a' || !available.some(l => l.id === lineId)) {
                        lineId = available.some(l => l.id === fallback) ? fallback : (available[0]?.id || 'contact_center');
                        assignLine(patientPhone, lineId).catch(err =>
                            console.warn('[ChatWindow] Default assign error:', err)
                        );
                    }
                }

                setAssignedLineId(lineId);
                setShowLineSelector(false);
                setShowChangeLineModal(false);
            } catch (err) {
                console.error('[ChatWindow] Error loading lines:', err);
                if (!cancelled) {
                    addToast?.('Error cargando líneas WhatsApp', 'error');
                }
            } finally {
                if (!cancelled) setLinesLoading(false);
            }
        };

        loadLinesAndAssignment();
        return () => { cancelled = true; };
    }, [open, patientPhone, isSurgery, isContactCenter, defaultLineId]);

    // Get current line info
    const currentLine = (isSurgery
        ? (whatsappLines.find(l => l.id === 'line_b') || {
            id: 'line_b',
            label: 'Cirugías / Admisión',
            phone: '5492644809077',
            color: '#0088CC',
            is_meta: true
        })
        : isContactCenter
            ? (whatsappLines.find(l => l.id === 'contact_center') || {
                id: 'contact_center',
                label: 'Contact Center',
                phone: '5492645825637',
                color: '#0284C7',
                is_meta: false
            })
            : (whatsappLines.find(l => l.id === assignedLineId) || null)
    );

    // === META 24H WINDOW LOGIC ===
    // Solo aplica a la línea oficial de plantillas Meta (line_b). La línea de Contact Center permite texto libre.
    const isMetaLine = currentLine?.is_meta === true && currentLine?.id === 'line_b';
    const isWindowExpired = useMemo(() => {
        if (!isMetaLine) return false;
        // Sin mensajes en línea Meta = nunca hubo conversación = ventana expirada
        if (messages.length === 0) return true;
        const lastIncoming = [...messages].reverse().find(m => m.direction === 'incoming');
        if (!lastIncoming) return true; // No incoming messages = window never opened
        const diff = Date.now() - new Date(lastIncoming.created_at).getTime();
        return diff > 24 * 60 * 60 * 1000; // > 24 hours
    }, [isMetaLine, messages]);

    // Fetch Meta templates when line is Meta
    useEffect(() => {
        if (!isMetaLine || !open) return;
        const effectiveLineId = assignedLineId || currentLine?.id || 'line_b';
        let cancelled = false;
        setMetaTemplateError(null);
        fetchMetaTemplates(effectiveLineId).then(templates => {
            if (cancelled) return;
            setMetaTemplates(templates);
            if (templates._apiError) {
                setMetaTemplateError(templates._apiError);
            }
        }).catch(err => {
            if (cancelled) return;
            console.warn('[ChatWindow] Error fetching Meta templates:', err);
            setMetaTemplateError(err.message || 'Error cargando plantillas');
        });
        return () => { cancelled = true; };
    }, [isMetaLine, open, assignedLineId, currentLine?.id]);

    // Lines available for this system (exclude recepciones, autorizaciones line_b y line_a exclusiva de autenticación)
    const availableLines = whatsappLines.filter(l => l.id !== 'line_recepciones' && l.id !== 'line_b' && l.id !== 'line_a');

    // Whether the composer should be blocked (no line assigned) - never blocked in surgery, contact center or locked line
    const composerBlocked = !isSurgery && !isContactCenter && !lockLineId && !assignedLineId && !linesLoading;

    // Handle line selection
    const handleSelectLine = async (lineId) => {
        if (isSurgery || isContactCenter || lockLineId || lineId === 'line_a') return; // Líneas fijas o exclusivas de auth
        setAssignedLineId(lineId);
        setShowLineSelector(false);
        setShowChangeLineModal(false);
        try {
            await assignLine(patientPhone, lineId);
        } catch (err) {
            console.error('Error assigning line:', err);
            addToast?.('Error asignando línea', 'error');
        }
    };

    // === SEND META TEMPLATE ===
    const handleSelectMetaTemplate = (tpl) => {
        setPendingMetaTemplate(tpl);
        setShowMetaTemplatePicker(false);
    };

    const confirmSendMetaTemplate = async () => {
        if (!pendingMetaTemplate || !patientPhone || sendingMetaTemplate) return;
        setSendingMetaTemplate(true);
        try {
            const normalizedPhone = patientPhone.startsWith('549') ? patientPhone : `549${patientPhone}`;
            await sendMetaTemplate({
                to: normalizedPhone,
                templateName: pendingMetaTemplate.name || pendingMetaTemplate.templateName,
                languageCode: pendingMetaTemplate.language || 'es',
                lineId: assignedLineId,
            });
            // Save to message history
            const templateBody = pendingMetaTemplate.components?.find(c => c.type === 'BODY')?.text || pendingMetaTemplate.name;
            await saveOutgoingMessage({
                phone: patientPhone,
                content: `📋 [Plantilla Meta] ${templateBody}`,
                mediaType: 'text',
                lineId: assignedLineId,
            });
            const surgeryIdCtx = patientContext?.surgery?.id || patientContext?.surgeryId;
            if (surgeryIdCtx) {
                const res = await markTemplateSentIfPending(surgeryIdCtx, pendingMetaTemplate.name || pendingMetaTemplate.templateName);
                if (res?.transitioned) onSurgeryStatusChanged?.(surgeryIdCtx, 'enviado');
            }
            addToast?.('Plantilla enviada exitosamente ✅', 'success');
            setPendingMetaTemplate(null);
        } catch (err) {
            console.error('Error sending Meta template:', err);
            addToast?.('Error enviando plantilla: ' + err.message, 'error');
        } finally {
            setSendingMetaTemplate(false);
        }
    };

    // === QUICK SEND META TEMPLATE (inline, skip confirmation) ===
    const quickSendMetaTemplate = async (tpl) => {
        if (!patientPhone || sendingMetaTemplate) return;

        // Verificar si la plantilla tiene variables
        const parsedVars = getMetaTemplateVariables(tpl, patientContext, patientName);
        if (parsedVars.length > 0) {
            // AUTO-SEND: si todas las variables se resolvieron con valor, enviar directo
            const allResolved = parsedVars.every(v => v.value && v.value.trim() !== '');
            if (allResolved) {
                autoSendPendingRef.current = true;
                setMetaTemplateForVars(tpl);
                setMetaTemplateVars(parsedVars);
                return;
            }
            // Si faltan variables, mostrar modal para completar manualmente
            setMetaTemplateForVars(tpl);
            setMetaTemplateVars(parsedVars);
            return;
        }

        setSendingMetaTemplate(true);
        try {
            const normalizedPhone = patientPhone.startsWith('549') ? patientPhone : `549${patientPhone}`;
            await sendMetaTemplate({
                to: normalizedPhone,
                templateName: tpl.name || tpl.templateName,
                languageCode: tpl.language || 'es',
                lineId: assignedLineId,
            });
            const templateBody = tpl.components?.find(c => c.type === 'BODY')?.text || tpl.name;
            await saveOutgoingMessage({
                phone: patientPhone,
                content: `📋 [Plantilla Meta] ${templateBody}`,
                mediaType: 'text',
                lineId: assignedLineId,
            });
            const surgeryIdCtx = patientContext?.surgery?.id || patientContext?.surgeryId;
            if (surgeryIdCtx) {
                const res = await markTemplateSentIfPending(surgeryIdCtx, tpl.name || tpl.templateName);
                if (res?.transitioned) onSurgeryStatusChanged?.(surgeryIdCtx, 'enviado');
            }
            setTemplateJustSent(true);
            addToast?.('Plantilla enviada ✅ — Esperando respuesta del paciente', 'success');
        } catch (err) {
            console.error('Error sending Meta template:', err);
            addToast?.('Error enviando plantilla: ' + err.message, 'error');
        } finally {
            setSendingMetaTemplate(false);
        }
    };

    // === SEND META TEMPLATE WITH VARIABLES ===
    const sendMetaTemplateWithVars = async () => {
        if (!metaTemplateForVars || !patientPhone || sendingMetaTemplate) return;
        setSendingMetaTemplate(true);
        try {
            const normalizedPhone = patientPhone.startsWith('549') ? patientPhone : `549${patientPhone}`;
            
            // Construir el parámetro components con la estructura de Meta (type: 'body' en minúsculas)
            const components = [
                {
                    type: 'body',
                    parameters: metaTemplateVars.map(v => ({
                        type: 'text',
                        text: String(v.value || '').trim()
                    }))
                }
            ];

            await sendMetaTemplate({
                to: normalizedPhone,
                templateName: metaTemplateForVars.name || metaTemplateForVars.templateName,
                languageCode: metaTemplateForVars.language || 'es',
                components,
                lineId: assignedLineId,
            });

            // Guardar mapeo en localStorage para auto-resolver la próxima vez
            const tplName = metaTemplateForVars.name || metaTemplateForVars.templateName || '';
            saveTemplateMapping(tplName, metaTemplateVars);

            // Reemplazar las variables localmente para guardarlo con los valores reales en la BD
            const templateBody = metaTemplateForVars.components?.find(c => c.type === 'BODY')?.text || metaTemplateForVars.name;
            let resolvedText = templateBody;
            metaTemplateVars.forEach(v => {
                resolvedText = resolvedText.replace(`{{${v.index}}}`, v.value || '');
            });

            await saveOutgoingMessage({
                phone: patientPhone,
                content: `📋 [Plantilla Meta] ${resolvedText}`,
                mediaType: 'text',
                lineId: assignedLineId,
            });

            const surgeryIdCtx = patientContext?.surgery?.id || patientContext?.surgeryId;
            if (surgeryIdCtx) {
                const res = await markTemplateSentIfPending(surgeryIdCtx, tplName);
                if (res?.transitioned) onSurgeryStatusChanged?.(surgeryIdCtx, 'enviado');
            }

            setTemplateJustSent(true);
            addToast?.('Plantilla enviada con variables ✅', 'success');
            setMetaTemplateForVars(null);
            setMetaTemplateVars([]);
        } catch (err) {
            console.error('Error sending Meta template with vars:', err);
            addToast?.('Error enviando plantilla: ' + err.message, 'error');
        } finally {
            setSendingMetaTemplate(false);
        }
    };

    // Auto-send: cuando autoSendPendingRef está activo y metaTemplateForVars se setea, enviar sin mostrar modal
    useEffect(() => {
        if (autoSendPendingRef.current && metaTemplateForVars && metaTemplateVars.length > 0) {
            autoSendPendingRef.current = false;
            sendMetaTemplateWithVars();
        }
    }, [metaTemplateForVars, metaTemplateVars]);

    // Auto-scroll al final
    useEffect(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, [messages]);

    // Focus en el input al abrir
    useEffect(() => {
        if (open) {
            setTimeout(() => inputRef.current?.focus(), 300);
        }
    }, [open]);

    // ==========================================
    // CARGAR SHORTCUTS
    // ==========================================
    const loadShortcutsData = useCallback(() => {
        fetchShortcuts(true).then(setShortcuts).catch(err => {
            console.warn('Could not load shortcuts:', err);
        });
    }, []);

    useEffect(() => {
        if (!open) return;
        loadShortcutsData();
    }, [open, loadShortcutsData]);

    // ==========================================
    // UPLOAD MEDIA A SUPABASE STORAGE
    // ==========================================
    const uploadMedia = async (file, folder = 'chat-media') => {
        const ext = file.name?.split('.').pop() || 'bin';
        const cleanName = (file.name || 'archivo')
            .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
            .replace(/[^a-zA-Z0-9._-]/g, '_');
        const fileName = `${folder}/${Date.now()}_${cleanName}`;

        const { data, error } = await supabase.storage
            .from('whatsapp-media')
            .upload(fileName, file, {
                contentType: file.type || 'application/octet-stream',
                upsert: false,
            });

        if (error) throw error;

        const { data: urlData } = supabase.storage
            .from('whatsapp-media')
            .getPublicUrl(data.path);

        return urlData.publicUrl;
    };

    // ==========================================
    // GESTIÓN DE ARCHIVOS ADJUNTOS (PDF, EXCEL, WORD, IMÁGENES, AUDIOS)
    // ==========================================
    const processAttachmentFile = (file, customName = null, forceType = null) => {
        if (!file) return;

        if (file.size > 50 * 1024 * 1024) {
            addToast?.('El archivo supera el límite de 50 MB', 'error');
            return;
        }

        const fileNameLower = (file.name || customName || '').toLowerCase();
        let detectedType = forceType || 'document';
        if (!forceType) {
            if (
                file.type?.startsWith('image/') || 
                /\.(jpe?g|png|webp|gif|bmp|svg|tiff?)$/i.test(fileNameLower) ||
                fileNameLower.includes('captura') ||
                fileNameLower === 'image.png'
            ) {
                detectedType = 'image';
            } else if (file.type?.startsWith('audio/') || /\.(mp3|wav|ogg|oga|m4a|aac|webm)$/i.test(fileNameLower)) {
                detectedType = 'audio';
            }
        }

        const now = new Date();
        const pad = (n) => String(n).padStart(2, '0');
        const defaultCapName = `captura_${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}.png`;

        const rawName = customName || file.name || defaultCapName;
        const finalName = (rawName === 'image.png' || rawName === 'blob' || !rawName) ? defaultCapName : rawName;

        const effectiveMime = (detectedType === 'image') 
            ? (file.type?.startsWith('image/') ? file.type : 'image/png')
            : (file.type || 'application/octet-stream');

        let finalFile = file;
        try {
            finalFile = new File([file], finalName, { type: effectiveMime });
        } catch (_) {
            finalFile = file;
        }

        if (selectedFile?.previewUrl) {
            URL.revokeObjectURL(selectedFile.previewUrl);
        }

        const previewUrl = detectedType === 'image' ? URL.createObjectURL(finalFile) : null;
        const formattedSize = (finalFile.size / 1024).toFixed(1) + ' KB';

        setSelectedFile({
            file: finalFile,
            name: finalName,
            size: formattedSize,
            type: detectedType,
            previewUrl
        });

        // Si es una imagen, abrimos la previsualización modal idéntica a WhatsApp Web y Contact Center
        if (detectedType === 'image') {
            setImagePreviewModal({
                isOpen: true,
                file: finalFile,
                previewUrl,
                name: finalName,
                size: formattedSize,
                caption: inputText || ''
            });
        } else {
            setTimeout(() => {
                inputRef.current?.focus();
            }, 60);
        }
    };

    const handleFileSelected = (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        e.target.value = '';
        processAttachmentFile(file);
    };

    const handleRemoveSelectedFile = () => {
        if (selectedFile?.previewUrl) {
            URL.revokeObjectURL(selectedFile.previewUrl);
        }
        setSelectedFile(null);
    };

    const handleCloseImagePreviewModal = () => {
        if (imagePreviewModal.previewUrl) {
            URL.revokeObjectURL(imagePreviewModal.previewUrl);
        }
        setImagePreviewModal({
            isOpen: false,
            file: null,
            previewUrl: null,
            name: '',
            size: '',
            caption: ''
        });
        handleRemoveSelectedFile();
    };

    const handleSendImageFromModal = async () => {
        if (!imagePreviewModal.file || !patientPhone) return;

        let targetLine = isSurgery ? 'line_b' : (isContactCenter ? 'contact_center' : (lockLineId || assignedLineId));
        if (!targetLine || targetLine === 'line_a') {
            targetLine = (lockLineId && lockLineId !== 'line_a') ? lockLineId : ((defaultLineId && defaultLineId !== 'line_a') ? defaultLineId : (isContactCenter ? 'contact_center' : (isSurgery ? 'line_b' : 'contact_center')));
            setAssignedLineId(targetLine);
            assignLine(patientPhone, targetLine).catch(err => console.warn('[ChatWindow] Auto-assign on send error:', err));
        }

        const effectiveLine = isSurgery ? 'line_b' : (isContactCenter ? 'contact_center' : ((lockLineId && lockLineId !== 'line_a') ? lockLineId : (targetLine !== 'line_a' ? targetLine : (defaultLineId || 'contact_center'))));

        setUploadingMedia(true);
        try {
            const fileToSend = imagePreviewModal.file;
            const captionToSend = (imagePreviewModal.caption || '').trim();
            const fileNameToSend = imagePreviewModal.name || fileToSend.name || 'captura.png';

            const mediaUrl = await uploadMedia(fileToSend, 'images');

            await sendWhatsAppMessage({
                content: captionToSend || '📷 Imagen',
                number: patientPhone,
                mediaUrl,
                lineId: effectiveLine,
            });

            await saveOutgoingMessage({
                phone: patientPhone,
                content: captionToSend || '📷 Imagen',
                mediaType: 'image',
                mediaUrl,
                lineId: effectiveLine,
            });

            if (imagePreviewModal.previewUrl) {
                URL.revokeObjectURL(imagePreviewModal.previewUrl);
            }
            setImagePreviewModal({
                isOpen: false,
                file: null,
                previewUrl: null,
                name: '',
                size: '',
                caption: ''
            });
            handleRemoveSelectedFile();
            setInputText('');
            addToast?.('Imagen enviada', 'success');
        } catch (err) {
            console.error('Error enviando imagen desde modal:', err);
            addToast?.(`Error al enviar imagen: ${err.message || 'Error'}`, 'error');
        } finally {
            setUploadingMedia(false);
        }
    };

    // Helper para capturar imágenes del portapapeles (Snipping Tool, Win+Shift+S, PrtScn, Copiar Imagen)
    const extractImageFromClipboard = async (clipboardData) => {
        const isImageMimeOrExt = (mime, name) => {
            if (mime && mime.toLowerCase().startsWith('image/')) return true;
            if (name && /\.(jpe?g|png|webp|gif|bmp|svg|tiff?)$/i.test(name)) return true;
            return false;
        };

        if (clipboardData) {
            if (clipboardData.items && clipboardData.items.length > 0) {
                for (let i = 0; i < clipboardData.items.length; i++) {
                    const item = clipboardData.items[i];
                    if (item.type && item.type.startsWith('image/')) {
                        const f = item.getAsFile();
                        if (f && f.size > 0) return f;
                    }
                }
                for (let i = 0; i < clipboardData.items.length; i++) {
                    const item = clipboardData.items[i];
                    if (item.kind === 'file') {
                        const f = item.getAsFile();
                        if (f && f.size > 0) {
                            if (isImageMimeOrExt(f.type, f.name)) return f;
                            if (!f.type || f.type === 'application/octet-stream') {
                                return new File([f], 'captura.png', { type: 'image/png' });
                            }
                        }
                    }
                }
            }

            if (clipboardData.files && clipboardData.files.length > 0) {
                for (let i = 0; i < clipboardData.files.length; i++) {
                    const f = clipboardData.files[i];
                    if (f && f.size > 0) {
                        if (isImageMimeOrExt(f.type, f.name)) return f;
                        if (!f.type || f.type === 'application/octet-stream') {
                            return new File([f], 'captura.png', { type: 'image/png' });
                        }
                    }
                }
            }

            try {
                const html = clipboardData.getData('text/html');
                if (html) {
                    const match = html.match(/<img[^>]+src=["'](data:image\/[^;]+;base64,[^"']+)["']/i);
                    if (match && match[1]) {
                        const res = await fetch(match[1]);
                        const blob = await res.blob();
                        if (blob && blob.size > 0) {
                            return new File([blob], 'captura_copiada.png', { type: blob.type || 'image/png' });
                        }
                    }
                }
            } catch (_) {}
        }

        if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.read === 'function') {
            try {
                const clipItems = await navigator.clipboard.read();
                for (const clipItem of clipItems) {
                    const imgType = clipItem.types.find(t => t.startsWith('image/'));
                    if (imgType) {
                        const blob = await clipItem.getType(imgType);
                        if (blob && blob.size > 0) {
                            return new File([blob], 'captura.png', { type: imgType });
                        }
                    }
                }
            } catch (_) {}
        }

        return null;
    };

    const handlePaste = async (e) => {
        if (imagePreviewModal.isOpen) return;

        const clipboard = e.clipboardData || window.clipboardData;
        if (!clipboard) return;

        // Si hay un archivo (documento o imagen) copiado en el portapapeles
        if (clipboard.files && clipboard.files.length > 0) {
            const file = clipboard.files[0];
            if (file && file.size > 0) {
                e.preventDefault();
                e.stopPropagation();
                processAttachmentFile(file);
                return;
            }
        }

        // Si es una captura de pantalla de imagen
        const imageFile = await extractImageFromClipboard(clipboard);
        if (imageFile) {
            e.preventDefault();
            e.stopPropagation();
            const now = new Date();
            const pad = (n) => String(n).padStart(2, '0');
            const timeStr = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
            const fileName = (imageFile.name && imageFile.name !== 'image.png' && imageFile.name !== 'blob') 
                ? imageFile.name 
                : `captura_${timeStr}.png`;
            processAttachmentFile(imageFile, fileName, 'image');
            return;
        }
    };

    // Drag & Drop
    const handleDragOver = (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!isDraggingOver) setIsDraggingOver(true);
    };

    const handleDragLeave = (e) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDraggingOver(false);
    };

    const handleDrop = (e) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDraggingOver(false);
        const file = e.dataTransfer?.files?.[0];
        if (file) {
            processAttachmentFile(file);
        }
    };

    // ==========================================
    // ENVIAR MENSAJE (TEXTO O ARCHIVO ADJUNTO)
    // ==========================================
    const handleSend = useCallback(async () => {
        if ((!inputText.trim() && !selectedFile) || sending || !patientPhone) return;
        // Asegurar línea asignada antes de enviar (nunca permitir line_a que es solo para autenticación)
        let targetLine = isSurgery ? 'line_b' : (isContactCenter ? 'contact_center' : (lockLineId || assignedLineId));
        if (!targetLine || targetLine === 'line_a') {
            targetLine = (lockLineId && lockLineId !== 'line_a') ? lockLineId : ((defaultLineId && defaultLineId !== 'line_a') ? defaultLineId : (isContactCenter ? 'contact_center' : (isSurgery ? 'line_b' : 'contact_center')));
            setAssignedLineId(targetLine);
            assignLine(patientPhone, targetLine).catch(err => console.warn('[ChatWindow] Auto-assign on send error:', err));
        }
        // Block free-text sending when Meta line window expired
        if (isMetaLine && isWindowExpired) {
            addToast?.('⚠️ Ventana de 24hs expirada. Usá una plantilla oficial.', 'error');
            return;
        }

        const effectiveLine = isSurgery ? 'line_b' : (isContactCenter ? 'contact_center' : ((lockLineId && lockLineId !== 'line_a') ? lockLineId : (targetLine !== 'line_a' ? targetLine : (defaultLineId || 'contact_center'))));

        // Si hay un archivo adjunto seleccionado (documento, audio u otro archivo)
        if (selectedFile) {
            setSending(true);
            setUploadingMedia(true);
            setShowEmojis(false);
            const caption = inputText.trim();
            try {
                const folder = selectedFile.type === 'image' ? 'images' : selectedFile.type === 'audio' ? 'audios' : 'documents';
                const mediaUrl = await uploadMedia(selectedFile.file, folder);
                const contentToSend = caption || selectedFile.name;

                await sendWhatsAppMessage({
                    content: contentToSend,
                    number: patientPhone,
                    mediaUrl,
                    lineId: effectiveLine,
                });
                await saveOutgoingMessage({
                    phone: patientPhone,
                    content: contentToSend,
                    mediaType: selectedFile.type,
                    mediaUrl,
                    lineId: effectiveLine,
                });

                handleRemoveSelectedFile();
                setInputText('');

            } catch (err) {
                console.error('Error enviando archivo adjunto:', err);
                addToast?.(`Error al enviar adjunto: ${err.message || 'Error'}`, 'error');
            } finally {
                setSending(false);
                setUploadingMedia(false);
            }
            return;
        }

        const text = inputText.trim();
        setInputText('');
        setSending(true);
        setShowEmojis(false);

        try {
            await sendWhatsAppMessage({ content: text, number: patientPhone, lineId: effectiveLine });
            await saveOutgoingMessage({
                phone: patientPhone,
                content: text,
                mediaType: 'text',
                lineId: effectiveLine,
            });
        } catch (err) {
            console.error('Error sending message:', err);
            addToast?.('Error enviando mensaje', 'error');
            setInputText(text);
        } finally {
            setSending(false);
        }
    }, [inputText, selectedFile, sending, patientPhone, addToast, assignedLineId, isMetaLine, isWindowExpired, isSurgery, isContactCenter, defaultLineId]);

    // ==========================================
    // GRABAR Y ENVIAR AUDIO
    // ==========================================
    const startRecording = async () => {
        try {
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            const mediaRecorder = new MediaRecorder(stream, {
                mimeType: MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
                    ? 'audio/webm;codecs=opus'
                    : 'audio/webm',
            });
            mediaRecorderRef.current = mediaRecorder;
            recordingChunksRef.current = [];

            mediaRecorder.ondataavailable = (e) => {
                if (e.data.size > 0) {
                    recordingChunksRef.current.push(e.data);
                }
            };

            mediaRecorder.onstop = async () => {
                stream.getTracks().forEach(t => t.stop());
                const blob = new Blob(recordingChunksRef.current, { type: 'audio/webm' });
                if (blob.size < 1000) {
                    addToast?.('Audio muy corto', 'error');
                    return;
                }
                await sendAudioBlob(blob);
            };

            mediaRecorder.start(250);
            setIsRecording(true);
            setRecordingTime(0);
            recordingTimerRef.current = setInterval(() => {
                setRecordingTime(prev => prev + 1);
            }, 1000);
        } catch (err) {
            console.error('Error accessing microphone:', err);
            addToast?.('No se pudo acceder al micrófono', 'error');
        }
    };

    const stopRecording = () => {
        if (mediaRecorderRef.current && isRecording) {
            mediaRecorderRef.current.stop();
            setIsRecording(false);
            if (recordingTimerRef.current) {
                clearInterval(recordingTimerRef.current);
                recordingTimerRef.current = null;
            }
        }
    };

    const cancelRecording = () => {
        if (mediaRecorderRef.current && isRecording) {
            mediaRecorderRef.current.stream?.getTracks().forEach(t => t.stop());
            mediaRecorderRef.current.stop();
            recordingChunksRef.current = [];
            setIsRecording(false);
            setRecordingTime(0);
            if (recordingTimerRef.current) {
                clearInterval(recordingTimerRef.current);
                recordingTimerRef.current = null;
            }
        }
    };

    const sendAudioBlob = async (blob) => {
        const rawLine = isSurgery ? 'line_b' : (isContactCenter ? 'contact_center' : (lockLineId || assignedLineId || defaultLineId || 'contact_center'));
        const effectiveLine = rawLine === 'line_a' ? (defaultLineId && defaultLineId !== 'line_a' ? defaultLineId : 'contact_center') : rawLine;
        setUploadingMedia(true);
        try {
            const file = new File([blob], `audio_${Date.now()}.webm`, { type: 'audio/webm' });
            const mediaUrl = await uploadMedia(file, 'audios');
            await sendWhatsAppMessage({
                content: '🎤 Audio',
                number: patientPhone,
                mediaUrl,
                lineId: effectiveLine,
            });
            await saveOutgoingMessage({
                phone: patientPhone,
                content: '🎤 Audio',
                mediaType: 'audio',
                mediaUrl,
                lineId: effectiveLine,
            });
            // Realtime se encarga de agregar al state

        } catch (err) {
            console.error('Error sending audio:', err);
            addToast?.('Error enviando audio', 'error');
        } finally {
            setUploadingMedia(false);
        }
    };

    // ==========================================
    // EMOJI PICKER
    // ==========================================
    const insertEmoji = (emoji) => {
        setInputText(prev => prev + emoji);
        inputRef.current?.focus();
    };

    // ==========================================
    // SHORTCUTS — Lógica de detección y selección
    // ==========================================
    const filteredShortcuts = shortcuts.filter(s => {
        if (!shortcutFilter) return true;
        const q = shortcutFilter.toLowerCase();
        return s.shortcut.toLowerCase().includes(q) ||
            s.label.toLowerCase().includes(q) ||
            s.category?.toLowerCase().includes(q);
    });

    const handleInputChange = (e) => {
        const val = e.target.value;
        setInputText(val);

        // Detectar si el input comienza con "/" para activar shortcuts
        if (val.startsWith('/')) {
            setShowShortcuts(true);
            setShortcutFilter(val.slice(1)); // quitar el "/" para filtrar
            setShortcutIndex(0);
        } else {
            setShowShortcuts(false);
            setShortcutFilter('');
        }
    };

    // Personaliza el mensaje reemplazando variables dinámicas con datos del contexto
    const personalizeMessage = useCallback((message, name) => {
        if (!message) return message;

        // Formatear fecha de cirugía si existe
        const formatFechaCirugia = (fecha) => {
            if (!fecha) return '';
            try {
                const d = new Date(fecha + 'T12:00:00');
                return d.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric' });
            } catch { return fecha; }
        };

        const fechaHoy = new Date().toLocaleDateString('es-AR', {
            day: '2-digit', month: '2-digit', year: 'numeric'
        });

        let result = message;

        // Legacy: Reemplazar "Estimado/a" por nombre del paciente
        // SOLO si no hay variable {nombre} (evita duplicación de nombre)
        if (name && !message.includes('{nombre}') && !message.includes('{paciente}')) {
            result = result.replace(/Estimado\/a[,:.]?\s*/gi, `Estimada ${name} `);
        }

        // Variables de Paciente
        result = result.replace(/\{nombre\}/gi, name || '');
        result = result.replace(/\{paciente\}/gi, name || '');

        // Variables de Obra Social
        result = result.replace(/\{obra_social\}/gi, patientContext.obraSocial || '');
        result = result.replace(/\{afiliado\}/gi, patientContext.afiliado || '');

        // Variables Clínicas
        result = result.replace(/\{medico\}/gi, patientContext.medico || '');
        result = result.replace(/\{diagnostico\}/gi, patientContext.diagnostico || '');
        result = result.replace(/\{tratamiento\}/gi, patientContext.tratamiento || '');

        // Variables de Fechas
        result = result.replace(/\{fecha_cirugia\}/gi, formatFechaCirugia(patientContext.fechaCirugia));
        result = result.replace(/\{fecha_hoy\}/gi, fechaHoy);

        // Variables de Presupuesto
        result = result.replace(/\{presupuesto_total\}/gi, patientContext.presupuestoTotal || '');

        // Variables de Deuda
        result = result.replace(/\{deuda_total\}/gi, patientContext.deudaTotal || ''); // backward compatibility
        result = result.replace(/\{factura_pendiente\}/gi, patientContext.deudaTotal || '');
        result = result.replace(/\{cantidad_facturas\}/gi, patientContext.cantidadFacturas || ''); // backward compatibility
        result = result.replace(/\{fecha_ultima_factura\}/gi, formatFechaCirugia(patientContext.fechaUltimaFactura)); // backward compatibility
        result = result.replace(/\{fecha_factura_pendiente\}/gi, formatFechaCirugia(patientContext.fechaUltimaFactura));
        result = result.replace(/\{nhc\}/gi, patientContext.nhc || ''); // backward compatibility

        return result;
    }, [patientContext]);

    const selectShortcut = useCallback((shortcut) => {
        const personalized = personalizeMessage(shortcut.message, patientName);
        setInputText(personalized);
        setShowShortcuts(false);
        setShortcutFilter('');
        setShortcutIndex(0);
        inputRef.current?.focus();
    }, [patientName, personalizeMessage]);

    // Enter para enviar con Ctrl+Enter o seleccionar shortcut
    const handleKeyDown = (e) => {
        // Enviar con Ctrl+Enter o Cmd+Enter
        if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
            e.preventDefault();
            handleSend();
            return;
        }

        // Navegación en shortcuts popup
        if (showShortcuts && filteredShortcuts.length > 0) {
            if (e.key === 'ArrowDown') {
                e.preventDefault();
                setShortcutIndex(prev => (prev + 1) % filteredShortcuts.length);
                return;
            }
            if (e.key === 'ArrowUp') {
                e.preventDefault();
                setShortcutIndex(prev => (prev - 1 + filteredShortcuts.length) % filteredShortcuts.length);
                return;
            }
            if (e.key === 'Enter') {
                e.preventDefault();
                selectShortcut(filteredShortcuts[shortcutIndex]);
                return;
            }
            if (e.key === 'Tab') {
                e.preventDefault();
                selectShortcut(filteredShortcuts[shortcutIndex]);
                return;
            }
        }

        if (e.key === 'Escape' && showShortcuts) {
            e.preventDefault();
            setShowShortcuts(false);
            setInputText('');
            return;
        }

        // No enviar con Enter solo: Enter simplemente inserta un salto de línea.
        // El envío se realiza mediante Ctrl+Enter o haciendo clic en el botón de enviar.
    };

    // ==========================================
    // AUDIO PLAYER (para mensajes recibidos)
    // ==========================================
    const toggleAudio = (msgId, url) => {
        if (!url) return;
        const audio = audioRefs.current[msgId];
        if (!audio) {
            const isJpg = /\.(jpe?g|png)$/i.test(url);
            if (isJpg) {
                fetch(url)
                    .then(r => r.blob())
                    .then(blob => {
                        const audioBlob = new Blob([blob], { type: 'audio/ogg; codecs=opus' });
                        const blobUrl = URL.createObjectURL(audioBlob);
                        const newAudio = new Audio(blobUrl);
                        audioRefs.current[msgId] = newAudio;
                        newAudio.onended = () => setPlayingAudio(null);
                        Object.values(audioRefs.current).forEach(a => a.pause());
                        newAudio.play().catch(e => console.warn('Audio play failed:', e));
                        setPlayingAudio(msgId);
                    })
                    .catch(() => {
                        const newAudio = new Audio(url);
                        audioRefs.current[msgId] = newAudio;
                        newAudio.onended = () => setPlayingAudio(null);
                        newAudio.play().catch(e => console.warn('Audio play failed:', e));
                        setPlayingAudio(msgId);
                    });
                return;
            }

            const newAudio = new Audio(url);
            audioRefs.current[msgId] = newAudio;
            newAudio.onended = () => setPlayingAudio(null);
            newAudio.onerror = () => {
                fetch(url)
                    .then(r => r.blob())
                    .then(blob => {
                        const audioBlob = new Blob([blob], { type: 'audio/ogg; codecs=opus' });
                        const blobUrl = URL.createObjectURL(audioBlob);
                        newAudio.src = blobUrl;
                        newAudio.play().catch(e => console.warn('Audio play failed:', e));
                    })
                    .catch(() => {});
            };
            Object.values(audioRefs.current).forEach(a => a.pause());
            newAudio.play().catch(e => console.warn('Audio play failed:', e));
            setPlayingAudio(msgId);
        } else if (playingAudio === msgId) {
            audio.pause();
            setPlayingAudio(null);
        } else {
            Object.values(audioRefs.current).forEach(a => a.pause());
            audio.currentTime = 0;
            audio.play().catch(e => console.warn('Audio play failed:', e));
            setPlayingAudio(msgId);
        }
    };

    const formatRecordingTime = (s) => {
        const m = Math.floor(s / 60);
        const sec = s % 60;
        return `${m}:${sec.toString().padStart(2, '0')}`;
    };

    // ==========================================
    // RENDER HELPERS
    // ==========================================

    if (!open) return null;

    const formatTime = (dateStr) => {
        const d = new Date(dateStr);
        return d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });
    };

    const formatDate = (dateStr) => {
        const d = new Date(dateStr);
        const today = new Date();
        const yesterday = new Date(today);
        yesterday.setDate(yesterday.getDate() - 1);

        if (d.toDateString() === today.toDateString()) return 'Hoy';
        if (d.toDateString() === yesterday.toDateString()) return 'Ayer';
        return d.toLocaleDateString('es-AR', { day: 'numeric', month: 'short', year: 'numeric' });
    };

    // Agrupar mensajes por fecha
    const groupedMessages = [];
    let lastDate = '';
    messages.forEach(msg => {
        const msgDate = new Date(msg.created_at).toDateString();
        if (msgDate !== lastDate) {
            groupedMessages.push({ type: 'date', date: msg.created_at });
            lastDate = msgDate;
        }
        groupedMessages.push({ type: 'message', ...msg });
    });

    const renderMessageContent = (msg) => {
        switch (msg.media_type) {
            case 'image':
            case 'sticker':
                return (
                    <div style={{ position: 'relative' }}>
                        {msg.media_url ? (
                            <img
                                src={msg.media_url}
                                alt={msg.media_type === 'sticker' ? 'Sticker' : 'Imagen'}
                                onClick={() => setLightboxUrl(msg.media_url)}
                                style={{
                                    maxWidth: msg.media_type === 'sticker' ? '160px' : '260px',
                                    maxHeight: msg.media_type === 'sticker' ? '160px' : '320px',
                                    borderRadius: msg.media_type === 'sticker' ? '4px' : '8px',
                                    cursor: 'pointer',
                                    objectFit: 'cover', display: 'block',
                                    background: msg.media_type === 'sticker' ? 'transparent' : '#F1F5F9',
                                    boxShadow: '0 1px 3px rgba(0,0,0,0.08)'
                                }}
                                onError={(e) => { e.target.style.display = 'none'; }}
                            />
                        ) : (
                            <div style={{
                                display: 'flex', alignItems: 'center', gap: '8px',
                                padding: '12px 16px', borderRadius: '12px',
                                background: 'rgba(0,0,0,0.04)',
                                fontSize: '0.83rem', color: '#475569',
                                fontStyle: 'italic',
                            }}>
                                <span style={{ fontSize: '1.5rem' }}>{msg.media_type === 'sticker' ? '🏷️' : '🖼️'}</span>
                                <span>{msg.media_type === 'sticker' ? 'Sticker' : 'Imagen no disponible'}</span>
                            </div>
                        )}
                        {msg.content && msg.content !== '[image]' && msg.content !== '[sticker]' && msg.content !== '📷 Imagen' && msg.content.trim() !== '.' && (
                            <p style={{ margin: '6px 2px 2px', fontSize: '0.86rem', lineHeight: '1.4', wordBreak: 'break-word' }}>{msg.content}</p>
                        )}
                    </div>
                );
            case 'audio':
                return (
                    <div style={{
                        display: 'flex', alignItems: 'center', gap: '10px',
                        padding: '8px 12px', borderRadius: '20px',
                        background: 'rgba(0,0,0,0.05)',
                        minWidth: '200px',
                    }}>
                        <button
                            onClick={() => toggleAudio(msg.id, msg.media_url)}
                            style={{
                                width: '36px', height: '36px', borderRadius: '50%',
                                background: '#25D366',
                                color: '#fff', border: 'none', cursor: 'pointer',
                                display: 'flex', alignItems: 'center', justifyContent: 'center',
                            }}
                        >
                            {playingAudio === msg.id ? <Pause size={16} /> : <Play size={16} />}
                        </button>
                        <div style={{ flex: 1 }}>
                            <div style={{
                                height: '4px', borderRadius: '2px',
                                background: 'rgba(0,0,0,0.12)',
                                position: 'relative',
                            }}>
                                <div style={{
                                    width: playingAudio === msg.id ? '60%' : '0%',
                                    height: '100%', borderRadius: '2px',
                                    background: '#25D366',
                                    transition: 'width 0.3s',
                                }} />
                            </div>
                        </div>
                        <Volume2 size={14} style={{ opacity: 0.5 }} />
                    </div>
                );
            case 'video':
                return (
                    <div>
                        <video
                            src={msg.media_url}
                            controls
                            style={{ maxWidth: '280px', borderRadius: '8px', display: 'block' }}
                        />
                        {msg.content && msg.content !== '[video]' && (
                            <p style={{ margin: '6px 0 0', fontSize: '0.85rem' }}>{msg.content}</p>
                        )}
                    </div>
                );
            case 'document': {
                const docMeta = getDocumentMeta(msg.media_url, 'document', '', msg.content);
                const hasAdditionalText = msg.content && docMeta && msg.content !== docMeta.filename && msg.content !== '[document]' && msg.content !== '📎 Documento';

                return (
                    <div style={{ maxWidth: '320px', textAlign: 'left' }}>
                        <div style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '10px',
                            padding: '10px 12px',
                            borderRadius: '10px',
                            background: docMeta?.bgColor || '#EFF6FF',
                            border: `1.5px solid ${docMeta?.borderColor || '#BFDBFE'}`,
                            boxShadow: '0 1px 3px rgba(0,0,0,0.04)',
                        }}>
                            <div style={{
                                width: '38px',
                                height: '38px',
                                borderRadius: '8px',
                                backgroundColor: '#FFFFFF',
                                border: `1px solid ${docMeta?.borderColor || '#BFDBFE'}`,
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                color: docMeta?.color || '#2563EB',
                                flexShrink: 0,
                                boxShadow: '0 1px 2px rgba(0,0,0,0.06)'
                            }}>
                                {docMeta?.fileType === 'pdf' ? <FileText size={20} /> :
                                 docMeta?.fileType === 'excel' ? <FileSpreadsheet size={20} /> :
                                 docMeta?.fileType === 'word' ? <FileText size={20} /> :
                                 <File size={20} />}
                            </div>

                            <div style={{ flex: 1, minWidth: 0 }}>
                                <div style={{
                                    fontSize: '0.82rem',
                                    fontWeight: 700,
                                    color: '#0F172A',
                                    whiteSpace: 'nowrap',
                                    overflow: 'hidden',
                                    textOverflow: 'ellipsis',
                                }} title={docMeta?.filename || msg.content || 'Documento adjunto'}>
                                    {docMeta?.filename || msg.content || 'Documento adjunto'}
                                </div>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '2px' }}>
                                    <span style={{
                                        fontSize: '0.64rem',
                                        fontWeight: 800,
                                        backgroundColor: docMeta?.color || '#2563EB',
                                        color: '#FFFFFF',
                                        padding: '1px 5px',
                                        borderRadius: '4px',
                                        letterSpacing: '0.5px'
                                    }}>
                                        {docMeta?.ext || 'DOC'}
                                    </span>
                                    <span style={{
                                        fontSize: '0.70rem',
                                        color: '#475569',
                                        fontWeight: 500
                                    }}>
                                        {docMeta?.label || 'Documento'}
                                    </span>
                                </div>
                            </div>

                            {msg.media_url && (
                                <a
                                    href={msg.media_url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    download={docMeta?.filename || 'archivo'}
                                    style={{
                                        padding: '6px',
                                        borderRadius: '6px',
                                        backgroundColor: '#FFFFFF',
                                        border: `1px solid ${docMeta?.borderColor || '#CBD5E1'}`,
                                        color: docMeta?.color || '#475569',
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        textDecoration: 'none',
                                        cursor: 'pointer',
                                        flexShrink: 0,
                                    }}
                                    title="Descargar o abrir en pestaña nueva"
                                >
                                    <Download size={15} />
                                </a>
                            )}
                        </div>

                        {hasAdditionalText && (
                            <p style={{
                                margin: '6px 0 0',
                                fontSize: '0.85rem',
                                lineHeight: 1.4,
                                color: 'inherit',
                                wordBreak: 'break-word',
                            }}>
                                {msg.content}
                            </p>
                        )}
                    </div>
                );
            }
            default: // text
                return <p style={{ margin: 0, fontSize: '0.88rem', lineHeight: 1.45, whiteSpace: 'pre-wrap' }}>{msg.content}</p>;
        }
    };

    return (
        <>
            {/* OVERLAY (solo en modo modal) */}
            {!embedded && (
                <div
                    onClick={onClose}
                    style={{
                        position: 'fixed', top: 0, right: 0, bottom: 0, left: 0, zIndex: 10000,
                        background: 'rgba(15,23,42,0.55)', WebkitBackdropFilter: 'blur(8px)', backdropFilter: 'blur(8px)',
                        animation: 'fadeIn 0.2s ease-out',
                    }}
                />
            )}

            {/* ========== VENTANA DE CHAT ========== */}
            <div
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                onDrop={handleDrop}
                style={embedded ? {
                    position: 'relative',
                    width: '100%',
                    height: '100%',
                    minHeight: '480px',
                    display: 'flex',
                    flexDirection: 'column',
                    overflow: 'hidden',
                    background: '#FFFFFF',
                } : {
                    position: 'fixed', zIndex: 10001,
                    top: '50%', left: '50%', transform: 'translate(-50%, -50%)',
                    width: 'min(520px, 95vw)', height: 'min(700px, 90vh)',
                    display: 'flex', flexDirection: 'column',
                    borderRadius: '16px', overflow: 'hidden',
                    boxShadow: '0 32px 64px -12px rgba(0,0,0,0.35), 0 0 0 1px rgba(255,255,255,0.08)',
                    animation: 'scaleIn 0.25s ease-out',
                }}
            >
                {/* Overlay Drag & Drop */}
                {isDraggingOver && (
                    <div style={{
                        position: 'absolute', inset: 0, zIndex: 9999,
                        backgroundColor: 'rgba(2, 132, 199, 0.90)',
                        backdropFilter: 'blur(4px)',
                        display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
                        color: '#FFFFFF', pointerEvents: 'none',
                    }}>
                        <Paperclip size={48} style={{ marginBottom: '12px' }} />
                        <div style={{ fontSize: '1.2rem', fontWeight: 700 }}>Soltá el archivo aquí</div>
                        <div style={{ fontSize: '0.85rem', opacity: 0.9, marginTop: '4px' }}>Se adjuntará listo para enviar por WhatsApp</div>
                    </div>
                )}

                {/* ===== HEADER INSTITUCIONAL MODERNO ===== */}
                <div style={{
                    background: 'linear-gradient(135deg, #0F172A 0%, #1E3A8A 100%)',
                    padding: '12px 18px',
                    display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                    color: '#fff', position: 'relative',
                    borderBottom: '1px solid rgba(255,255,255,0.1)',
                    boxShadow: '0 4px 12px rgba(15,23,42,0.15)',
                }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
                        {/* Avatar con Iniciales y Badge WhatsApp */}
                        <div style={{
                            width: '42px', height: '42px', borderRadius: '50%',
                            background: 'linear-gradient(135deg, #2563EB 0%, #1D4ED8 100%)',
                            display: 'flex', alignItems: 'center', justifyContent: 'center',
                            color: '#FFFFFF', fontWeight: 800, fontSize: '0.90rem',
                            boxShadow: '0 2px 8px rgba(37,99,235,0.3)',
                            position: 'relative', flexShrink: 0,
                            border: '2px solid rgba(255,255,255,0.25)'
                        }}>
                            {patientName ? patientName.split(' ').filter(Boolean).map(n => n[0]).slice(0, 2).join('').toUpperCase() : 'P'}
                            <div style={{
                                position: 'absolute', bottom: '-2px', right: '-2px',
                                width: '15px', height: '15px', borderRadius: '50%',
                                background: '#25D366', border: '2px solid #0F172A',
                                display: 'flex', alignItems: 'center', justifyContent: 'center'
                            }}>
                                <MessageSquare size={7} color="#fff" />
                            </div>
                        </div>

                        <div style={{ minWidth: 0 }}>
                            <h3 style={{
                                margin: 0, fontSize: '0.98rem', fontWeight: 700,
                                color: '#FFFFFF', letterSpacing: '-0.2px',
                                maxWidth: '300px', overflow: 'hidden',
                                textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                            }}>
                                {patientName || 'Paciente'}
                            </h3>
                            <div style={{
                                display: 'flex', alignItems: 'center', gap: '6px',
                                fontSize: '0.74rem', color: '#93C5FD', marginTop: '2px',
                                flexWrap: 'wrap'
                            }}>
                                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                                    <Phone size={11} style={{ opacity: 0.8 }} />
                                    <span style={{ userSelect: 'text', cursor: 'text', fontWeight: 500, color: '#E2E8F0' }}>{patientPhone}</span>
                                </span>
                                <button
                                    onClick={(e) => { e.stopPropagation(); navigator.clipboard?.writeText(patientPhone).then(() => addToast?.('📋 Número copiado', 'success')).catch(() => {}); }}
                                    style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'rgba(255,255,255,0.6)', padding: '2px', display: 'inline-flex', alignItems: 'center', transition: 'color 0.15s' }}
                                    onMouseOver={e => e.currentTarget.style.color = '#fff'}
                                    onMouseOut={e => e.currentTarget.style.color = 'rgba(255,255,255,0.6)'}
                                    title="Copiar número"
                                >
                                    <Copy size={11} />
                                </button>
                                {isSurgery ? (
                                    <span
                                        style={{
                                            display: 'inline-flex', alignItems: 'center', gap: '5px',
                                            marginLeft: '6px', padding: '2px 8px', borderRadius: '12px',
                                            background: 'rgba(255,255,255,0.12)', fontSize: '0.70rem',
                                            border: '1px solid rgba(255,255,255,0.18)',
                                            color: '#F8FAFC', fontWeight: 600,
                                            cursor: 'default', userSelect: 'none',
                                        }}
                                        title="Línea institucional oficial de Cirugías: 5492644809077"
                                    >
                                        <span style={{
                                            width: '6px', height: '6px', borderRadius: '50%',
                                            background: '#4ade80', display: 'inline-block',
                                        }} />
                                        Cirugías ···077
                                    </span>
                                ) : isContactCenter ? (
                                    <span
                                        style={{
                                            display: 'inline-flex', alignItems: 'center', gap: '5px',
                                            marginLeft: '6px', padding: '2px 8px', borderRadius: '12px',
                                            background: 'rgba(255,255,255,0.14)', fontSize: '0.70rem',
                                            border: '1px solid rgba(255,255,255,0.18)',
                                            color: '#F8FAFC', fontWeight: 600,
                                            cursor: 'default', userSelect: 'none',
                                        }}
                                        title="Línea institucional oficial de Contact Center: 5492645825637"
                                    >
                                        <span style={{
                                            width: '6px', height: '6px', borderRadius: '50%',
                                            background: '#38bdf8', display: 'inline-block',
                                        }} />
                                        Contact Center ···5637
                                    </span>
                                ) : currentLine ? (
                                    <span
                                        onClick={() => setShowChangeLineModal(true)}
                                        style={{
                                            display: 'inline-flex', alignItems: 'center', gap: '4px',
                                            marginLeft: '6px', padding: '2px 8px', borderRadius: '12px',
                                            background: 'rgba(255,255,255,0.12)', fontSize: '0.70rem',
                                            border: '1px solid rgba(255,255,255,0.18)',
                                            color: '#F8FAFC', fontWeight: 600,
                                            cursor: 'pointer', transition: 'all 0.15s',
                                        }}
                                        title="Cambiar línea"
                                    >
                                        <span style={{
                                            width: '6px', height: '6px', borderRadius: '50%',
                                            background: currentLine.color || '#10B981', display: 'inline-block',
                                        }} />
                                        {currentLine.label} ···{currentLine.phone.slice(-4)}
                                    </span>
                                ) : (
                                    <span
                                        onClick={() => setShowLineSelector(true)}
                                        style={{
                                            display: 'inline-flex', alignItems: 'center', gap: '4px',
                                            marginLeft: '6px', padding: '2px 8px', borderRadius: '12px',
                                            background: 'rgba(234,179,8,0.20)', fontSize: '0.70rem',
                                            border: '1px solid rgba(234,179,8,0.30)',
                                            color: '#FEF08A', fontWeight: 600,
                                            cursor: 'pointer', transition: 'all 0.15s',
                                        }}
                                        onMouseOver={e => e.currentTarget.style.background = 'rgba(234,179,8,0.35)'}
                                        onMouseOut={e => e.currentTarget.style.background = 'rgba(234,179,8,0.20)'}
                                        title="Click para seleccionar línea"
                                    >
                                        ⚠️ Sin línea asignada
                                    </span>
                                )}
                            </div>
                        </div>
                    </div>

                    <button
                        onClick={onClose}
                        style={{
                            width: '32px', height: '32px', borderRadius: '50%',
                            background: 'rgba(255,255,255,0.12)', border: 'none',
                            color: '#F1F5F9', cursor: 'pointer', display: 'flex',
                            alignItems: 'center', justifyContent: 'center',
                            transition: 'all 0.15s', flexShrink: 0
                        }}
                        onMouseOver={e => { e.currentTarget.style.background = 'rgba(255,255,255,0.22)'; e.currentTarget.style.color = '#fff'; }}
                        onMouseOut={e => { e.currentTarget.style.background = 'rgba(255,255,255,0.12)'; e.currentTarget.style.color = '#F1F5F9'; }}
                        title="Cerrar ventana"
                    >
                        <X size={17} />
                    </button>
                </div>

                {/* ===== MESSAGES AREA ===== */}
                <div style={{
                    flex: 1, overflowY: 'auto',
                    background: '#ECE5DD',
                    backgroundImage: `url("data:image/svg+xml,%3Csvg width='60' height='60' viewBox='0 0 60 60' xmlns='http://www.w3.org/2000/svg'%3E%3Cg fill='none' fill-rule='evenodd'%3E%3Cg fill='%23c8bfb6' fill-opacity='0.12'%3E%3Cpath d='M36 34v-4h-2v4h-4v2h4v4h2v-4h4v-2h-4zm0-30V0h-2v4h-4v2h4v4h2V6h4V4h-4zM6 34v-4H4v4H0v2h4v4h2v-4h4v-2H6zM6 4V0H4v4H0v2h4v4h2V6h4V4H6z'/%3E%3C/g%3E%3C/g%3E%3C/svg%3E")`,
                    padding: '16px',
                    display: 'flex', flexDirection: 'column', gap: '4px',
                }}>
                    {loading ? (
                        <div style={{
                            display: 'flex', alignItems: 'center', justifyContent: 'center',
                            height: '100%', color: '#8696A0', gap: '8px',
                        }}>
                            <div style={{
                                width: '20px', height: '20px', border: '2px solid #00A884',
                                borderTopColor: 'transparent', borderRadius: '50%',
                                animation: 'spin 0.8s linear infinite',
                            }} />
                            <span style={{ fontSize: '0.85rem' }}>Cargando mensajes...</span>
                        </div>
                    ) : messages.length === 0 ? (
                        <div style={{
                            display: 'flex', flexDirection: 'column',
                            alignItems: 'center', justifyContent: 'center',
                            height: '100%', color: '#8696A0', gap: '8px',
                        }}>
                            <MessageSquare size={40} style={{ opacity: 0.3 }} />
                            <p style={{ fontSize: '0.9rem', fontWeight: 500, margin: 0 }}>
                                Sin mensajes
                            </p>
                            <p style={{ fontSize: '0.78rem', opacity: 0.7, margin: 0 }}>
                                Enviá el primer mensaje al paciente
                            </p>
                        </div>
                    ) : (
                        groupedMessages.map((item, idx) => {
                            if (item.type === 'date') {
                                return (
                                    <div key={`date-${idx}`} style={{
                                        textAlign: 'center', margin: '12px 0 4px',
                                    }}>
                                        <span style={{
                                            display: 'inline-block',
                                            padding: '4px 14px', borderRadius: '8px',
                                            background: 'rgba(225,218,208,0.9)',
                                            fontSize: '0.72rem', fontWeight: 600,
                                            color: '#54656F',
                                            boxShadow: '0 1px 2px rgba(0,0,0,0.06)',
                                        }}>
                                            {formatDate(item.date)}
                                        </span>
                                    </div>
                                );
                            }

                            const isOut = item.direction === 'outgoing';
                            const isBot = item.sender_name === 'Bot Sanatorio' || item.raw_payload?.source === 'bot_triage' || Boolean(item.raw_payload?.bot);
                            const isNote = item.direction === 'note';

                            return (
                                <div key={item.id || idx} style={{
                                    display: 'flex',
                                    justifyContent: isOut ? 'flex-end' : 'flex-start',
                                    marginBottom: '3px',
                                }}>
                                    <div style={{
                                        maxWidth: '82%', padding: '8px 12px',
                                        borderRadius: isOut ? '12px 3px 12px 12px' : '3px 12px 12px 12px',
                                        background: isOut
                                            ? (isBot ? '#F0F9FF' : '#D9FDD3')
                                            : (isNote ? '#F5F3FF' : '#FFFFFF'),
                                        color: '#111B21',
                                        boxShadow: '0 1px 2px rgba(0,0,0,0.06)',
                                        position: 'relative',
                                        border: isBot ? '1px solid #BAE6FD' : (isOut ? 'none' : '1px solid rgba(0,0,0,0.04)')
                                    }}>
                                        {isOut && isBot && (
                                            <div style={{
                                                display: 'inline-flex', alignItems: 'center', gap: '4px',
                                                margin: '0 0 4px', fontSize: '0.68rem',
                                                fontWeight: 700, color: '#0284C7',
                                                background: 'rgba(2, 132, 199, 0.08)',
                                                padding: '1px 6px', borderRadius: '4px'
                                            }}>
                                                <span>🤖 Bot Sanatorio</span>
                                            </div>
                                        )}
                                        {isOut && !isBot && item.sender_name && (
                                            <p style={{
                                                margin: '0 0 4px', fontSize: '0.72rem',
                                                fontWeight: 700, color: '#0369A1',
                                            }}>
                                                {item.sender_name}
                                            </p>
                                        )}
                                        {!isOut && item.sender_name && item.sender_name.trim() !== '.' && item.sender_name.trim() !== '-' && !item.sender_name.includes(patientPhone) && (
                                            <p style={{
                                                margin: '0 0 4px', fontSize: '0.72rem',
                                                fontWeight: 700, color: isNote ? '#6B21A8' : '#075E54',
                                            }}>
                                                {item.sender_name}
                                            </p>
                                        )}

                                        {renderMessageContent(item)}

                                        <div style={{
                                            display: 'flex', alignItems: 'center',
                                            justifyContent: 'flex-end', gap: '4px',
                                            marginTop: '4px',
                                        }}>
                                            <span style={{ fontSize: '0.65rem', color: '#667781' }}>
                                                {formatTime(item.created_at)}
                                            </span>
                                            {isOut && (
                                                <CheckCheck size={14} style={{ color: '#53BDEB' }} />
                                            )}
                                        </div>
                                    </div>
                                </div>
                            );
                        })
                    )}
                    <div ref={messagesEndRef} />
                </div>

                {/* ===== EMOJI PICKER ===== */}
                {showEmojis && (
                    <div style={{
                        background: '#F0F2F5',
                        borderTop: '1px solid #E9EDEF',
                        padding: '10px 14px',
                        display: 'grid',
                        gridTemplateColumns: 'repeat(10, 1fr)',
                        gap: '2px',
                        maxHeight: '140px',
                        overflowY: 'auto',
                    }}>
                        {EMOJI_LIST.map((emoji, i) => (
                            <button
                                key={i}
                                onClick={() => insertEmoji(emoji)}
                                style={{
                                    border: 'none', background: 'none',
                                    fontSize: '1.3rem', cursor: 'pointer',
                                    padding: '4px', borderRadius: '6px',
                                    transition: 'background 0.15s',
                                }}
                                onMouseOver={e => e.currentTarget.style.background = 'rgba(0,0,0,0.08)'}
                                onMouseOut={e => e.currentTarget.style.background = 'none'}
                            >
                                {emoji}
                            </button>
                        ))}
                    </div>
                )}

                {/* ===== META 24H EXPIRED — INLINE TEMPLATE PICKER (1-click) ===== */}
                {isMetaLine && isWindowExpired ? (
                    <div style={{
                        borderTop: '2px solid #FDE68A',
                        background: 'linear-gradient(135deg, #FFFBEB 0%, #FEF3C7 100%)',
                        padding: '10px 16px',
                        display: 'flex', flexDirection: 'column', gap: '8px',
                    }}>
                        {templateJustSent ? (
                            /* === TEMPLATE SENT — WAITING FOR RESPONSE === */
                            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '6px', padding: '6px 0' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                    <CheckCircle size={16} style={{ color: '#16A34A' }} />
                                    <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#166534' }}>
                                        Plantilla enviada exitosamente
                                    </span>
                                </div>
                                <p style={{ margin: 0, fontSize: '0.72rem', color: '#92400E', textAlign: 'center', lineHeight: 1.4 }}>
                                    Cuando el paciente responda, se abrirá la ventana de 24hs y podrás escribir libremente.
                                </p>
                                <button
                                    onClick={() => setTemplateJustSent(false)}
                                    style={{
                                        padding: '4px 14px', borderRadius: '8px', border: '1px solid #E2E8F0',
                                        background: 'transparent', cursor: 'pointer', fontSize: '0.68rem',
                                        color: '#64748B', fontWeight: 600, marginTop: '2px',
                                    }}
                                >
                                    Enviar otra plantilla
                                </button>
                            </div>
                        ) : (
                            /* === TEMPLATE PICKER === */
                            <>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                    <AlertTriangle size={14} style={{ color: '#D97706', flexShrink: 0 }} />
                                    <span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#92400E', flex: 1 }}>
                                        Ventana 24hs expirada — Seleccioná una plantilla para reanudar
                                    </span>
                                </div>
                                {sendingMetaTemplate ? (
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', justifyContent: 'center', padding: '8px 0' }}>
                                        <RefreshCw size={14} style={{ animation: 'spin 1s linear infinite', color: '#25D366' }} />
                                        <span style={{ fontSize: '0.78rem', color: '#166534', fontWeight: 600 }}>Enviando plantilla...</span>
                                    </div>
                                ) : metaTemplates.filter(t => t.status === 'APPROVED').length === 0 ? (
                                    <span style={{ fontSize: '0.72rem', color: '#A16207', fontStyle: 'italic', textAlign: 'center', padding: '6px 0', display: 'block', lineHeight: 1.4 }}>
                                        {metaTemplateError
                                            ? `⚠️ Error de configuración: ${metaTemplateError}`
                                            : 'No hay plantillas aprobadas disponibles'
                                        }
                                    </span>
                                ) : (
                                    <div style={{ display: 'flex', gap: '6px', overflowX: 'auto', padding: '2px 0', flexWrap: 'nowrap' }}>
                                        {metaTemplates.filter(t => t.status === 'APPROVED').map((tpl, idx) => (
                                            <button
                                                key={tpl.id || tpl.name || idx}
                                                onClick={() => quickSendMetaTemplate(tpl)}
                                                style={{
                                                    flexShrink: 0, padding: '8px 14px',
                                                    borderRadius: '10px', border: '1px solid #BBF7D0',
                                                    background: '#F0FDF4', cursor: 'pointer',
                                                    fontSize: '0.75rem', fontWeight: 600,
                                                    color: '#166534', transition: 'all 0.15s',
                                                    display: 'flex', alignItems: 'center', gap: '6px',
                                                    maxWidth: '280px',
                                                }}
                                                onMouseOver={e => { e.currentTarget.style.background = '#DCFCE7'; e.currentTarget.style.borderColor = '#25D366'; e.currentTarget.style.transform = 'translateY(-1px)'; }}
                                                onMouseOut={e => { e.currentTarget.style.background = '#F0FDF4'; e.currentTarget.style.borderColor = '#BBF7D0'; e.currentTarget.style.transform = 'translateY(0)'; }}
                                                title={tpl.components?.find(c => c.type === 'BODY')?.text || tpl.name}
                                            >
                                                <FileText size={13} style={{ flexShrink: 0 }} />
                                                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                                    {tpl.name || tpl.templateName}
                                                </span>
                                            </button>
                                        ))}
                                    </div>
                                )}
                            </>
                        )}
                    </div>
                ) : composerBlocked ? (
                /* ===== BLOCKED COMPOSER — NO LINE ASSIGNED ===== */
                <div style={{
                    borderTop: '2px solid #FDE68A',
                    background: 'linear-gradient(135deg, #FFFBEB 0%, #FEF3C7 100%)',
                    padding: '14px 16px',
                    display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px',
                }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <AlertTriangle size={16} style={{ color: '#D97706' }} />
                        <span style={{ fontSize: '0.82rem', fontWeight: 700, color: '#92400E' }}>
                            Seleccioná una línea WhatsApp para enviar mensajes
                        </span>
                    </div>
                    <button
                        onClick={() => setShowLineSelector(true)}
                        style={{
                            padding: '8px 20px', borderRadius: '10px',
                            border: '1px solid #25D366', background: '#F0FDF4',
                            color: '#166534', fontWeight: 700, fontSize: '0.82rem',
                            cursor: 'pointer', transition: 'all 0.15s',
                            display: 'flex', alignItems: 'center', gap: '6px',
                        }}
                        onMouseOver={e => { e.currentTarget.style.background = '#DCFCE7'; e.currentTarget.style.transform = 'translateY(-1px)'; }}
                        onMouseOut={e => { e.currentTarget.style.background = '#F0FDF4'; e.currentTarget.style.transform = 'translateY(0)'; }}
                    >
                        <Phone size={14} />
                        Elegir línea
                    </button>
                </div>
                ) : (
                /* ===== NORMAL COMPOSER ===== */
                <div style={{
                    background: '#F0F2F5',
                    padding: '10px 16px',
                    display: 'flex', flexDirection: 'column', gap: '8px',
                    borderTop: '1px solid #E9EDEF',
                }}>
                    {/* Selector desplegable de Plantillas Meta (disponible siempre en línea Meta, incluso con ventana abierta) */}
                    {isMetaLine && showMetaTemplatePicker && (
                        <div style={{
                            padding: '8px 10px',
                            borderRadius: '10px',
                            background: '#F0FDF4',
                            border: '1px solid #BBF7D0',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '6px',
                        }}>
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                                <span style={{ fontSize: '0.73rem', fontWeight: 800, color: '#166534', display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                                    <FileText size={13} /> Plantillas Meta Oficiales
                                </span>
                                <button
                                    type="button"
                                    onClick={() => setShowMetaTemplatePicker(false)}
                                    style={{ background: 'none', border: 'none', color: '#15803D', cursor: 'pointer', padding: '2px', display: 'inline-flex' }}
                                    title="Cerrar plantillas"
                                >
                                    <X size={14} />
                                </button>
                            </div>
                            {sendingMetaTemplate ? (
                                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.75rem', color: '#166534', padding: '4px 0' }}>
                                    <RefreshCw size={13} style={{ animation: 'spin 1s linear infinite' }} />
                                    Enviando plantilla...
                                </div>
                            ) : metaTemplates.filter(t => t.status === 'APPROVED').length === 0 ? (
                                <div style={{ fontSize: '0.72rem', color: '#92400E', fontStyle: 'italic' }}>
                                    {metaTemplateError ? `⚠️ ${metaTemplateError}` : 'Cargando o sin plantillas aprobadas disponibles...'}
                                </div>
                            ) : (
                                <div style={{ display: 'flex', gap: '6px', overflowX: 'auto', padding: '2px 0', flexWrap: 'wrap' }}>
                                    {metaTemplates.filter(t => t.status === 'APPROVED').map((tpl, idx) => (
                                        <button
                                            key={tpl.id || tpl.name || idx}
                                            type="button"
                                            onClick={() => { setShowMetaTemplatePicker(false); quickSendMetaTemplate(tpl); }}
                                            style={{
                                                flexShrink: 0, padding: '6px 11px',
                                                borderRadius: '8px', border: '1px solid #86EFAC',
                                                background: '#FFFFFF', cursor: 'pointer',
                                                fontSize: '0.73rem', fontWeight: 700,
                                                color: '#166534', display: 'inline-flex', alignItems: 'center', gap: '5px',
                                                maxWidth: '260px',
                                            }}
                                            title={tpl.components?.find(c => c.type === 'BODY')?.text || tpl.name}
                                        >
                                            <FileText size={12} style={{ flexShrink: 0 }} />
                                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                                {tpl.name || tpl.templateName}
                                            </span>
                                        </button>
                                    ))}
                                </div>
                            )}
                        </div>
                    )}

                    {/* Chip / Card de Archivo Adjunto Seleccionado (Idéntico a Contact Center) */}
                    {selectedFile && (
                        <div style={{
                            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                            padding: '8px 12px', background: '#F0F9FF',
                            border: '1.5px solid #BAE6FD', borderRadius: '10px', boxShadow: '0 1px 3px rgba(0,0,0,0.05)'
                        }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                                {selectedFile.type === 'image' && selectedFile.previewUrl ? (
                                    <img 
                                        src={selectedFile.previewUrl} 
                                        alt="Preview" 
                                        onClick={() => {
                                            setImagePreviewModal({
                                                isOpen: true,
                                                file: selectedFile.file,
                                                previewUrl: selectedFile.previewUrl,
                                                name: selectedFile.name,
                                                size: selectedFile.size,
                                                caption: inputText || ''
                                            });
                                        }}
                                        title="Clic para previsualizar como en WhatsApp Web"
                                        style={{ width: '40px', height: '40px', borderRadius: '6px', objectFit: 'cover', cursor: 'pointer', border: '1.5px solid #0284C7', boxShadow: '0 1px 3px rgba(2,132,199,0.2)' }} 
                                    />
                                ) : selectedFile.name.endsWith('.xlsx') || selectedFile.name.endsWith('.xls') || selectedFile.name.endsWith('.csv') ? (
                                    <div style={{ width: '36px', height: '36px', borderRadius: '6px', background: '#DCFCE7', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#16A34A' }}>
                                        <FileSpreadsheet size={20} />
                                    </div>
                                ) : selectedFile.name.endsWith('.docx') || selectedFile.name.endsWith('.doc') ? (
                                    <div style={{ width: '36px', height: '36px', borderRadius: '6px', background: '#DBEAFE', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#2563EB' }}>
                                        <FileText size={20} />
                                    </div>
                                ) : selectedFile.name.endsWith('.pdf') ? (
                                    <div style={{ width: '36px', height: '36px', borderRadius: '6px', background: '#FEE2E2', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#DC2626' }}>
                                        <FileText size={20} />
                                    </div>
                                ) : selectedFile.name.endsWith('.txt') ? (
                                    <div style={{ width: '36px', height: '36px', borderRadius: '6px', background: '#F1F5F9', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#475569' }}>
                                        <FileText size={20} />
                                    </div>
                                ) : (
                                    <div style={{ width: '36px', height: '36px', borderRadius: '6px', background: '#E0F2FE', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#0284C7' }}>
                                        <File size={20} />
                                    </div>
                                )}
                                <div 
                                    style={{ minWidth: 0, cursor: selectedFile.type === 'image' ? 'pointer' : 'default' }}
                                    onClick={() => {
                                        if (selectedFile.type === 'image') {
                                            setImagePreviewModal({
                                                isOpen: true,
                                                file: selectedFile.file,
                                                previewUrl: selectedFile.previewUrl,
                                                name: selectedFile.name,
                                                size: selectedFile.size,
                                                caption: inputText || ''
                                            });
                                        }
                                    }}
                                >
                                    <div style={{ fontSize: '0.80rem', fontWeight: 800, color: '#0369A1', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                        {selectedFile.name}
                                    </div>
                                    <div style={{ fontSize: '0.68rem', color: '#64748B' }}>
                                        {selectedFile.size} • {selectedFile.type === 'image' ? 'Clic para previsualizar como en WhatsApp Web' : 'Adjunto listo para enviar'}
                                    </div>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={handleRemoveSelectedFile}
                                style={{
                                    background: '#FFFFFF', border: '1px solid #CBD5E1', borderRadius: '6px',
                                    padding: '4px', color: '#64748B', cursor: 'pointer', display: 'flex', alignItems: 'center'
                                }}
                                title="Quitar archivo adjunto"
                            >
                                <X size={15} />
                            </button>
                        </div>
                    )}

                    {/* Inputs de archivos ocultos */}
                    <input
                        ref={attachmentInputRef}
                        type="file"
                        accept="image/*,audio/*,.pdf,.doc,.docx,.xls,.xlsx,.txt,.csv"
                        onChange={handleFileSelected}
                        style={{ display: 'none' }}
                    />
                    <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/*,audio/*,.pdf,.doc,.docx,.xls,.xlsx,.txt,.csv"
                        onChange={handleFileSelected}
                        style={{ display: 'none' }}
                    />
                    <input
                        ref={imageInputRef}
                        type="file"
                        accept="image/*"
                        onChange={handleFileSelected}
                        style={{ display: 'none' }}
                    />

                    {isRecording ? (
                        /* Recording UI */
                        <div style={{
                            flex: 1, display: 'flex', alignItems: 'center',
                            gap: '12px', padding: '8px 16px',
                            background: '#fff', borderRadius: '20px',
                        }}>
                            <div style={{
                                width: '10px', height: '10px', borderRadius: '50%',
                                background: '#EF4444', animation: 'pulse 1s ease-in-out infinite',
                            }} />
                            <span style={{ fontSize: '0.88rem', fontWeight: 600, color: '#EF4444', flex: 1 }}>
                                Grabando {formatRecordingTime(recordingTime)}
                            </span>
                            <button
                                onClick={cancelRecording}
                                title="Cancelar"
                                style={{
                                    width: '32px', height: '32px', borderRadius: '50%',
                                    background: '#FEE2E2', border: 'none', color: '#EF4444',
                                    cursor: 'pointer', display: 'flex',
                                    alignItems: 'center', justifyContent: 'center',
                                }}
                            >
                                <X size={16} />
                            </button>
                            <button
                                onClick={stopRecording}
                                title="Enviar audio"
                                style={{
                                    width: '42px', height: '42px', borderRadius: '50%',
                                    background: 'linear-gradient(135deg, #25D366 0%, #128C7E 100%)',
                                    border: 'none', color: '#fff', cursor: 'pointer',
                                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                                    boxShadow: '0 2px 8px rgba(37,211,102,0.35)',
                                }}
                            >
                                <Send size={18} />
                            </button>
                        </div>
                    ) : uploadingMedia ? (
                        /* Upload indicator */
                        <div style={{
                            flex: 1, display: 'flex', alignItems: 'center',
                            justifyContent: 'center', gap: '8px', padding: '12px',
                            background: '#fff', borderRadius: '20px',
                        }}>
                            <Loader size={18} style={{ animation: 'spin 1s linear infinite', color: '#25D366' }} />
                            <span style={{ fontSize: '0.85rem', color: '#667781' }}>Enviando...</span>
                        </div>
                    ) : (
                        /* Normal composer en fila horizontal limpia */
                        <div style={{
                            display: 'flex',
                            alignItems: 'flex-end',
                            gap: '8px',
                            width: '100%',
                        }}>
                            {/* Acciones de adjuntos a la izquierda */}
                            <div style={{ display: 'flex', alignItems: 'center', gap: '2px', paddingBottom: '3px', flexShrink: 0 }}>
                                {/* Emoji toggle */}
                                <button
                                    type="button"
                                    onClick={() => setShowEmojis(!showEmojis)}
                                    style={{
                                        width: '36px', height: '36px', borderRadius: '50%',
                                        background: showEmojis ? 'rgba(37,211,102,0.15)' : 'transparent',
                                        border: 'none',
                                        color: showEmojis ? '#25D366' : '#54656F',
                                        cursor: 'pointer', display: 'flex', alignItems: 'center',
                                        justifyContent: 'center', flexShrink: 0,
                                        transition: 'all 0.15s',
                                    }}
                                    onMouseOver={e => { if (!showEmojis) e.currentTarget.style.background = 'rgba(0,0,0,0.05)'; }}
                                    onMouseOut={e => { if (!showEmojis) e.currentTarget.style.background = 'transparent'; }}
                                    title="Emojis"
                                >
                                    <Smile size={20} />
                                </button>

                                {/* Attach button (Clip universal para documentos y archivos) */}
                                <button
                                    type="button"
                                    onClick={() => !uploadingMedia && (attachmentInputRef.current || fileInputRef.current)?.click()}
                                    disabled={uploadingMedia}
                                    style={{
                                        width: '36px', height: '36px', borderRadius: '50%',
                                        background: selectedFile ? '#E0F2FE' : 'transparent',
                                        border: selectedFile ? '1.5px solid #0284C7' : 'none',
                                        color: selectedFile ? '#0284C7' : '#54656F',
                                        cursor: uploadingMedia ? 'not-allowed' : 'pointer',
                                        display: 'flex', alignItems: 'center',
                                        justifyContent: 'center', flexShrink: 0,
                                        transition: 'all 0.15s',
                                    }}
                                    onMouseOver={e => { if (!selectedFile) e.currentTarget.style.background = 'rgba(0,0,0,0.05)'; }}
                                    onMouseOut={e => { if (!selectedFile) e.currentTarget.style.background = 'transparent'; }}
                                    title="Adjuntar archivo o documento (PDF, Excel, Word, texto)"
                                >
                                    <Paperclip size={19} />
                                </button>

                                {/* Image button */}
                                <button
                                    type="button"
                                    onClick={() => !uploadingMedia && (imageInputRef.current || fileInputRef.current)?.click()}
                                    disabled={uploadingMedia}
                                    style={{
                                        width: '36px', height: '36px', borderRadius: '50%',
                                        background: 'transparent', border: 'none', color: '#54656F',
                                        cursor: uploadingMedia ? 'not-allowed' : 'pointer',
                                        display: 'flex', alignItems: 'center',
                                        justifyContent: 'center', flexShrink: 0,
                                        transition: 'all 0.15s',
                                    }}
                                    onMouseOver={e => e.currentTarget.style.background = 'rgba(0,0,0,0.05)'}
                                    onMouseOut={e => e.currentTarget.style.background = 'transparent'}
                                    title="Enviar imagen o captura"
                                >
                                    <ImageIcon size={19} />
                                </button>

                                {/* Meta Templates button (always accessible on Meta line) */}
                                {isMetaLine && (
                                    <button
                                        type="button"
                                        onClick={() => setShowMetaTemplatePicker((v) => !v)}
                                        style={{
                                            height: '32px',
                                            padding: '0 9px',
                                            borderRadius: '16px',
                                            background: showMetaTemplatePicker ? '#DCFCE7' : '#FFFFFF',
                                            border: showMetaTemplatePicker ? '1px solid #22C55E' : '1px solid #CBD5E1',
                                            color: '#166534',
                                            cursor: 'pointer',
                                            display: 'inline-flex',
                                            alignItems: 'center',
                                            gap: '4px',
                                            fontSize: '0.72rem',
                                            fontWeight: 700,
                                            flexShrink: 0,
                                            marginLeft: '2px',
                                        }}
                                        title="Enviar Plantilla Oficial de WhatsApp (Meta)"
                                    >
                                        <FileText size={14} />
                                        <span>Plantillas</span>
                                    </button>
                                )}
                            </div>

                            {/* Text input + Shortcuts popup */}
                            <div style={{ flex: 1, position: 'relative' }}>

                                {/* ===== SHORTCUTS POPUP ===== */}
                                {showShortcuts && filteredShortcuts.length > 0 && (
                                    <div
                                        ref={shortcutPopupRef}
                                        style={{
                                            position: 'absolute',
                                            bottom: 'calc(100% + 8px)',
                                            left: 0, right: 0,
                                            background: '#fff',
                                            borderRadius: '12px',
                                            boxShadow: '0 8px 32px rgba(0,0,0,0.18), 0 0 0 1px rgba(0,0,0,0.05)',
                                            maxHeight: '260px',
                                            overflowY: 'auto',
                                            zIndex: 100,
                                            animation: 'scaleIn 0.15s ease-out',
                                        }}
                                    >
                                        {/* Header */}
                                        <div style={{
                                            padding: '10px 14px 6px',
                                            borderBottom: '1px solid #f0f0f0',
                                            display: 'flex', alignItems: 'center', gap: '6px',
                                        }}>
                                            <Zap size={14} style={{ color: '#F59E0B' }} />
                                            <span style={{
                                                fontSize: '0.72rem', fontWeight: 700,
                                                color: '#8696A0', textTransform: 'uppercase',
                                                letterSpacing: '0.05em',
                                            }}>
                                                Atajos rápidos
                                            </span>
                                            <span style={{
                                                fontSize: '0.65rem', color: '#aaa', marginLeft: 'auto',
                                            }}>
                                                ↑↓ navegar · Enter seleccionar
                                            </span>
                                            <button
                                                onClick={(e) => { e.stopPropagation(); setShowShortcutManager(true); setShowShortcuts(false); }}
                                                title="Administrar atajos"
                                                style={{
                                                    width: '24px', height: '24px', borderRadius: '6px',
                                                    background: 'none', border: '1px solid #E2E8F0',
                                                    color: '#8696A0', cursor: 'pointer',
                                                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                                                    transition: 'all 0.15s',
                                                }}
                                                onMouseOver={e => { e.currentTarget.style.background = '#F0F2F5'; e.currentTarget.style.color = '#25D366'; }}
                                                onMouseOut={e => { e.currentTarget.style.background = 'none'; e.currentTarget.style.color = '#8696A0'; }}
                                            >
                                                <Settings size={12} />
                                            </button>
                                        </div>

                                        {/* Shortcut items */}
                                        {filteredShortcuts.map((sc, idx) => (
                                            <div
                                                key={sc.id}
                                                onClick={() => selectShortcut(sc)}
                                                style={{
                                                    padding: '10px 14px',
                                                    cursor: 'pointer',
                                                    borderBottom: idx < filteredShortcuts.length - 1 ? '1px solid #f5f5f5' : 'none',
                                                    background: idx === shortcutIndex ? '#F0FFF4' : 'transparent',
                                                    transition: 'background 0.1s',
                                                    display: 'flex', flexDirection: 'column', gap: '3px',
                                                }}
                                                onMouseEnter={() => setShortcutIndex(idx)}
                                            >
                                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                                    <span style={{
                                                        fontFamily: "'JetBrains Mono', 'Fira Code', monospace",
                                                        fontSize: '0.78rem', fontWeight: 700,
                                                        color: '#25D366',
                                                        background: 'rgba(37,211,102,0.1)',
                                                        padding: '2px 8px', borderRadius: '6px',
                                                    }}>
                                                        {sc.shortcut}
                                                    </span>
                                                    <span style={{
                                                        fontSize: '0.82rem', fontWeight: 600,
                                                        color: '#111B21',
                                                    }}>
                                                        {sc.label}
                                                    </span>
                                                    {sc.category && (
                                                        <span style={{
                                                            fontSize: '0.65rem', color: '#8696A0',
                                                            background: '#F0F2F5', padding: '1px 6px',
                                                            borderRadius: '4px', marginLeft: 'auto',
                                                        }}>
                                                            {sc.category}
                                                        </span>
                                                    )}
                                                </div>
                                                <p style={{
                                                    margin: 0, fontSize: '0.75rem', color: '#667781',
                                                    lineHeight: 1.3,
                                                    overflow: 'hidden', textOverflow: 'ellipsis',
                                                    display: '-webkit-box', WebkitLineClamp: 2,
                                                    WebkitBoxOrient: 'vertical',
                                                }}>
                                                    {sc.message}
                                                </p>
                                            </div>
                                        ))}
                                    </div>
                                )}

                                {/* No results for shortcut filter */}
                                {showShortcuts && filteredShortcuts.length === 0 && shortcutFilter && (
                                    <div style={{
                                        position: 'absolute',
                                        bottom: 'calc(100% + 8px)',
                                        left: 0, right: 0,
                                        background: '#fff',
                                        borderRadius: '12px',
                                        boxShadow: '0 8px 32px rgba(0,0,0,0.18)',
                                        padding: '16px',
                                        textAlign: 'center',
                                        zIndex: 100,
                                    }}>
                                        <p style={{ margin: 0, fontSize: '0.82rem', color: '#8696A0' }}>
                                             No se encontraron atajos para <strong>/{shortcutFilter}</strong>
                                        </p>
                                    </div>
                                )}

                                <textarea
                                    ref={inputRef}
                                    value={inputText}
                                    onChange={handleInputChange}
                                    onKeyDown={handleKeyDown}
                                    onPaste={handlePaste}
                                    placeholder={selectedFile ? (selectedFile.type === 'image' ? 'Comentario opcional para la imagen...' : `Mensaje opcional para ${selectedFile.name}...`) : "Escribí un mensaje... (/ para atajos)"}
                                    rows={1}
                                    style={{
                                        width: '100%', resize: 'none',
                                        padding: '10px 16px',
                                        borderRadius: '22px', border: '1px solid #E2E8F0',
                                        fontSize: '0.88rem', outline: 'none',
                                        background: '#fff',
                                        maxHeight: '110px', minHeight: '42px',
                                        lineHeight: 1.4,
                                        boxSizing: 'border-box',
                                        boxShadow: '0 1px 2px rgba(0,0,0,0.04)',
                                        fontFamily: 'inherit',
                                        color: '#0F172A',
                                        transition: 'border-color 0.15s, box-shadow 0.15s',
                                    }}
                                    onFocus={e => {
                                        e.currentTarget.style.borderColor = '#25D366';
                                        e.currentTarget.style.boxShadow = '0 0 0 3px rgba(37,211,102,0.12)';
                                    }}
                                    onBlur={e => {
                                        e.currentTarget.style.borderColor = '#E2E8F0';
                                        e.currentTarget.style.boxShadow = '0 1px 2px rgba(0,0,0,0.04)';
                                    }}
                                />
                            </div>

                            {/* Send or Mic button a la derecha en la misma fila */}
                            <div style={{ flexShrink: 0, paddingBottom: '2px' }}>
                                {(inputText.trim() || selectedFile) ? (
                                    <button
                                        onClick={handleSend}
                                        disabled={sending || uploadingMedia}
                                        title="Enviar mensaje (Ctrl+Enter)"
                                        style={{
                                            width: '42px', height: '42px', borderRadius: '50%',
                                            background: 'linear-gradient(135deg, #25D366 0%, #128C7E 100%)',
                                            border: 'none', color: '#fff', cursor: (sending || uploadingMedia) ? 'not-allowed' : 'pointer',
                                            display: 'flex', alignItems: 'center', justifyContent: 'center',
                                            flexShrink: 0, transition: 'all 0.15s',
                                            boxShadow: '0 2px 8px rgba(37,211,102,0.35)',
                                            opacity: (sending || uploadingMedia) ? 0.7 : 1,
                                        }}
                                    >
                                        <Send size={18} style={{ marginLeft: '2px' }} />
                                    </button>
                                ) : (
                                    <button
                                        onClick={startRecording}
                                        style={{
                                            width: '42px', height: '42px', borderRadius: '50%',
                                            background: '#FFFFFF',
                                            border: '1px solid #E2E8F0', color: '#54656F',
                                            cursor: 'pointer',
                                            display: 'flex', alignItems: 'center', justifyContent: 'center',
                                            flexShrink: 0, transition: 'all 0.15s',
                                            boxShadow: '0 1px 2px rgba(0,0,0,0.04)'
                                        }}
                                        onMouseOver={e => { e.currentTarget.style.background = '#F0FDF4'; e.currentTarget.style.borderColor = '#25D366'; e.currentTarget.style.color = '#16A34A'; }}
                                        onMouseOut={e => { e.currentTarget.style.background = '#FFFFFF'; e.currentTarget.style.borderColor = '#E2E8F0'; e.currentTarget.style.color = '#54656F'; }}
                                        title="Grabar audio"
                                    >
                                        <Mic size={18} />
                                    </button>
                                )}
                            </div>
                        </div>
                    )}
                </div>
                )}
            </div>

            {/* ===== IMAGE LIGHTBOX ===== */}
            {lightboxUrl && (
                <div
                    onClick={() => setLightboxUrl(null)}
                    style={{
                        position: 'fixed', top: 0, right: 0, bottom: 0, left: 0, zIndex: 10010,
                        background: 'rgba(0,0,0,0.85)', WebkitBackdropFilter: 'blur(12px)', backdropFilter: 'blur(12px)',
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                        cursor: 'zoom-out', padding: '20px',
                    }}
                >
                    <img
                        src={lightboxUrl}
                        alt="Preview"
                        style={{
                            maxWidth: '90vw', maxHeight: '85vh',
                            borderRadius: '8px',
                            boxShadow: '0 20px 60px rgba(0,0,0,0.5)',
                        }}
                    />
                    <button
                        onClick={() => setLightboxUrl(null)}
                        style={{
                            position: 'absolute', top: '20px', right: '20px',
                            width: '40px', height: '40px', borderRadius: '50%',
                            background: 'rgba(255,255,255,0.15)', border: 'none',
                            color: '#fff', cursor: 'pointer', display: 'flex',
                            alignItems: 'center', justifyContent: 'center',
                        }}
                    >
                        <X size={20} />
                    </button>
                </div>
            )}

            {/* Shortcut Manager Modal */}
            <ShortcutManager
                isOpen={showShortcutManager}
                onClose={() => { setShowShortcutManager(false); loadShortcutsData(); }}
                addToast={addToast}
            />

            {/* ===== LINE SELECTOR (first time) ===== */}
            {!isSurgery && !isContactCenter && showLineSelector && availableLines.length > 0 && (
                <div style={{
                    position: 'fixed', top: 0, right: 0, bottom: 0, left: 0, zIndex: 10020,
                    background: 'rgba(15,23,42,0.6)', backdropFilter: 'blur(6px)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                }}>
                    <div style={{
                        background: '#fff', borderRadius: '16px', padding: '28px 32px',
                        width: 'min(400px, 90vw)', boxShadow: '0 20px 50px rgba(0,0,0,0.25)',
                        animation: 'scaleIn 0.2s ease-out',
                    }}>
                        <div style={{ textAlign: 'center', marginBottom: '20px' }}>
                            <div style={{
                                width: '48px', height: '48px', borderRadius: '12px',
                                background: 'linear-gradient(135deg, #25D366 0%, #128C7E 100%)',
                                display: 'flex', alignItems: 'center', justifyContent: 'center',
                                margin: '0 auto 12px',
                            }}>
                                <Phone size={22} color="#fff" />
                            </div>
                            <h3 style={{ margin: '0 0 4px', fontSize: '1rem', fontWeight: 700, color: '#1E293B' }}>
                                Seleccioná la línea
                            </h3>
                            <p style={{ margin: 0, fontSize: '0.78rem', color: '#64748B' }}>
                                Esta línea se usará siempre para este paciente
                            </p>
                        </div>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                            {availableLines.map(line => (
                                <button
                                    key={line.id}
                                    onClick={() => handleSelectLine(line.id)}
                                    style={{
                                        display: 'flex', alignItems: 'center', gap: '12px',
                                        padding: '14px 16px', borderRadius: '12px',
                                        border: `2px solid ${line.color}30`,
                                        background: `${line.color}08`, cursor: 'pointer',
                                        transition: 'all 0.15s', textAlign: 'left',
                                    }}
                                    onMouseOver={e => {
                                        e.currentTarget.style.background = `${line.color}15`;
                                        e.currentTarget.style.borderColor = line.color;
                                        e.currentTarget.style.transform = 'scale(1.02)';
                                    }}
                                    onMouseOut={e => {
                                        e.currentTarget.style.background = `${line.color}08`;
                                        e.currentTarget.style.borderColor = `${line.color}30`;
                                        e.currentTarget.style.transform = 'scale(1)';
                                    }}
                                >
                                    <div style={{
                                        width: '40px', height: '40px', borderRadius: '10px',
                                        background: `${line.color}20`, display: 'flex',
                                        alignItems: 'center', justifyContent: 'center', flexShrink: 0,
                                    }}>
                                        <Phone size={18} color={line.color} />
                                    </div>
                                    <div>
                                        <div style={{ fontWeight: 700, fontSize: '0.88rem', color: '#1E293B' }}>
                                            {line.label}
                                        </div>
                                        <div style={{ fontSize: '0.75rem', color: '#64748B', fontFamily: 'monospace' }}>
                                            +{line.phone}
                                        </div>
                                    </div>
                                </button>
                            ))}
                        </div>
                        <button
                            onClick={() => setShowLineSelector(false)}
                            style={{
                                marginTop: '16px', width: '100%', padding: '8px',
                                background: 'none', border: 'none', cursor: 'pointer',
                                fontSize: '0.78rem', color: '#94A3B8', fontWeight: 600,
                            }}
                        >
                            Cancelar
                        </button>
                    </div>
                </div>
            )}

            {/* ===== CHANGE LINE MODAL ===== */}
            {!isSurgery && !isContactCenter && showChangeLineModal && availableLines.length > 0 && (
                <div style={{
                    position: 'fixed', top: 0, right: 0, bottom: 0, left: 0, zIndex: 10020,
                    background: 'rgba(15,23,42,0.6)', backdropFilter: 'blur(6px)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                }}>
                    <div style={{
                        background: '#fff', borderRadius: '16px', padding: '28px 32px',
                        width: 'min(400px, 90vw)', boxShadow: '0 20px 50px rgba(0,0,0,0.25)',
                        animation: 'scaleIn 0.2s ease-out',
                    }}>
                        <div style={{ textAlign: 'center', marginBottom: '20px' }}>
                            <div style={{
                                width: '48px', height: '48px', borderRadius: '12px',
                                background: 'linear-gradient(135deg, #F59E0B 0%, #D97706 100%)',
                                display: 'flex', alignItems: 'center', justifyContent: 'center',
                                margin: '0 auto 12px',
                            }}>
                                <Phone size={22} color="#fff" />
                            </div>
                            <h3 style={{ margin: '0 0 4px', fontSize: '1rem', fontWeight: 700, color: '#1E293B' }}>
                                ¿Cambiar línea?
                            </h3>
                            <p style={{ margin: 0, fontSize: '0.78rem', color: '#64748B' }}>
                                El paciente pasará a recibir mensajes desde otro número
                            </p>
                        </div>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                            {availableLines.map(line => (
                                <button
                                    key={line.id}
                                    onClick={() => handleSelectLine(line.id)}
                                    disabled={line.id === assignedLineId}
                                    style={{
                                        display: 'flex', alignItems: 'center', gap: '12px',
                                        padding: '14px 16px', borderRadius: '12px',
                                        border: line.id === assignedLineId
                                            ? `2px solid ${line.color}`
                                            : `2px solid ${line.color}30`,
                                        background: line.id === assignedLineId
                                            ? `${line.color}15`
                                            : `${line.color}08`,
                                        cursor: line.id === assignedLineId ? 'default' : 'pointer',
                                        transition: 'all 0.15s', textAlign: 'left',
                                        opacity: line.id === assignedLineId ? 0.7 : 1,
                                    }}
                                >
                                    <div style={{
                                        width: '40px', height: '40px', borderRadius: '10px',
                                        background: `${line.color}20`, display: 'flex',
                                        alignItems: 'center', justifyContent: 'center', flexShrink: 0,
                                    }}>
                                        <Phone size={18} color={line.color} />
                                    </div>
                                    <div style={{ flex: 1 }}>
                                        <div style={{ fontWeight: 700, fontSize: '0.88rem', color: '#1E293B' }}>
                                            {line.label}
                                        </div>
                                        <div style={{ fontSize: '0.75rem', color: '#64748B', fontFamily: 'monospace' }}>
                                            +{line.phone}
                                        </div>
                                    </div>
                                    {line.id === assignedLineId && (
                                        <span style={{
                                            padding: '2px 10px', borderRadius: '10px',
                                            background: `${line.color}20`, fontSize: '0.68rem',
                                            fontWeight: 700, color: line.color,
                                        }}>
                                            Actual
                                        </span>
                                    )}
                                </button>
                            ))}
                        </div>
                        <button
                            onClick={() => setShowChangeLineModal(false)}
                            style={{
                                marginTop: '16px', width: '100%', padding: '10px',
                                background: 'var(--neutral-100)', border: '1px solid var(--neutral-200)',
                                borderRadius: '10px', cursor: 'pointer',
                                fontSize: '0.82rem', color: '#64748B', fontWeight: 600,
                            }}
                        >
                            Cancelar
                        </button>
                    </div>
                </div>
            )}

            {/* Modal de Variables de Plantilla Meta */}
            {metaTemplateForVars && (
                <div className="modal-overlay" onClick={() => setMetaTemplateForVars(null)} style={{ zIndex: 1100 }}>
                    <div className="modal animate-scale-in" onClick={e => e.stopPropagation()} style={{ maxWidth: '550px' }}>
                        <div className="modal__header" style={{ borderBottom: '1px solid #E2E8F0', padding: '16px 20px' }}>
                            <div className="modal__header-title" style={{ gap: '8px' }}>
                                <FileText size={20} style={{ color: '#166534' }} />
                                <div>
                                    <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 700, color: '#166534' }}>
                                        Configurar Variables de Plantilla
                                    </h3>
                                    <span style={{ fontSize: '0.72rem', color: '#64748B' }}>
                                        Plantilla: {metaTemplateForVars.name || metaTemplateForVars.templateName}
                                    </span>
                                </div>
                            </div>
                            <button className="modal__close" onClick={() => setMetaTemplateForVars(null)} aria-label="Cerrar">
                                <X size={20} />
                            </button>
                        </div>

                        <div className="modal__body" style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
                            {/* Live Preview Panel */}
                            <div>
                                <label style={{ fontSize: '0.72rem', fontWeight: 700, color: '#64748B', display: 'block', marginBottom: '6px', textTransform: 'uppercase' }}>
                                    Vista Previa del Mensaje
                                </label>
                                <div style={{
                                    padding: '12px 16px', borderRadius: '10px',
                                    background: '#D9FDD3', fontSize: '0.85rem',
                                    lineHeight: 1.5, color: '#111B21',
                                    whiteSpace: 'pre-wrap', border: '1px solid #BBF7D0',
                                    boxShadow: 'inset 0 1px 3px rgba(0,0,0,0.05)'
                                }}>
                                    {(() => {
                                        const bodyText = metaTemplateForVars.components?.find(c => c.type === 'BODY')?.text || '';
                                        let resolved = bodyText;
                                        metaTemplateVars.forEach(v => {
                                            const valText = v.value ? `**${v.value}**` : `[Variable ${v.index}]`;
                                            resolved = resolved.replace(`{{${v.index}}}`, valText);
                                        });
                                        // Simple bold rendering for preview
                                        return resolved.split('**').map((part, i) => 
                                            i % 2 === 1 ? <strong key={i} style={{ color: '#166534', background: 'rgba(22,101,52,0.08)', padding: '0 2px', borderRadius: '3px' }}>{part}</strong> : part
                                        );
                                    })()}
                                </div>
                            </div>

                            {/* Variable Fields */}
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                                <label style={{ fontSize: '0.72rem', fontWeight: 700, color: '#64748B', display: 'block', textTransform: 'uppercase' }}>
                                    Valores de las Variables
                                </label>
                                <div style={{ display: 'grid', gap: '10px' }}>
                                    {metaTemplateVars.map((v, i) => {
                                        const fieldLabel = v.fieldKey ? FIELD_LABELS[v.fieldKey] : null;
                                        const isFirstEmpty = metaTemplateVars.findIndex(x => !x.value || !x.value.trim()) === i;
                                        return (
                                        <div key={v.index} className="field-group" style={{ margin: 0 }}>
                                            <label className="field-label" style={{ fontSize: '0.75rem', fontWeight: 600, color: '#334155', display: 'flex', alignItems: 'center', gap: '4px' }}>
                                                <span>Variable {v.index}</span>
                                                <span style={{ fontSize: '0.65rem', fontWeight: 400, color: v.fieldKey ? '#166534' : '#94A3B8' }}>
                                                    ({fieldLabel || 'Sin detectar'})
                                                </span>
                                            </label>
                                            <input
                                                type="text"
                                                className="field-input"
                                                placeholder={fieldLabel ? `Ej: ${fieldLabel}` : `Ej: Valor para variable ${v.index}`}
                                                value={v.value}
                                                onChange={e => {
                                                    const updated = [...metaTemplateVars];
                                                    updated[i] = { ...v, value: e.target.value };
                                                    setMetaTemplateVars(updated);
                                                }}
                                                style={{ width: '100%', padding: '8px 12px', fontSize: '0.85rem' }}
                                                autoFocus={isFirstEmpty}
                                            />
                                        </div>
                                        );
                                    })}
                                </div>
                            </div>
                        </div>

                        <div className="modal__footer" style={{ borderTop: '1px solid #E2E8F0', padding: '14px 20px', display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
                            <button className="btn btn--ghost" onClick={() => setMetaTemplateForVars(null)}>
                                Cancelar
                            </button>
                            <button
                                className="btn btn--success"
                                onClick={sendMetaTemplateWithVars}
                                disabled={sendingMetaTemplate || metaTemplateVars.some(v => !v.value.trim())}
                                style={{
                                    display: 'flex', alignItems: 'center', gap: '6px',
                                    background: '#166534', color: '#fff', border: 'none',
                                    padding: '8px 18px', borderRadius: '8px', cursor: 'pointer',
                                    fontWeight: 700, fontSize: '0.82rem',
                                    boxShadow: '0 2px 8px rgba(22,101,52,0.3)',
                                }}
                            >
                                {sendingMetaTemplate ? (
                                    <>
                                        <RefreshCw size={14} style={{ animation: 'spin 1s linear infinite' }} />
                                        Enviando...
                                    </>
                                ) : (
                                    <>
                                        <Send size={14} />
                                        Enviar Plantilla
                                    </>
                                )}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* MODAL DE PREVISUALIZACIÓN DE IMÁGENES ESTILO WHATSAPP WEB */}
            {imagePreviewModal.isOpen && typeof document !== 'undefined' && createPortal(
                <div
                    role="dialog"
                    aria-modal="true"
                    aria-label="Previsualización de imagen para enviar"
                    onKeyDown={(e) => {
                        if (e.key === 'Escape') {
                            e.preventDefault();
                            handleCloseImagePreviewModal();
                        }
                    }}
                    style={{
                        position: 'fixed',
                        inset: 0,
                        zIndex: 999999,
                        backgroundColor: 'rgba(11, 20, 26, 0.94)',
                        backdropFilter: 'blur(8px)',
                        display: 'flex',
                        flexDirection: 'column',
                        justifyContent: 'space-between',
                        animation: 'fadeIn 0.18s ease-out'
                    }}
                >
                    {/* BARRA SUPERIOR DE ENCABEZADO */}
                    <div style={{
                        height: '64px',
                        backgroundColor: 'rgba(15, 23, 42, 0.85)',
                        borderBottom: '1px solid rgba(255, 255, 255, 0.12)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '0 24px',
                        color: '#FFFFFF'
                    }}>
                        {/* Botón Cerrar (X) estilo WhatsApp Web */}
                        <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                            <button
                                type="button"
                                onClick={handleCloseImagePreviewModal}
                                title="Descartar imagen (Esc)"
                                style={{
                                    width: '38px',
                                    height: '38px',
                                    borderRadius: '50%',
                                    backgroundColor: 'rgba(255, 255, 255, 0.1)',
                                    border: 'none',
                                    color: '#FFFFFF',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    cursor: 'pointer',
                                    transition: 'all 0.15s ease'
                                }}
                                onMouseEnter={(e) => e.currentTarget.style.backgroundColor = 'rgba(239, 68, 68, 0.3)'}
                                onMouseLeave={(e) => e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.1)'}
                            >
                                <X size={20} />
                            </button>

                            <div>
                                <div style={{ fontSize: '0.92rem', fontWeight: 700, color: '#FFFFFF', display: 'flex', alignItems: 'center', gap: '8px' }}>
                                    <span>Vista previa de imagen</span>
                                    <span style={{
                                        fontSize: '0.70rem',
                                        fontWeight: 600,
                                        padding: '2px 8px',
                                        borderRadius: '12px',
                                        backgroundColor: '#0284C7',
                                        color: '#FFFFFF'
                                    }}>
                                        WhatsApp
                                    </span>
                                </div>
                                <div style={{ fontSize: '0.75rem', color: '#94A3B8' }}>
                                    Enviar a: <strong style={{ color: '#E2E8F0' }}>{patientName || patientPhone}</strong>
                                </div>
                            </div>
                        </div>

                        {/* Detalles del archivo */}
                        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                            <div style={{
                                padding: '4px 12px',
                                borderRadius: '8px',
                                backgroundColor: 'rgba(255, 255, 255, 0.08)',
                                border: '1px solid rgba(255, 255, 255, 0.12)',
                                fontSize: '0.75rem',
                                color: '#CBD5E1',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '6px'
                            }}>
                                <span style={{ fontWeight: 600, maxWidth: '200px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                    {imagePreviewModal.name}
                                </span>
                                <span>•</span>
                                <span style={{ color: '#94A3B8' }}>{imagePreviewModal.size}</span>
                            </div>
                        </div>
                    </div>

                    {/* ÁREA CENTRAL: PREVISUALIZACIÓN DE LA IMAGEN EN ALTA DEFINICIÓN */}
                    <div 
                        style={{
                            flex: 1,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            padding: '20px',
                            overflow: 'hidden'
                        }}
                    >
                        {imagePreviewModal.previewUrl ? (
                            <div style={{
                                position: 'relative',
                                maxHeight: '65vh',
                                maxWidth: '85vw',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                boxShadow: '0 20px 50px rgba(0, 0, 0, 0.6)',
                                borderRadius: '12px',
                                overflow: 'hidden',
                                border: '1px solid rgba(255, 255, 255, 0.15)',
                                backgroundColor: 'rgba(0, 0, 0, 0.3)'
                            }}>
                                <img
                                    src={imagePreviewModal.previewUrl}
                                    alt="Previsualización antes de enviar"
                                    style={{
                                        maxHeight: '65vh',
                                        maxWidth: '85vw',
                                        objectFit: 'contain',
                                        display: 'block'
                                    }}
                                    onError={(e) => {
                                        console.error('Error al renderizar preview de imagen:', e);
                                    }}
                                />
                            </div>
                        ) : (
                            <div style={{
                                padding: '30px',
                                borderRadius: '12px',
                                backgroundColor: 'rgba(255, 255, 255, 0.05)',
                                color: '#FFFFFF',
                                textAlign: 'center'
                            }}>
                                <Loader2 size={32} className="animate-spin" style={{ margin: '0 auto 12px' }} />
                                <div>Cargando imagen...</div>
                            </div>
                        )}
                    </div>

                    {/* BARRA INFERIOR ESTILO WHATSAPP WEB: AÑADIR COMENTARIO + BOTÓN ENVIAR */}
                    <div style={{
                        padding: '16px 24px 24px',
                        backgroundColor: 'rgba(15, 23, 42, 0.90)',
                        borderTop: '1px solid rgba(255, 255, 255, 0.12)',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center'
                    }}>
                        <div style={{
                            width: '100%',
                            maxWidth: '720px',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '12px'
                        }}>
                            {/* Input de Comentario / Mensaje que acompaña a la imagen */}
                            <div style={{
                                flex: 1,
                                display: 'flex',
                                alignItems: 'center',
                                backgroundColor: '#1E293B',
                                border: '1.5px solid rgba(255, 255, 255, 0.15)',
                                borderRadius: '24px',
                                padding: '8px 16px',
                                boxShadow: '0 2px 8px rgba(0, 0, 0, 0.2)',
                                transition: 'border-color 0.15s ease'
                            }}>
                                <input
                                    ref={imageCaptionInputRef}
                                    type="text"
                                    disabled={uploadingMedia}
                                    placeholder="Añade un comentario... (Enter para enviar)"
                                    value={imagePreviewModal.caption}
                                    onChange={(e) => setImagePreviewModal(prev => ({ ...prev, caption: e.target.value }))}
                                    onKeyDown={(e) => {
                                        if (e.key === 'Enter' && !e.shiftKey) {
                                            e.preventDefault();
                                            handleSendImageFromModal();
                                        }
                                    }}
                                    autoFocus
                                    style={{
                                        width: '100%',
                                        background: 'transparent',
                                        border: 'none',
                                        outline: 'none',
                                        color: '#FFFFFF',
                                        fontSize: '0.90rem',
                                        fontFamily: 'inherit'
                                    }}
                                />
                            </div>

                            {/* Botón Enviar estilo WhatsApp (Circular azul institucional) */}
                            <button
                                type="button"
                                onClick={handleSendImageFromModal}
                                disabled={uploadingMedia}
                                title="Enviar imagen con comentario (Enter)"
                                style={{
                                    width: '46px',
                                    height: '46px',
                                    borderRadius: '50%',
                                    backgroundColor: '#0284C7',
                                    border: 'none',
                                    color: '#FFFFFF',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    cursor: uploadingMedia ? 'not-allowed' : 'pointer',
                                    opacity: uploadingMedia ? 0.6 : 1,
                                    boxShadow: '0 4px 14px rgba(2, 132, 199, 0.45)',
                                    transition: 'all 0.15s ease'
                                }}
                            >
                                {uploadingMedia ? (
                                    <Loader2 size={20} className="animate-spin" />
                                ) : (
                                    <Send size={18} style={{ marginLeft: '2px' }} />
                                )}
                            </button>
                        </div>
                    </div>
                </div>,
                document.body
            )}
        </>
    );
}


