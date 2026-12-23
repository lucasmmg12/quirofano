/**
 * AltasPanel.jsx — Control de Altas Administrativas
 * 
 * Vista tabular con estados coloreados, detalle expandible con observaciones,
 * filtros por fecha/estado/búsqueda, y KPIs resumidos.
 */
import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import * as XLSX from 'xlsx';
import {
    Search, RefreshCw, ChevronRight, ChevronLeft, Clock, Calendar,
    Filter, X, Loader2, FileText, User, Building2,
    Stethoscope, ChevronDown, ChevronUp, StickyNote, Save,
    ListFilter, Download, FileDown, ShoppingCart, Printer, Trash2, PackageCheck, Receipt, Scissors, Undo2, UserCheck,
    AlertTriangle, RotateCcw
} from 'lucide-react';
import {
    fetchAltas, fetchHistorialInternaciones, updateAltaEstado, updateAltaNotas, updateAltaResponsable, ALTA_ESTADOS,
    fetchCarritoTraspaso, marcarParaTraspaso, quitarDeCarritoTraspaso,
    generarTraspaso, fetchTraspasos, fetchTraspasoDetalle, firmarTraspaso,
    cerrarPeriodoFacturacion, reabrirPeriodoFacturacion, ejecutarCorteDeMesProlongadas,
    setReingresoReal, resolveEffectiveAltaEstado, isAltaRowEstadoVacio,
    marcarEntregadaAManoFac
} from '../services/altasService';
import { devolverFichaARecepcion, cancelarDevolucionFicha } from '../services/fichasAdmisionesService';
import { fetchAsignaciones, matchAsignacion } from '../services/asignacionService';
import SalusSyncButton from './SalusSyncButton';
import AltasMetricsPanel from './AltasMetricsPanel';
import CircuitoFichasBanner from './common/CircuitoFichasBanner';
import GarantiasPanel from './GarantiasPanel';
import SignaturePad from './SignaturePad';
import { SkeletonTablePanel } from './SkeletonLoader';
import { hcLocalStore } from '../store/hcLocalStore';
import { processHCExcelFile } from '../utils/parseHCExcel';

// ── Helpers ──
function formatDate(d) {
    if (!d) return '—';
    const dt = new Date(d + 'T12:00:00');
    return dt.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

function formatDateTime(isoString) {
    if (!isoString) return '';
    const date = new Date(isoString);
    if (isNaN(date.getTime())) return isoString;
    return new Intl.DateTimeFormat('es-AR', {
        day: '2-digit', month: '2-digit', year: '2-digit',
        hour: '2-digit', minute: '2-digit'
    }).format(date);
}

function daysBetween(from, to) {
    if (!from || !to) return null;
    const a = new Date(from + 'T12:00:00');
    const b = new Date(to + 'T12:00:00');
    return Math.round((b - a) / (1000 * 60 * 60 * 24));
}

const FACTURACION_USERS = ['idona', 'fparedes', 'pgillanes', 'rcarrizo', 'ppalma', 'fleoz', 'lcastilla'];

// Usuarios de Facturación que pueden recibir traspasos (nombre display)
const FACTURACION_RECIBE = [
    'Victoria Giménez',
    'Ines Dona',
    'Florencia Paredes',
    'Paola Illanes',
    'Romina Carrizo',
    'Patricia Palma',
    'Federico Leoz',
    'Lorena Castilla',
];

export default function AltasPanel({ addToast, currentUser }) {
    const isReadOnly = currentUser?.usuario && FACTURACION_USERS.includes(currentUser.usuario.toLowerCase());

    // ── State ──
    const [altas, setAltas] = useState([]);
    const [loading, setLoading] = useState(true);
    const [expandedId, setExpandedId] = useState(null);
    const [hcLoadedCount, setHcLoadedCount] = useState(0);
    const [historialInternaciones, setHistorialInternaciones] = useState([]);
    const [loadingHistorial, setLoadingHistorial] = useState(false);
    const [statusDropdownId, setStatusDropdownId] = useState(null);
    const [responsableDropdownId, setResponsableDropdownId] = useState(null);
    const [dropdownAnchor, setDropdownAnchor] = useState(null); // { id, type, rect }
    const [dropdownDir, setDropdownDir] = useState('down'); // 'down' | 'up'
    const [processing, setProcessing] = useState(false);

    // ── Selector de Mes (reemplaza inputs de fecha manuales) ──
    const nowRef = useRef(new Date());
    const [selectedMonth, setSelectedMonth] = useState(() => {
        const d = new Date();
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    });
    const monthScrollRef = useRef(null);

    // Derivar fromDate/toDate del mes seleccionado
    const fromDate = useMemo(() => `${selectedMonth}-01`, [selectedMonth]);
    const toDate = useMemo(() => {
        const [y, m] = selectedMonth.split('-').map(Number);
        const lastDay = new Date(y, m, 0).getDate();
        return `${selectedMonth}-${String(lastDay).padStart(2, '0')}`;
    }, [selectedMonth]);

    // Generar lista de meses (desde Abril 2026 hasta mes actual)
    const monthOptions = useMemo(() => {
        const months = [];
        const now = nowRef.current;
        const start = new Date(2026, 3, 1); // Abril 2026
        const end = new Date(now.getFullYear(), now.getMonth(), 1);
        const d = new Date(start);
        while (d <= end) {
            const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
            const label = d.toLocaleDateString('es-AR', { month: 'short' }).replace('.', '');
            const fullLabel = `${label.charAt(0).toUpperCase() + label.slice(1)} ${d.getFullYear()}`;
            const isCurrent = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
            months.push({ key, fullLabel, isCurrent });
            d.setMonth(d.getMonth() + 1);
        }
        return months;
    }, []);

    // ── Restaurar Filtros guardados desde sessionStorage ──
    const savedAltasFilters = useMemo(() => {
        try {
            const item = sessionStorage.getItem('admqui_altas_filters');
            return item ? JSON.parse(item) : {};
        } catch (e) {
            return {};
        }
    }, []);

    const [filterEstado, setFilterEstado] = useState(() => savedAltasFilters.filterEstado || 'all');
    const [filterResponsable, setFilterResponsable] = useState(() => savedAltasFilters.filterResponsable || 'all');
    const [searchTerm, setSearchTerm] = useState(() => savedAltasFilters.searchTerm || '');
    const [debouncedSearch, setDebouncedSearch] = useState(() => savedAltasFilters.searchTerm || '');
    const [historialSearch, setHistorialSearch] = useState('');
    const [debouncedHistorialSearch, setDebouncedHistorialSearch] = useState('');

    // ── Paginación Configurable ──
    const [pageSize, setPageSize] = useState(() => savedAltasFilters.pageSize || 10);
    const [currentPage, setCurrentPage] = useState(1);

    // Guardar filtros en sessionStorage ante cualquier cambio
    useEffect(() => {
        try {
            sessionStorage.setItem('admqui_altas_filters', JSON.stringify({
                selectedMonth,
                filterEstado,
                filterResponsable,
                searchTerm,
                pageSize
            }));
        } catch (e) {}
    }, [selectedMonth, filterEstado, filterResponsable, searchTerm, pageSize]);
    
    // Debounce search term (500ms)
    useEffect(() => {
        const timer = setTimeout(() => {
            setDebouncedSearch(searchTerm);
            setDebouncedHistorialSearch(historialSearch);
        }, 500);
        return () => clearTimeout(timer);
    }, [searchTerm, historialSearch]);



    // Auto-scroll al mes seleccionado en el selector
    useEffect(() => {
        if (monthScrollRef.current) {
            const activeBtn = monthScrollRef.current.querySelector('.month-pill--active');
            if (activeBtn) {
                activeBtn.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
            }
        }
    }, [selectedMonth]);
    
    // Notas internas
    const [editingNotas, setEditingNotas] = useState(null);
    const [notasText, setNotasText] = useState('');
    const [criterios, setCriterios] = useState([]);

    // ── Corte de Mes (Prolongadas) ──
    const [showCorteModal, setShowCorteModal] = useState(false);
    const [corteLoading, setCorteLoading] = useState(false);
    const [prolongadasCount, setProlongadasCount] = useState(0);

    // ── Devolución de Ficha a Recepción (Paso 1) ──
    const [devolverModalData, setDevolverModalData] = useState(null);
    const [motivoDevolucion, setMotivoDevolucion] = useState('');
    const [responsableDevolucion, setResponsableDevolucion] = useState('');
    const [submittingDevolucion, setSubmittingDevolucion] = useState(false);

    // ── Saldar devolución desde Facturación (Entrega a mano sin Carrito) ──
    const [entregaManoModalData, setEntregaManoModalData] = useState(null);
    const [entregaManoNota, setEntregaManoNota] = useState('');
    const [entregaManoLoading, setEntregaManoLoading] = useState(false);

    const handleConfirmarEntregaMano = async () => {
        if (!entregaManoModalData || entregaManoLoading) return;
        setEntregaManoLoading(true);
        try {
            const operador = currentUser?.full_name || currentUser?.nombre || currentUser?.usuario || 'Control de Altas';
            const updated = await marcarEntregadaAManoFac(entregaManoModalData.id, {
                operador,
                nota: entregaManoNota,
            });
            setAltas(prev => prev.map(a => a.id === entregaManoModalData.id ? { ...a, ...updated } : a));
            addToast?.(`Ficha de ${entregaManoModalData.paciente} marcada como entregada a mano a Facturación (sin carrito)`, 'success');
            setEntregaManoModalData(null);
            setEntregaManoNota('');
        } catch (err) {
            console.error('[AltasPanel] Error marcando entrega a mano:', err);
            addToast?.('Error al saldar devolución: ' + (err.message || err), 'error');
        } finally {
            setEntregaManoLoading(false);
        }
    };

    // ── Carrito & Traspaso ──
    const [selectedIds, setSelectedIds] = useState(new Set());
    const [carritoItems, setCarritoItems] = useState([]);
    const [selectedCartIds, setSelectedCartIds] = useState([]);
    const [carritoLoading, setCarritoLoading] = useState(false);
    const [traspasos, setTraspasos] = useState([]);
    const [traspasosLoading, setTraspasosLoading] = useState(false);
    const [expandedTraspaso, setExpandedTraspaso] = useState(null);
    const [traspasoDetalle, setTraspasoDetalle] = useState({});
    const [showTraspasoModal, setShowTraspasoModal] = useState(false);
    const [traspasoForm, setTraspasoForm] = useState({ entrega: '', recibe: '', notas: '' });
    const [carritoSearch, setCarritoSearch] = useState('');
    const [generando, setGenerando] = useState(false);
    const [firmaEntrega, setFirmaEntrega] = useState(null);
    const [firmaRecibe, setFirmaRecibe] = useState(null);

    // ── Filtros por columna (tipo Excel) ──
    const [columnFilters, setColumnFilters] = useState({});
    const [activeFilterCol, setActiveFilterCol] = useState(null);
    const [filterAnchorRect, setFilterAnchorRect] = useState(null);
    const [filterSearch, setFilterSearch] = useState('');

    const toggleColumnFilter = (col, e) => {
        if (activeFilterCol === col) {
            setActiveFilterCol(null);
            setFilterAnchorRect(null);
        } else {
            const rect = e?.currentTarget?.getBoundingClientRect();
            setFilterAnchorRect(rect);
            setActiveFilterCol(col);
            setFilterSearch('');
        }
    };

    const setFilterValues = (col, values) => {
        setColumnFilters(prev => {
            const next = { ...prev };
            if (!values || values.size === 0) delete next[col];
            else next[col] = values;
            return next;
        });
    };

    const toggleFilterValue = (col, value) => {
        setColumnFilters(prev => {
            const current = prev[col] ? new Set(prev[col]) : new Set();
            if (current.has(value)) current.delete(value);
            else current.add(value);
            const next = { ...prev };
            if (current.size === 0) delete next[col];
            else next[col] = current;
            return next;
        });
    };

    const clearColumnFilter = (col) => {
        setColumnFilters(prev => {
            const next = { ...prev };
            delete next[col];
            return next;
        });
        setActiveFilterCol(null);
    };

    const clearAllColumnFilters = () => {
        setColumnFilters({});
        setActiveFilterCol(null);
    };

    // ── Ordenamiento fecha ingreso ──
    const [ingresoSort, setIngresoSort] = useState('desc');

    // Reset página al cambiar filtros
    useEffect(() => {
        setCurrentPage(1);
    }, [selectedMonth, debouncedSearch, filterEstado, columnFilters]);

    // ── Tab activo ──
    const [activeTab, setActiveTab] = useState('tabla'); // 'tabla' | 'metricas' | 'carrito' | 'historial'

    // ── Carga de datos ──
    const loadData = useCallback(async () => {
        try {
            setLoading(true);
            const [data, criteriosData] = await Promise.all([
                fetchAltas({ fromDate, toDate, search: debouncedSearch }),
                fetchAsignaciones().catch(() => []),
            ]);
            setAltas(data);
            setCriterios(criteriosData);
        } catch (err) {
            addToast?.('Error al cargar altas: ' + err.message, 'error');
        } finally {
            setLoading(false);
        }
    }, [fromDate, toDate, debouncedSearch, addToast]);

    useEffect(() => { loadData(); }, [loadData]);

    const handleSepararReingreso = useCallback(async (altaId) => {
        try {
            await setReingresoReal(altaId, true);
            addToast?.('Marcado como Reingreso Real y des-fusionado', 'info');
            loadData();
        } catch (err) {
            addToast?.('Error al des-fusionar: ' + err.message, 'error');
        }
    }, [addToast, loadData]);

    // ── Carga carrito ──
    const loadCarrito = useCallback(async () => {
        setCarritoLoading(true);
        try {
            const data = await fetchCarritoTraspaso(currentUser?.usuario);
            setCarritoItems(data);
        } catch (err) {
            addToast?.('Error al cargar carrito: ' + err.message, 'error');
        } finally {
            setCarritoLoading(false);
        }
    }, [addToast]);

    const loadTraspasos = useCallback(async () => {
        setTraspasosLoading(true);
        try {
            const data = await fetchTraspasos({ search: debouncedHistorialSearch || undefined });
            setTraspasos(data);
        } catch (err) {
            addToast?.('Error al cargar historial: ' + err.message, 'error');
        } finally {
            setTraspasosLoading(false);
        }
    }, [debouncedHistorialSearch, addToast]);

    const filteredCarrito = useMemo(() => {
        if (!carritoSearch) return carritoItems;
        const lower = carritoSearch.toLowerCase();
        return carritoItems.filter(i => 
            (i.paciente || '').toLowerCase().includes(lower) ||
            (i.doctor || '').toLowerCase().includes(lower) ||
            (i.cliente || '').toLowerCase().includes(lower)
        );
    }, [carritoItems, carritoSearch]);

    const filteredTraspasoDetalle = useMemo(() => {
        const items = traspasoDetalle[expandedTraspaso] || [];
        if (!debouncedHistorialSearch) return items;
        const lower = debouncedHistorialSearch.toLowerCase();
        return items.filter(i => 
            (i.paciente || '').toLowerCase().includes(lower) ||
            (i.doctor || '').toLowerCase().includes(lower) ||
            (i.cliente || '').toLowerCase().includes(lower)
        );
    }, [traspasoDetalle, expandedTraspaso, debouncedHistorialSearch]);

    useEffect(() => {
        if (activeTab === 'carrito') loadCarrito();
        else if (activeTab === 'historial') loadTraspasos();
    }, [activeTab, loadCarrito, loadTraspasos]);

    // ── Carrito handlers ──
    const handleToggleSelect = (id) => {
        const target = allProcessedAltas.find(a => a.id === id);
        if (target && (!target._effectiveEstado || target._effectiveEstado === 'Vacío')) {
            addToast?.('No podés seleccionar una ficha con estado "Vacío". Asignale un estado primero.', 'warning');
            return;
        }
        setSelectedIds(prev => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    };

    const handleSelectAllSelectable = () => {
        const selectableIds = sortedAltas
            .filter(a => !a.en_carrito_traspaso && a.ficha_estado !== 'devuelta_a_recepcion' && a._effectiveEstado && a._effectiveEstado !== 'Vacío' && (!(a._isFacturada && !a._cruzaMes && !a._isDevueltaFac)) && (!(a.traspaso_id && !a._cruzaMes && !a._isDevueltaFac)))
            .map(a => a.id);
        if (selectableIds.length === 0) {
            addToast?.('No hay fichas con estado válido (distinto de "Vacío") para seleccionar en esta vista', 'info');
            return;
        }
        setSelectedIds(new Set(selectableIds));
    };

    useEffect(() => {
        setSelectedIds(new Set());
    }, [selectedMonth, debouncedSearch]);

    const handleEnviarAlCarrito = async () => {
        if (selectedIds.size === 0) {
            addToast?.('Seleccioná fichas para enviar al carrito', 'info');
            return;
        }

        const selectedItems = allProcessedAltas.filter(a => selectedIds.has(a.id));

        const devueltas = selectedItems.filter(a => a.ficha_estado === 'devuelta_a_recepcion');
        if (devueltas.length > 0) {
            addToast?.(`No podés enviar al carrito ${devueltas.length} ficha(s) que están devueltas a Recepción. Deben ser subsanadas primero.`, 'warning');
            return;
        }

        const vacias = selectedItems.filter(a => !a._effectiveEstado || a._effectiveEstado === 'Vacío');
        if (vacias.length > 0) {
            addToast?.(`No podés enviar al carrito ${vacias.length} ficha(s) con estado "Vacío". Asignales un estado primero.`, 'warning');
            return;
        }

        // Protección anti-error en selección masiva (evita traspasos accidentales de meses anteriores o particulares)
        const otrosMeses = selectedItems.filter(a => {
            const refDate = (a.fecha_alta || a.fecha_ingreso || '').slice(0, 7);
            return refDate && selectedMonth && refDate < selectedMonth && !a._cruzaMes && !a._isDevueltaFac;
        });
        const particularesSel = selectedItems.filter(a => a.cliente === '042 - PARTICULARES');
        if (otrosMeses.length > 0 || (particularesSel.length > 0 && debouncedSearch)) {
            const alertas = [];
            if (otrosMeses.length > 0) {
                alertas.push(`• ${otrosMeses.length} ficha(s) corresponden a meses anteriores a ${selectedMonth} (${otrosMeses.slice(0, 3).map(x => `${x.numero_admision || ''} ${x.paciente || ''}`).join(', ')}${otrosMeses.length > 3 ? '...' : ''})`);
            }
            if (particularesSel.length > 0) {
                alertas.push(`• ${particularesSel.length} ficha(s) son 042 - PARTICULARES`);
            }
            const ok = window.confirm(
                `⚠️ Verificación antes de enviar al Carrito de Traspaso:\n\n${alertas.join('\n')}\n\n¿Confirmás que deseás incluir estas ${selectedItems.length} ficha(s) en el carrito?`
            );
            if (!ok) return;
        }

        try {
            await marcarParaTraspaso([...selectedIds], currentUser?.usuario);
            addToast?.(`${selectedIds.size} ficha(s) enviadas al carrito`, 'success');
            setSelectedIds(new Set());
            loadData();
            loadCarrito();
        } catch (err) {
            addToast?.('Error: ' + err.message, 'error');
        }
    };

    // ── Devolución de Ficha Física a Recepción (Paso 1) ──
    const handleConfirmarDevolucion = async () => {
        if (!devolverModalData) return;
        if (!motivoDevolucion || !motivoDevolucion.trim()) {
            addToast?.('Debe indicar el motivo de la devolución a Recepción', 'warning');
            return;
        }
        setSubmittingDevolucion(true);
        try {
            const resp = (responsableDevolucion || currentUser?.nombre || currentUser?.usuario || 'Control de Altas').trim();
            const motivo = motivoDevolucion.trim();
            await devolverFichaARecepcion({
                admisionId: devolverModalData.id,
                nAdmision: devolverModalData.numero_admision,
                motivo,
                responsable: resp
            });

            const now = new Date().toISOString();
            setAltas(prev => prev.map(a => a.id === devolverModalData.id ? {
                ...a,
                ficha_estado: 'devuelta_a_recepcion',
                ficha_devolucion_motivo: motivo,
                ficha_devolucion_por: resp,
                ficha_devolucion_at: now,
                en_carrito_traspaso: false
            } : a));

            setSelectedIds(prev => {
                const next = new Set(prev);
                next.delete(devolverModalData.id);
                return next;
            });

            addToast?.(`Ficha ${devolverModalData.numero_admision || ''} devuelta a Recepción (Paso 1). Aparece en su bandeja de devueltas.`, 'success');
            setDevolverModalData(null);
            setMotivoDevolucion('');
        } catch (err) {
            console.error('[AltasPanel] Error devolviendo ficha:', err);
            addToast?.('Error al devolver ficha: ' + err.message, 'error');
        } finally {
            setSubmittingDevolucion(false);
        }
    };

    const handleCancelarDevolucion = async (altaId) => {
        try {
            await cancelarDevolucionFicha(altaId);
            setAltas(prev => prev.map(a => a.id === altaId ? {
                ...a,
                ficha_estado: 'entregada',
                ficha_devolucion_motivo: null,
                ficha_devolucion_por: null,
                ficha_devolucion_at: null
            } : a));
            addToast?.('Devolución cancelada: ficha reactivada en Control de Altas', 'success');
        } catch (err) {
            addToast?.('Error cancelando devolución: ' + err.message, 'error');
        }
    };

    const handleQuitarDelCarrito = async (id) => {
        try {
            await quitarDeCarritoTraspaso(id);
            addToast?.('Ficha removida del carrito', 'info');
            loadCarrito();
            loadData();
        } catch (err) {
            addToast?.('Error: ' + err.message, 'error');
        }
    };

    const handleGenerarTraspaso = async () => {
        const entregaNombre = currentUser?.nombre || currentUser?.usuario || 'Operador';
        if (!traspasoForm.recibe.trim()) {
            addToast?.('Ingresá el nombre de quien recibe', 'error');
            return;
        }
        setGenerando(true);
        try {
            const traspaso = await generarTraspaso({
                responsableEntrega: entregaNombre,
                responsableRecibe: traspasoForm.recibe.trim(),
                notas: traspasoForm.notas || null,
                selectedIds: selectedCartIds.length > 0 ? selectedCartIds : null,
            });
            addToast?.(`✅ Traspaso ${traspaso.codigo} generado — ${traspaso.cantidad_fichas} fichas`, 'success');
            setShowTraspasoModal(false);
            setTraspasoForm({ entrega: '', recibe: '', notas: '' });
            setSelectedCartIds([]);
            loadCarrito();
            loadData();
            // Auto-print
            handlePrintTraspaso(traspaso);
        } catch (err) {
            addToast?.('Error: ' + err.message, 'error');
        } finally {
            setGenerando(false);
        }
    };

    const handlePrintTraspaso = async (traspaso) => {
        try {
            const items = await fetchTraspasoDetalle(traspaso.id);
            // Ordenar alfabéticamente por paciente para la constancia
            items.sort((a, b) => (a.paciente || '').localeCompare(b.paciente || '', 'es', { sensitivity: 'base' }));
            const now = new Date();
            const today = now.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric' });
            const hora = now.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });
            const logoUrl = window.location.origin + '/logosanatorio.png';

            const rows = items.map((a, i) => `<tr style="background:${i % 2 === 0 ? '#fff' : '#F8FAFC'}">
                <td style="padding:7px 10px;border-bottom:1px solid #E2E8F0;font-size:11px;font-family:'Courier New',monospace;font-weight:700;color:#1E5799">${a.numero_admision || '—'}</td>
                <td style="padding:7px 10px;border-bottom:1px solid #E2E8F0;font-size:11px;font-weight:600;color:#1E293B">${a.paciente || '—'}</td>
                <td style="padding:7px 10px;border-bottom:1px solid #E2E8F0;font-size:10px;color:#475569">${a.cliente || '—'}</td>
                <td style="padding:7px 10px;border-bottom:1px solid #E2E8F0;font-size:10px;color:#475569">${a.doctor || '—'}</td>
                <td style="padding:7px 10px;border-bottom:1px solid #E2E8F0;font-size:10px;font-family:'Courier New',monospace;color:#475569;text-align:center">${formatDate(a.fecha_ingreso)}</td>
                <td style="padding:7px 10px;border-bottom:1px solid #E2E8F0;font-size:10px;font-family:'Courier New',monospace;color:#475569;text-align:center">${formatDate(a.fecha_alta)}</td>
            </tr>`).join('');

            const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Traspaso ${traspaso.codigo}</title>
            <style>
                @page { margin: 12mm 15mm; }
                * { box-sizing: border-box; }
                body { font-family: 'Segoe UI', -apple-system, Arial, sans-serif; color: #1E293B; margin: 0; padding: 0; }
                table { border-collapse: collapse; width: 100%; }
            </style></head><body>
                <!-- HEADER INSTITUCIONAL -->
                <div style="display:flex;align-items:center;border-bottom:3px solid #1E5799;padding-bottom:14px;margin-bottom:18px">
                    <img src="${logoUrl}" style="height:50px;margin-right:16px" alt="Logo" />
                    <div style="flex:1">
                        <div style="font-size:16px;font-weight:800;color:#1E5799;letter-spacing:-0.3px">SANATORIO ARGENTINO</div>
                        <div style="font-size:9px;color:#64748B;margin-top:1px">Departamento de Admisión Quirúrgica</div>
                    </div>
                    <div style="text-align:right">
                        <div style="font-size:10px;font-weight:700;color:#1E5799;background:#EFF6FF;padding:4px 12px;border-radius:6px;border:1px solid #BFDBFE;display:inline-block">${traspaso.codigo}</div>
                        <div style="font-size:9px;color:#94A3B8;margin-top:4px">${today} — ${hora}</div>
                    </div>
                </div>

                <!-- TITULO -->
                <div style="text-align:center;margin-bottom:18px">
                    <div style="font-size:15px;font-weight:800;color:#1E293B;text-transform:uppercase;letter-spacing:1px">Constancia de Traspaso a Facturación</div>
                    <div style="width:60px;height:3px;background:#1E5799;margin:6px auto 0;border-radius:2px"></div>
                </div>

                <!-- DATOS DEL TRASPASO -->
                <div style="display:flex;gap:0;margin-bottom:16px;border:1px solid #E2E8F0;border-radius:8px;overflow:hidden">
                    <div style="flex:1;padding:10px 14px;border-right:1px solid #E2E8F0;background:#F8FAFC">
                        <div style="font-size:8px;font-weight:700;color:#94A3B8;text-transform:uppercase;letter-spacing:0.5px">Entrega</div>
                        <div style="font-size:12px;font-weight:700;color:#1E293B;margin-top:2px">${traspaso.responsable_entrega}</div>
                        <div style="font-size:8px;color:#94A3B8">Admisión Quirúrgica</div>
                    </div>
                    <div style="flex:1;padding:10px 14px;border-right:1px solid #E2E8F0;background:#F8FAFC">
                        <div style="font-size:8px;font-weight:700;color:#94A3B8;text-transform:uppercase;letter-spacing:0.5px">Recibe</div>
                        <div style="font-size:12px;font-weight:700;color:#1E293B;margin-top:2px">${traspaso.responsable_recibe || '—'}</div>
                        <div style="font-size:8px;color:#94A3B8">Facturación</div>
                    </div>
                    <div style="padding:10px 14px;background:#EFF6FF;min-width:100px;text-align:center">
                        <div style="font-size:8px;font-weight:700;color:#94A3B8;text-transform:uppercase;letter-spacing:0.5px">Fichas</div>
                        <div style="font-size:22px;font-weight:800;color:#1E5799;margin-top:0">${traspaso.cantidad_fichas}</div>
                    </div>
                </div>

                ${traspaso.notas ? '<div style="margin-bottom:14px;padding:8px 12px;background:#FFFBEB;border:1px solid #FDE68A;border-radius:6px;font-size:10px;color:#92400E"><strong>Observaciones:</strong> ' + traspaso.notas + '</div>' : ''}

                <!-- TABLA DE FICHAS -->
                <table style="border:1px solid #E2E8F0;border-radius:8px;overflow:hidden">
                    <thead>
                        <tr style="background:#1E5799">
                            <th style="padding:8px 10px;font-size:9px;font-weight:700;color:#fff;text-align:left;text-transform:uppercase;letter-spacing:0.5px">N° Adm</th>
                            <th style="padding:8px 10px;font-size:9px;font-weight:700;color:#fff;text-align:left;text-transform:uppercase;letter-spacing:0.5px">Paciente</th>
                            <th style="padding:8px 10px;font-size:9px;font-weight:700;color:#fff;text-align:left;text-transform:uppercase;letter-spacing:0.5px">Obra Social</th>
                            <th style="padding:8px 10px;font-size:9px;font-weight:700;color:#fff;text-align:left;text-transform:uppercase;letter-spacing:0.5px">Médico</th>
                            <th style="padding:8px 10px;font-size:9px;font-weight:700;color:#fff;text-align:center;text-transform:uppercase;letter-spacing:0.5px">Ingreso</th>
                            <th style="padding:8px 10px;font-size:9px;font-weight:700;color:#fff;text-align:center;text-transform:uppercase;letter-spacing:0.5px">Alta</th>
                        </tr>
                    </thead>
                    <tbody>${rows}</tbody>
                </table>

                <!-- FIRMAS -->
                <div style="display:flex;justify-content:space-between;margin-top:50px;padding:0 20px">
                    <div style="text-align:center;width:220px">
                        <div style="border-top:2px solid #1E293B;padding-top:8px;font-size:11px;font-weight:700;color:#1E293B">${traspaso.responsable_entrega}</div>
                        <div style="font-size:9px;color:#94A3B8;margin-top:2px">Entrega — Admisión Quirúrgica</div>
                    </div>
                    <div style="text-align:center;width:220px">
                        <div style="border-top:2px solid #1E293B;padding-top:8px;font-size:11px;font-weight:700;color:#1E293B">${traspaso.responsable_recibe || '________________________'}</div>
                        <div style="font-size:9px;color:#94A3B8;margin-top:2px">Recibe — Facturación</div>
                    </div>
                </div>

                <!-- FOOTER -->
                <div style="margin-top:40px;padding-top:10px;border-top:1px solid #E2E8F0;display:flex;justify-content:space-between;align-items:center">
                    <div style="font-size:8px;color:#94A3B8">Documento generado por Sistema ADM-QUI — ${today} ${hora}</div>
                    <div style="font-size:8px;color:#94A3B8">${traspaso.codigo} · Sanatorio Argentino</div>
                </div>
            </body></html>`;

            const printWin = window.open('', '_blank', 'width=900,height=700');
            if (printWin && printWin.document) {
                printWin.document.write(html);
                printWin.document.close();
                setTimeout(() => { try { printWin.focus(); printWin.print(); } catch (_) {} }, 500);
            } else {
                // Fallback con iframe oculto: funciona aunque el navegador bloquee ventanas emergentes (popups)
                const iframe = document.createElement('iframe');
                iframe.style.position = 'fixed';
                iframe.style.right = '0';
                iframe.style.bottom = '0';
                iframe.style.width = '0';
                iframe.style.height = '0';
                iframe.style.border = '0';
                document.body.appendChild(iframe);
                const doc = iframe.contentWindow?.document;
                if (!doc) {
                    document.body.removeChild(iframe);
                    throw new Error('El navegador bloqueó la impresión. Habilitá ventanas emergentes o intentá nuevamente.');
                }
                doc.open();
                doc.write(html);
                doc.close();
                setTimeout(() => {
                    try {
                        iframe.contentWindow.focus();
                        iframe.contentWindow.print();
                    } finally {
                        setTimeout(() => {
                            if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
                        }, 1500);
                    }
                }, 400);
            }
        } catch (err) {
            addToast?.('Error al imprimir: ' + err.message, 'error');
        }
    };

    // ── Corte de Mes (Prolongadas) ──
    const handleCheckCorte = () => {
        setProlongadasCount(prolongadasAltas.length);
        setShowCorteModal(true);
    };

    const handleEjecutarCorte = async () => {
        setCorteLoading(true);
        try {
            const res = await ejecutarCorteDeMesProlongadas(fromDate, toDate);
            addToast?.(`✅ ${res.message}`, 'success');
            setShowCorteModal(false);
            loadData();
        } catch (err) {
            addToast?.('Error al ejecutar corte de mes: ' + err.message, 'error');
        } finally {
            setCorteLoading(false);
        }
    };

    // ── Handlers ──
    const handleEstadoChange = async (id, nuevoEstado) => {
        if (isReadOnly) return addToast?.('Modificación no permitida para tu usuario', 'error');
        try {
            setProcessing(true);
            await updateAltaEstado(id, nuevoEstado, currentUser?.nombre || 'operador', selectedMonth);
            if (!nuevoEstado || nuevoEstado === 'Vacío') {
                setSelectedIds(prev => {
                    if (!prev.has(id)) return prev;
                    const next = new Set(prev);
                    next.delete(id);
                    return next;
                });
                setSelectedCartIds(prev => prev.filter(cid => cid !== id));
                loadCarrito();
            }
            addToast?.(`Estado → ${ALTA_ESTADOS[nuevoEstado]?.label || nuevoEstado}`, 'success');
            setStatusDropdownId(null);
            setDropdownAnchor(null);
            loadData();
        } catch (err) {
            addToast?.('Error: ' + err.message, 'error');
        } finally {
            setProcessing(false);
        }
    };

    const handleSaveNotas = async (id) => {
        if (isReadOnly) return addToast?.('Modificación no permitida para tu usuario', 'error');
        try {
            setProcessing(true);
            await updateAltaNotas(id, notasText);
            addToast?.('Notas guardadas', 'success');
            setEditingNotas(null);
            loadData();
        } catch (err) {
            addToast?.('Error: ' + err.message, 'error');
        } finally {
            setProcessing(false);
        }
    };


    // Obtener datos procesados con effectiveEstado (sin filtro de pill, para KPIs)
    const allProcessedAltas = useMemo(() => {
        let result = altas.filter(alta => {
            const doc = (alta.doctor || '').toLowerCase().trim();
            if (doc.includes('qsoft') || (doc.includes('profesional') && doc.includes('chequeo'))) return false;
            // Removed particulares filtering to show them in the panel
            return true;
        });

        // 2) Detectar duplicados: pacientes con múltiples admisiones en el rango
        //    Agrupamos por paciente + fecha_ingreso:
        //    - Mismo paciente, MISMA fecha_ingreso → fusión (absorber datos)
        //    - Mismo paciente, DIFERENTE fecha_ingreso → filas separadas, resaltadas
        const patientMap = new Map();
        for (const alta of result) {
            const key = (alta.paciente || '').trim().toUpperCase();
            if (!key) continue;
            if (!patientMap.has(key)) patientMap.set(key, []);
            patientMap.get(key).push(alta);
        }

        // Sub-agrupar por fecha_ingreso para fusión
        const dupPatients = new Map(); // key: paciente+fecha → fusión
        const siblingPatients = new Set(); // pacientes con múltiples internaciones (fechas distintas)

        for (const [name, entries] of patientMap) {
            // Agrupar por fecha_ingreso
            const byDate = new Map();
            for (const e of entries) {
                const dateKey = e.is_reingreso_real ? `${e.fecha_ingreso || 'sin-fecha'}-reingreso-${e.id}` : (e.fecha_ingreso || 'sin-fecha');
                if (!byDate.has(dateKey)) byDate.set(dateKey, []);
                byDate.get(dateKey).push(e);
            }

            // Si hay más de un grupo de fecha → internaciones separadas
            if (byDate.size > 1) {
                siblingPatients.add(name);
            }

            // Para cada grupo de misma fecha con >1 entrada → fusión
            for (const [dateKey, dateEntries] of byDate) {
                if (dateEntries.length > 1) {
                    const sorted = [...dateEntries].sort((a, b) => {
                        // 1. Priorizar ficha con fecha_alta registrada
                        const hasAltaA = a.fecha_alta ? 1 : 0;
                        const hasAltaB = b.fecha_alta ? 1 : 0;
                        if (hasAltaA !== hasAltaB) return hasAltaB - hasAltaA;

                        // 2. Priorizar admisión principal (I0...) sobre admisión UCI (UCI...)
                        const isMainA = (a.numero_admision || '').toUpperCase().startsWith('I') ? 1 : 0;
                        const isMainB = (b.numero_admision || '').toUpperCase().startsWith('I') ? 1 : 0;
                        if (isMainA !== isMainB) return isMainB - isMainA;

                        // 3. Fallback a fecha de creación más reciente
                        const dateA = a.created_at ? new Date(a.created_at) : new Date(0);
                        const dateB = b.created_at ? new Date(b.created_at) : new Date(0);
                        return dateB - dateA;
                    });
                    const latestId = sorted[0].id;
                    const fusionKey = `${name}||${dateKey}`;
                    dupPatients.set(fusionKey, {
                        admissions: sorted.map(e => e.numero_admision),
                        latestId,
                        count: dateEntries.length,
                        entries: sorted,
                    });
                }
            }
        }

        result = result.map(alta => {
            const asignacion = matchAsignacion(criterios, alta.cliente, alta.especialidad, alta.proceso);

            const pacKey = (alta.paciente || '').trim().toUpperCase();
            const dateKey = alta.fecha_ingreso || 'sin-fecha';
            const fusionKey = `${pacKey}||${dateKey}`;
            const dupInfo = dupPatients.get(fusionKey);
            const isDuplicate = !!dupInfo;
            const duplicateAdmissions = isDuplicate ? dupInfo.admissions : null;
            const isLatestAdmission = isDuplicate ? dupInfo.latestId === alta.id : true;
            const isObsoleteAdmission = isDuplicate && !isLatestAdmission;

            // Flag: paciente tiene otras internaciones con fecha diferente
            const hasSiblingInternaciones = siblingPatients.has(pacKey);

            // FUSIÓN AUTOMÁTICA (entre misma fecha_ingreso) — Absorber campos clínicos/altas
            let doctor = alta.doctor;
            let proceso = alta.proceso;
            let cliente = alta.cliente;
            let fecha_alta = alta.fecha_alta;
            let motivo_alta = alta.motivo_alta;
            let observaciones = alta.observaciones;
            let control_adm_finalizado = alta.control_adm_finalizado;
            let mergedAdmissions = null;

            if (isDuplicate && isLatestAdmission) {
                const entries = dupInfo.entries || [];
                for (const e of entries) {
                    if (!doctor && e.doctor) doctor = e.doctor;
                    if (!proceso && e.proceso) proceso = e.proceso;
                    if (!cliente && e.cliente) cliente = e.cliente;
                    if (!fecha_alta && e.fecha_alta) fecha_alta = e.fecha_alta;
                    if (!motivo_alta && e.motivo_alta) motivo_alta = e.motivo_alta;
                    if (!observaciones && e.observaciones) observaciones = e.observaciones;
                    if (!control_adm_finalizado && e.control_adm_finalizado) control_adm_finalizado = e.control_adm_finalizado;
                }
                mergedAdmissions = duplicateAdmissions;
            }

            const isFacturada = !!(alta.facturada || alta.estado_fac === 'Facturada');
            const hasReturnRecord = !!(alta.devolucion_id || alta.devuelta_at);
            const wasReturnedAfterLastTransfer = !!(hasReturnRecord && (!alta.traspasada_at || (alta.devuelta_at && alta.devuelta_at > alta.traspasada_at)));
            const isDevueltaFac = !!(hasReturnRecord && (alta.estado_fac === 'Devuelta' || wasReturnedAfterLastTransfer));
            
            // Si el cliente no empieza con código numérico (2-3 dígitos), es Particular (SALUS pone nombre del paciente)
            const rawCliente = (cliente || alta.cliente || '').trim();
            const isParticular = !rawCliente || !/^\d{2,3}/.test(rawCliente) || rawCliente.includes('042') || rawCliente.toUpperCase().includes('PARTICULAR');
            const clienteNormalized = isParticular ? '042 - PARTICULARES' : rawCliente;

            const finalCtrlAdm = (control_adm_finalizado || alta.control_adm_finalizado || '').trim().toLowerCase();
            const isCtrlAdmSi = finalCtrlAdm === 'sí' || finalCtrlAdm === 'si' || finalCtrlAdm === 's' 
                || finalCtrlAdm === 'true' || finalCtrlAdm === '1' || finalCtrlAdm === 'yes';
            const isCtrlAdmNo = finalCtrlAdm === 'no' || finalCtrlAdm === 'n' || finalCtrlAdm === 'false' || finalCtrlAdm === '0';
            const obsHasAltaAdm = (observaciones || alta.observaciones || '').toLowerCase().includes('alta adm');

            // ── Lógica de Estado Efectivo ──
            // 1. Si el operador asignó un estado manualmente (incluyendo 'Alta Adm' manual con fecha_alta_adm, 'Suspendida', 'En auditoría', 'Prórroga', etc.),
            //    ese estado manual TIENE PRIORIDAD y no debe ser pisado por SALUS mientras no haya sincronizado.
            // 2. Si el estado en DB es 'Alta Adm' sin fecha_alta_adm (autodetectado) y SALUS indica explícitamente que no tiene alta (isCtrlAdmNo), se revierte.
            // 3. Si no tiene estado manual (o es null), se autodetecta 'Alta Adm' desde SALUS (Control ADM = Sí o mención en observaciones sin cancelación).
            let effectiveEstado = alta.estado;
            if (effectiveEstado === 'Alta Adm' && isCtrlAdmNo && !alta.fecha_alta_adm) {
                effectiveEstado = isParticular ? 'Particular' : 'Vacío';
            } else if (!effectiveEstado) {
                if (isCtrlAdmSi || (!isCtrlAdmNo && obsHasAltaAdm)) {
                    effectiveEstado = 'Alta Adm';
                } else if (isParticular) {
                    effectiveEstado = 'Particular';
                } else {
                    effectiveEstado = 'Vacío';
                }
            }
            // Responsable: manual override tiene prioridad sobre auto-match
            const autoResp = asignacion?.responsable || '';
            const finalResp = alta.responsable_override || autoResp;

            // Obtener las admisiones hermanas (diferente fecha_ingreso) — objetos completos
            const siblingAdmissions = hasSiblingInternaciones
                ? (patientMap.get(pacKey) || [])
                    .filter(a => a.id !== alta.id && a.fecha_ingreso !== alta.fecha_ingreso)
                : null;
            const siblingAdmissionNumbers = siblingAdmissions ? siblingAdmissions.map(a => a.numero_admision) : null;

            // Detectar "Cruza Mes": internación que trasciende el mes seleccionado
            // Caso: ingreso antes del fin del mes seleccionado, pero alta es nula o posterior al mes
            const [selY, selM] = selectedMonth.split('-').map(Number);
            const lastDayOfMonth = new Date(selY, selM, 0).getDate();
            const mesEnd = `${selectedMonth}-${String(lastDayOfMonth).padStart(2, '0')}`;
            const mesStart = `${selectedMonth}-01`;
            const cruzaMes = alta.fecha_ingreso && alta.fecha_ingreso < mesStart && (!alta.fecha_alta || alta.fecha_alta >= mesStart);
            const cruzaMesFechaCierre = cruzaMes ? alta.fecha_ingreso.substring(0, 7) : null; // mes del ingreso
            // Fecha sugerida de cierre: último día del mes anterior al seleccionado
            const prevMonth = selM === 1 ? 12 : selM - 1;
            const prevYear = selM === 1 ? selY - 1 : selY;
            const lastDayPrevMonth = new Date(prevYear, prevMonth, 0).getDate();
            const fechaCierreSugerida = cruzaMes ? `${prevYear}-${String(prevMonth).padStart(2, '0')}-${String(lastDayPrevMonth).padStart(2, '0')}` : null;

            return { 
                ...alta, 
                _effectiveEstado: effectiveEstado, 
                _responsable: finalResp, 
                _autoResponsable: autoResp, 
                _isDevueltaFac: isDevueltaFac, 
                _isFacturada: isFacturada,
                _isDuplicate: isDuplicate, 
                _duplicateAdmissions: duplicateAdmissions,
                _isLatestAdmission: isLatestAdmission, 
                _isObsoleteAdmission: isObsoleteAdmission,
                _duplicateCount: isDuplicate ? dupInfo.count : 0,
                _mergedAdmissions: mergedAdmissions,
                _hasSiblingInternaciones: hasSiblingInternaciones,
                _siblingAdmissions: siblingAdmissions,
                _siblingAdmissionNumbers: siblingAdmissionNumbers,
                _cruzaMes: cruzaMes,
                _fechaCierreSugerida: fechaCierreSugerida,
                doctor, proceso, cliente: clienteNormalized // Normalizado a 042 - PARTICULARES
            };
        });

        // Ocultar solo admisiones obsoletas de MISMA fecha (fusionadas)
        // Las de fecha diferente se muestran como filas independientes
        // Excluir también las fichas "cruza mes" (ingreso fuera del mes seleccionado), salvo cuando hay búsqueda activa
        const hasSearch = debouncedSearch && debouncedSearch.trim().length >= 2;
        return result.filter(a => !a._isObsoleteAdmission && (!a._cruzaMes || hasSearch));
    }, [altas, criterios, selectedMonth, debouncedSearch]);

    // ── Internaciones prolongadas (del mes seleccionado, sin alta y sin corte ya creado al mes siguiente) — para banner y corte ──
    const prolongadasAltas = useMemo(() => {
        const [selY, selM] = selectedMonth.split('-').map(Number);
        const lastDay = new Date(selY, selM, 0).getDate();
        const mesStart = `${selectedMonth}-01`;
        const mesEnd = `${selectedMonth}-${String(lastDay).padStart(2, '0')}`;
        const nextY = selM === 12 ? selY + 1 : selY;
        const nextM = selM === 12 ? 1 : selM + 1;
        const nextMonthStart = `${nextY}-${String(nextM).padStart(2, '0')}-01`;

        // Identificar bases que YA tienen un corte -P* creado a partir del mes siguiente
        const basesConCorteSiguiente = new Set();
        const parentConAltaMap = new Map();
        for (const row of altas) {
            const num = String(row.numero_admision || '').trim();
            const isProrroga = /-P\d+$/i.test(num);
            const cleanBase = num.replace(/-P\d*$/i, '');
            const fIng = row.fecha_ingreso ? String(row.fecha_ingreso).split('T')[0] : null;
            const fAlta = row.fecha_alta ? String(row.fecha_alta).split('T')[0] : null;
            if (isProrroga && fIng && fIng >= nextMonthStart) {
                basesConCorteSiguiente.add(cleanBase);
            }
            if (!isProrroga && fAlta) {
                parentConAltaMap.set(cleanBase, fAlta);
            }
        }

        return altas.filter(a => {
            const num = String(a.numero_admision || '').trim();
            const cleanBase = num.replace(/-P\d*$/i, '');
            const fIng = a.fecha_ingreso ? String(a.fecha_ingreso).split('T')[0] : null;
            const fAlta = a.fecha_alta ? String(a.fecha_alta).split('T')[0] : null;
            if (!fIng || fIng < mesStart || fIng > mesEnd) return false;
            if (fAlta) return false;
            if (a.estado === 'Suspendida' || a.estado === 'Alta Adm. Parcial') return false;
            if (basesConCorteSiguiente.has(cleanBase)) return false;
            // Si el padre ya tiene fecha de alta dentro o antes de fin de mes, no es prolongada sin alta
            const pAlta = parentConAltaMap.get(cleanBase);
            if (pAlta && pAlta <= mesEnd) return false;
            return true;
        });
    }, [altas, selectedMonth]);

    // ── Permiso para editar responsable (disponible para todo usuario de admisión, no solo jcorrea) ──
    const canEditResponsable = useMemo(() => {
        return !isReadOnly;
    }, [isReadOnly]);

    // ── Lista única de responsables (de criterios de asignación + usuario actual) ──
    const allResponsables = useMemo(() => {
        const set = new Set();
        criterios.forEach(c => {
            if (c.responsable) set.add(c.responsable.trim().toUpperCase());
        });
        if (currentUser?.nombre) {
            const first = currentUser.nombre.split(' ')[0].trim().toUpperCase();
            if (first) set.add(first);
        }
        if (currentUser?.usuario) {
            const u = currentUser.usuario.trim().toUpperCase();
            if (u) set.add(u);
        }
        return [...set].sort();
    }, [criterios, currentUser]);

    // ── KPIs (calculados ANTES del filtro de pill para mostrar conteos globales) ──
    const localStats = useMemo(() => {
        const s = {};
        for (const key of Object.keys(ALTA_ESTADOS)) s[key] = 0;
        allProcessedAltas.forEach(a => {
            if (a._effectiveEstado && s[a._effectiveEstado] !== undefined) s[a._effectiveEstado]++;
        });
        s._total = allProcessedAltas.length;
        return s;
    }, [allProcessedAltas]);
    const total = localStats._total || 0;

    // Contar fichas devueltas a Recepción
    const devueltasRecCount = useMemo(() => {
        return allProcessedAltas.filter(a => a.ficha_estado === 'devuelta_a_recepcion').length;
    }, [allProcessedAltas]);

    // Aplicar filtro de pill (estado) y filtro de responsable — frontend
    const preFilteredAltas = useMemo(() => {
        let result = allProcessedAltas;
        if (filterEstado === 'devuelta_a_recepcion') {
            result = result.filter(a => a.ficha_estado === 'devuelta_a_recepcion');
        } else if (filterEstado && filterEstado !== 'all') {
            result = result.filter(a => a._effectiveEstado === filterEstado);
        }
        if (filterResponsable && filterResponsable !== 'all') {
            if (filterResponsable === 'unassigned') {
                result = result.filter(a => !a._responsable || a._responsable === '—' || a._responsable.trim() === '');
            } else {
                result = result.filter(a => (a._responsable || '').trim().toUpperCase() === filterResponsable.trim().toUpperCase());
            }
        }
        return result;
    }, [allProcessedAltas, filterEstado, filterResponsable]);

    // Extraer valores únicos por columna — desde preFilteredAltas (SIN filtros de columna)
    // para que los dropdowns no se reduzcan al aplicar filtros
    const uniqueValues = useMemo(() => {
        const cols = {
            estado: new Set(),
            cliente: new Set(),
            especialidad: new Set(),
            doctor: new Set(),
            responsable: new Set(),
        };
        preFilteredAltas.forEach(a => {
            const ecfg = ALTA_ESTADOS[a._effectiveEstado];
            if (ecfg) cols.estado.add(ecfg.label);
            else cols.estado.add('Vacío');
            if (a.cliente) cols.cliente.add(a.cliente);
            if (a.especialidad) cols.especialidad.add(a.especialidad);
            if (a.doctor) cols.doctor.add(a.doctor);
            if (a._responsable) cols.responsable.add(a._responsable);
        });
        return Object.fromEntries(Object.entries(cols).map(([k, v]) => [k, [...v].sort()]));
    }, [preFilteredAltas]);

    // Aplicar filtros de columna
    const filteredAltas = useMemo(() => {
        return preFilteredAltas.filter(a => {
            if (columnFilters.estado) {
                const ecfg = ALTA_ESTADOS[a._effectiveEstado];
                const label = ecfg ? ecfg.label : 'Vacío';
                if (!columnFilters.estado.has(label)) return false;
            }
            if (columnFilters.cliente && !columnFilters.cliente.has(a.cliente)) return false;
            if (columnFilters.especialidad && !columnFilters.especialidad.has(a.especialidad)) return false;
            if (columnFilters.doctor && !columnFilters.doctor.has(a.doctor)) return false;
            if (columnFilters.responsable && !columnFilters.responsable.has(a._responsable)) return false;
            return true;
        });
    }, [preFilteredAltas, columnFilters]);

    // ── Ordenamiento por fecha ingreso ──
    const sortedAltas = useMemo(() => {
        const sorted = [...filteredAltas];
        sorted.sort((a, b) => {
            const dateA = a.fecha_ingreso || '';
            const dateB = b.fecha_ingreso || '';
            return ingresoSort === 'asc'
                ? dateA.localeCompare(dateB)
                : dateB.localeCompare(dateA);
        });
        return sorted;
    }, [filteredAltas, ingresoSort]);

    const activeFilterCount = Object.keys(columnFilters).length;

    // ── Paginación dinámicas con pageSize ──
    const totalPages = Math.max(1, Math.ceil(sortedAltas.length / pageSize));
    const paginatedAltas = useMemo(() => {
        if (debouncedSearch) return sortedAltas;
        const start = (currentPage - 1) * pageSize;
        return sortedAltas.slice(start, start + pageSize);
    }, [sortedAltas, currentPage, pageSize, debouncedSearch]);
    const paginationStart = (currentPage - 1) * pageSize + 1;
    const paginationEnd = Math.min(currentPage * pageSize, sortedAltas.length);

    // Generar números de página para la barra
    const getPageNumbers = () => {
        const pages = [];
        if (totalPages <= 7) {
            for (let i = 1; i <= totalPages; i++) pages.push(i);
        } else {
            pages.push(1);
            if (currentPage > 3) pages.push('...');
            const start = Math.max(2, currentPage - 1);
            const end = Math.min(totalPages - 1, currentPage + 1);
            for (let i = start; i <= end; i++) pages.push(i);
            if (currentPage < totalPages - 2) pages.push('...');
            pages.push(totalPages);
        }
        return pages;
    };

    // ── Exportar a Excel (.xlsx nativo) ──
    const exportToExcel = () => {
        try {
            const rows = sortedAltas.map(a => {
                const ecfg = ALTA_ESTADOS[a._effectiveEstado];
                let estadoFacturacion = 'Pendiente';
                if (a._isDevueltaFac) estadoFacturacion = 'Devuelta FAC';
                else if (a._isFacturada) estadoFacturacion = a.facturado_por ? `Facturada (${a.facturado_por})` : 'Facturada';
                else if (a.traspaso_id) estadoFacturacion = 'Traspasada a FAC';
                else if (a.en_carrito_traspaso) estadoFacturacion = 'En Carrito';

                return {
                    'Estado': ecfg?.label || 'Vacío / Sin Estado',
                    'Paciente': a.paciente || '',
                    'DNI': a.numero_documento || '',
                    'N° Admisión': a.numero_admision ? a.numero_admision.replace(/-P\d*$/i, '') : '',
                    'Obra Social': a.cliente || '',
                    'Especialidad': a.especialidad || '',
                    'Médico': a.doctor || '',
                    'Ingreso': a.fecha_ingreso ? formatDate(a.fecha_ingreso) : '',
                    'Alta': a.fecha_alta ? formatDate(a.fecha_alta) : 'Internado',
                    'Responsable': a._responsable || 'Sin Asignar',
                    'Facturación': estadoFacturacion,
                    'Proceso': a.proceso || '',
                    'Notas': (a.notas_internas || '').replace(/[\n\r]+/g, ' '),
                };
            });

            const ws = XLSX.utils.json_to_sheet(rows);
            ws['!cols'] = [
                { wch: 18 }, // Estado
                { wch: 32 }, // Paciente
                { wch: 12 }, // DNI
                { wch: 14 }, // N° Admisión
                { wch: 28 }, // Obra Social
                { wch: 22 }, // Especialidad
                { wch: 28 }, // Médico
                { wch: 12 }, // Ingreso
                { wch: 12 }, // Alta
                { wch: 16 }, // Responsable
                { wch: 22 }, // Facturación
                { wch: 18 }, // Proceso
                { wch: 40 }, // Notas
            ];
            const wb = XLSX.utils.book_new();
            XLSX.utils.book_append_sheet(wb, ws, 'Control_Altas');
            const today = new Date().toISOString().split('T')[0];
            const periodTag = selectedMonth ? `${selectedMonth}_${today}` : today;
            XLSX.writeFile(wb, `Control_Altas_Administrativas_${periodTag}.xlsx`);
            addToast?.(`📊 Excel (.xlsx) exportado: ${sortedAltas.length} registros`, 'success');
        } catch (err) {
            console.error('Error exportando Excel de Altas:', err);
            addToast?.(`Error al exportar Excel: ${err.message}`, 'error');
        }
    };

    // ── Exportar a PDF (abre diálogo de impresión del navegador) ──
    const exportToPDF = () => {
        const today = new Date().toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric' });
        const rows = sortedAltas.map(a => {
            const ecfg = ALTA_ESTADOS[a._effectiveEstado];
            return `<tr>
                <td style="padding:4px 8px;border:1px solid #e2e8f0;font-size:11px;font-weight:600;color:${ecfg?.color || '#666'}">${ecfg?.label || '—'}</td>
                <td style="padding:4px 8px;border:1px solid #e2e8f0;font-size:11px;font-weight:600">${a.paciente || '—'}</td>
                <td style="padding:4px 8px;border:1px solid #e2e8f0;font-size:11px">${a.cliente || '—'}</td>
                <td style="padding:4px 8px;border:1px solid #e2e8f0;font-size:11px">${a.especialidad || '—'}</td>
                <td style="padding:4px 8px;border:1px solid #e2e8f0;font-size:11px">${a.doctor || '—'}</td>
                <td style="padding:4px 8px;border:1px solid #e2e8f0;font-size:11px;font-family:monospace">${formatDate(a.fecha_ingreso)}</td>
                <td style="padding:4px 8px;border:1px solid #e2e8f0;font-size:11px;font-family:monospace;font-weight:600">${a.fecha_alta ? formatDate(a.fecha_alta) : 'Internado'}</td>
                <td style="padding:4px 8px;border:1px solid #e2e8f0;font-size:11px;font-weight:600;color:#1E40AF">${a._responsable || '—'}</td>
            </tr>`;
        }).join('');

        // KPI summary for PDF
        const kpiHtml = Object.entries(ALTA_ESTADOS).map(([key, cfg]) => {
            const count = localStats[key] || 0;
            return `<span style="display:inline-flex;align-items:center;gap:4px;padding:3px 10px;border-radius:20px;background:${cfg.bg};color:${cfg.color};font-size:11px;font-weight:700;border:1px solid ${cfg.color}25">${cfg.icon} ${cfg.label}: ${count}</span>`;
        }).join(' ');

        const html = `<!DOCTYPE html>
        <html><head><meta charset="utf-8"><title>Altas Administrativas — ${today}</title>
        <style>
            @page { size: landscape; margin: 12mm; }
            body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; color: #1f2937; }
            table { border-collapse: collapse; width: 100%; }
            th { padding: 6px 8px; background: #f1f5f9; border: 1px solid #e2e8f0; font-size: 11px; font-weight: 700; text-align: left; color: #374151; }
            tr:nth-child(even) td { background: #f9fafb; }
        </style></head><body>
            <div style="display:flex;align-items:center;gap:12px;margin-bottom:16px">
                <div style="font-size:20px;font-weight:800;color:#1f2937">📋 Control de Altas Administrativas</div>
                <div style="margin-left:auto;font-size:12px;color:#6b7280">${today} — ${sortedAltas.length} registros</div>
            </div>
            <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:14px">
                <span style="padding:3px 10px;border-radius:20px;background:#1F2937;color:#fff;font-size:11px;font-weight:700">Total: ${total}</span>
                ${kpiHtml}
            </div>
            <table>
                <thead><tr>
                    <th>Estado</th><th>Paciente</th><th>Obra Social</th><th>Especialidad</th><th>Médico</th><th>Ingreso</th><th>Alta</th><th>Responsable</th>
                </tr></thead>
                <tbody>${rows}</tbody>
            </table>
            <div style="margin-top:20px;font-size:10px;color:#9ca3af;text-align:center;">Sanatorio Argentino — Sistema ADM-QUI — Generado el ${today}</div>
        </body></html>`;

        const printWin = window.open('', '_blank', 'width=1200,height=800');
        if (printWin && printWin.document) {
            printWin.document.write(html);
            printWin.document.close();
            setTimeout(() => { try { printWin.focus(); printWin.print(); } catch (_) {} }, 400);
        } else {
            const iframe = document.createElement('iframe');
            iframe.style.position = 'fixed';
            iframe.style.right = '0';
            iframe.style.bottom = '0';
            iframe.style.width = '0';
            iframe.style.height = '0';
            iframe.style.border = '0';
            document.body.appendChild(iframe);
            const doc = iframe.contentWindow?.document;
            if (doc) {
                doc.open();
                doc.write(html);
                doc.close();
                setTimeout(() => {
                    try {
                        iframe.contentWindow.focus();
                        iframe.contentWindow.print();
                    } finally {
                        setTimeout(() => {
                            if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
                        }, 1500);
                    }
                }, 400);
            } else {
                document.body.removeChild(iframe);
                addToast?.('El navegador bloqueó la impresión. Habilitá ventanas emergentes para este sitio.', 'warning');
            }
        }
    };

    // ── FilterHeader Component ──
    const FilterHeader = ({ label, col, width }) => {
        const isActive = !!columnFilters[col];
        const isOpen = activeFilterCol === col;
        const values = uniqueValues[col] || [];
        const filtered = filterSearch
            ? values.filter(v => v.toLowerCase().includes(filterSearch.toLowerCase()))
            : values;

        return (
            <th className="cart__th" style={{ width, position: 'relative', userSelect: 'none' }}>
                <div
                    style={{ display: 'flex', alignItems: 'center', gap: '4px', cursor: 'pointer' }}
                    onClick={(e) => {
                        e.stopPropagation();
                        toggleColumnFilter(col, e);
                    }}
                >
                    {label}
                    <ListFilter size={12} style={{
                        color: isActive ? '#4F46E5' : 'var(--neutral-300)',
                        transition: 'color 0.15s',
                        flexShrink: 0,
                    }} />
                    {isActive && (
                        <span style={{
                            width: '6px', height: '6px', borderRadius: '50%',
                            background: '#4F46E5', flexShrink: 0,
                        }} />
                    )}
                </div>

                {isOpen && filterAnchorRect && createPortal(
                    <>
                        <div
                            onClick={(e) => {
                                e.stopPropagation();
                                setActiveFilterCol(null);
                                setFilterAnchorRect(null);
                            }}
                            style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, zIndex: 9998 }}
                        />
                        <div
                            onClick={e => e.stopPropagation()}
                            style={{
                                position: 'fixed',
                                top: (filterAnchorRect.bottom + 320 > window.innerHeight)
                                    ? Math.max(8, filterAnchorRect.top - 310)
                                    : filterAnchorRect.bottom + 4,
                                left: Math.max(10, Math.min(filterAnchorRect.left, window.innerWidth - 270)),
                                zIndex: 9999,
                                minWidth: '220px', maxWidth: '280px',
                                background: '#fff', borderRadius: '10px',
                                boxShadow: '0 12px 36px rgba(0,0,0,0.18), 0 0 0 1px rgba(0,0,0,0.08)',
                                padding: '10px', animation: 'fadeIn 0.15s ease-out',
                            }}
                        >
                            {/* Search dentro del filtro */}
                            <div style={{ position: 'relative', marginBottom: '6px' }}>
                                <Search size={12} style={{ position: 'absolute', left: '8px', top: '50%', transform: 'translateY(-50%)', color: 'var(--neutral-400)' }} />
                                <input
                                    type="text"
                                    placeholder="Buscar..."
                                    value={filterSearch}
                                    onChange={e => setFilterSearch(e.target.value)}
                                    onClick={e => e.stopPropagation()}
                                    style={{
                                        width: '100%', padding: '5px 8px 5px 26px',
                                        border: '1px solid var(--neutral-200)', borderRadius: '6px',
                                        fontSize: '0.72rem', outline: 'none',
                                        boxSizing: 'border-box'
                                    }}
                                    autoFocus
                                />
                            </div>
                            {/* Botones rápidos */}
                            <div style={{ display: 'flex', gap: '4px', marginBottom: '6px' }}>
                                <button
                                    onClick={e => { e.stopPropagation(); setFilterValues(col, new Set(filtered)); }}
                                    style={{
                                        flex: 1, padding: '4px', borderRadius: '4px',
                                        border: '1px solid var(--neutral-200)', background: '#F9FAFB',
                                        fontSize: '0.68rem', fontWeight: 700, cursor: 'pointer',
                                        color: 'var(--neutral-600)',
                                    }}
                                >Todos</button>
                                <button
                                    onClick={e => { e.stopPropagation(); clearColumnFilter(col); }}
                                    style={{
                                        flex: 1, padding: '4px', borderRadius: '4px',
                                        border: '1px solid var(--neutral-200)', background: '#F9FAFB',
                                        fontSize: '0.68rem', fontWeight: 700, cursor: 'pointer',
                                        color: '#DC2626',
                                    }}
                                >Limpiar</button>
                            </div>
                            {/* Lista de valores */}
                            <div style={{ maxHeight: '220px', overflowY: 'auto' }}>
                                {filtered.length === 0 ? (
                                    <div style={{ padding: '10px', textAlign: 'center', fontSize: '0.72rem', color: 'var(--neutral-400)' }}>Sin valores</div>
                                ) : filtered.map(val => {
                                    const checked = columnFilters[col] ? columnFilters[col].has(val) : false;
                                    return (
                                        <label
                                            key={val}
                                            onClick={e => e.stopPropagation()}
                                            style={{
                                                display: 'flex', alignItems: 'center', gap: '6px',
                                                padding: '4px 6px', borderRadius: '4px',
                                                cursor: 'pointer', fontSize: '0.73rem', fontWeight: 500,
                                                color: 'var(--neutral-700)', transition: 'background 0.1s',
                                            }}
                                            onMouseOver={e => e.currentTarget.style.background = '#F3F4F6'}
                                            onMouseOut={e => e.currentTarget.style.background = 'transparent'}
                                        >
                                            <input
                                                type="checkbox"
                                                checked={checked}
                                                onChange={() => toggleFilterValue(col, val)}
                                                style={{ width: '14px', height: '14px', accentColor: '#4F46E5', cursor: 'pointer' }}
                                            />
                                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{val}</span>
                                        </label>
                                    );
                                })}
                            </div>
                        </div>
                    </>,
                    document.body
                )}
            </th>
        );
    };

    // ════════════════════════════════════════════════
    // RENDER
    // ════════════════════════════════════════════════
    return (
        <div className="content no-print" style={{ padding: 'var(--space-5)', display: 'flex', flexDirection: 'column', gap: 'var(--space-4)', overflow: 'auto' }}>
            
            {/* ── Circuito de fichas: paso 2 ── */}
            <CircuitoFichasBanner step={2} />

            {/* ── Header ── */}
            <div style={{
                background: '#FFFFFF',
                borderRadius: '16px',
                padding: '14px 20px',
                border: '1px solid #E2E8F0',
                boxShadow: '0 2px 10px rgba(15, 23, 42, 0.04)',
                display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                flexWrap: 'wrap', gap: '12px',
                position: 'relative', flexShrink: 0
            }}>
                <div>
                    <h2 style={{ 
                        margin: 0, fontSize: '1.35rem', fontWeight: 800,
                        color: 'var(--neutral-800)', letterSpacing: '-0.3px',
                        display: 'flex', alignItems: 'center', gap: '10px',
                    }}>
                        <div style={{
                            width: '36px', height: '36px', borderRadius: '10px',
                            background: 'linear-gradient(135deg, #6366F1, #4F46E5)',
                            display: 'flex', alignItems: 'center', justifyContent: 'center',
                            color: '#fff', fontSize: '1rem',
                        }}>📋</div>
                        2. Control de Altas Administrativas
                    </h2>
                    <p style={{ margin: '4px 0 0', fontSize: '0.8rem', color: 'var(--neutral-400)' }}>
                        Gestión del proceso de alta hospitalaria — {total} registros
                    </p>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        <button onClick={handleCheckCorte}
                            title="Corte de Mes (Internaciones Prolongadas Neo/UCI)"
                            style={{
                                display: 'flex', alignItems: 'center', gap: '6px',
                                padding: '8px 14px', borderRadius: '8px',
                                background: '#F0FDFA', color: '#0F766E',
                                border: '1px solid #14B8A6', cursor: 'pointer',
                                fontSize: '0.8rem', fontWeight: 600,
                            }}>
                            <Scissors size={14} /> Corte de Mes (Neo/UCI)
                        </button>
                        <SalusSyncButton onComplete={loadData} addToast={addToast} />
                        {/* Export buttons */}
                        <button
                            onClick={exportToExcel}
                            disabled={loading || sortedAltas.length === 0}
                            title="Exportar tabla actual a Excel (.xlsx)"
                            style={{
                                display: 'inline-flex', alignItems: 'center', gap: '5px',
                                padding: '8px 14px', borderRadius: '10px',
                                background: '#ECFDF5', color: '#047857',
                                border: '1.5px solid #10B981',
                                fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer',
                                transition: 'all 0.2s',
                                opacity: sortedAltas.length === 0 ? 0.4 : 1,
                                boxShadow: '0 1px 2px rgba(16, 185, 129, 0.12)',
                            }}
                            onMouseOver={e => { e.currentTarget.style.background = '#D1FAE5'; e.currentTarget.style.borderColor = '#059669'; }}
                            onMouseOut={e => { e.currentTarget.style.background = '#ECFDF5'; e.currentTarget.style.borderColor = '#10B981'; }}
                        >
                            <FileDown size={14} />
                            Exportar Excel
                        </button>
                        <button
                            onClick={exportToPDF}
                            disabled={loading || sortedAltas.length === 0}
                            title="Exportar a PDF"
                            style={{
                                display: 'inline-flex', alignItems: 'center', gap: '5px',
                                padding: '8px 12px', borderRadius: '10px',
                                background: '#fff', color: '#DC2626',
                                border: '1px solid #DC262630',
                                fontSize: '0.76rem', fontWeight: 600, cursor: 'pointer',
                                transition: 'all 0.2s',
                                opacity: sortedAltas.length === 0 ? 0.4 : 1,
                            }}
                            onMouseOver={e => { e.currentTarget.style.background = '#FEF2F2'; e.currentTarget.style.borderColor = '#DC2626'; }}
                            onMouseOut={e => { e.currentTarget.style.background = '#fff'; e.currentTarget.style.borderColor = '#DC262630'; }}
                        >
                            <Download size={14} />
                            PDF
                        </button>
                    </div>

                    {/* Ilustración Dr. Beto (Administración) */}
                    <div style={{
                        display: 'flex',
                        alignItems: 'flex-end',
                        justifyContent: 'center',
                        marginBottom: '-14px',
                        marginTop: '-8px',
                        marginRight: '2px',
                        pointerEvents: 'none',
                        userSelect: 'none'
                    }}>
                        <img
                            src="/administracion-beto.png"
                            alt="Dr. Beto - Administración"
                            style={{
                                height: '86px',
                                width: 'auto',
                                objectFit: 'contain',
                                objectPosition: 'bottom center',
                                display: 'block',
                                filter: 'drop-shadow(0 4px 10px rgba(15, 41, 66, 0.14))'
                            }}
                        />
                    </div>
                </div>
            </div>

            {/* ── Tab Toggle ── */}
            <div style={{
                display: 'flex', gap: '4px', padding: '4px',
                background: '#F3F4F6', borderRadius: '12px', width: 'fit-content',
            }}>
                {[
                    { key: 'tabla', label: '📋 Tabla', icon: null },
                    { key: 'carrito', label: '📦 Carrito', icon: null, badge: carritoItems.length },
                    { key: 'historial', label: '📄 Historial', icon: null },
                    { key: 'metricas', label: '📊 Métricas BI', icon: null },
                    { key: 'garantias', label: '🛡️ Garantías', icon: null },
                ].map(tab => (
                    <button
                        key={tab.key}
                        onClick={() => setActiveTab(tab.key)}
                        style={{
                            display: 'flex', alignItems: 'center', gap: '6px',
                            padding: '8px 18px', borderRadius: '8px',
                            background: activeTab === tab.key ? '#fff' : 'transparent',
                            color: activeTab === tab.key ? '#1F2937' : '#6B7280',
                            border: 'none', cursor: 'pointer',
                            fontSize: '0.8rem', fontWeight: activeTab === tab.key ? 700 : 500,
                            boxShadow: activeTab === tab.key ? '0 1px 3px rgba(0,0,0,0.08)' : 'none',
                            transition: 'all 0.2s',
                        }}
                    >
                        {tab.label}
                        {tab.badge > 0 && (
                            <span style={{
                                background: '#6366F1', color: '#fff', padding: '1px 7px',
                                borderRadius: '10px', fontSize: '0.65rem', fontWeight: 800,
                            }}>{tab.badge}</span>
                        )}
                    </button>
                ))}
            </div>

            {activeTab === 'metricas' ? (
                <AltasMetricsPanel key={selectedMonth} altas={allProcessedAltas} />
            ) : activeTab === 'garantias' ? (
                /* ── GARANTÍAS TAB ── */
                <div className="animate-fade-in" style={{ marginTop: '16px' }}>
                    <GarantiasPanel 
                        addToast={addToast} 
                        currentUser={currentUser} 
                        garantiasData={preFilteredAltas} 
                        onRefresh={loadData}
                    />
                </div>
            ) : activeTab === 'carrito' ? (
                /* ══════ CARRITO TAB ══════ */
                <div className="animate-fade-in">
                    {carritoLoading ? (
                        <div style={{ display: 'flex', justifyContent: 'center', padding: '40px' }}>
                            <Loader2 size={28} className="spin" style={{ color: '#6366F1' }} />
                        </div>
                    ) : carritoItems.length === 0 ? (
                        <div style={{ textAlign: 'center', padding: '60px 0', color: 'var(--neutral-400)' }}>
                            <ShoppingCart size={48} strokeWidth={1.2} />
                            <h3 style={{ margin: '12px 0 4px' }}>Carrito vacío</h3>
                            <p style={{ fontSize: '0.85rem' }}>Seleccioná fichas con estado "Alta Adm" en la pestaña Tabla y envialas al carrito.</p>
                        </div>
                    ) : (
                        <>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
                                    <div style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--neutral-600)' }}>
                                        <ShoppingCart size={16} style={{ verticalAlign: 'middle', marginRight: '6px' }} />
                                        {carritoItems.length} ficha{carritoItems.length !== 1 ? 's' : ''} en el carrito
                                    </div>
                                    <input 
                                        type="text"
                                        placeholder="🔍 Buscar paciente, doctor u OS..."
                                        value={carritoSearch}
                                        onChange={e => setCarritoSearch(e.target.value)}
                                        style={{ padding: '6px 12px', borderRadius: '8px', border: '1px solid var(--neutral-300)', fontSize: '0.8rem', width: '250px' }}
                                    />
                                </div>
                                <button onClick={() => {
                                    if (selectedCartIds.length === 0) {
                                        addToast?.('Seleccioná al menos una ficha para traspasar', 'warning');
                                        return;
                                    }
                                    const selectedItems = carritoItems.filter(a => selectedCartIds.includes(a.id));
                                    const vaciasInSelection = selectedItems.filter(a => isAltaRowEstadoVacio(a));
                                    if (vaciasInSelection.length > 0) {
                                        addToast?.(`No se puede generar traspaso con ${vaciasInSelection.length} ficha(s) en estado "Vacío". Asignales un estado válido primero.`, 'warning');
                                        return;
                                    }
                                    setShowTraspasoModal(true);
                                }}
                                    style={{
                                        display: 'flex', alignItems: 'center', gap: '6px',
                                        padding: '10px 20px', borderRadius: '10px',
                                        background: 'linear-gradient(135deg, #6366F1, #4F46E5)',
                                        color: '#fff', border: 'none', cursor: selectedCartIds.length === 0 ? 'not-allowed' : 'pointer',
                                        fontSize: '0.82rem', fontWeight: 700,
                                        boxShadow: '0 2px 8px rgba(99,102,241,0.3)',
                                        opacity: selectedCartIds.length === 0 ? 0.6 : 1,
                                    }}>
                                    <Printer size={16} /> Generar Constancia ({selectedCartIds.length})
                                </button>
                            </div>
                            <div style={{ borderRadius: '12px', border: '1px solid var(--neutral-200)', overflow: 'hidden' }}>
                                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem' }}>
                                    <thead>
                                        <tr style={{ background: 'var(--neutral-50)' }}>
                                            <th className="cart__th" style={{ width: '40px', textAlign: 'center' }}>
                                                <input 
                                                    type="checkbox"
                                                    checked={(() => {
                                                        const validCart = filteredCarrito.filter(a => !isAltaRowEstadoVacio(a));
                                                        return validCart.length > 0 && validCart.every(a => selectedCartIds.includes(a.id));
                                                    })()}
                                                    onChange={(e) => {
                                                        if (e.target.checked) {
                                                            const validIds = filteredCarrito.filter(a => !isAltaRowEstadoVacio(a)).map(a => a.id);
                                                            setSelectedCartIds(validIds);
                                                        } else {
                                                            setSelectedCartIds([]);
                                                        }
                                                    }}
                                                    style={{ cursor: 'pointer' }}
                                                />
                                            </th>
                                            <th className="cart__th">Estado</th>
                                            <th className="cart__th">N° Adm</th>
                                            <th className="cart__th">Paciente</th>
                                            <th className="cart__th">Obra Social</th>
                                            <th className="cart__th">Médico</th>
                                            <th className="cart__th">Enviado por</th>
                                            <th className="cart__th">Ingreso</th>
                                            <th className="cart__th">Alta</th>
                                            <th className="cart__th" style={{ width: '40px' }}></th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {filteredCarrito.map(a => {
                                            const effEst = resolveEffectiveAltaEstado(a);
                                            const isVacia = !effEst || effEst === 'Vacío';
                                            const estCfg = ALTA_ESTADOS[effEst] || ALTA_ESTADOS['Vacío'];
                                            return (
                                            <tr key={a.id} style={{ borderBottom: '1px solid var(--neutral-100)', background: isVacia ? '#FFF5F5' : (selectedCartIds.includes(a.id) ? '#EEF2FF' : 'transparent') }}>
                                                <td style={{ padding: '8px 10px', textAlign: 'center' }}>
                                                    <input 
                                                        type="checkbox"
                                                        checked={selectedCartIds.includes(a.id)}
                                                        disabled={isVacia}
                                                        title={isVacia ? 'No se puede traspasar una ficha con estado "Vacío"' : 'Seleccionar para constancia de traspaso'}
                                                        onChange={(e) => {
                                                            if (isVacia) {
                                                                addToast?.('No se puede seleccionar para traspaso una ficha con estado "Vacío".', 'warning');
                                                                return;
                                                            }
                                                            if (e.target.checked) setSelectedCartIds(prev => [...prev, a.id]);
                                                            else setSelectedCartIds(prev => prev.filter(id => id !== a.id));
                                                        }}
                                                        style={{ cursor: isVacia ? 'not-allowed' : 'pointer', opacity: isVacia ? 0.35 : 1 }}
                                                    />
                                                </td>
                                                <td style={{ padding: '8px 10px' }}>
                                                    <span style={{
                                                        display: 'inline-flex', alignItems: 'center', gap: '4px',
                                                        padding: '3px 9px', borderRadius: '999px',
                                                        fontSize: '0.7rem', fontWeight: 700,
                                                        background: isVacia ? '#FEE2E2' : estCfg.bg,
                                                        color: isVacia ? '#DC2626' : estCfg.color,
                                                        border: `1px solid ${isVacia ? '#FECACA' : `${estCfg.color}25`}`,
                                                        whiteSpace: 'nowrap'
                                                    }}>
                                                        {isVacia ? '⚠️ Vacío (Bloqueado)' : `${estCfg.icon} ${estCfg.label}`}
                                                    </span>
                                                </td>
                                                <td style={{ padding: '8px 10px' }}>
                                                    <span style={{ fontFamily: 'monospace', fontSize: '0.75rem', fontWeight: 600, padding: '2px 6px', borderRadius: '4px', background: '#EEF2FF', color: '#4338CA' }}>{a.numero_admision}</span>
                                                </td>
                                                <td style={{ padding: '8px 10px', fontWeight: 600 }}>{a.paciente}</td>
                                                <td style={{ padding: '8px 10px', color: 'var(--neutral-500)' }}>{a.cliente || '—'}</td>
                                                <td style={{ padding: '8px 10px', color: 'var(--neutral-500)' }}>{a.doctor || '—'}</td>
                                                <td style={{ padding: '8px 10px' }}>
                                                    {a.carrito_traspaso_por ? (
                                                        <div style={{ fontSize: '0.7rem', color: '#6B7280', whiteSpace: 'nowrap' }}>
                                                            🛒 {a.carrito_traspaso_por}
                                                            {a.carrito_traspaso_at && <><br/>{formatDateTime(a.carrito_traspaso_at)}</>}
                                                        </div>
                                                    ) : <span style={{ color: '#D1D5DB' }}>—</span>}
                                                </td>
                                                <td style={{ padding: '8px 10px' }}>{formatDate(a.fecha_ingreso)}</td>
                                                <td style={{ padding: '8px 10px' }}>{formatDate(a.fecha_alta)}</td>
                                                <td style={{ padding: '8px 10px', textAlign: 'center' }}>
                                                    <button onClick={() => {
                                                            // Si la ficha está seleccionada, la sacamos de la selección primero
                                                            if (selectedCartIds.includes(a.id)) {
                                                                setSelectedCartIds(prev => prev.filter(id => id !== a.id));
                                                            }
                                                            handleQuitarDelCarrito(a.id);
                                                        }}
                                                        title="Quitar del carrito"
                                                        style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#EF4444', padding: '4px' }}>
                                                        <Trash2 size={14} />
                                                    </button>
                                                </td>
                                            </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        </>
                    )}

                    {/* Modal Generar Traspaso */}
                    {showTraspasoModal && (
                        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.4)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                            onClick={() => setShowTraspasoModal(false)}>
                            <div onClick={e => e.stopPropagation()} style={{
                                background: '#fff', borderRadius: '16px', padding: '28px', width: '520px', maxWidth: '90vw',
                                boxShadow: '0 20px 60px rgba(0,0,0,0.2)', maxHeight: '90vh', overflowY: 'auto',
                            }}>
                                <h3 style={{ margin: '0 0 20px', fontSize: '1.1rem', fontWeight: 800 }}>
                                    📦 Generar Constancia de Traspaso
                                </h3>
                                <div style={{ fontSize: '0.82rem', color: 'var(--neutral-500)', marginBottom: '16px' }}>
                                    {selectedCartIds.length} ficha{selectedCartIds.length !== 1 ? 's' : ''} seleccionada{selectedCartIds.length !== 1 ? 's' : ''} de {carritoItems.length} en el carrito, serán traspasadas a Facturación.
                                </div>
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                                    {/* Entrega: usuario logueado (solo lectura) */}
                                    <div>
                                        <label style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--neutral-500)', textTransform: 'uppercase' }}>Entrega</label>
                                        <div style={{
                                            width: '100%', padding: '8px 12px', borderRadius: '8px',
                                            border: '1px solid var(--neutral-200)', fontSize: '0.85rem',
                                            marginTop: '4px', background: 'var(--neutral-50)', color: 'var(--neutral-700)',
                                            fontWeight: 600, display: 'flex', alignItems: 'center', gap: '8px',
                                        }}>
                                            <User size={14} style={{ color: 'var(--neutral-400)' }} />
                                            {currentUser?.nombre || currentUser?.usuario || 'Usuario actual'}
                                        </div>
                                    </div>
                                    {/* Recibe: solo usuarios de Facturación */}
                                    <div>
                                        <label style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--neutral-500)', textTransform: 'uppercase' }}>Recibe (Facturación) *</label>
                                        <div style={{ position: 'relative', marginTop: '4px' }}>
                                            <input
                                                list="recibe-options"
                                                value={traspasoForm.recibe}
                                                onChange={e => setTraspasoForm(p => ({ ...p, recibe: e.target.value }))}
                                                placeholder="Seleccionar usuario de Facturación..."
                                                style={{
                                                    width: '100%', padding: '8px 12px', borderRadius: '8px',
                                                    border: '1px solid var(--neutral-200)', fontSize: '0.85rem',
                                                }}
                                            />
                                            <datalist id="recibe-options">
                                                {FACTURACION_RECIBE.map(r => (
                                                    <option key={r} value={r} />
                                                ))}
                                            </datalist>
                                        </div>
                                    </div>
                                    <div>
                                        <label style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--neutral-500)', textTransform: 'uppercase' }}>Observaciones</label>
                                        <textarea value={traspasoForm.notas} onChange={e => setTraspasoForm(p => ({ ...p, notas: e.target.value }))}
                                            placeholder="Notas adicionales (opcional)" rows={2}
                                            style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--neutral-200)', fontSize: '0.85rem', marginTop: '4px', resize: 'vertical' }} />
                                    </div>
                                </div>
                                <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end', marginTop: '20px' }}>
                                    <button onClick={() => setShowTraspasoModal(false)}
                                        style={{ padding: '8px 18px', borderRadius: '8px', border: '1px solid var(--neutral-200)', background: '#fff', cursor: 'pointer', fontSize: '0.82rem', fontWeight: 600 }}>Cancelar</button>
                                    <button onClick={handleGenerarTraspaso} disabled={generando || !traspasoForm.recibe.trim()}
                                        style={{
                                            padding: '8px 24px', borderRadius: '8px', border: 'none',
                                            background: 'linear-gradient(135deg, #6366F1, #4F46E5)', color: '#fff',
                                            cursor: (generando || !traspasoForm.recibe.trim()) ? 'not-allowed' : 'pointer',
                                            fontSize: '0.82rem', fontWeight: 700,
                                            opacity: (generando || !traspasoForm.recibe.trim()) ? 0.5 : 1,
                                        }}>
                                        {generando ? 'Generando...' : '📦 Generar e Imprimir'}
                                    </button>
                                </div>
                            </div>
                        </div>
                    )}
                </div>
            ) : activeTab === 'historial' ? (
                /* ══════ HISTORIAL TAB ══════ */
                <div className="animate-fade-in">
                    {/* Búsqueda Global en Historial */}
                    <div style={{ marginBottom: '16px', display: 'flex', alignItems: 'center' }}>
                        <div style={{
                            display: 'flex', alignItems: 'center', gap: '8px',
                            padding: '8px 14px', borderRadius: '8px',
                            border: '1px solid #E5E7EB', background: '#fff', flex: 1,
                            maxWidth: '400px'
                        }}>
                            <Search size={15} color="#9CA3AF" />
                            <input 
                                type="text"
                                placeholder="🔍 Búsqueda global de pacientes, médicos u OS..."
                                value={historialSearch}
                                onChange={e => setHistorialSearch(e.target.value)}
                                style={{
                                    border: 'none', outline: 'none', flex: 1,
                                    fontSize: '0.82rem', color: '#374151',
                                    background: 'transparent',
                                }}
                            />
                            {historialSearch && (
                                <button onClick={() => setHistorialSearch('')} style={{
                                    background: 'none', border: 'none', cursor: 'pointer',
                                    color: '#9CA3AF', padding: '2px',
                                }}>
                                    <X size={14} />
                                </button>
                            )}
                        </div>
                    </div>

                    {traspasosLoading ? (
                        <div style={{ display: 'flex', justifyContent: 'center', padding: '40px' }}>
                            <Loader2 size={28} className="spin" style={{ color: '#6366F1' }} />
                        </div>
                    ) : traspasos.length === 0 ? (
                        <div style={{ textAlign: 'center', padding: '60px 0', color: 'var(--neutral-400)' }}>
                            <PackageCheck size={48} strokeWidth={1.2} />
                            <h3 style={{ margin: '12px 0 4px' }}>Sin resultados</h3>
                            <p style={{ fontSize: '0.85rem' }}>No se encontraron traspasos con este criterio.</p>
                        </div>
                    ) : (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                            {traspasos.map(t => (
                                <div key={t.id} style={{
                                    borderRadius: '10px', border: '1px solid var(--neutral-200)',
                                    overflow: 'hidden', background: '#fff',
                                }}>
                                    <div onClick={async () => {
                                        if (expandedTraspaso === t.id) { setExpandedTraspaso(null); return; }
                                        setExpandedTraspaso(t.id);
                                        if (!traspasoDetalle[t.id]) {
                                            const items = await fetchTraspasoDetalle(t.id);
                                            setTraspasoDetalle(prev => ({ ...prev, [t.id]: items }));
                                        }
                                    }}
                                        style={{
                                            display: 'flex', alignItems: 'center', gap: '12px',
                                            padding: '12px 16px', cursor: 'pointer',
                                            background: expandedTraspaso === t.id ? 'var(--neutral-50)' : '#fff',
                                        }}>
                                        {expandedTraspaso === t.id ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                                        <span style={{ fontFamily: 'monospace', fontWeight: 700, fontSize: '0.82rem', color: '#4338CA' }}>{t.codigo}</span>
                                        <span style={{ fontSize: '0.8rem', color: 'var(--neutral-500)' }}>{new Date(t.fecha_traspaso).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
                                        <span style={{ padding: '2px 8px', borderRadius: '10px', background: '#EEF2FF', color: '#4338CA', fontSize: '0.72rem', fontWeight: 700 }}>{t.cantidad_fichas} fichas</span>
                                        <span style={{ fontSize: '0.78rem', color: 'var(--neutral-500)' }}>Entrega: {t.responsable_entrega}</span>
                                        <button onClick={(e) => { e.stopPropagation(); handlePrintTraspaso(t); }}
                                            style={{ marginLeft: 'auto', background: 'none', border: 'none', cursor: 'pointer', color: '#6366F1', padding: '4px' }}
                                            title="Reimprimir">
                                            <Printer size={16} />
                                        </button>
                                    </div>
                                    {expandedTraspaso === t.id && traspasoDetalle[t.id] && (
                                        <div style={{ borderTop: '1px solid var(--neutral-100)', padding: '12px 16px 12px 40px' }}>
                                            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.78rem' }}>
                                                <thead>
                                                    <tr style={{ background: '#F8FAFC' }}>
                                                        <th style={{ padding: '4px 8px', textAlign: 'left', fontWeight: 600, fontSize: '0.68rem', color: 'var(--neutral-500)' }}>N° ADM</th>
                                                        <th style={{ padding: '4px 8px', textAlign: 'left', fontWeight: 600, fontSize: '0.68rem', color: 'var(--neutral-500)' }}>PACIENTE</th>
                                                        <th style={{ padding: '4px 8px', textAlign: 'left', fontWeight: 600, fontSize: '0.68rem', color: 'var(--neutral-500)' }}>O.S.</th>
                                                        <th style={{ padding: '4px 8px', textAlign: 'left', fontWeight: 600, fontSize: '0.68rem', color: 'var(--neutral-500)' }}>MÉDICO</th>
                                                        <th style={{ padding: '4px 8px', textAlign: 'left', fontWeight: 600, fontSize: '0.68rem', color: 'var(--neutral-500)' }}>ENVIADO POR</th>
                                                    </tr>
                                                </thead>
                                                <tbody>
                                                    {filteredTraspasoDetalle.map(a => (
                                                        <tr key={a.id} style={{ borderTop: '1px solid var(--neutral-100)' }}>
                                                            <td style={{ padding: '4px 8px', fontFamily: 'monospace', fontWeight: 600 }}>{a.numero_admision}</td>
                                                            <td style={{ padding: '4px 8px', fontWeight: 600 }}>{a.paciente}</td>
                                                            <td style={{ padding: '4px 8px', color: 'var(--neutral-500)' }}>{a.cliente || '—'}</td>
                                                            <td style={{ padding: '4px 8px', color: 'var(--neutral-500)' }}>{a.doctor || '—'}</td>
                                                            <td style={{ padding: '4px 8px' }}>
                                                                {a.carrito_traspaso_por ? (
                                                                    <div style={{ fontSize: '0.65rem', color: '#6B7280', whiteSpace: 'nowrap' }}>
                                                                        🛒 {a.carrito_traspaso_por}
                                                                        {a.carrito_traspaso_at && <><br/>{formatDateTime(a.carrito_traspaso_at)}</>}
                                                                    </div>
                                                                ) : <span style={{ color: '#D1D5DB' }}>—</span>}
                                                            </td>
                                                        </tr>
                                                    ))}
                                                </tbody>
                                            </table>
                                        </div>
                                    )}
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            ) : (
            <>

            {/* ── KPI Pills ── */}
            <div style={{
                display: 'flex', gap: '8px', flexWrap: 'wrap',
            }}>
                {/* Total */}
                <button
                    onClick={() => setFilterEstado('all')}
                    style={{
                        display: 'inline-flex', alignItems: 'center', gap: '6px',
                        padding: '6px 14px', borderRadius: '20px',
                        background: filterEstado === 'all' ? '#1F2937' : '#F3F4F6',
                        color: filterEstado === 'all' ? '#fff' : '#6B7280',
                        border: 'none', cursor: 'pointer', fontSize: '0.75rem', fontWeight: 700,
                        transition: 'all 0.15s',
                    }}
                >
                    Todos <span style={{ 
                        background: filterEstado === 'all' ? 'rgba(255,255,255,0.2)' : '#E5E7EB',
                        padding: '1px 8px', borderRadius: '10px', 
                    }}>{total}</span>
                </button>
                {Object.entries(ALTA_ESTADOS).map(([key, cfg]) => {
                    const count = localStats[key] || 0;
                    const isActive = filterEstado === key;
                    return (
                        <button
                            key={key}
                            onClick={() => setFilterEstado(isActive ? 'all' : key)}
                            style={{
                                display: 'inline-flex', alignItems: 'center', gap: '5px',
                                padding: '6px 12px', borderRadius: '20px',
                                background: isActive ? cfg.color : cfg.bg,
                                color: isActive ? '#fff' : cfg.color,
                                border: `1px solid ${isActive ? cfg.color : cfg.color + '25'}`,
                                cursor: 'pointer', fontSize: '0.72rem', fontWeight: 700,
                                transition: 'all 0.15s',
                                opacity: count === 0 ? 0.5 : 1,
                            }}
                        >
                            {cfg.icon} {cfg.label}
                            <span style={{
                                background: isActive ? 'rgba(255,255,255,0.25)' : cfg.color + '15',
                                padding: '1px 7px', borderRadius: '10px',
                                fontSize: '0.68rem',
                            }}>{count}</span>
                        </button>
                    );
                })}
                {/* Filtro rápido: Devueltas a Recepción */}
                <button
                    onClick={() => setFilterEstado(filterEstado === 'devuelta_a_recepcion' ? 'all' : 'devuelta_a_recepcion')}
                    style={{
                        display: 'inline-flex', alignItems: 'center', gap: '5px',
                        padding: '6px 12px', borderRadius: '20px',
                        background: filterEstado === 'devuelta_a_recepcion' ? '#DC2626' : (devueltasRecCount > 0 ? '#FEF2F2' : '#F9FAFB'),
                        color: filterEstado === 'devuelta_a_recepcion' ? '#fff' : (devueltasRecCount > 0 ? '#DC2626' : '#94A3B8'),
                        border: `1px solid ${filterEstado === 'devuelta_a_recepcion' ? '#DC2626' : (devueltasRecCount > 0 ? '#FECACA' : '#E5E7EB')}`,
                        cursor: 'pointer', fontSize: '0.72rem', fontWeight: 700,
                        transition: 'all 0.15s',
                        opacity: devueltasRecCount === 0 ? 0.6 : 1,
                    }}
                    title="Ver solo las fichas físicas devueltas a Recepción (Paso 1)"
                >
                    🔙 Devueltas a Recepción
                    <span style={{
                        background: filterEstado === 'devuelta_a_recepcion' ? 'rgba(255,255,255,0.25)' : (devueltasRecCount > 0 ? '#FEE2E2' : '#E2E8F0'),
                        color: filterEstado === 'devuelta_a_recepcion' ? '#fff' : (devueltasRecCount > 0 ? '#991B1B' : '#64748B'),
                        padding: '1px 7px', borderRadius: '10px',
                        fontSize: '0.68rem',
                    }}>{devueltasRecCount}</span>
                </button>
            </div>

            {/* ── Selector de Mes ── */}
            <div className="month-selector">
                <button
                    className="month-selector__arrow"
                    onClick={() => {
                        const idx = monthOptions.findIndex(m => m.key === selectedMonth);
                        if (idx > 0) setSelectedMonth(monthOptions[idx - 1].key);
                    }}
                    disabled={monthOptions.findIndex(m => m.key === selectedMonth) === 0}
                    title="Mes anterior"
                >
                    <ChevronLeft size={16} />
                </button>
                <div className="month-selector__scroll" ref={monthScrollRef}>
                    {monthOptions.map(m => (
                        <button
                            key={m.key}
                            className={`month-pill${m.key === selectedMonth ? ' month-pill--active' : ''}${m.isCurrent ? ' month-pill--current' : ''}`}
                            onClick={() => setSelectedMonth(m.key)}
                        >
                            {m.fullLabel}
                        </button>
                    ))}
                </div>
                <button
                    className="month-selector__arrow"
                    onClick={() => {
                        const idx = monthOptions.findIndex(m => m.key === selectedMonth);
                        if (idx < monthOptions.length - 1) setSelectedMonth(monthOptions[idx + 1].key);
                    }}
                    disabled={monthOptions.findIndex(m => m.key === selectedMonth) === monthOptions.length - 1}
                    title="Mes siguiente"
                >
                    <ChevronRight size={16} />
                </button>
            </div>

            {/* ── Barra de búsqueda y Filtros Rápidos ── */}
            <div style={{
                display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap',
                padding: '10px 14px', borderRadius: '12px',
                background: '#FAFAFA', border: '1px solid var(--neutral-100)',
                flexShrink: 0,
            }}>
                <div style={{ flex: 1, position: 'relative', minWidth: '200px' }}>
                    <Search size={14} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: 'var(--neutral-400)' }} />
                    <input
                        type="text"
                        placeholder="Buscar paciente, médico, OS, N° admisión..."
                        value={searchTerm}
                        onChange={e => setSearchTerm(e.target.value)}
                        style={{
                            width: '100%', padding: '7px 10px 7px 32px',
                            borderRadius: '8px', border: '1px solid var(--neutral-200)',
                            fontSize: '0.8rem', color: 'var(--neutral-700)',
                            transition: 'border-color 0.2s',
                        }}
                        onFocus={e => e.currentTarget.style.borderColor = '#6366F1'}
                        onBlur={e => e.currentTarget.style.borderColor = 'var(--neutral-200)'}
                    />
                </div>

                {/* Filtro por Responsable */}
                <select
                    value={filterResponsable}
                    onChange={e => setFilterResponsable(e.target.value)}
                    style={{
                        padding: '7px 12px',
                        borderRadius: '8px',
                        border: filterResponsable !== 'all' ? '1.5px solid #6366F1' : '1px solid var(--neutral-200)',
                        background: filterResponsable !== 'all' ? '#EEF2FF' : '#fff',
                        color: filterResponsable !== 'all' ? '#4338CA' : 'var(--neutral-700)',
                        fontSize: '0.8rem',
                        fontWeight: 600,
                        outline: 'none',
                        cursor: 'pointer'
                    }}
                >
                    <option value="all">👤 Todos los Responsables</option>
                    <option value="unassigned">⚠️ Vacíos / Sin Asignar</option>
                    {allResponsables.map(r => (
                        <option key={r} value={r}>{r}</option>
                    ))}
                </select>

                {/* Botón rápido de Exportar Excel y PDF directo en la barra de filtros */}
                <button
                    onClick={exportToExcel}
                    disabled={loading || sortedAltas.length === 0}
                    title="Exportar vista actual a Excel (.xlsx)"
                    style={{
                        display: 'inline-flex', alignItems: 'center', gap: '5px',
                        padding: '7px 12px', borderRadius: '8px',
                        background: '#ECFDF5', color: '#047857',
                        border: '1px solid #10B981',
                        fontSize: '0.76rem', fontWeight: 700, cursor: sortedAltas.length === 0 ? 'not-allowed' : 'pointer',
                        opacity: sortedAltas.length === 0 ? 0.5 : 1,
                        transition: 'all 0.15s',
                    }}
                    onMouseOver={e => { if (sortedAltas.length > 0) e.currentTarget.style.background = '#D1FAE5'; }}
                    onMouseOut={e => { e.currentTarget.style.background = '#ECFDF5'; }}
                >
                    <FileDown size={14} />
                    Exportar Excel ({sortedAltas.length})
                </button>

                <button
                    onClick={exportToPDF}
                    disabled={loading || sortedAltas.length === 0}
                    title="Imprimir / Exportar vista actual a PDF"
                    style={{
                        display: 'inline-flex', alignItems: 'center', gap: '5px',
                        padding: '7px 10px', borderRadius: '8px',
                        background: '#FFFFFF', color: '#DC2626',
                        border: '1px solid #FECACA',
                        fontSize: '0.75rem', fontWeight: 600, cursor: sortedAltas.length === 0 ? 'not-allowed' : 'pointer',
                        opacity: sortedAltas.length === 0 ? 0.5 : 1,
                        transition: 'all 0.15s',
                    }}
                    onMouseOver={e => { if (sortedAltas.length > 0) e.currentTarget.style.background = '#FEF2F2'; }}
                    onMouseOut={e => { e.currentTarget.style.background = '#FFFFFF'; }}
                >
                    <Download size={13} />
                    PDF
                </button>

                {(searchTerm || filterEstado !== 'all' || filterResponsable !== 'all' || activeFilterCount > 0) && (
                    <button
                        onClick={() => { 
                            setSearchTerm(''); 
                            setFilterEstado('all'); 
                            setFilterResponsable('all');
                            clearAllColumnFilters();
                        }}
                        style={{
                            display: 'inline-flex', alignItems: 'center', gap: '4px',
                            padding: '6px 12px', borderRadius: '6px',
                            background: '#FEE2E2', color: '#DC2626',
                            border: 'none', cursor: 'pointer', fontSize: '0.75rem', fontWeight: 600,
                        }}
                    >
                        <X size={12} /> Limpiar Filtros
                    </button>
                )}
            </div>

            {/* ── Tabla ── */}
            <div className="cart animate-fade-in" style={{ overflow: 'visible', minHeight: 0, flex: '1 1 auto' }}>
                {loading ? (
                    <SkeletonTablePanel kpis={0} cols={9} rows={8} />
                ) : altas.length === 0 ? (
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '60px 0', gap: '10px', color: 'var(--neutral-400)' }}>
                        <FileText size={48} strokeWidth={1.2} />
                        <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 700, color: 'var(--neutral-500)' }}>Sin resultados</h3>
                        <p style={{ margin: 0, fontSize: '0.82rem' }}>No hay altas que coincidan con los filtros.</p>
                    </div>
                ) : (
                    <>
                    <div className="cart__table-wrapper" style={{ overflowX: 'auto', width: '100%' }}>
                        {/* Banner: Corte de Mes Automático */}
                        {(() => {
                            const prolongadas = prolongadasAltas;
                            if (prolongadas.length === 0) return null;
                            return (
                                <div className="animate-fade-in" style={{
                                    display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px',
                                    padding: '10px 14px', marginBottom: '12px', borderRadius: '8px',
                                    background: 'linear-gradient(135deg, #F0FDF4, #ECFDF5)',
                                    border: '1px solid #6EE7B7',
                                    boxShadow: '0 2px 4px rgba(16, 185, 129, 0.05)'
                                }}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                        <div style={{ background: '#10B981', color: 'white', padding: '6px', borderRadius: '50%', display: 'flex' }}>
                                            <Scissors size={14} />
                                        </div>
                                        <span style={{ fontSize: '0.8rem', color: '#064E3B' }}>
                                            <strong>¡Atención!</strong> Detectamos <strong>{prolongadas.length} internaciones prolongadas</strong> en este mes que aún no tienen alta. Podés partirlas automáticamente para facturarlas.
                                        </span>
                                    </div>
                                    <button 
                                        onClick={handleCheckCorte}
                                        style={{
                                            background: '#10B981', color: 'white', border: 'none', 
                                            padding: '6px 12px', borderRadius: '6px', cursor: 'pointer',
                                            fontSize: '0.75rem', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '6px',
                                            boxShadow: '0 1px 2px rgba(0,0,0,0.1)', flexShrink: 0
                                        }}
                                        onMouseOver={e => e.currentTarget.style.background = '#059669'}
                                        onMouseOut={e => e.currentTarget.style.background = '#10B981'}
                                    >
                                        Ejecutar Corte Masivo
                                    </button>
                                </div>
                            );
                        })()}
                        {/* Hint: carrito de traspaso */}
                        {selectedIds.size === 0 && (
                            <div style={{
                                display: 'flex', alignItems: 'center', gap: '8px',
                                padding: '8px 14px', marginBottom: '8px', borderRadius: '8px',
                                background: 'linear-gradient(135deg, #EEF2FF, #F5F3FF)',
                                border: '1px solid #C7D2FE',
                                fontSize: '0.78rem', color: '#4338CA',
                            }}>
                                <ShoppingCart size={14} style={{ flexShrink: 0 }} />
                                <span><strong>Tip:</strong> Seleccioná fichas con los <strong>☑ checks</strong> de la izquierda para enviarlas al <strong>Carrito de Traspaso</strong>.</span>
                            </div>
                        )}
                        <table className="cart__table" style={{ width: '100%', tableLayout: 'auto' }}>
                            <thead>
                                <tr>
                                    <th className="cart__th" style={{ width: '30px', textAlign: 'center' }} title="Seleccioná fichas para enviar al Carrito de Traspaso (excepto estado Vacío)">
                                        {!isReadOnly && (
                                            <input type="checkbox"
                                                checked={(() => {
                                                    const selectable = sortedAltas.filter(a => !a.en_carrito_traspaso && a.ficha_estado !== 'devuelta_a_recepcion' && a._effectiveEstado && a._effectiveEstado !== 'Vacío' && (!(a._isFacturada && !a._cruzaMes && !a._isDevueltaFac)) && (!(a.traspaso_id && !a._cruzaMes && !a._isDevueltaFac)));
                                                    return selectable.length > 0 && selectable.every(a => selectedIds.has(a.id));
                                                })()}
                                                onChange={e => {
                                                    if (e.target.checked) handleSelectAllSelectable();
                                                    else setSelectedIds(new Set());
                                                }}
                                                title="Seleccionar todas las fichas con estado válido (distinto de Vacío) para el carrito"
                                                style={{ cursor: 'pointer', accentColor: '#6366F1' }}
                                            />
                                        )}
                                    </th>
                                    <th className="cart__th" style={{ width: '30px' }}></th>
                                    <FilterHeader label="Estado" col="estado" width="120px" />
                                    <th className="cart__th">Paciente</th>
                                    <th className="cart__th" style={{ width: '85px' }}>N° Adm</th>
                                    <FilterHeader label="Obra Social" col="cliente" />
                                    <FilterHeader label="Especialidad" col="especialidad" />
                                    <FilterHeader label="Médico" col="doctor" />
                                    <th className="cart__th" style={{ width: '100px', userSelect: 'none' }}>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '2px' }}>
                                            Ingreso
                                            <button
                                                onClick={e => {
                                                    e.stopPropagation();
                                                    setIngresoSort(prev => prev === 'desc' ? 'asc' : 'desc');
                                                }}
                                                title={ingresoSort === 'desc' ? 'Ordenar: más antiguas primero' : 'Ordenar: más recientes primero'}
                                                style={{
                                                    display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                                                    width: '20px', height: '20px', borderRadius: '4px',
                                                    border: 'none', background: 'transparent',
                                                    cursor: 'pointer', transition: 'all 0.15s',
                                                    color: '#4F46E5', padding: 0, flexShrink: 0,
                                                }}
                                                onMouseOver={e => e.currentTarget.style.background = '#EEF2FF'}
                                                onMouseOut={e => e.currentTarget.style.background = 'transparent'}
                                            >
                                                {ingresoSort === 'desc' ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
                                            </button>
                                        </div>
                                    </th>
                                    <th className="cart__th" style={{ width: '110px' }}>Alta</th>
                                    <FilterHeader label="Responsable" col="responsable" width="90px" />
                                    <th className="cart__th" style={{ width: '120px' }}>Facturación</th>
                                </tr>
                                {activeFilterCount > 0 && (
                                    <tr>
                                        <td colSpan={12} style={{ padding: '4px 10px', background: '#EFF6FF', borderBottom: '1px solid #DBEAFE' }}>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                                                <ListFilter size={12} color="#4F46E5" />
                                                <span style={{ fontSize: '0.7rem', fontWeight: 600, color: '#4F46E5' }}>
                                                    {activeFilterCount} filtro{activeFilterCount > 1 ? 's' : ''} activo{activeFilterCount > 1 ? 's' : ''}
                                                </span>
                                                <span style={{ fontSize: '0.68rem', color: 'var(--neutral-400)' }}>—</span>
                                                <span style={{ fontSize: '0.68rem', color: 'var(--neutral-500)' }}>
                                                    {filteredAltas.length} de {preFilteredAltas.length} registros
                                                </span>
                                                <button
                                                    onClick={clearAllColumnFilters}
                                                    style={{
                                                        marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', gap: '3px',
                                                        padding: '2px 8px', borderRadius: '4px',
                                                        background: '#FEE2E2', color: '#DC2626',
                                                        border: 'none', cursor: 'pointer', fontSize: '0.65rem', fontWeight: 600,
                                                    }}
                                                >
                                                    <X size={10} /> Quitar filtros
                                                </button>
                                            </div>
                                        </td>
                                    </tr>
                                )}
                            </thead>
                            <tbody>
                                {paginatedAltas.map(alta => {
                                    const effectiveEstado = alta._effectiveEstado;
                                    const cfg = effectiveEstado ? (ALTA_ESTADOS[effectiveEstado] || ALTA_ESTADOS['Procesada']) : null;
                                    const isExpanded = expandedId === alta.id;
                                    const asignacion = { responsable: alta._responsable, tutor: alta._tutor };

                                    return [
                                        // ── Row ──
                                        <tr
                                            key={alta.id}
                                            className="cart__row"
                                            onClick={async () => {
                                                setExpandedId(isExpanded ? null : alta.id);
                                                if (!isExpanded) {
                                                    setEditingNotas(null);
                                                    setLoadingHistorial(true);
                                                    setHistorialInternaciones([]);
                                                    const hist = await fetchHistorialInternaciones(alta.numero_documento);
                                                    setHistorialInternaciones(hist);
                                                    setLoadingHistorial(false);
                                                }
                                            }}
                                                style={{
                                                    cursor: 'pointer', transition: 'background 0.15s',
                                                    background: alta.ficha_estado === 'devuelta_a_recepcion' ? '#FFF5F5' : (alta._cruzaMes ? '#F0FDF4' : (alta._isDevueltaFac ? '#FEF2F2' : undefined)),
                                                    borderLeft: alta.ficha_estado === 'devuelta_a_recepcion' ? '3px solid #DC2626' : (alta._cruzaMes ? '3px solid #10B981' : (alta._isDevueltaFac ? '3px solid #DC2626' : undefined)),
                                                }}
                                            onMouseOver={e => { if (!isExpanded && alta.ficha_estado !== 'devuelta_a_recepcion' && !alta._isDevueltaFac && !alta._cruzaMes) e.currentTarget.style.background = 'var(--neutral-50)'; }}
                                            onMouseOut={e => { if (!isExpanded && alta.ficha_estado !== 'devuelta_a_recepcion' && !alta._isDevueltaFac && !alta._cruzaMes) e.currentTarget.style.background = ''; }}
                                        >
                                            {/* Checkbox / Cart status */}
                                            <td className="cart__td" style={{ textAlign: 'center', padding: '4px' }} onClick={e => e.stopPropagation()}>
                                                {(alta._isFacturada && !alta._cruzaMes && !alta._isDevueltaFac) ? (
                                                    <Receipt size={14} style={{ color: '#059669', opacity: 0.7 }} title="Ya facturada" />
                                                ) : (alta.traspaso_id && !alta._cruzaMes && !alta._isDevueltaFac) ? (
                                                    <PackageCheck size={14} style={{ color: '#059669', opacity: 0.7 }} title="Ya traspasada" />
                                                ) : alta.en_carrito_traspaso ? (
                                                    <button
                                                        onClick={() => handleQuitarDelCarrito(alta.id)}
                                                        title={`En carrito${alta.carrito_traspaso_por ? ' de ' + alta.carrito_traspaso_por : ''} — Clic para quitar del carrito`}
                                                        style={{
                                                            background: '#EEF2FF',
                                                            border: '1px solid #C7D2FE',
                                                            borderRadius: '6px',
                                                            cursor: 'pointer',
                                                            padding: '2px 5px',
                                                            display: 'inline-flex',
                                                            alignItems: 'center',
                                                            justifyContent: 'center',
                                                            transition: 'all 0.15s'
                                                        }}
                                                    >
                                                        <ShoppingCart size={13} style={{ color: '#4F46E5' }} />
                                                    </button>
                                                ) : (
                                                    !isReadOnly && (() => {
                                                        const isEstadoVacio = !effectiveEstado || effectiveEstado === 'Vacío';
                                                        const isCheckboxDisabled = alta.ficha_estado === 'devuelta_a_recepcion' || isEstadoVacio;
                                                        return (
                                                            <input type="checkbox"
                                                                checked={selectedIds.has(alta.id)}
                                                                onChange={() => handleToggleSelect(alta.id)}
                                                                disabled={isCheckboxDisabled}
                                                                title={
                                                                    alta.ficha_estado === 'devuelta_a_recepcion'
                                                                        ? 'Ficha física devuelta a Recepción (debe ser subsanada primero)'
                                                                        : isEstadoVacio
                                                                            ? 'No se puede enviar con estado "Vacío" — Asignale un estado primero'
                                                                            : 'Seleccionar para enviar al carrito'
                                                                }
                                                                style={{
                                                                    cursor: isCheckboxDisabled ? 'not-allowed' : 'pointer',
                                                                    accentColor: '#6366F1',
                                                                    opacity: isCheckboxDisabled ? 0.35 : 1
                                                                }}
                                                            />
                                                        );
                                                    })()
                                                )}
                                            </td>
                                            {/* Chevron */}
                                            <td className="cart__td" style={{ textAlign: 'center', padding: '4px' }}>
                                                <ChevronRight size={14} style={{
                                                    color: 'var(--neutral-400)',
                                                    transition: 'transform 0.2s ease',
                                                    transform: isExpanded ? 'rotate(90deg)' : 'rotate(0deg)',
                                                }} />
                                            </td>
                                            {/* Estado */}
                                            <td className="cart__td" style={{ position: 'relative' }}>
                                                <div style={{ position: 'relative', display: 'inline-block' }}>
                                                    <button
                                                        onClick={e => {
                                                            e.stopPropagation();
                                                            if (isReadOnly) return;
                                                            if (statusDropdownId === alta.id) {
                                                                setStatusDropdownId(null);
                                                                setDropdownAnchor(null);
                                                            } else {
                                                                const rect = e.currentTarget.getBoundingClientRect();
                                                                const spaceBelow = window.innerHeight - rect.bottom;
                                                                setDropdownDir(spaceBelow < 280 ? 'up' : 'down');
                                                                setStatusDropdownId(alta.id);
                                                                setDropdownAnchor({ id: alta.id, type: 'status', rect });
                                                            }
                                                        }}
                                                        style={{
                                                            display: 'inline-flex', alignItems: 'center', gap: '4px',
                                                            padding: !cfg ? '4px 6px' : '4px 10px',
                                                            borderRadius: 'var(--radius-full)',
                                                            fontSize: '0.72rem', fontWeight: 700,
                                                            background: !cfg ? 'transparent' : cfg.bg,
                                                            color: !cfg ? 'transparent' : cfg.color,
                                                            border: !cfg ? '1px dashed transparent' : `1px solid ${cfg.color}25`,
                                                            cursor: isReadOnly ? 'default' : 'pointer', transition: 'all 0.15s',
                                                            whiteSpace: 'nowrap',
                                                            minWidth: !cfg ? '70px' : 'auto',
                                                            opacity: isReadOnly ? 0.8 : 1
                                                        }}
                                                        onMouseOver={e => {
                                                            if (!cfg) {
                                                                e.currentTarget.style.borderColor = 'var(--neutral-250, #C5CCD6)';
                                                                e.currentTarget.style.color = 'var(--neutral-400)';
                                                            } else {
                                                                e.currentTarget.style.boxShadow = `0 0 0 2px ${cfg.color}30`;
                                                            }
                                                        }}
                                                        onMouseOut={e => {
                                                            if (!cfg) {
                                                                e.currentTarget.style.borderColor = 'transparent';
                                                                e.currentTarget.style.color = 'transparent';
                                                            } else {
                                                                e.currentTarget.style.boxShadow = 'none';
                                                            }
                                                        }}
                                                        title="Cambiar estado"
                                                    >
                                                        {!cfg ? '—' : <>{cfg.icon} {cfg.label}</>}
                                                    </button>
                                                </div>
                                            </td>
                                            {/* Paciente */}
                                            <td className="cart__td" style={{ fontWeight: 600, fontSize: '0.82rem' }}>
                                                {alta.paciente || '—'}
                                                {alta._hasSiblingInternaciones && (
                                                    <span title={`Internaciones separadas — Otras admisiones: ${(alta._siblingAdmissionNumbers || []).join(', ')}`}
                                                        style={{ marginLeft: '6px', padding: '1px 6px', borderRadius: '4px', background: '#FFFBEB', color: '#B45309', fontSize: '0.62rem', fontWeight: 700, verticalAlign: 'middle', cursor: 'help', border: '1px solid #FDE68A' }}>
                                                        🔀 Múltiple
                                                    </span>
                                                )}
                                                {alta._mergedAdmissions && (
                                                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', marginLeft: '4px' }}>
                                                        <span title={`Fusionada (misma fecha) — Admisiones: ${alta._mergedAdmissions.join(', ')}`}
                                                            style={{ padding: '1px 6px', borderRadius: '4px', background: '#ECFDF5', color: '#059669', fontSize: '0.62rem', fontWeight: 700, verticalAlign: 'middle', cursor: 'help' }}>
                                                            🔗 Fusionada
                                                        </span>
                                                        <button 
                                                            onClick={(e) => { e.stopPropagation(); handleSepararReingreso(alta.id); }}
                                                            title="Des-fusionar y marcar como Reingreso Real"
                                                            style={{ fontSize: '0.62rem', padding: '1px 6px', background: '#FEF3C7', color: '#D97706', border: '1px solid #FDE68A', borderRadius: '4px', cursor: 'pointer', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '2px', verticalAlign: 'middle' }}
                                                        >
                                                            <Undo2 size={10} /> Separar
                                                        </button>
                                                    </div>
                                                )}
                                                {alta.is_reingreso_real && (
                                                    <span title="Marcado como Reingreso Real (Mismo día)"
                                                        style={{ marginLeft: '4px', padding: '1px 6px', borderRadius: '4px', background: '#ECFDF5', color: '#047857', fontSize: '0.62rem', fontWeight: 700, verticalAlign: 'middle', border: '1px solid #A7F3D0' }}>
                                                        🔁 Reingreso
                                                    </span>
                                                )}
                                            </td>
                                            {/* N° Admisión */}
                                            <td className="cart__td" style={{ whiteSpace: 'nowrap' }}>
                                                <span 
                                                    title={alta._hasSiblingInternaciones 
                                                        ? `Internación separada — Otras admisiones del mismo paciente: ${(alta._siblingAdmissionNumbers || []).join(', ')}` 
                                                        : alta._duplicateAdmissions 
                                                            ? `Fusión automática (misma fecha) — Admisiones: ${alta._duplicateAdmissions.join(', ')}` 
                                                            : undefined}
                                                    style={{
                                                        background: alta._hasSiblingInternaciones ? '#FFFBEB' : alta.numero_admision ? '#EFF6FF' : 'transparent',
                                                        color: alta._hasSiblingInternaciones ? '#B45309' : alta.numero_admision ? '#1E40AF' : '#94A3B8',
                                                        padding: alta.numero_admision ? '2px 8px' : '0',
                                                        borderRadius: '6px',
                                                        fontSize: '0.73rem',
                                                        fontWeight: 600,
                                                        fontFamily: 'monospace',
                                                        border: alta._hasSiblingInternaciones ? '1px solid #FDE68A' : alta.numero_admision ? '1px solid #BFDBFE' : 'none',
                                                        cursor: (alta._hasSiblingInternaciones || alta._duplicateAdmissions) ? 'help' : 'default',
                                                }}>
                                                    {alta.numero_admision || '—'}
                                                </span>
                                            </td>
                                            {/* OS */}
                                            <td className="cart__td" style={{ fontSize: '0.78rem', color: 'var(--neutral-500)' }}>
                                                {alta.cliente || '—'}
                                            </td>
                                            {/* Especialidad */}
                                            <td className="cart__td" style={{ fontSize: '0.78rem', color: 'var(--neutral-500)' }}>
                                                {alta.especialidad || '—'}
                                            </td>
                                            {/* Médico */}
                                            <td className="cart__td" style={{ fontSize: '0.78rem' }}>
                                                {alta.doctor || '—'}
                                            </td>
                                            {/* Fecha Ingreso */}
                                            <td className="cart__td" style={{ fontSize: '0.75rem', fontFamily: 'monospace', color: 'var(--neutral-500)' }}>
                                                {formatDate(alta.fecha_ingreso)}
                                                {alta._cruzaMes && (
                                                    <span title={`Internación cruza mes — Ingreso: ${formatDate(alta.fecha_ingreso)}${alta.facturacion_cerrada_hasta ? ` | Cerrado hasta: ${formatDate(alta.facturacion_cerrada_hasta)}` : ' | Sin cierre previo'}`}
                                                        style={{ 
                                                            display: 'block', marginTop: '4px', width: 'fit-content',
                                                            padding: '2px 6px', borderRadius: '4px', 
                                                            background: alta.facturacion_cerrada_hasta ? '#ECFDF5' : '#E0E7FF', 
                                                            color: alta.facturacion_cerrada_hasta ? '#059669' : '#4F46E5', 
                                                            border: alta.facturacion_cerrada_hasta ? '1px solid #A7F3D0' : '1px solid #C7D2FE',
                                                            fontSize: '0.62rem', fontWeight: 600, letterSpacing: '0.01em', textTransform: 'uppercase'
                                                        }}>
                                                        {alta.facturacion_cerrada_hasta ? '✓ Cerrado' : '⏭ Cruza Mes'}
                                                    </span>
                                                )}
                                            </td>
                                            {/* Fecha Alta */}
                                            <td className="cart__td" style={{ fontSize: '0.75rem', fontFamily: 'monospace', fontWeight: 600 }}>
                                                {alta.fecha_alta ? formatDate(alta.fecha_alta) : <span style={{ color: '#4F46E5', fontWeight: 700, fontSize: '0.7rem', padding: '2px 6px', background: '#EEF2FF', borderRadius: '4px' }}>Paciente internado</span>}
                                            </td>
                                            {/* Responsable (auto-matched or override) */}
                                            <td className="cart__td" style={{ position: 'relative' }}>
                                                {canEditResponsable ? (
                                                    <div style={{ position: 'relative', display: 'inline-block' }}>
                                                        <button
                                                            onClick={e => {
                                                                e.stopPropagation();
                                                                if (responsableDropdownId === alta.id) {
                                                                    setResponsableDropdownId(null);
                                                                    setDropdownAnchor(null);
                                                                } else {
                                                                    const rect = e.currentTarget.getBoundingClientRect();
                                                                    const spaceBelow = window.innerHeight - rect.bottom;
                                                                    setDropdownDir(spaceBelow < 280 ? 'up' : 'down');
                                                                    setResponsableDropdownId(alta.id);
                                                                    setDropdownAnchor({ id: alta.id, type: 'responsable', rect });
                                                                }
                                                            }}
                                                            style={{
                                                                display: 'inline-flex', alignItems: 'center', gap: '4px',
                                                                padding: '2px 8px', borderRadius: 'var(--radius-full)',
                                                                background: alta._responsable ? (alta.responsable_override ? '#ECFDF5' : '#EFF6FF') : '#F9FAFB',
                                                                color: alta._responsable ? (alta.responsable_override ? '#059669' : '#1E40AF') : '#94A3B8',
                                                                border: `1px solid ${alta.responsable_override ? '#A7F3D0' : alta._responsable ? '#BFDBFE' : '#E5E7EB'}`,
                                                                fontSize: '0.7rem', fontWeight: 700,
                                                                cursor: 'pointer', transition: 'all 0.15s',
                                                                whiteSpace: 'nowrap',
                                                            }}
                                                            onMouseOver={e => e.currentTarget.style.boxShadow = '0 0 0 2px #6366F130'}
                                                            onMouseOut={e => e.currentTarget.style.boxShadow = 'none'}
                                                            title={alta.responsable_override ? `Override manual (auto: ${alta._autoResponsable || '—'})` : 'Click para asignar responsable'}
                                                        >
                                                            {alta._responsable || '—'}
                                                            <ChevronDown size={10} />
                                                        </button>
                                                    </div>
                                                ) : (
                                                    alta._responsable ? (
                                                        <span style={{
                                                            display: 'inline-block', padding: '2px 8px', borderRadius: 'var(--radius-full)',
                                                            background: alta.responsable_override ? '#ECFDF5' : '#EFF6FF',
                                                            color: alta.responsable_override ? '#059669' : '#1E40AF',
                                                            fontSize: '0.7rem', fontWeight: 700,
                                                        }}>{alta._responsable}</span>
                                                    ) : <span style={{ color: 'var(--neutral-300)', fontSize: '0.75rem' }}>—</span>
                                                )}
                                            </td>
                                            {/* Facturación y Circuito de Ficha */}
                                            <td className="cart__td">
                                                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', alignItems: 'flex-start' }}>
                                                    {alta._isFacturada ? (
                                                        <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexWrap: 'wrap' }}>
                                                            <span style={{
                                                                display: 'inline-flex', alignItems: 'center', gap: '4px',
                                                                padding: '2px 8px', borderRadius: 'var(--radius-full)',
                                                                background: '#ECFDF5', color: '#059669',
                                                                border: '1px solid #A7F3D0',
                                                                fontSize: '0.7rem', fontWeight: 700,
                                                                whiteSpace: 'nowrap',
                                                            }}>
                                                                <Receipt size={10} />
                                                                {alta.usuario_facturo || 'Facturada'}
                                                            </span>
                                                            {alta._isDevueltaFac && (
                                                                <span
                                                                    title={`Devuelta desde Facturación por ${alta.devuelta_por || 'Facturación'} (${formatDate(alta.devuelta_at)}) — Lista para volver a enviar al Carrito de Traspaso`}
                                                                    style={{
                                                                        display: 'inline-flex', alignItems: 'center', gap: '3px',
                                                                        padding: '2px 6px', borderRadius: 'var(--radius-full)',
                                                                        background: '#FEF2F2', color: '#DC2626',
                                                                        border: '1px solid #FECACA',
                                                                        fontSize: '0.65rem', fontWeight: 700,
                                                                        whiteSpace: 'nowrap', cursor: 'help'
                                                                    }}
                                                                >
                                                                    🔙 Devuelta FAC
                                                                </span>
                                                            )}
                                                        </div>
                                                    ) : alta._isDevueltaFac ? (
                                                        <span style={{
                                                            display: 'inline-flex', alignItems: 'center', gap: '4px',
                                                            padding: '2px 8px', borderRadius: 'var(--radius-full)',
                                                            background: '#FEF2F2', color: '#DC2626',
                                                            border: '1px solid #FECACA',
                                                            fontSize: '0.7rem', fontWeight: 700,
                                                            whiteSpace: 'nowrap',
                                                        }}>
                                                            🔙 Devuelta FAC
                                                        </span>
                                                    ) : (
                                                        <span style={{ color: 'var(--neutral-300)', fontSize: '0.72rem' }}>—</span>
                                                    )}

                                                    {/* Botón directo para saldar devolución de Facturación por entrega a mano (sin Carrito) */}
                                                    {alta._isDevueltaFac && !isReadOnly && (
                                                        <button
                                                            type="button"
                                                            onClick={e => {
                                                                e.stopPropagation();
                                                                setEntregaManoNota('');
                                                                setEntregaManoModalData(alta);
                                                            }}
                                                            title="Quitar estado de devolución sin rendir en carrito (ficha entregada a mano a Facturación)"
                                                            style={{
                                                                display: 'inline-flex', alignItems: 'center', gap: '4px',
                                                                padding: '2px 7px', borderRadius: '6px',
                                                                background: '#ECFDF5', border: '1px solid #6EE7B7',
                                                                color: '#047857', fontSize: '0.65rem', fontWeight: 700,
                                                                cursor: 'pointer', transition: 'all 0.15s', whiteSpace: 'nowrap',
                                                            }}
                                                            onMouseOver={e => {
                                                                e.currentTarget.style.background = '#059669';
                                                                e.currentTarget.style.color = '#FFFFFF';
                                                            }}
                                                            onMouseOut={e => {
                                                                e.currentTarget.style.background = '#ECFDF5';
                                                                e.currentTarget.style.color = '#047857';
                                                            }}
                                                        >
                                                            🤝 Entregada a mano
                                                        </button>
                                                    )}

                                                    {/* Indicador o Botón de Devolución a Recepción */}
                                                    {alta.ficha_estado === 'devuelta_a_recepcion' ? (
                                                        <span
                                                            title={`Ficha devuelta a Recepción (Paso 1)\nMotivo: ${alta.ficha_devolucion_motivo || 'Sin motivo'}\nPor: ${alta.ficha_devolucion_por || 'Administración'} (${formatDate(alta.ficha_devolucion_at)})`}
                                                            style={{
                                                                display: 'inline-flex', alignItems: 'center', gap: '3px',
                                                                padding: '1px 6px', borderRadius: '4px',
                                                                background: '#FEE2E2', color: '#DC2626',
                                                                border: '1px solid #FECACA',
                                                                fontSize: '0.64rem', fontWeight: 800,
                                                                cursor: 'help', whiteSpace: 'nowrap'
                                                            }}
                                                        >
                                                            <Undo2 size={9} /> Devuelta a Rec.
                                                        </span>
                                                    ) : !isReadOnly && (
                                                        <button
                                                            type="button"
                                                            onClick={e => {
                                                                e.stopPropagation();
                                                                setMotivoDevolucion('');
                                                                setResponsableDevolucion(currentUser?.nombre || currentUser?.usuario || 'Control de Altas');
                                                                setDevolverModalData(alta);
                                                            }}
                                                            title="Devolver ficha física a Recepción (Paso 1) si falta documentación o firmas"
                                                            style={{
                                                                display: 'inline-flex', alignItems: 'center', gap: '3px',
                                                                padding: '1px 6px', borderRadius: '4px',
                                                                background: 'transparent', border: '1px dashed #CBD5E1',
                                                                color: '#64748B', fontSize: '0.63rem', fontWeight: 600,
                                                                cursor: 'pointer', transition: 'all 0.15s', whiteSpace: 'nowrap'
                                                            }}
                                                            onMouseOver={e => {
                                                                e.currentTarget.style.borderColor = '#DC2626';
                                                                e.currentTarget.style.color = '#DC2626';
                                                                e.currentTarget.style.background = '#FEF2F2';
                                                            }}
                                                            onMouseOut={e => {
                                                                e.currentTarget.style.borderColor = '#CBD5E1';
                                                                e.currentTarget.style.color = '#64748B';
                                                                e.currentTarget.style.background = 'transparent';
                                                            }}
                                                        >
                                                            <Undo2 size={9} /> Devolver a Rec.
                                                        </button>
                                                    )}
                                                </div>
                                            </td>
                                        </tr>,

                                        // ── Expanded Detail ──
                                        isExpanded && (
                                            <tr key={`${alta.id}-detail`}>
                                                <td colSpan={12} style={{
                                                    padding: 0, background: 'var(--neutral-50)',
                                                    borderLeft: `4px solid ${cfg?.color || '#CBD5E1'}`,
                                                    animation: 'fadeIn 0.2s ease-out',
                                                }}>
                                                    <div style={{
                                                        display: 'grid', gridTemplateColumns: '1fr 1.5fr 1fr',
                                                        gap: 'var(--space-4)', padding: 'var(--space-4) var(--space-5)',
                                                    }}>
                                                        {/* COL 1: Datos Adicionales */}
                                                        <div>
                                                            <h4 style={{
                                                                margin: '0 0 10px', fontSize: '0.75rem', fontWeight: 700,
                                                                color: 'var(--neutral-400)', textTransform: 'uppercase', letterSpacing: '0.5px',
                                                            }}>
                                                                📋 Datos Adicionales
                                                            </h4>
                                                            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                                                                {[
                                                                    { label: 'N° Admisión', value: alta.numero_admision, icon: '🔢' },
                                                                    { label: 'Proceso', value: alta.proceso, icon: '📂' },
                                                                    { label: 'Motivo Alta', value: alta.motivo_alta, icon: '📝' },
                                                                ].map((item, i) => (
                                                                    <div key={i} style={{ display: 'flex', gap: '8px', fontSize: '0.8rem' }}>
                                                                        <span style={{ width: '22px', textAlign: 'center' }}>{item.icon}</span>
                                                                        <div>
                                                                            <div style={{ fontSize: '0.68rem', color: 'var(--neutral-400)', fontWeight: 600, textTransform: 'uppercase' }}>
                                                                                {item.label}
                                                                            </div>
                                                                            <div style={{ color: 'var(--neutral-700)', fontWeight: 500 }}>
                                                                                {item.value || '—'}
                                                                            </div>
                                                                        </div>
                                                                    </div>
                                                                ))}
                                                            </div>
                                                            {/* Tarjeta: Circuito de Ficha Física */}
                                                            <div style={{
                                                                marginTop: '12px', padding: '10px 12px', borderRadius: '8px',
                                                                background: alta.ficha_estado === 'devuelta_a_recepcion' ? '#FFF5F5' : '#F8FAFC',
                                                                border: `1.5px solid ${alta.ficha_estado === 'devuelta_a_recepcion' ? '#FCA5A5' : '#E2E8F0'}`
                                                            }}>
                                                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
                                                                    <span style={{ fontSize: '0.7rem', fontWeight: 800, color: alta.ficha_estado === 'devuelta_a_recepcion' ? '#DC2626' : '#475569', textTransform: 'uppercase', display: 'flex', alignItems: 'center', gap: '5px' }}>
                                                                        📦 Ficha Física (Recepción ➔ Altas)
                                                                    </span>
                                                                    {alta.ficha_estado === 'devuelta_a_recepcion' ? (
                                                                        <span style={{ background: '#DC2626', color: '#fff', padding: '1px 6px', borderRadius: '4px', fontSize: '0.62rem', fontWeight: 800 }}>
                                                                            DEVUELTA AL PASO 1
                                                                        </span>
                                                                    ) : (
                                                                        <span style={{ background: '#ECFDF5', color: '#059669', padding: '1px 6px', borderRadius: '4px', fontSize: '0.62rem', fontWeight: 800 }}>
                                                                            {alta.ficha_estado === 'entregada' ? 'ENTREGADA' : 'EN CIRCUITO'}
                                                                        </span>
                                                                    )}
                                                                </div>

                                                                {alta.ficha_estado === 'devuelta_a_recepcion' ? (
                                                                    <div style={{ fontSize: '0.75rem', color: '#991B1B' }}>
                                                                        <div style={{ fontWeight: 700, marginBottom: '2px' }}>
                                                                            Motivo de devolución a Recepción:
                                                                        </div>
                                                                        <div style={{ background: '#fff', padding: '6px 8px', borderRadius: '6px', border: '1px solid #FECACA', color: '#7F1D1D', fontStyle: 'italic', marginBottom: '8px' }}>
                                                                            "{alta.ficha_devolucion_motivo || 'Sin motivo especificado'}"
                                                                        </div>
                                                                        <div style={{ fontSize: '0.68rem', color: '#B91C1C', marginBottom: '8px' }}>
                                                                            Devuelta por <strong>{alta.ficha_devolucion_por || 'Administración'}</strong> el {formatDate(alta.ficha_devolucion_at)}
                                                                        </div>
                                                                        {!isReadOnly && (
                                                                            <button
                                                                                type="button"
                                                                                onClick={e => {
                                                                                    e.stopPropagation();
                                                                                    handleCancelarDevolucion(alta.id);
                                                                                }}
                                                                                style={{
                                                                                    padding: '4px 10px', borderRadius: '6px',
                                                                                    background: '#fff', border: '1px solid #DC2626',
                                                                                    color: '#DC2626', fontSize: '0.7rem', fontWeight: 700,
                                                                                    cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '4px'
                                                                                }}
                                                                            >
                                                                                <RotateCcw size={11} /> Cancelar Devolución (Reactivar)
                                                                            </button>
                                                                        )}
                                                                    </div>
                                                                ) : (
                                                                    <div>
                                                                        <div style={{ fontSize: '0.72rem', color: '#64748B', marginBottom: '8px' }}>
                                                                            Si faltan firmas, pagaré o documentación física, podés devolver la ficha a Recepción (Paso 1) indicando el motivo.
                                                                        </div>
                                                                        {!isReadOnly && (
                                                                            <button
                                                                                type="button"
                                                                                onClick={e => {
                                                                                    e.stopPropagation();
                                                                                    setMotivoDevolucion('');
                                                                                    setResponsableDevolucion(currentUser?.nombre || currentUser?.usuario || 'Control de Altas');
                                                                                    setDevolverModalData(alta);
                                                                                }}
                                                                                style={{
                                                                                    padding: '5px 12px', borderRadius: '6px',
                                                                                    background: '#DC2626', border: 'none',
                                                                                    color: '#fff', fontSize: '0.72rem', fontWeight: 700,
                                                                                    cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '5px',
                                                                                    boxShadow: '0 1px 2px rgba(220,38,38,0.2)'
                                                                                }}
                                                                            >
                                                                                <Undo2 size={12} /> Devolver Ficha a Recepción (Paso 1)
                                                                            </button>
                                                                        )}
                                                                    </div>
                                                                )}
                                                            </div>
                                                            {hcLocalStore.getAdmissionData(alta.numero_admision) && (
                                                                <div style={{ marginTop: '12px' }}>
                                                                    <button 
                                                                        onClick={(e) => { e.stopPropagation(); setShowHCTimelineFor(alta.numero_admision); }}
                                                                        style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', padding: '8px', background: '#1E293B', color: '#fff', border: 'none', borderRadius: '6px', fontSize: '0.8rem', fontWeight: 600, cursor: 'pointer', transition: 'background 0.2s' }}
                                                                        onMouseOver={e => e.currentTarget.style.background = '#0F172A'}
                                                                        onMouseOut={e => e.currentTarget.style.background = '#1E293B'}
                                                                    >
                                                                        <span style={{ fontSize: '1rem' }}>🧊</span> Ver Línea de Tiempo 3D
                                                                    </button>
                                                                </div>
                                                            )}
                                                            {/* Botón Cerrar Período (para internaciones que cruzan mes) */}
                                                            {alta._cruzaMes && (
                                                                <div style={{ marginTop: '12px', padding: '10px', borderRadius: '8px', background: alta.facturacion_cerrada_hasta ? '#F0FDF4' : '#EEF2FF', border: `1px solid ${alta.facturacion_cerrada_hasta ? '#A7F3D0' : '#C7D2FE'}` }}>
                                                                    <div style={{ fontSize: '0.7rem', fontWeight: 700, color: alta.facturacion_cerrada_hasta ? '#059669' : '#4F46E5', marginBottom: '6px', textTransform: 'uppercase' }}>
                                                                        {alta.facturacion_cerrada_hasta ? '✓ Período Cerrado' : '⏭ Internación Cruza Mes'}
                                                                    </div>
                                                                    {alta.facturacion_cerrada_hasta ? (
                                                                        <>
                                                                            <div style={{ fontSize: '0.78rem', color: '#065F46', marginBottom: '8px' }}>
                                                                                Facturación cerrada hasta: <strong>{formatDate(alta.facturacion_cerrada_hasta)}</strong>
                                                                            </div>
                                                                            <button 
                                                                                onClick={async (e) => {
                                                                                    e.stopPropagation();
                                                                                    try {
                                                                                        await reabrirPeriodoFacturacion(alta.id);
                                                                                        addToast?.('Período reabierto correctamente', 'success');
                                                                                        loadData();
                                                                                    } catch (err) {
                                                                                        addToast?.('Error: ' + err.message, 'error');
                                                                                    }
                                                                                }}
                                                                                style={{ padding: '4px 12px', borderRadius: '6px', border: '1px solid #FCA5A5', background: '#FEF2F2', color: '#DC2626', fontSize: '0.72rem', fontWeight: 600, cursor: 'pointer' }}
                                                                            >
                                                                                🔓 Reabrir Período
                                                                            </button>
                                                                        </>
                                                                    ) : (
                                                                        <>
                                                                            <div style={{ fontSize: '0.78rem', color: '#7F1D1D', marginBottom: '8px' }}>
                                                                                Facturar hasta: <strong>{formatDate(alta._fechaCierreSugerida)}</strong> y cerrar período
                                                                            </div>
                                                                            <button 
                                                                                onClick={async (e) => {
                                                                                    e.stopPropagation();
                                                                                    try {
                                                                                        await cerrarPeriodoFacturacion(alta.id, alta._fechaCierreSugerida);
                                                                                        addToast?.(`✅ Período cerrado hasta ${formatDate(alta._fechaCierreSugerida)}`, 'success');
                                                                                        loadData();
                                                                                    } catch (err) {
                                                                                        addToast?.('Error: ' + err.message, 'error');
                                                                                    }
                                                                                }}
                                                                                style={{ padding: '4px 12px', borderRadius: '6px', border: 'none', background: '#DC2626', color: '#fff', fontSize: '0.72rem', fontWeight: 600, cursor: 'pointer' }}
                                                                            >
                                                                                🔒 Cerrar Período hasta {formatDate(alta._fechaCierreSugerida)}
                                                                            </button>
                                                                        </>
                                                                    )}
                                                                </div>
                                                            )}
                                                            {/* Otras Internaciones del mismo paciente (Historial DB) */}
                                                            {(loadingHistorial || historialInternaciones.length > 1) && (
                                                                <div style={{ marginTop: '12px', padding: '10px', borderRadius: '8px', background: '#FFFBEB', border: '1px solid #FDE68A' }}>
                                                                    <div style={{ fontSize: '0.7rem', fontWeight: 700, color: '#B45309', marginBottom: '8px', textTransform: 'uppercase' }}>
                                                                        🔀 Otras Internaciones Históricas ({historialInternaciones.length > 1 ? historialInternaciones.length - 1 : '...'})
                                                                    </div>
                                                                    {loadingHistorial ? (
                                                                        <div style={{ padding: '20px', textAlign: 'center', color: '#B45309', fontSize: '0.8rem' }}>
                                                                            <Loader2 size={16} style={{ animation: 'spin 1s linear infinite', margin: '0 auto 8px' }} />
                                                                            Cargando historial de internaciones...
                                                                        </div>
                                                                    ) : (
                                                                        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.75rem' }}>
                                                                            <thead>
                                                                                <tr style={{ background: '#FEF3C7' }}>
                                                                                    {['Admisión', 'Ingreso', 'Egreso', 'Estado', 'OS', 'Doctor'].map(h => (
                                                                                        <th key={h} style={{ padding: '4px 8px', textAlign: 'left', fontWeight: 700, color: '#92400E', fontSize: '0.68rem', textTransform: 'uppercase', borderBottom: '1px solid #FDE68A' }}>{h}</th>
                                                                                    ))}
                                                                                </tr>
                                                                            </thead>
                                                                            <tbody>
                                                                                {historialInternaciones.filter(sib => sib.id !== alta.id).map(sib => {
                                                                                    const sibCfg = sib.estado ? (ALTA_ESTADOS[sib.estado] || ALTA_ESTADOS['Procesada']) : null;
                                                                                    return (
                                                                                        <tr key={sib.id} style={{ borderBottom: '1px solid #FDE68A', background: sib.facturacion_cerrada_hasta ? '#F0FDF4' : 'transparent' }}>
                                                                                            <td style={{ padding: '5px 8px', fontFamily: 'monospace', fontWeight: 600, color: '#B45309' }}>{sib.numero_admision || '—'}</td>
                                                                                            <td style={{ padding: '5px 8px', color: '#78350F' }}>{formatDate(sib.fecha_ingreso)}</td>
                                                                                            <td style={{ padding: '5px 8px', color: '#78350F' }}>{formatDate(sib.fecha_alta || sib.fecha_egreso)}</td>
                                                                                            <td style={{ padding: '5px 8px' }}>
                                                                                                {sibCfg ? (
                                                                                                    <span style={{ padding: '1px 8px', borderRadius: '4px', background: sibCfg.bg, color: sibCfg.color, fontSize: '0.68rem', fontWeight: 600 }}>
                                                                                                        {sibCfg.icon} {sibCfg.label}
                                                                                                    </span>
                                                                                                ) : <span style={{ color: '#94A3B8' }}>—</span>}
                                                                                            </td>
                                                                                            <td style={{ padding: '5px 8px', color: '#78350F', fontSize: '0.72rem' }}>{sib.cliente || '—'}</td>
                                                                                            <td style={{ padding: '5px 8px', color: '#78350F', fontSize: '0.72rem' }}>{sib.doctor || '—'}</td>
                                                                                        </tr>
                                                                                    );
                                                                                })}
                                                                            </tbody>
                                                                        </table>
                                                                    )}
                                                                </div>
                                                            )}
                                                        </div>

                                                        {/* COL 2: Observaciones (campo extenso) */}
                                                        <div>
                                                            <h4 style={{
                                                                margin: '0 0 10px', fontSize: '0.75rem', fontWeight: 700,
                                                                color: 'var(--neutral-400)', textTransform: 'uppercase', letterSpacing: '0.5px',
                                                            }}>
                                                                💬 Observaciones
                                                            </h4>
                                                            <div style={{
                                                                padding: '12px 14px', borderRadius: '10px',
                                                                background: '#fff', border: '1px solid var(--neutral-150, #E8ECF0)',
                                                                maxHeight: '200px', overflowY: 'auto',
                                                                fontSize: '0.82rem', lineHeight: 1.6,
                                                                color: alta.observaciones ? 'var(--neutral-700)' : 'var(--neutral-400)',
                                                                whiteSpace: 'pre-wrap',
                                                                wordBreak: 'break-word',
                                                            }}>
                                                                {alta.observaciones || 'Sin observaciones registradas.'}
                                                            </div>
                                                        </div>

                                                        {/* COL 3: Notas Internas */}
                                                        <div>
                                                            <h4 style={{
                                                                margin: '0 0 10px', fontSize: '0.75rem', fontWeight: 700,
                                                                color: 'var(--neutral-400)', textTransform: 'uppercase', letterSpacing: '0.5px',
                                                            }}>
                                                                📝 Notas Internas
                                                            </h4>
                                                            {editingNotas === alta.id ? (
                                                                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                                                                    <textarea
                                                                        value={notasText}
                                                                        onChange={e => setNotasText(e.target.value)}
                                                                        onClick={e => e.stopPropagation()}
                                                                        placeholder="Escribir nota interna..."
                                                                        style={{
                                                                            width: '100%', minHeight: '100px', padding: '10px 12px',
                                                                            borderRadius: '8px', border: '1px solid #6366F150',
                                                                            fontSize: '0.82rem', resize: 'vertical',
                                                                            fontFamily: 'inherit', lineHeight: 1.5,
                                                                        }}
                                                                        autoFocus
                                                                    />
                                                                    <div style={{ display: 'flex', gap: '6px' }}>
                                                                        <button
                                                                            onClick={e => { e.stopPropagation(); handleSaveNotas(alta.id); }}
                                                                            disabled={processing}
                                                                            style={{
                                                                                display: 'flex', alignItems: 'center', gap: '5px',
                                                                                padding: '6px 12px', borderRadius: '6px',
                                                                                background: '#6366F1', color: '#fff',
                                                                                border: 'none', cursor: 'pointer',
                                                                                fontSize: '0.75rem', fontWeight: 600,
                                                                            }}
                                                                        >
                                                                            <Save size={13} /> Guardar
                                                                        </button>
                                                                        <button
                                                                            onClick={e => { e.stopPropagation(); setEditingNotas(null); }}
                                                                            style={{
                                                                                padding: '6px 12px', borderRadius: '6px',
                                                                                background: '#F3F4F6', color: '#6B7280',
                                                                                border: 'none', cursor: 'pointer',
                                                                                fontSize: '0.75rem', fontWeight: 600,
                                                                            }}
                                                                        >
                                                                            Cancelar
                                                                        </button>
                                                                    </div>
                                                                </div>
                                                            ) : (
                                                                <div
                                                                    onClick={e => {
                                                                        e.stopPropagation();
                                                                        if (isReadOnly) return;
                                                                        setEditingNotas(alta.id);
                                                                        setNotasText(alta.notas_internas || '');
                                                                    }}
                                                                    style={{
                                                                        padding: '12px 14px', borderRadius: '10px',
                                                                        background: '#fff', border: '1px dashed var(--neutral-200)',
                                                                        minHeight: '80px', cursor: isReadOnly ? 'default' : 'text',
                                                                        fontSize: '0.82rem', lineHeight: 1.6,
                                                                        color: alta.notas_internas ? 'var(--neutral-700)' : 'var(--neutral-400)',
                                                                        whiteSpace: 'pre-wrap',
                                                                        transition: 'border-color 0.2s',
                                                                    }}
                                                                    onMouseOver={e => e.currentTarget.style.borderColor = '#6366F150'}
                                                                    onMouseOut={e => e.currentTarget.style.borderColor = 'var(--neutral-200)'}
                                                                >
                                                                    {alta.notas_internas || 'Clic para agregar nota interna...'}
                                                                </div>
                                                            )}
                                                        </div>
                                                    </div>
                                                </td>
                                            </tr>
                                        ),
                                    ];
                                })}
                            </tbody>
                        </table>
                    </div>

                    {/* ── Barra de Paginación Configurable ── */}
                    {sortedAltas.length > 0 && (
                        <div className="pagination-bar" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
                            <div className="pagination-bar__info" style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.78rem', color: 'var(--neutral-600)' }}>
                                    <span>Filas por página:</span>
                                    <select
                                        value={pageSize}
                                        onChange={e => { setPageSize(Number(e.target.value)); setCurrentPage(1); }}
                                        style={{ padding: '4px 8px', borderRadius: '6px', border: '1px solid var(--neutral-300)', fontSize: '0.78rem', background: '#fff', cursor: 'pointer', fontWeight: 600 }}
                                    >
                                        <option value={10}>10</option>
                                        <option value={25}>25</option>
                                        <option value={50}>50</option>
                                        <option value={100}>100</option>
                                    </select>
                                </div>
                                <span>
                                    Mostrando <strong>{paginationStart}–{paginationEnd}</strong> de <strong>{sortedAltas.length}</strong> registros
                                </span>
                            </div>
                            <div className="pagination-bar__controls">
                                <button
                                    className="pagination-btn pagination-btn--nav"
                                    disabled={currentPage === 1}
                                    onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                                >
                                    <ChevronLeft size={14} /> Anterior
                                </button>
                                {getPageNumbers().map((page, idx) =>
                                    page === '...' ? (
                                        <span key={`dots-${idx}`} className="pagination-dots">…</span>
                                    ) : (
                                        <button
                                            key={page}
                                            className={`pagination-btn${page === currentPage ? ' pagination-btn--active' : ''}`}
                                            onClick={() => setCurrentPage(page)}
                                        >
                                            {page}
                                        </button>
                                    )
                                )}
                                <button
                                    className="pagination-btn pagination-btn--nav"
                                    disabled={currentPage === totalPages}
                                    onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                                >
                                    Siguiente <ChevronRight size={14} />
                                </button>
                            </div>
                        </div>
                    )}
                    </>
                )}
            </div>

            {/* ── Floating action bar (selección) ── */}
            {selectedIds.size > 0 && !isReadOnly && (
                <div className="animate-fade-in" style={{
                    position: 'sticky', bottom: '16px',
                    display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '12px',
                    padding: '12px 24px', borderRadius: '14px',
                    background: 'linear-gradient(135deg, #312E81, #4338CA)',
                    color: '#fff', boxShadow: '0 8px 30px rgba(67,56,202,0.4)',
                    zIndex: 100,
                }}>
                    <span style={{ fontSize: '0.82rem', fontWeight: 600 }}>
                        {selectedIds.size} ficha{selectedIds.size !== 1 ? 's' : ''} seleccionada{selectedIds.size !== 1 ? 's' : ''}
                    </span>
                    <button onClick={handleEnviarAlCarrito}
                        style={{
                            display: 'flex', alignItems: 'center', gap: '6px',
                            padding: '8px 20px', borderRadius: '8px',
                            background: '#fff', color: '#4338CA',
                            border: 'none', cursor: 'pointer',
                            fontSize: '0.82rem', fontWeight: 700,
                        }}>
                        <ShoppingCart size={16} /> Enviar al Carrito
                    </button>
                    <button onClick={() => setSelectedIds(new Set())}
                        style={{
                            background: 'transparent', border: '1px solid rgba(255,255,255,0.3)',
                            color: '#fff', padding: '6px 12px', borderRadius: '8px',
                            fontSize: '0.78rem', cursor: 'pointer',
                        }}>
                        Cancelar
                    </button>
                </div>
            )}

            </>
            )}
            {/* ── Dropdown Portals ── */}
            {dropdownAnchor && (
                createPortal(
                    <>
                        <div
                            onClick={e => { e.stopPropagation(); setStatusDropdownId(null); setResponsableDropdownId(null); setDropdownAnchor(null); }}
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
                            minWidth: dropdownAnchor.type === 'status' ? '165px' : '150px',
                            animation: dropdownDir === 'up' ? 'fadeInUp 0.15s ease-out' : 'fadeIn 0.15s ease-out',
                        }}>
                            {dropdownAnchor.type === 'status' && (
                                Object.entries(ALTA_ESTADOS).map(([key, scfg]) => {
                                    const alta = sortedAltas.find(a => a.id === dropdownAnchor.id);
                                    if (!alta || key === 'Procesada') return null;
                                    const isTransferredOrBilled = !!(alta.traspaso_id || alta._isFacturada) && !alta._isDevueltaFac;
                                    const isVacioBlocked = key === 'Vacío' && isTransferredOrBilled;
                                    return (
                                        <button
                                            key={key}
                                            onClick={e => {
                                                e.stopPropagation();
                                                if (isVacioBlocked) {
                                                    addToast?.('No se puede colocar en estado "Vacío" una ficha que ya fue enviada/traspasada a Facturación.', 'warning');
                                                    return;
                                                }
                                                handleEstadoChange(dropdownAnchor.id, key);
                                            }}
                                            disabled={processing || isVacioBlocked}
                                            title={isVacioBlocked ? 'No permitido: esta ficha ya fue enviada a Facturación' : undefined}
                                            style={{
                                                display: 'flex', alignItems: 'center', gap: '8px',
                                                width: '100%', padding: '7px 12px',
                                                border: 'none', borderRadius: '6px',
                                                background: alta._effectiveEstado === key ? scfg.bg : 'transparent',
                                                color: scfg.color, cursor: isVacioBlocked ? 'not-allowed' : 'pointer',
                                                opacity: isVacioBlocked ? 0.4 : 1,
                                                fontSize: '0.76rem', fontWeight: 600,
                                                transition: 'background 0.1s',
                                                textAlign: 'left',
                                            }}
                                            onMouseOver={e => { if (!isVacioBlocked) e.currentTarget.style.background = scfg.bg; }}
                                            onMouseOut={e => { e.currentTarget.style.background = alta._effectiveEstado === key ? scfg.bg : 'transparent'; }}
                                        >
                                            <span>{scfg.icon}</span>
                                            <span>{scfg.label}</span>
                                            {alta._effectiveEstado === key && <span style={{ marginLeft: 'auto', fontSize: '0.7rem' }}>✓</span>}
                                        </button>
                                    );
                                })
                            )}
                            {dropdownAnchor.type === 'responsable' && (
                                <>
                                    <div style={{ padding: '6px 10px', fontSize: '0.65rem', fontWeight: 700, color: 'var(--neutral-400)', textTransform: 'uppercase', letterSpacing: '0.5px', borderBottom: '1px solid #F3F4F6', marginBottom: '4px' }}>Asignar Responsable</div>
                                    {/* Opción: quitar override */}
                                    {(() => {
                                        const alta = sortedAltas.find(a => a.id === dropdownAnchor.id);
                                        if (alta?.responsable_override) {
                                            return (
                                                <button
                                                    onClick={async e => {
                                                        e.stopPropagation();
                                                        try {
                                                            await updateAltaResponsable(alta.id, null);
                                                            addToast?.('Responsable vuelto a automático', 'success');
                                                            setResponsableDropdownId(null);
                                                            setDropdownAnchor(null);
                                                            loadData();
                                                        } catch (err) {
                                                            addToast?.('Error: ' + err.message, 'error');
                                                        }
                                                    }}
                                                    style={{
                                                        display: 'flex', alignItems: 'center', gap: '6px',
                                                        width: '100%', padding: '7px 12px',
                                                        border: 'none', borderRadius: '6px',
                                                        background: 'transparent', color: '#DC2626',
                                                        cursor: 'pointer', fontSize: '0.74rem', fontWeight: 600,
                                                        textAlign: 'left',
                                                    }}
                                                    onMouseOver={e => e.currentTarget.style.background = '#FEF2F2'}
                                                    onMouseOut={e => e.currentTarget.style.background = 'transparent'}
                                                >
                                                    <X size={13} /> Automático
                                                </button>
                                            );
                                        }
                                        return null;
                                    })()}
                                    {/* Opción directa: Asignarme a mí */}
                                    {(() => {
                                        const miNombre = (currentUser?.nombre || currentUser?.usuario || '').split(' ')[0].toUpperCase();
                                        if (!miNombre) return null;
                                        return (
                                            <button
                                                onClick={async e => {
                                                    e.stopPropagation();
                                                    try {
                                                        await updateAltaResponsable(dropdownAnchor.id, miNombre);
                                                        addToast?.(`Responsable → ${miNombre}`, 'success');
                                                        setResponsableDropdownId(null);
                                                        setDropdownAnchor(null);
                                                        loadData();
                                                    } catch (err) {
                                                        addToast?.('Error: ' + err.message, 'error');
                                                    }
                                                }}
                                                style={{
                                                    display: 'flex', alignItems: 'center', gap: '6px',
                                                    width: '100%', padding: '7px 12px',
                                                    border: 'none', borderRadius: '6px',
                                                    background: '#EFF6FF', color: '#1D4ED8',
                                                    cursor: 'pointer', fontSize: '0.74rem', fontWeight: 700,
                                                    textAlign: 'left', marginBottom: '4px'
                                                }}
                                                onMouseOver={e => e.currentTarget.style.background = '#DBEAFE'}
                                                onMouseOut={e => e.currentTarget.style.background = '#EFF6FF'}
                                            >
                                                <UserCheck size={13} /> Asignarme a mí ({miNombre})
                                            </button>
                                        );
                                    })()}
                                    {allResponsables.map(resp => {
                                        const alta = sortedAltas.find(a => a.id === dropdownAnchor.id);
                                        if (!alta) return null;
                                        return (
                                            <button
                                                key={resp}
                                                onClick={async e => {
                                                    e.stopPropagation();
                                                    try {
                                                        await updateAltaResponsable(dropdownAnchor.id, resp);
                                                        addToast?.(`Responsable → ${resp}`, 'success');
                                                        setResponsableDropdownId(null);
                                                        setDropdownAnchor(null);
                                                        loadData();
                                                    } catch (err) {
                                                        addToast?.('Error: ' + err.message, 'error');
                                                    }
                                                }}
                                                style={{
                                                    display: 'flex', alignItems: 'center', gap: '8px',
                                                    width: '100%', padding: '7px 12px',
                                                    border: 'none', borderRadius: '6px',
                                                    background: alta._responsable === resp ? '#EFF6FF' : 'transparent',
                                                    color: '#1E40AF', cursor: 'pointer',
                                                    fontSize: '0.74rem', fontWeight: 600,
                                                    transition: 'all 0.1s', textAlign: 'left',
                                                }}
                                                onMouseOver={e => e.currentTarget.style.background = '#EFF6FF'}
                                                onMouseOut={e => e.currentTarget.style.background = alta._responsable === resp ? '#EFF6FF' : 'transparent'}
                                            >
                                                <span>{resp}</span>
                                                {alta._responsable === resp && <span style={{ marginLeft: 'auto', fontSize: '0.7rem' }}>✓</span>}
                                            </button>
                                        );
                                    })}
                                </>
                            )}
                        </div>
                    </>,
                    document.body
                )
            )}
            {/* Modal de Devolución de Ficha Física a Recepción (Paso 1) */}
            {devolverModalData && (
                <div style={{ position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.65)', zIndex: 2000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px', backdropFilter: 'blur(3px)' }}>
                    <div style={{
                        background: '#fff', borderRadius: '16px', width: '560px', maxWidth: '100%',
                        boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)', overflow: 'hidden',
                        display: 'flex', flexDirection: 'column', animation: 'fadeIn 0.15s ease-out'
                    }}>
                        {/* Modal Header */}
                        <div style={{
                            background: 'linear-gradient(135deg, #DC2626 0%, #B91C1C 100%)',
                            padding: '16px 20px', color: '#fff', display: 'flex',
                            alignItems: 'center', justifyContent: 'space-between'
                        }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                <div style={{ width: '36px', height: '36px', borderRadius: '10px', background: 'rgba(255,255,255,0.2)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                    <Undo2 size={20} color="#fff" />
                                </div>
                                <div>
                                    <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800, letterSpacing: '-0.3px' }}>
                                        Devolver Ficha Física a Recepción
                                    </h3>
                                    <p style={{ margin: '2px 0 0 0', fontSize: '0.74rem', opacity: 0.9 }}>
                                        Circuito de Fichas · Paso 2 (Altas) ➔ Paso 1 (Recepción)
                                    </p>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => { if (!submittingDevolucion) setDevolverModalData(null); }}
                                style={{ background: 'transparent', border: 'none', color: '#fff', cursor: 'pointer', padding: '4px', borderRadius: '6px' }}
                            >
                                <X size={18} />
                            </button>
                        </div>

                        {/* Modal Body */}
                        <div style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '16px', maxHeight: '75vh', overflowY: 'auto' }}>
                            {/* Resumen de Admisión */}
                            <div style={{
                                background: '#F8FAFC', border: '1px solid #E2E8F0',
                                borderRadius: '10px', padding: '12px 14px', display: 'grid',
                                gridTemplateColumns: 'repeat(2, 1fr)', gap: '10px', fontSize: '0.8rem'
                            }}>
                                <div>
                                    <div style={{ fontSize: '0.68rem', color: '#64748B', fontWeight: 700, textTransform: 'uppercase' }}>Paciente</div>
                                    <div style={{ fontWeight: 800, color: '#0F172A' }}>{devolverModalData.paciente}</div>
                                </div>
                                <div>
                                    <div style={{ fontSize: '0.68rem', color: '#64748B', fontWeight: 700, textTransform: 'uppercase' }}>N° Admisión</div>
                                    <div style={{ fontWeight: 800, color: '#2563EB', fontFamily: 'monospace' }}>{devolverModalData.numero_admision || '—'}</div>
                                </div>
                                <div>
                                    <div style={{ fontSize: '0.68rem', color: '#64748B', fontWeight: 700, textTransform: 'uppercase' }}>Obra Social</div>
                                    <div style={{ fontWeight: 600, color: '#334155' }}>{devolverModalData.cliente || 'Particular'}</div>
                                </div>
                                <div>
                                    <div style={{ fontSize: '0.68rem', color: '#64748B', fontWeight: 700, textTransform: 'uppercase' }}>Médico / Especialidad</div>
                                    <div style={{ fontWeight: 600, color: '#334155' }}>{devolverModalData.doctor || '—'} · {devolverModalData.especialidad || '—'}</div>
                                </div>
                            </div>

                            {/* Explicación de impacto */}
                            <div style={{
                                background: '#FFF5F5', border: '1px solid #FECACA',
                                borderRadius: '10px', padding: '12px 14px', display: 'flex', gap: '10px'
                            }}>
                                <AlertTriangle size={18} color="#DC2626" style={{ flexShrink: 0, marginTop: '2px' }} />
                                <div style={{ fontSize: '0.78rem', color: '#991B1B', lineHeight: 1.45 }}>
                                    <strong>¿Qué sucederá al confirmar?</strong> La ficha pasará al estado <strong>Devuelta a Recepción</strong>. En el <em>Portal de Recepción (Paso 1)</em> verán una alerta roja destacada con el motivo indicado para que el recepcionista complete las firmas o documentación faltante y la vuelva a entregar.
                                </div>
                            </div>

                            {/* Motivos rápidos sugeridos */}
                            <div>
                                <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 700, color: '#334155', marginBottom: '6px' }}>
                                    Sugerencias rápidas de motivo (clic para seleccionar):
                                </label>
                                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                                    {[
                                        'Falta pagaré / garantía firmada',
                                        'Falta voucher o credencial de afiliado',
                                        'Falta firma o sello médico',
                                        'Falta autorización / pedido de prórroga',
                                        'Falta hoja quirúrgica / protocolo',
                                        'Ficha con datos erróneos o ilegibles'
                                    ].map((sug, i) => (
                                        <button
                                            key={i}
                                            type="button"
                                            onClick={() => {
                                                setMotivoDevolucion(prev => {
                                                    if (!prev.trim()) return sug;
                                                    if (prev.includes(sug)) return prev;
                                                    return `${prev}; ${sug}`;
                                                });
                                            }}
                                            style={{
                                                padding: '4px 10px', borderRadius: '16px',
                                                background: motivoDevolucion.includes(sug) ? '#FEE2E2' : '#F1F5F9',
                                                color: motivoDevolucion.includes(sug) ? '#991B1B' : '#475569',
                                                border: `1px solid ${motivoDevolucion.includes(sug) ? '#FCA5A5' : '#E2E8F0'}`,
                                                fontSize: '0.72rem', fontWeight: 600, cursor: 'pointer',
                                                transition: 'all 0.15s'
                                            }}
                                        >
                                            + {sug}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            {/* Campo de texto de Motivo Obligatorio */}
                            <div>
                                <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: '#0F172A', marginBottom: '6px' }}>
                                    Motivo detallado de la devolución <span style={{ color: '#DC2626' }}>*</span>
                                </label>
                                <textarea
                                    value={motivoDevolucion}
                                    onChange={e => setMotivoDevolucion(e.target.value)}
                                    placeholder="Describí exactamente qué falta o debe corregir Recepción (ej: Falta firma de pagaré y fotocopia de credencial)..."
                                    rows={3}
                                    style={{
                                        width: '100%', padding: '10px 12px', borderRadius: '8px',
                                        border: '1.5px solid #CBD5E1', fontSize: '0.82rem',
                                        outline: 'none', resize: 'vertical', fontFamily: 'inherit',
                                        boxSizing: 'border-box'
                                    }}
                                    onFocus={e => e.currentTarget.style.borderColor = '#DC2626'}
                                    onBlur={e => e.currentTarget.style.borderColor = '#CBD5E1'}
                                />
                            </div>

                            {/* Responsable de Devolución */}
                            <div>
                                <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: '#0F172A', marginBottom: '6px' }}>
                                    Responsable que devuelve:
                                </label>
                                <input
                                    type="text"
                                    value={responsableDevolucion}
                                    onChange={e => setResponsableDevolucion(e.target.value)}
                                    placeholder="Nombre del operador / sector"
                                    style={{
                                        width: '100%', padding: '8px 12px', borderRadius: '8px',
                                        border: '1px solid #CBD5E1', fontSize: '0.82rem',
                                        outline: 'none', boxSizing: 'border-box'
                                    }}
                                />
                            </div>
                        </div>

                        {/* Modal Footer */}
                        <div style={{
                            padding: '14px 20px', background: '#F8FAFC', borderTop: '1px solid #E2E8F0',
                            display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '10px'
                        }}>
                            <button
                                type="button"
                                onClick={() => setDevolverModalData(null)}
                                disabled={submittingDevolucion}
                                style={{
                                    padding: '8px 16px', borderRadius: '8px',
                                    background: '#fff', border: '1px solid #CBD5E1',
                                    color: '#475569', fontSize: '0.82rem', fontWeight: 600,
                                    cursor: submittingDevolucion ? 'not-allowed' : 'pointer'
                                }}
                            >
                                Cancelar
                            </button>
                            <button
                                type="button"
                                onClick={handleConfirmarDevolucion}
                                disabled={submittingDevolucion || !motivoDevolucion.trim()}
                                style={{
                                    padding: '8px 20px', borderRadius: '8px',
                                    background: submittingDevolucion || !motivoDevolucion.trim() ? '#94A3B8' : '#DC2626',
                                    border: 'none', color: '#fff', fontSize: '0.82rem', fontWeight: 800,
                                    cursor: submittingDevolucion || !motivoDevolucion.trim() ? 'not-allowed' : 'pointer',
                                    display: 'flex', alignItems: 'center', gap: '6px',
                                    boxShadow: '0 2px 8px rgba(220, 38, 38, 0.25)'
                                }}
                            >
                                {submittingDevolucion ? (
                                    <>
                                        <Loader2 size={15} className="spin" />
                                        Devolviendo a Recepción...
                                    </>
                                ) : (
                                    <>
                                        <Undo2 size={15} />
                                        Confirmar Devolución a Recepción
                                    </>
                                )}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Modal: Saldar Devolución de Facturación (Entrega a mano sin Carrito) */}
            {entregaManoModalData && (
                <div
                    onClick={(e) => { if (e.target === e.currentTarget && !entregaManoLoading) setEntregaManoModalData(null); }}
                    style={{ position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.5)', backdropFilter: 'blur(3px)', zIndex: 1050, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}
                >
                    <div style={{ background: '#FFFFFF', borderRadius: '14px', width: '460px', maxWidth: '94vw', overflow: 'hidden', boxShadow: '0 24px 50px rgba(15, 23, 42, 0.25)', border: '1px solid #CBD5E1' }}>
                        <div style={{ padding: '14px 18px', background: '#0D3B66', color: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                            <div>
                                <div style={{ fontSize: '0.68rem', fontWeight: 700, opacity: 0.85, textTransform: 'uppercase' }}>
                                    Saldar Devolución de Facturación
                                </div>
                                <h3 style={{ margin: '2px 0 0', fontSize: '0.98rem', fontWeight: 800 }}>
                                    🤝 Entrega a Mano (Sin Carrito)
                                </h3>
                            </div>
                            <button
                                type="button"
                                disabled={entregaManoLoading}
                                onClick={() => setEntregaManoModalData(null)}
                                style={{ width: '28px', height: '28px', borderRadius: '50%', border: 'none', background: 'rgba(255,255,255,0.18)', color: '#FFFFFF', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
                            >
                                <X size={15} />
                            </button>
                        </div>

                        <div style={{ padding: '18px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                            <div style={{ padding: '10px 12px', borderRadius: '9px', background: '#F8FAFC', border: '1px solid #E2E8F0', fontSize: '0.8rem' }}>
                                <div style={{ fontWeight: 800, color: '#0F172A' }}>{entregaManoModalData.paciente}</div>
                                <div style={{ color: '#475569', marginTop: '2px' }}>
                                    Adm: <strong>{entregaManoModalData.numero_admision || '—'}</strong> · {entregaManoModalData.cliente || '—'}
                                </div>
                            </div>

                            <div style={{ fontSize: '0.78rem', color: '#334155', lineHeight: 1.45, padding: '8px 10px', borderRadius: '8px', background: '#ECFDF5', border: '1px solid #A7F3D0' }}>
                                Esta acción quitará la etiqueta <strong>Devuelta FAC</strong> y dejará registrada la entrega a mano en las notas internas, <strong>sin volver a rendir la ficha en el Carrito de Traspaso</strong>.
                            </div>

                            <div>
                                <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 700, color: '#334155', marginBottom: '5px' }}>
                                    A quién se entrega / Comentario (opcional)
                                </label>
                                <input
                                    type="text"
                                    value={entregaManoNota}
                                    onChange={(e) => setEntregaManoNota(e.target.value)}
                                    onKeyDown={(e) => { if (e.key === 'Enter') handleConfirmarEntregaMano(); }}
                                    placeholder="Ej: Entregada en mano a Victoria con presupuesto adjunto..."
                                    style={{ width: '100%', boxSizing: 'border-box', padding: '8px 11px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.82rem' }}
                                />
                            </div>
                        </div>

                        <div style={{ padding: '12px 18px', background: '#F8FAFC', borderTop: '1px solid #E2E8F0', display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                            <button
                                type="button"
                                disabled={entregaManoLoading}
                                onClick={() => setEntregaManoModalData(null)}
                                style={{ padding: '7px 14px', borderRadius: '8px', border: '1px solid #CBD5E1', background: '#FFFFFF', color: '#334155', fontSize: '0.8rem', fontWeight: 600, cursor: 'pointer' }}
                            >
                                Cancelar
                            </button>
                            <button
                                type="button"
                                disabled={entregaManoLoading}
                                onClick={handleConfirmarEntregaMano}
                                style={{
                                    display: 'inline-flex', alignItems: 'center', gap: '6px',
                                    padding: '7px 16px', borderRadius: '8px', border: 'none',
                                    background: '#059669', color: '#FFFFFF', fontSize: '0.8rem', fontWeight: 700,
                                    cursor: entregaManoLoading ? 'wait' : 'pointer',
                                }}
                            >
                                {entregaManoLoading && <Loader2 size={14} style={{ animation: 'spin 1s linear infinite' }} />}
                                Confirmar Entrega a Mano
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Modal de Confirmación de Corte de Mes */}
            {showCorteModal && (
                <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <div style={{ background: '#fff', padding: '24px', borderRadius: '12px', width: '400px', maxWidth: '90vw', boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.1), 0 10px 10px -5px rgba(0, 0, 0, 0.04)' }}>
                        <h3 style={{ margin: '0 0 12px 0', display: 'flex', alignItems: 'center', gap: '8px', color: '#0F766E' }}>
                            <Scissors size={20} /> Ejecutar Corte de Mes
                        </h3>
                        <p style={{ margin: '0 0 16px 0', fontSize: '0.9rem', color: '#4B5563', lineHeight: '1.5' }}>
                            Se encontraron <strong>{prolongadasCount}</strong> paciente{prolongadasCount !== 1 ? 's' : ''} sin fecha de alta en el mes de <strong>{selectedMonth}</strong>.
                        </p>
                        <p style={{ margin: '0 0 24px 0', fontSize: '0.85rem', color: '#6B7280', lineHeight: '1.5', background: '#F3F4F6', padding: '10px', borderRadius: '8px' }}>
                            Al ejecutar, se marcarán las fichas actuales como <strong>"Alta Adm. Parcial"</strong> para poder cerrar el mes, y se crearán automáticamente <strong>prórrogas idénticas</strong> en el día 1 del mes siguiente para mantener la continuidad.
                        </p>
                        
                        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px' }}>
                            <button 
                                onClick={() => setShowCorteModal(false)}
                                style={{ padding: '8px 16px', borderRadius: '8px', border: '1px solid #D1D5DB', background: '#fff', cursor: 'pointer', fontSize: '0.85rem', fontWeight: 600 }}>
                                Cancelar
                            </button>
                            <button 
                                onClick={handleEjecutarCorte}
                                disabled={corteLoading || prolongadasCount === 0}
                                style={{ 
                                    padding: '8px 16px', borderRadius: '8px', border: 'none', 
                                    background: '#0D9488', color: '#fff', cursor: (corteLoading || prolongadasCount === 0) ? 'not-allowed' : 'pointer', 
                                    fontSize: '0.85rem', fontWeight: 600,
                                    display: 'flex', alignItems: 'center', gap: '6px',
                                    opacity: (corteLoading || prolongadasCount === 0) ? 0.5 : 1
                                }}>
                                {corteLoading && <Loader2 size={14} style={{ animation: 'spin 1s linear infinite' }} />}
                                {corteLoading ? 'Ejecutando...' : 'Confirmar y Ejecutar'}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
