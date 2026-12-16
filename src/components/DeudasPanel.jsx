/**
 * DeudasPanel.jsx — Panel completo de gestión de deudas
 * Features: Importador Excel, tabla deudores, ficha detalle, chat WhatsApp,
 * métricas (Top 10), seguimiento, categorización
 */
import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
    Upload, Search, Filter, DollarSign, Phone, MessageSquare,
    ChevronRight, ChevronDown, X, AlertTriangle, FileText,
    TrendingUp, Users, PhoneOff, Send, Clock, CheckCircle,
    XCircle, Edit3, Plus, ArrowLeft, RefreshCw, BarChart3,
    Eye, Banknote, UserCheck, UserX, History, Activity, Percent,
    Download, CreditCard, Calendar, Columns, Table, Maximize2, Minimize2,
} from 'lucide-react';
import {
    fetchDeudores, fetchFacturas, fetchSeguimiento, addSeguimiento,
    updateDeudorTelefono, updateDeudorCategoria, updateDeudorErrorRecepcion, importarDeudas,
    fetchMetricasDeudas, fetchWhatsAppTracking, CATEGORIAS_DEUDOR,
    updateDeudor, fetchPresupuestosPorNhc, MIN_DEUDA,
    fetchAltasPorAdmisiones, fetchPlanesPago, createPlanPago,
    marcarCuotaPagada, cancelarPlan, fetchResponsablesPorNombres,
    fetchCobros, fetchNotasCredito, fetchDeudaCanceladaInfo,
    fetchDeudasCanceladasEnPeriodo,
} from '../services/deudaService';
import { generarExcelListadoDeudas } from '../utils/deudaCobranzasExcelExporter';
import { parseDeudaExcel } from '../utils/deudaExcelParser';
import { subscribeToAllIncoming } from '../services/chatService';
import ChatWindow from './ChatWindow';
import * as XLSX from 'xlsx';
import LibreDeDeudaSubmodulo from './LibreDeDeudaSubmodulo';
import DeudasMetricasDashboard from './DeudasMetricasDashboard';
import { SkeletonTablePanel } from './SkeletonLoader';

const VIEWS = { LIST: 'list', DETAIL: 'detail', LIBRE_DEUDA: 'libre_deuda' };

export default function DeudasPanel({ addToast, currentUser }) {
    // ─── State principal ───
    const [view, setView] = useState(VIEWS.LIST);
    const [layoutMode, setLayoutMode] = useState('split'); // 'split' | 'table'
    const [activeSubmodule, setActiveSubmodule] = useState('gestion'); // 'gestion' | 'libre_deuda'
    const [libreDeudaPatient, setLibreDeudaPatient] = useState(null);
    const [deudores, setDeudores] = useState([]);

    const [loading, setLoading] = useState(true);
    const [search, setSearch] = useState('');
    const [catFilter, setCatFilter] = useState(null);
    const [errorRecepcionFilter, setErrorRecepcionFilter] = useState(false);
    const [errorRecepcionDetalle, setErrorRecepcionDetalle] = useState('');
    const [savingErrorRecepcion, setSavingErrorRecepcion] = useState(false);
    const [telFilter, setTelFilter] = useState(null); // null=todos, true=con, false=sin
    const [sortBy, setSortBy] = useState('deuda_total');
    const [sortDir, setSortDir] = useState('desc');
    const [metricas, setMetricas] = useState(null);
    const [showMetricas, setShowMetricas] = useState(false);
    const [canceladasPeriodo, setCanceladasPeriodo] = useState(null); // { canceladas: [], totalCanceladas, montoTotalIngresado }
    const [helpTooltip, setHelpTooltip] = useState(null); // index of open tooltip

    // ─── Filtros de tiempo ───
    const [datePreset, setDatePreset] = useState('todos'); // 'todos' | 'este_mes' | 'mes_pasado' | 'custom'
    const [customDateFrom, setCustomDateFrom] = useState('');
    const [customDateTo, setCustomDateTo] = useState('');
    const [dateFilterField, setDateFilterField] = useState('fecha_ultima_factura'); // 'fecha_ultima_factura' | 'deuda_cancelada_at'

    // ─── Importación ───
    const [importing, setImporting] = useState(false);
    const [importResult, setImportResult] = useState(null);
    const fileInputRef = useRef(null);

    // ─── Detail view ───
    const [selectedDeudor, setSelectedDeudor] = useState(null);
    const [facturas, setFacturas] = useState([]);
    const [cobros, setCobros] = useState([]);
    const [notasCredito, setNotasCredito] = useState([]);
    const [financialTab, setFinancialTab] = useState('facturas');
    const [seguimiento, setSeguimiento] = useState([]);
    const [whatsappTracking, setWhatsappTracking] = useState(null);
    const [presupuestos, setPresupuestos] = useState([]);
    const [detailLoading, setDetailLoading] = useState(false);
    const [editingPhone, setEditingPhone] = useState(false);
    const [phoneInput, setPhoneInput] = useState('');
    const [newNote, setNewNote] = useState('');
    const [noteType, setNoteType] = useState('nota');
    const [montoPago, setMontoPago] = useState('');

    // ─── Altas vinculadas ───
    const [altasVinculadas, setAltasVinculadas] = useState([]);

    // ─── Planes de pago ───
    const [planes, setPlanes] = useState([]);
    const [showPlanForm, setShowPlanForm] = useState(false);
    const [planForm, setPlanForm] = useState({
        montoOriginal: '', tipoInteres: 'porcentaje', tasaInteres: '',
        cantidadCuotas: '', fechaInicio: new Date().toISOString().split('T')[0],
        notas: '',
    });

    // ─── Modal Ingresar Pago Virtual ───
    const [showModalPago, setShowModalPago] = useState(false);
    const [modalPagoForm, setModalPagoForm] = useState({
        monto: '',
        fecha: new Date().toISOString().split('T')[0],
        medioPago: 'Transferencia Bancaria',
        comprobante: '',
        observaciones: '',
        cuotaId: '',
    });

    // ─── Chat ───
    const [chatOpen, setChatOpen] = useState(false);

    // ─── Paginación de cartera (10 / 30 bajo demanda para bajo consumo de RAM) ───
    const [deudorPage, setDeudorPage] = useState(1);
    const [deudorPageSize, setDeudorPageSize] = useState(10);
    useEffect(() => { setDeudorPage(1); }, [deudores.length, search, catFilter, telFilter, datePreset, sortBy, sortDir]);
    const totalDeudorPages = Math.max(1, Math.ceil(deudores.length / deudorPageSize));
    const paginatedDeudores = useMemo(() => {
        const start = (deudorPage - 1) * deudorPageSize;
        return deudores.slice(start, start + deudorPageSize);
    }, [deudores, deudorPage, deudorPageSize]);

    const empleadoNombre = currentUser?.nombre || 'Administrador';

    // ─── Refs para acceder a estado fresco en callbacks de realtime ───
    const deudoresRef = useRef([]);
    const selectedDeudorRef = useRef(null);
    useEffect(() => { deudoresRef.current = deudores; }, [deudores]);
    useEffect(() => { selectedDeudorRef.current = selectedDeudor; }, [selectedDeudor]);

    // ─── Responsables map ───
    const [responsablesMap, setResponsablesMap] = useState({});

    // ─── Load data ───
    // Computed date range based on preset
    const dateFilters = useMemo(() => {
        const now = new Date();
        switch (datePreset) {
            case 'este_mes': {
                const from = new Date(now.getFullYear(), now.getMonth(), 1);
                const to = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59);
                return { fechaDesde: from.toISOString(), fechaHasta: to.toISOString() };
            }
            case 'mes_pasado': {
                const from = new Date(now.getFullYear(), now.getMonth() - 1, 1);
                const to = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59);
                return { fechaDesde: from.toISOString(), fechaHasta: to.toISOString() };
            }
            case 'custom': {
                const result = {};
                if (customDateFrom) result.fechaDesde = new Date(customDateFrom).toISOString();
                if (customDateTo) result.fechaHasta = new Date(customDateTo + 'T23:59:59').toISOString();
                return result;
            }
            default: // 'todos'
                return {};
        }
    }, [datePreset, customDateFrom, customDateTo]);

    // Merge dateFilterField into the filters passed downstream
    const dateFiltersWithField = useMemo(() => {
        if (!dateFilters.fechaDesde && !dateFilters.fechaHasta) return dateFilters;
        return { ...dateFilters, dateField: dateFilterField };
    }, [dateFilters, dateFilterField]);

    const loadDeudores = useCallback(async () => {
        setLoading(true);
        try {
            const filters = {};
            if (catFilter) filters.categoria = catFilter;
            if (errorRecepcionFilter) filters.errorRecepcion = true;
            if (search) filters.search = search;
            if (telFilter !== null) filters.conTelefono = telFilter;
            filters.sortBy = sortBy;
            filters.sortDir = sortDir;
            // Filtros de fecha (con campo dinámico)
            if (dateFiltersWithField.fechaDesde) filters.fechaDesde = dateFiltersWithField.fechaDesde;
            if (dateFiltersWithField.fechaHasta) filters.fechaHasta = dateFiltersWithField.fechaHasta;
            if (dateFiltersWithField.dateField) filters.dateField = dateFiltersWithField.dateField;
            const data = await fetchDeudores(filters);
            setDeudores(data);
            const m = await fetchMetricasDeudas(dateFiltersWithField);
            setMetricas(m);

            // Fetch deudas canceladas filtradas por fecha de CANCELACIÓN (no de factura)
            try {
                const cp = await fetchDeudasCanceladasEnPeriodo(dateFiltersWithField);
                setCanceladasPeriodo(cp);
            } catch (e) {
                console.warn('Error cargando canceladas del período:', e);
                setCanceladasPeriodo(null);
            }

            // Fetch responsables from altas by patient name (batch, non-blocking)
            const nombres = data.map(d => d.nombre).filter(Boolean);
            if (nombres.length > 0) {
                try {
                    const rMap = await fetchResponsablesPorNombres(nombres);
                    setResponsablesMap(rMap);
                } catch (e) {
                    console.warn('Error cargando responsables:', e);
                }
            }
        } catch (err) {
            console.error('Error loading deudores:', err);
            addToast?.('Error al cargar deudores', 'error');
        } finally {
            setLoading(false);
        }
    }, [catFilter, errorRecepcionFilter, search, telFilter, sortBy, sortDir, dateFiltersWithField, addToast]);

    useEffect(() => { loadDeudores(); }, [loadDeudores]);

    // ─── REALTIME: Suscripción a mensajes entrantes de deudores ───
    useEffect(() => {
        const unsub = subscribeToAllIncoming(async (newMsg) => {
            if (newMsg.direction !== 'incoming') return;
            const phone = newMsg.phone;
            if (!phone) return;

            // Buscar si el teléfono pertenece a un deudor
            const matchedDeudor = deudoresRef.current.find(d => d.telefono === phone);
            if (!matchedDeudor) return;

            // ¡Un deudor respondió!
            const preview = (newMsg.content || '📎 Media').substring(0, 50);
            addToast?.(`💰 DEUDOR respondió — ${matchedDeudor.nombre}: ${preview}`, 'info');

            // Actualizar ultima_respuesta_at en la DB
            try {
                await updateDeudor(matchedDeudor.id, {
                    ultima_respuesta_at: new Date().toISOString(),
                });
            } catch (e) { console.warn('Error updating ultima_respuesta_at:', e); }

            // Si estamos viendo el detalle de este deudor, refrescar tracking
            const current = selectedDeudorRef.current;
            if (current && current.id === matchedDeudor.id) {
                try {
                    const tracking = await fetchWhatsAppTracking(phone);
                    setWhatsappTracking(tracking);
                    setSelectedDeudor(prev => ({
                        ...prev,
                        ultima_respuesta_at: new Date().toISOString(),
                    }));
                } catch (e) { console.warn('Error refreshing tracking:', e); }
            }
        });

        return () => unsub();
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [addToast]);

    // ─── Load detail ───
    const openDetail = useCallback(async (deudor, stayInSplitView = false) => {
        setSelectedDeudor(deudor);
        setErrorRecepcionDetalle(deudor?.error_recepcion_detalle || '');
        if (!stayInSplitView) {
            setView(VIEWS.DETAIL);
        }
        setDetailLoading(true);
        setEditingPhone(false);
        setPhoneInput(deudor.telefono || '');
        setShowPlanForm(false);
        setFinancialTab('facturas');
        setPlanForm(p => ({ ...p, montoOriginal: deudor.deuda_total || '' }));
        try {
            const [facts, segs, planesData, cobrosData, ncData, cancelInfo] = await Promise.all([
                fetchFacturas(deudor.id),
                fetchSeguimiento(deudor.id),
                fetchPlanesPago(deudor.id),
                fetchCobros(deudor.id, deudor.nhc),
                fetchNotasCredito(deudor.id, deudor.nhc),
                deudor.categoria === 'deuda_cancelada'
                    ? fetchDeudaCanceladaInfo(deudor.id)
                    : Promise.resolve(null),
            ]);
            // Enriquecer deudor con info de cancelación si existe
            if (cancelInfo?.deuda_cancelada_at) {
                setSelectedDeudor(prev => ({
                    ...prev,
                    deuda_cancelada_at: cancelInfo.deuda_cancelada_at,
                    deuda_cancelada_por: cancelInfo.deuda_cancelada_por,
                }));
            }
            setFacturas(facts);
            setCobros(cobrosData);
            setNotasCredito(ncData);
            setSeguimiento(segs);
            setPlanes(planesData);

            // Cruzar con altas administrativas vía n_admision
            const admisiones = [...new Set(facts.map(f => f.n_admision).filter(Boolean))];
            if (admisiones.length > 0) {
                try {
                    const altas = await fetchAltasPorAdmisiones(admisiones);
                    setAltasVinculadas(altas);
                } catch (e) {
                    console.warn('Error cargando altas vinculadas:', e);
                    setAltasVinculadas([]);
                }
            } else {
                setAltasVinculadas([]);
            }

            // Buscar presupuestos vinculados por NHC
            if (deudor.nhc) {
                try {
                    const presups = await fetchPresupuestosPorNhc(deudor.nhc);
                    setPresupuestos(presups);
                } catch (e) {
                    console.warn('Error cargando presupuestos:', e);
                    setPresupuestos([]);
                }
            } else {
                setPresupuestos([]);
            }
            if (deudor.telefono) {
                const tracking = await fetchWhatsAppTracking(deudor.telefono);
                setWhatsappTracking(tracking);
            } else {
                setWhatsappTracking(null);
            }
        } catch (err) {
            addToast?.('Error al cargar detalle', 'error');
        } finally {
            setDetailLoading(false);
        }
    }, [addToast]);

    const goBack = useCallback(() => {
        setView(VIEWS.LIST);
        setSelectedDeudor(null);
        loadDeudores();
    }, [loadDeudores]);

    // ─── Import Excel ───
    const [importProgress, setImportProgress] = useState(null); // { current, total, nombre }

    const handleFileSelect = useCallback(async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        if (fileInputRef.current) fileInputRef.current.value = '';

        setImporting(true);
        setImportResult(null);
        setImportProgress(null);
        try {
            addToast?.('Procesando archivo Excel...', 'info');
            const { registros, totalFilas, filasConDeuda, filasDescartadas } = await parseDeudaExcel(file);
            addToast?.(`${filasConDeuda} registros con deuda detectados. Importando...`, 'info');

            const result = await importarDeudas(registros, empleadoNombre, (progress) => {
                setImportProgress(progress);
            });
            setImportResult({
                ...result,
                totalFilas,
                filasConDeuda,
                filasDescartadasParser: filasDescartadas,
            });
            addToast?.(`Importación exitosa: ${result.pacientesNuevos} nuevos, ${result.pacientesActualizados} actualizados, ${result.pacientesConciliados || 0} conciliados a "Sin deuda"`, 'success');
            loadDeudores();
        } catch (err) {
            console.error('Import error:', err);
            addToast?.('Error al importar: ' + err.message, 'error');
        } finally {
            setImporting(false);
            setImportProgress(null);
        }
    }, [empleadoNombre, addToast, loadDeudores]);

    // ─── Phone ───
    const handleSavePhone = useCallback(async () => {
        if (!selectedDeudor) return;
        const phone = phoneInput.replace(/\D/g, '');
        if (phone && (phone.length !== 13 || !phone.startsWith('549'))) {
            addToast?.('El número debe tener 13 dígitos y comenzar con 549 (ej: 5492645438114)', 'error');
            return;
        }
        try {
            await updateDeudor(selectedDeudor.id, { telefono: phone || null, telefono_invalido: false });
            setSelectedDeudor(prev => ({ ...prev, telefono: phone || null, telefono_invalido: false }));
            setEditingPhone(false);
            if (phone) {
                await addSeguimiento(selectedDeudor.id, {
                    tipo: 'nota',
                    descripcion: `Teléfono actualizado y validado: ${phone}`,
                    usuario: empleadoNombre,
                });
                const tracking = await fetchWhatsAppTracking(phone);
                setWhatsappTracking(tracking);
            }
            addToast?.('Teléfono actualizado', 'success');
        } catch (err) {
            addToast?.('Error al guardar teléfono', 'error');
        }
    }, [selectedDeudor, phoneInput, empleadoNombre, addToast]);

    // ─── Categoría ───
    const handleChangeCategoria = useCallback(async (newCat) => {
        if (!selectedDeudor) return;

        // ─── Protección: Deuda ya cancelada no puede re-cancelarse ───
        if (newCat === 'deuda_cancelada' && selectedDeudor.categoria === 'deuda_cancelada') {
            addToast?.('⛔ Esta deuda ya fue cancelada. No se puede volver a cancelar.', 'warning');
            return;
        }

        // ─── Confirmación al cancelar deuda (genera ingreso) ───
        if (newCat === 'deuda_cancelada') {
            const ok = confirm(
                `¿Confirmás que la deuda de ${selectedDeudor.nombre} fue CANCELADA?\n\n` +
                `• Monto: $${Number(selectedDeudor.deuda_total).toLocaleString('es-AR')}\n` +
                `• Esto indica que el paciente pagó y se generó un ingreso al sanatorio.\n` +
                `• Esta acción NO se puede revertir.`
            );
            if (!ok) return;
        }

        try {
            await updateDeudorCategoria(selectedDeudor.id, newCat, empleadoNombre);
            setSelectedDeudor(prev => ({
                ...prev,
                categoria: newCat,
                ...(newCat === 'deuda_cancelada' ? {
                    deuda_cancelada_at: new Date().toISOString(),
                    deuda_cancelada_por: empleadoNombre,
                } : {}),
            }));
            const segs = await fetchSeguimiento(selectedDeudor.id);
            setSeguimiento(segs);
            addToast?.(
                newCat === 'deuda_cancelada'
                    ? `✅ Deuda cancelada — Ingreso registrado`
                    : `Categoría: ${CATEGORIAS_DEUDOR[newCat]?.label}`,
                'success'
            );
        } catch (err) {
            addToast?.(err.message || 'Error al cambiar categoría', 'error');
        }
    }, [selectedDeudor, empleadoNombre, addToast]);

    // ─── Nota ───
    const handleAddNote = useCallback(async () => {
        if (!newNote.trim() || !selectedDeudor) return;
        if (noteType === 'pago' && (!montoPago || isNaN(montoPago))) {
            addToast?.('Debe ingresar un monto válido para el pago', 'warning');
            return;
        }

        try {
            await addSeguimiento(selectedDeudor.id, {
                tipo: noteType,
                descripcion: newNote.trim(),
                monto: noteType === 'pago' ? Number(montoPago) : undefined,
                usuario: empleadoNombre,
            });
            
            // Si es un pago, actualizar el cobro virtual y el saldo pendiente real sin pisar la factura base de SALUS
            if (noteType === 'pago' && montoPago) {
                const montoNum = Number(montoPago);
                const applyPagoLocal = (d) => {
                    const deudaSalus = Number(d.deuda_salus ?? d.deuda_total) || 0;
                    const nuevoCobrado = Math.round(((Number(d.cobrado_virtual) || 0) + montoNum) * 100) / 100;
                    const isCanc = d.categoria === 'deuda_cancelada' || d.categoria === 'descuento_liquidacion';
                    const nuevoSaldo = isCanc ? 0 : Math.max(0, Math.round((deudaSalus - nuevoCobrado) * 100) / 100);
                    return {
                        ...d,
                        deuda_salus: deudaSalus,
                        cobrado_virtual: nuevoCobrado,
                        saldo_pendiente: nuevoSaldo,
                        monto_efectivo: isCanc ? deudaSalus : nuevoSaldo,
                    };
                };
                setSelectedDeudor(prev => prev ? applyPagoLocal(prev) : prev);
                setDeudores(prev => prev.map(d => d.id === selectedDeudor.id ? applyPagoLocal(d) : d));
            }

            setNewNote('');
            setMontoPago('');
            const segs = await fetchSeguimiento(selectedDeudor.id);
            setSeguimiento(segs);
            addToast?.('Registro agregado', 'success');
        } catch (err) {
            addToast?.('Error al agregar nota', 'error');
        }
    }, [selectedDeudor, newNote, noteType, montoPago, empleadoNombre, addToast]);

    // ─── Plan de Pago ───
    const handleCreatePlan = useCallback(async () => {
        if (!selectedDeudor) return;
        const { montoOriginal, tipoInteres, tasaInteres, cantidadCuotas, fechaInicio, notas } = planForm;
        if (!montoOriginal || !cantidadCuotas || Number(cantidadCuotas) < 1) {
            addToast?.('Complete monto y cantidad de cuotas', 'warning');
            return;
        }
        try {
            await createPlanPago(selectedDeudor.id, {
                montoOriginal: Number(montoOriginal),
                tipoInteres,
                tasaInteres: Number(tasaInteres) || 0,
                cantidadCuotas: Number(cantidadCuotas),
                fechaInicio,
                notas,
                usuario: empleadoNombre,
            });
            const planesData = await fetchPlanesPago(selectedDeudor.id);
            setPlanes(planesData);
            setShowPlanForm(false);
            addToast?.('Plan de pago creado', 'success');
        } catch (err) {
            addToast?.('Error al crear plan: ' + err.message, 'error');
        }
    }, [selectedDeudor, planForm, empleadoNombre, addToast]);

    const handleMarcarCuota = useCallback(async (cuotaId) => {
        try {
            const cuotaPagada = await marcarCuotaPagada(cuotaId, { fechaPago: null, comprobante: null, usuario: empleadoNombre });
            if (cuotaPagada && Number(cuotaPagada.monto) > 0 && selectedDeudor) {
                const montoNum = Number(cuotaPagada.monto);
                const applyPagoLocal = (d) => {
                    const deudaSalus = Number(d.deuda_salus ?? d.deuda_total) || 0;
                    const nuevoCobrado = Math.round(((Number(d.cobrado_virtual) || 0) + montoNum) * 100) / 100;
                    const isCanc = d.categoria === 'deuda_cancelada' || d.categoria === 'descuento_liquidacion';
                    const nuevoSaldo = isCanc ? 0 : Math.max(0, Math.round((deudaSalus - nuevoCobrado) * 100) / 100);
                    return {
                        ...d,
                        deuda_salus: deudaSalus,
                        cobrado_virtual: nuevoCobrado,
                        saldo_pendiente: nuevoSaldo,
                        monto_efectivo: isCanc ? deudaSalus : nuevoSaldo,
                    };
                };
                setSelectedDeudor(prev => prev ? applyPagoLocal(prev) : prev);
                setDeudores(prev => prev.map(d => d.id === selectedDeudor.id ? applyPagoLocal(d) : d));
            }
            const planesData = await fetchPlanesPago(selectedDeudor.id);
            setPlanes(planesData);
            const segs = await fetchSeguimiento(selectedDeudor.id);
            setSeguimiento(segs);
            addToast?.('Cuota marcada como pagada', 'success');
        } catch (err) {
            addToast?.('Error al marcar cuota', 'error');
        }
    }, [selectedDeudor, empleadoNombre, addToast]);

    const handleIngresarPagoModal = useCallback(async () => {
        if (!selectedDeudor || !modalPagoForm.monto || isNaN(modalPagoForm.monto) || Number(modalPagoForm.monto) <= 0) {
            addToast?.('Debe ingresar un monto válido', 'warning');
            return;
        }

        const montoNum = Number(modalPagoForm.monto);
        const medioText = modalPagoForm.medioPago ? ` [${modalPagoForm.medioPago}]` : '';
        const compText = modalPagoForm.comprobante ? ` Ref: ${modalPagoForm.comprobante}` : '';
        const obsText = modalPagoForm.observaciones ? ` — ${modalPagoForm.observaciones}` : '';
        const descCompleta = `Pago Cobrado Virtual${medioText}${compText}${obsText}`;

        try {
            // 1. Agregar nota de pago en seguimiento respetando la fecha de pago ingresada
            await addSeguimiento(selectedDeudor.id, {
                tipo: 'pago',
                descripcion: descCompleta,
                monto: montoNum,
                usuario: empleadoNombre,
                fecha: modalPagoForm.fecha,
            });

            // 1.5. Actualizar cobro virtual y saldo pendiente real sin pisar deuda_total de SALUS
            const deudaSalusBase = Number(selectedDeudor.deuda_salus ?? selectedDeudor.deuda_total) || 0;
            const nuevoCobradoBase = Math.round(((Number(selectedDeudor.cobrado_virtual) || 0) + montoNum) * 100) / 100;
            const deudaRestante = Math.max(0, Math.round((deudaSalusBase - nuevoCobradoBase) * 100) / 100);
            const applyPagoLocal = (d) => {
                const deudaSalus = Number(d.deuda_salus ?? d.deuda_total) || 0;
                const nuevoCobrado = Math.round(((Number(d.cobrado_virtual) || 0) + montoNum) * 100) / 100;
                const isCanc = d.categoria === 'deuda_cancelada' || d.categoria === 'descuento_liquidacion';
                const nuevoSaldo = isCanc ? 0 : Math.max(0, Math.round((deudaSalus - nuevoCobrado) * 100) / 100);
                return {
                    ...d,
                    deuda_salus: deudaSalus,
                    cobrado_virtual: nuevoCobrado,
                    saldo_pendiente: nuevoSaldo,
                    monto_efectivo: isCanc ? deudaSalus : nuevoSaldo,
                };
            };
            setSelectedDeudor(prev => prev ? applyPagoLocal(prev) : prev);
            setDeudores(prev => prev.map(d => d.id === selectedDeudor.id ? applyPagoLocal(d) : d));

            // 2. Si se seleccionó una cuota, marcarla pagada sin duplicar registro en seguimiento
            if (modalPagoForm.cuotaId) {
                await marcarCuotaPagada(modalPagoForm.cuotaId, {
                    fechaPago: modalPagoForm.fecha,
                    comprobante: modalPagoForm.comprobante || modalPagoForm.medioPago,
                    usuario: empleadoNombre,
                    skipSeguimiento: true,
                });
            }

            // 3. Recargar tracking y planes
            const segs = await fetchSeguimiento(selectedDeudor.id);
            setSeguimiento(segs);
            const planesData = await fetchPlanesPago(selectedDeudor.id);
            setPlanes(planesData);

            // 4. Calcular si se saldó la deuda total y consultar para pasar a Deuda Cancelada
            if (deudaRestante <= 0 && selectedDeudor.categoria !== 'deuda_cancelada') {
                if (window.confirm(`¡Atención! Con este pago, el paciente ha saldado la totalidad de la deuda.\n\n¿Desea cambiar la categoría a "Deuda Cancelada"?`)) {
                    await handleChangeCategoria('deuda_cancelada');
                }
            }

            setShowModalPago(false);
            setModalPagoForm({
                monto: '',
                fecha: new Date().toISOString().split('T')[0],
                medioPago: 'Transferencia Bancaria',
                comprobante: '',
                observaciones: '',
                cuotaId: '',
            });
            addToast?.(`Pago de ${formatMoney(montoNum)} registrado con éxito`, 'success');
        } catch (err) {
            console.error('Error al registrar pago:', err);
            addToast?.('Error al ingresar el pago', 'error');
        }
    }, [selectedDeudor, modalPagoForm, empleadoNombre, addToast, handleChangeCategoria]);

    const handleCancelarPlan = useCallback(async (planId) => {
        if (!confirm('¿Cancelar este plan de pago?')) return;
        try {
            await cancelarPlan(planId);
            const planesData = await fetchPlanesPago(selectedDeudor.id);
            setPlanes(planesData);
            addToast?.('Plan cancelado', 'success');
        } catch (err) {
            addToast?.('Error al cancelar plan', 'error');
        }
    }, [selectedDeudor, addToast]);

    // ─── Toggle Etiqueta Error de Recepción ───
    const handleToggleErrorRecepcion = useCallback(async (deudorTarget, nextValue, detalleOpcional = '') => {
        if (!deudorTarget?.id) return;
        setSavingErrorRecepcion(true);
        try {
            const updated = await updateDeudorErrorRecepcion(
                deudorTarget.id,
                nextValue,
                detalleOpcional,
                empleadoNombre
            );
            setDeudores(prev => {
                const mapped = prev.map(d => d.id === deudorTarget.id ? { ...d, ...updated } : d);
                return errorRecepcionFilter && !nextValue
                    ? mapped.filter(d => d.id !== deudorTarget.id)
                    : mapped;
            });
            if (selectedDeudor?.id === deudorTarget.id) {
                setSelectedDeudor(prev => ({ ...prev, ...updated }));
                setErrorRecepcionDetalle(updated.error_recepcion_detalle || '');
                try {
                    const seg = await fetchSeguimiento(deudorTarget.id);
                    setSeguimiento(seg);
                } catch (_) {}
            }
            addToast?.(
                nextValue
                    ? `Etiquetado como "Error de Recepción"`
                    : `Etiqueta "Error de Recepción" quitada`,
                'success'
            );
        } catch (err) {
            console.error('Error actualizando etiqueta error_recepcion:', err);
            addToast?.('No se pudo actualizar la etiqueta Error de Recepción', 'error');
        } finally {
            setSavingErrorRecepcion(false);
        }
    }, [empleadoNombre, errorRecepcionFilter, selectedDeudor, addToast]);

    // ─── Exportación Institucional ExcelJS (Innovación y Transformación Digital) ───
    const exportToExcel = useCallback(async () => {
        if (!deudores.length) return;
        try {
            const filtroPartes = [];
            if (errorRecepcionFilter) filtroPartes.push('Solo Error de Recepción');
            if (catFilter && CATEGORIAS_DEUDOR[catFilter]) filtroPartes.push(CATEGORIAS_DEUDOR[catFilter].label);
            if (datePreset !== 'todos') filtroPartes.push(`Período: ${datePreset}`);
            if (search) filtroPartes.push(`Búsqueda: "${search}"`);
            const filtroLabel = filtroPartes.length > 0 ? filtroPartes.join(' · ') : 'Todos los registros';

            await generarExcelListadoDeudas({
                deudores,
                responsablesMap,
                categoriasMap: CATEGORIAS_DEUDOR,
                soloErrorRecepcion: errorRecepcionFilter,
                filtroLabel,
            });
            addToast?.(`${deudores.length} registros exportados en Excel institucional`, 'success');
        } catch (err) {
            console.error('Error exportando Excel institucional:', err);
            addToast?.('Error al generar el Excel institucional', 'error');
        }
    }, [deudores, responsablesMap, errorRecepcionFilter, catFilter, datePreset, search, addToast]);

    const exportToPDF = useCallback(() => {
        if (!deudores.length) return;
        const w = window.open('', '_blank');
        const rows = deudores.map(d => {
            const cat = CATEGORIAS_DEUDOR[d.categoria] || CATEGORIAS_DEUDOR.sin_gestionar;
            const isCanc = d.categoria === 'deuda_cancelada' || d.categoria === 'descuento_liquidacion';
            const saldoReal = isCanc ? 0 : Number(d.saldo_pendiente ?? d.deuda_total) || 0;
            return `<tr>
                <td>${d.nombre}</td><td>${d.nhc}</td>
                <td style="text-align:right;font-weight:700">$${saldoReal.toLocaleString('es-AR')}</td>
                <td>${d.cantidad_facturas}</td><td>${cat.label}</td>
                <td>${d.obra_social || '—'}</td>
                <td>${d.fecha_ultima_factura ? new Date(d.fecha_ultima_factura).toLocaleDateString('es-AR') : '—'}</td>
            </tr>`;
        }).join('');
        w.document.write(`<!DOCTYPE html><html><head><title>Deudas Pacientes</title>
            <style>body{font-family:Arial;padding:20px}table{width:100%;border-collapse:collapse;margin-top:16px}
            th,td{border:1px solid #ddd;padding:8px;font-size:12px}th{background:#f5f5f5;font-weight:700}
            h1{font-size:18px;color:#0D3B66}h2{font-size:14px;color:#64748B;font-weight:400}</style></head>
            <body><h1>Gestión de Deudas — Sanatorio Argentino</h1>
            <h2>Exportado: ${new Date().toLocaleDateString('es-AR')} · ${deudores.length} pacientes · Deudas ≥ $${MIN_DEUDA.toLocaleString('es-AR')}</h2>
            <table><thead><tr><th>Paciente</th><th>NHC</th><th>Deuda</th><th>Fact.</th><th>Categoría</th><th>Cobertura</th><th>Últ. Factura</th></tr></thead>
            <tbody>${rows}</tbody></table></body></html>`);
        w.document.close();
        w.print();
    }, [deudores]);

    // ─── Helpers ───
    const formatMoney = (n) => {
        const num = Number(n) || 0;
        return num.toLocaleString('es-AR', { style: 'currency', currency: 'ARS', minimumFractionDigits: 0 });
    };
    const formatDate = (d) => d ? new Date(d).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: '2-digit' }) : '—';
    const formatDateTime = (d) => d ? new Date(d).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—';
    const timeAgo = (d) => {
        if (!d) return null;
        const mins = Math.floor((Date.now() - new Date(d).getTime()) / 60000);
        if (mins < 60) return `${mins}m`;
        const hrs = Math.floor(mins / 60);
        if (hrs < 24) return `${hrs}h`;
        const days = Math.floor(hrs / 24);
        return `${days}d`;
    };

    // ═══════════════════════════════════════
    // RENDER
    // ═══════════════════════════════════════

    if (activeSubmodule === 'metricas') {
        return (
            <div style={{ padding: '20px 28px' }}>
                {/* NAVEGACIÓN SUBMÓDULOS DEUDAS */}
                <div style={{ display: 'flex', gap: '8px', marginBottom: '20px', borderBottom: '2px solid #E2E8F0', paddingBottom: '8px' }}>
                    <button
                        onClick={() => { setActiveSubmodule('gestion'); setView(VIEWS.LIST); }}
                        style={{
                            padding: '8px 16px', borderRadius: '10px', border: 'none',
                            background: activeSubmodule === 'gestion' ? '#0D3B66' : 'transparent',
                            color: activeSubmodule === 'gestion' ? '#fff' : '#64748B',
                            fontWeight: 800, fontSize: '0.85rem', cursor: 'pointer',
                            display: 'flex', alignItems: 'center', gap: '6px', transition: 'all 0.15s'
                        }}
                    >
                        <DollarSign size={16} /> Gestión de Deudas
                    </button>
                    <button
                        onClick={() => { setActiveSubmodule('metricas'); }}
                        style={{
                            padding: '8px 16px', borderRadius: '10px', border: 'none',
                            background: activeSubmodule === 'metricas' ? '#0D3B66' : 'transparent',
                            color: activeSubmodule === 'metricas' ? '#fff' : '#64748B',
                            fontWeight: 800, fontSize: '0.85rem', cursor: 'pointer',
                            display: 'flex', alignItems: 'center', gap: '6px', transition: 'all 0.15s'
                        }}
                    >
                        <BarChart3 size={16} /> Métricas & Evolución
                    </button>
                    <button
                        onClick={() => { setActiveSubmodule('libre_deuda'); setView(VIEWS.LIBRE_DEUDA); }}
                        style={{
                            padding: '8px 16px', borderRadius: '10px', border: 'none',
                            background: activeSubmodule === 'libre_deuda' ? '#0D3B66' : 'transparent',
                            color: activeSubmodule === 'libre_deuda' ? '#fff' : '#64748B',
                            fontWeight: 800, fontSize: '0.85rem', cursor: 'pointer',
                            display: 'flex', alignItems: 'center', gap: '6px', transition: 'all 0.15s'
                        }}
                    >
                        <FileText size={16} /> Libre de Deuda
                    </button>
                </div>

                <div style={{
                    ...st.header,
                    padding: '16px 24px 0 24px',
                    alignItems: 'stretch',
                    position: 'relative',
                    overflow: 'hidden',
                    marginBottom: '20px',
                }}>
                    <div style={{
                        flex: '1 1 520px',
                        display: 'flex',
                        flexDirection: 'column',
                        justifyContent: 'center',
                        gap: '12px',
                        paddingBottom: '16px',
                        zIndex: 1,
                    }}>
                        <div>
                            <h2 style={{ ...st.headerTitle, fontSize: '1.4rem' }}>Dashboard de Métricas y Recupero de Deudas</h2>
                            <span style={st.headerSub}>Monitoreo de deuda gestionada, efectividad de cobranzas y evolución temporal del pasivo</span>
                        </div>
                        <div>
                            <button
                                onClick={() => { setActiveSubmodule('gestion'); setView(VIEWS.LIST); }}
                                style={{ ...st.btnSmall, background: '#f1f5f9', color: '#1e293b', border: '1px solid #cbd5e1' }}
                            >
                                <ArrowLeft size={14} /> Volver a la Lista
                            </button>
                        </div>
                    </div>

                    {/* Ilustración Dr. Beto — Deudas (Sin Fondo) */}
                    <div style={{
                        display: 'flex',
                        alignItems: 'flex-end',
                        justifyContent: 'center',
                        marginTop: '-6px',
                        marginRight: '4px',
                        pointerEvents: 'none',
                        userSelect: 'none',
                    }}>
                        <img
                            src="/deudas-beto.png?v=2"
                            alt="Dr. Beto - Gestión de Deudas"
                            style={{
                                height: '128px',
                                width: 'auto',
                                objectFit: 'contain',
                                objectPosition: 'bottom center',
                                display: 'block',
                                filter: 'drop-shadow(0 6px 14px rgba(15, 41, 66, 0.14))',
                            }}
                        />
                    </div>
                </div>

                <DeudasMetricasDashboard
                    onSelectPatient={(p) => {
                        const fullDeudor = deudores.find(d => d.id === p.id) || p;
                        openDetail(fullDeudor);
                        setActiveSubmodule('gestion');
                    }}
                    addToast={addToast}
                />
            </div>
        );
    }

    if (view === VIEWS.LIBRE_DEUDA || activeSubmodule === 'libre_deuda') {
        return (
            <LibreDeDeudaSubmodulo
                addToast={addToast}
                currentUser={currentUser}
                initialPatient={libreDeudaPatient}
                onBackToList={() => {
                    setView(VIEWS.LIST);
                    setActiveSubmodule('gestion');
                    setLibreDeudaPatient(null);
                }}
            />
        );
    }

    if (view === VIEWS.DETAIL && selectedDeudor) {
        return renderDetail();
    }

    return renderList();

    // ─── VISTA: LISTADO ───
    function renderList() {
        return (
            <div style={{ padding: '20px 28px' }}>
                {/* NAVEGACIÓN SUBMÓDULOS DEUDAS */}
                <div style={{ display: 'flex', gap: '8px', marginBottom: '16px', borderBottom: '2px solid #E2E8F0', paddingBottom: '8px' }}>
                    <button
                        onClick={() => { setActiveSubmodule('gestion'); setView(VIEWS.LIST); }}
                        style={{
                            padding: '8px 16px', borderRadius: '10px', border: 'none',
                            background: activeSubmodule === 'gestion' ? '#0D3B66' : 'transparent',
                            color: activeSubmodule === 'gestion' ? '#fff' : '#64748B',
                            fontWeight: 800, fontSize: '0.85rem', cursor: 'pointer',
                            display: 'flex', alignItems: 'center', gap: '6px', transition: 'all 0.15s'
                        }}
                    >
                        <DollarSign size={16} /> Gestión de Deudas
                    </button>
                    <button
                        onClick={() => { setActiveSubmodule('metricas'); }}
                        style={{
                            padding: '8px 16px', borderRadius: '10px', border: 'none',
                            background: activeSubmodule === 'metricas' ? '#0D3B66' : 'transparent',
                            color: activeSubmodule === 'metricas' ? '#fff' : '#64748B',
                            fontWeight: 800, fontSize: '0.85rem', cursor: 'pointer',
                            display: 'flex', alignItems: 'center', gap: '6px', transition: 'all 0.15s'
                        }}
                    >
                        <BarChart3 size={16} /> Métricas & Evolución
                    </button>
                    <button
                        onClick={() => { setActiveSubmodule('libre_deuda'); setView(VIEWS.LIBRE_DEUDA); }}
                        style={{
                            padding: '8px 16px', borderRadius: '10px', border: 'none',
                            background: activeSubmodule === 'libre_deuda' ? '#0D3B66' : 'transparent',
                            color: activeSubmodule === 'libre_deuda' ? '#fff' : '#64748B',
                            fontWeight: 800, fontSize: '0.85rem', cursor: 'pointer',
                            display: 'flex', alignItems: 'center', gap: '6px', transition: 'all 0.15s'
                        }}
                    >
                        <FileText size={16} /> Libre de Deuda
                    </button>
                </div>

                {/* HEADER */}
                <div style={{
                    ...st.header,
                    padding: '16px 24px 0 24px',
                    alignItems: 'stretch',
                    position: 'relative',
                    overflow: 'hidden',
                }}>
                    <div style={{
                        flex: '1 1 560px',
                        display: 'flex',
                        flexDirection: 'column',
                        justifyContent: 'center',
                        gap: '14px',
                        paddingBottom: '16px',
                        zIndex: 1,
                    }}>
                        <div style={st.headerLeft}>
                            <div style={{ ...st.iconBadge, background: 'linear-gradient(135deg, #F59E0B, #D97706)' }}>
                                <img src="/logosanatorio.png" alt="SA" style={{ width: 22, height: 22, objectFit: 'contain' }} />
                            </div>

                            <div>
                                <h2 style={st.headerTitle}>Gestión de Deudas</h2>
                            </div>
                        </div>

                        <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                            {/* Selector de Layout: Split View vs Tabla */}
                            <div style={{
                                display: 'inline-flex', padding: '3px', background: '#F1F5F9',
                                borderRadius: '10px', border: '1px solid #E2E8F0', marginRight: '4px'
                            }}>
                                <button
                                    onClick={() => setLayoutMode('split')}
                                    title="Vista Dividida: lista y ficha en vivo simultáneas"
                                    style={{
                                        display: 'flex', alignItems: 'center', gap: '5px',
                                        padding: '5px 12px', borderRadius: '7px', border: 'none',
                                        fontSize: '0.75rem', fontWeight: layoutMode === 'split' ? 800 : 600,
                                        background: layoutMode === 'split' ? '#FFFFFF' : 'transparent',
                                        color: layoutMode === 'split' ? '#0D3B66' : '#64748B',
                                        boxShadow: layoutMode === 'split' ? '0 1px 3px rgba(0,0,0,0.08)' : 'none',
                                        cursor: 'pointer', transition: 'all 0.15s ease'
                                    }}
                                >
                                    <Columns size={13} /> Split View
                                </button>
                                <button
                                    onClick={() => setLayoutMode('table')}
                                    title="Vista tradicional: tabla ancha completa"
                                    style={{
                                        display: 'flex', alignItems: 'center', gap: '5px',
                                        padding: '5px 12px', borderRadius: '7px', border: 'none',
                                        fontSize: '0.75rem', fontWeight: layoutMode === 'table' ? 800 : 600,
                                        background: layoutMode === 'table' ? '#FFFFFF' : 'transparent',
                                        color: layoutMode === 'table' ? '#0D3B66' : '#64748B',
                                        boxShadow: layoutMode === 'table' ? '0 1px 3px rgba(0,0,0,0.08)' : 'none',
                                        cursor: 'pointer', transition: 'all 0.15s ease'
                                    }}
                                >
                                    <Table size={13} /> Tabla
                                </button>
                            </div>

                            <button onClick={exportToExcel} style={{ ...st.btnSmall, background: '#16A34A', color: '#fff', border: 'none' }} disabled={!deudores.length}>
                                <Download size={14} /> Excel
                            </button>
                            <button onClick={exportToPDF} style={{ ...st.btnSmall, background: '#DC2626', color: '#fff', border: 'none' }} disabled={!deudores.length}>
                                <Download size={14} /> PDF
                            </button>
                            <button onClick={() => setShowMetricas(p => !p)} style={st.btnSmall}>
                                <BarChart3 size={14} /> {showMetricas ? 'Ocultar' : 'Métricas'}
                            </button>
                        </div>
                    </div>

                    {/* Ilustración Dr. Beto — Deudas (Sin Fondo) */}
                    <div style={{
                        display: 'flex',
                        alignItems: 'flex-end',
                        justifyContent: 'center',
                        marginTop: '-6px',
                        marginRight: '4px',
                        pointerEvents: 'none',
                        userSelect: 'none',
                    }}>
                        <img
                            src="/deudas-beto.png?v=2"
                            alt="Dr. Beto - Gestión de Deudas"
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

                {/* PROGRESS BAR */}
                {importing && importProgress && (
                    <div style={{
                        background: '#F0F9FF', border: '1px solid #BAE6FD', borderRadius: '12px',
                        padding: '14px 18px', marginBottom: '12px',
                    }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                            <span style={{ fontSize: '0.82rem', fontWeight: 700, color: '#0369A1' }}>
                                <RefreshCw size={13} style={{ animation: 'spin 1s linear infinite', marginRight: '6px', verticalAlign: 'middle' }} />
                                Importando pacientes...
                            </span>
                            <span style={{ fontSize: '0.82rem', fontWeight: 800, color: '#0369A1' }}>
                                {importProgress.current} / {importProgress.total} ({Math.round((importProgress.current / importProgress.total) * 100)}%)
                            </span>
                        </div>
                        <div style={{ background: '#E0F2FE', borderRadius: '6px', height: '8px', overflow: 'hidden' }}>
                            <div style={{
                                width: `${(importProgress.current / importProgress.total) * 100}%`,
                                height: '100%', borderRadius: '6px',
                                background: 'linear-gradient(90deg, #3B82F6, #0EA5E9)',
                                transition: 'width 0.3s ease',
                            }} />
                        </div>
                        <div style={{ fontSize: '0.72rem', color: '#64748B', marginTop: '6px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            Procesando: {importProgress.nombre}
                        </div>
                    </div>
                )}

                {/* IMPORT RESULT */}
                {importResult && (
                    <div style={st.importResult}>
                        <CheckCircle size={16} style={{ color: '#16A34A' }} />
                        <span>
                            <strong>Importación completada:</strong> {importResult.pacientesNuevos} nuevos, {importResult.pacientesActualizados} actualizados, {importResult.filasImportadas} facturas procesadas
                            {importResult.filasIgnoradas > 0 && ` · ${importResult.filasIgnoradas + importResult.filasDescartadasParser} descartadas (sin deuda o sin NHC)`}
                        </span>
                        <button onClick={() => setImportResult(null)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#64748B' }}>
                            <X size={14} />
                        </button>
                    </div>
                )}



                {/* MÉTRICAS EXPANDIDAS — GRÁFICOS Y ANALÍTICAS */}
                {showMetricas && (
                    <div style={{ marginBottom: '24px' }}>
                        <DeudasMetricasDashboard
                            onSelectPatient={(p) => {
                                const fullDeudor = deudores.find(d => d.id === p.id) || p;
                                openDetail(fullDeudor);
                            }}
                            addToast={addToast}
                        />
                    </div>
                )}

                {showMetricas && metricas && (
                    <div style={st.metricasPanel}>
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '16px' }}>
                            {/* Top 10 */}
                            <div style={st.metricaCard}>
                                <h4 style={st.metricaTitle}><TrendingUp size={14} /> Top 10 Mayor Deuda</h4>
                                {metricas.top10.map((p, i) => (
                                    <div key={p.id} style={st.topRow}
                                        onClick={() => openDetail(p)}
                                    >
                                        <span style={{
                                            ...st.topRank,
                                            background: i < 3 ? '#FEF3C7' : '#F1F5F9',
                                            color: i < 3 ? '#D97706' : '#64748B',
                                        }}>
                                            {i + 1}
                                        </span>
                                        <div style={{ flex: 1, minWidth: 0 }}>
                                            <span style={st.topName}>{p.nombre}</span>
                                            <span style={st.topNhc}>NHC: {p.nhc}</span>
                                        </div>
                                        <span style={st.topAmount}>{formatMoney(p.deuda_total)}</span>
                                    </div>
                                ))}
                            </div>
                            
                            {/* Por categoría */}
                            <div style={st.metricaCard}>
                                <h4 style={st.metricaTitle}><Filter size={14} /> Por Categoría</h4>
                                {Object.entries(CATEGORIAS_DEUDOR).map(([key, cfg]) => {
                                    const dato = metricas.porCategoria[key] || { count: 0, monto: 0 };
                                    return (
                                        <div key={key} style={st.catRow}>
                                            <span style={{ ...st.catDot, background: cfg.color }}>{cfg.icon}</span>
                                            <span style={{ flex: 1, fontSize: '0.82rem', fontWeight: 600, color: '#0D3B66' }}>{cfg.label}</span>
                                            <span style={{ fontSize: '0.82rem', fontWeight: 700, color: '#475569' }}>{dato.count}</span>
                                            <span style={{ fontSize: '0.78rem', color: '#94A3B8', minWidth: '100px', textAlign: 'right' }}>
                                                {formatMoney(dato.monto)}
                                            </span>
                                        </div>
                                    );
                                })}
                                <div style={{ ...st.catRow, marginTop: '8px', borderTop: '1px solid #E2E8F0', paddingTop: '8px' }}>
                                    <span style={{ flex: 1, fontSize: '0.82rem', fontWeight: 800, color: '#0D3B66' }}>Total</span>
                                    <span style={{ fontSize: '0.82rem', fontWeight: 800, color: '#0D3B66' }}>{metricas.total}</span>
                                    <span style={{ fontSize: '0.82rem', fontWeight: 800, color: '#0D3B66', minWidth: '100px', textAlign: 'right' }}>
                                        {formatMoney(metricas.deudaTotal)}
                                    </span>
                                </div>
                            </div>

                            {/* KPIs de Eficiencia */}
                            <div style={st.metricaCard}>
                                <h4 style={st.metricaTitle}><Activity size={14} /> KPIs de Recuperación</h4>
                                
                                <div style={st.kpiRow}>
                                    <Percent size={16} color="#3B82F6" />
                                    <div style={{ flex: 1 }}>
                                        <div style={st.kpiLabel}>Tasa de Contactabilidad</div>
                                        <div style={st.kpiSub}>Deudores con tel. vs contactados</div>
                                    </div>
                                    <div style={st.kpiValue}>{metricas.tasaContactabilidad}%</div>
                                </div>

                                <div style={st.kpiRow}>
                                    <MessageSquare size={16} color="#16A34A" />
                                    <div style={{ flex: 1 }}>
                                        <div style={st.kpiLabel}>Tasa de Respuesta</div>
                                        <div style={st.kpiSub}>Contactados vs respondieron</div>
                                    </div>
                                    <div style={st.kpiValue}>{metricas.tasaRespuesta}%</div>
                                </div>

                                <div style={st.kpiRow}>
                                    <Banknote size={16} color="#D97706" />
                                    <div style={{ flex: 1 }}>
                                        <div style={st.kpiLabel}>Ticket Promedio</div>
                                        <div style={st.kpiSub}>Deuda media x paciente</div>
                                    </div>
                                    <div style={st.kpiValue}>{formatMoney(metricas.promedioPorPaciente)}</div>
                                </div>

                                <div style={st.kpiRow}>
                                    <UserX size={16} color="#EF4444" />
                                    <div style={{ flex: 1 }}>
                                        <div style={st.kpiLabel}>Pendientes de Gestión</div>
                                        <div style={st.kpiSub}>Con teléfono, sin contactar</div>
                                    </div>
                                    <div style={{ ...st.kpiValue, color: '#EF4444' }}>
                                        {metricas.conTelefono - metricas.contactados} pac.
                                    </div>
                                </div>

                                <div style={{ ...st.kpiRow, borderBottom: 'none', marginBottom: 0, background: metricas.totalCanceladas > 0 ? '#E0E7FF40' : 'transparent', borderRadius: '8px', padding: '10px 8px' }}>
                                    <Banknote size={16} color="#6366F1" />
                                    <div style={{ flex: 1 }}>
                                        <div style={st.kpiLabel}>Tasa de Recuperación</div>
                                        <div style={st.kpiSub}>Deudas canceladas / total</div>
                                    </div>
                                    <div style={{ ...st.kpiValue, color: '#6366F1' }}>
                                        {metricas.tasaRecuperacion}%
                                    </div>
                                </div>
                            </div>
                        </div>

                        {/* ─── PANEL DETALLADO: Ingresos por Deuda Cancelada ─── */}
                        {canceladasPeriodo && canceladasPeriodo.totalCanceladas > 0 && (
                            <div style={{
                                marginTop: '16px', padding: '20px',
                                background: 'linear-gradient(135deg, #E0E7FF 0%, #EDE9FE 50%, #E0E7FF 100%)',
                                borderRadius: '16px', border: '1px solid #A5B4FC',
                            }}>
                                {/* Header */}
                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                        <div style={{
                                            width: '36px', height: '36px', borderRadius: '10px',
                                            background: 'linear-gradient(135deg, #6366F1, #8B5CF6)',
                                            display: 'flex', alignItems: 'center', justifyContent: 'center',
                                            boxShadow: '0 3px 10px rgba(99,102,241,0.3)',
                                        }}>
                                            <Banknote size={18} style={{ color: '#fff' }} />
                                        </div>
                                        <div>
                                            <h4 style={{ margin: 0, fontSize: '0.95rem', fontWeight: 800, color: '#312E81' }}>
                                                💰 Ingresos por Deuda Cancelada
                                            </h4>
                                            <p style={{ margin: '2px 0 0', fontSize: '0.68rem', color: '#6366F1', fontWeight: 500 }}>
                                                {datePreset === 'todos'
                                                    ? 'Todos los períodos — Mostrando todas las deudas que fueron pagadas por pacientes'
                                                    : datePreset === 'este_mes'
                                                        ? `${new Date().toLocaleDateString('es-AR', { month: 'long', year: 'numeric' })} — Deudas que fueron pagadas ESTE MES (independientemente de cuándo se originó la deuda)`
                                                        : datePreset === 'mes_pasado'
                                                            ? 'Mes pasado — Deudas que fueron pagadas el mes anterior'
                                                            : 'Período personalizado — Deudas pagadas en el rango seleccionado'
                                                }
                                            </p>
                                        </div>
                                    </div>
                                    <div style={{ textAlign: 'right' }}>
                                        <div style={{ fontSize: '1.3rem', fontWeight: 900, color: '#312E81', letterSpacing: '-0.5px' }}>
                                            {formatMoney(canceladasPeriodo.montoTotalIngresado)}
                                        </div>
                                        <div style={{ fontSize: '0.65rem', color: '#6366F1', fontWeight: 600 }}>
                                            {canceladasPeriodo.totalCanceladas} deuda{canceladasPeriodo.totalCanceladas !== 1 ? 's' : ''} cancelada{canceladasPeriodo.totalCanceladas !== 1 ? 's' : ''}
                                        </div>
                                    </div>
                                </div>

                                {/* Explicación para el usuario */}
                                <div style={{
                                    padding: '10px 14px', borderRadius: '10px',
                                    background: 'rgba(255,255,255,0.7)', border: '1px solid #C7D2FE',
                                    marginBottom: '14px', fontSize: '0.72rem', color: '#4338CA',
                                    lineHeight: '1.5',
                                }}>
                                    <strong>¿Qué estás viendo?</strong> Esta sección muestra los pacientes que <strong>efectivamente pagaron</strong> su deuda
                                    en el período seleccionado. La fecha que importa es <strong>cuándo se registró el pago</strong> (no cuándo se originó la deuda).
                                    Por ejemplo: una deuda de abril que se pagó en junio aparece en el reporte de junio como ingreso.
                                    Cada fila representa un ingreso real al sanatorio.
                                </div>

                                {/* Tabla de canceladas */}
                                <div style={{
                                    background: 'rgba(255,255,255,0.85)', borderRadius: '12px',
                                    border: '1px solid #C7D2FE', overflow: 'hidden',
                                }}>
                                    <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                                        <thead>
                                            <tr>
                                                <th style={{ ...st.th, background: '#EEF2FF', color: '#4338CA', borderColor: '#C7D2FE' }}>Paciente</th>
                                                <th style={{ ...st.th, background: '#EEF2FF', color: '#4338CA', borderColor: '#C7D2FE', width: '80px' }}>NHC</th>
                                                <th style={{ ...st.th, background: '#EEF2FF', color: '#4338CA', borderColor: '#C7D2FE', width: '130px', textAlign: 'right' }}>Monto Pagado</th>
                                                <th style={{ ...st.th, background: '#EEF2FF', color: '#4338CA', borderColor: '#C7D2FE', width: '130px' }}>Fecha Pago</th>
                                                <th style={{ ...st.th, background: '#EEF2FF', color: '#4338CA', borderColor: '#C7D2FE', width: '100px' }}>Deuda Original</th>
                                                <th style={{ ...st.th, background: '#EEF2FF', color: '#4338CA', borderColor: '#C7D2FE', width: '120px' }}>Registrado por</th>
                                                <th style={{ ...st.th, background: '#EEF2FF', color: '#4338CA', borderColor: '#C7D2FE', width: '36px' }}></th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {canceladasPeriodo.canceladas.map(c => (
                                                <tr key={c.id}
                                                    style={{ ...st.tr, borderColor: '#E0E7FF' }}
                                                    onClick={() => openDetail(c)}
                                                    onMouseEnter={e => e.currentTarget.style.background = '#F5F3FF'}
                                                    onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                                                >
                                                    <td style={st.td}>
                                                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                                            <span style={{
                                                                width: '24px', height: '24px', borderRadius: '6px',
                                                                background: '#6366F1', color: '#fff',
                                                                display: 'flex', alignItems: 'center', justifyContent: 'center',
                                                                fontSize: '0.65rem', fontWeight: 800, flexShrink: 0,
                                                            }}>✓</span>
                                                            <span style={{ fontWeight: 700, color: '#0D3B66', fontSize: '0.85rem' }}>{c.nombre}</span>
                                                        </div>
                                                    </td>
                                                    <td style={{ ...st.td, fontFamily: 'monospace', fontSize: '0.78rem', color: '#64748B' }}>{c.nhc}</td>
                                                    <td style={{ ...st.td, textAlign: 'right', fontWeight: 800, color: '#16A34A', fontSize: '0.9rem' }}>
                                                        {formatMoney(c.deuda_total)}
                                                    </td>
                                                    <td style={st.td}>
                                                        <div style={{ fontSize: '0.78rem', fontWeight: 600, color: '#4338CA' }}>
                                                            {new Date(c.deuda_cancelada_at || c.updated_at).toLocaleDateString('es-AR', { day: '2-digit', month: 'short', year: 'numeric' })}
                                                        </div>
                                                        <div style={{ fontSize: '0.65rem', color: '#94A3B8' }}>
                                                            {new Date(c.deuda_cancelada_at || c.updated_at).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })}
                                                        </div>
                                                    </td>
                                                    <td style={st.td}>
                                                        <span style={{ fontSize: '0.72rem', color: '#94A3B8' }}>
                                                            {c.fecha_ultima_factura
                                                                ? new Date(c.fecha_ultima_factura).toLocaleDateString('es-AR', { day: '2-digit', month: 'short', year: '2-digit' })
                                                                : '—'}
                                                        </span>
                                                    </td>
                                                    <td style={st.td}>
                                                        <span style={{
                                                            padding: '3px 10px', borderRadius: '12px',
                                                            background: '#EEF2FF', color: '#4338CA',
                                                            fontSize: '0.68rem', fontWeight: 600,
                                                            whiteSpace: 'nowrap',
                                                        }}>
                                                            {c.deuda_cancelada_por || '—'}
                                                        </span>
                                                    </td>
                                                    <td style={st.td}>
                                                        <ChevronRight size={14} style={{ color: '#A5B4FC' }} />
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                    {/* Footer resumen */}
                                    <div style={{
                                        display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                                        padding: '12px 16px', background: '#EEF2FF', borderTop: '1px solid #C7D2FE',
                                    }}>
                                        <span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#4338CA' }}>
                                            Total ingresado en el período
                                        </span>
                                        <span style={{ fontSize: '1rem', fontWeight: 900, color: '#312E81' }}>
                                            {formatMoney(canceladasPeriodo.montoTotalIngresado)}
                                        </span>
                                    </div>
                                </div>
                            </div>
                        )}
                    </div>
                )}

                {/* ═══ FILTROS — REDISEÑO UX ═══ */}
                <div style={{
                    display: 'flex', flexDirection: 'column', gap: '0',
                    marginBottom: '16px', borderRadius: '16px',
                    background: 'rgba(255,255,255,0.92)', backdropFilter: 'blur(8px)',
                    border: '1px solid rgba(226,232,240,0.6)',
                    boxShadow: '0 2px 12px rgba(0,0,0,0.03)',
                    overflow: 'hidden',
                }}>
                    {/* ─── ROW 1: Búsqueda + Teléfono ─── */}
                    <div style={{
                        display: 'flex', alignItems: 'center', gap: '10px',
                        padding: '12px 16px',
                        borderBottom: '1px solid #F1F5F9',
                    }}>
                        <div style={{
                            flex: 1, display: 'flex', alignItems: 'center', gap: '10px',
                            padding: '8px 14px', borderRadius: '10px',
                            background: '#F8FAFC', border: '1.5px solid #E2E8F0',
                            transition: 'border-color 0.2s',
                        }}>
                            <Search size={15} style={{ color: '#94A3B8', flexShrink: 0 }} />
                            <input
                                type="text"
                                placeholder="Buscar por nombre, NHC o teléfono..."
                                value={search}
                                onChange={e => setSearch(e.target.value)}
                                style={{
                                    flex: 1, border: 'none', background: 'none', outline: 'none',
                                    fontSize: '0.85rem', color: '#0D3B66', fontWeight: 500,
                                }}
                            />
                            {search && <button onClick={() => setSearch('')} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#94A3B8', padding: '2px', display: 'flex' }}><X size={14} /></button>}
                        </div>
                    </div>

                    {/* ─── ROW 2: Categorías ─── */}
                    <div style={{
                        display: 'flex', alignItems: 'center', gap: '6px',
                        padding: '10px 16px',
                        borderBottom: '1px solid #F1F5F9',
                        overflowX: 'auto',
                    }}>
                        <span style={{
                            fontSize: '0.62rem', fontWeight: 700, color: '#94A3B8',
                            textTransform: 'uppercase', letterSpacing: '0.06em',
                            marginRight: '4px', flexShrink: 0, whiteSpace: 'nowrap',
                        }}>Estado</span>
                        <button
                            onClick={() => setCatFilter(null)}
                            style={{
                                padding: '5px 12px', borderRadius: '8px',
                                border: catFilter === null ? '1.5px solid #93C5FD' : '1.5px solid transparent',
                                background: catFilter === null ? '#EFF6FF' : 'transparent',
                                fontSize: '0.72rem', fontWeight: catFilter === null ? 700 : 600,
                                color: catFilter === null ? '#2563EB' : '#64748B',
                                cursor: 'pointer', transition: 'all 0.15s',
                                whiteSpace: 'nowrap',
                            }}
                        >
                            Todos
                        </button>
                        {Object.entries(CATEGORIAS_DEUDOR).map(([key, cfg]) => {
                            const isActive = catFilter === key;
                            return (
                                <button
                                    key={key}
                                    onClick={() => setCatFilter(key)}
                                    style={{
                                        display: 'flex', alignItems: 'center', gap: '5px',
                                        padding: '5px 10px', borderRadius: '8px',
                                        border: isActive ? `1.5px solid ${cfg.color}40` : '1.5px solid transparent',
                                        background: isActive ? cfg.bg : 'transparent',
                                        fontSize: '0.72rem', fontWeight: isActive ? 700 : 500,
                                        color: isActive ? cfg.color : '#64748B',
                                        cursor: 'pointer', transition: 'all 0.15s',
                                        whiteSpace: 'nowrap',
                                    }}
                                >
                                    <span style={{
                                        width: '7px', height: '7px', borderRadius: '50%',
                                        background: cfg.color, flexShrink: 0,
                                        opacity: isActive ? 1 : 0.5,
                                    }} />
                                    {cfg.label}
                                </button>
                            );
                        })}

                        <div style={{ width: '1px', height: '20px', background: '#E2E8F0', margin: '0 4px', flexShrink: 0 }} />

                        {/* Filtro etiqueta: Error de Recepción */}
                        <button
                            onClick={() => setErrorRecepcionFilter(prev => !prev)}
                            title="Filtrar únicamente deudas originadas por Error de Recepción (exportables en Excel)"
                            style={{
                                display: 'flex', alignItems: 'center', gap: '5px',
                                padding: '5px 12px', borderRadius: '8px',
                                border: errorRecepcionFilter ? '1.5px solid #E11D48' : '1.5px solid #FECDD3',
                                background: errorRecepcionFilter ? '#E11D48' : '#FFF1F2',
                                fontSize: '0.72rem', fontWeight: 700,
                                color: errorRecepcionFilter ? '#FFFFFF' : '#BE123C',
                                cursor: 'pointer', transition: 'all 0.15s',
                                whiteSpace: 'nowrap', flexShrink: 0,
                                boxShadow: errorRecepcionFilter ? '0 2px 6px rgba(225,29,72,0.28)' : 'none',
                            }}
                        >
                            🚨 Error de Recepción
                        </button>
                    </div>

                    {/* ─── ROW 3: Filtro temporal ─── */}
                    <div style={{
                        display: 'flex', alignItems: 'center', gap: '10px',
                        padding: '10px 16px',
                        background: '#FAFBFE',
                    }}>
                        <Calendar size={14} style={{ color: '#94A3B8', flexShrink: 0 }} />

                        {/* Segmented control: campo de fecha */}
                        <div style={{
                            display: 'flex', gap: '2px', padding: '3px',
                            background: '#EEF2FF', borderRadius: '8px', flexShrink: 0,
                        }}>
                            {[
                                { id: 'fecha_ultima_factura', label: 'Fecha Factura', icon: '📄' },
                                { id: 'deuda_cancelada_at', label: 'Cambio Estado', icon: '🔄' },
                            ].map(f => (
                                <button
                                    key={f.id}
                                    onClick={() => setDateFilterField(f.id)}
                                    style={{
                                        padding: '5px 10px', borderRadius: '6px', border: 'none',
                                        fontSize: '0.7rem', fontWeight: 600, cursor: 'pointer',
                                        transition: 'all 0.2s',
                                        background: dateFilterField === f.id ? '#fff' : 'transparent',
                                        color: dateFilterField === f.id ? '#4F46E5' : '#94A3B8',
                                        boxShadow: dateFilterField === f.id ? '0 1px 4px rgba(79,70,229,0.12)' : 'none',
                                    }}
                                >
                                    {f.icon} {f.label}
                                </button>
                            ))}
                        </div>

                        <div style={{ width: '1px', height: '20px', background: '#E2E8F0', flexShrink: 0 }} />

                        {/* Period pills */}
                        <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap', flex: 1 }}>
                            {[
                                { id: 'todos', label: 'Todo el historial' },
                                { id: 'este_mes', label: 'Este mes' },
                                { id: 'mes_pasado', label: 'Mes pasado' },
                                { id: 'custom', label: 'Personalizado' },
                            ].map(p => {
                                const isActive = datePreset === p.id;
                                return (
                                    <button
                                        key={p.id}
                                        onClick={() => setDatePreset(p.id)}
                                        style={{
                                            padding: '5px 12px', borderRadius: '8px',
                                            border: isActive ? '1.5px solid #86EFAC' : '1.5px solid transparent',
                                            background: isActive ? '#F0FDF4' : 'transparent',
                                            fontSize: '0.72rem', fontWeight: isActive ? 700 : 500,
                                            color: isActive ? '#16A34A' : '#64748B',
                                            cursor: 'pointer', transition: 'all 0.15s',
                                            whiteSpace: 'nowrap',
                                        }}
                                    >
                                        {p.label}
                                    </button>
                                );
                            })}
                        </div>

                        {/* Custom date inputs */}
                        {datePreset === 'custom' && (
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                                <input
                                    type="date"
                                    value={customDateFrom}
                                    onChange={e => setCustomDateFrom(e.target.value)}
                                    style={{
                                        padding: '5px 8px', borderRadius: '8px',
                                        border: `1.5px solid ${customDateFrom ? '#93C5FD' : '#E2E8F0'}`,
                                        background: customDateFrom ? '#EFF6FF' : '#fff',
                                        fontSize: '0.75rem', fontWeight: 600, color: '#0D3B66',
                                        outline: 'none', cursor: 'text',
                                    }}
                                />
                                <span style={{ fontSize: '0.75rem', color: '#CBD5E1', fontWeight: 600 }}>→</span>
                                <input
                                    type="date"
                                    value={customDateTo}
                                    onChange={e => setCustomDateTo(e.target.value)}
                                    style={{
                                        padding: '5px 8px', borderRadius: '8px',
                                        border: `1.5px solid ${customDateTo ? '#93C5FD' : '#E2E8F0'}`,
                                        background: customDateTo ? '#EFF6FF' : '#fff',
                                        fontSize: '0.75rem', fontWeight: 600, color: '#0D3B66',
                                        outline: 'none', cursor: 'text',
                                    }}
                                />
                            </div>
                        )}

                        {datePreset !== 'todos' && (
                            <button
                                onClick={() => { setDatePreset('todos'); setCustomDateFrom(''); setCustomDateTo(''); }}
                                style={{
                                    display: 'flex', alignItems: 'center', gap: '3px',
                                    padding: '5px 8px', borderRadius: '8px', border: 'none',
                                    background: '#FEE2E2', color: '#DC2626',
                                    fontSize: '0.68rem', fontWeight: 600, cursor: 'pointer',
                                    transition: 'all 0.15s', flexShrink: 0,
                                }}
                                title="Limpiar filtro de fecha"
                            >
                                <X size={11} /> Limpiar
                            </button>
                        )}
                    </div>
                </div>

                {/* TABLA DEUDORES */}
                {loading ? (
                    <SkeletonTablePanel kpis={5} cols={8} rows={8} />
                ) : deudores.length === 0 ? (
                    <div style={st.emptyState}>
                        <img src="/logosanatorio.png" alt="Sanatorio Argentino" style={{ width: 56, height: 56, objectFit: 'contain', opacity: 0.35 }} />
                        <h3 style={{ margin: '12px 0 4px', color: '#475569' }}>Sin deudores registrados</h3>
                        <p style={{ color: '#94A3B8', fontSize: '0.9rem' }}>Importá el Excel de deudas desde SALUS para comenzar.</p>
                    </div>
                ) : layoutMode === 'split' ? (
                    renderSplitView()
                ) : (
                    renderTableView()
                )}

                <style>{`
                    @keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
                    @keyframes fadeIn { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: translateY(0); } }
                `}</style>
            </div>
        );
    }

    // ─── VISTA: TABLA CLÁSICA (COMPLETA) ───
    function renderTableView() {
        return (
            <div style={st.tableWrap}>
                <table style={st.table}>
                    <thead>
                        <tr>
                            <th style={st.th}>Paciente</th>
                            <th style={{ ...st.th, width: '90px' }}>NHC</th>
                            <th style={{ ...st.th, width: '110px', cursor: 'pointer', userSelect: 'none' }}
                                onClick={() => {
                                    if (sortBy === 'fecha_ultima_factura') setSortDir(p => p === 'desc' ? 'asc' : 'desc');
                                    else { setSortBy('fecha_ultima_factura'); setSortDir('desc'); }
                                }}
                            >
                                Fecha {sortBy === 'fecha_ultima_factura' ? (sortDir === 'desc' ? '▼' : '▲') : ''}
                            </th>
                            <th style={{ ...st.th, width: '130px', textAlign: 'right', cursor: 'pointer', userSelect: 'none' }}
                                onClick={() => {
                                    if (sortBy === 'deuda_total') setSortDir(p => p === 'desc' ? 'asc' : 'desc');
                                    else { setSortBy('deuda_total'); setSortDir('desc'); }
                                }}
                            >
                                Deuda {sortBy === 'deuda_total' ? (sortDir === 'desc' ? '▼' : '▲') : ''}
                            </th>
                            <th style={{ ...st.th, width: '50px', textAlign: 'center' }}>Fact.</th>
                            <th style={{ ...st.th, width: '120px' }}>Cobertura</th>
                            <th style={{ ...st.th, width: '155px' }}>Categoría</th>
                            <th style={{ ...st.th, width: '120px' }}>Responsable</th>
                            <th style={{ ...st.th, width: '120px' }}>Teléfono</th>
                            <th style={{ ...st.th, width: '80px', textAlign: 'center' }}>Contacto</th>
                            <th style={{ ...st.th, width: '36px' }}></th>
                        </tr>
                    </thead>
                    <tbody>
                        {deudores.map(d => {
                            const cat = CATEGORIAS_DEUDOR[d.categoria] || CATEGORIAS_DEUDOR.sin_gestionar;
                            return (
                                <tr key={d.id} style={st.tr} onClick={() => openDetail(d, false)}
                                    onMouseEnter={e => e.currentTarget.style.background = '#F8FAFC'}
                                    onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                                >
                                    <td style={st.td}>
                                        <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', alignItems: 'flex-start' }}>
                                            <span style={{ fontWeight: 700, color: '#0D3B66', fontSize: '0.85rem' }}>{d.nombre}</span>
                                            {d.error_recepcion && (
                                                <span
                                                    title={d.error_recepcion_detalle || 'Deuda originada por Error de Recepción'}
                                                    style={{
                                                        display: 'inline-flex', alignItems: 'center', gap: '4px',
                                                        padding: '2px 8px', borderRadius: '999px',
                                                        background: '#FFF1F2', color: '#BE123C',
                                                        border: '1px solid #FDA4AF',
                                                        fontSize: '0.64rem', fontWeight: 800,
                                                        whiteSpace: 'nowrap',
                                                    }}
                                                >
                                                    🚨 Error de Recepción
                                                </span>
                                            )}
                                        </div>
                                    </td>
                                    <td style={{ ...st.td, fontFamily: 'monospace', fontSize: '0.78rem', color: '#64748B' }}>{d.nhc}</td>
                                    <td style={{ ...st.td, fontSize: '0.75rem', color: '#475569' }}>
                                        {d.fecha_ultima_factura ? new Date(d.fecha_ultima_factura).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '—'}
                                    </td>
                                    <td style={{ ...st.td, textAlign: 'right' }}>
                                        {(() => {
                                            const isCanc = d.categoria === 'deuda_cancelada' || d.categoria === 'descuento_liquidacion';
                                            const deudaSalus = Number(d.deuda_salus ?? d.deuda_total) || 0;
                                            const cobradoVirtual = Number(d.cobrado_virtual || 0);
                                            const saldoPendiente = isCanc ? 0 : Number(d.saldo_pendiente ?? d.deuda_total) || 0;
                                            const depsPost = d.depositos_salus_posteriores || [];
                                            const ultimoDep = depsPost.length > 0 ? depsPost[depsPost.length - 1] : null;
                                            if (isCanc) {
                                                return (
                                                    <div>
                                                        <div style={{ fontWeight: 800, color: '#10B981', fontSize: '0.88rem' }}>{formatMoney(0)}</div>
                                                        <div style={{ fontSize: '0.64rem', color: '#6366F1', fontWeight: 600 }}>
                                                            Saldada ({formatMoney(deudaSalus)})
                                                        </div>
                                                        {ultimoDep && (
                                                            <div style={{ fontSize: '0.6rem', color: '#059669', fontWeight: 700, marginTop: '1px' }} title={d.verificacion_depositos_texto}>
                                                                ✓ Dep. {ultimoDep.fechaDisplay} &gt; Fact. {d.fecha_factura_display}
                                                            </div>
                                                        )}
                                                    </div>
                                                );
                                            }
                                            return (
                                                <div>
                                                    <div style={{ fontWeight: 800, color: saldoPendiente === 0 ? '#10B981' : '#D97706', fontSize: '0.88rem' }}>
                                                        {formatMoney(saldoPendiente)}
                                                    </div>
                                                    {cobradoVirtual > 0 && (
                                                        <div style={{ fontSize: '0.64rem', color: '#059669', fontWeight: 600 }}>
                                                            SALUS: {formatMoney(deudaSalus)} · A cta: -{formatMoney(cobradoVirtual)}
                                                        </div>
                                                    )}
                                                    {ultimoDep && (
                                                        <div style={{ fontSize: '0.6rem', color: '#047857', fontWeight: 700, marginTop: '1px' }} title={d.verificacion_depositos_texto}>
                                                            ✓ Dep. SALUS ({ultimoDep.fechaDisplay} &gt; Fact. {d.fecha_factura_display})
                                                        </div>
                                                    )}
                                                </div>
                                            );
                                        })()}
                                    </td>
                                    <td style={{ ...st.td, textAlign: 'center', fontSize: '0.82rem', color: '#475569' }}>{d.cantidad_facturas}</td>
                                    <td style={{ ...st.td, fontSize: '0.72rem', color: '#64748B' }}>
                                        {d.obra_social ? (
                                            <span style={{ padding: '2px 8px', borderRadius: '10px', background: '#EFF6FF', color: '#2563EB', fontSize: '0.68rem', fontWeight: 600, whiteSpace: 'nowrap' }}>
                                                {d.obra_social}
                                            </span>
                                        ) : (
                                            <span style={{ color: '#CBD5E1', fontSize: '0.72rem' }}>—</span>
                                        )}
                                    </td>
                                    <td style={st.td}>
                                        <span style={{
                                            display: 'inline-flex', alignItems: 'center', gap: '4px',
                                            padding: '4px 12px', borderRadius: '20px', fontSize: '0.72rem', fontWeight: 700,
                                            background: cat.bg, color: cat.color, border: `1px solid ${cat.color}30`,
                                            whiteSpace: 'nowrap',
                                        }}>
                                            {cat.icon} {cat.label}
                                        </span>
                                    </td>
                                    <td style={st.td}>
                                        {(() => {
                                            const rInfo = responsablesMap[d.nombre];
                                            if (!rInfo) return <span style={{ color: '#CBD5E1', fontSize: '0.72rem' }}>—</span>;
                                            return (
                                                <span style={{
                                                    display: 'inline-flex', alignItems: 'center', gap: '4px',
                                                    padding: '3px 10px', borderRadius: '16px', fontSize: '0.7rem', fontWeight: 600,
                                                    background: rInfo.isOverride ? '#DCFCE7' : '#DBEAFE',
                                                    color: rInfo.isOverride ? '#15803D' : '#1D4ED8',
                                                    border: `1px solid ${rInfo.isOverride ? '#BBF7D0' : '#BFDBFE'}`,
                                                    whiteSpace: 'nowrap', maxWidth: '120px', overflow: 'hidden', textOverflow: 'ellipsis',
                                                }}>
                                                    <UserCheck size={11} />
                                                    {rInfo.responsable}
                                                </span>
                                            );
                                        })()}
                                    </td>
                                    <td style={{ ...st.td, fontSize: '0.78rem', color: d.telefono_invalido ? '#EF4444' : (d.telefono ? '#16A34A' : '#CBD5E1') }}>
                                        {d.telefono ? (
                                            <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                                {d.telefono_invalido && <AlertTriangle size={12} />}
                                                {d.telefono_invalido ? d.telefono : `···${d.telefono.slice(-4)}`}
                                            </span>
                                        ) : 'Sin teléfono'}
                                    </td>
                                    <td style={{ ...st.td, fontSize: '0.75rem', textAlign: 'center' }}>
                                        {d.ultimo_contacto_at ? (
                                            <span style={{ color: '#3B82F6', fontWeight: 600 }}>
                                                {timeAgo(d.ultimo_contacto_at)}
                                            </span>
                                        ) : (
                                            <span style={{ color: '#CBD5E1' }}>—</span>
                                        )}
                                    </td>
                                    <td style={st.td}>
                                        <ChevronRight size={16} style={{ color: '#94A3B8' }} />
                                    </td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            </div>
        );
    }

    // ─── VISTA: MASTER-DETAIL / SPLIT VIEW (OPCIÓN 2) ───
    function renderSplitView() {
        return (
            <div style={{
                display: 'grid',
                gridTemplateColumns: 'minmax(330px, 370px) 1fr',
                gap: '16px',
                height: 'calc(100vh - 270px)',
                minHeight: '620px',
                alignItems: 'stretch',
            }}>
                {/* Panel Izquierdo: Lista scrolleable de Pacientes Deudores */}
                <div style={{
                    display: 'flex', flexDirection: 'column',
                    background: '#FFFFFF', borderRadius: '14px',
                    border: '1px solid #E2E8F0', overflow: 'hidden',
                    boxShadow: '0 2px 8px rgba(0,0,0,0.03)',
                }}>
                    {/* Encabezado del feed */}
                    <div style={{
                        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                        padding: '12px 16px', background: '#F8FAFC', borderBottom: '1px solid #E2E8F0',
                    }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <Users size={15} style={{ color: '#0D3B66' }} />
                            <span style={{ fontSize: '0.82rem', fontWeight: 700, color: '#0D3B66' }}>
                                Deudores ({deudores.length})
                            </span>
                        </div>
                        <span style={{ fontSize: '0.7rem', color: '#64748B', fontWeight: 600 }}>
                            Orden: {sortBy === 'deuda_total' ? 'Monto' : 'Fecha'}
                        </span>
                    </div>

                    {/* Contenedor scrolleable de cards (paginado 10 / 30) */}
                    <div style={{
                        flex: 1, overflowY: 'auto', padding: '10px',
                        display: 'flex', flexDirection: 'column', gap: '8px',
                    }}>
                        {paginatedDeudores.map(d => {
                            const cat = CATEGORIAS_DEUDOR[d.categoria] || CATEGORIAS_DEUDOR.sin_gestionar;
                            const isSelected = selectedDeudor?.id === d.id;
                            const initials = (d.nombre || '?')
                                .split(' ')
                                .filter(Boolean)
                                .slice(0, 2)
                                .map(n => n[0])
                                .join('')
                                .toUpperCase();

                            return (
                                <div
                                    key={d.id}
                                    onClick={() => openDetail(d, true)}
                                    style={{
                                        padding: '12px 14px',
                                        borderRadius: '10px',
                                        background: isSelected ? '#EFF6FF' : '#FFFFFF',
                                        border: isSelected ? '1.5px solid #2563EB' : '1px solid #E2E8F0',
                                        borderLeft: isSelected ? '4px solid #2563EB' : '1px solid #E2E8F0',
                                        boxShadow: isSelected ? '0 4px 12px rgba(37,99,235,0.08)' : '0 1px 3px rgba(0,0,0,0.02)',
                                        cursor: 'pointer',
                                        transition: 'all 0.15s ease',
                                        display: 'flex', flexDirection: 'column', gap: '8px',
                                    }}
                                    onMouseEnter={e => {
                                        if (!isSelected) {
                                            e.currentTarget.style.background = '#F8FAFC';
                                            e.currentTarget.style.borderColor = '#CBD5E1';
                                        }
                                    }}
                                    onMouseLeave={e => {
                                        if (!isSelected) {
                                            e.currentTarget.style.background = '#FFFFFF';
                                            e.currentTarget.style.borderColor = '#E2E8F0';
                                        }
                                    }}
                                >
                                    {/* Fila 1: Avatar + Nombre + Categoría */}
                                    <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '8px' }}>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                                            <div style={{
                                                width: '32px', height: '32px', borderRadius: '50%',
                                                background: isSelected ? '#DBEAFE' : '#F1F5F9',
                                                color: isSelected ? '#1E40AF' : '#0D3B66',
                                                display: 'flex', alignItems: 'center', justifyContent: 'center',
                                                fontSize: '0.74rem', fontWeight: 800, flexShrink: 0,
                                            }}>
                                                {initials}
                                            </div>
                                            <div style={{ minWidth: 0 }}>
                                                <div style={{
                                                    fontSize: '0.84rem', fontWeight: 700,
                                                    color: isSelected ? '#1E40AF' : '#0D3B66',
                                                    whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
                                                }}>
                                                    {d.nombre}
                                                </div>
                                                <div style={{ fontSize: '0.72rem', color: '#64748B', fontFamily: 'monospace' }}>
                                                    NHC: {d.nhc}
                                                </div>
                                            </div>
                                        </div>

                                        <span style={{
                                            padding: '2px 8px', borderRadius: '12px',
                                            fontSize: '0.65rem', fontWeight: 700,
                                            background: cat.bg, color: cat.color,
                                            border: `1px solid ${cat.color}30`,
                                            whiteSpace: 'nowrap', flexShrink: 0,
                                        }}>
                                            {cat.icon} {cat.label}
                                        </span>
                                    </div>

                                    {/* Fila 2: Monto + Obra Social */}
                                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                                        <div>
                                            {(() => {
                                                const isCanc = d.categoria === 'deuda_cancelada' || d.categoria === 'descuento_liquidacion';
                                                const deudaSalus = Number(d.deuda_salus ?? d.deuda_total) || 0;
                                                const cobradoVirtual = Number(d.cobrado_virtual || 0);
                                                const saldoPendiente = isCanc ? 0 : Number(d.saldo_pendiente ?? d.deuda_total) || 0;
                                                const depsPost = d.depositos_salus_posteriores || [];
                                                const ultimoDep = depsPost.length > 0 ? depsPost[depsPost.length - 1] : null;
                                                if (isCanc) {
                                                    return (
                                                        <>
                                                            <div style={{ fontSize: '0.92rem', fontWeight: 800, color: '#10B981' }}>
                                                                {formatMoney(0)} <span style={{ fontSize: '0.68rem', color: '#6366F1', fontWeight: 700 }}>· Cancelada</span>
                                                            </div>
                                                            <div style={{ fontSize: '0.64rem', color: '#64748B', fontWeight: 600 }}>
                                                                Orig. SALUS: {formatMoney(deudaSalus)}
                                                            </div>
                                                            {ultimoDep && (
                                                                <div style={{ fontSize: '0.6rem', color: '#059669', fontWeight: 700, marginTop: '1px' }} title={d.verificacion_depositos_texto}>
                                                                    ✓ Dep. {ultimoDep.fechaDisplay} &gt; Fact. {d.fecha_factura_display}
                                                                </div>
                                                            )}
                                                        </>
                                                    );
                                                }
                                                return (
                                                    <>
                                                        <div style={{ fontSize: '0.92rem', fontWeight: 800, color: saldoPendiente === 0 ? '#10B981' : '#D97706' }}>
                                                            {formatMoney(saldoPendiente)}
                                                        </div>
                                                        {cobradoVirtual > 0 && (
                                                            <div style={{ fontSize: '0.64rem', color: '#059669', fontWeight: 600 }}>
                                                                SALUS: {formatMoney(deudaSalus)} · Pagado: -{formatMoney(cobradoVirtual)}
                                                            </div>
                                                        )}
                                                        {ultimoDep && (
                                                            <div style={{ fontSize: '0.6rem', color: '#047857', fontWeight: 700, marginTop: '1px' }} title={d.verificacion_depositos_texto}>
                                                                ✓ Dep. SALUS ({ultimoDep.fechaDisplay} &gt; Fact. {d.fecha_factura_display})
                                                            </div>
                                                        )}
                                                    </>
                                                );
                                            })()}
                                        </div>
                                        <div style={{ display: 'flex', gap: '4px', alignItems: 'center' }}>
                                            <span style={{ fontSize: '0.68rem', color: '#64748B', background: '#F1F5F9', padding: '2px 6px', borderRadius: '6px' }}>
                                                {d.cantidad_facturas} fact.
                                            </span>
                                            {d.obra_social && (
                                                <span style={{
                                                    fontSize: '0.66rem', fontWeight: 600, color: '#2563EB',
                                                    background: '#EFF6FF', padding: '2px 6px', borderRadius: '6px',
                                                    maxWidth: '110px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap'
                                                }}>
                                                    {d.obra_social}
                                                </span>
                                            )}
                                        </div>
                                    </div>

                                    {/* Fila 3: Teléfono y Responsable */}
                                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '0.7rem', color: '#64748B', paddingTop: '4px', borderTop: '1px solid #F1F5F9' }}>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                            <Phone size={11} style={{ color: d.telefono ? '#16A34A' : '#94A3B8' }} />
                                            <span style={{ color: d.telefono_invalido ? '#EF4444' : (d.telefono ? '#334155' : '#94A3B8') }}>
                                                {d.telefono ? `···${d.telefono.slice(-4)}` : 'Sin tel'}
                                            </span>
                                        </div>
                                        {responsablesMap[d.nombre] ? (
                                            <span style={{ display: 'flex', alignItems: 'center', gap: '3px', color: '#1D4ED8', fontWeight: 600 }}>
                                                <UserCheck size={11} /> {responsablesMap[d.nombre].responsable}
                                            </span>
                                        ) : d.ultimo_contacto_at ? (
                                            <span style={{ color: '#3B82F6', fontWeight: 500 }}>
                                                {timeAgo(d.ultimo_contacto_at)}
                                            </span>
                                        ) : null}
                                    </div>
                                </div>
                            );
                        })}
                    </div>

                    {/* Footer de paginación 10 / 30 */}
                    {deudores.length > 0 && (
                        <div style={{
                            padding: '8px 12px', borderTop: '1px solid #E2E8F0', background: '#F8FAFC',
                            display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px',
                            fontSize: '0.72rem', color: '#475569', flexShrink: 0,
                        }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                {[10, 30].map(sz => (
                                    <button
                                        key={sz}
                                        type="button"
                                        onClick={() => { setDeudorPageSize(sz); setDeudorPage(1); }}
                                        style={{
                                            padding: '2px 7px', borderRadius: '6px', cursor: 'pointer',
                                            fontSize: '0.7rem', fontWeight: 700,
                                            border: deudorPageSize === sz ? '1px solid #003B73' : '1px solid #CBD5E1',
                                            background: deudorPageSize === sz ? '#003B73' : '#FFFFFF',
                                            color: deudorPageSize === sz ? '#FFFFFF' : '#475569',
                                        }}
                                    >
                                        {sz}
                                    </button>
                                ))}
                            </div>
                            <span style={{ fontWeight: 600 }}>
                                {(deudorPage - 1) * deudorPageSize + 1}–{Math.min(deudorPage * deudorPageSize, deudores.length)} de {deudores.length}
                            </span>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                <button
                                    type="button"
                                    disabled={deudorPage <= 1}
                                    onClick={() => setDeudorPage(p => Math.max(1, p - 1))}
                                    style={{
                                        padding: '2px 7px', borderRadius: '6px', border: '1px solid #CBD5E1',
                                        background: '#FFFFFF', color: '#334155', fontWeight: 700, fontSize: '0.7rem',
                                        cursor: deudorPage <= 1 ? 'not-allowed' : 'pointer', opacity: deudorPage <= 1 ? 0.45 : 1,
                                    }}
                                >
                                    ‹
                                </button>
                                <span style={{ fontWeight: 700, color: '#0F172A' }}>{deudorPage}/{totalDeudorPages}</span>
                                <button
                                    type="button"
                                    disabled={deudorPage >= totalDeudorPages}
                                    onClick={() => setDeudorPage(p => Math.min(totalDeudorPages, p + 1))}
                                    style={{
                                        padding: '2px 7px', borderRadius: '6px', border: '1px solid #CBD5E1',
                                        background: '#FFFFFF', color: '#334155', fontWeight: 700, fontSize: '0.7rem',
                                        cursor: deudorPage >= totalDeudorPages ? 'not-allowed' : 'pointer', opacity: deudorPage >= totalDeudorPages ? 0.45 : 1,
                                    }}
                                >
                                    ›
                                </button>
                            </div>
                        </div>
                    )}
                </div>

                {/* Panel Derecho: Ficha Detallada en Vivo o Placeholder */}
                <div style={{
                    background: '#FFFFFF', borderRadius: '14px',
                    border: '1px solid #E2E8F0', overflowY: 'auto',
                    boxShadow: '0 2px 8px rgba(0,0,0,0.03)',
                    display: 'flex', flexDirection: 'column',
                }}>
                    {selectedDeudor ? (
                        renderDetail(true)
                    ) : (
                        <div style={{
                            flex: 1, display: 'flex', flexDirection: 'column',
                            alignItems: 'center', justifyContent: 'center',
                            padding: '40px 24px', textAlign: 'center',
                        }}>
                            <div style={{
                                width: '64px', height: '64px', borderRadius: '50%',
                                background: '#EFF6FF', display: 'flex',
                                alignItems: 'center', justifyContent: 'center', marginBottom: '16px',
                                border: '1px solid #BFDBFE'
                            }}>
                                <FileText size={32} style={{ color: '#2563EB' }} />
                            </div>
                            <h3 style={{ margin: '0 0 8px', fontSize: '1.1rem', fontWeight: 700, color: '#0D3B66' }}>
                                Seleccioná un paciente para gestionar
                            </h3>
                            <p style={{ margin: '0 0 20px', fontSize: '0.85rem', color: '#64748B', maxWidth: '380px', lineHeight: 1.5 }}>
                                Hacé clic en cualquiera de los pacientes del listado para inspeccionar su deuda consolidada de SALUS, registrar pagos, activar planes de cuotas y chatear por WhatsApp en tiempo real.
                            </p>
                            {deudores.length > 0 && (
                                <button
                                    onClick={() => openDetail(deudores[0], true)}
                                    style={{
                                        display: 'inline-flex', alignItems: 'center', gap: '6px',
                                        padding: '9px 18px', borderRadius: '8px',
                                        background: '#2563EB', color: '#FFFFFF',
                                        border: 'none', fontSize: '0.82rem', fontWeight: 700,
                                        cursor: 'pointer', boxShadow: '0 2px 6px rgba(37,99,235,0.25)',
                                        transition: 'all 0.15s'
                                    }}
                                >
                                    Gestionar primer paciente ({deudores[0]?.nombre?.split(' ')?.[0]})
                                    <ChevronRight size={15} />
                                </button>
                            )}
                        </div>
                    )}
                </div>
            </div>
        );
    }

    // ─── VISTA: DETALLE DEL DEUDOR ───
    function renderDetail(isSplit = false) {
        if (!selectedDeudor) return null;
        const cat = CATEGORIAS_DEUDOR[selectedDeudor.categoria] || CATEGORIAS_DEUDOR.sin_gestionar;

        // ─── Cálculos consolidados de cobro virtual y saldo pendiente real ───
        const segPagosList = [];
        const seenSegKeysDetail = new Set();
        seguimiento.forEach(s => {
            if (s.tipo === 'pago' && Number(s.monto) > 0) {
                const sDate = (s.created_at || '').substring(0, 10);
                const monto = Number(s.monto) || 0;
                const key = `${sDate}|${Math.round(monto)}|${(s.descripcion || '').trim()}`;
                if (seenSegKeysDetail.has(key)) return;
                seenSegKeysDetail.add(key);
                segPagosList.push({ monto, fechaISO: sDate, desc: s.descripcion || '', matched: false });
            }
        });
        planes.forEach(pl => {
            (pl.cuotas || []).forEach(cu => {
                if (!cu.pagada) return;
                const monto = Number(cu.monto) || 0;
                if (monto <= 0) return;
                const fPago = (cu.fecha_pago || cu.created_at || '').substring(0, 10);
                const cuotaTag = `cuota ${cu.numero_cuota}/`;
                const match = segPagosList.find(pg =>
                    !pg.matched &&
                    (pg.desc.toLowerCase().includes(cuotaTag) ||
                     (pg.fechaISO.substring(0, 7) === fPago.substring(0, 7) && Math.abs(pg.monto - monto) < 15))
                );
                if (match) {
                    match.matched = true;
                } else {
                    segPagosList.push({ monto, fechaISO: fPago, desc: `Cuota ${cu.numero_cuota}`, matched: true });
                }
            });
        });
        const sumSegYCuotas = segPagosList.reduce((acc, x) => acc + x.monto, 0);
        const totalPagadoVirtual = Math.max(Number(selectedDeudor.cobrado_virtual || 0), sumSegYCuotas);

        const activePlan = planes.find(p => p.estado === 'activo');
        const totalDeudaSalus = Number(selectedDeudor.deuda_salus ?? selectedDeudor.deuda_total) || 0;
        const todasFacturasSaldadas = !detailLoading && facturas.length > 0 && facturas.every(f => (Number(f.pendiente) || 0) <= 0);
        const isDeudaCancelada = selectedDeudor.categoria === 'deuda_cancelada' || selectedDeudor.categoria === 'descuento_liquidacion' || todasFacturasSaldadas;
        const saldoPendienteReal = isDeudaCancelada ? 0 : Math.max(0, Math.round((totalDeudaSalus - totalPagadoVirtual) * 100) / 100);

        return (
            <div style={{
                padding: isSplit ? '16px 20px' : '20px 28px',
                height: isSplit ? '100%' : 'auto',
                boxSizing: 'border-box',
            }}>
                {isSplit ? (
                    /* Barra superior de control para Split View */
                    <div style={{
                        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                        padding: '10px 14px', marginBottom: '14px', background: '#F8FAFC',
                        borderRadius: '10px', border: '1px solid #E2E8F0',
                    }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <span style={{
                                width: 8, height: 8, borderRadius: '50%',
                                background: '#10B981', display: 'inline-block',
                                boxShadow: '0 0 0 2px #A7F3D0'
                            }} />
                            <span style={{ fontSize: '0.74rem', fontWeight: 800, color: '#0D3B66', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                                Ficha de Gestión en Vivo
                            </span>
                            {detailLoading && (
                                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '0.72rem', color: '#2563EB', fontWeight: 600, marginLeft: '8px' }}>
                                    <RefreshCw size={11} style={{ animation: 'spin 1s linear infinite' }} /> Cargando datos...
                                </span>
                            )}
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <button
                                onClick={() => setView(VIEWS.DETAIL)}
                                title="Abrir en pantalla completa individual"
                                style={{
                                    display: 'inline-flex', alignItems: 'center', gap: '4px',
                                    padding: '5px 10px', borderRadius: '6px', border: '1px solid #CBD5E1',
                                    background: '#FFFFFF', color: '#334155', fontSize: '0.72rem',
                                    fontWeight: 700, cursor: 'pointer', transition: 'all 0.15s'
                                }}
                            >
                                <Maximize2 size={12} /> Pantalla Completa
                            </button>
                            <button
                                onClick={() => setSelectedDeudor(null)}
                                title="Cerrar ficha"
                                style={{
                                    display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                                    width: '26px', height: '26px', borderRadius: '6px', border: '1px solid #CBD5E1',
                                    background: '#FFFFFF', color: '#64748B', cursor: 'pointer', transition: 'all 0.15s'
                                }}
                            >
                                <X size={14} />
                            </button>
                        </div>
                    </div>
                ) : (
                    /* Back button clásico */
                    <button onClick={goBack} style={st.backBtn}>
                        <ArrowLeft size={16} /> Volver al listado
                    </button>
                )}

                {/* Patient Header */}
                <div style={{
                    ...st.detailHeader,
                    borderColor: cat.color + '30',
                    padding: isSplit ? '16px' : '24px',
                    flexWrap: 'wrap',
                    gap: '14px',
                }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '16px', flex: 1 }}>
                        <div style={{
                            ...st.iconBadge, width: '56px', height: '56px',
                            background: `linear-gradient(135deg, ${cat.color}, ${cat.color}CC)`,
                        }}>
                            <img src="/logosanatorio.png" alt="SA" style={{ width: 28, height: 28, objectFit: 'contain' }} />
                        </div>
                        <div style={{ flex: 1 }}>
                            <h2 style={{ margin: 0, fontSize: '1.3rem', fontWeight: 800, color: '#0D3B66' }}>
                                {selectedDeudor.nombre}
                            </h2>
                            <div style={{ display: 'flex', gap: '10px', alignItems: 'center', marginTop: '6px', flexWrap: 'wrap' }}>
                                <span style={{ fontSize: '0.82rem', color: '#64748B' }}>NHC: <strong>{selectedDeudor.nhc}</strong></span>
                                <span style={{
                                    padding: '2px 10px', borderRadius: '20px', fontSize: '0.72rem', fontWeight: 700,
                                    background: cat.bg, color: cat.color, border: `1px solid ${cat.color}30`,
                                }}>
                                    {cat.icon} {cat.label}
                                </span>
                                {selectedDeudor.obra_social && (
                                    <span style={{ padding: '2px 10px', borderRadius: '20px', fontSize: '0.72rem', fontWeight: 600, background: '#EFF6FF', color: '#2563EB', border: '1px solid #93C5FD40' }}>
                                        🏥 {selectedDeudor.obra_social}
                                    </span>
                                )}
                                {altasVinculadas.length > 0 && (() => {
                                    const ultima = altasVinculadas[0];
                                    return (<>
                                        {ultima.fecha_alta && (
                                            <span style={{ padding: '2px 10px', borderRadius: '20px', fontSize: '0.72rem', fontWeight: 600, background: '#F0FDF4', color: '#16A34A', border: '1px solid #BBF7D040' }}>
                                                📅 Alta: {new Date(ultima.fecha_alta).toLocaleDateString('es-AR')}
                                            </span>
                                        )}
                                        {ultima.operador && (
                                            <span style={{ padding: '2px 10px', borderRadius: '20px', fontSize: '0.72rem', fontWeight: 600, background: '#FDF2F8', color: '#EC4899', border: '1px solid #F9A8D440' }}>
                                                👤 {ultima.operador}
                                            </span>
                                        )}
                                    </>);
                                })()}

                                {/* ─── BADGES VIRTUALES (Pagado + Plan Vigente + Ingresar Pago) ─── */}
                                {totalPagadoVirtual > 0 && (
                                    <span style={{
                                        padding: '3px 10px', borderRadius: '20px', fontSize: '0.72rem', fontWeight: 700,
                                        background: '#ECFDF5', color: '#047857', border: '1px solid #A7F3D0',
                                        display: 'inline-flex', alignItems: 'center', gap: '4px'
                                    }}>
                                        💵 Pagado: {formatMoney(totalPagadoVirtual)}
                                    </span>
                                )}

                                {activePlan && (
                                    <span style={{
                                        padding: '3px 10px', borderRadius: '20px', fontSize: '0.72rem', fontWeight: 700,
                                        background: '#F3E8FF', color: '#6B21A8', border: '1px solid #E9D5FF',
                                        display: 'inline-flex', alignItems: 'center', gap: '4px'
                                    }}>
                                        📋 Plan Vigente: {activePlan.cantidad_cuotas} cuotas ({formatMoney(activePlan.monto_cuota)}/mes)
                                    </span>
                                )}

                                {/* BOTÓN RÁPIDO: INGRESAR PAGO */}
                                <button
                                    onClick={() => {
                                        setModalPagoForm({
                                            monto: '',
                                            fecha: new Date().toISOString().split('T')[0],
                                            medioPago: 'Transferencia Bancaria',
                                            comprobante: '',
                                            observaciones: '',
                                            cuotaId: '',
                                        });
                                        setShowModalPago(true);
                                    }}
                                    style={{
                                        padding: '4px 12px', borderRadius: '20px', fontSize: '0.72rem', fontWeight: 800,
                                        background: 'linear-gradient(135deg, #10B981, #059669)', color: '#fff',
                                        border: 'none', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '4px',
                                        boxShadow: '0 2px 6px rgba(16,185,129,0.3)', transition: 'all 0.15s',
                                    }}
                                    onMouseOver={e => e.currentTarget.style.transform = 'translateY(-1px)'}
                                    onMouseOut={e => e.currentTarget.style.transform = 'none'}
                                >
                                    <Plus size={12} /> Ingresar Pago
                                </button>

                                {/* BOTÓN RÁPIDO: EMITIR LIBRE DE DEUDA */}
                                <button
                                    onClick={() => {
                                        setLibreDeudaPatient(selectedDeudor);
                                        setActiveSubmodule('libre_deuda');
                                        setView(VIEWS.LIBRE_DEUDA);
                                    }}
                                    style={{
                                        padding: '4px 12px', borderRadius: '20px', fontSize: '0.72rem', fontWeight: 800,
                                        background: 'linear-gradient(135deg, #2563EB, #1D4ED8)', color: '#fff',
                                        border: 'none', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '4px',
                                        boxShadow: '0 2px 6px rgba(37,99,235,0.3)', transition: 'all 0.15s',
                                    }}
                                    onMouseOver={e => e.currentTarget.style.transform = 'translateY(-1px)'}
                                    onMouseOut={e => e.currentTarget.style.transform = 'none'}
                                >
                                    <FileText size={12} /> Emitir Libre de Deuda
                                </button>

                            </div>
                        </div>
                    </div>

                    <div style={{ textAlign: 'right', display: 'flex', gap: '16px', alignItems: 'center' }}>
                        {isDeudaCancelada ? (
                            <div style={{ textAlign: 'right', paddingRight: '14px', borderRight: '1px solid #E2E8F0' }}>
                                <div style={{ fontSize: '1.2rem', fontWeight: 800, color: '#10B981' }}>
                                    {formatMoney(Math.max(totalDeudaSalus, totalPagadoVirtual))}
                                </div>
                                <div style={{ fontSize: '0.68rem', color: '#059669', fontWeight: 600 }}>
                                    Total Saldado / Cancelado
                                </div>
                            </div>
                        ) : totalPagadoVirtual > 0 ? (
                            <div style={{ textAlign: 'right', paddingRight: '14px', borderRight: '1px solid #E2E8F0' }}>
                                <div style={{ fontSize: '1.2rem', fontWeight: 800, color: '#10B981' }}>
                                    {formatMoney(totalPagadoVirtual)}
                                </div>
                                <div style={{ fontSize: '0.68rem', color: '#059669', fontWeight: 600 }}>
                                    Cobrado Virtual / A Cuenta
                                </div>
                            </div>
                        ) : null}
                        <div style={{ textAlign: 'right' }}>
                            <div style={{ fontSize: '1.8rem', fontWeight: 900, color: saldoPendienteReal === 0 ? '#10B981' : '#D97706', letterSpacing: '-1px' }}>
                                {formatMoney(saldoPendienteReal)}
                            </div>
                            <div style={{ fontSize: '0.72rem', color: isDeudaCancelada ? '#059669' : '#94A3B8', fontWeight: isDeudaCancelada ? 700 : 500 }}>
                                {isDeudaCancelada
                                    ? `Deuda Cancelada (Orig. SALUS: ${formatMoney(totalDeudaSalus)})`
                                    : totalPagadoVirtual > 0
                                        ? `Saldo Pendiente (SALUS: ${formatMoney(totalDeudaSalus)})`
                                        : 'Saldo Pendiente'}
                            </div>
                        </div>
                    </div>
                </div>

                {/* Grid: Info + Seguimiento */}
                <div style={{
                    display: 'grid',
                    gridTemplateColumns: isSplit ? 'repeat(auto-fit, minmax(320px, 1fr))' : '1fr 1fr',
                    gap: '16px',
                    marginTop: '16px'
                }}>
                    {/* LEFT: Teléfono + Categoría + Facturas */}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                        {/* Teléfono */}
                        <div style={st.card}>
                            <h4 style={st.cardTitle}><Phone size={14} /> Teléfono WhatsApp</h4>
                            {editingPhone ? (
                                <div style={{ display: 'flex', gap: '8px' }}>
                                    <input
                                        type="text"
                                        value={phoneInput}
                                        onChange={e => setPhoneInput(e.target.value.replace(/\D/g, ''))}
                                        placeholder="5492645438114"
                                        style={st.input}
                                        maxLength={15}
                                        autoFocus
                                    />
                                    <button onClick={handleSavePhone} style={{ ...st.btnSmall, background: '#16A34A', color: '#fff', border: 'none' }}>
                                        Guardar
                                    </button>
                                    <button onClick={() => { setEditingPhone(false); setPhoneInput(selectedDeudor.telefono || ''); }} style={st.btnSmall}>
                                        Cancelar
                                    </button>
                                </div>
                            ) : (
                                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                    {selectedDeudor.telefono ? (
                                        <>
                                            <span style={{ 
                                                display: 'flex', alignItems: 'center', gap: '6px',
                                                fontSize: '1rem', fontWeight: 700, 
                                                color: selectedDeudor.telefono_invalido ? '#EF4444' : '#16A34A', 
                                                fontFamily: 'monospace' 
                                            }}>
                                                {selectedDeudor.telefono_invalido && <AlertTriangle size={16} title="El formato debe ser 549X (13 dígitos)" />}
                                                {selectedDeudor.telefono}
                                            </span>
                                            {!selectedDeudor.telefono_invalido && (
                                                <button onClick={() => setChatOpen(true)} style={{
                                                    ...st.btnSmall, background: '#25D366', color: '#fff', border: 'none',
                                                    boxShadow: '0 2px 8px rgba(37,211,102,0.3)',
                                                }}>
                                                    <MessageSquare size={14} /> Chat
                                                </button>
                                            )}
                                        </>
                                    ) : (
                                        <span style={{ fontSize: '0.88rem', color: '#CBD5E1' }}>Sin número registrado</span>
                                    )}
                                    <button onClick={() => setEditingPhone(true)} style={{ ...st.btnSmall, marginLeft: 'auto' }}>
                                        <Edit3 size={14} /> {selectedDeudor.telefono ? 'Cambiar' : 'Agregar'}
                                    </button>
                                </div>
                            )}
                            <p style={{ margin: '8px 0 0', fontSize: '0.72rem', color: '#94A3B8' }}>
                                ⚠️ Formato obligatorio: <strong>549</strong> + código de área + número (ej: 5492645438114)
                            </p>
                        </div>

                        {/* Categoría */}
                        <div style={st.card}>
                            <h4 style={st.cardTitle}><Filter size={14} /> Categoría del Deudor</h4>
                            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                                {Object.entries(CATEGORIAS_DEUDOR).map(([key, cfg]) => {
                                    const isCancelada = selectedDeudor.categoria === 'deuda_cancelada';
                                    const isThisCancelada = key === 'deuda_cancelada';
                                    // Bloquear botón de cancelar si ya está cancelada
                                    const isDisabled = isCancelada && isThisCancelada;
                                    return (
                                        <button key={key}
                                            onClick={() => !isDisabled && handleChangeCategoria(key)}
                                            title={isDisabled ? 'Esta deuda ya fue cancelada — no se puede volver a cancelar' : cfg.label}
                                            style={{
                                                padding: '8px 14px', borderRadius: '12px',
                                                border: selectedDeudor.categoria === key ? `2px solid ${cfg.color}` : '2px solid #E2E8F0',
                                                background: selectedDeudor.categoria === key ? cfg.bg : '#FAFBFC',
                                                color: selectedDeudor.categoria === key ? cfg.color : '#64748B',
                                                fontSize: '0.8rem', fontWeight: 700,
                                                cursor: isDisabled ? 'not-allowed' : 'pointer',
                                                opacity: isDisabled ? 0.6 : 1,
                                                transition: 'all 0.15s',
                                            }}
                                        >
                                            {cfg.icon} {cfg.label}
                                        </button>
                                    );
                                })}
                            </div>

                            {/* ─── Etiqueta: Error de Recepción (filtrable y exportable) ─── */}
                            <div style={{
                                marginTop: '14px', padding: '12px 14px',
                                borderRadius: '10px',
                                background: selectedDeudor.error_recepcion ? '#FFF1F2' : '#F8FAFC',
                                border: selectedDeudor.error_recepcion ? '1.5px solid #FDA4AF' : '1px solid #E2E8F0',
                                display: 'flex', flexDirection: 'column', gap: '8px',
                            }}>
                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' }}>
                                    <div>
                                        <div style={{ fontSize: '0.78rem', fontWeight: 800, color: selectedDeudor.error_recepcion ? '#BE123C' : '#334155' }}>
                                            🚨 Etiqueta: Error de Recepción
                                        </div>
                                        <div style={{ fontSize: '0.68rem', color: '#64748B' }}>
                                            {selectedDeudor.error_recepcion
                                                ? `Marcado por ${selectedDeudor.error_recepcion_por || 'Operador'}${selectedDeudor.error_recepcion_at ? ` el ${new Date(selectedDeudor.error_recepcion_at).toLocaleDateString('es-AR')}` : ''}`
                                                : 'Marcá esta deuda si se originó por un error de admisión o recepción.'}
                                        </div>
                                    </div>
                                    <button
                                        disabled={savingErrorRecepcion}
                                        onClick={() => handleToggleErrorRecepcion(selectedDeudor, !selectedDeudor.error_recepcion, errorRecepcionDetalle)}
                                        style={{
                                            padding: '6px 14px', borderRadius: '8px',
                                            border: selectedDeudor.error_recepcion ? '1.5px solid #E11D48' : '1.5px solid #CBD5E1',
                                            background: selectedDeudor.error_recepcion ? '#E11D48' : '#FFFFFF',
                                            color: selectedDeudor.error_recepcion ? '#FFFFFF' : '#BE123C',
                                            fontSize: '0.74rem', fontWeight: 700,
                                            cursor: savingErrorRecepcion ? 'wait' : 'pointer',
                                            transition: 'all 0.15s',
                                        }}
                                    >
                                        {selectedDeudor.error_recepcion ? '✓ Marcado (Quitar)' : '+ Marcar Error de Recepción'}
                                    </button>
                                </div>
                                <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                                    <input
                                        type="text"
                                        value={errorRecepcionDetalle}
                                        onChange={e => setErrorRecepcionDetalle(e.target.value)}
                                        placeholder="Motivo breve del error de recepción (opcional, ej: faltó orden / OS mal cargada)..."
                                        style={{
                                            flex: 1, padding: '7px 10px', borderRadius: '8px',
                                            border: '1px solid #CBD5E1', background: '#FFFFFF',
                                            fontSize: '0.76rem', color: '#0F172A', outline: 'none',
                                        }}
                                    />
                                    {selectedDeudor.error_recepcion && (
                                        <button
                                            disabled={savingErrorRecepcion}
                                            onClick={() => handleToggleErrorRecepcion(selectedDeudor, true, errorRecepcionDetalle)}
                                            style={{
                                                padding: '7px 12px', borderRadius: '8px',
                                                border: 'none', background: '#0D3B66', color: '#FFFFFF',
                                                fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer',
                                                whiteSpace: 'nowrap',
                                            }}
                                        >
                                            Guardar detalle
                                        </button>
                                    )}
                                </div>
                            </div>

                            {/* ─── Banner de Deuda Cancelada ─── */}
                            {selectedDeudor.categoria === 'deuda_cancelada' && (
                                <div style={{
                                    marginTop: '12px', padding: '14px 18px',
                                    background: 'linear-gradient(135deg, #E0E7FF 0%, #EDE9FE 100%)',
                                    borderRadius: '12px', border: '1px solid #A5B4FC',
                                    display: 'flex', alignItems: 'center', gap: '12px',
                                }}>
                                    <div style={{
                                        width: '36px', height: '36px', borderRadius: '10px',
                                        background: 'linear-gradient(135deg, #6366F1, #8B5CF6)',
                                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                                        boxShadow: '0 3px 10px rgba(99,102,241,0.3)',
                                        flexShrink: 0,
                                    }}>
                                        <CheckCircle size={18} style={{ color: '#fff' }} />
                                    </div>
                                    <div style={{ flex: 1 }}>
                                        <div style={{ fontSize: '0.88rem', fontWeight: 800, color: '#4338CA' }}>
                                            ✅ Deuda Cancelada — Ingreso Registrado
                                        </div>
                                        <div style={{ fontSize: '0.72rem', color: '#6366F1', marginTop: '2px' }}>
                                            {selectedDeudor.deuda_cancelada_at ? (
                                                <>
                                                    Pagada el {new Date(selectedDeudor.deuda_cancelada_at).toLocaleDateString('es-AR', { day: '2-digit', month: 'long', year: 'numeric' })}
                                                    {' a las '}{new Date(selectedDeudor.deuda_cancelada_at).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })}
                                                    {selectedDeudor.deuda_cancelada_por && (
                                                        <> · Registrado por <strong>{selectedDeudor.deuda_cancelada_por}</strong></>
                                                    )}
                                                </>
                                            ) : (
                                                'Deuda marcada como cancelada.'
                                            )}
                                        </div>
                                    </div>
                                    <div style={{
                                        padding: '4px 12px', borderRadius: '8px',
                                        background: '#6366F1', color: '#fff',
                                        fontSize: '0.68rem', fontWeight: 800,
                                        letterSpacing: '0.02em', whiteSpace: 'nowrap',
                                    }}>
                                        PAGADA
                                    </div>
                                </div>
                            )}
                        </div>


                        {/* WhatsApp Tracking */}
                        {selectedDeudor.telefono && (
                            <div style={st.card}>
                                <h4 style={st.cardTitle}><MessageSquare size={14} /> Tracking de Comunicación</h4>
                                {whatsappTracking ? (
                                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                                        <div style={st.trackingCell}>
                                            <span style={st.trackingLabel}>Último msg enviado</span>
                                            <span style={st.trackingValue}>
                                                {whatsappTracking.ultimoEnviado
                                                    ? formatDateTime(whatsappTracking.ultimoEnviado.created_at)
                                                    : 'Nunca'}
                                            </span>
                                            {whatsappTracking.ultimoEnviado?.sender_name && (
                                                <span style={{ fontSize: '0.68rem', color: '#8B5CF6' }}>
                                                    por {whatsappTracking.ultimoEnviado.sender_name}
                                                </span>
                                            )}
                                        </div>
                                        <div style={st.trackingCell}>
                                            <span style={st.trackingLabel}>Última respuesta</span>
                                            <span style={{
                                                ...st.trackingValue,
                                                color: whatsappTracking.ultimaRespuesta ? '#16A34A' : '#EF4444',
                                            }}>
                                                {whatsappTracking.ultimaRespuesta
                                                    ? formatDateTime(whatsappTracking.ultimaRespuesta.created_at)
                                                    : 'Sin respuesta'}
                                            </span>
                                        </div>
                                        <div style={st.trackingCell}>
                                            <span style={st.trackingLabel}>Msgs enviados</span>
                                            <span style={st.trackingValue}>{whatsappTracking.totalEnviados}</span>
                                        </div>
                                        <div style={st.trackingCell}>
                                            <span style={st.trackingLabel}>Msgs recibidos</span>
                                            <span style={{ ...st.trackingValue, color: whatsappTracking.totalRecibidos > 0 ? '#16A34A' : '#CBD5E1' }}>
                                                {whatsappTracking.totalRecibidos}
                                            </span>
                                        </div>
                                    </div>
                                ) : (
                                    <span style={{ color: '#CBD5E1', fontSize: '0.85rem' }}>Cargando...</span>
                                )}
                            </div>
                        )}

                        {/* Resumen Financiero */}
                        <div style={{ ...st.card, background: 'linear-gradient(135deg, #F8FAFC 0%, #F1F5F9 100%)' }}>
                            <h4 style={st.cardTitle}><DollarSign size={14} /> Resumen Financiero</h4>
                            <div style={{ fontSize: '0.72rem', color: '#94A3B8', marginBottom: '10px', lineHeight: '1.5' }}>
                                Conciliación entre facturación SALUS, cobros en caja, cuotas/entregas virtuales y notas de crédito.
                            </div>
                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '10px' }}>
                                {(() => {
                                    const totalCobrosCalc = cobros.reduce((s, c) => s + (Number(c.importe) || 0), 0);
                                    const totalNCCalc = notasCredito.reduce((s, n) => s + (Number(n.importe_total) || 0), 0);
                                    const cobrosMostrados = Math.max(totalCobrosCalc, totalPagadoVirtual);
                                    const deudaDesc = isDeudaCancelada
                                        ? `Saldada · Orig. SALUS: ${formatMoney(totalDeudaSalus)}`
                                        : totalPagadoVirtual > 0
                                            ? `SALUS: ${formatMoney(totalDeudaSalus)} · A cta: -${formatMoney(totalPagadoVirtual)}`
                                            : 'Total facturado pendiente';
                                    const cobrosDesc = totalPagadoVirtual > 0 && totalCobrosCalc > 0 && totalPagadoVirtual !== totalCobrosCalc
                                        ? `Caja SALUS: ${formatMoney(totalCobrosCalc)} · Virtual: ${formatMoney(totalPagadoVirtual)}`
                                        : totalPagadoVirtual > 0 && totalCobrosCalc === 0
                                            ? 'Pagos a cuenta / cuotas registradas'
                                            : 'Pagos realizados en SALUS';
                                    return [
                                        {
                                            label: isDeudaCancelada ? 'Saldo Pendiente' : (totalPagadoVirtual > 0 ? 'Saldo Pendiente' : 'Deuda Total'),
                                            desc: deudaDesc,
                                            value: saldoPendienteReal,
                                            color: saldoPendienteReal === 0 ? '#16A34A' : '#EF4444',
                                            bg: saldoPendienteReal === 0 ? '#F0FDF4' : '#FEF2F2',
                                            icon: saldoPendienteReal === 0 ? '✅' : '🔴'
                                        },
                                        { label: 'Cobros', desc: cobrosDesc, value: cobrosMostrados, color: '#16A34A', bg: '#F0FDF4', icon: '🟢' },
                                        { label: 'Notas Crédito', desc: 'Ajustes a favor', value: totalNCCalc, color: '#3B82F6', bg: '#EFF6FF', icon: '🔵' },
                                    ];
                                })().map((item, idx) => (
                                    <div key={idx} style={{
                                        padding: '10px', borderRadius: '10px', background: item.bg,
                                        border: `1px solid ${item.color}20`, textAlign: 'center',
                                    }}>
                                        <div style={{ fontSize: '0.65rem', color: '#64748B', fontWeight: 600, marginBottom: '2px' }}>
                                            {item.icon} {item.label}
                                        </div>
                                        <div style={{ fontSize: '1rem', fontWeight: 800, color: item.color }}>
                                            {formatMoney(item.value)}
                                        </div>
                                        <div style={{ fontSize: '0.58rem', color: '#94A3B8', marginTop: '2px', fontStyle: 'italic' }}>
                                            {item.desc}
                                        </div>
                                    </div>
                                ))}
                            </div>
                            {selectedDeudor.depositos_salus_posteriores?.length > 0 && (
                                <div style={{
                                    marginTop: '10px', padding: '10px 12px', borderRadius: '10px',
                                    background: '#ECFDF5', border: '1px solid #A7F3D0',
                                }}>
                                    <div style={{ fontSize: '0.72rem', fontWeight: 800, color: '#065F46', display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
                                        <span>✅ Verificación Depósitos SALUS Post-Factura (Fecha Dep. &gt; Fecha Fact. {selectedDeudor.fecha_factura_display})</span>
                                        <span style={{ background: '#D1FAE5', color: '#047857', padding: '2px 8px', borderRadius: '12px', fontSize: '0.66rem' }}>
                                            {selectedDeudor.depositos_salus_posteriores.length} dep. verificado{selectedDeudor.depositos_salus_posteriores.length > 1 ? 's' : ''}
                                        </span>
                                    </div>
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                                        {selectedDeudor.depositos_salus_posteriores.map((dep, idx) => (
                                            <div key={idx} style={{
                                                display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                                                fontSize: '0.7rem', color: '#047857', background: '#FFFFFF',
                                                padding: '4px 8px', borderRadius: '6px', border: '1px solid #D1FAE5'
                                            }}>
                                                <span>
                                                    <strong>Depósito #{dep.id_cobro}</strong> · Fecha Dep.: <strong>{dep.fechaDisplay}</strong> &gt; Factura: <strong>{dep.fechaFacturaDisplay}</strong>
                                                </span>
                                                <span style={{ fontWeight: 800, color: '#059669' }}>
                                                    -{formatMoney(dep.importe)}
                                                </span>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}
                        </div>

                        {/* Tabs Financieros */}
                        <div style={st.card}>
                            <div style={{ display: 'flex', gap: '4px', marginBottom: '12px', background: '#F1F5F9', borderRadius: '10px', padding: '3px' }}>
                                {[
                                    { key: 'facturas', label: `📄 Facturas (${facturas.length})`, color: '#D97706' },
                                    { key: 'cobros', label: `💰 Cobros (${cobros.length})`, color: '#16A34A' },
                                    { key: 'nc', label: `📝 NC (${notasCredito.length})`, color: '#3B82F6' },
                                ].map(tab => (
                                    <button key={tab.key} onClick={() => setFinancialTab(tab.key)} style={{
                                        flex: 1, padding: '8px 12px', borderRadius: '8px', border: 'none',
                                        cursor: 'pointer', fontSize: '0.78rem', fontWeight: 700,
                                        background: financialTab === tab.key ? '#fff' : 'transparent',
                                        color: financialTab === tab.key ? tab.color : '#94A3B8',
                                        boxShadow: financialTab === tab.key ? '0 1px 3px rgba(0,0,0,0.1)' : 'none',
                                        transition: 'all 0.2s',
                                    }}>
                                        {tab.label}
                                    </button>
                                ))}
                            </div>

                            {/* Tab: Facturas */}
                            {financialTab === 'facturas' && (
                                <>
                            <h4 style={st.cardTitle}><FileText size={14} /> Facturas Pendientes ({facturas.length} ítems)</h4>
                            {detailLoading ? (
                                <span style={{ color: '#94A3B8' }}>Cargando...</span>
                            ) : facturas.length === 0 ? (
                                <span style={{ color: '#CBD5E1' }}>Sin facturas registradas</span>
                            ) : (() => {
                                // Agrupar líneas por folio para visualización
                                const byFolio = {};
                                facturas.forEach(f => {
                                    const folio = f.folio || f.documento || f.codigo;
                                    if (!byFolio[folio]) byFolio[folio] = [];
                                    byFolio[folio].push(f);
                                });
                                return (
                                    <div style={{ maxHeight: '400px', overflowY: 'auto' }}>
                                        {Object.entries(byFolio).map(([folio, items]) => {
                                            const totalFolio = items.reduce((s, i) => s + (Number(i.pendiente) || 0), 0);
                                            return (
                                                <div key={folio} style={{
                                                    marginBottom: '12px', borderRadius: '12px',
                                                    border: '1px solid #E2E8F0', overflow: 'hidden',
                                                }}>
                                                    {/* Header de factura */}
                                                    <div style={{
                                                        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                                                        padding: '10px 14px', background: '#F1F5F9',
                                                        borderBottom: '1px solid #E2E8F0',
                                                    }}>
                                                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                                            <FileText size={14} style={{ color: '#3B82F6' }} />
                                                            <span style={{ fontSize: '0.8rem', fontWeight: 700, color: '#0D3B66' }}>
                                                                {folio}
                                                            </span>
                                                            <span style={{
                                                                padding: '2px 8px', borderRadius: '10px',
                                                                background: '#DBEAFE', color: '#2563EB',
                                                                fontSize: '0.65rem', fontWeight: 700,
                                                            }}>
                                                                {items.length} ítem{items.length !== 1 ? 's' : ''}
                                                            </span>
                                                            {items[0]?.fecha_hospitalizacion && (
                                                                <span style={{
                                                                    padding: '2px 8px', borderRadius: '10px',
                                                                    background: '#F0FDF4', color: '#16A34A',
                                                                    fontSize: '0.65rem', fontWeight: 600,
                                                                }}>
                                                                    📅 {(() => {
                                                                        const d = new Date(items[0].fecha_hospitalizacion);
                                                                        return isNaN(d.getTime()) ? items[0].fecha_hospitalizacion : d.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric' });
                                                                    })()}
                                                                </span>
                                                            )}
                                                        </div>
                                                        <span style={{ fontSize: '0.88rem', fontWeight: 800, color: '#D97706' }}>
                                                            {formatMoney(totalFolio)}
                                                        </span>
                                                    </div>
                                                    {/* Líneas individuales */}
                                                    {items.map((item, idx) => (
                                                        <div key={item.id || idx} style={{
                                                            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                                                            padding: '8px 14px 8px 28px',
                                                            borderBottom: idx < items.length - 1 ? '1px solid #F1F5F9' : 'none',
                                                            background: '#fff',
                                                        }}>
                                                            <div style={{ flex: 1, minWidth: 0 }}>
                                                                <div style={{ fontSize: '0.78rem', fontWeight: 600, color: '#334155', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                                                    {item.responsable || item.servicio || 'Sin descripción'}
                                                                </div>
                                                                <div style={{ fontSize: '0.68rem', color: '#94A3B8', display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                                                                    {item.servicio && item.responsable && <span>📋 {item.servicio}</span>}
                                                                    {item.tipo_hospitalizacion && <span>🏥 {item.tipo_hospitalizacion}</span>}
                                                                    {item.n_admision && <span>🔖 {item.n_admision}</span>}
                                                                </div>
                                                            </div>
                                                            <div style={{ textAlign: 'right', flexShrink: 0, marginLeft: '12px' }}>
                                                                <div style={{ fontSize: '0.82rem', fontWeight: 700, color: '#D97706' }}>
                                                                    {formatMoney(item.pendiente)}
                                                                </div>
                                                                {Number(item.cobrado) > 0 && (
                                                                    <div style={{ fontSize: '0.65rem', color: '#16A34A' }}>
                                                                        Cobrado: {formatMoney(item.cobrado)}
                                                                    </div>
                                                                )}
                                                            </div>
                                                        </div>
                                                    ))}
                                                </div>
                                            );
                                        })}
                                    </div>
                                );
                            })()}
                                </>
                            )}

                            {/* Tab: Cobros */}
                            {financialTab === 'cobros' && (
                                <>
                                    <h4 style={st.cardTitle}><Banknote size={14} /> Cobros Registrados ({cobros.length})</h4>
                                    {cobros.length === 0 ? (
                                        <span style={{ color: '#CBD5E1' }}>Sin cobros registrados</span>
                                    ) : (
                                        <div style={{ maxHeight: '400px', overflowY: 'auto' }}>
                                            {cobros.map((c, idx) => (
                                                <div key={c.id || idx} style={{
                                                    marginBottom: '8px', borderRadius: '10px',
                                                    border: '1px solid #D1FAE5', overflow: 'hidden',
                                                }}>
                                                    <div style={{
                                                        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                                                        padding: '10px 14px', background: '#F0FDF4',
                                                    }}>
                                                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                                            <span style={{ fontSize: '0.8rem', fontWeight: 700, color: '#065F46' }}>
                                                                💰 {c.forma_pago || 'Sin forma de pago'}
                                                            </span>
                                                            {c.fecha && (
                                                                <span style={{
                                                                    padding: '2px 8px', borderRadius: '10px',
                                                                    background: '#DCFCE7', color: '#16A34A',
                                                                    fontSize: '0.65rem', fontWeight: 600,
                                                                }}>
                                                                    📅 {(() => {
                                                                        const d = new Date(c.fecha + 'T12:00:00');
                                                                        return isNaN(d.getTime()) ? c.fecha : d.toLocaleDateString('es-AR');
                                                                    })()}
                                                                </span>
                                                            )}
                                                            {c.caja && (
                                                                <span style={{
                                                                    padding: '2px 8px', borderRadius: '10px',
                                                                    background: '#E0E7FF', color: '#4F46E5',
                                                                    fontSize: '0.65rem', fontWeight: 600,
                                                                }}>
                                                                    🏦 {c.caja}
                                                                </span>
                                                            )}
                                                        </div>
                                                        <span style={{ fontSize: '0.92rem', fontWeight: 800, color: '#16A34A' }}>
                                                            {formatMoney(c.importe)}
                                                        </span>
                                                    </div>
                                                    <div style={{ padding: '8px 14px', background: '#fff' }}>
                                                        <div style={{ fontSize: '0.78rem', color: '#334155' }}>
                                                            {c.descripcion || 'Sin descripción'}
                                                        </div>
                                                        <div style={{ fontSize: '0.68rem', color: '#94A3B8', display: 'flex', gap: '12px', marginTop: '4px', flexWrap: 'wrap' }}>
                                                            {c.usuario_cobro && <span>👤 {c.usuario_cobro}</span>}
                                                            {c.clasificacion && <span>📋 {c.clasificacion}</span>}
                                                            {c.comentario && <span>💬 {c.comentario}</span>}
                                                        </div>
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </>
                            )}

                            {/* Tab: Notas de Crédito */}
                            {financialTab === 'nc' && (
                                <>
                                    <h4 style={st.cardTitle}><CreditCard size={14} /> Notas de Crédito ({notasCredito.length})</h4>
                                    {notasCredito.length === 0 ? (
                                        <span style={{ color: '#CBD5E1' }}>Sin notas de crédito registradas</span>
                                    ) : (
                                        <div style={{ maxHeight: '400px', overflowY: 'auto' }}>
                                            {notasCredito.map((nc, idx) => (
                                                <div key={nc.id || idx} style={{
                                                    marginBottom: '8px', borderRadius: '10px',
                                                    border: '1px solid #BFDBFE', overflow: 'hidden',
                                                }}>
                                                    <div style={{
                                                        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                                                        padding: '10px 14px', background: '#EFF6FF',
                                                    }}>
                                                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                                            <span style={{ fontSize: '0.8rem', fontWeight: 700, color: '#1E40AF' }}>
                                                                📝 {nc.nombre_serie || 'Nota Crédito'}
                                                            </span>
                                                            {nc.fecha && (
                                                                <span style={{
                                                                    padding: '2px 8px', borderRadius: '10px',
                                                                    background: '#DBEAFE', color: '#2563EB',
                                                                    fontSize: '0.65rem', fontWeight: 600,
                                                                }}>
                                                                    📅 {(() => {
                                                                        const d = new Date(nc.fecha + 'T12:00:00');
                                                                        return isNaN(d.getTime()) ? nc.fecha : d.toLocaleDateString('es-AR');
                                                                    })()}
                                                                </span>
                                                            )}
                                                            {nc.centro && (
                                                                <span style={{
                                                                    padding: '2px 8px', borderRadius: '10px',
                                                                    background: '#F3E8FF', color: '#7C3AED',
                                                                    fontSize: '0.65rem', fontWeight: 600,
                                                                }}>
                                                                    🏥 {nc.centro}
                                                                </span>
                                                            )}
                                                        </div>
                                                        <span style={{ fontSize: '0.92rem', fontWeight: 800, color: '#2563EB' }}>
                                                            {formatMoney(nc.importe_total)}
                                                        </span>
                                                    </div>
                                                    <div style={{ padding: '8px 14px', background: '#fff' }}>
                                                        <div style={{ fontSize: '0.78rem', color: '#334155' }}>
                                                            {nc.descripcion || 'Sin descripción'}
                                                        </div>
                                                        {nc.nif && (
                                                            <div style={{ fontSize: '0.68rem', color: '#94A3B8', marginTop: '4px' }}>
                                                                🪪 NIF: {nc.nif}
                                                            </div>
                                                        )}
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </>
                            )}
                        </div>

                        {/* Presupuestos Vinculados */}
                        <div style={st.card}>
                            <h4 style={st.cardTitle}>
                                <Banknote size={14} /> Presupuestos Vinculados
                                {presupuestos.length > 0 && (
                                    <span style={{
                                        marginLeft: '8px', padding: '2px 8px', borderRadius: '10px',
                                        background: '#DBEAFE', color: '#2563EB',
                                        fontSize: '0.65rem', fontWeight: 700,
                                    }}>
                                        {presupuestos.length}
                                    </span>
                                )}
                            </h4>
                            {detailLoading ? (
                                <span style={{ color: '#94A3B8' }}>Cargando...</span>
                            ) : !selectedDeudor.nhc ? (
                                <div style={{ padding: '12px', background: '#FEF3C7', borderRadius: '10px', fontSize: '0.78rem', color: '#92400E' }}>
                                    ⚠️ Este deudor no tiene <strong>NHC</strong> vinculado.
                                </div>
                            ) : presupuestos.length === 0 ? (
                                <div style={{ textAlign: 'center', padding: '20px', color: '#CBD5E1' }}>
                                    <Banknote size={28} strokeWidth={1.2} style={{ margin: '0 auto 8px', display: 'block', opacity: 0.4 }} />
                                    <span style={{ fontSize: '0.82rem' }}>Sin presupuestos encontrados</span>
                                </div>
                            ) : (
                                <div style={{ maxHeight: '380px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                                    {presupuestos.map(p => {
                                        const isAceptado = p.aceptado === 'true' || p.aceptado === 'si';
                                        const total = Number(p.importe_total) || 0;
                                        const cobrado = Number(p.importe_cobrado) || 0;
                                        const pendiente = total - cobrado;
                                        const pctCobrado = total > 0 ? Math.min((cobrado / total) * 100, 100) : 0;
                                        const accentColor = isAceptado ? '#10B981' : (p.aceptado === 'no' ? '#EF4444' : '#F59E0B');

                                        return (
                                            <div key={p.id_presupuesto} style={{
                                                borderRadius: '12px', border: '1px solid #E2E8F0',
                                                overflow: 'hidden', background: '#fff',
                                                boxShadow: '0 1px 3px rgba(0,0,0,0.04)',
                                                transition: 'box-shadow 0.2s',
                                            }}
                                                onMouseOver={e => e.currentTarget.style.boxShadow = '0 4px 12px rgba(0,0,0,0.08)'}
                                                onMouseOut={e => e.currentTarget.style.boxShadow = '0 1px 3px rgba(0,0,0,0.04)'}
                                            >
                                                {/* Header con accent bar */}
                                                <div style={{
                                                    display: 'flex', alignItems: 'stretch',
                                                    borderBottom: '1px solid #F1F5F9',
                                                }}>
                                                    {/* Accent bar lateral */}
                                                    <div style={{
                                                        width: '4px', background: accentColor,
                                                        borderRadius: '12px 0 0 0', flexShrink: 0,
                                                    }} />
                                                    <div style={{
                                                        flex: 1, padding: '12px 14px',
                                                        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                                                        gap: '12px',
                                                    }}>
                                                        <div style={{ flex: 1, minWidth: 0 }}>
                                                            <div style={{
                                                                fontSize: '0.82rem', fontWeight: 700, color: '#0F172A',
                                                                overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                                                                display: 'flex', alignItems: 'center', gap: '6px',
                                                            }}>
                                                                <span style={{
                                                                    padding: '2px 6px', borderRadius: '6px',
                                                                    background: '#F1F5F9', color: '#64748B',
                                                                    fontSize: '0.68rem', fontWeight: 600, flexShrink: 0,
                                                                    fontFamily: 'monospace',
                                                                }}>
                                                                    #{p.id_presupuesto}
                                                                </span>
                                                                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                                                    {p.presup_descripcion || 'Sin descripción'}
                                                                </span>
                                                            </div>
                                                            <div style={{
                                                                display: 'flex', gap: '12px', marginTop: '6px',
                                                                fontSize: '0.7rem', color: '#94A3B8', fontWeight: 500,
                                                            }}>
                                                                <span style={{ display: 'flex', alignItems: 'center', gap: '3px' }}>
                                                                    <Calendar size={11} /> {formatDate(p.fecha)}
                                                                </span>
                                                                <span style={{ display: 'flex', alignItems: 'center', gap: '3px' }}>
                                                                    📦 {p.total_items} ítem{p.total_items !== 1 ? 's' : ''}
                                                                </span>
                                                                <span style={{
                                                                    padding: '1px 8px', borderRadius: '10px', fontWeight: 700,
                                                                    fontSize: '0.62rem',
                                                                    background: isAceptado ? '#D1FAE5' : (p.aceptado === 'no' ? '#FEE2E2' : '#FEF3C7'),
                                                                    color: isAceptado ? '#059669' : (p.aceptado === 'no' ? '#DC2626' : '#D97706'),
                                                                }}>
                                                                    {isAceptado ? '✓ Aceptado' : (p.aceptado === 'no' ? '✕ no' : (p.aceptado || '—'))}
                                                                </span>
                                                            </div>
                                                        </div>
                                                        {/* Monto total */}
                                                        <div style={{ textAlign: 'right', flexShrink: 0 }}>
                                                            <div style={{
                                                                fontSize: '1rem', fontWeight: 800, color: '#0F172A',
                                                                letterSpacing: '-0.02em',
                                                            }}>
                                                                {formatMoney(total)}
                                                            </div>
                                                        </div>
                                                    </div>
                                                </div>

                                                {/* Barra de progreso cobrado/pendiente */}
                                                {total > 0 && (
                                                    <div style={{ padding: '8px 14px 10px', background: '#FAFBFC' }}>
                                                        <div style={{
                                                            display: 'flex', justifyContent: 'space-between',
                                                            fontSize: '0.65rem', fontWeight: 600, marginBottom: '4px',
                                                        }}>
                                                            <span style={{ color: '#10B981' }}>
                                                                Cobrado: {formatMoney(cobrado)}
                                                            </span>
                                                            <span style={{ color: pendiente > 0 ? '#EF4444' : '#10B981' }}>
                                                                {pendiente > 0 ? `Pendiente: ${formatMoney(pendiente)}` : '✓ Pagado'}
                                                            </span>
                                                        </div>
                                                        <div style={{
                                                            height: '6px', borderRadius: '3px',
                                                            background: '#E2E8F0', overflow: 'hidden',
                                                        }}>
                                                            <div style={{
                                                                height: '100%', borderRadius: '3px',
                                                                width: `${pctCobrado}%`,
                                                                background: pctCobrado >= 100
                                                                    ? 'linear-gradient(90deg, #10B981, #059669)'
                                                                    : pctCobrado > 0
                                                                        ? 'linear-gradient(90deg, #3B82F6, #2563EB)'
                                                                        : 'transparent',
                                                                transition: 'width 0.5s ease',
                                                            }} />
                                                        </div>
                                                        <div style={{
                                                            textAlign: 'right', fontSize: '0.6rem',
                                                            color: '#94A3B8', marginTop: '2px', fontWeight: 600,
                                                        }}>
                                                            {pctCobrado.toFixed(0)}% cobrado
                                                        </div>
                                                    </div>
                                                )}

                                                {/* Observaciones */}
                                                {p.observaciones && (
                                                    <div style={{
                                                        padding: '8px 14px',
                                                        fontSize: '0.72rem', color: '#64748B',
                                                        background: '#F8FAFC',
                                                        borderTop: '1px solid #F1F5F9',
                                                        display: 'flex', gap: '6px', alignItems: 'flex-start',
                                                    }}>
                                                        <span style={{ flexShrink: 0, opacity: 0.6 }}>💬</span>
                                                        <span style={{ lineHeight: '1.4', overflow: 'hidden', textOverflow: 'ellipsis', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }}>
                                                            {p.observaciones}
                                                        </span>
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                        </div>

                        {/* Plan de Pago */}
                        <div style={st.card}>
                            <h4 style={st.cardTitle}>
                                <CreditCard size={14} /> Plan de Pago
                                {planes.filter(p => p.estado === 'activo').length > 0 && (
                                    <span style={{ marginLeft: '8px', padding: '2px 8px', borderRadius: '10px', background: '#DCFCE7', color: '#16A34A', fontSize: '0.65rem', fontWeight: 700 }}>
                                        {planes.filter(p => p.estado === 'activo').length} activo{planes.filter(p => p.estado === 'activo').length !== 1 ? 's' : ''}
                                    </span>
                                )}
                                <button onClick={() => setShowPlanForm(p => !p)} style={{ ...st.btnSmall, marginLeft: 'auto', padding: '4px 10px', fontSize: '0.72rem' }}>
                                    <Plus size={12} /> {showPlanForm ? 'Cerrar' : 'Nuevo Plan'}
                                </button>
                            </h4>

                            {/* Formulario nuevo plan */}
                            {showPlanForm && (
                                <div style={{ padding: '14px', background: '#F8FAFC', borderRadius: '12px', marginBottom: '12px', border: '1px solid #E2E8F0' }}>
                                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', marginBottom: '8px' }}>
                                        <div>
                                            <label style={{ fontSize: '0.68rem', color: '#64748B', fontWeight: 600, display: 'block', marginBottom: '2px' }}>Monto original</label>
                                            <input type="number" value={planForm.montoOriginal}
                                                onChange={e => setPlanForm(p => ({ ...p, montoOriginal: e.target.value }))}
                                                style={{ ...st.input, width: '100%', boxSizing: 'border-box' }} placeholder="$" />
                                        </div>
                                        <div>
                                            <label style={{ fontSize: '0.68rem', color: '#64748B', fontWeight: 600, display: 'block', marginBottom: '2px' }}>Cuotas</label>
                                            <input type="number" value={planForm.cantidadCuotas}
                                                onChange={e => setPlanForm(p => ({ ...p, cantidadCuotas: e.target.value }))}
                                                style={{ ...st.input, width: '100%', boxSizing: 'border-box' }} placeholder="Ej: 6" min="1" />
                                        </div>
                                    </div>
                                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', marginBottom: '8px' }}>
                                        <div>
                                            <label style={{ fontSize: '0.68rem', color: '#64748B', fontWeight: 600, display: 'block', marginBottom: '2px' }}>Tipo de interés</label>
                                            <select value={planForm.tipoInteres}
                                                onChange={e => setPlanForm(p => ({ ...p, tipoInteres: e.target.value }))}
                                                style={{ ...st.input, width: '100%', boxSizing: 'border-box' }}>
                                                <option value="porcentaje">% Mensual</option>
                                                <option value="fijo">Monto fijo por cuota</option>
                                            </select>
                                        </div>
                                        <div>
                                            <label style={{ fontSize: '0.68rem', color: '#64748B', fontWeight: 600, display: 'block', marginBottom: '2px' }}>
                                                {planForm.tipoInteres === 'porcentaje' ? 'Tasa % mensual' : 'Recargo fijo $'}
                                            </label>
                                            <input type="number" value={planForm.tasaInteres}
                                                onChange={e => setPlanForm(p => ({ ...p, tasaInteres: e.target.value }))}
                                                style={{ ...st.input, width: '100%', boxSizing: 'border-box' }}
                                                placeholder={planForm.tipoInteres === 'porcentaje' ? 'Ej: 5' : 'Ej: 2000'} step="0.01" />
                                        </div>
                                    </div>
                                    <div style={{ marginBottom: '8px' }}>
                                        <label style={{ fontSize: '0.68rem', color: '#64748B', fontWeight: 600, display: 'block', marginBottom: '2px' }}>Fecha inicio</label>
                                        <input type="date" value={planForm.fechaInicio}
                                            onChange={e => setPlanForm(p => ({ ...p, fechaInicio: e.target.value }))}
                                            style={{ ...st.input, width: '100%', boxSizing: 'border-box' }} />
                                    </div>

                                    {/* Preview */}
                                    {planForm.montoOriginal && planForm.cantidadCuotas && Number(planForm.cantidadCuotas) > 0 && (() => {
                                        const monto = Number(planForm.montoOriginal);
                                        const cuotas = Number(planForm.cantidadCuotas);
                                        const tasa = Number(planForm.tasaInteres) || 0;
                                        let montoCuota, total;
                                        if (planForm.tipoInteres === 'fijo') {
                                            montoCuota = (monto / cuotas) + tasa;
                                            total = montoCuota * cuotas;
                                        } else {
                                            const r = tasa / 100;
                                            montoCuota = r > 0
                                                ? monto * (r * Math.pow(1 + r, cuotas)) / (Math.pow(1 + r, cuotas) - 1)
                                                : monto / cuotas;
                                            total = montoCuota * cuotas;
                                        }
                                        return (
                                            <div style={{ padding: '10px 14px', background: '#F0F9FF', borderRadius: '10px', border: '1px solid #BAE6FD', marginBottom: '8px' }}>
                                                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.82rem' }}>
                                                    <span style={{ color: '#0369A1', fontWeight: 700 }}>Cuota: {formatMoney(montoCuota)}</span>
                                                    <span style={{ color: '#64748B' }}>Total: {formatMoney(total)}</span>
                                                </div>
                                                {tasa > 0 && (
                                                    <div style={{ fontSize: '0.68rem', color: '#94A3B8', marginTop: '2px' }}>
                                                        Recargo: {formatMoney(total - monto)} ({planForm.tipoInteres === 'porcentaje' ? `${tasa}% mensual` : `$${tasa} por cuota`})
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    })()}

                                    <div style={{ display: 'flex', gap: '8px' }}>
                                        <input type="text" value={planForm.notas}
                                            onChange={e => setPlanForm(p => ({ ...p, notas: e.target.value }))}
                                            placeholder="Notas del plan..."
                                            style={{ ...st.input, flex: 1 }} />
                                        <button onClick={handleCreatePlan}
                                            style={{ ...st.btnSmall, background: '#8B5CF6', color: '#fff', border: 'none' }}>
                                            <CheckCircle size={14} /> Crear
                                        </button>
                                    </div>
                                </div>
                            )}

                            {/* Planes existentes */}
                            {planes.length === 0 && !showPlanForm ? (
                                <span style={{ color: '#CBD5E1', fontSize: '0.85rem' }}>Sin planes de pago</span>
                            ) : (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', maxHeight: '400px', overflowY: 'auto' }}>
                                    {planes.map(plan => {
                                        const pagadas = plan.cuotas?.filter(c => c.pagada).length || 0;
                                        const totalCuotas = plan.cuotas?.length || plan.cantidad_cuotas;
                                        const progreso = totalCuotas > 0 ? (pagadas / totalCuotas) * 100 : 0;
                                        const isActive = plan.estado === 'activo';
                                        return (
                                            <div key={plan.id} style={{
                                                borderRadius: '12px', border: `1px solid ${isActive ? '#E2E8F0' : '#FEE2E2'}`,
                                                overflow: 'hidden', opacity: isActive ? 1 : 0.6,
                                            }}>
                                                <div style={{
                                                    display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                                                    padding: '10px 14px', background: isActive ? '#F8FAFC' : '#FEF2F2',
                                                }}>
                                                    <div>
                                                        <div style={{ fontSize: '0.82rem', fontWeight: 700, color: '#0D3B66' }}>
                                                            {plan.cantidad_cuotas} cuotas de {formatMoney(plan.monto_cuota)}
                                                        </div>
                                                        <div style={{ fontSize: '0.68rem', color: '#94A3B8' }}>
                                                            Total: {formatMoney(plan.monto_total_financiado)} ·
                                                            {plan.tipo_interes === 'porcentaje' ? ` ${plan.tasa_interes}% mensual` : ` +$${plan.tasa_interes}/cuota`}
                                                            {plan.notas && ` · ${plan.notas}`}
                                                        </div>
                                                    </div>
                                                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                                        <span style={{
                                                            padding: '2px 8px', borderRadius: '10px', fontSize: '0.65rem', fontWeight: 700,
                                                            background: isActive ? '#DCFCE7' : '#FEE2E2',
                                                            color: isActive ? '#16A34A' : '#EF4444',
                                                        }}>
                                                            {plan.estado === 'activo' ? '✅ Activo' : plan.estado === 'finalizado' ? '🏁 Finalizado' : '❌ Cancelado'}
                                                        </span>
                                                        {isActive && (
                                                            <button onClick={() => handleCancelarPlan(plan.id)}
                                                                style={{ ...st.btnSmall, padding: '2px 8px', fontSize: '0.65rem', color: '#EF4444' }}>
                                                                <XCircle size={12} />
                                                            </button>
                                                        )}
                                                    </div>
                                                </div>
                                                {/* Barra de progreso */}
                                                <div style={{ padding: '0 14px 6px', background: isActive ? '#F8FAFC' : '#FEF2F2' }}>
                                                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '3px' }}>
                                                        <span style={{ fontSize: '0.65rem', color: '#64748B' }}>{pagadas}/{totalCuotas} pagadas</span>
                                                        <span style={{ fontSize: '0.65rem', fontWeight: 700, color: '#16A34A' }}>{Math.round(progreso)}%</span>
                                                    </div>
                                                    <div style={{ background: '#E2E8F0', borderRadius: '4px', height: '6px', overflow: 'hidden' }}>
                                                        <div style={{ width: `${progreso}%`, height: '100%', borderRadius: '4px', background: 'linear-gradient(90deg, #16A34A, #22C55E)', transition: 'width 0.3s' }} />
                                                    </div>
                                                </div>
                                                {/* Cuotas */}
                                                {isActive && plan.cuotas?.length > 0 && (
                                                    <div style={{ padding: '0 14px 10px' }}>
                                                        {plan.cuotas.map(c => {
                                                            const vencida = !c.pagada && new Date(c.fecha_vencimiento) < new Date();
                                                            return (
                                                                <div key={c.id} style={{
                                                                    display: 'flex', alignItems: 'center', gap: '8px',
                                                                    padding: '6px 0', borderBottom: '1px solid #F1F5F9',
                                                                    fontSize: '0.78rem',
                                                                }}>
                                                                    <input type="checkbox" checked={c.pagada} disabled={c.pagada}
                                                                        onChange={() => !c.pagada && handleMarcarCuota(c.id)}
                                                                        style={{ cursor: c.pagada ? 'default' : 'pointer' }} />
                                                                    <span style={{
                                                                        fontWeight: 600, color: c.pagada ? '#16A34A' : (vencida ? '#EF4444' : '#0D3B66'),
                                                                        textDecoration: c.pagada ? 'line-through' : 'none',
                                                                    }}>
                                                                        Cuota {c.numero_cuota}
                                                                    </span>
                                                                    <span style={{ color: '#64748B', flex: 1 }}>
                                                                        {formatMoney(c.monto)}
                                                                    </span>
                                                                    <span style={{
                                                                        fontSize: '0.68rem',
                                                                        color: c.pagada ? '#16A34A' : (vencida ? '#EF4444' : '#94A3B8'),
                                                                        fontWeight: vencida ? 700 : 400,
                                                                    }}>
                                                                        {c.pagada
                                                                            ? `✅ ${c.fecha_pago ? new Date(c.fecha_pago).toLocaleDateString('es-AR') : 'Pagada'}`
                                                                            : `Vence: ${new Date(c.fecha_vencimiento).toLocaleDateString('es-AR')}${vencida ? ' ⚠️' : ''}`}
                                                                    </span>
                                                                </div>
                                                            );
                                                        })}
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                        </div>
                    </div>

                    {/* RIGHT: Seguimiento / Timeline */}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                        {/* SALUS Warning */}
                        <div style={st.salusWarning}>
                            <AlertTriangle size={16} style={{ color: '#D97706', flexShrink: 0 }} />
                            <div>
                                <strong style={{ fontSize: '0.82rem', color: '#92400E' }}>Recordá:</strong>
                                <p style={{ margin: '2px 0 0', fontSize: '0.75rem', color: '#92400E' }}>
                                    Las notas de cobro son solo para seguimiento. Los pagos reales deben registrarse en <strong>SALUS</strong>.
                                    Al re-importar el Excel, los montos se actualizan desde SALUS.
                                </p>
                            </div>
                        </div>

                        {/* Agregar nota */}
                        <div style={st.card}>
                            <h4 style={st.cardTitle}><Plus size={14} /> Agregar Registro</h4>
                            <div style={{ display: 'flex', gap: '6px', marginBottom: '8px' }}>
                                {[
                                    { id: 'nota', label: '📝 Nota' },
                                    { id: 'llamada', label: '📞 Llamada' },
                                    { id: 'pago', label: '💰 Pago' },
                                    { id: 'compromiso', label: '🤝 Compromiso' },
                                ].map(t => (
                                    <button key={t.id} onClick={() => setNoteType(t.id)}
                                        style={{
                                            ...st.filterBtn,
                                            ...(noteType === t.id ? st.filterBtnActive : {}),
                                            padding: '4px 10px', fontSize: '0.72rem',
                                        }}>
                                        {t.label}
                                    </button>
                                ))}
                            </div>
                            <div style={{ display: 'flex', gap: '8px' }}>
                                {noteType === 'pago' && (
                                    <input
                                        type="number"
                                        value={montoPago}
                                        onChange={e => setMontoPago(e.target.value)}
                                        placeholder="Monto $"
                                        style={{ ...st.input, width: '110px', color: '#16A34A', fontWeight: 800 }}
                                    />
                                )}
                                <input
                                    type="text"
                                    value={newNote}
                                    onChange={e => setNewNote(e.target.value)}
                                    onKeyDown={e => e.key === 'Enter' && handleAddNote()}
                                    placeholder={noteType === 'pago' ? 'Nro de comprobante o detalle...' : 'Descripción del seguimiento...'}
                                    style={{ ...st.input, flex: 1 }}
                                />
                                <button onClick={handleAddNote} disabled={!newNote.trim() || (noteType === 'pago' && !montoPago)}
                                    style={{
                                        ...st.btnSmall,
                                        background: (newNote.trim() && (noteType !== 'pago' || montoPago)) ? '#3B82F6' : '#E2E8F0',
                                        color: (newNote.trim() && (noteType !== 'pago' || montoPago)) ? '#fff' : '#94A3B8',
                                        border: 'none',
                                    }}>
                                    <Send size={14} />
                                </button>
                            </div>
                        </div>

                        {/* Timeline */}
                        <div style={st.card}>
                            <h4 style={st.cardTitle}><History size={14} /> Historial de Seguimiento</h4>
                            {seguimiento.length === 0 ? (
                                <div style={{ textAlign: 'center', padding: '24px 0', color: '#CBD5E1' }}>
                                    <Clock size={32} strokeWidth={1.2} />
                                    <p style={{ margin: '8px 0 0', fontSize: '0.85rem' }}>Sin registros de seguimiento</p>
                                </div>
                            ) : (
                                <div style={{ maxHeight: '400px', overflowY: 'auto' }}>
                                    {seguimiento.map(s => {
                                        const icons = {
                                            nota: '📝', llamada: '📞', whatsapp: '💬',
                                            pago: '💰', compromiso: '🤝', cambio_categoria: '🏷️',
                                        };
                                        return (
                                            <div key={s.id} style={st.timelineItem}>
                                                <span style={st.timelineIcon}>{icons[s.tipo] || '📌'}</span>
                                                <div style={{ flex: 1 }}>
                                                    <p style={{ margin: 0, fontSize: '0.82rem', color: '#0D3B66' }}>
                                                        {s.tipo === 'pago' && s.monto && (
                                                            <strong style={{ color: '#16A34A', display: 'block', marginBottom: '2px' }}>
                                                                Pago cobrado: {formatMoney(s.monto)}
                                                            </strong>
                                                        )}
                                                        {s.descripcion}
                                                    </p>
                                                    <div style={{ display: 'flex', gap: '8px', marginTop: '2px' }}>
                                                        <span style={{ fontSize: '0.68rem', color: '#94A3B8' }}>{formatDateTime(s.created_at)}</span>
                                                        <span style={{ fontSize: '0.68rem', color: '#8B5CF6', fontWeight: 600 }}>{s.usuario}</span>
                                                    </div>
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                        </div>
                    </div>
                </div>

                {/* Chat Window */}
                {chatOpen && selectedDeudor.telefono && (
                    <ChatWindow
                        open={chatOpen}
                        onClose={async () => {
                            setChatOpen(false);
                            // Refresh tracking when chat closes (in case user sent a message)
                            if (selectedDeudor?.telefono) {
                                try {
                                    const tracking = await fetchWhatsAppTracking(selectedDeudor.telefono);
                                    setWhatsappTracking(tracking);
                                    // Also refresh the patient list metrics/last contact
                                    loadDeudores();
                                } catch (e) {
                                    console.warn('Error refreshing tracking after chat:', e);
                                }
                            }
                        }}
                        patientName={selectedDeudor.nombre}
                        patientPhone={selectedDeudor.telefono}
                        defaultLineId="line_c"
                        lockLineId="line_c"
                        patientContext={{
                            deudaTotal: formatMoney(selectedDeudor.deuda_total),
                            cantidadFacturas: selectedDeudor.cantidad_facturas,
                            fechaUltimaFactura: selectedDeudor.fecha_ultima_factura,
                            nhc: selectedDeudor.nhc
                        }}
                        addToast={addToast}
                    />
                )}

                {/* ─── MODAL INGRESAR PAGO VIRTUAL ─── */}
                {showModalPago && (
                    <div style={{
                        position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
                        background: 'rgba(15, 23, 42, 0.65)', backdropFilter: 'blur(4px)',
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                        zIndex: 9999, padding: '20px'
                    }}>
                        <div style={{
                            background: '#fff', borderRadius: '16px', width: '100%', maxWidth: '480px',
                            boxShadow: '0 20px 40px rgba(0,0,0,0.2)', overflow: 'hidden',
                            animation: 'fadeIn 0.2s ease-out'
                        }}>
                            {/* Header Modal */}
                            <div style={{
                                padding: '16px 20px', background: 'linear-gradient(135deg, #10B981, #059669)',
                                color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'space-between'
                            }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                    <div style={{
                                        width: '32px', height: '32px', borderRadius: '8px',
                                        background: 'rgba(255,255,255,0.2)', display: 'flex',
                                        alignItems: 'center', justifyContent: 'center'
                                    }}>
                                        <DollarSign size={18} />
                                    </div>
                                    <div>
                                        <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 800 }}>Ingresar Pago Virtual</h3>
                                        <span style={{ fontSize: '0.72rem', opacity: 0.9 }}>{selectedDeudor.nombre} (NHC: {selectedDeudor.nhc})</span>
                                    </div>
                                </div>
                                <button
                                    onClick={() => setShowModalPago(false)}
                                    style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer', opacity: 0.8 }}
                                >
                                    <X size={20} />
                                </button>
                            </div>

                            {/* Body Modal */}
                            <div style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
                                <div>
                                    <label style={{ fontSize: '0.75rem', fontWeight: 700, color: '#374151', display: 'block', marginBottom: '4px' }}>
                                        Monto del Pago ($) <span style={{ color: '#EF4444' }}>*</span>
                                    </label>
                                    <input
                                        type="number"
                                        value={modalPagoForm.monto}
                                        onChange={e => setModalPagoForm(p => ({ ...p, monto: e.target.value }))}
                                        placeholder="Ej: 50000"
                                        autoFocus
                                        style={{
                                            width: '100%', padding: '10px 14px', borderRadius: '10px',
                                            border: '2px solid #10B981', fontSize: '1.2rem', fontWeight: 800,
                                            color: '#065F46', outline: 'none', boxSizing: 'border-box'
                                        }}
                                    />
                                </div>

                                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                                    <div>
                                        <label style={{ fontSize: '0.72rem', fontWeight: 700, color: '#475569', display: 'block', marginBottom: '4px' }}>
                                            Fecha de Pago
                                        </label>
                                        <input
                                            type="date"
                                            value={modalPagoForm.fecha}
                                            onChange={e => setModalPagoForm(p => ({ ...p, fecha: e.target.value }))}
                                            style={{
                                                width: '100%', padding: '8px 12px', borderRadius: '8px',
                                                border: '1px solid #CBD5E1', fontSize: '0.8rem', fontWeight: 600,
                                                color: '#1E293B', boxSizing: 'border-box'
                                            }}
                                        />
                                    </div>
                                    <div>
                                        <label style={{ fontSize: '0.72rem', fontWeight: 700, color: '#475569', display: 'block', marginBottom: '4px' }}>
                                            Medio de Pago
                                        </label>
                                        <select
                                            value={modalPagoForm.medioPago}
                                            onChange={e => setModalPagoForm(p => ({ ...p, medioPago: e.target.value }))}
                                            style={{
                                                width: '100%', padding: '8px 12px', borderRadius: '8px',
                                                border: '1px solid #CBD5E1', fontSize: '0.8rem', fontWeight: 600,
                                                color: '#1E293B', boxSizing: 'border-box', background: '#fff'
                                            }}
                                        >
                                            <option value="Transferencia Bancaria">Transferencia Bancaria</option>
                                            <option value="Efectivo">Efectivo</option>
                                            <option value="Tarjeta de Débito">Tarjeta de Débito</option>
                                            <option value="Tarjeta de Crédito">Tarjeta de Crédito</option>
                                            <option value="Depósito Bancario">Depósito Bancario</option>
                                            <option value="Cheque">Cheque</option>
                                            <option value="Otro">Otro</option>
                                        </select>
                                    </div>
                                </div>

                                {/* Si hay plan activo con cuotas impagas */}
                                {activePlan && activePlan.cuotas?.some(c => !c.pagada) && (
                                    <div>
                                        <label style={{ fontSize: '0.72rem', fontWeight: 700, color: '#6B21A8', display: 'block', marginBottom: '4px' }}>
                                            📋 Aplicar a Cuota de Plan de Pago
                                        </label>
                                        <select
                                            value={modalPagoForm.cuotaId}
                                            onChange={e => {
                                                const selectedCuotaId = e.target.value;
                                                const selectedCuota = activePlan.cuotas.find(c => c.id === selectedCuotaId);
                                                setModalPagoForm(p => ({
                                                    ...p,
                                                    cuotaId: selectedCuotaId,
                                                    monto: selectedCuota ? String(selectedCuota.monto) : p.monto
                                                }));
                                            }}
                                            style={{
                                                width: '100%', padding: '8px 12px', borderRadius: '8px',
                                                border: '1px solid #E9D5FF', fontSize: '0.8rem', fontWeight: 600,
                                                color: '#6B21A8', background: '#F8F5FF', boxSizing: 'border-box'
                                            }}
                                        >
                                            <option value="">-- Sin vincular a cuota específica --</option>
                                            {activePlan.cuotas.filter(c => !c.pagada).map(c => (
                                                <option key={c.id} value={c.id}>
                                                    Cuota {c.numero_cuota}/{activePlan.cantidad_cuotas} — {formatMoney(c.monto)} (Vence: {new Date(c.fecha_vencimiento).toLocaleDateString('es-AR')})
                                                </option>
                                            ))}
                                        </select>
                                    </div>
                                )}

                                <div>
                                    <label style={{ fontSize: '0.72rem', fontWeight: 700, color: '#475569', display: 'block', marginBottom: '4px' }}>
                                        Nº Comprobante / Referencia
                                    </label>
                                    <input
                                        type="text"
                                        value={modalPagoForm.comprobante}
                                        onChange={e => setModalPagoForm(p => ({ ...p, comprobante: e.target.value }))}
                                        placeholder="Ej: TRANSF-99482 o Recibo N° 451"
                                        style={{
                                            width: '100%', padding: '8px 12px', borderRadius: '8px',
                                            border: '1px solid #CBD5E1', fontSize: '0.8rem',
                                            color: '#1E293B', boxSizing: 'border-box'
                                        }}
                                    />
                                </div>

                                <div>
                                    <label style={{ fontSize: '0.72rem', fontWeight: 700, color: '#475569', display: 'block', marginBottom: '4px' }}>
                                        Observaciones / Notas
                                    </label>
                                    <input
                                        type="text"
                                        value={modalPagoForm.observaciones}
                                        onChange={e => setModalPagoForm(p => ({ ...p, observaciones: e.target.value }))}
                                        placeholder="Ej: Entrega a cuenta realizada en administración"
                                        style={{
                                            width: '100%', padding: '8px 12px', borderRadius: '8px',
                                            border: '1px solid #CBD5E1', fontSize: '0.8rem',
                                            color: '#1E293B', boxSizing: 'border-box'
                                        }}
                                    />
                                </div>
                            </div>

                            {/* Footer Modal */}
                            <div style={{
                                padding: '14px 20px', background: '#F8FAFC', borderTop: '1px solid #E2E8F0',
                                display: 'flex', justify: 'flex-end', gap: '10px'
                            }}>
                                <button
                                    onClick={() => setShowModalPago(false)}
                                    style={{
                                        padding: '8px 16px', borderRadius: '8px', border: '1px solid #CBD5E1',
                                        background: '#fff', color: '#475569', fontSize: '0.8rem', fontWeight: 600,
                                        cursor: 'pointer'
                                    }}
                                >
                                    Cancelar
                                </button>
                                <button
                                    onClick={handleIngresarPagoModal}
                                    disabled={!modalPagoForm.monto || Number(modalPagoForm.monto) <= 0}
                                    style={{
                                        padding: '8px 20px', borderRadius: '8px', border: 'none',
                                        background: (modalPagoForm.monto && Number(modalPagoForm.monto) > 0)
                                            ? 'linear-gradient(135deg, #10B981, #059669)' : '#CBD5E1',
                                        color: '#fff', fontSize: '0.8rem', fontWeight: 800,
                                        cursor: (modalPagoForm.monto && Number(modalPagoForm.monto) > 0) ? 'pointer' : 'not-allowed',
                                        boxShadow: '0 2px 8px rgba(16,185,129,0.3)'
                                    }}
                                >
                                    Confirmar Pago
                                </button>
                            </div>
                        </div>
                    </div>
                )}

                <style>{`
                    @keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
                    @keyframes fadeIn { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: translateY(0); } }
                `}</style>
            </div>
        );
    }
}

// ─── ESTILOS ───
const st = {
    header: {
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        padding: '20px 24px', marginBottom: '16px',
        background: 'rgba(255,255,255,0.85)', backdropFilter: 'blur(12px)',
        borderRadius: '18px', border: '1px solid rgba(226,232,240,0.5)',
        boxShadow: '0 2px 16px rgba(0,0,0,0.04)',
    },
    headerLeft: { display: 'flex', alignItems: 'center', gap: '14px' },
    headerTitle: { margin: 0, fontSize: '1.2rem', fontWeight: 800, color: '#0D3B66', letterSpacing: '-0.3px' },
    headerSub: { fontSize: '0.78rem', color: '#64748B', fontWeight: 500 },
    iconBadge: {
        width: '44px', height: '44px', borderRadius: '14px',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        boxShadow: '0 4px 12px rgba(0,0,0,0.15)',
    },
    btnSmall: {
        display: 'inline-flex', alignItems: 'center', gap: '6px',
        padding: '8px 14px', borderRadius: '10px',
        border: '1px solid #E2E8F0', background: '#FAFBFC',
        fontSize: '0.78rem', fontWeight: 700, color: '#475569',
        cursor: 'pointer', transition: 'all 0.15s',
    },
    importResult: {
        display: 'flex', alignItems: 'center', gap: '10px',
        padding: '12px 16px', marginBottom: '16px',
        background: '#DCFCE7', borderRadius: '12px',
        border: '1px solid #BBF7D0', fontSize: '0.82rem', color: '#166534',
    },
    quickStats: {
        display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: '12px', marginBottom: '16px',
    },
    statCard: {
        display: 'flex', alignItems: 'center', gap: '12px',
        padding: '16px', borderRadius: '14px',
        background: 'rgba(255,255,255,0.85)', backdropFilter: 'blur(12px)',
        border: '1px solid rgba(226,232,240,0.5)',
        boxShadow: '0 2px 8px rgba(0,0,0,0.03)',
    },
    statValue: { display: 'block', fontSize: '1.1rem', fontWeight: 800, color: '#0D3B66' },
    statLabel: { display: 'block', fontSize: '0.68rem', color: '#94A3B8', fontWeight: 500 },
    metricasPanel: {
        marginBottom: '16px', padding: '20px',
        background: 'rgba(255,255,255,0.85)', borderRadius: '16px',
        border: '1px solid rgba(226,232,240,0.5)',
        animation: 'fadeIn 0.3s ease-out',
    },
    metricaCard: {
        padding: '16px', borderRadius: '14px',
        background: '#FAFBFC', border: '1px solid #E2E8F0',
    },
    metricaTitle: {
        display: 'flex', alignItems: 'center', gap: '6px',
        margin: '0 0 12px', fontSize: '0.88rem', fontWeight: 700, color: '#0D3B66',
    },
    topRow: {
        display: 'flex', alignItems: 'center', gap: '10px',
        padding: '8px 10px', borderRadius: '10px', marginBottom: '4px',
        cursor: 'pointer', transition: 'all 0.15s',
    },
    topRank: {
        width: '26px', height: '26px', borderRadius: '8px',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        fontSize: '0.75rem', fontWeight: 800,
    },
    topName: { display: 'block', fontSize: '0.8rem', fontWeight: 700, color: '#0D3B66', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
    topNhc: { display: 'block', fontSize: '0.65rem', color: '#94A3B8' },
    topAmount: { fontSize: '0.82rem', fontWeight: 800, color: '#D97706', whiteSpace: 'nowrap' },
    catRow: { display: 'flex', alignItems: 'center', gap: '8px', padding: '6px 0' },
    catDot: { fontSize: '0.9rem', width: '24px', textAlign: 'center' },
    filters: {
        display: 'flex', flexDirection: 'column', gap: '10px',
        padding: '16px', marginBottom: '16px',
        background: 'rgba(255,255,255,0.85)', borderRadius: '14px',
        border: '1px solid rgba(226,232,240,0.5)',
    },
    searchWrap: {
        display: 'flex', alignItems: 'center', gap: '10px',
        padding: '10px 14px', borderRadius: '12px',
        background: '#FAFBFC', border: '1.5px solid #E2E8F0',
    },
    searchInput: {
        flex: 1, border: 'none', background: 'none', outline: 'none',
        fontSize: '0.88rem', color: '#0D3B66', fontWeight: 500,
    },
    clearBtn: { background: 'none', border: 'none', cursor: 'pointer', color: '#94A3B8', padding: '2px' },
    filterBtns: { display: 'flex', gap: '6px', flexWrap: 'wrap' },
    filterBtn: {
        padding: '6px 12px', borderRadius: '20px',
        border: '1.5px solid #E2E8F0', background: '#FAFBFC',
        fontSize: '0.75rem', fontWeight: 600, color: '#64748B',
        cursor: 'pointer', transition: 'all 0.15s',
    },
    filterBtnActive: {
        background: '#EFF6FF', borderColor: '#93C5FD', color: '#2563EB',
    },
    emptyState: {
        textAlign: 'center', padding: '80px 20px',
        background: 'rgba(255,255,255,0.85)', borderRadius: '16px',
        border: '1px solid rgba(226,232,240,0.5)',
    },
    tableWrap: {
        background: 'rgba(255,255,255,0.9)', borderRadius: '16px',
        border: '1px solid rgba(226,232,240,0.5)', overflow: 'hidden',
        boxShadow: '0 2px 16px rgba(0,0,0,0.03)',
    },
    table: { width: '100%', borderCollapse: 'collapse' },
    th: {
        padding: '12px 16px', textAlign: 'left',
        fontSize: '0.68rem', fontWeight: 700, color: '#64748B',
        textTransform: 'uppercase', letterSpacing: '0.05em',
        borderBottom: '1px solid #E2E8F0', background: '#FAFBFC',
    },
    tr: {
        cursor: 'pointer', transition: 'background 0.15s',
        borderBottom: '1px solid #F1F5F9',
    },
    td: { padding: '12px 16px', fontSize: '0.82rem' },
    // Detail styles
    backBtn: {
        display: 'inline-flex', alignItems: 'center', gap: '8px',
        padding: '10px 16px', marginBottom: '16px',
        borderRadius: '12px', border: '1.5px solid #E2E8F0', background: '#FAFBFC',
        fontSize: '0.85rem', fontWeight: 700, color: '#475569',
        cursor: 'pointer', transition: 'all 0.15s',
    },
    detailHeader: {
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        padding: '24px', borderRadius: '18px',
        background: 'rgba(255,255,255,0.9)', backdropFilter: 'blur(12px)',
        border: '2px solid', boxShadow: '0 4px 20px rgba(0,0,0,0.04)',
    },
    card: {
        padding: '16px', borderRadius: '14px',
        background: 'rgba(255,255,255,0.9)', border: '1px solid #E2E8F0',
        boxShadow: '0 2px 8px rgba(0,0,0,0.03)',
    },
    cardTitle: {
        display: 'flex', alignItems: 'center', gap: '6px',
        margin: '0 0 12px', fontSize: '0.88rem', fontWeight: 700, color: '#0D3B66',
    },
    input: {
        padding: '10px 14px', borderRadius: '10px',
        border: '1.5px solid #E2E8F0', background: '#FAFBFC',
        fontSize: '0.88rem', fontWeight: 600, color: '#0D3B66',
        outline: 'none', transition: 'all 0.15s',
    },
    trackingCell: {
        padding: '10px', borderRadius: '10px',
        background: '#F8FAFC', border: '1px solid #E2E8F0',
    },
    trackingLabel: { display: 'block', fontSize: '0.68rem', color: '#94A3B8', fontWeight: 500, marginBottom: '2px' },
    trackingValue: { display: 'block', fontSize: '0.82rem', fontWeight: 700, color: '#0D3B66' },
    facturaRow: {
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        padding: '10px 12px', borderRadius: '10px', marginBottom: '4px',
        background: '#FAFBFC', border: '1px solid #F1F5F9',
    },
    salusWarning: {
        display: 'flex', gap: '10px', padding: '14px 16px',
        background: '#FEF3C7', borderRadius: '12px',
        border: '1px solid #FDE68A',
    },
    timelineItem: {
        display: 'flex', gap: '10px', padding: '10px 0',
        borderBottom: '1px solid #F1F5F9',
    },
    timelineIcon: { fontSize: '1rem', width: '28px', textAlign: 'center', flexShrink: 0 },
    kpiRow: {
        display: 'flex', alignItems: 'center', gap: '12px',
        padding: '10px 0', borderBottom: '1px solid #F1F5F9',
        marginBottom: '4px',
    },
    kpiLabel: { display: 'block', fontSize: '0.82rem', fontWeight: 600, color: '#0D3B66' },
    kpiSub: { display: 'block', fontSize: '0.68rem', color: '#94A3B8' },
    kpiValue: { fontSize: '0.9rem', fontWeight: 800, color: '#0D3B66' },
};
