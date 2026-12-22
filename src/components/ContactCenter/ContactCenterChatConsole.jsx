import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
    Search, Paperclip, Send, Lock, Tag, User,
    Calendar, CheckCircle2, ChevronDown, Check, Star,
    Phone, Mail, MapPin, Building, Bot, Shield, ExternalLink,
    Filter, Archive, UserCheck, MoreVertical, Eye, AlertTriangle,
    Unlock, ArrowRightLeft, Clock, MessageSquare, AlertCircle,
    Power, Sparkles, Stethoscope, DollarSign, CreditCard,
    Edit3, Save, X, History, Activity, FileCheck, RefreshCw,
    Zap, CalendarCheck, PlusCircle, ShieldCheck, BarChart3, Volume2, VolumeX,
    GripVertical, Download, ZoomIn, ZoomOut, RotateCw, Copy,
    FileText, FileSpreadsheet, File, Maximize2, Palette, LayoutTemplate,
    Mic, Square, Trash2, Loader2, Upload, Link, Unlink, Users,
    CheckCheck, Reply, Smile, ArrowLeft, Globe, Plus, Brush, CalendarX, HeartPulse
} from 'lucide-react';

/**
 * Detecta metadata y tipo de archivo para documentos y medios (PDF, Word, Excel, Imágenes, Stickers)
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

/**
 * Descarga archivos de audio de forma segura mediante Blob para preservar siempre
 * la extensión .ogg y evitar que URLs externas o cabeceras cruzadas fuercen .jpg
 */
async function downloadAudioMedia(url, fallbackName = 'audio_whatsapp.ogg') {
    try {
        let safeName = fallbackName || 'audio_whatsapp.ogg';
        if (/\.(jpe?g|png|bin)$/i.test(safeName)) {
            safeName = safeName.replace(/\.(jpe?g|png|bin)$/i, '.ogg');
        }
        if (!/\.(ogg|opus|mp3|m4a|wav|aac|weba|webm)$/i.test(safeName)) {
            safeName += '.ogg';
        }

        const resp = await fetch(url);
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const blob = await resp.blob();
        const audioBlob = new Blob([blob], { type: 'audio/ogg; codecs=opus' });
        const blobUrl = URL.createObjectURL(audioBlob);
        const link = document.createElement('a');
        link.href = blobUrl;
        link.download = safeName;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        setTimeout(() => URL.revokeObjectURL(blobUrl), 10000);
    } catch (err) {
        console.warn('[audio-download] Error descargando audio como blob, fallback directo:', err);
        window.open(url, '_blank');
    }
}

/**
 * Reproductor de audio robusto para WhatsApp.
 * Si el archivo fue persistido con extensión .jpg o cabeceras MIME no-audio,
 * o si el navegador bloquea la decodificación directa, lo transforma a
 * un ObjectURL con tipo explícito audio/ogg; codecs=opus para reproducción garantizada.
 */
function WhatsAppAudioPlayer({ mediaUrl }) {
    const audioRef = useRef(null);
    const [audioSrc, setAudioSrc] = useState(mediaUrl);
    const [errorMsg, setErrorMsg] = useState(false);

    useEffect(() => {
        let isMounted = true;
        let blobUrl = null;

        const isJpgAudio = mediaUrl && /\.(jpe?g|png)$/i.test(mediaUrl);

        if (isJpgAudio) {
            fetch(mediaUrl)
                .then(r => r.blob())
                .then(blob => {
                    if (!isMounted) return;
                    const audioBlob = new Blob([blob], { type: 'audio/ogg; codecs=opus' });
                    blobUrl = URL.createObjectURL(audioBlob);
                    setAudioSrc(blobUrl);
                })
                .catch(() => {
                    if (isMounted) setAudioSrc(mediaUrl);
                });
        } else {
            setAudioSrc(mediaUrl);
        }

        return () => {
            isMounted = false;
            if (blobUrl) URL.revokeObjectURL(blobUrl);
        };
    }, [mediaUrl]);

    const handleAudioError = () => {
        if (!audioSrc || audioSrc.startsWith('blob:')) {
            setErrorMsg(true);
            return;
        }
        fetch(mediaUrl)
            .then(r => r.blob())
            .then(blob => {
                const audioBlob = new Blob([blob], { type: 'audio/ogg; codecs=opus' });
                const blobUrl = URL.createObjectURL(audioBlob);
                setAudioSrc(blobUrl);
                setErrorMsg(false);
            })
            .catch(() => setErrorMsg(true));
    };

    return (
        <div style={{ marginBottom: '10px' }}>
            <audio
                ref={audioRef}
                controls
                preload="metadata"
                src={audioSrc}
                onError={handleAudioError}
                style={{
                    width: '100%',
                    height: '38px',
                    borderRadius: '20px',
                    outline: 'none'
                }}
            />
            {errorMsg && (
                <div style={{ fontSize: '0.70rem', color: '#DC2626', marginTop: '4px' }}>
                    Tu navegador no pudo reproducir este audio directamente. Por favor descárgalo con el botón superior.
                </div>
            )}
        </div>
    );
}

/**
 * Formatea la etiqueta de fecha para los separadores diarios de la conversación (estilo WhatsApp).
 */
function formatChatDateDivider(dateVal) {
    if (!dateVal) return null;
    const d = new Date(dateVal);
    if (isNaN(d.getTime())) return null;
    const today = new Date();
    const yesterday = new Date();
    yesterday.setDate(today.getDate() - 1);

    const isToday = d.toDateString() === today.toDateString();
    if (isToday) return 'Hoy';

    const isYesterday = d.toDateString() === yesterday.toDateString();
    if (isYesterday) {
        return `Ayer - ${d.toLocaleDateString('es-AR', { day: 'numeric', month: 'long' })}`;
    }

    return d.toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}
import {
    CONTACT_CENTER_AGENTS, getAgentById, isChatLockedForUser,
    MASTER_ADMINS, toggleBotActive, fetchDoctorParameters,
    saveCrmPatientCard, unlinkThirdPartyPatient, lookupPatientFromSalus, resetBotWorkflow,
    deleteChatHistoryAndContext,
    analyzeMedicalOrderImage, generateChatAiSummary, getAssociatedPatientsByPhone,
    FINAL_ATTENTION_MESSAGE, isClosedOrArchived,
    isUserAuthorizedForContactCenter, subscribeToChatPresence,
    transcribeAudioMessage, uploadContactCenterMedia,
    fetchOlderMessagesForPhone,
    fetchArchivedChats,
    getPatientNameForTemplate,
    getAgentFirstName,
    CONTACT_CENTER_FALLBACK_TEMPLATES,
    sendContactCenterTemplate,
    searchContactCenterConversations
} from '../../services/contactCenterService';
import { fetchMetaTemplates } from '../../services/metaTemplateService';
import { normalizeArgentinePhone } from '../../services/builderbotApi';
import { fetchPacienteDetalle, normalizeTimeTo24h } from '../../services/pacienteUnificadoService';
import {
    getContactCenterQuickReplies,
    findQuickReplyByShortcut,
    filterQuickReplies,
    syncQuickRepliesFromDb,
    interpolateQuickReplyVariables,
    saveQuickReply,
    deleteOrResetQuickReply
} from '../../data/contactCenterQuickReplies';
import { getStoredTheme } from '../../services/contactCenterThemeService';
import ContactCenterThemeModal from './ContactCenterThemeModal';
import AgentShiftSummaryModal from './AgentShiftSummaryModal';
import SweepInactiveChatsModal from './SweepInactiveChatsModal';
import { fetchTurnosSalusHoy } from '../../services/agentShiftService';

// =========================================================================
// 🧪 [MODO PRUEBA TEMPORAL] INDICADOR DE AUTO-REINICIO CADA 3 MINUTOS
// Para quitar o desactivar: cambiar a false
// =========================================================================
const TEST_BOT_RESET_INDICATOR_ENABLED = false;

/**
 * Detecta si la conversación proviene de haber enviado la plantilla o aviso de Turnos Online
 */
function isTurnosOnlineChat(chat) {
    if (!chat) return false;
    const rawTags = Array.isArray(chat.tags) ? chat.tags : [];
    for (const t of rawTags) {
        if (!t || typeof t !== 'string') continue;
        const norm = t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
        if (norm === 'turnos online' || norm === 'turnos_online') return true;
    }
    const motivo = String(chat.customFields?.motivoConsulta || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    if (motivo.includes('turnos online') || motivo.includes('turnos duplicados')) return true;
    const lastMsg = String(chat.lastMessage || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    if (lastMsg.includes('turnos_duplicados') || lastMsg.includes('mas de un turno agendado') || lastMsg.includes('tenes mas de un turno') || lastMsg.includes('varios turnos online')) return true;
    if (Array.isArray(chat.messages)) {
        for (const m of chat.messages) {
            const raw = m.rawPayload || m.raw_payload || {};
            if (raw.origen === 'turnos_online_mismo_dia' || raw.tipo === 'aviso_turnos_online_duplicados' || raw.templateName === 'turnos_duplicados') {
                return true;
            }
            const mText = String(m.text || m.content || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
            if (mText.includes('plantilla meta: turnos_duplicados') || mText.includes('mas de un turno agendado') || mText.includes('tenes mas de un turno')) {
                return true;
            }
        }
    }
    return false;
}

/**
 * Renderiza las etiquetas generadas por el bot y origen de gestión:
 * - 'Turnos Online' (conversación iniciada/asignada desde auditoría de Turnos Online)
 * - 'Autorización' (cuando el paciente no está pidiendo turno, solamente está pidiendo autorización)
 * - 'Cancelación' (cuando el paciente expresa de forma explícita que quiere cancelar un turno)
 * - 'Reprogramación' (cuando el paciente expresa de forma explícita que quiere cambiar, modificar o reprogramar un turno)
 * Diseñadas con bordes suaves, iconos específicos y tamaño pequeño para verse al lado de "Sin asignar".
 */
function renderBotTags(chat, theme) {
    if (!chat) return null;
    const rawTags = Array.isArray(chat.tags) ? chat.tags : [];

    const botTags = [];
    const seen = new Set();

    if (isTurnosOnlineChat(chat)) {
        seen.add('turnos online');
        botTags.push('turnos online');
    }

    for (const t of rawTags) {
        if (!t || typeof t !== 'string') continue;
        const norm = t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
        const canonical = norm === 'turnos_online' ? 'turnos online' : norm;
        if ((canonical === 'turnos online' || canonical === 'autorizacion' || canonical === 'cancelacion' || canonical === 'reprogramacion' || canonical === 'triage completo' || canonical === 'triage_completo') && !seen.has(canonical)) {
            seen.add(canonical);
            botTags.push(canonical);
        }
    }

    if (botTags.length === 0) return null;

    return botTags.map((tagKey) => {
        if (tagKey === 'turnos online') {
            return (
                <span
                    key="bot-tag-turnos-online"
                    title="Conversación asignada proveniente de envío de plantilla de Turnos Online"
                    style={{
                        fontSize: '0.64rem',
                        fontWeight: 800,
                        padding: '1px 7px',
                        borderRadius: '6px',
                        background: theme?.isDark
                            ? 'linear-gradient(135deg, #9A3412 0%, #C2410C 100%)'
                            : 'linear-gradient(135deg, #EA580C 0%, #D97706 100%)',
                        color: '#FFFFFF',
                        border: `1px solid ${theme?.isDark ? '#F97316' : '#C2410C'}`,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '3.5px',
                        lineHeight: 1.2,
                        boxShadow: '0 1px 3px rgba(234, 88, 12, 0.28)'
                    }}
                >
                    <CalendarCheck size={10} strokeWidth={2.5} />
                    Turnos Online
                </span>
            );
        }
        if (tagKey === 'cancelacion') {
            return (
                <span
                    key="bot-tag-cancelacion"
                    title="Solicitud explícita de Cancelación de Turno"
                    style={{
                        fontSize: '0.64rem',
                        fontWeight: 800,
                        padding: '1px 6px',
                        borderRadius: '6px',
                        background: theme?.isDark ? '#450A0A' : '#FEE2E2',
                        color: theme?.isDark ? '#FCA5A5' : '#B91C1C',
                        border: `1px solid ${theme?.isDark ? '#7F1D1D' : '#FCA5A5'}`,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '3px',
                        lineHeight: 1.2,
                        boxShadow: '0 1px 2px rgba(0,0,0,0.03)'
                    }}
                >
                    <X size={10} strokeWidth={2.5} />
                    Cancelación
                </span>
            );
        }
        if (tagKey === 'reprogramacion') {
            return (
                <span
                    key="bot-tag-reprogramacion"
                    title="Solicitud explícita de Reprogramación / Modificación de Turno"
                    style={{
                        fontSize: '0.64rem',
                        fontWeight: 800,
                        padding: '1px 6px',
                        borderRadius: '6px',
                        background: theme?.isDark ? '#082F49' : '#E0F2FE',
                        color: theme?.isDark ? '#7DD3FC' : '#0369A1',
                        border: `1px solid ${theme?.isDark ? '#0369A1' : '#BAE6FD'}`,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '3px',
                        lineHeight: 1.2,
                        boxShadow: '0 1px 2px rgba(0,0,0,0.03)'
                    }}
                >
                    <RefreshCw size={10} strokeWidth={2} />
                    Reprogramación
                </span>
            );
        }
        if (tagKey === 'autorizacion') {
            return (
                <span
                    key="bot-tag-autorizacion"
                    title="Solicitud exclusiva de Autorización de Orden Médica / Estudio"
                    style={{
                        fontSize: '0.64rem',
                        fontWeight: 800,
                        padding: '1px 6px',
                        borderRadius: '6px',
                        background: theme?.isDark ? '#2E1065' : '#F5F3FF',
                        color: theme?.isDark ? '#DDD6FE' : '#6D28D9',
                        border: `1px solid ${theme?.isDark ? '#6D28D9' : '#DDD6FE'}`,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '3px',
                        lineHeight: 1.2,
                        boxShadow: '0 1px 2px rgba(0,0,0,0.03)'
                    }}
                >
                    <FileCheck size={10} strokeWidth={2} />
                    Autorización
                </span>
            );
        }
        if (tagKey === 'triage completo' || tagKey === 'triage_completo') {
            return (
                <span
                    key="bot-tag-triage-completo"
                    title="Triage completo por bot: DNI, Obra Social y Profesional confirmados"
                    style={{
                        fontSize: '0.64rem',
                        fontWeight: 800,
                        padding: '1px 6px',
                        borderRadius: '6px',
                        background: theme?.isDark ? '#064E3B' : '#ECFDF5',
                        color: theme?.isDark ? '#6EE7B7' : '#047857',
                        border: `1px solid ${theme?.isDark ? '#047857' : '#A7F3D0'}`,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '3px',
                        lineHeight: 1.2,
                        boxShadow: '0 1px 2px rgba(0,0,0,0.03)'
                    }}
                >
                    <CheckCircle2 size={10} strokeWidth={2.5} />
                    Triage Completo
                </span>
            );
        }
        return null;
    });
}

/**
 * Formatea un fragmento de texto sin URLs aplicando sintaxis WhatsApp: *bold*, _italic_, ~strikethrough~
 */
function formatWhatsAppInlineTokens(segment, keyPrefix = 'tok') {
    if (!segment) return null;
    const parts = segment.split(/(\*[^*]+\*|_[^_]+_|~[^~]+~)/g);
    return parts.map((part, i) => {
        const k = `${keyPrefix}_${i}`;
        if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
            return <strong key={k}>{part.slice(1, -1)}</strong>;
        }
        if (part.startsWith('_') && part.endsWith('_') && part.length > 2) {
            return <em key={k}>{part.slice(1, -1)}</em>;
        }
        if (part.startsWith('~') && part.endsWith('~') && part.length > 2) {
            return <s key={k}>{part.slice(1, -1)}</s>;
        }
        return part;
    });
}

/**
 * Detecta enlaces (https://, http://, www.) dentro de una línea y los convierte en <a> clicables,
 * preservando el formato WhatsApp en el resto del texto.
 */
function formatLineWithLinksAndWhatsApp(line, keyPrefix = 'ln') {
    if (!line) return line;
    const urlRegex = /((?:https?:\/\/|www\.)[^\s<>"]+)/gi;
    const tokens = line.split(urlRegex);
    return tokens.map((token, idx) => {
        if (!token) return null;
        if (/^(?:https?:\/\/|www\.)/i.test(token)) {
            // Separar puntuación final accidental (ej: punto o cierre de paréntesis al final de oración)
            const trailingMatch = token.match(/([.,;:!?)]+)$/);
            const cleanUrl = trailingMatch ? token.slice(0, -trailingMatch[1].length) : token;
            const trailingPunct = trailingMatch ? trailingMatch[1] : '';
            const href = /^https?:\/\//i.test(cleanUrl) ? cleanUrl : `https://${cleanUrl}`;
            return (
                <React.Fragment key={`${keyPrefix}_url_${idx}`}>
                    <a
                        href={href}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        title={`Abrir enlace en nueva pestaña: ${href}`}
                        style={{
                            color: '#1D4ED8',
                            textDecoration: 'underline',
                            fontWeight: 600,
                            cursor: 'pointer',
                            wordBreak: 'break-all'
                        }}
                    >
                        {cleanUrl}
                    </a>
                    {trailingPunct}
                </React.Fragment>
            );
        }
        return (
            <React.Fragment key={`${keyPrefix}_txt_${idx}`}>
                {formatWhatsAppInlineTokens(token, `${keyPrefix}_${idx}`)}
            </React.Fragment>
        );
    });
}

/**
 * Formatea texto con enlaces clicables y sintaxis WhatsApp: *bold*, _italic_, ~strikethrough~
 * Devuelve array de elementos React con los estilos aplicados.
 */
function formatWhatsAppText(text) {
    if (!text || typeof text !== 'string') return text;
    // Manejo de citas textuales de WhatsApp (líneas que empiezan con '> ')
    const lines = text.split('\n');
    return lines.map((line, lineIdx) => {
        if (line.startsWith('> ')) {
            const quoteContent = line.slice(2);
            return (
                <div key={`quote_${lineIdx}`} style={{
                    borderLeft: '3px solid #94A3B8',
                    paddingLeft: '8px',
                    margin: '3px 0',
                    color: '#64748B',
                    fontStyle: 'italic',
                    fontSize: '0.82rem',
                    maxWidth: '100%',
                    minWidth: 0,
                    wordBreak: 'break-word',
                    overflowWrap: 'anywhere'
                }}>
                    {formatLineWithLinksAndWhatsApp(quoteContent, `q_${lineIdx}`)}
                </div>
            );
        }
        return (
            <React.Fragment key={`line_${lineIdx}`}>
                {formatLineWithLinksAndWhatsApp(line, `l_${lineIdx}`)}
                {lineIdx < lines.length - 1 && '\n'}
            </React.Fragment>
        );
    });
}

/**
 * Extrae DNI de un texto si existe (formato explícito o número de 7 u 8 dígitos típico de Argentina)
 */
function extractDniFromText(text) {
    if (!text || typeof text !== 'string') return null;
    const explicit = text.match(/(?:dni|documento|doc\.?|d\.n\.i\.?)[\s:]*([0-9]{1,2}\.?[0-9]{3}\.?[0-9]{3}|[0-9]{7,8})\b/i);
    if (explicit) return explicit[1].replace(/\./g, '');
    const standalone = text.match(/(?:^|[^\d])([1-5][0-9]{7})(?:[^\d]|$)/);
    if (standalone) return standalone[1];
    return null;
}

/**
 * Ilustración SVG para estado de chat cerrado con estilo Sanatorio Argentino
 */
function ChatFinalizadoIllustration({ isDark }) {
    return (
        <svg width="130" height="130" viewBox="0 0 140 140" fill="none" xmlns="http://www.w3.org/2000/svg">
            <circle cx="70" cy="70" r="64" fill={isDark ? '#064E3B' : '#ECFDF5'} stroke={isDark ? '#059669' : '#A7F3D0'} strokeWidth="3" strokeDasharray="6 6" />
            <circle cx="70" cy="70" r="50" fill={isDark ? '#065F46' : '#D1FAE5'} />
            {/* Burbuja de chat estilizada */}
            <rect x="42" y="44" width="56" height="42" rx="12" fill={isDark ? '#047857' : '#FFFFFF'} stroke={isDark ? '#34D399' : '#10B981'} strokeWidth="2.5" />
            {/* Cola de la burbuja */}
            <path d="M52 86 L48 94 L60 86 Z" fill={isDark ? '#047857' : '#FFFFFF'} stroke={isDark ? '#34D399' : '#10B981'} strokeWidth="2.5" strokeLinejoin="round" />
            {/* Tilde Check verde grande */}
            <path d="M56 64 L65 73 L84 54" stroke={isDark ? '#A7F3D0' : '#059669'} strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" />
            {/* Estrellitas o brillos */}
            <circle cx="98" cy="40" r="3" fill="#10B981" />
            <circle cx="38" cy="50" r="2.5" fill="#34D399" />
            <circle cx="95" cy="85" r="2" fill="#059669" />
        </svg>
    );
}

/**
 * Pantalla de carga clínica para la columna lateral (Ficha CRM / Historial).
 * Evita confusiones entre operadores ocultando de inmediato los datos del paciente anterior
 * mientras se sincroniza la identidad clínica, padrón SALUS y turnos activos del nuevo paciente.
 */
function SidebarLoadingSkeleton({ ccTheme, rightCardBg, rightCardBorder, themeCardText, themeCardSubtext }) {
    const isDark = ccTheme?.isDark;
    const pulseBg = isDark ? '#334155' : '#E2E8F0';
    const subPulseBg = isDark ? '#1E293B' : '#F1F5F9';

    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            {/* Banner institucional de carga clínica */}
            <div style={{
                padding: '12px 14px',
                borderRadius: '10px',
                background: isDark ? '#082F49' : '#F0F9FF',
                border: `1.5px solid ${isDark ? '#0284C7' : '#BAE6FD'}`,
                display: 'flex',
                alignItems: 'center',
                gap: '12px',
                boxShadow: '0 2px 8px rgba(2, 132, 199, 0.08)'
            }}>
                <Loader2 size={22} className="animate-spin" color={ccTheme?.accentColor || '#0284C7'} />
                <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                    <div style={{ fontSize: '0.80rem', fontWeight: 800, color: isDark ? '#E0F2FE' : '#0369A1' }}>
                        Cargando ficha del paciente...
                    </div>
                    <div style={{ fontSize: '0.68rem', color: isDark ? '#93C5FD' : '#0284C7', fontWeight: 600 }}>
                        Sincronizando datos clínicos, padrón SALUS y turnos
                    </div>
                </div>
            </div>

            {/* Skeleton Card 1: Resumen IA */}
            <div style={{
                background: rightCardBg,
                border: `1.5px solid ${rightCardBorder}`,
                borderRadius: '12px',
                padding: '14px',
                display: 'flex',
                flexDirection: 'column',
                gap: '10px',
                boxShadow: '0 2px 6px rgba(0,0,0,0.02)'
            }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div className="animate-pulse" style={{ height: '14px', width: '150px', background: pulseBg, borderRadius: '4px' }} />
                    <div className="animate-pulse" style={{ height: '22px', width: '80px', background: pulseBg, borderRadius: '6px' }} />
                </div>
                <div className="animate-pulse" style={{ height: '48px', width: '100%', background: subPulseBg, borderRadius: '8px', border: `1px solid ${rightCardBorder}` }} />
                <div className="animate-pulse" style={{ height: '56px', width: '100%', background: subPulseBg, borderRadius: '8px', border: `1px solid ${rightCardBorder}` }} />
            </div>

            {/* Skeleton Card 2: Prestador detectado */}
            <div style={{
                background: isDark ? '#064E3B15' : '#F0FDF4',
                border: `1.5px solid ${isDark ? '#065F46' : '#BBF7D0'}`,
                borderRadius: '10px',
                padding: '12px',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px'
            }}>
                <div className="animate-pulse" style={{ height: '12px', width: '130px', background: isDark ? '#065F46' : '#86EFAC', borderRadius: '4px' }} />
                <div className="animate-pulse" style={{ height: '18px', width: '75%', background: isDark ? '#065F46' : '#86EFAC', borderRadius: '4px' }} />
            </div>

            {/* Skeleton Card 3: Datos del Paciente (DNI, NHC, Nombre, Obra Social) */}
            <div style={{
                background: rightCardBg,
                border: `1.5px solid ${rightCardBorder}`,
                borderRadius: '12px',
                padding: '14px',
                display: 'flex',
                flexDirection: 'column',
                gap: '10px',
                boxShadow: '0 2px 6px rgba(0,0,0,0.02)'
            }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div className="animate-pulse" style={{ height: '12px', width: '130px', background: pulseBg, borderRadius: '4px' }} />
                    <div className="animate-pulse" style={{ height: '20px', width: '70px', background: pulseBg, borderRadius: '6px' }} />
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                    <div className="animate-pulse" style={{ height: '44px', background: subPulseBg, borderRadius: '8px' }} />
                    <div className="animate-pulse" style={{ height: '44px', background: subPulseBg, borderRadius: '8px' }} />
                </div>
                <div className="animate-pulse" style={{ height: '44px', background: subPulseBg, borderRadius: '8px' }} />
                <div className="animate-pulse" style={{ height: '44px', background: subPulseBg, borderRadius: '8px' }} />
                <div className="animate-pulse" style={{ height: '44px', background: subPulseBg, borderRadius: '8px' }} />
            </div>
        </div>
    );
}

export default function ContactCenterChatConsole({
    chats = [],
    activeChatId,
    activeAgent = CONTACT_CENTER_AGENTS[0],
    currentUser,
    onSelectChat,
    onSendMessage,
    onSendTemplate,
    onAssignChat,
    onUnassignChat,
    onTransferChat,
    onCloseChat,
    onBulkCloseChats,
    onBulkTransferChats,
    onBulkAssignChats,
    activeSubTab = 'conversaciones',
    pendingCancelacionesCount = 0,
    pendingPortalCount = 0,
    onNavigateTab,
    onSwitchAgent,
    soundEnabled = true,
    onToggleSound,
    onReloadChats,
    loadingLive = false,
    isLMarinero = false,
    onToggleReaction
}) {
    // Selección múltiple y cierre masivo silencioso
    const [selectedChatIds, setSelectedChatIds] = useState(new Set());
    const [bulkCloseModalOpen, setBulkCloseModalOpen] = useState(false);
    const [bulkResolutionReason, setBulkResolutionReason] = useState('Cierre masivo de cola');
    const [isBulkClosing, setIsBulkClosing] = useState(false);

    // Responder citando a un mensaje específico (Quoting estilo WhatsApp)
    const [replyingToMessage, setReplyingToMessage] = useState(null);
    // Mensaje actualmente bajo hover para la barra contextual de emojis y respuesta
    const [hoveredMsgId, setHoveredMsgId] = useState(null);

    // Tracking de chats leídos: Map<chatId, incomingMsgCount al momento de leer>
    const readChatMsgCountRef = useRef(new Map());

    // Paginación de chats finalizados (lazy-load)
    const [archivedChats, setArchivedChats] = useState([]);
    const [archivedOffset, setArchivedOffset] = useState(0);
    const [archivedHasMore, setArchivedHasMore] = useState(true);
    const [loadingArchived, setLoadingArchived] = useState(false);
    const archivedLoadedRef = useRef(false);

    // Pase de Guardia Masivo / Traspaso de Fin de Turno
    const [handoverModalOpen, setHandoverModalOpen] = useState(false);
    // Modal de Final de Turno e Insights Diarios
    const [shiftSummaryModalOpen, setShiftSummaryModalOpen] = useState(false);
    // Contexto de auditoría para retorno inmediato a "Pacientes por Intención" o "Resumen de Turno"
    const [shiftAuditReturnContext, setShiftAuditReturnContext] = useState(null);
    // Modal de Barrido Rápido de Conversaciones Inactivas (+24h)
    const [sweepModalOpen, setSweepModalOpen] = useState(false);

    const isStrictLMarinero = useMemo(() => {
        const u = String(currentUser?.usuario || activeAgent?.username || activeAgent?.id || '').toLowerCase().trim().split('@')[0];
        return u === 'lmarinero' || u === 'lucas';
    }, [currentUser?.usuario, activeAgent?.username, activeAgent?.id]);
    const [handoverTargetAgent, setHandoverTargetAgent] = useState(() => {
        const other = CONTACT_CENTER_AGENTS.find(a => a.id !== activeAgent.id);
        return other ? other.id : 'unassign';
    });
    const [handoverNote, setHandoverNote] = useState('');
    const [isExecutingHandover, setIsExecutingHandover] = useState(false);

    // === PLANTILLAS OFICIALES META / VENTANA 24 HS ===
    const [metaTemplates, setMetaTemplates] = useState(CONTACT_CENTER_FALLBACK_TEMPLATES);
    const [loadingTemplates, setLoadingTemplates] = useState(false);
    const [selectedTemplate, setSelectedTemplate] = useState(CONTACT_CENTER_FALLBACK_TEMPLATES[0]);
    const [templateVars, setTemplateVars] = useState([]); // Variables dinámicas {{1}}..{{N}} según la plantilla Meta elegida
    const [sendingTemplate, setSendingTemplate] = useState(false);
    const [templateModalOpen, setTemplateModalOpen] = useState(false);


    // Personalización de Temas y Ergonomía Visual (Presets, Fondos, Nano Banana, Sidebars)
    const [ccTheme, setCcTheme] = useState(getStoredTheme);
    const [themeModalOpen, setThemeModalOpen] = useState(false);

    // === AUDITORÍA SALUS EN TIEMPO REAL ===
    const [salusTurnosList, setSalusTurnosList] = useState([]);

    useEffect(() => {
        let isMounted = true;
        const loadSalus = async () => {
            try {
                const data = await fetchTurnosSalusHoy();
                if (!isMounted) return;
                let list = [];
                (data?.agentes || []).forEach(a => {
                    if (Array.isArray(a.turnosDetalle)) list.push(...a.turnosDetalle);
                });
                setSalusTurnosList(list);
            } catch (err) {
                console.warn('[ContactCenterChatConsole] Error cargando turnos SALUS para auditoría:', err);
            }
        };
        loadSalus();
        const interval = setInterval(loadSalus, 120000);
        return () => {
            isMounted = false;
            clearInterval(interval);
        };
    }, []);

    const salusAuditIndex = useMemo(() => {
        const dniMap = new Map();
        const phoneMap = new Map();
        (salusTurnosList || []).forEach(t => {
            const cleanD = String(t.dni || '').replace(/\D/g, '');
            if (cleanD && cleanD.length >= 6) dniMap.set(cleanD, t);
            const p1 = String(t.telefono1 || '').replace(/\D/g, '').slice(-8);
            if (p1 && p1.length >= 7) phoneMap.set(p1, t);
            const p2 = String(t.telefono2 || '').replace(/\D/g, '').slice(-8);
            if (p2 && p2.length >= 7) phoneMap.set(p2, t);
        });
        return { dniMap, phoneMap };
    }, [salusTurnosList]);

    const getChatSalusAudit = (chat) => {
        if (!chat) return null;
        const chatDni = String(chat.customFields?.dni || chat.dni || '').replace(/\D/g, '');
        const chatPhone8 = String(chat.phone || '').replace(/\D/g, '').slice(-8);

        const inSalus = (chatDni && salusAuditIndex.dniMap.get(chatDni)) ||
            (chatPhone8 && salusAuditIndex.phoneMap.get(chatPhone8)) || null;

        const textToAudit = `${chat.customFields?.motivoConsulta || ''} ${chat.motivoConsulta || ''} ${chat.aiSummary?.tipo_tramite || ''} ${chat.lastMessage || ''} ${(chat.tags || []).join(' ')}`.toLowerCase();
        const isTurnoRequest = textToAudit.includes('turno') || textToAudit.includes('cita') || textToAudit.includes('agendar') || textToAudit.includes('solicitud de turno');

        if (!isTurnoRequest && !inSalus) return null;

        if (inSalus) {
            return {
                status: 'EN_SALUS',
                label: `SALUS: ${inSalus.especialidad?.split(' ')[0] || 'OK'}`,
                turno: inSalus,
                color: '#10B981',
                bg: '#ECFDF5',
                border: '#A7F3D0'
            };
        }

        const isClosed = isClosedOrArchived(chat.status) || chat.status === 'finalizado';
        if (isClosed) {
            return {
                status: 'NO_REGISTRADO',
                label: 'Sin turno en SALUS',
                color: '#DC2626',
                bg: '#FEF2F2',
                border: '#FCA5A5',
                isAlert: true
            };
        }

        return {
            status: 'PENDIENTE',
            label: 'Pendiente SALUS',
            color: '#D97706',
            bg: '#FFFBEB',
            border: '#FDE68A',
            isPending: true
        };
    };

    // Colores adaptativos de tarjetas para sidebars (soporte para modo pastel y oscuro con contraste garantizado)
    const themeCardBg = ccTheme.cardBg || (ccTheme.isDark ? '#1E293B' : '#FFFFFF');
    const themeCardBorder = ccTheme.cardBorder || (ccTheme.isDark ? '#334155' : '#E2E8F0');
    const themeCardText = ccTheme.cardText || (ccTheme.isDark ? '#F8FAFC' : '#0F172A');
    const themeCardSubtext = ccTheme.cardSubtext || (ccTheme.isDark ? '#94A3B8' : '#64748B');
    const themeCardHoverBg = ccTheme.cardHoverBg || (ccTheme.isDark ? '#334155' : '#F8FAFC');
    const themeCardSelectedBg = ccTheme.cardSelectedBg || (ccTheme.isDark ? '#1E3A5F' : '#EFF6FF');
    const rightCardBg = ccTheme.rightSidebarCardBg || themeCardBg;
    const rightCardBorder = ccTheme.rightSidebarCardBorder || themeCardBorder;

    // Panel de Información Resizable (con límites min 260px, max 550px)
    const consoleContainerRef = useRef(null);
    const [rightPanelWidth, setRightPanelWidth] = useState(() => {
        const saved = localStorage.getItem('cc_right_panel_width');
        const parsed = saved ? parseInt(saved, 10) : 340;
        return isNaN(parsed) ? 340 : Math.min(Math.max(parsed, 260), 550);
    });
    const [isDraggingRight, setIsDraggingRight] = useState(false);

    const handleMouseDownRight = (e) => {
        e.preventDefault();
        setIsDraggingRight(true);
    };

    useEffect(() => {
        if (!isDraggingRight) return;

        const handleMouseMove = (e) => {
            if (consoleContainerRef.current) {
                const rect = consoleContainerRef.current.getBoundingClientRect();
                const calculatedWidth = rect.right - e.clientX;
                const boundedWidth = Math.min(Math.max(calculatedWidth, 260), 550);
                setRightPanelWidth(boundedWidth);
            }
        };

        const handleMouseUp = () => {
            setIsDraggingRight(false);
            setRightPanelWidth(current => {
                localStorage.setItem('cc_right_panel_width', current.toString());
                return current;
            });
        };

        document.addEventListener('mousemove', handleMouseMove);
        document.addEventListener('mouseup', handleMouseUp);
        return () => {
            document.removeEventListener('mousemove', handleMouseMove);
            document.removeEventListener('mouseup', handleMouseUp);
        };
    }, [isDraggingRight]);

    // Colapso responsive del panel derecho de CRM (Falla 29)
    const [rightPanelCollapsed, setRightPanelCollapsed] = useState(() => {
        return localStorage.getItem('cc_right_panel_collapsed') === 'true';
    });
    const toggleRightPanel = () => {
        setRightPanelCollapsed(prev => {
            const next = !prev;
            localStorage.setItem('cc_right_panel_collapsed', String(next));
            return next;
        });
    };

    // Filtros combinados dinámicos de triage (Falla 27)
    const [triageFilter, setTriageFilter] = useState('all'); // 'all', 'demora_20', 'guardia', 'con_orden', 'sin_responder'

    // Transferencia con modal de confirmación y pase clínico (Falla 23)
    const [confirmTransferAgent, setConfirmTransferAgent] = useState(null);
    const [transferNote, setTransferNote] = useState('');
    const [isTransferring, setIsTransferring] = useState(false);

    // Carga de historial y mensajes de la conversación
    const [loadingOlder, setLoadingOlder] = useState(false);
    const [noMoreOlder, setNoMoreOlder] = useState(false);
    const [loadingChatMessages, setLoadingChatMessages] = useState(false);
    // Mapa persistente de mensajes históricos por teléfono normalizado (garantiza que polling o búsqueda nunca trunquen la conversación)
    const [loadedMessagesByPhone, setLoadedMessagesByPhone] = useState({});
    const fullHistoryLoadedPhonesRef = useRef(new Set());
    const noMoreOlderByPhoneRef = useRef(new Map());
    // Fuerza re-render cuando se cargan mensajes del historial (usado por la auto-carga y "cargar anteriores")
    const [, setForceUpdate] = useState(0);

    const [filterTab, setFilterTab] = useState(() => {
        if (activeSubTab === 'portal_paciente') return 'portal_paciente';
        try {
            return localStorage.getItem('sa_cc_filter_tab') || 'sin_asignar';
        } catch (_) {
            return 'sin_asignar';
        }
    });

    useEffect(() => {
        if (!isStrictLMarinero && filterTab === 'portal_paciente') {
            setFilterTab('sin_asignar');
            return;
        }
        if (isStrictLMarinero && activeSubTab === 'portal_paciente' && filterTab !== 'portal_paciente') {
            setFilterTab('portal_paciente');
            setTriageFilter('all');
            const firstPortal = chats.find(c => c.isPortalChat && !isClosedOrArchived(c)) || chats.find(c => c.isPortalChat);
            if (firstPortal && onSelectChat) onSelectChat(firstPortal.id);
        }
    }, [activeSubTab, isStrictLMarinero]);

    useEffect(() => {
        try {
            if (filterTab) localStorage.setItem('sa_cc_filter_tab', filterTab);
        } catch (_) { }
    }, [filterTab]);

    // Carga inicial de chats finalizados al cambiar a la pestaña de Finalizados
    // Nota: fetchLiveAndDemoChats ya trae los primeros ~200 archivados en `chats`, por lo que iniciamos el offset desde ahí
    useEffect(() => {
        const isFinalizadosTab = filterTab === 'finalizados' || filterTab === 'archivadas' || filterTab === 'cerrados';
        if (isFinalizadosTab && !archivedLoadedRef.current) {
            archivedLoadedRef.current = true;
            const alreadyLoadedClosedCount = (chats || []).filter(c => isClosedOrArchived(c)).length;
            const startOffset = alreadyLoadedClosedCount > 0 ? alreadyLoadedClosedCount : 0;
            setLoadingArchived(true);
            fetchArchivedChats(startOffset, 50)
                .then(result => {
                    if (result && result.chats && result.chats.length > 0) {
                        setArchivedChats(prev => {
                            const existingIds = new Set([
                                ...prev.map(c => c.id),
                                ...(chats || []).filter(c => isClosedOrArchived(c)).map(c => c.id)
                            ]);
                            const newChats = result.chats.filter(c => !existingIds.has(c.id));
                            return [...prev, ...newChats];
                        });
                        setArchivedOffset(startOffset + result.chats.length);
                        setArchivedHasMore(result.hasMore);
                    } else {
                        setArchivedOffset(startOffset);
                    }
                })
                .catch(err => {
                    console.error('[ContactCenterChatConsole] Error al cargar chats finalizados iniciales:', err);
                })
                .finally(() => {
                    setLoadingArchived(false);
                });
        }
    }, [filterTab, chats]);

    const [searchTerm, setSearchTerm] = useState('');
    const [searchScope, setSearchScope] = useState('all'); // 'all' (todas las carpetas) o 'tab' (en esta pestaña)
    const [remoteSearchChats, setRemoteSearchChats] = useState([]);
    const [searchingRemote, setSearchingRemote] = useState(false);
    const searchInputRef = useRef(null);

    // Búsqueda remota complementaria en Supabase (cuando se buscan pacientes históricos o fuera de los 200 en memoria)
    useEffect(() => {
        const query = searchTerm ? searchTerm.trim() : '';
        if (query.length < 3) {
            setRemoteSearchChats([]);
            setSearchingRemote(false);
            return;
        }

        let isMounted = true;
        setSearchingRemote(true);
        const timer = setTimeout(async () => {
            try {
                const results = await searchContactCenterConversations(query, 25);
                if (isMounted) {
                    setRemoteSearchChats(results || []);
                }
            } catch (err) {
                console.warn('[search] Error en búsqueda remota:', err);
            } finally {
                if (isMounted) setSearchingRemote(false);
            }
        }, 300);

        return () => {
            isMounted = false;
            clearTimeout(timer);
        };
    }, [searchTerm]);



    // Atajo de teclado global: '/' o 'Ctrl+K' para activar el buscador al instante
    useEffect(() => {
        const handleGlobalKeyDown = (e) => {
            const tag = e.target?.tagName?.toLowerCase();
            if (tag === 'input' || tag === 'textarea' || e.target?.isContentEditable) {
                if (e.key === 'Escape' && document.activeElement === searchInputRef.current) {
                    setSearchTerm('');
                    searchInputRef.current?.blur();
                }
                return;
            }

            if (e.key === '/' || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k')) {
                e.preventDefault();
                searchInputRef.current?.focus();
                searchInputRef.current?.select();
            }
        };

        window.addEventListener('keydown', handleGlobalKeyDown);
        return () => window.removeEventListener('keydown', handleGlobalKeyDown);
    }, []);
    const [messageInput, setMessageInput] = useState('');
    const [isPrivateNote, setIsPrivateNote] = useState(false);

    // Estado para adjuntos (Excel, Word, PDF, TXT, imágenes, audio, capturas de pantalla)
    const [selectedFile, setSelectedFile] = useState(null);
    const [uploadingMedia, setUploadingMedia] = useState(false);
    const [uploadError, setUploadError] = useState(null);
    const [isDraggingOver, setIsDraggingOver] = useState(false);
    const attachmentInputRef = useRef(null);

    // Modal de Previsualización de Imagen estilo WhatsApp Web (Ctrl+V, Adjuntos, Drag & Drop)
    const [imagePreviewModal, setImagePreviewModal] = useState({
        isOpen: false,
        file: null,
        previewUrl: null,
        name: '',
        size: '',
        caption: ''
    });
    const imageCaptionInputRef = useRef(null);

    // Estado para grabación de notas de voz (audio)
    const [isRecordingAudio, setIsRecordingAudio] = useState(false);
    const [recordingTime, setRecordingTime] = useState(0);
    const mediaRecorderRef = useRef(null);
    const recordingChunksRef = useRef([]);
    const recordingTimerRef = useRef(null);
    const [activeDetailTab, setActiveDetailTab] = useState('info'); // 'info', 'historial', 'prestadores'
    const [transferMenuOpen, setTransferMenuOpen] = useState(false);
    const transferMenuRef = useRef(null);
    const [botMenuOpen, setBotMenuOpen] = useState(false);
    const botMenuRef = useRef(null);

    // Presencia en tiempo real (Quién está leyendo la conversación - "El Ojito")
    const [activePresences, setActivePresences] = useState([]);
    const presenceTrackerRef = useRef(null);

    const [botActive, setBotActive] = useState(true);
    const [doctorQuery, setDoctorQuery] = useState('');
    const [doctorResults, setDoctorResults] = useState([]);
    const [isSearchingDoctor, setIsSearchingDoctor] = useState(false);
    const [analyzingMsgId, setAnalyzingMsgId] = useState(null);
    const [transcribingMsgId, setTranscribingMsgId] = useState(null);
    const [copiedAudioMsgId, setCopiedAudioMsgId] = useState(null);
    const [copiedMsgId, setCopiedMsgId] = useState(null);
    const [copiedDniMsgId, setCopiedDniMsgId] = useState(null);
    // Orden de mensajes: Cronológico clásico estándar de WhatsApp (más recientes abajo)
    const [messageSortOrder] = useState('chronological');
    useEffect(() => {
        try { localStorage.removeItem('cc_message_sort_order'); } catch (_) { }
    }, []);
    // Renderizar inicialmente hasta 150 mensajes en el thread para mostrar la conversación completa de inmediato
    const [visibleMessageCount, setVisibleMessageCount] = useState(150);
    const messagesEndRef = useRef(null);
    const messagesContainerRef = useRef(null);
    const isUserNearBottomRef = useRef(true);
    const lastScrolledChatIdRef = useRef(null);
    const lastScrolledMsgIdRef = useRef(null);
    const inputRef = useRef(null);

    useEffect(() => {
        setVisibleMessageCount(150);
    }, [activeChatId]);

    // Estado del Visor Profesional de Documentos y Órdenes Médicas
    const [viewerImage, setViewerImage] = useState(null);
    const [viewerZoom, setViewerZoom] = useState(1);
    const [viewerRotation, setViewerRotation] = useState(0);
    const [isDownloadingImage, setIsDownloadingImage] = useState(false);
    const [copiedViewerData, setCopiedViewerData] = useState(false);

    // Atajos de teclado en el visor profesional
    useEffect(() => {
        if (!viewerImage) return;
        const handleKeyDown = (e) => {
            if (e.key === 'Escape') {
                setViewerImage(null);
            } else if (e.key === '+' || e.key === '=') {
                setViewerZoom(z => Math.min(4, +(z + 0.25).toFixed(2)));
            } else if (e.key === '-') {
                setViewerZoom(z => Math.max(0.5, +(z - 0.25).toFixed(2)));
            } else if (e.key === 'r' || e.key === 'R') {
                setViewerRotation(r => (r + 90) % 360);
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [viewerImage]);

    // Auto-focus al campo de comentario al abrir la previsualización de imagen estilo WhatsApp Web
    useEffect(() => {
        if (imagePreviewModal.isOpen) {
            const timer = setTimeout(() => {
                imageCaptionInputRef.current?.focus();
            }, 100);
            return () => clearTimeout(timer);
        }
    }, [imagePreviewModal.isOpen]);

    // Descarga profesional directa sin redirigir a enlaces externos
    const handleDownloadViewerImage = async () => {
        if (!viewerImage?.url) return;
        try {
            setIsDownloadingImage(true);
            const res = await fetch(viewerImage.url);
            const blob = await res.blob();
            const blobUrl = window.URL.createObjectURL(blob);
            const safeName = (viewerImage.senderName || 'documento')
                .toLowerCase()
                .replace(/[^a-z0-9]/g, '_')
                .replace(/_+/g, '_');
            const ext = viewerImage.ext ? viewerImage.ext.toLowerCase() : 'pdf';
            const filename = viewerImage.filename || `${safeName}_${Date.now().toString().slice(-6)}.${ext}`;
            const a = document.createElement('a');
            a.href = blobUrl;
            a.download = filename;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            window.URL.revokeObjectURL(blobUrl);
        } catch (err) {
            console.error('Error descargando archivo vía blob:', err);
            const a = document.createElement('a');
            a.href = viewerImage.url;
            a.download = viewerImage.filename || 'documento';
            a.target = '_blank';
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
        } finally {
            setIsDownloadingImage(false);
        }
    };

    // Suscripción a la presencia en tiempo real de agentes ("El Ojito")
    useEffect(() => {
        const tracker = subscribeToChatPresence({
            activeAgent,
            currentUser,
            onPresenceChange: (presences) => {
                setActivePresences(presences || []);
            }
        });
        presenceTrackerRef.current = tracker;

        return () => {
            tracker.cleanup();
        };
    }, [activeAgent?.id, activeAgent?.name, currentUser?.usuario]);

    // Cerrar menú de transferencia al hacer click afuera
    useEffect(() => {
        if (!transferMenuOpen) return;
        const handleClickOutside = (e) => {
            if (transferMenuRef.current && !transferMenuRef.current.contains(e.target)) {
                setTransferMenuOpen(false);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, [transferMenuOpen]);

    // Cerrar menú de opciones de bot al hacer click afuera
    useEffect(() => {
        if (!botMenuOpen) return;
        const handleClickOutside = (e) => {
            if (botMenuRef.current && !botMenuRef.current.contains(e.target)) {
                setBotMenuOpen(false);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, [botMenuOpen]);

    // Helper de validación de nombres genéricos que NUNCA deben mostrarse como contacto
    const isGenericName = (name) => {
        if (!name) return true;
        const norm = String(name).trim().toLowerCase();
        if (
            norm === 'unknown' ||
            norm === 'bot sanatorio' ||
            norm === 'bot' ||
            norm === 'sanatorio' ||
            norm === 'sanatorio argentino' ||
            norm === 'paciente' ||
            norm.startsWith('paciente (') ||
            norm === 'recepciones' ||
            /^\+?\d+$/.test(norm)
        ) return true;

        // Nombres que coinciden con especialidades o servicios médicos NUNCA son pacientes
        return /\b(dermatolog[ií]a|cardiolog[ií]a|pediatr[ií]a|ginecolog[ií]a|obstetricia|traumatolog[ií]a|oftalmolog[ií]a|urolog[ií]a|otorrino|otorrinolaringolog[ií]a|neurolog[ií]a|nutrici[oó]n|kinesiolog[ií]a|cirug[ií]a|endocrinolog[ií]a|gastroenterolog[ií]a|psiquiatr[ií]a|psicolog[ií]a|reumatolog[ií]a|hematolog[ií]a|oncolog[ií]a|infectolog[ií]a|fisiatr[ií]a|alergia|guardia|laboratorio|ecograf[ií]a|radiograf[ií]a|tomograf[ií]a|resonancia|mamograf[ií]a|densitometr[ií]a|consultorios?)\b/i.test(norm);
    };

    const getCleanChatName = (c) => {
        if (!c) return 'Paciente';
        if (c.customFields?.pacienteNombre && !isGenericName(c.customFields.pacienteNombre)) {
            return c.customFields.pacienteNombre;
        }
        if (c.contactName && !isGenericName(c.contactName)) {
            return c.contactName;
        }
        // Extraer de saludo del bot en mensajes
        const msgs = c.messages || [];
        for (const m of msgs) {
            const text = m.content || m.text || '';
            const match = text.match(/¡Hola\s+\*([^*]+)\*!/i);
            if (match && match[1] && !isGenericName(match[1])) {
                return match[1].trim();
            }
        }
        // Extraer de pushName entrante de WhatsApp
        const inc = msgs.find(m => (m.direction === 'incoming' || m.sender === 'patient') && m.sender_name && !isGenericName(m.sender_name));
        if (inc?.sender_name) return inc.sender_name;

        return c.phone ? `+${c.phone.replace(/\D/g, '')}` : 'Paciente';
    };

    const getChatAvatarInitials = (c) => {
        const name = getCleanChatName(c);
        if (!name || name === 'Paciente') return 'P';
        if (name.startsWith('+')) return '#';
        const clean = name.replace(/[^a-zA-ZáéíóúÁÉÍÓÚñÑ\s]/g, '').trim();
        const parts = clean.split(/\s+/).filter(Boolean);
        if (parts.length >= 2) {
            return `${parts[0].charAt(0)}${parts[1].charAt(0)}`.toUpperCase();
        }
        return clean.substring(0, 2).toUpperCase();
    };

    // Estados Atajos y Respuestas Rápidas (Exclusivo Contact Center con Mapeo por Usuario)
    const currentAgentId = activeAgent?.id || currentUser?.usuario || 'daguilera';
    const [quickRepliesOpen, setQuickRepliesOpen] = useState(false);
    const [quickRepliesModalOpen, setQuickRepliesModalOpen] = useState(false);
    const [quickReplyFilter, setQuickReplyFilter] = useState('');
    const [quickReplyScopeFilter, setQuickReplyScopeFilter] = useState('all'); // 'all' | 'me' | 'institutional'
    const [selectedQuickReplyIndex, setSelectedQuickReplyIndex] = useState(0);
    const [quickRepliesList, setQuickRepliesList] = useState(() => getContactCenterQuickReplies(currentAgentId));
    const [editingQuickReply, setEditingQuickReply] = useState(null);
    const [deletingQuickReply, setDeletingQuickReply] = useState(null);
    const [isSavingQuickReply, setIsSavingQuickReply] = useState(false);

    // Resuelve variables como {{name}}, {{agent_name}}, {{tipo_consulta}}
    const resolveQuickReplyText = (content) => {
        return interpolateQuickReplyVariables(content, {
            patientName: selectedChat?.contactName && !selectedChat.contactName.startsWith('+') ? selectedChat.contactName : (crmForm?.pacienteNombre || 'Paciente'),
            agentName: getAgentFirstName(activeAgent?.name || currentUser?.nombre || 'Sanatorio Argentino'),
            queryType: selectedChat?.customFields?.motivoConsulta || 'por tu consulta',
            medico: selectedChat?.customFields?.medicoOEspecialidad || 'el profesional',
            sede: 'Sede 1 (San Luis 432 Oeste)'
        });
    };

    const handleOpenEditQuickReply = (qr) => {
        setEditingQuickReply({
            id: qr.id || null,
            dbId: qr.dbId || null,
            shortcut: qr.shortcut || '',
            originalShortcut: qr.shortcut || '',
            title: qr.title || '',
            content: qr.content || '',
            category: qr.category || 'general',
            isPersonal: Boolean(qr.isPersonal),
            isNew: false
        });
    };

    const handleOpenNewQuickReply = () => {
        setEditingQuickReply({
            id: null,
            dbId: null,
            shortcut: '',
            originalShortcut: '',
            title: '',
            content: '',
            category: 'general',
            isPersonal: true,
            isNew: true
        });
    };

    const handleSaveQuickReplyAction = async (scope) => {
        if (!editingQuickReply) return;
        const cleanShortcut = editingQuickReply.shortcut.replace(/^\//, '').trim();
        if (!cleanShortcut) {
            alert('Por favor indica un atajo de comando (ej: rx o saludo).');
            return;
        }
        if (!editingQuickReply.content.trim()) {
            alert('Por favor escribe el contenido de la respuesta rápida.');
            return;
        }

        setIsSavingQuickReply(true);
        try {
            const updatedList = await saveQuickReply({
                id: editingQuickReply.dbId || editingQuickReply.id,
                shortcut: cleanShortcut,
                originalShortcut: editingQuickReply.originalShortcut,
                title: editingQuickReply.title.trim() || cleanShortcut,
                content: editingQuickReply.content.trim(),
                category: editingQuickReply.category || 'general',
                scope,
                agentId: currentAgentId
            });

            setQuickRepliesList(updatedList);
            setEditingQuickReply(null);
            if (scope === 'me') {
                alert(`¡Atajo guardado solo para tu usuario (${activeAgent?.name || currentAgentId})! Las demás operadoras no verán esta modificación.`);
            } else {
                alert('¡Atajo guardado como plantilla institucional para todos los operadores!');
            }
        } catch (err) {
            console.error('Error guardando respuesta rápida:', err);
            alert(`Error al guardar: ${err.message || 'Intente nuevamente'}`);
        } finally {
            setIsSavingQuickReply(false);
        }
    };

    const handleResetQuickReplyAction = async (qr) => {
        if (!window.confirm(`¿Deseas restablecer el atajo "/${qr.shortcut}" a la versión institucional oficial? Perderás tu personalización.`)) {
            return;
        }

        setIsSavingQuickReply(true);
        try {
            const updatedList = await deleteOrResetQuickReply(qr, currentAgentId, { mode: 'reset' });
            setQuickRepliesList(updatedList);
            alert(`Atajo "/${qr.shortcut}" restablecido a la versión oficial.`);
        } catch (err) {
            console.error('Error restableciendo respuesta rápida:', err);
            alert('Error al restablecer la respuesta rápida.');
        } finally {
            setIsSavingQuickReply(false);
        }
    };

    const handleDeleteQuickReplyAction = (qr) => {
        setDeletingQuickReply(qr);
    };

    const confirmDeleteQuickReply = async (scope) => {
        if (!deletingQuickReply) return;
        setIsSavingQuickReply(true);
        try {
            const updatedList = await deleteOrResetQuickReply(deletingQuickReply, currentAgentId, {
                mode: 'delete',
                scope,
            });
            setQuickRepliesList(updatedList);
            setDeletingQuickReply(null);
            if (editingQuickReply && editingQuickReply.shortcut === deletingQuickReply.shortcut) {
                setEditingQuickReply(null);
            }
        } catch (err) {
            console.error('Error eliminando plantilla:', err);
            alert(`Error al eliminar la plantilla: ${err.message || 'Intente nuevamente'}`);
        } finally {
            setIsSavingQuickReply(false);
        }
    };

    // Estados CRM: Edición de Ficha y Búsqueda en Padrón SALUS
    const [isEditingCrm, setIsEditingCrm] = useState(false);
    const [crmForm, setCrmForm] = useState({
        dni: '',
        pacienteNombre: '',
        obraSocial: '',
        fechaNacimiento: '',
        email: '',
        departamento: '',
        motivoConsulta: '',
        notas: ''
    });
    const [isSavingCrm, setIsSavingCrm] = useState(false);
    const [isSearchingSalus, setIsSearchingSalus] = useState(false);
    const [isSearchingThirdParty, setIsSearchingThirdParty] = useState(false);
    const [thirdPartyDniInput, setThirdPartyDniInput] = useState('');
    const [thirdPartyError, setThirdPartyError] = useState('');
    const [activeDualTab, setActiveDualTab] = useState('paciente'); // 'paciente' | 'titular'

    // Estados Contactos / Pacientes Asociados por Teléfono (Grupo Familiar)
    const [associatedPatients, setAssociatedPatients] = useState([]);
    const [isLoadingAssociated, setIsLoadingAssociated] = useState(false);
    const [showAssociatedDrawer, setShowAssociatedDrawer] = useState(false);

    // Helper para formatear edad a partir de fecha_nacimiento
    const formatPatientAge = (birthDateStr) => {
        if (!birthDateStr) return '';
        try {
            let d, m, y;
            if (birthDateStr.includes('/')) {
                const parts = birthDateStr.split('/');
                d = parseInt(parts[0], 10);
                m = parseInt(parts[1], 10) - 1;
                y = parseInt(parts[2], 10);
            } else if (birthDateStr.includes('-')) {
                const parts = birthDateStr.split('-');
                y = parseInt(parts[0], 10);
                m = parseInt(parts[1], 10) - 1;
                d = parseInt(parts[2], 10);
            } else {
                return '';
            }
            const birth = new Date(y, m, d);
            if (isNaN(birth.getTime())) return '';
            const now = new Date();
            let years = now.getFullYear() - birth.getFullYear();
            const mDiff = now.getMonth() - birth.getMonth();
            if (mDiff < 0 || (mDiff === 0 && now.getDate() < birth.getDate())) {
                years--;
            }
            if (years < 1) {
                const months = (now.getFullYear() - birth.getFullYear()) * 12 + (now.getMonth() - birth.getMonth());
                if (months <= 0) return 'Recién nacido';
                return `${months} ${months === 1 ? 'mes' : 'meses'}`;
            }
            return `${years} años`;
        } catch {
            return '';
        }
    };

    // Estados Historial Clínico 360°
    const [patientHistory, setPatientHistory] = useState(null);
    const [loadingHistory, setLoadingHistory] = useState(false);

    // Lista deduplicada y normalizada a 24h de turnos próximos (evita duplicados 17:40 vs 05:40 p. m.)
    const deduplicatedTurnosProximos = useMemo(() => {
        if (!patientHistory?.turnosProximos || !Array.isArray(patientHistory.turnosProximos)) return [];
        const unique = [];
        const seenKeys = new Set();
        const seenIds = new Set();

        for (const tp of patientHistory.turnosProximos) {
            const normTime = normalizeTimeTo24h(tp.hora_visita || '');
            const normDate = String(tp.fecha_iso || tp.fecha_visita || '').replace(/\D/g, '').slice(0, 8);
            const cleanTimeKey = normTime.replace(':', '').slice(0, 4);

            const normDoc = String(tp.medico || tp.agenda || '')
                .toLowerCase()
                .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
                .replace(/[^a-z0-9]/g, '')
                .slice(0, 12);

            const cleanId = String(tp.id_visita || '').replace(/\D/g, '');
            const hasValidId = cleanId && cleanId.length >= 4;
            const key = `${normDate}_${cleanTimeKey}_${normDoc}`;

            if ((hasValidId && seenIds.has(cleanId)) || seenKeys.has(key)) {
                continue;
            }

            if (hasValidId) seenIds.add(cleanId);
            seenKeys.add(key);
            unique.push({
                ...tp,
                hora_visita: normTime
            });
        }

        return unique.sort((a, b) => {
            const dateA = `${a.fecha_visita || a.fecha_iso || ''} ${a.hora_visita || ''}`;
            const dateB = `${b.fecha_visita || b.fecha_iso || ''} ${b.hora_visita || ''}`;
            return dateA.localeCompare(dateB);
        });
    }, [patientHistory?.turnosProximos]);

    // Modal de Cierre / Finalización de Atención
    const [closeModalOpen, setCloseModalOpen] = useState(false);
    const [resolutionReason, setResolutionReason] = useState('Turno Coordinado');
    const [sendFarewellMessage, setSendFarewellMessage] = useState(true);
    const [isClosingChat, setIsClosingChat] = useState(false);
    const [justClosedChatInfo, setJustClosedChatInfo] = useState(null);

    // Modal Institucional de Reinicio de Bot y Notificaciones Toast
    const [resetBotModalOpen, setResetBotModalOpen] = useState(false);
    const [isResettingBot, setIsResettingBot] = useState(false);
    const [systemToast, setSystemToast] = useState(null);

    // Modal Exclusivo para lmarinero: Borrado de Historial y Eliminación de Contexto de IA
    const [deleteContextModalOpen, setDeleteContextModalOpen] = useState(false);
    const [chatTargetToDelete, setChatTargetToDelete] = useState(null);
    const [isDeletingChatContext, setIsDeletingChatContext] = useState(false);


    const handleConfirmDeleteChatContext = async () => {
        if (!chatTargetToDelete?.phone) return;
        setIsDeletingChatContext(true);
        try {
            await deleteChatHistoryAndContext({
                phone: chatTargetToDelete.phone,
                currentUser
            });

            if (selectedChat?.phone === chatTargetToDelete.phone) {
                selectedChat.messages = [];
                selectedChat.lastMessage = '';
            }

            setDeleteContextModalOpen(false);
            showToast(`✅ Historial y contexto de IA eliminados correctamente para ${chatTargetToDelete.contactName || chatTargetToDelete.phone}.`, 'success');

            if (typeof onReloadChats === 'function') {
                onReloadChats();
            }
        } catch (err) {
            console.error('Error borrando chat y contexto:', err);
            showToast('Error al borrar chat: ' + (err.message || 'Error desconocido'), 'error');
        } finally {
            setIsDeletingChatContext(false);
        }
    };

    // Modal de Reasignación a mí misma (Disponible para todas las agentes con advertencia previa)
    const [reassignModalOpen, setReassignModalOpen] = useState(false);
    const [reassignNote, setReassignNote] = useState('');
    const [isReassigning, setIsReassigning] = useState(false);

    const handleConfirmReassignToMe = async () => {
        if (!selectedChat?.id) return;
        setIsReassigning(true);
        try {
            const previousAgentName = assignedAgentObj?.name || selectedChat.assignedToName || selectedChat.assignedTo || 'otra agente';
            const myAgentName = activeAgent?.name || currentUser?.nombre || 'Agente';
            // Reasignar en la lógica general de ContactCenterPanel (registra la nota privada de auditoría automáticamente)
            if (onAssignChat) {
                await onAssignChat(selectedChat.id, activeAgent.id, { forceReassign: true, reassignNote: reassignNote.trim() });
            }


            if (selectedChat) {
                selectedChat.assignedTo = activeAgent.id;
                selectedChat.assignedToName = activeAgent.name;
                selectedChat.status = 'asignada';
                selectedChat.botActive = false;
            }

            setReassignModalOpen(false);
            setReassignNote('');
            // Mantener al operador en la pestaña actual (sin forzar salto a mis chats)
            if (selectedChat?.id && onSelectChat) {
                onSelectChat(selectedChat.id);
            }
            showToast(`Conversación reasignada a tu nombre. Ya podés responder al paciente.`, 'success');

            if (typeof onReloadChats === 'function') {
                onReloadChats();
            }
        } catch (err) {
            console.error('Error al reasignar chat:', err);
            showToast('Error al reasignar conversación: ' + (err.message || 'Error'), 'error');
        } finally {
            setIsReassigning(false);
        }
    };

    // Asignar conversación: fija el chat inmediatamente y cambia la pestaña a "Mis chats" ('asignadas_mi')
    // para que la agente atienda fluidamente su nueva conversación asignada y evitar cualquier desincronización de filtros
    const handleAssignChatAndSwitchTab = async (chatId, agentId, options) => {
        if (!chatId) return;
        // 1. Fijar chat de inmediato en el estado activo
        if (onSelectChat) {
            onSelectChat(chatId);
        }

        // 2. Asignar optimísticamente el chat en memoria para feedback instantáneo
        if (selectedChat && (selectedChat.id === chatId || String(selectedChat.id) === String(chatId))) {
            const ag = getAgentById(agentId);
            selectedChat.assignedTo = agentId;
            selectedChat.assignedToName = ag?.name || selectedChat.assignedToName;
            selectedChat.status = 'abierto';
            selectedChat.botActive = false;
        }

        // 3. Cambiar inmediatamente a la pestaña de "Mis chats" para que la conversación quede visible en su cola
        setFilterTab('asignadas_mi');
        try {
            localStorage.setItem('sa_cc_filter_tab', 'asignadas_mi');
        } catch (_) { }

        if (!onAssignChat) return;
        try {
            await onAssignChat(chatId, agentId, options);
        } catch (err) {
            console.error('[ContactCenterChatConsole] Error al asignar chat:', err);
            showToast(err.message || 'Error al asignar conversación', 'error');
        } finally {
            if (chatId && onSelectChat) {
                onSelectChat(chatId);
            }
        }
    };

    const showToast = (message, type = 'success') => {

        setSystemToast({ message, type });
        setTimeout(() => {
            setSystemToast(null);
        }, 4500);
    };

    // Estados Resumen IA del Paciente y Prestador
    const [isGeneratingSummary, setIsGeneratingSummary] = useState(false);
    const [aiSummaryData, setAiSummaryData] = useState(null);
    const [isSidebarLoading, setIsSidebarLoading] = useState(false);
    const lastChatIdRef = useRef(null);
    const patientHistoryCache = useRef({});

    const isSupervisor = MASTER_ADMINS.includes((currentUser?.usuario || '').toLowerCase().trim());

    // Comparador robusto de identidad de chat (coincidencia de ID, string ID o sufijo numérico de 10 dígitos)
    const matchChat = (c, targetId) => {
        if (!c || !targetId) return false;
        if (c.id === targetId || String(c.id) === String(targetId)) return true;
        const targetDigits = String(targetId).replace(/\D/g, '');
        if (targetDigits.length >= 8) {
            const targetSuffix = targetDigits.slice(-10);
            const cIdDigits = String(c.id || '').replace(/\D/g, '');
            const cPhoneDigits = String(c.phone || c.contactPhone || '').replace(/\D/g, '');
            if (cIdDigits.length >= 8 && cIdDigits.slice(-10) === targetSuffix) return true;
            if (cPhoneDigits.length >= 8 && cPhoneDigits.slice(-10) === targetSuffix) return true;
        }
        return false;
    };

    // Alias del agente actual (id, username, legacyId, aliases). Debe declararse ANTES de selectedChat:
    // se usa en el fallback de la pestaña "Mis chats" (antes provocaba ReferenceError TDZ).
    const myAliases = [
        activeAgent?.id,
        activeAgent?.username,
        activeAgent?.legacyId,
        ...(activeAgent?.aliases || [])
    ].filter(Boolean).map(a => a.toLowerCase());

    const isMineChat = (c) => {
        if (!c || isClosedOrArchived(c)) return false;
        const a = (c.assignedTo || '').toLowerCase();
        const aName = (c.assignedToName || '').toLowerCase();
        const curName = (activeAgent?.name || '').toLowerCase();

        // 1. Coincidencia por aliases del agente
        if (myAliases.includes(a)) return true;
        if (curName && aName.includes(curName)) return true;

        // 2. Soporte robusto e inquebrantable para Sofia (Olivier / Olivieri / solivier)
        if (curName.includes('sofia') || activeAgent?.id === 'solivier') {
            return a === 'solivier' || a === 'sofia' || aName.includes('sofia') || aName.includes('olivier') || aName.includes('olivieri');
        }
        // 3. Daniela
        if (curName.includes('daniela') || activeAgent?.id === 'daguilera') {
            return a === 'daguilera' || a === 'daniela' || aName.includes('daniela') || aName.includes('aguilera');
        }
        // 4. Virginia
        if (curName.includes('virginia') || activeAgent?.id === 'vjacques') {
            return a === 'vjacques' || a === 'virginia' || aName.includes('virginia') || aName.includes('jacques');
        }
        // 5. Erica
        if (curName.includes('erica') || activeAgent?.id === 'eleal') {
            return a === 'eleal' || a === 'erica' || aName.includes('erica') || aName.includes('leal');
        }
        // 6. Lucas
        if (curName.includes('lucas') || activeAgent?.id === 'lmarinero') {
            return a === 'lmarinero' || a === 'lucas' || aName.includes('lucas') || aName.includes('marinero');
        }
        return false;
    };

    const isSearchActive = Boolean(searchTerm && searchTerm.trim());

    // Helper para determinar a qué pestaña pertenece una conversación
    const getChatFilterTab = (c) => {
        if (!c) return 'sin_asignar';
        if (isClosedOrArchived(c)) return 'finalizados';
        if (c.assignedTo) {
            const a = (c.assignedTo || '').toLowerCase();
            if (myAliases.includes(a) || (c.assignedToName || '').toLowerCase().includes(activeAgent.name.toLowerCase())) {
                return 'asignadas_mi';
            }
            return 'asignadas_otros';
        }
        if (c.status === 'bot' || (c.botActive && c.status !== 'sin_asignar' && !c.assignedTo)) {
            return 'bot';
        }
        return 'sin_asignar';
    };

    const isFinalizadosCurrentTab = filterTab === 'finalizados' || filterTab === 'archivadas' || filterTab === 'cerrados';
    const activeChatFromPool = chats.find(c => matchChat(c, activeChatId)) || archivedChats.find(c => matchChat(c, activeChatId)) || remoteSearchChats.find(c => matchChat(c, activeChatId));
    const activeChatIsClosed = activeChatFromPool ? isClosedOrArchived(activeChatFromPool) : false;

    // Chat fallback según la pestaña activa cuando no hay un chat activo seleccionado en memoria
    const tabFallbackChat = useMemo(() => {
        if (filterTab === 'asignadas_mi') {
            return chats.find(c => isMineChat(c)) || null;
        }
        if (filterTab === 'sin_asignar') {
            return chats.find(c => (!c.assignedTo && c.status === 'sin_asignar') && !isClosedOrArchived(c)) || null;
        }
        if (filterTab === 'bot') {
            return chats.find(c => (c.status === 'bot' || (c.botActive && c.status !== 'sin_asignar' && !c.assignedTo)) && !isClosedOrArchived(c)) || null;
        }
        if (filterTab === 'asignadas_otros') {
            return chats.find(c => {
                const a = (c.assignedTo || '').toLowerCase();
                return a && !myAliases.includes(a) && !(c.assignedToName || '').toLowerCase().includes(activeAgent.name.toLowerCase()) && !isClosedOrArchived(c);
            }) || null;
        }
        if (isFinalizadosCurrentTab) {
            return chats.find(c => isClosedOrArchived(c)) || archivedChats[0] || null;
        }
        // Fallback seguro: primero chats propios del operador, luego sin asignar. NUNCA chats de otras agentes.
        return chats.find(c => isMineChat(c)) || chats.find(c => (!c.assignedTo && c.status === 'sin_asignar') && !isClosedOrArchived(c)) || null;
    }, [chats, archivedChats, filterTab, myAliases, activeAgent.name, isFinalizadosCurrentTab]);

    // Retención de chat activo en memoria para evitar parpadeos o saltos indeseados
    const lastValidSelectedChatRef = useRef(null);

    // PRIORIDAD Y ESTABILIDAD ABSOLUTA (AISLAMIENTO MULTI-AGENTE):
    // 1. Si el operador tiene un chat seleccionado (activeChatFromPool), ESE ES EL CHAT QUE DEBE VERSE.
    // 2. Si activeChatFromPool no está disponible transitoriamente por actualización de estado, pero
    //    coincide con el chat retenido en memoria (lastValidSelectedChatRef), se conserva el chat retenido.
    // 3. Si no, se utiliza tabFallbackChat de la pestaña activa.
    // 4. NUNCA caer ciegamente en chats[0], ya que en un entorno multi-agente chats[0] suele pertenecer
    //    a otra agente activa que acaba de enviar/recibir un mensaje (ej: Daniela respondiendo a Julieta Cisterna).
    let candidateChat = null;
    if (isFinalizadosCurrentTab && !activeChatIsClosed && !isSearchActive) {
        candidateChat = tabFallbackChat || activeChatFromPool || null;
    } else {
        candidateChat = activeChatFromPool ||
            (lastValidSelectedChatRef.current && matchChat(lastValidSelectedChatRef.current, activeChatId) ? lastValidSelectedChatRef.current : null) ||
            tabFallbackChat ||
            chats.find(c => isMineChat(c)) ||
            chats.find(c => (!c.assignedTo && c.status === 'sin_asignar') && !isClosedOrArchived(c)) ||
            (isSupervisor ? (chats[0] || archivedChats[0]) : null) ||
            {};
    }

    if (candidateChat && candidateChat.id) {
        lastValidSelectedChatRef.current = candidateChat;
    }
    const selectedChat = candidateChat || {};

    // === REGLA META 24H: ÚLTIMO MENSAJE ENTRANTE DEL PACIENTE Y ESTADO DE VENTANA ===
    const lastIncomingMsg = useMemo(() => {
        if (!selectedChat?.messages || selectedChat.messages.length === 0) return null;
        let latest = null;
        let latestMs = 0;
        for (const m of selectedChat.messages) {
            if (m.sender === 'patient' || m.direction === 'incoming') {
                const timeMs = m.created_at ? new Date(m.created_at).getTime() : 0;
                if (timeMs >= latestMs) {
                    latestMs = timeMs;
                    latest = m;
                }
            }
        }
        return latest;
    }, [selectedChat?.messages]);

    const is24hWindowExpired = useMemo(() => {
        if (!selectedChat || !selectedChat.id) return false;
        // Los chats del Portal del Paciente son canal web propio (sin ventana de 24hs de Meta WhatsApp)
        if (selectedChat.isPortalChat) return false;

        // Si el paciente está esperando respuesta y tiene waitingMinutes < 1440 (24hs),
        // o si es un chat activo recién entrado, la ventana está 100% ABIERTA.
        if (selectedChat.isWaitingResponse && (selectedChat.waitingMinutes || 0) < 1440) {
            return false;
        }

        // Buscar el timestamp más reciente del paciente por cualquier fuente disponible
        let patientTimeMs = 0;
        if (selectedChat.lastIncomingTimestamp) {
            patientTimeMs = Number(selectedChat.lastIncomingTimestamp);
        } else if (selectedChat.lastIncomingAt) {
            patientTimeMs = new Date(selectedChat.lastIncomingAt).getTime();
        } else if (lastIncomingMsg?.created_at) {
            patientTimeMs = new Date(lastIncomingMsg.created_at).getTime();
        }

        // Si no se encuentra fecha fehaciente del paciente, NUNCA bloquear por defecto
        if (!patientTimeMs || isNaN(patientTimeMs) || patientTimeMs <= 0) {
            return false;
        }

        const diffMs = Date.now() - patientTimeMs;
        // Solo expira si realmente pasaron más de 24 horas continuas sin mensaje del paciente
        return diffMs > (24 * 60 * 60 * 1000);
    }, [selectedChat, lastIncomingMsg]);

    const windowRemaining = useMemo(() => {
        const timeRef = lastIncomingMsg?.created_at || selectedChat?.lastIncomingAt;
        if (!timeRef || is24hWindowExpired) return null;
        const expiresAt = new Date(timeRef).getTime() + (24 * 60 * 60 * 1000);
        const remainingMs = Math.max(0, expiresAt - Date.now());
        const hours = Math.floor(remainingMs / (1000 * 60 * 60));
        const mins = Math.floor((remainingMs % (1000 * 60 * 60)) / (1000 * 60));
        return { hours, mins, totalMs: remainingMs };
    }, [lastIncomingMsg, selectedChat?.lastIncomingAt, is24hWindowExpired]);

    // Cargar plantillas de WhatsApp aprobadas de Meta desde BuilderBot Cloud API
    useEffect(() => {
        let isMounted = true;
        setLoadingTemplates(true);
        fetchMetaTemplates('contact_center')
            .then(tpls => {
                if (!isMounted) return;
                const approved = (tpls || []).filter(t => t.status === 'APPROVED');
                const list = approved.length > 0 ? approved : tpls;
                if (list && list.length > 0) {
                    setMetaTemplates(list);
                    // Priorizar plantilla de contacto inicial (ojonoscobran) por defecto en lugar de plantillas de 8+ parámetros
                    const preferred = list.find(t => String(t.name || '').toLowerCase() === 'ojonoscobran') || list[0];
                    setSelectedTemplate(preferred);
                } else {
                    setMetaTemplates(CONTACT_CENTER_FALLBACK_TEMPLATES);
                    setSelectedTemplate(CONTACT_CENTER_FALLBACK_TEMPLATES[0]);
                }
            })
            .catch(err => {
                console.warn('[ContactCenter] Error cargando plantillas:', err);
                if (isMounted) {
                    setMetaTemplates(CONTACT_CENTER_FALLBACK_TEMPLATES);
                    setSelectedTemplate(CONTACT_CENTER_FALLBACK_TEMPLATES[0]);
                }
            })
            .finally(() => {
                if (isMounted) setLoadingTemplates(false);
            });
        return () => { isMounted = false; };
    }, []);

    // Extraer texto BODY real y cantidad exacta de variables {{1}}..{{N}} de la plantilla Meta seleccionada
    const selectedTemplateMeta = useMemo(() => {
        const tpl = selectedTemplate || CONTACT_CENTER_FALLBACK_TEMPLATES[0];
        const bodyComp = tpl?.components?.find(c => String(c.type || '').toUpperCase() === 'BODY');
        const bodyText = bodyComp?.text || tpl?.text || 'Hola {{1}} soy {{2}} de *Sanatorio Argentino* , gracias por contactarnos. Te escribo por tu consulta realizada.';
        const matches = [...bodyText.matchAll(/\{\{(\d+)\}\}/g)].map(m => Number(m[1])).filter(n => Number.isFinite(n) && n > 0);
        const paramCount = matches.length > 0 ? Math.max(...matches) : 0;
        const rawExamples = bodyComp?.example?.body_text?.[0];
        const examples = Array.isArray(rawExamples) ? rawExamples : [];
        const isAgentVar2 = String(tpl?.name || '').toLowerCase() === 'ojonoscobran' || /\bsoy\s+\{\{2\}\}/i.test(bodyText);
        return { tpl, bodyText, paramCount, examples, isAgentVar2 };
    }, [selectedTemplate]);

    const templatePreviewText = useMemo(() => {
        let txt = selectedTemplateMeta.bodyText;
        for (let i = 0; i < selectedTemplateMeta.paramCount; i++) {
            const val = (templateVars[i] || '').trim();
            txt = txt.replace(new RegExp(`\\{\\{${i + 1}\\}\\}`, 'g'), val || `{{${i + 1}}}`);
        }
        return txt;
    }, [selectedTemplateMeta, templateVars]);

    const areAllTemplateVarsFilled = useMemo(() => {
        if (selectedTemplateMeta.paramCount === 0) return true;
        for (let i = 0; i < selectedTemplateMeta.paramCount; i++) {
            if (!String(templateVars[i] || '').trim()) return false;
        }
        return true;
    }, [selectedTemplateMeta.paramCount, templateVars]);

    // Sincronizar automáticamente las variables de la plantilla al cambiar el chat o la plantilla seleccionada
    useEffect(() => {
        const count = selectedTemplateMeta.paramCount;
        const pName = selectedChat?.id ? getPatientNameForTemplate(selectedChat) : '';
        const agentName = getAgentFirstName(activeAgent);
        const nextVars = Array.from({ length: count }, (_, idx) => {
            if (idx === 0) return pName;
            if (idx === 1 && selectedTemplateMeta.isAgentVar2) return agentName;
            return '';
        });
        setTemplateVars(nextVars);
    }, [selectedChat?.id, selectedChat?.patientFields, selectedChat?.contactName, activeAgent?.name, activeAgent?.shortName, selectedTemplate?.name, selectedTemplateMeta.paramCount, selectedTemplateMeta.isAgentVar2]);

    // Ejecutar envío de plantilla oficial de Meta (soporta dinámicamente 0..N variables según el BODY)
    const handleExecuteSendTemplate = async (templateToUse, varsOverride) => {
        if (!selectedChat?.id) return;
        const targetTpl = templateToUse || selectedTemplate || CONTACT_CENTER_FALLBACK_TEMPLATES[0];
        const count = selectedTemplateMeta.paramCount;
        const rawVars = Array.isArray(varsOverride) ? varsOverride : templateVars;
        const finalVars = Array.from({ length: count }, (_, idx) => {
            const v = String(rawVars[idx] ?? '').trim();
            if (idx === 1 && selectedTemplateMeta.isAgentVar2) {
                const fallbackAgent = v || getAgentFirstName(activeAgent);
                return getAgentFirstName(fallbackAgent) || fallbackAgent;
            }
            return v;
        });

        const missingIdx = finalVars.findIndex(v => !v);
        if (missingIdx >= 0) {
            alert(`Por favor completa la variable {{${missingIdx + 1}}} requerida por la plantilla "${targetTpl.name}".`);
            return;
        }

        try {
            setSendingTemplate(true);
            if (onSendTemplate) {
                await onSendTemplate(selectedChat.id, targetTpl, finalVars);
            } else {
                await sendContactCenterTemplate({
                    chat: selectedChat,
                    template: targetTpl,
                    variables: finalVars,
                    activeAgent,
                    currentUser
                });
            }
            setTemplateModalOpen(false);
        } catch (err) {
            console.error('Error enviando plantilla:', err);
            alert(`Error al enviar plantilla: ${err.message || 'Fallo de conexión'}`);
        } finally {
            setSendingTemplate(false);
        }
    };

    // Ref para rastrear por cuál chat ya se solicitó el historial (evita refetch en re-renders)
    const historyRequestedForChat = useRef(null);

    const activeChatIdRef = useRef(null);
    const activeChatPhoneRef = useRef(null);
    activeChatIdRef.current = selectedChat?.id || null;
    activeChatPhoneRef.current = selectedChat?.phone || null;

    // Sincronizar formulario CRM y Resumen IA cuando cambia el chat activo (Vinculación EXCLUSIVA por DNI)
    useEffect(() => {
        if (selectedChat?.id) {
            const isNewChat = lastChatIdRef.current !== selectedChat.id;
            lastChatIdRef.current = selectedChat.id;

            if (isNewChat) {
                // Activar pantalla de carga y purgar inmediatamente los datos del paciente anterior
                setIsSidebarLoading(true);
                setIsGeneratingSummary(false);
                setPatientHistory(null);
                setAiSummaryData(null);
                setAssociatedPatients([]);
            }

            const initialDni = (selectedChat.customFields?.dni && selectedChat.customFields?.dni !== 'A verificar') ? selectedChat.customFields?.dni : '';
            const initialNombre = selectedChat.customFields?.pacienteNombre || selectedChat.contactName || '';

            setCrmForm({
                dni: initialDni,
                pacienteNombre: initialNombre,
                obraSocial: (selectedChat.customFields?.obraSocial && selectedChat.customFields?.obraSocial !== 'A consultar') ? selectedChat.customFields?.obraSocial : '',
                fechaNacimiento: selectedChat.customFields?.fechaNacimiento && selectedChat.customFields?.fechaNacimiento !== 'No informada' ? selectedChat.customFields?.fechaNacimiento : '',
                email: (selectedChat.customFields?.email && selectedChat.customFields?.email !== 'No informado') ? selectedChat.customFields?.email : '',
                departamento: selectedChat.customFields?.departamento || 'San Juan',
                motivoConsulta: selectedChat.customFields?.motivoConsulta || selectedChat.customFields?.turnosDiaHora || '',
                notas: selectedChat.customFields?.notas || ''
            });
            setIsEditingCrm(false);
            setAiSummaryData(selectedChat.aiSummary || null);
            setThirdPartyError('');
            setThirdPartyDniInput('');
            setIsSearchingThirdParty(false);

            // Temporizador suave para finalizar la animación de carga clínica
            const minTimer = setTimeout(() => {
                setIsSidebarLoading(false);
            }, 380);

            // Si ya tiene un DNI específico pero faltan datos esenciales (fecha de nacimiento, email), resolver en background con SALUS
            const currentFechaNac = selectedChat.customFields?.fechaNacimiento;
            const currentEmail = selectedChat.customFields?.email;
            const needsLookup = initialDni && (!currentFechaNac || currentFechaNac === 'No informada' || !currentEmail || currentEmail === 'No informado');

            if (needsLookup) {
                lookupPatientFromSalus(initialDni).then(found => {
                    if (found && String(found.dni) === String(initialDni)) {
                        const birth = found.fecha_nacimiento || '';
                        const formattedBirth = birth.includes('/') ? birth : (birth.includes('-') ? `${birth.split('-')[2]}/${birth.split('-')[1]}/${birth.split('-')[0]}` : birth);

                        setCrmForm(prev => {
                            if (String(prev.dni) !== String(initialDni)) return prev;
                            return {
                                ...prev,
                                obraSocial: prev.obraSocial && prev.obraSocial !== 'A consultar' ? prev.obraSocial : (found.coseguro || ''),
                                fechaNacimiento: prev.fechaNacimiento && prev.fechaNacimiento !== 'No informada' ? prev.fechaNacimiento : formattedBirth,
                                email: prev.email && prev.email !== 'No informado' ? prev.email : (found.email || ''),
                                departamento: prev.departamento || found.centro || 'San Juan'
                            };
                        });
                        if (selectedChat.customFields && String(selectedChat.customFields.dni) === String(initialDni)) {
                            if (found.nhc) selectedChat.customFields.nhc = found.nhc;
                            if (found.coseguro) selectedChat.customFields.obraSocial = found.coseguro;
                            if (formattedBirth) selectedChat.customFields.fechaNacimiento = formattedBirth;
                            if (found.email) selectedChat.customFields.email = found.email;
                            selectedChat.customFields.esPacienteExistente = true;
                        }
                    }
                }).catch(() => { }).finally(() => {
                    setIsSidebarLoading(false);
                });
            }

            setReplyingToMessage(null);
            return () => clearTimeout(minTimer);
        } else {
            setReplyingToMessage(null);
            setIsSidebarLoading(false);
            setPatientHistory(null);
            setAiSummaryData(null);
            setAssociatedPatients([]);
        }
    }, [selectedChat?.id]);

    // Cargar pacientes asociados al número de teléfono en segundo plano (Grupo Familiar)
    const autoMatchedChatPhoneRef = useRef(new Set());
    const activePhoneRef = useRef('');
    const associatedPatientsPhoneRef = useRef('');

    const loadAssociatedPatients = async (phone, force = false) => {
        const reqPhone = normalizeArgentinePhone(phone || '');
        if (!reqPhone) {
            associatedPatientsPhoneRef.current = '';
            setAssociatedPatients([]);
            return;
        }
        // Limpiar de inmediato si cambiamos de teléfono para evitar cruce con el chat anterior
        if (associatedPatientsPhoneRef.current !== reqPhone) {
            associatedPatientsPhoneRef.current = '';
            setAssociatedPatients([]);
        }
        setIsLoadingAssociated(true);
        try {
            const list = await getAssociatedPatientsByPhone(phone, force);
            // Guarda anti-race-condition: descartar respuesta si el agente ya cambió a otro chat
            if (normalizeArgentinePhone(activePhoneRef.current || '') !== reqPhone) {
                return;
            }
            const safeList = list || [];
            associatedPatientsPhoneRef.current = reqPhone;
            setAssociatedPatients(safeList);
            // Si hay más de 1 contacto asociado al teléfono, expandir automáticamente el panel de asociados
            if (safeList.length > 1) {
                setShowAssociatedDrawer(true);
            }
        } catch (err) {
            console.error('Error al cargar pacientes asociados:', err);
            if (normalizeArgentinePhone(activePhoneRef.current || '') === reqPhone) {
                associatedPatientsPhoneRef.current = '';
                setAssociatedPatients([]);
            }
        } finally {
            setIsLoadingAssociated(false);
        }
    };

    useEffect(() => {
        activePhoneRef.current = selectedChat?.phone || '';
        if (selectedChat?.phone) {
            loadAssociatedPatients(selectedChat.phone);
        } else {
            associatedPatientsPhoneRef.current = '';
            setAssociatedPatients([]);
        }
    }, [selectedChat?.phone, selectedChat?.id]);

    // Auto-asociar el paciente correcto según lo escrito en el chat cuando el teléfono tiene varios contactos en SALUS
    useEffect(() => {
        if (!selectedChat?.phone || !Array.isArray(associatedPatients) || associatedPatients.length <= 1) return;
        const currentNormPhone = normalizeArgentinePhone(selectedChat.phone || '');
        // GUARDA CRÍTICA ANTI-CRUCE: nunca evaluar associatedPatients si pertenecen al chat anterior
        if (!currentNormPhone || associatedPatientsPhoneRef.current !== currentNormPhone) return;
        const msgs = Array.isArray(selectedChat.messages) ? selectedChat.messages : [];
        if (msgs.length === 0) return;

        // Tomar los últimos mensajes del paciente en la sesión actual (hasta 15 mensajes recientes)
        const recentPatientMsgs = msgs
            .filter(m => m.sender === 'patient' || m.direction === 'inbound')
            .slice(-15);
        if (recentPatientMsgs.length === 0) return;

        const combinedPatientText = recentPatientMsgs
            .map(m => `${m.text || m.content || ''} ${m.caption || ''} ${m.orderAnalysis?.estudioDetectado || ''}`)
            .join(' \n ');
        const normText = combinedPatientText
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '');

        // 1. Buscar coincidencia exacta de DNI escrito por el paciente en el chat
        let matchedByChat = null;
        for (let i = recentPatientMsgs.length - 1; i >= 0; i--) {
            const rawMsg = String(recentPatientMsgs[i].text || recentPatientMsgs[i].content || '');
            const dniMatches = rawMsg.match(/\b(\d{1,2}\.?\d{3}\.?\d{3}|\d{7,8})\b/g) || [];
            for (const cand of dniMatches) {
                const cleanDni = cand.replace(/\D/g, '');
                const found = associatedPatients.find(p => String(p.dni || '').replace(/\D/g, '') === cleanDni);
                if (found) {
                    matchedByChat = { patient: found, reason: `DNI ${cleanDni} indicado en el chat` };
                    break;
                }
            }
            if (matchedByChat) break;
        }

        // 2. Si no hubo DNI explícito de un asociado, buscar por nombre del paciente escrito en el chat
        if (!matchedByChat) {
            for (const p of associatedPatients) {
                const pTokens = String(p.nombre || '')
                    .toLowerCase()
                    .normalize('NFD')
                    .replace(/[\u0300-\u036f]/g, '')
                    .replace(/[,._-]/g, ' ')
                    .split(/\s+/)
                    .filter(t => t.length >= 3);
                const matchedTokens = pTokens.filter(t => normText.includes(t));
                if (matchedTokens.length >= 2 || (pTokens.length > 0 && normText.includes(pTokens[pTokens.length - 1]) && matchedTokens.length >= 1)) {
                    matchedByChat = { patient: p, reason: `Nombre "${p.nombre}" mencionado en el chat` };
                    break;
                }
            }
        }

        // 3. Si pide estudios ginecológicos/mamarios ("mamografía", "transvaginal", "ecografía mamaria") y el titular activo es masculino
        if (!matchedByChat) {
            const isFemaleStudy = /\b(mamograf\w*|ecograf\w*\s+mamari\w*|eco\s+mamari\w*|transvaginal\w*|ginecolog\w*|obstetric\w*|papanicolaou|pap\b|colposcop\w*|control\s+embarazo|para\s+mi\s+esposa|para\s+mi\s+mujer|para\s+mi\s+mama|para\s+mi\s+madre)\b/i.test(normText);
            if (isFemaleStudy) {
                const femaleCandidates = associatedPatients.filter(p => {
                    // Excluir menores de 14 años para estudios ginecológicos/mamarios
                    const edadNum = Number(p.edad);
                    if (Number.isFinite(edadNum) && edadNum > 0 && edadNum < 14) return false;
                    const sx = String(p.sexo || '').toUpperCase();
                    if (sx === 'F' || sx === 'FEMENINO' || sx === 'MUJER') return true;
                    const words = String(p.nombre || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/,/g, ' ').trim().split(/\s+/);
                    const givenNames = words.slice(1);
                    return givenNames.some(w => /^(analia|veronica|maria|laura|carolina|valeria|natalia|romina|silvina|andrea|claudia|patricia|gabriela|daniela|florencia|camila|lucia|martina|sofia|valentina|paula|julieta|micaela|agustina|rocio|belen|cecilia|marcela|monica|adriana|viviana|sandra| Karina|lorena|vane|vanesa|yesica|jessica|noelia|nadia|cintia|cynthia|melisa|mariana|liliana|graciela|marta|rosa|carmen|ana|juana|elena|alicia|beatriz|silvia|susana|norma|miriam|ester|estela|gladys|nora|olga|irma|nelida|blanca|celia|dora|elsa|eva|hilda|ines|irene|julia|lidia|luisa|mabel|margarita|mirta|nelly|raquel|sara|teresa|victoria|zulma)$/i.test(w));
                });
                if (femaleCandidates.length === 1) {
                    matchedByChat = { patient: femaleCandidates[0], reason: 'Estudios ginecológicos/mamarios detectados en el chat' };
                }
            }
        }

        if (matchedByChat && matchedByChat.patient) {
            const target = matchedByChat.patient;
            const currentActiveDni = String(crmForm.dni || selectedChat?.customFields?.dni || '').replace(/\D/g, '');
            const targetDni = String(target.dni || '').replace(/\D/g, '');
            const matchKey = `${selectedChat.id}_${targetDni}`;

            if (targetDni && targetDni !== currentActiveDni && !autoMatchedChatPhoneRef.current.has(matchKey)) {
                autoMatchedChatPhoneRef.current.add(matchKey);
                handleSelectAssociatedPatient(target, {
                    keepDrawerOpen: true,
                    autoReason: matchedByChat.reason
                });
            }
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [associatedPatients, selectedChat?.id, selectedChat?.messages?.length]);

    // Rastrear en tiempo real qué conversación está mirando este agente ("El Ojito")
    useEffect(() => {
        if (selectedChat?.id) {
            presenceTrackerRef.current?.trackChat(selectedChat.id, selectedChat.phone);
        } else {
            presenceTrackerRef.current?.untrackChat();
        }
    }, [selectedChat?.id, selectedChat?.phone]);

    // Sincronizar catálogo de respuestas rápidas de Contact Center para el operador activo
    useEffect(() => {
        syncQuickRepliesFromDb(currentAgentId).then(list => {
            if (list && list.length > 0) setQuickRepliesList(list);
        }).catch(() => { });
    }, [currentAgentId]);

    const failedSummaryPhonesRef = useRef(new Set());

    // Mantener sincronizado aiSummaryData si llega actualización por Realtime del MISMO chat activo
    useEffect(() => {
        if (selectedChat?.id && selectedChat?.aiSummary && activeChatIdRef.current === selectedChat.id) {
            setAiSummaryData(selectedChat.aiSummary);
        }
    }, [selectedChat?.id, selectedChat?.aiSummary]);

    const handleRunAiSummary = async (isAuto = false) => {
        if (!selectedChat?.phone || isGeneratingSummary) return;
        const requestChatId = selectedChat.id;
        const phone = selectedChat.phone;
        if (isAuto && failedSummaryPhonesRef.current.has(phone)) return;
        if (!isAuto) failedSummaryPhonesRef.current.delete(phone);

        try {
            setIsGeneratingSummary(true);
            const timeoutPromise = new Promise((_, reject) =>
                setTimeout(() => reject(new Error('Tiempo de espera agotado al generar resumen IA')), 12000)
            );
            const summary = await Promise.race([
                generateChatAiSummary(phone, { force: !isAuto }),
                timeoutPromise
            ]);
            if (summary) {
                // Persistir siempre en el chat correspondiente dentro de la lista (nunca en otro chat)
                setChats(prev => prev.map(c => (c.id === requestChatId || c.phone === phone) ? { ...c, aiSummary: summary } : c));

                // BLINDAJE ANTI-RACE CONDITION: solo pintar en pantalla si el agente SIGUE viendo este mismo chat
                if (activeChatIdRef.current === requestChatId && activeChatPhoneRef.current === phone) {
                    setAiSummaryData(summary);
                    // Autocompletar datos del paciente en el formulario si están vacíos
                    if (summary.datos_paciente) {
                        setCrmForm(prev => ({
                            ...prev,
                            dni: prev.dni || summary.datos_paciente.dni || '',
                            pacienteNombre: prev.pacienteNombre || summary.datos_paciente.nombre_completo || '',
                            obraSocial: prev.obraSocial || summary.datos_paciente.obra_social || '',
                            fechaNacimiento: prev.fechaNacimiento || summary.datos_paciente.fecha_nacimiento || '',
                            departamento: prev.departamento || summary.datos_paciente.departamento || 'San Juan'
                        }));
                    }
                }
            }
        } catch (err) {
            if (isAuto) {
                failedSummaryPhonesRef.current.add(phone);
                console.warn('[auto-ai-summary] Resumen IA omitido temporalmente (se puede reintentar manualmente):', err?.message || err);
            } else if (activeChatIdRef.current === requestChatId) {
                alert('No se pudo generar el resumen IA: ' + (err.message || 'Error'));
            }
        } finally {
            if (activeChatIdRef.current === requestChatId) {
                setIsGeneratingSummary(false);
            }
        }
    };

    // Auto-generar Resumen IA automáticamente tras cada mensaje entrante del paciente
    const lastMsgInChat = selectedChat?.messages && selectedChat.messages.length > 0
        ? selectedChat.messages[selectedChat.messages.length - 1]
        : null;
    const lastMsgId = lastMsgInChat?.id || lastMsgInChat?.realId;
    const lastMsgSender = lastMsgInChat?.sender || (lastMsgInChat?.direction === 'incoming' ? 'patient' : 'agent');

    const lastAiSummaryTimeRef = useRef({});

    useEffect(() => {
        if (!selectedChat?.phone || !lastMsgInChat) return;

        // 1. NUNCA disparar resumen automático mientras el paciente está interactuando con el Bot o si el chat está cerrado
        const isChatInBot = selectedChat.status === 'bot' || (selectedChat.botActive && !selectedChat.assignedTo && selectedChat.status !== 'sin_asignar');
        if (isChatInBot || isClosedOrArchived(selectedChat)) return;

        // 2. Solo cuando el último mensaje es del paciente y contiene información real (no un simple "hola", "gracias" o número de menú)
        if (lastMsgSender === 'patient') {
            const msgText = String(lastMsgInChat.text || lastMsgInChat.content || '').trim();
            const isTrivialMsg = msgText.length < 4 || /^(hola+|buen\s*d[ií]a|buenas(\s+tardes|\s+noches)?|gracias|muchas\s+gracias|ok+|dale|s[ií]+|no+|[1-9])[!.,\s]*$/i.test(msgText);
            if (isTrivialMsg) return;

            const phone = selectedChat.phone;
            const lastRun = lastAiSummaryTimeRef.current[phone] || 0;
            const cooldownPassed = (Date.now() - lastRun) > 180000;

            const existingSummary = aiSummaryData || selectedChat.aiSummary;
            const alreadySummarizedMsgId = existingSummary?.last_summarized_msg_id;
            const currentRealId = lastMsgInChat.realId ? String(lastMsgInChat.realId) : null;
            if (alreadySummarizedMsgId && currentRealId && String(alreadySummarizedMsgId) === currentRealId) {
                return;
            }

            const summaryTs = existingSummary?.generated_at ? new Date(existingSummary.generated_at).getTime() : 0;
            const lastMsgTs = new Date(lastMsgInChat.created_at || Date.now()).getTime();
            const summaryIsStale = !existingSummary?.resumen_solicitud || (summaryTs && lastMsgTs > summaryTs);

            if (!cooldownPassed || !summaryIsStale) {
                return;
            }

            // DEBOUNCE DE FIN DE ESCRITURA (15 SEGUNDOS):
            // Si el paciente envía varios mensajes seguidos, cada nuevo mensaje limpia el timer anterior
            // y reinicia la espera. Recién cuando el paciente deja de escribir por 15 segundos continuos,
            // se ejecuta una única llamada a la IA con todo el pedido completo.
            const IDLE_TYPING_DEBOUNCE_MS = 15000;
            const timer = setTimeout(() => {
                lastAiSummaryTimeRef.current[phone] = Date.now();
                console.log('[auto-ai-summary] 🎯 Paciente dejó de escribir (15s de silencio). Ejecutando Resumen IA consolidado...');
                handleRunAiSummary(true);
            }, IDLE_TYPING_DEBOUNCE_MS);
            return () => clearTimeout(timer);
        }
    }, [lastMsgId, lastMsgSender, selectedChat?.phone, selectedChat?.status, selectedChat?.botActive]);

    const handleConfirmTransfer = async () => {
        if (!confirmTransferAgent || !selectedChat?.id) return;
        setIsTransferring(true);
        try {
            const fromAgentName = activeAgent?.name || currentUser?.nombre || 'Agente';
            const toAgentName = confirmTransferAgent.fullName || confirmTransferAgent.name;
            const noteText = transferNote.trim()
                ? `🔄 [Pase de Guardia / Transferencia a ${toAgentName}]: ${transferNote.trim()}`
                : `🔄 [Pase de Guardia / Fin de Turno]: Conversación transferida por fin de turno de ${fromAgentName} a ${toAgentName}.`;

            // Registrar nota interna obligatoria en la conversación (no se envía a WhatsApp)
            if (onSendMessage) {
                await onSendMessage(selectedChat.id, noteText, true);
            }
            if (onTransferChat) {
                onTransferChat(selectedChat.id, confirmTransferAgent.id);
            }
            showToast(`Conversación transferida a ${toAgentName} y registrada en auditoría`, 'success');
            setConfirmTransferAgent(null);
            setTransferNote('');
        } catch (err) {
            console.error('Error al transferir chat:', err);
            showToast('Error al transferir: ' + (err.message || 'Error'), 'error');
        } finally {
            setIsTransferring(false);
        }
    };

    // Liberación individual de chat con auditoría automática de cambio de turno
    const handleUnassignWithAudit = async () => {
        if (!selectedChat?.id) return;
        try {
            const agentName = activeAgent?.name || currentUser?.nombre || 'Agente';
            const noteText = `🔓 [Pase de Guardia / Liberación]: ${agentName} liberó la conversación a la cola general (Sin Asignar) por cambio de turno / fin de jornada.`;
            if (onSendMessage) {
                await onSendMessage(selectedChat.id, noteText, true);
            }
            if (onUnassignChat) {
                onUnassignChat(selectedChat.id);
            }
            showToast('Conversación liberada a la cola general y registrada en auditoría.', 'info');
        } catch (err) {
            console.error('Error al liberar chat:', err);
            if (onUnassignChat) onUnassignChat(selectedChat.id);
        }
    };

    // Ejecución del Pase de Guardia Masivo (Traspaso de todos los chats asignados a la agente al irse)
    const handleConfirmHandover = async () => {
        const chatsToHandover = myAssignedChats.map(c => c.id);
        if (!chatsToHandover.length) {
            showToast('No tienes conversaciones activas para traspasar.', 'info');
            setHandoverModalOpen(false);
            return;
        }

        setIsExecutingHandover(true);
        try {
            if (onBulkTransferChats) {
                await onBulkTransferChats(chatsToHandover, handoverTargetAgent, handoverNote.trim());
            }

            setHandoverModalOpen(false);
            setHandoverNote('');
            showToast(`Pase de guardia completado con éxito (${chatsToHandover.length} conversaciones registradas).`, 'success');

            if (typeof onReloadChats === 'function') {
                onReloadChats();
            }
        } catch (err) {
            console.error('Error en Pase de Guardia:', err);
            showToast('Error en Pase de Guardia: ' + (err.message || 'Error'), 'error');
        } finally {
            setIsExecutingHandover(false);
        }
    };


    // Helper para fusionar y ordenar cronológicamente mensajes sin duplicados, preservando metadatos enriquecidos (citas, reacciones, IA)
    const mergeAndSortMessages = useCallback((listA = [], listB = []) => {
        const combined = [...(Array.isArray(listA) ? listA : []), ...(Array.isArray(listB) ? listB : [])];
        if (combined.length <= 1) return combined;
        const indexByRealId = new Map();
        const indexById = new Map();
        const unique = [];

        const mergeEnriched = (prev, incoming) => ({
            ...prev,
            ...incoming,
            quotedMessage: incoming.quotedMessage || prev.quotedMessage || incoming.rawPayload?.quoted_message || prev.rawPayload?.quoted_message || null,
            reactions: (Array.isArray(incoming.reactions) && incoming.reactions.length > 0)
                ? incoming.reactions
                : (prev.reactions || []),
            isDeleted: Boolean(incoming.isDeleted || prev.isDeleted),
            orderAnalysis: incoming.orderAnalysis || prev.orderAnalysis || null,
            audioTranscription: incoming.audioTranscription || prev.audioTranscription || null,
            audioUnderstanding: incoming.audioUnderstanding || prev.audioUnderstanding || null,
            fileName: incoming.fileName || prev.fileName || null,
            rawPayload: (prev.rawPayload || incoming.rawPayload)
                ? {
                    ...(prev.rawPayload || {}),
                    ...(incoming.rawPayload || {}),
                    quoted_message: incoming.rawPayload?.quoted_message || prev.rawPayload?.quoted_message || incoming.quotedMessage || prev.quotedMessage || undefined
                }
                : null
        });

        for (const m of combined) {
            if (!m) continue;
            const rId = m.realId ? String(m.realId) : null;
            const mId = m.id ? String(m.id) : null;
            const existingIdx = (rId && indexByRealId.has(rId))
                ? indexByRealId.get(rId)
                : ((mId && indexById.has(mId)) ? indexById.get(mId) : -1);

            if (existingIdx >= 0) {
                unique[existingIdx] = mergeEnriched(unique[existingIdx], m);
                if (rId) indexByRealId.set(rId, existingIdx);
                if (mId) indexById.set(mId, existingIdx);
                continue;
            }

            const newIdx = unique.length;
            unique.push(m);
            if (rId) indexByRealId.set(rId, newIdx);
            if (mId) indexById.set(mId, newIdx);
        }
        return unique.sort((a, b) => {
            const ta = a.created_at ? new Date(a.created_at).getTime() : 0;
            const tb = b.created_at ? new Date(b.created_at).getTime() : 0;
            return ta - tb;
        });
    }, []);

    // Posicionar instantáneamente el scroll en el último mensaje (abajo del todo)
    const scrollToBottomInstant = useCallback(() => {
        const scrollNow = () => {
            const el = messagesContainerRef.current;
            if (el) {
                el.scrollTop = el.scrollHeight;
            } else {
                messagesEndRef.current?.scrollIntoView({ behavior: 'auto', block: 'end' });
            }
        };
        scrollNow();
        if (typeof window !== 'undefined' && window.requestAnimationFrame) {
            window.requestAnimationFrame(scrollNow);
        }
        setTimeout(scrollNow, 50);
        setTimeout(scrollNow, 160);
    }, []);

    // Detectar si el usuario está cerca del final del chat para no interrumpir la lectura al scrollear hacia arriba
    const handleMessagesScroll = useCallback((e) => {
        const el = e.currentTarget;
        if (!el) return;
        const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
        isUserNearBottomRef.current = distanceFromBottom <= 120;
    }, []);

    // Carga AUTOMÁTICA del historial completo del chat seleccionado al abrirlo
    // Siempre consulta los últimos 150 mensajes del teléfono si aún no se cargó su historial completo,
    // evitando que el lote global de 1000 mensajes trunque conversaciones con >= 10 mensajes hoy.
    useEffect(() => {
        if (!selectedChat?.phone) return;
        const normPhone = normalizeArgentinePhone(selectedChat.phone) || selectedChat.phone;
        const isSwitchingChat = selectedChat?.id !== lastScrolledChatIdRef.current;
        if (isSwitchingChat) {
            isUserNearBottomRef.current = true;
        }

        if (fullHistoryLoadedPhonesRef.current.has(normPhone)) {
            setNoMoreOlder(Boolean(noMoreOlderByPhoneRef.current.get(normPhone)));
            if (isSwitchingChat || isUserNearBottomRef.current) {
                scrollToBottomInstant();
            }
            return;
        }

        let isCancelled = false;
        const INITIAL_HISTORY_LIMIT = 150;
        const hasInitialMessages = Array.isArray(selectedChat.messages) && selectedChat.messages.length > 0;
        if (!hasInitialMessages) {
            setLoadingChatMessages(true);
        }
        setNoMoreOlder(false);

        fetchOlderMessagesForPhone(selectedChat.phone, null, INITIAL_HISTORY_LIMIT)
            .then(msgs => {
                if (isCancelled) return;
                if (Array.isArray(msgs) && msgs.length > 0) {
                    const merged = mergeAndSortMessages(msgs, selectedChat.messages || []);
                    selectedChat.messages = merged;
                    setLoadedMessagesByPhone(prev => ({ ...prev, [normPhone]: merged }));
                    fullHistoryLoadedPhonesRef.current.add(normPhone);
                    const reachedEnd = msgs.length < INITIAL_HISTORY_LIMIT;
                    noMoreOlderByPhoneRef.current.set(normPhone, reachedEnd);
                    setNoMoreOlder(reachedEnd);
                    setForceUpdate(n => n + 1);
                    // Al terminar de inyectar el historial inicial, posicionar abajo solo si el usuario no scrolleó arriba
                    if (isUserNearBottomRef.current) {
                        scrollToBottomInstant();
                    }
                } else if (Array.isArray(msgs) && msgs.length === 0) {
                    if (!selectedChat.messages || selectedChat.messages.length === 0) {
                        selectedChat.messages = [];
                    }
                    fullHistoryLoadedPhonesRef.current.add(normPhone);
                    noMoreOlderByPhoneRef.current.set(normPhone, true);
                    setNoMoreOlder(true);
                    if (isUserNearBottomRef.current) {
                        scrollToBottomInstant();
                    }
                }
            })
            .catch(err => {
                console.error('[ContactCenter] Error al auto-cargar mensajes del chat (preservando estado):', err);
            })
            .finally(() => {
                if (!isCancelled) {
                    setLoadingChatMessages(false);
                    if (isUserNearBottomRef.current) {
                        scrollToBottomInstant();
                    }
                }
            });

        return () => {
            isCancelled = true;
        };
    }, [selectedChat?.id, selectedChat?.phone, mergeAndSortMessages, scrollToBottomInstant]);

    const handleLoadOlderMessages = async () => {
        if (!selectedChat?.phone || loadingOlder) return;
        const normPhone = normalizeArgentinePhone(selectedChat.phone) || selectedChat.phone;
        const msgs = mergeAndSortMessages(loadedMessagesByPhone[normPhone] || [], selectedChat.messages || []);
        const oldest = msgs[0];
        const beforeIso = oldest?.created_at || null;
        const PAGE_LIMIT = 100;
        const containerEl = messagesContainerRef.current;
        const prevScrollHeight = containerEl ? containerEl.scrollHeight : 0;
        const prevScrollTop = containerEl ? containerEl.scrollTop : 0;

        setLoadingOlder(true);
        try {
            const older = await fetchOlderMessagesForPhone(selectedChat.phone, beforeIso, PAGE_LIMIT);
            if (Array.isArray(older) && older.length > 0) {
                const existingIds = new Set(msgs.map(m => String(m.realId || m.id || '')));
                const uniqueNewOlder = older.filter(m => !existingIds.has(String(m.realId || '')) && !existingIds.has(String(m.id || '')));
                if (uniqueNewOlder.length === 0) {
                    noMoreOlderByPhoneRef.current.set(normPhone, true);
                    setNoMoreOlder(true);
                } else {
                    const merged = mergeAndSortMessages(uniqueNewOlder, msgs);
                    selectedChat.messages = merged;
                    setLoadedMessagesByPhone(prev => ({ ...prev, [normPhone]: merged }));
                    setVisibleMessageCount(c => Math.max(c + uniqueNewOlder.length, merged.length));
                    if (older.length < PAGE_LIMIT) {
                        noMoreOlderByPhoneRef.current.set(normPhone, true);
                        setNoMoreOlder(true);
                    }
                    setForceUpdate(n => n + 1);
                    // Mantener la posición visual exacta al hacer scroll hacia arriba
                    setTimeout(() => {
                        const el = messagesContainerRef.current;
                        if (el && prevScrollHeight > 0) {
                            el.scrollTop = Math.max(0, el.scrollHeight - prevScrollHeight + prevScrollTop);
                        }
                    }, 20);
                }
            } else if (Array.isArray(older) && older.length === 0) {
                noMoreOlderByPhoneRef.current.set(normPhone, true);
                setNoMoreOlder(true);
            }
        } catch (err) {
            console.error('Error cargando mensajes anteriores:', err);
        } finally {
            setLoadingOlder(false);
        }
    };

    // Control de desplazamiento y sincronización OnLive en memoria:
    // Mantener loadedMessagesByPhone sincronizado con nuevos mensajes entrantes/salientes y metadatos enriquecidos (citas, reacciones, transcripciones)
    useEffect(() => {
        if (selectedChat?.phone && Array.isArray(selectedChat.messages) && selectedChat.messages.length > 0) {
            const normPhone = normalizeArgentinePhone(selectedChat.phone) || selectedChat.phone;
            setLoadedMessagesByPhone(prev => {
                const existing = prev[normPhone];
                if (!existing || existing.length === 0) return prev;
                const merged = mergeAndSortMessages(existing, selectedChat.messages);
                if (merged.length === existing.length) {
                    const hasMetadataDiff = merged.some((m, i) => {
                        const ex = existing[i];
                        if (!ex || ex.id !== m.id) return true;
                        if (Boolean(m.quotedMessage) !== Boolean(ex.quotedMessage)) return true;
                        if ((m.reactions?.length || 0) !== (ex.reactions?.length || 0)) return true;
                        if (Boolean(m.isDeleted) !== Boolean(ex.isDeleted)) return true;
                        if (Boolean(m.orderAnalysis) !== Boolean(ex.orderAnalysis)) return true;
                        if (Boolean(m.audioTranscription) !== Boolean(ex.audioTranscription)) return true;
                        return false;
                    });
                    if (!hasMetadataDiff) return prev;
                }
                return { ...prev, [normPhone]: merged };
            });
        }

        const currentChatId = selectedChat?.id || null;
        const chatChanged = currentChatId !== lastScrolledChatIdRef.current;
        const currentLastId = lastMsgId ? String(lastMsgId) : null;
        const msgChanged = Boolean(currentLastId) && currentLastId !== lastScrolledMsgIdRef.current;

        if (chatChanged) {
            lastScrolledChatIdRef.current = currentChatId;
            lastScrolledMsgIdRef.current = currentLastId;
            isUserNearBottomRef.current = true;
            scrollToBottomInstant();
        } else if (msgChanged) {
            lastScrolledMsgIdRef.current = currentLastId;
            // Solo bajar automáticamente si el operador está cerca del final (no interrumpir si subió a leer mensajes anteriores)
            if (isUserNearBottomRef.current) {
                scrollToBottomInstant();
            }
        }
    }, [selectedChat?.id, lastMsgId, selectedChat?.messages, mergeAndSortMessages, scrollToBottomInstant]);

    // =========================================================================
    // HISTORIAL 360° — CARGA LAZY BAJO DEMANDA
    // Se ejecuta SOLO cuando la agente abre la pestaña "Historial" (activeDetailTab === 'historial').
    // Antes se cargaba automáticamente al cambiar de chat, lo que disparaba queries pesadas
    // a salus_visitas, consultas_guardia, altas_administrativas y laboratorios en CADA cambio de chat,
    // aunque la agente nunca abriera la pestaña. Eso generaba los 500 errors bajo carga.
    // =========================================================================
    useEffect(() => {
        // Solo disparar si la pestaña activa es 'historial'
        if (activeDetailTab !== 'historial') return;

        const targetDni = (crmForm.dni || selectedChat?.customFields?.dni || '').replace(/\D/g, '');
        const targetNhc = selectedChat?.customFields?.nhc || '';
        const targetNombre = crmForm.pacienteNombre || selectedChat?.contactName || '';
        const chatId = selectedChat?.id;

        // Sin identificadores válidos: no buscar
        if (!chatId || (targetDni.length < 6 && !targetNhc)) {
            setPatientHistory(null);
            return;
        }

        // Revisar caché primero (evita refetch para el mismo paciente)
        const cacheKey = targetNhc ? `nhc_${targetNhc}` : `dni_${targetDni}`;
        if (patientHistoryCache.current[cacheKey]) {
            setPatientHistory(patientHistoryCache.current[cacheKey]);
            setLoadingHistory(false);
            return;
        }

        // Evitar refetch si ya se solicitó para este chat (ej: agente cierra y reabre la pestaña)
        if (historyRequestedForChat.current === `${chatId}_${cacheKey}`) return;
        historyRequestedForChat.current = `${chatId}_${cacheKey}`;

        setLoadingHistory(true);
        fetchPacienteDetalle({
            dni: targetDni || null,
            nhc: targetNhc || null,
            telefono: null,
            nombre: targetNombre
        })
            .then(det => {
                if (det) {
                    patientHistoryCache.current[cacheKey] = det;
                    if (det.dni) patientHistoryCache.current[`dni_${det.dni}`] = det;
                    if (det.nhc) patientHistoryCache.current[`nhc_${det.nhc}`] = det;
                }
                setPatientHistory(det);
                // Si encontramos NHC o DNI en el historial y no estaban en crmForm, enriquecer ficha
                if (det?.nhc && !crmForm.dni && det.dni) {
                    setCrmForm(prev => ({ ...prev, dni: det.dni }));
                }
            })
            .catch(err => {
                console.warn('[historial-lazy] Error al cargar historial 360°:', err);
                historyRequestedForChat.current = null; // Permitir reintento ante error
            })
            .finally(() => setLoadingHistory(false));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [activeDetailTab, selectedChat?.id, crmForm.dni]);

    // Limpiar el tracking al cambiar de chat para que se pueda recargar si vuelve al mismo
    useEffect(() => {
        historyRequestedForChat.current = null;
        setPatientHistory(null);
    }, [selectedChat?.id]);

    // Recargar historial clínico 360° desde SALUS / Supabase bajo demanda
    const handleRefreshPatientHistory = (force = true) => {
        const targetNhc = selectedChat?.nhc || crmForm.nhc;
        const targetDni = (crmForm.dni || selectedChat?.dni || '').replace(/\D/g, '');
        const targetNombre = crmForm.nombreCompleto || selectedChat?.contactName || '';
        if (!targetNhc && !targetDni) {
            showToast('No hay DNI o NHC para consultar en SALUS.', 'warning');
            return;
        }

        const cacheKey = targetNhc ? `nhc_${targetNhc}` : `dni_${targetDni}`;
        if (force) {
            delete patientHistoryCache.current[cacheKey];
            if (targetDni) delete patientHistoryCache.current[`dni_${targetDni}`];
            if (targetNhc) delete patientHistoryCache.current[`nhc_${targetNhc}`];
            historyRequestedForChat.current = null;
        }

        setLoadingHistory(true);
        fetchPacienteDetalle({
            dni: targetDni || null,
            nhc: targetNhc || null,
            telefono: null,
            nombre: targetNombre
        })
            .then(det => {
                if (det) {
                    patientHistoryCache.current[cacheKey] = det;
                    if (det.dni) patientHistoryCache.current[`dni_${det.dni}`] = det;
                    if (det.nhc) patientHistoryCache.current[`nhc_${det.nhc}`] = det;
                }
                setPatientHistory(det);
                showToast('Historial clínico actualizado desde SALUS.', 'success');
            })
            .catch(err => {
                console.warn('[historial-lazy] Error al actualizar historial:', err);
                showToast('Error al actualizar historial.', 'error');
            })
            .finally(() => setLoadingHistory(false));
    };

    // Búsqueda en Padrón SALUS (EXCLUSIVA por DNI o NHC)
    const handleLookupSalus = async () => {
        const queryToSearch = (crmForm.dni || '').trim();
        if (!queryToSearch || queryToSearch.length < 5) {
            showToast('Ingresá al menos 5 dígitos del DNI para buscar en SALUS', 'warning');
            return;
        }
        setIsSearchingSalus(true);
        try {
            const found = await lookupPatientFromSalus(queryToSearch);
            if (found) {
                setCrmForm(prev => ({
                    ...prev,
                    dni: found.dni || prev.dni,
                    pacienteNombre: found.nombre || prev.pacienteNombre,
                    obraSocial: found.coseguro || prev.obraSocial,
                    email: found.email || prev.email,
                    departamento: found.centro || prev.departamento,
                    notas: (prev.notas ? prev.notas + '\n' : '') + `[Padrón SALUS] NHC: ${found.nhc || 'N/A'} - Centro: ${found.centro || 'Sanatorio Argentino'}`
                }));

                if (selectedChat?.customFields) {
                    selectedChat.customFields.dni = found.dni || selectedChat.customFields.dni;
                    selectedChat.customFields.nhc = found.nhc || selectedChat.customFields.nhc;
                    selectedChat.customFields.pacienteNombre = found.nombre || selectedChat.customFields.pacienteNombre;
                    selectedChat.customFields.obraSocial = found.coseguro || selectedChat.customFields.obraSocial;
                    selectedChat.customFields.esPacienteExistente = true;
                }
                showToast(`Paciente encontrado: ${found.nombre} (DNI ${found.dni})`, 'success');
            } else {
                showToast(`No se encontró paciente en el Padrón de SALUS con el DNI ${queryToSearch}.`, 'warning');
            }
        } catch (e) {
            console.error(e);
            showToast('Error al buscar paciente en SALUS: ' + (e.message || 'Error'), 'error');
        } finally {
            setIsSearchingSalus(false);
        }
    };

    // Vincular o conmutar ficha médica a otro paciente buscando por su DNI en SALUS (gestión a nombre de terceros)
    const handleLinkThirdPartyDni = async () => {
        const queryToSearch = (thirdPartyDniInput || '').trim();
        if (!queryToSearch || queryToSearch.length < 5) {
            setThirdPartyError('Ingresá un número de DNI válido de al menos 5 dígitos para buscar en SALUS');
            return;
        }
        setThirdPartyError('');
        setIsSearchingSalus(true);
        try {
            const found = await lookupPatientFromSalus(queryToSearch);
            if (found) {
                const birth = found.fecha_nacimiento || '';
                const formattedBirth = birth.includes('/') ? birth : (birth.includes('-') ? `${birth.split('-')[2]}/${birth.split('-')[1]}/${birth.split('-')[0]}` : birth);

                const currentTitularName = selectedChat.customFields?.fichaDual?.titularNombre || selectedChat.contactName || `+${selectedChat.phone}`;

                setCrmForm(prev => ({
                    ...prev,
                    dni: found.dni || prev.dni,
                    pacienteNombre: found.nombre || prev.pacienteNombre,
                    obraSocial: found.coseguro || prev.obraSocial,
                    fechaNacimiento: formattedBirth || prev.fechaNacimiento,
                    email: found.email || prev.email,
                    departamento: found.centro || prev.departamento,
                    notas: (prev.notas ? prev.notas + '\n' : '') + `[Gestión para Tercero] Titular WhatsApp: ${currentTitularName} | Paciente a atender: ${found.nombre} (DNI ${found.dni})`
                }));

                if (selectedChat?.customFields) {
                    selectedChat.customFields.dni = found.dni || selectedChat.customFields.dni;
                    selectedChat.customFields.nhc = found.nhc || selectedChat.customFields.nhc;
                    selectedChat.customFields.pacienteNombre = found.nombre || selectedChat.customFields.pacienteNombre;
                    selectedChat.customFields.obraSocial = found.coseguro || selectedChat.customFields.obraSocial;
                    selectedChat.customFields.fechaNacimiento = formattedBirth || selectedChat.customFields.fechaNacimiento;
                    selectedChat.customFields.email = found.email || selectedChat.customFields.email;
                    selectedChat.customFields.esPacienteExistente = true;
                    selectedChat.customFields.fichaDual = {
                        esGestionTercero: true,
                        parentesco: 'Familiar',
                        titularNombre: currentTitularName,
                        titularTelefono: selectedChat.phone,
                        pacienteNombre: found.nombre,
                        pacienteDni: found.dni,
                        pacienteObraSocial: found.coseguro,
                        pacienteNhc: found.nhc
                    };
                }

                await saveCrmPatientCard({
                    phone: selectedChat.phone,
                    dni: found.dni,
                    nombreCompleto: found.nombre,
                    obraSocial: found.coseguro,
                    fechaNacimiento: formattedBirth,
                    email: found.email,
                    departamento: found.centro || 'San Juan',
                    motivoConsulta: crmForm.motivoConsulta,
                    esGestionTercero: true,
                    titularNombre: currentTitularName,
                    parentesco: 'Familiar',
                    pacienteNombre: found.nombre,
                    pacienteDni: found.dni,
                    pacienteObraSocial: found.coseguro
                });

                showToast(`Ficha Dual vinculada: Titular ${currentTitularName} ➔ Paciente ${found.nombre} (DNI ${found.dni})`, 'success');
                setIsSearchingThirdParty(false);
                setThirdPartyDniInput('');
                setThirdPartyError('');
                setActiveDualTab('paciente');

                if (typeof onReloadChats === 'function') {
                    onReloadChats();
                }
            } else {
                setThirdPartyError(`No se encontró paciente en el padrón de SALUS con el DNI ${queryToSearch}.`);
            }
        } catch (err) {
            console.error(err);
            setThirdPartyError('Error al buscar paciente en SALUS: ' + (err.message || 'Error'));
        } finally {
            setIsSearchingSalus(false);
        }
    };

    // Desvincular ficha médica del tercero y volver la atención al titular de la línea
    const handleUnlinkThirdParty = async () => {
        if (!selectedChat?.phone) return;
        const currentTitular = selectedChat.customFields?.fichaDual?.titularNombre || selectedChat.contactName || 'Titular';
        if (!window.confirm(`¿Deseas desvincular al paciente tercero y restablecer la ficha médica a nombre del titular (${currentTitular})?`)) {
            return;
        }

        setIsSearchingSalus(true);
        try {
            await unlinkThirdPartyPatient({ phone: selectedChat.phone });

            if (selectedChat.customFields) {
                delete selectedChat.customFields.fichaDual;
                selectedChat.customFields.pacienteNombre = currentTitular;
                selectedChat.customFields.dni = '';
                selectedChat.customFields.obraSocial = '';
                selectedChat.customFields.esPacienteExistente = false;
                selectedChat.contactName = currentTitular;
            }

            setCrmForm(prev => ({
                ...prev,
                pacienteNombre: currentTitular,
                dni: '',
                obraSocial: '',
                fechaNacimiento: '',
                email: '',
                notas: (prev.notas ? prev.notas + '\n' : '') + `[Desvinculación] Tercero desvinculado. Atención restablecida al titular ${currentTitular}.`
            }));

            setActiveDualTab('paciente');
            showToast(`Se desvinculó al paciente tercero. Atención restablecida a ${currentTitular}.`, 'success');

            if (typeof onReloadChats === 'function') {
                onReloadChats();
            }
        } catch (err) {
            console.error('Error al desvincular tercero:', err);
            showToast('Error al desvincular tercero: ' + (err.message || 'Error'), 'error');
        } finally {
            setIsSearchingSalus(false);
        }
    };

    // Seleccionar y conmutar ficha médica al paciente asociado / familiar elegido
    const handleSelectAssociatedPatient = async (patient, options = {}) => {
        if (!patient || !selectedChat) return;

        const birth = patient.fecha_nacimiento || '';
        const formattedBirth = birth.includes('/') ? birth : (birth.includes('-') ? `${birth.split('-')[2]}/${birth.split('-')[1]}/${birth.split('-')[0]}` : birth);
        const currentTitularName = selectedChat.customFields?.fichaDual?.titularNombre || selectedChat.contactName || `+${selectedChat.phone}`;

        // Si ya está activo exactamente este DNI
        const currentDni = crmForm.dni || selectedChat.customFields?.dni;
        if (patient.dni && currentDni && String(patient.dni) === String(currentDni)) {
            if (!options.autoReason) {
                showToast(`El paciente ${patient.nombre} ya se encuentra activo en la ficha.`, 'info');
            }
            return;
        }

        setIsSearchingSalus(true);
        try {
            const noteLine = options.autoReason
                ? `[Auto-Asociado por Chat: ${options.autoReason}] Paciente: ${patient.nombre} (DNI: ${patient.dni || 'S/D'})`
                : `[Contacto Asociado Seleccionado] Titular de línea: ${currentTitularName} | Paciente: ${patient.nombre} (DNI: ${patient.dni || 'S/D'})`;

            setCrmForm(prev => ({
                ...prev,
                dni: patient.dni || prev.dni,
                pacienteNombre: patient.nombre || prev.pacienteNombre,
                obraSocial: patient.coseguro || prev.obraSocial,
                fechaNacimiento: formattedBirth || prev.fechaNacimiento,
                email: patient.email || prev.email,
                departamento: patient.centro || prev.departamento,
                notas: (prev.notas ? prev.notas + '\n' : '') + noteLine
            }));

            if (selectedChat?.customFields) {
                selectedChat.customFields.dni = patient.dni || selectedChat.customFields.dni;
                selectedChat.customFields.nhc = patient.nhc || selectedChat.customFields.nhc;
                selectedChat.customFields.pacienteNombre = patient.nombre || selectedChat.customFields.pacienteNombre;
                selectedChat.customFields.obraSocial = patient.coseguro || selectedChat.customFields.obraSocial;
                selectedChat.customFields.fechaNacimiento = formattedBirth || selectedChat.customFields.fechaNacimiento;
                selectedChat.customFields.email = patient.email || selectedChat.customFields.email;
                selectedChat.customFields.esPacienteExistente = true;
                selectedChat.customFields.fichaDual = {
                    esGestionTercero: true,
                    parentesco: 'Familiar / Asociado',
                    titularNombre: currentTitularName,
                    titularTelefono: selectedChat.phone,
                    pacienteNombre: patient.nombre,
                    pacienteDni: patient.dni,
                    pacienteObraSocial: patient.coseguro,
                    pacienteNhc: patient.nhc
                };
            }
            if (patient.nombre) {
                selectedChat.contactName = patient.nombre;
            }

            await saveCrmPatientCard({
                phone: selectedChat.phone,
                dni: patient.dni,
                nombreCompleto: patient.nombre,
                obraSocial: patient.coseguro,
                fechaNacimiento: formattedBirth,
                email: patient.email,
                departamento: patient.centro || 'San Juan',
                motivoConsulta: crmForm.motivoConsulta,
                esGestionTercero: true,
                titularNombre: currentTitularName,
                parentesco: 'Familiar / Asociado',
                pacienteNombre: patient.nombre,
                pacienteDni: patient.dni,
                pacienteObraSocial: patient.coseguro
            });

            showToast(
                options.autoReason
                    ? `🔄 Paciente asociado automáticamente por chat: ${patient.nombre} (DNI ${patient.dni || 'S/D'})`
                    : `Ficha vinculada: ${patient.nombre} (DNI ${patient.dni || 'S/D'})`,
                'success'
            );
            setActiveDualTab('paciente');
            if (!options.keepDrawerOpen && associatedPatients.length <= 1) {
                setShowAssociatedDrawer(false);
            }

            if (typeof onReloadChats === 'function') {
                onReloadChats();
            }
        } catch (err) {
            console.error('Error al seleccionar paciente asociado:', err);
            showToast('Error al vincular paciente asociado: ' + (err.message || 'Error'), 'error');
        } finally {
            setIsSearchingSalus(false);
        }
    };

    // Guardar Ficha CRM
    const handleSaveCrm = async (e) => {
        e?.preventDefault();
        if (!selectedChat?.phone) return;
        setIsSavingCrm(true);
        try {
            await saveCrmPatientCard({
                phone: selectedChat.phone,
                dni: crmForm.dni,
                nombreCompleto: crmForm.pacienteNombre,
                obraSocial: crmForm.obraSocial,
                fechaNacimiento: crmForm.fechaNacimiento,
                email: crmForm.email,
                departamento: crmForm.departamento,
                motivoConsulta: crmForm.motivoConsulta,
                notas: crmForm.notas
            });

            if (selectedChat.customFields) {
                selectedChat.customFields.dni = crmForm.dni;
                selectedChat.customFields.pacienteNombre = crmForm.pacienteNombre;
                selectedChat.customFields.obraSocial = crmForm.obraSocial;
                selectedChat.customFields.fechaNacimiento = crmForm.fechaNacimiento;
                selectedChat.customFields.email = crmForm.email;
                selectedChat.customFields.departamento = crmForm.departamento;
                selectedChat.customFields.motivoConsulta = crmForm.motivoConsulta;
                selectedChat.customFields.notas = crmForm.notas;
                selectedChat.contactName = crmForm.pacienteNombre || selectedChat.contactName;
            }
            setIsEditingCrm(false);
        } catch (err) {
            console.error('Error guardando CRM:', err);
            alert('Error al guardar datos CRM: ' + err.message);
        } finally {
            setIsSavingCrm(false);
        }
    };

    // Confirmar Cierre / Finalización
    const handleConfirmClose = async () => {
        if (!selectedChat?.id || !onCloseChat) return;
        setIsClosingChat(true);
        try {
            // Calcular el siguiente chat dentro de la pestaña actual (filteredChats)
            let nextChatId = null;
            if (filteredChats && filteredChats.length > 0) {
                const currentIndex = filteredChats.findIndex(c => matchChat(c, selectedChat.id));
                const remainingInTab = filteredChats.filter(c => !matchChat(c, selectedChat.id));
                if (remainingInTab.length > 0) {
                    const nextItem = (currentIndex >= 0 && filteredChats[currentIndex + 1])
                        ? filteredChats[currentIndex + 1]
                        : (currentIndex > 0 && filteredChats[currentIndex - 1])
                            ? filteredChats[currentIndex - 1]
                            : remainingInTab[0];
                    if (nextItem && !matchChat(nextItem, selectedChat.id)) {
                        nextChatId = nextItem.id;
                    }
                }
            }

            await onCloseChat(selectedChat.id, resolutionReason, sendFarewellMessage, nextChatId);
            lastChatIdRef.current = nextChatId;
            if (onSelectChat) {
                onSelectChat(nextChatId);
            }
            setCloseModalOpen(false);
        } catch (err) {
            console.error('Error cerrando:', err);
        } finally {
            setIsClosingChat(false);
        }
    };

    // Sincronizar estado del bot al cambiar de chat
    useEffect(() => {
        if (selectedChat?.id) {
            setBotActive(selectedChat.botActive !== false && !selectedChat.assignedTo);
        } else {
            setBotActive(false);
        }
    }, [selectedChat?.id, selectedChat?.botActive, selectedChat?.assignedTo]);

    // Búsqueda de médicos en SALUS
    useEffect(() => {
        if (!doctorQuery || doctorQuery.trim().length < 2) {
            setDoctorResults([]);
            return;
        }
        const timer = setTimeout(async () => {
            setIsSearchingDoctor(true);
            try {
                const results = await fetchDoctorParameters(doctorQuery.trim());
                setDoctorResults(results);
            } catch (err) {
                console.error(err);
            } finally {
                setIsSearchingDoctor(false);
            }
        }, 300);
        return () => clearTimeout(timer);
    }, [doctorQuery]);

    const handleToggleBot = async () => {
        const newState = !botActive;
        setBotActive(newState);
        if (selectedChat?.phone) {
            await toggleBotActive(selectedChat.phone, newState);
            if (newState && onUnassignChat) {
                onUnassignChat(selectedChat.id);
            }
        }
    };

    const handleOpenResetBotModal = () => {
        if (!selectedChat?.phone) return;
        setResetBotModalOpen(true);
    };

    const handleConfirmResetBot = async () => {
        if (!selectedChat?.phone) return;
        try {
            setIsResettingBot(true);
            setBotActive(true);
            await resetBotWorkflow(selectedChat.phone);
            if (onUnassignChat) onUnassignChat(selectedChat.id);
            setResetBotModalOpen(false);
            showToast(`Flujo del bot reiniciado para ${selectedChat.contactName}. El bot volverá a responder desde el inicio cuando el paciente escriba.`, 'success');
        } catch (err) {
            console.error('Error al reiniciar bot:', err);
            showToast('Error al reiniciar el flujo: ' + (err.message || 'Error'), 'error');
        } finally {
            setIsResettingBot(false);
        }
    };

    // Determinar autorización para responder y bloqueo de chat
    const isAuthorized = isUserAuthorizedForContactCenter(currentUser);
    const isAssignedToMe = Boolean(selectedChat.assignedTo && isMineChat(selectedChat));
    const isLocked = !isAssignedToMe && isChatLockedForUser(selectedChat, activeAgent?.id, currentUser);
    const isBot = (selectedChat.status === 'bot' || (selectedChat.botActive && selectedChat.status !== 'sin_asignar' && !selectedChat.assignedTo));
    const isUnassigned = !selectedChat.assignedTo && selectedChat.status === 'sin_asignar';
    const assignedAgentObj = selectedChat.assignedTo ? getAgentById(selectedChat.assignedTo) : null;

    // Regla estricta: Dos agentes no pueden escribir a la vez. Siempre sí o sí deben asignárselo.
    const canWriteMessage = isAssignedToMe && !isClosedOrArchived(selectedChat);

    // Refs sincronizados para listeners globales (evitan cierres obsoletos en eventos de portapapeles y atajos)
    const selectedChatRef = useRef(selectedChat);
    useEffect(() => { selectedChatRef.current = selectedChat; }, [selectedChat]);

    const isLockedRef = useRef(isLocked);
    useEffect(() => { isLockedRef.current = isLocked; }, [isLocked]);

    const canWriteMessageRef = useRef(canWriteMessage);
    useEffect(() => { canWriteMessageRef.current = canWriteMessage; }, [canWriteMessage]);

    const activeAgentRef = useRef(activeAgent);
    useEffect(() => { activeAgentRef.current = activeAgent; }, [activeAgent]);

    const currentUserRef = useRef(currentUser);
    useEffect(() => { currentUserRef.current = currentUser; }, [currentUser]);

    const assignedAgentObjRef = useRef(assignedAgentObj);
    useEffect(() => { assignedAgentObjRef.current = assignedAgentObj; }, [assignedAgentObj]);

    // Auto-alinear pestaña del sidebar para que contenga al chat activo al recargar la página (F5)
    const hasInitialAlignedRef = useRef(false);
    useEffect(() => {
        if (hasInitialAlignedRef.current) return;
        if (!activeChatId || !chats || chats.length === 0) return;
        const currentChat = chats.find(c => matchChat(c, activeChatId));
        if (!currentChat) return;

        hasInitialAlignedRef.current = true;

        const isMine = (currentChat.assignedTo && myAliases.includes(currentChat.assignedTo.toLowerCase())) ||
            (currentChat.assignedToName && currentChat.assignedToName.toLowerCase().includes(activeAgent.name.toLowerCase()));

        if (isClosedOrArchived(currentChat)) {
            if (filterTab !== 'finalizados' && filterTab !== 'archivadas') {
                setFilterTab('finalizados');
            }
        } else if (isMine) {
            if (filterTab !== 'asignadas_mi' && filterTab !== 'todos') {
                setFilterTab('asignadas_mi');
            }
        } else if (!currentChat.assignedTo && currentChat.status === 'sin_asignar') {
            if (filterTab !== 'sin_asignar' && filterTab !== 'todos') {
                setFilterTab('sin_asignar');
            }
        } else if (currentChat.status === 'bot' || currentChat.botActive) {
            if (filterTab !== 'bot' && filterTab !== 'todos') {
                setFilterTab('bot');
            }
        }
    }, [activeChatId, chats?.length]);

    // Detección de otros agentes leyendo la conversación actual ("El Ojito")
    const otherViewersForCurrentChat = useMemo(() => {
        if (!selectedChat?.id && !selectedChat?.phone) return [];
        const normSelectedPhone = selectedChat.phone ? normalizeArgentinePhone(selectedChat.phone) : null;
        const myId = (activeAgent?.id || '').toLowerCase();
        const myName = (activeAgent?.name || '').toLowerCase();

        return activePresences.filter(p => {
            const pAgentId = (p.agentId || '').toLowerCase();
            const pAgentName = (p.agentName || '').toLowerCase();
            const isMe = pAgentId === myId || (myName && pAgentName.includes(myName));
            if (isMe) return false;

            const matchId = p.chatId && selectedChat.id && String(p.chatId) === String(selectedChat.id);
            const matchPhone = p.phone && normSelectedPhone && p.phone === normSelectedPhone;
            return matchId || matchPhone;
        });
    }, [activePresences, selectedChat?.id, selectedChat?.phone, activeAgent?.id, activeAgent?.name]);

    // Helper para detectar qué agentes están leyendo cualquier chat de la lista
    const getViewersForChat = (chat) => {
        if (!chat) return [];
        const normChatPhone = chat.phone ? normalizeArgentinePhone(chat.phone) : null;
        const myId = (activeAgent?.id || '').toLowerCase();
        const myName = (activeAgent?.name || '').toLowerCase();

        return activePresences.filter(p => {
            const pAgentId = (p.agentId || '').toLowerCase();
            const pAgentName = (p.agentName || '').toLowerCase();
            const isMe = pAgentId === myId || (myName && pAgentName.includes(myName));
            if (isMe) return false;

            const matchId = p.chatId && chat.id && String(p.chatId) === String(chat.id);
            const matchPhone = p.phone && normChatPhone && p.phone === normChatPhone;
            return matchId || matchPhone;
        });
    };

    // ── BUSCADOR INTELIGENTE DE CHATS (NOMBRE, DNI, TELÉFONO, MENSAJES Y ANÁLISIS IA) ──
    const normalizeSearch = (s) => {
        if (!s || typeof s === 'object') return '';
        return String(s)
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/[,.;:_\-\/\(\)\[\]\{\}]/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
    };

    const getSearchMatchInfo = (chat, term) => {
        if (!term || !term.trim()) return { isMatch: true, matchType: null, snippet: null };

        const q = normalizeSearch(term);
        const digits = term.replace(/\D/g, '');
        const tokens = q.split(/\s+/).filter(t => t.length >= 2);

        // 1. DNI (coincidencia con o sin puntos/guiones en cualquiera de los campos disponibles)
        const dniCandidates = [
            chat.customFields?.dni,
            chat.customFields?.pacienteDni,
            chat.dni,
            chat.customFields?.fichaDual?.pacienteDni,
            chat.aiSummary?.ficha_dual?.paciente?.dni,
            chat.aiSummary?.paciente?.dni
        ].filter(Boolean);

        for (const dniRaw of dniCandidates) {
            const dniStr = String(dniRaw).trim();
            const dniDigits = dniStr.replace(/\D/g, '');
            if (digits && digits.length >= 4) {
                if (dniDigits.includes(digits) || digits.includes(dniDigits)) {
                    return { isMatch: true, matchType: 'dni', matchText: `DNI: ${dniStr || digits}` };
                }
            }
            if (dniStr && normalizeSearch(dniStr).includes(q)) {
                return { isMatch: true, matchType: 'dni', matchText: `DNI: ${dniStr}` };
            }
        }

        // 2. Nombre de Paciente / Contacto / Familiar
        const cleanName = getCleanChatName(chat);
        const nameCandidates = [
            cleanName,
            chat.contactName,
            chat.customFields?.pacienteNombre,
            chat.customFields?.titularNombre,
            chat.customFields?.fichaDual?.pacienteNombre,
            chat.customFields?.fichaDual?.titularNombre,
            chat.whatsappName,
            chat.aiSummary?.paciente?.nombre,
            chat.aiSummary?.titular?.nombre
        ].filter(Boolean).map(n => normalizeSearch(n));

        // Coincidencia exacta de la frase de búsqueda en cualquiera de los nombres
        if (nameCandidates.some(n => n.includes(q))) {
            return { isMatch: true, matchType: 'nombre', matchText: cleanName };
        }
        // Coincidencia de todos los tokens (ej: apellido primero "sanchez florencia" o "florencia sanchez")
        if (tokens.length > 0) {
            const combinedNames = nameCandidates.join(' ');
            if (tokens.every(t => combinedNames.includes(t))) {
                return { isMatch: true, matchType: 'nombre', matchText: cleanName };
            }
        }

        // 3. Teléfono (soporta formato internacional, local con o sin 15 / 549 / 0)
        const phoneDigits = String(chat.phone || '').replace(/\D/g, '');
        if (digits && digits.length >= 4) {
            if (phoneDigits.includes(digits) || digits.includes(phoneDigits)) {
                return { isMatch: true, matchType: 'telefono', matchText: `+${chat.phone}` };
            }
            // Comparar sufijo (ej: los últimos 7 u 8 dígitos para celulares con o sin '15')
            let d1 = digits;
            if (d1.startsWith('549')) d1 = d1.slice(3);
            else if (d1.startsWith('54')) d1 = d1.slice(2);
            if (d1.startsWith('0')) d1 = d1.slice(1);
            if (d1.startsWith('15')) d1 = d1.slice(2);

            let d2 = phoneDigits;
            if (d2.startsWith('549')) d2 = d2.slice(3);
            else if (d2.startsWith('54')) d2 = d2.slice(2);
            if (d2.startsWith('0')) d2 = d2.slice(1);
            if (d2.startsWith('15')) d2 = d2.slice(2);

            if (d1.length >= 6 && d2.length >= 6) {
                if (d2.includes(d1) || d1.includes(d2) || d2.endsWith(d1) || d1.endsWith(d2)) {
                    return { isMatch: true, matchType: 'telefono', matchText: `+${chat.phone}` };
                }
            }
        }

        // 4. Búsqueda profunda en CADA mensaje del historial
        const msgs = chat.messages || [];
        for (let i = msgs.length - 1; i >= 0; i--) {
            const m = msgs[i];
            const mText = m.text || m.content || '';
            const normMText = normalizeSearch(mText);
            const mCaption = m.caption || '';
            const normCaption = normalizeSearch(mCaption);
            const orderStudy = m.orderAnalysis?.estudioDetectado || '';
            const normStudy = normalizeSearch(orderStudy);
            const orderDiag = m.orderAnalysis?.diagnostico || '';
            const normDiag = normalizeSearch(orderDiag);

            // DNI escrito en el cuerpo del mensaje por el paciente o bot
            if (digits && digits.length >= 6) {
                const msgDigits = mText.replace(/\D/g, '');
                if (msgDigits.includes(digits)) {
                    const idx = mText.indexOf(digits);
                    const start = Math.max(0, idx - 15);
                    const end = Math.min(mText.length, idx + digits.length + 20);
                    const snippet = (start > 0 ? '...' : '') + mText.substring(start, end).replace(/\n+/g, ' ').trim() + (end < mText.length ? '...' : '');
                    return { isMatch: true, matchType: 'dni_en_mensaje', snippet, messageDate: m.timestamp };
                }
            }

            // Coincidencia de texto dentro del mensaje
            if (normMText && (normMText.includes(q) || (tokens.length > 1 && tokens.every(t => normMText.includes(t))))) {
                const matchWord = tokens.length > 0 && !normMText.includes(q) ? tokens[0] : q;
                const matchIdx = normMText.indexOf(matchWord);
                const start = Math.max(0, matchIdx - 20);
                const end = Math.min(mText.length, matchIdx + matchWord.length + 40);
                const snippet = (start > 0 ? '...' : '') + mText.substring(start, end).replace(/\n+/g, ' ').trim() + (end < mText.length ? '...' : '');
                return {
                    isMatch: true,
                    matchType: 'mensaje',
                    snippet,
                    sender: m.senderName || (m.sender === 'patient' ? 'Paciente' : 'Sanatorio'),
                    messageDate: m.timestamp
                };
            }

            if (normCaption && normCaption.includes(q)) {
                return { isMatch: true, matchType: 'adjunto', snippet: `Adjunto: "${mCaption.slice(0, 45)}"`, messageDate: m.timestamp };
            }

            if (normStudy && normStudy.includes(q)) {
                return { isMatch: true, matchType: 'orden_medica', snippet: `Orden Médica: "${orderStudy}"`, messageDate: m.timestamp };
            }

            if (normDiag && normDiag.includes(q)) {
                return { isMatch: true, matchType: 'orden_medica', snippet: `Diagnóstico: "${orderDiag}"`, messageDate: m.timestamp };
            }
        }

        // 5. Último mensaje, motivo de consulta, resumen IA, etiquetas u obra social
        if (Array.isArray(chat.tags) && chat.tags.some(t => normalizeSearch(t).includes(q))) {
            return { isMatch: true, matchType: 'etiqueta', matchText: `Etiqueta: ${chat.tags.join(', ')}` };
        }
        if (normalizeSearch(chat.lastMessage).includes(q)) {
            return { isMatch: true, matchType: 'mensaje', snippet: chat.lastMessage };
        }
        if (normalizeSearch(chat.customFields?.motivoConsulta).includes(q)) {
            return { isMatch: true, matchType: 'motivo', matchText: `Motivo: ${chat.customFields.motivoConsulta}` };
        }
        if (normalizeSearch(chat.customFields?.obraSocial).includes(q)) {
            return { isMatch: true, matchType: 'obra_social', matchText: `OS: ${chat.customFields.obraSocial}` };
        }
        const summaryText = typeof chat.aiSummary === 'string'
            ? chat.aiSummary
            : (chat.aiSummary?.resumen_solicitud || chat.aiSummary?.tipo_tramite || '');
        if (summaryText && normalizeSearch(summaryText).includes(q)) {
            return { isMatch: true, matchType: 'resumen_ia', snippet: `IA: ${String(summaryText).slice(0, 55)}...` };
        }
        if (chat._remoteMatchedSnippet) {
            return { isMatch: true, matchType: 'mensaje', snippet: chat._remoteMatchedSnippet };
        }

        return { isMatch: false, matchType: null, snippet: null };
    };

    const isSearching = !!searchTerm.trim();

    // Evaluar todas las conversaciones con el buscador (incluye activos, archivados y remotos de Supabase)
    const searchedChats = useMemo(() => {
        if (!isSearching) return [];
        const poolMap = new Map();

        // 1. Activos en memoria
        (chats || []).forEach(c => {
            const p = normalizeArgentinePhone(c.phone || '');
            if (p && !poolMap.has(p)) {
                poolMap.set(p, c);
            }
        });
        // 2. Archivados cargados
        (archivedChats || []).forEach(c => {
            const p = normalizeArgentinePhone(c.phone || '');
            if (p && !poolMap.has(p)) {
                poolMap.set(p, c);
            }
        });
        // 3. Resultados remotos de Supabase (pacientes históricos y coincidencias en mensajes completos)
        (remoteSearchChats || []).forEach(c => {
            const p = normalizeArgentinePhone(c.phone || '');
            if (!p) return;
            if (!poolMap.has(p)) {
                poolMap.set(p, c);
            } else if (c._remoteMatchedSnippet) {
                const existing = poolMap.get(p);
                poolMap.set(p, {
                    ...existing,
                    _remoteMatchedSnippet: c._remoteMatchedSnippet,
                    customFields: {
                        ...(existing.customFields || {}),
                        dni: existing.customFields?.dni || c.customFields?.dni
                    }
                });
            }
        });

        return Array.from(poolMap.values()).map(chat => {
            const matchInfo = getSearchMatchInfo(chat, searchTerm);
            return matchInfo.isMatch ? { ...chat, _searchMatch: matchInfo } : null;
        }).filter(Boolean);
    }, [chats, archivedChats, remoteSearchChats, isSearching, searchTerm]);

    // Filtrar chats según pestaña activa o alcance de búsqueda
    const filteredChats = useMemo(() => {
        let base = [];
        const isFinalizadosTab = filterTab === 'finalizados' || filterTab === 'archivadas' || filterTab === 'cerrados';

        if (filterTab === 'portal_paciente') {
            const portalList = isSearching
                ? searchedChats.filter(c => c.isPortalChat)
                : chats.filter(c => c.isPortalChat);
            base = portalList.filter(c => {
                const closed = isClosedOrArchived(c);
                if (triageFilter === 'portal_closed') return closed;
                if (triageFilter === 'portal_waiting') return !closed && !c.assignedTo && c.status === 'sin_asignar';
                if (triageFilter === 'portal_mine') return !closed && isMineChat(c);
                return !closed;
            });
        } else if (isSearching) {
            if (searchScope === 'all') {
                // Alcance Global: Mostrar todas las coincidencias encontradas (activas, archivadas y remotas de Supabase)
                base = [...searchedChats];
            } else if (isFinalizadosTab) {
                // Alcance acotado a Finalizados
                base = searchedChats.filter(chat => !chat.isPortalChat && isClosedOrArchived(chat));
            } else {
                // Alcance acotado a la pestaña activa
                base = searchedChats.filter(chat => {
                    if (chat.isPortalChat) return false;
                    const chatAssigned = (chat.assignedTo || '').toLowerCase();
                    const isMine = isMineChat(chat);
                    const closed = isClosedOrArchived(chat);
                    const isChatBot = (chat.status === 'bot' || (chat.botActive && chat.status !== 'sin_asignar' && !chat.assignedTo)) && !closed;
                    const isChatUnassigned = !chat.assignedTo && chat.status === 'sin_asignar' && !closed;
                    const isCurrentlyActiveMine = Boolean(
                        chat.id &&
                        (String(chat.id) === String(activeChatId) || String(chat.id) === String(selectedChat?.id)) &&
                        isMine &&
                        !closed
                    );

                    if (filterTab === 'bot') return isChatBot;
                    if (filterTab === 'sin_asignar') return isChatUnassigned || isCurrentlyActiveMine;
                    if (filterTab === 'asignadas_mi') return isMine && !closed;
                    if (filterTab === 'asignadas_otros') return chatAssigned && !isMine && !closed;
                    if (filterTab === 'todos') return !closed;
                    return !closed;
                });
            }
        } else if (isFinalizadosTab) {
            const closedFromChats = chats.filter(c => !c.isPortalChat && isClosedOrArchived(c));
            const seenIds = new Set(closedFromChats.map(c => c.id));
            base = [...closedFromChats, ...archivedChats.filter(c => !c.isPortalChat && !seenIds.has(c.id))];
        } else {
            base = chats.filter(chat => {
                if (chat.isPortalChat) return false;
                const chatAssigned = (chat.assignedTo || '').toLowerCase();
                const isMine = isMineChat(chat);
                const closed = isClosedOrArchived(chat);
                const isChatBot = (chat.status === 'bot' || (chat.botActive && chat.status !== 'sin_asignar' && !chat.assignedTo)) && !closed;
                const isChatUnassigned = !chat.assignedTo && chat.status === 'sin_asignar' && !closed;
                // Visibilidad fluida: el chat que la agente acaba de tomar se mantiene visible en "Sin Asignar" mientras lo atiende
                const isCurrentlyActiveMine = Boolean(
                    chat.id &&
                    (String(chat.id) === String(activeChatId) || String(chat.id) === String(selectedChat?.id)) &&
                    isMine &&
                    !closed
                );

                if (filterTab === 'bot') return isChatBot;
                if (filterTab === 'sin_asignar') return isChatUnassigned || isCurrentlyActiveMine;
                if (filterTab === 'asignadas_mi') return isMine && !closed;
                if (filterTab === 'asignadas_otros') return chatAssigned && !isMine && !closed;
                if (filterTab === 'todos') return !closed;
                return !closed;
            });
        }

        return base.filter(chat => {
            if (isSearching) {
                // Durante la búsqueda activa, no aplicar filtros secundarios restrictivos
                return true;
            }
            if (isFinalizadosTab) {
                // En pestaña finalizados, no filtrar por demoras de respuesta activa
                if (triageFilter.startsWith('agent_')) {
                    const agentId = triageFilter.replace('agent_', '').toLowerCase();
                    const agent = CONTACT_CENTER_AGENTS.find(a => a.id.toLowerCase() === agentId);
                    if (!agent) return true;
                    const a = (chat.assignedTo || chat.closedByAgentId || '').toLowerCase();
                    return a === agentId || (chat.assignedToName || chat.closedByAgentName || '').toLowerCase().includes(agent.name.toLowerCase());
                }
                return true;
            }
            if (triageFilter === 'all') return true;
            if (triageFilter === 'demora_15') return chat.isWaitingResponse && (chat.waitingMinutes || 0) >= 15;
            if (triageFilter === 'guardia') {
                const text = `${chat.lastMessage || ''} ${chat.customFields?.motivoConsulta || ''}`.toLowerCase();
                return /\b(guardia|urgencia|emergencia|dolor|grave)\b/i.test(text);
            }
            if (triageFilter === 'con_orden') {
                return chat.customFields?.pedidoMedicoFoto && chat.customFields.pedidoMedicoFoto !== 'No adjuntado';
            }
            if (triageFilter === 'turnos_online') {
                return isTurnosOnlineChat(chat);
            }
            // Filtro por agente específico (usado desde el sub-panel de Otras)
            if (triageFilter.startsWith('agent_')) {
                const agentId = triageFilter.replace('agent_', '').toLowerCase();
                const agent = CONTACT_CENTER_AGENTS.find(a => a.id.toLowerCase() === agentId);
                if (!agent) return true;
                const a = (chat.assignedTo || '').toLowerCase();
                return a === agentId || (chat.assignedToName || '').toLowerCase().includes(agent.name.toLowerCase());
            }
            return true;
        }).sort((a, b) => {
            const getChatActivityTimestamp = (chat) => {
                if (!chat) return 0;
                let ts = Number(chat.lastMessageTimestamp) || 0;
                if (chat.messages && chat.messages.length > 0) {
                    const lastMsg = chat.messages[chat.messages.length - 1];
                    const msgTime = lastMsg?.created_at
                        ? new Date(lastMsg.created_at).getTime()
                        : (typeof lastMsg?.timestamp === 'number'
                            ? lastMsg.timestamp
                            : (lastMsg?.time ? new Date(lastMsg.time).getTime() : 0));
                    if (!isNaN(msgTime) && msgTime > ts) ts = msgTime;
                }
                if (chat.lastIncomingTimestamp && Number(chat.lastIncomingTimestamp) > ts) {
                    ts = Number(chat.lastIncomingTimestamp);
                }
                return ts;
            };

            if (isFinalizadosTab) {
                const getClosedTimestamp = (chat) => {
                    if (!chat) return 0;
                    if (chat.closedAt) {
                        const t = new Date(chat.closedAt).getTime();
                        if (!isNaN(t) && t > 0) return t;
                    }
                    if (chat.closed_at) {
                        const t = new Date(chat.closed_at).getTime();
                        if (!isNaN(t) && t > 0) return t;
                    }
                    if (chat.updated_at) {
                        const t = new Date(chat.updated_at).getTime();
                        if (!isNaN(t) && t > 0) return t;
                    }
                    return getChatActivityTimestamp(chat);
                };
                const aClosed = getClosedTimestamp(a);
                const bClosed = getClosedTimestamp(b);
                if (bClosed !== aClosed) return bClosed - aClosed;
                return String(b.id || '').localeCompare(String(a.id || ''));
            }

            // Orden por actividad más reciente: a medida que responden agentes o pacientes, suben al inicio
            const aKey = getChatActivityTimestamp(a);
            const bKey = getChatActivityTimestamp(b);

            if (bKey !== aKey) return bKey - aKey;
            return String(b.id || '').localeCompare(String(a.id || ''));
        });
    }, [chats, archivedChats, isSearching, searchScope, searchedChats, filterTab, triageFilter, myAliases, activeAgent.name]);

    // Conversaciones seleccionables para cierre masivo (excluye las ya finalizadas)
    const selectableChats = useMemo(() => {
        return filteredChats.filter(c => !isClosedOrArchived(c));
    }, [filteredChats]);

    // Conversaciones activas asignadas exclusivamente a la agente actual (para Pase de Guardia)
    const myAssignedChats = useMemo(() => {
        return chats.filter(chat => {
            const chatAssigned = (chat.assignedTo || '').toLowerCase();
            const isMine = chatAssigned && (
                myAliases.includes(chatAssigned) ||
                (chat.assignedToName || '').toLowerCase().includes(activeAgent.name.toLowerCase())
            );
            return isMine && !isClosedOrArchived(chat);
        });
    }, [chats, myAliases, activeAgent.name]);

    // Cantidad de conversaciones inactivas (+24h) abiertas en el sistema
    const inactive24hCount = useMemo(() => {
        const now = Date.now();
        const cutoffMs = 24 * 3600 * 1000;
        return (chats || []).filter(c => {
            if (isClosedOrArchived(c)) return false;
            const time = c.lastMessageTimestamp || (c.updated_at ? new Date(c.updated_at).getTime() : 0);
            return (now - time) >= cutoffMs;
        }).length;
    }, [chats]);


    const toggleSelectChat = (chatId) => {
        setSelectedChatIds(prev => {
            const next = new Set(prev);
            if (next.has(chatId)) {
                next.delete(chatId);
            } else {
                next.add(chatId);
            }
            return next;
        });
    };

    const handleSelectAllVisible = () => {
        if (!selectableChats.length) return;
        const allSelected = selectableChats.every(c => selectedChatIds.has(c.id));
        if (allSelected) {
            setSelectedChatIds(prev => {
                const next = new Set(prev);
                selectableChats.forEach(c => next.delete(c.id));
                return next;
            });
        } else {
            setSelectedChatIds(prev => {
                const next = new Set(prev);
                selectableChats.forEach(c => next.add(c.id));
                return next;
            });
        }
    };

    const handleClearSelection = () => {
        setSelectedChatIds(new Set());
    };

    const [isBulkAssigning, setIsBulkAssigning] = useState(false);

    const handleConfirmBulkAssign = async () => {
        if (!selectedChatIds.size || !onBulkAssignChats) return;
        setIsBulkAssigning(true);
        try {
            await onBulkAssignChats(Array.from(selectedChatIds));
            setSelectedChatIds(new Set());
        } catch (err) {
            console.error('Error asignando masivamente:', err);
        } finally {
            setIsBulkAssigning(false);
        }
    };

    const handleConfirmBulkClose = async () => {
        if (!selectedChatIds.size || !onBulkCloseChats) return;
        setIsBulkClosing(true);
        try {
            const closingIds = new Set(selectedChatIds);
            await onBulkCloseChats(Array.from(closingIds), bulkResolutionReason);
            setSelectedChatIds(new Set());
            setBulkCloseModalOpen(false);
            if (closingIds.has(activeChatId) || closingIds.has(selectedChat?.id)) {
                const remainingInTab = filteredChats.filter(c => !closingIds.has(c.id));
                const nextId = remainingInTab[0]?.id || null;
                lastChatIdRef.current = nextId;
                if (onSelectChat) onSelectChat(nextId);
            }
        } catch (err) {
            console.error('Error cerrando masivamente:', err);
        } finally {
            setIsBulkClosing(false);
        }
    };

    // === Gestión de archivos adjuntos (Excel, Word, PDF, TXT, Imágenes, Audios, Capturas de Pantalla) ===
    const processAttachmentFile = (file, customName = null, forceType = null) => {
        if (!file) return;

        if (file.size > 50 * 1024 * 1024) {
            alert('El archivo seleccionado supera el límite de 50 MB.');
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

        // Si es una imagen, abrimos inmediatamente la previsualización modal idéntica a WhatsApp Web
        if (detectedType === 'image') {
            setImagePreviewModal({
                isOpen: true,
                file: finalFile,
                previewUrl,
                name: finalName,
                size: formattedSize,
                caption: messageInput || ''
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

    // Helper robusto para extraer imágenes del portapapeles (Snipping Tool, Win+Shift+S, Print Screen, Copiar Imagen, Archivos del Explorador)
    const extractImageFromClipboard = async (clipboardData) => {
        const isImageMimeOrExt = (mime, name) => {
            if (mime && mime.toLowerCase().startsWith('image/')) return true;
            if (name && /\.(jpe?g|png|webp|gif|bmp|svg|tiff?)$/i.test(name)) return true;
            return false;
        };

        if (clipboardData) {
            // 1. Priorizar items del portapapeles (capturas de pantalla con Snipping Tool, Win+Shift+S, PrtScn)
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

            // 2. Revisar archivos adjuntos en el portapapeles (archivos copiados desde el Explorador de Windows o Escritorio)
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

            // 3. Revisar contenido HTML (Copiar imagen desde navegadores web o aplicaciones que copian base64)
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
            } catch (_) { }
        }

        // 4. Fallback con API moderna asíncrona navigator.clipboard.read()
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
            } catch (_) { }
        }

        return null;
    };

    // Manejador unificado de pegado de imágenes / capturas (Ctrl+V)
    const handlePasteEvent = async (e) => {
        // Si el modal de previsualización ya está abierto, dejamos que el input de comentario reciba texto normalmente
        if (imagePreviewModal.isOpen) return;

        const clipboard = e.clipboardData || window.clipboardData;
        if (!clipboard && (!navigator.clipboard || !navigator.clipboard.read)) return;

        const imageFile = await extractImageFromClipboard(clipboard);
        if (!imageFile) {
            // Si es texto plano o código, dejamos que el evento continúe para que pegue normalmente
            return;
        }

        // Se detectó una captura o archivo de imagen: prevenir pegado de texto nativo
        e.preventDefault();
        e.stopPropagation();

        const currentChat = selectedChatRef.current;
        if (!currentChat || !currentChat.id) {
            alert('Por favor selecciona una conversación para pegar y enviar la captura de pantalla.');
            return;
        }

        const currentLocked = isChatLockedForUser(currentChat, activeAgentRef.current?.id, currentUserRef.current);
        if (currentLocked) {
            const assignedName = currentChat.assignedToName || currentChat.assignedTo || 'otra agente';
            alert(`Esta conversación está asignada exclusivamente a ${assignedName}. Modo solo lectura.`);
            return;
        }

        const now = new Date();
        const pad = (n) => String(n).padStart(2, '0');
        const timeStr = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
        const fileName = (imageFile.name && imageFile.name !== 'image.png' && imageFile.name !== 'blob')
            ? imageFile.name
            : `captura_${timeStr}.png`;

        processAttachmentFile(imageFile, fileName, 'image');
    };

    // === Arrastrar y soltar archivos / capturas (Drag & Drop) ===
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
            const currentChat = selectedChatRef.current;
            const currentLocked = isChatLockedForUser(currentChat, activeAgentRef.current?.id, currentUserRef.current);
            if (currentLocked) {
                alert(`Esta conversación está asignada a otra agente. Modo solo lectura.`);
                return;
            }
            processAttachmentFile(file);
        }
    };

    // Escuchar Ctrl+V globalmente en el documento para capturar capturas de pantalla desde cualquier foco
    useEffect(() => {
        const onGlobalPaste = (e) => {
            handlePasteEvent(e);
        };

        document.addEventListener('paste', onGlobalPaste);
        return () => document.removeEventListener('paste', onGlobalPaste);
    }, []);

    // Enviar imagen desde el modal de previsualización estilo WhatsApp Web
    const handleSendImageFromModal = async () => {
        if (!imagePreviewModal.file || !selectedChat) return;

        if (!isAuthorized) {
            alert('No tienes autorización para responder en el Contact Center. Solo las 4 agentes asignadas y Lucas Marinero tienen permisos de respuesta.');
            return;
        }
        if (!canWriteMessage) {
            if (onAssignChat) {
                const confirmAssign = window.confirm('Debes asignarte esta conversación para responder. ¿Deseas asignártela ahora y enviar la imagen?');
                if (confirmAssign) {
                    await handleAssignChatAndSwitchTab(selectedChat.id, activeAgent.id);
                } else {
                    return;
                }
            } else {
                alert('Debes asignarte la conversación antes de responder para evitar que dos agentes escriban a la vez.');
                return;
            }
        }
        if (!isPrivateNote && is24hWindowExpired) {
            alert('⚠️ La ventana de 24 horas de WhatsApp ha expirado. Por política obligatoria de Meta, debes iniciar el contacto enviando una plantilla oficial aprobada.');
            return;
        }
        if (isLocked) {
            alert(`Esta conversación está asignada exclusivamente a ${assignedAgentObj?.name || 'otra agente'}. Modo solo lectura.`);
            return;
        }

        try {
            setUploadingMedia(true);
            const fileToSend = imagePreviewModal.file;
            const captionToSend = (imagePreviewModal.caption || '').trim();
            const fileNameToSend = imagePreviewModal.name || fileToSend.name || 'captura.png';

            const uploaded = await uploadContactCenterMedia(fileToSend, 'images');

            onSendMessage(
                selectedChat.id,
                captionToSend,
                isPrivateNote,
                uploaded.publicUrl,
                'image',
                fileNameToSend,
                replyingToMessage
            );
            setReplyingToMessage(null);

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
            setMessageInput('');
            setQuickRepliesOpen(false);
            setQuickRepliesModalOpen(false);
        } catch (err) {
            console.error('Error enviando imagen desde modal de vista previa:', err);
            alert(`Error al enviar imagen: ${err.message || 'Fallo de subida de imagen'}`);
        } finally {
            setUploadingMedia(false);
        }
    };

    // === Grabación de notas de voz (Audio) ===
    const startAudioRecording = async () => {
        if (!canWriteMessage) {
            alert('Debes asignarte la conversación antes de enviar un audio.');
            return;
        }
        try {
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
                ? 'audio/webm;codecs=opus'
                : MediaRecorder.isTypeSupported('audio/webm')
                    ? 'audio/webm'
                    : 'audio/ogg';
            const mediaRecorder = new MediaRecorder(stream, { mimeType });
            mediaRecorderRef.current = mediaRecorder;
            recordingChunksRef.current = [];

            mediaRecorder.ondataavailable = (e) => {
                if (e.data && e.data.size > 0) {
                    recordingChunksRef.current.push(e.data);
                }
            };

            mediaRecorder.onstop = async () => {
                stream.getTracks().forEach(t => t.stop());
                const blob = new Blob(recordingChunksRef.current, { type: mimeType });
                if (blob.size < 1000) {
                    setUploadError('Audio demasiado corto');
                    setTimeout(() => setUploadError(null), 3000);
                    return;
                }
                await sendAudioRecording(blob, mimeType);
            };

            mediaRecorder.start(250);
            setIsRecordingAudio(true);
            setRecordingTime(0);
            recordingTimerRef.current = setInterval(() => {
                setRecordingTime(prev => prev + 1);
            }, 1000);
        } catch (err) {
            console.error('Error al acceder al micrófono:', err);
            setUploadError('No se pudo acceder al micrófono. Verifique los permisos del navegador.');
            setTimeout(() => setUploadError(null), 4000);
        }
    };

    const stopAudioRecording = () => {
        if (mediaRecorderRef.current && isRecordingAudio) {
            mediaRecorderRef.current.stop();
            setIsRecordingAudio(false);
            if (recordingTimerRef.current) {
                clearInterval(recordingTimerRef.current);
                recordingTimerRef.current = null;
            }
        }
    };

    const cancelAudioRecording = () => {
        if (mediaRecorderRef.current && isRecordingAudio) {
            mediaRecorderRef.current.stream?.getTracks().forEach(t => t.stop());
            mediaRecorderRef.current.stop();
            recordingChunksRef.current = [];
            setIsRecordingAudio(false);
            setRecordingTime(0);
            if (recordingTimerRef.current) {
                clearInterval(recordingTimerRef.current);
                recordingTimerRef.current = null;
            }
        }
    };

    const sendAudioRecording = async (blob, mimeType) => {
        try {
            setUploadingMedia(true);
            const ext = mimeType.includes('ogg') ? 'ogg' : 'webm';
            const audioFile = new File([blob], `audio_${Date.now()}.${ext}`, { type: mimeType });
            const uploaded = await uploadContactCenterMedia(audioFile, 'audios');

            onSendMessage(
                selectedChat.id,
                '🎤 Audio',
                isPrivateNote,
                uploaded.publicUrl,
                'audio',
                audioFile.name,
                replyingToMessage
            );
            setReplyingToMessage(null);
        } catch (err) {
            console.error('Error subiendo audio:', err);
            setUploadError('Error al subir o enviar la nota de voz');
            setTimeout(() => setUploadError(null), 4000);
        } finally {
            setUploadingMedia(false);
            setRecordingTime(0);
        }
    };

    const sendDirectMessage = async (text, isNote = false) => {
        if (!isAuthorized) {
            alert('No tienes autorización para responder en el Contact Center. Solo las 4 agentes asignadas y Lucas Marinero tienen permisos de respuesta.');
            return;
        }
        if (!canWriteMessage) {
            alert('Debes asignarte la conversación antes de responder para evitar que dos agentes escriban a la vez.');
            return;
        }
        if (!isNote && is24hWindowExpired) {
            alert('⚠️ La ventana de 24 horas de WhatsApp ha expirado. Por política obligatoria de Meta, debes iniciar el contacto enviando una plantilla oficial aprobada.');
            return;
        }
        if (isLocked) {
            alert(`Esta conversación está asignada exclusivamente a ${assignedAgentObj?.name || 'otra agente'}. Modo solo lectura.`);
            return;
        }

        // Si hay un archivo adjunto seleccionado
        if (selectedFile) {
            try {
                setUploadingMedia(true);
                const folder = selectedFile.type === 'image' ? 'images' : selectedFile.type === 'audio' ? 'audios' : 'documents';
                const uploaded = await uploadContactCenterMedia(selectedFile.file, folder);

                onSendMessage(
                    selectedChat.id,
                    (text || '').trim(),
                    isNote,
                    uploaded.publicUrl,
                    selectedFile.type,
                    selectedFile.name,
                    replyingToMessage
                );

                handleRemoveSelectedFile();
                setMessageInput('');
                setReplyingToMessage(null);
                setQuickRepliesOpen(false);
                setQuickRepliesModalOpen(false);
                return;
            } catch (err) {
                console.error('Error enviando archivo adjunto:', err);
                alert(`Error al enviar adjunto: ${err.message || 'Fallo de subida'}`);
                return;
            } finally {
                setUploadingMedia(false);
            }
        }

        if (!text || !text.trim()) return;

        onSendMessage(selectedChat.id, text.trim(), isNote, null, null, null, replyingToMessage);
        setMessageInput('');
        setReplyingToMessage(null);
        setQuickRepliesOpen(false);
        setQuickRepliesModalOpen(false);
    };

    const handleSend = (e) => {
        e?.preventDefault?.();
        if (!canWriteMessage) {
            alert('Debes asignarte la conversación antes de responder para evitar que dos agentes escriban a la vez.');
            return;
        }
        if (!messageInput.trim() && !selectedFile) return;

        let textToSend = messageInput.trim();
        // Si el usuario escribió un atajo (ej: /dan o /bosi), resolverlo de inmediato para el operador activo
        if (textToSend.startsWith('/')) {
            const found = findQuickReplyByShortcut(textToSend, currentAgentId);
            if (found) {
                textToSend = found.content;
            }
        }

        isUserNearBottomRef.current = true;
        sendDirectMessage(textToSend, isPrivateNote);
    };

    const handleInputChange = (e) => {
        const val = e.target.value;
        setMessageInput(val);

        // Auto-expand hacia arriba del textarea según contenido
        if (inputRef.current) {
            inputRef.current.style.height = 'auto';
            inputRef.current.style.height = `${Math.min(inputRef.current.scrollHeight, 160)}px`;
        }

        if (val.startsWith('/')) {
            const query = val.slice(1);
            setQuickReplyFilter(query);
            setQuickRepliesOpen(true);
            setSelectedQuickReplyIndex(0);
        } else {
            setQuickRepliesOpen(false);
        }
    };

    // Auto-ajustar altura cuando cambia messageInput externamente o se vacía
    useEffect(() => {
        if (inputRef.current) {
            inputRef.current.style.height = 'auto';
            if (messageInput) {
                inputRef.current.style.height = `${Math.min(inputRef.current.scrollHeight, 160)}px`;
            }
        }
    }, [messageInput]);

    const handleInputKeyDown = (e) => {
        // Enviar con Ctrl+Enter o Cmd+Enter
        if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
            e.preventDefault();
            handleSend(e);
            return;
        }

        if (!quickRepliesOpen) {
            // No enviar con Enter solo: Enter inserta salto de línea en el texto.
            // El mensaje se envía exclusivamente con Ctrl+Enter o haciendo clic en el botón de enviar.
            return;
        }

        const currentMatches = filterQuickReplies(quickReplyFilter, currentAgentId);

        if (e.key === 'ArrowDown') {
            e.preventDefault();
            setSelectedQuickReplyIndex(prev => (prev + 1) % Math.max(1, currentMatches.length));
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setSelectedQuickReplyIndex(prev => (prev - 1 + Math.max(1, currentMatches.length)) % Math.max(1, currentMatches.length));
        } else if (e.key === 'Escape') {
            setQuickRepliesOpen(false);
        } else if (e.key === 'Tab' || e.key === 'Enter') {
            // Tab o Enter autocompleta el atajo en el input para poder revisarlo/editarlo antes de enviar con el botón o Ctrl+Enter
            e.preventDefault();
            const matchedByDirectCmd = findQuickReplyByShortcut(messageInput, currentAgentId);
            const targetItem = matchedByDirectCmd || currentMatches[selectedQuickReplyIndex] || currentMatches[0];
            if (targetItem) {
                setMessageInput(resolveQuickReplyText(targetItem.content));
                setQuickRepliesOpen(false);
            }
        }
    };

    return (
        <div
            ref={consoleContainerRef}
            style={{
                display: 'grid',
                gridTemplateColumns: `330px 1fr 6px ${rightPanelWidth}px`,
                height: 'calc(100vh - 46px)',
                maxHeight: 'calc(100vh - 46px)',
                minHeight: '480px',
                background: ccTheme.leftSidebarBg || '#FFFFFF',
                borderRadius: '12px',
                border: `1px solid ${ccTheme.leftSidebarBorder || '#E2E8F0'}`,
                overflow: 'hidden',
                boxShadow: '0 4px 20px rgba(0,0,0,0.04)',
                userSelect: isDraggingRight ? 'none' : 'auto'
            }}
        >
            {/* ═════════════════════════════════════════════════════════════════ */}
            {/* COLUMNA 1: SIDEBAR DE CONTACT CENTER (MÓDULOS + AGENTES + FILTROS) */}
            {/* ═════════════════════════════════════════════════════════════════ */}
            <div style={{
                display: 'flex',
                flexDirection: 'column',
                height: '100%',
                minHeight: 0,
                borderRight: `1px solid ${ccTheme.leftSidebarBorder || '#E2E8F0'}`,
                background: ccTheme.leftSidebarBg || '#FFFFFF',
                color: ccTheme.leftSidebarText || '#0F172A'
            }}>

                {/* 1. NAVEGACIÓN DEL MÓDULO (IMAGEN 2) Y SELECTOR DE AGENTES */}
                <div style={{
                    padding: '8px 8px 6px',
                    borderBottom: `1px solid ${ccTheme.leftSidebarBorder || '#F1F5F9'}`,
                    background: ccTheme.leftSidebarHeaderBg || '#F8FAFC',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '6px'
                }}>
                    {/* Identificación de Operador y Controles de Sonido / Sincronización */}
                    <div style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '6px'
                    }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <span style={{
                                fontSize: '0.68rem',
                                fontWeight: 700,
                                color: '#475569',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '5px',
                                background: '#F8FAFC',
                                border: '1px solid #E2E8F0',
                                padding: '3px 8px',
                                borderRadius: '6px'
                            }}>
                                <span style={{
                                    width: '7px',
                                    height: '7px',
                                    borderRadius: '50%',
                                    background: isAuthorized ? '#10B981' : '#94A3B8'
                                }} />
                                <span>Operador:</span>
                                <strong style={{ color: activeAgent.color || '#0F2942' }}>{activeAgent.fullName || activeAgent.name}</strong>
                            </span>
                        </div>

                        {/* Sonido, Tema, Final de Turno y Sync */}
                        <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexShrink: 0 }}>
                            <button
                                type="button"
                                onClick={() => setShiftSummaryModalOpen(true)}
                                title="Final de Turno: revisa mensajes enviados, casos finalizados, tipos de consultas y turnos agendados en SALUS"
                                style={{
                                    padding: '3px 8px', borderRadius: '5px',
                                    border: '1px solid #BAE6FD',
                                    background: 'linear-gradient(135deg, #0284C7 0%, #0369A1 100%)',
                                    color: '#FFFFFF',
                                    cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px',
                                    fontSize: '0.66rem', fontWeight: 800,
                                    boxShadow: '0 1px 3px rgba(2, 132, 199, 0.25)'
                                }}
                            >
                                <BarChart3 size={12} />
                                <span>Final de Turno</span>
                            </button>
                            <button
                                type="button"
                                onClick={() => setThemeModalOpen(true)}
                                title="Personalizar tema, imagen de fondo y colores"
                                style={{
                                    padding: '3px 7px', borderRadius: '5px',
                                    border: `1px solid ${ccTheme.id !== 'default' ? '#0284C7' : '#CBD5E1'}`,
                                    background: ccTheme.id !== 'default' ? '#0284C7' : '#FFFFFF',
                                    color: ccTheme.id !== 'default' ? '#FFFFFF' : '#0284C7',
                                    cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '3px',
                                    fontSize: '0.66rem', fontWeight: 700
                                }}
                            >
                                <Palette size={12} />
                                <span>Tema</span>
                            </button>
                            <button
                                type="button"
                                onClick={onToggleSound}
                                title={soundEnabled ? 'Silenciar avisos sonoros' : 'Activar sonido de nuevos mensajes'}
                                style={{
                                    padding: '3px 6px', borderRadius: '5px', border: '1px solid #CBD5E1',
                                    background: soundEnabled ? '#F0FDF4' : '#FFFFFF',
                                    color: soundEnabled ? '#16A34A' : '#94A3B8',
                                    cursor: 'pointer', display: 'flex', alignItems: 'center'
                                }}
                            >
                                {soundEnabled ? <Volume2 size={12} /> : <VolumeX size={12} />}
                            </button>
                            <button
                                type="button"
                                onClick={onReloadChats}
                                disabled={loadingLive}
                                title="Forzar sincronización inmediata"
                                style={{
                                    padding: '3px 6px', borderRadius: '5px', border: '1px solid #CBD5E1',
                                    background: '#FFFFFF', color: '#0284C7',
                                    cursor: 'pointer', display: 'flex', alignItems: 'center'
                                }}
                            >
                                <RefreshCw size={12} className={loadingLive ? 'spin' : ''} />
                            </button>
                        </div>
                    </div>
                </div>
                {/* BUSCADOR DE CHATS A MANO (NOMBRE, DNI, TELÉFONO O TEXTO EN MENSAJES) */}
                <div style={{ padding: '8px 10px', borderBottom: `1px solid ${ccTheme.leftSidebarBorder || '#E2E8F0'}`, background: ccTheme.leftSidebarBg || '#FFFFFF' }}>
                    <div style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        background: isSearching ? (ccTheme.isDark ? '#1E3A5F' : '#F0F9FF') : themeCardBg,
                        border: `1.5px solid ${isSearching ? (ccTheme.accentColor || '#0284C7') : themeCardBorder}`,
                        borderRadius: '8px',
                        padding: '6px 10px',
                        transition: 'all 0.15s ease',
                        boxShadow: isSearching ? '0 0 0 2px rgba(2, 132, 199, 0.15)' : 'none'
                    }}>
                        {searchingRemote ? (
                            <Loader2 size={15} className="animate-spin" color={ccTheme.accentColor || '#0284C7'} style={{ flexShrink: 0 }} />
                        ) : (
                            <Search size={15} color={isSearching ? (ccTheme.accentColor || '#0284C7') : themeCardSubtext} style={{ flexShrink: 0 }} />
                        )}
                        <input
                            ref={searchInputRef}
                            type="text"
                            placeholder="Buscar por nombre, DNI o texto en mensajes... (Atajo: /)"
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                            style={{
                                border: 'none',
                                background: 'transparent',
                                outline: 'none',
                                fontSize: '0.78rem',
                                color: ccTheme.leftSidebarText || '#0F172A',
                                width: '100%',
                                fontWeight: 500
                            }}
                        />
                        {searchTerm ? (
                            <button
                                type="button"
                                onClick={() => {
                                    setSearchTerm('');
                                    searchInputRef.current?.focus();
                                }}
                                title="Limpiar búsqueda (Esc)"
                                style={{
                                    border: 'none',
                                    background: '#E2E8F0',
                                    borderRadius: '50%',
                                    width: '18px',
                                    height: '18px',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    cursor: 'pointer',
                                    color: '#475569',
                                    padding: 0,
                                    flexShrink: 0
                                }}
                            >
                                <X size={11} />
                            </button>
                        ) : (
                            <span
                                title="Atajo de teclado: presiona / o Ctrl+K para buscar"
                                style={{
                                    fontSize: '0.62rem',
                                    color: '#94A3B8',
                                    background: '#F1F5F9',
                                    border: '1px solid #CBD5E1',
                                    borderRadius: '4px',
                                    padding: '1px 5px',
                                    fontWeight: 700,
                                    userSelect: 'none',
                                    flexShrink: 0
                                }}
                            >
                                /
                            </span>
                        )}
                    </div>

                    {/* Selector de Alcance y Contador al Buscar */}
                    {isSearching && (
                        <div style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            marginTop: '6px',
                            padding: '2px 2px 0 2px'
                        }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                <button
                                    type="button"
                                    onClick={() => setSearchScope('all')}
                                    style={{
                                        fontSize: '0.66rem',
                                        fontWeight: 700,
                                        padding: '2px 7px',
                                        borderRadius: '4px',
                                        border: 'none',
                                        cursor: 'pointer',
                                        background: searchScope === 'all' ? '#0284C7' : '#F1F5F9',
                                        color: searchScope === 'all' ? '#FFFFFF' : '#475569'
                                    }}
                                >
                                    🌐 Todos ({searchedChats.length})
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setSearchScope('tab')}
                                    style={{
                                        fontSize: '0.66rem',
                                        fontWeight: 700,
                                        padding: '2px 7px',
                                        borderRadius: '4px',
                                        border: 'none',
                                        cursor: 'pointer',
                                        background: searchScope === 'tab' ? '#0284C7' : '#F1F5F9',
                                        color: searchScope === 'tab' ? '#FFFFFF' : '#475569'
                                    }}
                                >
                                    📂 En esta pestaña ({filteredChats.length})
                                </button>
                            </div>
                            <span style={{ fontSize: '0.66rem', color: '#0284C7', fontWeight: 700 }}>
                                {filteredChats.length} {filteredChats.length === 1 ? 'coincidencia' : 'coincidencias'}
                            </span>
                        </div>
                    )}
                </div>

                {/* Pestañas de Filtros de Bandejas (Cuadrícula segmentada limpia de 2 filas sin scroll) */}
                <div style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '6px',
                    padding: '8px 10px',
                    borderBottom: `1px solid ${ccTheme.leftSidebarBorder || '#E2E8F0'}`,
                    background: ccTheme.leftSidebarHeaderBg || (ccTheme.isDark ? '#0F172A' : '#F8FAFC')
                }}>
                    {/* Fila 1: Bandejas de atención humana en tiempo real (50% - 50%) */}
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
                        {/* Sin Asignar */}
                        <button
                            type="button"
                            onClick={() => {
                                setFilterTab('sin_asignar');
                                setTriageFilter('all');
                                const first = chats.find(c => (!c.assignedTo && c.status === 'sin_asignar') && !isClosedOrArchived(c));
                                if (first && onSelectChat) onSelectChat(first.id);
                            }}
                            title="Pacientes esperando atención (cola general sin asignar)"
                            style={{
                                padding: '7px 10px',
                                borderRadius: '8px',
                                fontSize: '0.74rem',
                                fontWeight: 700,
                                border: filterTab === 'sin_asignar' ? '1px solid transparent' : '1px solid #CBD5E1',
                                cursor: 'pointer',
                                background: filterTab === 'sin_asignar' ? (ccTheme.accentColor || '#0284C7') : (ccTheme.isDark ? '#1E293B' : '#FFFFFF'),
                                color: filterTab === 'sin_asignar' ? '#FFFFFF' : themeCardText,
                                boxShadow: filterTab === 'sin_asignar' ? '0 2px 6px rgba(2,132,199,0.32)' : '0 1px 2px rgba(0,0,0,0.03)',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                transition: 'all 0.15s ease'
                            }}
                        >
                            <span style={{ display: 'flex', alignItems: 'center', gap: '5px', whiteSpace: 'nowrap' }}>
                                <Clock size={13} /> Sin asignar
                            </span>
                            <span style={{
                                fontSize: '0.66rem',
                                fontWeight: 800,
                                padding: '2px 8px',
                                borderRadius: '9999px',
                                background: filterTab === 'sin_asignar' ? '#FFFFFF' : '#FEF3C7',
                                color: filterTab === 'sin_asignar' ? '#0284C7' : '#B45309',
                                border: filterTab === 'sin_asignar' ? 'none' : '1px solid #FDE68A'
                            }}>
                                {chats.filter(c => !c.isPortalChat && (!c.assignedTo && c.status === 'sin_asignar') && !isClosedOrArchived(c)).length}
                            </span>
                        </button>

                        {/* Mis Chats */}
                        <button
                            type="button"
                            onClick={() => {
                                setFilterTab('asignadas_mi');
                                const first = chats.find(c => {
                                    const a = (c.assignedTo || '').toLowerCase();
                                    return (myAliases.includes(a) || (c.assignedToName || '').toLowerCase().includes(activeAgent.name.toLowerCase())) && !isClosedOrArchived(c);
                                });
                                if (first && onSelectChat) onSelectChat(first.id);
                            }}
                            title="Mis conversaciones asignadas activas"
                            style={{
                                padding: '7px 10px',
                                borderRadius: '8px',
                                fontSize: '0.74rem',
                                fontWeight: 700,
                                border: filterTab === 'asignadas_mi' ? '1px solid transparent' : '1px solid #CBD5E1',
                                cursor: 'pointer',
                                background: filterTab === 'asignadas_mi' ? (ccTheme.accentColor || '#0284C7') : (ccTheme.isDark ? '#1E293B' : '#FFFFFF'),
                                color: filterTab === 'asignadas_mi' ? '#FFFFFF' : themeCardText,
                                boxShadow: filterTab === 'asignadas_mi' ? '0 2px 6px rgba(2,132,199,0.32)' : '0 1px 2px rgba(0,0,0,0.03)',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                transition: 'all 0.15s ease'
                            }}
                        >
                            <span style={{ display: 'flex', alignItems: 'center', gap: '5px', whiteSpace: 'nowrap' }}>
                                <User size={13} /> Mis chats
                            </span>
                            <span style={{
                                fontSize: '0.66rem',
                                fontWeight: 800,
                                padding: '2px 8px',
                                borderRadius: '9999px',
                                background: filterTab === 'asignadas_mi' ? '#FFFFFF' : '#E0F2FE',
                                color: filterTab === 'asignadas_mi' ? '#0284C7' : '#0369A1',
                                border: filterTab === 'asignadas_mi' ? 'none' : '1px solid #BAE6FD'
                            }}>
                                {chats.filter(c => {
                                    if (c.isPortalChat) return false;
                                    const a = (c.assignedTo || '').toLowerCase();
                                    return (myAliases.includes(a) || (c.assignedToName || '').toLowerCase().includes(activeAgent.name.toLowerCase())) && !isClosedOrArchived(c);
                                }).length}
                            </span>
                        </button>
                    </div>

                    {/* Fila 2: Supervisión, Bot y Archivo (33% - 33% - 33%) */}
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '6px' }}>
                        {/* Bot */}
                        <button
                            type="button"
                            onClick={() => {
                                setFilterTab('bot');
                                const first = chats.find(c => (c.status === 'bot' || (c.botActive && c.status !== 'sin_asignar' && !c.assignedTo)) && !isClosedOrArchived(c));
                                if (first && onSelectChat) onSelectChat(first.id);
                            }}
                            title="Conversaciones en triage automático por el chatbot"
                            style={{
                                padding: '6px 8px',
                                borderRadius: '8px',
                                fontSize: '0.72rem',
                                fontWeight: 700,
                                border: filterTab === 'bot' ? '1px solid transparent' : '1px solid #CBD5E1',
                                cursor: 'pointer',
                                background: filterTab === 'bot' ? '#7C3AED' : (ccTheme.isDark ? '#1E293B' : '#FFFFFF'),
                                color: filterTab === 'bot' ? '#FFFFFF' : themeCardText,
                                boxShadow: filterTab === 'bot' ? '0 2px 5px rgba(124, 58, 237, 0.28)' : '0 1px 2px rgba(0,0,0,0.03)',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                gap: '5px',
                                transition: 'all 0.15s ease'
                            }}
                        >
                            <Bot size={13} />
                            <span>Bot</span>
                            <span style={{
                                fontSize: '0.64rem',
                                fontWeight: 800,
                                padding: '1px 6px',
                                borderRadius: '9999px',
                                background: filterTab === 'bot' ? '#FFFFFF' : '#F3E8FF',
                                color: filterTab === 'bot' ? '#7C3AED' : '#6B21A8',
                                border: filterTab === 'bot' ? 'none' : '1px solid #E9D5FF'
                            }}>
                                {chats.filter(c => !c.isPortalChat && (c.status === 'bot' || (c.botActive && c.status !== 'sin_asignar' && !c.assignedTo)) && !isClosedOrArchived(c)).length}
                            </span>
                        </button>

                        {/* Otras */}
                        <button
                            type="button"
                            onClick={() => {
                                setFilterTab('asignadas_otros');
                                const first = chats.find(c => {
                                    const a = (c.assignedTo || '').toLowerCase();
                                    return a && !myAliases.includes(a) && !(c.assignedToName || '').toLowerCase().includes(activeAgent.name.toLowerCase()) && !isClosedOrArchived(c);
                                });
                                if (first && onSelectChat) onSelectChat(first.id);
                            }}
                            title="Conversaciones asignadas a otras agentes"
                            style={{
                                padding: '6px 8px',
                                borderRadius: '8px',
                                fontSize: '0.72rem',
                                fontWeight: 700,
                                border: filterTab === 'asignadas_otros' ? '1px solid transparent' : '1px solid #CBD5E1',
                                cursor: 'pointer',
                                background: filterTab === 'asignadas_otros' ? (ccTheme.accentColor || '#0284C7') : (ccTheme.isDark ? '#1E293B' : '#FFFFFF'),
                                color: filterTab === 'asignadas_otros' ? '#FFFFFF' : themeCardText,
                                boxShadow: filterTab === 'asignadas_otros' ? '0 2px 5px rgba(2,132,199,0.28)' : '0 1px 2px rgba(0,0,0,0.03)',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                gap: '5px',
                                transition: 'all 0.15s ease'
                            }}
                        >
                            <Users size={13} />
                            <span>Otras</span>
                            <span style={{
                                fontSize: '0.64rem',
                                fontWeight: 800,
                                padding: '1px 6px',
                                borderRadius: '9999px',
                                background: filterTab === 'asignadas_otros' ? '#FFFFFF' : '#F1F5F9',
                                color: filterTab === 'asignadas_otros' ? '#0284C7' : '#475569',
                                border: filterTab === 'asignadas_otros' ? 'none' : '1px solid #E2E8F0'
                            }}>
                                {chats.filter(c => {
                                    if (c.isPortalChat) return false;
                                    const a = (c.assignedTo || '').toLowerCase();
                                    return a && !myAliases.includes(a) && !(c.assignedToName || '').toLowerCase().includes(activeAgent.name.toLowerCase()) && !isClosedOrArchived(c);
                                }).length}
                            </span>
                        </button>

                        {/* Finalizados (SIN NÚMERO / CONTADOR) */}
                        <button
                            type="button"
                            onClick={() => {
                                setFilterTab('finalizados');
                                setTriageFilter('all');
                                const allClosed = [...chats.filter(c => isClosedOrArchived(c)), ...archivedChats];
                                allClosed.sort((a, b) => {
                                    const aTime = a.closedAt ? new Date(a.closedAt).getTime() : (a.closed_at ? new Date(a.closed_at).getTime() : (a.updated_at ? new Date(a.updated_at).getTime() : (a.lastMessageTimestamp || 0)));
                                    const bTime = b.closedAt ? new Date(b.closedAt).getTime() : (b.closed_at ? new Date(b.closed_at).getTime() : (b.updated_at ? new Date(b.updated_at).getTime() : (b.lastMessageTimestamp || 0)));
                                    return bTime - aTime;
                                });
                                const topClosed = allClosed[0];
                                if (topClosed && onSelectChat) onSelectChat(topClosed.id);
                            }}
                            title="Historial de conversaciones finalizadas y resueltas"
                            style={{
                                padding: '6px 8px',
                                borderRadius: '8px',
                                fontSize: '0.72rem',
                                fontWeight: 700,
                                border: filterTab === 'finalizados' ? '1px solid transparent' : '1px solid #CBD5E1',
                                cursor: 'pointer',
                                background: filterTab === 'finalizados' ? '#059669' : (ccTheme.isDark ? '#1E293B' : '#FFFFFF'),
                                color: filterTab === 'finalizados' ? '#FFFFFF' : themeCardText,
                                boxShadow: filterTab === 'finalizados' ? '0 2px 5px rgba(5,150,105,0.28)' : '0 1px 2px rgba(0,0,0,0.03)',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                gap: '5px',
                                transition: 'all 0.15s ease'
                            }}
                        >
                            <Archive size={13} />
                            <span>Finalizados</span>
                        </button>
                    </div>

                    {/* Fila 3: Pestaña integrada Portal del Paciente (solo visible para lmarinero durante despliegue) */}
                    {isStrictLMarinero && (() => {
                        const isPortalTabActive = filterTab === 'portal_paciente';
                        const activePortalCount = chats.filter(c => c.isPortalChat && !isClosedOrArchived(c)).length;
                        return (
                            <>
                                <button
                                    type="button"
                                    onClick={() => {
                                        setFilterTab('portal_paciente');
                                        setTriageFilter('all');
                                        const firstPortal = chats.find(c => c.isPortalChat && !isClosedOrArchived(c)) || chats.find(c => c.isPortalChat);
                                        if (firstPortal && onSelectChat) onSelectChat(firstPortal.id);
                                    }}
                                    title="Atender consultas en vivo del Portal del Paciente (/portal) con las mismas plantillas y herramientas de WhatsApp"
                                    style={{
                                        width: '100%',
                                        marginTop: '6px',
                                        padding: '7px 10px',
                                        borderRadius: '8px',
                                        fontSize: '0.74rem',
                                        fontWeight: 800,
                                        border: isPortalTabActive ? '1.5px solid #003B73' : pendingPortalCount > 0 ? '1px solid #0071E3' : '1px solid #BFDBFE',
                                        cursor: 'pointer',
                                        background: (isPortalTabActive || pendingPortalCount > 0)
                                            ? 'linear-gradient(135deg, #003B73 0%, #0071E3 100%)'
                                            : (ccTheme.isDark ? '#1E293B' : '#EFF6FF'),
                                        color: (isPortalTabActive || pendingPortalCount > 0) ? '#FFFFFF' : '#003B73',
                                        boxShadow: (isPortalTabActive || pendingPortalCount > 0) ? '0 3px 10px rgba(0, 113, 227, 0.28)' : '0 1px 2px rgba(0,0,0,0.03)',
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'space-between',
                                        transition: 'all 0.15s ease'
                                    }}
                                >
                                    <span style={{ display: 'flex', alignItems: 'center', gap: '6px', whiteSpace: 'nowrap' }}>
                                        <HeartPulse size={14} /> Portal del Paciente
                                    </span>
                                    <span style={{
                                        fontSize: '0.66rem',
                                        fontWeight: 800,
                                        padding: '2px 8px',
                                        borderRadius: '9999px',
                                        background: (isPortalTabActive || pendingPortalCount > 0) ? '#FFFFFF' : '#DBEAFE',
                                        color: (isPortalTabActive || pendingPortalCount > 0) ? '#003B73' : '#1D4ED8',
                                    }}>
                                        {pendingPortalCount > 0 ? `${pendingPortalCount} en espera` : activePortalCount}
                                    </span>
                                </button>

                                {isPortalTabActive && (
                                    <div style={{ display: 'flex', gap: '4px', marginTop: '5px', flexWrap: 'wrap' }}>
                                        {[
                                            { id: 'all', label: 'Activos' },
                                            { id: 'portal_waiting', label: 'En espera' },
                                            { id: 'portal_mine', label: 'Mis chats' },
                                            { id: 'portal_closed', label: 'Finalizados' },
                                        ].map(sf => (
                                            <button
                                                key={sf.id}
                                                type="button"
                                                onClick={() => setTriageFilter(sf.id)}
                                                style={{
                                                    flex: 1,
                                                    padding: '3px 6px',
                                                    borderRadius: '6px',
                                                    fontSize: '0.65rem',
                                                    fontWeight: 700,
                                                    cursor: 'pointer',
                                                    border: triageFilter === sf.id ? '1px solid #0071E3' : '1px solid #CBD5E1',
                                                    background: triageFilter === sf.id ? '#DBEAFE' : '#FFFFFF',
                                                    color: triageFilter === sf.id ? '#003B73' : '#64748B',
                                                    whiteSpace: 'nowrap',
                                                }}
                                            >
                                                {sf.label}
                                            </button>
                                        ))}
                                    </div>
                                )}
                            </>
                        );
                    })()}
                </div>


                {/* BARRA DE ACCIONES RÁPIDAS: BARRIDO +24H · CANCELACIONES · PASE DE GUARDIA */}
                <div style={{
                    display: 'flex',
                    alignItems: 'center',
                    padding: '6px 8px',
                    background: ccTheme.isDark ? '#0F172A' : '#F8FAFC',
                    borderBottom: `1px solid ${ccTheme.leftSidebarBorder || '#E2E8F0'}`,
                    gap: '5px'
                }}>
                    {/* Botón Barrido Inactivos +24h: Exclusivo para perfil lmarinero */}
                    {isStrictLMarinero && (
                        <button
                            type="button"
                            onClick={() => setSweepModalOpen(true)}
                            title="Barrer inactivos (+24h / +8h / +4h / +2h): archiva en lote conversaciones sin actividad con ventana Meta WhatsApp expirada (Exclusivo lmarinero)"
                            style={{
                                flex: 1,
                                minWidth: 0,
                                height: '28px',
                                padding: '0 6px',
                                borderRadius: '8px',
                                border: inactive24hCount > 0 ? '1px solid #6EE7B7' : '1px solid #CBD5E1',
                                background: inactive24hCount > 0 ? '#ECFDF5' : (ccTheme.isDark ? '#1E293B' : '#FFFFFF'),
                                color: inactive24hCount > 0 ? '#047857' : '#0F766E',
                                fontSize: '0.67rem',
                                fontWeight: 700,
                                cursor: 'pointer',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                gap: '4px',
                                whiteSpace: 'nowrap',
                                boxShadow: '0 1px 2px rgba(15, 23, 42, 0.04)'
                            }}
                        >
                            <Brush size={11} color={inactive24hCount > 0 ? '#059669' : '#0F766E'} style={{ flexShrink: 0 }} />
                            <span>Barrer +24h</span>
                            {inactive24hCount > 0 && (
                                <span style={{
                                    fontSize: '0.60rem',
                                    background: '#059669',
                                    color: '#FFFFFF',
                                    padding: '1px 5px',
                                    borderRadius: '999px',
                                    fontWeight: 800,
                                    lineHeight: 1.1
                                }}>
                                    {inactive24hCount}
                                </span>
                            )}
                        </button>
                    )}

                    <button
                        type="button"
                        onClick={() => onNavigateTab && onNavigateTab('cancelaciones')}
                        title="Bolsa de Turnos a Cancelar en SALUS"
                        style={{
                            flex: 1,
                            minWidth: 0,
                            height: '28px',
                            padding: '0 6px',
                            borderRadius: '8px',
                            border: pendingCancelacionesCount > 0 ? '1px solid #FCA5A5' : '1px solid #CBD5E1',
                            background: pendingCancelacionesCount > 0 ? '#FEF2F2' : (ccTheme.isDark ? '#1E293B' : '#FFFFFF'),
                            color: pendingCancelacionesCount > 0 ? '#DC2626' : '#475569',
                            fontSize: '0.67rem',
                            fontWeight: 700,
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: '4px',
                            whiteSpace: 'nowrap',
                            boxShadow: '0 1px 2px rgba(15, 23, 42, 0.04)'
                        }}
                    >
                        <CalendarX size={11} color={pendingCancelacionesCount > 0 ? '#DC2626' : '#64748B'} style={{ flexShrink: 0 }} />
                        <span>Cancelaciones</span>
                        {pendingCancelacionesCount > 0 && (
                            <span style={{
                                fontSize: '0.60rem',
                                background: '#DC2626',
                                color: '#FFFFFF',
                                padding: '1px 5px',
                                borderRadius: '999px',
                                fontWeight: 800,
                                lineHeight: 1.1
                            }}>
                                {pendingCancelacionesCount}
                            </span>
                        )}
                    </button>

                    {myAssignedChats.length > 0 && (
                        <button
                            type="button"
                            onClick={() => setHandoverModalOpen(true)}
                            title="Traspaso de Turno / Pase de Guardia: reasigna todas tus conversaciones al terminar tu horario"
                            style={{
                                flex: 1,
                                minWidth: 0,
                                height: '28px',
                                padding: '0 7px',
                                borderRadius: '8px',
                                border: 'none',
                                background: 'linear-gradient(135deg, #0284C7 0%, #0369A1 100%)',
                                color: '#FFFFFF',
                                fontSize: '0.67rem',
                                fontWeight: 800,
                                cursor: 'pointer',
                                whiteSpace: 'nowrap',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                gap: '4px',
                                boxShadow: '0 1px 3px rgba(2, 132, 199, 0.28)'
                            }}
                        >
                            <ArrowRightLeft size={11} style={{ flexShrink: 0 }} />
                            <span>Pase ({myAssignedChats.length})</span>
                        </button>
                    )}
                </div>

                {/* SUB-FILTROS DE MIS CHATS (Filtro rápido Turnos Online cuando existen conversaciones de Turnos Online) */}
                {filterTab === 'asignadas_mi' && (() => {
                    const myTurnosOnlineCount = myAssignedChats.filter(c => isTurnosOnlineChat(c)).length;
                    if (myTurnosOnlineCount === 0 && triageFilter !== 'turnos_online') return null;
                    const isActiveTO = triageFilter === 'turnos_online';
                    return (
                        <div style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '5px',
                            padding: '5px 8px',
                            background: ccTheme.isDark ? '#0F172A' : '#FFF7ED',
                            borderBottom: `1px solid ${ccTheme.isDark ? '#7C2D12' : '#FED7AA'}`,
                            overflowX: 'auto',
                            flexWrap: 'nowrap'
                        }}>
                            <button
                                type="button"
                                onClick={() => setTriageFilter('all')}
                                style={{
                                    padding: '2px 8px', borderRadius: '10px', fontSize: '0.63rem', fontWeight: 700,
                                    border: triageFilter === 'all' ? '1px solid #0284C7' : `1px solid ${ccTheme.leftSidebarBorder || '#E2E8F0'}`,
                                    background: triageFilter === 'all' ? '#E0F2FE' : '#FFFFFF',
                                    color: triageFilter === 'all' ? '#0284C7' : '#64748B',
                                    cursor: 'pointer', whiteSpace: 'nowrap', flexShrink: 0
                                }}
                            >
                                Todos ({myAssignedChats.length})
                            </button>
                            <button
                                type="button"
                                onClick={() => setTriageFilter(isActiveTO ? 'all' : 'turnos_online')}
                                style={{
                                    padding: '2px 9px', borderRadius: '10px', fontSize: '0.63rem', fontWeight: 800,
                                    border: isActiveTO ? '1px solid #C2410C' : '1px solid #FDBA74',
                                    background: isActiveTO ? 'linear-gradient(135deg, #EA580C 0%, #D97706 100%)' : '#FFEDD5',
                                    color: isActiveTO ? '#FFFFFF' : '#C2410C',
                                    cursor: 'pointer', whiteSpace: 'nowrap', flexShrink: 0,
                                    display: 'flex', alignItems: 'center', gap: '4px',
                                    boxShadow: isActiveTO ? '0 1px 4px rgba(234, 88, 12, 0.3)' : 'none'
                                }}
                            >
                                <CalendarCheck size={10} strokeWidth={2.5} />
                                <span>Turnos Online</span>
                                <span style={{
                                    fontSize: '0.60rem', fontWeight: 800,
                                    padding: '0px 5px', borderRadius: '7px',
                                    background: isActiveTO ? '#FFFFFF' : '#EA580C',
                                    color: isActiveTO ? '#C2410C' : '#FFFFFF'
                                }}>{myTurnosOnlineCount}</span>
                            </button>
                        </div>
                    );
                })()}

                {/* SUB-FILTROS DE AGENTES (solo visibles en tab Otras) */}
                {filterTab === 'asignadas_otros' && (() => {
                    const otherAgents = CONTACT_CENTER_AGENTS.filter(a => a.id !== activeAgent?.id);
                    if (otherAgents.length === 0) return null;
                    return (
                        <div style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '4px',
                            padding: '5px 8px',
                            background: ccTheme.isDark ? '#0F172A' : '#F8FAFC',
                            borderBottom: `1px solid ${ccTheme.leftSidebarBorder || '#E2E8F0'}`,
                            overflowX: 'auto',
                            flexWrap: 'nowrap'
                        }}>
                            {/* Chip "Todos" para ver de todas las otras agentes */}
                            <button
                                type="button"
                                onClick={() => setTriageFilter('all')}
                                style={{
                                    padding: '2px 8px', borderRadius: '10px', fontSize: '0.63rem', fontWeight: 700,
                                    border: triageFilter === 'all' ? '1px solid #0284C7' : `1px solid ${ccTheme.leftSidebarBorder || '#E2E8F0'}`,
                                    background: triageFilter === 'all' ? '#E0F2FE' : 'transparent',
                                    color: triageFilter === 'all' ? '#0284C7' : '#64748B',
                                    cursor: 'pointer', whiteSpace: 'nowrap', flexShrink: 0
                                }}
                            >
                                Todas
                            </button>

                            {/* Un chip por agente */}
                            {otherAgents.map(agent => {
                                const agentChats = chats.filter(c => {
                                    const a = (c.assignedTo || '').toLowerCase();
                                    return (a === agent.id.toLowerCase() || (c.assignedToName || '').toLowerCase().includes(agent.name.toLowerCase())) && !isClosedOrArchived(c);
                                });
                                const isActive = triageFilter === `agent_${agent.id}`;
                                return (
                                    <button
                                        key={agent.id}
                                        type="button"
                                        onClick={() => setTriageFilter(isActive ? 'all' : `agent_${agent.id}`)}
                                        style={{
                                            padding: '2px 8px', borderRadius: '10px', fontSize: '0.63rem', fontWeight: 700,
                                            border: isActive ? `1px solid ${agent.color || '#0284C7'}` : `1px solid ${ccTheme.leftSidebarBorder || '#E2E8F0'}`,
                                            background: isActive ? (agent.color || '#0284C7') + '22' : 'transparent',
                                            color: isActive ? (agent.color || '#0284C7') : '#64748B',
                                            cursor: 'pointer', whiteSpace: 'nowrap', flexShrink: 0,
                                            display: 'flex', alignItems: 'center', gap: '4px'
                                        }}
                                    >
                                        <span style={{
                                            width: '6px', height: '6px', borderRadius: '50%',
                                            background: agent.color || '#0284C7',
                                            display: 'inline-block', flexShrink: 0
                                        }} />
                                        {agent.name.split(' ')[0]}
                                        {agentChats.length > 0 && (
                                            <span style={{
                                                fontSize: '0.60rem', fontWeight: 800,
                                                padding: '0px 4px', borderRadius: '7px',
                                                background: isActive ? (agent.color || '#0284C7') : '#E2E8F0',
                                                color: isActive ? '#fff' : '#475569'
                                            }}>{agentChats.length}</span>
                                        )}
                                    </button>
                                );
                            })}
                        </div>
                    );
                })()}


                {/* BARRA DE SELECCIÓN Y ACCIONES MASIVAS — compacta para sidebar */}
                <div style={{
                    display: 'flex',
                    flexDirection: selectedChatIds.size > 0 ? 'column' : 'row',
                    gap: selectedChatIds.size > 0 ? '4px' : '0',
                    alignItems: selectedChatIds.size > 0 ? 'stretch' : 'center',
                    justifyContent: 'space-between',
                    padding: '5px 10px',
                    background: selectedChatIds.size > 0
                        ? themeCardSelectedBg
                        : (ccTheme.leftSidebarHeaderBg || (ccTheme.isDark ? '#0F172A' : '#F8FAFC')),
                    borderBottom: `1px solid ${ccTheme.leftSidebarBorder || '#E2E8F0'}`,
                    transition: 'background 0.15s ease'
                }}>
                    {/* Fila 1: Checkbox + contador + limpiar */}
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                        <label style={{ display: 'flex', alignItems: 'center', gap: '5px', cursor: 'pointer', fontWeight: 700, color: themeCardText, userSelect: 'none', fontSize: '0.68rem' }}>
                            <input
                                type="checkbox"
                                checked={selectableChats.length > 0 && selectableChats.every(c => selectedChatIds.has(c.id))}
                                onChange={handleSelectAllVisible}
                                disabled={selectableChats.length === 0}
                                style={{ cursor: 'pointer', width: '13px', height: '13px', accentColor: ccTheme.accentColor || '#2563EB' }}
                            />
                            {selectedChatIds.size > 0
                                ? <span>{selectedChatIds.size} sel.</span>
                                : <span>Todos ({selectableChats.length})</span>}
                        </label>
                        {selectedChatIds.size > 0 && (
                            <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                <button
                                    type="button"
                                    onClick={handleClearSelection}
                                    style={{
                                        background: 'transparent',
                                        border: 'none',
                                        color: themeCardSubtext,
                                        fontSize: '0.64rem',
                                        fontWeight: 600,
                                        cursor: 'pointer',
                                        padding: '2px 4px',
                                        textDecoration: 'underline'
                                    }}
                                >
                                    Limpiar
                                </button>
                                <span style={{ fontSize: '0.62rem', color: themeCardSubtext }}>
                                    {filteredChats.length} chats
                                </span>
                            </div>
                        )}
                    </div>

                    {/* Fila 2: Botones de acción (solo cuando hay selección) */}
                    {selectedChatIds.size > 0 && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                            <button
                                type="button"
                                onClick={handleConfirmBulkAssign}
                                disabled={isBulkAssigning}
                                style={{
                                    flex: 1,
                                    background: '#2563EB',
                                    color: '#FFFFFF',
                                    border: 'none',
                                    borderRadius: '5px',
                                    padding: '4px 0',
                                    fontSize: '0.64rem',
                                    fontWeight: 800,
                                    cursor: isBulkAssigning ? 'not-allowed' : 'pointer',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    gap: '4px',
                                    boxShadow: '0 1px 3px rgba(37,99,235,0.25)',
                                    opacity: isBulkAssigning ? 0.7 : 1
                                }}
                                title={`Asignar ${selectedChatIds.size} conversaciones a ${activeAgent.name}`}
                            >
                                <UserCheck size={12} />
                                {isBulkAssigning ? '...' : 'Asignarme'}
                            </button>
                            <button
                                type="button"
                                onClick={() => setBulkCloseModalOpen(true)}
                                style={{
                                    flex: 1,
                                    background: '#DC2626',
                                    color: '#FFFFFF',
                                    border: 'none',
                                    borderRadius: '5px',
                                    padding: '4px 0',
                                    fontSize: '0.64rem',
                                    fontWeight: 800,
                                    cursor: 'pointer',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    gap: '4px',
                                    boxShadow: '0 1px 3px rgba(220,38,38,0.25)'
                                }}
                                title={`Finalizar ${selectedChatIds.size} conversaciones`}
                            >
                                <CheckCircle2 size={12} />
                                Finalizar
                            </button>
                        </div>
                    )}
                </div>

                {/* Lista de Chats con Tags de Asignación y Último en Responder */}
                <div style={{ flex: 1, overflowY: 'auto' }}>
                    {filteredChats.length === 0 ? (
                        <div style={{ padding: '36px 16px', textAlign: 'center', color: themeCardSubtext }}>
                            {isSearching ? (
                                <>
                                    <Search size={28} color={themeCardSubtext} style={{ margin: '0 auto 8px', opacity: 0.6 }} />
                                    <div style={{ fontSize: '0.82rem', fontWeight: 700, color: themeCardText, marginBottom: '4px' }}>
                                        Sin resultados para "{searchTerm}"
                                    </div>
                                    <div style={{ fontSize: '0.72rem', color: themeCardSubtext, lineHeight: '1.4', maxWidth: '240px', margin: '0 auto 12px' }}>
                                        Verifica el DNI, apellido del paciente o busca palabras clave dentro de los mensajes.
                                    </div>
                                    {searchScope === 'tab' && searchedChats.length > 0 && (
                                        <button
                                            type="button"
                                            onClick={() => setSearchScope('all')}
                                            style={{
                                                fontSize: '0.72rem', fontWeight: 700, padding: '5px 12px',
                                                background: themeCardSelectedBg, color: ccTheme.accentColor || '#1E40AF', border: `1px solid ${themeCardBorder}`,
                                                borderRadius: '6px', cursor: 'pointer', marginBottom: '8px'
                                            }}
                                        >
                                            Ver {searchedChats.length} coincidencias en otras carpetas
                                        </button>
                                    )}
                                    <button
                                        type="button"
                                        onClick={() => setSearchTerm('')}
                                        style={{
                                            display: 'block', margin: '6px auto 0',
                                            fontSize: '0.72rem', color: ccTheme.accentColor || '#0284C7', background: 'transparent',
                                            border: 'none', cursor: 'pointer', textDecoration: 'underline'
                                        }}
                                    >
                                        Limpiar búsqueda
                                    </button>
                                </>
                            ) : (
                                <>
                                    <MessageSquare size={24} color={themeCardSubtext} style={{ margin: '0 auto 8px', opacity: 0.5 }} />
                                    <div style={{ fontSize: '0.78rem', fontWeight: 600, color: themeCardSubtext }}>No hay conversaciones en esta carpeta</div>
                                    {filterTab === 'sin_asignar' && chats.some(c => (c.status === 'bot' || (c.botActive && c.status !== 'sin_asignar' && !c.assignedTo)) && !isClosedOrArchived(c)) && (
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setFilterTab('bot');
                                                const first = chats.find(c => (c.status === 'bot' || (c.botActive && c.status !== 'sin_asignar' && !c.assignedTo)) && !isClosedOrArchived(c));
                                                if (first && onSelectChat) onSelectChat(first.id);
                                            }}
                                            style={{
                                                marginTop: '10px',
                                                padding: '5px 12px',
                                                borderRadius: '6px',
                                                border: '1px solid #C4B5FD',
                                                background: '#F5F3FF',
                                                color: '#6D28D9',
                                                fontSize: '0.73rem',
                                                fontWeight: 700,
                                                cursor: 'pointer',
                                                display: 'inline-flex',
                                                alignItems: 'center',
                                                gap: '5px'
                                            }}
                                        >
                                            <Bot size={13} /> Ver {chats.filter(c => (c.status === 'bot' || (c.botActive && c.status !== 'sin_asignar' && !c.assignedTo)) && !isClosedOrArchived(c)).length} chats en Bot
                                        </button>
                                    )}
                                </>
                            )}
                        </div>
                    ) : (
                        filteredChats.map(chat => {
                            const isSelected = matchChat(chat, selectedChat.id);
                            const isChecked = selectedChatIds.has(chat.id);
                            const isClosed = isClosedOrArchived(chat);
                            const assignedAgent = chat.assignedTo ? getAgentById(chat.assignedTo) : null;
                            const chatIsLocked = isChatLockedForUser(chat, activeAgent.id, currentUser);
                            const chatIsMine = chat.assignedTo && chat.assignedTo.toLowerCase() === activeAgent.id.toLowerCase();
                            const isTurnosOnline = isTurnosOnlineChat(chat);

                            const incomingMsgs = (chat.messages || []).filter(m => m.direction === 'incoming' || m.sender === 'patient').length;
                            const readAtCount = readChatMsgCountRef.current.get(chat.id);
                            const chatUnreadCount = (chat.unread && readAtCount === undefined)
                                ? Math.max(1, incomingMsgs)
                                : (readAtCount !== undefined ? Math.max(0, incomingMsgs - readAtCount) : 0);
                            const isChatUnread = chatUnreadCount > 0 && !isClosed;

                            return (
                                <div
                                    key={chat.id}
                                    onClick={() => {
                                        const currentIncoming = (chat.messages || []).filter(m => m.direction === 'incoming' || m.sender === 'patient').length;
                                        readChatMsgCountRef.current.set(chat.id, currentIncoming);
                                        // No conmutar forzadamente de pastilla: el operador permanece en la pastilla donde decidió estar
                                        if (onSelectChat) onSelectChat(chat.id);
                                    }}
                                    style={{
                                        padding: '7px 10px',
                                        borderBottom: isTurnosOnline
                                            ? `1px solid ${ccTheme.isDark ? '#7C2D12' : '#FED7AA'}`
                                            : `1px solid ${themeCardBorder}`,
                                        cursor: 'pointer',
                                        background: isSelected
                                            ? (isTurnosOnline ? (ccTheme.isDark ? '#431407' : '#FFEDD5') : themeCardSelectedBg)
                                            : isChecked
                                                ? (ccTheme.isDark ? '#064E3B' : '#F0FDF4')
                                                : isTurnosOnline
                                                    ? (isChatUnread
                                                        ? (ccTheme.isDark ? '#541C0A' : '#FED7AA')
                                                        : (ccTheme.isDark ? '#2A1205' : '#FFF7ED'))
                                                    : isChatUnread
                                                        ? (ccTheme.isDark ? '#172554' : '#DBEAFE')
                                                        : (getChatSalusAudit(chat)?.isAlert)
                                                            ? (ccTheme.isDark ? '#3B0A0A' : '#FEF2F2')
                                                            : (getChatSalusAudit(chat)?.isPending)
                                                                ? (ccTheme.isDark ? '#3B1F0A' : '#FFFDF5')
                                                                : themeCardBg,
                                        borderLeft: isTurnosOnline
                                            ? '4px solid #EA580C'
                                            : isSelected
                                                ? `4px solid ${ccTheme.accentColor || '#1E40AF'}`
                                                : isChecked
                                                    ? '4px solid #16A34A'
                                                    : isChatUnread
                                                        ? '4px solid #2563EB'
                                                        : (getChatSalusAudit(chat)?.isAlert)
                                                            ? '4px solid #DC2626'
                                                            : (getChatSalusAudit(chat)?.isPending)
                                                                ? '4px solid #F59E0B'
                                                                : '4px solid transparent',
                                        transition: 'background 0.15s',
                                        position: 'relative'
                                    }}
                                >
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '2px' }}>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                            {/* Checkbox de selección para finalización masiva */}
                                            {!isClosed && (
                                                <input
                                                    type="checkbox"
                                                    checked={isChecked}
                                                    onChange={(e) => {
                                                        e.stopPropagation();
                                                        toggleSelectChat(chat.id);
                                                    }}
                                                    onClick={(e) => e.stopPropagation()}
                                                    style={{
                                                        cursor: 'pointer',
                                                        width: '13px',
                                                        height: '13px',
                                                        accentColor: '#16A34A',
                                                        flexShrink: 0
                                                    }}
                                                    title="Seleccionar para finalizar masivamente"
                                                />
                                            )}
                                            {chat.avatarUrl ? (
                                                <img
                                                    src={chat.avatarUrl}
                                                    alt={getCleanChatName(chat)}
                                                    style={{
                                                        width: '22px', height: '22px', borderRadius: '50%',
                                                        objectFit: 'cover', flexShrink: 0
                                                    }}
                                                    onError={(e) => { e.currentTarget.style.display = 'none'; }}
                                                />
                                            ) : (
                                                <div style={{
                                                    width: '22px', height: '22px', borderRadius: '50%',
                                                    background: isTurnosOnline ? '#EA580C' : (chat.avatarColor || '#1E40AF'), color: '#FFF',
                                                    fontSize: '0.58rem', fontWeight: 800, display: 'flex',
                                                    alignItems: 'center', justifyContent: 'center', flexShrink: 0,
                                                    boxShadow: isTurnosOnline ? '0 1px 3px rgba(234, 88, 12, 0.35)' : 'none'
                                                }}>
                                                    {getChatAvatarInitials(chat)}
                                                </div>
                                            )}
                                            <div style={{ minWidth: 0 }}>
                                                <span style={{ fontSize: '0.73rem', fontWeight: 700, color: isTurnosOnline ? (ccTheme.isDark ? '#FDBA74' : '#9A3412') : (isSelected ? (ccTheme.accentColor || (ccTheme.isDark ? '#38BDF8' : '#1E40AF')) : themeCardText), display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                                    {getCleanChatName(chat)}
                                                </span>
                                                <div style={{ fontSize: '0.60rem', color: themeCardSubtext }}>
                                                    +{chat.phone}
                                                </div>
                                            </div>
                                        </div>
                                        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '2px' }}>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                                {isStrictLMarinero && (
                                                    <button
                                                        type="button"
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            setChatTargetToDelete(chat);
                                                            setDeleteContextModalOpen(true);
                                                        }}
                                                        title="Solo lmarinero: Borrar historial y eliminar contexto de IA"
                                                        style={{
                                                            border: 'none',
                                                            background: 'transparent',
                                                            color: '#EF4444',
                                                            cursor: 'pointer',
                                                            padding: '2px 4px',
                                                            borderRadius: '4px',
                                                            display: 'inline-flex',
                                                            alignItems: 'center',
                                                            opacity: 0.6,
                                                            transition: 'all 0.15s ease'
                                                        }}
                                                        onMouseEnter={(e) => { e.currentTarget.style.opacity = '1'; e.currentTarget.style.background = '#FEE2E2'; }}
                                                        onMouseLeave={(e) => { e.currentTarget.style.opacity = '0.6'; e.currentTarget.style.background = 'transparent'; }}
                                                    >
                                                        <Trash2 size={12} />
                                                    </button>
                                                )}
                                                <span style={{ fontSize: '0.68rem', color: isChatUnread ? '#1D4ED8' : themeCardSubtext, fontWeight: isChatUnread ? 700 : 400 }}>
                                                    {chat.timeAgo}
                                                </span>
                                            </div>

                                            {/* Badge de mensajes sin leer estilo WhatsApp */}
                                            {isChatUnread && chatUnreadCount > 0 && (
                                                <span style={{
                                                    display: 'flex',
                                                    alignItems: 'center',
                                                    justifyContent: 'center',
                                                    minWidth: '18px',
                                                    height: '18px',
                                                    padding: '0 5px',
                                                    borderRadius: '10px',
                                                    background: '#25D366',
                                                    color: '#FFFFFF',
                                                    fontSize: '0.62rem',
                                                    fontWeight: 800,
                                                    lineHeight: 1,
                                                    boxShadow: '0 1px 3px rgba(37, 211, 102, 0.4)'
                                                }}>
                                                    {chatUnreadCount > 99 ? '99+' : chatUnreadCount}
                                                </span>
                                            )}

                                            {isSearching && searchScope === 'all' && (
                                                <span style={{
                                                    fontSize: '0.6rem',
                                                    fontWeight: 700,
                                                    padding: '1px 5px',
                                                    borderRadius: '4px',
                                                    background: isClosed ? (ccTheme.isDark ? '#064E3B' : '#ECFDF5') : themeCardSelectedBg,
                                                    color: isClosed ? (ccTheme.isDark ? '#6EE7B7' : '#047857') : themeCardText,
                                                    border: `1px solid ${isClosed ? (ccTheme.isDark ? '#047857' : '#A7F3D0') : themeCardBorder}`
                                                }}>
                                                    {isClosed ? '📁 Finalizado' : (chat.assignedToName ? `👤 ${chat.assignedToName}` : ((chat.status === 'bot' || (chat.botActive && chat.status !== 'sin_asignar')) ? '🤖 Bot' : '⚠️ Sin asignar'))}
                                                </span>
                                            )}
                                        </div>
                                    </div>

                                    {/* TAGS DE TRAZABILIDAD: ASIGNADO Y LOCK */}
                                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '3px', margin: '3px 0 2px' }}>
                                        {isClosed ? (
                                            <span style={{
                                                fontSize: '0.66rem', fontWeight: 800, padding: '1px 6px', borderRadius: '6px',
                                                background: ccTheme.isDark ? '#064E3B' : '#ECFDF5', color: ccTheme.isDark ? '#6EE7B7' : '#047857', border: `1px solid ${ccTheme.isDark ? '#047857' : '#A7F3D0'}`,
                                                display: 'flex', alignItems: 'center', gap: '3px'
                                            }}>
                                                <CheckCircle2 size={10} color={ccTheme.isDark ? '#6EE7B7' : '#047857'} /> Finalizado {chat.resolutionReason ? `• ${chat.resolutionReason}` : ''}
                                            </span>
                                        ) : assignedAgent ? (
                                            <span style={{
                                                fontSize: '0.66rem', fontWeight: 800, padding: '1px 6px', borderRadius: '6px',
                                                background: chatIsMine ? (ccTheme.isDark ? '#064E3B' : '#DCFCE7') : (ccTheme.isDark ? '#1E293B' : '#F1F5F9'),
                                                color: chatIsMine ? (ccTheme.isDark ? '#6EE7B7' : '#15803D') : (ccTheme.isDark ? '#E2E8F0' : '#334155'),
                                                border: `1px solid ${chatIsMine ? (ccTheme.isDark ? '#047857' : '#86EFAC') : (ccTheme.isDark ? '#334155' : '#CBD5E1')}`,
                                                display: 'flex', alignItems: 'center', gap: '3px'
                                            }}>
                                                <User size={10} />
                                                {assignedAgent.name} {chatIsMine ? '(Tú)' : ''}
                                            </span>
                                        ) : (chat.status === 'bot' || (chat.botActive && chat.status !== 'sin_asignar')) ? (
                                            <span style={{
                                                fontSize: '0.66rem', fontWeight: 800, padding: '1px 6px', borderRadius: '6px',
                                                background: ccTheme.isDark ? '#3B0764' : '#F3E8FF', color: ccTheme.isDark ? '#D8B4FE' : '#7E22CE', border: `1px solid ${ccTheme.isDark ? '#6B21A8' : '#D8B4FE'}`,
                                                display: 'flex', alignItems: 'center', gap: '3px'
                                            }}>
                                                🤖 Bot (Auto-gestión)
                                            </span>
                                        ) : (
                                            <span style={{
                                                fontSize: '0.66rem', fontWeight: 800, padding: '1px 6px', borderRadius: '6px',
                                                background: ccTheme.isDark ? '#451A03' : '#FEF3C7', color: ccTheme.isDark ? '#FDE68A' : '#B45309', border: `1px solid ${ccTheme.isDark ? '#78350F' : '#FCD34D'}`
                                            }}>
                                                ⚠️ Sin asignar
                                            </span>
                                        )}

                                        {/* ETIQUETAS GENERADAS POR EL BOT (Autorización, Cancelación, Reprogramación) */}
                                        {renderBotTags(chat, ccTheme)}

                                        {/* TAG AUDITORÍA SALUS (Detección de Turnos Creados o Pendientes) */}
                                        {(() => {
                                            const salusAudit = getChatSalusAudit(chat);
                                            if (!salusAudit) return null;
                                            return (
                                                <span
                                                    title={salusAudit.status === 'EN_SALUS' ? `Turno en SALUS: ${salusAudit.turno?.fechaVisita} ${salusAudit.turno?.horaVisita} (${salusAudit.turno?.especialidad})` : salusAudit.label}
                                                    style={{
                                                        fontSize: '0.64rem',
                                                        fontWeight: 800,
                                                        padding: '1px 6px',
                                                        borderRadius: '6px',
                                                        background: ccTheme.isDark
                                                            ? (salusAudit.status === 'EN_SALUS' ? '#064E3B' : salusAudit.status === 'NO_REGISTRADO' ? '#450A0A' : '#451A03')
                                                            : salusAudit.bg,
                                                        color: ccTheme.isDark
                                                            ? (salusAudit.status === 'EN_SALUS' ? '#6EE7B7' : salusAudit.status === 'NO_REGISTRADO' ? '#FCA5A5' : '#FDE68A')
                                                            : salusAudit.color,
                                                        border: `1px solid ${ccTheme.isDark
                                                            ? (salusAudit.status === 'EN_SALUS' ? '#047857' : salusAudit.status === 'NO_REGISTRADO' ? '#7F1D1D' : '#78350F')
                                                            : salusAudit.border}`,
                                                        display: 'inline-flex',
                                                        alignItems: 'center',
                                                        gap: '3px'
                                                    }}
                                                >
                                                    {salusAudit.status === 'EN_SALUS' ? (
                                                        <CheckCircle2 size={10} color={ccTheme.isDark ? '#6EE7B7' : '#059669'} />
                                                    ) : salusAudit.status === 'NO_REGISTRADO' ? (
                                                        <AlertTriangle size={10} color={ccTheme.isDark ? '#FCA5A5' : '#DC2626'} />
                                                    ) : (
                                                        <Clock size={10} color={ccTheme.isDark ? '#FDE68A' : '#D97706'} />
                                                    )}
                                                    {salusAudit.label}
                                                </span>
                                            );
                                        })()}

                                        {/* Tag de Bloqueo Exclusivo */}
                                        {chatIsLocked && !isClosed && (
                                            <span style={{
                                                fontSize: '0.64rem', fontWeight: 800, padding: '1px 6px', borderRadius: '6px',
                                                background: ccTheme.isDark ? '#450A0A' : '#FEE2E2', color: ccTheme.isDark ? '#FCA5A5' : '#B91C1C', border: `1px solid ${ccTheme.isDark ? '#7F1D1D' : '#FCA5A5'}`,
                                                display: 'flex', alignItems: 'center', gap: '2px'
                                            }}>
                                                <Lock size={9} /> Bloqueada
                                            </span>
                                        )}

                                        {/* Tag: Ojito si otro agente está leyendo este chat */}
                                        {(() => {
                                            const viewers = getViewersForChat(chat);
                                            if (!viewers.length) return null;
                                            return (
                                                <span
                                                    title={`${viewers.map(v => v.agentName).join(', ')} está viendo este chat ahora mismo`}
                                                    style={{
                                                        fontSize: '0.64rem',
                                                        fontWeight: 800,
                                                        padding: '1px 6px',
                                                        borderRadius: '6px',
                                                        background: ccTheme.isDark ? '#1E3A5F' : '#EFF6FF',
                                                        color: ccTheme.isDark ? '#93C5FD' : '#1D4ED8',
                                                        border: `1px solid ${ccTheme.isDark ? '#1D4ED8' : '#93C5FD'}`,
                                                        display: 'inline-flex',
                                                        alignItems: 'center',
                                                        gap: '3px'
                                                    }}
                                                >
                                                    <Eye size={10} color={ccTheme.isDark ? '#93C5FD' : '#2563EB'} />
                                                    {viewers.map(v => v.agentName.split(' ')[0]).join(', ')} viendo
                                                </span>
                                            );
                                        })()}

                                    </div>

                                    {/* Snippet de Coincidencia de Búsqueda */}
                                    {chat._searchMatch && chat._searchMatch.matchType === 'mensaje' && chat._searchMatch.snippet && (
                                        <div style={{
                                            margin: '5px 0 3px 0',
                                            padding: '4px 7px',
                                            background: ccTheme.isDark ? '#451A03' : '#FFFBEB',
                                            border: `1px solid ${ccTheme.isDark ? '#78350F' : '#FDE68A'}`,
                                            borderRadius: '5px',
                                            fontSize: '0.68rem',
                                            color: ccTheme.isDark ? '#FDE68A' : '#92400E',
                                            display: 'flex',
                                            alignItems: 'center',
                                            gap: '5px',
                                            overflow: 'hidden'
                                        }}>
                                            <MessageSquare size={11} style={{ flexShrink: 0, color: '#D97706' }} />
                                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                                Coincidencia en mensaje: <strong>"{chat._searchMatch.snippet}"</strong>
                                            </span>
                                        </div>
                                    )}

                                    {chat._searchMatch && (chat._searchMatch.matchType === 'dni' || chat._searchMatch.matchType === 'dni_en_mensaje') && (
                                        <div style={{
                                            margin: '5px 0 3px 0',
                                            padding: '4px 7px',
                                            background: ccTheme.isDark ? '#1E3A5F' : '#EFF6FF',
                                            border: `1px solid ${ccTheme.isDark ? '#1D4ED8' : '#BFDBFE'}`,
                                            borderRadius: '5px',
                                            fontSize: '0.68rem',
                                            color: ccTheme.isDark ? '#93C5FD' : '#1E40AF',
                                            display: 'flex',
                                            alignItems: 'center',
                                            gap: '5px',
                                            overflow: 'hidden'
                                        }}>
                                            <FileText size={11} style={{ flexShrink: 0, color: '#2563EB' }} />
                                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                                Coincidencia DNI: <strong>{chat._searchMatch.matchText || chat._searchMatch.snippet}</strong>
                                            </span>
                                        </div>
                                    )}

                                    {chat._searchMatch && chat._searchMatch.matchType === 'orden_medica' && (
                                        <div style={{
                                            margin: '5px 0 3px 0',
                                            padding: '4px 7px',
                                            background: ccTheme.isDark ? '#2E1065' : '#F5F3FF',
                                            border: `1px solid ${ccTheme.isDark ? '#6B21A8' : '#DDD6FE'}`,
                                            borderRadius: '5px',
                                            fontSize: '0.68rem',
                                            color: ccTheme.isDark ? '#DDD6FE' : '#6D28D9',
                                            display: 'flex',
                                            alignItems: 'center',
                                            gap: '5px',
                                            overflow: 'hidden'
                                        }}>
                                            <Sparkles size={11} style={{ flexShrink: 0, color: '#7C3AED' }} />
                                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                                {chat._searchMatch.snippet}
                                            </span>
                                        </div>
                                    )}

                                    <div style={{ fontSize: '0.76rem', color: themeCardSubtext, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                        {chat.lastMessage}
                                    </div>
                                </div>
                            );
                        })
                    )}

                    {/* Botón Cargar Más para Finalizados paginados */}
                    {(filterTab === 'finalizados' || filterTab === 'archivadas' || filterTab === 'cerrados') && (
                        <div style={{ padding: '12px 16px', textAlign: 'center' }}>
                            {loadingArchived ? (
                                <span style={{ fontSize: '0.72rem', color: themeCardSubtext }}>Cargando conversaciones anteriores...</span>
                            ) : archivedHasMore ? (
                                <button
                                    type="button"
                                    onClick={async () => {
                                        setLoadingArchived(true);
                                        try {
                                            const closedInMemoryCount = (chats || []).filter(c => isClosedOrArchived(c)).length;
                                            const effectiveOffset = Math.max(archivedOffset, closedInMemoryCount);
                                            const result = await fetchArchivedChats(effectiveOffset, 50);
                                            if (result && Array.isArray(result.chats)) {
                                                setArchivedChats(prev => {
                                                    const existingIds = new Set([
                                                        ...prev.map(c => c.id),
                                                        ...(chats || []).filter(c => isClosedOrArchived(c)).map(c => c.id)
                                                    ]);
                                                    const newUnique = result.chats.filter(c => !existingIds.has(c.id));
                                                    return [...prev, ...newUnique];
                                                });
                                                setArchivedOffset(effectiveOffset + result.chats.length);
                                                setArchivedHasMore(result.hasMore);
                                            }
                                        } catch (err) {
                                            console.error('Error cargando más finalizados:', err);
                                        } finally {
                                            setLoadingArchived(false);
                                        }
                                    }}
                                    style={{
                                        background: themeCardBg,
                                        border: `1px solid ${themeCardBorder}`,
                                        borderRadius: '6px',
                                        padding: '6px 16px',
                                        fontSize: '0.70rem',
                                        fontWeight: 700,
                                        color: ccTheme.accentColor || '#0284C7',
                                        cursor: 'pointer'
                                    }}
                                >
                                    Cargar más finalizados (+50 anteriores)
                                </button>
                            ) : (
                                <span style={{ fontSize: '0.68rem', color: themeCardSubtext }}>No hay más conversaciones</span>
                            )}
                        </div>
                    )}
                </div>
            </div>

            {/* ═════════════════════════════════════════════════════════════════ */}
            {/* COLUMNA 2: VISOR DE CHAT Y COMPOSITOR                            */}
            {/* ═════════════════════════════════════════════════════════════════ */}
            <div style={{
                display: 'flex',
                flexDirection: 'column',
                height: '100%',
                minHeight: 0,
                overflow: 'hidden',
                background: ccTheme.chatBgColor || '#F8FAFC'
            }}>
                {/* ═════════════════════════════════════════════════════════════════ */}
                {/* BANNER DE RETORNO A AUDITORÍA / FINAL DE TURNO                    */}
                {/* ═════════════════════════════════════════════════════════════════ */}
                {shiftAuditReturnContext && (
                    <div style={{
                        background: 'linear-gradient(90deg, #0F2942 0%, #0369A1 100%)',
                        color: '#FFFFFF',
                        padding: '6px 14px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        borderBottom: '1px solid #0284C7',
                        boxShadow: '0 2px 8px rgba(0,0,0,0.15)',
                        zIndex: 40,
                        flexShrink: 0
                    }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <span style={{ fontSize: '0.68rem', background: '#38BDF8', color: '#0F172A', padding: '2px 8px', borderRadius: '4px', fontWeight: 800 }}>
                                Modo Auditoría
                            </span>
                            <span style={{ fontSize: '0.76rem', color: '#E0F2FE' }}>
                                Revisando chat de {shiftAuditReturnContext.patientName ? <strong>{shiftAuditReturnContext.patientName}</strong> : 'paciente'} · ({shiftAuditReturnContext.categoriaLabel || 'Pacientes por Intención'})
                            </span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <button
                                type="button"
                                onClick={() => setShiftSummaryModalOpen(true)}
                                style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: '6px',
                                    background: '#FFFFFF',
                                    color: '#003B71',
                                    border: 'none',
                                    borderRadius: '6px',
                                    padding: '4px 12px',
                                    fontSize: '0.74rem',
                                    fontWeight: 800,
                                    cursor: 'pointer',
                                    boxShadow: '0 1px 3px rgba(0,0,0,0.15)',
                                    transition: 'all 0.15s ease'
                                }}
                            >
                                <ArrowLeft size={13} />
                                <span>Volver a Pacientes por Intención</span>
                            </button>
                            <button
                                type="button"
                                onClick={() => setShiftAuditReturnContext(null)}
                                style={{
                                    background: 'transparent',
                                    border: 'none',
                                    color: '#BAE6FD',
                                    cursor: 'pointer',
                                    padding: '3px',
                                    display: 'flex',
                                    alignItems: 'center',
                                    borderRadius: '4px'
                                }}
                                title="Cerrar barra de auditoría"
                            >
                                <X size={14} />
                            </button>
                        </div>
                    </div>
                )}
                {!selectedChat?.id ? (
                    <div style={{
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        justifyContent: 'center',
                        height: '100%',
                        padding: '32px',
                        textAlign: 'center',
                        color: ccTheme.chatHeaderColor || '#64748B'
                    }}>
                        <div style={{
                            width: '64px',
                            height: '64px',
                            borderRadius: '50%',
                            background: ccTheme.isDark ? '#1E293B' : '#E0F2FE',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            marginBottom: '16px',
                            color: '#0284C7'
                        }}>
                            <MessageSquare size={32} />
                        </div>
                        <h3 style={{ fontSize: '1.05rem', fontWeight: 700, margin: '0 0 8px 0', color: ccTheme.isDark ? '#F1F5F9' : '#0F172A' }}>
                            {filterTab === 'asignadas_mi'
                                ? 'No tienes conversaciones asignadas activas'
                                : 'Selecciona una conversación para comenzar'}
                        </h3>
                        <p style={{ fontSize: '0.82rem', maxWidth: '380px', margin: 0, lineHeight: 1.5, opacity: 0.8 }}>
                            {filterTab === 'asignadas_mi'
                                ? 'Todas tus conversaciones han sido finalizadas. Puedes tomar nuevos chats desde la pestaña "Sin asignar" o "Bot".'
                                : 'Elige un contacto del panel izquierdo para visualizar su historial médico, notas y mensajes.'}
                        </p>
                    </div>
                ) : (
                    <>
                        {/* Barra Superior del Chat con Control de Asignación Exclusiva */}
                        <div style={{
                            padding: '5px 14px',
                            flexShrink: 0,
                            background: ccTheme.chatHeaderBg || '#FFFFFF',
                            borderBottom: `1px solid ${ccTheme.chatHeaderBorder || '#E2E8F0'}`,
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            flexWrap: 'wrap',
                            gap: '6px',
                            position: 'relative',
                            zIndex: 30
                        }}>
                            {/* Izquierda: Nombre del paciente y datos */}
                            <div style={{ minWidth: 0 }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                    <span style={{ fontSize: '0.88rem', fontWeight: 800, color: ccTheme.accentColor || '#0284C7', lineHeight: 1.2 }}>
                                        {getCleanChatName(selectedChat)}
                                    </span>

                                    {/* CONDICIÓN PADRÓN */}
                                    <span
                                        title="Condición de Padrón"
                                        style={{
                                            fontSize: '0.62rem', fontWeight: 800,
                                            padding: '1px 6px', borderRadius: '4px',
                                            background: selectedChat.customFields?.esPacienteExistente ? '#ECFDF5' : '#EFF6FF',
                                            color: selectedChat.customFields?.esPacienteExistente ? '#047857' : '#1D4ED8',
                                            border: '1px solid', borderColor: selectedChat.customFields?.esPacienteExistente ? '#A7F3D0' : '#BFDBFE',
                                            lineHeight: 1.2, whiteSpace: 'nowrap'
                                        }}
                                    >
                                        {selectedChat.customFields?.esPacienteExistente ? '✓ Paciente Registrado' : '+ Nuevo Paciente'}
                                    </span>

                                    {/* ALERTA FERVIENTE DE TELÉFONO COMPARTIDO / MÚLTIPLES CONTACTOS ASOCIADOS */}
                                    {associatedPatients.length > 1 && (
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setRightSidebarCollapsed(false);
                                                setActiveDetailTab('ficha');
                                                setShowAssociatedDrawer(true);
                                            }}
                                            title={`¡ATENCIÓN! Este número telefónico pertenece a ${associatedPatients.length} pacientes distintos en SALUS: ${associatedPatients.map(p => p.nombre).join(' / ')}. Haz clic para verificar a quién corresponde el turno.`}
                                            style={{
                                                fontSize: '0.64rem',
                                                fontWeight: 900,
                                                padding: '2px 8px',
                                                borderRadius: '6px',
                                                background: '#FEF3C7',
                                                color: '#B45309',
                                                border: '1.5px solid #F59E0B',
                                                boxShadow: '0 1px 4px rgba(245, 158, 11, 0.28)',
                                                lineHeight: 1.2,
                                                whiteSpace: 'nowrap',
                                                display: 'inline-flex',
                                                alignItems: 'center',
                                                gap: '4px',
                                                cursor: 'pointer'
                                            }}
                                        >
                                            <AlertTriangle size={11} style={{ color: '#D97706', flexShrink: 0 }} />
                                            <span>⚠️ TELÉFONO COMPARTIDO ({associatedPatients.length} CONTACTOS ASOCIADOS)</span>
                                        </button>
                                    )}

                                    {/* ETIQUETAS BOT EN CABECERA */}
                                    {renderBotTags(selectedChat, ccTheme)}
                                </div>
                                <div style={{ fontSize: '0.67rem', color: ccTheme.chatHeaderColor || '#64748B', opacity: 0.9, display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '6px', marginTop: '2px', lineHeight: 1.2 }}>
                                    <span>Tel: {selectedChat.phone}</span>
                                    <span>•</span>
                                    <span>
                                        Última respuesta: <strong style={{ color: selectedChat.lastResponderRole === 'agent' ? (ccTheme.accentColor || '#1E40AF') : (ccTheme.isDark ? '#FCA5A5' : '#E11D48') }}>
                                            {selectedChat.lastResponder || 'Paciente'}
                                        </strong>
                                    </span>
                                    <span>•</span>
                                    {is24hWindowExpired ? (
                                        <span
                                            title="Pasaron más de 24hs desde el último mensaje del paciente. Solo se puede responder con una plantilla oficial aprobada por Meta."
                                            style={{
                                                display: 'inline-flex', alignItems: 'center', gap: '3px',
                                                padding: '1px 6px', borderRadius: '4px',
                                                background: '#FEF3C7', border: '1px solid #FCD34D',
                                                color: '#B45309', fontSize: '0.64rem', fontWeight: 800,
                                                cursor: 'help'
                                            }}
                                        >
                                            <Clock size={10} color="#D97706" />
                                            24h Expirada
                                        </span>
                                    ) : windowRemaining ? (
                                        <span
                                            title={`Ventana activa de conversación libre de WhatsApp. Vence en aprox. ${windowRemaining.hours} horas y ${windowRemaining.mins} minutos.`}
                                            style={{
                                                display: 'inline-flex', alignItems: 'center', gap: '3px',
                                                padding: '1px 6px', borderRadius: '4px',
                                                background: '#ECFDF5', border: '1px solid #A7F3D0',
                                                color: '#047857', fontSize: '0.64rem', fontWeight: 800,
                                                cursor: 'help'
                                            }}
                                        >
                                            <CheckCircle2 size={10} color="#10B981" />
                                            24h · {windowRemaining.hours}h {windowRemaining.mins}m
                                        </span>
                                    ) : null}
                                    {/* Badge de Ojito si otro agente está leyendo este chat */}
                                    {otherViewersForCurrentChat.length > 0 && (
                                        <>
                                            <span>•</span>
                                            <span style={{
                                                display: 'inline-flex',
                                                alignItems: 'center',
                                                gap: '3px',
                                                padding: '1px 6px',
                                                borderRadius: '9999px',
                                                background: '#EFF6FF',
                                                border: '1px solid #60A5FA',
                                                color: '#1D4ED8',
                                                fontSize: '0.64rem',
                                                fontWeight: 800,
                                                whiteSpace: 'nowrap'
                                            }}>
                                                <Eye size={10} color="#2563EB" />
                                                <span>
                                                    {otherViewersForCurrentChat.map(v => v.agentName).join(', ')} {otherViewersForCurrentChat.length === 1 ? 'está viendo' : 'están viendo'}
                                                </span>
                                            </span>
                                        </>
                                    )}
                                    {!isClosedOrArchived(selectedChat) && (
                                        <>
                                            <span>•</span>
                                            {selectedChat.isWaitingResponse ? (
                                                <span style={{
                                                    fontSize: '0.64rem', fontWeight: 800, padding: '1px 6px', borderRadius: '4px',
                                                    background: selectedChat.waitingMinutes >= 30 ? '#FEF2F2' : (selectedChat.waitingMinutes >= 10 ? '#FFFBEB' : '#F0FDF4'),
                                                    color: selectedChat.waitingMinutes >= 30 ? '#DC2626' : (selectedChat.waitingMinutes >= 10 ? '#D97706' : '#15803D'),
                                                    border: `1px solid ${selectedChat.waitingMinutes >= 30 ? '#FECACA' : (selectedChat.waitingMinutes >= 10 ? '#FDE68A' : '#BBF7D0')}`,
                                                    display: 'inline-flex', alignItems: 'center', gap: '3px', whiteSpace: 'nowrap'
                                                }}>
                                                    <Clock size={10} />
                                                    {selectedChat.waitingMinutes >= 30 ? '🚨 ' : (selectedChat.waitingMinutes >= 10 ? '⚠️ ' : '⏳ ')}
                                                    {selectedChat.waitingTimeText || 'Esperando respuesta'}
                                                </span>
                                            ) : (
                                                <span style={{
                                                    fontSize: '0.64rem', fontWeight: 700, padding: '1px 6px', borderRadius: '4px',
                                                    background: '#F0FDF4', color: '#15803D', border: '1px solid #BBF7D0',
                                                    display: 'inline-flex', alignItems: 'center', gap: '3px', whiteSpace: 'nowrap'
                                                }} title="Respondido por agente">
                                                    <Check size={10} /> Respondido
                                                </span>
                                            )}
                                        </>
                                    )}
                                </div>
                            </div>

                            {/* Derecha: Bot Controls + Asignación */}
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', position: 'relative' }}>
                                {/* BOTÓN DESPLEGABLE COMPACTO DE BOT (EXCLUSIVO PARA LMARINERO) */}
                                {isStrictLMarinero && (
                                    <div ref={botMenuRef} style={{ position: 'relative' }}>
                                        <button
                                            type="button"
                                            onClick={() => setBotMenuOpen(prev => !prev)}
                                            title="Opciones de Bot y Contexto de IA (Exclusivo lmarinero)"
                                            style={{
                                                display: 'inline-flex',
                                                alignItems: 'center',
                                                gap: '5px',
                                                padding: '2px 8px',
                                                borderRadius: '6px',
                                                border: '1px solid',
                                                borderColor: botActive ? '#BBF7D0' : '#FDE68A',
                                                background: botActive ? '#F0FDF4' : '#FFFBEB',
                                                color: botActive ? '#15803D' : '#B45309',
                                                fontSize: '0.68rem',
                                                fontWeight: 800,
                                                cursor: 'pointer',
                                                height: '24px',
                                                boxShadow: '0 1px 2px rgba(0,0,0,0.03)',
                                                transition: 'all 0.15s ease'
                                            }}
                                        >
                                            <Bot size={13} color={botActive ? '#16A34A' : '#D97706'} />
                                            <span>Bot</span>
                                            <span style={{
                                                width: '6px',
                                                height: '6px',
                                                borderRadius: '50%',
                                                background: botActive ? '#16A34A' : '#EF4444',
                                                display: 'inline-block'
                                            }} />
                                            <ChevronDown
                                                size={11}
                                                color={botActive ? '#15803D' : '#B45309'}
                                                style={{ transform: botMenuOpen ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s ease' }}
                                            />
                                        </button>

                                        {botMenuOpen && (
                                            <div style={{
                                                position: 'absolute',
                                                top: 'calc(100% + 4px)',
                                                left: 0,
                                                zIndex: 150,
                                                width: '240px',
                                                background: '#FFFFFF',
                                                borderRadius: '10px',
                                                border: '1px solid #E2E8F0',
                                                boxShadow: '0 12px 30px -4px rgba(0,0,0,0.18), 0 4px 8px -2px rgba(0,0,0,0.06)',
                                                padding: '6px',
                                                display: 'flex',
                                                flexDirection: 'column',
                                                gap: '4px'
                                            }}>
                                                {/* Header Estado */}
                                                <div style={{
                                                    display: 'flex',
                                                    alignItems: 'center',
                                                    justifyContent: 'space-between',
                                                    padding: '6px 8px',
                                                    borderRadius: '6px',
                                                    background: botActive ? '#F0FDF4' : '#FFFBEB',
                                                    border: `1px solid ${botActive ? '#BBF7D0' : '#FDE68A'}`,
                                                    marginBottom: '2px'
                                                }}>
                                                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.72rem', fontWeight: 800, color: botActive ? '#15803D' : '#B45309' }}>
                                                        <Bot size={13} />
                                                        <span>{botActive ? 'Bot Activo (Triage)' : 'Bot Silenciado'}</span>
                                                    </div>
                                                    {TEST_BOT_RESET_INDICATOR_ENABLED && (
                                                        <span style={{ fontSize: '0.60rem', fontWeight: 800, color: '#B45309', background: '#FEF3C7', padding: '1px 4px', borderRadius: '4px' }}>
                                                            ⏱️ 3m
                                                        </span>
                                                    )}
                                                </div>

                                                {/* Opción 1: Silenciar / Reanudar */}
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        handleToggleBot();
                                                        setBotMenuOpen(false);
                                                    }}
                                                    style={{
                                                        display: 'flex',
                                                        alignItems: 'center',
                                                        gap: '8px',
                                                        width: '100%',
                                                        padding: '7px 10px',
                                                        borderRadius: '6px',
                                                        border: 'none',
                                                        background: 'transparent',
                                                        color: isNote ? '#78350F' : (isPatient ? '#0F172A' : '#1E3A8A'),
                                                        fontSize: '0.74rem',
                                                        fontWeight: 600,
                                                        cursor: 'pointer',
                                                        textAlign: 'left'
                                                    }}
                                                    onMouseEnter={(e) => e.currentTarget.style.background = '#F1F5F9'}
                                                    onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}
                                                >
                                                    <div style={{
                                                        width: '22px',
                                                        height: '22px',
                                                        borderRadius: '5px',
                                                        background: botActive ? '#FEE2E2' : '#DCFCE7',
                                                        display: 'flex',
                                                        alignItems: 'center',
                                                        justifyContent: 'center',
                                                        color: botActive ? '#DC2626' : '#16A34A',
                                                        flexShrink: 0
                                                    }}>
                                                        <Power size={12} />
                                                    </div>
                                                    <div>
                                                        <div style={{ fontWeight: 700, color: '#0F172A' }}>{botActive ? 'Silenciar Bot' : 'Reanudar Bot'}</div>
                                                        <div style={{ fontSize: '0.64rem', color: '#64748B' }}>
                                                            {botActive ? 'Pausar respuestas automáticas' : 'Permitir triage automático'}
                                                        </div>
                                                    </div>
                                                </button>

                                                {/* Opción 2: Reiniciar flujo */}
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        setBotMenuOpen(false);
                                                        handleOpenResetBotModal();
                                                    }}
                                                    style={{
                                                        display: 'flex',
                                                        alignItems: 'center',
                                                        gap: '8px',
                                                        width: '100%',
                                                        padding: '7px 10px',
                                                        borderRadius: '6px',
                                                        border: 'none',
                                                        background: 'transparent',
                                                        color: '#1E293B',
                                                        fontSize: '0.74rem',
                                                        fontWeight: 600,
                                                        cursor: 'pointer',
                                                        textAlign: 'left'
                                                    }}
                                                    onMouseEnter={(e) => e.currentTarget.style.background = '#F1F5F9'}
                                                    onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}
                                                >
                                                    <div style={{
                                                        width: '22px',
                                                        height: '22px',
                                                        borderRadius: '5px',
                                                        background: '#E0F2FE',
                                                        display: 'flex',
                                                        alignItems: 'center',
                                                        justifyContent: 'center',
                                                        color: '#0284C7',
                                                        flexShrink: 0
                                                    }}>
                                                        <RefreshCw size={12} />
                                                    </div>
                                                    <div>
                                                        <div style={{ fontWeight: 700, color: '#0F172A' }}>Reiniciar Flujo</div>
                                                        <div style={{ fontSize: '0.64rem', color: '#64748B' }}>Volver al saludo inicial de triage</div>
                                                    </div>
                                                </button>

                                                <div style={{ height: '1px', background: '#F1F5F9', margin: '2px 0' }} />

                                                {/* Opción 3: Borrar Contexto e Historial */}
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        setBotMenuOpen(false);
                                                        if (selectedChat?.phone) {
                                                            setChatTargetToDelete(selectedChat);
                                                            setDeleteContextModalOpen(true);
                                                        }
                                                    }}
                                                    style={{
                                                        display: 'flex',
                                                        alignItems: 'center',
                                                        gap: '8px',
                                                        width: '100%',
                                                        padding: '7px 10px',
                                                        borderRadius: '6px',
                                                        border: 'none',
                                                        background: 'transparent',
                                                        color: '#DC2626',
                                                        fontSize: '0.74rem',
                                                        fontWeight: 600,
                                                        cursor: 'pointer',
                                                        textAlign: 'left'
                                                    }}
                                                    onMouseEnter={(e) => e.currentTarget.style.background = '#FEF2F2'}
                                                    onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}
                                                >
                                                    <div style={{
                                                        width: '22px',
                                                        height: '22px',
                                                        borderRadius: '5px',
                                                        background: '#FEE2E2',
                                                        display: 'flex',
                                                        alignItems: 'center',
                                                        justifyContent: 'center',
                                                        color: '#DC2626',
                                                        flexShrink: 0
                                                    }}>
                                                        <Trash2 size={12} />
                                                    </div>
                                                    <div>
                                                        <div style={{ fontWeight: 700, color: '#DC2626' }}>Borrar Contexto</div>
                                                        <div style={{ fontSize: '0.64rem', color: '#991B1B' }}>Purgar historial e IA del chat</div>
                                                    </div>
                                                </button>
                                            </div>
                                        )}
                                    </div>
                                )}

                                {/* BOTONES DE ASIGNACIÓN / BLOQUEO EXCLUSIVO */}
                                {isClosedOrArchived(selectedChat) ? (
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                        <div style={{
                                            display: 'flex', alignItems: 'center', gap: '4px',
                                            padding: '2px 8px', borderRadius: '6px',
                                            background: '#ECFDF5', border: '1px solid #A7F3D0', color: '#047857',
                                            fontSize: '0.68rem', fontWeight: 800, height: '24px'
                                        }}>
                                            <CheckCircle2 size={12} color="#047857" />
                                            Finalizada {selectedChat.resolutionReason ? `(${selectedChat.resolutionReason})` : ''}
                                        </div>
                                        <button
                                            onClick={() => handleAssignChatAndSwitchTab(selectedChat.id, activeAgent.id)}
                                            title="Reabrir esta conversación para continuar atendiendo al paciente"
                                            style={{
                                                padding: '2px 8px', borderRadius: '6px', border: '1px solid #0284C7',
                                                background: '#F0F9FF', color: '#0284C7', fontWeight: 700, fontSize: '0.68rem',
                                                cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px', height: '24px'
                                            }}
                                        >
                                            <RefreshCw size={11} /> Reabrir
                                        </button>
                                    </div>
                                ) : isBot ? (
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                        <button
                                            onClick={() => handleAssignChatAndSwitchTab(selectedChat.id, activeAgent.id)}
                                            title="Tomar el control de la conversación y pausar el bot automático"
                                            style={{
                                                padding: '3px 10px', borderRadius: '6px', border: 'none',
                                                background: 'linear-gradient(135deg, #7C3AED 0%, #6D28D9 100%)',
                                                color: '#FFFFFF', fontWeight: 700, fontSize: '0.70rem',
                                                cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px',
                                                height: '24px',
                                                boxShadow: '0 1px 3px rgba(124, 58, 237, 0.25)'
                                            }}
                                        >
                                            <UserCheck size={12} /> Asignarme y pausar Bot
                                        </button>
                                        <button
                                            onClick={() => setCloseModalOpen(true)}
                                            title="Finalizar esta charla y archivar conversación"
                                            style={{
                                                padding: '2px 8px', borderRadius: '6px', border: 'none',
                                                background: 'linear-gradient(135deg, #059669 0%, #047857 100%)',
                                                color: '#FFFFFF', fontWeight: 700, fontSize: '0.68rem',
                                                cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '3px',
                                                height: '24px',
                                                boxShadow: '0 1px 3px rgba(5, 150, 105, 0.2)'
                                            }}
                                        >
                                            <CheckCircle2 size={11} /> Finalizar
                                        </button>
                                    </div>
                                ) : isUnassigned ? (
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                        <button
                                            onClick={() => handleAssignChatAndSwitchTab(selectedChat.id, activeAgent.id)}
                                            title="Asignarme este chat para responder"
                                            style={{
                                                padding: '3px 10px', borderRadius: '6px', border: 'none',
                                                background: 'linear-gradient(135deg, #0284C7 0%, #0369A1 100%)',
                                                color: '#FFFFFF', fontWeight: 700, fontSize: '0.70rem',
                                                cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px',
                                                height: '24px',
                                                boxShadow: '0 1px 3px rgba(2, 132, 199, 0.25)'
                                            }}
                                        >
                                            <UserCheck size={12} /> Asignarme
                                        </button>
                                        <button
                                            onClick={() => setCloseModalOpen(true)}
                                            title="Finalizar esta charla y archivar conversación"
                                            style={{
                                                padding: '2px 8px', borderRadius: '6px', border: 'none',
                                                background: 'linear-gradient(135deg, #059669 0%, #047857 100%)',
                                                color: '#FFFFFF', fontWeight: 700, fontSize: '0.68rem',
                                                cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '3px',
                                                height: '24px',
                                                boxShadow: '0 1px 3px rgba(5, 150, 105, 0.2)'
                                            }}
                                        >
                                            <CheckCircle2 size={11} /> Finalizar
                                        </button>
                                    </div>
                                ) : null}

                                {/* CASO 2: ASIGNADA A MÍ -> COMPACTO (Menos es Más) */}
                                {!isClosedOrArchived(selectedChat) && isAssignedToMe && (
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                        <span
                                            title={`Asignada a ti (${activeAgent.name})`}
                                            style={{
                                                fontSize: '0.68rem', fontWeight: 800, padding: '2px 7px', borderRadius: '6px',
                                                background: '#DCFCE7', color: '#15803D', border: '1px solid #86EFAC',
                                                display: 'flex', alignItems: 'center', gap: '4px', height: '24px', whiteSpace: 'nowrap'
                                            }}
                                        >
                                            <CheckCircle2 size={11} /> Tuya
                                        </span>

                                        <button
                                            onClick={handleUnassignWithAudit}
                                            title="Liberar chat a la cola general (registra nota de pase en auditoría)"
                                            style={{
                                                padding: '2px 7px', borderRadius: '6px', border: '1px solid #CBD5E1',
                                                background: '#FFFFFF', color: '#475569', fontWeight: 600, fontSize: '0.68rem',
                                                cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '3px', height: '24px'
                                            }}
                                        >
                                            <Unlock size={11} />
                                        </button>


                                        <button
                                            onClick={() => setTransferMenuOpen(!transferMenuOpen)}
                                            title="Transferir a otra agente"
                                            style={{
                                                padding: '2px 8px', borderRadius: '6px', border: '1px solid #0284C7',
                                                background: '#F0F9FF', color: '#0284C7', fontWeight: 700, fontSize: '0.68rem',
                                                cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '3px', height: '24px'
                                            }}
                                        >
                                            <ArrowRightLeft size={11} /> Transferir <ChevronDown size={11} />
                                        </button>

                                        <button
                                            onClick={() => setCloseModalOpen(true)}
                                            title="Finalizar atención y archivar conversación"
                                            style={{
                                                padding: '2px 8px', borderRadius: '6px', border: 'none',
                                                background: 'linear-gradient(135deg, #059669 0%, #047857 100%)',
                                                color: '#FFFFFF', fontWeight: 700, fontSize: '0.68rem',
                                                cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '3px',
                                                height: '24px',
                                                boxShadow: '0 1px 3px rgba(5, 150, 105, 0.2)'
                                            }}
                                        >
                                            <CheckCircle2 size={11} /> Finalizar
                                        </button>
                                    </div>
                                )}

                                {/* CASO 3: ASIGNADA A OTRA AGENTE -> BLOQUEO CON OPCIÓN DE REASIGNACIÓN (Solo si NO está cerrado y realmente asignada) */}
                                {!isClosedOrArchived(selectedChat) && !isUnassigned && !isBot && !isAssignedToMe && selectedChat.assignedTo && (
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                                        <div style={{
                                            display: 'flex', alignItems: 'center', gap: '4px',
                                            padding: '2px 8px', borderRadius: '6px',
                                            background: '#FEE2E2', border: '1px solid #FCA5A5', color: '#991B1B',
                                            fontSize: '0.68rem', fontWeight: 800, height: '24px', whiteSpace: 'nowrap'
                                        }}>
                                            <Lock size={11} />
                                            Asignada a {assignedAgentObj?.name || selectedChat.assignedTo} (Bloqueada)
                                        </div>

                                        {/* Botón para que CUALQUIER agente pueda reasignarse el chat a sí misma tras aceptar advertencia */}
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setReassignNote('');
                                                setReassignModalOpen(true);
                                            }}
                                            style={{
                                                padding: '2px 9px', borderRadius: '6px', border: 'none',
                                                background: 'linear-gradient(135deg, #0284C7 0%, #0369A1 100%)',
                                                color: '#FFFFFF', fontWeight: 800, fontSize: '0.68rem',
                                                cursor: 'pointer', height: '24px',
                                                display: 'flex', alignItems: 'center', gap: '4px',
                                                boxShadow: '0 2px 4px rgba(2, 132, 199, 0.25)',
                                                whiteSpace: 'nowrap'
                                            }}
                                            title={`Reasignar esta conversación a ${activeAgent.name}`}
                                        >
                                            <ArrowRightLeft size={11} />
                                            Reasignar a mí
                                        </button>

                                        {/* Solo supervisor lmarinero puede transferir a terceros */}
                                        {isSupervisor && (
                                            <button
                                                onClick={() => setTransferMenuOpen(!transferMenuOpen)}
                                                style={{
                                                    padding: '2px 8px', borderRadius: '6px', border: '1px solid #DC2626',
                                                    background: '#FFFFFF', color: '#DC2626', fontWeight: 700, fontSize: '0.68rem',
                                                    cursor: 'pointer', height: '24px'
                                                }}
                                            >
                                                Supervisión: Reasignar
                                            </button>
                                        )}
                                    </div>
                                )}


                                {/* Menú de Transferencia entre las 4 agentes */}
                                {transferMenuOpen && (
                                    <div
                                        ref={transferMenuRef}
                                        style={{
                                            position: 'absolute', top: '100%', right: 0, marginTop: '6px',
                                            background: '#FFFFFF', borderRadius: '10px', border: '1px solid #CBD5E1',
                                            boxShadow: '0 10px 25px rgba(0,0,0,0.15)', width: '250px', zIndex: 60,
                                            padding: '8px', display: 'flex', flexDirection: 'column', gap: '4px'
                                        }}
                                    >
                                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '4px 6px', borderBottom: '1px solid #F1F5F9' }}>
                                            <div style={{ fontSize: '0.7rem', fontWeight: 800, color: '#475569', textTransform: 'uppercase' }}>
                                                Transferir conversación a:
                                            </div>
                                            <button
                                                type="button"
                                                onClick={() => setTransferMenuOpen(false)}
                                                style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: '#94A3B8' }}
                                            >
                                                <X size={13} />
                                            </button>
                                        </div>
                                        {CONTACT_CENTER_AGENTS.filter(a => {
                                            const assignedId = (selectedChat.assignedTo || '').toLowerCase();
                                            const myId = (activeAgent?.id || '').toLowerCase();
                                            const myUser = (activeAgent?.username || '').toLowerCase();
                                            const aId = a.id.toLowerCase();
                                            const aUser = (a.username || '').toLowerCase();
                                            return aId !== assignedId && aUser !== assignedId && aId !== myId && aUser !== myUser;
                                        }).map(targetAgent => {
                                            const isTargetViewing = otherViewersForCurrentChat.some(v =>
                                                (v.agentId && v.agentId.toLowerCase() === targetAgent.id.toLowerCase()) ||
                                                (v.agentName && targetAgent.name && v.agentName.toLowerCase().includes(targetAgent.name.toLowerCase()))
                                            );
                                            return (
                                                <button
                                                    key={targetAgent.id}
                                                    onClick={() => {
                                                        setConfirmTransferAgent(targetAgent);
                                                        setTransferNote('');
                                                        setTransferMenuOpen(false);
                                                    }}
                                                    style={{
                                                        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                                                        padding: '8px 10px', borderRadius: '6px', border: 'none',
                                                        background: 'transparent', cursor: 'pointer', textAlign: 'left',
                                                        width: '100%', transition: 'background 0.15s'
                                                    }}
                                                    onMouseEnter={(e) => e.currentTarget.style.background = '#F8FAFC'}
                                                    onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}
                                                >
                                                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                                        <div style={{
                                                            width: '24px', height: '24px', borderRadius: '50%',
                                                            background: targetAgent.color, color: '#FFF',
                                                            fontSize: '0.7rem', fontWeight: 800, display: 'flex',
                                                            alignItems: 'center', justifyContent: 'center'
                                                        }}>
                                                            {targetAgent.avatar}
                                                        </div>
                                                        <div>
                                                            <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#0F172A' }}>
                                                                {targetAgent.fullName}
                                                            </div>
                                                            <div style={{ fontSize: '0.66rem', color: '#64748B' }}>
                                                                {targetAgent.role}
                                                            </div>
                                                        </div>
                                                    </div>
                                                    {isTargetViewing ? (
                                                        <span style={{ fontSize: '0.62rem', fontWeight: 800, color: '#1D4ED8', display: 'flex', alignItems: 'center', gap: '2px', background: '#EFF6FF', padding: '2px 5px', borderRadius: '4px' }}>
                                                            <Eye size={10} /> Viendo
                                                        </span>
                                                    ) : (
                                                        <ArrowRightLeft size={13} color="#94A3B8" />
                                                    )}
                                                </button>
                                            );
                                        })}
                                    </div>
                                )}
                            </div>
                        </div>

                        {/* Banner de Presencia en Vivo ("El Ojito"): Si otro usuario está viendo esta conversación */}
                        {otherViewersForCurrentChat.length > 0 && (
                            <div style={{
                                flexShrink: 0,
                                padding: '2px 14px',
                                background: '#EFF6FF',
                                borderBottom: '1px solid #BFDBFE',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                fontSize: '0.68rem',
                                color: '#1E40AF',
                                fontWeight: 600,
                                height: '22px'
                            }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                    <Eye size={12} color="#1D4ED8" />
                                    <span>
                                        <strong>{otherViewersForCurrentChat.map(v => v.agentName).join(', ')}</strong> {otherViewersForCurrentChat.length === 1 ? 'está leyendo esta conversación en este momento.' : 'están leyendo esta conversación en este momento.'}
                                    </span>
                                </div>
                                <div style={{ fontSize: '0.62rem', color: '#2563EB', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '4px' }}>
                                    <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#2563EB', display: 'inline-block' }} />
                                    En tiempo real
                                </div>
                            </div>
                        )}

                        {/* Banner de Cancelación de Turno */}
                        {(
                            selectedChat?.tags?.includes('Cancelación') &&
                            !(selectedChat?.motivoConsulta || '').toLowerCase().includes('consulta de turno') &&
                            !(selectedChat?.motivoConsulta || '').toLowerCase().includes('consultar turno') &&
                            !((selectedChat?.aiSummary?.tipo_tramite || '').toLowerCase().includes('informacion') && !(selectedChat?.aiSummary?.resumen_solicitud || '').toLowerCase().includes('cancelar'))
                        ) && (
                                <div style={{
                                    flexShrink: 0,
                                    padding: '6px 14px',
                                    background: '#FEF2F2',
                                    borderBottom: '1px solid #FECACA',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'space-between',
                                    fontSize: '0.72rem',
                                    color: '#991B1B',
                                    fontWeight: 600
                                }}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                        <CalendarX size={14} color="#DC2626" />
                                        <span>
                                            <strong>Cancelación de Turno:</strong> Este paciente solicitó dar de baja un turno. Registrado en la Bolsa de Cancelaciones.
                                        </span>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => onNavigateTab && onNavigateTab('cancelaciones')}
                                        style={{
                                            background: '#DC2626',
                                            color: '#FFFFFF',
                                            border: 'none',
                                            borderRadius: '5px',
                                            padding: '3px 8px',
                                            fontSize: '0.66rem',
                                            fontWeight: 800,
                                            cursor: 'pointer',
                                            display: 'flex',
                                            alignItems: 'center',
                                            gap: '4px',
                                            boxShadow: '0 1px 3px rgba(220,38,38,0.2)'
                                        }}
                                    >
                                        <CalendarX size={11} />
                                        Ver en Cancelaciones
                                    </button>
                                </div>
                            )}

                        {/* Área de Mensajes con Estilo AsisteClick + Tags de Autoría */}
                        <div
                            ref={messagesContainerRef}
                            onScroll={handleMessagesScroll}
                            style={{
                                flex: 1,
                                minHeight: 0,
                                overflowY: 'auto',
                                overflowX: 'hidden',
                                width: '100%',
                                boxSizing: 'border-box',
                                padding: '16px 20px',
                                display: 'flex',
                                flexDirection: 'column',
                                gap: '12px',
                                background: ccTheme.chatBgColor || '#F8FAFC',
                                backgroundImage: ccTheme.chatBgImage
                                    ? `linear-gradient(rgba(15, 23, 42, ${ccTheme.chatOverlayOpacity ?? 0.70}), rgba(15, 23, 42, ${ccTheme.chatOverlayOpacity ?? 0.70})), url('${ccTheme.chatBgImage}')`
                                    : 'radial-gradient(#E2E8F0 1px, transparent 1px)',
                                backgroundSize: ccTheme.chatBgImage ? 'cover' : '20px 20px',
                                backgroundPosition: 'center',
                                backgroundAttachment: 'fixed'
                            }}
                        >
                            {(() => {
                                const normSelectedPhone = selectedChat?.phone ? (normalizeArgentinePhone(selectedChat.phone) || selectedChat.phone) : null;
                                const persistedHistory = normSelectedPhone ? (loadedMessagesByPhone[normSelectedPhone] || []) : [];
                                const rawList = persistedHistory.length > 0
                                    ? mergeAndSortMessages(persistedHistory, selectedChat.messages || [])
                                    : (selectedChat.messages || []);
                                // Deduplicación visual preventiva (elimina colisiones entre mensajes optimistas y eventos Realtime)
                                const rawMsgs = (() => {
                                    if (rawList.length <= 1) return rawList;
                                    const seenRealIds = new Set();
                                    const seenMsgIds = new Set();
                                    const seenOutboxKeys = new Set();
                                    const deduplicated = [];

                                    for (const m of rawList) {
                                        // Descartar duplicados exactos por id
                                        if (m.id && seenMsgIds.has(String(m.id))) continue;
                                        if (m.id) seenMsgIds.add(String(m.id));

                                        // Descartar duplicados exactos por realId de base de datos
                                        if (m.realId) {
                                            const rId = String(m.realId);
                                            if (seenRealIds.has(rId)) continue;
                                            seenRealIds.add(rId);
                                        }

                                        // Descartar mensaje optimista si ya existe el mensaje real saliente con el mismo texto
                                        if (m.sender === 'agent' || m.sender === 'note') {
                                            const textSnippet = (m.text || '').trim();
                                            const approxTime = m.created_at ? Math.round(new Date(m.created_at).getTime() / 20000) : 0;
                                            const key = `${m.sender}_${textSnippet}_${approxTime}`;
                                            if (seenOutboxKeys.has(key)) continue;
                                            seenOutboxKeys.add(key);
                                        }

                                        deduplicated.push(m);
                                    }
                                    return deduplicated;
                                })();

                                const hasMore = rawMsgs.length > visibleMessageCount;
                                const remainingCount = rawMsgs.length - visibleMessageCount;

                                if (loadingChatMessages && rawMsgs.length === 0) {
                                    return (
                                        <div style={{
                                            display: 'flex',
                                            flexDirection: 'column',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            padding: '60px 20px',
                                            gap: '12px',
                                            color: '#0284C7'
                                        }}>
                                            <RefreshCw size={26} style={{ animation: 'spin 1s linear infinite' }} />
                                            <span style={{ fontSize: '0.85rem', fontWeight: 600, color: '#475569' }}>
                                                Cargando mensajes de la conversación...
                                            </span>
                                        </div>
                                    );
                                }

                                if (!loadingChatMessages && rawMsgs.length === 0) {
                                    return (
                                        <div style={{
                                            display: 'flex',
                                            flexDirection: 'column',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            padding: '60px 20px',
                                            textAlign: 'center',
                                            color: '#64748B'
                                        }}>
                                            <div style={{
                                                width: '48px',
                                                height: '48px',
                                                borderRadius: '50%',
                                                background: '#E0F2FE',
                                                display: 'flex',
                                                alignItems: 'center',
                                                justifyContent: 'center',
                                                marginBottom: '12px',
                                                color: '#0284C7'
                                            }}>
                                                <MessageSquare size={24} />
                                            </div>
                                            <div style={{ fontSize: '0.88rem', fontWeight: 700, color: '#1E293B', marginBottom: '4px' }}>
                                                No hay mensajes previos en esta conversación
                                            </div>
                                            <div style={{ fontSize: '0.78rem', color: '#64748B', maxWidth: '320px' }}>
                                                Escribe un mensaje abajo para iniciar la atención con el paciente.
                                            </div>
                                        </div>
                                    );
                                }

                                // Orden cronológico estándar (abajo los más recientes)
                                const ordered = rawMsgs;
                                const visibleMsgs = ordered.slice(Math.max(0, ordered.length - visibleMessageCount));

                                return (
                                    <>
                                        {hasMore && (
                                            <div style={{ display: 'flex', justifyContent: 'center', margin: '8px 0 14px' }}>
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        const containerEl = messagesContainerRef.current;
                                                        const prevScrollHeight = containerEl ? containerEl.scrollHeight : 0;
                                                        const prevScrollTop = containerEl ? containerEl.scrollTop : 0;
                                                        setVisibleMessageCount(c => c + 100);
                                                        setTimeout(() => {
                                                            const el = messagesContainerRef.current;
                                                            if (el && prevScrollHeight > 0) {
                                                                el.scrollTop = Math.max(0, el.scrollHeight - prevScrollHeight + prevScrollTop);
                                                            }
                                                        }, 20);
                                                    }}
                                                    style={{
                                                        background: '#F8FAFC',
                                                        border: '1px solid #CBD5E1',
                                                        color: '#334155',
                                                        borderRadius: '20px',
                                                        padding: '6px 16px',
                                                        fontSize: '0.72rem',
                                                        fontWeight: 700,
                                                        cursor: 'pointer',
                                                        display: 'flex',
                                                        alignItems: 'center',
                                                        gap: '6px',
                                                        boxShadow: '0 1px 2px rgba(0,0,0,0.04)'
                                                    }}
                                                >
                                                    <Clock size={12} color="#64748B" />
                                                    Cargar mensajes anteriores ({remainingCount} más en memoria)
                                                </button>
                                            </div>
                                        )}
                                        {!hasMore && !noMoreOlder && rawMsgs.length > 0 && (
                                            <div style={{ display: 'flex', justifyContent: 'center', margin: '8px 0 14px' }}>
                                                <button
                                                    type="button"
                                                    onClick={handleLoadOlderMessages}
                                                    disabled={loadingOlder}
                                                    style={{
                                                        background: '#F0F9FF',
                                                        border: '1px solid #BAE6FD',
                                                        color: '#0284C7',
                                                        borderRadius: '20px',
                                                        padding: '6px 16px',
                                                        fontSize: '0.72rem',
                                                        fontWeight: 700,
                                                        cursor: loadingOlder ? 'wait' : 'pointer',
                                                        display: 'flex',
                                                        alignItems: 'center',
                                                        gap: '6px',
                                                        boxShadow: '0 1px 2px rgba(2,132,199,0.06)'
                                                    }}
                                                >
                                                    <RefreshCw size={12} className={loadingOlder ? 'spin' : ''} />
                                                    {loadingOlder ? 'Cargando mensajes anteriores...' : 'Cargar mensajes más antiguos del historial'}
                                                </button>
                                            </div>
                                        )}
                                        {visibleMsgs.map((msg, idx) => {
                                            const currDateStr = msg.created_at ? new Date(msg.created_at).toDateString() : null;
                                            const prevMsg = idx > 0 ? visibleMsgs[idx - 1] : null;
                                            const prevDateStr = prevMsg?.created_at ? new Date(prevMsg.created_at).toDateString() : null;
                                            const showDateDivider = currDateStr && currDateStr !== prevDateStr;
                                            const dateDividerLabel = showDateDivider ? formatChatDateDivider(msg.created_at) : null;

                                            if (msg.sender === 'system') {
                                                return (
                                                    <React.Fragment key={msg.id || `sys_${idx}`}>
                                                        {showDateDivider && dateDividerLabel && (
                                                            <div style={{ display: 'flex', justifyContent: 'center', margin: '14px 0 8px', width: '100%' }}>
                                                                <span style={{
                                                                    background: ccTheme.isDark ? '#1E293B' : 'rgba(241, 245, 249, 0.95)',
                                                                    backdropFilter: 'blur(4px)',
                                                                    border: `1px solid ${ccTheme.isDark ? '#334155' : '#CBD5E1'}`,
                                                                    color: ccTheme.isDark ? '#94A3B8' : '#334155',
                                                                    fontSize: '0.72rem',
                                                                    fontWeight: 700,
                                                                    padding: '4px 16px',
                                                                    borderRadius: '16px',
                                                                    boxShadow: '0 1px 3px rgba(0,0,0,0.06)',
                                                                    display: 'inline-flex',
                                                                    alignItems: 'center',
                                                                    gap: '6px',
                                                                    textTransform: 'capitalize'
                                                                }}>
                                                                    <Calendar size={13} color="#0284C7" />
                                                                    {dateDividerLabel}
                                                                </span>
                                                            </div>
                                                        )}
                                                        <div style={{ display: 'flex', justifyContent: 'center', margin: '4px 0' }}>
                                                            <span style={{
                                                                background: '#FFFFFF', border: '1px solid #E2E8F0',
                                                                color: '#475569', fontSize: '0.72rem', fontWeight: 600, padding: '4px 14px',
                                                                borderRadius: '20px', boxShadow: '0 1px 2px rgba(0,0,0,0.03)',
                                                                display: 'flex', alignItems: 'center', gap: '6px'
                                                            }}>
                                                                <Clock size={12} color="#94A3B8" />
                                                                {msg.text}
                                                            </span>
                                                        </div>
                                                    </React.Fragment>
                                                );
                                            }

                                            const isPatient = msg.sender === 'patient';
                                            const isNote = Boolean(msg.isNote || msg.direction === 'note' || msg.sender === 'note' || msg.is_note);
                                            const agentObj = !isPatient ? getAgentById(msg.senderAgentId || msg.senderName) : null;

                                            return (
                                                <React.Fragment key={msg.id || idx}>
                                                    {showDateDivider && dateDividerLabel && (
                                                        <div style={{ display: 'flex', justifyContent: 'center', margin: '14px 0 8px', width: '100%' }}>
                                                            <span style={{
                                                                background: ccTheme.isDark ? '#1E293B' : 'rgba(241, 245, 249, 0.95)',
                                                                backdropFilter: 'blur(4px)',
                                                                border: `1px solid ${ccTheme.isDark ? '#334155' : '#CBD5E1'}`,
                                                                color: ccTheme.isDark ? '#94A3B8' : '#334155',
                                                                fontSize: '0.72rem',
                                                                fontWeight: 700,
                                                                padding: '4px 16px',
                                                                borderRadius: '16px',
                                                                boxShadow: '0 1px 3px rgba(0,0,0,0.06)',
                                                                display: 'inline-flex',
                                                                alignItems: 'center',
                                                                gap: '6px',
                                                                textTransform: 'capitalize'
                                                            }}>
                                                                <Calendar size={13} color="#0284C7" />
                                                                {dateDividerLabel}
                                                            </span>
                                                        </div>
                                                    )}
                                                    <div
                                                        style={{
                                                            display: 'flex',
                                                            flexDirection: 'column',
                                                            alignItems: isPatient ? 'flex-start' : 'flex-end',
                                                            maxWidth: '96%',
                                                            width: 'fit-content',
                                                            alignSelf: isPatient ? 'flex-start' : 'flex-end',
                                                            minWidth: 0,
                                                            boxSizing: 'border-box'
                                                        }}
                                                    >
                                                        <div
                                                            onMouseEnter={() => setHoveredMsgId(msg.id)}
                                                            onMouseLeave={() => setHoveredMsgId(null)}
                                                            style={{
                                                                display: 'flex',
                                                                alignItems: 'center',
                                                                gap: '8px',
                                                                flexDirection: isPatient ? 'row' : 'row-reverse',
                                                                maxWidth: '100%',
                                                                minWidth: 0,
                                                                boxSizing: 'border-box'
                                                            }}>
                                                            {/* Avatar circular con color de la agente o del paciente */}
                                                            <div style={{
                                                                width: '28px', height: '28px', borderRadius: '50%',
                                                                background: isPatient
                                                                    ? (selectedChat.avatarColor || '#E11D48')
                                                                    : (isNote ? '#EA580C' : (agentObj?.color || '#0284C7')),
                                                                color: '#FFFFFF', fontSize: '0.72rem', fontWeight: 800,
                                                                display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0
                                                            }}>
                                                                {isPatient ? selectedChat.contactName.charAt(0) : (isNote ? '🔒' : (agentObj?.avatar || 'A'))}
                                                            </div>

                                                            {/* Burbuja de Mensaje con Tag de Autoría */}
                                                            <div
                                                                id={msg.id ? `cc-msg-${msg.id}` : undefined}
                                                                style={{
                                                                    position: 'relative',
                                                                    background: isNote ? '#FFFBEB' : (isPatient ? '#FFFFFF' : '#EFF6FF'),
                                                                    border: isNote ? '1px solid #FCD34D' : (isPatient ? '1px solid #E2E8F0' : '1px solid #BFDBFE'),
                                                                    padding: '10px 14px',
                                                                    borderRadius: isPatient ? '4px 14px 14px 14px' : '14px 4px 14px 14px',
                                                                    boxShadow: '0 2px 4px rgba(0,0,0,0.03)',
                                                                    color: '#1E293B',
                                                                    fontSize: '0.86rem',
                                                                    lineHeight: 1.45,
                                                                    maxWidth: '680px',
                                                                    minWidth: 0,
                                                                    boxSizing: 'border-box',
                                                                    wordBreak: 'break-word',
                                                                    overflowWrap: 'anywhere',
                                                                    userSelect: 'text',
                                                                    transition: 'box-shadow 0.25s ease, border-color 0.25s ease'
                                                                }}>

                                                                {/* AVISO DE AUDITORÍA: MENSAJE ELIMINADO POR EL REMITENTE EN WHATSAPP */}
                                                                {(msg.isDeleted || msg.rawPayload?.is_deleted || msg.rawPayload?.revoked || msg.text === '[Mensaje eliminado]') && (
                                                                    <div style={{
                                                                        display: 'flex',
                                                                        alignItems: 'center',
                                                                        gap: '6px',
                                                                        padding: '4px 8px',
                                                                        borderRadius: '6px',
                                                                        background: '#FEF2F2',
                                                                        border: '1px solid #FECACA',
                                                                        color: '#DC2626',
                                                                        fontSize: '0.70rem',
                                                                        fontWeight: 700,
                                                                        marginBottom: '6px'
                                                                    }}>
                                                                        <AlertTriangle size={12} color="#DC2626" />
                                                                        <span>Mensaje eliminado por el remitente en WhatsApp • Conservado para auditoría médica</span>
                                                                    </div>
                                                                )}

                                                                {/* PREVIEW DE MENSAJE CITADO (ESTILO WHATSAPP) */}
                                                                {(() => {
                                                                    const q = msg.quotedMessage || msg.rawPayload?.quoted_message || msg.rawPayload?.quotedMessage;
                                                                    if (!q) return null;
                                                                    const rawQText = String(q.text || '').trim();
                                                                    const cleanQText = (!rawQText || /^\[(image|foto)\]$/i.test(rawQText))
                                                                        ? (q.type === 'image' || /^\[(image|foto)\]$/i.test(rawQText) ? '📷 Foto médica' : '')
                                                                        : /^\[(audio|voice)\]$/i.test(rawQText)
                                                                            ? '🎤 Nota de voz'
                                                                            : /^\[sticker\]$/i.test(rawQText)
                                                                                ? '🏷️ Sticker'
                                                                                : /^\[video\]$/i.test(rawQText)
                                                                                    ? '🎥 Video'
                                                                                    : /^\[document\]$/i.test(rawQText)
                                                                                        ? '📎 Documento adjunto'
                                                                                        : rawQText;
                                                                    const displayQText = cleanQText || (q.type === 'image' ? '📷 Foto médica' : q.type === 'audio' ? '🎤 Nota de voz' : q.type === 'sticker' ? '🏷️ Sticker' : '📎 Archivo adjunto');
                                                                    return (
                                                                        <div
                                                                            onClick={(e) => {
                                                                                if (!q.id) return;
                                                                                e.stopPropagation();
                                                                                const targetEl = document.getElementById(`cc-msg-${q.id}`);
                                                                                if (targetEl) {
                                                                                    targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
                                                                                    const prevShadow = targetEl.style.boxShadow;
                                                                                    targetEl.style.boxShadow = '0 0 0 3px rgba(2, 132, 199, 0.45)';
                                                                                    setTimeout(() => {
                                                                                        targetEl.style.boxShadow = prevShadow;
                                                                                    }, 1600);
                                                                                }
                                                                            }}
                                                                            title={q.id ? 'Clic para ir al mensaje citado' : undefined}
                                                                            style={{
                                                                                background: isPatient ? '#F1F5F9' : '#E0F2FE',
                                                                                border: `1px solid ${isPatient ? '#E2E8F0' : '#BAE6FD'}`,
                                                                                borderLeft: `4px solid ${q.isPatient === false ? '#059669' : '#0284C7'}`,
                                                                                borderRadius: '8px',
                                                                                padding: '6px 10px',
                                                                                marginBottom: '8px',
                                                                                maxWidth: '460px',
                                                                                width: '100%',
                                                                                minWidth: 0,
                                                                                boxSizing: 'border-box',
                                                                                overflow: 'hidden',
                                                                                cursor: q.id ? 'pointer' : 'default'
                                                                            }}
                                                                        >
                                                                            <div style={{
                                                                                fontWeight: 800,
                                                                                color: q.isPatient === false ? '#047857' : '#0369A1',
                                                                                fontSize: '0.70rem',
                                                                                marginBottom: '2px',
                                                                                display: 'flex',
                                                                                alignItems: 'center',
                                                                                gap: '4px',
                                                                                whiteSpace: 'nowrap',
                                                                                overflow: 'hidden',
                                                                                textOverflow: 'ellipsis'
                                                                            }}>
                                                                                <Reply size={11} />
                                                                                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                                                                    {q.senderName || 'Mensaje citado'}
                                                                                </span>
                                                                            </div>
                                                                            <div style={{
                                                                                color: '#334155',
                                                                                fontSize: '0.75rem',
                                                                                lineHeight: 1.35,
                                                                                display: '-webkit-box',
                                                                                WebkitLineClamp: 2,
                                                                                WebkitBoxOrient: 'vertical',
                                                                                overflow: 'hidden',
                                                                                textOverflow: 'ellipsis',
                                                                                wordBreak: 'break-word',
                                                                                overflowWrap: 'anywhere'
                                                                            }}>
                                                                                {displayQText}
                                                                            </div>
                                                                        </div>
                                                                    );
                                                                })()}

                                                                {/* TAG DE AUTORÍA CLARO */}
                                                                {!isPatient && (
                                                                    <div style={{
                                                                        display: 'flex', alignItems: 'center', gap: '6px',
                                                                        marginBottom: '6px', paddingBottom: '4px',
                                                                        borderBottom: isNote ? '1px dashed #FDBA74' : '1px solid #F1F5F9'
                                                                    }}>
                                                                        <span style={{
                                                                            fontSize: '0.68rem', fontWeight: 800,
                                                                            color: isNote ? '#C2410C' : (agentObj?.color || '#0284C7'),
                                                                            background: isNote ? '#FFEDD5' : '#F8FAFC',
                                                                            padding: '1px 6px', borderRadius: '4px', border: '1px solid #E2E8F0'
                                                                        }}>
                                                                            {isNote ? `🔒 NOTA INTERNA • ${msg.senderName}` : `👤 ${msg.senderName} (${agentObj?.role || 'Agente'})`}
                                                                        </span>
                                                                    </div>
                                                                )}

                                                                {(() => {
                                                                    const docMeta = getDocumentMeta(msg.mediaUrl, msg.type, msg.caption, msg.text);
                                                                    return (
                                                                        <>
                                                                            {/* TARJETA DE AUDIO / NOTA DE VOZ CON TRANSCRIPCIÓN IA WHISPER */}
                                                                            {(msg.type === 'audio' || msg.type === 'voice' || (docMeta && docMeta.fileType === 'audio') || msg.audioTranscription) && (
                                                                                <div style={{
                                                                                    marginBottom: '10px',
                                                                                    maxWidth: '420px',
                                                                                    borderRadius: '12px',
                                                                                    border: '1.5px solid #DDD6FE',
                                                                                    backgroundColor: '#FAF5FF',
                                                                                    padding: '12px 14px',
                                                                                    boxShadow: '0 2px 8px rgba(124, 58, 237, 0.08)',
                                                                                    textAlign: 'left'
                                                                                }}>
                                                                                    {/* Cabecera del Audio */}
                                                                                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
                                                                                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                                                                            <div style={{
                                                                                                width: '32px',
                                                                                                height: '32px',
                                                                                                borderRadius: '50%',
                                                                                                backgroundColor: '#7C3AED',
                                                                                                display: 'flex',
                                                                                                alignItems: 'center',
                                                                                                justifyContent: 'center',
                                                                                                color: '#FFFFFF',
                                                                                                flexShrink: 0,
                                                                                                boxShadow: '0 2px 4px rgba(124, 58, 237, 0.25)'
                                                                                            }}>
                                                                                                <Volume2 size={17} />
                                                                                            </div>
                                                                                            <div>
                                                                                                <span style={{ fontSize: '0.82rem', fontWeight: 700, color: '#4C1D95', display: 'flex', alignItems: 'center', gap: '4px' }}>
                                                                                                    Mensaje de Voz
                                                                                                </span>
                                                                                                <span style={{ fontSize: '0.68rem', color: '#6B21A8' }}>
                                                                                                    Audio WhatsApp {msg.timestamp ? `• ${msg.timestamp}` : ''}
                                                                                                </span>
                                                                                            </div>
                                                                                        </div>

                                                                                        {/* Descarga de audio */}
                                                                                        {msg.mediaUrl && (
                                                                                            <button
                                                                                                type="button"
                                                                                                onClick={(e) => {
                                                                                                    e.preventDefault();
                                                                                                    e.stopPropagation();
                                                                                                    downloadAudioMedia(msg.mediaUrl, docMeta?.filename || 'audio_whatsapp.ogg');
                                                                                                }}
                                                                                                style={{
                                                                                                    padding: '4px 8px',
                                                                                                    borderRadius: '6px',
                                                                                                    backgroundColor: '#FFFFFF',
                                                                                                    border: '1px solid #DDD6FE',
                                                                                                    color: '#6D28D9',
                                                                                                    fontSize: '0.72rem',
                                                                                                    fontWeight: 600,
                                                                                                    display: 'flex',
                                                                                                    alignItems: 'center',
                                                                                                    gap: '4px',
                                                                                                    cursor: 'pointer'
                                                                                                }}
                                                                                                title="Descargar audio original (.ogg)"
                                                                                            >
                                                                                                <Download size={13} />
                                                                                            </button>
                                                                                        )}
                                                                                    </div>

                                                                                    {/* Reproductor de Audio HTML5 Robusto */}
                                                                                    {msg.mediaUrl && (
                                                                                        <WhatsAppAudioPlayer mediaUrl={msg.mediaUrl} />
                                                                                    )}

                                                                                    {/* SECCIÓN DE TRANSCRIPCIÓN IA */}
                                                                                    {msg.audioTranscription ? (
                                                                                        <div style={{
                                                                                            backgroundColor: '#FFFFFF',
                                                                                            borderRadius: '8px',
                                                                                            border: '1px solid #E9D5FF',
                                                                                            padding: '10px 12px',
                                                                                            marginTop: '6px'
                                                                                        }}>
                                                                                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px', borderBottom: '1px solid #F3E8FF', paddingBottom: '5px' }}>
                                                                                                <div style={{ display: 'flex', alignItems: 'center', gap: '5px', fontSize: '0.74rem', fontWeight: 800, color: '#6D28D9' }}>
                                                                                                    <Sparkles size={14} color="#7C3AED" />
                                                                                                    <span>TRANSCRIPCIÓN ASISTIDA (IA)</span>
                                                                                                </div>
                                                                                                <button
                                                                                                    type="button"
                                                                                                    onClick={(e) => {
                                                                                                        e.stopPropagation();
                                                                                                        navigator.clipboard.writeText(msg.audioTranscription);
                                                                                                        setCopiedAudioMsgId(msg.id);
                                                                                                        setTimeout(() => setCopiedAudioMsgId(null), 2000);
                                                                                                    }}
                                                                                                    style={{
                                                                                                        display: 'inline-flex',
                                                                                                        alignItems: 'center',
                                                                                                        gap: '4px',
                                                                                                        background: copiedAudioMsgId === msg.id ? '#DCFCE7' : '#F5F3FF',
                                                                                                        border: `1px solid ${copiedAudioMsgId === msg.id ? '#86EFAC' : '#DDD6FE'}`,
                                                                                                        borderRadius: '4px',
                                                                                                        padding: '2px 8px',
                                                                                                        fontSize: '0.68rem',
                                                                                                        fontWeight: 700,
                                                                                                        color: copiedAudioMsgId === msg.id ? '#15803D' : '#6D28D9',
                                                                                                        cursor: 'pointer'
                                                                                                    }}
                                                                                                >
                                                                                                    {copiedAudioMsgId === msg.id ? <Check size={12} /> : <Copy size={12} />}
                                                                                                    {copiedAudioMsgId === msg.id ? 'Copiado' : 'Copiar'}
                                                                                                </button>
                                                                                            </div>

                                                                                            {/* Texto de la transcripción */}
                                                                                            <p style={{
                                                                                                fontSize: '0.85rem',
                                                                                                color: '#1E1B4B',
                                                                                                lineHeight: '1.45',
                                                                                                margin: '0 0 6px 0',
                                                                                                fontStyle: 'normal',
                                                                                                fontWeight: 500
                                                                                            }}>
                                                                                                "{msg.audioTranscription}"
                                                                                            </p>

                                                                                            {/* Comprensión Clínica Extraída */}
                                                                                            {msg.audioUnderstanding && (
                                                                                                <div style={{
                                                                                                    marginTop: '8px',
                                                                                                    paddingTop: '6px',
                                                                                                    borderTop: '1px dashed #E9D5FF',
                                                                                                    display: 'flex',
                                                                                                    flexWrap: 'wrap',
                                                                                                    gap: '6px',
                                                                                                    alignItems: 'center'
                                                                                                }}>
                                                                                                    {msg.audioUnderstanding.intent && (
                                                                                                        <span style={{
                                                                                                            fontSize: '0.68rem',
                                                                                                            fontWeight: 700,
                                                                                                            backgroundColor: '#EDE9FE',
                                                                                                            color: '#5B21B6',
                                                                                                            padding: '2px 7px',
                                                                                                            borderRadius: '4px'
                                                                                                        }}>
                                                                                                            🎯 {msg.audioUnderstanding.intent}
                                                                                                        </span>
                                                                                                    )}
                                                                                                    {msg.audioUnderstanding.doctor && (
                                                                                                        <span style={{
                                                                                                            fontSize: '0.68rem',
                                                                                                            fontWeight: 700,
                                                                                                            backgroundColor: '#E0E7FF',
                                                                                                            color: '#3730A3',
                                                                                                            padding: '2px 7px',
                                                                                                            borderRadius: '4px'
                                                                                                        }}>
                                                                                                            👨‍⚕️ Dr/a: {msg.audioUnderstanding.doctor}
                                                                                                        </span>
                                                                                                    )}
                                                                                                    {msg.audioUnderstanding.healthInsurance && (
                                                                                                        <span style={{
                                                                                                            fontSize: '0.68rem',
                                                                                                            fontWeight: 700,
                                                                                                            backgroundColor: '#FEF3C7',
                                                                                                            color: '#92400E',
                                                                                                            padding: '2px 7px',
                                                                                                            borderRadius: '4px'
                                                                                                        }}>
                                                                                                            🏥 O.S: {msg.audioUnderstanding.healthInsurance}
                                                                                                        </span>
                                                                                                    )}
                                                                                                    {msg.audioUnderstanding.urgency && msg.audioUnderstanding.urgency !== 'baja' && msg.audioUnderstanding.urgency !== 'normal' && (
                                                                                                        <span style={{
                                                                                                            fontSize: '0.68rem',
                                                                                                            fontWeight: 700,
                                                                                                            backgroundColor: '#FEE2E2',
                                                                                                            color: '#991B1B',
                                                                                                            padding: '2px 7px',
                                                                                                            borderRadius: '4px'
                                                                                                        }}>
                                                                                                            ⚠️ Urgencia {msg.audioUnderstanding.urgency.toUpperCase()}
                                                                                                        </span>
                                                                                                    )}
                                                                                                </div>
                                                                                            )}
                                                                                        </div>
                                                                                    ) : (
                                                                                        /* Botón para solicitar Transcripción con IA a demanda */
                                                                                        <div style={{ marginTop: '8px' }}>
                                                                                            <button
                                                                                                type="button"
                                                                                                disabled={transcribingMsgId === msg.id || !msg.mediaUrl}
                                                                                                onClick={async (e) => {
                                                                                                    e.stopPropagation();
                                                                                                    try {
                                                                                                        setTranscribingMsgId(msg.id);
                                                                                                        const result = await transcribeAudioMessage(msg.mediaUrl, msg.realId || msg.id, selectedChat?.phone);
                                                                                                        if (result && result.transcription) {
                                                                                                            msg.audioTranscription = result.transcription;
                                                                                                            msg.audioUnderstanding = result.understanding;
                                                                                                            setForceUpdate(k => k + 1);
                                                                                                        }
                                                                                                    } catch (err) {
                                                                                                        alert('No se pudo transcribir el audio: ' + (err.message || 'Error'));
                                                                                                    } finally {
                                                                                                        setTranscribingMsgId(null);
                                                                                                    }
                                                                                                }}
                                                                                                style={{
                                                                                                    width: '100%',
                                                                                                    display: 'flex',
                                                                                                    alignItems: 'center',
                                                                                                    justifyContent: 'center',
                                                                                                    gap: '6px',
                                                                                                    padding: '6px 12px',
                                                                                                    borderRadius: '6px',
                                                                                                    backgroundColor: '#7C3AED',
                                                                                                    color: '#FFFFFF',
                                                                                                    border: 'none',
                                                                                                    fontSize: '0.74rem',
                                                                                                    fontWeight: 700,
                                                                                                    cursor: transcribingMsgId === msg.id ? 'wait' : 'pointer',
                                                                                                    boxShadow: '0 1px 3px rgba(124,58,237,0.2)'
                                                                                                }}
                                                                                            >
                                                                                                {transcribingMsgId === msg.id ? (
                                                                                                    <>
                                                                                                        <RefreshCw size={13} className="animate-spin" />
                                                                                                        <span>Transcribiendo audio con IA...</span>
                                                                                                    </>
                                                                                                ) : (
                                                                                                    <>
                                                                                                        <Sparkles size={13} />
                                                                                                        <span>Transcribir y entender audio con IA</span>
                                                                                                    </>
                                                                                                )}
                                                                                            </button>
                                                                                        </div>
                                                                                    )}
                                                                                </div>
                                                                            )}

                                                                            {/* TARJETA DE DOCUMENTO ADJUNTO (PDF, WORD, EXCEL, ETC.) - EXCLUIR ESTRICTAMENTE AUDIOS */}
                                                                            {docMeta && docMeta.fileType !== 'image' && docMeta.fileType !== 'audio' && msg.type !== 'audio' && msg.type !== 'voice' && !msg.text?.startsWith('_event_voice_note_') && msg.mediaUrl && (
                                                                                <div style={{
                                                                                    marginBottom: '10px',
                                                                                    maxWidth: '380px',
                                                                                    borderRadius: '10px',
                                                                                    border: `1.5px solid ${docMeta.borderColor}`,
                                                                                    backgroundColor: docMeta.bgColor,
                                                                                    padding: '12px 14px',
                                                                                    boxShadow: '0 2px 6px rgba(0,0,0,0.05)',
                                                                                    textAlign: 'left'
                                                                                }}>
                                                                                    <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px' }}>
                                                                                        <div style={{
                                                                                            width: '40px',
                                                                                            height: '40px',
                                                                                            borderRadius: '8px',
                                                                                            backgroundColor: '#FFFFFF',
                                                                                            border: `1px solid ${docMeta.borderColor}`,
                                                                                            display: 'flex',
                                                                                            alignItems: 'center',
                                                                                            justifyContent: 'center',
                                                                                            color: docMeta.color,
                                                                                            flexShrink: 0,
                                                                                            boxShadow: '0 1px 3px rgba(0,0,0,0.08)'
                                                                                        }}>
                                                                                            {docMeta.fileType === 'pdf' && <FileText size={22} />}
                                                                                            {docMeta.fileType === 'word' && <FileText size={22} />}
                                                                                            {docMeta.fileType === 'excel' && <FileSpreadsheet size={22} />}
                                                                                            {docMeta.fileType === 'document' && <File size={22} />}
                                                                                        </div>
                                                                                        <div style={{ flex: 1, minWidth: 0 }}>
                                                                                            <div style={{
                                                                                                fontSize: '0.82rem',
                                                                                                fontWeight: 700,
                                                                                                color: '#0F172A',
                                                                                                whiteSpace: 'nowrap',
                                                                                                overflow: 'hidden',
                                                                                                textOverflow: 'ellipsis'
                                                                                            }} title={docMeta.filename}>
                                                                                                {docMeta.filename}
                                                                                            </div>
                                                                                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '3px' }}>
                                                                                                <span style={{
                                                                                                    fontSize: '0.68rem',
                                                                                                    fontWeight: 700,
                                                                                                    backgroundColor: docMeta.color,
                                                                                                    color: '#FFFFFF',
                                                                                                    padding: '1px 6px',
                                                                                                    borderRadius: '4px',
                                                                                                    letterSpacing: '0.5px'
                                                                                                }}>
                                                                                                    {docMeta.ext}
                                                                                                </span>
                                                                                                <span style={{ fontSize: '0.72rem', color: '#64748B' }}>
                                                                                                    {docMeta.label}
                                                                                                </span>
                                                                                            </div>
                                                                                        </div>
                                                                                    </div>

                                                                                    {/* BOTONES DE ACCIÓN */}
                                                                                    <div style={{
                                                                                        display: 'flex',
                                                                                        alignItems: 'center',
                                                                                        gap: '8px',
                                                                                        marginTop: '10px',
                                                                                        paddingTop: '8px',
                                                                                        borderTop: `1px solid ${docMeta.borderColor}`
                                                                                    }}>
                                                                                        <button
                                                                                            type="button"
                                                                                            onClick={() => {
                                                                                                setViewerZoom(1);
                                                                                                setViewerRotation(0);
                                                                                                setCopiedViewerData(false);
                                                                                                setViewerImage({
                                                                                                    url: msg.mediaUrl,
                                                                                                    caption: msg.caption || docMeta.filename,
                                                                                                    filename: docMeta.filename,
                                                                                                    fileType: docMeta.fileType,
                                                                                                    ext: docMeta.ext,
                                                                                                    orderAnalysis: msg.orderAnalysis,
                                                                                                    senderName: selectedChat?.contactName || msg.senderName || 'Paciente',
                                                                                                    dni: selectedChat?.dni,
                                                                                                    timestamp: msg.timestamp
                                                                                                });
                                                                                            }}
                                                                                            style={{
                                                                                                flex: 1,
                                                                                                display: 'flex',
                                                                                                alignItems: 'center',
                                                                                                justifyContent: 'center',
                                                                                                gap: '6px',
                                                                                                padding: '6px 12px',
                                                                                                borderRadius: '6px',
                                                                                                backgroundColor: docMeta.color,
                                                                                                color: '#FFFFFF',
                                                                                                border: 'none',
                                                                                                fontSize: '0.74rem',
                                                                                                fontWeight: 700,
                                                                                                cursor: 'pointer',
                                                                                                boxShadow: '0 1px 3px rgba(0,0,0,0.1)'
                                                                                            }}
                                                                                        >
                                                                                            <Eye size={14} /> Abrir en Visor Profesional
                                                                                        </button>
                                                                                        <a
                                                                                            href={msg.mediaUrl}
                                                                                            target="_blank"
                                                                                            rel="noopener noreferrer"
                                                                                            download={docMeta.filename}
                                                                                            style={{
                                                                                                display: 'flex',
                                                                                                alignItems: 'center',
                                                                                                justifyContent: 'center',
                                                                                                padding: '6px 10px',
                                                                                                borderRadius: '6px',
                                                                                                backgroundColor: '#FFFFFF',
                                                                                                color: '#475569',
                                                                                                border: `1px solid ${docMeta.borderColor}`,
                                                                                                fontSize: '0.74rem',
                                                                                                fontWeight: 600,
                                                                                                textDecoration: 'none',
                                                                                                cursor: 'pointer'
                                                                                            }}
                                                                                            title="Descargar o abrir en pestaña nueva"
                                                                                        >
                                                                                            <Download size={14} />
                                                                                        </a>
                                                                                    </div>
                                                                                </div>
                                                                            )}

                                                                            {/* TARJETA DE STICKER NATIVO WHATSAPP */}
                                                                            {(msg.type === 'sticker' || msg.mediaType === 'sticker' || (docMeta && docMeta.fileType === 'sticker') || (msg.mediaUrl && (msg.text === '[sticker]' || msg.mediaUrl.endsWith('.webp')))) && (
                                                                                <div style={{ margin: '4px 0', display: 'flex', flexDirection: 'column', alignItems: isPatient ? 'flex-start' : 'flex-end' }}>
                                                                                    {msg.mediaUrl ? (
                                                                                        <img
                                                                                            src={msg.mediaUrl}
                                                                                            alt="Sticker WhatsApp"
                                                                                            style={{
                                                                                                maxWidth: '135px',
                                                                                                maxHeight: '135px',
                                                                                                objectFit: 'contain',
                                                                                                background: 'transparent',
                                                                                                filter: 'drop-shadow(0 2px 5px rgba(0,0,0,0.15))'
                                                                                            }}
                                                                                        />
                                                                                    ) : (
                                                                                        <div style={{
                                                                                            display: 'inline-flex', alignItems: 'center', gap: '6px',
                                                                                            padding: '6px 12px', background: '#F1F5F9', borderRadius: '8px',
                                                                                            fontSize: '0.78rem', color: '#475569'
                                                                                        }}>
                                                                                            <span style={{ fontSize: '1.2rem' }}>🏷️</span> Sticker WhatsApp
                                                                                        </div>
                                                                                    )}
                                                                                </div>
                                                                            )}

                                                                            {/* TARJETA DE IMAGEN MÉDICA / ORDEN */}
                                                                            {(msg.type === 'image' || (docMeta && docMeta.fileType === 'image' && msg.mediaUrl)) && (
                                                                                <div style={{ marginBottom: '8px', maxWidth: '340px' }}>
                                                                                    <div
                                                                                        style={{
                                                                                            borderRadius: '8px',
                                                                                            overflow: 'hidden',
                                                                                            border: '1px solid #CBD5E1',
                                                                                            cursor: 'pointer',
                                                                                            position: 'relative',
                                                                                            boxShadow: '0 2px 6px rgba(0,0,0,0.06)'
                                                                                        }}
                                                                                        onClick={() => {
                                                                                            if (!msg.mediaUrl) return;
                                                                                            setViewerZoom(1);
                                                                                            setViewerRotation(0);
                                                                                            setCopiedViewerData(false);
                                                                                            setViewerImage({
                                                                                                url: msg.mediaUrl,
                                                                                                caption: msg.caption,
                                                                                                filename: docMeta?.filename || 'orden_medica.jpg',
                                                                                                fileType: 'image',
                                                                                                ext: 'IMG',
                                                                                                orderAnalysis: msg.orderAnalysis,
                                                                                                senderName: selectedChat?.contactName || msg.senderName || 'Paciente',
                                                                                                dni: selectedChat?.dni,
                                                                                                timestamp: msg.timestamp
                                                                                            });
                                                                                        }}
                                                                                        title="Click para abrir en el visor profesional integrado"
                                                                                    >
                                                                                        <img src={msg.mediaUrl} alt={msg.caption || 'Foto de Orden'} style={{ width: '100%', maxHeight: '220px', objectFit: 'contain', background: '#0F172A', display: 'block' }} />
                                                                                        <div style={{
                                                                                            position: 'absolute', bottom: msg.caption ? '36px' : '8px', right: '8px',
                                                                                            background: 'rgba(15, 23, 42, 0.8)', backdropFilter: 'blur(4px)',
                                                                                            color: '#FFFFFF', padding: '3px 8px', borderRadius: '4px',
                                                                                            fontSize: '0.68rem', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '4px',
                                                                                            boxShadow: '0 2px 4px rgba(0,0,0,0.2)'
                                                                                        }}>
                                                                                            <Eye size={12} /> Abrir Visor
                                                                                        </div>
                                                                                        {msg.caption && (
                                                                                            <div style={{ padding: '6px 10px', background: '#F8FAFC', fontSize: '0.75rem', color: '#64748B' }}>
                                                                                                📄 {msg.caption}
                                                                                            </div>
                                                                                        )}
                                                                                    </div>

                                                                                    {/* Tarjeta de Análisis Clínico IA de la Orden Médica (Exclusivo para el Operador) */}
                                                                                    {msg.orderAnalysis ? (
                                                                                        <div style={{
                                                                                            marginTop: '6px',
                                                                                            padding: '10px 12px',
                                                                                            background: '#F0FDF4',
                                                                                            border: '1.5px solid #86EFAC',
                                                                                            borderRadius: '8px',
                                                                                            fontSize: '0.78rem',
                                                                                            color: '#0F172A',
                                                                                            lineHeight: 1.5,
                                                                                            boxShadow: '0 1px 3px rgba(0,0,0,0.05)',
                                                                                            textAlign: 'left'
                                                                                        }}>
                                                                                            <div style={{
                                                                                                display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                                                                                                marginBottom: '6px', paddingBottom: '4px', borderBottom: '1px solid #BBF7D0'
                                                                                            }}>
                                                                                                <span style={{ fontSize: '0.72rem', fontWeight: 800, color: '#166534', display: 'flex', alignItems: 'center', gap: '5px' }}>
                                                                                                    🩺 DATOS DE LA ORDEN (IA)
                                                                                                </span>
                                                                                                <button
                                                                                                    onClick={(e) => {
                                                                                                        e.stopPropagation();
                                                                                                        const textToCopy = msg.orderAnalysis.raw_summary ||
                                                                                                            `Estudio a autorizar: ${msg.orderAnalysis.estudio || 'No especificado'}
Solicitante: ${msg.orderAnalysis.solicitante || 'No especificado'}
Matricula: ${msg.orderAnalysis.matricula || 'No especificada'}
Diagnostico: ${msg.orderAnalysis.diagnostico || 'No especificado'}
Fecha de solicitud: ${msg.orderAnalysis.fecha_solicitud || 'No especificada'}`;
                                                                                                        navigator.clipboard.writeText(textToCopy);
                                                                                                        alert('Ficha copiada al portapapeles');
                                                                                                    }}
                                                                                                    style={{
                                                                                                        background: 'none', border: 'none', cursor: 'pointer',
                                                                                                        fontSize: '0.68rem', color: '#15803D', fontWeight: 700, padding: 0
                                                                                                    }}
                                                                                                    title="Copiar datos de la orden"
                                                                                                >
                                                                                                    📋 Copiar
                                                                                                </button>
                                                                                            </div>
                                                                                            <div style={{ display: 'grid', gap: '3px' }}>
                                                                                                <div><span style={{ fontWeight: 700, color: '#1E293B' }}>Estudio a autorizar:</span> {msg.orderAnalysis.estudio || 'No especificado'}</div>
                                                                                                <div><span style={{ fontWeight: 700, color: '#1E293B' }}>Solicitante:</span> {msg.orderAnalysis.solicitante || 'No especificado'}</div>
                                                                                                <div><span style={{ fontWeight: 700, color: '#1E293B' }}>Matricula:</span> {msg.orderAnalysis.matricula || 'No especificada'}</div>
                                                                                                <div><span style={{ fontWeight: 700, color: '#1E293B' }}>Diagnostico:</span> {msg.orderAnalysis.diagnostico || 'No especificado'}</div>
                                                                                                <div><span style={{ fontWeight: 700, color: '#1E293B' }}>Fecha de solicitud:</span> {msg.orderAnalysis.fecha_solicitud || 'No especificada'}</div>
                                                                                                {/* CONTROL DE VIGENCIA DE 30 DÍAS */}
                                                                                                {msg.orderAnalysis.vigencia_estado && (
                                                                                                    <div style={{
                                                                                                        marginTop: '5px',
                                                                                                        padding: '6px 8px',
                                                                                                        borderRadius: '6px',
                                                                                                        background: msg.orderAnalysis.vigencia_estado === 'vencida' ? '#FEF2F2' : (msg.orderAnalysis.vigencia_estado === 'vigente' ? '#ECFDF5' : '#F8FAFC'),
                                                                                                        border: `1px solid ${msg.orderAnalysis.vigencia_estado === 'vencida' ? '#FCA5A5' : (msg.orderAnalysis.vigencia_estado === 'vigente' ? '#86EFAC' : '#E2E8F0')}`,
                                                                                                        color: msg.orderAnalysis.vigencia_estado === 'vencida' ? '#B91C1C' : (msg.orderAnalysis.vigencia_estado === 'vigente' ? '#15803D' : '#64748B'),
                                                                                                        fontWeight: 700,
                                                                                                        fontSize: '0.72rem',
                                                                                                        display: 'flex',
                                                                                                        flexDirection: 'column',
                                                                                                        gap: '4px'
                                                                                                    }}>
                                                                                                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
                                                                                                            <span>{msg.orderAnalysis.alerta_vigencia}</span>
                                                                                                            {msg.orderAnalysis.vigencia_estado === 'vencida' && (
                                                                                                                <button
                                                                                                                    type="button"
                                                                                                                    onClick={(e) => {
                                                                                                                        e.stopPropagation();
                                                                                                                        const aviso = `Estimado/a paciente, verificamos su orden médica para "${msg.orderAnalysis.estudio || 'la práctica solicitada'}" pero observamos que fue emitida el ${msg.orderAnalysis.fecha_solicitud} (hace ${msg.orderAnalysis.dias_transcurridos || '>30'} días). Por normativa de las obras sociales, las órdenes médicas poseen una vigencia máxima de 30 días corridos para su autorización. Por favor solicite a su médico tratante la renovación o revalidación de la orden. ¡Muchas gracias!`;
                                                                                                                        navigator.clipboard.writeText(aviso);
                                                                                                                        alert('Aviso de orden vencida copiado al portapapeles. Podés pegarlo directamente en el chat.');
                                                                                                                    }}
                                                                                                                    style={{
                                                                                                                        background: '#DC2626', color: '#FFFFFF', border: 'none',
                                                                                                                        borderRadius: '4px', padding: '2px 6px', fontSize: '0.64rem',
                                                                                                                        fontWeight: 800, cursor: 'pointer', whiteSpace: 'nowrap'
                                                                                                                    }}
                                                                                                                    title="Copiar respuesta modelo de orden vencida para el paciente"
                                                                                                                >
                                                                                                                    Copiar aviso
                                                                                                                </button>
                                                                                                            )}
                                                                                                        </div>
                                                                                                    </div>
                                                                                                )}
                                                                                            </div>
                                                                                        </div>
                                                                                    ) : (
                                                                                        <div style={{ marginTop: '6px', textAlign: 'left' }}>
                                                                                            <button
                                                                                                onClick={async (e) => {
                                                                                                    e.stopPropagation();
                                                                                                    try {
                                                                                                        setAnalyzingMsgId(msg.id);
                                                                                                        const analysis = await analyzeMedicalOrderImage(msg.mediaUrl, msg.realId, selectedChat?.phone);
                                                                                                        if (analysis) {
                                                                                                            msg.orderAnalysis = analysis;
                                                                                                            setForceUpdate(k => k + 1);
                                                                                                        }
                                                                                                    } catch (err) {
                                                                                                        alert('No se pudo analizar la imagen: ' + (err.message || 'Error'));
                                                                                                    } finally {
                                                                                                        setAnalyzingMsgId(null);
                                                                                                    }
                                                                                                }}
                                                                                                disabled={analyzingMsgId === msg.id}
                                                                                                style={{
                                                                                                    display: 'inline-flex', alignItems: 'center', gap: '5px',
                                                                                                    padding: '4px 10px', borderRadius: '6px',
                                                                                                    background: '#F1F5F9', border: '1px solid #CBD5E1',
                                                                                                    fontSize: '0.72rem', fontWeight: 700, color: '#334155',
                                                                                                    cursor: analyzingMsgId === msg.id ? 'wait' : 'pointer'
                                                                                                }}
                                                                                            >
                                                                                                {analyzingMsgId === msg.id ? (
                                                                                                    <>⏳ Analizando orden con IA...</>
                                                                                                ) : (
                                                                                                    <>🔍 Analizar orden médica con IA</>
                                                                                                )}
                                                                                            </button>
                                                                                        </div>
                                                                                    )}
                                                                                </div>
                                                                            )}
                                                                        </>
                                                                    );
                                                                })()}

                                                                {msg.text && !msg.text.startsWith('_event_') && msg.text !== msg.audioTranscription && !(msg.text === '[sticker]' && (msg.type === 'sticker' || msg.mediaUrl)) && (
                                                                    msg.text.startsWith('📋 [Plantilla Meta') ? (
                                                                        <div style={{
                                                                            background: '#F0F9FF',
                                                                            border: '1px solid #BAE6FD',
                                                                            borderRadius: '8px',
                                                                            padding: '8px 10px',
                                                                            color: '#0369A1'
                                                                        }}>
                                                                            <div style={{
                                                                                fontSize: '0.67rem',
                                                                                fontWeight: 800,
                                                                                color: '#0284C7',
                                                                                textTransform: 'uppercase',
                                                                                marginBottom: '4px',
                                                                                display: 'flex',
                                                                                alignItems: 'center',
                                                                                gap: '4px'
                                                                            }}>
                                                                                <LayoutTemplate size={12} /> Plantilla Oficial de Meta WhatsApp
                                                                            </div>
                                                                            <div style={{ whiteSpace: 'pre-line', fontSize: '0.84rem', color: '#1E293B', lineHeight: 1.45, wordBreak: 'break-word', overflowWrap: 'anywhere' }}>
                                                                                {formatWhatsAppText(msg.text.replace(/^📋\s*\[Plantilla Meta:[^\]]*\]\s*/, ''))}
                                                                            </div>
                                                                        </div>
                                                                    ) : (
                                                                        <div style={{ whiteSpace: 'pre-line', wordBreak: 'break-word', overflowWrap: 'anywhere', maxWidth: '100%', minWidth: 0, userSelect: 'text', cursor: 'text' }}>
                                                                            {formatWhatsAppText(msg.text)}
                                                                        </div>
                                                                    )
                                                                )}

                                                                {/* Reacciones Emoji en la burbuja */}
                                                                {Array.isArray(msg.reactions) && msg.reactions.length > 0 && (
                                                                    <div style={{
                                                                        display: 'flex',
                                                                        flexWrap: 'wrap',
                                                                        gap: '4px',
                                                                        marginTop: '6px',
                                                                        marginBottom: '2px',
                                                                        justifyContent: isPatient ? 'flex-start' : 'flex-end'
                                                                    }}>
                                                                        {msg.reactions.map((rx, rIdx) => (
                                                                            <button
                                                                                key={rIdx}
                                                                                type="button"
                                                                                title={`Reacción de ${rx.agentName || rx.name || 'Usuario'}`}
                                                                                onClick={(e) => {
                                                                                    e.stopPropagation();
                                                                                    onToggleReaction?.(msg, rx.emoji);
                                                                                }}
                                                                                style={{
                                                                                    display: 'inline-flex',
                                                                                    alignItems: 'center',
                                                                                    gap: '3px',
                                                                                    background: '#FFFFFF',
                                                                                    border: '1px solid #CBD5E1',
                                                                                    borderRadius: '12px',
                                                                                    padding: '1px 6px',
                                                                                    fontSize: '0.72rem',
                                                                                    cursor: 'pointer',
                                                                                    boxShadow: '0 1px 2px rgba(0,0,0,0.06)',
                                                                                    lineHeight: 1.2
                                                                                }}
                                                                            >
                                                                                <span>{rx.emoji}</span>
                                                                            </button>
                                                                        ))}
                                                                    </div>
                                                                )}

                                                                <div style={{
                                                                    fontSize: '0.68rem', color: '#94A3B8', marginTop: '6px',
                                                                    textAlign: 'right', display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '4px'
                                                                }}>
                                                                    <span title={msg.created_at ? new Date(msg.created_at).toLocaleString('es-AR') : msg.timestamp}>
                                                                        {msg.created_at && !formatChatDateDivider(msg.created_at)?.startsWith('Hoy') && (
                                                                            <span style={{ marginRight: '4px', opacity: 0.85, fontWeight: 700 }}>
                                                                                {new Date(msg.created_at).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' })}
                                                                            </span>
                                                                        )}
                                                                        {msg.timestamp}
                                                                    </span>
                                                                    {!isPatient && !isNote && (
                                                                        <span title="Entregado al paciente por WhatsApp (Doble tilde)">
                                                                            <CheckCheck size={14} color="#0284C7" />
                                                                        </span>
                                                                    )}
                                                                </div>
                                                            </div>

                                                            {/* Micro-Barra Flotante de Acciones FUERA de la burbuja (renderizada a su lado en el espacio libre para no tapar el texto ni el DNI) */}
                                                            {hoveredMsgId === msg.id && (
                                                                <div style={{
                                                                    display: 'flex',
                                                                    alignItems: 'center',
                                                                    gap: '3px',
                                                                    background: '#FFFFFF',
                                                                    border: '1px solid #CBD5E1',
                                                                    borderRadius: '20px',
                                                                    padding: '3px 8px',
                                                                    boxShadow: '0 4px 12px rgba(0,0,0,0.12)',
                                                                    zIndex: 20,
                                                                    flexShrink: 0,
                                                                    alignSelf: 'center',
                                                                    userSelect: 'none',
                                                                    whiteSpace: 'nowrap'
                                                                }}>
                                                                    {/* Emojis Rápidos */}
                                                                    {['👍', '❤️', '😂', '😮', '😢', '🙏'].map(emoji => (
                                                                        <button
                                                                            key={emoji}
                                                                            type="button"
                                                                            onClick={(e) => {
                                                                                e.stopPropagation();
                                                                                onToggleReaction?.(msg, emoji);
                                                                            }}
                                                                            style={{
                                                                                background: 'none',
                                                                                border: 'none',
                                                                                cursor: 'pointer',
                                                                                fontSize: '0.85rem',
                                                                                padding: '1px 3px',
                                                                                borderRadius: '4px',
                                                                                lineHeight: 1
                                                                            }}
                                                                            title={`Reaccionar con ${emoji}`}
                                                                        >
                                                                            {emoji}
                                                                        </button>
                                                                    ))}

                                                                    <div style={{ width: '1px', height: '14px', background: '#E2E8F0', margin: '0 2px' }} />

                                                                    {/* Si se detectó DNI en el mensaje: Botón de copiado directo de DNI */}
                                                                    {(() => {
                                                                        const detectedDni = extractDniFromText(msg.text);
                                                                        if (!detectedDni) return null;
                                                                        const isCopied = copiedDniMsgId === msg.id;
                                                                        return (
                                                                            <button
                                                                                type="button"
                                                                                onClick={(e) => {
                                                                                    e.stopPropagation();
                                                                                    navigator.clipboard.writeText(detectedDni);
                                                                                    setCopiedDniMsgId(msg.id);
                                                                                    setTimeout(() => setCopiedDniMsgId(null), 2000);
                                                                                }}
                                                                                style={{
                                                                                    display: 'flex',
                                                                                    alignItems: 'center',
                                                                                    gap: '3px',
                                                                                    background: isCopied ? '#DCFCE7' : '#EFF6FF',
                                                                                    border: `1px solid ${isCopied ? '#86EFAC' : '#BFDBFE'}`,
                                                                                    color: isCopied ? '#15803D' : '#1D4ED8',
                                                                                    fontSize: '0.70rem',
                                                                                    fontWeight: 800,
                                                                                    cursor: 'pointer',
                                                                                    padding: '2px 7px',
                                                                                    borderRadius: '12px'
                                                                                }}
                                                                                title={`Copiar DNI detectado: ${detectedDni}`}
                                                                            >
                                                                                {isCopied ? <Check size={11} color="#15803D" /> : <Copy size={11} />}
                                                                                <span>{isCopied ? '¡DNI Copiado!' : `DNI: ${detectedDni}`}</span>
                                                                            </button>
                                                                        );
                                                                    })()}

                                                                    {/* Botón Copiar Texto Completo del Mensaje */}
                                                                    {msg.text && (
                                                                        <button
                                                                            type="button"
                                                                            onClick={(e) => {
                                                                                e.stopPropagation();
                                                                                navigator.clipboard.writeText(msg.text);
                                                                                setCopiedMsgId(msg.id);
                                                                                setTimeout(() => setCopiedMsgId(null), 2000);
                                                                            }}
                                                                            style={{
                                                                                display: 'flex',
                                                                                alignItems: 'center',
                                                                                gap: '3px',
                                                                                background: copiedMsgId === msg.id ? '#DCFCE7' : 'none',
                                                                                border: 'none',
                                                                                color: copiedMsgId === msg.id ? '#15803D' : '#475569',
                                                                                fontSize: '0.70rem',
                                                                                fontWeight: 700,
                                                                                cursor: 'pointer',
                                                                                padding: '2px 6px',
                                                                                borderRadius: '4px'
                                                                            }}
                                                                            title="Copiar texto del mensaje"
                                                                        >
                                                                            {copiedMsgId === msg.id ? <Check size={11} color="#15803D" /> : <Copy size={11} />}
                                                                            <span>{copiedMsgId === msg.id ? 'Copiado' : 'Copiar'}</span>
                                                                        </button>
                                                                    )}

                                                                    <div style={{ width: '1px', height: '14px', background: '#E2E8F0', margin: '0 2px' }} />

                                                                    {/* Botón Responder */}
                                                                    <button
                                                                        type="button"
                                                                        onClick={(e) => {
                                                                            e.stopPropagation();
                                                                            const rawTxt = String(msg.text || msg.caption || '').trim();
                                                                            const cleanReplyText = (!rawTxt || /^\[(image|foto)\]$/i.test(rawTxt))
                                                                                ? (msg.type === 'image' || /^\[(image|foto)\]$/i.test(rawTxt) ? '📷 Foto médica' : (msg.type === 'audio' ? '🎤 Nota de voz' : msg.type === 'sticker' ? '🏷️ Sticker' : '📎 Adjunto'))
                                                                                : /^\[(audio|voice)\]$/i.test(rawTxt)
                                                                                    ? '🎤 Nota de voz'
                                                                                    : /^\[sticker\]$/i.test(rawTxt)
                                                                                        ? '🏷️ Sticker'
                                                                                        : /^\[document\]$/i.test(rawTxt)
                                                                                            ? '📎 Documento adjunto'
                                                                                            : rawTxt;
                                                                            setReplyingToMessage({
                                                                                id: msg.id,
                                                                                senderName: msg.senderName,
                                                                                text: cleanReplyText,
                                                                                type: msg.type,
                                                                                isPatient
                                                                            });
                                                                            inputRef.current?.focus();
                                                                        }}
                                                                        style={{
                                                                            display: 'flex',
                                                                            alignItems: 'center',
                                                                            gap: '3px',
                                                                            background: 'none',
                                                                            border: 'none',
                                                                            color: '#0284C7',
                                                                            fontSize: '0.70rem',
                                                                            fontWeight: 700,
                                                                            cursor: 'pointer',
                                                                            padding: '2px 6px',
                                                                            borderRadius: '4px'
                                                                        }}
                                                                        title="Responder citando este mensaje"
                                                                    >
                                                                        <Reply size={12} />
                                                                        <span>Responder</span>
                                                                    </button>
                                                                </div>
                                                            )}
                                                        </div>
                                                    </div>
                                                </React.Fragment>
                                            );
                                        })}
                                    </>
                                );
                            })()}
                            <div ref={messagesEndRef} />
                        </div>

                        {/* COMPOSITOR DE MENSAJE: CON CONTROL DE ASIGNACIÓN ESTRICTO (DOS AGENTES NO PUEDEN ESCRIBIR A LA VEZ) */}
                        <div style={{ flexShrink: 0, padding: '14px 20px', background: '#FFFFFF', borderTop: '1px solid #E2E8F0' }}>
                            {/* CASO 1: CHAT CERRADO / ARCHIVADO */}
                            {isClosedOrArchived(selectedChat) ? (
                                <div style={{
                                    padding: '12px 16px', borderRadius: '10px',
                                    background: '#ECFDF5', border: '1px solid #A7F3D0', color: '#047857',
                                    display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '0.78rem'
                                }}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 600 }}>
                                        <CheckCircle2 size={16} color="#047857" />
                                        Conversación finalizada {selectedChat.resolutionReason ? `• Motivo: ${selectedChat.resolutionReason}` : ''}. Reabre para continuar la atención.
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => handleAssignChatAndSwitchTab(selectedChat.id, activeAgent.id)}
                                        style={{
                                            padding: '6px 14px', borderRadius: '6px', border: 'none',
                                            background: '#059669', color: '#FFFFFF', fontSize: '0.74rem', fontWeight: 700,
                                            cursor: 'pointer'
                                        }}
                                    >
                                        Reabrir y Asignarme
                                    </button>
                                </div>
                            ) : isLocked ? (
                                /* CASO 2: ASIGNADA A OTRA AGENTE -> BLOQUEO ESTRICTO (MODO SOLO LECTURA) */
                                <div style={{
                                    padding: '14px 18px', borderRadius: '10px',
                                    background: '#FEF2F2', border: '1.5px solid #F87171', color: '#991B1B',
                                    display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px'
                                }}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                        <Lock size={20} color="#DC2626" />
                                        <div>
                                            <div style={{ fontSize: '0.84rem', fontWeight: 800 }}>
                                                Conversación asignada exclusivamente a {assignedAgentObj?.name || selectedChat.assignedTo}
                                            </div>
                                            <div style={{ fontSize: '0.74rem', fontWeight: 400, color: '#B91C1C', marginTop: '2px' }}>
                                                Modo solo lectura. Para evitar colisiones y que dos agentes escriban a la vez al paciente, el teclado está bloqueado.
                                            </div>
                                        </div>
                                    </div>
                                    {isSupervisor && (
                                        <button
                                            type="button"
                                            onClick={() => handleAssignChatAndSwitchTab(selectedChat.id, activeAgent.id, { forceReassign: true })}
                                            style={{

                                                padding: '6px 14px', borderRadius: '6px', border: '1px solid #DC2626',
                                                background: '#FFFFFF', color: '#DC2626', fontWeight: 700, fontSize: '0.74rem',
                                                cursor: 'pointer', whiteSpace: 'nowrap'
                                            }}
                                        >
                                            Supervisión: Reasignar a mí
                                        </button>
                                    )}
                                </div>
                            ) : isBot ? (
                                /* CASO BOT: GESTIONADO POR ASISTENTE VIRTUAL */
                                <div style={{
                                    padding: '12px 18px', borderRadius: '10px',
                                    background: '#F5F3FF', border: '1.5px solid #DDD6FE', color: '#5B21B6',
                                    display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px'
                                }}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                        <Bot size={22} color="#7C3AED" />
                                        <div>
                                            <div style={{ fontSize: '0.84rem', fontWeight: 800 }}>
                                                Conversación en Auto-gestión (Bot Activo)
                                            </div>
                                            <div style={{ fontSize: '0.74rem', color: '#6D28D9', marginTop: '2px' }}>
                                                El paciente está interactuando con el asistente o su consulta fue resuelta. Para responder como asesor humano, puedes asignártela.
                                            </div>
                                        </div>
                                    </div>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                        <button
                                            type="button"
                                            onClick={() => setCloseModalOpen(true)}
                                            title="Finalizar esta charla y archivar conversación"
                                            style={{
                                                padding: '8px 14px', borderRadius: '8px',
                                                border: '1.5px solid #059669',
                                                background: '#FFFFFF',
                                                color: '#059669', fontSize: '0.76rem', fontWeight: 700,
                                                cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px',
                                                whiteSpace: 'nowrap',
                                                boxShadow: '0 1px 3px rgba(5, 150, 105, 0.15)'
                                            }}
                                        >
                                            <CheckCircle2 size={14} /> Finalizar charla
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => handleAssignChatAndSwitchTab(selectedChat.id, activeAgent.id)}
                                            style={{
                                                padding: '8px 16px', borderRadius: '8px', border: 'none',
                                                background: 'linear-gradient(135deg, #7C3AED 0%, #6D28D9 100%)',
                                                color: '#FFFFFF', fontSize: '0.76rem', fontWeight: 700,
                                                cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px',
                                                boxShadow: '0 2px 6px rgba(124, 58, 237, 0.3)', whiteSpace: 'nowrap'
                                            }}
                                        >
                                            <UserCheck size={14} /> Asignarme y pausar Bot
                                        </button>
                                    </div>
                                </div>
                            ) : isUnassigned ? (
                                /* CASO 3: SIN ASIGNAR -> BLOQUEO DE TECLADO HASTA ASIGNARSE */
                                <div style={{
                                    padding: '14px 18px', borderRadius: '10px',
                                    background: '#FFFBEB', border: '1.5px solid #FCD34D', color: '#92400E',
                                    display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px'
                                }}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                        <AlertCircle size={20} color="#D97706" />
                                        <div>
                                            <div style={{ fontSize: '0.84rem', fontWeight: 800 }}>
                                                Conversación en cola general (Sin Asignar)
                                            </div>
                                            <div style={{ fontSize: '0.74rem', color: '#B45309', marginTop: '2px' }}>
                                                Para evitar que dos agentes respondan a la vez, debes asignártela antes de poder redactar mensajes.
                                            </div>
                                        </div>
                                    </div>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                        <button
                                            type="button"
                                            onClick={() => setCloseModalOpen(true)}
                                            title="Finalizar esta charla y archivar conversación"
                                            style={{
                                                padding: '8px 14px', borderRadius: '8px',
                                                border: '1.5px solid #059669',
                                                background: '#FFFFFF',
                                                color: '#059669', fontSize: '0.76rem', fontWeight: 700,
                                                cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px',
                                                whiteSpace: 'nowrap',
                                                boxShadow: '0 1px 3px rgba(5, 150, 105, 0.15)'
                                            }}
                                        >
                                            <CheckCircle2 size={14} /> Finalizar charla
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => handleAssignChatAndSwitchTab(selectedChat.id, activeAgent.id)}
                                            style={{
                                                padding: '8px 16px', borderRadius: '8px', border: 'none',
                                                background: 'linear-gradient(135deg, #0284C7 0%, #0369A1 100%)',
                                                color: '#FFFFFF', fontSize: '0.76rem', fontWeight: 700,
                                                cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px',
                                                boxShadow: '0 2px 6px rgba(2, 132, 199, 0.3)', whiteSpace: 'nowrap'
                                            }}
                                        >
                                            <UserCheck size={14} /> Asignarme para responder
                                        </button>
                                    </div>
                                </div>
                            ) : null}

                            {/* Formulario de redacción de mensaje: Habilitado ÚNICAMENTE si está asignado a mí */}
                            {canWriteMessage && (
                                <form onSubmit={handleSend} style={{ marginTop: '0px' }}>
                                    {/* BANNER DE RESPUESTA A MENSAJE CITADO (ESTILO WHATSAPP WEB) */}
                                    {replyingToMessage && (
                                        <div style={{
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'space-between',
                                            padding: '8px 12px',
                                            marginBottom: '10px',
                                            background: '#F0F9FF',
                                            borderLeft: `4px solid ${replyingToMessage.isPatient ? '#0284C7' : '#059669'}`,
                                            borderTop: '1px solid #BAE6FD',
                                            borderRight: '1px solid #BAE6FD',
                                            borderBottom: '1px solid #BAE6FD',
                                            borderRadius: '8px',
                                            boxShadow: '0 2px 4px rgba(2, 132, 199, 0.08)'
                                        }}>
                                            <div style={{ minWidth: 0, flex: 1 }}>
                                                <div style={{
                                                    fontSize: '0.74rem',
                                                    fontWeight: 800,
                                                    color: replyingToMessage.isPatient ? '#0284C7' : '#059669',
                                                    display: 'flex',
                                                    alignItems: 'center',
                                                    gap: '6px'
                                                }}>
                                                    <Reply size={13} />
                                                    <span>Respondiendo a <strong>{replyingToMessage.senderName}</strong></span>
                                                </div>
                                                <div style={{
                                                    fontSize: '0.76rem',
                                                    color: '#475569',
                                                    whiteSpace: 'nowrap',
                                                    overflow: 'hidden',
                                                    textOverflow: 'ellipsis',
                                                    marginTop: '3px'
                                                }}>
                                                    {replyingToMessage.text}
                                                </div>
                                            </div>
                                            <button
                                                type="button"
                                                onClick={() => setReplyingToMessage(null)}
                                                style={{
                                                    background: '#FFFFFF',
                                                    border: '1px solid #CBD5E1',
                                                    color: '#64748B',
                                                    cursor: 'pointer',
                                                    padding: '4px',
                                                    display: 'flex',
                                                    alignItems: 'center',
                                                    justifyContent: 'center',
                                                    borderRadius: '6px',
                                                    marginLeft: '10px'
                                                }}
                                                title="Cancelar respuesta"
                                            >
                                                <X size={14} />
                                            </button>
                                        </div>
                                    )}
                                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                            {/* Selector Segmentado: WhatsApp Público vs Nota Privada */}
                                            <div style={{
                                                display: 'inline-flex',
                                                background: '#F1F5F9',
                                                padding: '2px',
                                                borderRadius: '8px',
                                                border: '1px solid #CBD5E1'
                                            }}>
                                                <button
                                                    type="button"
                                                    onClick={() => setIsPrivateNote(false)}
                                                    style={{
                                                        padding: '4px 10px',
                                                        borderRadius: '6px',
                                                        fontSize: '0.72rem',
                                                        fontWeight: 700,
                                                        border: 'none',
                                                        background: !isPrivateNote ? '#0284C7' : 'transparent',
                                                        color: !isPrivateNote ? '#FFFFFF' : '#64748B',
                                                        cursor: 'pointer',
                                                        display: 'flex',
                                                        alignItems: 'center',
                                                        gap: '4px',
                                                        boxShadow: !isPrivateNote ? '0 1px 3px rgba(2,132,199,0.3)' : 'none',
                                                        transition: 'all 0.15s'
                                                    }}
                                                >
                                                    <Send size={12} />
                                                    WhatsApp
                                                </button>

                                                <button
                                                    type="button"
                                                    onClick={() => setIsPrivateNote(true)}
                                                    title="Registrar una nota interna confidencial para el equipo del Sanatorio (no se envía al paciente)"
                                                    style={{
                                                        padding: '4px 10px',
                                                        borderRadius: '6px',
                                                        fontSize: '0.72rem',
                                                        fontWeight: 700,
                                                        border: 'none',
                                                        background: isPrivateNote ? '#EA580C' : 'transparent',
                                                        color: isPrivateNote ? '#FFFFFF' : '#64748B',
                                                        cursor: 'pointer',
                                                        display: 'flex',
                                                        alignItems: 'center',
                                                        gap: '4px',
                                                        boxShadow: isPrivateNote ? '0 1px 3px rgba(234,88,12,0.3)' : 'none',
                                                        transition: 'all 0.15s'
                                                    }}
                                                >
                                                    <Lock size={12} />
                                                    Nota Privada
                                                </button>
                                            </div>

                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setQuickReplyFilter('');
                                                    setQuickRepliesModalOpen(true);
                                                }}
                                                title="Abrir catálogo completo de respuestas rápidas (o tipea / en el chat)"
                                                style={{
                                                    padding: '4px 10px', borderRadius: '6px', fontSize: '0.72rem', fontWeight: 700,
                                                    border: '1px solid #BAE6FD', background: '#F0F9FF', color: '#0284C7',
                                                    cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px',
                                                    boxShadow: '0 1px 2px rgba(2, 132, 199, 0.08)'
                                                }}
                                            >
                                                <Zap size={12} /> Respuestas rápidas (/)
                                            </button>

                                            <button
                                                type="button"
                                                onClick={() => setTemplateModalOpen(true)}
                                                title="Abrir catálogo de plantillas oficiales de Meta WhatsApp"
                                                style={{
                                                    padding: '4px 10px', borderRadius: '6px', fontSize: '0.72rem', fontWeight: 700,
                                                    border: '1px solid #C7D2FE', background: '#EEF2FF', color: '#4F46E5',
                                                    cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px',
                                                    boxShadow: '0 1px 2px rgba(79, 70, 229, 0.08)'
                                                }}
                                            >
                                                <LayoutTemplate size={12} /> Plantillas Meta
                                            </button>

                                            <button
                                                type="button"
                                                onClick={() => {
                                                    const plantillaDatos = 'Indíqueme los siguientes datos del paciente:\nDNI (sin puntos ni espacios):\nNombre y Apellido:\nObra social:\nDepartamento donde vive:\nFecha de nacimiento:';
                                                    setMessageInput(prev => prev ? `${prev}\n\n${plantillaDatos}` : plantillaDatos);
                                                    setTimeout(() => inputRef.current?.focus(), 50);
                                                }}
                                                title="Insertar plantilla de solicitud de datos del paciente (/datos)"
                                                style={{
                                                    padding: '4px 10px', borderRadius: '6px', fontSize: '0.72rem', fontWeight: 700,
                                                    border: '1px solid #FED7AA', background: '#FFF7ED', color: '#C2410C',
                                                    cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px',
                                                    boxShadow: '0 1px 2px rgba(194, 65, 12, 0.08)'
                                                }}
                                            >
                                                <UserCheck size={12} /> Pedir Datos
                                            </button>
                                        </div>

                                        <span style={{ fontSize: '0.72rem', color: '#64748B', fontWeight: 600 }}>
                                            Respondiendo como: <strong style={{ color: activeAgent.color }}>{activeAgent.name} ({activeAgent.role})</strong>
                                        </span>
                                    </div>

                                    {/* BLOQUE MANDATORIO META: VENTANA DE 24HS EXPIRADA (SOLO SE PUEDE ESCRIBIR INICIANDO CON PLANTILLA) */}
                                    {!isPrivateNote && is24hWindowExpired ? (
                                        <div style={{
                                            background: '#FFFDF5',
                                            border: '1.5px solid #FCD34D',
                                            borderRadius: '12px',
                                            padding: '16px',
                                            boxShadow: '0 4px 12px rgba(245, 158, 11, 0.08)',
                                            display: 'flex',
                                            flexDirection: 'column',
                                            gap: '14px'
                                        }}>
                                            {/* Encabezado Clínico de la Alerta */}
                                            <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '12px' }}>
                                                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                                    <div style={{
                                                        width: '36px', height: '36px', borderRadius: '10px',
                                                        background: '#FEF3C7', border: '1px solid #FDE68A',
                                                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                                                        color: '#D97706', flexShrink: 0
                                                    }}>
                                                        <Clock size={20} />
                                                    </div>
                                                    <div>
                                                        <div style={{ fontSize: '0.86rem', fontWeight: 800, color: '#92400E', display: 'flex', alignItems: 'center', gap: '6px' }}>
                                                            <span>Ventana de 24 horas Expirada</span>
                                                            <span style={{
                                                                fontSize: '0.65rem', fontWeight: 800, padding: '1px 6px', borderRadius: '4px',
                                                                background: '#D97706', color: '#FFFFFF', textTransform: 'uppercase'
                                                            }}>
                                                                Política Oficial Meta
                                                            </span>
                                                        </div>
                                                        <div style={{ fontSize: '0.74rem', color: '#B45309', marginTop: '2px', lineHeight: 1.4 }}>
                                                            Han pasado más de 24 horas desde el último mensaje del paciente. La conversación <strong>únicamente puede iniciarse o reanudarse enviando una plantilla oficial aprobada</strong>.
                                                        </div>
                                                    </div>
                                                </div>

                                                <button
                                                    type="button"
                                                    onClick={() => setIsPrivateNote(true)}
                                                    style={{
                                                        padding: '5px 10px', borderRadius: '6px', fontSize: '0.72rem', fontWeight: 700,
                                                        border: '1px solid #FED7AA', background: '#FFF7ED', color: '#EA580C',
                                                        cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px', whiteSpace: 'nowrap'
                                                    }}
                                                    title="Redactar nota confidencial para el equipo del Sanatorio"
                                                >
                                                    <Lock size={12} /> Redactar Nota Interna
                                                </button>
                                            </div>

                                            {/* Selector de Plantilla y Detalles */}
                                            <div style={{
                                                background: '#FFFFFF',
                                                border: '1px solid #E2E8F0',
                                                borderRadius: '10px',
                                                padding: '12px 14px',
                                                display: 'flex',
                                                flexDirection: 'column',
                                                gap: '12px'
                                            }}>
                                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
                                                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                                        <span style={{ fontSize: '0.74rem', fontWeight: 800, color: '#334155' }}>
                                                            Plantilla Oficial Aprobada:
                                                        </span>
                                                        {metaTemplates.length > 1 ? (
                                                            <select
                                                                value={selectedTemplate?.name || ''}
                                                                onChange={(e) => {
                                                                    const found = metaTemplates.find(t => t.name === e.target.value);
                                                                    if (found) setSelectedTemplate(found);
                                                                }}
                                                                style={{
                                                                    padding: '4px 8px', borderRadius: '6px', border: '1px solid #CBD5E1',
                                                                    fontSize: '0.76rem', fontWeight: 700, color: '#0F172A', outline: 'none',
                                                                    background: '#F8FAFC'
                                                                }}
                                                            >
                                                                {metaTemplates.map(t => (
                                                                    <option key={t.id || t.name} value={t.name}>
                                                                        {t.name} ({t.category || 'UTILIDAD'})
                                                                    </option>
                                                                ))}
                                                            </select>
                                                        ) : (
                                                            <span style={{
                                                                fontSize: '0.76rem', fontWeight: 800, color: '#0284C7',
                                                                background: '#F0F9FF', padding: '2px 8px', borderRadius: '6px', border: '1px solid #BAE6FD'
                                                            }}>
                                                                {selectedTemplate?.name || 'ojonoscobran'}
                                                            </span>
                                                        )}
                                                    </div>

                                                    <span style={{
                                                        fontSize: '0.68rem', fontWeight: 800, color: '#16A34A',
                                                        background: '#DCFCE7', padding: '2px 8px', borderRadius: '9999px',
                                                        display: 'flex', alignItems: 'center', gap: '4px'
                                                    }}>
                                                        <CheckCircle2 size={12} /> Aprobada por Meta ({selectedTemplate?.language || 'es_AR'})
                                                    </span>
                                                </div>

                                                {/* Inputs dinámicos de Variables {{1}}..{{N}} según plantilla */}
                                                {selectedTemplateMeta.paramCount > 0 ? (
                                                    <div style={{
                                                        display: 'grid',
                                                        gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
                                                        gap: '10px',
                                                        maxHeight: '190px',
                                                        overflowY: 'auto',
                                                        paddingRight: '2px'
                                                    }}>
                                                        {Array.from({ length: selectedTemplateMeta.paramCount }, (_, idx) => {
                                                            const label = idx === 0
                                                                ? 'Variable {{1}} — Paciente:'
                                                                : (idx === 1 && selectedTemplateMeta.isAgentVar2)
                                                                    ? 'Variable {{2}} — Nombre de la Agente:'
                                                                    : `Variable {{${idx + 1}}}${selectedTemplateMeta.examples[idx] ? ` (Ej: ${selectedTemplateMeta.examples[idx]})` : ':'}`;
                                                            const placeholder = selectedTemplateMeta.examples[idx] || (idx === 0 ? 'Nombre del paciente' : `Valor para {{${idx + 1}}}`);
                                                            return (
                                                                <div key={idx} style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                                                                    <label style={{ fontSize: '0.72rem', fontWeight: 800, color: '#475569', display: 'flex', alignItems: 'center', gap: '4px' }}>
                                                                        {idx === 0 ? <User size={12} color="#0284C7" /> : <ShieldCheck size={12} color={activeAgent.color || '#0284C7'} />}
                                                                        {label}
                                                                    </label>
                                                                    <input
                                                                        type="text"
                                                                        value={templateVars[idx] || ''}
                                                                        onChange={(e) => {
                                                                            const val = e.target.value;
                                                                            setTemplateVars(prev => {
                                                                                const copy = [...prev];
                                                                                copy[idx] = val;
                                                                                return copy;
                                                                            });
                                                                        }}
                                                                        placeholder={placeholder}
                                                                        style={{
                                                                            padding: '7px 10px',
                                                                            borderRadius: '8px',
                                                                            border: '1.5px solid #CBD5E1',
                                                                            fontSize: '0.82rem',
                                                                            fontWeight: 700,
                                                                            color: '#0F172A',
                                                                            background: '#F8FAFC',
                                                                            outline: 'none'
                                                                        }}
                                                                    />
                                                                </div>
                                                            );
                                                        })}
                                                    </div>
                                                ) : (
                                                    <div style={{ fontSize: '0.74rem', color: '#475569', background: '#F8FAFC', padding: '8px 10px', borderRadius: '8px', border: '1px solid #E2E8F0' }}>
                                                        Esta plantilla no requiere variables dinámicas.
                                                    </div>
                                                )}

                                                {/* Vista Previa en Vivo Formato WhatsApp */}
                                                <div style={{
                                                    background: '#EFEAE2',
                                                    borderRadius: '8px',
                                                    padding: '10px 14px',
                                                    border: '1px solid #D1D5DB'
                                                }}>
                                                    <div style={{ fontSize: '0.65rem', fontWeight: 800, color: '#6B7280', textTransform: 'uppercase', marginBottom: '6px' }}>
                                                        Vista previa del mensaje que recibirá el paciente ({selectedTemplateMeta.paramCount} variable{selectedTemplateMeta.paramCount === 1 ? '' : 's'}):
                                                    </div>
                                                    <div style={{
                                                        background: '#FFFFFF',
                                                        borderRadius: '8px 8px 8px 2px',
                                                        padding: '8px 12px',
                                                        maxWidth: '480px',
                                                        boxShadow: '0 1px 2px rgba(0,0,0,0.1)',
                                                        fontSize: '0.82rem',
                                                        color: '#111827',
                                                        lineHeight: 1.45,
                                                        whiteSpace: 'pre-wrap'
                                                    }}>
                                                        {templatePreviewText}
                                                        <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: '3px', marginTop: '4px', fontSize: '0.65rem', color: '#9CA3AF' }}>
                                                            <span>{new Date().toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })}</span>
                                                            <CheckCircle2 size={11} color="#3B82F6" />
                                                        </div>
                                                    </div>
                                                </div>

                                                {/* Botón de Envío */}
                                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', marginTop: '2px', flexWrap: 'wrap' }}>
                                                    <span style={{ fontSize: '0.72rem', color: '#64748B' }}>
                                                        💡 Al enviar la plantilla, la ventana de 24hs se reactivará en cuanto el paciente responda.
                                                    </span>

                                                    <button
                                                        type="button"
                                                        onClick={() => handleExecuteSendTemplate(selectedTemplate, templateVars)}
                                                        disabled={sendingTemplate || !areAllTemplateVarsFilled || isLocked}
                                                        style={{
                                                            padding: '9px 20px',
                                                            borderRadius: '8px',
                                                            border: 'none',
                                                            background: (!areAllTemplateVarsFilled || isLocked || sendingTemplate)
                                                                ? '#94A3B8'
                                                                : 'linear-gradient(135deg, #0284C7 0%, #0369A1 100%)',
                                                            color: '#FFFFFF',
                                                            fontSize: '0.80rem',
                                                            fontWeight: 800,
                                                            cursor: (!areAllTemplateVarsFilled || isLocked || sendingTemplate) ? 'not-allowed' : 'pointer',
                                                            display: 'flex',
                                                            alignItems: 'center',
                                                            gap: '8px',
                                                            boxShadow: '0 2px 6px rgba(2, 132, 199, 0.3)',
                                                            whiteSpace: 'nowrap',
                                                            transition: 'all 0.15s ease'
                                                        }}
                                                    >
                                                        {sendingTemplate ? (
                                                            <>
                                                                <Loader2 size={15} className="animate-spin" />
                                                                Enviando plantilla oficial...
                                                            </>
                                                        ) : (
                                                            <>
                                                                <Send size={15} />
                                                                Iniciar charla con Plantilla Oficial
                                                            </>
                                                        )}
                                                    </button>
                                                </div>
                                            </div>
                                        </div>
                                    ) : (
                                        <div style={{ position: 'relative' }}>
                                            {/* POPOVER FLOTANTE CONTEXTUAL DE ATAJOS RÁPIDOS CON TECLADO */}
                                            {quickRepliesOpen && (
                                                <div style={{
                                                    position: 'absolute', bottom: '100%', left: 0, right: 0, marginBottom: '8px',
                                                    background: '#FFFFFF', border: '1px solid #CBD5E1', borderRadius: '12px',
                                                    boxShadow: '0 -6px 20px rgba(0,0,0,0.12)', zIndex: 100, overflow: 'hidden'
                                                }}>
                                                    <div style={{
                                                        display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                                                        padding: '8px 12px', background: '#F8FAFC', borderBottom: '1px solid #E2E8F0',
                                                        fontSize: '0.7rem', fontWeight: 700, color: '#475569'
                                                    }}>
                                                        <span>⚡ ATAJOS RÁPIDOS (Enter: Enviar • Tab: Editar • Esc: Cerrar)</span>
                                                        <span style={{ background: '#E2E8F0', padding: '1px 6px', borderRadius: '4px', fontSize: '0.65rem' }}>
                                                            {filterQuickReplies(quickReplyFilter, currentAgentId).length} resultados
                                                        </span>
                                                    </div>
                                                    <div style={{ maxHeight: '240px', overflowY: 'auto' }}>
                                                        {filterQuickReplies(quickReplyFilter, currentAgentId).length === 0 ? (
                                                            <div style={{ padding: '14px', fontSize: '0.76rem', color: '#94A3B8', textAlign: 'center' }}>
                                                                No hay atajos que coincidan con "<strong>/{quickReplyFilter}</strong>".
                                                            </div>
                                                        ) : (
                                                            filterQuickReplies(quickReplyFilter, currentAgentId).map((qr, idx) => {
                                                                const isSel = idx === selectedQuickReplyIndex;
                                                                return (
                                                                    <div
                                                                        key={qr.id}
                                                                        onClick={() => sendDirectMessage(resolveQuickReplyText(qr.content), isPrivateNote)}
                                                                        style={{
                                                                            padding: '8px 12px', cursor: 'pointer',
                                                                            background: isSel ? '#F0F9FF' : '#FFFFFF',
                                                                            borderLeft: isSel ? '3px solid #0284C7' : '3px solid transparent',
                                                                            borderBottom: '1px solid #F1F5F9',
                                                                            display: 'flex', flexDirection: 'column', gap: '2px',
                                                                            transition: 'background 0.1s ease'
                                                                        }}
                                                                    >
                                                                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                                                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                                                                <span style={{ fontSize: '0.76rem', fontWeight: 800, color: '#0284C7' }}>
                                                                                    /{qr.shortcut} <span style={{ color: '#0F172A', fontWeight: 700 }}>• {qr.title}</span>
                                                                                </span>
                                                                                {qr.isPersonal && (
                                                                                    <span style={{
                                                                                        fontSize: '0.62rem', fontWeight: 700, padding: '1px 5px',
                                                                                        borderRadius: '4px', background: '#EDE9FE', color: '#6D28D9'
                                                                                    }}>
                                                                                        👤 Mío
                                                                                    </span>
                                                                                )}
                                                                            </div>
                                                                            <div style={{ display: 'flex', gap: '4px' }}>
                                                                                <button
                                                                                    type="button"
                                                                                    onClick={(e) => {
                                                                                        e.stopPropagation();
                                                                                        setMessageInput(resolveQuickReplyText(qr.content));
                                                                                        setQuickRepliesOpen(false);
                                                                                        inputRef.current?.focus();
                                                                                    }}
                                                                                    style={{
                                                                                        padding: '2px 8px', fontSize: '0.65rem', fontWeight: 600,
                                                                                        border: '1px solid #CBD5E1', borderRadius: '4px',
                                                                                        background: '#FFFFFF', color: '#475569', cursor: 'pointer'
                                                                                    }}
                                                                                >
                                                                                    Editar
                                                                                </button>
                                                                                <button
                                                                                    type="button"
                                                                                    onClick={(e) => {
                                                                                        e.stopPropagation();
                                                                                        sendDirectMessage(resolveQuickReplyText(qr.content), isPrivateNote);
                                                                                    }}
                                                                                    style={{
                                                                                        padding: '2px 8px', fontSize: '0.65rem', fontWeight: 700,
                                                                                        border: 'none', borderRadius: '4px',
                                                                                        background: '#0284C7', color: '#FFFFFF', cursor: 'pointer'
                                                                                    }}
                                                                                >
                                                                                    Enviar ↵
                                                                                </button>
                                                                            </div>
                                                                        </div>
                                                                        <div style={{
                                                                            fontSize: '0.72rem', color: '#64748B', lineHeight: 1.3,
                                                                            whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis'
                                                                        }}>
                                                                            {qr.content}
                                                                        </div>
                                                                    </div>
                                                                );
                                                            })
                                                        )}
                                                    </div>
                                                </div>
                                            )}

                                            {/* Alert de Error en subida de archivo / audio */}
                                            {uploadError && (
                                                <div style={{
                                                    display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                                                    padding: '6px 12px', marginBottom: '6px', background: '#FEF2F2',
                                                    border: '1px solid #FECACA', borderRadius: '8px', color: '#B91C1C',
                                                    fontSize: '0.72rem', fontWeight: 600
                                                }}>
                                                    <span>⚠️ {uploadError}</span>
                                                    <button
                                                        type="button"
                                                        onClick={() => setUploadError(null)}
                                                        style={{ background: 'none', border: 'none', color: '#B91C1C', cursor: 'pointer' }}
                                                    >
                                                        <X size={13} />
                                                    </button>
                                                </div>
                                            )}

                                            {/* Chip / Card de Archivo Adjunto Seleccionado */}
                                            {selectedFile && (
                                                <div style={{
                                                    display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                                                    padding: '8px 12px', marginBottom: '8px', background: '#F0F9FF',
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
                                                                        caption: messageInput || ''
                                                                    });
                                                                }}
                                                                title="Clic para ver previsualización estilo WhatsApp Web y editar comentario"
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
                                                                        caption: messageInput || ''
                                                                    });
                                                                }
                                                            }}
                                                        >
                                                            <div style={{ fontSize: '0.80rem', fontWeight: 800, color: '#0369A1', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                                                {selectedFile.name}
                                                            </div>
                                                            <div style={{ fontSize: '0.68rem', color: '#64748B' }}>
                                                                {selectedFile.size} • {selectedFile.type === 'image' ? 'Clic para previsualizar como en WhatsApp Web' : 'Adjunto listo'}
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

                                            {/* Contenedor Principal de Entrada (Texto / Grabador de Audio) */}
                                            <div
                                                onDragOver={handleDragOver}
                                                onDragLeave={handleDragLeave}
                                                onDrop={handleDrop}
                                                style={{
                                                    display: 'flex', alignItems: 'flex-end', gap: '8px',
                                                    background: isDraggingOver ? '#E0F2FE' : (isPrivateNote ? '#FFF7ED' : '#F8FAFC'),
                                                    border: isDraggingOver ? '2px dashed #0284C7' : (isPrivateNote ? '1.5px solid #F97316' : '1px solid #CBD5E1'),
                                                    borderRadius: '12px', padding: '6px 10px',
                                                    transition: 'all 0.15s ease'
                                                }}
                                            >
                                                {isRecordingAudio ? (
                                                    /* Modo Grabador de Audio Activo */
                                                    <div style={{
                                                        flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                                                        padding: '4px 8px', background: '#FEF2F2', border: '1px solid #FECACA', borderRadius: '8px'
                                                    }}>
                                                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                                            <span style={{
                                                                width: '10px', height: '10px', borderRadius: '50%', background: '#EF4444',
                                                                display: 'inline-block'
                                                            }}></span>
                                                            <span style={{ fontSize: '0.80rem', fontWeight: 800, color: '#B91C1C' }}>
                                                                Grabando nota de voz WhatsApp: {Math.floor(recordingTime / 60)}:{String(recordingTime % 60).padStart(2, '0')}
                                                            </span>
                                                        </div>
                                                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                                            <button
                                                                type="button"
                                                                onClick={cancelAudioRecording}
                                                                style={{
                                                                    background: '#FFFFFF', border: '1px solid #FECACA', color: '#DC2626',
                                                                    padding: '4px 8px', borderRadius: '6px', fontSize: '0.72rem', fontWeight: 700,
                                                                    cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px'
                                                                }}
                                                            >
                                                                <Trash2 size={13} /> Cancelar
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={stopAudioRecording}
                                                                style={{
                                                                    background: '#16A34A', border: 'none', color: '#FFFFFF',
                                                                    padding: '5px 12px', borderRadius: '6px', fontSize: '0.74rem', fontWeight: 800,
                                                                    cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '5px',
                                                                    boxShadow: '0 2px 4px rgba(22, 163, 74, 0.25)'
                                                                }}
                                                            >
                                                                <Send size={13} /> Enviar Audio
                                                            </button>
                                                        </div>
                                                    </div>
                                                ) : (
                                                    /* Modo Redacción Normal con Adjuntos */
                                                    <>
                                                        {/* Input File Oculto Universal */}
                                                        <input
                                                            type="file"
                                                            ref={attachmentInputRef}
                                                            onChange={handleFileSelected}
                                                            accept="image/*,audio/*,.pdf,.doc,.docx,.xls,.xlsx,.txt,.csv"
                                                            style={{ display: 'none' }}
                                                        />

                                                        {/* Botón Clip para adjuntar cualquier archivo o pegar capturas */}
                                                        <button
                                                            type="button"
                                                            onClick={() => !uploadingMedia && attachmentInputRef.current?.click()}
                                                            disabled={isLocked || uploadingMedia}
                                                            title="Adjuntar archivo o pegar capturas de pantalla con Ctrl+V (Fotos, Excel, Word, PDF)"
                                                            style={{
                                                                background: selectedFile ? '#E0F2FE' : '#FFFFFF',
                                                                border: selectedFile ? '1.5px solid #0284C7' : '1px solid #CBD5E1',
                                                                borderRadius: '8px', padding: '6px 8px',
                                                                color: selectedFile ? '#0284C7' : '#64748B',
                                                                cursor: (isLocked || uploadingMedia) ? 'not-allowed' : 'pointer',
                                                                display: 'flex', alignItems: 'center', justifyContent: 'center',
                                                                boxShadow: selectedFile ? '0 1px 3px rgba(2, 132, 199, 0.2)' : 'none',
                                                                transition: 'all 0.15s ease'
                                                            }}
                                                        >
                                                            <Paperclip size={17} />
                                                        </button>

                                                        {/* Input de Texto / Textarea auto-expandible hacia arriba */}
                                                        <textarea
                                                            ref={inputRef}
                                                            rows={1}
                                                            disabled={isLocked || uploadingMedia}
                                                            placeholder={isPrivateNote
                                                                ? `Escribe una nota interna que solo verá el equipo (Ctrl+Enter para guardar)...`
                                                                : selectedFile
                                                                    ? (selectedFile.type === 'image' ? `Mensaje opcional para la imagen (Ctrl+Enter para enviar)...` : `Mensaje opcional para acompañar ${selectedFile.name} (Ctrl+Enter para enviar)...`)
                                                                    : `Escribe respuesta a ${selectedChat.contactName} (Ctrl+Enter para enviar o pega captura con Ctrl+V)...`}
                                                            value={messageInput}
                                                            onChange={handleInputChange}
                                                            onKeyDown={handleInputKeyDown}
                                                            onPaste={handlePasteEvent}
                                                            style={{
                                                                flex: 1,
                                                                border: 'none',
                                                                background: 'transparent',
                                                                outline: 'none',
                                                                fontSize: '0.88rem',
                                                                color: '#1E293B',
                                                                resize: 'none',
                                                                minHeight: '24px',
                                                                maxHeight: '160px',
                                                                overflowY: 'auto',
                                                                lineHeight: '1.4',
                                                                padding: '4px 0',
                                                                fontFamily: 'inherit',
                                                                boxSizing: 'border-box'
                                                            }}
                                                        />

                                                        {/* Botón Micrófono para Grabar Nota de Voz */}
                                                        {!messageInput.trim() && !selectedFile && !isPrivateNote && (
                                                            <button
                                                                type="button"
                                                                onClick={startAudioRecording}
                                                                disabled={isLocked || uploadingMedia}
                                                                title="Grabar y enviar nota de voz por WhatsApp"
                                                                style={{
                                                                    background: '#FFFFFF', border: '1px solid #CBD5E1',
                                                                    borderRadius: '8px', padding: '6px 8px',
                                                                    color: '#0284C7', cursor: (isLocked || uploadingMedia) ? 'not-allowed' : 'pointer',
                                                                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                                                                    boxShadow: '0 1px 2px rgba(0,0,0,0.05)'
                                                                }}
                                                            >
                                                                <Mic size={17} />
                                                            </button>
                                                        )}

                                                        {/* Botón Enviar (solo icono para ahorrar espacio) */}
                                                        <button
                                                            type="submit"
                                                            disabled={isLocked || uploadingMedia || (!messageInput.trim() && !selectedFile)}
                                                            title={isPrivateNote ? "Guardar Nota Privada (Ctrl+Enter)" : "Enviar WhatsApp (Ctrl+Enter)"}
                                                            aria-label={isPrivateNote ? "Guardar Nota Privada (Ctrl+Enter)" : "Enviar WhatsApp (Ctrl+Enter)"}
                                                            style={{
                                                                display: 'flex', alignItems: 'center', justifyContent: 'center',
                                                                background: isPrivateNote ? '#EA580C' : '#0284C7',
                                                                color: '#FFFFFF', border: 'none',
                                                                width: '36px', height: '36px',
                                                                borderRadius: '8px',
                                                                cursor: (isLocked || uploadingMedia || (!messageInput.trim() && !selectedFile)) ? 'not-allowed' : 'pointer',
                                                                opacity: (isLocked || uploadingMedia || (!messageInput.trim() && !selectedFile)) ? 0.6 : 1,
                                                                boxShadow: !isLocked && (messageInput.trim() || selectedFile) ? '0 2px 6px rgba(2, 132, 199, 0.3)' : 'none',
                                                                flexShrink: 0,
                                                                transition: 'all 0.15s ease'
                                                            }}
                                                        >
                                                            {uploadingMedia ? (
                                                                <Loader2 size={16} className="animate-spin" />
                                                            ) : isPrivateNote ? (
                                                                <Lock size={16} />
                                                            ) : (
                                                                <Send size={16} />
                                                            )}
                                                        </button>
                                                    </>
                                                )}
                                            </div>
                                        </div>
                                    )}
                                </form>
                            )}
                        </div>
                    </>
                )}
            </div>

            {/* ═════════════════════════════════════════════════════════════════ */}
            {/* SEPARADOR RESIZABLE ENTRE CHAT Y PANEL DE INFORMACIÓN             */}
            {/* ═════════════════════════════════════════════════════════════════ */}
            <div
                onMouseDown={handleMouseDownRight}
                onDoubleClick={() => {
                    setRightPanelWidth(340);
                    localStorage.setItem('cc_right_panel_width', '340');
                }}
                style={{
                    width: '6px',
                    height: '100%',
                    cursor: 'col-resize',
                    background: isDraggingRight ? '#0284C7' : '#F8FAFC',
                    borderLeft: '1px solid #E2E8F0',
                    borderRight: '1px solid #E2E8F0',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    userSelect: 'none',
                    transition: 'background 0.15s ease',
                    zIndex: 10
                }}
                title="Arrastrar para ajustar el ancho de la información del paciente (260px - 550px) • Doble clic para restablecer"
            >
                <div style={{
                    width: '2px',
                    height: '32px',
                    borderRadius: '2px',
                    background: isDraggingRight ? '#FFFFFF' : '#CBD5E1'
                }} />
            </div>

            {/* ═════════════════════════════════════════════════════════════════ */}
            {/* COLUMNA 3: FICHA CRM, HISTORIAL 360° Y PARÁMETROS SALUS (AJUSTABLE) */}
            {/* ═════════════════════════════════════════════════════════════════ */}
            <div style={{
                width: `${rightPanelWidth}px`,
                minWidth: '260px',
                maxWidth: '550px',
                display: 'flex',
                flexDirection: 'column',
                height: '100%',
                minHeight: 0,
                background: ccTheme.rightSidebarBg || '#FFFFFF',
                color: ccTheme.rightSidebarText || '#0F172A',
                overflowY: 'auto'
            }}>
                <div style={{ display: 'flex', flexShrink: 0, borderBottom: `1px solid ${ccTheme.rightSidebarBorder || '#F1F5F9'}`, background: ccTheme.leftSidebarHeaderBg || (ccTheme.isDark ? '#0F172A' : '#FAFAFA') }}>
                    <button
                        onClick={() => setActiveDetailTab('info')}
                        style={{
                            flex: 1, padding: '12px 0', border: 'none', background: 'transparent',
                            fontWeight: 700, fontSize: '0.76rem',
                            color: activeDetailTab === 'info' ? (ccTheme.accentColor || '#0284C7') : themeCardSubtext,
                            borderBottom: activeDetailTab === 'info' ? `2px solid ${ccTheme.accentColor || '#0284C7'}` : '2px solid transparent',
                            cursor: 'pointer'
                        }}
                    >
                        Ficha CRM
                    </button>
                    <button
                        onClick={() => setActiveDetailTab('historial')}
                        style={{
                            flex: 1, padding: '12px 0', border: 'none', background: 'transparent',
                            fontWeight: 700, fontSize: '0.76rem',
                            color: activeDetailTab === 'historial' ? (ccTheme.accentColor || '#0284C7') : themeCardSubtext,
                            borderBottom: activeDetailTab === 'historial' ? `2px solid ${ccTheme.accentColor || '#0284C7'}` : '2px solid transparent',
                            cursor: 'pointer',
                            display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '4px'
                        }}
                    >
                        <History size={13} />
                        Historial
                    </button>
                    <button
                        onClick={() => setActiveDetailTab('prestadores')}
                        style={{
                            flex: 1, padding: '12px 0', border: 'none', background: 'transparent',
                            fontWeight: 700, fontSize: '0.76rem',
                            color: activeDetailTab === 'prestadores' ? (ccTheme.accentColor || '#0284C7') : themeCardSubtext,
                            borderBottom: activeDetailTab === 'prestadores' ? `2px solid ${ccTheme.accentColor || '#0284C7'}` : '2px solid transparent',
                            cursor: 'pointer',
                            display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '4px'
                        }}
                    >
                        <Stethoscope size={13} />
                        Prestadores
                    </button>
                </div>

                <div style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
                    {!selectedChat?.id ? (
                        <div style={{
                            padding: '40px 16px',
                            textAlign: 'center',
                            color: themeCardSubtext,
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: 'center',
                            gap: '10px'
                        }}>
                            <div style={{
                                width: '48px',
                                height: '48px',
                                borderRadius: '50%',
                                background: ccTheme.isDark ? '#1E293B' : '#F1F5F9',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                color: themeCardSubtext
                            }}>
                                <UserCheck size={24} style={{ opacity: 0.5 }} />
                            </div>
                            <span style={{ fontSize: '0.82rem', fontWeight: 700, color: themeCardText }}>Sin paciente seleccionado</span>
                            <span style={{ fontSize: '0.72rem', opacity: 0.8 }}>Selecciona una conversación para ver su ficha clínica y notas.</span>
                        </div>
                    ) : isSidebarLoading ? (
                        <SidebarLoadingSkeleton
                            ccTheme={ccTheme}
                            rightCardBg={rightCardBg}
                            rightCardBorder={rightCardBorder}
                            themeCardText={themeCardText}
                            themeCardSubtext={themeCardSubtext}
                        />
                    ) : (
                        <>
                            {/* TAB 1: FICHA CRM DEL PACIENTE */}
                            {activeDetailTab === 'info' && (
                                <>
                                    {/* WIDGET PRINCIPAL: RESUMEN INTELIGENTE IA (OPENAI) & PRESTADOR DETECTADO */}
                                    <div style={{
                                        background: rightCardBg,
                                        border: `1.5px solid ${rightCardBorder}`,
                                        borderRadius: '12px',
                                        padding: '14px',
                                        boxShadow: '0 2px 8px rgba(0,0,0,0.03)',
                                        display: 'flex',
                                        flexDirection: 'column',
                                        gap: '10px'
                                    }}>
                                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.78rem', fontWeight: 800, color: ccTheme.accentColor || '#4F46E5' }}>
                                                <Sparkles size={16} color={ccTheme.accentColor || '#6366F1'} />
                                                RESUMEN IA DE LA CONSULTA
                                            </div>
                                            <button
                                                type="button"
                                                onClick={handleRunAiSummary}
                                                disabled={isGeneratingSummary}
                                                title="Analizar historial completo de la conversación con IA"
                                                style={{
                                                    display: 'inline-flex', alignItems: 'center', gap: '4px',
                                                    padding: '4px 8px', borderRadius: '6px',
                                                    border: `1px solid ${rightCardBorder}`,
                                                    background: ccTheme.isDark ? '#312E81' : '#EEF2FF',
                                                    color: ccTheme.isDark ? '#C7D2FE' : '#4338CA',
                                                    fontSize: '0.7rem', fontWeight: 700,
                                                    cursor: isGeneratingSummary ? 'wait' : 'pointer'
                                                }}
                                            >
                                                <RefreshCw size={11} className={isGeneratingSummary ? 'animate-spin' : ''} />
                                                {isGeneratingSummary ? 'Analizando...' : (aiSummaryData ? 'Actualizar IA' : 'Generar')}
                                            </button>
                                        </div>

                                        {aiSummaryData ? (
                                            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                                                {/* 1. QUÉ NECESITA EL PACIENTE */}
                                                <div style={{
                                                    background: ccTheme.leftSidebarHeaderBg || (ccTheme.isDark ? '#1E293B' : '#FFFFFF'),
                                                    padding: '10px', borderRadius: '8px',
                                                    border: `1px solid ${rightCardBorder}`, borderLeft: `3px solid ${ccTheme.accentColor || '#6366F1'}`
                                                }}>
                                                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '4px' }}>
                                                        <span style={{ fontSize: '0.68rem', fontWeight: 800, color: themeCardSubtext, textTransform: 'uppercase' }}>
                                                            ¿Qué necesita el paciente?
                                                        </span>
                                                        {aiSummaryData.tipo_tramite && (
                                                            <span style={{
                                                                fontSize: '0.65rem', fontWeight: 700,
                                                                background: ccTheme.isDark ? '#312E81' : '#E0E7FF',
                                                                color: ccTheme.isDark ? '#C7D2FE' : '#3730A3',
                                                                padding: '1px 6px', borderRadius: '4px'
                                                            }}>
                                                                {aiSummaryData.tipo_tramite}
                                                            </span>
                                                        )}
                                                    </div>
                                                    <div style={{ fontSize: '0.8rem', color: themeCardText, lineHeight: 1.45, fontWeight: 600 }}>
                                                        {aiSummaryData.resumen_solicitud || 'El paciente no ha especificado aún su solicitud.'}
                                                    </div>
                                                </div>

                                                {/* 2. DATOS DETECTADOS POR LA IA */}
                                                {aiSummaryData.datos_paciente && (() => {
                                                    const isDateHourArtifact = (val) => {
                                                        if (!val) return false;
                                                        const clean = String(val).replace(/\D/g, '');
                                                        return /^(?:0[1-9]|[12]\d|3[01])(?:0[1-9]|1[0-2])(?:[01]\d|2[0-3])(?:00|15|30|45)$/.test(clean);
                                                    };

                                                    const verifiedDni = crmForm.dni || selectedChat?.dni || selectedChat?.customFields?.dni;
                                                    const rawAiDni = aiSummaryData.datos_paciente?.dni;
                                                    const displayDni = (verifiedDni && verifiedDni !== 'A verificar')
                                                        ? verifiedDni
                                                        : (!isDateHourArtifact(rawAiDni) ? rawAiDni : null) || '—';

                                                    const displayObraSocial = aiSummaryData.datos_paciente.obra_social || crmForm.obraSocial || selectedChat?.customFields?.obraSocial || selectedChat?.obra_social || '—';
                                                    const displayNacimiento = aiSummaryData.datos_paciente.fecha_nacimiento || crmForm.fechaNacimiento || selectedChat?.customFields?.fechaNacimiento || selectedChat?.fecha_nacimiento || '—';
                                                    const displayDepto = aiSummaryData.datos_paciente.departamento || selectedChat?.departamento || '—';

                                                    return (
                                                        <div style={{
                                                            background: ccTheme.leftSidebarHeaderBg || (ccTheme.isDark ? '#1E293B' : '#FFFFFF'),
                                                            padding: '10px', borderRadius: '8px',
                                                            border: `1px solid ${rightCardBorder}`
                                                        }}>
                                                            <div style={{ fontSize: '0.68rem', fontWeight: 800, color: themeCardSubtext, textTransform: 'uppercase', marginBottom: '6px' }}>
                                                                Datos Aportados por el Paciente
                                                            </div>
                                                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px', fontSize: '0.74rem' }}>
                                                                <div>
                                                                    <span style={{ color: themeCardSubtext, fontSize: '0.68rem', display: 'block' }}>DNI</span>
                                                                    <strong style={{ color: themeCardText }}>{displayDni}</strong>
                                                                </div>
                                                                <div>
                                                                    <span style={{ color: themeCardSubtext, fontSize: '0.68rem', display: 'block' }}>Obra Social</span>
                                                                    <strong style={{ color: themeCardText }}>
                                                                        {displayObraSocial}
                                                                        {aiSummaryData.datos_paciente.plan_obra_social && !displayObraSocial.includes(aiSummaryData.datos_paciente.plan_obra_social) ? ` (${aiSummaryData.datos_paciente.plan_obra_social})` : ''}
                                                                    </strong>
                                                                </div>
                                                                <div>
                                                                    <span style={{ color: themeCardSubtext, fontSize: '0.68rem', display: 'block' }}>Nacimiento</span>
                                                                    <strong style={{ color: themeCardText }}>{displayNacimiento}</strong>
                                                                </div>
                                                                <div>
                                                                    <span style={{ color: themeCardSubtext, fontSize: '0.68rem', display: 'block' }}>Dpto / Localidad</span>
                                                                    <strong style={{ color: themeCardText }}>{displayDepto}</strong>
                                                                </div>
                                                            </div>
                                                        </div>
                                                    );
                                                })()}

                                                {/* 3. DOCTOR DETECTADO & PARÁMETROS DE ATENCIÓN */}
                                                {(() => {
                                                    // Validar si el médico proviene exclusivamente del sello/orden médica (solicitante) y no del texto del paciente
                                                    const isDoctorFromOrderSolicitante = (docName) => {
                                                        if (!docName || !selectedChat?.messages) return false;
                                                        const cleanDoc = docName.replace(/\b(dr|dra|doctor|doctora)\b\.?/gi, '').trim().toLowerCase();
                                                        const docWords = cleanDoc.split(/\s+/).filter(w => w.length >= 3);
                                                        if (docWords.length === 0) return false;

                                                        const orderSolicitantes = [];
                                                        selectedChat.messages.forEach(m => {
                                                            const sol = m.orderAnalysis?.solicitante || m.raw_payload?.order_analysis?.solicitante || m.order_analysis?.solicitante;
                                                            if (sol && typeof sol === 'string') {
                                                                orderSolicitantes.push(sol.replace(/\b(dr|dra|doctor|doctora)\b\.?/gi, '').trim().toLowerCase());
                                                            }
                                                        });

                                                        if (orderSolicitantes.length === 0) return false;
                                                        const matchesSol = orderSolicitantes.some(sol => docWords.some(w => sol.includes(w)));
                                                        if (!matchesSol) return false;

                                                        const patientText = selectedChat.messages
                                                            .filter(m => (m.sender === 'patient' || m.direction === 'incoming') && (m.text || m.content) && !(m.text || m.content).startsWith('['))
                                                            .map(m => (m.text || m.content).toLowerCase())
                                                            .join(' ');

                                                        const mentionedInText = docWords.some(w => patientText.includes(w));
                                                        return !mentionedInText;
                                                    };

                                                    const effectivePrestadorMatched = aiSummaryData.prestador_matched && !isDoctorFromOrderSolicitante(aiSummaryData.prestador_matched.profesional_nombre)
                                                        ? aiSummaryData.prestador_matched
                                                        : null;
                                                    const effectiveDoctorDetectado = aiSummaryData.doctor_detectado?.nombre_aproximado && !isDoctorFromOrderSolicitante(aiSummaryData.doctor_detectado.nombre_aproximado)
                                                        ? aiSummaryData.doctor_detectado
                                                        : null;

                                                    if (effectivePrestadorMatched) {
                                                        return (
                                                            <div style={{
                                                                background: ccTheme.isDark ? '#064E3B' : '#F0FDF4',
                                                                padding: '10px', borderRadius: '8px',
                                                                border: `1.5px solid ${ccTheme.isDark ? '#047857' : '#86EFAC'}`
                                                            }}>
                                                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                                                                    <span style={{ fontSize: '0.68rem', fontWeight: 800, color: ccTheme.isDark ? '#6EE7B7' : '#15803D', textTransform: 'uppercase' }}>
                                                                        👨‍⚕️ Prestador Detectado
                                                                    </span>
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => {
                                                                            setActiveDetailTab('prestadores');
                                                                            setDoctorQuery(effectivePrestadorMatched.profesional_nombre);
                                                                        }}
                                                                        style={{
                                                                            background: 'none', border: 'none',
                                                                            color: ccTheme.isDark ? '#6EE7B7' : '#166534',
                                                                            fontSize: '0.68rem', fontWeight: 800, cursor: 'pointer', padding: 0,
                                                                            textDecoration: 'underline'
                                                                        }}
                                                                    >
                                                                        Ver en Prestadores ↗
                                                                    </button>
                                                                </div>

                                                                <div style={{ fontWeight: 800, fontSize: '0.84rem', color: ccTheme.isDark ? '#F0FDF4' : '#0F172A' }}>
                                                                    {effectivePrestadorMatched.profesional_nombre}
                                                                </div>
                                                                <div style={{ fontSize: '0.72rem', color: ccTheme.accentColor || '#0284C7', fontWeight: 600 }}>
                                                                    {effectivePrestadorMatched.especialidad || 'Consulta Médica'}
                                                                </div>
                                                                {effectivePrestadorMatched.consultorio_actual && (
                                                                    <div style={{ fontSize: '0.72rem', color: ccTheme.isDark ? '#34D399' : '#059669', fontWeight: 700, marginTop: '2px' }}>
                                                                        📍 {effectivePrestadorMatched.consultorio_actual}
                                                                    </div>
                                                                )}

                                                                {effectivePrestadorMatched.condiciones_consulta && (
                                                                    <div style={{
                                                                        marginTop: '8px', padding: '8px',
                                                                        background: ccTheme.isDark ? '#022C22' : '#FFFFFF',
                                                                        borderRadius: '6px',
                                                                        border: `1px solid ${ccTheme.isDark ? '#065F46' : '#BBF7D0'}`,
                                                                        fontSize: '0.72rem',
                                                                        color: ccTheme.isDark ? '#E2E8F0' : '#334155',
                                                                        lineHeight: 1.45,
                                                                        whiteSpace: 'pre-line', maxHeight: '160px', overflowY: 'auto'
                                                                    }}>
                                                                        <div style={{ fontWeight: 800, color: ccTheme.isDark ? '#6EE7B7' : '#166534', fontSize: '0.68rem', marginBottom: '4px' }}>
                                                                            📋 CONDICIONES Y PARÁMETROS:
                                                                        </div>
                                                                        {effectivePrestadorMatched.condiciones_consulta}
                                                                    </div>
                                                                )}
                                                            </div>
                                                        );
                                                    }

                                                    if (effectiveDoctorDetectado) {
                                                        return (
                                                            <div style={{
                                                                background: ccTheme.isDark ? '#451A03' : '#FFFBEB',
                                                                padding: '10px', borderRadius: '8px',
                                                                border: `1px solid ${ccTheme.isDark ? '#78350F' : '#FDE68A'}`,
                                                                fontSize: '0.74rem'
                                                            }}>
                                                                <div style={{ fontWeight: 800, color: ccTheme.isDark ? '#FDE68A' : '#B45309', marginBottom: '2px' }}>
                                                                    ⚠️ Doctor mencionado: {effectiveDoctorDetectado.nombre_aproximado}
                                                                </div>
                                                                <div style={{ color: ccTheme.isDark ? '#FCD34D' : '#92400E', fontSize: '0.7rem' }}>
                                                                    No se encontró coincidencia exacta en SALUS. Puedes buscarlo por nombre parcial en la pestaña "Prestadores".
                                                                </div>
                                                            </div>
                                                        );
                                                    }

                                                    return (
                                                        <div style={{
                                                            padding: '8px 10px',
                                                            background: ccTheme.leftSidebarHeaderBg || (ccTheme.isDark ? '#1E293B' : '#FFFFFF'),
                                                            borderRadius: '6px',
                                                            border: `1px solid ${rightCardBorder}`,
                                                            fontSize: '0.7rem', color: themeCardSubtext
                                                        }}>
                                                            ℹ️ La IA no detectó un médico específico en la conversación. Puedes consultar la cartilla en la pestaña "Prestadores".
                                                        </div>
                                                    );
                                                })()}
                                            </div>
                                        ) : (
                                            <div style={{
                                                padding: '12px',
                                                background: ccTheme.leftSidebarHeaderBg || (ccTheme.isDark ? '#1E293B' : '#FFFFFF'),
                                                borderRadius: '8px',
                                                border: `1px dashed ${rightCardBorder}`,
                                                textAlign: 'center'
                                            }}>
                                                <div style={{ fontSize: '0.76rem', color: themeCardSubtext, marginBottom: '8px' }}>
                                                    Genera con IA un resumen ejecutivo de lo que necesita el paciente y detecta automáticamente los parámetros del médico consultado.
                                                </div>
                                                <button
                                                    type="button"
                                                    onClick={handleRunAiSummary}
                                                    disabled={isGeneratingSummary}
                                                    style={{
                                                        padding: '6px 14px', borderRadius: '8px',
                                                        background: 'linear-gradient(135deg, #4F46E5, #6366F1)',
                                                        color: '#FFFFFF', border: 'none', fontWeight: 700,
                                                        fontSize: '0.76rem', cursor: isGeneratingSummary ? 'wait' : 'pointer',
                                                        display: 'inline-flex', alignItems: 'center', gap: '6px',
                                                        boxShadow: '0 2px 6px rgba(99, 102, 241, 0.3)'
                                                    }}
                                                >
                                                    <Sparkles size={13} />
                                                    {isGeneratingSummary ? 'Analizando con IA...' : 'Generar Resumen con IA'}
                                                </button>
                                            </div>
                                        )}
                                    </div>


                                    {/* BANNER DE ALERTA ALTA PRIORIDAD SI EL TELÉFONO TIENE MÚLTIPLES CONTACTOS ASOCIADOS */}
                                    {associatedPatients.length > 1 && (
                                        <div
                                            onClick={() => setShowAssociatedDrawer(true)}
                                            style={{
                                                background: ccTheme.isDark ? 'rgba(180, 83, 9, 0.25)' : 'linear-gradient(135deg, #FFFBEB 0%, #FEF3C7 100%)',
                                                border: '2px solid #F59E0B',
                                                borderRadius: '10px',
                                                padding: '9px 11px',
                                                display: 'flex',
                                                flexDirection: 'column',
                                                gap: '5px',
                                                cursor: 'pointer',
                                                boxShadow: '0 3px 10px rgba(245, 158, 11, 0.18)',
                                                transition: 'all 0.15s ease'
                                            }}
                                            title="Este teléfono está registrado en múltiples historias clínicas de SALUS. Verifique siempre para quién es el turno."
                                        >
                                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
                                                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                                    <span style={{
                                                        width: '20px', height: '20px', borderRadius: '6px',
                                                        background: '#D97706', color: '#FFFFFF',
                                                        display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                                                        flexShrink: 0
                                                    }}>
                                                        <AlertTriangle size={12} />
                                                    </span>
                                                    <span style={{ fontSize: '0.72rem', fontWeight: 900, color: ccTheme.isDark ? '#FDE68A' : '#92400E', letterSpacing: '0.2px' }}>
                                                        ¡ATENCIÓN! {associatedPatients.length} CONTACTOS ASOCIADOS AL TELÉFONO
                                                    </span>
                                                </div>
                                                {!showAssociatedDrawer && (
                                                    <span style={{ fontSize: '0.65rem', fontWeight: 800, color: '#B45309', whiteSpace: 'nowrap' }}>
                                                        Ver todos ➔
                                                    </span>
                                                )}
                                            </div>
                                            <div style={{ fontSize: '0.67rem', fontWeight: 600, color: ccTheme.isDark ? '#FCD34D' : '#78350F', lineHeight: 1.35 }}>
                                                Teléfono compartido por grupo familiar en SALUS. <strong>Verifique en el chat para cuál de los {associatedPatients.length} pacientes solicita el turno</strong> antes de agendar:
                                            </div>
                                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', marginTop: '2px' }}>
                                                {associatedPatients.map((ap) => {
                                                    const isCurrent = (crmForm.dni && ap.dni && String(crmForm.dni) === String(ap.dni)) ||
                                                        (crmForm.pacienteNombre && ap.nombre && crmForm.pacienteNombre.trim().toLowerCase() === ap.nombre.trim().toLowerCase());
                                                    return (
                                                        <button
                                                            key={ap.id_paciente || ap.dni || ap.nombre}
                                                            type="button"
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                handleSelectAssociatedPatient(ap, { keepDrawerOpen: true });
                                                            }}
                                                            style={{
                                                                fontSize: '0.63rem',
                                                                fontWeight: 800,
                                                                padding: '2px 7px',
                                                                borderRadius: '6px',
                                                                border: isCurrent ? '1.5px solid #16A34A' : '1px solid #F59E0B',
                                                                background: isCurrent ? '#DCFCE7' : '#FFFFFF',
                                                                color: isCurrent ? '#15803D' : '#92400E',
                                                                cursor: 'pointer',
                                                                display: 'inline-flex',
                                                                alignItems: 'center',
                                                                gap: '4px'
                                                            }}
                                                            title={`Clic para activar a ${ap.nombre} (DNI ${ap.dni || 'S/D'})`}
                                                        >
                                                            <span>{isCurrent ? '✓ ' : '⇄ '}{ap.nombre}</span>
                                                            {ap.dni && <span style={{ opacity: 0.8 }}>({ap.dni})</span>}
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                    )}

                                    {/* CABECERA DE LA FICHA DEL PACIENTE */}
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                                        <span style={{ fontSize: '0.74rem', fontWeight: 800, color: themeCardText, textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                                            Datos del Paciente
                                        </span>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                            {/* Botón Ver Contactos / Pacientes Asociados por Teléfono */}
                                            <button
                                                type="button"
                                                onClick={() => setShowAssociatedDrawer(prev => !prev)}
                                                title="Ver pacientes registrados con este mismo número de teléfono (grupo familiar)"
                                                style={{
                                                    fontSize: '0.66rem',
                                                    fontWeight: 800,
                                                    color: associatedPatients.length > 1
                                                        ? (showAssociatedDrawer ? '#FFFFFF' : '#B45309')
                                                        : (showAssociatedDrawer ? '#FFFFFF' : (ccTheme.accentColor || '#0284C7')),
                                                    background: associatedPatients.length > 1
                                                        ? (showAssociatedDrawer ? '#D97706' : '#FEF3C7')
                                                        : (showAssociatedDrawer ? (ccTheme.accentColor || '#0284C7') : (ccTheme.isDark ? '#0F172A' : '#EFF6FF')),
                                                    border: `1.5px solid ${associatedPatients.length > 1 ? '#F59E0B' : (showAssociatedDrawer ? (ccTheme.accentColor || '#0284C7') : '#93C5FD')}`,
                                                    padding: '3px 7px',
                                                    borderRadius: '6px',
                                                    display: 'inline-flex',
                                                    alignItems: 'center',
                                                    gap: '4px',
                                                    cursor: 'pointer',
                                                    transition: 'all 0.15s ease'
                                                }}
                                            >
                                                <Users size={11} />
                                                <span>{associatedPatients.length > 1 ? '⚠️ Asociados' : 'Asociados'}</span>
                                                {isLoadingAssociated ? (
                                                    <Loader2 size={9} className="animate-spin" />
                                                ) : (
                                                    <span style={{
                                                        background: associatedPatients.length > 1
                                                            ? (showAssociatedDrawer ? 'rgba(255,255,255,0.28)' : '#D97706')
                                                            : (showAssociatedDrawer ? 'rgba(255,255,255,0.3)' : (ccTheme.accentColor || '#0284C7')),
                                                        color: '#FFFFFF',
                                                        borderRadius: '9999px',
                                                        padding: '0 4px',
                                                        fontSize: '0.60rem',
                                                        fontWeight: 800,
                                                        lineHeight: '13px',
                                                        height: '13px',
                                                        minWidth: '13px',
                                                        display: 'inline-flex',
                                                        alignItems: 'center',
                                                        justifyContent: 'center'
                                                    }}>
                                                        {associatedPatients.length}
                                                    </span>
                                                )}
                                            </button>

                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setIsSearchingThirdParty(prev => !prev);
                                                    setThirdPartyError('');
                                                }}
                                                title={selectedChat.customFields?.fichaDual?.esGestionTercero ? "Vincular a otro DNI diferente en SALUS" : "Vincular ficha médica por DNI si gestiona para otro paciente"}
                                                style={{
                                                    fontSize: '0.66rem',
                                                    fontWeight: 700,
                                                    color: isSearchingThirdParty ? '#DC2626' : (ccTheme.accentColor || '#0284C7'),
                                                    background: isSearchingThirdParty ? (ccTheme.isDark ? '#450A0A' : '#FEF2F2') : themeCardBg,
                                                    border: `1px solid ${isSearchingThirdParty ? '#FCA5A5' : rightCardBorder}`,
                                                    padding: '3px 8px',
                                                    borderRadius: '6px',
                                                    display: 'inline-flex',
                                                    alignItems: 'center',
                                                    gap: '3px',
                                                    cursor: 'pointer'
                                                }}
                                            >
                                                {isSearchingThirdParty ? (
                                                    <>
                                                        <X size={11} /> Cerrar
                                                    </>
                                                ) : (
                                                    <>
                                                        <Link size={11} /> {selectedChat.customFields?.fichaDual?.esGestionTercero ? 'Cambiar DNI' : 'Vincular DNI'}
                                                    </>
                                                )}
                                            </button>

                                            {/* Botón Desvincular en cabecera si ya tiene tercero vinculado */}
                                            {selectedChat.customFields?.fichaDual?.esGestionTercero && (
                                                <button
                                                    type="button"
                                                    onClick={handleUnlinkThirdParty}
                                                    title="Desvincular tercero y restablecer ficha médica al titular"
                                                    style={{
                                                        fontSize: '0.66rem',
                                                        fontWeight: 700,
                                                        color: '#DC2626',
                                                        background: ccTheme.isDark ? '#450A0A' : '#FEF2F2',
                                                        border: '1px solid #FCA5A5',
                                                        padding: '3px 8px',
                                                        borderRadius: '6px',
                                                        display: 'inline-flex',
                                                        alignItems: 'center',
                                                        gap: '3px',
                                                        cursor: 'pointer'
                                                    }}
                                                >
                                                    <Unlink size={11} /> Desvincular
                                                </button>
                                            )}
                                        </div>
                                    </div>

                                    {/* PANEL DESPLEGABLE: PACIENTES / FAMILIARES ASOCIADOS POR TELÉFONO */}
                                    {showAssociatedDrawer && (
                                        <div style={{
                                            background: rightCardBg,
                                            border: `1.5px solid ${ccTheme.accentColor || '#0284C7'}`,
                                            borderRadius: '10px',
                                            padding: '10px',
                                            display: 'flex',
                                            flexDirection: 'column',
                                            gap: '8px',
                                            boxShadow: '0 4px 12px rgba(2, 132, 199, 0.12)'
                                        }}>
                                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                                <div style={{ display: 'flex', alignItems: 'center', gap: '5px', fontSize: '0.74rem', fontWeight: 800, color: ccTheme.accentColor || '#0369A1' }}>
                                                    <Users size={14} />
                                                    <span>Contactos Asociados al Teléfono ({associatedPatients.length})</span>
                                                </div>
                                                <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                                    <button
                                                        type="button"
                                                        onClick={() => loadAssociatedPatients(selectedChat?.phone, true)}
                                                        title="Actualizar búsqueda de contactos asociados en SALUS"
                                                        disabled={isLoadingAssociated}
                                                        style={{
                                                            background: 'transparent', border: 'none', cursor: 'pointer',
                                                            padding: '2px', color: themeCardSubtext
                                                        }}
                                                    >
                                                        <RefreshCw size={12} className={isLoadingAssociated ? 'animate-spin' : ''} />
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => setShowAssociatedDrawer(false)}
                                                        style={{
                                                            background: 'transparent', border: 'none', cursor: 'pointer',
                                                            padding: '2px', color: themeCardSubtext
                                                        }}
                                                    >
                                                        <X size={13} />
                                                    </button>
                                                </div>
                                            </div>

                                            <div style={{ fontSize: '0.67rem', color: themeCardSubtext, lineHeight: '1.3' }}>
                                                Pacientes registrados en el padrón de SALUS con el número <strong>{selectedChat?.phone?.startsWith('+') ? selectedChat.phone : `+${selectedChat?.phone || ''}`}</strong>:
                                            </div>

                                            {isLoadingAssociated ? (
                                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px', gap: '8px', fontSize: '0.72rem', color: themeCardSubtext }}>
                                                    <Loader2 size={14} className="animate-spin text-blue-600" />
                                                    <span>Buscando pacientes en SALUS...</span>
                                                </div>
                                            ) : associatedPatients.length === 0 ? (
                                                <div style={{ padding: '10px', textAlign: 'center', fontSize: '0.71rem', color: themeCardSubtext, background: ccTheme.isDark ? '#1E293B' : '#F8FAFC', borderRadius: '6px' }}>
                                                    No se encontraron otros pacientes con este número en el padrón.
                                                </div>
                                            ) : (
                                                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '250px', overflowY: 'auto' }}>
                                                    {associatedPatients.map((patient) => {
                                                        const isCurrentActive = (crmForm.dni && patient.dni && String(crmForm.dni) === String(patient.dni)) ||
                                                            (crmForm.pacienteNombre && patient.nombre && crmForm.pacienteNombre.trim().toLowerCase() === patient.nombre.trim().toLowerCase());
                                                        const ageStr = formatPatientAge(patient.fecha_nacimiento);

                                                        return (
                                                            <div
                                                                key={patient.id_paciente || patient.dni || patient.nombre}
                                                                style={{
                                                                    background: isCurrentActive
                                                                        ? (ccTheme.isDark ? 'rgba(6, 78, 59, 0.35)' : '#F0FDF4')
                                                                        : (ccTheme.isDark ? '#1E293B' : '#FFFFFF'),
                                                                    border: `1px solid ${isCurrentActive ? '#86EFAC' : rightCardBorder}`,
                                                                    borderRadius: '8px',
                                                                    padding: '8px 10px',
                                                                    display: 'flex',
                                                                    flexDirection: 'column',
                                                                    gap: '4px',
                                                                    transition: 'all 0.15s ease'
                                                                }}
                                                            >
                                                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '4px' }}>
                                                                    <div style={{ fontWeight: 800, fontSize: '0.74rem', color: themeCardText, lineHeight: '1.2' }}>
                                                                        {patient.nombre}
                                                                    </div>
                                                                    {isCurrentActive && (
                                                                        <span style={{
                                                                            background: '#16A34A', color: '#FFFFFF',
                                                                            fontSize: '0.6rem', fontWeight: 800,
                                                                            padding: '1px 6px', borderRadius: '9999px',
                                                                            display: 'inline-flex', alignItems: 'center', gap: '2px',
                                                                            flexShrink: 0
                                                                        }}>
                                                                            <Check size={9} /> Activo
                                                                        </span>
                                                                    )}
                                                                </div>

                                                                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', alignItems: 'center', marginTop: '2px' }}>
                                                                    <span style={{
                                                                        fontSize: '0.65rem',
                                                                        background: ccTheme.isDark ? '#334155' : '#F1F5F9',
                                                                        color: themeCardSubtext,
                                                                        padding: '1px 5px',
                                                                        borderRadius: '4px',
                                                                        fontWeight: 600
                                                                    }}>
                                                                        DNI: <strong>{patient.dni || 'Sin DNI'}</strong>
                                                                    </span>

                                                                    {ageStr && (
                                                                        <span style={{
                                                                            fontSize: '0.65rem',
                                                                            background: ccTheme.isDark ? '#334155' : '#F1F5F9',
                                                                            color: themeCardSubtext,
                                                                            padding: '1px 5px',
                                                                            borderRadius: '4px',
                                                                            fontWeight: 600
                                                                        }}>
                                                                            Edad: <strong>{ageStr}</strong>
                                                                        </span>
                                                                    )}

                                                                    {patient.coseguro && (
                                                                        <span style={{
                                                                            fontSize: '0.63rem',
                                                                            background: '#EFF6FF',
                                                                            color: '#1D4ED8',
                                                                            padding: '1px 5px',
                                                                            borderRadius: '4px',
                                                                            fontWeight: 700,
                                                                            maxWidth: '160px',
                                                                            overflow: 'hidden',
                                                                            textOverflow: 'ellipsis',
                                                                            whiteSpace: 'nowrap'
                                                                        }}>
                                                                            {patient.coseguro}
                                                                        </span>
                                                                    )}
                                                                </div>

                                                                {!isCurrentActive && (
                                                                    <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '4px' }}>
                                                                        <button
                                                                            type="button"
                                                                            onClick={() => handleSelectAssociatedPatient(patient)}
                                                                            disabled={isSearchingSalus}
                                                                            style={{
                                                                                padding: '4px 10px',
                                                                                borderRadius: '6px',
                                                                                border: 'none',
                                                                                background: ccTheme.accentColor || '#0284C7',
                                                                                color: '#FFFFFF',
                                                                                fontSize: '0.68rem',
                                                                                fontWeight: 700,
                                                                                cursor: isSearchingSalus ? 'wait' : 'pointer',
                                                                                display: 'inline-flex',
                                                                                alignItems: 'center',
                                                                                gap: '4px'
                                                                            }}
                                                                        >
                                                                            <ArrowRightLeft size={11} />
                                                                            Seleccionar como Paciente
                                                                        </button>
                                                                    </div>
                                                                )}
                                                            </div>
                                                        );
                                                    })}
                                                </div>
                                            )}
                                        </div>
                                    )}

                                    {/* BUSCADOR DE TERCEROS / OTRO PACIENTE POR DNI EN SALUS */}
                                    {isSearchingThirdParty && (
                                        <div style={{
                                            background: rightCardBg,
                                            border: `1.5px solid ${thirdPartyError ? '#FCA5A5' : rightCardBorder}`,
                                            borderRadius: '8px',
                                            padding: '10px 12px',
                                            display: 'flex',
                                            flexDirection: 'column',
                                            gap: '6px'
                                        }}>
                                            <div style={{ fontSize: '0.72rem', fontWeight: 800, color: ccTheme.accentColor || '#0369A1', display: 'flex', alignItems: 'center', gap: '5px' }}>
                                                <span>🔍 Vincular Paciente por DNI en SALUS</span>
                                            </div>
                                            <div style={{ fontSize: '0.67rem', color: themeCardSubtext }}>
                                                Ingresá el DNI del paciente que realmente se atenderá (ej: hijo/a, madre, familiar):
                                            </div>

                                            {/* Notificación en rojo justo por arriba de lo 'Vincular' */}
                                            {thirdPartyError && (
                                                <div style={{
                                                    display: 'flex',
                                                    alignItems: 'center',
                                                    gap: '6px',
                                                    padding: '6px 9px',
                                                    borderRadius: '6px',
                                                    background: ccTheme.isDark ? '#450A0A' : '#FEF2F2',
                                                    border: `1px solid ${ccTheme.isDark ? '#7F1D1D' : '#FECACA'}`,
                                                    color: ccTheme.isDark ? '#FCA5A5' : '#DC2626',
                                                    fontSize: '0.70rem',
                                                    fontWeight: 700,
                                                    lineHeight: 1.3
                                                }}>
                                                    <AlertCircle size={13} style={{ flexShrink: 0, color: '#DC2626' }} />
                                                    <span>{thirdPartyError}</span>
                                                </div>
                                            )}

                                            <div style={{ display: 'flex', gap: '6px', marginTop: '2px' }}>
                                                <input
                                                    type="text"
                                                    placeholder="DNI del paciente (sin puntos)..."
                                                    value={thirdPartyDniInput}
                                                    onChange={(e) => {
                                                        setThirdPartyDniInput(e.target.value.replace(/\D/g, ''));
                                                        if (thirdPartyError) setThirdPartyError('');
                                                    }}
                                                    onKeyDown={(e) => { if (e.key === 'Enter') handleLinkThirdPartyDni(); }}
                                                    style={{
                                                        flex: 1, padding: '5px 8px', fontSize: '0.76rem',
                                                        borderRadius: '6px',
                                                        border: `1px solid ${thirdPartyError ? '#F87171' : rightCardBorder}`,
                                                        outline: 'none',
                                                        background: ccTheme.leftSidebarHeaderBg || (ccTheme.isDark ? '#1E293B' : '#FFFFFF'),
                                                        color: themeCardText
                                                    }}
                                                />
                                                <button
                                                    type="button"
                                                    onClick={handleLinkThirdPartyDni}
                                                    disabled={isSearchingSalus}
                                                    style={{
                                                        padding: '5px 12px', background: ccTheme.accentColor || '#0284C7', color: '#FFFFFF',
                                                        border: 'none', borderRadius: '6px', fontSize: '0.72rem',
                                                        fontWeight: 700, cursor: isSearchingSalus ? 'wait' : 'pointer',
                                                        display: 'inline-flex', alignItems: 'center', gap: '4px'
                                                    }}
                                                >
                                                    <Link size={11} />
                                                    {isSearchingSalus ? 'Buscando...' : 'Vincular'}
                                                </button>
                                            </div>
                                        </div>
                                    )}

                                    {/* SELECTOR FICHA DUAL: TITULAR VS PACIENTE (PROPUESTA 1 APROBADA) */}
                                    {selectedChat.customFields?.fichaDual?.esGestionTercero && (
                                        <div style={{
                                            display: 'flex',
                                            gap: '4px',
                                            background: ccTheme.isDark ? '#0F172A' : '#F1F5F9',
                                            padding: '3px',
                                            borderRadius: '8px',
                                            border: `1px solid ${rightCardBorder}`
                                        }}>
                                            <button
                                                type="button"
                                                onClick={() => setActiveDualTab('paciente')}
                                                style={{
                                                    flex: 1,
                                                    padding: '6px 8px',
                                                    borderRadius: '6px',
                                                    border: 'none',
                                                    background: activeDualTab === 'paciente' ? (ccTheme.accentColor || '#0284C7') : 'transparent',
                                                    color: activeDualTab === 'paciente' ? '#FFFFFF' : themeCardSubtext,
                                                    fontWeight: 800,
                                                    fontSize: '0.68rem',
                                                    cursor: 'pointer',
                                                    display: 'flex',
                                                    alignItems: 'center',
                                                    justifyContent: 'center',
                                                    gap: '4px',
                                                    transition: 'all 0.15s ease'
                                                }}
                                            >
                                                <span>👤 Paciente:</span>
                                                <span style={{ maxWidth: '95px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                                    {selectedChat.customFields.fichaDual.pacienteNombre || crmForm.pacienteNombre || 'Paciente'}
                                                </span>
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => setActiveDualTab('titular')}
                                                style={{
                                                    flex: 1,
                                                    padding: '6px 8px',
                                                    borderRadius: '6px',
                                                    border: 'none',
                                                    background: activeDualTab === 'titular' ? (ccTheme.accentColor || '#0284C7') : 'transparent',
                                                    color: activeDualTab === 'titular' ? '#FFFFFF' : themeCardSubtext,
                                                    fontWeight: 800,
                                                    fontSize: '0.68rem',
                                                    cursor: 'pointer',
                                                    display: 'flex',
                                                    alignItems: 'center',
                                                    justifyContent: 'center',
                                                    gap: '4px',
                                                    transition: 'all 0.15s ease'
                                                }}
                                            >
                                                <span>📱 Titular:</span>
                                                <span style={{ maxWidth: '95px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                                    {selectedChat.customFields.fichaDual.titularNombre || selectedChat.contactName || 'Titular'}
                                                </span>
                                            </button>
                                        </div>
                                    )}

                                    {/* VISTA SI SE SELECCIONA FICHA TITULAR */}
                                    {selectedChat.customFields?.fichaDual?.esGestionTercero && activeDualTab === 'titular' ? (
                                        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                                            <div style={{
                                                background: ccTheme.isDark ? '#1E293B' : '#EFF6FF',
                                                border: `1.5px solid ${ccTheme.isDark ? '#3B82F6' : '#93C5FD'}`,
                                                borderRadius: '8px',
                                                padding: '10px 12px',
                                                display: 'flex',
                                                flexDirection: 'column',
                                                gap: '6px'
                                            }}>
                                                <div style={{ fontSize: '0.72rem', fontWeight: 800, color: ccTheme.isDark ? '#93C5FD' : '#1E40AF', display: 'flex', alignItems: 'center', gap: '5px' }}>
                                                    <span>📱 Titular de la Línea Telefónica</span>
                                                </div>
                                                <div style={{ fontSize: '0.68rem', color: themeCardSubtext }}>
                                                    Esta persona es quien escribe desde WhatsApp gestionando en nombre del paciente.
                                                </div>
                                            </div>

                                            <div style={{ background: rightCardBg, border: `1px solid ${rightCardBorder}`, borderRadius: '8px', padding: '8px 10px' }}>
                                                <div style={{ fontSize: '0.65rem', color: themeCardSubtext, fontWeight: 600 }}>NOMBRE DEL TITULAR</div>
                                                <div style={{ fontSize: '0.84rem', fontWeight: 700, color: themeCardText }}>
                                                    {selectedChat.customFields.fichaDual.titularNombre || selectedChat.contactName}
                                                </div>
                                            </div>

                                            <div style={{ background: rightCardBg, border: `1px solid ${rightCardBorder}`, borderRadius: '8px', padding: '8px 10px' }}>
                                                <div style={{ fontSize: '0.65rem', color: themeCardSubtext, fontWeight: 600 }}>NÚMERO DE WHATSAPP</div>
                                                <div style={{ fontSize: '0.84rem', fontWeight: 800, color: ccTheme.accentColor || '#0284C7' }}>
                                                    +{selectedChat.phone}
                                                </div>
                                            </div>

                                            <div style={{ background: rightCardBg, border: `1px solid ${rightCardBorder}`, borderRadius: '8px', padding: '8px 10px' }}>
                                                <div style={{ fontSize: '0.65rem', color: themeCardSubtext, fontWeight: 600 }}>RELACIÓN / PARENTESCO</div>
                                                <div style={{ fontSize: '0.82rem', fontWeight: 600, color: themeCardText }}>
                                                    {selectedChat.customFields.fichaDual.parentesco || 'Familiar'}
                                                </div>
                                            </div>

                                            <div style={{ background: rightCardBg, border: `1px solid ${rightCardBorder}`, borderRadius: '8px', padding: '8px 10px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                                                <div>
                                                    <div style={{ fontSize: '0.65rem', color: themeCardSubtext, fontWeight: 600 }}>PACIENTE VINCULADO</div>
                                                    <div style={{ fontSize: '0.82rem', fontWeight: 700, color: '#166534' }}>
                                                        👤 {selectedChat.customFields.fichaDual.pacienteNombre || crmForm.pacienteNombre} (DNI {selectedChat.customFields.fichaDual.pacienteDni || crmForm.dni})
                                                    </div>
                                                </div>
                                                <button
                                                    type="button"
                                                    onClick={handleUnlinkThirdParty}
                                                    title="Desvincular a este paciente"
                                                    style={{
                                                        fontSize: '0.65rem', fontWeight: 700, color: '#DC2626', background: '#FEF2F2',
                                                        border: '1px solid #FCA5A5', borderRadius: '4px', padding: '3px 8px', cursor: 'pointer',
                                                        display: 'inline-flex', alignItems: 'center', gap: '3px', flexShrink: 0
                                                    }}
                                                >
                                                    <Unlink size={11} /> Desvincular
                                                </button>
                                            </div>
                                        </div>
                                    ) : (
                                        /* VISTA INSTITUCIONAL LIMPIA Y CLÍNICA DE LA FICHA DEL PACIENTE (SOLO LECTURA SALUS) */
                                        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                                            {selectedChat.customFields?.fichaDual?.esGestionTercero && (
                                                <div style={{
                                                    background: ccTheme.isDark ? '#064E3B22' : '#F0FDF4',
                                                    border: `1px solid ${ccTheme.isDark ? '#059669' : '#86EFAC'}`,
                                                    borderRadius: '6px',
                                                    padding: '4px 8px',
                                                    fontSize: '0.68rem',
                                                    color: ccTheme.isDark ? '#86EFAC' : '#166534',
                                                    fontWeight: 700,
                                                    display: 'flex',
                                                    alignItems: 'center',
                                                    justifyContent: 'space-between',
                                                    gap: '5px'
                                                }}>
                                                    <span>👥 Gestión por tercero: Titular {selectedChat.customFields.fichaDual.titularNombre || selectedChat.contactName}</span>
                                                    <button
                                                        type="button"
                                                        onClick={handleUnlinkThirdParty}
                                                        title="Desvincular paciente tercero y regresar la ficha al titular de la línea"
                                                        style={{
                                                            fontSize: '0.64rem',
                                                            fontWeight: 700,
                                                            color: '#DC2626',
                                                            background: '#FFFFFF',
                                                            border: '1px solid #FCA5A5',
                                                            borderRadius: '4px',
                                                            padding: '2px 6px',
                                                            cursor: 'pointer',
                                                            display: 'inline-flex',
                                                            alignItems: 'center',
                                                            gap: '3px',
                                                            flexShrink: 0
                                                        }}
                                                    >
                                                        <Unlink size={10} /> Desvincular
                                                    </button>
                                                </div>
                                            )}

                                            {/* ALERTA ACCESO RÁPIDO: TURNOS PRÓXIMOS & ONLINE DEL PACIENTE */}
                                            {deduplicatedTurnosProximos && deduplicatedTurnosProximos.length > 0 && (
                                                <div style={{
                                                    background: ccTheme.isDark ? '#064E3B22' : 'linear-gradient(135deg, #F0FDF4 0%, #ECFDF5 100%)',
                                                    border: `1.5px solid ${ccTheme.isDark ? '#059669' : '#6EE7B7'}`,
                                                    borderRadius: '8px',
                                                    padding: '8px 10px',
                                                    display: 'flex',
                                                    flexDirection: 'column',
                                                    gap: '5px',
                                                    boxShadow: '0 2px 5px rgba(5, 150, 105, 0.08)'
                                                }}>
                                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                                        <div style={{ fontSize: '0.72rem', fontWeight: 800, color: ccTheme.isDark ? '#6EE7B7' : '#065F46', display: 'flex', alignItems: 'center', gap: '4px' }}>
                                                            <span>📅 TIENE TURNOS PRÓXIMOS ({deduplicatedTurnosProximos.length})</span>
                                                        </div>
                                                        <button
                                                            onClick={() => setActiveDetailTab('historial')}
                                                            style={{
                                                                fontSize: '0.65rem', fontWeight: 700,
                                                                color: ccTheme.isDark ? '#A7F3D0' : '#047857',
                                                                background: ccTheme.isDark ? '#064E3B' : '#D1FAE5',
                                                                border: 'none', borderRadius: '4px', padding: '2px 6px', cursor: 'pointer'
                                                            }}
                                                        >
                                                            Ver en Historial →
                                                        </button>
                                                    </div>
                                                    {deduplicatedTurnosProximos.slice(0, 2).map((tp, i) => (
                                                        <div key={i} style={{
                                                            background: rightCardBg,
                                                            border: `1px solid ${rightCardBorder}`,
                                                            borderRadius: '6px', padding: '6px 8px'
                                                        }}>
                                                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                                                <span style={{ fontSize: '0.76rem', fontWeight: 800, color: ccTheme.isDark ? '#6EE7B7' : '#047857' }}>
                                                                    📅 {tp.fecha_visita} {tp.hora_visita ? `(${tp.hora_visita} hs)` : ''}
                                                                </span>
                                                                <span style={{
                                                                    fontSize: '0.62rem', fontWeight: 800, padding: '1px 5px', borderRadius: '4px',
                                                                    background: tp.origen === 'online' ? (ccTheme.isDark ? '#1E3A5F' : '#EFF6FF') : (ccTheme.isDark ? '#064E3B' : '#F1F5F9'),
                                                                    color: tp.origen === 'online' ? (ccTheme.isDark ? '#93C5FD' : '#1D4ED8') : themeCardSubtext
                                                                }}>
                                                                    {tp.origen === 'online' ? '🌐 ONLINE WEB' : '🏥 PRESENCIAL'}
                                                                </span>
                                                            </div>
                                                            <div style={{ fontSize: '0.72rem', color: themeCardText, fontWeight: 700, marginTop: '2px' }}>
                                                                👨‍⚕️ {tp.medico || 'Profesional Asignado'}
                                                            </div>
                                                            <div style={{ fontSize: '0.67rem', color: themeCardSubtext }}>
                                                                {tp.agenda || tp.tipo_visita} {tp.cliente ? `• ${tp.cliente}` : ''}
                                                            </div>
                                                        </div>
                                                    ))}
                                                </div>
                                            )}

                                            {/* TRIAGE COMPLETO / SALUS READY BADGE */}
                                            {(selectedChat.tags?.some(t => (typeof t === 'string' ? t : t?.name || '').toLowerCase().includes('triage')) || selectedChat.aiSummary?.triage_status === 'completo') && (
                                                <div style={{
                                                    background: ccTheme.isDark ? 'rgba(5, 150, 105, 0.18)' : '#ECFDF5',
                                                    border: `1px solid ${ccTheme.isDark ? '#059669' : '#A7F3D0'}`,
                                                    borderRadius: '8px',
                                                    padding: '8px 10px',
                                                    display: 'flex',
                                                    alignItems: 'center',
                                                    gap: '8px'
                                                }}>
                                                    <CheckCircle2 size={16} color={ccTheme.isDark ? '#34D399' : '#059669'} style={{ flexShrink: 0 }} />
                                                    <div>
                                                        <div style={{ fontSize: '0.72rem', fontWeight: 800, color: ccTheme.isDark ? '#34D399' : '#065F46', textTransform: 'uppercase', letterSpacing: '0.4px' }}>
                                                            Triage Completo • Salus Ready
                                                        </div>
                                                        <div style={{ fontSize: '0.66rem', color: ccTheme.isDark ? '#A7F3D0' : '#047857', marginTop: '1px' }}>
                                                            Datos validados por el asistente. Listo para cargar en Salus.
                                                        </div>
                                                    </div>
                                                </div>
                                            )}

                                            {/* DNI & NHC SALUS */}
                                            <div style={{ display: 'grid', gridTemplateColumns: selectedChat.customFields?.nhc ? '1fr 1fr' : '1fr', gap: '6px' }}>
                                                <div style={{ background: rightCardBg, border: `1px solid ${rightCardBorder}`, borderRadius: '8px', padding: '8px 10px' }}>
                                                    <div style={{ fontSize: '0.65rem', color: themeCardSubtext, fontWeight: 600 }}>DNI / IDENTIFICACIÓN</div>
                                                    <div style={{ fontSize: '0.86rem', fontWeight: 800, color: themeCardText }}>
                                                        {crmForm.dni || selectedChat.customFields?.dni || 'A verificar'}
                                                    </div>
                                                </div>
                                                {selectedChat.customFields?.nhc && (
                                                    <div style={{ background: ccTheme.isDark ? '#1E3A5F' : '#F0F9FF', border: `1px solid ${ccTheme.isDark ? '#0284C7' : '#BAE6FD'}`, borderRadius: '8px', padding: '8px 10px' }}>
                                                        <div style={{ fontSize: '0.65rem', color: ccTheme.isDark ? '#BAE6FD' : '#0369A1', fontWeight: 700 }}>NHC (SALUS)</div>
                                                        <div style={{ fontSize: '0.86rem', fontWeight: 800, color: ccTheme.isDark ? '#38BDF8' : '#0284C7' }}>
                                                            #{selectedChat.customFields?.nhc}
                                                        </div>
                                                    </div>
                                                )}
                                            </div>

                                            {/* NOMBRE COMPLETO */}
                                            <div style={{ background: rightCardBg, border: `1px solid ${rightCardBorder}`, borderRadius: '8px', padding: '8px 10px' }}>
                                                <div style={{ fontSize: '0.65rem', color: themeCardSubtext, fontWeight: 600 }}>NOMBRE COMPLETO</div>
                                                <div style={{ fontSize: '0.84rem', fontWeight: 700, color: themeCardText }}>
                                                    {crmForm.pacienteNombre || selectedChat.customFields?.pacienteNombre || selectedChat.contactName || 'Paciente'}
                                                </div>
                                            </div>

                                            {/* OBRA SOCIAL */}
                                            <div style={{ background: rightCardBg, border: `1px solid ${rightCardBorder}`, borderRadius: '8px', padding: '8px 10px' }}>
                                                <div style={{ fontSize: '0.65rem', color: themeCardSubtext, fontWeight: 600 }}>OBRA SOCIAL / PREPAGA</div>
                                                <div style={{ fontSize: '0.84rem', fontWeight: 800, color: ccTheme.accentColor || '#0284C7' }}>
                                                    {crmForm.obraSocial || selectedChat.customFields?.obraSocial || 'A consultar'}
                                                </div>
                                            </div>

                                            {/* FECHA DE NACIMIENTO */}
                                            <div style={{ background: rightCardBg, border: `1px solid ${rightCardBorder}`, borderRadius: '8px', padding: '8px 10px' }}>
                                                <div style={{ fontSize: '0.65rem', color: themeCardSubtext, fontWeight: 600 }}>FECHA DE NACIMIENTO</div>
                                                <div style={{ fontSize: '0.82rem', fontWeight: 600, color: themeCardText }}>
                                                    {crmForm.fechaNacimiento || selectedChat.customFields?.fechaNacimiento || 'No informada'}
                                                </div>
                                            </div>

                                            {/* EMAIL */}
                                            <div style={{ background: rightCardBg, border: `1px solid ${rightCardBorder}`, borderRadius: '8px', padding: '8px 10px' }}>
                                                <div style={{ fontSize: '0.65rem', color: themeCardSubtext, fontWeight: 600 }}>EMAIL</div>
                                                <div style={{ fontSize: '0.82rem', fontWeight: 600, color: themeCardText, wordBreak: 'break-all' }}>
                                                    {crmForm.email || selectedChat.customFields?.email || 'No informado'}
                                                </div>
                                            </div>

                                            {/* TELÉFONO DE CONTACTO */}
                                            <div style={{ background: rightCardBg, border: `1px solid ${rightCardBorder}`, borderRadius: '8px', padding: '8px 10px' }}>
                                                <div style={{ fontSize: '0.65rem', color: themeCardSubtext, fontWeight: 600 }}>TELÉFONO DE CONTACTO</div>
                                                <div style={{ fontSize: '0.82rem', fontWeight: 700, color: themeCardText }}>
                                                    {selectedChat.customFields?.pacienteContacto || selectedChat.phone}
                                                </div>
                                            </div>

                                            {/* DEPARTAMENTO / SEDE */}
                                            <div style={{ background: rightCardBg, border: `1px solid ${rightCardBorder}`, borderRadius: '8px', padding: '8px 10px' }}>
                                                <div style={{ fontSize: '0.65rem', color: themeCardSubtext, fontWeight: 600 }}>DEPARTAMENTO / SEDE HABITUAL</div>
                                                <div style={{ fontSize: '0.82rem', fontWeight: 600, color: themeCardText, display: 'flex', alignItems: 'center', gap: '4px' }}>
                                                    <MapPin size={12} color={ccTheme.accentColor || '#0284C7'} />
                                                    {crmForm.departamento || selectedChat.customFields?.departamento || 'San Juan'}
                                                </div>
                                            </div>

                                            {/* MOTIVO DE CONSULTA */}
                                            <div style={{ background: rightCardBg, border: `1px solid ${rightCardBorder}`, borderRadius: '8px', padding: '8px 10px' }}>
                                                <div style={{ fontSize: '0.65rem', color: themeCardSubtext, fontWeight: 600 }}>SOLICITUD / MOTIVO</div>
                                                <div style={{ fontSize: '0.82rem', fontWeight: 600, color: themeCardText }}>
                                                    {crmForm.motivoConsulta || selectedChat.customFields?.motivoConsulta || 'Consulta general'}
                                                </div>
                                            </div>

                                            {/* NOTAS CRM */}
                                            {crmForm.notas && (
                                                <div style={{
                                                    background: ccTheme.isDark ? '#451A03' : '#FFFBEB',
                                                    border: `1px solid ${ccTheme.isDark ? '#78350F' : '#FDE68A'}`,
                                                    borderRadius: '8px', padding: '8px 10px'
                                                }}>
                                                    <div style={{ fontSize: '0.65rem', color: ccTheme.isDark ? '#FDE68A' : '#B45309', fontWeight: 700 }}>NOTAS CRM</div>
                                                    <div style={{ fontSize: '0.78rem', color: ccTheme.isDark ? '#FEF3C7' : '#78350F', whiteSpace: 'pre-line', marginTop: '2px' }}>
                                                        {crmForm.notas}
                                                    </div>
                                                </div>
                                            )}
                                        </div>
                                    )}
                                </>
                            )}

                            {/* TAB 2: HISTORIAL CLÍNICO 360° */}
                            {activeDetailTab === 'historial' && (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                                        <div style={{ fontSize: '0.74rem', fontWeight: 800, color: themeCardText, textTransform: 'uppercase' }}>
                                            Historial {crmForm.pacienteNombre ? `— ${crmForm.pacienteNombre}` : (selectedChat.contactName ? `— ${selectedChat.contactName}` : '')}
                                        </div>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                            <button
                                                type="button"
                                                onClick={() => handleRefreshPatientHistory(true)}
                                                disabled={loadingHistory}
                                                title="Recargar consultas y visitas desde SALUS"
                                                style={{
                                                    display: 'inline-flex',
                                                    alignItems: 'center',
                                                    gap: '4px',
                                                    padding: '3px 8px',
                                                    borderRadius: '6px',
                                                    fontSize: '0.68rem',
                                                    fontWeight: 700,
                                                    background: ccTheme.isDark ? '#1E293B' : '#F1F5F9',
                                                    border: `1px solid ${ccTheme.isDark ? '#334155' : '#CBD5E1'}`,
                                                    color: ccTheme.accentColor || '#0284C7',
                                                    cursor: loadingHistory ? 'wait' : 'pointer'
                                                }}
                                            >
                                                <RefreshCw size={11} className={loadingHistory ? 'spin' : ''} />
                                                Actualizar
                                            </button>
                                            {(patientHistory?.nhc || selectedChat.customFields?.nhc) && (
                                                <span style={{ fontSize: '0.68rem', fontWeight: 700, color: ccTheme.accentColor || '#0284C7', background: ccTheme.isDark ? '#1E3A5F' : '#F0F9FF', padding: '2px 6px', borderRadius: '4px', border: `1px solid ${ccTheme.isDark ? '#0284C7' : '#BAE6FD'}` }}>
                                                    NHC: {patientHistory?.nhc || selectedChat.customFields?.nhc}
                                                </span>
                                            )}
                                        </div>
                                    </div>

                                    {loadingHistory ? (
                                        <div style={{ fontSize: '0.76rem', color: themeCardSubtext, textAlign: 'center', padding: '20px' }}>
                                            Consultando registros en Sanatorio Argentino...
                                        </div>
                                    ) : patientHistory ? (
                                        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                                            {/* Resumen KPI del Paciente */}
                                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                                                <div style={{ background: rightCardBg, padding: '8px', borderRadius: '8px', border: `1px solid ${rightCardBorder}` }}>
                                                    <div style={{ fontSize: '0.65rem', color: themeCardSubtext, fontWeight: 600 }}>CONSULTAS / GUARDIA</div>
                                                    <div style={{ fontSize: '1.1rem', fontWeight: 800, color: ccTheme.accentColor || '#0284C7' }}>
                                                        {patientHistory.consultas?.length || 0}
                                                    </div>
                                                </div>
                                                <div style={{ background: rightCardBg, padding: '8px', borderRadius: '8px', border: `1px solid ${rightCardBorder}` }}>
                                                    <div style={{ fontSize: '0.65rem', color: themeCardSubtext, fontWeight: 600 }}>CIRUGÍAS</div>
                                                    <div style={{ fontSize: '1.1rem', fontWeight: 800, color: '#059669' }}>
                                                        {patientHistory.cirugias?.length || 0}
                                                    </div>
                                                </div>
                                                <div style={{ background: rightCardBg, padding: '8px', borderRadius: '8px', border: `1px solid ${rightCardBorder}` }}>
                                                    <div style={{ fontSize: '0.65rem', color: themeCardSubtext, fontWeight: 600 }}>INTERNACIONES</div>
                                                    <div style={{ fontSize: '1.1rem', fontWeight: 800, color: '#7C3AED' }}>
                                                        {patientHistory.altas?.length || 0}
                                                    </div>
                                                </div>
                                                <div style={{ background: rightCardBg, padding: '8px', borderRadius: '8px', border: `1px solid ${rightCardBorder}` }}>
                                                    <div style={{ fontSize: '0.65rem', color: themeCardSubtext, fontWeight: 600 }}>LABORATORIOS</div>
                                                    <div style={{ fontSize: '1.1rem', fontWeight: 800, color: '#D97706' }}>
                                                        {patientHistory.laboratorios?.length || 0}
                                                    </div>
                                                </div>
                                            </div>

                                            {/* SECCIÓN 1: TURNOS PRÓXIMOS & CITAS ONLINE (ACCESO RÁPIDO) */}
                                            {deduplicatedTurnosProximos && deduplicatedTurnosProximos.length > 0 ? (
                                                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                                    <div style={{ fontSize: '0.74rem', fontWeight: 800, color: ccTheme.isDark ? '#6EE7B7' : '#065F46', display: 'flex', alignItems: 'center', gap: '4px' }}>
                                                        <span>📅 TURNOS PRÓXIMOS & CITAS ONLINE ({deduplicatedTurnosProximos.length})</span>
                                                    </div>
                                                    {deduplicatedTurnosProximos.map((tp, idx) => (
                                                        <div key={idx} style={{
                                                            background: rightCardBg,
                                                            border: tp.origen === 'online' ? `1.5px solid ${ccTheme.isDark ? '#0284C7' : '#93C5FD'}` : `1.5px solid ${ccTheme.isDark ? '#059669' : '#6EE7B7'}`,
                                                            borderRadius: '8px',
                                                            padding: '8px 10px',
                                                            boxShadow: '0 1px 3px rgba(0,0,0,0.03)'
                                                        }}>
                                                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                                                                <div style={{ fontSize: '0.8rem', fontWeight: 800, color: themeCardText }}>
                                                                    📅 {tp.fecha_visita} {tp.hora_visita ? `• ${tp.hora_visita} hs` : ''}
                                                                </div>
                                                                <span style={{
                                                                    fontSize: '0.64rem', fontWeight: 800, padding: '2px 6px', borderRadius: '4px',
                                                                    background: tp.origen === 'online' ? (ccTheme.isDark ? '#1E3A5F' : '#EFF6FF') : (ccTheme.isDark ? '#064E3B' : '#ECFDF5'),
                                                                    color: tp.origen === 'online' ? (ccTheme.isDark ? '#93C5FD' : '#1D4ED8') : (ccTheme.isDark ? '#6EE7B7' : '#047857')
                                                                }}>
                                                                    {tp.origen === 'online' ? '🌐 TURNO WEB ONLINE' : '🏥 PRESENCIAL'}
                                                                </span>
                                                            </div>
                                                            <div style={{ fontSize: '0.76rem', fontWeight: 700, color: ccTheme.accentColor || '#0284C7', marginTop: '3px' }}>
                                                                👨‍⚕️ {tp.medico || 'Profesional Asignado'}
                                                            </div>
                                                            <div style={{ fontSize: '0.7rem', color: themeCardSubtext, marginTop: '1px' }}>
                                                                Agenda: <strong style={{ color: themeCardText }}>{tp.agenda || tp.tipo_visita}</strong>
                                                            </div>
                                                            {tp.cliente && (
                                                                <div style={{ fontSize: '0.66rem', color: themeCardSubtext, marginTop: '3px', background: ccTheme.leftSidebarHeaderBg || (ccTheme.isDark ? '#1E293B' : '#F8FAFC'), padding: '2px 6px', borderRadius: '4px' }}>
                                                                    Cobertura: <strong style={{ color: themeCardText }}>{tp.cliente}</strong>
                                                                </div>
                                                            )}
                                                            {tp.motivo && (
                                                                <div style={{ fontSize: '0.68rem', color: ccTheme.isDark ? '#FDE68A' : '#78350F', background: ccTheme.isDark ? '#451A03' : '#FEF3C7', padding: '3px 6px', borderRadius: '4px', marginTop: '4px' }}>
                                                                    💬 Motivo: {tp.motivo}
                                                                </div>
                                                            )}
                                                        </div>
                                                    ))}
                                                </div>
                                            ) : (
                                                <div style={{
                                                    background: rightCardBg,
                                                    border: `1px solid ${rightCardBorder}`,
                                                    borderRadius: '8px',
                                                    padding: '8px 10px',
                                                    display: 'flex',
                                                    alignItems: 'center',
                                                    gap: '6px'
                                                }}>
                                                    <Calendar size={13} color={themeCardSubtext} />
                                                    <span style={{ fontSize: '0.72rem', color: themeCardSubtext, fontWeight: 600 }}>
                                                        📅 Turnos Próximos: <strong style={{ color: themeCardText }}>Sin turnos pendientes agendados</strong>
                                                    </span>
                                                </div>
                                            )}

                                            {/* SECCIÓN 2: CONSULTAS MÉDICAS, GUARDIA & EVOLUCIÓN CLÍNICA */}
                                            {patientHistory.consultas && patientHistory.consultas.length > 0 && (
                                                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                                    <div style={{ fontSize: '0.72rem', fontWeight: 800, color: themeCardText, display: 'flex', alignItems: 'center', gap: '4px' }}>
                                                        <span>🩺 CONSULTAS MÉDICAS & GUARDIA ({patientHistory.consultas.length})</span>
                                                    </div>
                                                    {patientHistory.consultas.slice(0, 10).map((con, idx) => (
                                                        <div key={idx} style={{ background: rightCardBg, border: `1px solid ${rightCardBorder}`, borderRadius: '8px', padding: '8px 10px' }}>
                                                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                                                                <div style={{ fontSize: '0.78rem', fontWeight: 800, color: themeCardText }}>
                                                                    {con.visita_especialidad || con.agenda || 'Consulta Médica'}
                                                                </div>
                                                                <span style={{
                                                                    fontSize: '0.65rem', fontWeight: 700, padding: '1px 6px', borderRadius: '4px',
                                                                    background: con.asistencia === 'Presente' ? (ccTheme.isDark ? '#064E3B' : '#ECFDF5') : (ccTheme.isDark ? '#1E293B' : '#F1F5F9'),
                                                                    color: con.asistencia === 'Presente' ? (ccTheme.isDark ? '#6EE7B7' : '#047857') : themeCardSubtext
                                                                }}>
                                                                    {con.asistencia || 'Atendido'}
                                                                </span>
                                                            </div>
                                                            {con.medico && (
                                                                <div style={{ fontSize: '0.74rem', color: ccTheme.accentColor || '#0369A1', fontWeight: 700, marginTop: '2px' }}>
                                                                    👨‍⚕️ {con.medico}
                                                                </div>
                                                            )}
                                                            <div style={{ fontSize: '0.7rem', color: themeCardSubtext, fontWeight: 600, marginTop: '1px' }}>
                                                                {con.agenda ? `${con.agenda} • ` : ''}{con.tipo_visita || 'Visita'} {con.centro ? `• ${con.centro}` : ''}
                                                            </div>
                                                            <div style={{ fontSize: '0.68rem', color: themeCardSubtext, marginTop: '3px' }}>
                                                                📅 Fecha: <strong style={{ color: themeCardText }}>{con.fecha_visita || 'S/F'}</strong> {con.hora_visita ? `(${con.hora_visita.slice(0, 5)} hs)` : ''}
                                                            </div>
                                                            {con.diagnostico && (
                                                                <div style={{
                                                                    fontSize: '0.68rem', fontWeight: 700,
                                                                    color: ccTheme.isDark ? '#93C5FD' : '#1E40AF',
                                                                    background: ccTheme.isDark ? '#1E3A5F' : '#EFF6FF',
                                                                    border: `1px solid ${ccTheme.isDark ? '#1D4ED8' : '#BFDBFE'}`,
                                                                    padding: '3px 6px', borderRadius: '4px', marginTop: '4px'
                                                                }}>
                                                                    🏷️ Diagnóstico: {con.diagnostico}
                                                                </div>
                                                            )}
                                                            {con.motivo && (
                                                                <div style={{
                                                                    marginTop: '6px',
                                                                    background: ccTheme.leftSidebarHeaderBg || (ccTheme.isDark ? '#1E293B' : '#F8FAFC'),
                                                                    border: `1px solid ${rightCardBorder}`,
                                                                    borderRadius: '6px', padding: '6px 8px'
                                                                }}>
                                                                    <div style={{ fontSize: '0.64rem', fontWeight: 800, color: themeCardSubtext, textTransform: 'uppercase', display: 'flex', alignItems: 'center', gap: '4px' }}>
                                                                        <span>📋 Síntomas / Formulario Médico</span>
                                                                        {con.formulario && <span style={{ color: ccTheme.accentColor || '#0284C7', fontWeight: 600 }}>({con.formulario})</span>}
                                                                    </div>
                                                                    <div style={{ fontSize: '0.72rem', color: themeCardText, whiteSpace: 'pre-line', marginTop: '3px', lineHeight: 1.35 }}>
                                                                        {con.motivo}
                                                                    </div>
                                                                </div>
                                                            )}
                                                            {con.cliente && (
                                                                <div style={{ fontSize: '0.66rem', color: themeCardSubtext, marginTop: '4px', background: ccTheme.leftSidebarHeaderBg || (ccTheme.isDark ? '#1E293B' : '#F8FAFC'), padding: '2px 6px', borderRadius: '4px' }}>
                                                                    🏥 Cobertura: <strong style={{ color: themeCardText }}>{con.cliente}</strong>
                                                                </div>
                                                            )}
                                                        </div>
                                                    ))}
                                                </div>
                                            )}

                                            {/* Listado de Cirugías Recientes */}
                                            {patientHistory.cirugias && patientHistory.cirugias.length > 0 && (
                                                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                                    <div style={{ fontSize: '0.72rem', fontWeight: 800, color: themeCardText }}>
                                                        🔪 CIRUGÍAS REGISTRADAS ({patientHistory.cirugias.length})
                                                    </div>
                                                    {patientHistory.cirugias.slice(0, 3).map((cir, idx) => (
                                                        <div key={idx} style={{ background: rightCardBg, border: `1px solid ${rightCardBorder}`, borderRadius: '8px', padding: '8px 10px' }}>
                                                            <div style={{ fontSize: '0.78rem', fontWeight: 700, color: themeCardText }}>
                                                                {cir.modulo || 'Procedimiento Quirúrgico'}
                                                            </div>
                                                            <div style={{ fontSize: '0.7rem', color: ccTheme.accentColor || '#0284C7', marginTop: '2px' }}>
                                                                Dr/a. {cir.medico || 'No especificado'} • {cir.fecha_cirugia || 'Fecha pendiente'}
                                                            </div>
                                                            <div style={{ fontSize: '0.68rem', color: themeCardSubtext, marginTop: '2px' }}>
                                                                Estado: <strong style={{ color: themeCardText }}>{cir.status || 'Programada'}</strong>
                                                            </div>
                                                        </div>
                                                    ))}
                                                </div>
                                            )}

                                            {/* Listado de Admisiones */}
                                            {patientHistory.altas && patientHistory.altas.length > 0 && (
                                                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                                    <div style={{ fontSize: '0.72rem', fontWeight: 800, color: themeCardText }}>
                                                        🛏️ ESTANCIAS / INTERNACIONES ({patientHistory.altas.length})
                                                    </div>
                                                    {patientHistory.altas.slice(0, 3).map((adm, idx) => (
                                                        <div key={idx} style={{ background: rightCardBg, border: `1px solid ${rightCardBorder}`, borderRadius: '8px', padding: '8px 10px' }}>
                                                            <div style={{ fontSize: '0.78rem', fontWeight: 700, color: themeCardText }}>
                                                                {adm.especialidad || adm.servicio || 'Internación'}
                                                            </div>
                                                            <div style={{ fontSize: '0.7rem', color: themeCardSubtext, marginTop: '2px' }}>
                                                                Ingreso: {adm.fecha_ingreso ? new Date(adm.fecha_ingreso).toLocaleDateString('es-AR') : 'S/D'}
                                                                {adm.fecha_alta ? ` • Alta: ${new Date(adm.fecha_alta).toLocaleDateString('es-AR')}` : ' (Activo)'}
                                                            </div>
                                                        </div>
                                                    ))}
                                                </div>
                                            )}
                                        </div>
                                    ) : (
                                        <div style={{ fontSize: '0.74rem', color: themeCardSubtext, background: rightCardBg, padding: '14px', borderRadius: '8px', border: `1px solid ${rightCardBorder}`, lineHeight: 1.4 }}>
                                            💡 No se encontraron antecedentes para esta persona. Asegúrate de verificar y guardar el DNI del paciente en la pestaña <strong style={{ color: themeCardText }}>Ficha CRM</strong> para consultar su historial completo en el Sanatorio.
                                        </div>
                                    )}
                                </div>
                            )}

                            {/* TAB 3: PARÁMETROS Y HONORARIOS DE MÉDICOS SALUS */}
                            {activeDetailTab === 'prestadores' && (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                                    <div style={{ fontSize: '0.74rem', fontWeight: 800, color: themeCardText, textTransform: 'uppercase' }}>
                                        Consultar Parámetros de Prestador
                                    </div>

                                    <div style={{ position: 'relative' }}>
                                        <input
                                            type="text"
                                            placeholder="Buscar por médico o especialidad..."
                                            value={doctorQuery}
                                            onChange={(e) => setDoctorQuery(e.target.value)}
                                            style={{
                                                width: '100%', padding: '8px 12px 8px 30px',
                                                borderRadius: '8px', border: `1px solid ${rightCardBorder}`,
                                                fontSize: '0.8rem', outline: 'none',
                                                background: rightCardBg, color: themeCardText
                                            }}
                                        />
                                        <Search size={14} color={themeCardSubtext} style={{ position: 'absolute', left: '10px', top: '10px' }} />
                                    </div>

                                    {isSearchingDoctor && (
                                        <div style={{ fontSize: '0.72rem', color: themeCardSubtext, textAlign: 'center', padding: '10px' }}>
                                            Buscando en SALUS...
                                        </div>
                                    )}

                                    {doctorResults.length > 0 ? (
                                        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '420px', overflowY: 'auto' }}>
                                            {doctorResults.map((doc) => (
                                                <div key={doc.id} style={{
                                                    background: rightCardBg, border: `1px solid ${rightCardBorder}`, borderRadius: '8px', padding: '10px'
                                                }}>
                                                    <div style={{ fontWeight: 800, fontSize: '0.82rem', color: themeCardText }}>
                                                        {doc.profesional_nombre}
                                                    </div>
                                                    <div style={{ fontSize: '0.72rem', color: ccTheme.accentColor || '#0284C7', fontWeight: 600 }}>
                                                        {doc.especialidad || 'Consulta Médica'}
                                                    </div>

                                                    {doc.consultorio_actual && (
                                                        <div style={{ marginTop: '4px', fontSize: '0.72rem', fontWeight: 700, color: ccTheme.isDark ? '#34D399' : '#059669' }}>
                                                            📍 {doc.consultorio_actual}
                                                        </div>
                                                    )}

                                                    {doc.condiciones_consulta && (
                                                        <div style={{
                                                            marginTop: '6px', fontSize: '0.7rem', color: themeCardSubtext,
                                                            background: ccTheme.leftSidebarHeaderBg || (ccTheme.isDark ? '#1E293B' : '#FFFFFF'),
                                                            padding: '6px 8px', borderRadius: '6px',
                                                            border: `1px solid ${rightCardBorder}`, whiteSpace: 'pre-line'
                                                        }}>
                                                            {doc.condiciones_consulta}
                                                        </div>
                                                    )}
                                                </div>
                                            ))}
                                        </div>
                                    ) : doctorQuery.length >= 2 && !isSearchingDoctor ? (
                                        <div style={{ fontSize: '0.72rem', color: themeCardSubtext, textAlign: 'center', padding: '14px' }}>
                                            No se encontraron prestadores con ese criterio.
                                        </div>
                                    ) : (
                                        <div style={{ fontSize: '0.72rem', color: themeCardSubtext, background: rightCardBg, padding: '10px', borderRadius: '8px', border: `1px solid ${rightCardBorder}` }}>
                                            💡 Escribe el apellido del médico (ej: <em>Marquez</em>, <em>Gomez</em>, <em>Borrego</em>) para ver sus honorarios particulares, plus de coseguro, alias de Mercado Pago y consultorio activo.
                                        </div>
                                    )}
                                </div>
                            )}
                        </>
                    )}
                </div>
            </div>

            {/* MODAL PARA FINALIZAR ATENCIÓN / CERRAR CONVERSACIÓN */}
            {closeModalOpen && (
                <div style={{
                    position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
                    background: 'rgba(15, 23, 42, 0.55)', backdropFilter: 'blur(3px)',
                    zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px'
                }}>
                    <div style={{
                        background: '#FFFFFF', borderRadius: '16px', maxWidth: '440px', width: '100%',
                        padding: '24px', boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.2)', border: '1px solid #E2E8F0'
                    }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 800, fontSize: '1.05rem', color: '#0F172A' }}>
                                <CheckCircle2 size={20} color="#059669" />
                                Finalizar Atención
                            </div>
                            <button
                                onClick={() => setCloseModalOpen(false)}
                                style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: '#94A3B8' }}
                            >
                                <X size={18} />
                            </button>
                        </div>

                        <p style={{ fontSize: '0.82rem', color: '#64748B', margin: '0 0 14px 0', lineHeight: 1.45 }}>
                            Estás a punto de finalizar la conversación con <strong>{selectedChat?.contactName || 'el contacto'}</strong>.
                            La conversación pasará a <strong>Archivadas</strong> y se reactivará el bot automático para futuros mensajes.
                        </p>

                        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginBottom: '14px' }}>
                            <label style={{ fontSize: '0.72rem', fontWeight: 700, color: '#334155' }}>MOTIVO DE RESOLUCIÓN</label>
                            <select
                                value={resolutionReason}
                                onChange={(e) => setResolutionReason(e.target.value)}
                                style={{
                                    padding: '9px 12px', borderRadius: '8px', border: '1px solid #CBD5E1',
                                    fontSize: '0.84rem', outline: 'none', background: '#FFFFFF', color: '#0F172A'
                                }}
                            >
                                <option value="Turno Coordinado">✅ Turno Coordinado / Otorgado</option>
                                <option value="Turno Online Reprogramado">🔄 Turno Online Reprogramado</option>
                                <option value="Estudio / Autorización Tramitada">📋 Autorización / Estudio Tramitado</option>
                                <option value="Auto-gestión Bot Completa">🤖 Auto-gestión Bot Completa / Resuelta</option>
                                <option value="Consulta Informativa Resuelta">ℹ️ Consulta Informativa Resuelta</option>
                                <option value="Consulta Fuera de Alcance">🚫 Consulta Fuera de Alcance / No Aplica</option>
                                <option value="Derivado a Guardia / Sector">🏥 Derivado a Guardia / Sector Específico</option>
                                <option value="Cancelación / Reprogramación Confirmada">🗓️ Cancelación / Reprogramación Confirmada</option>
                                <option value="Paciente No Responde">⏳ Paciente No Responde</option>
                                <option value="Otro / Aclaración en Nota">📝 Otro / Ver Notas Internas</option>
                            </select>
                        </div>

                        {/* TOGGLE ENVIAR MENSAJE DE DESPEDIDA / CIERRE SILENCIOSO */}
                        <label style={{
                            display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer',
                            fontSize: '0.80rem', fontWeight: 600, color: '#334155', margin: '4px 0 14px 0',
                            userSelect: 'none'
                        }}>
                            <input
                                type="checkbox"
                                checked={sendFarewellMessage}
                                onChange={(e) => setSendFarewellMessage(e.target.checked)}
                                style={{ width: '16px', height: '16px', accentColor: '#059669', cursor: 'pointer' }}
                            />
                            <span>Enviar mensaje de despedida y encuesta 5⭐ vía WhatsApp</span>
                        </label>

                        {/* PREVIEW DEL MENSAJE DE CIERRE OFICIAL O AVISO DE CIERRE SILENCIOSO */}
                        {sendFarewellMessage ? (
                            <div style={{
                                background: '#F0FDF4', border: '1px solid #BBF7D0', borderRadius: '10px',
                                padding: '10px 12px', marginBottom: '18px', textAlign: 'left'
                            }}>
                                <div style={{ fontSize: '0.7rem', fontWeight: 800, color: '#15803D', textTransform: 'uppercase', marginBottom: '4px', display: 'flex', alignItems: 'center', gap: '5px' }}>
                                    <span>⭐ Mensaje que recibirá el paciente vía WhatsApp:</span>
                                </div>
                                <div style={{ fontSize: '0.75rem', color: '#166534', whiteSpace: 'pre-line', lineHeight: 1.35, fontStyle: 'italic' }}>
                                    {FINAL_ATTENTION_MESSAGE}
                                </div>
                            </div>
                        ) : (
                            <div style={{
                                background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: '10px',
                                padding: '10px 12px', marginBottom: '18px', textAlign: 'left',
                                display: 'flex', alignItems: 'center', gap: '8px', color: '#64748B', fontSize: '0.75rem'
                            }}>
                                <AlertCircle size={16} color="#94A3B8" />
                                <span><strong>Cierre directo / silencioso:</strong> Se archivará la charla y reactivará el bot sin enviar ningún mensaje de WhatsApp al paciente.</span>
                            </div>
                        )}

                        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
                            <button
                                type="button"
                                onClick={() => setCloseModalOpen(false)}
                                style={{
                                    padding: '8px 16px', borderRadius: '8px', border: '1px solid #CBD5E1',
                                    background: '#FFFFFF', color: '#64748B', fontSize: '0.82rem', fontWeight: 600,
                                    cursor: 'pointer'
                                }}
                            >
                                Volver
                            </button>
                            <button
                                type="button"
                                onClick={handleConfirmClose}
                                disabled={isClosingChat}
                                style={{
                                    padding: '8px 18px', borderRadius: '8px', border: 'none',
                                    background: '#059669', color: '#FFFFFF', fontSize: '0.82rem', fontWeight: 700,
                                    cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px'
                                }}
                            >
                                <CheckCircle2 size={15} /> {isClosingChat ? 'Finalizando y enviando...' : 'Finalizar y Enviar Cierre'}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* MODAL PARA FINALIZACIÓN MASIVA SILENCIOSA (SIN MENSAJES DE WHATSAPP) */}
            {bulkCloseModalOpen && (
                <div style={{
                    position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
                    background: 'rgba(15, 23, 42, 0.6)', backdropFilter: 'blur(3px)',
                    zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px'
                }}>
                    <div style={{
                        background: '#FFFFFF', borderRadius: '16px', maxWidth: '480px', width: '100%',
                        padding: '24px', boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.25)', border: '1px solid #E2E8F0'
                    }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 800, fontSize: '1.05rem', color: '#0F172A' }}>
                                <CheckCircle2 size={20} color="#DC2626" />
                                Finalizar {selectedChatIds.size} {selectedChatIds.size === 1 ? 'Conversación' : 'Conversaciones'}
                            </div>
                            <button
                                onClick={() => setBulkCloseModalOpen(false)}
                                style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: '#94A3B8' }}
                            >
                                <X size={18} />
                            </button>
                        </div>

                        {/* AVISO IMPORTANTE: REGLA DE NO ENVÍO DE MENSAJES */}
                        <div style={{
                            background: '#FEF2F2',
                            border: '1.5px solid #FCA5A5',
                            borderRadius: '10px',
                            padding: '12px 14px',
                            marginBottom: '16px',
                            display: 'flex',
                            gap: '10px',
                            alignItems: 'flex-start'
                        }}>
                            <AlertTriangle size={20} color="#DC2626" style={{ flexShrink: 0, marginTop: '2px' }} />
                            <div>
                                <div style={{ fontSize: '0.78rem', fontWeight: 800, color: '#991B1B', marginBottom: '3px' }}>
                                    FINALIZACIÓN SILENCIOSA (SIN MENSAJES)
                                </div>
                                <div style={{ fontSize: '0.74rem', color: '#7F1D1D', lineHeight: 1.45 }}>
                                    Al finalizar de a muchos, <strong>NO se enviará ningún mensaje de WhatsApp a los pacientes</strong>. Las conversaciones pasarán directamente a <strong>Finalizados</strong> y el bot automático quedará reactivado para futuras consultas.
                                </div>
                            </div>
                        </div>

                        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginBottom: '14px' }}>
                            <label style={{ fontSize: '0.72rem', fontWeight: 700, color: '#334155' }}>MOTIVO DE RESOLUCIÓN</label>
                            <select
                                value={bulkResolutionReason}
                                onChange={(e) => setBulkResolutionReason(e.target.value)}
                                style={{
                                    padding: '9px 12px', borderRadius: '8px', border: '1px solid #CBD5E1',
                                    fontSize: '0.84rem', outline: 'none', background: '#FFFFFF', color: '#0F172A'
                                }}
                            >
                                <option value="Cierre masivo de cola">🧹 Cierre masivo de cola general</option>
                                <option value="Consulta Informativa Resuelta">ℹ️ Consulta Informativa Resuelta</option>
                                <option value="Paciente No Responde">⏳ Paciente No Responde</option>
                                <option value="Turno Coordinado">✅ Turno Coordinado / Otorgado</option>
                                <option value="Turno Online Reprogramado">🔄 Turno Online Reprogramado</option>
                                <option value="Estudio / Autorización Tramitada">📋 Autorización / Estudio Tramitado</option>
                                <option value="Derivado a Guardia / Sector">🏥 Derivado a Guardia / Sector Específico</option>
                                <option value="Cancelación / Reprogramación Confirmada">🗓️ Cancelación / Reprogramación Confirmada</option>
                                <option value="Otro / Trámite Administrativo">📝 Otro / Ver Notas Internas</option>
                            </select>
                        </div>

                        {/* LISTADO DE CHATS SELECCIONADOS */}
                        <div style={{ marginBottom: '18px' }}>
                            <div style={{ fontSize: '0.7rem', fontWeight: 700, color: '#64748B', marginBottom: '6px' }}>
                                PACIENTES A FINALIZAR ({selectedChatIds.size}):
                            </div>
                            <div style={{
                                maxHeight: '130px',
                                overflowY: 'auto',
                                border: '1px solid #E2E8F0',
                                borderRadius: '8px',
                                padding: '6px 10px',
                                background: '#F8FAFC',
                                display: 'flex',
                                flexDirection: 'column',
                                gap: '6px'
                            }}>
                                {Array.from(selectedChatIds).map(id => {
                                    const c = chats.find(item => item.id === id);
                                    if (!c) return null;
                                    return (
                                        <div key={id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.74rem' }}>
                                            <span style={{ fontWeight: 700, color: '#1E293B' }}>{getCleanChatName(c)}</span>
                                            <span style={{ color: '#64748B', fontSize: '0.7rem' }}>+{c.phone}</span>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>

                        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
                            <button
                                type="button"
                                onClick={() => setBulkCloseModalOpen(false)}
                                disabled={isBulkClosing}
                                style={{
                                    padding: '8px 16px', borderRadius: '8px', border: '1px solid #CBD5E1',
                                    background: '#FFFFFF', color: '#64748B', fontSize: '0.82rem', fontWeight: 600,
                                    cursor: 'pointer'
                                }}
                            >
                                Cancelar
                            </button>
                            <button
                                type="button"
                                onClick={handleConfirmBulkClose}
                                disabled={isBulkClosing}
                                style={{
                                    padding: '8px 18px', borderRadius: '8px', border: 'none',
                                    background: '#DC2626', color: '#FFFFFF', fontSize: '0.82rem', fontWeight: 700,
                                    cursor: isBulkClosing ? 'wait' : 'pointer', display: 'flex', alignItems: 'center', gap: '6px'
                                }}
                            >
                                <CheckCircle2 size={15} />
                                {isBulkClosing ? 'Finalizando silenciosamente...' : `Confirmar y Finalizar (${selectedChatIds.size})`}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* ═════════════════════════════════════════════════════════════════ */}
            {/* MODAL RESPUESTAS RÁPIDAS (EXCLUSIVO CONTACT CENTER)               */}
            {/* ═════════════════════════════════════════════════════════════════ */}
            {quickRepliesModalOpen && (
                <div style={{
                    position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, zIndex: 10000,
                    background: 'rgba(15, 23, 42, 0.45)', backdropFilter: 'blur(3px)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px'
                }} onClick={() => setQuickRepliesModalOpen(false)}>
                    <div
                        onClick={(e) => e.stopPropagation()}
                        style={{
                            background: '#FFFFFF', width: '100%', maxWidth: '640px', maxHeight: '86vh',
                            borderRadius: '16px', boxShadow: '0 20px 45px rgba(0,0,0,0.2)',
                            display: 'flex', flexDirection: 'column', overflow: 'hidden', border: '1px solid #E2E8F0'
                        }}
                    >
                        {/* Cabecera institucional con información de operadora y botón de nuevo atajo */}
                        <div style={{
                            padding: '18px 24px 14px 24px', borderBottom: '1px solid #F1F5F9',
                            display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                            background: '#F8FAFC'
                        }}>
                            <div>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                    <h2 style={{ fontSize: '1.2rem', fontWeight: 800, color: '#1E293B', margin: 0 }}>
                                        Respuestas rápidas y Atajos
                                    </h2>
                                    <span style={{
                                        fontSize: '0.68rem', fontWeight: 700, padding: '2px 8px',
                                        borderRadius: '12px', background: '#E0F2FE', color: '#0369A1'
                                    }}>
                                        Contact Center
                                    </span>
                                </div>
                                <p style={{ margin: '4px 0 0 0', fontSize: '0.74rem', color: '#64748B' }}>
                                    Operadora activa: <strong style={{ color: '#0284C7' }}>{activeAgent?.name || currentAgentId}</strong> • Las ediciones pueden ser personales o institucionales
                                </p>
                            </div>

                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                <button
                                    type="button"
                                    onClick={handleOpenNewQuickReply}
                                    style={{
                                        display: 'flex', alignItems: 'center', gap: '6px',
                                        padding: '7px 12px', borderRadius: '8px', border: 'none',
                                        background: '#0284C7', color: '#FFFFFF', fontSize: '0.76rem', fontWeight: 700,
                                        cursor: 'pointer', boxShadow: '0 1px 3px rgba(2, 132, 199, 0.3)'
                                    }}
                                >
                                    <Plus size={14} /> Nuevo atajo
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setQuickRepliesModalOpen(false)}
                                    style={{
                                        border: 'none', background: 'transparent', color: '#94A3B8',
                                        cursor: 'pointer', padding: '6px', borderRadius: '6px'
                                    }}
                                >
                                    <X size={20} />
                                </button>
                            </div>
                        </div>

                        {/* Barra de pestañas por ámbito (Todas / Solo para mí / Institucionales) */}
                        <div style={{
                            display: 'flex', gap: '6px', padding: '12px 24px 8px 24px',
                            borderBottom: '1px solid #F1F5F9', background: '#FFFFFF'
                        }}>
                            <button
                                type="button"
                                onClick={() => setQuickReplyScopeFilter('all')}
                                style={{
                                    padding: '6px 12px', borderRadius: '6px', fontSize: '0.74rem', fontWeight: 700,
                                    border: quickReplyScopeFilter === 'all' ? '1px solid #0284C7' : '1px solid #E2E8F0',
                                    background: quickReplyScopeFilter === 'all' ? '#F0F9FF' : '#FFFFFF',
                                    color: quickReplyScopeFilter === 'all' ? '#0284C7' : '#64748B',
                                    cursor: 'pointer'
                                }}
                            >
                                Todas ({filterQuickReplies('', currentAgentId, 'all').length})
                            </button>
                            <button
                                type="button"
                                onClick={() => setQuickReplyScopeFilter('me')}
                                style={{
                                    display: 'flex', alignItems: 'center', gap: '4px',
                                    padding: '6px 12px', borderRadius: '6px', fontSize: '0.74rem', fontWeight: 700,
                                    border: quickReplyScopeFilter === 'me' ? '1px solid #7C3AED' : '1px solid #E2E8F0',
                                    background: quickReplyScopeFilter === 'me' ? '#FAF5FF' : '#FFFFFF',
                                    color: quickReplyScopeFilter === 'me' ? '#7C3AED' : '#64748B',
                                    cursor: 'pointer'
                                }}
                            >
                                <User size={12} /> Solo para mí ({filterQuickReplies('', currentAgentId, 'me').length})
                            </button>
                            <button
                                type="button"
                                onClick={() => setQuickReplyScopeFilter('institutional')}
                                style={{
                                    display: 'flex', alignItems: 'center', gap: '4px',
                                    padding: '6px 12px', borderRadius: '6px', fontSize: '0.74rem', fontWeight: 700,
                                    border: quickReplyScopeFilter === 'institutional' ? '1px solid #0D9488' : '1px solid #E2E8F0',
                                    background: quickReplyScopeFilter === 'institutional' ? '#F0FDFA' : '#FFFFFF',
                                    color: quickReplyScopeFilter === 'institutional' ? '#0D9488' : '#64748B',
                                    cursor: 'pointer'
                                }}
                            >
                                <Globe size={12} /> Institucionales ({filterQuickReplies('', currentAgentId, 'institutional').length})
                            </button>
                        </div>

                        {/* Campo de búsqueda con icono */}
                        <div style={{ padding: '12px 24px 10px 24px' }}>
                            <div style={{
                                display: 'flex', alignItems: 'center', gap: '8px',
                                border: '1.5px solid #CBD5E1', borderRadius: '8px',
                                padding: '8px 12px', background: '#FFFFFF'
                            }}>
                                <Search size={16} color="#64748B" />
                                <input
                                    type="text"
                                    autoFocus
                                    placeholder="Filtrar por atajo (/rx, /dan, /bosi), título o contenido..."
                                    value={quickReplyFilter}
                                    onChange={(e) => setQuickReplyFilter(e.target.value)}
                                    style={{
                                        flex: 1, border: 'none', outline: 'none', fontSize: '0.84rem', color: '#1E293B'
                                    }}
                                />
                                {quickReplyFilter && (
                                    <button
                                        type="button"
                                        onClick={() => setQuickReplyFilter('')}
                                        style={{ border: 'none', background: 'transparent', color: '#94A3B8', cursor: 'pointer', padding: '2px' }}
                                    >
                                        <X size={14} />
                                    </button>
                                )}
                            </div>
                        </div>

                        {/* Lista scrolleable de respuestas rápidas */}
                        <div style={{ flex: 1, overflowY: 'auto', padding: '0 24px 20px 24px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
                            {filterQuickReplies(quickReplyFilter, currentAgentId, quickReplyScopeFilter).length === 0 ? (
                                <div style={{ padding: '36px 20px', textAlign: 'center', color: '#94A3B8', fontSize: '0.84rem' }}>
                                    No se encontraron atajos para este criterio de búsqueda o filtro.
                                </div>
                            ) : (
                                filterQuickReplies(quickReplyFilter, currentAgentId, quickReplyScopeFilter).map((qr) => (
                                    <div
                                        key={qr.id || qr.shortcut}
                                        style={{
                                            display: 'flex', flexDirection: 'column', gap: '6px',
                                            padding: '12px 14px', borderRadius: '10px',
                                            border: qr.isPersonal ? '1.5px solid #DDD6FE' : '1px solid #E2E8F0',
                                            background: qr.isPersonal ? '#FAF5FF' : '#FFFFFF',
                                            transition: 'all 0.15s ease'
                                        }}
                                    >
                                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                                            <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '6px' }}>
                                                <span style={{ fontSize: '0.8rem', color: '#0284C7', fontWeight: 800, background: '#E0F2FE', padding: '2px 8px', borderRadius: '6px' }}>
                                                    /{qr.shortcut}
                                                </span>
                                                <span style={{ fontWeight: 800, fontSize: '0.86rem', color: '#1E293B' }}>
                                                    {qr.title}
                                                </span>

                                                {/* Badge de ámbito */}
                                                {qr.isPersonal ? (
                                                    <span style={{
                                                        display: 'inline-flex', alignItems: 'center', gap: '3px',
                                                        fontSize: '0.64rem', fontWeight: 700, padding: '2px 6px',
                                                        borderRadius: '6px', background: '#EDE9FE', color: '#6D28D9'
                                                    }}>
                                                        <User size={10} /> Solo para mí
                                                    </span>
                                                ) : (
                                                    <span style={{
                                                        display: 'inline-flex', alignItems: 'center', gap: '3px',
                                                        fontSize: '0.64rem', fontWeight: 700, padding: '2px 6px',
                                                        borderRadius: '6px', background: '#F1F5F9', color: '#475569'
                                                    }}>
                                                        <Globe size={10} /> Institucional
                                                    </span>
                                                )}

                                                {qr.isPersonal && qr.hasGlobalFallback && (
                                                    <span style={{ fontSize: '0.64rem', color: '#7C3AED', fontWeight: 600 }}>
                                                        (Sobrescribe oficial)
                                                    </span>
                                                )}
                                            </div>

                                            {/* Botones de configuración del atajo */}
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                                <button
                                                    type="button"
                                                    onClick={() => handleOpenEditQuickReply(qr)}
                                                    title="Editar este atajo (puedes guardarlo solo para ti o para todas)"
                                                    style={{
                                                        display: 'flex', alignItems: 'center', gap: '3px',
                                                        padding: '3px 8px', borderRadius: '5px', border: '1px solid #CBD5E1',
                                                        background: '#FFFFFF', color: '#334155', fontSize: '0.68rem', fontWeight: 600,
                                                        cursor: 'pointer'
                                                    }}
                                                >
                                                    <Edit3 size={11} /> Editar
                                                </button>

                                                {qr.isPersonal && qr.hasGlobalFallback && (
                                                    <button
                                                        type="button"
                                                        onClick={() => handleResetQuickReplyAction(qr)}
                                                        title="Restablecer a la versión institucional oficial"
                                                        style={{
                                                            display: 'flex', alignItems: 'center', gap: '3px',
                                                            padding: '3px 8px', borderRadius: '5px', border: '1px solid #E2E8F0',
                                                            background: '#FFFFFF', color: '#7C3AED', fontSize: '0.68rem', fontWeight: 600,
                                                            cursor: 'pointer'
                                                        }}
                                                    >
                                                        <RotateCw size={11} /> Restablecer
                                                    </button>
                                                )}

                                                <button
                                                    type="button"
                                                    onClick={() => handleDeleteQuickReplyAction(qr)}
                                                    title="Eliminar esta plantilla"
                                                    style={{
                                                        display: 'flex', alignItems: 'center', gap: '3px',
                                                        padding: '3px 8px', borderRadius: '5px', border: '1px solid #FCA5A5',
                                                        background: '#FEF2F2', color: '#DC2626', fontSize: '0.68rem', fontWeight: 600,
                                                        cursor: 'pointer'
                                                    }}
                                                >
                                                    <Trash2 size={11} /> Eliminar
                                                </button>
                                            </div>
                                        </div>

                                        <p style={{
                                            margin: '4px 0 0 0', fontSize: '0.78rem', color: '#475569',
                                            lineHeight: 1.45, whiteSpace: 'pre-line'
                                        }}>
                                            {qr.content}
                                        </p>

                                        {/* Acciones para enviar al chat activo */}
                                        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '6px', marginTop: '6px' }}>
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setMessageInput(resolveQuickReplyText(qr.content));
                                                    setQuickRepliesModalOpen(false);
                                                    inputRef.current?.focus();
                                                }}
                                                style={{
                                                    padding: '5px 12px', borderRadius: '6px', border: '1px solid #CBD5E1',
                                                    background: '#FFFFFF', color: '#334155', fontSize: '0.72rem', fontWeight: 600,
                                                    cursor: 'pointer'
                                                }}
                                            >
                                                Insertar en chat
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    sendDirectMessage(resolveQuickReplyText(qr.content), isPrivateNote);
                                                    setQuickRepliesModalOpen(false);
                                                }}
                                                style={{
                                                    padding: '5px 12px', borderRadius: '6px', border: 'none',
                                                    background: '#0284C7', color: '#FFFFFF', fontSize: '0.72rem', fontWeight: 700,
                                                    cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px'
                                                }}
                                            >
                                                <Send size={11} /> Enviar directo
                                            </button>
                                        </div>
                                    </div>
                                ))
                            )}
                        </div>
                    </div>
                </div>
            )}

            {/* ═════════════════════════════════════════════════════════════════ */}
            {/* SUBMODAL EDITOR: CAMBIAR SOLO PARA MÍ vs CAMBIAR PARA TODOS       */}
            {/* ═════════════════════════════════════════════════════════════════ */}
            {editingQuickReply && (
                <div
                    style={{
                        position: 'fixed', inset: 0, zIndex: 10050,
                        background: 'rgba(15, 23, 42, 0.6)', backdropFilter: 'blur(4px)',
                        display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px'
                    }}
                    onClick={() => !isSavingQuickReply && setEditingQuickReply(null)}
                >
                    <div
                        onClick={(e) => e.stopPropagation()}
                        style={{
                            background: '#FFFFFF', width: '100%', maxWidth: '580px',
                            borderRadius: '16px', boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)',
                            display: 'flex', flexDirection: 'column', overflow: 'hidden', border: '1px solid #E2E8F0'
                        }}
                    >
                        {/* Cabecera del Editor */}
                        <div style={{
                            padding: '16px 20px', borderBottom: '1px solid #E2E8F0',
                            display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                            background: '#F8FAFC'
                        }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                <div style={{
                                    width: '34px', height: '34px', borderRadius: '8px',
                                    background: '#E0F2FE', color: '#0284C7',
                                    display: 'flex', alignItems: 'center', justifyContent: 'center'
                                }}>
                                    <Zap size={18} />
                                </div>
                                <div>
                                    <h3 style={{ margin: 0, fontSize: '0.98rem', fontWeight: 800, color: '#0F172A' }}>
                                        {editingQuickReply.isNew ? 'Crear Nuevo Atajo Rápido' : `Editar Atajo /${editingQuickReply.shortcut}`}
                                    </h3>
                                    <p style={{ margin: 0, fontSize: '0.72rem', color: '#64748B' }}>
                                        Operadora activa: <strong style={{ color: '#0284C7' }}>{activeAgent?.name || currentAgentId}</strong>
                                    </p>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => !isSavingQuickReply && setEditingQuickReply(null)}
                                style={{ border: 'none', background: 'transparent', color: '#94A3B8', cursor: 'pointer', padding: '4px' }}
                            >
                                <X size={20} />
                            </button>
                        </div>

                        {/* Formulario */}
                        <div style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '14px', maxHeight: '68vh', overflowY: 'auto' }}>
                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                                <div>
                                    <label style={{ display: 'block', fontSize: '0.74rem', fontWeight: 700, color: '#334155', marginBottom: '4px' }}>
                                        Comando / Atajo (sin espacios) *
                                    </label>
                                    <div style={{ display: 'flex', alignItems: 'center', border: '1.5px solid #CBD5E1', borderRadius: '8px', overflow: 'hidden', background: '#F8FAFC' }}>
                                        <span style={{ padding: '0 8px', color: '#0284C7', fontWeight: 800, fontSize: '0.86rem' }}>/</span>
                                        <input
                                            type="text"
                                            placeholder="ej: rx, saludo, lab"
                                            value={editingQuickReply.shortcut}
                                            onChange={(e) => setEditingQuickReply(prev => ({ ...prev, shortcut: e.target.value.replace(/^\//, '').toLowerCase().replace(/\s+/g, '') }))}
                                            style={{ flex: 1, border: 'none', background: '#FFFFFF', padding: '8px 10px', fontSize: '0.84rem', outline: 'none' }}
                                        />
                                    </div>
                                </div>

                                <div>
                                    <label style={{ display: 'block', fontSize: '0.74rem', fontWeight: 700, color: '#334155', marginBottom: '4px' }}>
                                        Título identificador *
                                    </label>
                                    <input
                                        type="text"
                                        placeholder="ej: Rayos X / Guardia Pasiva"
                                        value={editingQuickReply.title}
                                        onChange={(e) => setEditingQuickReply(prev => ({ ...prev, title: e.target.value }))}
                                        style={{ width: '100%', border: '1.5px solid #CBD5E1', borderRadius: '8px', padding: '8px 10px', fontSize: '0.84rem', outline: 'none', boxSizing: 'border-box' }}
                                    />
                                </div>
                            </div>

                            <div>
                                <label style={{ display: 'block', fontSize: '0.74rem', fontWeight: 700, color: '#334155', marginBottom: '4px' }}>
                                    Categoría
                                </label>
                                <select
                                    value={editingQuickReply.category || 'general'}
                                    onChange={(e) => setEditingQuickReply(prev => ({ ...prev, category: e.target.value }))}
                                    style={{ width: '100%', border: '1.5px solid #CBD5E1', borderRadius: '8px', padding: '8px 10px', fontSize: '0.84rem', outline: 'none', background: '#FFFFFF' }}
                                >
                                    <option value="general">General</option>
                                    <option value="saludo">Saludos de Agente</option>
                                    <option value="medicos">Médicos / Especialistas</option>
                                    <option value="estudios">Estudios y Radiología</option>
                                    <option value="laboratorio">Laboratorio / Extracciones</option>
                                    <option value="chequeo">Chequeo Preventivo</option>
                                    <option value="cierre">Cierre y Despedida</option>
                                </select>
                            </div>

                            <div>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                                    <label style={{ fontSize: '0.74rem', fontWeight: 700, color: '#334155' }}>
                                        Texto del mensaje *
                                    </label>
                                    <span style={{ fontSize: '0.68rem', color: '#64748B' }}>
                                        Variables automáticas (haz clic para insertar):
                                    </span>
                                </div>

                                {/* Chips de variables dinámicas */}
                                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '8px' }}>
                                    {[
                                        { code: '{{name}}', label: '👤 Paciente' },
                                        { code: '{{agent_name}}', label: '👩‍💼 Mi Nombre' },
                                        { code: '{{tipo_consulta}}', label: '📋 Consulta' },
                                        { code: '{{medico}}', label: '🩺 Médico' },
                                        { code: '{{sede}}', label: '🏥 Sede 1' }
                                    ].map(variable => (
                                        <button
                                            key={variable.code}
                                            type="button"
                                            onClick={() => {
                                                setEditingQuickReply(prev => ({
                                                    ...prev,
                                                    content: (prev.content ? prev.content + ' ' : '') + variable.code
                                                }));
                                            }}
                                            style={{
                                                border: '1px dashed #93C5FD', background: '#EFF6FF', color: '#1E40AF',
                                                borderRadius: '6px', padding: '3px 8px', fontSize: '0.7rem', fontWeight: 600,
                                                cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '3px'
                                            }}
                                        >
                                            <Plus size={10} /> {variable.label}
                                        </button>
                                    ))}
                                </div>

                                <textarea
                                    rows={5}
                                    placeholder="Escribe el texto de la respuesta rápida..."
                                    value={editingQuickReply.content}
                                    onChange={(e) => setEditingQuickReply(prev => ({ ...prev, content: e.target.value }))}
                                    style={{
                                        width: '100%', border: '1.5px solid #CBD5E1', borderRadius: '8px',
                                        padding: '10px', fontSize: '0.84rem', lineHeight: 1.45, outline: 'none',
                                        fontFamily: 'inherit', resize: 'vertical', boxSizing: 'border-box'
                                    }}
                                />
                            </div>

                            {/* Banner explicativo del mapeo por usuario */}
                            <div style={{
                                padding: '10px 14px', borderRadius: '10px', background: '#F8FAFC', border: '1px solid #E2E8F0',
                                fontSize: '0.73rem', color: '#475569', lineHeight: 1.4
                            }}>
                                <strong style={{ color: '#0F172A' }}>💡 ¿Cómo deseas guardar este atajo?</strong>
                                <ul style={{ margin: '4px 0 0 0', paddingLeft: '18px' }}>
                                    <li><strong>"Cambiar solo para mí":</strong> Quedará registrado únicamente en tu sesión ({activeAgent?.name || currentAgentId}). Las otras operadoras no verán tu cambio.</li>
                                    <li><strong>"Cambiar para todos":</strong> Se actualizará como respuesta oficial compartida para todo el equipo.</li>
                                </ul>
                            </div>
                        </div>

                        {/* Botones de acción principales solicitados por el usuario */}
                        <div style={{
                            padding: '14px 20px', borderTop: '1px solid #E2E8F0', background: '#F8FAFC',
                            display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '10px'
                        }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                <button
                                    type="button"
                                    disabled={isSavingQuickReply}
                                    onClick={() => setEditingQuickReply(null)}
                                    style={{
                                        padding: '8px 16px', borderRadius: '8px', border: '1px solid #CBD5E1',
                                        background: '#FFFFFF', color: '#475569', fontSize: '0.78rem', fontWeight: 600,
                                        cursor: 'pointer'
                                    }}
                                >
                                    Cancelar
                                </button>
                                {!editingQuickReply.isNew && (
                                    <button
                                        type="button"
                                        disabled={isSavingQuickReply}
                                        onClick={() => handleDeleteQuickReplyAction(editingQuickReply)}
                                        style={{
                                            display: 'inline-flex', alignItems: 'center', gap: '5px',
                                            padding: '8px 12px', borderRadius: '8px', border: '1px solid #FCA5A5',
                                            background: '#FEF2F2', color: '#DC2626', fontSize: '0.78rem', fontWeight: 700,
                                            cursor: 'pointer'
                                        }}
                                    >
                                        <Trash2 size={14} /> Eliminar
                                    </button>
                                )}
                            </div>

                            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                                {/* Botón: Cambiar solo para mí */}
                                <button
                                    type="button"
                                    disabled={isSavingQuickReply}
                                    onClick={() => handleSaveQuickReplyAction('me')}
                                    title="Guarda esta versión únicamente para tu usuario. No altera a las demás operadoras."
                                    style={{
                                        padding: '8px 16px', borderRadius: '8px', border: 'none',
                                        background: '#7C3AED', color: '#FFFFFF', fontSize: '0.8rem', fontWeight: 700,
                                        cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px',
                                        boxShadow: '0 2px 6px rgba(124, 58, 237, 0.25)'
                                    }}
                                >
                                    {isSavingQuickReply ? <Loader2 size={14} className="animate-spin" /> : <User size={14} />}
                                    Cambiar solo para mí
                                </button>

                                {/* Botón: Cambiar para todos */}
                                <button
                                    type="button"
                                    disabled={isSavingQuickReply}
                                    onClick={() => handleSaveQuickReplyAction('all')}
                                    title="Actualiza la plantilla oficial para todas las operadoras del Contact Center."
                                    style={{
                                        padding: '8px 16px', borderRadius: '8px', border: 'none',
                                        background: '#0284C7', color: '#FFFFFF', fontSize: '0.8rem', fontWeight: 700,
                                        cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px',
                                        boxShadow: '0 2px 6px rgba(2, 132, 199, 0.25)'
                                    }}
                                >
                                    {isSavingQuickReply ? <Loader2 size={14} className="animate-spin" /> : <Globe size={14} />}
                                    Cambiar para todos
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* ═════════════════════════════════════════════════════════════════ */}
            {/* SUBMODAL ELIMINAR PLANTILLA: SOLO PARA MÍ vs PARA TODOS           */}
            {/* ═════════════════════════════════════════════════════════════════ */}
            {deletingQuickReply && (
                <div
                    style={{
                        position: 'fixed', inset: 0, zIndex: 10060,
                        background: 'rgba(15, 23, 42, 0.62)', backdropFilter: 'blur(4px)',
                        display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px'
                    }}
                    onClick={() => !isSavingQuickReply && setDeletingQuickReply(null)}
                >
                    <div
                        onClick={(e) => e.stopPropagation()}
                        style={{
                            background: '#FFFFFF', width: '100%', maxWidth: '470px',
                            borderRadius: '14px', boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)',
                            border: '1px solid #E2E8F0', overflow: 'hidden'
                        }}
                    >
                        <div style={{
                            padding: '16px 20px', borderBottom: '1px solid #E2E8F0',
                            background: '#FEF2F2', display: 'flex', justifyContent: 'space-between', alignItems: 'center'
                        }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                <div style={{
                                    width: '34px', height: '34px', borderRadius: '8px',
                                    background: '#FEE2E2', color: '#DC2626',
                                    display: 'flex', alignItems: 'center', justifyContent: 'center'
                                }}>
                                    <Trash2 size={18} />
                                </div>
                                <div>
                                    <h3 style={{ margin: 0, fontSize: '0.96rem', fontWeight: 800, color: '#991B1B' }}>
                                        Eliminar Plantilla /{deletingQuickReply.shortcut}
                                    </h3>
                                    <p style={{ margin: 0, fontSize: '0.73rem', color: '#7F1D1D' }}>
                                        {deletingQuickReply.title || deletingQuickReply.shortcut}
                                    </p>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => !isSavingQuickReply && setDeletingQuickReply(null)}
                                style={{ border: 'none', background: 'transparent', color: '#991B1B', cursor: 'pointer', padding: '4px' }}
                            >
                                <X size={18} />
                            </button>
                        </div>

                        <div style={{ padding: '18px 20px', fontSize: '0.82rem', color: '#334155', lineHeight: 1.5 }}>
                            {deletingQuickReply.isPersonal && !deletingQuickReply.hasGlobalFallback ? (
                                <p style={{ margin: 0 }}>
                                    ¿Confirmás eliminar tu plantilla personal <strong>/{deletingQuickReply.shortcut}</strong>?
                                </p>
                            ) : (
                                <>
                                    <p style={{ margin: '0 0 10px' }}>
                                        Elegí cómo querés eliminar la plantilla <strong>/{deletingQuickReply.shortcut}</strong>:
                                    </p>
                                    <ul style={{ margin: 0, paddingLeft: '18px', fontSize: '0.76rem', color: '#475569' }}>
                                        <li><strong>Solo para mí:</strong> deja de aparecer en tu usuario sin afectar al resto de las agentes.</li>
                                        <li><strong>Para todo el Contact Center:</strong> la elimina para todo el equipo.</li>
                                    </ul>
                                </>
                            )}
                        </div>

                        <div style={{
                            padding: '12px 20px', borderTop: '1px solid #E2E8F0', background: '#F8FAFC',
                            display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', gap: '8px'
                        }}>
                            <button
                                type="button"
                                disabled={isSavingQuickReply}
                                onClick={() => setDeletingQuickReply(null)}
                                style={{
                                    padding: '7px 14px', borderRadius: '8px', border: '1px solid #CBD5E1',
                                    background: '#FFFFFF', color: '#475569', fontSize: '0.78rem', fontWeight: 600, cursor: 'pointer'
                                }}
                            >
                                Cancelar
                            </button>

                            {deletingQuickReply.isPersonal && !deletingQuickReply.hasGlobalFallback ? (
                                <button
                                    type="button"
                                    disabled={isSavingQuickReply}
                                    onClick={() => confirmDeleteQuickReply('me')}
                                    style={{
                                        padding: '7px 16px', borderRadius: '8px', border: 'none',
                                        background: '#DC2626', color: '#FFFFFF', fontSize: '0.78rem', fontWeight: 700,
                                        cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '6px'
                                    }}
                                >
                                    <Trash2 size={14} /> {isSavingQuickReply ? 'Eliminando...' : 'Eliminar Plantilla'}
                                </button>
                            ) : (
                                <>
                                    <button
                                        type="button"
                                        disabled={isSavingQuickReply}
                                        onClick={() => confirmDeleteQuickReply('me')}
                                        style={{
                                            padding: '7px 14px', borderRadius: '8px', border: '1px solid #DDD6FE',
                                            background: '#F5F3FF', color: '#6D28D9', fontSize: '0.78rem', fontWeight: 700,
                                            cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '5px'
                                        }}
                                    >
                                        <User size={13} /> Solo para mí
                                    </button>
                                    <button
                                        type="button"
                                        disabled={isSavingQuickReply}
                                        onClick={() => confirmDeleteQuickReply('all')}
                                        style={{
                                            padding: '7px 15px', borderRadius: '8px', border: 'none',
                                            background: '#DC2626', color: '#FFFFFF', fontSize: '0.78rem', fontWeight: 700,
                                            cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '5px'
                                        }}
                                    >
                                        <Trash2 size={13} /> Para todo el equipo
                                    </button>
                                </>
                            )}
                        </div>
                    </div>
                </div>
            )}

            {/* MODAL INSTITUCIONAL: REINICIAR FLUJO DEL CHATBOT (SISTEMA SANATORIO ARGENTINO) */}
            {resetBotModalOpen && selectedChat && (
                <div
                    onClick={() => !isResettingBot && setResetBotModalOpen(false)}
                    style={{
                        position: 'fixed',
                        inset: 0,
                        backgroundColor: 'rgba(15, 23, 42, 0.55)',
                        backdropFilter: 'blur(4px)',
                        zIndex: 9999,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        padding: '16px'
                    }}
                >
                    <div
                        onClick={(e) => e.stopPropagation()}
                        style={{
                            background: '#FFFFFF',
                            borderRadius: '14px',
                            boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.15), 0 10px 10px -5px rgba(0, 0, 0, 0.05)',
                            border: '1px solid #E2E8F0',
                            width: '100%',
                            maxWidth: '460px',
                            overflow: 'hidden',
                            display: 'flex',
                            flexDirection: 'column'
                        }}
                    >
                        {/* Header */}
                        <div style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            padding: '16px 20px',
                            borderBottom: '1px solid #F1F5F9',
                            background: '#F8FAFC'
                        }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                <div style={{
                                    width: '36px',
                                    height: '36px',
                                    borderRadius: '10px',
                                    background: '#EFF6FF',
                                    border: '1px solid #BFDBFE',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    color: '#0284C7'
                                }}>
                                    <RefreshCw size={18} />
                                </div>
                                <div>
                                    <div style={{ fontSize: '0.92rem', fontWeight: 800, color: '#0F172A' }}>
                                        Reiniciar Flujo del Chatbot
                                    </div>
                                    <div style={{ fontSize: '0.72rem', color: '#64748B' }}>
                                        Sanatorio Argentino • Contact Center
                                    </div>
                                </div>
                            </div>
                            <button
                                type="button"
                                disabled={isResettingBot}
                                onClick={() => setResetBotModalOpen(false)}
                                style={{
                                    border: 'none',
                                    background: 'transparent',
                                    color: '#94A3B8',
                                    cursor: isResettingBot ? 'not-allowed' : 'pointer',
                                    padding: '4px',
                                    borderRadius: '6px'
                                }}
                            >
                                <X size={18} />
                            </button>
                        </div>

                        {/* Body */}
                        <div style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
                            {/* Tarjeta de Paciente */}
                            <div style={{
                                background: '#F8FAFC',
                                border: '1px solid #E2E8F0',
                                borderRadius: '8px',
                                padding: '10px 14px',
                                display: 'flex',
                                flexDirection: 'column',
                                gap: '2px'
                            }}>
                                <span style={{ fontSize: '0.66rem', fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>
                                    Paciente Seleccionado
                                </span>
                                <span style={{ fontSize: '0.92rem', fontWeight: 800, color: '#0F172A' }}>
                                    {selectedChat.contactName}
                                </span>
                                <span style={{ fontSize: '0.74rem', color: '#0284C7', fontWeight: 600 }}>
                                    📞 {selectedChat.phone}
                                </span>
                            </div>

                            <p style={{ margin: 0, fontSize: '0.84rem', color: '#334155', lineHeight: 1.5 }}>
                                ¿Confirmas reiniciar el flujo automatizado? El bot volverá a responder desde el saludo inicial cuando el paciente escriba un nuevo mensaje.
                            </p>

                            {/* Callout informativo */}
                            <div style={{
                                background: '#F0F9FF',
                                border: '1px solid #BAE6FD',
                                borderRadius: '8px',
                                padding: '10px 12px',
                                display: 'flex',
                                alignItems: 'flex-start',
                                gap: '8px'
                            }}>
                                <Bot size={16} color="#0284C7" style={{ marginTop: '2px', flexShrink: 0 }} />
                                <div style={{ fontSize: '0.74rem', color: '#0369A1', lineHeight: 1.4 }}>
                                    La conversación pasará a atención automática por IA y se liberará de la bandeja del operador para atender intenciones desde cero.
                                </div>
                            </div>
                        </div>

                        {/* Footer */}
                        <div style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'flex-end',
                            gap: '10px',
                            padding: '14px 20px',
                            borderTop: '1px solid #F1F5F9',
                            background: '#F8FAFC'
                        }}>
                            <button
                                type="button"
                                disabled={isResettingBot}
                                onClick={() => setResetBotModalOpen(false)}
                                style={{
                                    padding: '8px 16px',
                                    borderRadius: '8px',
                                    border: '1px solid #CBD5E1',
                                    background: '#FFFFFF',
                                    color: '#475569',
                                    fontSize: '0.82rem',
                                    fontWeight: 600,
                                    cursor: isResettingBot ? 'not-allowed' : 'pointer'
                                }}
                            >
                                Cancelar
                            </button>
                            <button
                                type="button"
                                disabled={isResettingBot}
                                onClick={handleConfirmResetBot}
                                style={{
                                    padding: '8px 18px',
                                    borderRadius: '8px',
                                    border: 'none',
                                    background: '#0284C7',
                                    color: '#FFFFFF',
                                    fontSize: '0.82rem',
                                    fontWeight: 700,
                                    cursor: isResettingBot ? 'not-allowed' : 'pointer',
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: '6px',
                                    boxShadow: '0 2px 6px rgba(2, 132, 199, 0.3)'
                                }}
                            >
                                {isResettingBot ? (
                                    <>
                                        <RefreshCw size={14} className="animate-spin" />
                                        Reiniciando...
                                    </>
                                ) : (
                                    <>
                                        <RefreshCw size={14} />
                                        Reiniciar Bot
                                    </>
                                )}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* NOTIFICACIÓN TOAST DEL SISTEMA */}
            {systemToast && (
                <div style={{
                    position: 'fixed',
                    bottom: '24px',
                    right: '24px',
                    zIndex: 10000,
                    background: '#FFFFFF',
                    border: systemToast.type === 'error' ? '1.5px solid #FCA5A5' : '1.5px solid #6EE7B7',
                    borderRadius: '10px',
                    padding: '12px 16px',
                    boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.12), 0 8px 10px -6px rgba(0, 0, 0, 0.08)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px',
                    maxWidth: '420px'
                }}>
                    {systemToast.type === 'error' ? (
                        <AlertCircle size={20} color="#DC2626" style={{ flexShrink: 0 }} />
                    ) : (
                        <CheckCircle2 size={20} color="#059669" style={{ flexShrink: 0 }} />
                    )}
                    <div style={{ fontSize: '0.8rem', fontWeight: 600, color: '#0F172A', lineHeight: 1.4 }}>
                        {systemToast.message}
                    </div>
                    <button
                        type="button"
                        onClick={() => setSystemToast(null)}
                        style={{
                            border: 'none', background: 'transparent', color: '#94A3B8', cursor: 'pointer',
                            padding: '2px', marginLeft: 'auto'
                        }}
                    >
                        <X size={14} />
                    </button>
                </div>
            )}

            {/* VISOR PROFESIONAL INTEGRADO DE DOCUMENTOS Y ÓRDENES MÉDICAS */}
            {viewerImage && (
                <div
                    style={{
                        position: 'fixed',
                        inset: 0,
                        zIndex: 99999,
                        backgroundColor: 'rgba(10, 15, 29, 0.95)',
                        backdropFilter: 'blur(14px)',
                        display: 'flex',
                        flexDirection: 'column',
                        userSelect: 'none'
                    }}
                    onClick={(e) => {
                        if (e.target === e.currentTarget) {
                            setViewerImage(null);
                        }
                    }}
                >
                    {/* BARRA SUPERIOR DE HERRAMIENTAS */}
                    <div style={{
                        height: '64px',
                        backgroundColor: 'rgba(15, 23, 42, 0.9)',
                        borderBottom: '1px solid rgba(255, 255, 255, 0.12)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '0 24px',
                        color: '#FFFFFF',
                        zIndex: 10
                    }}>
                        {/* Título e Información del Paciente */}
                        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                            <div style={{
                                width: '38px', height: '38px', borderRadius: '8px',
                                backgroundColor: viewerImage.fileType === 'pdf' ? 'rgba(239, 68, 68, 0.25)' :
                                    viewerImage.fileType === 'word' ? 'rgba(37, 99, 235, 0.25)' :
                                        viewerImage.fileType === 'excel' ? 'rgba(22, 163, 74, 0.25)' :
                                            'rgba(2, 132, 199, 0.25)',
                                border: `1px solid ${viewerImage.fileType === 'pdf' ? 'rgba(248, 113, 113, 0.4)' :
                                        viewerImage.fileType === 'word' ? 'rgba(96, 165, 250, 0.4)' :
                                            viewerImage.fileType === 'excel' ? 'rgba(74, 222, 128, 0.4)' :
                                                'rgba(56, 189, 248, 0.4)'
                                    }`,
                                display: 'flex', alignItems: 'center', justifyContent: 'center',
                                color: viewerImage.fileType === 'pdf' ? '#F87171' :
                                    viewerImage.fileType === 'word' ? '#60A5FA' :
                                        viewerImage.fileType === 'excel' ? '#4ADE80' :
                                            '#38BDF8'
                            }}>
                                {viewerImage.fileType === 'pdf' ? <FileText size={22} /> :
                                    viewerImage.fileType === 'word' ? <FileText size={22} /> :
                                        viewerImage.fileType === 'excel' ? <FileSpreadsheet size={22} /> :
                                            <FileCheck size={22} />}
                            </div>
                            <div>
                                <div style={{ fontSize: '0.9rem', fontWeight: 800, color: '#FFFFFF', display: 'flex', alignItems: 'center', gap: '8px' }}>
                                    <span>{viewerImage.filename || viewerImage.senderName || 'Documento'}</span>
                                    <span style={{
                                        fontSize: '0.68rem',
                                        fontWeight: 700,
                                        backgroundColor: viewerImage.fileType === 'pdf' ? '#DC2626' :
                                            viewerImage.fileType === 'word' ? '#2563EB' :
                                                viewerImage.fileType === 'excel' ? '#16A34A' : '#0284C7',
                                        color: '#FFFFFF',
                                        padding: '2px 8px',
                                        borderRadius: '4px',
                                        letterSpacing: '0.5px'
                                    }}>
                                        {viewerImage.ext || 'DOC'}
                                    </span>
                                    {viewerImage.dni && (
                                        <span style={{ fontSize: '0.72rem', backgroundColor: 'rgba(255,255,255,0.14)', padding: '2px 8px', borderRadius: '4px', color: '#93C5FD' }}>
                                            DNI: {viewerImage.dni}
                                        </span>
                                    )}
                                </div>
                                <div style={{ fontSize: '0.72rem', color: '#94A3B8' }}>
                                    {viewerImage.senderName ? `Paciente: ${viewerImage.senderName}` : ''} {viewerImage.caption && viewerImage.caption !== viewerImage.filename ? `• Nota: ${viewerImage.caption}` : '• Visor Profesional Integrado — Sanatorio Argentino'}
                                </div>
                            </div>
                        </div>

                        {/* Controles de Vista: Zoom para imágenes o Enlaces directos para documentos */}
                        {viewerImage.fileType === 'image' ? (
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', backgroundColor: 'rgba(30, 41, 59, 0.75)', padding: '4px 12px', borderRadius: '10px', border: '1px solid rgba(255,255,255,0.12)' }}>
                                <button
                                    type="button"
                                    onClick={() => setViewerZoom(z => Math.max(0.5, +(z - 0.25).toFixed(2)))}
                                    title="Alejar imagen (-)"
                                    style={{
                                        background: 'transparent', border: 'none', color: '#E2E8F0', cursor: 'pointer',
                                        padding: '6px', borderRadius: '6px', display: 'flex', alignItems: 'center'
                                    }}
                                >
                                    <ZoomOut size={18} />
                                </button>
                                <span style={{ fontSize: '0.8rem', fontWeight: 700, color: '#38BDF8', minWidth: '48px', textAlign: 'center' }}>
                                    {Math.round(viewerZoom * 100)}%
                                </span>
                                <button
                                    type="button"
                                    onClick={() => setViewerZoom(z => Math.min(4, +(z + 0.25).toFixed(2)))}
                                    title="Acercar imagen (+)"
                                    style={{
                                        background: 'transparent', border: 'none', color: '#E2E8F0', cursor: 'pointer',
                                        padding: '6px', borderRadius: '6px', display: 'flex', alignItems: 'center'
                                    }}
                                >
                                    <ZoomIn size={18} />
                                </button>
                                <div style={{ width: '1px', height: '18px', backgroundColor: 'rgba(255,255,255,0.2)', margin: '0 4px' }} />
                                <button
                                    type="button"
                                    onClick={() => setViewerRotation(r => (r + 90) % 360)}
                                    title="Rotar 90° (R)"
                                    style={{
                                        background: 'transparent', border: 'none', color: '#E2E8F0', cursor: 'pointer',
                                        padding: '6px 8px', borderRadius: '6px', display: 'flex', alignItems: 'center', gap: '5px',
                                        fontSize: '0.74rem'
                                    }}
                                >
                                    <RotateCw size={16} />
                                    <span style={{ fontSize: '0.74rem', color: '#CBD5E1', fontWeight: 600 }}>Rotar</span>
                                </button>
                                <button
                                    type="button"
                                    onClick={() => { setViewerZoom(1); setViewerRotation(0); }}
                                    title="Restablecer vista original"
                                    style={{
                                        background: 'transparent', border: 'none', color: '#94A3B8', cursor: 'pointer',
                                        padding: '6px', borderRadius: '6px', display: 'flex', alignItems: 'center'
                                    }}
                                >
                                    <RefreshCw size={15} />
                                </button>
                            </div>
                        ) : (
                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                <a
                                    href={viewerImage.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    style={{
                                        display: 'flex', alignItems: 'center', gap: '6px',
                                        backgroundColor: 'rgba(30, 41, 59, 0.85)',
                                        color: '#38BDF8',
                                        border: '1px solid rgba(56, 189, 248, 0.3)',
                                        padding: '6px 14px', borderRadius: '8px',
                                        fontSize: '0.76rem', fontWeight: 700, textDecoration: 'none',
                                        boxShadow: '0 2px 6px rgba(0,0,0,0.2)'
                                    }}
                                    title="Abrir archivo en pestaña nueva del navegador"
                                >
                                    <ExternalLink size={14} /> Abrir en pestaña nueva
                                </a>
                            </div>
                        )}

                        {/* Acciones: Descargar y Cerrar */}
                        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                            <button
                                type="button"
                                onClick={handleDownloadViewerImage}
                                disabled={isDownloadingImage}
                                style={{
                                    display: 'flex', alignItems: 'center', gap: '8px',
                                    backgroundColor: '#059669',
                                    color: '#FFFFFF',
                                    border: 'none',
                                    borderRadius: '8px',
                                    padding: '9px 18px',
                                    fontSize: '0.82rem',
                                    fontWeight: 700,
                                    cursor: isDownloadingImage ? 'wait' : 'pointer',
                                    transition: 'all 0.15s',
                                    boxShadow: '0 4px 14px rgba(5, 150, 105, 0.4)'
                                }}
                                title="Descargar archivo directamente a tu equipo"
                            >
                                <Download size={17} />
                                <span>{isDownloadingImage ? 'Descargando...' : 'Descargar Archivo'}</span>
                            </button>

                            <button
                                type="button"
                                onClick={() => setViewerImage(null)}
                                style={{
                                    width: '40px', height: '40px', borderRadius: '8px',
                                    backgroundColor: 'rgba(239, 68, 68, 0.15)',
                                    border: '1px solid rgba(239, 68, 68, 0.35)',
                                    color: '#F87171',
                                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                                    cursor: 'pointer', transition: 'all 0.15s'
                                }}
                                title="Cerrar visor (Esc)"
                            >
                                <X size={22} />
                            </button>
                        </div>
                    </div>

                    {/* ÁREA CENTRAL: DOCUMENTO O IMAGEN + PANEL LATERAL IA */}
                    <div style={{
                        flex: 1,
                        display: 'flex',
                        overflow: 'hidden',
                        position: 'relative'
                    }}>
                        {/* LIENZO DEL DOCUMENTO / IMAGEN */}
                        {viewerImage.fileType === 'pdf' ? (
                            <div style={{
                                flex: 1,
                                width: '100%',
                                height: '100%',
                                padding: '16px 24px',
                                display: 'flex',
                                flexDirection: 'column',
                                alignItems: 'center',
                                justifyContent: 'center',
                                boxSizing: 'border-box'
                            }}>
                                <iframe
                                    src={`${viewerImage.url}#toolbar=1&navpanes=1`}
                                    title={viewerImage.filename || 'Visor PDF'}
                                    style={{
                                        width: '100%',
                                        height: '100%',
                                        maxWidth: '1280px',
                                        border: '1px solid rgba(255, 255, 255, 0.15)',
                                        borderRadius: '8px',
                                        backgroundColor: '#FFFFFF',
                                        boxShadow: '0 25px 60px -15px rgba(0,0,0,0.85)'
                                    }}
                                />
                            </div>
                        ) : (viewerImage.fileType === 'word' || viewerImage.fileType === 'excel') ? (
                            <div style={{
                                flex: 1,
                                width: '100%',
                                height: '100%',
                                padding: '16px 24px',
                                display: 'flex',
                                flexDirection: 'column',
                                alignItems: 'center',
                                justifyContent: 'center',
                                boxSizing: 'border-box'
                            }}>
                                <iframe
                                    src={`https://view.officeapps.live.com/op/embed.aspx?src=${encodeURIComponent(viewerImage.url)}`}
                                    title={viewerImage.filename || 'Visor Office Online'}
                                    style={{
                                        width: '100%',
                                        height: '100%',
                                        maxWidth: '1280px',
                                        border: '1px solid rgba(255, 255, 255, 0.15)',
                                        borderRadius: '8px',
                                        backgroundColor: '#FFFFFF',
                                        boxShadow: '0 25px 60px -15px rgba(0,0,0,0.85)'
                                    }}
                                />
                            </div>
                        ) : (
                            <div
                                style={{
                                    flex: 1,
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    overflow: 'auto',
                                    padding: '32px',
                                    cursor: viewerZoom > 1 ? 'grab' : 'default'
                                }}
                                onWheel={(e) => {
                                    e.preventDefault();
                                    setViewerZoom(z => Math.max(0.5, Math.min(4, +(z - e.deltaY * 0.0015).toFixed(2))));
                                }}
                                onClick={(e) => {
                                    if (e.target === e.currentTarget) setViewerImage(null);
                                }}
                            >
                                <img
                                    src={viewerImage.url}
                                    alt={viewerImage.caption || 'Orden médica'}
                                    style={{
                                        maxWidth: '88%',
                                        maxHeight: '88%',
                                        objectFit: 'contain',
                                        borderRadius: '6px',
                                        boxShadow: '0 25px 60px -15px rgba(0,0,0,0.7)',
                                        transform: `scale(${viewerZoom}) rotate(${viewerRotation}deg)`,
                                        transformOrigin: 'center center',
                                        transition: 'transform 0.15s ease-out'
                                    }}
                                />
                            </div>
                        )}

                        {/* PANEL LATERAL: DATOS DE LA ORDEN IA (SI EXISTE ANÁLISIS) */}
                        {viewerImage.orderAnalysis && (
                            <div style={{
                                width: '360px',
                                backgroundColor: 'rgba(15, 23, 42, 0.94)',
                                borderLeft: '1px solid rgba(255, 255, 255, 0.12)',
                                padding: '24px',
                                display: 'flex',
                                flexDirection: 'column',
                                gap: '18px',
                                overflowY: 'auto'
                            }}>
                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#4ADE80', fontWeight: 800, fontSize: '0.86rem' }}>
                                        <Stethoscope size={20} />
                                        DATOS DE LA ORDEN (IA)
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            const textToCopy = viewerImage.orderAnalysis.raw_summary ||
                                                `Estudio a autorizar: ${viewerImage.orderAnalysis.estudio || 'No especificado'}
Solicitante: ${viewerImage.orderAnalysis.solicitante || 'No especificado'}
Matricula: ${viewerImage.orderAnalysis.matricula || 'No especificada'}
Diagnostico: ${viewerImage.orderAnalysis.diagnostico || 'No especificado'}
Fecha de solicitud: ${viewerImage.orderAnalysis.fecha_solicitud || 'No especificada'}`;
                                            navigator.clipboard.writeText(textToCopy);
                                            setCopiedViewerData(true);
                                            setTimeout(() => setCopiedViewerData(false), 2000);
                                        }}
                                        style={{
                                            display: 'flex', alignItems: 'center', gap: '5px',
                                            background: copiedViewerData ? '#15803D' : 'rgba(255, 255, 255, 0.12)',
                                            border: '1px solid rgba(255, 255, 255, 0.2)',
                                            color: '#FFFFFF',
                                            padding: '5px 10px', borderRadius: '6px',
                                            fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer',
                                            transition: 'background 0.15s'
                                        }}
                                        title="Copiar datos al portapapeles"
                                    >
                                        <Copy size={13} />
                                        <span>{copiedViewerData ? '¡Copiado!' : 'Copiar'}</span>
                                    </button>
                                </div>

                                <div style={{
                                    backgroundColor: 'rgba(30, 41, 59, 0.65)',
                                    border: '1px solid rgba(255, 255, 255, 0.08)',
                                    borderRadius: '10px',
                                    padding: '16px',
                                    display: 'grid',
                                    gap: '14px',
                                    fontSize: '0.82rem',
                                    lineHeight: 1.45
                                }}>
                                    <div>
                                        <div style={{ fontSize: '0.68rem', color: '#94A3B8', textTransform: 'uppercase', fontWeight: 700 }}>Estudio a autorizar</div>
                                        <div style={{ color: '#FFFFFF', fontWeight: 700, marginTop: '2px', fontSize: '0.9rem' }}>{viewerImage.orderAnalysis.estudio || 'No especificado'}</div>
                                    </div>
                                    <div>
                                        <div style={{ fontSize: '0.68rem', color: '#94A3B8', textTransform: 'uppercase', fontWeight: 700 }}>Médico Solicitante</div>
                                        <div style={{ color: '#FFFFFF', fontWeight: 600, marginTop: '2px' }}>{viewerImage.orderAnalysis.solicitante || 'No especificado'}</div>
                                    </div>
                                    <div>
                                        <div style={{ fontSize: '0.68rem', color: '#94A3B8', textTransform: 'uppercase', fontWeight: 700 }}>Matrícula Profesional</div>
                                        <div style={{ color: '#FFFFFF', fontWeight: 600, marginTop: '2px' }}>{viewerImage.orderAnalysis.matricula || 'No especificada'}</div>
                                    </div>
                                    <div>
                                        <div style={{ fontSize: '0.68rem', color: '#94A3B8', textTransform: 'uppercase', fontWeight: 700 }}>Diagnóstico / Motivo</div>
                                        <div style={{ color: '#FFFFFF', fontWeight: 600, marginTop: '2px' }}>{viewerImage.orderAnalysis.diagnostico || 'No especificado'}</div>
                                    </div>
                                    <div>
                                        <div style={{ fontSize: '0.68rem', color: '#94A3B8', textTransform: 'uppercase', fontWeight: 700 }}>Fecha de la Orden</div>
                                        <div style={{ color: '#FFFFFF', fontWeight: 600, marginTop: '2px' }}>{viewerImage.orderAnalysis.fecha_solicitud || 'No especificada'}</div>
                                    </div>
                                    {viewerImage.orderAnalysis.vigencia_estado && (
                                        <div style={{
                                            padding: '8px 10px',
                                            borderRadius: '6px',
                                            background: viewerImage.orderAnalysis.vigencia_estado === 'vencida' ? 'rgba(239, 68, 68, 0.2)' : 'rgba(34, 197, 94, 0.2)',
                                            border: `1px solid ${viewerImage.orderAnalysis.vigencia_estado === 'vencida' ? '#EF4444' : '#22C55E'}`,
                                            color: viewerImage.orderAnalysis.vigencia_estado === 'vencida' ? '#FCA5A5' : '#86EFAC',
                                            fontSize: '0.72rem',
                                            display: 'flex',
                                            flexDirection: 'column',
                                            gap: '6px'
                                        }}>
                                            <div style={{ fontWeight: 800 }}>{viewerImage.orderAnalysis.alerta_vigencia}</div>
                                            {viewerImage.orderAnalysis.vigencia_estado === 'vencida' && (
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        const aviso = `Estimado/a paciente, verificamos su orden médica para "${viewerImage.orderAnalysis.estudio || 'la práctica solicitada'}" pero observamos que fue emitida el ${viewerImage.orderAnalysis.fecha_solicitud} (hace ${viewerImage.orderAnalysis.dias_transcurridos || '>30'} días). Por normativa de las obras sociales, las órdenes médicas poseen una vigencia máxima de 30 días corridos para su autorización. Por favor solicite a su médico tratante la renovación o revalidación de la orden. ¡Muchas gracias!`;
                                                        navigator.clipboard.writeText(aviso);
                                                        alert('Aviso de orden vencida copiado al portapapeles. Podés pegarlo directamente en el chat.');
                                                    }}
                                                    style={{
                                                        background: '#EF4444', color: '#FFFFFF', border: 'none',
                                                        borderRadius: '4px', padding: '4px 8px', fontSize: '0.68rem',
                                                        fontWeight: 800, cursor: 'pointer', alignSelf: 'flex-start'
                                                    }}
                                                >
                                                    📋 Copiar aviso para el paciente
                                                </button>
                                            )}
                                        </div>
                                    )}
                                </div>

                                <div style={{ marginTop: 'auto', padding: '12px', borderRadius: '8px', backgroundColor: 'rgba(2, 132, 199, 0.1)', border: '1px solid rgba(2, 132, 199, 0.2)', fontSize: '0.72rem', color: '#94A3B8', lineHeight: 1.5 }}>
                                    💡 <strong style={{ color: '#38BDF8' }}>Atajos:</strong> Usá <strong style={{ color: '#FFFFFF' }}>+</strong> / <strong style={{ color: '#FFFFFF' }}>-</strong> o la rueda del ratón para hacer zoom, <strong style={{ color: '#FFFFFF' }}>R</strong> para rotar 90°, y <strong style={{ color: '#FFFFFF' }}>Esc</strong> para cerrar.
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            )}

            {/* Modal de Pase Clínico / Transferencia Segura con Nota */}
            {confirmTransferAgent && (
                <div style={{
                    position: 'fixed', inset: 0, zIndex: 100,
                    backgroundColor: 'rgba(15, 23, 42, 0.65)',
                    backdropFilter: 'blur(4px)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    padding: '16px'
                }}>
                    <div style={{
                        backgroundColor: '#FFFFFF',
                        borderRadius: '14px',
                        maxWidth: '460px',
                        width: '100%',
                        boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.2)',
                        border: '1px solid #E2E8F0',
                        overflow: 'hidden'
                    }}>
                        <div style={{
                            padding: '16px 20px',
                            background: 'linear-gradient(135deg, #0284C7 0%, #0369A1 100%)',
                            color: '#FFFFFF',
                            display: 'flex', alignItems: 'center', justifyContent: 'space-between'
                        }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 800, fontSize: '0.95rem' }}>
                                <ArrowRightLeft size={18} />
                                <span>Pase Clínico y Transferencia</span>
                            </div>
                            <button
                                type="button"
                                onClick={() => setConfirmTransferAgent(null)}
                                style={{ border: 'none', background: 'transparent', color: '#FFFFFF', cursor: 'pointer' }}
                            >
                                <X size={18} />
                            </button>
                        </div>
                        <div style={{ padding: '20px' }}>
                            <p style={{ margin: '0 0 12px', fontSize: '0.84rem', color: '#334155' }}>
                                Vas a transferir la atención del paciente <strong style={{ color: '#0284C7' }}>{getCleanChatName(selectedChat)}</strong> a la agente <strong style={{ color: confirmTransferAgent.color || '#0F2942' }}>{confirmTransferAgent.fullName || confirmTransferAgent.name}</strong>.
                            </p>
                            <label style={{ display: 'block', fontSize: '0.76rem', fontWeight: 700, color: '#475569', marginBottom: '6px' }}>
                                📋 Nota de Pase Interno (Opcional - se registra en la auditoría del chat):
                            </label>
                            <textarea
                                value={transferNote}
                                onChange={(e) => setTransferNote(e.target.value)}
                                placeholder="Ej: Paciente solicita sobreturno con Dra. Gómez por cólico renal. Ya tiene orden adjunta."
                                rows={3}
                                style={{
                                    width: '100%',
                                    borderRadius: '8px',
                                    border: '1px solid #CBD5E1',
                                    padding: '8px 12px',
                                    fontSize: '0.8rem',
                                    outline: 'none',
                                    boxSizing: 'border-box',
                                    fontFamily: 'inherit',
                                    resize: 'vertical'
                                }}
                            />
                            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '16px' }}>
                                <button
                                    type="button"
                                    onClick={() => setConfirmTransferAgent(null)}
                                    style={{
                                        padding: '8px 16px', borderRadius: '8px', border: '1px solid #CBD5E1',
                                        background: '#FFFFFF', color: '#475569', fontSize: '0.8rem', fontWeight: 700,
                                        cursor: 'pointer'
                                    }}
                                >
                                    Cancelar
                                </button>
                                <button
                                    type="button"
                                    onClick={handleConfirmTransfer}
                                    disabled={isTransferring}
                                    style={{
                                        padding: '8px 18px', borderRadius: '8px', border: 'none',
                                        background: '#0284C7', color: '#FFFFFF', fontSize: '0.8rem', fontWeight: 700,
                                        cursor: isTransferring ? 'wait' : 'pointer',
                                        display: 'flex', alignItems: 'center', gap: '6px'
                                    }}
                                >
                                    <ArrowRightLeft size={14} />
                                    {isTransferring ? 'Transfiriendo...' : 'Confirmar Pase'}
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* Modal de Reasignación con Advertencia Obligatoria (Disponible para todas las agentes) */}
            {reassignModalOpen && selectedChat && (
                <div style={{
                    position: 'fixed', inset: 0, zIndex: 110,
                    backgroundColor: 'rgba(15, 23, 42, 0.70)',
                    backdropFilter: 'blur(4px)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    padding: '16px'
                }}>
                    <div style={{
                        backgroundColor: '#FFFFFF',
                        borderRadius: '16px',
                        maxWidth: '470px',
                        width: '100%',
                        boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)',
                        border: '1px solid #E2E8F0',
                        overflow: 'hidden'
                    }}>
                        {/* Cabecera */}
                        <div style={{
                            padding: '16px 20px',
                            background: 'linear-gradient(135deg, #0284C7 0%, #0369A1 100%)',
                            color: '#FFFFFF',
                            display: 'flex', alignItems: 'center', justifyContent: 'space-between'
                        }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 800, fontSize: '0.95rem' }}>
                                <ArrowRightLeft size={18} />
                                <span>Reasignar Conversación a mí</span>
                            </div>
                            <button
                                type="button"
                                onClick={() => setReassignModalOpen(false)}
                                style={{ border: 'none', background: 'transparent', color: '#FFFFFF', cursor: 'pointer' }}
                            >
                                <X size={18} />
                            </button>
                        </div>

                        {/* Cuerpo con Advertencia Destacada */}
                        <div style={{ padding: '20px' }}>
                            <div style={{
                                background: '#FEF3C7',
                                border: '1px solid #FCD34D',
                                borderRadius: '10px',
                                padding: '12px 14px',
                                marginBottom: '16px',
                                display: 'flex',
                                alignItems: 'flex-start',
                                gap: '10px'
                            }}>
                                <AlertTriangle size={24} color="#D97706" style={{ flexShrink: 0, marginTop: '2px' }} />
                                <div style={{ fontSize: '0.8rem', color: '#92400E', lineHeight: 1.45 }}>
                                    <strong style={{ fontSize: '0.85rem' }}>¡Atención! Este chat ya tiene una agente asignada.</strong>
                                    <div style={{ marginTop: '5px' }}>
                                        Actualmente está en la bandeja de <strong style={{ color: '#B45309' }}>{assignedAgentObj?.name || selectedChat.assignedTo}</strong>.
                                        Si te asignás este chat, <strong>se le quitará inmediatamente a ella</strong> y pasará a tu nombre para que puedas responderle al paciente.
                                    </div>
                                </div>
                            </div>

                            <div style={{
                                background: '#F8FAFC',
                                border: '1px solid #E2E8F0',
                                borderRadius: '10px',
                                padding: '10px 14px',
                                marginBottom: '14px',
                                fontSize: '0.78rem',
                                color: '#475569'
                            }}>
                                <div><strong>Paciente:</strong> {getCleanChatName(selectedChat)}</div>
                                <div style={{ marginTop: '3px' }}><strong>Nueva agente responsable:</strong> <span style={{ color: activeAgent.color || '#0284C7', fontWeight: 700 }}>{activeAgent.name} (Vos)</span></div>
                                <div style={{ marginTop: '3px', fontSize: '0.72rem', color: '#64748B' }}>
                                    🔒 <em>Quedará registrada automáticamente una nota privada de auditoría en el chat.</em>
                                </div>
                            </div>

                            <label style={{ display: 'block', fontSize: '0.76rem', fontWeight: 700, color: '#475569', marginBottom: '6px' }}>
                                📝 Motivo o comentario adicional (Opcional):
                            </label>
                            <textarea
                                value={reassignNote}
                                onChange={(e) => setReassignNote(e.target.value)}
                                placeholder="Ej: Tomo el chat por solicitud de la compañera / atención de guardia..."
                                rows={2}
                                style={{
                                    width: '100%',
                                    borderRadius: '8px',
                                    border: '1px solid #CBD5E1',
                                    padding: '8px 12px',
                                    fontSize: '0.8rem',
                                    outline: 'none',
                                    boxSizing: 'border-box',
                                    fontFamily: 'inherit',
                                    resize: 'vertical'
                                }}
                            />

                            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '18px' }}>
                                <button
                                    type="button"
                                    onClick={() => setReassignModalOpen(false)}
                                    disabled={isReassigning}
                                    style={{
                                        padding: '8px 16px', borderRadius: '8px', border: '1px solid #CBD5E1',
                                        background: '#FFFFFF', color: '#475569', fontSize: '0.8rem', fontWeight: 700,
                                        cursor: 'pointer'
                                    }}
                                >
                                    Cancelar
                                </button>
                                <button
                                    type="button"
                                    onClick={handleConfirmReassignToMe}
                                    disabled={isReassigning}
                                    style={{
                                        padding: '8px 18px', borderRadius: '8px', border: 'none',
                                        background: '#0284C7', color: '#FFFFFF', fontSize: '0.8rem', fontWeight: 800,
                                        cursor: isReassigning ? 'wait' : 'pointer',
                                        display: 'flex', alignItems: 'center', gap: '6px',
                                        boxShadow: '0 4px 6px -1px rgba(2, 132, 199, 0.3)'
                                    }}
                                >
                                    {isReassigning ? (
                                        <>
                                            <Loader2 size={14} className="animate-spin" />
                                            <span>Reasignando...</span>
                                        </>
                                    ) : (
                                        <>
                                            <CheckCircle2 size={14} />
                                            <span>Aceptar y Reasignar a mí</span>
                                        </>
                                    )}
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* Modal de Pase de Guardia / Fin de Turno */}
            {handoverModalOpen && (
                <div style={{
                    position: 'fixed', inset: 0, zIndex: 110,
                    backgroundColor: 'rgba(15, 23, 42, 0.65)',
                    backdropFilter: 'blur(4px)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    padding: '16px'
                }}>
                    <div style={{
                        backgroundColor: '#FFFFFF',
                        borderRadius: '16px',
                        maxWidth: '520px',
                        width: '100%',
                        boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)',
                        border: '1px solid #E2E8F0',
                        overflow: 'hidden'
                    }}>
                        {/* Cabecera */}
                        <div style={{
                            padding: '16px 20px',
                            background: 'linear-gradient(135deg, #0284C7 0%, #0369A1 100%)',
                            color: '#FFFFFF',
                            display: 'flex', alignItems: 'center', justifyContent: 'space-between'
                        }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                <ArrowRightLeft size={20} />
                                <div>
                                    <div style={{ fontWeight: 800, fontSize: '1rem' }}>Pase de Guardia / Fin de Turno</div>
                                    <div style={{ fontSize: '0.72rem', opacity: 0.9 }}>Traspaso institucional de conversaciones activas</div>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => setHandoverModalOpen(false)}
                                disabled={isExecutingHandover}
                                style={{ background: 'transparent', border: 'none', color: '#FFFFFF', cursor: 'pointer', padding: '4px' }}
                            >
                                <X size={20} />
                            </button>
                        </div>

                        {/* Cuerpo */}
                        <div style={{ padding: '20px' }}>
                            <div style={{
                                background: '#F0F9FF',
                                border: '1px solid #BAE6FD',
                                borderRadius: '10px',
                                padding: '12px 14px',
                                marginBottom: '16px',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '10px'
                            }}>
                                <Clock size={22} color="#0284C7" style={{ flexShrink: 0 }} />
                                <div style={{ fontSize: '0.8rem', color: '#0369A1', lineHeight: 1.45 }}>
                                    Vas a realizar el traspaso de <strong>{myAssignedChats.length} conversaciones activas</strong> que tenés asignadas actualmente a nombre de <strong>{activeAgent.name}</strong>.
                                </div>
                            </div>

                            {/* Selector de Destino */}
                            <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: '#334155', marginBottom: '6px' }}>
                                🎯 Destino del Pase de Guardia:
                            </label>
                            <select
                                value={handoverTargetAgent}
                                onChange={(e) => setHandoverTargetAgent(e.target.value)}
                                style={{
                                    width: '100%',
                                    padding: '9px 12px',
                                    borderRadius: '8px',
                                    border: '1px solid #CBD5E1',
                                    fontSize: '0.82rem',
                                    fontWeight: 600,
                                    outline: 'none',
                                    marginBottom: '16px',
                                    background: '#FFFFFF',
                                    color: '#1E293B'
                                }}
                            >
                                <option value="unassign">🔓 Liberar a la Cola General (Sin Asignar - Cualquier compañera)</option>
                                <optgroup label="Asignar directamente a una compañera de guardia:">
                                    {CONTACT_CENTER_AGENTS.filter(a => a.id !== activeAgent.id).map(a => (
                                        <option key={a.id} value={a.id}>
                                            👤 {a.name} ({a.role})
                                        </option>
                                    ))}
                                </optgroup>
                            </select>

                            {/* Nota de Auditoría */}
                            <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: '#334155', marginBottom: '6px' }}>
                                📝 Nota de Pase (se registrará automáticamente como nota interna de auditoría en cada chat):
                            </label>
                            <textarea
                                value={handoverNote}
                                onChange={(e) => setHandoverNote(e.target.value)}
                                placeholder="Ej: Fin de jornada 14:00 hs. Quedan 2 pacientes esperando confirmación de turnos..."
                                rows={3}
                                style={{
                                    width: '100%',
                                    padding: '10px 12px',
                                    borderRadius: '8px',
                                    border: '1px solid #CBD5E1',
                                    fontSize: '0.8rem',
                                    outline: 'none',
                                    boxSizing: 'border-box',
                                    fontFamily: 'inherit',
                                    resize: 'vertical',
                                    marginBottom: '8px'
                                }}
                            />
                            <div style={{ fontSize: '0.7rem', color: '#64748B', marginBottom: '16px' }}>
                                🔒 <em>Esta nota es de uso interno exclusivo del Sanatorio; no se le envía al paciente por WhatsApp.</em>
                            </div>

                            {/* Resumen de Chats Involucrados */}
                            <div style={{
                                maxHeight: '110px',
                                overflowY: 'auto',
                                background: '#F8FAFC',
                                border: '1px solid #E2E8F0',
                                borderRadius: '8px',
                                padding: '8px 12px',
                                fontSize: '0.74rem',
                                color: '#475569'
                            }}>
                                <div style={{ fontWeight: 700, marginBottom: '4px', color: '#1E293B' }}>Conversaciones que se traspasarán:</div>
                                {myAssignedChats.map(c => (
                                    <div key={c.id} style={{ display: 'flex', justifyContent: 'space-between', padding: '2px 0', borderBottom: '1px dashed #E2E8F0' }}>
                                        <span>• {getCleanChatName(c)}</span>
                                        <span style={{ color: '#94A3B8' }}>{c.phone || ''}</span>
                                    </div>
                                ))}
                            </div>

                            {/* Botones de Acción */}
                            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '20px' }}>
                                <button
                                    type="button"
                                    onClick={() => setHandoverModalOpen(false)}
                                    disabled={isExecutingHandover}
                                    style={{
                                        padding: '8px 16px', borderRadius: '8px', border: '1px solid #CBD5E1',
                                        background: '#FFFFFF', color: '#475569', fontSize: '0.8rem', fontWeight: 700,
                                        cursor: 'pointer'
                                    }}
                                >
                                    Cancelar
                                </button>
                                <button
                                    type="button"
                                    onClick={handleConfirmHandover}
                                    disabled={isExecutingHandover || myAssignedChats.length === 0}
                                    style={{
                                        padding: '8px 18px', borderRadius: '8px', border: 'none',
                                        background: 'linear-gradient(135deg, #0284C7 0%, #0369A1 100%)',
                                        color: '#FFFFFF', fontSize: '0.8rem', fontWeight: 800,
                                        cursor: isExecutingHandover ? 'not-allowed' : 'pointer',
                                        display: 'flex', alignItems: 'center', gap: '6px',
                                        boxShadow: '0 2px 4px rgba(2, 132, 199, 0.3)'
                                    }}
                                >
                                    {isExecutingHandover ? (
                                        <>
                                            <RefreshCw size={14} className="animate-spin" />
                                            <span>Traspasando...</span>
                                        </>
                                    ) : (
                                        <>
                                            <CheckCircle2 size={14} />
                                            <span>Confirmar Pase de Guardia</span>
                                        </>
                                    )}
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}


            {/* Modal Exclusivo para lmarinero: Borrado de Historial y Eliminación de Contexto de IA */}
            {deleteContextModalOpen && chatTargetToDelete && isStrictLMarinero && (

                <div style={{
                    position: 'fixed', inset: 0, zIndex: 120,
                    backgroundColor: 'rgba(15, 23, 42, 0.75)',
                    backdropFilter: 'blur(5px)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    padding: '16px'
                }}>
                    <div style={{
                        backgroundColor: '#FFFFFF',
                        borderRadius: '16px',
                        maxWidth: '480px',
                        width: '100%',
                        boxShadow: '0 25px 50px -12px rgba(220, 38, 38, 0.25)',
                        border: '1px solid #FECACA',
                        overflow: 'hidden'
                    }}>
                        {/* Cabecera Peligro */}
                        <div style={{
                            padding: '16px 20px',
                            background: 'linear-gradient(135deg, #DC2626 0%, #991B1B 100%)',
                            color: '#FFFFFF',
                            display: 'flex', alignItems: 'center', justifyContent: 'space-between'
                        }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', fontWeight: 800, fontSize: '0.95rem' }}>
                                <Trash2 size={20} />
                                <div>
                                    <div>Borrar Chat y Eliminar Contexto</div>
                                    <div style={{ fontSize: '0.68rem', fontWeight: 500, opacity: 0.9 }}>Acceso Exclusivo: @lmarinero</div>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => setDeleteContextModalOpen(false)}
                                style={{ border: 'none', background: 'transparent', color: '#FFFFFF', cursor: 'pointer' }}
                            >
                                <X size={18} />
                            </button>
                        </div>

                        {/* Cuerpo */}
                        <div style={{ padding: '20px' }}>
                            <div style={{
                                background: '#FEF2F2',
                                border: '1px solid #FCA5A5',
                                borderRadius: '10px',
                                padding: '12px 14px',
                                marginBottom: '14px',
                                display: 'flex',
                                alignItems: 'flex-start',
                                gap: '10px'
                            }}>
                                <AlertTriangle size={20} color="#DC2626" style={{ flexShrink: 0, marginTop: '2px' }} />
                                <div style={{ fontSize: '0.78rem', color: '#991B1B', lineHeight: 1.4 }}>
                                    <strong>¡Acción destructiva e irreversible!</strong>
                                    <div style={{ marginTop: '4px' }}>
                                        Se eliminarán <strong>todos los mensajes de WhatsApp</strong> y se reseteará por completo el <strong>contexto acumulado de la IA</strong> (resumen clínico, variables de triage, memoria previa y asignación).
                                    </div>
                                </div>
                            </div>

                            <div style={{
                                background: '#F8FAFC',
                                border: '1px solid #E2E8F0',
                                borderRadius: '10px',
                                padding: '12px 14px',
                                marginBottom: '16px'
                            }}>
                                <div style={{ fontSize: '0.72rem', color: '#64748B', fontWeight: 700, textTransform: 'uppercase', marginBottom: '4px' }}>
                                    Detalle de la Conversación:
                                </div>
                                <div style={{ fontSize: '0.86rem', fontWeight: 800, color: '#0F172A' }}>
                                    {getCleanChatName(chatTargetToDelete)}
                                </div>
                                <div style={{ fontSize: '0.78rem', color: '#0284C7', fontWeight: 700, marginTop: '2px' }}>
                                    Teléfono: +{chatTargetToDelete.phone}
                                </div>
                                {chatTargetToDelete.customFields?.dni && chatTargetToDelete.customFields?.dni !== 'A verificar' && (
                                    <div style={{ fontSize: '0.74rem', color: '#475569', marginTop: '2px' }}>
                                        DNI: {chatTargetToDelete.customFields.dni}
                                    </div>
                                )}
                            </div>

                            <p style={{ margin: '0 0 16px', fontSize: '0.78rem', color: '#475569', lineHeight: 1.4 }}>
                                Cuando este paciente vuelva a escribir, ingresará como una conversación completamente nueva desde el menú inicial de autogestión sin historial contaminado.
                            </p>

                            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
                                <button
                                    type="button"
                                    onClick={() => setDeleteContextModalOpen(false)}
                                    disabled={isDeletingChatContext}
                                    style={{
                                        padding: '8px 16px', borderRadius: '8px', border: '1px solid #CBD5E1',
                                        background: '#FFFFFF', color: '#475569', fontSize: '0.8rem', fontWeight: 700,
                                        cursor: 'pointer'
                                    }}
                                >
                                    Cancelar
                                </button>
                                <button
                                    type="button"
                                    onClick={handleConfirmDeleteChatContext}
                                    disabled={isDeletingChatContext}
                                    style={{
                                        padding: '8px 18px', borderRadius: '8px', border: 'none',
                                        background: '#DC2626', color: '#FFFFFF', fontSize: '0.8rem', fontWeight: 800,
                                        cursor: isDeletingChatContext ? 'wait' : 'pointer',
                                        display: 'flex', alignItems: 'center', gap: '6px',
                                        boxShadow: '0 4px 6px -1px rgba(220, 38, 38, 0.3)'
                                    }}
                                >
                                    {isDeletingChatContext ? (
                                        <>
                                            <Loader2 size={14} className="animate-spin" />
                                            <span>Eliminando...</span>
                                        </>
                                    ) : (
                                        <>
                                            <Trash2 size={14} />
                                            <span>Sí, borrar chat y contexto</span>
                                        </>
                                    )}
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* Modal de Envío de Plantillas Oficiales de Meta (WhatsApp Business) */}
            {templateModalOpen && (
                <div style={{
                    position: 'fixed', inset: 0, zIndex: 120,
                    backgroundColor: 'rgba(15, 23, 42, 0.65)',
                    backdropFilter: 'blur(4px)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    padding: '16px'
                }}>
                    <div style={{
                        backgroundColor: '#FFFFFF',
                        borderRadius: '16px',
                        maxWidth: '560px',
                        width: '100%',
                        boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)',
                        border: '1px solid #E2E8F0',
                        overflow: 'hidden',
                        display: 'flex',
                        flexDirection: 'column'
                    }}>
                        {/* Cabecera */}
                        <div style={{
                            padding: '16px 20px',
                            background: 'linear-gradient(135deg, #0284C7 0%, #0369A1 100%)',
                            color: '#FFFFFF',
                            display: 'flex', alignItems: 'center', justifyContent: 'space-between'
                        }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                <div style={{
                                    width: '36px', height: '36px', borderRadius: '10px',
                                    background: 'rgba(255, 255, 255, 0.2)',
                                    display: 'flex', alignItems: 'center', justifyContent: 'center'
                                }}>
                                    <LayoutTemplate size={20} color="#FFFFFF" />
                                </div>
                                <div>
                                    <div style={{ fontWeight: 800, fontSize: '0.98rem' }}>Plantillas Oficiales de WhatsApp (Meta)</div>
                                    <div style={{ fontSize: '0.72rem', opacity: 0.9 }}>
                                        {is24hWindowExpired
                                            ? 'Ventana de 24hs expirada • Inicio obligatorio con plantilla'
                                            : 'Inicio institucional de conversación con plantilla aprobada'}
                                    </div>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => setTemplateModalOpen(false)}
                                disabled={sendingTemplate}
                                style={{ background: 'transparent', border: 'none', color: '#FFFFFF', cursor: 'pointer', padding: '4px' }}
                            >
                                <X size={20} />
                            </button>
                        </div>

                        {/* Cuerpo */}
                        <div style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '14px', maxHeight: '75vh', overflowY: 'auto' }}>
                            {/* Alerta de Estado 24h */}
                            <div style={{
                                background: is24hWindowExpired ? '#FFFBEB' : '#F0FDF4',
                                border: is24hWindowExpired ? '1px solid #FCD34D' : '1px solid #BBF7D0',
                                borderRadius: '10px',
                                padding: '10px 14px',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '10px'
                            }}>
                                {is24hWindowExpired ? (
                                    <>
                                        <Clock size={20} color="#D97706" style={{ flexShrink: 0 }} />
                                        <div style={{ fontSize: '0.78rem', color: '#92400E', lineHeight: 1.4 }}>
                                            <strong>Ventana de 24 horas expirada:</strong> Según las políticas de Meta, no es posible enviar texto libre directo hasta que el paciente responda a esta plantilla aprobada.
                                        </div>
                                    </>
                                ) : (
                                    <>
                                        <CheckCircle2 size={20} color="#16A34A" style={{ flexShrink: 0 }} />
                                        <div style={{ fontSize: '0.78rem', color: '#166534', lineHeight: 1.4 }}>
                                            <strong>Ventana de 24 horas activa:</strong> Puedes usar esta plantilla institucional para presentarte o reanudar el contacto formal con el paciente.
                                        </div>
                                    </>
                                )}
                            </div>

                            {/* Selector de Plantilla */}
                            <div>
                                <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: '#334155', marginBottom: '6px' }}>
                                    📋 Seleccionar Plantilla Aprobada:
                                </label>
                                {metaTemplates.length > 1 ? (
                                    <select
                                        value={selectedTemplate?.name || ''}
                                        onChange={(e) => {
                                            const found = metaTemplates.find(t => t.name === e.target.value);
                                            if (found) setSelectedTemplate(found);
                                        }}
                                        style={{
                                            width: '100%',
                                            padding: '9px 12px',
                                            borderRadius: '8px',
                                            border: '1.5px solid #CBD5E1',
                                            fontSize: '0.82rem',
                                            fontWeight: 700,
                                            color: '#0F172A',
                                            background: '#F8FAFC',
                                            outline: 'none'
                                        }}
                                    >
                                        {metaTemplates.map(t => (
                                            <option key={t.id || t.name} value={t.name}>
                                                {t.name} ({t.category || 'UTILIDAD'} - {t.language || 'es_AR'})
                                            </option>
                                        ))}
                                    </select>
                                ) : (
                                    <div style={{
                                        padding: '9px 12px',
                                        borderRadius: '8px',
                                        background: '#F8FAFC',
                                        border: '1px solid #E2E8F0',
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'space-between'
                                    }}>
                                        <span style={{ fontSize: '0.84rem', fontWeight: 800, color: '#0284C7' }}>
                                            {selectedTemplate?.name || 'ojonoscobran'}
                                        </span>
                                        <span style={{
                                            fontSize: '0.68rem', fontWeight: 800, color: '#16A34A',
                                            background: '#DCFCE7', padding: '2px 8px', borderRadius: '9999px',
                                            display: 'flex', alignItems: 'center', gap: '4px'
                                        }}>
                                            <CheckCircle2 size={12} /> Aprobada ({selectedTemplate?.language || 'es_AR'})
                                        </span>
                                    </div>
                                )}
                            </div>

                            {/* Inputs dinámicos de Variables {{1}}..{{N}} */}
                            {selectedTemplateMeta.paramCount > 0 ? (
                                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', maxHeight: '240px', overflowY: 'auto', paddingRight: '2px' }}>
                                    {Array.from({ length: selectedTemplateMeta.paramCount }, (_, idx) => {
                                        const label = idx === 0
                                            ? 'Variable {{1}} (Paciente):'
                                            : (idx === 1 && selectedTemplateMeta.isAgentVar2)
                                                ? 'Variable {{2}} (Agente):'
                                                : `Variable {{${idx + 1}}}:`;
                                        const placeholder = selectedTemplateMeta.examples[idx] || (idx === 0 ? 'Nombre del paciente' : `Valor para {{${idx + 1}}}`);
                                        return (
                                            <div key={idx} style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                                                <label style={{ fontSize: '0.74rem', fontWeight: 800, color: '#475569', display: 'flex', alignItems: 'center', gap: '4px' }}>
                                                    {idx === 0 ? <User size={13} color="#0284C7" /> : <ShieldCheck size={13} color={activeAgent.color || '#0284C7'} />}
                                                    {label}
                                                </label>
                                                <input
                                                    type="text"
                                                    value={templateVars[idx] || ''}
                                                    onChange={(e) => {
                                                        const val = e.target.value;
                                                        setTemplateVars(prev => {
                                                            const copy = [...prev];
                                                            copy[idx] = val;
                                                            return copy;
                                                        });
                                                    }}
                                                    placeholder={placeholder}
                                                    style={{
                                                        padding: '8px 10px',
                                                        borderRadius: '8px',
                                                        border: '1.5px solid #CBD5E1',
                                                        fontSize: '0.82rem',
                                                        fontWeight: 700,
                                                        color: '#0F172A',
                                                        background: '#F8FAFC',
                                                        outline: 'none'
                                                    }}
                                                />
                                            </div>
                                        );
                                    })}
                                </div>
                            ) : (
                                <div style={{ fontSize: '0.76rem', color: '#475569', background: '#F8FAFC', padding: '9px 12px', borderRadius: '8px', border: '1px solid #E2E8F0' }}>
                                    Esta plantilla no requiere variables dinámicas.
                                </div>
                            )}

                            {/* Vista Previa WhatsApp */}
                            <div style={{
                                background: '#EFEAE2',
                                borderRadius: '10px',
                                padding: '12px 14px',
                                border: '1px solid #D1D5DB'
                            }}>
                                <div style={{ fontSize: '0.67rem', fontWeight: 800, color: '#6B7280', textTransform: 'uppercase', marginBottom: '6px' }}>
                                    Vista previa del mensaje WhatsApp ({selectedTemplateMeta.paramCount} variable{selectedTemplateMeta.paramCount === 1 ? '' : 's'}):
                                </div>
                                <div style={{
                                    background: '#FFFFFF',
                                    borderRadius: '8px 8px 8px 2px',
                                    padding: '10px 14px',
                                    maxWidth: '100%',
                                    boxShadow: '0 1px 2px rgba(0,0,0,0.1)',
                                    fontSize: '0.84rem',
                                    color: '#111827',
                                    lineHeight: 1.45,
                                    whiteSpace: 'pre-wrap'
                                }}>
                                    {templatePreviewText}
                                    <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: '3px', marginTop: '6px', fontSize: '0.65rem', color: '#9CA3AF' }}>
                                        <span>{new Date().toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })}</span>
                                        <CheckCircle2 size={12} color="#3B82F6" />
                                    </div>
                                </div>
                            </div>

                            {/* Botones de Acción */}
                            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '6px' }}>
                                <button
                                    type="button"
                                    onClick={() => setTemplateModalOpen(false)}
                                    disabled={sendingTemplate}
                                    style={{
                                        padding: '9px 16px', borderRadius: '8px', border: '1px solid #CBD5E1',
                                        background: '#FFFFFF', color: '#475569', fontSize: '0.82rem', fontWeight: 700,
                                        cursor: 'pointer'
                                    }}
                                >
                                    Cancelar
                                </button>
                                <button
                                    type="button"
                                    onClick={() => handleExecuteSendTemplate(selectedTemplate, templateVars)}
                                    disabled={sendingTemplate || !areAllTemplateVarsFilled || isLocked}
                                    style={{
                                        padding: '9px 20px', borderRadius: '8px', border: 'none',
                                        background: (!areAllTemplateVarsFilled || isLocked || sendingTemplate)
                                            ? '#94A3B8'
                                            : 'linear-gradient(135deg, #0284C7 0%, #0369A1 100%)',
                                        color: '#FFFFFF', fontSize: '0.82rem', fontWeight: 800,
                                        cursor: (!areAllTemplateVarsFilled || isLocked || sendingTemplate) ? 'not-allowed' : 'pointer',
                                        display: 'flex', alignItems: 'center', gap: '8px',
                                        boxShadow: '0 2px 6px rgba(2, 132, 199, 0.3)'
                                    }}
                                >
                                    {sendingTemplate ? (
                                        <>
                                            <Loader2 size={16} className="animate-spin" />
                                            <span>Enviando plantilla...</span>
                                        </>
                                    ) : (
                                        <>
                                            <Send size={16} />
                                            <span>Enviar Plantilla Oficial</span>
                                        </>
                                    )}
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* ═══════════════════════════════════════════════════════════════════════ */}
            {/* MODAL DE PREVISUALIZACIÓN DE IMAGEN ESTILO WHATSAPP WEB (CTRL+V / ADJUNTOS) */}
            {/* ═══════════════════════════════════════════════════════════════════════ */}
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
                                    Enviar a: <strong style={{ color: '#E2E8F0' }}>{selectedChat?.contactName || selectedChat?.phoneNumber}</strong>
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
                        {/* Advertencia si no está asignado o bloqueado */}
                        {isLocked ? (
                            <div style={{
                                width: '100%',
                                maxWidth: '720px',
                                padding: '8px 14px',
                                marginBottom: '10px',
                                borderRadius: '8px',
                                backgroundColor: 'rgba(239, 68, 68, 0.2)',
                                border: '1px solid rgba(239, 68, 68, 0.4)',
                                color: '#FCA5A5',
                                fontSize: '0.80rem',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '8px'
                            }}>
                                <AlertTriangle size={16} />
                                <span>Esta conversación está asignada exclusivamente a <strong>{assignedAgentObj?.name || 'otra agente'}</strong>. No tienes permisos de envío.</span>
                            </div>
                        ) : !canWriteMessage ? (
                            <div style={{
                                width: '100%',
                                maxWidth: '720px',
                                padding: '8px 14px',
                                marginBottom: '10px',
                                borderRadius: '8px',
                                backgroundColor: 'rgba(245, 158, 11, 0.2)',
                                border: '1px solid rgba(245, 158, 11, 0.4)',
                                color: '#FDE68A',
                                fontSize: '0.80rem',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between'
                            }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                    <AlertCircle size={16} />
                                    <span>Debes asignarte esta conversación para poder enviar la imagen.</span>
                                </div>
                                {onAssignChat && (
                                    <button
                                        type="button"
                                        onClick={() => handleAssignChatAndSwitchTab(selectedChat.id, activeAgent.id)}
                                        style={{
                                            padding: '4px 10px',
                                            borderRadius: '6px',
                                            backgroundColor: '#0284C7',
                                            border: 'none',
                                            color: '#FFFFFF',
                                            fontSize: '0.74rem',
                                            fontWeight: 700,
                                            cursor: 'pointer'
                                        }}
                                    >
                                        Asignármela ahora
                                    </button>
                                )}
                            </div>
                        ) : null}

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
                                    disabled={uploadingMedia || isLocked}
                                    placeholder="Añade un comentario... (Enter para enviar)"
                                    value={imagePreviewModal.caption}
                                    onChange={(e) => setImagePreviewModal(prev => ({ ...prev, caption: e.target.value }))}
                                    onKeyDown={(e) => {
                                        if (e.key === 'Enter' && !e.shiftKey) {
                                            e.preventDefault();
                                            handleSendImageFromModal();
                                        }
                                    }}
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
                                disabled={uploadingMedia || isLocked}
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
                                    cursor: (uploadingMedia || isLocked) ? 'not-allowed' : 'pointer',
                                    opacity: (uploadingMedia || isLocked) ? 0.6 : 1,
                                    boxShadow: '0 4px 14px rgba(2, 132, 199, 0.45)',
                                    transition: 'transform 0.12s ease, background-color 0.15s ease',
                                    flexShrink: 0
                                }}
                                onMouseEnter={(e) => {
                                    if (!uploadingMedia && !isLocked) e.currentTarget.style.transform = 'scale(1.06)';
                                }}
                                onMouseLeave={(e) => {
                                    e.currentTarget.style.transform = 'scale(1)';
                                }}
                            >
                                {uploadingMedia ? (
                                    <Loader2 size={20} className="animate-spin" />
                                ) : (
                                    <Send size={19} style={{ marginLeft: '2px' }} />
                                )}
                            </button>
                        </div>

                        <div style={{ marginTop: '8px', fontSize: '0.70rem', color: '#64748B' }}>
                            Presiona <strong>Enter</strong> para enviar • <strong>Esc</strong> para descartar
                        </div>
                    </div>
                </div>,
                document.body
            )}

            {/* Modal de Personalización Visual (Presets, Nano Banana, Opacidad y Sidebars) */}
            <ContactCenterThemeModal
                isOpen={themeModalOpen}
                onClose={() => setThemeModalOpen(false)}
                currentTheme={ccTheme}
                onThemeChange={setCcTheme}
            />

            {/* Modal de Final de Turno e Insights Diarios del Agente */}
            <AgentShiftSummaryModal
                isOpen={shiftSummaryModalOpen}
                onClose={() => setShiftSummaryModalOpen(false)}
                activeAgent={activeAgent}
                initialAgent={shiftAuditReturnContext?.agent}
                initialDate={shiftAuditReturnContext?.date}
                initialCategoriaModal={shiftAuditReturnContext?.categoriaKey}
                onOpenHandoverModal={() => setHandoverModalOpen(true)}
                myAssignedChatsCount={myAssignedChats.length}
                onOpenChatWithPhone={(phone, auditCtx) => {
                    if (auditCtx) {
                        setShiftAuditReturnContext(auditCtx);
                    }
                    if (!phone) return;
                    const cleanP = String(phone).replace(/\D/g, '').slice(-8);
                    const targetChat = (chats || []).find(c => {
                        const cPhone = String(c.phone || c.client_phone || '').replace(/\D/g, '').slice(-8);
                        return cPhone === cleanP;
                    });
                    if (targetChat && onSelectChat) {
                        onSelectChat(targetChat.id);
                    } else if (onSelectChat) {
                        const partialChat = (chats || []).find(c => String(c.phone || '').includes(cleanP));
                        if (partialChat) onSelectChat(partialChat.id);
                    }
                }}
            />

            {/* Modal de Barrido Rápido de Inactivos (+24h) - Exclusivo lmarinero */}
            {isStrictLMarinero && (
                <SweepInactiveChatsModal
                    isOpen={sweepModalOpen}
                    onClose={() => setSweepModalOpen(false)}
                    activeAgent={activeAgent}
                    currentUser={currentUser}
                    chats={chats}
                    onSweepSuccess={(result) => {
                        if (!result?.isUndoRedo && typeof onBulkCloseChats === 'function' && Array.isArray(result?.targetChatIds) && result.targetChatIds.length > 0) {
                            onBulkCloseChats(result.targetChatIds, result.resolutionReason || 'Cierre automático por inactividad');
                        }
                        if (onReloadChats) {
                            setTimeout(() => {
                                onReloadChats();
                            }, 350);
                        }
                    }}
                />
            )}
        </div>
    );
}

