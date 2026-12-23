/**
 * MessagingPanel — CRM WhatsApp integrado con todas las funcionalidades
 * Panel de dos columnas: lista de conversaciones + vista de chat completa
 * Features: Imágenes, audio, video, emojis, plantillas (/), lightbox, shortcuts
 * Comparte la misma BD (whatsapp_messages) con ChatWindow del panel de cirugías
 */

import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
    MessageSquare, Search, Plus, Send, Phone, User, X,
    ArrowLeft, Smile, Image as ImageIcon, Mic, Square, Loader,
    RefreshCw, Play, Pause, Volume2, Download, Paperclip, Zap, Copy,
    Settings, CheckCheck, Check, Calendar, Shield, DollarSign,
    ChevronDown, ChevronUp, ChevronLeft, ChevronRight, Stethoscope, FileText, AlertTriangle, CheckCircle,
} from 'lucide-react';
import {
    fetchConversations, fetchMessages, saveOutgoingMessage,
    markAsRead, markAllAsRead, subscribeToMessages, subscribeToAllIncoming,
    fetchCrmContacts, upsertCrmContact, fetchWhatsAppLines, getAssignedLine, assignLine,
} from '../services/chatService';
import { sendWhatsAppMessage, normalizeArgentinePhone } from '../services/builderbotApi';
import { searchPatients } from '../services/patientService';
import { fetchShortcuts } from '../services/shortcutService';
import { supabase } from '../lib/supabase';
import { CATEGORIAS_DEUDOR } from '../services/deudaService';
import { fetchMetaTemplates, sendMetaTemplate } from '../services/metaTemplateService';
import ShortcutManager from './ShortcutManager';
import { parseBudgetObservaciones } from '../utils/budgetParser';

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

// Status config matching SurgeryPanel's color system with enhanced vibrancy and contrast
const STATUS_CONFIG = {
    lila: { label: 'Sin Mensaje', color: '#475569', bg: '#F1F5F9', border: '#CBD5E1', accent: '#94A3B8' },
    amarillo: { label: 'En Revisión', color: '#BE185D', bg: '#FDF2F8', border: '#F472B6', accent: '#EC4899' },
    verde: { label: 'Autorizado', color: '#15803D', bg: '#F0FDF4', border: '#86EFAC', accent: '#22C55E' },
    azul: { label: 'Confirmado', color: '#1D4ED8', bg: '#EFF6FF', border: '#93C5FD', accent: '#3B82F6' },
    rojo: { label: 'Problema', color: '#B91C1C', bg: '#FEF2F2', border: '#FCA5A5', accent: '#EF4444' },
    precaucion: { label: 'Precaución', color: '#A16207', bg: '#FEFCE8', border: '#FDE047', accent: '#EAB308' },
    fertilidad: { label: 'Fertilidad', color: '#7E22CE', bg: '#FAF5FF', border: '#D8B4FE', accent: '#A855F7' },
    realizada: { label: 'Realizada', color: '#047857', bg: '#ECFDF5', border: '#A7F3D0', accent: '#10B981' },
    suspendida: { label: 'Suspendida', color: '#475569', bg: '#F8FAFC', border: '#CBD5E1', accent: '#64748B' },
};

export default function MessagingPanel({ addToast, currentUser }) {
    // === STATE ===
    const [conversations, setConversations] = useState([]);
    const [loading, setLoading] = useState(true);
    const [selectedPhone, setSelectedPhone] = useState(null);
    const [messages, setMessages] = useState([]);
    const [messagesLoading, setMessagesLoading] = useState(false);
    const [messageText, setMessageText] = useState('');
    const [sending, setSending] = useState(false);
    const [searchQuery, setSearchQuery] = useState('');
    const [showNewChat, setShowNewChat] = useState(false);
    const [newChatPhone, setNewChatPhone] = useState('');
    const [newChatName, setNewChatName] = useState('');
    const [patientResults, setPatientResults] = useState([]);
    const [patientSearching, setPatientSearching] = useState(false);
    const [selectedPatient, setSelectedPatient] = useState(null);
    const [showEmoji, setShowEmoji] = useState(false);
    const [contactNames, setContactNames] = useState({});
    const [crmContacts, setCrmContacts] = useState({});
    // Media
    const [lightboxUrl, setLightboxUrl] = useState(null);
    const [playingAudio, setPlayingAudio] = useState(null);
    const [isRecording, setIsRecording] = useState(false);
    const [recordingTime, setRecordingTime] = useState(0);
    const [uploadingMedia, setUploadingMedia] = useState(false);
    // Shortcuts / Templates
    const [shortcuts, setShortcuts] = useState([]);
    const [showShortcuts, setShowShortcuts] = useState(false);
    const [shortcutFilter, setShortcutFilter] = useState('');
    const [shortcutIndex, setShortcutIndex] = useState(0);
    const [showShortcutManager, setShowShortcutManager] = useState(false);
    // Patient context (surgery + budget)
    const [patientContext, setPatientContext] = useState(null);
    const [showBudgetDetail, setShowBudgetDetail] = useState(false);
    // Surgery Context for the Conversation List
    const [surgeriesMap, setSurgeriesMap] = useState({});
    // Debt Context for the Conversation List
    const [debtsMap, setDebtsMap] = useState({});
    // Hospital Pacientes Context for legal name matching
    const [hospitalPatientsMap, setHospitalPatientsMap] = useState({});
    const [debtFilter, setDebtFilter] = useState('all');
    const [quickFilter, setQuickFilter] = useState('all'); // 'all', 'today', 'week', 'revision', 'autorizado', 'unread', 'con_deuda'
    // Dual WhatsApp line state
    const [whatsappLines, setWhatsappLines] = useState([]);

    // Auto-respuesta activable ON/OFF para Control de Cirugías (line_b)
    const DEFAULT_CIRUGIAS_AUTO_MSG =
        'Hemos recibido su mensaje y/o documentación.\n\nNuestro equipo de Control de Cirugías le responderá a la brevedad para continuar con la gestión y confirmación de su turno quirúrgico.\n\nAgradecemos su paciencia y comprensión.';
    const [autoReplyEnabled, setAutoReplyEnabled] = useState(false);
    const [autoReplyMessage, setAutoReplyMessage] = useState(DEFAULT_CIRUGIAS_AUTO_MSG);
    const [autoReplyCooldown, setAutoReplyCooldown] = useState(60);
    const [autoReplySaving, setAutoReplySaving] = useState(false);
    const [showAutoReplyModal, setShowAutoReplyModal] = useState(false);

    useEffect(() => {
        supabase
            .from('app_config')
            .select('key, value')
            .in('key', ['cirugias_auto_reply_mode', 'cirugias_auto_reply_enabled', 'cirugias_auto_reply_msg_reposo', 'cirugias_auto_reply_message', 'cirugias_auto_reply_cooldown_min'])
            .then(({ data }) => {
                if (!data) return;
                const m = {};
                for (const row of data) m[row.key] = row.value;
                const resolvedMode = (m.cirugias_auto_reply_mode || '').trim().toLowerCase();
                if (resolvedMode) setAutoReplyEnabled(resolvedMode !== 'off');
                else if (m.cirugias_auto_reply_enabled != null) setAutoReplyEnabled(m.cirugias_auto_reply_enabled === 'true');
                const msgVal = m.cirugias_auto_reply_msg_reposo || m.cirugias_auto_reply_message;
                if (msgVal) setAutoReplyMessage(msgVal);
                if (m.cirugias_auto_reply_cooldown_min) {
                    const n = parseInt(m.cirugias_auto_reply_cooldown_min, 10);
                    if (!isNaN(n) && n >= 5) setAutoReplyCooldown(n);
                }
            })
            .catch(console.warn);
    }, []);

    const handleToggleCirugiasAutoReply = async () => {
        const next = !autoReplyEnabled;
        setAutoReplySaving(true);
        try {
            const { error } = await supabase.from('app_config').upsert([
                { key: 'cirugias_auto_reply_mode', value: next ? 'reposo' : 'off', updated_at: new Date().toISOString() },
                { key: 'cirugias_auto_reply_enabled', value: next ? 'true' : 'false', updated_at: new Date().toISOString() },
                { key: 'cirugias_auto_reply_message', value: autoReplyMessage.trim() || DEFAULT_CIRUGIAS_AUTO_MSG, updated_at: new Date().toISOString() },
                { key: 'cirugias_auto_reply_msg_reposo', value: autoReplyMessage.trim() || DEFAULT_CIRUGIAS_AUTO_MSG, updated_at: new Date().toISOString() },
                { key: 'cirugias_auto_reply_cooldown_min', value: String(autoReplyCooldown || 60), updated_at: new Date().toISOString() },
            ], { onConflict: 'key' });
            if (error) throw error;
            setAutoReplyEnabled(next);
            addToast?.(
                next
                    ? '✅ Mensaje automático de Control de Cirugías ACTIVADO'
                    : '⏸️ Mensaje automático de Control de Cirugías DESACTIVADO',
                next ? 'success' : 'info'
            );
        } catch (err) {
            addToast?.('Error actualizando mensaje automático: ' + err.message, 'error');
        } finally {
            setAutoReplySaving(false);
        }
    };

    const handleSaveCirugiasAutoReplyConfig = async () => {
        setAutoReplySaving(true);
        try {
            const cleanMsg = autoReplyMessage.trim() || DEFAULT_CIRUGIAS_AUTO_MSG;
            const cleanCd = Math.max(5, parseInt(String(autoReplyCooldown), 10) || 60);
            const { error } = await supabase.from('app_config').upsert([
                { key: 'cirugias_auto_reply_enabled', value: autoReplyEnabled ? 'true' : 'false', updated_at: new Date().toISOString() },
                { key: 'cirugias_auto_reply_message', value: cleanMsg, updated_at: new Date().toISOString() },
                { key: 'cirugias_auto_reply_cooldown_min', value: String(cleanCd), updated_at: new Date().toISOString() },
            ], { onConflict: 'key' });
            if (error) throw error;
            setAutoReplyMessage(cleanMsg);
            setAutoReplyCooldown(cleanCd);
            setShowAutoReplyModal(false);
            addToast?.('✅ Configuración de mensaje automático guardada', 'success');
        } catch (err) {
            addToast?.('Error guardando configuración: ' + err.message, 'error');
        } finally {
            setAutoReplySaving(false);
        }
    };
    const [assignedLineId, setAssignedLineId] = useState(null);
    const [showLineSelector, setShowLineSelector] = useState(false);
    const [showChangeLineModal, setShowChangeLineModal] = useState(false);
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

    // Panel de Conversaciones Resizable (Ancho ajustable 320px - 750px)
    const panelContainerRef = useRef(null);
    const [sidebarWidth, setSidebarWidth] = useState(() => {
        const saved = localStorage.getItem('msg_panel_sidebar_width');
        const parsed = saved ? parseInt(saved, 10) : 440;
        return isNaN(parsed) ? 440 : Math.min(Math.max(parsed, 320), 750);
    });
    const [isDraggingSidebar, setIsDraggingSidebar] = useState(false);

    const handleMouseDownResizer = (e) => {
        e.preventDefault();
        setIsDraggingSidebar(true);
    };

    useEffect(() => {
        if (!isDraggingSidebar) return;

        const handleMouseMove = (e) => {
            if (panelContainerRef.current) {
                const rect = panelContainerRef.current.getBoundingClientRect();
                const calculatedWidth = e.clientX - rect.left;
                const boundedWidth = Math.min(Math.max(calculatedWidth, 320), 750);
                setSidebarWidth(boundedWidth);
            }
        };

        const handleMouseUp = () => {
            setIsDraggingSidebar(false);
            setSidebarWidth(current => {
                localStorage.setItem('msg_panel_sidebar_width', current.toString());
                return current;
            });
        };

        document.addEventListener('mousemove', handleMouseMove);
        document.addEventListener('mouseup', handleMouseUp);
        return () => {
            document.removeEventListener('mousemove', handleMouseMove);
            document.removeEventListener('mouseup', handleMouseUp);
        };
    }, [isDraggingSidebar]);

    // Desplazamiento horizontal de burbujas/filtros rápidos
    const filtersBarRef = useRef(null);
    const [canScrollLeft, setCanScrollLeft] = useState(false);
    const [canScrollRight, setCanScrollRight] = useState(false);
    const [isPillsDragging, setIsPillsDragging] = useState(false);
    const pillsDragState = useRef({ startX: 0, scrollLeft: 0, hasMoved: false });

    const checkPillsScroll = useCallback(() => {
        const el = filtersBarRef.current;
        if (!el) return;
        setCanScrollLeft(el.scrollLeft > 4);
        setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
    }, []);

    useEffect(() => {
        const el = filtersBarRef.current;
        if (!el) return;

        // Desplazamiento con rueda del ratón (wheel -> scroll horizontal)
        const handleWheel = (e) => {
            if (e.deltaY !== 0) {
                e.preventDefault();
                el.scrollLeft += e.deltaY;
                checkPillsScroll();
            }
        };

        el.addEventListener('wheel', handleWheel, { passive: false });
        checkPillsScroll();

        const observer = new ResizeObserver(() => checkPillsScroll());
        observer.observe(el);

        return () => {
            el.removeEventListener('wheel', handleWheel);
            observer.disconnect();
        };
    }, [checkPillsScroll, sidebarWidth]);

    const scrollFilters = (offset) => {
        if (filtersBarRef.current) {
            filtersBarRef.current.scrollBy({ left: offset, behavior: 'smooth' });
            setTimeout(checkPillsScroll, 200);
        }
    };

    const handlePillsMouseDown = (e) => {
        if (!filtersBarRef.current) return;
        setIsPillsDragging(true);
        pillsDragState.current = {
            startX: e.pageX - filtersBarRef.current.offsetLeft,
            scrollLeft: filtersBarRef.current.scrollLeft,
            hasMoved: false
        };
    };

    const handlePillsMouseMove = (e) => {
        if (!isPillsDragging || !filtersBarRef.current) return;
        const x = e.pageX - filtersBarRef.current.offsetLeft;
        const walk = (x - pillsDragState.current.startX) * 1.2;
        if (Math.abs(walk) > 3) {
            pillsDragState.current.hasMoved = true;
        }
        filtersBarRef.current.scrollLeft = pillsDragState.current.scrollLeft - walk;
        checkPillsScroll();
    };

    const handlePillsMouseUp = () => {
        setIsPillsDragging(false);
    };

    const handlePillClick = (action) => {
        if (pillsDragState.current?.hasMoved) return;
        action();
    };

    const messagesEndRef = useRef(null);
    const inputRef = useRef(null);
    const audioRefs = useRef({});
    const mediaRecorderRef = useRef(null);
    const recordingChunksRef = useRef([]);
    const recordingTimerRef = useRef(null);
    const fileInputRef = useRef(null);

    // === Load contacts from crm_contacts ===
    useEffect(() => {
        async function loadContacts() {
            try {
                const crmData = await fetchCrmContacts();
                setCrmContacts(crmData);
                const names = {};
                Object.entries(crmData).forEach(([phone, c]) => {
                    names[phone] = c.nombre;
                });
                setContactNames(names);
            } catch (e) {
                console.error('Error loading contacts:', e);
            }
        }
        loadContacts();
    }, []);

    // === Load Surgeries & Patients for Conversations ===
    // Fetches surgeries with full clinical name (paciente) and normalizes phones client-side
    // to guarantee matching the real patient name over the cellphone pushname
    useEffect(() => {
        async function fetchConvSurgeries() {
            const convPhones = new Set(conversations.map(c => c.phone));
            if (convPhones.size === 0) return;

            try {
                const past14 = new Date();
                past14.setDate(past14.getDate() - 14);
                const pastDateStr = past14.toISOString().split('T')[0];

                const { data, error } = await supabase
                    .from('surgeries')
                    .select('id_paciente, nombre, telefono, fecha_cirugia, status, obra_social, descripcion, medico')
                    .not('telefono', 'is', null)
                    .gte('fecha_cirugia', pastDateStr)
                    .order('fecha_cirugia', { ascending: true });

                if (error) {
                    console.error("Error fetching surgeries:", error);
                    return;
                }

                // Normalize each surgery phone and map by normalized key (keep closest upcoming date)
                const newMap = {};
                (data || []).forEach(s => {
                    const normalizedTel = normalizeArgentinePhone(s.telefono);
                    if (normalizedTel && convPhones.has(normalizedTel) && !newMap[normalizedTel]) {
                        newMap[normalizedTel] = { ...s, paciente: s.nombre, _normalizedPhone: normalizedTel };
                    }
                });
                setSurgeriesMap(newMap);
            } catch (err) {
                console.error("Error fetching surgeries for list:", err);
            }
        }

        async function fetchConvDebts() {
            try {
                const { data, error } = await supabase
                    .from('deudas_pacientes')
                    .select('telefono, nombre, nhc, deuda_total, categoria, cantidad_facturas')
                    .not('telefono', 'is', null)
                    .gte('deuda_total', 1);

                if (error) { console.error('Error fetching debts:', error); return; }

                const dMap = {};
                (data || []).forEach(d => {
                    const normTel = normalizeArgentinePhone(d.telefono);
                    if (normTel && !dMap[normTel]) {
                        dMap[normTel] = d;
                    }
                });
                setDebtsMap(dMap);
            } catch (err) {
                console.error('Error fetching debts for list:', err);
            }
        }

        async function fetchConvHospitalPatients() {
            try {
                const { data, error } = await supabase
                    .from('hospital_pacientes')
                    .select('id_paciente, nombre, dni, telefono')
                    .not('telefono', 'is', null)
                    .order('id_paciente', { ascending: false })
                    .limit(2000);

                if (error) return;

                const hpMap = {};
                (data || []).forEach(p => {
                    const norm = normalizeArgentinePhone(p.telefono);
                    if (norm && !hpMap[norm]) {
                        hpMap[norm] = p;
                    }
                });
                setHospitalPatientsMap(hpMap);
            } catch (err) {
                console.error('Error fetching hospital patients for list:', err);
            }
        }

        if (conversations.length > 0) {
            fetchConvSurgeries();
            fetchConvDebts();
            fetchConvHospitalPatients();
        }
    }, [conversations]);

    // === LOAD CONVERSATIONS ===
    const loadConversations = useCallback(async (silent = false) => {
        try {
            if (!silent) setLoading(true);
            const data = await fetchConversations();
            setConversations(data);
        } catch (e) {
            console.error(e);
            if (!silent) addToast?.('Error al cargar conversaciones', 'error');
        } finally {
            if (!silent) setLoading(false);
        }
    }, [addToast]);

    useEffect(() => {
        loadConversations();
        // Poll conversation list every 8s so new messages show without F5
        const pollConvos = setInterval(() => loadConversations(true), 8000);
        return () => clearInterval(pollConvos);
    }, [loadConversations]);

    // === Notification sound (WhatsApp style) ===
    const playNotificationSound = useCallback(() => {
        try {
            const ctx = new (window.AudioContext || window.webkitAudioContext)();
            // First tone
            const osc1 = ctx.createOscillator();
            const gain1 = ctx.createGain();
            osc1.type = 'sine';
            osc1.frequency.value = 880; // A5
            gain1.gain.setValueAtTime(0.15, ctx.currentTime);
            gain1.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.15);
            osc1.connect(gain1);
            gain1.connect(ctx.destination);
            osc1.start(ctx.currentTime);
            osc1.stop(ctx.currentTime + 0.15);
            // Second tone (slightly higher, delayed)
            const osc2 = ctx.createOscillator();
            const gain2 = ctx.createGain();
            osc2.type = 'sine';
            osc2.frequency.value = 1175; // D6
            gain2.gain.setValueAtTime(0.12, ctx.currentTime + 0.12);
            gain2.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.3);
            osc2.connect(gain2);
            gain2.connect(ctx.destination);
            osc2.start(ctx.currentTime + 0.12);
            osc2.stop(ctx.currentTime + 0.3);
            // Cleanup
            setTimeout(() => ctx.close(), 500);
        } catch (e) {
            // Audio not available, silently ignore
        }
    }, []);

    // === Realtime: new incoming messages ===
    useEffect(() => {
        const unsub = subscribeToAllIncoming((newMsg) => {
            // Play notification for incoming messages
            if (newMsg.direction === 'incoming') {
                playNotificationSound();
            }
            setConversations(prev => {
                const idx = prev.findIndex(c => c.phone === newMsg.phone);
                if (idx >= 0) {
                    const updated = [...prev];
                    updated[idx] = {
                        ...updated[idx],
                        lastMessage: newMsg.content || '',
                        lastDate: newMsg.created_at,
                        direction: newMsg.direction,
                        unreadCount: (updated[idx].unreadCount || 0) + (newMsg.direction === 'incoming' ? 1 : 0),
                    };
                    return updated.sort((a, b) => new Date(b.lastDate) - new Date(a.lastDate));
                }
                return [{
                    phone: newMsg.phone,
                    lastMessage: newMsg.content || '',
                    lastDate: newMsg.created_at,
                    direction: newMsg.direction,
                    senderName: newMsg.sender_name || '',
                    unreadCount: newMsg.direction === 'incoming' ? 1 : 0,
                }, ...prev];
            });
        });
        return unsub;
    }, [playNotificationSound]);

    // === Load patient context (surgery + budget) for selected conversation ===
    useEffect(() => {
        if (!selectedPhone) { setPatientContext(null); setShowBudgetDetail(false); return; }
        async function loadPatientContext() {
            try {
                const contact = crmContacts[selectedPhone];
                const surgFromMap = surgeriesMap[selectedPhone];
                const hospFromMap = hospitalPatientsMap[selectedPhone];
                let idPac = contact?.id_paciente || surgFromMap?.id_paciente || hospFromMap?.id_paciente || null;

                // Fetch surgery data
                let surgeries = [];
                if (idPac) {
                    const { data } = await supabase
                        .from('surgeries')
                        .select('id_paciente, nombre, obra_social, fecha_cirugia, medico, modulo, status, dni, descripcion')
                        .eq('id_paciente', String(idPac))
                        .order('fecha_cirugia', { ascending: false })
                        .limit(1);
                    surgeries = (data || []).map(s => ({ ...s, paciente: s.nombre }));
                } else {
                    const phoneDigits = selectedPhone.replace(/\D/g, '').slice(-8);
                    const { data } = await supabase
                        .from('surgeries')
                        .select('id_paciente, nombre, obra_social, fecha_cirugia, medico, modulo, status, dni, descripcion')
                        .ilike('telefono', `%${phoneDigits}%`)
                        .order('fecha_cirugia', { ascending: false })
                        .limit(1);
                    surgeries = (data || []).map(s => ({ ...s, paciente: s.nombre }));
                    if (surgeries[0]?.id_paciente) {
                        idPac = String(surgeries[0].id_paciente);
                    }
                }

                // Fetch budget data
                let budgets = [];
                if (idPac) {
                    const { data: bData } = await supabase
                        .from('presupuestos')
                        .select('id_presupuesto, importe_total, fecha, observaciones, aceptado, presup_descripcion')
                        .eq('id_paciente', String(idPac))
                        .order('fecha', { ascending: false })
                        .limit(1);
                    budgets = bData || [];
                }

                let budgetItems = [];
                if (budgets?.[0]?.id_presupuesto) {
                    const { data: items } = await supabase
                        .from('presupuesto_items')
                        .select('descripcion, cantidad, importe_unitario, importe_total')
                        .eq('id_presupuesto', budgets[0].id_presupuesto)
                        .order('linea', { ascending: true });
                    budgetItems = items || [];
                }

                // Fetch debt data (by NHC from surgery, or by name match)
                let debtData = null;
                const surgeryNhc = surgeries?.[0]?.nhc;
                if (surgeryNhc) {
                    const { data: debt } = await supabase
                        .from('deudas_pacientes')
                        .select('nombre, nhc, deuda_total, cantidad_facturas, fecha_ultima_factura, obra_social, telefono')
                        .eq('nhc', String(surgeryNhc))
                        .maybeSingle();
                    debtData = debt;
                }
                const resolvedName = contact?.nombre || surgeries?.[0]?.paciente || hospFromMap?.nombre;
                if (!debtData && resolvedName) {
                    // Fallback: search by patient name
                    const { data: debtByName } = await supabase
                        .from('deudas_pacientes')
                        .select('nombre, nhc, deuda_total, cantidad_facturas, fecha_ultima_factura, obra_social, telefono')
                        .ilike('nombre', `%${resolvedName.split(' ')[0]}%`)
                        .gte('deuda_total', 1)
                        .limit(1)
                        .maybeSingle();
                    debtData = debtByName;
                }

                setPatientContext({
                    surgery: surgeries?.[0] || null,
                    budget: budgets?.[0] || null,
                    budgetItems,
                    debt: debtData,
                });
            } catch (e) {
                console.error('Error loading patient context:', e);
                setPatientContext(null);
            }
        }
        loadPatientContext();
    }, [selectedPhone, crmContacts, surgeriesMap, hospitalPatientsMap]);

    // === Load messages for selected conversation ===
    useEffect(() => {
        if (!selectedPhone) return;
        let cancelled = false;
        let pollInterval = null;

        async function load() {
            setMessagesLoading(true);
            try {
                const msgs = await fetchMessages(selectedPhone);
                if (!cancelled) {
                    setMessages(msgs);
                    // Scroll to bottom after render
                    setTimeout(() => messagesEndRef.current?.scrollIntoView({ behavior: 'instant' }), 100);
                    setTimeout(() => messagesEndRef.current?.scrollIntoView({ behavior: 'instant' }), 300);
                }
                await markAsRead(selectedPhone);
                setConversations(prev => prev.map(c =>
                    c.phone === selectedPhone ? { ...c, unreadCount: 0 } : c
                ));
            } catch (e) {
                console.error(e);
            } finally {
                if (!cancelled) setMessagesLoading(false);
            }
        }
        load();

        // Polling fallback every 5s (catches messages realtime might miss)
        pollInterval = setInterval(async () => {
            try {
                const msgs = await fetchMessages(selectedPhone);
                setMessages(prev => {
                    if (msgs.length !== prev.length) {
                        markAsRead(selectedPhone);
                        return msgs;
                    }
                    return prev;
                });
            } catch (err) {
                console.error('[MessagingPanel] Poll error:', err);
            }
        }, 5000);

        return () => { cancelled = true; if (pollInterval) clearInterval(pollInterval); };
    }, [selectedPhone]);

    // === REALTIME: subscribe to selected conversation ===
    useEffect(() => {
        if (!selectedPhone) return;
        const unsub = subscribeToMessages(selectedPhone, (newMsg) => {
            setMessages(prev => {
                const exists = prev.find(m => m.id === newMsg.id);
                if (exists) return prev;
                return [...prev, newMsg];
            });
            if (newMsg.direction === 'incoming') {
                markAsRead(selectedPhone);
            }
        });
        return unsub;
    }, [selectedPhone]);

    // === LOAD SHORTCUTS ===
    useEffect(() => {
        fetchShortcuts(true).then(setShortcuts).catch(err => {
            console.warn('Could not load shortcuts:', err);
        });
    }, []);

    // === Load WhatsApp lines (excluir line_a que es exclusiva para autenticación) ===
    useEffect(() => {
        fetchWhatsAppLines()
            .then(lines => setWhatsappLines((lines || []).filter(l => l.id !== 'line_a')))
            .catch(console.error);
    }, []);

    // === Load assigned line for selected conversation ===
    useEffect(() => {
        if (!selectedPhone) { setAssignedLineId(null); return; }
        getAssignedLine(selectedPhone, 'line_b').then(lineId => {
            const finalLineId = (!lineId || lineId === 'line_a') ? 'line_b' : lineId;
            setAssignedLineId(finalLineId);
            setShowLineSelector(false);
            if (!lineId || lineId === 'line_a') {
                assignLine(selectedPhone, 'line_b').catch(console.warn);
            }
        }).catch(console.error);
    }, [selectedPhone]);

    // Get current line info
    const currentLine = whatsappLines.find(l => l.id === assignedLineId) || null;

    // === META 24H WINDOW LOGIC ===
    // Solo aplica a line_b oficial de Meta. La línea del Contact Center permite texto libre.
    const isMetaLine = currentLine?.is_meta === true && currentLine?.id === 'line_b';
    const isWindowExpired = useMemo(() => {
        if (!isMetaLine) return false;
        // Sin mensajes en línea Meta = nunca hubo conversación = ventana expirada
        if (messages.length === 0) return true;
        const lastIncoming = [...messages].reverse().find(m => m.direction === 'incoming');
        if (!lastIncoming) return true;
        const diff = Date.now() - new Date(lastIncoming.created_at).getTime();
        return diff > 24 * 60 * 60 * 1000;
    }, [isMetaLine, messages]);

    // Fetch Meta templates when line is Meta
    useEffect(() => {
        if (!isMetaLine) return;
        setMetaTemplateError(null);
        fetchMetaTemplates(assignedLineId).then(templates => {
            setMetaTemplates(templates);
            if (templates._apiError) {
                setMetaTemplateError(templates._apiError);
            }
        }).catch(err => {
            console.warn('[MessagingPanel] Error fetching Meta templates:', err);
            setMetaTemplateError(err.message || 'Error cargando plantillas');
        });
    }, [isMetaLine, assignedLineId]);

    // Handle line selection
    const handleSelectLine = async (lineId) => {
        setAssignedLineId(lineId);
        setShowLineSelector(false);
        setShowChangeLineModal(false);
        try {
            await assignLine(selectedPhone, lineId);
            addToast?.(`Línea asignada: ${whatsappLines.find(l => l.id === lineId)?.label}`, 'success');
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
        if (!pendingMetaTemplate || !selectedPhone || sendingMetaTemplate) return;
        setSendingMetaTemplate(true);
        try {
            const normalizedPhone = selectedPhone.startsWith('549') ? selectedPhone : `549${selectedPhone}`;
            await sendMetaTemplate({
                to: normalizedPhone,
                templateName: pendingMetaTemplate.name || pendingMetaTemplate.templateName,
                languageCode: pendingMetaTemplate.language || 'es',
                lineId: assignedLineId,
            });
            const templateBody = pendingMetaTemplate.components?.find(c => c.type === 'BODY')?.text || pendingMetaTemplate.name;
            await saveOutgoingMessage({
                phone: selectedPhone,
                content: `📋 [Plantilla Meta] ${templateBody}`,
                mediaType: 'text',
                lineId: assignedLineId,
                senderName: currentUser?.nombre || currentUser?.usuario || 'Sistema ADM-QUI',
            });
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
        if (!selectedPhone || sendingMetaTemplate) return;

        const contactName = selectedPhone ? (contactNames[selectedPhone] || '') : '';
        const parsedVars = getMetaTemplateVariables(tpl, patientContext, contactName);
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
            const normalizedPhone = selectedPhone.startsWith('549') ? selectedPhone : `549${selectedPhone}`;
            await sendMetaTemplate({
                to: normalizedPhone,
                templateName: tpl.name || tpl.templateName,
                languageCode: tpl.language || 'es',
                lineId: assignedLineId,
            });
            const templateBody = tpl.components?.find(c => c.type === 'BODY')?.text || tpl.name;
            await saveOutgoingMessage({
                phone: selectedPhone,
                content: `📋 [Plantilla Meta] ${templateBody}`,
                mediaType: 'text',
                lineId: assignedLineId,
            });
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
        if (!metaTemplateForVars || !selectedPhone || sendingMetaTemplate) return;
        setSendingMetaTemplate(true);
        try {
            const normalizedPhone = selectedPhone.startsWith('549') ? selectedPhone : `549${selectedPhone}`;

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

            const templateBody = metaTemplateForVars.components?.find(c => c.type === 'BODY')?.text || metaTemplateForVars.name;
            let resolvedText = templateBody;
            metaTemplateVars.forEach(v => {
                resolvedText = resolvedText.replace(`{{${v.index}}}`, v.value || '');
            });

            await saveOutgoingMessage({
                phone: selectedPhone,
                content: `📋 [Plantilla Meta] ${resolvedText}`,
                mediaType: 'text',
                lineId: assignedLineId,
                senderName: currentUser?.nombre || currentUser?.usuario || 'Sistema ADM-QUI',
            });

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

    // === Auto scroll to bottom on new messages ===
    useEffect(() => {
        if (messages.length > 0) {
            messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
        }
    }, [messages]);

    // ==========================================
    // UPLOAD MEDIA A SUPABASE STORAGE
    // ==========================================
    const uploadMedia = async (file, folder = 'chat-media') => {
        const ext = file.name?.split('.').pop() || 'bin';
        const fileName = `${folder}/${Date.now()}_${Math.random().toString(36).slice(2)}.${ext}`;
        const { data, error } = await supabase.storage
            .from('whatsapp-media')
            .upload(fileName, file, { contentType: file.type, upsert: false });
        if (error) throw error;
        const { data: urlData } = supabase.storage.from('whatsapp-media').getPublicUrl(data.path);
        return urlData.publicUrl;
    };

    // ==========================================
    // SEND TEXT MESSAGE
    // ==========================================
    const handleSend = useCallback(async () => {
        if (!messageText.trim() || !selectedPhone || sending) return;
        // Block free-text sending when Meta line window expired
        if (isMetaLine && isWindowExpired) {
            addToast?.('⚠️ Ventana de 24hs expirada. Usá una plantilla oficial.', 'error');
            return;
        }
        setSending(true);
        setShowEmoji(false);
        try {
            await sendWhatsAppMessage({ content: messageText, number: selectedPhone, lineId: assignedLineId });
            await saveOutgoingMessage({ phone: selectedPhone, content: messageText, lineId: assignedLineId, senderName: currentUser?.nombre || currentUser?.usuario || 'Sistema ADM-QUI' });
            // Realtime se encarga de agregar al state — evita duplicados
            setMessageText('');
            inputRef.current?.focus();
        } catch (e) {
            addToast?.('Error al enviar mensaje: ' + e.message, 'error');
        } finally {
            setSending(false);
        }
    }, [messageText, selectedPhone, sending, addToast, assignedLineId, isMetaLine, isWindowExpired]);

    // ==========================================
    // SEND IMAGE
    // ==========================================
    const handleImageSelect = async (e) => {
        const file = e.target.files?.[0];
        if (!file || !selectedPhone) return;
        if (fileInputRef.current) fileInputRef.current.value = '';
        if (!file.type.startsWith('image/')) {
            addToast?.('Solo se aceptan imágenes', 'error');
            return;
        }
        if (file.size > 10 * 1024 * 1024) {
            addToast?.('Máximo 10MB', 'error');
            return;
        }
        setUploadingMedia(true);
        try {
            const mediaUrl = await uploadMedia(file, 'images');
            await sendWhatsAppMessage({ content: messageText.trim() || '📷 Imagen', number: selectedPhone, mediaUrl, lineId: assignedLineId });
            await saveOutgoingMessage({
                phone: selectedPhone,
                content: messageText.trim() || '📷 Imagen',
                mediaType: 'image',
                mediaUrl,
                lineId: assignedLineId,
                senderName: currentUser?.nombre || currentUser?.usuario || 'Sistema ADM-QUI',
            });
            // Realtime se encarga de agregar al state
            setMessageText('');

        } catch (err) {
            console.error('Error sending image:', err);
            addToast?.('Error enviando imagen', 'error');
        } finally {
            setUploadingMedia(false);
        }
    };

    // ==========================================
    // AUDIO RECORDING
    // ==========================================
    const startRecording = async () => {
        try {
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            const mediaRecorder = new MediaRecorder(stream, {
                mimeType: MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
                    ? 'audio/webm;codecs=opus' : 'audio/webm',
            });
            mediaRecorderRef.current = mediaRecorder;
            recordingChunksRef.current = [];
            mediaRecorder.ondataavailable = (e) => {
                if (e.data.size > 0) recordingChunksRef.current.push(e.data);
            };
            mediaRecorder.onstop = async () => {
                stream.getTracks().forEach(t => t.stop());
                const blob = new Blob(recordingChunksRef.current, { type: 'audio/webm' });
                if (blob.size < 1000) { addToast?.('Audio muy corto', 'error'); return; }
                await sendAudioBlob(blob);
            };
            mediaRecorder.start(250);
            setIsRecording(true);
            setRecordingTime(0);
            recordingTimerRef.current = setInterval(() => setRecordingTime(prev => prev + 1), 1000);
        } catch (err) {
            console.error('Microphone error:', err);
            addToast?.('No se pudo acceder al micrófono', 'error');
        }
    };

    const stopRecording = () => {
        if (mediaRecorderRef.current && isRecording) {
            mediaRecorderRef.current.stop();
            setIsRecording(false);
            if (recordingTimerRef.current) { clearInterval(recordingTimerRef.current); recordingTimerRef.current = null; }
        }
    };

    const cancelRecording = () => {
        if (mediaRecorderRef.current && isRecording) {
            mediaRecorderRef.current.stream?.getTracks().forEach(t => t.stop());
            mediaRecorderRef.current.stop();
            recordingChunksRef.current = [];
            setIsRecording(false);
            setRecordingTime(0);
            if (recordingTimerRef.current) { clearInterval(recordingTimerRef.current); recordingTimerRef.current = null; }
        }
    };

    const sendAudioBlob = async (blob) => {
        setUploadingMedia(true);
        try {
            const file = new File([blob], `audio_${Date.now()}.webm`, { type: 'audio/webm' });
            const mediaUrl = await uploadMedia(file, 'audios');
            await sendWhatsAppMessage({ content: '🎤 Audio', number: selectedPhone, mediaUrl, lineId: assignedLineId });
            await saveOutgoingMessage({
                phone: selectedPhone, content: '🎤 Audio', mediaType: 'audio', mediaUrl, lineId: assignedLineId,
                senderName: currentUser?.nombre || currentUser?.usuario || 'Sistema ADM-QUI',
            });
            // Realtime se encarga de agregar al state

        } catch (err) {
            console.error('Error sending audio:', err);
            addToast?.('Error enviando audio', 'error');
        } finally {
            setUploadingMedia(false);
        }
    };

    const formatRecordingTime = (s) => {
        const m = Math.floor(s / 60);
        const sec = s % 60;
        return `${m}:${sec.toString().padStart(2, '0')}`;
    };

    // ==========================================
    // AUDIO PLAYER
    // ==========================================
    const toggleAudio = (msgId, url) => {
        const audio = audioRefs.current[msgId];
        if (!audio) {
            const newAudio = new Audio(url);
            audioRefs.current[msgId] = newAudio;
            newAudio.onended = () => setPlayingAudio(null);
            newAudio.play();
            setPlayingAudio(msgId);
        } else if (playingAudio === msgId) {
            audio.pause();
            setPlayingAudio(null);
        } else {
            Object.values(audioRefs.current).forEach(a => a.pause());
            audio.currentTime = 0;
            audio.play();
            setPlayingAudio(msgId);
        }
    };

    // ==========================================
    // SHORTCUTS / TEMPLATES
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
        setMessageText(val);
        if (val.startsWith('/')) {
            setShowShortcuts(true);
            setShortcutFilter(val.slice(1));
            setShortcutIndex(0);
        } else {
            setShowShortcuts(false);
            setShortcutFilter('');
        }
    };

    const personalizeMessage = useCallback((message, name) => {
        if (!message) return message;
        const fechaHoy = new Date().toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric' });
        let result = message;

        // Legacy: "Estimado/a" → nombre
        // SOLO si no hay variable {nombre} (evita duplicación de nombre)
        if (name && !message.includes('{nombre}') && !message.includes('{paciente}')) {
            result = result.replace(/Estimado\/a[,:.]?\s*/gi, `Estimada ${name} `);
        }

        // Variables de Paciente
        result = result.replace(/\{nombre\}/gi, name || '');
        result = result.replace(/\{paciente\}/gi, name || '');

        // Variables de Fechas
        result = result.replace(/\{fecha_hoy\}/gi, fechaHoy);
        if (patientContext?.surgery?.fecha_cirugia) {
            const fc = new Date(patientContext.surgery.fecha_cirugia + 'T12:00:00');
            const fechaStr = fc.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric' });
            result = result.replace(/\{fecha_cirugia\}/gi, fechaStr);
            result = result.replace(/\{fecha\}/gi, fechaStr);
        } else {
            result = result.replace(/\{fecha_cirugia\}/gi, '');
            result = result.replace(/\{fecha\}/gi, '');
        }

        // Variables de Obra Social
        result = result.replace(/\{obra_social\}/gi, patientContext?.surgery?.obra_social || '');

        // Variables Clínicas
        result = result.replace(/\{medico\}/gi, patientContext?.surgery?.medico || '');

        // Variables de Presupuesto
        const total = patientContext?.budget?.importe_total;
        result = result.replace(/\{presupuesto_total\}/gi, total ? `$${Number(total).toLocaleString('es-AR')}` : '');
        result = result.replace(/\{total_presupuesto\}/gi, total ? `$${Number(total).toLocaleString('es-AR')}` : '');

        // Variables de Deuda
        const debt = patientContext?.debt;
        if (debt) {
            result = result.replace(/\{deuda_total\}/gi, `$${Number(debt.deuda_total || 0).toLocaleString('es-AR')}`);
            result = result.replace(/\{deuda\}/gi, `$${Number(debt.deuda_total || 0).toLocaleString('es-AR')}`);
            result = result.replace(/\{cantidad_facturas\}/gi, String(debt.cantidad_facturas || 0));
            if (debt.fecha_ultima_factura) {
                const fd = new Date(debt.fecha_ultima_factura);
                result = result.replace(/\{fecha_ultima_factura\}/gi, fd.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric' }));
            } else {
                result = result.replace(/\{fecha_ultima_factura\}/gi, '');
            }
            result = result.replace(/\{nhc\}/gi, debt.nhc || '');
        } else {
            result = result.replace(/\{deuda_total\}/gi, '');
            result = result.replace(/\{deuda\}/gi, '');
            result = result.replace(/\{cantidad_facturas\}/gi, '');
            result = result.replace(/\{fecha_ultima_factura\}/gi, '');
            result = result.replace(/\{nhc\}/gi, '');
        }

        return result;
    }, [patientContext]);

    const selectShortcut = useCallback((shortcut) => {
        const contactName = selectedPhone ? (contactNames[selectedPhone] || '') : '';
        const personalized = personalizeMessage(shortcut.message, contactName);
        setMessageText(personalized);
        setShowShortcuts(false);
        setShortcutFilter('');
        setShortcutIndex(0);
        inputRef.current?.focus();
    }, [selectedPhone, contactNames, personalizeMessage]);

    // ==========================================
    // NEW CONVERSATION
    // ==========================================
    const handleStartNewChat = useCallback(async () => {
        if (!newChatPhone.trim()) return;
        const normalized = normalizeArgentinePhone(newChatPhone);
        const nombre = selectedPatient?.nombre || newChatName.trim() || normalized;
        try {
            await upsertCrmContact({
                phone: normalized, nombre,
                id_paciente: selectedPatient?.id_paciente || null,
                dni: selectedPatient?.dni || null,
            });
            // Si el paciente en hospital_pacientes no tenía teléfono, actualizarlo con este número de contacto
            if (selectedPatient?.id_paciente && !selectedPatient?.telefono) {
                await supabase
                    .from('hospital_pacientes')
                    .update({ telefono: normalized })
                    .eq('id_paciente', selectedPatient.id_paciente);
            }
        } catch (e) { console.error('Error saving CRM contact:', e); }
        setContactNames(prev => ({ ...prev, [normalized]: nombre }));
        setSelectedPhone(normalized);
        setShowNewChat(false);
        setNewChatPhone(''); setNewChatName('');
        setSelectedPatient(null); setPatientResults([]);
        setConversations(prev => {
            const existing = prev.find(c => c.phone === normalized);
            if (existing) return prev;
            return [{ phone: normalized, lastMessage: '', lastDate: new Date().toISOString(), direction: 'outgoing', senderName: '', unreadCount: 0 }, ...prev];
        });
        addToast?.('Conversación vinculada e iniciada ✅', 'success');
    }, [newChatPhone, newChatName, selectedPatient, addToast]);

    // === PATIENT SEARCH ===
    const handlePatientSearch = useCallback(async (query) => {
        setNewChatName(query);
        setSelectedPatient(null);
        if (query.length < 2) { setPatientResults([]); return; }
        setPatientSearching(true);
        try {
            const results = await searchPatients(query);
            setPatientResults(results?.slice(0, 8) || []);
        } catch (e) { console.error(e); } finally { setPatientSearching(false); }
    }, []);

    const selectPatientResult = useCallback((patient) => {
        setSelectedPatient(patient);
        setNewChatName(patient.nombre || '');
        if (patient.telefono) {
            setNewChatPhone(patient.telefono);
        } else {
            setNewChatPhone('');
        }
        setPatientResults([]);
    }, []);

    // === KEY HANDLER ===
    const handleKeyDown = (e) => {
        if (showShortcuts && filteredShortcuts.length > 0) {
            if (e.key === 'ArrowDown') { e.preventDefault(); setShortcutIndex(prev => (prev + 1) % filteredShortcuts.length); return; }
            if (e.key === 'ArrowUp') { e.preventDefault(); setShortcutIndex(prev => (prev - 1 + filteredShortcuts.length) % filteredShortcuts.length); return; }
            if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); selectShortcut(filteredShortcuts[shortcutIndex]); return; }
        }
        if (e.key === 'Escape' && showShortcuts) { e.preventDefault(); setShowShortcuts(false); setMessageText(''); return; }
        if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSend(); }
    };

    // === FILTER COUNTS ===
    const filterCounts = useMemo(() => {
        let todayCount = 0;
        let weekCount = 0;
        let revisionCount = 0;
        let autorizadoCount = 0;
        let unreadCount = 0;
        let debtCount = 0;

        const now = new Date();
        const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
        const next7Days = todayStart + (7 * 24 * 60 * 60 * 1000);

        conversations.forEach(c => {
            if (c.unreadCount > 0) unreadCount++;
            if (debtsMap[c.phone]) debtCount++;

            const surg = surgeriesMap[c.phone];
            if (surg?.fecha_cirugia) {
                const d = new Date(surg.fecha_cirugia + 'T12:00:00').getTime();
                if (d === todayStart) todayCount++;
                if (d >= todayStart && d <= next7Days) weekCount++;

                const st = (surg.status || '').toLowerCase();
                if (st === 'amarillo') revisionCount++;
                if (st === 'verde') autorizadoCount++;
            }
        });

        return {
            todayCount,
            weekCount,
            revisionCount,
            autorizadoCount,
            unreadCount,
            debtCount
        };
    }, [conversations, surgeriesMap, debtsMap]);

    useEffect(() => {
        checkPillsScroll();
    }, [checkPillsScroll, filterCounts]);

    // === DATE & STATUS HELPER FOR CARDS ===
    const getDateInfo = (phone) => {
        const surgery = surgeriesMap[phone];
        if (!surgery || !surgery.fecha_cirugia) return null;

        const d = new Date(surgery.fecha_cirugia + 'T12:00:00');
        const now = new Date();
        const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
        const surgDay = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
        const diffDays = Math.round((surgDay - todayStart) / (1000 * 60 * 60 * 24));

        const dayNum = d.getDate();
        const monthNames = ['ENE', 'FEB', 'MAR', 'ABR', 'MAY', 'JUN', 'JUL', 'AGO', 'SEP', 'OCT', 'NOV', 'DIC'];
        const monthShort = monthNames[d.getMonth()] || 'MES';
        const weekdayNames = ['DOM', 'LUN', 'MAR', 'MIÉ', 'JUE', 'VIE', 'SÁB'];
        const weekdayShort = weekdayNames[d.getDay()] || '';

        const isToday = diffDays === 0;
        const isTomorrow = diffDays === 1;
        const isPast = diffDays < 0;

        let label = `${weekdayShort} ${dayNum}/${monthShort}`;
        if (isToday) {
            label = `🔴 HOY · ${dayNum}/${monthShort}`;
        } else if (isTomorrow) {
            label = `⚡ MAÑANA · ${dayNum}/${monthShort}`;
        } else if (diffDays === -1) {
            label = `AYER · ${dayNum}/${monthShort}`;
        }

        const statusKey = (surgery.status || 'lila').toLowerCase();
        const cfg = STATUS_CONFIG[statusKey] || STATUS_CONFIG.lila;

        return {
            label,
            formattedDate: `${dayNum}/${d.getMonth() + 1}`,
            dayNum,
            monthShort,
            weekdayShort,
            isToday,
            isTomorrow,
            isPast,
            diffDays,
            cfg
        };
    };

    // === CLINICAL PATIENT NAME RESOLVER ===
    // Prioritizes real hospital/legal patient names over the cellphone pushname
    const getResolvedPatientInfo = useCallback((phone, convSenderName) => {
        const crm = crmContacts[phone];
        const surg = surgeriesMap[phone];
        const debt = debtsMap[phone];
        const hosp = hospitalPatientsMap[phone];

        // Clinical legal name priority
        const clinicalName = (crm?.nombre && crm?.id_paciente)
            ? crm.nombre
            : (surg?.paciente || hosp?.nombre || debt?.nombre || crm?.nombre || null);

        // WhatsApp / cellphone pseudonym
        const cellName = convSenderName || '';
        const isDifferent = Boolean(
            cellName && clinicalName &&
            cellName.trim().toLowerCase() !== clinicalName.trim().toLowerCase() &&
            cellName !== phone
        );

        return {
            displayName: clinicalName || cellName || phone,
            clinicalName,
            isClinical: !!clinicalName,
            cellName: isDifferent ? cellName : null,
            dni: crm?.dni || hosp?.dni || null,
            idPaciente: crm?.id_paciente || surg?.id_paciente || hosp?.id_paciente || null,
        };
    }, [crmContacts, surgeriesMap, debtsMap, hospitalPatientsMap]);

    // === FILTERED CONVERSATIONS — unread first ===
    const filtered = useMemo(() => {
        let list = conversations;
        if (searchQuery.trim()) {
            const q = searchQuery.toLowerCase();
            list = list.filter(c => {
                const info = getResolvedPatientInfo(c.phone, c.senderName);
                // Buscar por nombre clínico, nombre de contacto en el celular, teléfono o último mensaje
                const matchText = c.phone.includes(q)
                    || info.displayName.toLowerCase().includes(q)
                    || (info.cellName && info.cellName.toLowerCase().includes(q))
                    || c.lastMessage.toLowerCase().includes(q);
                if (matchText) return true;
                // Buscar por fecha de cirugía (ej: "6/5", "06/05")
                const surgery = surgeriesMap[c.phone];
                if (surgery?.fecha_cirugia) {
                    const d = new Date(surgery.fecha_cirugia + 'T12:00:00');
                    const dateStr = `${d.getDate()}/${d.getMonth() + 1}`;
                    const dateStrPadded = `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
                    if (dateStr.includes(q) || dateStrPadded.includes(q) || q.includes(dateStr) || q.includes(dateStrPadded)) return true;
                }
                return false;
            });
        }
        // Filter by quick operational filter
        if (quickFilter === 'today') {
            const now = new Date();
            const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
            list = list.filter(c => {
                const surg = surgeriesMap[c.phone];
                if (!surg?.fecha_cirugia) return false;
                const d = new Date(surg.fecha_cirugia + 'T12:00:00').getTime();
                return d === todayStart;
            });
        } else if (quickFilter === 'week') {
            const now = new Date();
            const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
            const next7Days = todayStart + (7 * 24 * 60 * 60 * 1000);
            list = list.filter(c => {
                const surg = surgeriesMap[c.phone];
                if (!surg?.fecha_cirugia) return false;
                const d = new Date(surg.fecha_cirugia + 'T12:00:00').getTime();
                return d >= todayStart && d <= next7Days;
            });
        } else if (quickFilter === 'revision') {
            list = list.filter(c => (surgeriesMap[c.phone]?.status || '').toLowerCase() === 'amarillo');
        } else if (quickFilter === 'autorizado') {
            list = list.filter(c => (surgeriesMap[c.phone]?.status || '').toLowerCase() === 'verde');
        } else if (quickFilter === 'unread') {
            list = list.filter(c => c.unreadCount > 0);
        } else if (quickFilter === 'con_deuda') {
            list = list.filter(c => !!debtsMap[c.phone]);
        }
        // Filter by debt category
        if (debtFilter !== 'all') {
            list = list.filter(c => {
                const debt = debtsMap[c.phone];
                if (debtFilter === 'con_deuda') return !!debt;
                return debt?.categoria === debtFilter;
            });
        }
        // Sort: unread first, then by date
        return [...list].sort((a, b) => {
            if (a.unreadCount > 0 && b.unreadCount === 0) return -1;
            if (b.unreadCount > 0 && a.unreadCount === 0) return 1;
            return new Date(b.lastDate) - new Date(a.lastDate);
        });
    }, [conversations, searchQuery, getResolvedPatientInfo, surgeriesMap, debtsMap, debtFilter, quickFilter]);

    // Total unread count
    const totalUnread = useMemo(() => conversations.reduce((sum, c) => sum + (c.unreadCount || 0), 0), [conversations]);

    // === HELPERS ===
    const formatTime = (dateStr) => {
        if (!dateStr) return '';
        return new Date(dateStr).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });
    };

    const formatDate = (dateStr) => {
        if (!dateStr) return '';
        const d = new Date(dateStr);
        const today = new Date();
        const yesterday = new Date(today); yesterday.setDate(yesterday.getDate() - 1);
        const time = d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });
        if (d.toDateString() === today.toDateString()) return time;
        if (d.toDateString() === yesterday.toDateString()) return 'Ayer';
        return d.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: '2-digit' });
    };

    const formatFullDate = (dateStr) => {
        if (!dateStr) return '';
        return new Date(dateStr).toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    };

    const groupedMessages = useMemo(() => {
        const groups = [];
        let lastDate = null;
        messages.forEach(msg => {
            const msgDate = new Date(msg.created_at).toDateString();
            if (msgDate !== lastDate) { groups.push({ type: 'date', date: msg.created_at }); lastDate = msgDate; }
            groups.push({ type: 'message', ...msg });
        });
        return groups;
    }, [messages]);

    const activeConv = useMemo(() => conversations.find(c => c.phone === selectedPhone) || null, [conversations, selectedPhone]);

    const activePatientInfo = useMemo(() => {
        if (!selectedPhone) return { displayName: '', clinicalName: null, cellName: null, isClinical: false, dni: null };
        return getResolvedPatientInfo(selectedPhone, activeConv?.senderName);
    }, [selectedPhone, activeConv, getResolvedPatientInfo]);

    const selectedContactName = activePatientInfo.displayName;

    // Observaciones parseadas de presupuesto del paciente actual (para autorizaciones e ID)
    const parsedBudgetObs = useMemo(() => {
        if (!patientContext?.budget?.observaciones) return null;
        return parseBudgetObservaciones(patientContext.budget.observaciones);
    }, [patientContext?.budget?.observaciones]);

    // ==========================================
    // RENDER MESSAGE CONTENT (images, audio, video, docs, text)
    // ==========================================
    const renderMessageContent = (msg) => {
        switch (msg.media_type) {
            case 'image':
            case 'sticker':
                return (
                    <div>
                        {msg.media_url ? (
                            <img
                                src={msg.media_url}
                                alt={msg.media_type === 'sticker' ? 'Sticker' : 'Imagen'}
                                className="msg-panel__bubble-image"
                                onClick={() => setLightboxUrl(msg.media_url)}
                                onError={(e) => { e.target.style.display = 'none'; }}
                                style={msg.media_type === 'sticker' ? {
                                    maxWidth: '160px', maxHeight: '160px',
                                    borderRadius: '4px', background: 'transparent',
                                } : undefined}
                            />
                        ) : (
                            <div style={{
                                display: 'flex', alignItems: 'center', gap: '8px',
                                padding: '10px 14px', borderRadius: '10px',
                                background: msg.direction === 'outgoing' ? 'rgba(0,0,0,0.04)' : 'rgba(0,0,0,0.03)',
                                fontSize: '0.8rem', color: '#94A3B8',
                                fontStyle: 'italic',
                            }}>
                                <span style={{ fontSize: '1.4rem' }}>{msg.media_type === 'sticker' ? '🏷️' : '🖼️'}</span>
                                <span>{msg.media_type === 'sticker' ? 'Sticker' : 'Imagen no disponible'}</span>
                            </div>
                        )}
                        {msg.content && msg.content !== '[image]' && msg.content !== '[sticker]' && msg.content !== '📷 Imagen' && (
                            <p className="msg-panel__bubble-text">{msg.content}</p>
                        )}
                    </div>
                );
            case 'audio':
                return (
                    <div className="msg-panel__audio-player">
                        <button
                            className="msg-panel__audio-play-btn"
                            onClick={() => toggleAudio(msg.id, msg.media_url)}
                            style={{ background: msg.direction === 'outgoing' ? 'rgba(0,0,0,0.08)' : '#25D366' }}
                        >
                            {playingAudio === msg.id ? <Pause size={14} color="#fff" /> : <Play size={14} color="#fff" />}
                        </button>
                        <div className="msg-panel__audio-bar">
                            <div className="msg-panel__audio-progress" style={{ width: playingAudio === msg.id ? '60%' : '0%' }} />
                        </div>
                        <Volume2 size={12} style={{ opacity: 0.4 }} />
                    </div>
                );
            case 'video':
                return (
                    <div>
                        <video src={msg.media_url} controls style={{ maxWidth: '280px', borderRadius: '8px', display: 'block' }} />
                        {msg.content && msg.content !== '[video]' && <p className="msg-panel__bubble-text">{msg.content}</p>}
                    </div>
                );
            case 'document':
                return (
                    <a href={msg.media_url} target="_blank" rel="noopener noreferrer" className="msg-panel__doc-link">
                        <Download size={16} />
                        <span>{msg.content || 'Documento adjunto'}</span>
                    </a>
                );
            default:
                return <p className="msg-panel__bubble-text">{msg.content}</p>;
        }
    };

    // ===========================
    //  RENDER
    // ===========================
    return (
        <div className="msg-panel" ref={panelContainerRef} style={{ userSelect: isDraggingSidebar ? 'none' : 'auto' }}>
            {/* ========== LEFT: Conversation List ========== */}
            <div className="msg-panel__sidebar" style={{ width: `${sidebarWidth}px`, minWidth: '320px', maxWidth: '750px' }}>
                <div className="msg-panel__sidebar-header">
                    <h3 className="msg-panel__sidebar-title">
                        <MessageSquare size={18} />
                        Mensajería
                        {totalUnread > 0 && (
                            <span className="msg-panel__total-badge">{totalUnread}</span>
                        )}
                    </h3>
                    <div style={{ display: 'flex', gap: '4px' }}>
                        {totalUnread > 0 && (
                            <button
                                className="msg-panel__btn-icon"
                                onClick={async (e) => {
                                    e.stopPropagation();
                                    try {
                                        await markAllAsRead();
                                        setConversations(prev => prev.map(c => ({ ...c, unreadCount: 0 })));
                                        addToast?.('✅ Todos los mensajes marcados como leídos', 'success');
                                    } catch (err) {
                                        addToast?.('Error al marcar como leídos', 'error');
                                    }
                                }}
                                title="Marcar todos como leídos"
                                style={{ color: '#16A34A' }}
                            >
                                <CheckCheck size={18} />
                            </button>
                        )}
                        <button className="msg-panel__btn-icon" onClick={() => setShowNewChat(true)} title="Nueva conversación">
                            <Plus size={18} />
                        </button>
                    </div>
                </div>

                {/* Barra compacta de Mensaje Automático ON/OFF (Control de Cirugías - line_b) */}
                <div style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '8px',
                    margin: '0 10px 6px',
                    padding: '6px 10px',
                    borderRadius: '10px',
                    background: autoReplyEnabled ? '#ECFDF5' : '#F8FAFC',
                    border: `1px solid ${autoReplyEnabled ? '#A7F3D0' : '#E2E8F0'}`,
                    flexShrink: 0,
                }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '7px', minWidth: 0 }}>
                        <span style={{
                            width: '8px',
                            height: '8px',
                            borderRadius: '50%',
                            background: autoReplyEnabled ? '#10B981' : '#94A3B8',
                            flexShrink: 0,
                        }} />
                        <span style={{
                            fontSize: '0.73rem',
                            fontWeight: 700,
                            color: autoReplyEnabled ? '#065F46' : '#475569',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                        }}>
                            Auto-respuesta: {autoReplyEnabled ? 'ACTIVA' : 'Apagada'}
                        </span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexShrink: 0 }}>
                        <button
                            type="button"
                            disabled={autoReplySaving}
                            onClick={handleToggleCirugiasAutoReply}
                            title={autoReplyEnabled ? 'Desactivar respuesta automática' : 'Activar respuesta automática al recibir mensajes'}
                            style={{
                                padding: '3px 9px',
                                borderRadius: '999px',
                                border: 'none',
                                background: autoReplyEnabled ? '#10B981' : '#CBD5E1',
                                color: autoReplyEnabled ? '#FFFFFF' : '#334155',
                                fontSize: '0.68rem',
                                fontWeight: 700,
                                cursor: autoReplySaving ? 'wait' : 'pointer',
                            }}
                        >
                            {autoReplyEnabled ? 'ON' : 'OFF'}
                        </button>
                        <button
                            type="button"
                            onClick={() => setShowAutoReplyModal(true)}
                            title="Editar texto y frecuencia del mensaje automático"
                            style={{
                                width: '24px',
                                height: '24px',
                                borderRadius: '7px',
                                border: '1px solid #CBD5E1',
                                background: '#FFFFFF',
                                color: '#475569',
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                cursor: 'pointer',
                            }}
                        >
                            <Settings size={12} />
                        </button>
                    </div>
                </div>

                {/* Modal de configuración de Auto-respuesta de Cirugías */}
                {showAutoReplyModal && (
                    <div
                        onClick={() => setShowAutoReplyModal(false)}
                        style={{
                            position: 'fixed',
                            inset: 0,
                            background: 'rgba(15, 23, 42, 0.45)',
                            zIndex: 9999,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            padding: '16px',
                        }}
                    >
                        <div
                            onClick={e => e.stopPropagation()}
                            style={{
                                background: '#FFFFFF',
                                borderRadius: '16px',
                                width: '100%',
                                maxWidth: '480px',
                                boxShadow: '0 20px 50px rgba(15, 23, 42, 0.25)',
                                overflow: 'hidden',
                            }}
                        >
                            <div style={{
                                padding: '14px 18px',
                                background: 'linear-gradient(135deg, #003B73, #0056A6)',
                                color: '#FFFFFF',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                            }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 700, fontSize: '0.92rem' }}>
                                    <Zap size={16} />
                                    Mensaje Automático — Control de Cirugías
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setShowAutoReplyModal(false)}
                                    style={{ background: 'rgba(255,255,255,0.16)', border: 'none', borderRadius: '8px', color: '#fff', width: '28px', height: '28px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
                                >
                                    <X size={15} />
                                </button>
                            </div>
                            <div style={{ padding: '18px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
                                <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 12px', borderRadius: '10px', background: '#F8FAFC', border: '1px solid #E2E8F0', cursor: 'pointer' }}>
                                    <div>
                                        <div style={{ fontSize: '0.82rem', fontWeight: 700, color: '#0F172A' }}>Activar respuesta automática</div>
                                        <div style={{ fontSize: '0.72rem', color: '#64748B' }}>Responde automáticamente cuando un paciente escribe a la línea de Cirugías</div>
                                    </div>
                                    <input
                                        type="checkbox"
                                        checked={autoReplyEnabled}
                                        onChange={e => setAutoReplyEnabled(e.target.checked)}
                                        style={{ width: '18px', height: '18px', accentColor: '#10B981', cursor: 'pointer' }}
                                    />
                                </label>

                                <div>
                                    <label style={{ display: 'block', fontSize: '0.76rem', fontWeight: 700, color: '#334155', marginBottom: '5px' }}>
                                        Texto del mensaje automático
                                    </label>
                                    <textarea
                                        rows={5}
                                        value={autoReplyMessage}
                                        onChange={e => setAutoReplyMessage(e.target.value)}
                                        style={{
                                            width: '100%',
                                            boxSizing: 'border-box',
                                            padding: '10px 12px',
                                            borderRadius: '10px',
                                            border: '1px solid #CBD5E1',
                                            fontSize: '0.82rem',
                                            lineHeight: 1.45,
                                            fontFamily: 'inherit',
                                            resize: 'vertical',
                                        }}
                                    />
                                </div>

                                <div>
                                    <label style={{ display: 'block', fontSize: '0.76rem', fontWeight: 700, color: '#334155', marginBottom: '5px' }}>
                                        No repetir al mismo paciente durante (minutos)
                                    </label>
                                    <input
                                        type="number"
                                        min={5}
                                        max={1440}
                                        value={autoReplyCooldown}
                                        onChange={e => setAutoReplyCooldown(parseInt(e.target.value, 10) || 60)}
                                        style={{
                                            width: '120px',
                                            padding: '7px 10px',
                                            borderRadius: '8px',
                                            border: '1px solid #CBD5E1',
                                            fontSize: '0.82rem',
                                        }}
                                    />
                                    <span style={{ marginLeft: '8px', fontSize: '0.72rem', color: '#64748B' }}>
                                        Evita múltiples respuestas si envía varias fotos seguidas.
                                    </span>
                                </div>

                                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', paddingTop: '4px' }}>
                                    <button
                                        type="button"
                                        onClick={() => setShowAutoReplyModal(false)}
                                        style={{ padding: '8px 14px', borderRadius: '9px', border: '1px solid #CBD5E1', background: '#FFFFFF', color: '#475569', fontSize: '0.8rem', fontWeight: 600, cursor: 'pointer' }}
                                    >
                                        Cancelar
                                    </button>
                                    <button
                                        type="button"
                                        disabled={autoReplySaving}
                                        onClick={handleSaveCirugiasAutoReplyConfig}
                                        style={{ padding: '8px 16px', borderRadius: '9px', border: 'none', background: '#003B73', color: '#FFFFFF', fontSize: '0.8rem', fontWeight: 700, cursor: autoReplySaving ? 'wait' : 'pointer' }}
                                    >
                                        {autoReplySaving ? 'Guardando...' : 'Guardar cambios'}
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>
                )}

                {/* Search */}
                <div className="msg-panel__search">
                    <Search size={15} className="msg-panel__search-icon" />
                    <input
                        type="text" placeholder="Buscar conversación..."
                        value={searchQuery} onChange={e => setSearchQuery(e.target.value)}
                        className="msg-panel__search-input"
                    />
                </div>

                {/* ── Quick Operational Filters Bar (Desplazable con rueda, arrastre o flechas) ── */}
                <div style={{ position: 'relative', flexShrink: 0, padding: '2px 8px 6px' }}>
                    {canScrollLeft && (
                        <button
                            type="button"
                            onClick={() => scrollFilters(-140)}
                            style={{
                                position: 'absolute',
                                left: '2px',
                                top: '50%',
                                transform: 'translateY(-50%)',
                                zIndex: 6,
                                width: '24px',
                                height: '24px',
                                borderRadius: '50%',
                                background: '#FFFFFF',
                                border: '1px solid #CBD5E1',
                                boxShadow: '0 2px 5px rgba(0,0,0,0.12)',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                cursor: 'pointer',
                                color: '#1E293B',
                                padding: 0
                            }}
                            title="Ver filtros anteriores"
                        >
                            <ChevronLeft size={14} />
                        </button>
                    )}

                    {canScrollRight && (
                        <button
                            type="button"
                            onClick={() => scrollFilters(140)}
                            style={{
                                position: 'absolute',
                                right: '2px',
                                top: '50%',
                                transform: 'translateY(-50%)',
                                zIndex: 6,
                                width: '24px',
                                height: '24px',
                                borderRadius: '50%',
                                background: '#FFFFFF',
                                border: '1px solid #CBD5E1',
                                boxShadow: '0 2px 5px rgba(0,0,0,0.12)',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                cursor: 'pointer',
                                color: '#1E293B',
                                padding: 0
                            }}
                            title="Ver más filtros"
                        >
                            <ChevronRight size={14} />
                        </button>
                    )}

                    <div
                        ref={filtersBarRef}
                        onScroll={checkPillsScroll}
                        onMouseDown={handlePillsMouseDown}
                        onMouseMove={handlePillsMouseMove}
                        onMouseUp={handlePillsMouseUp}
                        onMouseLeave={handlePillsMouseUp}
                        className="msg-panel__quick-filters"
                        style={{
                            display: 'flex', gap: '6px', padding: '2px 8px 6px',
                            overflowX: 'auto',
                            scrollbarWidth: 'thin',
                            scrollbarColor: '#CBD5E1 transparent',
                            cursor: isPillsDragging ? 'grabbing' : 'grab',
                            userSelect: isPillsDragging ? 'none' : 'auto',
                            scrollBehavior: 'smooth'
                        }}
                    >
                        <button
                            onClick={() => handlePillClick(() => { setQuickFilter('all'); setDebtFilter('all'); })}
                            style={{
                                display: 'inline-flex', alignItems: 'center', gap: '5px',
                                padding: '4px 10px', borderRadius: '16px', border: '1px solid',
                                fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap',
                                background: quickFilter === 'all' && debtFilter === 'all' ? '#1E293B' : '#FFFFFF',
                                borderColor: quickFilter === 'all' && debtFilter === 'all' ? '#1E293B' : '#E2E8F0',
                                color: quickFilter === 'all' && debtFilter === 'all' ? '#FFFFFF' : '#475569',
                                boxShadow: quickFilter === 'all' && debtFilter === 'all' ? '0 2px 4px rgba(0,0,0,0.1)' : 'none',
                                transition: 'all 0.15s',
                                flexShrink: 0
                            }}
                        >
                            Todos <span style={{ opacity: 0.75, fontSize: '0.66rem' }}>({conversations.length})</span>
                        </button>

                        {filterCounts.todayCount > 0 && (
                            <button
                                onClick={() => handlePillClick(() => { setQuickFilter(quickFilter === 'today' ? 'all' : 'today'); setDebtFilter('all'); })}
                                style={{
                                    display: 'inline-flex', alignItems: 'center', gap: '4px',
                                    padding: '4px 10px', borderRadius: '16px', border: '1px solid',
                                    fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap',
                                    background: quickFilter === 'today' ? '#DC2626' : '#FEF2F2',
                                    borderColor: quickFilter === 'today' ? '#DC2626' : '#FCA5A5',
                                    color: quickFilter === 'today' ? '#FFFFFF' : '#B91C1C',
                                    boxShadow: quickFilter === 'today' ? '0 2px 6px rgba(220,38,38,0.25)' : 'none',
                                    transition: 'all 0.15s',
                                    flexShrink: 0
                                }}
                            >
                                🔴 Turnos Hoy <span style={{ fontSize: '0.68rem', fontWeight: 800 }}>({filterCounts.todayCount})</span>
                            </button>
                        )}

                        {filterCounts.weekCount > 0 && (
                            <button
                                onClick={() => handlePillClick(() => { setQuickFilter(quickFilter === 'week' ? 'all' : 'week'); setDebtFilter('all'); })}
                                style={{
                                    display: 'inline-flex', alignItems: 'center', gap: '4px',
                                    padding: '4px 10px', borderRadius: '16px', border: '1px solid',
                                    fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap',
                                    background: quickFilter === 'week' ? '#2563EB' : '#EFF6FF',
                                    borderColor: quickFilter === 'week' ? '#2563EB' : '#BFDBFE',
                                    color: quickFilter === 'week' ? '#FFFFFF' : '#1D4ED8',
                                    boxShadow: quickFilter === 'week' ? '0 2px 6px rgba(37,99,235,0.25)' : 'none',
                                    transition: 'all 0.15s',
                                    flexShrink: 0
                                }}
                            >
                                📅 Esta Semana <span style={{ fontSize: '0.68rem', fontWeight: 800 }}>({filterCounts.weekCount})</span>
                            </button>
                        )}

                        {filterCounts.revisionCount > 0 && (
                            <button
                                onClick={() => handlePillClick(() => { setQuickFilter(quickFilter === 'revision' ? 'all' : 'revision'); setDebtFilter('all'); })}
                                style={{
                                    display: 'inline-flex', alignItems: 'center', gap: '4px',
                                    padding: '4px 10px', borderRadius: '16px', border: '1px solid',
                                    fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap',
                                    background: quickFilter === 'revision' ? '#BE185D' : '#FDF2F8',
                                    borderColor: quickFilter === 'revision' ? '#BE185D' : '#F472B6',
                                    color: quickFilter === 'revision' ? '#FFFFFF' : '#BE185D',
                                    boxShadow: quickFilter === 'revision' ? '0 2px 6px rgba(190,24,93,0.25)' : 'none',
                                    transition: 'all 0.15s',
                                    flexShrink: 0
                                }}
                            >
                                🌸 En Revisión <span style={{ fontSize: '0.68rem', fontWeight: 800 }}>({filterCounts.revisionCount})</span>
                            </button>
                        )}

                        {filterCounts.autorizadoCount > 0 && (
                            <button
                                onClick={() => handlePillClick(() => { setQuickFilter(quickFilter === 'autorizado' ? 'all' : 'autorizado'); setDebtFilter('all'); })}
                                style={{
                                    display: 'inline-flex', alignItems: 'center', gap: '4px',
                                    padding: '4px 10px', borderRadius: '16px', border: '1px solid',
                                    fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap',
                                    background: quickFilter === 'autorizado' ? '#15803D' : '#F0FDF4',
                                    borderColor: quickFilter === 'autorizado' ? '#15803D' : '#86EFAC',
                                    color: quickFilter === 'autorizado' ? '#FFFFFF' : '#15803D',
                                    boxShadow: quickFilter === 'autorizado' ? '0 2px 6px rgba(21,128,61,0.25)' : 'none',
                                    transition: 'all 0.15s',
                                    flexShrink: 0
                                }}
                            >
                                🟢 Autorizados <span style={{ fontSize: '0.68rem', fontWeight: 800 }}>({filterCounts.autorizadoCount})</span>
                            </button>
                        )}

                        {filterCounts.unreadCount > 0 && (
                            <button
                                onClick={() => handlePillClick(() => { setQuickFilter(quickFilter === 'unread' ? 'all' : 'unread'); setDebtFilter('all'); })}
                                style={{
                                    display: 'inline-flex', alignItems: 'center', gap: '4px',
                                    padding: '4px 10px', borderRadius: '16px', border: '1px solid',
                                    fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap',
                                    background: quickFilter === 'unread' ? '#2563EB' : '#EFF6FF',
                                    borderColor: quickFilter === 'unread' ? '#2563EB' : '#93C5FD',
                                    color: quickFilter === 'unread' ? '#FFFFFF' : '#1D4ED8',
                                    boxShadow: quickFilter === 'unread' ? '0 2px 6px rgba(37,99,235,0.25)' : 'none',
                                    transition: 'all 0.15s',
                                    flexShrink: 0
                                }}
                            >
                                📬 Sin Leer <span style={{ fontSize: '0.68rem', fontWeight: 800 }}>({filterCounts.unreadCount})</span>
                            </button>
                        )}

                        {filterCounts.debtCount > 0 && (
                            <button
                                onClick={() => handlePillClick(() => { setQuickFilter(quickFilter === 'con_deuda' ? 'all' : 'con_deuda'); setDebtFilter(quickFilter === 'con_deuda' ? 'all' : 'con_deuda'); })}
                                style={{
                                    display: 'inline-flex', alignItems: 'center', gap: '4px',
                                    padding: '4px 10px', borderRadius: '16px', border: '1px solid',
                                    fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap',
                                    background: quickFilter === 'con_deuda' ? '#DC2626' : '#FEF2F2',
                                    borderColor: quickFilter === 'con_deuda' ? '#DC2626' : '#FECACA',
                                    color: quickFilter === 'con_deuda' ? '#FFFFFF' : '#DC2626',
                                    boxShadow: quickFilter === 'con_deuda' ? '0 2px 6px rgba(220,38,38,0.25)' : 'none',
                                    transition: 'all 0.15s',
                                    flexShrink: 0
                                }}
                            >
                                💰 Con Deuda <span style={{ fontSize: '0.68rem', fontWeight: 800 }}>({filterCounts.debtCount})</span>
                            </button>
                        )}
                    </div>
                </div>

                {/* New Chat Form */}
                {showNewChat && (
                    <div className="msg-panel__new-chat animate-fade-in">
                        <div className="msg-panel__new-chat-header">
                            <span style={{ fontWeight: 600, fontSize: '0.82rem' }}>Nueva conversación</span>
                            <button className="msg-panel__btn-icon" onClick={() => { setShowNewChat(false); setPatientResults([]); setSelectedPatient(null); }}>
                                <X size={15} />
                            </button>
                        </div>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                            <div style={{ position: 'relative' }}>
                                <Phone size={14} style={{ position: 'absolute', left: '10px', top: '9px', color: '#94A3B8' }} />
                                <input type="tel" placeholder="Número de teléfono" value={newChatPhone}
                                    onChange={e => setNewChatPhone(e.target.value)}
                                    className="msg-panel__new-chat-input" style={{ paddingLeft: '32px' }}
                                />
                            </div>
                            <div style={{ position: 'relative' }}>
                                <User size={14} style={{ position: 'absolute', left: '10px', top: '9px', color: '#94A3B8' }} />
                                <input type="text" placeholder="Buscar paciente o ingresar nombre..."
                                    value={newChatName} onChange={e => handlePatientSearch(e.target.value)}
                                    className="msg-panel__new-chat-input" style={{ paddingLeft: '32px' }}
                                />
                                {patientResults.length > 0 && (
                                    <div className="msg-panel__patient-results animate-fade-in">
                                        {patientResults.map(p => (
                                            <button key={p.id_paciente} className="msg-panel__patient-item" onClick={() => selectPatientResult(p)}>
                                                <span style={{ fontWeight: 600 }}>{p.nombre}</span>
                                                {p.dni && <span style={{ color: '#94A3B8', fontSize: '0.72rem' }}>DNI: {p.dni}</span>}
                                            </button>
                                        ))}
                                    </div>
                                )}
                                {patientSearching && <div style={{ position: 'absolute', right: '10px', top: '9px' }}><Loader size={14} className="msg-panel__spinner" /></div>}
                            </div>
                            {selectedPatient && (
                                <div className="msg-panel__selected-patient animate-fade-in">
                                    <User size={13} />
                                    <span>{selectedPatient.nombre}</span>
                                    {selectedPatient.dni && <span style={{ color: '#64748B' }}>· DNI {selectedPatient.dni}</span>}
                                    <button onClick={() => { setSelectedPatient(null); setNewChatName(''); setNewChatPhone(''); }} style={{ marginLeft: 'auto', background: 'none', border: 'none', cursor: 'pointer', color: '#94A3B8' }}>
                                        <X size={13} />
                                    </button>
                                </div>
                            )}
                            {selectedPatient && !selectedPatient.telefono && (
                                <div style={{
                                    padding: '8px 10px', borderRadius: '6px',
                                    background: '#FEF2F2', border: '1px solid #FECACA',
                                    fontSize: '0.72rem', color: '#B91C1C',
                                    display: 'flex', alignItems: 'center', gap: '6px'
                                }}>
                                    <AlertTriangle size={14} style={{ flexShrink: 0 }} />
                                    <span><strong>Sin teléfono en HC.</strong> Ingrese el número del paciente o familiar arriba para vincularlo automáticamente.</span>
                                </div>
                            )}
                            {selectedPatient && selectedPatient.telefono && (
                                <div style={{
                                    padding: '6px 10px', borderRadius: '6px',
                                    background: '#F0FDF4', border: '1px solid #BBF7D0',
                                    fontSize: '0.72rem', color: '#15803D',
                                    display: 'flex', alignItems: 'center', gap: '6px'
                                }}>
                                    <CheckCircle size={13} style={{ flexShrink: 0 }} />
                                    <span>Teléfono registrado en HC: <strong>{selectedPatient.telefono}</strong></span>
                                </div>
                            )}
                            <button className="msg-panel__new-chat-submit" onClick={handleStartNewChat} disabled={!newChatPhone.trim()}>
                                <MessageSquare size={14} /> Iniciar Conversación
                            </button>
                        </div>
                    </div>
                )}

                {/* Conversation List */}
                <div className="msg-panel__conv-list">
                    {loading ? (
                        <div className="msg-panel__empty"><Loader size={24} className="msg-panel__spinner" /><span>Cargando...</span></div>
                    ) : filtered.length === 0 ? (
                        <div className="msg-panel__empty"><MessageSquare size={32} strokeWidth={1.2} /><span>Sin conversaciones para este filtro</span></div>
                    ) : (
                        filtered.map(conv => {
                            const patientInfo = getResolvedPatientInfo(conv.phone, conv.senderName);
                            const name = patientInfo.displayName;
                            const isActive = selectedPhone === conv.phone;
                            const hasUnread = conv.unreadCount > 0;
                            const dateInfo = getDateInfo(conv.phone);
                            const debt = debtsMap[conv.phone];
                            const catCfg = debt ? (CATEGORIAS_DEUDOR[debt.categoria] || CATEGORIAS_DEUDOR.sin_gestionar) : null;
                            const statusCfg = dateInfo?.cfg || (debt ? { accent: '#DC2626', color: '#B91C1C', bg: '#FEF2F2', border: '#FCA5A5', label: 'Con Deuda' } : null);

                            return (
                                <button
                                    key={conv.phone}
                                    className={`msg-panel__conv-item ${isActive ? 'msg-panel__conv-item--active' : ''} ${hasUnread ? 'msg-panel__conv-item--unread' : ''}`}
                                    onClick={() => setSelectedPhone(conv.phone)}
                                    style={{
                                        borderLeft: `4px solid ${statusCfg ? statusCfg.accent : '#CBD5E1'}`
                                    }}
                                >
                                    <div className="msg-panel__conv-avatar" style={{
                                        background: statusCfg ? `linear-gradient(135deg, ${statusCfg.accent}, ${statusCfg.color})` : undefined
                                    }}>
                                        {name.charAt(0).toUpperCase()}
                                    </div>
                                    <div className="msg-panel__conv-info">
                                        {/* ── FILA 1: FECHA Y ESTADO DESTACADOS (PROTAGONISTA VISUAL) ── */}
                                        {dateInfo && (
                                            <div style={{
                                                display: 'flex',
                                                alignItems: 'center',
                                                justifyContent: 'space-between',
                                                gap: '6px',
                                                marginBottom: '6px'
                                            }}>
                                                {/* Chip de Fecha de Alto Impacto */}
                                                <div style={{
                                                    display: 'inline-flex',
                                                    alignItems: 'center',
                                                    gap: '5px',
                                                    padding: '2px 8px',
                                                    borderRadius: '6px',
                                                    fontSize: '0.74rem',
                                                    fontWeight: 800,
                                                    letterSpacing: '0.01em',
                                                    background: dateInfo.isToday
                                                        ? '#DC2626'
                                                        : (dateInfo.isTomorrow ? '#D97706' : '#1E293B'),
                                                    color: '#FFFFFF',
                                                    boxShadow: dateInfo.isToday ? '0 2px 5px rgba(220,38,38,0.25)' : 'none'
                                                }}>
                                                    <Calendar size={12} strokeWidth={2.8} />
                                                    <span>{dateInfo.label}</span>
                                                </div>

                                                {/* Chip de Estado Quirúrgico */}
                                                <span style={{
                                                    display: 'inline-flex',
                                                    alignItems: 'center',
                                                    gap: '4px',
                                                    padding: '2px 8px',
                                                    borderRadius: '6px',
                                                    fontSize: '0.7rem',
                                                    fontWeight: 700,
                                                    background: dateInfo.cfg.bg,
                                                    color: dateInfo.cfg.color,
                                                    border: `1px solid ${dateInfo.cfg.border}`,
                                                    textTransform: 'uppercase',
                                                    letterSpacing: '0.01em'
                                                }}>
                                                    <span style={{
                                                        width: '6px', height: '6px', borderRadius: '50%',
                                                        background: dateInfo.cfg.color, display: 'inline-block'
                                                    }} />
                                                    {dateInfo.cfg.label}
                                                </span>
                                            </div>
                                        )}

                                        {/* ── FILA 2: Nombre del Contacto y Hora ── */}
                                        <div className="msg-panel__conv-top">
                                            <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0, flex: 1 }}>
                                                <span className={`msg-panel__conv-name ${hasUnread ? 'msg-panel__conv-name--bold' : ''}`}>
                                                    {name}
                                                </span>
                                                {patientInfo.cellName && (
                                                    <span style={{
                                                        fontSize: '0.67rem',
                                                        color: '#64748B',
                                                        whiteSpace: 'nowrap',
                                                        overflow: 'hidden',
                                                        textOverflow: 'ellipsis',
                                                        display: 'inline-flex',
                                                        alignItems: 'center',
                                                        gap: '2px',
                                                        marginTop: '1px'
                                                    }}>
                                                        📱 Celu: {patientInfo.cellName}
                                                    </span>
                                                )}
                                            </div>
                                            <span className="msg-panel__conv-time">
                                                {formatDate(conv.lastDate)}
                                            </span>
                                        </div>

                                        {/* ── FILA 3: Vista Previa del Mensaje y Contador No Leídos ── */}
                                        <div className="msg-panel__conv-bottom">
                                            <span className="msg-panel__conv-preview">
                                                {conv.direction === 'outgoing' && (
                                                    <span style={{ color: '#2563EB', fontWeight: 800, marginRight: '2px' }}>✓ </span>
                                                )}
                                                {conv.lastMessage.length > 55 ? conv.lastMessage.slice(0, 55) + '...' : conv.lastMessage}
                                            </span>
                                            {hasUnread && (
                                                <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexShrink: 0 }}>
                                                    <button
                                                        className="msg-panel__btn-read"
                                                        onClick={async (e) => {
                                                            e.stopPropagation();
                                                            await markAsRead(conv.phone);
                                                            setConversations(prev => prev.map(c =>
                                                                c.phone === conv.phone ? { ...c, unreadCount: 0 } : c
                                                            ));
                                                        }}
                                                        title="Marcar como leído"
                                                    >
                                                        <CheckCheck size={12} />
                                                    </button>
                                                    <span className="msg-panel__conv-badge">{conv.unreadCount}</span>
                                                </div>
                                            )}
                                        </div>

                                        {/* ── FILA 4: Deuda del Paciente (si aplica) ── */}
                                        {debt && (
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '5px' }}>
                                                <span style={{
                                                    display: 'inline-flex', alignItems: 'center', gap: '4px',
                                                    padding: '2px 8px', borderRadius: '6px',
                                                    background: '#FEF2F2', color: '#DC2626',
                                                    border: '1px solid #FECACA',
                                                    fontSize: '0.68rem', fontWeight: 700
                                                }}>
                                                    💰 ${Number(debt.deuda_total).toLocaleString('es-AR')}
                                                </span>
                                                {catCfg && (
                                                    <span style={{
                                                        display: 'inline-flex', alignItems: 'center', gap: '3px',
                                                        padding: '2px 6px', borderRadius: '6px',
                                                        background: catCfg.bg, color: catCfg.color,
                                                        border: `1px solid ${catCfg.color}25`,
                                                        fontSize: '0.65rem', fontWeight: 600
                                                    }}>
                                                        {catCfg.icon} {catCfg.label}
                                                    </span>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                </button>
                            );
                        })
                    )}
                </div>

                <div className="msg-panel__sidebar-footer">
                    <button className="msg-panel__btn-icon" onClick={loadConversations} title="Actualizar"><RefreshCw size={15} /></button>
                    <span style={{ fontSize: '0.7rem', color: '#94A3B8' }}>
                        {conversations.length} conversación{conversations.length !== 1 ? 'es' : ''}
                    </span>
                </div>
            </div>

            {/* ── Resizer Splitter Bar (Ancho ajustable 320px - 750px) ── */}
            <div
                className={`msg-panel__resizer ${isDraggingSidebar ? 'msg-panel__resizer--dragging' : ''}`}
                onMouseDown={handleMouseDownResizer}
                onDoubleClick={() => {
                    setSidebarWidth(440);
                    localStorage.setItem('msg_panel_sidebar_width', '440');
                }}
                title="Arrastrar para ajustar el ancho de la lista de conversaciones (320px - 750px) • Doble clic para restablecer (440px)"
            >
                <div style={{
                    width: '2px',
                    height: '32px',
                    borderRadius: '2px',
                    background: isDraggingSidebar ? '#FFFFFF' : '#CBD5E1'
                }} />
            </div>

            {/* ========== RIGHT: Chat View ========== */}
            <div className="msg-panel__chat">
                {!selectedPhone ? (
                    <div style={{
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        justifyContent: 'center',
                        height: '100%',
                        padding: '40px 24px',
                        background: '#F8FAFC',
                        textAlign: 'center'
                    }}>
                        <div style={{
                            width: '72px', height: '72px', borderRadius: '20px',
                            background: 'linear-gradient(135deg, #1E40AF, #3B82F6)',
                            display: 'flex', alignItems: 'center', justifyContent: 'center',
                            color: '#FFFFFF',
                            boxShadow: '0 10px 25px -5px rgba(30, 64, 175, 0.25)',
                            marginBottom: '20px'
                        }}>
                            <MessageSquare size={36} strokeWidth={2} />
                        </div>
                        <h2 style={{ fontSize: '1.4rem', fontWeight: 800, color: '#0F172A', margin: '0 0 6px 0' }}>
                            Centro de Mensajería Sanatorio Argentino
                        </h2>
                        <p style={{ fontSize: '0.88rem', color: '#64748B', maxWidth: '480px', margin: '0 0 28px 0', lineHeight: 1.5 }}>
                            Atención de pacientes vía WhatsApp oficial, confirmación de cirugías y turnos ambulatorios. Seleccione una conversación de la columna izquierda para responder.
                        </p>

                        {/* 3 Tarjetas operativas clave */}
                        <div style={{
                            display: 'grid',
                            gridTemplateColumns: 'repeat(3, 1fr)',
                            gap: '14px',
                            width: '100%',
                            maxWidth: '560px'
                        }}>
                            <div style={{
                                background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: '12px',
                                padding: '16px', boxShadow: '0 2px 4px rgba(0,0,0,0.02)'
                            }}>
                                <div style={{ fontSize: '0.72rem', fontWeight: 700, color: '#DC2626', textTransform: 'uppercase' }}>
                                    Sin Responder
                                </div>
                                <div style={{ fontSize: '1.75rem', fontWeight: 800, color: '#DC2626', margin: '4px 0' }}>
                                    {totalUnread}
                                </div>
                                <div style={{ fontSize: '0.72rem', color: '#64748B' }}>
                                    Mensajes pendientes
                                </div>
                            </div>

                            <div style={{
                                background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: '12px',
                                padding: '16px', boxShadow: '0 2px 4px rgba(0,0,0,0.02)'
                            }}>
                                <div style={{ fontSize: '0.72rem', fontWeight: 700, color: '#1E40AF', textTransform: 'uppercase' }}>
                                    Turnos Hoy
                                </div>
                                <div style={{ fontSize: '1.75rem', fontWeight: 800, color: '#1D4ED8', margin: '4px 0' }}>
                                    {filterCounts.todayCount}
                                </div>
                                <div style={{ fontSize: '0.72rem', color: '#64748B' }}>
                                    Cirugías para hoy
                                </div>
                            </div>

                            <div style={{
                                background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: '12px',
                                padding: '16px', boxShadow: '0 2px 4px rgba(0,0,0,0.02)'
                            }}>
                                <div style={{ fontSize: '0.72rem', fontWeight: 700, color: '#BE185D', textTransform: 'uppercase' }}>
                                    En Revisión
                                </div>
                                <div style={{ fontSize: '1.75rem', fontWeight: 800, color: '#BE185D', margin: '4px 0' }}>
                                    {filterCounts.revisionCount}
                                </div>
                                <div style={{ fontSize: '0.72rem', color: '#64748B' }}>
                                    Por autorizar
                                </div>
                            </div>
                        </div>
                    </div>
                ) : (
                    <>
                        {/* Chat Header with Patient Context */}
                        <div className="msg-panel__chat-header" style={{ flexDirection: 'column', alignItems: 'stretch', padding: 0 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '10px 16px' }}>
                                <button className="msg-panel__btn-icon msg-panel__back-btn" onClick={() => setSelectedPhone(null)}>
                                    <ArrowLeft size={18} />
                                </button>
                                <div className="msg-panel__chat-header-avatar">{activePatientInfo.displayName.charAt(0).toUpperCase()}</div>
                                <div className="msg-panel__chat-header-info" style={{ flex: 1 }}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                        <span className="msg-panel__chat-header-name">{activePatientInfo.displayName}</span>
                                        {activePatientInfo.cellName && (
                                            <span style={{
                                                fontSize: '0.68rem',
                                                padding: '1px 8px',
                                                borderRadius: '10px',
                                                background: 'rgba(255,255,255,0.2)',
                                                color: '#E0F2FE',
                                                fontWeight: 600,
                                            }}>
                                                📱 Celu: {activePatientInfo.cellName}
                                            </span>
                                        )}
                                        {activePatientInfo.dni && (
                                            <span style={{
                                                fontSize: '0.7rem',
                                                color: 'rgba(255,255,255,0.7)',
                                                fontFamily: 'ui-monospace, monospace',
                                            }}>
                                                DNI {activePatientInfo.dni}
                                            </span>
                                        )}
                                    </div>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                        <span className="msg-panel__chat-header-phone" style={{ userSelect: 'text', cursor: 'text' }}><Phone size={11} /> {selectedPhone}</span>
                                        <button
                                            onClick={() => { navigator.clipboard?.writeText(selectedPhone).then(() => addToast?.('📋 Número copiado', 'success')).catch(() => { }); }}
                                            style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'rgba(255,255,255,0.5)', padding: '1px', display: 'inline-flex', alignItems: 'center', transition: 'color 0.15s' }}
                                            onMouseOver={e => e.currentTarget.style.color = '#fff'}
                                            onMouseOut={e => e.currentTarget.style.color = 'rgba(255,255,255,0.5)'}
                                            title="Copiar número"
                                        >
                                            <Copy size={11} />
                                        </button>
                                        {currentLine ? (
                                            <span
                                                onClick={() => setShowChangeLineModal(true)}
                                                style={{
                                                    display: 'inline-flex', alignItems: 'center', gap: '3px',
                                                    padding: '1px 8px', borderRadius: '10px',
                                                    background: `${currentLine.color}30`, fontSize: '0.65rem',
                                                    cursor: 'pointer', transition: 'all 0.15s', fontWeight: 600,
                                                    color: currentLine.color === '#0088CC' ? '#0077B6' : '#128C7E',
                                                }}
                                                title="Cambiar línea"
                                            >
                                                <span style={{
                                                    width: '5px', height: '5px', borderRadius: '50%',
                                                    background: currentLine.color, display: 'inline-block',
                                                }} />
                                                {currentLine.label} ···{currentLine.phone.slice(-4)}
                                            </span>
                                        ) : (
                                            <span style={{
                                                display: 'inline-flex', alignItems: 'center', gap: '3px',
                                                padding: '1px 8px', borderRadius: '10px',
                                                background: 'rgba(234,179,8,0.2)', fontSize: '0.65rem',
                                                color: '#B45309',
                                            }}>
                                                ⚠️ Sin línea
                                            </span>
                                        )}
                                    </div>
                                </div>
                                {/* Quick info badges */}
                                {patientContext?.surgery && (
                                    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                                        {patientContext.surgery.fecha_cirugia && (
                                            <span className="msg-panel__context-badge" style={{ background: '#EFF6FF', color: '#2563EB' }}>
                                                <Calendar size={12} />
                                                {new Date(patientContext.surgery.fecha_cirugia + 'T12:00:00').toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' })}
                                            </span>
                                        )}
                                        {patientContext.surgery.obra_social && (
                                            <span className="msg-panel__context-badge" style={{ background: '#F0FDF4', color: '#16A34A' }}>
                                                <Shield size={12} />
                                                {patientContext.surgery.obra_social.length > 25
                                                    ? patientContext.surgery.obra_social.slice(0, 25) + '…'
                                                    : patientContext.surgery.obra_social}
                                            </span>
                                        )}
                                        {patientContext.surgery.medico && (
                                            <span className="msg-panel__context-badge" style={{ background: '#F5F3FF', color: '#7C3AED' }}>
                                                <Stethoscope size={12} />
                                                {patientContext.surgery.medico.length > 25
                                                    ? patientContext.surgery.medico.slice(0, 25) + '…'
                                                    : patientContext.surgery.medico}
                                            </span>
                                        )}
                                        {patientContext.budget && (
                                            <button
                                                className="msg-panel__context-badge"
                                                style={{ background: '#FFFBEB', color: '#D97706', cursor: 'pointer', border: 'none' }}
                                                onClick={() => setShowBudgetDetail(prev => !prev)}
                                            >
                                                <DollarSign size={12} />
                                                ${Number(patientContext.budget.importe_total || 0).toLocaleString('es-AR')}
                                                {showBudgetDetail ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                                            </button>
                                        )}
                                        {patientContext.debt && (
                                            <span className="msg-panel__context-badge" style={{ background: '#FEF2F2', color: '#DC2626' }}>
                                                💰 Deuda: ${Number(patientContext.debt.deuda_total || 0).toLocaleString('es-AR')}
                                                {patientContext.debt.categoria && (
                                                    <span style={{
                                                        marginLeft: '4px', padding: '1px 6px', borderRadius: '6px',
                                                        background: (CATEGORIAS_DEUDOR[patientContext.debt.categoria] || CATEGORIAS_DEUDOR.sin_gestionar).bg,
                                                        color: (CATEGORIAS_DEUDOR[patientContext.debt.categoria] || CATEGORIAS_DEUDOR.sin_gestionar).color,
                                                        fontSize: '0.62rem', fontWeight: 700,
                                                    }}>
                                                        {(CATEGORIAS_DEUDOR[patientContext.debt.categoria] || CATEGORIAS_DEUDOR.sin_gestionar).label}
                                                    </span>
                                                )}
                                            </span>
                                        )}
                                    </div>
                                )}
                            </div>
                            {/* Standalone debt badge (when no surgery context but has debt) */}
                            {!patientContext?.surgery && debtsMap[selectedPhone] && (
                                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center', padding: '0 16px 6px' }}>
                                    <span className="msg-panel__context-badge" style={{ background: '#FEF2F2', color: '#DC2626' }}>
                                        💰 Deuda: ${Number(debtsMap[selectedPhone].deuda_total || 0).toLocaleString('es-AR')}
                                    </span>
                                    {(() => {
                                        const catCfg = CATEGORIAS_DEUDOR[debtsMap[selectedPhone].categoria] || CATEGORIAS_DEUDOR.sin_gestionar;
                                        return (
                                            <span className="msg-panel__context-badge" style={{ background: catCfg.bg, color: catCfg.color }}>
                                                {catCfg.icon} {catCfg.label}
                                            </span>
                                        );
                                    })()}
                                    <span className="msg-panel__context-badge" style={{ background: '#F8FAFC', color: '#64748B' }}>
                                        {debtsMap[selectedPhone].cantidad_facturas} factura{debtsMap[selectedPhone].cantidad_facturas !== 1 ? 's' : ''}
                                    </span>
                                </div>
                            )}
                            {/* Budget Detail Dropdown with Autorizaciones & Primeros Renglones */}
                            {showBudgetDetail && patientContext?.budget && (
                                <div className="msg-panel__budget-dropdown animate-fade-in" style={{
                                    background: '#FFFFFF',
                                    border: '1.5px solid #BFDBFE',
                                    borderRadius: '8px',
                                    margin: '8px 16px',
                                    padding: '12px',
                                    boxShadow: '0 4px 12px rgba(0,0,0,0.08)'
                                }}>
                                    <div className="msg-panel__budget-header-row" style={{ display: 'flex', alignItems: 'center', marginBottom: '8px' }}>
                                        <FileText size={14} style={{ color: '#2563EB', marginRight: '6px' }} />
                                        <span style={{ fontWeight: 800, color: '#1E40AF', fontSize: '0.82rem' }}>
                                            Detalle de Presupuesto Quirúrgico
                                        </span>
                                        {patientContext.surgery?.medico && (
                                            <span style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: '4px', color: '#64748B', fontSize: '0.72rem' }}>
                                                <Stethoscope size={12} /> {patientContext.surgery.medico}
                                            </span>
                                        )}
                                    </div>

                                    {/* Bloque Destacado de ID Autorización y Cobertura */}
                                    {(parsedBudgetObs?.idRef || patientContext.budget.id_presupuesto) && (
                                        <div style={{
                                            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                                            padding: '7px 10px', borderRadius: '6px',
                                            background: '#FEF3C7', border: '1px solid #F59E0B',
                                            marginBottom: '8px', fontSize: '0.74rem', fontWeight: 800, color: '#92400E',
                                            flexWrap: 'wrap', gap: '6px'
                                        }}>
                                            <span style={{ fontFamily: 'ui-monospace, monospace' }}>
                                                🔑 ID AUTORIZACIÓN: {parsedBudgetObs?.idRef || `#${patientContext.budget.id_presupuesto}`}
                                            </span>
                                            {parsedBudgetObs?.cobertura && (
                                                <span style={{ fontSize: '0.7rem', fontWeight: 700, color: '#1E40AF', background: '#DBEAFE', padding: '1px 8px', borderRadius: '4px' }}>
                                                    🛡️ {parsedBudgetObs.cobertura}
                                                </span>
                                            )}
                                        </div>
                                    )}

                                    {/* Primeros Renglones (Lectura rápida para autorizaciones) */}
                                    {parsedBudgetObs?.primerosRenglones && (
                                        <div style={{
                                            padding: '8px 10px', borderRadius: '6px',
                                            background: '#F8FAFC', border: '1px solid #E2E8F0',
                                            marginBottom: '8px', fontSize: '0.7rem', color: '#334155',
                                            fontFamily: 'ui-monospace, monospace', whiteSpace: 'pre-wrap', lineHeight: '1.4'
                                        }}>
                                            <div style={{ fontWeight: 700, color: '#0369A1', marginBottom: '3px' }}>📋 Primeros Renglones / Encabezado de Salus:</div>
                                            {parsedBudgetObs.primerosRenglones}
                                        </div>
                                    )}

                                    {/* Ítems del presupuesto */}
                                    {patientContext.budgetItems?.length > 0 ? (
                                        <div className="msg-panel__budget-items" style={{ maxHeight: '160px', overflowY: 'auto' }}>
                                            {patientContext.budgetItems.map((item, i) => (
                                                <div key={i} className="msg-panel__budget-item" style={{ display: 'flex', justifyContent: 'space-between', padding: '4px 0', borderBottom: '1px solid #F1F5F9', fontSize: '0.72rem' }}>
                                                    <span className="msg-panel__budget-item-desc" style={{ color: '#1E293B' }}>
                                                        {item.cantidad > 1 && <span style={{ fontWeight: 700, color: '#2563EB' }}>{item.cantidad}x </span>}
                                                        {item.descripcion}
                                                    </span>
                                                    <span className="msg-panel__budget-item-amount" style={{ fontWeight: 600, color: '#0F172A', marginLeft: '8px', flexShrink: 0 }}>
                                                        ${Number(item.importe_total || 0).toLocaleString('es-AR')}
                                                    </span>
                                                </div>
                                            ))}
                                        </div>
                                    ) : (
                                        <div style={{ fontSize: '0.7rem', color: '#94A3B8', fontStyle: 'italic', margin: '4px 0' }}>
                                            Sin ítems de desglose cargados
                                        </div>
                                    )}

                                    <div className="msg-panel__budget-total-row" style={{ display: 'flex', justifyContent: 'space-between', marginTop: '8px', paddingTop: '6px', borderTop: '1.5px solid #BFDBFE' }}>
                                        <span style={{ fontWeight: 700, fontSize: '0.75rem', color: '#1E40AF' }}>TOTAL PRESUPUESTADO</span>
                                        <span style={{ fontWeight: 800, color: '#1E40AF', fontSize: '0.9rem' }}>
                                            ${Number(patientContext.budget.importe_total || 0).toLocaleString('es-AR')}
                                        </span>
                                    </div>
                                </div>
                            )}
                        </div>

                        {/* Messages */}
                        <div className="msg-panel__messages">
                            {messagesLoading ? (
                                <div className="msg-panel__empty" style={{ padding: '40px 0' }}>
                                    <Loader size={24} className="msg-panel__spinner" /><span>Cargando mensajes...</span>
                                </div>
                            ) : messages.length === 0 ? (
                                <div className="msg-panel__empty" style={{ padding: '40px 0' }}>
                                    <MessageSquare size={32} strokeWidth={1.2} /><span>Sin mensajes aún. ¡Envía el primero!</span>
                                </div>
                            ) : (
                                groupedMessages.map((item, idx) => {
                                    if (item.type === 'date') {
                                        return (
                                            <div key={`date-${idx}`} className="msg-panel__date-separator">
                                                <span>{formatFullDate(item.date)}</span>
                                            </div>
                                        );
                                    }
                                    const isOutgoing = item.direction === 'outgoing';
                                    return (
                                        <div key={item.id || idx}
                                            className={`msg-panel__bubble ${isOutgoing ? 'msg-panel__bubble--out' : 'msg-panel__bubble--in'}`}
                                        >
                                            {!isOutgoing && item.sender_name && (
                                                <span className="msg-panel__bubble-sender">{item.sender_name}</span>
                                            )}
                                            {renderMessageContent(item)}
                                            <span className="msg-panel__bubble-time">
                                                {formatTime(item.created_at)}
                                                {isOutgoing && (
                                                    <CheckCheck size={12} style={{ marginLeft: '3px', opacity: 0.6 }} />
                                                )}
                                            </span>
                                            {isOutgoing && item.sender_name && (
                                                <span className="msg-panel__bubble-operator">{item.sender_name}</span>
                                            )}
                                        </div>
                                    );
                                })
                            )}
                            <div ref={messagesEndRef} />
                        </div>

                        {/* Meta 24h expired — Inline template picker (1-click send) */}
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
                        ) : (
                            /* Normal Composer */
                            <div className="msg-panel__composer">
                                {/* Shortcuts popup */}
                                {showShortcuts && filteredShortcuts.length > 0 && (
                                    <div className="msg-panel__shortcuts-popup animate-fade-in">
                                        <div style={{ padding: '6px 10px', borderBottom: '1px solid #E2E8F0', display: 'flex', alignItems: 'center', gap: '6px', color: '#64748B', fontSize: '0.72rem' }}>
                                            <Zap size={12} /> Plantillas — Escribe para filtrar
                                        </div>
                                        <div style={{ maxHeight: '200px', overflowY: 'auto' }}>
                                            {filteredShortcuts.map((s, i) => (
                                                <button
                                                    key={s.id || i}
                                                    className={`msg-panel__shortcut-item ${i === shortcutIndex ? 'msg-panel__shortcut-item--active' : ''}`}
                                                    onClick={() => selectShortcut(s)}
                                                    onMouseEnter={() => setShortcutIndex(i)}
                                                >
                                                    <span className="msg-panel__shortcut-name">/{s.shortcut}</span>
                                                    <span className="msg-panel__shortcut-label">{s.label}</span>
                                                    {s.category && <span className="msg-panel__shortcut-cat">{s.category}</span>}
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                )}

                                {/* Emoji picker */}
                                {showEmoji && (
                                    <div className="msg-panel__emoji-tray animate-fade-in">
                                        {EMOJI_LIST.map(e => (
                                            <button key={e} className="msg-panel__emoji-btn"
                                                onClick={() => { setMessageText(prev => prev + e); inputRef.current?.focus(); }}>
                                                {e}
                                            </button>
                                        ))}
                                    </div>
                                )}

                                {/* Recording UI */}
                                {isRecording ? (
                                    <div className="msg-panel__recording-bar">
                                        <button className="msg-panel__btn-icon" onClick={cancelRecording} title="Cancelar" style={{ color: '#EF4444' }}>
                                            <X size={18} />
                                        </button>
                                        <div className="msg-panel__recording-indicator">
                                            <span className="msg-panel__recording-dot" />
                                            <span>{formatRecordingTime(recordingTime)}</span>
                                        </div>
                                        <button className="msg-panel__send-btn" onClick={stopRecording} title="Enviar audio">
                                            <Send size={16} />
                                        </button>
                                    </div>
                                ) : (
                                    <div className="msg-panel__composer-row">
                                        <button className="msg-panel__btn-icon" onClick={() => setShowEmoji(prev => !prev)} title="Emojis">
                                            <Smile size={18} />
                                        </button>
                                        <button className="msg-panel__btn-icon" onClick={() => fileInputRef.current?.click()} title="Enviar imagen" disabled={uploadingMedia}>
                                            {uploadingMedia ? <Loader size={18} className="msg-panel__spinner" /> : <Paperclip size={18} />}
                                        </button>
                                        <input type="file" ref={fileInputRef} accept="image/*" onChange={handleImageSelect} style={{ display: 'none' }} />
                                        <input
                                            ref={inputRef} type="text"
                                            className="msg-panel__composer-input"
                                            placeholder="Escribe un mensaje... ( / para plantillas)"
                                            value={messageText}
                                            onChange={handleInputChange}
                                            onKeyDown={handleKeyDown}
                                            disabled={sending || uploadingMedia}
                                        />
                                        {messageText.trim() ? (
                                            <button className="msg-panel__send-btn" onClick={handleSend}
                                                disabled={!messageText.trim() || sending} title="Enviar">
                                                {sending ? <Loader size={16} className="msg-panel__spinner" /> : <Send size={16} />}
                                            </button>
                                        ) : (
                                            <button className="msg-panel__btn-icon" onClick={startRecording} title="Grabar audio"
                                                style={{ color: '#25D366' }}>
                                                <Mic size={20} />
                                            </button>
                                        )}
                                    </div>
                                )}
                            </div>
                        )}
                    </>
                )}
            </div>

            {/* ========== LIGHTBOX ========== */}
            {lightboxUrl && (
                <div className="msg-panel__lightbox" onClick={() => setLightboxUrl(null)}>
                    <button className="msg-panel__lightbox-close"><X size={24} /></button>
                    <img src={lightboxUrl} alt="Vista ampliada" className="msg-panel__lightbox-img" />
                </div>
            )}

            {/* ========== SHORTCUT MANAGER ========== */}
            {showShortcutManager && (
                <ShortcutManager
                    onClose={() => { setShowShortcutManager(false); fetchShortcuts(true).then(setShortcuts); }}
                    addToast={addToast}
                />
            )}

            {/* ===== LINE SELECTOR MODAL ===== */}
            {showLineSelector && selectedPhone && whatsappLines.length > 0 && (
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
                            {whatsappLines.map(line => (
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
                                        <div style={{ fontWeight: 700, fontSize: '0.88rem', color: '#1E293B' }}>{line.label}</div>
                                        <div style={{ fontSize: '0.75rem', color: '#64748B', fontFamily: 'monospace' }}>+{line.phone}</div>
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
            {showChangeLineModal && whatsappLines.length > 0 && (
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
                            {whatsappLines.map(line => (
                                <button
                                    key={line.id}
                                    onClick={() => handleSelectLine(line.id)}
                                    disabled={line.id === assignedLineId}
                                    style={{
                                        display: 'flex', alignItems: 'center', gap: '12px',
                                        padding: '14px 16px', borderRadius: '12px',
                                        border: line.id === assignedLineId ? `2px solid ${line.color}` : `2px solid ${line.color}30`,
                                        background: line.id === assignedLineId ? `${line.color}15` : `${line.color}08`,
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
                                        <div style={{ fontWeight: 700, fontSize: '0.88rem', color: '#1E293B' }}>{line.label}</div>
                                        <div style={{ fontSize: '0.75rem', color: '#64748B', fontFamily: 'monospace' }}>+{line.phone}</div>
                                    </div>
                                    {line.id === assignedLineId && (
                                        <span style={{
                                            padding: '2px 10px', borderRadius: '10px',
                                            background: `${line.color}20`, fontSize: '0.68rem',
                                            fontWeight: 700, color: line.color,
                                        }}>Actual</span>
                                    )}
                                </button>
                            ))}
                        </div>
                        <button
                            onClick={() => setShowChangeLineModal(false)}
                            style={{
                                marginTop: '16px', width: '100%', padding: '10px',
                                background: 'var(--neutral-100, #F1F5F9)', border: '1px solid #E2E8F0',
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
                <div className="modal-overlay" onClick={() => setMetaTemplateForVars(null)} style={{ zIndex: 11000 }}>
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
        </div>
    );
}

