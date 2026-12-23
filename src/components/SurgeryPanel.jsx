/**
 * Panel de Gestión de Cirugías (CRM) — Redesign v2
 * Dashboard Clínico con Urgencia Visual
 * 
 * Features:
 *   - Countdown (horas restantes) con semáforo de urgencia
 *   - KPIs compactos por estado
 *   - Tabla agrupada por fecha, ordenada por urgencia
 *   - Zona de carga Excel colapsable
 *   - Modal de preview mejorado con columnas detectadas
 */
import { useState, useEffect, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
    Upload, Search, Send, CheckCircle, AlertTriangle, XCircle,
    FileText, Eye, ArrowRight, RefreshCw, User, Calendar, Building2, Phone,
    X, FileSpreadsheet, CheckCircle2, AlertCircle, Loader2, Clock,
    ChevronDown, ChevronUp, Timer, Activity, Zap, Pencil, Trash2,
    MessageSquare, ChevronRight, DollarSign, Shield, BellRing, ShieldAlert, Info
} from 'lucide-react';
import { fetchParticularidadesOS, getMatchingParticularidades } from '../services/cirugiasOsParticularidadesService';
import {
    fetchSurgeries, createSurgery, updateSurgery, deleteSurgery, getSurgeryStats,
    sendInitialNotification, markDocumentReceived,
    authorizeSurgery, confirmAttendance, flagProblem, manualOverride,
    silentNotify, silentAuthorize, silentConfirm,
    processScheduledNotifications, bulkUpsertSurgeries, updateAusenteStatus,
    updateInstruccionesQuirofano,
    purgeAllData
} from '../services/surgeryService';
import { SURGERY_STATUS_CONFIG, getEffectiveSurgeryStatus } from '../utils/surgeryStatusConfig';
import { fetchComments, addComment, deleteComment, updateComment } from '../services/commentService';
import { logAction } from '../services/auditService';
import { parseExcelFile, mapExcelToSurgeries, validateMappedRecords } from '../utils/excelParser';
import { parseBudgetExcelFile, mapExcelToBudgets, validateBudgets } from '../utils/budgetExcelParser';
import { bulkNormalizePhones } from '../utils/phoneUtils';
import { sendWhatsAppMessage, normalizeArgentinePhone } from '../services/builderbotApi';
import { bulkUpsertBudgets } from '../services/budgetService';
import { fetchUnreadCounts, saveOutgoingMessage, subscribeToAllIncoming } from '../services/chatService';
import ChatWindow from './ChatWindow';
import SurgeryDrawer360 from './SurgeryDrawer360';
import CirugiasAutoReplyBar from './CirugiasAutoReplyBar';
import CirugiasChatsTab from './CirugiasChatsTab';
import BudgetCollapsible from './BudgetCollapsible';
import DescartablesModuleCollapsible from './DescartablesModuleCollapsible';
import { fetchPatientsByIds } from '../services/patientService';
import SalusSyncButton from './SalusSyncButton';
import { SkeletonTable } from './SkeletonLoader';
import BulkTemplateSender from './BulkTemplateSender';

// ============================================================
// CONSTANTS & CONFIG
// ============================================================

const STATUS_CONFIG = SURGERY_STATUS_CONFIG;

/** Devuelve el status efectivo considerando la columna ausente */
function getEffectiveStatus(surgery) {
    return getEffectiveSurgeryStatus(surgery);
}

/** Palabras clave y procedimientos oficiales de Hemodinamia y Cardiología Intervencionista */
export const HEMODINAMIA_PATTERNS = [
    'HEMODINAMIA',
    'CATETERISMO',
    'ANGIOPLAST',
    'CORONARIOGRAF',
    'CINECORONARIOGRAF',
    'CINE CORONARIOGRAF',
    'ARTERIOGRAF',
    'AORTOGRAMA',
    'FLEBOGRAF',
    'VALVULOPLAST',
    'TAVI',
    'TAVR',
    'MITRACLIP',
    'TRICLIP',
    'MARCAPASO',
    'ELECTROFISIOLOG',
    'ABLACION',
    'CARDIOVERSION',
    'DEFIBRILADOR',
    'DESFIBRILADOR',
    'RESINCRONIZADOR',
    'EMBOLIZAC',
    'ENDOPROTESIS',
    'STENT',
    'FORAMEN OVAL',
    'DUCTUS',
    'CIERRE DE CIA',
    'CIERRE DE CIV',
    'TROMBECTOM'
];

/** Identifica si una cirugía corresponde a Hemodinamia / Cardiología Intervencionista */
export function isHemodinamia(surgery) {
    if (!surgery) return false;
    const ga = (surgery.grupo_agendas || '').toUpperCase();
    const desc = (surgery.descripcion || '').toUpperCase();
    const mod = (surgery.modulo || '').toUpperCase();
    const cir = (surgery.cirugia || '').toUpperCase();
    const textToCheck = `${ga} ${desc} ${mod} ${cir}`;

    // Excepciones que no son hemodinamia aunque tengan la palabra catéter o stent (ej: catéter doble J en urología, stent vía biliar)
    if (textToCheck.includes('DOBLE J') || textToCheck.includes('VIA BILIAR') || textToCheck.includes('BILIAR')) {
        return false;
    }

    return HEMODINAMIA_PATTERNS.some(pattern => textToCheck.includes(pattern));
}

/** Palabras clave y procedimientos oficiales de Reproducción Asistida / Fertilidad (CEMERA) */
export const REPRODUCCION_PATTERNS = [
    'REPRODUCCION ASISTIDA',
    'REPRODUCCIÓN ASISTIDA',
    'REPRODUCCION',
    'REPRODUCCIÓN',
    'DESCONGELACION Y TRANFERENCIA',
    'DESCONGELACION Y TRANSFERENCIA',
    'DESCONGELACIÓN Y TRANSFERENCIA',
    'TRANSFERENCIA EMBRIONARIA',
    'TRANSFERENCIA DE EMBRIONES',
    'DESVITRIFICACION',
    'DESVITRIFICACIÓN',
    'PUNCION FOLICULAR',
    'PUNCIÓN FOLICULAR',
    'ASPIRACION FOLICULAR',
    'ASPIRACIÓN FOLICULAR',
    'EMBRIONES EN FRESCO',
    'FERTILIZACION IN VITRO',
    'FERTILIZACIÓN IN VITRO',
    'CEMERA',
    'OVODONACION',
    'OVODONACIÓN',
    'CRIOPRESERVACION',
    'CRIOPRESERVACIÓN',
    'CRIO-PRESERVACION',
    'INSEMINACION ARTIFICIAL',
    'INSEMINACIÓN ARTIFICIAL',
];

/** Identifica si una cirugía corresponde a Reproducción Asistida / Fertilidad */
export function isReproduccionAsistida(surgery) {
    if (!surgery) return false;
    const ga = (surgery.grupo_agendas || '').toUpperCase();
    const desc = (surgery.descripcion || '').toUpperCase();
    const mod = (surgery.modulo || '').toUpperCase();
    const cir = (surgery.cirugia || '').toUpperCase();
    const textToCheck = `${ga} ${desc} ${mod} ${cir}`;

    return REPRODUCCION_PATTERNS.some(pattern => textToCheck.includes(pattern));
}

const URGENCY_THRESHOLDS = {
    critical: 24,   // < 24hs → ROJO
    warning: 72,    // 24-72hs → AMARILLO
};

// ============================================================
// HELPER FUNCTIONS
// ============================================================

/** Calcula horas restantes y nivel de urgencia */
function getCountdown(fechaCirugia) {
    if (!fechaCirugia) return { hours: null, label: 'Sin fecha', color: '#94A3B8', bg: '#F1F5F9', urgency: 'none', icon: '—' };

    const now = new Date();
    const surgeryDate = new Date(fechaCirugia + 'T08:00:00');
    const diffMs = surgeryDate - now;
    const hours = Math.round(diffMs / (1000 * 60 * 60));

    if (hours < 0) {
        const absH = Math.abs(hours);
        const days = Math.floor(absH / 24);
        return {
            hours, urgency: 'past',
            label: days > 0 ? `Hace ${days}d ${absH % 24}hs` : `Hace ${absH}hs`,
            color: '#64748B', bg: '#F1F5F9', icon: '⏪',
        };
    }
    if (hours < URGENCY_THRESHOLDS.critical) {
        return { hours, urgency: 'critical', label: `${hours}hs`, color: '#DC2626', bg: '#FEF2F2', icon: '🔴' };
    }
    if (hours < URGENCY_THRESHOLDS.warning) {
        const days = Math.floor(hours / 24);
        const remH = hours % 24;
        return { hours, urgency: 'warning', label: days > 0 ? `${days}d ${remH}hs` : `${hours}hs`, color: '#D97706', bg: '#FFFBEB', icon: '🟡' };
    }
    const days = Math.floor(hours / 24);
    const remH = hours % 24;
    return { hours, urgency: 'ok', label: days > 0 ? `${days}d ${remH}hs` : `${hours}hs`, color: '#16A34A', bg: '#F0FDF4', icon: '🟢' };
}

/** Formatea fecha completa: Mié 19/02/2026 */
function formatFullDate(d) {
    if (!d) return '—';
    const date = new Date(d + 'T12:00:00');
    const dayNames = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
    const dayName = dayNames[date.getDay()];
    return `${dayName} ${date.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric' })}`;
}

/** Formatea fecha corta para group headers */
function formatGroupDate(d) {
    if (!d) return 'Sin Fecha';
    const date = new Date(d + 'T12:00:00');
    const dayNames = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
    const monthNames = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
    return `${dayNames[date.getDay()]} ${date.getDate()} de ${monthNames[date.getMonth()]} ${date.getFullYear()}`;
}

/** Agrupa y ordena cirugías por fecha */
function groupSurgeriesByDate(surgeries, sortDescending = false) {
    const groups = {};
    surgeries.forEach(s => {
        const key = s.fecha_cirugia || '_sin_fecha';
        if (!groups[key]) groups[key] = [];
        groups[key].push(s);
    });
    // Ordenar grupos:
    // Próximas: fechas más cercanas primero (ascendente)
    // Historial: fechas más recientes primero (descendente)
    return Object.entries(groups)
        .sort(([a], [b]) => {
            if (a === '_sin_fecha') return 1;
            if (b === '_sin_fecha') return -1;
            return sortDescending ? b.localeCompare(a) : a.localeCompare(b);
        })
        .map(([date, items]) => ({ date, items, countdown: getCountdown(date === '_sin_fecha' ? null : date) }));
}

// ============================================================
// COMPONENT
// ============================================================

export default function SurgeryPanel({ addToast, currentUser }) {
    const [surgeries, setSurgeries] = useState([]);
    const [stats, setStats] = useState({});
    const [patientDataMap, setPatientDataMap] = useState({});
    const [osParticularidades, setOsParticularidades] = useState([]);
    const [osAlertModal, setOsAlertModal] = useState(null); // { surgery, rules }
    const [loading, setLoading] = useState(true);
    const [initialLoadDone, setInitialLoadDone] = useState(false);
    const [filter, setFilter] = useState('all');
    const [agendaFilter, setAgendaFilter] = useState('all'); // 'all' | 'quirofano' | 'hemodinamia' | 'reproduccion'
    const [searchTerm, setSearchTerm] = useState('');
    const [showUpload, setShowUpload] = useState(false);
    const [showAddForm, setShowAddForm] = useState(false);
    const [processing, setProcessing] = useState(false);
    const [showExcelZone, setShowExcelZone] = useState(false);
    const [viewMode, setViewMode] = useState('upcoming'); // 'upcoming' | 'history'

    // Excel upload state
    const [excelPreview, setExcelPreview] = useState(null);
    const [areaCode, setAreaCode] = useState('264');
    const [uploading, setUploading] = useState(false);
    const [uploadResult, setUploadResult] = useState(null);
    const [uploadProgress, setUploadProgress] = useState(null); // { current, total, results }
    const [dragOver, setDragOver] = useState(false);

    // Budget upload state
    const [budgetFile, setBudgetFile] = useState(null);
    const [budgetPreview, setBudgetPreview] = useState(null);
    const [budgetUploading, setBudgetUploading] = useState(false);

    // Cargar particularidades activas de Obras Sociales para mostrar globito de alarma
    useEffect(() => {
        let mounted = true;
        fetchParticularidadesOS({ onlyActive: true })
            .then(data => { if (mounted) setOsParticularidades(data || []); })
            .catch(err => console.warn('[SurgeryPanel] Error cargando particularidades OS:', err));
        return () => { mounted = false; };
    }, []);

    // New surgery form
    const [newSurgery, setNewSurgery] = useState({
        nombre: '', dni: '', telefono: '', obraSocial: '',
        fechaCirugia: '', medico: '', modulo: '',
    });

    // Edit surgery modal
    const [editModalOpen, setEditModalOpen] = useState(false);
    const [editSurgery, setEditSurgery] = useState(null);
    const [deleteConfirmId, setDeleteConfirmId] = useState(null);

    // Quick edit phone modal
    const [quickEditPhoneOpen, setQuickEditPhoneOpen] = useState(false);
    const [quickEditPhoneSurgery, setQuickEditPhoneSurgery] = useState(null);
    const [quickEditPhoneValue, setQuickEditPhoneValue] = useState('');

    // Expandable row
    const [expandedRowId, setExpandedRowId] = useState(null);
    const [statusDropdownId, setStatusDropdownId] = useState(null);
    const [dropdownAnchor, setDropdownAnchor] = useState(null); // { id, rect }
    const [dropdownDir, setDropdownDir] = useState('down');
    const [customMessage, setCustomMessage] = useState('');
    const [sendingMessage, setSendingMessage] = useState(false);

    // Internal comments
    const [comments, setComments] = useState([]);
    const [commentText, setCommentText] = useState('');
    const [savingComment, setSavingComment] = useState(false);
    const [loadingComments, setLoadingComments] = useState(false);
    const [editingCommentId, setEditingCommentId] = useState(null);
    const [editingCommentText, setEditingCommentText] = useState('');
    const [commentTemplates, setCommentTemplates] = useState(() => {
        try {
            const saved = localStorage.getItem('surgery_comment_templates');
            return saved ? JSON.parse(saved) : [];
        } catch (e) {
            return [];
        }
    });

    useEffect(() => {
        localStorage.setItem('surgery_comment_templates', JSON.stringify(commentTemplates));
    }, [commentTemplates]);

    // Collapsible day groups — all collapsed by default, user expands
    const [expandedDays, setExpandedDays] = useState(new Set());

    // Chat window
    const [chatOpen, setChatOpen] = useState(false);
    const [chatPatient, setChatPatient] = useState({ name: '', phone: '' });
    const [unreadCounts, setUnreadCounts] = useState({});
    // Drawer 360° lateral animado
    const [drawerSurgeryId, setDrawerSurgeryId] = useState(null);
    const [drawerInitialTab, setDrawerInitialTab] = useState('gestion');


    // Far days collapsible
    const [showFarDays, setShowFarDays] = useState(false);
    // History month filter (YYYY-MM or 'all') & sort order ('asc' = pasado → futuro por defecto)
    const [historyMonth, setHistoryMonth] = useState('all');
    const [historySortOrder, setHistorySortOrder] = useState('asc');
    // Purge modal
    const [showPurgeModal, setShowPurgeModal] = useState(false);
    const [purgeConfirmText, setPurgeConfirmText] = useState('');
    const [purging, setPurging] = useState(false);

    // Bulk template send
    const [selectedSurgeryIds, setSelectedSurgeryIds] = useState(new Set());
    const [showBulkSender, setShowBulkSender] = useState(false);

    // ============================================================
    // DATA LOADING
    // ============================================================

    const loadData = useCallback(async () => {
        if (!initialLoadDone) setLoading(true);
        try {
            // Vista Próximas (>= hoy): incluye pendientes (NULL), recepcionadas/realizadas del día ('0') y suspendidas ('1')
            // para que los pacientes de hoy no desaparezcan del listado al dar presente en admisión.
            const ausenteFilter = 'all';
            const today = new Date().toISOString().split('T')[0];

            // En modo historial, acotar siempre hasta hoy para no mezclar fechas futuras arriba
            let historyFromDate = undefined;
            let historyToDate = undefined;
            if (viewMode === 'history') {
                if (historyMonth && historyMonth !== 'all') {
                    historyFromDate = `${historyMonth}-01`;
                    const [y, m] = historyMonth.split('-').map(Number);
                    const lastDay = new Date(y, m, 0).getDate();
                    const monthEnd = `${historyMonth}-${String(lastDay).padStart(2, '0')}`;
                    historyToDate = monthEnd < today ? monthEnd : today;
                } else {
                    historyToDate = today;
                }
            }

            const fromDateParam = viewMode === 'history' ? historyFromDate : today;

            const [surgeriesData, statsData] = await Promise.all([
                fetchSurgeries({
                    ausenteFilter,
                    ...(fromDateParam && { fromDate: fromDateParam }),
                    ...(historyToDate && { toDate: historyToDate }),
                }),
                getSurgeryStats(),
            ]);
            setSurgeries(surgeriesData || []);
            setStats(statsData);

            // Enriquecer con datos de pacientes (DNI, Edad, Centro)
            const uniqueIds = [...new Set((surgeriesData || []).map(s => s.id_paciente).filter(Boolean))];
            if (uniqueIds.length > 0) {
                try {
                    const pMap = await fetchPatientsByIds(uniqueIds);
                    setPatientDataMap(pMap);
                } catch (pErr) {
                    console.warn('Error cargando datos de pacientes:', pErr);
                }
            }
        } catch (e) {
            console.error(e);
            addToast?.('Error al cargar cirugías', 'error');
        } finally {
            setLoading(false);
            setInitialLoadDone(true);
        }
    }, [viewMode, historyMonth, addToast, initialLoadDone]);

    useEffect(() => { loadData(); }, [loadData]);

    // Cargar unread counts y suscribirse a nuevos mensajes entrantes
    useEffect(() => {
        const loadUnreads = async () => {
            try {
                const counts = await fetchUnreadCounts();
                setUnreadCounts(counts);
            } catch (e) { console.error('Error loading unread counts:', e); }
        };
        loadUnreads();

        // Suscripción en tiempo real a mensajes entrantes
        // IMPORTANTE: normalizar el phone para que coincida con las keys
        // del mapa (fetchUnreadCounts ya normaliza, y el badge también)
        const unsub = subscribeToAllIncoming((newMsg) => {
            if (newMsg.direction === 'incoming') {
                const normalizedPhone = normalizeArgentinePhone(newMsg.phone) || newMsg.phone;
                setUnreadCounts(prev => ({
                    ...prev,
                    [normalizedPhone]: (prev[normalizedPhone] || 0) + 1
                }));
            }
        });
        return () => unsub();
    }, []);

    // Abrir Drawer 360° animado desde la derecha
    const openDrawer360 = (surgery, tab = 'gestion') => {
        if (!surgery) return;
        setDrawerSurgeryId(surgery.id);
        setDrawerInitialTab(tab);
        setExpandedRowId(null);
        setCustomMessage('');
        setCommentText('');
        loadComments(surgery.id_paciente, surgery.id);
        if (tab === 'whatsapp' && surgery.telefono) {
            const normalized = normalizeArgentinePhone(surgery.telefono);
            if (normalized) {
                setUnreadCounts(prev => { const n = { ...prev }; delete n[normalized]; return n; });
            }
        }
    };

    const activeDrawerSurgery = useMemo(
        () => surgeries.find(s => s.id === drawerSurgeryId) || null,
        [surgeries, drawerSurgeryId]
    );

    // Abrir chat completo (modal ChatWindow con Plantillas Meta / Adjuntos / Audio)
    const openChat = (surgery) => {
        setChatPatient({
            surgeryId: surgery.id,
            surgery,
            name: surgery.nombre,
            phone: surgery.telefono,
            obraSocial: surgery.obra_social || '',
            fechaCirugia: surgery.fecha_cirugia || '',
            medico: surgery.medico || '',
            idPaciente: surgery.id_paciente || null,
            dni: surgery.dni || null,
        });
        setChatOpen(true);
        // Limpiar unread del teléfono
        const normalized = normalizeArgentinePhone(surgery.telefono);
        if (normalized) {
            setUnreadCounts(prev => { const n = { ...prev }; delete n[normalized]; return n; });
        }
    };

    // ============================================================
    // FILTERED & COMPUTED DATA
    // ============================================================

    const baseViewSurgeries = useMemo(() => {
        let list = surgeries;

        // Agenda filter (Quirófanos vs Hemodinamia vs Reproducción Asistida)
        if (agendaFilter === 'hemodinamia') {
            list = list.filter(s => isHemodinamia(s));
        } else if (agendaFilter === 'reproduccion') {
            list = list.filter(s => isReproduccionAsistida(s));
        } else if (agendaFilter === 'quirofano') {
            list = list.filter(s => !isHemodinamia(s) && !isReproduccionAsistida(s));
        }

        // Text search
        if (searchTerm) {
            const term = searchTerm.toLowerCase();
            list = list.filter(s =>
                s.nombre?.toLowerCase().includes(term) ||
                s.dni?.includes(term) ||
                s.telefono?.includes(term) ||
                s.medico?.toLowerCase().includes(term) ||
                s.obra_social?.toLowerCase().includes(term) ||
                s.descripcion?.toLowerCase().includes(term) ||
                s.grupo_agendas?.toLowerCase().includes(term) ||
                patientDataMap[s.id_paciente]?.dni?.includes(term)
            );
        }

        return list;
    }, [surgeries, searchTerm, agendaFilter, patientDataMap]);

    const viewStats = useMemo(() => {
        const counts = {
            lila: 0,
            enviado: 0,
            amarillo: 0,
            seguimiento: 0,
            precaucion: 0,
            verde: 0,
            azul: 0,
            rojo: 0,
            fertilidad: 0,
            realizada: 0,
            suspendida: 0,
            total: baseViewSurgeries.length
        };
        baseViewSurgeries.forEach(s => {
            const eff = getEffectiveStatus(s);
            counts[eff] = (counts[eff] || 0) + 1;
        });
        return counts;
    }, [baseViewSurgeries]);

    const filtered = useMemo(() => {
        let list = baseViewSurgeries;

        // Status filter (supports macro-groups + exact statuses + virtual ausente statuses)
        if (filter !== 'all') {
            if (filter === 'macro_pendientes') {
                list = list.filter(s => ['lila', 'enviado', 'amarillo'].includes(getEffectiveStatus(s)));
            } else if (filter === 'macro_alertas') {
                list = list.filter(s => ['seguimiento', 'precaucion', 'rojo'].includes(getEffectiveStatus(s)));
            } else if (filter === 'macro_listas') {
                list = list.filter(s => ['verde', 'azul'].includes(getEffectiveStatus(s)));
            } else if (filter === 'realizada') {
                list = list.filter(s => s.ausente === '0');
            } else if (filter === 'suspendida') {
                list = list.filter(s => s.ausente === '1');
            } else {
                // Filtro por status real, solo si ausente no aplica
                list = list.filter(s => (s.status || 'lila') === filter && s.ausente !== '0' && s.ausente !== '1');
            }
        }

        return list;
    }, [baseViewSurgeries, filter]);

    // Count for tabs (based on ausente from raw data, not filtered)
    const historySurgeries = useMemo(() => {
        return surgeries.filter(s => s.ausente === '0' || s.ausente === '1' || (s.fecha_cirugia && s.fecha_cirugia < new Date().toISOString().split('T')[0]));
    }, [surgeries]);

    const groups = useMemo(
        () => groupSurgeriesByDate(filtered, viewMode === 'history' && historySortOrder === 'desc'),
        [filtered, viewMode, historySortOrder]
    );

    // Split: próximos 7 días vs resto (cuando hay filtro por color activo, mostrar TODAS las fechas sin ocultar en farGroups)
    const { nearGroups, farGroups } = useMemo(() => {
        if (viewMode === 'history' || filter !== 'all') {
            return { nearGroups: groups, farGroups: [] };
        }
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const cutoff = new Date(today);
        cutoff.setDate(cutoff.getDate() + 7);
        const cutoffStr = cutoff.toISOString().split('T')[0];

        const near = [];
        const far = [];
        for (const g of groups) {
            if (g.date === '_sin_fecha' || g.date <= cutoffStr) {
                near.push(g);
            } else {
                far.push(g);
            }
        }
        return { nearGroups: near, farGroups: far };
    }, [groups, viewMode]);

    // Urgency summary
    const urgencySummary = useMemo(() => {
        const critical = surgeries.filter(s => {
            const cd = getCountdown(s.fecha_cirugia);
            return cd.urgency === 'critical';
        }).length;
        const warning = surgeries.filter(s => {
            const cd = getCountdown(s.fecha_cirugia);
            return cd.urgency === 'warning';
        }).length;
        return { critical, warning };
    }, [surgeries]);

    // ============================================================
    // HANDLERS — Surgery Actions
    // ============================================================

    const handleNotify = async (id) => {
        try {
            setProcessing(true);
            await silentNotify(id, currentUser?.nombre || 'admin');
            addToast?.('Estado actualizado a En Revisión', 'success');
            loadData();
        } catch (e) { addToast?.('Error: ' + e.message, 'error'); }
        finally { setProcessing(false); }
    };

    const handleAuthorize = async (id) => {
        try {
            setProcessing(true);
            await silentAuthorize(id, currentUser?.nombre || 'admin');
            addToast?.('Cirugía autorizada', 'success');
            loadData();
        } catch (e) { addToast?.('Error: ' + e.message, 'error'); }
        finally { setProcessing(false); }
    };

    const handleDocReceived = async (id) => {
        try {
            setProcessing(true);
            await markDocumentReceived(id, 'operador');
            addToast?.('Documentación recibida', 'success');
            loadData();
        } catch (e) { addToast?.('Error: ' + e.message, 'error'); }
        finally { setProcessing(false); }
    };

    const handleConfirm = async (id) => {
        try {
            setProcessing(true);
            await silentConfirm(id, currentUser?.nombre || 'admin');
            addToast?.('Asistencia confirmada', 'success');
            loadData();
        } catch (e) { addToast?.('Error: ' + e.message, 'error'); }
        finally { setProcessing(false); }
    };

    // ============================================================
    // HANDLERS — Internal Comments
    // ============================================================

    const loadComments = async (idPaciente, surgeryId) => {
        setLoadingComments(true);
        try {
            const data = await fetchComments(idPaciente, surgeryId);
            setComments(data);
        } catch (e) {
            console.warn('Error loading comments:', e);
        } finally {
            setLoadingComments(false);
        }
    };

    const handleSaveComment = async (surgeryId, idPaciente) => {
        if (!commentText.trim()) return;
        setSavingComment(true);
        try {
            await addComment(surgeryId, idPaciente, currentUser?.nombre || 'Usuario', commentText.trim());
            setCommentText('');
            await loadComments(idPaciente, surgeryId);
            addToast?.('Comentario guardado', 'success');
        } catch (e) {
            addToast?.('Error al guardar comentario: ' + e.message, 'error');
        } finally {
            setSavingComment(false);
        }
    };

    const handleDeleteComment = async (commentId, idPaciente, surgeryId) => {
        try {
            await deleteComment(commentId);
            await loadComments(idPaciente, surgeryId);
            addToast?.('Comentario eliminado', 'success');
        } catch (e) {
            addToast?.('Error al eliminar: ' + e.message, 'error');
        }
    };

    const handleUpdateComment = async (commentId, idPaciente, surgeryId) => {
        if (!editingCommentText.trim()) return;
        try {
            await updateComment(commentId, editingCommentText.trim());
            setEditingCommentId(null);
            setEditingCommentText('');
            await loadComments(idPaciente, surgeryId);
            addToast?.('Comentario actualizado', 'success');
        } catch (e) {
            addToast?.('Error al actualizar: ' + e.message, 'error');
        }
    };

    const handleFlag = async (id) => {
        try {
            setProcessing(true);
            await flagProblem(id, 'Marcado manualmente', currentUser?.nombre || 'operador');
            addToast?.('Marcado como problema', 'success');
            loadData();
        } catch (e) { addToast?.('Error: ' + e.message, 'error'); }
        finally { setProcessing(false); }
    };

    const handleManualChange = async (id, newStatus) => {
        try {
            setProcessing(true);
            await manualOverride(id, newStatus, `Cambio manual a ${STATUS_CONFIG[newStatus]?.label}`, currentUser?.nombre || 'operador');
            addToast?.(`Estado → ${STATUS_CONFIG[newStatus]?.label}`, 'success');
            loadData();
        } catch (e) { addToast?.('Error: ' + e.message, 'error'); }
        finally { setProcessing(false); }
    };

    const handleAusenteChange = async (id, value) => {
        const labels = { '0': 'Realizada', '1': 'Suspendida', null: 'Pendiente' };
        try {
            setProcessing(true);
            await updateAusenteStatus(id, value);
            addToast?.(`Cirugía marcada como ${labels[value]}`, 'success');
            loadData();
        } catch (e) { addToast?.('Error: ' + e.message, 'error'); }
        finally { setProcessing(false); }
    };

    const handleBatchNotify = async () => {
        try {
            setProcessing(true);
            const result = await processScheduledNotifications();
            addToast?.(`${result.processed || 0} notificaciones procesadas`, 'success');
            loadData();
        } catch (e) { addToast?.('Error: ' + e.message, 'error'); }
        finally { setProcessing(false); }
    };

    const handleAddSurgery = async () => {
        try {
            await createSurgery({
                nombre: newSurgery.nombre, dni: newSurgery.dni,
                telefono: newSurgery.telefono, obra_social: newSurgery.obraSocial,
                fecha_cirugia: newSurgery.fechaCirugia, medico: newSurgery.medico,
                modulo: newSurgery.modulo,
            });
            addToast?.('Cirugía creada', 'success');
            setNewSurgery({ nombre: '', dni: '', telefono: '', obraSocial: '', fechaCirugia: '', medico: '', modulo: '' });
            setShowAddForm(false);
            loadData();
        } catch (e) { console.error('Error creando cirugía:', e); addToast?.('Error: ' + e.message, 'error'); }
    };

    // ============================================================
    // HANDLERS — Edit & Delete
    // ============================================================

    const handleOpenEdit = (surgery) => {
        setEditSurgery({
            id: surgery.id,
            nombre: surgery.nombre || '',
            dni: surgery.dni || '',
            telefono: surgery.telefono || '',
            obra_social: surgery.obra_social || '',
            fecha_cirugia: surgery.fecha_cirugia || '',
            medico: surgery.medico || '',
            modulo: surgery.modulo || '',
        });
        setEditModalOpen(true);
    };

    const handleSaveEdit = async () => {
        if (!editSurgery) return;
        try {
            setProcessing(true);
            await updateSurgery(editSurgery.id, {
                nombre: editSurgery.nombre,
                dni: editSurgery.dni,
                telefono: editSurgery.telefono,
                obra_social: editSurgery.obra_social,
                fecha_cirugia: editSurgery.fecha_cirugia,
                medico: editSurgery.medico,
                modulo: editSurgery.modulo,
            });
            addToast?.('Cirugía actualizada', 'success');
            setEditModalOpen(false);
            setEditSurgery(null);
            loadData();
        } catch (e) { addToast?.('Error al editar: ' + e.message, 'error'); }
        finally { setProcessing(false); }
    };

    const handleDeleteSurgery = async (id) => {
        try {
            setProcessing(true);
            await deleteSurgery(id);
            addToast?.('Cirugía eliminada', 'success');
            setDeleteConfirmId(null);
            loadData();
        } catch (e) { addToast?.('Error al eliminar: ' + e.message, 'error'); }
        finally { setProcessing(false); }
    };

    const handleQuickEditPhone = (e, surgery) => {
        e.stopPropagation();
        setQuickEditPhoneSurgery(surgery);
        setQuickEditPhoneValue(surgery.telefono || '');
        setQuickEditPhoneOpen(true);
    };

    const handleSaveQuickEditPhone = async () => {
        if (!quickEditPhoneSurgery) return;
        const rawPhone = quickEditPhoneValue.trim();
        if (rawPhone === (quickEditPhoneSurgery.telefono || '')) {
            setQuickEditPhoneOpen(false);
            setQuickEditPhoneSurgery(null);
            return;
        }
        // Normalizar al formato 549XXXXXXXXXX para que la UI lo reconozca como válido
        const normalizedPhone = rawPhone ? normalizeArgentinePhone(rawPhone) : '';
        try {
            setProcessing(true);
            await updateSurgery(quickEditPhoneSurgery.id, { telefono: normalizedPhone || rawPhone });
            addToast?.('Teléfono actualizado correctamente', 'success');
            setQuickEditPhoneOpen(false);
            setQuickEditPhoneSurgery(null);
            loadData();
        } catch (err) {
            addToast?.('Error al actualizar teléfono: ' + err.message, 'error');
        } finally {
            setProcessing(false);
        }
    };

    // ============================================================
    // HANDLERS — Custom WhatsApp Message
    // ============================================================

    const handleSendCustomMessage = async (surgery) => {
        if (!customMessage.trim() || !surgery.telefono) return;
        try {
            setSendingMessage(true);
            await sendWhatsAppMessage({
                content: customMessage.trim(),
                number: surgery.telefono,
            });
            // Guardar en historial de chat
            try {
                await saveOutgoingMessage({
                    phone: surgery.telefono,
                    content: customMessage.trim(),
                    mediaType: 'text',
                });
            } catch (_) { /* el webhook outgoing también lo guarda */ }
            addToast?.(`Mensaje enviado a ${surgery.nombre}`, 'success');
            setCustomMessage('');
        } catch (e) { addToast?.('Error al enviar mensaje: ' + e.message, 'error'); }
        finally { setSendingMessage(false); }
    };

    // ============================================================
    // HANDLERS — Excel Upload
    // ============================================================

    const handleExcelFile = async (file) => {
        if (!file) return;
        const ext = file.name.split('.').pop()?.toLowerCase();
        if (ext !== 'xlsx' && ext !== 'xls') {
            addToast?.('Solo se aceptan archivos .xlsx o .xls', 'error');
            return;
        }
        try {
            setUploading(true);
            setUploadResult(null);

            const rawRows = await parseExcelFile(file);
            if (!rawRows || rawRows.length === 0) {
                addToast?.('El archivo Excel está vacío', 'error');
                setUploading(false);
                return;
            }

            const { records: mapped, columnMapping, unmappedColumns } = mapExcelToSurgeries(rawRows);
            const validation = validateMappedRecords(mapped);
            const phoneResults = bulkNormalizePhones(validation.valid, 'telefono_raw', areaCode);

            setExcelPreview({
                fileName: file.name,
                totalRows: rawRows.length,
                records: phoneResults.records,
                phoneSummary: phoneResults.summary,
                validation,
                columnMapping,
                unmappedColumns,
            });

            setShowUpload(true);
        } catch (e) {
            addToast?.('Error al leer Excel: ' + e.message, 'error');
        } finally {
            setUploading(false);
        }
    };

    const handleExcelSelect = (e) => {
        handleExcelFile(e.target.files[0]);
        e.target.value = '';
    };

    const handleDrop = (e) => {
        e.preventDefault();
        setDragOver(false);
        const file = e.dataTransfer?.files?.[0];
        if (file) handleExcelFile(file);
    };

    const handleConfirmUpload = async () => {
        if (!excelPreview) return;
        try {
            setUploading(true);
            setUploadProgress({ current: 0, total: excelPreview.validation.valid.length, results: null });
            const phoneResults = bulkNormalizePhones(excelPreview.validation.valid, 'telefono_raw', areaCode);
            const result = await bulkUpsertSurgeries(phoneResults.records, areaCode, (current, total, partialResults) => {
                setUploadProgress({ current, total, results: partialResults });
            });

            // --- Upload Budgets if a budget file is attached ---
            let budgetResult = null;
            if (budgetPreview && budgetPreview.presupuestos.length > 0) {
                setUploadProgress({ current: 0, total: 1, results: null, detail: 'Subiendo presupuestos...' });
                budgetResult = await bulkUpsertBudgets(budgetPreview.presupuestos, (progress) => {
                    setUploadProgress(prev => ({ ...prev, detail: progress.detail }));
                });
            }

            setUploadResult({ ...result, budgetResult });
            setUploadProgress(null);

            let msg = `✅ Cirugías: ${result.inserted} nuevos, ${result.updated} actualizados`;
            if (result.skippedByName > 0) msg += `, ${result.skippedByName} descartados (BLOQUE)`;
            if (result.skipped > 0) msg += `, ${result.skipped} con errores`;
            if (budgetResult) {
                msg += ` | 💰 Presupuestos: ${budgetResult.inserted} cargados, ${budgetResult.itemsInserted} ítems`;
            }
            addToast?.(msg, result.skipped > 0 ? 'info' : 'success');

            // Reset budget state
            setBudgetFile(null);
            setBudgetPreview(null);

            loadData();
        } catch (e) {
            addToast?.('Error en la carga: ' + e.message, 'error');
            setUploadProgress(null);
        } finally {
            setUploading(false);
        }
    };

    const handleCloseUpload = () => {
        setShowUpload(false);
        setExcelPreview(null);
        setUploadResult(null);
        setBudgetFile(null);
        setBudgetPreview(null);
    };

    const handleAreaCodeChange = (newCode) => {
        setAreaCode(newCode);
        if (excelPreview) {
            const phoneResults = bulkNormalizePhones(excelPreview.validation.valid, 'telefono_raw', newCode);
            setExcelPreview(prev => ({
                ...prev,
                records: phoneResults.records,
                phoneSummary: phoneResults.summary,
            }));
        }
    };

    // ============================================================
    // HANDLERS — Budget Excel Upload
    // ============================================================

    const handleBudgetFile = async (file) => {
        if (!file) return;
        const ext = file.name.split('.').pop()?.toLowerCase();
        if (ext !== 'xlsx' && ext !== 'xls') {
            addToast?.('Solo se aceptan archivos .xlsx o .xls para presupuestos', 'error');
            return;
        }
        try {
            setBudgetUploading(true);
            const rawRows = await parseBudgetExcelFile(file);
            if (!rawRows || rawRows.length === 0) {
                addToast?.('El archivo de presupuestos está vacío', 'error');
                setBudgetUploading(false);
                return;
            }

            const { presupuestos, totalRows, skippedNoPatient, skippedNoBudgetId, columnMapping } = mapExcelToBudgets(rawRows);
            const { valid, invalid, warnings } = validateBudgets(presupuestos);

            setBudgetFile(file);
            setBudgetPreview({
                fileName: file.name,
                totalRows,
                presupuestos: valid,
                totalPresupuestos: valid.length,
                totalItems: valid.reduce((sum, p) => sum + (p._items?.length || 0), 0),
                skippedNoPatient,
                skippedNoBudgetId,
                invalid: invalid.length,
                warnings,
                columnMapping,
                totalImporte: valid.reduce((sum, p) => sum + p.importe_total, 0),
            });

            if (skippedNoPatient > 0) {
                addToast?.(`${skippedNoPatient} filas descartadas (sin ID Paciente)`, 'info');
            }
        } catch (e) {
            addToast?.('Error al leer Excel de presupuestos: ' + e.message, 'error');
        } finally {
            setBudgetUploading(false);
        }
    };

    const handleBudgetSelect = (e) => {
        handleBudgetFile(e.target.files[0]);
        e.target.value = '';
    };

    // ============================================================
    // ACTION HELPERS FOR EXPANDED ROW
    // ============================================================

    const getStatusActions = (surgery) => {
        const actions = [];
        switch (surgery.status) {
            case 'lila':
                actions.push({ label: 'Notificar', icon: Send, action: () => handleNotify(surgery.id), color: '#A855F7' });
                actions.push({ label: 'Doc recibida', icon: FileText, action: () => handleDocReceived(surgery.id), color: '#3B82F6' });
                break;
            case 'amarillo':
                actions.push({ label: 'Autorizar', icon: CheckCircle, action: () => handleAuthorize(surgery.id), color: '#22C55E' });
                break;
            case 'verde':
                actions.push({ label: 'Confirmar', icon: CheckCircle, action: () => handleConfirm(surgery.id), color: '#3B82F6' });
                break;
            case 'rojo':
                actions.push({ label: '→ Sin Mensaje', icon: ArrowRight, action: () => handleManualChange(surgery.id, 'lila'), color: '#6B7280' });
                break;
            case 'precaucion':
                actions.push({ label: '→ Sin Mensaje', icon: ArrowRight, action: () => handleManualChange(surgery.id, 'lila'), color: '#6B7280' });
                break;
            default: break;
        }
        actions.push({ label: 'Problema', icon: AlertTriangle, action: () => handleFlag(surgery.id), color: '#EF4444' });
        actions.push({ label: 'Problema Administrativo', icon: AlertCircle, action: () => handleManualChange(surgery.id, 'precaucion'), color: '#CA8A04' });
        actions.push({ label: 'Seguimiento Especial', icon: BellRing, action: () => handleManualChange(surgery.id, 'seguimiento'), color: '#EA580C' });
        return actions;
    };

    const getResultActions = (surgery) => {
        const actions = [];
        if (surgery.ausente !== '0') actions.push({ label: 'Realizada', icon: CheckCircle, action: () => handleAusenteChange(surgery.id, '0'), color: '#16A34A' });
        if (surgery.ausente !== '1') actions.push({ label: 'Suspendida', icon: XCircle, action: () => handleAusenteChange(surgery.id, '1'), color: '#DC2626' });
        if (surgery.ausente === '1') {
            actions.push({ label: 'Reactivar Turno', icon: RefreshCw, action: () => handleAusenteChange(surgery.id, null), color: '#3B82F6' });
        } else if (surgery.ausente === '0') {
            actions.push({ label: 'Desmarcar Realizada', icon: RefreshCw, action: () => handleAusenteChange(surgery.id, null), color: '#6B7280' });
        }
        return actions;
    };

    // ============================================================
    // RENDER GROUP CALLBACK (shared by nearGroups & farGroups)
    // ============================================================
    const renderGroup = (group) => {
        const gcd = group.countdown;
        const isDayExpanded = filter !== 'all' || expandedDays.has(group.date);
        return [
            <tr key={`group-${group.date}`}
                onClick={() => {
                    setExpandedDays(prev => {
                        const next = new Set(prev);
                        if (next.has(group.date)) next.delete(group.date);
                        else next.add(group.date);
                        return next;
                    });
                }}
                style={{ cursor: 'pointer', userSelect: 'none' }}
            >
                <td colSpan={11} style={{
                    padding: '10px 16px', background: gcd.bg,
                    borderLeft: `4px solid ${gcd.color}`,
                    fontWeight: 700, fontSize: '0.82rem', color: gcd.color,
                    transition: 'background 0.15s',
                }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                        <span style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            {/* Group select-all checkbox (excluye suspendidas y reproducción asistida) */}
                            <input
                                type="checkbox"
                                checked={group.items.filter(s => s.ausente !== '0' && s.ausente !== '1' && !isReproduccionAsistida(s)).length > 0 && group.items.filter(s => s.ausente !== '0' && s.ausente !== '1' && !isReproduccionAsistida(s)).every(s => selectedSurgeryIds.has(s.id))}
                                onChange={(e) => {
                                    e.stopPropagation();
                                    const activeIds = group.items.filter(s => s.ausente !== '0' && s.ausente !== '1' && !isReproduccionAsistida(s)).map(s => s.id);
                                    setSelectedSurgeryIds(prev => {
                                        const next = new Set(prev);
                                        if (e.target.checked) {
                                            activeIds.forEach(id => next.add(id));
                                        } else {
                                            activeIds.forEach(id => next.delete(id));
                                        }
                                        return next;
                                    });
                                }}
                                onClick={(e) => e.stopPropagation()}
                                style={{ cursor: 'pointer', width: '14px', height: '14px', accentColor: '#3B82F6' }}
                                title="Seleccionar todas las cirugías de este día"
                            />
                            <ChevronRight size={15} style={{
                                transition: 'transform 0.2s ease',
                                transform: isDayExpanded ? 'rotate(90deg)' : 'rotate(0deg)',
                            }} />
                            <Timer size={15} />
                            {group.date === '_sin_fecha' ? '📭 Sin fecha asignada' : formatGroupDate(group.date)}
                        </span>
                        <span style={{
                            display: 'inline-flex', alignItems: 'center', gap: '5px',
                            padding: '3px 10px', borderRadius: 'var(--radius-full)',
                            background: gcd.color + '15', fontSize: '0.75rem',
                        }}>
                            {gcd.icon} {gcd.label} — {group.items.length} cx
                        </span>
                    </div>
                </td>
            </tr>,
            /* Rows — solo si el día está expandido */
            ...(!isDayExpanded ? [] : group.items.flatMap(surgery => {
                const effectiveStatus = getEffectiveStatus(surgery);
                const cfg = STATUS_CONFIG[effectiveStatus] || STATUS_CONFIG.lila;
                const cd = getCountdown(surgery.fecha_cirugia);
                const isExpanded = expandedRowId === surgery.id;
                return renderSurgeryRows(surgery, effectiveStatus, cfg, cd, isExpanded);
            })),
        ];
    };

    // Render individual surgery rows (extracted for reuse)
    const renderSurgeryRows = (surgery, effectiveStatus, cfg, cd, isExpanded) => {
        const isSuspended = surgery.ausente === '1';
        const isHemo = isHemodinamia(surgery);
        const isRepro = isReproduccionAsistida(surgery);
        const rows = [
            <tr key={surgery.id} className="cart__row"
                onClick={() => openDrawer360(surgery, 'gestion')}
                style={{
                    cursor: 'pointer', transition: 'background 0.15s',
                    ...(drawerSurgeryId === surgery.id ? {
                        background: '#EFF6FF',
                    } : isSuspended ? {
                        background: '#FEF2F2',
                        opacity: 0.75,
                    } : isRepro ? {
                        background: isExpanded ? '#F3E8FF' : '#FAF5FF',
                    } : isHemo ? {
                        background: isExpanded ? '#E0F2FE' : '#F0F9FF',
                    } : {}),
                }}
                onMouseOver={e => {
                    if (!isExpanded) {
                        e.currentTarget.style.background = isSuspended ? '#FEE2E2' : isRepro ? '#F3E8FF' : isHemo ? '#E0F2FE' : 'var(--neutral-50)';
                    }
                }}
                onMouseOut={e => {
                    if (!isExpanded) {
                        e.currentTarget.style.background = isSuspended ? '#FEF2F2' : isRepro ? '#FAF5FF' : isHemo ? '#F0F9FF' : '';
                    }
                }}
            >
                {/* Row Checkbox */}
                <td className="cart__td" style={{
                    textAlign: 'center', padding: '4px',
                    borderLeft: isRepro ? '4px solid #9333EA' : isHemo ? '4px solid #0284C7' : isSuspended ? '4px solid #EF4444' : '4px solid transparent',
                }}>
                    {surgery.ausente !== '0' && surgery.ausente !== '1' && (
                        <input
                            type="checkbox"
                            checked={selectedSurgeryIds.has(surgery.id)}
                            onChange={(e) => {
                                e.stopPropagation();
                                setSelectedSurgeryIds(prev => {
                                    const next = new Set(prev);
                                    if (e.target.checked) next.add(surgery.id);
                                    else next.delete(surgery.id);
                                    return next;
                                });
                            }}
                            onClick={(e) => e.stopPropagation()}
                            title={isRepro ? "Reproducción Asistida: no requiere envío de mensaje" : undefined}
                            style={{
                                cursor: 'pointer', width: '14px', height: '14px',
                                accentColor: isRepro ? '#9333EA' : '#3B82F6'
                            }}
                        />
                    )}
                </td>
                {/* Expand Chevron */}
                <td className="cart__td" style={{ textAlign: 'center', padding: '4px' }}>
                    <ChevronRight size={14} style={{
                        color: 'var(--neutral-400)',
                        transition: 'transform 0.2s ease',
                        transform: isExpanded ? 'rotate(90deg)' : 'rotate(0deg)',
                    }} />
                </td>
                {/* Urgency Indicator */}
                <td className="cart__td" style={{ textAlign: 'center', padding: '6px' }}>
                    <div style={{
                        width: '10px', height: '10px', borderRadius: '50%',
                        background: isSuspended ? '#DC2626' : cd.color, margin: '0 auto',
                        boxShadow: cd.urgency === 'critical' ? `0 0 8px ${cd.color}80` : 'none',
                        animation: cd.urgency === 'critical' ? 'pulse 1.5s ease-in-out infinite' : 'none',
                    }} title={isSuspended ? 'Suspendida' : cd.label} />
                </td>
                {/* Status */}
                <td className="cart__td" style={{ position: 'relative' }}>
                    <div style={{ position: 'relative', display: 'inline-block' }}>
                        <button
                            onClick={(e) => {
                                e.stopPropagation();
                                if (statusDropdownId === surgery.id) {
                                    setStatusDropdownId(null);
                                    setDropdownAnchor(null);
                                } else {
                                    const rect = e.currentTarget.getBoundingClientRect();
                                    const spaceBelow = window.innerHeight - rect.bottom;
                                    const needed = 300; // Altura estimada del dropdown
                                    setDropdownDir(spaceBelow < needed ? 'up' : 'down');
                                    setStatusDropdownId(surgery.id);
                                    setDropdownAnchor({ id: surgery.id, rect });
                                }
                            }}
                            style={{
                                display: 'inline-flex', alignItems: 'center', gap: '4px',
                                padding: '3px 10px', borderRadius: 'var(--radius-full)',
                                fontSize: '0.72rem', fontWeight: 600,
                                background: cfg.bg, color: cfg.color,
                                border: `1px solid ${cfg.color}25`,
                                cursor: 'pointer', transition: 'all 0.15s',
                            }}
                            onMouseOver={e => { e.currentTarget.style.boxShadow = `0 0 0 2px ${cfg.color}30`; }}
                            onMouseOut={e => { e.currentTarget.style.boxShadow = 'none'; }}
                            title="Click para cambiar estado"
                        >
                            {cfg.icon} {cfg.label}
                        </button>
                        {/* Hint: último cambio de estado */}
                        {(() => {
                            const events = surgery.surgery_events;
                            if (!events || events.length === 0) return null;
                            // Ordenar por created_at desc y tomar el último evento con from_status/to_status
                            const sorted = [...events]
                                .filter(ev => ev.from_status && ev.to_status)
                                .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
                            const lastEvent = sorted[0];
                            if (!lastEvent) return null;
                            const fromCfg = STATUS_CONFIG[lastEvent.from_status];
                            const toCfg = STATUS_CONFIG[lastEvent.to_status];
                            const when = new Date(lastEvent.created_at);
                            const timeAgo = (() => {
                                const diffMs = Date.now() - when.getTime();
                                const mins = Math.floor(diffMs / 60000);
                                if (mins < 1) return 'ahora';
                                if (mins < 60) return `hace ${mins}min`;
                                const hrs = Math.floor(mins / 60);
                                if (hrs < 24) return `hace ${hrs}h`;
                                const days = Math.floor(hrs / 24);
                                return `hace ${days}d`;
                            })();
                            return (
                                <div style={{
                                    marginTop: '3px',
                                    fontSize: '0.6rem',
                                    lineHeight: 1.3,
                                    color: 'var(--neutral-400)',
                                    fontWeight: 400,
                                    maxWidth: '140px',
                                    whiteSpace: 'normal',
                                }}>
                                    <span style={{ fontWeight: 600, color: 'var(--neutral-500)' }}>
                                        {lastEvent.performed_by || 'sistema'}
                                    </span>
                                    {' '}
                                    <span>{fromCfg?.icon || '?'}</span>
                                    <span style={{ margin: '0 1px' }}>→</span>
                                    <span>{toCfg?.icon || '?'}</span>
                                    {' '}
                                    <span style={{ fontStyle: 'italic' }}>{timeAgo}</span>
                                </div>
                            );
                        })()}
                    </div>
                </td>
                {/* Patient */}
                <td className="cart__td" style={{
                    fontWeight: 600, fontSize: '0.82rem',
                    ...(isSuspended && { color: '#DC2626', textDecoration: 'line-through' }),
                }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                        <span>{surgery.nombre}</span>
                        {isRepro && (
                            <>
                                <span style={{
                                    display: 'inline-flex', alignItems: 'center', gap: '3px',
                                    padding: '1px 7px', borderRadius: '4px',
                                    background: '#F3E8FF', color: '#7E22CE',
                                    fontSize: '0.62rem', fontWeight: 700,
                                    border: '1px solid #E9D5FF',
                                    textDecoration: 'none',
                                    letterSpacing: '0.3px',
                                    whiteSpace: 'nowrap',
                                }}>
                                    🧬 REPRODUCCIÓN ASISTIDA
                                </span>
                                <span style={{
                                    display: 'inline-flex', alignItems: 'center', gap: '3px',
                                    padding: '1px 6px', borderRadius: '4px',
                                    background: '#FEF2F2', color: '#DC2626',
                                    fontSize: '0.6rem', fontWeight: 700,
                                    border: '1px solid #FECACA',
                                    textDecoration: 'none',
                                    whiteSpace: 'nowrap',
                                }}
                                title="Procedimiento coordinado directamente por Fertilidad / CEMERA. No requiere mensaje desde Admisión."
                                >
                                    🚫 NO ENVIAR MENSAJE
                                </span>
                            </>
                        )}
                        {isHemo && (
                            <span style={{
                                display: 'inline-flex', alignItems: 'center', gap: '3px',
                                padding: '1px 7px', borderRadius: '4px',
                                background: '#E0F2FE', color: '#0369A1',
                                fontSize: '0.62rem', fontWeight: 700,
                                border: '1px solid #BAE6FD',
                                textDecoration: 'none',
                                letterSpacing: '0.3px',
                                whiteSpace: 'nowrap',
                            }}>
                                🫀 HEMODINAMIA
                            </span>
                        )}
                        {isSuspended && (
                            <span style={{
                                display: 'inline-flex', alignItems: 'center', gap: '2px',
                                padding: '1px 6px', borderRadius: '4px',
                                background: '#FEE2E2', color: '#DC2626',
                                fontSize: '0.6rem', fontWeight: 700,
                                border: '1px solid #FECACA',
                                textDecoration: 'none',
                                whiteSpace: 'nowrap',
                            }}>
                                ⛔ SUSPENDIDA
                            </span>
                        )}
                    </div>
                    {surgery.descripcion && (
                        <div style={{
                            fontSize: '0.72rem',
                            color: isRepro ? '#7E22CE' : isHemo ? '#0284C7' : 'var(--neutral-500)',
                            fontWeight: (isRepro || isHemo) ? 600 : 400,
                            marginTop: '2px',
                            whiteSpace: 'normal',
                            lineHeight: 1.25,
                        }}>
                            {surgery.descripcion}
                        </div>
                    )}
                </td>
                {/* DNI (from pacientes table) */}
                <td className="cart__td" style={{ fontSize: '0.75rem', fontFamily: 'monospace', color: 'var(--neutral-600)' }}>
                    {patientDataMap[surgery.id_paciente]?.dni || surgery.dni || '—'}
                </td>
                {/* Obra Social + Globito de Alarma por Particularidades */}
                <td className="cart__td" style={{ fontSize: '0.78rem', color: 'var(--neutral-500)' }}>
                    {(() => {
                        const matchedOsRules = getMatchingParticularidades(surgery, osParticularidades);
                        const hasAlert = matchedOsRules.length > 0;
                        const topSev = matchedOsRules[0]?.severidad || 'alta';
                        const badgeColors = topSev === 'alta'
                            ? { bg: '#FEE2E2', border: '#FCA5A5', color: '#B91C1C', dot: '#DC2626' }
                            : topSev === 'media'
                                ? { bg: '#FEF3C7', border: '#FCD34D', color: '#B45309', dot: '#D97706' }
                                : { bg: '#DBEAFE', border: '#93C5FD', color: '#1D4ED8', dot: '#2563EB' };
                        return (
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                                <span>{surgery.obra_social || '—'}</span>
                                {hasAlert && (
                                    <button
                                        type="button"
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            setOsAlertModal({ surgery, rules: matchedOsRules });
                                        }}
                                        title={`Particularidad de Obra Social: ${matchedOsRules[0].titulo} (clic para ver detalle)`}
                                        style={{
                                            display: 'inline-flex',
                                            alignItems: 'center',
                                            gap: '4px',
                                            padding: '2px 7px',
                                            borderRadius: '999px',
                                            background: badgeColors.bg,
                                            border: `1px solid ${badgeColors.border}`,
                                            color: badgeColors.color,
                                            fontSize: '0.67rem',
                                            fontWeight: 800,
                                            cursor: 'pointer',
                                            boxShadow: '0 2px 6px rgba(15, 23, 42, 0.08)',
                                            transition: 'transform 0.15s ease',
                                            flexShrink: 0,
                                        }}
                                        onMouseEnter={(e) => { e.currentTarget.style.transform = 'scale(1.07)'; }}
                                        onMouseLeave={(e) => { e.currentTarget.style.transform = 'scale(1)'; }}
                                    >
                                        <BellRing size={11} />
                                        <span>{matchedOsRules.length > 1 ? `${matchedOsRules.length} alertas` : 'Alerta'}</span>
                                    </button>
                                )}
                            </div>
                        );
                    })()}
                </td>
                {/* Fecha */}
                <td className="cart__td" style={{ fontWeight: 500, fontSize: '0.82rem', whiteSpace: 'nowrap' }}>
                    {formatFullDate(surgery.fecha_cirugia)}
                </td>
                {/* Countdown */}
                <td className="cart__td">
                    <span style={{
                        display: 'inline-flex', alignItems: 'center', gap: '4px',
                        padding: '3px 10px', borderRadius: 'var(--radius-full)',
                        fontSize: '0.75rem', fontWeight: 700,
                        background: cd.bg, color: cd.color,
                        fontFamily: 'monospace', letterSpacing: '-0.3px',
                    }}>
                        <Clock size={12} /> {cd.label}
                    </span>
                </td>
                {/* Médico */}
                <td className="cart__td" style={{ fontSize: '0.78rem' }}>
                    {surgery.medico || '—'}
                </td>
                {/* Teléfono + badge chat */}
                <td className="cart__td" style={{ fontSize: '0.78rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        {surgery.telefono ? (
                            surgery.telefono.startsWith('549') ? (
                                <span style={{ fontFamily: 'monospace', color: 'var(--neutral-700)' }}>
                                    {surgery.telefono}
                                </span>
                            ) : (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                                    <span style={{ fontFamily: 'monospace', color: '#DC2626' }}>
                                        {surgery.telefono}
                                    </span>
                                    <span 
                                        onClick={(e) => handleQuickEditPhone(e, surgery)}
                                        title="Clic para corregir teléfono"
                                        style={{
                                        display: 'inline-flex', alignItems: 'center', gap: '3px',
                                        padding: '2px 8px', borderRadius: '4px',
                                        background: '#FEE2E2', color: '#DC2626',
                                        fontSize: '0.6rem', fontWeight: 700,
                                        border: '1px solid #FECACA', cursor: 'pointer',
                                    }}>
                                        ⚠️ TEL INVÁLIDO (Editar)
                                    </span>
                                </div>
                            )
                        ) : (
                            <span 
                                onClick={(e) => handleQuickEditPhone(e, surgery)}
                                title="Clic para corregir teléfono"
                                style={{
                                display: 'inline-flex', alignItems: 'center', gap: '3px',
                                padding: '2px 8px', borderRadius: '4px',
                                background: '#FEF3C7', color: '#92400E',
                                fontSize: '0.65rem', fontWeight: 600, cursor: 'pointer',
                            }}>
                                📵 SIN TELÉFONO (Editar)
                            </span>
                        )}
                        {/* Acceso directo al Chat + Presupuestos en Drawer 360° */}
                        {(() => {
                            const norm = surgery.telefono ? normalizeArgentinePhone(surgery.telefono) : '';
                            const count = norm ? (unreadCounts[norm] || 0) : 0;
                            return (
                                <div style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', marginLeft: 'auto' }} onClick={(e) => e.stopPropagation()}>
                                    <button
                                        type="button"
                                        onClick={() => openDrawer360(surgery, 'whatsapp')}
                                        title="Abrir Chat WhatsApp de este paciente"
                                        style={{
                                            display: 'inline-flex', alignItems: 'center', gap: '5px',
                                            padding: '5px 10px', borderRadius: '8px', border: 'none',
                                            background: count > 0 ? '#16A34A' : '#0D3B66',
                                            color: '#FFFFFF', fontSize: '0.72rem', fontWeight: 700,
                                            cursor: 'pointer', whiteSpace: 'nowrap',
                                            boxShadow: '0 1px 4px rgba(15, 23, 42, 0.14)',
                                        }}
                                    >
                                        <MessageSquare size={12} />
                                        <span>Chat</span>
                                        {count > 0 && (
                                            <span style={{
                                                display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                                                minWidth: '17px', height: '17px', padding: '0 4px',
                                                borderRadius: '999px', background: '#FFFFFF', color: '#15803D',
                                                fontSize: '0.64rem', fontWeight: 800,
                                            }}>
                                                {count}
                                            </span>
                                        )}
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => openDrawer360(surgery, 'presupuestos')}
                                        title="Ver Presupuestos y Descartables"
                                        style={{
                                            display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                                            width: '28px', height: '28px', borderRadius: '8px',
                                            border: '1px solid #CBD5E1', background: '#FFFFFF', color: '#047857',
                                            cursor: 'pointer',
                                        }}
                                    >
                                        <DollarSign size={13} />
                                    </button>
                                </div>
                            );
                        })()}
                    </div>
                </td>
            </tr>,
        ];
        /* ===== EXPANDED DETAIL ROW ===== */
        if (isExpanded) {
            const statusActions = getStatusActions(surgery);
            const resultActions = getResultActions(surgery);
            rows.push(
                <tr key={`${surgery.id}-detail`}>
                    <td colSpan={11} style={{
                        padding: 0, background: 'var(--neutral-50)',
                        borderLeft: `4px solid ${isRepro ? '#9333EA' : isHemo ? '#0284C7' : cfg.color}`,
                        animation: 'fadeIn 0.2s ease-out',
                    }}>
                        {isRepro && (
                            <div style={{
                                margin: 'var(--space-3) var(--space-5) 0',
                                padding: '10px 14px',
                                borderRadius: 'var(--radius-md)',
                                background: '#FAF5FF',
                                border: '1px solid #E9D5FF',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '10px',
                            }}>
                                <span style={{ fontSize: '1.3rem' }}>🧬</span>
                                <div style={{ fontSize: '0.78rem', lineHeight: 1.4 }}>
                                    <strong style={{ color: '#7E22CE' }}>Procedimiento de Reproducción Asistida / Fertilidad — No enviar mensaje de admisión</strong><br />
                                    <span style={{ color: '#6B21A8' }}>
                                        La preparación, horarios de ayuno y citación de la paciente son gestionados exclusivamente por el equipo de Fertilidad / CEMERA. No requiere envío de mensaje desde Admisión de Quirófano.
                                    </span>
                                </div>
                            </div>
                        )}
                        <div style={{
                            display: 'grid', gridTemplateColumns: '1fr 1fr 1fr',
                            gap: 'var(--space-4)', padding: 'var(--space-4) var(--space-5)',
                        }}>
                            {/* COL 1: Info + Status Actions */}
                            <div>
                                <h4 style={{ margin: '0 0 10px', fontSize: '0.75rem', fontWeight: 700, color: 'var(--neutral-400)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                                    📋 Estado del Proceso
                                </h4>
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                    {statusActions.map((act, i) => (
                                        <button key={i} onClick={(e) => { e.stopPropagation(); act.action(); }} disabled={processing}
                                            style={{
                                                display: 'flex', alignItems: 'center', gap: '8px',
                                                padding: '8px 14px', borderRadius: 'var(--radius-md)',
                                                background: '#fff', color: act.color,
                                                fontSize: '0.78rem', fontWeight: 600,
                                                border: `1.5px solid ${act.color}30`, cursor: 'pointer',
                                                transition: 'all 0.15s', textAlign: 'left',
                                            }}
                                            onMouseOver={e => { e.currentTarget.style.background = act.color + '10'; e.currentTarget.style.borderColor = act.color; }}
                                            onMouseOut={e => { e.currentTarget.style.background = '#fff'; e.currentTarget.style.borderColor = act.color + '30'; }}
                                        >
                                            <act.icon size={15} /> {act.label}
                                        </button>
                                    ))}
                                </div>
                                {/* Resultado */}
                                <h4 style={{ margin: '14px 0 8px', fontSize: '0.75rem', fontWeight: 700, color: 'var(--neutral-400)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                                    ✅ Resultado
                                </h4>
                                <div style={{ display: 'flex', gap: '6px' }}>
                                    {resultActions.map((act, i) => (
                                        <button key={i} onClick={(e) => { e.stopPropagation(); act.action(); }} disabled={processing}
                                            style={{
                                                display: 'flex', alignItems: 'center', gap: '6px',
                                                padding: '7px 14px', borderRadius: 'var(--radius-md)',
                                                background: '#fff', color: act.color,
                                                fontSize: '0.78rem', fontWeight: 600,
                                                border: `1.5px solid ${act.color}30`, cursor: 'pointer',
                                                transition: 'all 0.15s',
                                            }}
                                            onMouseOver={e => { e.currentTarget.style.background = act.color + '10'; e.currentTarget.style.borderColor = act.color; }}
                                            onMouseOut={e => { e.currentTarget.style.background = '#fff'; e.currentTarget.style.borderColor = act.color + '30'; }}
                                        >
                                            <act.icon size={14} /> {act.label}
                                        </button>
                                    ))}
                                </div>
                                {/* Gestión */}
                                <h4 style={{ margin: '14px 0 8px', fontSize: '0.75rem', fontWeight: 700, color: 'var(--neutral-400)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                                    ⚙️ Gestión
                                </h4>
                                <div style={{ display: 'flex', gap: '6px' }}>
                                    <button onClick={(e) => { e.stopPropagation(); handleOpenEdit(surgery); }} disabled={processing}
                                        style={{
                                            display: 'flex', alignItems: 'center', gap: '6px',
                                            padding: '7px 14px', borderRadius: 'var(--radius-md)',
                                            background: '#fff', color: '#6366F1',
                                            fontSize: '0.78rem', fontWeight: 600,
                                            border: '1.5px solid #6366F130', cursor: 'pointer',
                                            transition: 'all 0.15s',
                                        }}
                                        onMouseOver={e => { e.currentTarget.style.background = '#6366F110'; e.currentTarget.style.borderColor = '#6366F1'; }}
                                        onMouseOut={e => { e.currentTarget.style.background = '#fff'; e.currentTarget.style.borderColor = '#6366F130'; }}
                                    >
                                        <Pencil size={14} /> Editar
                                    </button>
                                    <button onClick={(e) => { e.stopPropagation(); setDeleteConfirmId(surgery.id); }} disabled={processing}
                                        style={{
                                            display: 'flex', alignItems: 'center', gap: '6px',
                                            padding: '7px 14px', borderRadius: 'var(--radius-md)',
                                            background: '#fff', color: '#EF4444',
                                            fontSize: '0.78rem', fontWeight: 600,
                                            border: '1.5px solid #EF444430', cursor: 'pointer',
                                            transition: 'all 0.15s',
                                        }}
                                        onMouseOver={e => { e.currentTarget.style.background = '#EF444410'; e.currentTarget.style.borderColor = '#EF4444'; }}
                                        onMouseOut={e => { e.currentTarget.style.background = '#fff'; e.currentTarget.style.borderColor = '#EF444430'; }}
                                    >
                                        <Trash2 size={14} /> Borrar
                                    </button>
                                </div>
                            </div>

                            {/* COL 2: Datos adicionales */}
                            <div>
                                <h4 style={{ margin: '0 0 10px', fontSize: '0.75rem', fontWeight: 700, color: 'var(--neutral-400)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                                    📄 Datos Adicionales
                                </h4>
                                <div style={{
                                    background: '#fff', borderRadius: 'var(--radius-md)',
                                    border: '1px solid var(--neutral-200)', padding: 'var(--space-3)',
                                    fontSize: '0.78rem',
                                }}>
                                    {[
                                        { label: 'Servicio / Agenda', value: isRepro ? '🧬 REPRODUCCIÓN ASISTIDA' : isHemo ? '🫀 HEMODINAMIA' : (surgery.grupo_agendas || 'QUIRÓFANOS') },
                                        { label: 'Procedimiento', value: surgery.descripcion || surgery.modulo },
                                        { label: 'ID Paciente', value: surgery.id_paciente },
                                        { label: 'DNI', value: patientDataMap[surgery.id_paciente]?.dni || surgery.dni },
                                        { label: 'Edad', value: patientDataMap[surgery.id_paciente]?.edad },
                                        { label: 'Sexo', value: patientDataMap[surgery.id_paciente]?.sexo },
                                        { label: 'Centro', value: patientDataMap[surgery.id_paciente]?.centro },
                                        { label: 'Módulo', value: surgery.modulo },
                                        { label: 'Notas (Paciente)', value: patientDataMap[surgery.id_paciente]?.notas },
                                        { label: 'Notas (Cirugía)', value: surgery.notas },
                                        { label: 'Operador', value: surgery.operador },
                                        { label: 'Creado', value: surgery.created_at ? new Date(surgery.created_at).toLocaleDateString('es-AR') : null },
                                    ].map(({ label, value }) => {
                                        const isNotaPaciente = label === 'Notas (Paciente)';
                                        return (
                                            <div key={label} style={{
                                                display: 'flex', justifyContent: 'space-between',
                                                padding: '5px 0', borderBottom: '1px solid var(--neutral-100)',
                                            }}>
                                                <span style={{ 
                                                    color: isNotaPaciente ? '#EF4444' : 'var(--neutral-400)', 
                                                    fontWeight: isNotaPaciente ? 700 : 500 
                                                }}>{label}</span>
                                                <span style={{ 
                                                    fontWeight: isNotaPaciente ? 800 : 600, 
                                                    color: isNotaPaciente ? '#EF4444' : 'var(--neutral-700)',
                                                    textAlign: 'right', marginLeft: '10px'
                                                }}>{value || '—'}</span>
                                            </div>
                                        );
                                    })}
                                </div>

                                {/* Event history */}
                                {surgery.surgery_events?.length > 0 && (
                                    <>
                                        <h4 style={{ margin: '14px 0 8px', fontSize: '0.75rem', fontWeight: 700, color: 'var(--neutral-400)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                                            📜 Historial ({surgery.surgery_events.length} eventos)
                                        </h4>
                                        <div style={{ maxHeight: '220px', overflow: 'auto', background: '#fff', borderRadius: 'var(--radius-md)', border: '1px solid var(--neutral-200)', padding: '4px' }}>
                                            {surgery.surgery_events.slice().reverse().map((evt, i) => {
                                                const fromCfg = STATUS_CONFIG[evt.from_status];
                                                const toCfg = STATUS_CONFIG[evt.to_status];
                                                const isNotification = evt.event_type?.includes('notif') || evt.details?.includes('Notificación');
                                                const isProblem = evt.to_status === 'rojo' || evt.details?.includes('Problema');
                                                const isManual = evt.details?.includes('manual') || evt.performed_by === 'operador';
                                                const eventIcon = isProblem ? '🔴' : isNotification ? '📨' : isManual ? '✋' : '⚡';

                                                return (
                                                    <div key={i} style={{
                                                        padding: '8px 10px', fontSize: '0.73rem',
                                                        borderBottom: i < surgery.surgery_events.length - 1 ? '1px solid var(--neutral-100)' : 'none',
                                                        display: 'flex', flexDirection: 'column', gap: '3px',
                                                        background: i === 0 ? 'var(--neutral-50)' : 'transparent',
                                                        borderRadius: i === 0 ? 'var(--radius-sm)' : '0',
                                                    }}>
                                                        {/* Línea 1: Fecha + Ícono + Detalle */}
                                                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                                            <span style={{
                                                                color: 'var(--neutral-400)', fontFamily: 'monospace',
                                                                fontSize: '0.68rem', whiteSpace: 'nowrap',
                                                                minWidth: '110px',
                                                            }}>
                                                                {new Date(evt.created_at).toLocaleString('es-AR', {
                                                                    day: '2-digit', month: '2-digit', year: '2-digit',
                                                                    hour: '2-digit', minute: '2-digit',
                                                                })}
                                                            </span>
                                                            <span>{eventIcon}</span>
                                                            <span style={{ color: 'var(--neutral-700)', fontWeight: 500, flex: 1 }}>
                                                                {evt.details}
                                                            </span>
                                                        </div>

                                                        {/* Línea 2: Transición de estado + Performer */}
                                                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', paddingLeft: '116px' }}>
                                                            {fromCfg && toCfg && (
                                                                <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                                                    <span style={{
                                                                        padding: '1px 6px', borderRadius: '8px',
                                                                        fontSize: '0.65rem', fontWeight: 600,
                                                                        background: fromCfg.bg, color: fromCfg.color,
                                                                        border: `1px solid ${fromCfg.color}30`,
                                                                    }}>
                                                                        {fromCfg.icon} {fromCfg.label}
                                                                    </span>
                                                                    <span style={{ color: 'var(--neutral-300)', fontSize: '0.65rem' }}>→</span>
                                                                    <span style={{
                                                                        padding: '1px 6px', borderRadius: '8px',
                                                                        fontSize: '0.65rem', fontWeight: 600,
                                                                        background: toCfg.bg, color: toCfg.color,
                                                                        border: `1px solid ${toCfg.color}30`,
                                                                    }}>
                                                                        {toCfg.icon} {toCfg.label}
                                                                    </span>
                                                                </div>
                                                            )}
                                                            {evt.performed_by && (
                                                                <span style={{
                                                                    marginLeft: 'auto', fontSize: '0.65rem',
                                                                    color: 'var(--neutral-400)', fontStyle: 'italic',
                                                                }}>
                                                                    por {evt.performed_by}
                                                                </span>
                                                            )}
                                                        </div>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    </>
                                )}

                                {/* ── PRESUPUESTOS COLLAPSIBLE ── */}
                                <BudgetCollapsible
                                    idPaciente={surgery.id_paciente}
                                    patientName={surgery.nombre}
                                />
                            </div>

                            {/* COL 3: Mensaje + Chat */}
                            <div>
                                <h4 style={{ margin: '0 0 10px', fontSize: '0.75rem', fontWeight: 700, color: 'var(--neutral-400)', textTransform: 'uppercase', letterSpacing: '0.5px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                                    <MessageSquare size={13} /> Comunicación
                                </h4>

                                {/* Botón Ir al Chat */}
                                {surgery.telefono && (
                                    <button
                                        onClick={(e) => { e.stopPropagation(); openChat(surgery); }}
                                        style={{
                                            width: '100%', padding: '12px 16px',
                                            borderRadius: 'var(--radius-md)',
                                            background: 'linear-gradient(135deg, #25D366 0%, #128C7E 100%)',
                                            color: '#fff', fontSize: '0.85rem', fontWeight: 700,
                                            border: 'none', cursor: 'pointer',
                                            display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px',
                                            transition: 'all 0.2s', position: 'relative',
                                            boxShadow: '0 3px 12px rgba(37,211,102,0.3)',
                                        }}
                                        onMouseOver={e => { e.currentTarget.style.transform = 'translateY(-1px)'; e.currentTarget.style.boxShadow = '0 6px 20px rgba(37,211,102,0.4)'; }}
                                        onMouseOut={e => { e.currentTarget.style.transform = 'translateY(0)'; e.currentTarget.style.boxShadow = '0 3px 12px rgba(37,211,102,0.3)'; }}
                                    >
                                        <MessageSquare size={18} />
                                        💬 Ir al Chat
                                        {(() => {
                                            const norm = normalizeArgentinePhone(surgery.telefono);
                                            const count = norm ? (unreadCounts[norm] || 0) : 0;
                                            return count > 0 ? (
                                                <span style={{
                                                    position: 'absolute', top: '-6px', right: '-6px',
                                                    minWidth: '22px', height: '22px', padding: '0 6px',
                                                    borderRadius: '11px', background: '#EF4444', color: '#fff',
                                                    fontSize: '0.7rem', fontWeight: 800,
                                                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                                                    animation: 'pulse 2s infinite',
                                                    boxShadow: '0 0 8px rgba(239,68,68,0.5)',
                                                    border: '2px solid #fff',
                                                }}>
                                                    {count}
                                                </span>
                                            ) : null;
                                        })()}
                                    </button>
                                )}

                                {/* Instrucciones de Quirófano */}
                                {surgery.instrucciones && (
                                    <div style={{
                                        background: 'rgba(204, 251, 241, 0.35)',
                                        borderRadius: 'var(--radius-md)',
                                        border: '1px solid rgba(94, 234, 212, 0.4)',
                                        padding: 'var(--space-3)',
                                        marginTop: '10px',
                                    }}>
                                        <div style={{
                                            fontSize: '0.72rem', color: '#0F766E',
                                            marginBottom: '8px', display: 'flex',
                                            alignItems: 'center', gap: '6px',
                                            fontWeight: 700, textTransform: 'uppercase',
                                            letterSpacing: '0.04em',
                                        }}>
                                            <FileText size={13} />
                                            Instrucciones de Quirófano
                                        </div>
                                        <div style={{
                                            fontSize: '0.82rem', color: '#134E4A',
                                            lineHeight: 1.6, fontWeight: 500,
                                            whiteSpace: 'pre-wrap',
                                            padding: '8px 12px',
                                            background: 'rgba(255, 255, 255, 0.7)',
                                            borderRadius: '8px',
                                            border: '1px solid rgba(94, 234, 212, 0.3)',
                                        }}>
                                            {surgery.instrucciones}
                                        </div>
                                    </div>
                                )}

                                {/* INSTRUCCIONES DE ADMINISTRACIÓN PARA QUIRÓFANO (Canal directo ADM -> Quirófano) */}
                                <div style={{
                                    marginTop: '10px',
                                    background: '#EFF6FF',
                                    borderRadius: 'var(--radius-md)',
                                    border: '1.5px solid #93C5FD',
                                    padding: '12px',
                                }}>
                                    <div style={{
                                        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                                        gap: '8px', marginBottom: '6px', flexWrap: 'wrap',
                                    }}>
                                        <span style={{
                                            fontSize: '0.73rem', fontWeight: 800, color: '#0D3B66',
                                            textTransform: 'uppercase', letterSpacing: '0.4px',
                                        }}>
                                            🏥 INSTRUCCIONES DE ADMINISTRACIÓN PARA QUIRÓFANO
                                        </span>
                                        {surgery.instrucciones_quirofano_at && (
                                            <span style={{ fontSize: '0.67rem', color: '#1E40AF', fontWeight: 600 }}>
                                                Actualizado por {surgery.instrucciones_quirofano_por || 'ADM'} · {new Date(surgery.instrucciones_quirofano_at).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                                            </span>
                                        )}
                                    </div>
                                    <textarea
                                        defaultValue={surgery.instrucciones_quirofano || ''}
                                        key={`iq-${surgery.id}-${surgery.instrucciones_quirofano_at || ''}`}
                                        id={`iq-textarea-${surgery.id}`}
                                        rows={2}
                                        placeholder="Escribí indicaciones específicas visibles en el monitor del Bloque Quirúrgico (independiente de las notas internas de ADM)..."
                                        style={{
                                            width: '100%', boxSizing: 'border-box',
                                            padding: '8px 10px', borderRadius: '8px',
                                            border: '1px solid #BFDBFE', background: '#FFFFFF',
                                            fontSize: '0.78rem', color: '#0F172A', resize: 'vertical',
                                            outline: 'none',
                                        }}
                                    />
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '6px', gap: '8px' }}>
                                        <span style={{ fontSize: '0.68rem', color: '#475569' }}>
                                            Visible en solo lectura para el servicio de Quirófano. Se conserva ante nuevas importaciones de SALUS.
                                        </span>
                                        <button
                                            type="button"
                                            onClick={async () => {
                                                const el = document.getElementById(`iq-textarea-${surgery.id}`);
                                                const val = el ? el.value : '';
                                                try {
                                                    const updated = await updateInstruccionesQuirofano(
                                                        surgery.id,
                                                        val,
                                                        currentUser?.nombre || currentUser?.usuario || 'Administración'
                                                    );
                                                    setSurgeries((prev) => prev.map((s) => (
                                                        s.id === surgery.id
                                                            ? {
                                                                ...s,
                                                                instrucciones_quirofano: updated.instrucciones_quirofano,
                                                                instrucciones_quirofano_at: updated.instrucciones_quirofano_at,
                                                                instrucciones_quirofano_por: updated.instrucciones_quirofano_por,
                                                            }
                                                            : s
                                                    )));
                                                    addToast?.(val.trim() ? 'Instrucciones para Quirófano guardadas' : 'Instrucciones para Quirófano eliminadas', 'success');
                                                } catch (err) {
                                                    addToast?.('Error guardando instrucciones: ' + err.message, 'error');
                                                }
                                            }}
                                            style={{
                                                padding: '6px 12px', borderRadius: '7px', border: 'none',
                                                background: '#0D3B66', color: '#FFFFFF',
                                                fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer', flexShrink: 0,
                                            }}
                                        >
                                            Guardar para Quirófano
                                        </button>
                                    </div>
                                </div>

                                {/* Comentarios Internos */}
                                <div style={{
                                    background: '#fff', borderRadius: 'var(--radius-md)',
                                    border: '1px solid var(--neutral-200)', padding: 'var(--space-3)',
                                    marginTop: '10px',
                                }}>
                                    <div style={{ fontSize: '0.72rem', color: 'var(--neutral-400)', marginBottom: '8px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                                        <MessageSquare size={13} />
                                        Seguimiento interno de <strong style={{ color: 'var(--neutral-700)' }}>{surgery.nombre}</strong>
                                        {comments.length > 0 && (
                                            <span style={{
                                                background: '#EFF6FF', color: '#3B82F6',
                                                fontSize: '0.65rem', fontWeight: 700,
                                                padding: '1px 6px', borderRadius: '8px',
                                            }}>{comments.length}</span>
                                        )}
                                    </div>

                                    {/* Comment list */}
                                    {loadingComments ? (
                                        <div style={{ padding: '12px', textAlign: 'center', color: '#94A3B8', fontSize: '0.78rem' }}>
                                            <Loader2 size={14} style={{ animation: 'spin 1s linear infinite' }} /> Cargando...
                                        </div>
                                    ) : comments.length > 0 ? (
                                        <div style={{ maxHeight: '160px', overflowY: 'auto', marginBottom: '10px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                            {comments.map(c => (
                                                <div key={c.id} style={{
                                                    padding: '8px 10px', borderRadius: '8px',
                                                    background: '#F8FAFC', border: '1px solid #F1F5F9',
                                                }}>
                                                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '3px' }}>
                                                        <span style={{ fontSize: '0.7rem', fontWeight: 700, color: '#4F46E5' }}>{c.user_name}</span>
                                                        <span style={{ fontSize: '0.6rem', color: '#94A3B8' }}>
                                                            {new Date(c.created_at).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                                                        </span>
                                                        <div style={{ marginLeft: 'auto', display: 'flex', gap: '4px' }}>
                                                            <button
                                                                onClick={(e) => {
                                                                    e.stopPropagation();
                                                                    setEditingCommentId(c.id);
                                                                    setEditingCommentText(c.comment);
                                                                }}
                                                                title="Editar"
                                                                style={{
                                                                    background: 'none', border: 'none', cursor: 'pointer',
                                                                    padding: '2px', color: '#94A3B8', display: 'flex',
                                                                }}
                                                            >
                                                                <Pencil size={12} />
                                                            </button>
                                                            <button
                                                                onClick={(e) => { e.stopPropagation(); handleDeleteComment(c.id, surgery.id_paciente, surgery.id); }}
                                                                title="Eliminar"
                                                                style={{
                                                                    background: 'none', border: 'none', cursor: 'pointer',
                                                                    padding: '2px', color: '#94A3B8', display: 'flex',
                                                                }}
                                                            >
                                                                <Trash2 size={12} />
                                                            </button>
                                                        </div>
                                                    </div>
                                                    {editingCommentId === c.id ? (
                                                        <div style={{ display: 'flex', gap: '6px', marginTop: '4px' }}>
                                                            <input
                                                                value={editingCommentText}
                                                                onChange={e => setEditingCommentText(e.target.value)}
                                                                onClick={e => e.stopPropagation()}
                                                                onKeyDown={e => { if (e.key === 'Enter') { e.stopPropagation(); handleUpdateComment(c.id, surgery.id_paciente, surgery.id); } if (e.key === 'Escape') { setEditingCommentId(null); } }}
                                                                autoFocus
                                                                style={{
                                                                    flex: 1, padding: '6px 8px', fontSize: '0.78rem',
                                                                    borderRadius: '6px', border: '1.5px solid #6366F1',
                                                                    outline: 'none', fontFamily: 'inherit',
                                                                }}
                                                            />
                                                            <button
                                                                onClick={(e) => { e.stopPropagation(); handleUpdateComment(c.id, surgery.id_paciente, surgery.id); }}
                                                                style={{
                                                                    padding: '4px 10px', fontSize: '0.72rem', fontWeight: 700,
                                                                    borderRadius: '6px', border: 'none',
                                                                    background: '#6366F1', color: '#fff', cursor: 'pointer',
                                                                }}
                                                            >
                                                                <CheckCircle2 size={13} />
                                                            </button>
                                                            <button
                                                                onClick={(e) => { e.stopPropagation(); setEditingCommentId(null); }}
                                                                style={{
                                                                    padding: '4px 8px', fontSize: '0.72rem',
                                                                    borderRadius: '6px', border: '1px solid #E2E8F0',
                                                                    background: '#fff', color: '#64748B', cursor: 'pointer',
                                                                }}
                                                            >
                                                                <X size={13} />
                                                            </button>
                                                        </div>
                                                    ) : (
                                                        <p style={{ margin: 0, fontSize: '0.78rem', color: '#334155', lineHeight: 1.4 }}>{c.comment}</p>
                                                    )}
                                                </div>
                                            ))}
                                        </div>
                                    ) : (
                                        <p style={{ margin: '0 0 8px', fontSize: '0.72rem', color: '#94A3B8', fontStyle: 'italic' }}>Sin comentarios aún</p>
                                    )}

                                    {/* New comment input */}
                                    <textarea
                                        value={commentText}
                                        onChange={e => setCommentText(e.target.value)}
                                        onClick={e => e.stopPropagation()}
                                        placeholder="Escribir comentario interno..."
                                        style={{
                                            width: '100%', minHeight: '50px', padding: '10px',
                                            borderRadius: 'var(--radius-md)',
                                            border: '1.5px solid var(--neutral-200)',
                                            fontSize: '0.82rem', fontFamily: 'inherit',
                                            resize: 'vertical', outline: 'none',
                                            transition: 'border-color 0.2s',
                                        }}
                                        onFocus={e => e.target.style.borderColor = '#6366F1'}
                                        onBlur={e => e.target.style.borderColor = 'var(--neutral-200)'}
                                    />
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '8px', flexWrap: 'wrap', gap: '8px' }}>
                                        <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                                            {commentTemplates.length > 0 && (
                                                <select
                                                    onClick={e => e.stopPropagation()}
                                                    onChange={(e) => {
                                                        if (e.target.value) {
                                                            setCommentText(e.target.value);
                                                            e.target.value = '';
                                                        }
                                                    }}
                                                    style={{
                                                        padding: '6px 10px', borderRadius: 'var(--radius-md)',
                                                        border: '1px solid var(--neutral-200)', fontSize: '0.75rem',
                                                        color: 'var(--neutral-600)', background: '#F8FAFC', outline: 'none'
                                                    }}
                                                >
                                                    <option value="">📋 Plantillas...</option>
                                                    {commentTemplates.map((t, i) => (
                                                        <option key={i} value={t}>{t.length > 35 ? t.substring(0, 35) + '...' : t}</option>
                                                    ))}
                                                </select>
                                            )}
                                            
                                            {commentText.trim() && !commentTemplates.includes(commentText.trim()) && (
                                                <button
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        setCommentTemplates([...commentTemplates, commentText.trim()]);
                                                    }}
                                                    title="Guardar como plantilla"
                                                    style={{
                                                        padding: '6px 10px', borderRadius: 'var(--radius-md)',
                                                        background: '#F1F5F9', border: '1px dashed #CBD5E1',
                                                        color: '#64748B', fontSize: '0.72rem', cursor: 'pointer',
                                                        display: 'flex', alignItems: 'center', gap: '4px'
                                                    }}
                                                >
                                                    + Guardar
                                                </button>
                                            )}
                                            
                                            {commentTemplates.includes(commentText.trim()) && (
                                                <button
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        setCommentTemplates(commentTemplates.filter(t => t !== commentText.trim()));
                                                    }}
                                                    title="Eliminar plantilla"
                                                    style={{
                                                        padding: '6px 10px', borderRadius: 'var(--radius-md)',
                                                        background: '#FEF2F2', border: '1px dashed #FCA5A5',
                                                        color: '#EF4444', fontSize: '0.72rem', cursor: 'pointer',
                                                        display: 'flex', alignItems: 'center', gap: '4px'
                                                    }}
                                                >
                                                    <Trash2 size={12} />
                                                </button>
                                            )}
                                        </div>
                                        <button
                                            onClick={(e) => { e.stopPropagation(); handleSaveComment(surgery.id, surgery.id_paciente); }}
                                            disabled={!commentText.trim() || savingComment}
                                            style={{
                                                display: 'flex', alignItems: 'center', gap: '6px',
                                                padding: '8px 16px', borderRadius: 'var(--radius-md)',
                                                background: !commentText.trim() ? 'var(--neutral-200)' : '#6366F1',
                                                color: !commentText.trim() ? 'var(--neutral-400)' : '#fff',
                                                fontSize: '0.78rem', fontWeight: 700,
                                                border: 'none', cursor: !commentText.trim() ? 'not-allowed' : 'pointer',
                                                transition: 'all 0.15s',
                                            }}
                                        >
                                            {savingComment ? (
                                                <><Loader2 size={14} style={{ animation: 'spin 1s linear infinite' }} /> Guardando...</>
                                            ) : (
                                                <><MessageSquare size={14} /> Guardar Nota</>
                                            )}
                                        </button>
                                    </div>
                                </div>
                            </div>

                            {/* ── MÓDULO DE DESCARTABLES QUIRÚRGICOS (TOP 50 SALUS) ── */}
                            <div style={{ gridColumn: '1 / -1', marginTop: '4px' }}>
                                <DescartablesModuleCollapsible
                                    surgery={surgery}
                                    patient={patientDataMap[surgery.id_paciente]}
                                    currentUser={currentUser}
                                />
                            </div>
                        </div>
                    </td>
                </tr>
            );
        }
        return rows;
    };

    return (
        <div className="content no-print" style={{
            gap: 'var(--space-4)',
            position: 'relative',
            maxWidth: '100%',
        }}>

            {/* ==================== URGENCY ALERT BAR ==================== */}
            {urgencySummary.critical > 0 && (
                <div style={{
                    display: 'flex', alignItems: 'center', gap: 'var(--space-3)',
                    padding: 'var(--space-3) var(--space-5)',
                    background: 'linear-gradient(135deg, #FEF2F2 0%, #FFF1F2 100%)',
                    borderRadius: 'var(--radius-lg)',
                    border: '1px solid #FECACA',
                    animation: 'fadeIn 0.3s ease-out',
                }}>
                    <div style={{
                        width: '36px', height: '36px', borderRadius: '50%',
                        background: '#FEE2E2', display: 'flex', alignItems: 'center', justifyContent: 'center',
                        animation: 'pulse 2s ease-in-out infinite',
                    }}>
                        <Zap size={18} style={{ color: '#DC2626' }} />
                    </div>
                    <div>
                        <span style={{ fontSize: '0.85rem', fontWeight: 700, color: '#991B1B' }}>
                            ⚡ {urgencySummary.critical} cirugía{urgencySummary.critical > 1 ? 's' : ''} en menos de 24 horas
                        </span>
                        {urgencySummary.warning > 0 && (
                            <span style={{ fontSize: '0.78rem', color: '#92400E', marginLeft: '12px' }}>
                                • {urgencySummary.warning} entre 24-72hs
                            </span>
                        )}
                    </div>
                </div>
            )}

            {/* ==================== HEADER BANNER + KPI STATUS BAR ==================== */}
            <div style={{
                background: 'linear-gradient(135deg, #FFFFFF 0%, #F8FAFC 100%)',
                borderRadius: '20px',
                padding: '18px 28px 0 24px',
                border: '1.5px solid #E2E8F0',
                boxShadow: '0 2px 12px rgba(15, 23, 42, 0.04)',
                display: 'flex',
                alignItems: 'stretch',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: '16px',
                position: 'relative',
                overflow: 'hidden',
            }}>
                <div style={{
                    flex: '1 1 560px',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'center',
                    gap: '14px',
                    paddingBottom: '18px',
                    zIndex: 1,
                }}>
                    <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '4px' }}>
                            <div style={{
                                width: '38px', height: '38px', borderRadius: '10px',
                                background: '#EFF6FF', color: '#2563EB',
                                display: 'flex', alignItems: 'center', justifyContent: 'center',
                            }}>
                                <Activity size={22} />
                            </div>
                            <h2 style={{ margin: 0, fontSize: '1.35rem', fontWeight: 800, color: '#0F172A' }}>
                                Control de Cirugías
                            </h2>
                        </div>
                        <p style={{ margin: 0, fontSize: '0.85rem', color: '#64748B' }}>
                            Seguimiento de cirugías programadas, autorización administrativa y confirmación de asistencia vía WhatsApp.
                        </p>
                        <div style={{ marginTop: '10px' }}>
                            <CirugiasAutoReplyBar currentUser={currentUser} addToast={addToast} showBanner={true} />
                        </div>
                    </div>

                    {/* Filtros Limpios: 4 Macro-Grupos + Botón Rápido Seguimiento Especial + Desplegable de Color Exacto */}
                    {(() => {
                        const cntPendientes = (viewStats.lila || 0) + (viewStats.enviado || 0) + (viewStats.amarillo || 0);
                        const cntAlertas = (viewStats.seguimiento || 0) + (viewStats.precaucion || 0) + (viewStats.rojo || 0);
                        const cntListas = (viewStats.verde || 0) + (viewStats.azul || 0);
                        const isExactColor = filter !== 'all' && !filter.startsWith('macro_') && filter !== 'seguimiento';
                        return (
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                {/* 4 Macro-Grupos */}
                                {[
                                    { id: 'all', label: 'Todos', count: viewStats.total || 0, activeBg: '#0D3B66', activeColor: '#FFFFFF' },
                                    { id: 'macro_pendientes', label: '⏳ Pendientes', count: cntPendientes, activeBg: '#0284C7', activeColor: '#FFFFFF', title: 'Sin Mensaje + Mensaje Enviado + En Revisión' },
                                    { id: 'macro_alertas', label: '⚠️ Alertas', count: cntAlertas, activeBg: '#CA8A04', activeColor: '#FFFFFF', title: 'Seguimiento Especial + Problema Administrativo + Problema' },
                                    { id: 'macro_listas', label: '✅ Listas', count: cntListas, activeBg: '#16A34A', activeColor: '#FFFFFF', title: 'Autorizado + Confirmado' },
                                ].map((m) => {
                                    const active = filter === m.id;
                                    return (
                                        <button
                                            key={m.id}
                                            type="button"
                                            title={m.title}
                                            onClick={() => setFilter(active && m.id !== 'all' ? 'all' : m.id)}
                                            style={{
                                                display: 'inline-flex', alignItems: 'center', gap: '6px',
                                                padding: '6px 13px', borderRadius: '999px', cursor: 'pointer',
                                                fontSize: '0.78rem', fontWeight: 700,
                                                border: `1.5px solid ${active ? m.activeBg : '#CBD5E1'}`,
                                                background: active ? m.activeBg : '#FFFFFF',
                                                color: active ? m.activeColor : '#334155',
                                                transition: 'all 0.15s',
                                            }}
                                        >
                                            <span>{m.label}</span>
                                            <span style={{
                                                padding: '1px 7px', borderRadius: '999px', fontSize: '0.7rem',
                                                background: active ? 'rgba(255,255,255,0.22)' : '#F1F5F9',
                                                color: active ? '#FFFFFF' : '#475569',
                                            }}>
                                                {m.count}
                                            </span>
                                        </button>
                                    );
                                })}

                                {/* Acceso rápido destacado: Seguimiento Especial (global sin fecha) */}
                                <button
                                    type="button"
                                    title="Ver todos los pacientes en Seguimiento Especial (todas las fechas)"
                                    onClick={() => setFilter(filter === 'seguimiento' ? 'all' : 'seguimiento')}
                                    style={{
                                        display: 'inline-flex', alignItems: 'center', gap: '5px',
                                        padding: '6px 13px', borderRadius: '999px', cursor: 'pointer',
                                        fontSize: '0.77rem', fontWeight: 800,
                                        border: `1.5px solid ${filter === 'seguimiento' ? '#EA580C' : '#FDBA74'}`,
                                        background: filter === 'seguimiento' ? '#EA580C' : '#FFF7ED',
                                        color: filter === 'seguimiento' ? '#FFFFFF' : '#EA580C',
                                        transition: 'all 0.15s',
                                    }}
                                >
                                    <span>🟠 Seguimiento Especial</span>
                                    <span style={{
                                        padding: '1px 7px', borderRadius: '999px', fontSize: '0.7rem',
                                        background: filter === 'seguimiento' ? 'rgba(255,255,255,0.25)' : 'rgba(234,88,12,0.14)',
                                    }}>
                                        {viewStats.seguimiento || 0}
                                    </span>
                                </button>

                                {/* Desplegable compacto de Color Exacto */}
                                <select
                                    value={isExactColor ? filter : ''}
                                    onChange={(e) => setFilter(e.target.value || 'all')}
                                    aria-label="Filtrar por color exacto"
                                    style={{
                                        padding: '6px 12px', borderRadius: '999px', cursor: 'pointer',
                                        fontSize: '0.77rem', fontWeight: 700,
                                        border: `1.5px solid ${isExactColor ? (STATUS_CONFIG[filter]?.color || '#0D3B66') : '#CBD5E1'}`,
                                        background: isExactColor ? (STATUS_CONFIG[filter]?.bg || '#EFF6FF') : '#FFFFFF',
                                        color: isExactColor ? (STATUS_CONFIG[filter]?.color || '#0D3B66') : '#334155',
                                    }}
                                >
                                    <option value="">🎨 Color exacto...</option>
                                    {Object.entries(STATUS_CONFIG).map(([key, cfg]) => (
                                        <option key={key} value={key}>
                                            {cfg.icon} {cfg.label} ({viewStats[key] || 0})
                                        </option>
                                    ))}
                                </select>
                            </div>
                        );
                    })()}
                </div>

                {/* Ilustración Dr. Beto — Control de Cirugías (Sin Fondo) */}
                <div style={{
                    display: 'flex',
                    alignItems: 'flex-end',
                    justifyContent: 'center',
                    marginTop: '-10px',
                    marginRight: '8px',
                    pointerEvents: 'none',
                    userSelect: 'none',
                }}>
                    <img
                        src="/control-cirugias-beto.png"
                        alt="Dr. Beto - Control de Cirugías"
                        style={{
                            height: '132px',
                            width: 'auto',
                            objectFit: 'contain',
                            objectPosition: 'bottom center',
                            display: 'block',
                            filter: 'drop-shadow(0 6px 14px rgba(15, 41, 66, 0.14))',
                        }}
                    />
                </div>
            </div>

            {/* ==================== ACTION BAR ==================== */}
            <div className="patient-header" style={{ padding: 'var(--space-3) var(--space-5)' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
                    {/* Search */}
                    <div className="practice-search__input-wrapper" style={{ flex: 1, minWidth: '180px' }}>
                        <Search size={15} className="practice-search__input-icon" />
                        <input
                            className="practice-search__input"
                            placeholder="Buscar paciente, DNI, médico..."
                            value={searchTerm}
                            onChange={e => setSearchTerm(e.target.value)}
                            style={{ fontSize: '0.82rem', padding: '8px 8px 8px 34px' }}
                        />
                    </div>

                    {/* Buttons */}
                    <button className="btn btn--primary" onClick={() => setShowAddForm(!showAddForm)}
                        style={{ fontSize: '0.78rem', padding: '8px 14px' }}>
                        + Cirugía
                    </button>

                    <button className="btn btn--ghost" onClick={() => setShowExcelZone(!showExcelZone)}
                        style={{ fontSize: '0.78rem', padding: '8px 14px', display: 'flex', alignItems: 'center', gap: '5px' }}
                        title="Subir archivo Excel"
                    >
                        <FileSpreadsheet size={15} />
                        {showExcelZone ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                    </button>

                    <SalusSyncButton
                        module="cirugias"
                        onComplete={loadData}
                        addToast={addToast}
                        currentUser={currentUser}
                        areaCode={areaCode}
                    />

                    <button className="btn btn--ghost" onClick={loadData} title="Refrescar"
                        style={{ padding: '8px', borderRadius: 'var(--radius-md)' }}>
                        <RefreshCw size={15} style={{ transition: 'transform 0.3s' }} />
                    </button>
                </div>

                {/* Collapsible Excel Drop Zone — DUAL: Cirugías + Presupuestos */}
                {showExcelZone && (
                    <div style={{
                        marginTop: 'var(--space-3)',
                        display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--space-3)',
                        animation: 'fadeIn 0.2s ease-out',
                    }}>
                        {/* === 1. Cirugías Excel === */}
                        <div
                            onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
                            onDragLeave={() => setDragOver(false)}
                            onDrop={handleDrop}
                            style={{
                                padding: dragOver ? 'var(--space-5)' : 'var(--space-3)',
                                background: excelPreview
                                    ? 'rgba(34,197,94,0.04)'
                                    : dragOver ? 'rgba(34,197,94,0.06)' : 'var(--neutral-50)',
                                borderRadius: 'var(--radius-md)',
                                border: `2px dashed ${excelPreview ? '#22C55E' : dragOver ? '#22C55E' : 'var(--neutral-300)'}`,
                                textAlign: 'center', transition: 'all 0.2s',
                            }}
                        >
                            {uploading ? (
                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px' }}>
                                    <Loader2 size={16} style={{ animation: 'spin 1s linear infinite', color: 'var(--primary-500)' }} />
                                    <span style={{ fontSize: '0.82rem', color: 'var(--neutral-600)' }}>Procesando...</span>
                                </div>
                            ) : excelPreview ? (
                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                    <CheckCircle2 size={18} style={{ color: '#22C55E' }} />
                                    <div style={{ textAlign: 'left' }}>
                                        <p style={{ fontSize: '0.8rem', color: '#16A34A', fontWeight: 700, margin: 0 }}>
                                            ✅ {excelPreview.fileName}
                                        </p>
                                        <p style={{ fontSize: '0.68rem', color: 'var(--neutral-500)', margin: '2px 0 0' }}>
                                            {excelPreview.totalRows} filas · {excelPreview.validation?.valid?.length || 0} válidos
                                        </p>
                                    </div>
                                </div>
                            ) : (
                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 'var(--space-3)' }}>
                                    <FileSpreadsheet size={22} style={{ color: '#22C55E' }} />
                                    <div style={{ textAlign: 'left' }}>
                                        <p style={{ fontSize: '0.8rem', color: 'var(--neutral-600)', margin: 0, fontWeight: 600 }}>
                                            📋 Cirugías
                                        </p>
                                        <p style={{ fontSize: '0.72rem', color: 'var(--neutral-500)', margin: '2px 0 0' }}>
                                            Arrastrá o{' '}
                                            <label style={{ color: 'var(--primary-500)', cursor: 'pointer', fontWeight: 600, textDecoration: 'underline' }}>
                                                seleccioná
                                                <input type="file" accept=".xlsx,.xls" onChange={handleExcelSelect} style={{ display: 'none' }} />
                                            </label>
                                        </p>
                                    </div>
                                </div>
                            )}
                        </div>

                        {/* === 2. Presupuestos Excel === */}
                        <div
                            onDragOver={(e) => { e.preventDefault(); }}
                            onDrop={(e) => { e.preventDefault(); const file = e.dataTransfer?.files?.[0]; if (file) handleBudgetFile(file); }}
                            style={{
                                padding: 'var(--space-3)',
                                background: budgetPreview
                                    ? 'rgba(99,102,241,0.04)'
                                    : 'var(--neutral-50)',
                                borderRadius: 'var(--radius-md)',
                                border: `2px dashed ${budgetPreview ? '#6366F1' : 'var(--neutral-300)'}`,
                                textAlign: 'center', transition: 'all 0.2s',
                            }}
                        >
                            {budgetUploading ? (
                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px' }}>
                                    <Loader2 size={16} style={{ animation: 'spin 1s linear infinite', color: '#6366F1' }} />
                                    <span style={{ fontSize: '0.82rem', color: 'var(--neutral-600)' }}>Procesando presupuestos...</span>
                                </div>
                            ) : budgetPreview ? (
                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                    <CheckCircle2 size={18} style={{ color: '#6366F1' }} />
                                    <div style={{ textAlign: 'left' }}>
                                        <p style={{ fontSize: '0.8rem', color: '#4338CA', fontWeight: 700, margin: 0 }}>
                                            💰 {budgetPreview.fileName}
                                        </p>
                                        <p style={{ fontSize: '0.68rem', color: 'var(--neutral-500)', margin: '2px 0 0' }}>
                                            {budgetPreview.totalPresupuestos} presupuestos · {budgetPreview.totalItems} ítems
                                            {budgetPreview.skippedNoPatient > 0 && (
                                                <span style={{ color: '#D97706' }}> · {budgetPreview.skippedNoPatient} sin paciente</span>
                                            )}
                                        </p>
                                    </div>
                                    <button
                                        onClick={(e) => { e.stopPropagation(); setBudgetFile(null); setBudgetPreview(null); }}
                                        style={{
                                            marginLeft: 'auto', background: 'none', border: 'none',
                                            cursor: 'pointer', color: 'var(--neutral-400)', padding: '4px',
                                        }}
                                    >
                                        <X size={14} />
                                    </button>
                                </div>
                            ) : (
                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 'var(--space-3)' }}>
                                    <DollarSign size={22} style={{ color: '#6366F1' }} />
                                    <div style={{ textAlign: 'left' }}>
                                        <p style={{ fontSize: '0.8rem', color: 'var(--neutral-600)', margin: 0, fontWeight: 600 }}>
                                            💰 Presupuestos <span style={{ fontSize: '0.65rem', fontWeight: 400, color: 'var(--neutral-400)' }}>(opcional)</span>
                                        </p>
                                        <p style={{ fontSize: '0.72rem', color: 'var(--neutral-500)', margin: '2px 0 0' }}>
                                            Arrastrá o{' '}
                                            <label style={{ color: '#6366F1', cursor: 'pointer', fontWeight: 600, textDecoration: 'underline' }}>
                                                seleccioná
                                                <input type="file" accept=".xlsx,.xls" onChange={handleBudgetSelect} style={{ display: 'none' }} />
                                            </label>
                                        </p>
                                    </div>
                                </div>
                            )}
                        </div>
                    </div>
                )}

                {/* Add Form */}
                {showAddForm && (
                    <div style={{ marginTop: 'var(--space-3)', animation: 'fadeIn 0.2s ease-out' }}>
                        <div className="patient-header__fields">
                            {[
                                { key: 'nombre', label: 'Nombre', icon: User, placeholder: 'PÉREZ JUAN' },
                                { key: 'id_paciente', label: 'ID Paciente', icon: FileText, placeholder: '12345' },
                                { key: 'telefono', label: 'Teléfono', icon: Phone, placeholder: '2645551234' },
                                { key: 'obraSocial', label: 'Obra Social', icon: Building2, placeholder: 'OSDE' },
                                { key: 'fechaCirugia', label: 'Fecha Cirugía', icon: Calendar, type: 'date' },
                                { key: 'medico', label: 'Médico', icon: User, placeholder: 'Dr. González' },
                            ].map(field => (
                                <div key={field.key} className="field-group">
                                    <label className="field-label"><field.icon size={14} />{field.label}</label>
                                    <input
                                        type={field.type || 'text'} className="field-input"
                                        placeholder={field.placeholder || ''}
                                        value={newSurgery[field.key]}
                                        onChange={e => setNewSurgery(prev => ({ ...prev, [field.key]: e.target.value }))}
                                    />
                                </div>
                            ))}
                        </div>
                        <div style={{ display: 'flex', gap: 'var(--space-3)', marginTop: 'var(--space-3)' }}>
                            <button className="btn btn--primary" onClick={handleAddSurgery}>Guardar Cirugía</button>
                            <button className="btn btn--ghost" onClick={() => setShowAddForm(false)}>Cancelar</button>
                        </div>
                    </div>
                )}
            </div>

            {/* ==================== SURGERY TABLE — GROUPED BY DATE ==================== */}
            <div className="cart" style={{ overflow: 'hidden' }}>
                <div className="cart__header" style={{ flexDirection: 'column', gap: 'var(--space-3)' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px', width: '100%' }}>
                        <div className="cart__title-group">
                            <div className="cart__icon-badge"><Calendar size={18} /></div>
                            <h3 className="cart__title">
                                {viewMode === 'upcoming'
                                    ? 'Cirugías Programadas'
                                    : viewMode === 'chats'
                                        ? 'Chats de Control de Cirugías'
                                        : 'Historial de Cirugías'}
                            </h3>
                            {viewMode !== 'chats' && (
                                <span className="cart__badge">{filtered.length} registro{filtered.length !== 1 ? 's' : ''}</span>
                            )}
                        </div>

                        {/* Controls: View Mode Tabs & Agenda Filter */}
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                            {/* View Mode Tabs */}
                            <div style={{ display: 'flex', gap: '2px', background: 'var(--neutral-100)', borderRadius: 'var(--radius-md)', padding: '3px' }}>
                                <button
                                    onClick={() => setViewMode('upcoming')}
                                    style={{
                                        padding: '6px 14px', borderRadius: 'var(--radius-sm)',
                                        fontSize: '0.78rem', fontWeight: 600, border: 'none', cursor: 'pointer',
                                        background: viewMode === 'upcoming' ? '#fff' : 'transparent',
                                        color: viewMode === 'upcoming' ? 'var(--primary-500)' : 'var(--neutral-500)',
                                        boxShadow: viewMode === 'upcoming' ? 'var(--shadow-sm)' : 'none',
                                        transition: 'all 0.2s',
                                        display: 'flex', alignItems: 'center', gap: '5px',
                                    }}
                                >
                                    <Zap size={13} /> Próximas
                                    <span style={{
                                        background: viewMode === 'upcoming' ? 'var(--primary-500)' : 'var(--neutral-300)',
                                        color: '#fff', padding: '1px 7px', borderRadius: '8px', fontSize: '0.7rem',
                                    }}>{viewMode === 'upcoming' ? filtered.length : '⚡'}</span>
                                </button>
                                <button
                                    onClick={() => setViewMode('chats')}
                                    style={{
                                        padding: '6px 14px', borderRadius: 'var(--radius-sm)',
                                        fontSize: '0.78rem', fontWeight: 700, border: 'none', cursor: 'pointer',
                                        background: viewMode === 'chats' ? '#0D3B66' : 'transparent',
                                        color: viewMode === 'chats' ? '#fff' : '#0D3B66',
                                        boxShadow: viewMode === 'chats' ? 'var(--shadow-sm)' : 'none',
                                        transition: 'all 0.2s',
                                        display: 'flex', alignItems: 'center', gap: '5px',
                                    }}
                                >
                                    <MessageSquare size={13} /> Chats
                                    {Object.values(unreadCounts).reduce((a, b) => a + b, 0) > 0 && (
                                        <span style={{
                                            background: viewMode === 'chats' ? '#FFFFFF' : '#DC2626',
                                            color: viewMode === 'chats' ? '#0D3B66' : '#FFFFFF',
                                            padding: '1px 7px', borderRadius: '8px', fontSize: '0.7rem', fontWeight: 800,
                                        }}>
                                            {Object.values(unreadCounts).reduce((a, b) => a + b, 0)}
                                        </span>
                                    )}
                                </button>
                                <button
                                    onClick={() => setViewMode('history')}
                                    style={{
                                        padding: '6px 14px', borderRadius: 'var(--radius-sm)',
                                        fontSize: '0.78rem', fontWeight: 600, border: 'none', cursor: 'pointer',
                                        background: viewMode === 'history' ? '#fff' : 'transparent',
                                        color: viewMode === 'history' ? 'var(--neutral-700)' : 'var(--neutral-500)',
                                        boxShadow: viewMode === 'history' ? 'var(--shadow-sm)' : 'none',
                                        transition: 'all 0.2s',
                                        display: 'flex', alignItems: 'center', gap: '5px',
                                    }}
                                >
                                    <Clock size={13} /> Historial
                                    <span style={{
                                        background: viewMode === 'history' ? 'var(--neutral-600)' : 'var(--neutral-300)',
                                        color: '#fff', padding: '1px 7px', borderRadius: '8px', fontSize: '0.7rem',
                                    }}>{viewMode === 'history' ? filtered.length : '📋'}</span>
                                </button>
                            </div>

                            {/* Agenda Filter (Todas / Quirófanos / Hemodinamia / Repr. Asistida) */}
                            <div style={{ display: 'flex', gap: '2px', background: 'var(--neutral-100)', borderRadius: 'var(--radius-md)', padding: '3px' }}>
                                <button
                                    onClick={() => {
                                        setAgendaFilter('all');
                                    }}
                                    style={{
                                        padding: '6px 12px', borderRadius: 'var(--radius-sm)',
                                        fontSize: '0.76rem', fontWeight: 600, border: 'none', cursor: 'pointer',
                                        background: agendaFilter === 'all' ? '#fff' : 'transparent',
                                        color: agendaFilter === 'all' ? 'var(--neutral-800)' : 'var(--neutral-500)',
                                        boxShadow: agendaFilter === 'all' ? 'var(--shadow-sm)' : 'none',
                                        transition: 'all 0.15s',
                                    }}
                                >
                                    Todas
                                </button>
                                <button
                                    onClick={() => {
                                        setAgendaFilter('quirofano');
                                    }}
                                    style={{
                                        padding: '6px 12px', borderRadius: 'var(--radius-sm)',
                                        fontSize: '0.76rem', fontWeight: 600, border: 'none', cursor: 'pointer',
                                        background: agendaFilter === 'quirofano' ? '#fff' : 'transparent',
                                        color: agendaFilter === 'quirofano' ? 'var(--primary-600)' : 'var(--neutral-500)',
                                        boxShadow: agendaFilter === 'quirofano' ? 'var(--shadow-sm)' : 'none',
                                        transition: 'all 0.15s',
                                    }}
                                >
                                    🏥 Quirófanos
                                </button>
                                <button
                                    onClick={() => {
                                        setAgendaFilter('hemodinamia');
                                    }}
                                    style={{
                                        padding: '6px 12px', borderRadius: 'var(--radius-sm)',
                                        fontSize: '0.76rem', fontWeight: 700, border: 'none', cursor: 'pointer',
                                        background: agendaFilter === 'hemodinamia' ? '#0284C7' : 'transparent',
                                        color: agendaFilter === 'hemodinamia' ? '#fff' : '#0369A1',
                                        boxShadow: agendaFilter === 'hemodinamia' ? 'var(--shadow-sm)' : 'none',
                                        transition: 'all 0.15s',
                                    }}
                                >
                                    🫀 Hemodinamia
                                </button>
                                <button
                                    onClick={() => {
                                        setAgendaFilter('reproduccion');
                                    }}
                                    style={{
                                        padding: '6px 12px', borderRadius: 'var(--radius-sm)',
                                        fontSize: '0.76rem', fontWeight: 700, border: 'none', cursor: 'pointer',
                                        background: agendaFilter === 'reproduccion' ? '#9333EA' : 'transparent',
                                        color: agendaFilter === 'reproduccion' ? '#fff' : '#7E22CE',
                                        boxShadow: agendaFilter === 'reproduccion' ? 'var(--shadow-sm)' : 'none',
                                        transition: 'all 0.15s',
                                    }}
                                >
                                    🧬 Repr. Asistida
                                </button>
                            </div>
                        </div>
                    </div>

                    {/* History Month Filter */}
                    {viewMode === 'history' && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                            <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--neutral-500)' }}>Filtrar mes:</span>
                            <select
                                value={historyMonth}
                                onChange={e => { setHistoryMonth(e.target.value); setShowFarDays(false); }}
                                style={{
                                    padding: '5px 10px', borderRadius: 'var(--radius-sm)',
                                    border: '1px solid var(--neutral-200)', fontSize: '0.78rem',
                                    fontWeight: 600, color: 'var(--neutral-700)',
                                    background: '#fff', cursor: 'pointer',
                                }}
                            >
                                <option value="all">📋 Todos los meses</option>
                                {(() => {
                                    // Generar opciones desde Enero 2025 hasta el mes actual
                                    const opts = [];
                                    const now = new Date();
                                    const endYear = now.getFullYear();
                                    const endMonth = now.getMonth(); // 0-based
                                    for (let y = endYear; y >= 2025; y--) {
                                        const startM = y === endYear ? endMonth : 11;
                                        const endM = 0;
                                        for (let m = startM; m >= endM; m--) {
                                            const val = `${y}-${String(m + 1).padStart(2, '0')}`;
                                            const label = new Date(y, m, 1).toLocaleDateString('es-AR', { month: 'long', year: 'numeric' });
                                            opts.push(<option key={val} value={val}>{label.charAt(0).toUpperCase() + label.slice(1)}</option>);
                                        }
                                    }
                                    return opts;
                                })()}
                            </select>
                            <button
                                type="button"
                                onClick={() => setHistorySortOrder((prev) => prev === 'asc' ? 'desc' : 'asc')}
                                title="Cambiar orden cronológico del historial"
                                style={{
                                    padding: '5px 10px', borderRadius: 'var(--radius-sm)',
                                    border: '1px solid var(--neutral-200)', fontSize: '0.75rem',
                                    fontWeight: 700, color: '#0D3B66', background: '#EFF6FF', cursor: 'pointer',
                                }}
                            >
                                {historySortOrder === 'asc' ? '↑ Orden: Pasado → Hoy' : '↓ Orden: Hoy → Pasado'}
                            </button>
                            <span style={{
                                fontSize: '0.72rem', color: 'var(--neutral-400)', fontWeight: 500,
                            }}>
                                {historyMonth === 'all' ? 'Mostrando historial hasta hoy (sin fechas futuras)' : `${filtered.length} cirugías en el mes`}
                            </span>
                        </div>
                    )}
                </div>

                {viewMode === 'chats' ? (
                    <div style={{ padding: '12px' }}>
                        <CirugiasChatsTab
                            currentUser={currentUser}
                            addToast={addToast}
                            onStatusChanged={(surgeryId, newStatus) => {
                                setSurgeries((prev) => prev.map((s) => s.id === surgeryId ? { ...s, status: newStatus } : s));
                            }}
                            onOpenFullChat={(surgery) => openChat(surgery)}
                        />
                    </div>
                ) : loading && !initialLoadDone ? (
                    <div style={{ padding: '8px' }}>
                        <SkeletonTable rows={8} cols={8} />
                    </div>
                ) : filtered.length === 0 ? (
                    <div className="cart__empty-state">
                        <Calendar size={48} strokeWidth={1.2} />
                        <h3>Sin cirugías</h3>
                        <p>No hay cirugías que coincidan con el filtro actual.</p>
                        {agendaFilter === 'hemodinamia' && viewMode === 'upcoming' && (
                            <button
                                onClick={() => setViewMode('history')}
                                className="btn btn--primary"
                                style={{ marginTop: '12px', fontSize: '0.8rem', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                            >
                                <Clock size={14} /> Ver historial de Hemodinamia ({surgeries.filter(isHemodinamia).length} cirugías)
                            </button>
                        )}
                        {agendaFilter === 'reproduccion' && viewMode === 'upcoming' && (
                            <button
                                onClick={() => setViewMode('history')}
                                className="btn"
                                style={{
                                    marginTop: '12px', fontSize: '0.8rem', display: 'inline-flex',
                                    alignItems: 'center', gap: '6px', background: '#9333EA', color: '#fff', border: 'none'
                                }}
                            >
                                <Clock size={14} /> Ver historial de Repr. Asistida ({surgeries.filter(isReproduccionAsistida).length} cirugías)
                            </button>
                        )}
                    </div>
                ) : (
                    <div className="cart__table-wrapper">
                        <table className="cart__table">
                            <thead>
                                <tr>
                                    <th className="cart__th" style={{ width: '36px', textAlign: 'center', padding: '4px' }}>
                                        <input
                                            type="checkbox"
                                            checked={filtered.filter(s => s.ausente !== '0' && s.ausente !== '1' && !isReproduccionAsistida(s)).length > 0 && selectedSurgeryIds.size > 0 && filtered.filter(s => s.ausente !== '0' && s.ausente !== '1' && !isReproduccionAsistida(s)).every(s => selectedSurgeryIds.has(s.id))}
                                            onChange={(e) => {
                                                e.stopPropagation();
                                                if (e.target.checked) {
                                                    setSelectedSurgeryIds(new Set(filtered.filter(s => s.ausente !== '0' && s.ausente !== '1' && !isReproduccionAsistida(s)).map(s => s.id)));
                                                } else {
                                                    setSelectedSurgeryIds(new Set());
                                                }
                                            }}
                                            title="Seleccionar todo (excluye suspendidas y reproducción asistida)"
                                            style={{ cursor: 'pointer', width: '15px', height: '15px', accentColor: '#3B82F6' }}
                                        />
                                    </th>
                                    <th className="cart__th" style={{ width: '36px' }}></th>
                                    <th className="cart__th" style={{ width: '46px' }}>⏱️</th>
                                    <th className="cart__th">Estado</th>
                                    <th className="cart__th">Paciente</th>
                                    <th className="cart__th">DNI</th>
                                    <th className="cart__th">Obra Social</th>
                                    <th className="cart__th">Fecha Cirugía</th>
                                    <th className="cart__th">Faltan</th>
                                    <th className="cart__th">Médico</th>
                                    <th className="cart__th">Teléfono</th>
                                </tr>
                            </thead>
                            <tbody>
                                {nearGroups.map(renderGroup)}

                                {/* ==================== FAR DAYS COLLAPSIBLE ==================== */}
                                {farGroups.length > 0 && (
                                    <tr key="__far-days-toggle">
                                        <td colSpan={11} style={{
                                            padding: 0, border: 'none', background: 'transparent',
                                        }}>
                                            <button
                                                onClick={() => setShowFarDays(prev => !prev)}
                                                style={{
                                                    width: '100%', padding: '12px 16px',
                                                    background: showFarDays
                                                        ? 'linear-gradient(135deg, #EBF0F6, #E8EDF5)'
                                                        : 'linear-gradient(135deg, #F8FAFC, #F1F5F9)',
                                                    border: 'none', borderTop: '2px dashed #CBD5E1',
                                                    cursor: 'pointer', display: 'flex',
                                                    alignItems: 'center', justifyContent: 'center', gap: '8px',
                                                    fontSize: '0.8rem', fontWeight: 700,
                                                    color: '#475569', transition: 'all 0.2s ease',
                                                }}
                                                onMouseOver={e => e.currentTarget.style.background = 'linear-gradient(135deg, #E2E8F0, #DBEAFE)'}
                                                onMouseOut={e => e.currentTarget.style.background = showFarDays
                                                    ? 'linear-gradient(135deg, #EBF0F6, #E8EDF5)'
                                                    : 'linear-gradient(135deg, #F8FAFC, #F1F5F9)'
                                                }
                                            >
                                                <ChevronRight size={15} style={{
                                                    transition: 'transform 0.2s ease',
                                                    transform: showFarDays ? 'rotate(90deg)' : 'rotate(0deg)',
                                                }} />
                                                <Calendar size={14} />
                                                {showFarDays ? 'Ocultar días restantes' : `Ver más cirugías (+${farGroups.length} días)`}
                                                <span style={{
                                                    padding: '2px 8px', borderRadius: '10px',
                                                    background: '#1E407815', color: '#1E4078',
                                                    fontSize: '0.72rem', fontWeight: 800,
                                                }}>
                                                    {farGroups.reduce((sum, g) => sum + g.items.length, 0)} cx
                                                </span>
                                            </button>
                                        </td>
                                    </tr>
                                )}
                                {showFarDays && farGroups.map(renderGroup)}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>

            {/* ==================== DELETE CONFIRMATION ==================== */}
            {deleteConfirmId && (
                <div style={{
                    position: 'fixed', top: 0, right: 0, bottom: 0, left: 0, zIndex: 10000,
                    background: 'rgba(15,23,42,0.5)', WebkitBackdropFilter: 'blur(4px)', backdropFilter: 'blur(4px)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    padding: 'var(--space-4)', animation: 'fadeIn 0.15s ease-out',
                }} onClick={() => setDeleteConfirmId(null)}>
                    <div onClick={e => e.stopPropagation()} style={{
                        background: '#fff', borderRadius: 'var(--radius-xl)', padding: 'var(--space-6)',
                        maxWidth: '420px', width: '100%', textAlign: 'center',
                        boxShadow: '0 25px 50px -12px rgba(0,0,0,0.3)',
                        animation: 'scaleIn 0.2s ease-out',
                    }}>
                        <div style={{
                            width: '56px', height: '56px', borderRadius: '50%',
                            background: '#FEE2E2', display: 'flex', alignItems: 'center', justifyContent: 'center',
                            margin: '0 auto var(--space-4)',
                        }}>
                            <Trash2 size={24} style={{ color: '#DC2626' }} />
                        </div>
                        <h3 style={{ margin: '0 0 8px', fontSize: '1.05rem', fontWeight: 700 }}>¿Eliminar cirugía?</h3>
                        <p style={{ margin: '0 0 var(--space-5)', fontSize: '0.85rem', color: 'var(--neutral-500)' }}>
                            Esta acción es irreversible. Se eliminarán también todos los eventos asociados.
                        </p>
                        <div style={{ display: 'flex', gap: 'var(--space-3)', justifyContent: 'center' }}>
                            <button className="btn btn--ghost" onClick={() => setDeleteConfirmId(null)}>Cancelar</button>
                            <button
                                className="btn" onClick={() => handleDeleteSurgery(deleteConfirmId)} disabled={processing}
                                style={{
                                    background: '#DC2626', color: '#fff', border: 'none',
                                    display: 'flex', alignItems: 'center', gap: '6px',
                                }}
                            >
                                <Trash2 size={14} /> Eliminar
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* ==================== EDIT SURGERY MODAL ==================== */}
            {editModalOpen && editSurgery && (
                <div style={{
                    position: 'fixed', top: 0, right: 0, bottom: 0, left: 0, zIndex: 10000,
                    background: 'rgba(15,23,42,0.6)', WebkitBackdropFilter: 'blur(6px)', backdropFilter: 'blur(6px)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    padding: 'var(--space-4)', animation: 'fadeIn 0.2s ease-out',
                }} onClick={() => { setEditModalOpen(false); setEditSurgery(null); }}>
                    <div onClick={e => e.stopPropagation()} style={{
                        background: '#fff', borderRadius: 'var(--radius-xl)',
                        width: '100%', maxWidth: '640px', overflow: 'hidden',
                        boxShadow: '0 25px 50px -12px rgba(0,0,0,0.3)',
                        animation: 'scaleIn 0.2s ease-out',
                    }}>
                        {/* Header */}
                        <div style={{
                            padding: 'var(--space-4) var(--space-6)',
                            borderBottom: '1px solid var(--neutral-200)',
                            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                        }}>
                            <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '8px' }}>
                                <Pencil size={18} style={{ color: '#6366F1' }} />
                                Editar Cirugía
                            </h3>
                            <button onClick={() => { setEditModalOpen(false); setEditSurgery(null); }} style={{
                                background: 'var(--neutral-100)', border: 'none', cursor: 'pointer',
                                padding: '8px', borderRadius: 'var(--radius-md)', color: 'var(--neutral-500)',
                            }}>
                                <X size={18} />
                            </button>
                        </div>
                        {/* Fields */}
                        <div style={{ padding: 'var(--space-5) var(--space-6)' }}>
                            <div className="patient-header__fields">
                                {[
                                    { key: 'nombre', label: 'Nombre', icon: User, placeholder: 'PÉREZ JUAN' },
                                    { key: 'id_paciente', label: 'ID Paciente', icon: FileText, placeholder: '12345' },
                                    { key: 'telefono', label: 'Teléfono', icon: Phone, placeholder: '2645551234' },
                                    { key: 'obra_social', label: 'Obra Social', icon: Building2, placeholder: 'OSDE' },
                                    { key: 'fecha_cirugia', label: 'Fecha Cirugía', icon: Calendar, type: 'date' },
                                    { key: 'medico', label: 'Médico', icon: User, placeholder: 'Dr. González' },
                                    { key: 'modulo', label: 'Módulo', icon: FileText, placeholder: 'Cirugía General' },
                                ].map(field => (
                                    <div key={field.key} className="field-group">
                                        <label className="field-label"><field.icon size={14} />{field.label}</label>
                                        <input
                                            type={field.type || 'text'} className="field-input"
                                            placeholder={field.placeholder || ''}
                                            value={editSurgery[field.key]}
                                            onChange={e => setEditSurgery(prev => ({ ...prev, [field.key]: e.target.value }))}
                                        />
                                    </div>
                                ))}
                            </div>
                        </div>
                        {/* Footer */}
                        <div style={{
                            padding: 'var(--space-3) var(--space-6)',
                            borderTop: '1px solid var(--neutral-200)',
                            display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-3)',
                            background: 'var(--neutral-50)',
                        }}>
                            <button className="btn btn--ghost" onClick={() => { setEditModalOpen(false); setEditSurgery(null); }}>Cancelar</button>
                            <button className="btn btn--primary" onClick={handleSaveEdit} disabled={processing}
                                style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
                            >
                                {processing ? <Loader2 size={15} style={{ animation: 'spin 1s linear infinite' }} /> : <CheckCircle size={15} />}
                                Guardar Cambios
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* ==================== EXCEL PREVIEW MODAL ==================== */}
            {showUpload && excelPreview && (
                <div style={{
                    position: 'fixed', top: 0, right: 0, bottom: 0, left: 0, zIndex: 9999,
                    background: 'rgba(15,23,42,0.6)', WebkitBackdropFilter: 'blur(6px)', backdropFilter: 'blur(6px)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    padding: 'var(--space-4)', animation: 'fadeIn 0.2s ease-out',
                }} onClick={handleCloseUpload}>
                    <div onClick={e => e.stopPropagation()} style={{
                        background: '#fff', borderRadius: 'var(--radius-xl)',
                        width: '100%', maxWidth: '960px', maxHeight: '88vh',
                        display: 'flex', flexDirection: 'column', overflow: 'hidden',
                        boxShadow: '0 25px 50px -12px rgba(0,0,0,0.3)',
                        animation: 'scaleIn 0.2s ease-out',
                    }}>
                        {/* Modal Header */}
                        <div style={{
                            padding: 'var(--space-4) var(--space-6)',
                            borderBottom: '1px solid var(--neutral-200)',
                            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                        }}>
                            <div>
                                <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '8px' }}>
                                    <FileSpreadsheet size={20} style={{ color: '#22C55E' }} />
                                    Preview de Carga Excel
                                </h3>
                                <p style={{ margin: '3px 0 0', fontSize: '0.78rem', color: 'var(--neutral-500)' }}>
                                    {excelPreview.fileName} — {excelPreview.totalRows} filas leídas
                                </p>
                            </div>
                            <button onClick={handleCloseUpload} style={{
                                background: 'var(--neutral-100)', border: 'none', cursor: 'pointer',
                                padding: '8px', borderRadius: 'var(--radius-md)', color: 'var(--neutral-500)',
                                transition: 'all 0.15s',
                            }} onMouseOver={e => e.currentTarget.style.background = 'var(--neutral-200)'}
                                onMouseOut={e => e.currentTarget.style.background = 'var(--neutral-100)'}>
                                <X size={18} />
                            </button>
                        </div>

                        {/* Column Mapping */}
                        {excelPreview.columnMapping && (
                            <div style={{
                                padding: 'var(--space-2) var(--space-6)',
                                borderBottom: '1px solid var(--neutral-100)',
                                background: 'var(--neutral-50)',
                                display: 'flex', flexWrap: 'wrap', gap: '5px', alignItems: 'center',
                            }}>
                                <span style={{ fontSize: '0.7rem', fontWeight: 600, color: 'var(--neutral-400)', marginRight: '4px' }}>
                                    🔗 Mapeo:
                                </span>
                                {Object.entries(excelPreview.columnMapping).map(([field, col]) => (
                                    <span key={field} style={{
                                        fontSize: '0.67rem', padding: '2px 7px', borderRadius: '8px',
                                        background: '#DBEAFE', color: '#1E40AF', fontWeight: 500,
                                    }}>
                                        {field}→<strong>{col}</strong>
                                    </span>
                                ))}
                                {excelPreview.unmappedColumns?.length > 0 && (
                                    <span style={{
                                        fontSize: '0.67rem', padding: '2px 7px', borderRadius: '8px',
                                        background: '#FEF3C7', color: '#92400E',
                                    }}>
                                        ⚠ Sin mapear: {excelPreview.unmappedColumns.join(', ')}
                                    </span>
                                )}
                            </div>
                        )}

                        {/* Stats Summary */}
                        <div style={{
                            padding: 'var(--space-3) var(--space-6)',
                            display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap',
                            borderBottom: '1px solid var(--neutral-100)',
                        }}>
                            {[
                                { label: 'VÁLIDOS', value: excelPreview.validation.valid.length, bg: '#F0FDF4', border: '#BBF7D0', color: '#166534' },
                                { label: 'CON ERRORES', value: excelPreview.validation.invalid.length, bg: '#FEF2F2', border: '#FECACA', color: '#991B1B' },
                                { label: 'TEL ✓', value: excelPreview.phoneSummary?.valid || 0, bg: '#EFF6FF', border: '#BFDBFE', color: '#1E40AF' },
                                { label: 'TEL ✗', value: excelPreview.phoneSummary?.invalid || 0, bg: '#FFFBEB', border: '#FDE68A', color: '#92400E' },
                            ].map(stat => (
                                <div key={stat.label} style={{
                                    flex: 1, minWidth: '100px', padding: 'var(--space-2) var(--space-3)',
                                    background: stat.bg, borderRadius: 'var(--radius-md)',
                                    border: `1px solid ${stat.border}`, textAlign: 'center',
                                }}>
                                    <div style={{ fontSize: '0.65rem', fontWeight: 700, textTransform: 'uppercase', color: stat.color, letterSpacing: '0.5px' }}>
                                        {stat.label}
                                    </div>
                                    <div style={{ fontSize: '1.3rem', fontWeight: 800, color: stat.color }}>
                                        {stat.value}
                                    </div>
                                </div>
                            ))}
                        </div>

                        {/* Area Code */}
                        <div style={{
                            padding: 'var(--space-2) var(--space-6)',
                            display: 'flex', alignItems: 'center', gap: 'var(--space-3)',
                            borderBottom: '1px solid var(--neutral-100)',
                            background: '#FAFBFF',
                        }}>
                            <Phone size={14} style={{ color: 'var(--primary-500)' }} />
                            <span style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--neutral-600)' }}>
                                Código de área:
                            </span>
                            <input
                                type="text" value={areaCode}
                                onChange={e => handleAreaCodeChange(e.target.value.replace(/\D/g, ''))}
                                style={{
                                    width: '70px', padding: '4px 10px', borderRadius: 'var(--radius-md)',
                                    border: '1.5px solid var(--neutral-300)', fontSize: '0.85rem',
                                    fontWeight: 700, fontFamily: 'monospace', textAlign: 'center',
                                }}
                                maxLength={4} placeholder="264"
                            />
                            <span style={{ fontSize: '0.72rem', color: 'var(--neutral-400)' }}>
                                Para números con 15 sin código
                            </span>
                        </div>

                        {/* Preview Table */}
                        <div style={{ flex: 1, overflow: 'auto', padding: '0 var(--space-6)' }}>
                            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.76rem' }}>
                                <thead>
                                    <tr style={{ background: 'var(--neutral-50)', position: 'sticky', top: 0, zIndex: 1 }}>
                                        {['#', 'Paciente', 'Fecha Cx', 'OS', 'Tel. Original', 'Tel. Normalizado', 'Estado'].map(h => (
                                            <th key={h} style={{
                                                padding: '8px 10px', textAlign: 'left', fontWeight: 700,
                                                color: 'var(--neutral-500)', borderBottom: '2px solid var(--neutral-200)',
                                                fontSize: '0.7rem', textTransform: 'uppercase', letterSpacing: '0.3px',
                                            }}>{h}</th>
                                        ))}
                                    </tr>
                                </thead>
                                <tbody>
                                    {excelPreview.records.map((rec, idx) => (
                                        <tr key={idx} style={{
                                            borderBottom: '1px solid var(--neutral-100)',
                                            background: !rec._telefono_valido ? '#FEF2F2' : idx % 2 ? 'var(--neutral-50)' : '#fff',
                                        }}>
                                            <td style={{ padding: '6px 10px', color: 'var(--neutral-400)', fontFamily: 'monospace', fontSize: '0.72rem' }}>{rec._rowIndex}</td>
                                            <td style={{ padding: '6px 10px', fontWeight: 600 }}>{rec.nombre}</td>
                                            <td style={{ padding: '6px 10px', fontFamily: 'monospace', fontSize: '0.74rem' }}>{rec.fecha_cirugia}</td>
                                            <td style={{ padding: '6px 10px', fontSize: '0.74rem', color: 'var(--neutral-500)' }}>{rec.obra_social || '—'}</td>
                                            <td style={{ padding: '6px 10px', fontFamily: 'monospace', color: 'var(--neutral-500)', fontSize: '0.74rem' }}>{rec._telefono_original}</td>
                                            <td style={{ padding: '6px 10px', fontFamily: 'monospace', fontWeight: 600, fontSize: '0.74rem' }}>
                                                {rec._telefono_valido ? (
                                                    <span style={{ color: '#15803D' }}>{rec._telefono_normalizado}</span>
                                                ) : (
                                                    <span style={{ color: '#DC2626' }}>—</span>
                                                )}
                                            </td>
                                            <td style={{ padding: '6px 10px' }}>
                                                {rec._telefono_valido ? (
                                                    <span style={{
                                                        display: 'inline-flex', alignItems: 'center', gap: '3px',
                                                        padding: '2px 7px', borderRadius: '10px', fontSize: '0.65rem',
                                                        background: '#DCFCE7', color: '#166534', fontWeight: 600,
                                                    }}>
                                                        <CheckCircle2 size={10} /> OK
                                                    </span>
                                                ) : (
                                                    <span style={{
                                                        display: 'inline-flex', alignItems: 'center', gap: '3px',
                                                        padding: '2px 7px', borderRadius: '10px', fontSize: '0.65rem',
                                                        background: '#FEE2E2', color: '#991B1B', fontWeight: 600,
                                                    }}>
                                                        <AlertCircle size={10} /> {rec._telefono_nota}
                                                    </span>
                                                )}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>

                            {/* Validation Errors */}
                            {excelPreview.validation.invalid.length > 0 && (
                                <div style={{
                                    margin: 'var(--space-3) 0', padding: 'var(--space-3)',
                                    background: '#FEF2F2', borderRadius: 'var(--radius-md)',
                                    border: '1px solid #FECACA',
                                }}>
                                    <h4 style={{ margin: '0 0 6px', fontSize: '0.82rem', color: '#991B1B', display: 'flex', alignItems: 'center', gap: '6px' }}>
                                        <AlertCircle size={14} /> Filas con errores (no se cargarán):
                                    </h4>
                                    <div style={{ maxHeight: '120px', overflow: 'auto' }}>
                                        <ul style={{ margin: 0, paddingLeft: '18px', fontSize: '0.74rem', color: '#B91C1C' }}>
                                            {excelPreview.validation.errors.slice(0, 20).map((err, i) => (
                                                <li key={i}>{err}</li>
                                            ))}
                                            {excelPreview.validation.errors.length > 20 && (
                                                <li style={{ fontStyle: 'italic' }}>...y {excelPreview.validation.errors.length - 20} más</li>
                                            )}
                                        </ul>
                                    </div>
                                </div>
                            )}
                        </div>

                        {/* Upload Result */}
                        {uploadResult && (
                            <div style={{
                                padding: 'var(--space-3) var(--space-6)',
                                borderTop: '1px solid var(--neutral-200)',
                                background: '#F0FDF4',
                            }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.82rem', fontWeight: 600, color: '#166534' }}>
                                    <CheckCircle2 size={16} />
                                    Carga completada:
                                    <span style={{ background: '#DCFCE7', padding: '2px 10px', borderRadius: '10px' }}>
                                        {uploadResult.inserted} nuevos
                                    </span>
                                    <span style={{ background: '#DBEAFE', padding: '2px 10px', borderRadius: '10px', color: '#1D4ED8' }}>
                                        {uploadResult.updated} actualizados
                                    </span>
                                    {uploadResult.skipped > 0 && (
                                        <span style={{ background: '#FEE2E2', padding: '2px 10px', borderRadius: '10px', color: '#991B1B' }}>
                                            {uploadResult.skipped} omitidos
                                        </span>
                                    )}
                                </div>
                            </div>
                        )}

                        {/* Modal Footer */}
                        <div style={{
                            padding: 'var(--space-3) var(--space-6)',
                            borderTop: '1px solid var(--neutral-200)',
                            display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-3)',
                            background: 'var(--neutral-50)',
                        }}>
                            <button className="btn btn--ghost" onClick={handleCloseUpload}>
                                {uploadResult ? 'Cerrar' : 'Cancelar'}
                            </button>
                            {!uploadResult && (
                                <>
                                    {/* Progress bar during upload */}
                                    {uploadProgress && (
                                        <div style={{ flex: 1, minWidth: '200px' }}>
                                            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
                                                <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--neutral-700)' }}>
                                                    {uploadProgress.current} / {uploadProgress.total} registros
                                                </span>
                                                <span style={{ fontSize: '0.7rem', color: 'var(--neutral-500)' }}>
                                                    {Math.round((uploadProgress.current / uploadProgress.total) * 100)}%
                                                </span>
                                            </div>
                                            <div style={{ width: '100%', height: '8px', background: 'var(--neutral-200)', borderRadius: '4px', overflow: 'hidden' }}>
                                                <div style={{
                                                    width: `${(uploadProgress.current / uploadProgress.total) * 100}%`,
                                                    height: '100%', borderRadius: '4px',
                                                    background: 'linear-gradient(90deg, #3B82F6, #22C55E)',
                                                    transition: 'width 0.15s ease',
                                                }} />
                                            </div>
                                            {uploadProgress.results && (
                                                <div style={{ fontSize: '0.7rem', color: 'var(--neutral-500)', marginTop: '3px', display: 'flex', gap: '10px' }}>
                                                    <span>✅ {uploadProgress.results.inserted} nuevos</span>
                                                    <span>🔄 {uploadProgress.results.updated} actualizados</span>
                                                    {uploadProgress.results.skipped > 0 && <span>⚠️ {uploadProgress.results.skipped} omitidos</span>}
                                                </div>
                                            )}
                                        </div>
                                    )}
                                    <button
                                        className="btn btn--primary"
                                        onClick={handleConfirmUpload}
                                        disabled={uploading || excelPreview.validation.valid.length === 0}
                                        style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
                                    >
                                        {uploading ? (
                                            <><Loader2 size={15} style={{ animation: 'spin 1s linear infinite' }} /> Cargando...</>
                                        ) : (
                                            <><Upload size={15} /> Cargar {excelPreview.validation.valid.length} registros</>
                                        )}
                                    </button>
                                </>
                            )}
                        </div>
                    </div>
                </div>
            )}
            {/* ==================== PURGE CONFIRMATION MODAL ==================== */}
            {showPurgeModal && (
                <div
                    style={{
                        position: 'fixed', top: 0, right: 0, bottom: 0, left: 0, zIndex: 100000,
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                        background: 'rgba(0,0,0,0.5)',
                        WebkitBackdropFilter: 'blur(4px)', backdropFilter: 'blur(4px)',
                    }}
                    onClick={(e) => { if (e.target === e.currentTarget) { setShowPurgeModal(false); setPurgeConfirmText(''); } }}
                >
                    <div style={{
                        width: '100%', maxWidth: '480px', margin: '0 16px',
                        background: '#fff', borderRadius: '16px',
                        boxShadow: '0 25px 60px rgba(0,0,0,0.3)',
                        overflow: 'hidden',
                    }}>
                        {/* Header */}
                        <div style={{
                            padding: '20px 24px',
                            background: 'linear-gradient(135deg, #FEF2F2, #FEE2E2)',
                            borderBottom: '2px solid #FECACA',
                            display: 'flex', alignItems: 'center', gap: '12px',
                        }}>
                            <div style={{
                                width: '40px', height: '40px', borderRadius: '10px',
                                background: '#DC2626', display: 'flex', alignItems: 'center', justifyContent: 'center',
                            }}>
                                <Trash2 size={20} style={{ color: '#fff' }} />
                            </div>
                            <div>
                                <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 800, color: '#991B1B' }}>
                                    ⚠️ Eliminar TODOS los Datos
                                </h3>
                                <p style={{ margin: 0, fontSize: '0.75rem', color: '#B91C1C' }}>
                                    Esta acción es irreversible
                                </p>
                            </div>
                        </div>

                        {/* Body */}
                        <div style={{ padding: '24px' }}>
                            <div style={{
                                padding: '14px', borderRadius: '10px',
                                background: '#FEF2F2', border: '1px solid #FECACA',
                                marginBottom: '16px',
                            }}>
                                <p style={{ margin: '0 0 8px', fontSize: '0.82rem', color: '#991B1B', fontWeight: 600 }}>
                                    Se eliminarán permanentemente:
                                </p>
                                <ul style={{ margin: 0, paddingLeft: '18px', fontSize: '0.78rem', color: '#B91C1C', lineHeight: 1.8 }}>
                                    <li>Todas las <strong>cirugías</strong> y sus eventos</li>
                                    <li>Todos los <strong>presupuestos</strong> y sus ítems</li>
                                </ul>
                                <p style={{ margin: '10px 0 0', fontSize: '0.75rem', color: '#6B7280' }}>
                                    ℹ️ Los chats de WhatsApp NO se borran (permanecen asociados al paciente).
                                </p>
                            </div>

                            <label style={{
                                display: 'block', fontSize: '0.75rem', fontWeight: 600,
                                color: '#374151', marginBottom: '6px',
                            }}>
                                Escribí <span style={{ color: '#DC2626', fontWeight: 800, letterSpacing: '1px' }}>BORRAR</span> para confirmar:
                            </label>
                            <input
                                type="text"
                                value={purgeConfirmText}
                                onChange={e => setPurgeConfirmText(e.target.value)}
                                placeholder="BORRAR"
                                style={{
                                    width: '100%', padding: '10px 14px',
                                    borderRadius: '8px',
                                    border: purgeConfirmText === 'BORRAR' ? '2px solid #DC2626' : '1.5px solid #D1D5DB',
                                    fontSize: '0.9rem', fontWeight: 700, textAlign: 'center',
                                    letterSpacing: '2px', outline: 'none',
                                    transition: 'all 0.2s',
                                    color: purgeConfirmText === 'BORRAR' ? '#DC2626' : '#374151',
                                }}
                                autoFocus
                            />

                            <div style={{ display: 'flex', gap: '10px', marginTop: '20px' }}>
                                <button
                                    onClick={() => { setShowPurgeModal(false); setPurgeConfirmText(''); }}
                                    style={{
                                        flex: 1, padding: '11px',
                                        borderRadius: '8px', border: '1px solid #D1D5DB',
                                        background: '#fff', color: '#374151',
                                        fontSize: '0.85rem', fontWeight: 600, cursor: 'pointer',
                                    }}
                                >
                                    Cancelar
                                </button>
                                <button
                                    onClick={async () => {
                                        if (purgeConfirmText !== 'BORRAR') return;
                                        setPurging(true);
                                        try {
                                            const counts = await purgeAllData();
                                            await logAction('purge_all_data', {
                                                usuario: currentUser?.usuario,
                                                nombre: currentUser?.nombre,
                                                deleted: counts,
                                            });
                                            addToast(`Datos eliminados: ${counts.surgeries} cirugías, ${counts.presupuestos} presupuestos`, 'success');
                                            setShowPurgeModal(false);
                                            setPurgeConfirmText('');
                                            loadData();
                                        } catch (err) {
                                            addToast('Error al eliminar: ' + err.message, 'error');
                                        } finally {
                                            setPurging(false);
                                        }
                                    }}
                                    disabled={purgeConfirmText !== 'BORRAR' || purging}
                                    style={{
                                        flex: 1, padding: '11px',
                                        borderRadius: '8px', border: 'none',
                                        background: purgeConfirmText === 'BORRAR' ? '#DC2626' : '#F3F4F6',
                                        color: purgeConfirmText === 'BORRAR' ? '#fff' : '#9CA3AF',
                                        fontSize: '0.85rem', fontWeight: 700,
                                        cursor: purgeConfirmText === 'BORRAR' && !purging ? 'pointer' : 'not-allowed',
                                        display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px',
                                        transition: 'all 0.2s',
                                    }}
                                >
                                    {purging ? (
                                        <><Loader2 size={15} style={{ animation: 'spin 1s linear infinite' }} /> Eliminando...</>
                                    ) : (
                                        <><Trash2 size={15} /> Eliminar Todo</>
                                    )}
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* ==================== DANGER ZONE ==================== */}
            {showExcelZone && (
                <div style={{
                    margin: '24px', padding: '20px',
                    borderRadius: '12px',
                    border: '2px dashed #FECACA',
                    background: 'linear-gradient(135deg, #FEF2F2, #FFF1F2)',
                }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                        <div>
                            <h4 style={{ margin: '0 0 4px', fontSize: '0.85rem', fontWeight: 700, color: '#991B1B' }}>
                                ⚠️ Zona de Peligro
                            </h4>
                            <p style={{ margin: 0, fontSize: '0.72rem', color: '#B91C1C' }}>
                                Elimina todas las cirugías y presupuestos. Los chats de pacientes se conservan.
                            </p>
                        </div>
                        <button
                            onClick={() => setShowPurgeModal(true)}
                            style={{
                                padding: '8px 16px', borderRadius: '8px',
                                border: '1.5px solid #DC2626',
                                background: '#fff', color: '#DC2626',
                                fontSize: '0.78rem', fontWeight: 700,
                                cursor: 'pointer', transition: 'all 0.2s',
                                display: 'flex', alignItems: 'center', gap: '6px',
                            }}
                            onMouseOver={e => { e.currentTarget.style.background = '#DC2626'; e.currentTarget.style.color = '#fff'; }}
                            onMouseOut={e => { e.currentTarget.style.background = '#fff'; e.currentTarget.style.color = '#DC2626'; }}
                        >
                            <Trash2 size={14} /> Borrar Todo
                        </button>
                    </div>
                </div>
            )}

            {/* ==================== QUICK EDIT PHONE MODAL ==================== */}
            {quickEditPhoneOpen && quickEditPhoneSurgery && (
                <div style={{
                    position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
                    backgroundColor: 'rgba(0,0,0,0.5)', zIndex: 999999,
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    animation: 'fadeIn 0.2s',
                }}>
                    <div style={{
                        background: '#fff', padding: 'var(--space-6)',
                        borderRadius: 'var(--radius-lg)', width: '90%', maxWidth: '400px',
                        boxShadow: '0 20px 40px rgba(0,0,0,0.2)',
                        animation: 'slideUp 0.3s',
                    }}>
                        <h3 style={{ margin: '0 0 var(--space-4)', fontSize: '1.2rem', color: 'var(--neutral-800)' }}>
                            📱 Corregir teléfono
                        </h3>
                        <p style={{ margin: '0 0 var(--space-4)', fontSize: '0.85rem', color: 'var(--neutral-600)' }}>
                            Actualizá el número para <strong>{quickEditPhoneSurgery.nombre}</strong>.
                        </p>

                        <div style={{ marginBottom: 'var(--space-6)' }}>
                            <input
                                autoFocus
                                type="text"
                                value={quickEditPhoneValue}
                                onChange={(e) => setQuickEditPhoneValue(e.target.value)}
                                onKeyDown={(e) => {
                                    if (e.key === 'Enter' && !processing) handleSaveQuickEditPhone();
                                    if (e.key === 'Escape') setQuickEditPhoneOpen(false);
                                }}
                                className="form-input"
                                placeholder="Ej: 549264..."
                                style={{ width: '100%', fontSize: '1.1rem', padding: '12px', letterSpacing: '1px', textAlign: 'center' }}
                            />
                        </div>

                        <div style={{ display: 'flex', gap: 'var(--space-3)', justifyContent: 'flex-end' }}>
                            <button
                                onClick={() => setQuickEditPhoneOpen(false)}
                                disabled={processing}
                                style={{
                                    padding: '8px 16px', borderRadius: 'var(--radius-md)',
                                    background: 'var(--neutral-100)', color: 'var(--neutral-700)',
                                    border: 'none', fontWeight: 600, cursor: 'pointer',
                                }}
                            >
                                Cancelar
                            </button>
                            <button
                                onClick={handleSaveQuickEditPhone}
                                disabled={processing}
                                className="btn btn--primary"
                                style={{ minWidth: '100px', display: 'flex', justifyContent: 'center' }}
                            >
                                {processing ? <Loader2 size={16} style={{ animation: 'spin 1s linear infinite' }} /> : 'Aceptar'}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* ==================== DRAWER 360° ANIMADO ==================== */}
            <SurgeryDrawer360
                open={Boolean(activeDrawerSurgery)}
                surgery={activeDrawerSurgery}
                patientData={activeDrawerSurgery ? patientDataMap[activeDrawerSurgery.id_paciente] : null}
                initialTab={drawerInitialTab}
                matchedOsRules={activeDrawerSurgery ? getMatchingParticularidades(osParticularidades, activeDrawerSurgery) : []}
                unreadCount={(() => {
                    if (!activeDrawerSurgery?.telefono) return 0;
                    const norm = normalizeArgentinePhone(activeDrawerSurgery.telefono);
                    return norm ? (unreadCounts[norm] || 0) : 0;
                })()}
                comments={comments}
                loadingComments={loadingComments}
                onAddComment={async (texto) => {
                    if (!activeDrawerSurgery) return;
                    await addComment(
                        activeDrawerSurgery.id,
                        activeDrawerSurgery.id_paciente,
                        currentUser?.nombre || currentUser?.full_name || 'Administración',
                        texto
                    );
                    await loadComments(activeDrawerSurgery.id_paciente, activeDrawerSurgery.id);
                }}
                onDeleteComment={async (commentId) => {
                    if (!activeDrawerSurgery) return;
                    await handleDeleteComment(commentId, activeDrawerSurgery.id_paciente, activeDrawerSurgery.id);
                }}
                currentUser={currentUser}
                processing={processing}
                onClose={() => setDrawerSurgeryId(null)}
                onStatusChange={(id, nextStatus) => handleManualChange(id, nextStatus)}
                onAusenteChange={(id, val) => handleAusenteChange(id, val)}
                onSurgeryUpdated={(id, patch) => {
                    setSurgeries(prev => prev.map(s => s.id === id ? { ...s, ...patch } : s));
                }}
                onOpenFullChat={(s) => openChat(s)}
                onOpenEditModal={(s) => {
                    setDrawerSurgeryId(null);
                    handleOpenEdit(s);
                }}
                onDeleteSurgery={(s) => {
                    setDrawerSurgeryId(null);
                    handleDeleteSurgery(s.id);
                }}
                onOpenPhoneModal={(e, s) => handleQuickEditPhone(e, s)}
                addToast={addToast}
            />

            {/* ==================== CHAT WINDOW ==================== */}
            <ChatWindow
                open={chatOpen}
                onClose={() => setChatOpen(false)}
                patientName={chatPatient.name}
                patientPhone={chatPatient.phone}
                defaultLineId="line_b"
                lockLineId="line_b"
                patientContext={{
                    surgeryId: chatPatient.surgeryId,
                    surgery: chatPatient.surgery,
                    obraSocial: chatPatient.obraSocial,
                    fechaCirugia: chatPatient.fechaCirugia,
                    medico: chatPatient.medico,
                    idPaciente: chatPatient.idPaciente,
                    dni: chatPatient.dni,
                }}
                onSurgeryStatusChanged={(surgeryId, newStatus) => {
                    setSurgeries((prev) => prev.map((s) => s.id === surgeryId ? { ...s, status: newStatus } : s));
                }}
                addToast={addToast}
            />

            {/* ── Dropdown Portals ── */}
            {dropdownAnchor && (
                createPortal(
                    <>
                        <div
                            onClick={(e) => { e.stopPropagation(); setStatusDropdownId(null); setDropdownAnchor(null); }}
                            style={{ position: 'fixed', top: 0, right: 0, bottom: 0, left: 0, zIndex: 9998 }}
                        />
                        <div style={{
                            position: 'fixed',
                            [dropdownDir === 'up' ? 'bottom' : 'top']: dropdownDir === 'up' ? (window.innerHeight - dropdownAnchor.rect.top + 4) : (dropdownAnchor.rect.bottom + 4),
                            left: dropdownAnchor.rect.left,
                            zIndex: 9999,
                            background: '#fff',
                            borderRadius: '10px',
                            boxShadow: '0 8px 24px rgba(0,0,0,0.15), 0 0 0 1px rgba(0,0,0,0.05)',
                            padding: '4px',
                            minWidth: '160px',
                            animation: dropdownDir === 'up' ? 'fadeInUp 0.15s ease-out' : 'fadeIn 0.15s ease-out',
                        }}>
                            {(() => {
                                const surgery = surgeries.find(s => s.id === dropdownAnchor.id);
                                if (!surgery) return null;
                                return Object.entries(STATUS_CONFIG)
                                    .filter(([key]) => !['realizada', 'suspendida'].includes(key))
                                    .map(([key, scfg]) => (
                                        <button
                                            key={key}
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                handleManualChange(surgery.id, key);
                                                setStatusDropdownId(null);
                                                setDropdownAnchor(null);
                                            }}
                                            style={{
                                                display: 'flex', alignItems: 'center', gap: '8px',
                                                width: '100%', padding: '7px 12px',
                                                border: 'none', borderRadius: '6px',
                                                background: surgery.status === key ? scfg.bg : 'transparent',
                                                color: scfg.color, cursor: 'pointer',
                                                fontSize: '0.76rem', fontWeight: 600,
                                                transition: 'background 0.1s', textAlign: 'left',
                                            }}
                                            onMouseOver={e => e.currentTarget.style.background = scfg.bg}
                                            onMouseOut={e => e.currentTarget.style.background = surgery.status === key ? scfg.bg : 'transparent'}
                                        >
                                            <span>{scfg.icon}</span>
                                            <span>{scfg.label}</span>
                                            {surgery.status === key && <span style={{ marginLeft: 'auto', fontSize: '0.7rem' }}>✓</span>}
                                        </button>
                                    ));
                            })()}
                        </div>
                    </>,
                    document.body
                )
            )}

            {/* ==================== BULK SELECTION FLOATING BAR ==================== */}
            {selectedSurgeryIds.size > 0 && (
                <div style={{
                    position: 'fixed', bottom: '24px', left: '50%', transform: 'translateX(-50%)',
                    zIndex: 1000, display: 'flex', alignItems: 'center', gap: '16px',
                    padding: '12px 24px', borderRadius: '14px',
                    background: 'linear-gradient(135deg, #1E293B, #334155)',
                    boxShadow: '0 8px 32px rgba(0,0,0,0.25), 0 0 0 1px rgba(255,255,255,0.1) inset',
                    animation: 'slideUp 0.3s ease-out',
                    backdropFilter: 'blur(12px)',
                }}>
                    <span style={{
                        display: 'flex', alignItems: 'center', gap: '6px',
                        color: '#E2E8F0', fontSize: '0.82rem', fontWeight: 600,
                    }}>
                        <span style={{
                            display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                            width: '24px', height: '24px', borderRadius: '8px',
                            background: '#3B82F6', color: '#fff',
                            fontSize: '0.75rem', fontWeight: 800,
                        }}>
                            {selectedSurgeryIds.size}
                        </span>
                        cirugía{selectedSurgeryIds.size !== 1 ? 's' : ''} seleccionada{selectedSurgeryIds.size !== 1 ? 's' : ''}
                    </span>

                    <div style={{ width: '1px', height: '24px', background: '#475569' }} />

                    <button
                        onClick={() => setShowBulkSender(true)}
                        style={{
                            display: 'flex', alignItems: 'center', gap: '6px',
                            padding: '8px 18px', borderRadius: '8px', border: 'none',
                            background: 'linear-gradient(135deg, #059669, #10B981)',
                            color: '#fff', fontSize: '0.82rem', fontWeight: 700,
                            cursor: 'pointer', transition: 'all 0.15s',
                            boxShadow: '0 2px 8px rgba(16,185,129,0.3)',
                        }}
                        onMouseOver={e => { e.currentTarget.style.transform = 'scale(1.03)'; }}
                        onMouseOut={e => { e.currentTarget.style.transform = 'scale(1)'; }}
                    >
                        <Send size={15} /> Enviar Plantilla
                    </button>

                    <button
                        onClick={() => setSelectedSurgeryIds(new Set())}
                        style={{
                            display: 'flex', alignItems: 'center', justifyContent: 'center',
                            width: '32px', height: '32px', borderRadius: '8px',
                            border: '1px solid #475569', background: 'transparent',
                            color: '#94A3B8', cursor: 'pointer', transition: 'all 0.15s',
                        }}
                        onMouseOver={e => { e.currentTarget.style.background = '#374151'; e.currentTarget.style.color = '#fff'; }}
                        onMouseOut={e => { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.color = '#94A3B8'; }}
                        title="Deseleccionar todo"
                    >
                        <X size={16} />
                    </button>
                </div>
            )}

            {/* ==================== BULK TEMPLATE SENDER MODAL ==================== */}
            <BulkTemplateSender
                isOpen={showBulkSender}
                onClose={() => { setShowBulkSender(false); setSelectedSurgeryIds(new Set()); }}
                selectedSurgeries={surgeries.filter(s => selectedSurgeryIds.has(s.id))}
                addToast={addToast}
                currentUser={currentUser}
            />

            {/* ==================== MODAL CENTRADO: PARTICULARIDADES DE OBRA SOCIAL ==================== */}
            {osAlertModal && createPortal(
                (() => {
                    const topSev = osAlertModal.rules[0]?.severidad || 'alta';
                    const topAccent = topSev === 'alta' ? '#DC2626' : topSev === 'media' ? '#D97706' : '#2563EB';
                    const topIconBg = topSev === 'alta' ? '#FEF2F2' : topSev === 'media' ? '#FFFBEB' : '#EFF6FF';
                    return (
                        <div
                            onClick={() => setOsAlertModal(null)}
                            style={{
                                position: 'fixed',
                                inset: 0,
                                zIndex: 10090,
                                background: 'rgba(15, 23, 42, 0.48)',
                                backdropFilter: 'blur(6px)',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                padding: '20px',
                            }}
                        >
                            <div
                                onClick={(e) => e.stopPropagation()}
                                style={{
                                    width: '100%',
                                    maxWidth: '540px',
                                    maxHeight: '86vh',
                                    background: '#FFFFFF',
                                    borderRadius: '20px',
                                    boxShadow: '0 25px 70px -12px rgba(15, 23, 42, 0.28), 0 0 0 1px rgba(15, 23, 42, 0.06)',
                                    overflow: 'hidden',
                                    display: 'flex',
                                    flexDirection: 'column',
                                }}
                            >
                                {/* Línea superior sutil de acento */}
                                <div style={{ height: '4px', width: '100%', background: topAccent, flexShrink: 0 }} />

                                {/* Cabecera blanca limpia y moderna */}
                                <div style={{
                                    padding: '20px 24px 16px',
                                    display: 'flex',
                                    alignItems: 'flex-start',
                                    justifyContent: 'space-between',
                                    gap: '14px',
                                }}>
                                    <div style={{ display: 'flex', alignItems: 'flex-start', gap: '14px', minWidth: 0 }}>
                                        <div style={{
                                            width: '44px',
                                            height: '44px',
                                            borderRadius: '12px',
                                            background: topIconBg,
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            flexShrink: 0,
                                        }}>
                                            <BellRing size={21} color={topAccent} />
                                        </div>
                                        <div style={{ minWidth: 0 }}>
                                            <div style={{
                                                fontSize: '0.68rem',
                                                fontWeight: 700,
                                                color: '#64748B',
                                                textTransform: 'uppercase',
                                                letterSpacing: '0.06em',
                                            }}>
                                                Particularidad de Obra Social
                                            </div>
                                            <h3 style={{
                                                margin: '3px 0 0',
                                                fontSize: '1.12rem',
                                                fontWeight: 800,
                                                color: '#0F172A',
                                                letterSpacing: '-0.02em',
                                                lineHeight: 1.25,
                                            }}>
                                                {osAlertModal.surgery.obra_social}
                                            </h3>
                                        </div>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => setOsAlertModal(null)}
                                        aria-label="Cerrar"
                                        style={{
                                            width: '32px',
                                            height: '32px',
                                            borderRadius: '10px',
                                            border: '1px solid #E2E8F0',
                                            background: '#F8FAFC',
                                            color: '#64748B',
                                            cursor: 'pointer',
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            flexShrink: 0,
                                            transition: 'all 0.15s',
                                        }}
                                        onMouseEnter={(e) => { e.currentTarget.style.background = '#F1F5F9'; e.currentTarget.style.color = '#0F172A'; }}
                                        onMouseLeave={(e) => { e.currentTarget.style.background = '#F8FAFC'; e.currentTarget.style.color = '#64748B'; }}
                                    >
                                        <X size={16} />
                                    </button>
                                </div>

                                {/* Contexto del paciente / procedimiento en chip limpio */}
                                <div style={{ padding: '0 24px 16px' }}>
                                    <div style={{
                                        background: '#F8FAFC',
                                        border: '1px solid #E2E8F0',
                                        borderRadius: '12px',
                                        padding: '10px 14px',
                                        display: 'flex',
                                        flexDirection: 'column',
                                        gap: '3px',
                                    }}>
                                        <div style={{ fontSize: '0.78rem', color: '#334155', fontWeight: 700 }}>
                                            {osAlertModal.surgery.nombre}
                                        </div>
                                        {(osAlertModal.surgery.modulo || osAlertModal.surgery.descripcion) && (
                                            <div style={{ fontSize: '0.73rem', color: '#64748B', fontWeight: 500, lineHeight: 1.35 }}>
                                                {osAlertModal.surgery.modulo || osAlertModal.surgery.descripcion}
                                            </div>
                                        )}
                                    </div>
                                </div>

                                {/* Listado de particularidades aplicables */}
                                <div style={{
                                    padding: '0 24px 20px',
                                    overflowY: 'auto',
                                    display: 'flex',
                                    flexDirection: 'column',
                                    gap: '12px',
                                }}>
                                    {osAlertModal.rules.map((r) => {
                                        const sevStyle = r.severidad === 'alta'
                                            ? { pillBg: '#FEF2F2', pillColor: '#B91C1C', dot: '#DC2626', label: 'Crítica' }
                                            : r.severidad === 'media'
                                                ? { pillBg: '#FFFBEB', pillColor: '#B45309', dot: '#D97706', label: 'Atención' }
                                                : { pillBg: '#EFF6FF', pillColor: '#1D4ED8', dot: '#2563EB', label: 'Informativa' };
                                        return (
                                            <div
                                                key={r.id}
                                                style={{
                                                    background: '#FFFFFF',
                                                    border: '1px solid #E2E8F0',
                                                    borderRadius: '14px',
                                                    padding: '16px 18px',
                                                    boxShadow: '0 2px 8px rgba(15, 23, 42, 0.04)',
                                                }}
                                            >
                                                <div style={{
                                                    display: 'flex',
                                                    alignItems: 'center',
                                                    justifyContent: 'space-between',
                                                    gap: '8px',
                                                    flexWrap: 'wrap',
                                                    marginBottom: '10px',
                                                }}>
                                                    <span style={{
                                                        display: 'inline-flex',
                                                        alignItems: 'center',
                                                        gap: '6px',
                                                        padding: '3px 9px',
                                                        borderRadius: '999px',
                                                        background: sevStyle.pillBg,
                                                        color: sevStyle.pillColor,
                                                        fontSize: '0.7rem',
                                                        fontWeight: 700,
                                                    }}>
                                                        <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: sevStyle.dot }} />
                                                        {sevStyle.label}
                                                    </span>

                                                    <span style={{
                                                        fontSize: '0.69rem',
                                                        fontWeight: 700,
                                                        padding: '3px 9px',
                                                        borderRadius: '999px',
                                                        background: r._isSpecific ? '#EFF6FF' : '#F1F5F9',
                                                        color: r._isSpecific ? '#1E40AF' : '#475569',
                                                    }}>
                                                        {r.cirugia_patron && r.medico_patron
                                                            ? `Cirugía: ${r.cirugia_patron} · Dr/a: ${r.medico_patron}`
                                                            : r.cirugia_patron
                                                                ? `Cirugía: ${r.cirugia_patron}`
                                                                : r.medico_patron
                                                                    ? `Médico: ${r.medico_patron}`
                                                                    : 'Aplica a toda la Obra Social'}
                                                    </span>
                                                </div>

                                                <div style={{
                                                    fontSize: '0.96rem',
                                                    fontWeight: 800,
                                                    color: '#0F172A',
                                                    marginBottom: '6px',
                                                    letterSpacing: '-0.01em',
                                                }}>
                                                    {r.titulo}
                                                </div>

                                                <div style={{
                                                    fontSize: '0.86rem',
                                                    color: '#334155',
                                                    lineHeight: 1.6,
                                                    whiteSpace: 'pre-line',
                                                }}>
                                                    {r.detalle}
                                                </div>

                                                {r.updated_by && (
                                                    <div style={{
                                                        marginTop: '12px',
                                                        paddingTop: '10px',
                                                        borderTop: '1px solid #F1F5F9',
                                                        fontSize: '0.7rem',
                                                        color: '#94A3B8',
                                                        display: 'flex',
                                                        justifyContent: 'space-between',
                                                    }}>
                                                        <span>Actualizado por <strong style={{ color: '#64748B' }}>{r.updated_by}</strong></span>
                                                        {r.updated_at && <span>{new Date(r.updated_at).toLocaleDateString('es-AR')}</span>}
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    })}
                                </div>

                                {/* Footer limpio */}
                                <div style={{
                                    padding: '14px 24px',
                                    borderTop: '1px solid #F1F5F9',
                                    background: '#FAFCFF',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'flex-end',
                                }}>
                                    <button
                                        type="button"
                                        onClick={() => setOsAlertModal(null)}
                                        style={{
                                            padding: '9px 22px',
                                            borderRadius: '10px',
                                            border: 'none',
                                            background: '#0D3B66',
                                            color: '#FFFFFF',
                                            fontSize: '0.82rem',
                                            fontWeight: 700,
                                            cursor: 'pointer',
                                            boxShadow: '0 4px 12px rgba(13, 59, 102, 0.22)',
                                            transition: 'background 0.15s',
                                        }}
                                        onMouseEnter={(e) => { e.currentTarget.style.background = '#1E40AF'; }}
                                        onMouseLeave={(e) => { e.currentTarget.style.background = '#0D3B66'; }}
                                    >
                                        Entendido
                                    </button>
                                </div>
                            </div>
                        </div>
                    );
                })(),
                document.body
            )}

        </div>
    );
}
