import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
    Package, ShoppingCart, Activity, AlertTriangle, TrendingUp, Building2,
    Layers, Search, Download, RefreshCw, Calendar, Filter, ArrowUpRight,
    CheckCircle2, Clock, ShieldAlert, BarChart3, FileSpreadsheet, Boxes,
    Truck, ClipboardList, ChevronDown, ChevronUp, ChevronRight, FolderTree
} from 'lucide-react';
import {
    ResponsiveContainer, ComposedChart, Bar, Line, XAxis, YAxis,
    CartesianGrid, Tooltip, Legend, BarChart, Cell, ReferenceLine
} from 'recharts';
import * as XLSX from 'xlsx';
import { supabase } from '../../lib/supabase';
import { CapsulaBalance3D, AnilloToroidal3D } from './GobernanzaCharts3D';
import { GobernanzaBarraPulso, GobernanzaFlujoAnimado } from './GobernanzaPulseKit';
import ComprasConsumoUpcTab from './ComprasConsumoUpcTab';

const MESES_CORTO = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sept', 'oct', 'nov', 'dic'];

const TABS = [
    { id: 'resumen', label: 'Resumen Integrado', icon: Layers },
    { id: 'consumo_upc', label: 'Consumo UPC (Informes)', icon: ClipboardList },
    { id: 'sectores', label: 'Derivaciones y Pedidos por Sector', icon: Truck },
    { id: 'compras', label: 'Compras y Proveedores', icon: ShoppingCart },
    { id: 'consumo', label: 'Consumo por Servicio', icon: Activity },
    { id: 'stock', label: 'Stock y Reposición', icon: Boxes },
    { id: 'auditoria', label: 'Auditoría (REG & Lotes)', icon: ShieldAlert },
    { id: 'explorador', label: 'Explorador & Excel', icon: FileSpreadsheet },
];

const ESTADO_META = {
    QUIEBRE: { label: 'Quiebre (Stock 0)', color: '#B91C1C', bg: '#FEE2E2', border: '#FCA5A5' },
    CRITICO: { label: 'Crítico (< 7d)', color: '#C2410C', bg: '#FFEDD5', border: '#FDBA74' },
    REPONER: { label: 'Reponer (< 15d)', color: '#B45309', bg: '#FEF3C7', border: '#FDE68A' },
    OPTIMO: { label: 'Óptimo', color: '#047857', bg: '#ECFDF5', border: '#A7F3D0' },
    SOBRESTOCK: { label: 'Sobrestock (> 90d)', color: '#1D4ED8', bg: '#EFF6FF', border: '#BFDBFE' },
    SIN_MOVIMIENTO: { label: 'Sin Movimiento 90d', color: '#475569', bg: '#F1F5F9', border: '#CBD5E1' },
};

function fmtARS(n, compact = false) {
    if (n === null || n === undefined || isNaN(n)) return '—';
    const num = Number(n);
    if (compact) {
        if (Math.abs(num) >= 1e9) return `$${(num / 1e9).toFixed(2)}B`;
        if (Math.abs(num) >= 1e6) return `$${(num / 1e6).toFixed(1)}M`;
        if (Math.abs(num) >= 1e3) return `$${(num / 1e3).toFixed(0)}k`;
    }
    return num.toLocaleString('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 });
}

function fmtNum(n, dec = 0) {
    if (n === null || n === undefined || isNaN(n)) return '—';
    return Number(n).toLocaleString('es-AR', { minimumFractionDigits: dec, maximumFractionDigits: dec });
}

function dateToYM(str) {
    if (!str) return 202611;
    const [y, m] = String(str).slice(0, 7).split('-').map(Number);
    return (y || 2026) * 100 + (m || 1);
}

export default function ComprasConsumoStockDashboard({
    fechaDesde,
    fechaHasta,
    datePresetMode = 'este_mes',
    addToast,
    currentTab,
    onTabChange
}) {
    const effectiveDesde = useMemo(() => {
        if (fechaDesde) return fechaDesde;
        const now = new Date();
        return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
    }, [fechaDesde]);

    const effectiveHasta = useMemo(() => {
        if (fechaHasta) return fechaHasta;
        const now = new Date();
        const last = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
        return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(last).padStart(2, '0')}`;
    }, [fechaHasta]);

    const desdeYM = useMemo(() => dateToYM(effectiveDesde), [effectiveDesde]);
    const hastaYM = useMemo(() => dateToYM(effectiveHasta), [effectiveHasta]);

    // UI States sincronizados con URL
    const [activeTab, setActiveTab] = useState(() => currentTab || 'resumen');
    const [soloClinicos, setSoloClinicos] = useState(true); // Por defecto Clínicos + Central (Farmacia/Compras)
    const [filterAlmacen, setFilterAlmacen] = useState('TODOS');
    const [filterSeccion, setFilterSeccion] = useState('TODAS');
    const [filterFamilia, setFilterFamilia] = useState('TODAS');
    const [comprasSearch, setComprasSearch] = useState('');
    const [comprasViewMode, setComprasViewMode] = useState('familias'); // 'familias' | 'articulos'
    const [expandedComprasFamilias, setExpandedComprasFamilias] = useState(() => new Set());
    const [sectorViewMode, setSectorViewMode] = useState('familias'); // 'familias' | 'articulos'
    const [expandedSectorFamilias, setExpandedSectorFamilias] = useState(() => new Set());
    const [stockViewMode, setStockViewMode] = useState('familias'); // 'familias' | 'articulos'
    const [expandedStockFamilias, setExpandedStockFamilias] = useState(() => new Set());
    const [filterEstadoStock, setFilterEstadoStock] = useState('TODOS');
    const [searchTerm, setSearchTerm] = useState('');
    const [loading, setLoading] = useState(true);

    const toggleSetItem = (setter, key) => {
        setter(prev => {
            const next = new Set(prev);
            if (next.has(key)) next.delete(key);
            else next.add(key);
            return next;
        });
    };

    useEffect(() => {
        if (currentTab && currentTab !== activeTab) {
            setActiveTab(currentTab);
        }
    }, [currentTab]);

    const handleSelectTab = (t) => {
        setActiveTab(t);
        if (onTabChange) onTabChange(t);
    };

    // Datasets
    const [mensualRows, setMensualRows] = useState([]);
    const [stockRows, setStockRows] = useState([]);
    const [proveedoresRows, setProveedoresRows] = useState([]);
    const [articulosComprasRows, setArticulosComprasRows] = useState([]);
    const [familiasComprasRows, setFamiliasComprasRows] = useState([]);

    // Derivaciones y Pedidos por Sector
    const [derivacionesMensual, setDerivacionesMensual] = useState([]);
    const [selectedSectorDeriv, setSelectedSectorDeriv] = useState('TODOS');
    const [sectorSearch, setSectorSearch] = useState('');
    const [sectorArticulos, setSectorArticulos] = useState([]);
    const [loadingSectorArt, setLoadingSectorArt] = useState(false);
    const [pedidosInternos, setPedidosInternos] = useState([]);
    const [pedidoEstadoFilter, setPedidoEstadoFilter] = useState('TODOS'); // 'TODOS' | 'PENDIENTE' | 'SERVIDO'
    const [expandedPedidoId, setExpandedPedidoId] = useState(null);

    const loadAllData = useCallback(async () => {
        setLoading(true);
        try {
            // 1. Mensual agg (compacto, ~1500 filas)
            let allMensual = [];
            let from = 0;
            while (true) {
                const { data, error } = await supabase
                    .from('gob_ccs_mensual_agg')
                    .select('*')
                    .order('ym', { ascending: true })
                    .range(from, from + 999);
                if (error) throw error;
                if (!data || data.length === 0) break;
                allMensual = allMensual.concat(data);
                if (data.length < 1000) break;
                from += 1000;
            }
            setMensualRows(allMensual);

            // 2. Stock actual (paginado)
            let allStock = [];
            from = 0;
            while (true) {
                const { data, error } = await supabase
                    .from('gob_ccs_stock_actual')
                    .select('*')
                    .order('valor_stock', { ascending: false })
                    .range(from, from + 999);
                if (error) throw error;
                if (!data || data.length === 0) break;
                allStock = allStock.concat(data);
                if (data.length < 1000 || allStock.length >= 15000) break;
                from += 1000;
            }
            setStockRows(allStock);

            // 3. Derivaciones y Pedidos por Sector (mensual ~1000 filas + pedidos individuales del período Telar)
            let allDer = [];
            from = 0;
            while (true) {
                const { data, error } = await supabase
                    .from('gob_ccs_sectores_derivaciones_mensual')
                    .select('*')
                    .order('ym', { ascending: true })
                    .range(from, from + 999);
                if (error) throw error;
                if (!data || data.length === 0) break;
                allDer = allDer.concat(data);
                if (data.length < 1000) break;
                from += 1000;
            }
            setDerivacionesMensual(allDer);

            const desdeIso = `${effectiveDesde}T00:00:00-03:00`;
            const hastaIso = `${effectiveHasta}T23:59:59-03:00`;
            const { data: pedData } = await supabase
                .from('gob_ccs_pedidos_internos')
                .select('*')
                .gte('fecha', desdeIso)
                .lte('fecha', hastaIso)
                .order('fecha', { ascending: false })
                .limit(1000);
            setPedidosInternos(pedData || []);

            // 4. RPCs de Proveedores, Familias y Curva ABC / Inflación para el período Telar
            const [provRes, artRes, famRes] = await Promise.all([
                supabase.rpc('get_gob_ccs_proveedores', {
                    p_desde_ym: desdeYM,
                    p_hasta_ym: hastaYM,
                    p_solo_clinicos: soloClinicos,
                    p_familia: filterFamilia === 'TODAS' ? null : filterFamilia,
                    p_seccion: filterSeccion === 'TODAS' ? null : filterSeccion,
                }),
                supabase.rpc('get_gob_ccs_articulos_compras', {
                    p_desde_ym: desdeYM,
                    p_hasta_ym: hastaYM,
                    p_solo_clinicos: soloClinicos,
                    p_familia: filterFamilia === 'TODAS' ? null : filterFamilia,
                    p_seccion: filterSeccion === 'TODAS' ? null : filterSeccion,
                }),
                supabase.rpc('get_gob_ccs_familias_compras', {
                    p_desde_ym: desdeYM,
                    p_hasta_ym: hastaYM,
                    p_solo_clinicos: soloClinicos,
                }),
            ]);
            if (!provRes.error) setProveedoresRows(provRes.data || []);
            if (!artRes.error) setArticulosComprasRows(artRes.data || []);
            if (!famRes.error) setFamiliasComprasRows(famRes.data || []);
        } catch (err) {
            console.error('[ComprasConsumoStockDashboard] Error:', err);
            addToast?.('Error al cargar datos de Compras, Consumo y Stock', 'error');
        } finally {
            setLoading(false);
        }
    }, [desdeYM, hastaYM, effectiveDesde, effectiveHasta, soloClinicos, filterFamilia, filterSeccion, addToast]);

    useEffect(() => { loadAllData(); }, [loadAllData]);

    // Cargar detalle de artículos derivados/pedidos al cambiar el sector seleccionado, familia o el período del Telar
    useEffect(() => {
        let cancelled = false;
        async function fetchSectorArt() {
            setLoadingSectorArt(true);
            try {
                const { data, error } = await supabase.rpc('get_gob_ccs_derivaciones_articulos', {
                    p_desde_ym: desdeYM,
                    p_hasta_ym: hastaYM,
                    p_sector: selectedSectorDeriv === 'TODOS' ? null : selectedSectorDeriv,
                    p_familia: filterFamilia === 'TODAS' ? null : filterFamilia,
                    p_seccion: filterSeccion === 'TODAS' ? null : filterSeccion,
                });
                if (!cancelled && !error) setSectorArticulos(data || []);
            } finally {
                if (!cancelled) setLoadingSectorArt(false);
            }
        }
        fetchSectorArt();
        return () => { cancelled = true; };
    }, [desdeYM, hastaYM, selectedSectorDeriv, filterFamilia, filterSeccion]);

    // Resumen de Derivaciones y Pedidos por Sector en el período activo del Telar (SIEMPRE incluye TODOS los sectores, ej. Contact Center)
    const resumenSectoresPeriodo = useMemo(() => {
        const bySec = new Map();
        for (const r of derivacionesMensual) {
            if (r.ym < desdeYM || r.ym > hastaYM) continue;
            let b = bySec.get(r.sector);
            if (!b) {
                b = {
                    sector: r.sector,
                    grupo: r.grupo_almacen,
                    pedidosCount: 0,
                    pedidosServidos: 0,
                    pedidosPendientes: 0,
                    unidadesPedidas: 0,
                    traspasosRecibidos: 0,
                    unidadesDerivadas: 0,
                    articulosDerivadosMax: 0,
                    importeDerivado: 0,
                    leadTimeSum: 0,
                    leadTimeCnt: 0,
                };
                bySec.set(r.sector, b);
            }
            b.pedidosCount += Number(r.pedidos_count || 0);
            b.pedidosServidos += Number(r.pedidos_servidos || 0);
            b.pedidosPendientes += Number(r.pedidos_pendientes || 0);
            b.unidadesPedidas += Number(r.unidades_pedidas || 0);
            b.traspasosRecibidos += Number(r.traspasos_recibidos || 0);
            b.unidadesDerivadas += Number(r.unidades_derivadas || 0);
            b.articulosDerivadosMax = Math.max(b.articulosDerivadosMax, Number(r.articulos_derivados_unicos || 0));
            b.importeDerivado += Number(r.importe_derivado || 0);
            if (r.lead_time_prom_hs !== null && r.lead_time_prom_hs !== undefined) {
                b.leadTimeSum += Number(r.lead_time_prom_hs);
                b.leadTimeCnt += 1;
            }
        }
        const q = sectorSearch.trim().toLowerCase();
        return Array.from(bySec.values())
            .filter(s => !q || s.sector.toLowerCase().includes(q) || s.grupo.toLowerCase().includes(q))
            .map(s => ({
                ...s,
                leadTimeProm: s.leadTimeCnt > 0 ? Math.round((s.leadTimeSum / s.leadTimeCnt) * 10) / 10 : null,
                cumplimientoPct: s.unidadesPedidas > 0 ? Math.min(200, Math.round((s.unidadesDerivadas / s.unidadesPedidas) * 1000) / 10) : null,
            }))
            .sort((a, b) => b.unidadesDerivadas - a.unidadesDerivadas || b.pedidosCount - a.pedidosCount);
    }, [derivacionesMensual, desdeYM, hastaYM, sectorSearch]);

    const pedidosFiltrados = useMemo(() => {
        return pedidosInternos.filter(p => {
            if (selectedSectorDeriv !== 'TODOS' && p.sector !== selectedSectorDeriv) return false;
            if (pedidoEstadoFilter !== 'TODOS' && p.estado !== pedidoEstadoFilter) return false;
            return true;
        });
    }, [pedidosInternos, selectedSectorDeriv, pedidoEstadoFilter]);

    const handleExportSectorExcel = () => {
        try {
            const rows = sectorArticulos.map(a => ({
                'Período Telar': `${effectiveDesde} a ${effectiveHasta}`,
                'Sector': selectedSectorDeriv === 'TODOS' ? 'TODOS LOS SECTORES' : selectedSectorDeriv,
                'Sección': a.seccion || 'Sin clasificar',
                'Familia': a.familia || 'Sin clasificar',
                'Subfamilia': a.subfamilia || 'Sin clasificar',
                'Artículo': a.articulo,
                'Cant. Pedidos': a.pedidos_count,
                'Unidades Pedidas': a.unidades_pedidas,
                'Traspasos Recibidos': a.traspasos_count,
                'Unidades Derivadas': a.unidades_derivadas,
                'Importe Derivado ($)': a.importe_derivado,
            }));
            const byFam = new Map();
            for (const a of sectorArticulos) {
                const fam = a.familia || 'Sin clasificar';
                let b = byFam.get(fam);
                if (!b) {
                    b = { 'Familia': fam, 'Sección': a.seccion || 'Sin clasificar', 'Artículos': 0, 'Unidades Pedidas': 0, 'Unidades Derivadas': 0, 'Importe Derivado ($)': 0 };
                    byFam.set(fam, b);
                }
                b['Artículos'] += 1;
                b['Unidades Pedidas'] += Number(a.unidades_pedidas || 0);
                b['Unidades Derivadas'] += Number(a.unidades_derivadas || 0);
                b['Importe Derivado ($)'] = Math.round((b['Importe Derivado ($)'] + Number(a.importe_derivado || 0)) * 100) / 100;
            }
            const famSheetRows = Array.from(byFam.values()).sort((x, y) => y['Importe Derivado ($)'] - x['Importe Derivado ($)']);
            const wb = XLSX.utils.book_new();
            XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(famSheetRows), 'Por Familia');
            XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'Detalle Artículos');
            const safeName = (selectedSectorDeriv || 'TODOS').replace(/[^a-zA-Z0-9_-]/g, '_');
            XLSX.writeFile(wb, `Derivaciones_${safeName}_${effectiveDesde}_a_${effectiveHasta}.xlsx`);
            addToast?.(`Excel exportado por Familia (${famSheetRows.length} familias · ${rows.length} artículos)`, 'success');
        } catch (err) {
            addToast?.('Error al exportar Excel del sector', 'error');
        }
    };

    // ─── CATÁLOGO DINÁMICO DE SECCIONES Y FAMILIAS SALUS ───
    const seccionesUnicas = useMemo(() => {
        const set = new Set();
        familiasComprasRows.forEach(r => { if (r.seccion) set.add(r.seccion); });
        stockRows.forEach(r => {
            if (soloClinicos && r.grupo_almacen === 'SOPORTE') return;
            if (r.seccion) set.add(r.seccion);
        });
        return Array.from(set).sort((a, b) => a.localeCompare(b, 'es'));
    }, [familiasComprasRows, stockRows, soloClinicos]);

    const familiasUnicas = useMemo(() => {
        const set = new Set();
        familiasComprasRows.forEach(r => {
            if (filterSeccion !== 'TODAS' && r.seccion !== filterSeccion) return;
            if (r.familia) set.add(r.familia);
        });
        stockRows.forEach(r => {
            if (soloClinicos && r.grupo_almacen === 'SOPORTE') return;
            if (filterSeccion !== 'TODAS' && r.seccion !== filterSeccion) return;
            if (r.familia) set.add(r.familia);
        });
        return Array.from(set).sort((a, b) => a.localeCompare(b, 'es'));
    }, [familiasComprasRows, stockRows, soloClinicos, filterSeccion]);

    // ─── FILTRO DE ALCANCE (CLÍNICOS/FARMACIA VS TODOS + SECCIÓN / FAMILIA) ───
    const scopedMensual = useMemo(() => {
        return mensualRows.filter(r => {
            if (soloClinicos && r.grupo_almacen === 'SOPORTE') return false;
            if (filterAlmacen !== 'TODOS' && r.almacen !== filterAlmacen) return false;
            return true;
        });
    }, [mensualRows, soloClinicos, filterAlmacen]);

    const scopedStock = useMemo(() => {
        return stockRows.filter(r => {
            if (soloClinicos && r.grupo_almacen === 'SOPORTE') return false;
            if (filterAlmacen !== 'TODOS' && r.almacen !== filterAlmacen) return false;
            if (filterSeccion !== 'TODAS' && (r.seccion || 'Sin clasificar') !== filterSeccion) return false;
            if (filterFamilia !== 'TODAS' && (r.familia || 'Sin clasificar') !== filterFamilia) return false;
            return true;
        });
    }, [stockRows, soloClinicos, filterAlmacen, filterSeccion, filterFamilia]);

    const almacenesUnicos = useMemo(() => {
        const set = new Set();
        mensualRows.forEach(r => {
            if (!soloClinicos || r.grupo_almacen !== 'SOPORTE') set.add(r.almacen);
        });
        return Array.from(set).sort();
    }, [mensualRows, soloClinicos]);

    // ─── KPIs DEL PERÍODO TELAR ───
    const kpis = useMemo(() => {
        const enPeriodo = scopedMensual.filter(r => r.ym >= desdeYM && r.ym <= hastaYM);
        let comprasImp = 0, comprasRem = 0, consumoImp = 0, consumoUnid = 0, traspImp = 0, regPos = 0, regNeg = 0, regNetoImp = 0;
        for (const r of enPeriodo) {
            comprasImp += Number(r.compras_importe || 0);
            comprasRem += Number(r.compras_remitos || 0);
            consumoImp += Number(r.consumo_importe || 0);
            consumoUnid += Number(r.consumo_unidades || 0);
            traspImp += Number(r.traspasos_importe || 0);
            regPos += Number(r.reg_positivas || 0);
            regNeg += Number(r.reg_negativas || 0);
            regNetoImp += Number(r.reg_importe_neto || 0);
        }

        let valorStock = 0, quiebres = 0, criticos = 0, reponer = 0, sobrestock = 0, vencidosTotal = 0;
        let sumCob = 0, cntCob = 0;
        const skusConStock = new Set();
        for (const s of scopedStock) {
            valorStock += Number(s.valor_stock || 0);
            if (s.stock_actual > 0) skusConStock.add(s.id_articulo);
            if (s.estado_stock === 'QUIEBRE') quiebres++;
            else if (s.estado_stock === 'CRITICO') criticos++;
            else if (s.estado_stock === 'REPONER') reponer++;
            else if (s.estado_stock === 'SOBRESTOCK') sobrestock++;
            vencidosTotal += Number(s.lotes_vencidos || 0);
            if (s.dias_cobertura !== null && s.dias_cobertura > 0 && s.dias_cobertura < 365) {
                sumCob += Number(s.dias_cobertura);
                cntCob++;
            }
        }

        const ratioCC = consumoImp > 0 ? (comprasImp / consumoImp) : null;
        return {
            comprasImp,
            comprasRem,
            consumoImp,
            consumoUnid,
            traspImp,
            regPos,
            regNeg,
            regNetoImp,
            valorStock,
            skusConStock: skusConStock.size,
            quiebres,
            criticos,
            reponer,
            sobrestock,
            vencidosTotal,
            coberturaProm: cntCob > 0 ? Math.round(sumCob / cntCob) : null,
            ratioCC,
            proveedoresActivos: proveedoresRows.length,
        };
    }, [scopedMensual, scopedStock, desdeYM, hastaYM, proveedoresRows]);

    // Sincronizar contexto para Beto IA
    useEffect(() => {
        if (typeof window !== 'undefined') {
            window.__ccs_active_context = {
                sectorId: 'COMPRAS_STOCK',
                periodo: `${effectiveDesde} a ${effectiveHasta}`,
                alcance: soloClinicos ? 'Clínicos y Farmacia' : 'Todos los Almacenes',
                comprasImporteARS: Math.round(kpis.comprasImp),
                consumoImporteARS: Math.round(kpis.consumoImp),
                stockValorizadoARS: Math.round(kpis.valorStock),
                quiebresStock: kpis.quiebres,
                criticosMenor7Dias: kpis.criticos,
            };
        }
    }, [effectiveDesde, effectiveHasta, soloClinicos, kpis]);

    // ─── SERIE MENSUAL 2024-2026 COMPRAS VS CONSUMO ───
    const serieMensual = useMemo(() => {
        const byYM = new Map();
        for (const r of scopedMensual) {
            let b = byYM.get(r.ym);
            if (!b) {
                b = {
                    ym: r.ym,
                    label: `${MESES_CORTO[r.mes - 1]} ${String(r.anio).slice(2)}`,
                    compras: 0,
                    consumo: 0,
                    traspasos: 0,
                    regNeto: 0,
                };
                byYM.set(r.ym, b);
            }
            b.compras += Number(r.compras_importe || 0);
            b.consumo += Number(r.consumo_importe || 0);
            b.traspasos += Number(r.traspasos_importe || 0);
            b.regNeto += Number(r.reg_importe_neto || 0);
        }
        return Array.from(byYM.values())
            .sort((a, b) => a.ym - b.ym)
            .map(x => ({
                ...x,
                comprasM: Math.round(x.compras / 1e5) / 10, // en millones ARS (1 decimal)
                consumoM: Math.round(x.consumo / 1e5) / 10,
            }));
    }, [scopedMensual]);

    // ─── RANKING POR ALMACÉN (PERÍODO TELAR) ───
    const rankingAlmacenes = useMemo(() => {
        const byAlm = new Map();
        for (const r of scopedMensual) {
            if (r.ym < desdeYM || r.ym > hastaYM) continue;
            let b = byAlm.get(r.almacen);
            if (!b) {
                b = {
                    almacen: r.almacen,
                    grupo: r.grupo_almacen,
                    comprasImp: 0,
                    consumoImp: 0,
                    consumoUnid: 0,
                    traspImp: 0,
                    regPos: 0,
                    regNeg: 0,
                    regNetoImp: 0,
                    valorStock: 0,
                    quiebres: 0,
                };
                byAlm.set(r.almacen, b);
            }
            b.comprasImp += Number(r.compras_importe || 0);
            b.consumoImp += Number(r.consumo_importe || 0);
            b.consumoUnid += Number(r.consumo_unidades || 0);
            b.traspImp += Number(r.traspasos_importe || 0);
            b.regPos += Number(r.reg_positivas || 0);
            b.regNeg += Number(r.reg_negativas || 0);
            b.regNetoImp += Number(r.reg_importe_neto || 0);
        }
        for (const s of scopedStock) {
            let b = byAlm.get(s.almacen);
            if (!b) {
                b = { almacen: s.almacen, grupo: s.grupo_almacen, comprasImp: 0, consumoImp: 0, consumoUnid: 0, traspImp: 0, regPos: 0, regNeg: 0, regNetoImp: 0, valorStock: 0, quiebres: 0 };
                byAlm.set(s.almacen, b);
            }
            b.valorStock += Number(s.valor_stock || 0);
            if (s.estado_stock === 'QUIEBRE' || s.estado_stock === 'CRITICO') b.quiebres++;
        }
        return Array.from(byAlm.values()).sort((a, b) => b.consumoImp - a.consumoImp);
    }, [scopedMensual, scopedStock, desdeYM, hastaYM]);

    // ─── RANKING EJECUTIVO POR FAMILIA SALUS (COMPRAS + STOCK + ALERTAS) ───
    const rankingFamilias = useMemo(() => {
        const byFam = new Map();
        const ensure = (famName, secName = 'Sin clasificar') => {
            const key = famName || 'Sin clasificar';
            let b = byFam.get(key);
            if (!b) {
                b = {
                    familia: key,
                    seccion: secName || 'Sin clasificar',
                    subfamiliasSet: new Set(),
                    skusCompras: 0,
                    remitos: 0,
                    unidadesCompradas: 0,
                    comprasImp: 0,
                    skusStockSet: new Set(),
                    valorStock: 0,
                    consumo30dImp: 0,
                    quiebres: 0,
                    reponer: 0,
                    subfamiliasList: [],
                };
                byFam.set(key, b);
            }
            return b;
        };

        for (const f of familiasComprasRows) {
            if (filterSeccion !== 'TODAS' && f.seccion !== filterSeccion) continue;
            if (filterFamilia !== 'TODAS' && f.familia !== filterFamilia) continue;
            const b = ensure(f.familia, f.seccion);
            if (f.subfamilia) b.subfamiliasSet.add(f.subfamilia);
            b.skusCompras += Number(f.articulos_unicos || 0);
            b.remitos += Number(f.remitos || 0);
            b.unidadesCompradas += Number(f.unidades || 0);
            b.comprasImp += Number(f.importe_total || 0);
            b.subfamiliasList.push({
                subfamilia: f.subfamilia || 'Sin clasificar',
                articulos: Number(f.articulos_unicos || 0),
                unidades: Number(f.unidades || 0),
                importe: Number(f.importe_total || 0),
            });
        }

        for (const s of scopedStock) {
            const b = ensure(s.familia || 'Sin clasificar', s.seccion || 'Sin clasificar');
            if (s.subfamilia) b.subfamiliasSet.add(s.subfamilia);
            if (s.stock_actual > 0) b.skusStockSet.add(s.id_articulo);
            b.valorStock += Number(s.valor_stock || 0);
            b.consumo30dImp += Number(s.consumo_30d || 0) * Number(s.ultimo_precio_compra || 0);
            if (s.estado_stock === 'QUIEBRE' || s.estado_stock === 'CRITICO') b.quiebres += 1;
            else if (s.estado_stock === 'REPONER') b.reponer += 1;
        }

        return Array.from(byFam.values())
            .map(b => ({
                ...b,
                subfamiliasCount: b.subfamiliasSet.size,
                skusStock: b.skusStockSet.size,
                subfamiliasList: b.subfamiliasList.sort((x, y) => y.importe - x.importe),
            }))
            .sort((a, b) => (b.comprasImp - a.comprasImp) || (b.valorStock - a.valorStock));
    }, [familiasComprasRows, scopedStock, filterSeccion, filterFamilia]);

    const sectorPorFamilia = useMemo(() => {
        const map = new Map();
        for (const a of sectorArticulos) {
            const fam = a.familia || 'Sin clasificar';
            let g = map.get(fam);
            if (!g) {
                g = {
                    familia: fam,
                    seccion: a.seccion || 'Sin clasificar',
                    articulosCount: 0,
                    unidadesPedidas: 0,
                    unidadesDerivadas: 0,
                    importeDerivado: 0,
                    items: [],
                };
                map.set(fam, g);
            }
            g.articulosCount += 1;
            g.unidadesPedidas += Number(a.unidades_pedidas || 0);
            g.unidadesDerivadas += Number(a.unidades_derivadas || 0);
            g.importeDerivado += Number(a.importe_derivado || 0);
            g.items.push(a);
        }
        return Array.from(map.values()).sort((x, y) => y.importeDerivado - x.importeDerivado || y.unidadesDerivadas - x.unidadesDerivadas);
    }, [sectorArticulos]);

    // ─── TABLA FILTRADA DE STOCK Y REPOSICIÓN ───
    const stockFiltrado = useMemo(() => {
        const q = searchTerm.trim().toLowerCase();
        return scopedStock.filter(s => {
            if (filterEstadoStock !== 'TODOS' && s.estado_stock !== filterEstadoStock) return false;
            if (q) {
                const hay = `${s.articulo} ${s.codigo || ''} ${s.almacen} ${s.familia || ''} ${s.subfamilia || ''} ${s.seccion || ''}`.toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });
    }, [scopedStock, filterEstadoStock, searchTerm]);

    const stockPorFamilia = useMemo(() => {
        const map = new Map();
        for (const s of stockFiltrado) {
            const fam = s.familia || 'Sin clasificar';
            let g = map.get(fam);
            if (!g) {
                g = {
                    familia: fam,
                    seccion: s.seccion || 'Sin clasificar',
                    itemsCount: 0,
                    quiebres: 0,
                    reponer: 0,
                    sugerenciaTotal: 0,
                    valorStock: 0,
                    items: [],
                };
                map.set(fam, g);
            }
            g.itemsCount += 1;
            if (s.estado_stock === 'QUIEBRE' || s.estado_stock === 'CRITICO') g.quiebres += 1;
            else if (s.estado_stock === 'REPONER') g.reponer += 1;
            g.sugerenciaTotal += Number(s.sugerencia_compra || 0);
            g.valorStock += Number(s.valor_stock || 0);
            g.items.push(s);
        }
        return Array.from(map.values()).sort((a, b) => b.valorStock - a.valorStock || b.quiebres - a.quiebres);
    }, [stockFiltrado]);

    // ─── EXPORTAR EXCEL (REPOSICIÓN O INVENTARIO COMPLETO AGRUPADO POR FAMILIA) ───
    const handleExportExcel = (onlyReponer = false) => {
        try {
            const source = onlyReponer
                ? scopedStock.filter(s => s.sugerencia_compra > 0 || s.estado_stock === 'QUIEBRE' || s.estado_stock === 'CRITICO')
                : stockFiltrado;
            const rows = source.map(s => ({
                'Sección': s.seccion || 'Sin clasificar',
                'Familia': s.familia || 'Sin clasificar',
                'Subfamilia': s.subfamilia || 'Sin clasificar',
                'Código': s.codigo || '',
                'Artículo': s.articulo,
                'Almacén': s.almacen,
                'Grupo': s.grupo_almacen,
                'Estado': ESTADO_META[s.estado_stock]?.label || s.estado_stock,
                'Stock Actual': s.stock_actual,
                'Entradas 30d': s.entradas_30d ?? 0,
                'Salidas 30d': s.salidas_30d ?? s.consumo_30d ?? 0,
                'Entradas 90d': s.entradas_90d ?? 0,
                'Salidas 90d': s.salidas_90d ?? s.consumo_90d ?? 0,
                'Consumo Pacientes 30d (VES/VEA)': s.consumo_30d ?? 0,
                'Días Cobertura': s.dias_cobertura ?? 'Sin salidas',
                'Stock Mínimo': s.stock_minimo,
                'Sugerencia Compra': s.sugerencia_compra,
                'Último Precio Compra ($)': s.ultimo_precio_compra,
                'Valor Stock ($)': s.valor_stock,
                'Lotes Vencidos': s.lotes_vencidos,
            }));
            const famMap = new Map();
            for (const s of source) {
                const fam = s.familia || 'Sin clasificar';
                let b = famMap.get(fam);
                if (!b) {
                    b = { 'Sección': s.seccion || 'Sin clasificar', 'Familia': fam, 'Ítems': 0, 'Críticos / Quiebres': 0, 'Unidades Sugeridas Compra': 0, 'Valor Stock ($)': 0 };
                    famMap.set(fam, b);
                }
                b['Ítems'] += 1;
                if (s.estado_stock === 'QUIEBRE' || s.estado_stock === 'CRITICO') b['Críticos / Quiebres'] += 1;
                b['Unidades Sugeridas Compra'] += Number(s.sugerencia_compra || 0);
                b['Valor Stock ($)'] = Math.round((b['Valor Stock ($)'] + Number(s.valor_stock || 0)) * 100) / 100;
            }
            const famRows = Array.from(famMap.values()).sort((x, y) => y['Valor Stock ($)'] - x['Valor Stock ($)']);
            const wb = XLSX.utils.book_new();
            XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(famRows), 'Resumen por Familia');
            XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), onlyReponer ? 'Sugerencia Reposicion' : 'Stock y Cobertura');
            XLSX.writeFile(wb, `${onlyReponer ? 'Sugerencia_Compras' : 'Stock_Consumo'}_PorFamilia_${effectiveDesde}_a_${effectiveHasta}.xlsx`);
            addToast?.(`Excel exportado por Familia (${famRows.length} familias · ${rows.length} ítems)`, 'success');
        } catch (err) {
            addToast?.('Error exportando Excel', 'error');
        }
    };

    const handleExportFamiliasComprasExcel = () => {
        try {
            const famSummary = rankingFamilias.filter(f => f.comprasImp > 0 || f.valorStock > 0).map(f => ({
                'Período': `${effectiveDesde} a ${effectiveHasta}`,
                'Sección': f.seccion,
                'Familia SALUS': f.familia,
                'Subfamilias': f.subfamiliasCount,
                'Artículos Comprados': f.skusCompras,
                'Remitos': f.remitos,
                'Unidades Compradas': Math.round(f.unidadesCompradas * 100) / 100,
                'Compras Período ($)': Math.round(f.comprasImp * 100) / 100,
                'Stock Valorizado Actual ($)': Math.round(f.valorStock * 100) / 100,
                'Alertas Críticas / Quiebre': f.quiebres,
            }));
            const subRows = familiasComprasRows
                .filter(r => (filterSeccion === 'TODAS' || r.seccion === filterSeccion) && (filterFamilia === 'TODAS' || r.familia === filterFamilia))
                .map(r => ({
                    'Sección': r.seccion,
                    'Familia': r.familia,
                    'Subfamilia': r.subfamilia,
                    'Artículos Únicos': r.articulos_unicos,
                    'Proveedores': r.proveedores_unicos,
                    'Remitos': r.remitos,
                    'Unidades': r.unidades,
                    'Importe Comprado ($)': r.importe_total,
                }));
            const artRows = articulosComprasRows.map(a => ({
                'Sección': a.seccion || 'Sin clasificar',
                'Familia': a.familia || 'Sin clasificar',
                'Subfamilia': a.subfamilia || 'Sin clasificar',
                'ID Artículo': a.id_articulo,
                'Artículo': a.articulo,
                'Proveedores': a.proveedores_count,
                'Cantidad Comprada': a.cantidad,
                'Precio Prom. Período ($)': a.precio_prom_periodo,
                'Precio Mín. Hist. ($)': a.precio_min_hist,
                'Variación (%)': a.variacion_pct,
                'Importe Total ($)': a.importe_total,
            }));
            const wb = XLSX.utils.book_new();
            XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(famSummary), '1_Compras_por_Familia');
            XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(subRows), '2_Familia_y_Subfamilia');
            XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(artRows), '3_Articulos_Comprados');
            XLSX.writeFile(wb, `Compras_Agrupadas_Por_Familia_${effectiveDesde}_a_${effectiveHasta}.xlsx`);
            addToast?.(`Excel de Compras por Familia exportado (${famSummary.length} familias)`, 'success');
        } catch (err) {
            addToast?.('Error exportando Excel por Familia', 'error');
        }
    };

    const telarLabelMes = `${MESES_CORTO[(desdeYM % 100) - 1]} ${String(Math.floor(desdeYM / 100)).slice(2)}`;
    const totalProveedoresImp = useMemo(() => proveedoresRows.reduce((acc, p) => acc + Number(p.importe_total || 0), 0), [proveedoresRows]);

    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', fontFamily: 'Inter, system-ui, sans-serif' }}>
            {/* ═══ HEADER LIMPIO CALIDAD-QOAG (ESTÁNDAR DXI) ═══ */}
            <div style={{
                background: '#FFFFFF',
                border: '1px solid #E2E8F0',
                borderRadius: '12px',
                padding: '14px 20px',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: '12px',
                boxShadow: '0 1px 3px rgba(15, 23, 42, 0.03)',
            }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                    <div style={{
                        width: '38px', height: '38px', borderRadius: '10px',
                        background: '#EFF6FF', border: '1px solid #BFDBFE',
                        display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#003B73', flexShrink: 0,
                    }}>
                        <Package size={20} />
                    </div>
                    <div>
                        <h2 style={{ margin: 0, fontSize: '1.12rem', fontWeight: 900, color: '#003B73', letterSpacing: '-0.015em' }}>
                            Compras · Consumo · Stock
                        </h2>
                        <div style={{ fontSize: '0.74rem', color: '#64748B', fontWeight: 500 }}>
                            Logística & Farmacia SALUS · {soloClinicos ? 'Clínicos & Farmacia' : 'Todos los Almacenes (58+)'}
                        </div>
                    </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <div style={{ display: 'inline-flex', background: '#F1F5F9', padding: '3px', borderRadius: '8px', border: '1px solid #E2E8F0', gap: '2px' }}>
                        <button
                            type="button"
                            onClick={() => { setSoloClinicos(true); setFilterAlmacen('TODOS'); }}
                            style={{
                                padding: '5px 10px', borderRadius: '6px', border: 'none',
                                background: soloClinicos ? '#003B73' : 'transparent',
                                color: soloClinicos ? '#FFFFFF' : '#475569',
                                fontSize: '0.73rem', fontWeight: 700, cursor: 'pointer',
                            }}
                        >
                            Clínicos / Farmacia
                        </button>
                        <button
                            type="button"
                            onClick={() => { setSoloClinicos(false); setFilterAlmacen('TODOS'); }}
                            style={{
                                padding: '5px 10px', borderRadius: '6px', border: 'none',
                                background: !soloClinicos ? '#003B73' : 'transparent',
                                color: !soloClinicos ? '#FFFFFF' : '#475569',
                                fontSize: '0.73rem', fontWeight: 700, cursor: 'pointer',
                            }}
                        >
                            Todos (58+)
                        </button>
                    </div>

                    <button
                        type="button"
                        onClick={() => handleExportExcel(true)}
                        style={{
                            background: '#003B73', border: '1px solid #003B73', color: '#FFFFFF',
                            borderRadius: '8px', padding: '7px 12px', fontSize: '0.75rem', fontWeight: 700,
                            cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '5px',
                        }}
                    >
                        <Download size={14} /> Excel Reposición
                    </button>
                    <button
                        type="button"
                        onClick={loadAllData}
                        style={{
                            background: '#FFFFFF', border: '1px solid #CBD5E1', color: '#475569',
                            borderRadius: '8px', padding: '7px 10px', cursor: 'pointer', display: 'inline-flex',
                        }}
                        title="Refrescar"
                    >
                        <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
                    </button>
                </div>
            </div>

            {/* ═══ BARRA DE PULSO ANIMADA COMPRAS · CONSUMO · STOCK (ESTÁNDAR DXI) ═══ */}
            <GobernanzaBarraPulso
                loading={loading}
                items={[
                    {
                        key: 'compras',
                        label: 'Compras Período',
                        value: fmtARS(kpis.comprasImp, true),
                        sub: `${fmtNum(kpis.comprasRem)} remitos · ${fmtNum(kpis.proveedoresActivos)} prov.`,
                    },
                    {
                        key: 'consumo',
                        label: 'Consumo Valorizado',
                        value: fmtARS(kpis.consumoImp, true),
                        sub: `${fmtNum(kpis.consumoUnid)} unid. · Ratio ${kpis.ratioCC ? `${kpis.ratioCC.toFixed(2)}x` : '—'}`,
                    },
                    {
                        key: 'stock',
                        label: 'Stock Valorizado Actual',
                        value: fmtARS(kpis.valorStock, true),
                        sub: `${fmtNum(kpis.skusConStock)} SKUs · Cob. ${kpis.coberturaProm ?? '—'}d`,
                    },
                    {
                        key: 'alertas',
                        label: 'Alertas Abastecimiento',
                        value: Number((kpis.quiebres || 0) + (kpis.criticos || 0)),
                        accentColor: ((kpis.quiebres || 0) + (kpis.criticos || 0)) > 0 ? '#DC2626' : '#059669',
                        sub: `${fmtNum(kpis.quiebres)} quiebres · ${fmtNum(kpis.criticos)} <7d · ${fmtNum(kpis.reponer)} reponer`,
                        actionLabel: 'Stock',
                        onAction: () => handleSelectTab('stock'),
                    },
                ]}
            />

            {/* ═══ NAVEGACIÓN + FILTRO DE ALMACÉN ═══ */}
            <div style={{
                background: '#FFFFFF',
                border: '1px solid #E2E8F0',
                borderRadius: '12px',
                padding: '10px 14px',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: '10px',
            }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                    {TABS.map(t => {
                        const Icon = t.icon;
                        const active = activeTab === t.id;
                        return (
                            <button
                                key={t.id}
                                type="button"
                                onClick={() => handleSelectTab(t.id)}
                                style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '6px',
                                    padding: '7px 12px',
                                    borderRadius: '8px',
                                    border: active ? '1px solid #0284C7' : '1px solid #E2E8F0',
                                    background: active ? '#003B73' : '#F8FAFC',
                                    color: active ? '#FFFFFF' : '#475569',
                                    fontSize: '0.77rem',
                                    fontWeight: active ? 700 : 600,
                                    cursor: 'pointer',
                                }}
                            >
                                <Icon size={14} /> {t.label}
                            </button>
                        );
                    })}
                </div>

                {/* Filtros Globales: Sección + Familia SALUS + Almacén / Buscador contextual */}
                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' }}>
                    {activeTab !== 'consumo_upc' && (
                        <>
                            <FolderTree size={14} color={filterFamilia !== 'TODAS' || filterSeccion !== 'TODAS' ? '#0284C7' : '#64748B'} />
                            <select
                                value={filterSeccion}
                                onChange={e => { setFilterSeccion(e.target.value); setFilterFamilia('TODAS'); }}
                                style={{
                                    padding: '6px 10px',
                                    borderRadius: '7px',
                                    border: filterSeccion !== 'TODAS' ? '1.5px solid #0284C7' : '1px solid #CBD5E1',
                                    background: filterSeccion !== 'TODAS' ? '#F0F9FF' : '#FFFFFF',
                                    color: filterSeccion !== 'TODAS' ? '#003B73' : '#334155',
                                    fontWeight: filterSeccion !== 'TODAS' ? 700 : 500,
                                    fontSize: '0.75rem',
                                    maxWidth: '185px',
                                }}
                            >
                                <option value="TODAS">Sección: Todas ({seccionesUnicas.length})</option>
                                {seccionesUnicas.map(s => <option key={s} value={s}>{s}</option>)}
                            </select>

                            <select
                                value={filterFamilia}
                                onChange={e => setFilterFamilia(e.target.value)}
                                style={{
                                    padding: '6px 10px',
                                    borderRadius: '7px',
                                    border: filterFamilia !== 'TODAS' ? '1.5px solid #0284C7' : '1px solid #CBD5E1',
                                    background: filterFamilia !== 'TODAS' ? '#F0F9FF' : '#FFFFFF',
                                    color: filterFamilia !== 'TODAS' ? '#003B73' : '#334155',
                                    fontWeight: filterFamilia !== 'TODAS' ? 700 : 500,
                                    fontSize: '0.75rem',
                                    maxWidth: '250px',
                                }}
                            >
                                <option value="TODAS">Familia SALUS: Todas ({familiasUnicas.length})</option>
                                {familiasUnicas.map(f => <option key={f} value={f}>{f}</option>)}
                            </select>

                            {(filterFamilia !== 'TODAS' || filterSeccion !== 'TODAS') && (
                                <button
                                    type="button"
                                    onClick={() => { setFilterSeccion('TODAS'); setFilterFamilia('TODAS'); }}
                                    title="Quitar filtro de Sección / Familia"
                                    style={{
                                        padding: '5px 8px', borderRadius: '7px', border: '1px solid #0284C7',
                                        background: '#EFF6FF', color: '#003B73', fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer',
                                    }}
                                >
                                    × Todas las Familias
                                </button>
                            )}
                        </>
                    )}

                    {['resumen', 'consumo', 'stock', 'auditoria', 'explorador'].includes(activeTab) && (
                        <>
                            <select
                                value={filterAlmacen}
                                onChange={e => setFilterAlmacen(e.target.value)}
                                style={{
                                    padding: '6px 10px',
                                    borderRadius: '7px',
                                    border: filterAlmacen !== 'TODOS' ? '1.5px solid #0284C7' : '1px solid #CBD5E1',
                                    background: filterAlmacen !== 'TODOS' ? '#F0F9FF' : '#FFFFFF',
                                    color: filterAlmacen !== 'TODOS' ? '#003B73' : '#334155',
                                    fontWeight: filterAlmacen !== 'TODOS' ? 700 : 500,
                                    fontSize: '0.75rem',
                                    maxWidth: '230px',
                                }}
                            >
                                <option value="TODOS">Almacén: Todos ({almacenesUnicos.length})</option>
                                {almacenesUnicos.map(a => <option key={a} value={a}>{a}</option>)}
                            </select>
                            {filterAlmacen !== 'TODOS' && (
                                <button
                                    type="button"
                                    onClick={() => setFilterAlmacen('TODOS')}
                                    title="Quitar filtro de almacén"
                                    style={{
                                        padding: '5px 8px', borderRadius: '7px', border: '1px solid #CBD5E1',
                                        background: '#F8FAFC', color: '#475569', fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer',
                                    }}
                                >
                                    × Almacén
                                </button>
                            )}
                        </>
                    )}

                    {activeTab === 'compras' && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <div style={{ position: 'relative' }}>
                                <Search size={13} style={{ position: 'absolute', left: '9px', top: '8px', color: '#64748B' }} />
                                <input
                                    type="text"
                                    value={comprasSearch}
                                    onChange={e => setComprasSearch(e.target.value)}
                                    placeholder="Filtrar familia, prov. o art..."
                                    style={{
                                        padding: '6px 10px 6px 28px',
                                        borderRadius: '7px',
                                        border: comprasSearch ? '1.5px solid #0284C7' : '1px solid #CBD5E1',
                                        background: comprasSearch ? '#F0F9FF' : '#FFFFFF',
                                        fontSize: '0.75rem',
                                        width: '215px',
                                    }}
                                />
                            </div>
                            {comprasSearch && (
                                <button
                                    type="button"
                                    onClick={() => setComprasSearch('')}
                                    style={{ padding: '5px 8px', borderRadius: '7px', border: '1px solid #CBD5E1', background: '#F8FAFC', color: '#475569', fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer' }}
                                >
                                    ×
                                </button>
                            )}
                        </div>
                    )}
                </div>
            </div>

            {/* ═══ 1. RESUMEN INTEGRADO ═══ */}
            {activeTab === 'resumen' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                    {/* Hero 3D: Distribución de Consumo Valorizado por Servicio/Almacén */}
                    {rankingAlmacenes.length > 0 && (() => {
                        const palette = ['#003B73', '#0284C7', '#0EA5E9', '#4338CA', '#059669', '#64748B'];
                        const topAlmacenes = rankingAlmacenes.filter(a => a.consumoImp > 0).slice(0, 6);
                        if (!topAlmacenes.length) return null;
                        const sumTop = Math.max(1, topAlmacenes.reduce((s, x) => s + Number(x.consumoImp || 0), 0));
                        return (
                            <AnilloToroidal3D
                                title="Mix de Consumo Valorizado por Almacén / Servicio (Top 6)"
                                subtitle="Hacé clic en un almacén para inspeccionar su peso económico y filtrar el tablero"
                                height={240}
                                segments={topAlmacenes.map((a, idx) => {
                                    const pct = ((Number(a.consumoImp || 0) * 100) / sumTop).toFixed(1);
                                    return {
                                        label: a.almacen,
                                        value: Math.round(a.consumoImp),
                                        color: palette[idx % palette.length],
                                        valueLabel: fmtARS(a.consumoImp, true),
                                        detail: `${pct}% del Top 6`,
                                        narrative: `${a.almacen} representa el ${pct}% del consumo valorizado del Top 6 (${fmtARS(a.consumoImp, true)}), con stock actual valorizado en ${fmtARS(a.valorStock, true)}.`,
                                        onAction: () => setFilterAlmacen(a.almacen),
                                        actionLabel: `Filtrar por ${a.almacen} →`,
                                    };
                                })}
                            />
                        );
                    })()}

                    {/* Flujo Animado de Salud de Inventario */}
                    {scopedStock.length > 0 && (() => {
                        const critYQuiebre = (kpis.quiebres || 0) + (kpis.criticos || 0);
                        const reponerCnt = kpis.reponer || 0;
                        const sobrestockCnt = kpis.sobrestock || 0;
                        const saludableCnt = Math.max(0, scopedStock.length - critYQuiebre - reponerCnt - sobrestockCnt);
                        return (
                            <GobernanzaFlujoAnimado
                                title="Flujo de Salud y Cobertura de Inventario"
                                originLabel="ARTÍCULOS"
                                originValue={scopedStock.length}
                                onSelect={() => handleSelectTab('stock')}
                                branches={[
                                    { key: 'OPTIMO', label: 'Stock Saludable / Óptimo', count: saludableCnt, color: '#059669' },
                                    { key: 'SOBRESTOCK', label: 'Sobrestock (> 90 días)', count: sobrestockCnt, color: '#0284C7' },
                                    { key: 'REPONER', label: 'A Reponer (< 15 días)', count: reponerCnt, color: '#D97706' },
                                    { key: 'CRITICO', label: 'Crítico / Quiebre (< 7 días)', count: critYQuiebre, color: '#DC2626' },
                                ]}
                            />
                        );
                    })()}

                    {/* Evolución Mensual Compras vs Consumo */}
                    <div style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: '12px', padding: '16px 18px', boxShadow: '0 1px 3px rgba(15,23,42,0.04)' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                            <div>
                                <div style={{ fontSize: '0.92rem', fontWeight: 800, color: '#003B73' }}>
                                    Evolución Mensual: Compras vs. Consumo Valorizado (2024–2026)
                                </div>
                                <div style={{ fontSize: '0.72rem', color: '#64748B' }}>
                                    Expresado en Millones de $ ARS (valorizado al último precio de compra real de SALUS)
                                </div>
                            </div>
                        </div>
                        <div style={{ width: '100%', height: 300 }}>
                            <ResponsiveContainer>
                                <ComposedChart data={serieMensual} margin={{ top: 10, right: 16, left: 0, bottom: 4 }}>
                                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748B' }} />
                                    <YAxis tick={{ fontSize: 11, fill: '#64748B' }} tickFormatter={v => `$${v}M`} width={58} />
                                    <Tooltip
                                        formatter={(val, name) => [`$${fmtNum(val, 1)}M`, name]}
                                        contentStyle={{ borderRadius: '8px', border: '1px solid #E2E8F0', fontSize: '0.78rem' }}
                                    />
                                    <Legend wrapperStyle={{ fontSize: '0.76rem' }} />
                                    <ReferenceLine x={telarLabelMes} stroke="#0284C7" strokeDasharray="4 4" strokeWidth={1.5} />
                                    <Bar dataKey="comprasM" name="Compras ($M)" fill="#003B73" radius={[4, 4, 0, 0]} maxBarSize={24} />
                                    <Line type="monotone" dataKey="consumoM" name="Consumo ($M)" stroke="#059669" strokeWidth={2.5} dot={{ r: 3 }} />
                                </ComposedChart>
                            </ResponsiveContainer>
                        </div>
                    </div>

                    {/* Cápsula 3D de Balance y Salud de Inventario */}
                    {scopedStock.length > 0 && (() => {
                        const critYQuiebre = (kpis.quiebres || 0) + (kpis.criticos || 0);
                        const reponerCnt = kpis.reponer || 0;
                        const sobrestockCnt = kpis.sobrestock || 0;
                        const saludableCnt = Math.max(0, scopedStock.length - critYQuiebre - reponerCnt - sobrestockCnt);
                        const segs = [
                            { label: 'Stock Saludable', value: saludableCnt, rgb: [5, 150, 105], detail: `${saludableCnt.toLocaleString('es-AR')} ítems` },
                            { label: 'Sobrestock (>90d)', value: sobrestockCnt, rgb: [29, 78, 216], detail: `${sobrestockCnt.toLocaleString('es-AR')} ítems` },
                            { label: 'A Reponer', value: reponerCnt, rgb: [217, 119, 6], detail: `${reponerCnt.toLocaleString('es-AR')} ítems` },
                            { label: 'Crítico / Quiebre', value: critYQuiebre, rgb: [220, 38, 38], detail: `${critYQuiebre.toLocaleString('es-AR')} ítems` },
                        ].filter(s => s.value > 0);
                        const pctSal = ((saludableCnt + sobrestockCnt) * 100) / Math.max(1, scopedStock.length);
                        return (
                            <CapsulaBalance3D
                                title="Cápsula 3D — Salud y Cobertura de Inventario"
                                subtitle="Distribución actual de artículos según nivel de cobertura de stock"
                                badgeRightLabel="Cobertura Activa"
                                badgeRightValue={`${pctSal.toFixed(1)}%`}
                                badgeRightSub={`${critYQuiebre.toLocaleString('es-AR')} ítems críticos/quiebre`}
                                segments={segs}
                            />
                        );
                    })()}

                    {/* Matriz Ejecutiva por Familia SALUS (FM_Familias) */}
                    <div style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: '12px', overflow: 'hidden' }}>
                        <div style={{ padding: '12px 16px', background: '#EFF6FF', borderBottom: '1px solid #BFDBFE', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                            <div>
                                <div style={{ fontSize: '0.88rem', fontWeight: 800, color: '#003B73', display: 'flex', alignItems: 'center', gap: '7px' }}>
                                    <FolderTree size={16} /> Balance Integrado por Familia SALUS ({effectiveDesde} al {effectiveHasta})
                                </div>
                                <div style={{ fontSize: '0.71rem', color: '#475569' }}>
                                    Hacé clic en cualquier Familia para filtrar Compras, Proveedores, Derivaciones y Stock en todo el módulo
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={handleExportFamiliasComprasExcel}
                                style={{ padding: '6px 12px', borderRadius: '8px', border: 'none', background: '#003B73', color: '#FFFFFF', fontSize: '0.73rem', fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '5px' }}
                            >
                                <Download size={13} /> Excel por Familia
                            </button>
                        </div>
                        <div style={{ overflowX: 'auto', maxHeight: '420px', overflowY: 'auto' }}>
                            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.76rem', fontVariantNumeric: 'tabular-nums' }}>
                                <thead style={{ position: 'sticky', top: 0, background: '#F8FAFC', zIndex: 2 }}>
                                    <tr style={{ borderBottom: '1px solid #E2E8F0', color: '#475569' }}>
                                        <th style={{ padding: '8px 12px', textAlign: 'left' }}>Familia SALUS</th>
                                        <th style={{ padding: '8px 8px', textAlign: 'left' }}>Sección</th>
                                        <th style={{ padding: '8px 8px', textAlign: 'right' }}>Subfam.</th>
                                        <th style={{ padding: '8px 8px', textAlign: 'right' }}>SKUs Comprados</th>
                                        <th style={{ padding: '8px 10px', textAlign: 'right' }}>Compras Período ($)</th>
                                        <th style={{ padding: '8px 10px', textAlign: 'right' }}>Consumo 30d ($)</th>
                                        <th style={{ padding: '8px 10px', textAlign: 'right' }}>Stock Actual ($)</th>
                                        <th style={{ padding: '8px 12px', textAlign: 'right' }}>Alertas Críticas</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {rankingFamilias.filter(f => f.comprasImp > 0 || f.valorStock > 0).slice(0, 30).map((f, idx) => {
                                        const isSelected = filterFamilia === f.familia;
                                        return (
                                            <tr
                                                key={f.familia}
                                                onClick={() => setFilterFamilia(isSelected ? 'TODAS' : f.familia)}
                                                style={{
                                                    borderBottom: '1px solid #F1F5F9',
                                                    background: isSelected ? '#DBEAFE' : (idx % 2 ? '#F8FAFC' : '#FFFFFF'),
                                                    cursor: 'pointer',
                                                }}
                                            >
                                                <td style={{ padding: '8px 12px', fontWeight: 800, color: '#003B73' }}>{f.familia}</td>
                                                <td style={{ padding: '8px 8px', color: '#475569', fontSize: '0.71rem', fontWeight: 600 }}>{f.seccion}</td>
                                                <td style={{ padding: '8px 8px', textAlign: 'right', color: '#64748B' }}>{fmtNum(f.subfamiliasCount)}</td>
                                                <td style={{ padding: '8px 8px', textAlign: 'right', fontWeight: 700, color: '#334155' }}>{fmtNum(f.skusCompras)}</td>
                                                <td style={{ padding: '8px 10px', textAlign: 'right', color: '#003B73', fontWeight: 800 }}>{fmtARS(f.comprasImp)}</td>
                                                <td style={{ padding: '8px 10px', textAlign: 'right', color: '#059669', fontWeight: 700 }}>{fmtARS(f.consumo30dImp)}</td>
                                                <td style={{ padding: '8px 10px', textAlign: 'right', color: '#0F172A', fontWeight: 700 }}>{fmtARS(f.valorStock)}</td>
                                                <td style={{ padding: '8px 12px', textAlign: 'right' }}>
                                                    {f.quiebres > 0 ? (
                                                        <span style={{ background: '#FEE2E2', color: '#B91C1C', padding: '2px 8px', borderRadius: '999px', fontWeight: 800, fontSize: '0.7rem' }}>
                                                            {f.quiebres} críticos
                                                        </span>
                                                    ) : <span style={{ color: '#94A3B8' }}>0</span>}
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    </div>

                    {/* Matriz Rápida por Almacén */}
                    <div style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: '12px', overflow: 'hidden' }}>
                        <div style={{ padding: '12px 16px', background: '#F8FAFC', borderBottom: '1px solid #E2E8F0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <span style={{ fontSize: '0.88rem', fontWeight: 800, color: '#003B73' }}>
                                Balance Integrado por Almacén / Servicio ({effectiveDesde} al {effectiveHasta})
                            </span>
                            <span style={{ fontSize: '0.72rem', color: '#64748B' }}>Top 15 almacenes por consumo valorizado</span>
                        </div>
                        <div style={{ overflowX: 'auto' }}>
                            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.76rem', fontVariantNumeric: 'tabular-nums' }}>
                                <thead>
                                    <tr style={{ background: '#F8FAFC', borderBottom: '1px solid #E2E8F0', color: '#475569' }}>
                                        <th style={{ padding: '8px 12px', textAlign: 'left' }}>Almacén / Servicio</th>
                                        <th style={{ padding: '8px 8px', textAlign: 'center' }}>Grupo</th>
                                        <th style={{ padding: '8px 10px', textAlign: 'right' }}>Compras ($)</th>
                                        <th style={{ padding: '8px 10px', textAlign: 'right' }}>Traspasos Recib. ($)</th>
                                        <th style={{ padding: '8px 10px', textAlign: 'right' }}>Consumo ($)</th>
                                        <th style={{ padding: '8px 10px', textAlign: 'right' }}>Stock Actual ($)</th>
                                        <th style={{ padding: '8px 12px', textAlign: 'right' }}>Alertas Críticas</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {rankingAlmacenes.slice(0, 15).map((a, idx) => (
                                        <tr key={a.almacen} style={{ borderBottom: '1px solid #F1F5F9', background: idx % 2 ? '#F8FAFC' : '#FFFFFF' }}>
                                            <td style={{ padding: '8px 12px', fontWeight: 700, color: '#0F172A' }}>{a.almacen}</td>
                                            <td style={{ padding: '8px 8px', textAlign: 'center' }}>
                                                <span style={{
                                                    fontSize: '0.66rem', fontWeight: 700, padding: '2px 7px', borderRadius: '999px',
                                                    background: a.grupo === 'CENTRAL' ? '#EFF6FF' : a.grupo === 'CLINICO' ? '#ECFDF5' : '#F1F5F9',
                                                    color: a.grupo === 'CENTRAL' ? '#1D4ED8' : a.grupo === 'CLINICO' ? '#047857' : '#475569',
                                                }}>{a.grupo}</span>
                                            </td>
                                            <td style={{ padding: '8px 10px', textAlign: 'right', color: '#003B73', fontWeight: 700 }}>{fmtARS(a.comprasImp)}</td>
                                            <td style={{ padding: '8px 10px', textAlign: 'right', color: '#64748B' }}>{fmtARS(a.traspImp)}</td>
                                            <td style={{ padding: '8px 10px', textAlign: 'right', color: '#059669', fontWeight: 700 }}>{fmtARS(a.consumoImp)}</td>
                                            <td style={{ padding: '8px 10px', textAlign: 'right', color: '#0F172A', fontWeight: 700 }}>{fmtARS(a.valorStock)}</td>
                                            <td style={{ padding: '8px 12px', textAlign: 'right' }}>
                                                {a.quiebres > 0 ? (
                                                    <span style={{ background: '#FEE2E2', color: '#B91C1C', padding: '2px 8px', borderRadius: '999px', fontWeight: 800, fontSize: '0.7rem' }}>
                                                        {a.quiebres} críticos
                                                    </span>
                                                ) : <span style={{ color: '#94A3B8' }}>0</span>}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            )}

            {/* ═══ 1A. CONSUMO REAL A COSTO UPC (4 INFORMES OFICIALES DE COMPRAS) ═══ */}
            {activeTab === 'consumo_upc' && (
                <ComprasConsumoUpcTab />
            )}

            {/* ═══ 1B. DERIVACIONES Y PEDIDOS POR SECTOR (TODOS LOS SECTORES, EJ. CONTACT CENTER) ═══ */}
            {activeTab === 'sectores' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                    {/* Barra de control rápida: Buscador de sector + resumen global */}
                    <div style={{
                        background: '#FFFFFF',
                        border: '1px solid #E2E8F0',
                        borderRadius: '12px',
                        padding: '12px 16px',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        gap: '12px',
                    }}>
                        <div>
                            <div style={{ fontSize: '0.92rem', fontWeight: 800, color: '#003B73' }}>
                                Derivaciones (Traspasos) y Pedidos Internos por Sector — {effectiveDesde} al {effectiveHasta}
                            </div>
                            <div style={{ fontSize: '0.73rem', color: '#64748B' }}>
                                Incluye <strong>todos los sectores</strong> (Clínicos, Contact Center, Administración, Recepción, Mantenimiento, Ropería, Cocina, etc.). Hacé clic en cualquier sector para auditar sus artículos y pedidos.
                            </div>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                            <div style={{ position: 'relative' }}>
                                <Search size={14} color="#94A3B8" style={{ position: 'absolute', left: '9px', top: '50%', transform: 'translateY(-50%)' }} />
                                <input
                                    type="text"
                                    value={sectorSearch}
                                    onChange={e => setSectorSearch(e.target.value)}
                                    placeholder="Buscar sector (ej. Contact, UCI)..."
                                    style={{ padding: '6px 10px 6px 28px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.76rem', width: '230px' }}
                                />
                            </div>
                            {selectedSectorDeriv !== 'TODOS' && (
                                <button
                                    type="button"
                                    onClick={() => setSelectedSectorDeriv('TODOS')}
                                    style={{ padding: '6px 10px', borderRadius: '8px', border: '1px solid #0284C7', background: '#F0F9FF', color: '#003B73', fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer' }}
                                >
                                    Ver Todos los Sectores
                                </button>
                            )}
                            <button
                                type="button"
                                onClick={handleExportSectorExcel}
                                style={{ padding: '6px 12px', borderRadius: '8px', border: 'none', background: '#059669', color: '#FFFFFF', fontSize: '0.75rem', fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '5px' }}
                            >
                                <Download size={13} /> Excel ({selectedSectorDeriv === 'TODOS' ? 'Todos' : selectedSectorDeriv})
                            </button>
                        </div>
                    </div>

                    {/* Grilla 2 columnas: Ranking de Sectores (izq) | Detalle de Artículos Derivados al Sector Seleccionado (der) */}
                    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(420px, 1.15fr) minmax(420px, 1fr)', gap: '16px', alignItems: 'start' }}>
                        {/* Tabla de todos los sectores */}
                        <div style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: '12px', overflow: 'hidden' }}>
                            <div style={{ padding: '11px 14px', background: '#F8FAFC', borderBottom: '1px solid #E2E8F0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                <span style={{ fontSize: '0.84rem', fontWeight: 800, color: '#003B73' }}>
                                    Artículos Derivados y Pedidos por Sector ({resumenSectoresPeriodo.length} sectores)
                                </span>
                                <span style={{ fontSize: '0.7rem', color: '#64748B' }}>Clic en una fila para filtrar</span>
                            </div>
                            <div style={{ maxHeight: '520px', overflowY: 'auto' }}>
                                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.73rem', fontVariantNumeric: 'tabular-nums' }}>
                                    <thead style={{ position: 'sticky', top: 0, background: '#F1F5F9', zIndex: 2 }}>
                                        <tr style={{ borderBottom: '1px solid #CBD5E1', color: '#475569' }}>
                                            <th style={{ padding: '7px 10px', textAlign: 'left' }}>Sector</th>
                                            <th style={{ padding: '7px 6px', textAlign: 'right' }}>Pedidos</th>
                                            <th style={{ padding: '7px 6px', textAlign: 'right' }}>Pend.</th>
                                            <th style={{ padding: '7px 6px', textAlign: 'right' }}>Unid. Pedidas</th>
                                            <th style={{ padding: '7px 6px', textAlign: 'right' }}>Unid. Derivadas</th>
                                            <th style={{ padding: '7px 8px', textAlign: 'right' }}>Importe ($)</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {resumenSectoresPeriodo.map((s, idx) => {
                                            const isSelected = selectedSectorDeriv === s.sector;
                                            return (
                                                <tr
                                                    key={s.sector}
                                                    onClick={() => setSelectedSectorDeriv(isSelected ? 'TODOS' : s.sector)}
                                                    style={{
                                                        borderBottom: '1px solid #F1F5F9',
                                                        background: isSelected ? '#DBEAFE' : (idx % 2 ? '#F8FAFC' : '#FFFFFF'),
                                                        cursor: 'pointer',
                                                    }}
                                                >
                                                    <td style={{ padding: '7px 10px', fontWeight: 700, color: isSelected ? '#003B73' : '#0F172A' }}>
                                                        <div>{s.sector}</div>
                                                        <div style={{ fontSize: '0.64rem', color: '#64748B', fontWeight: 600 }}>
                                                            {s.grupo} · {fmtNum(s.traspasosRecibidos)} entregas{s.leadTimeProm !== null ? ` · ${s.leadTimeProm}h` : ''}
                                                        </div>
                                                    </td>
                                                    <td style={{ padding: '7px 6px', textAlign: 'right', fontWeight: 700, color: '#334155' }}>{fmtNum(s.pedidosCount)}</td>
                                                    <td style={{ padding: '7px 6px', textAlign: 'right' }}>
                                                        {s.pedidosPendientes > 0 ? (
                                                            <span style={{ background: '#FEF3C7', color: '#B45309', padding: '1px 6px', borderRadius: '999px', fontWeight: 800, fontSize: '0.68rem' }}>
                                                                {s.pedidosPendientes}
                                                            </span>
                                                        ) : <span style={{ color: '#CBD5E1' }}>0</span>}
                                                    </td>
                                                    <td style={{ padding: '7px 6px', textAlign: 'right', color: '#64748B' }}>{fmtNum(s.unidadesPedidas)}</td>
                                                    <td style={{ padding: '7px 6px', textAlign: 'right', fontWeight: 800, color: '#0284C7' }}>{fmtNum(s.unidadesDerivadas)}</td>
                                                    <td style={{ padding: '7px 8px', textAlign: 'right', fontWeight: 700, color: '#003B73' }}>{fmtARS(s.importeDerivado)}</td>
                                                </tr>
                                            );
                                        })}
                                        {resumenSectoresPeriodo.length === 0 && (
                                            <tr>
                                                <td colSpan={6} style={{ padding: '20px', textAlign: 'center', color: '#94A3B8' }}>
                                                    Sin derivaciones ni pedidos registrados para este período / búsqueda.
                                                </td>
                                            </tr>
                                        )}
                                    </tbody>
                                </table>
                            </div>
                        </div>

                        {/* Detalle de artículos derivados al sector seleccionado (Agrupado por Familia o por Artículo) */}
                        <div style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: '12px', overflow: 'hidden' }}>
                            <div style={{ padding: '11px 14px', background: '#EFF6FF', borderBottom: '1px solid #BFDBFE', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                                <span style={{ fontSize: '0.84rem', fontWeight: 800, color: '#003B73' }}>
                                    Derivados → {selectedSectorDeriv === 'TODOS' ? 'Todos los Sectores' : selectedSectorDeriv}
                                </span>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                    <div style={{ display: 'inline-flex', background: '#DBEAFE', padding: '2px', borderRadius: '6px', gap: '2px' }}>
                                        <button
                                            type="button"
                                            onClick={() => setSectorViewMode('familias')}
                                            style={{
                                                padding: '3px 8px', borderRadius: '5px', border: 'none', cursor: 'pointer', fontSize: '0.69rem', fontWeight: 800,
                                                background: sectorViewMode === 'familias' ? '#003B73' : 'transparent',
                                                color: sectorViewMode === 'familias' ? '#FFFFFF' : '#003B73',
                                            }}
                                        >
                                            Por Familia ({sectorPorFamilia.length})
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setSectorViewMode('articulos')}
                                            style={{
                                                padding: '3px 8px', borderRadius: '5px', border: 'none', cursor: 'pointer', fontSize: '0.69rem', fontWeight: 800,
                                                background: sectorViewMode === 'articulos' ? '#003B73' : 'transparent',
                                                color: sectorViewMode === 'articulos' ? '#FFFFFF' : '#003B73',
                                            }}
                                        >
                                            Artículos ({sectorArticulos.length})
                                        </button>
                                    </div>
                                </div>
                            </div>
                            <div style={{ maxHeight: '520px', overflowY: 'auto' }}>
                                {sectorViewMode === 'familias' ? (
                                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.73rem', fontVariantNumeric: 'tabular-nums' }}>
                                        <thead style={{ position: 'sticky', top: 0, background: '#F1F5F9', zIndex: 2 }}>
                                            <tr style={{ borderBottom: '1px solid #CBD5E1', color: '#475569' }}>
                                                <th style={{ padding: '7px 10px', textAlign: 'left' }}>Familia SALUS</th>
                                                <th style={{ padding: '7px 6px', textAlign: 'right' }}>Art.</th>
                                                <th style={{ padding: '7px 6px', textAlign: 'right' }}>Derivada</th>
                                                <th style={{ padding: '7px 10px', textAlign: 'right' }}>Importe ($)</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {sectorPorFamilia.map((g, idx) => {
                                                const isExp = expandedSectorFamilias.has(g.familia);
                                                return (
                                                    <React.Fragment key={g.familia}>
                                                        <tr
                                                            onClick={() => toggleSetItem(setExpandedSectorFamilias, g.familia)}
                                                            style={{
                                                                borderBottom: '1px solid #E2E8F0',
                                                                background: isExp ? '#EFF6FF' : (idx % 2 ? '#F8FAFC' : '#FFFFFF'),
                                                                cursor: 'pointer',
                                                            }}
                                                        >
                                                            <td style={{ padding: '8px 10px', fontWeight: 800, color: '#003B73', display: 'flex', alignItems: 'center', gap: '5px' }}>
                                                                {isExp ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                                                                <div>
                                                                    <div>{g.familia}</div>
                                                                    <div style={{ fontSize: '0.63rem', color: '#64748B', fontWeight: 600 }}>{g.seccion}</div>
                                                                </div>
                                                            </td>
                                                            <td style={{ padding: '8px 6px', textAlign: 'right', fontWeight: 700, color: '#334155' }}>{fmtNum(g.articulosCount)}</td>
                                                            <td style={{ padding: '8px 6px', textAlign: 'right', fontWeight: 800, color: '#0284C7' }}>{fmtNum(g.unidadesDerivadas)}</td>
                                                            <td style={{ padding: '8px 10px', textAlign: 'right', fontWeight: 800, color: '#003B73' }}>{fmtARS(g.importeDerivado)}</td>
                                                        </tr>
                                                        {isExp && g.items.map(a => (
                                                            <tr key={a.id_articulo} style={{ background: '#F8FAFC', borderBottom: '1px solid #F1F5F9' }}>
                                                                <td style={{ padding: '6px 10px 6px 28px', fontWeight: 600, color: '#0F172A' }}>
                                                                    <div>{a.articulo}</div>
                                                                    <div style={{ fontSize: '0.62rem', color: '#64748B' }}>{a.subfamilia}</div>
                                                                </td>
                                                                <td style={{ padding: '6px 6px', textAlign: 'right', color: '#64748B' }}>Ped: {fmtNum(a.unidades_pedidas)}</td>
                                                                <td style={{ padding: '6px 6px', textAlign: 'right', fontWeight: 700, color: '#0284C7' }}>{fmtNum(a.unidades_derivadas)}</td>
                                                                <td style={{ padding: '6px 10px', textAlign: 'right', fontWeight: 700, color: '#0F172A' }}>{fmtARS(a.importe_derivado)}</td>
                                                            </tr>
                                                        ))}
                                                    </React.Fragment>
                                                );
                                            })}
                                            {!loadingSectorArt && sectorPorFamilia.length === 0 && (
                                                <tr>
                                                    <td colSpan={4} style={{ padding: '20px', textAlign: 'center', color: '#94A3B8' }}>
                                                        No hay artículos derivados en el período seleccionado.
                                                    </td>
                                                </tr>
                                            )}
                                        </tbody>
                                    </table>
                                ) : (
                                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.73rem', fontVariantNumeric: 'tabular-nums' }}>
                                        <thead style={{ position: 'sticky', top: 0, background: '#F1F5F9', zIndex: 2 }}>
                                            <tr style={{ borderBottom: '1px solid #CBD5E1', color: '#475569' }}>
                                                <th style={{ padding: '7px 10px', textAlign: 'left' }}>Artículo · Familia</th>
                                                <th style={{ padding: '7px 6px', textAlign: 'right' }}>Pedida</th>
                                                <th style={{ padding: '7px 6px', textAlign: 'right' }}>Derivada</th>
                                                <th style={{ padding: '7px 10px', textAlign: 'right' }}>Importe ($)</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {sectorArticulos.map((a, idx) => (
                                                <tr key={a.id_articulo} style={{ borderBottom: '1px solid #F1F5F9', background: idx % 2 ? '#F8FAFC' : '#FFFFFF' }}>
                                                    <td style={{ padding: '7px 10px', fontWeight: 600, color: '#0F172A' }}>
                                                        <div>{a.articulo}</div>
                                                        <div style={{ fontSize: '0.63rem', color: '#003B73', fontWeight: 700 }}>{a.familia} · {a.subfamilia}</div>
                                                    </td>
                                                    <td style={{ padding: '7px 6px', textAlign: 'right', color: '#64748B' }}>
                                                        {fmtNum(a.unidades_pedidas)}
                                                        {Number(a.unidades_pedidas) > 0 && Number(a.unidades_derivadas) >= Number(a.unidades_pedidas) * 5 && (
                                                            <span title="El sector solicita en bultos/cajas y Depósito entrega en unidades sueltas" style={{ display: 'block', fontSize: '0.6rem', color: '#B45309', fontWeight: 700 }}>
                                                                (bulto→unid)
                                                            </span>
                                                        )}
                                                    </td>
                                                    <td style={{ padding: '7px 6px', textAlign: 'right', fontWeight: 800, color: '#0284C7' }}>{fmtNum(a.unidades_derivadas)}</td>
                                                    <td style={{ padding: '7px 10px', textAlign: 'right', fontWeight: 700, color: '#003B73' }}>{fmtARS(a.importe_derivado)}</td>
                                                </tr>
                                            ))}
                                            {!loadingSectorArt && sectorArticulos.length === 0 && (
                                                <tr>
                                                    <td colSpan={4} style={{ padding: '20px', textAlign: 'center', color: '#94A3B8' }}>
                                                        No hay artículos derivados en el período seleccionado.
                                                    </td>
                                                </tr>
                                            )}
                                        </tbody>
                                    </table>
                                )}
                            </div>
                        </div>
                    </div>

                    {/* Monitor de Pedidos Internos Individuales (FM_PeticionesTraspaso) */}
                    <div style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: '12px', overflow: 'hidden' }}>
                        <div style={{
                            padding: '12px 16px',
                            background: '#F8FAFC',
                            borderBottom: '1px solid #E2E8F0',
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            flexWrap: 'wrap',
                            gap: '10px',
                        }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                <ClipboardList size={16} color="#003B73" />
                                <span style={{ fontSize: '0.88rem', fontWeight: 800, color: '#003B73' }}>
                                    Pedidos Realizados por {selectedSectorDeriv === 'TODOS' ? 'Todos los Sectores' : selectedSectorDeriv} ({fmtNum(pedidosFiltrados.length)})
                                </span>
                            </div>
                            <div style={{ display: 'inline-flex', background: '#E2E8F0', padding: '3px', borderRadius: '8px', gap: '3px' }}>
                                {[
                                    { id: 'TODOS', label: 'Todos' },
                                    { id: 'PENDIENTE', label: 'Pendientes' },
                                    { id: 'SERVIDO', label: 'Servidos' },
                                ].map(st => (
                                    <button
                                        key={st.id}
                                        type="button"
                                        onClick={() => setPedidoEstadoFilter(st.id)}
                                        style={{
                                            padding: '4px 10px',
                                            borderRadius: '6px',
                                            border: 'none',
                                            background: pedidoEstadoFilter === st.id ? '#FFFFFF' : 'transparent',
                                            color: pedidoEstadoFilter === st.id ? '#003B73' : '#475569',
                                            fontWeight: 700,
                                            fontSize: '0.73rem',
                                            cursor: 'pointer',
                                        }}
                                    >
                                        {st.label}
                                    </button>
                                ))}
                            </div>
                        </div>

                        <div style={{ maxHeight: '460px', overflowY: 'auto' }}>
                            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.74rem', fontVariantNumeric: 'tabular-nums' }}>
                                <thead style={{ position: 'sticky', top: 0, background: '#F1F5F9', zIndex: 2 }}>
                                    <tr style={{ borderBottom: '1px solid #CBD5E1', color: '#475569' }}>
                                        <th style={{ padding: '7px 10px', textAlign: 'left', width: '74px' }}># Pedido</th>
                                        <th style={{ padding: '7px 8px', textAlign: 'left' }}>Fecha Pedido</th>
                                        <th style={{ padding: '7px 8px', textAlign: 'left' }}>Sector Solicitante</th>
                                        <th style={{ padding: '7px 8px', textAlign: 'left' }}>Solicitado a</th>
                                        <th style={{ padding: '7px 8px', textAlign: 'center' }}>Estado</th>
                                        <th style={{ padding: '7px 8px', textAlign: 'right' }}>Ítems</th>
                                        <th style={{ padding: '7px 8px', textAlign: 'right' }}>Unid. Pedidas</th>
                                        <th style={{ padding: '7px 10px', textAlign: 'right' }}>Unid. Entregadas</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {pedidosFiltrados.slice(0, 150).map((p, idx) => {
                                        const isOpen = expandedPedidoId === p.id_peticion;
                                        const items = Array.isArray(p.detalle_articulos) ? p.detalle_articulos : [];
                                        return (
                                            <React.Fragment key={p.id_peticion}>
                                                <tr
                                                    onClick={() => setExpandedPedidoId(isOpen ? null : p.id_peticion)}
                                                    style={{ borderBottom: '1px solid #F1F5F9', background: isOpen ? '#EFF6FF' : (idx % 2 ? '#F8FAFC' : '#FFFFFF'), cursor: 'pointer' }}
                                                >
                                                    <td style={{ padding: '7px 10px', fontWeight: 800, color: '#003B73', display: 'flex', alignItems: 'center', gap: '4px' }}>
                                                        {isOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />} #{p.id_peticion}
                                                    </td>
                                                    <td style={{ padding: '7px 8px', color: '#475569' }}>
                                                        {new Date(p.fecha).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })}
                                                    </td>
                                                    <td style={{ padding: '7px 8px', fontWeight: 700, color: '#0F172A' }}>{p.sector}</td>
                                                    <td style={{ padding: '7px 8px', color: '#475569' }}>{p.almacen_origen}</td>
                                                    <td style={{ padding: '7px 8px', textAlign: 'center' }}>
                                                        <span style={{
                                                            fontSize: '0.67rem', fontWeight: 800, padding: '2px 7px', borderRadius: '999px',
                                                            background: p.estado === 'PENDIENTE' ? '#FEF3C7' : '#ECFDF5',
                                                            color: p.estado === 'PENDIENTE' ? '#B45309' : '#047857',
                                                        }}>
                                                            {p.estado}
                                                        </span>
                                                    </td>
                                                    <td style={{ padding: '7px 8px', textAlign: 'right', fontWeight: 700 }}>{fmtNum(p.items_count)}</td>
                                                    <td style={{ padding: '7px 8px', textAlign: 'right', fontWeight: 700, color: '#334155' }}>{fmtNum(p.unidades_pedidas)}</td>
                                                    <td style={{ padding: '7px 10px', textAlign: 'right', fontWeight: 800, color: '#0284C7' }}>{fmtNum(p.unidades_entregadas)}</td>
                                                </tr>
                                                {isOpen && (
                                                    <tr style={{ background: '#F8FAFC', borderBottom: '1px solid #CBD5E1' }}>
                                                        <td colSpan={8} style={{ padding: '10px 18px' }}>
                                                            {p.observaciones && (
                                                                <div style={{ fontSize: '0.72rem', color: '#475569', marginBottom: '6px' }}>
                                                                    <strong>Observaciones:</strong> {p.observaciones}
                                                                </div>
                                                            )}
                                                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(290px, 1fr))', gap: '6px' }}>
                                                                {items.map((it, iIdx) => (
                                                                    <div key={`${p.id_peticion}-${iIdx}`} style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: '6px', padding: '5px 8px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.71rem' }}>
                                                                        <span style={{ fontWeight: 600, color: '#1E293B', marginRight: '8px' }}>{it.articulo}</span>
                                                                        <span style={{ whiteSpace: 'nowrap', color: '#0284C7', fontWeight: 800 }}>
                                                                            Ped: {fmtNum(it.pedida)} · Ent: {fmtNum(it.entregada)}
                                                                        </span>
                                                                    </div>
                                                                ))}
                                                            </div>
                                                        </td>
                                                    </tr>
                                                )}
                                            </React.Fragment>
                                        );
                                    })}
                                    {pedidosFiltrados.length === 0 && (
                                        <tr>
                                            <td colSpan={8} style={{ padding: '20px', textAlign: 'center', color: '#94A3B8' }}>
                                                No se registran pedidos internos para este sector en el período del Telar.
                                            </td>
                                        </tr>
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            )}

            {/* ═══ 2. COMPRAS Y PROVEEDORES (AGRUPADO POR FAMILIA + CURVA ABC + INFLACIÓN) ═══ */}
            {activeTab === 'compras' && (() => {
                const q = comprasSearch.trim().toLowerCase();
                const filteredProv = q
                    ? proveedoresRows.filter(p => String(p.proveedor || '').toLowerCase().includes(q))
                    : proveedoresRows;
                const filteredArt = q
                    ? articulosComprasRows.filter(a =>
                        String(a.articulo || '').toLowerCase().includes(q) ||
                        String(a.familia || '').toLowerCase().includes(q) ||
                        String(a.subfamilia || '').toLowerCase().includes(q) ||
                        String(a.id_articulo || '').includes(q)
                    )
                    : articulosComprasRows;
                const filteredProvTotal = filteredProv.reduce((s, p) => s + Number(p.importe_total || 0), 0);

                // Agrupar artículos comprados por Familia SALUS -> Subfamilias y Artículos
                const famMap = new Map();
                for (const a of filteredArt) {
                    const fam = a.familia || 'Sin clasificar';
                    let g = famMap.get(fam);
                    if (!g) {
                        g = {
                            familia: fam,
                            seccion: a.seccion || 'Sin clasificar',
                            subfamiliasSet: new Set(),
                            articulosCount: 0,
                            cantidad: 0,
                            importeTotal: 0,
                            items: [],
                        };
                        famMap.set(fam, g);
                    }
                    if (a.subfamilia) g.subfamiliasSet.add(a.subfamilia);
                    g.articulosCount += 1;
                    g.cantidad += Number(a.cantidad || 0);
                    g.importeTotal += Number(a.importe_total || 0);
                    g.items.push(a);
                }
                const comprasFamiliasList = Array.from(famMap.values()).sort((x, y) => y.importeTotal - x.importeTotal);
                const totalComprasFam = comprasFamiliasList.reduce((s, g) => s + g.importeTotal, 0);

                return (
                <div style={{ display: 'grid', gridTemplateColumns: 'minmax(310px, 0.95fr) minmax(440px, 1.45fr)', gap: '16px', alignItems: 'start' }}>
                    {/* Ranking Proveedores */}
                    <div style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: '12px', overflow: 'hidden' }}>
                        <div style={{ padding: '12px 14px', background: '#F8FAFC', borderBottom: '1px solid #E2E8F0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <span style={{ fontSize: '0.84rem', fontWeight: 800, color: '#003B73' }}>
                                Proveedores {filterFamilia !== 'TODAS' ? `· ${filterFamilia}` : '(Período Telar)'}
                            </span>
                            <span style={{ fontSize: '0.75rem', fontWeight: 800, color: '#0284C7' }}>{fmtARS(filteredProvTotal, true)}</span>
                        </div>
                        <div style={{ maxHeight: '600px', overflowY: 'auto' }}>
                            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.74rem', fontVariantNumeric: 'tabular-nums' }}>
                                <thead style={{ position: 'sticky', top: 0, background: '#F1F5F9', zIndex: 2 }}>
                                    <tr style={{ borderBottom: '1px solid #CBD5E1', color: '#475569' }}>
                                        <th style={{ padding: '7px 10px', textAlign: 'left' }}>Proveedor</th>
                                        <th style={{ padding: '7px 6px', textAlign: 'right' }}>Rem.</th>
                                        <th style={{ padding: '7px 6px', textAlign: 'right' }}>%</th>
                                        <th style={{ padding: '7px 10px', textAlign: 'right' }}>Importe ($)</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {filteredProv.map((p, idx) => {
                                        const pct = totalProveedoresImp > 0 ? (Number(p.importe_total) / totalProveedoresImp) * 100 : 0;
                                        return (
                                            <tr key={p.id_proveedor} style={{ borderBottom: '1px solid #F1F5F9', background: idx % 2 ? '#F8FAFC' : '#FFFFFF' }}>
                                                <td style={{ padding: '7px 10px', fontWeight: 700, color: '#0F172A' }}>{p.proveedor}</td>
                                                <td style={{ padding: '7px 6px', textAlign: 'right', color: '#64748B' }}>{fmtNum(p.remitos)}</td>
                                                <td style={{ padding: '7px 6px', textAlign: 'right', color: '#64748B' }}>{fmtNum(pct, 1)}%</td>
                                                <td style={{ padding: '7px 10px', textAlign: 'right', fontWeight: 800, color: '#003B73' }}>{fmtARS(p.importe_total)}</td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    </div>

                    {/* Compras Agrupadas por Familia SALUS + Curva ABC & Monitor de Precios */}
                    <div style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: '12px', overflow: 'hidden' }}>
                        <div style={{ padding: '11px 14px', background: '#EFF6FF', borderBottom: '1px solid #BFDBFE', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                            <div>
                                <div style={{ fontSize: '0.84rem', fontWeight: 800, color: '#003B73' }}>
                                    Compras Agrupadas por Familia SALUS ({comprasFamiliasList.length} familias · {filteredArt.length} art.)
                                </div>
                                <div style={{ fontSize: '0.68rem', color: '#475569' }}>
                                    Tocá una Familia para desplegar sus subfamilias y artículos con variación de precio
                                </div>
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                <div style={{ display: 'inline-flex', background: '#DBEAFE', padding: '2px', borderRadius: '6px', gap: '2px' }}>
                                    <button
                                        type="button"
                                        onClick={() => setComprasViewMode('familias')}
                                        style={{
                                            padding: '4px 9px', borderRadius: '5px', border: 'none', cursor: 'pointer', fontSize: '0.7rem', fontWeight: 800,
                                            background: comprasViewMode === 'familias' ? '#003B73' : 'transparent',
                                            color: comprasViewMode === 'familias' ? '#FFFFFF' : '#003B73',
                                        }}
                                    >
                                        Por Familia
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setComprasViewMode('articulos')}
                                        style={{
                                            padding: '4px 9px', borderRadius: '5px', border: 'none', cursor: 'pointer', fontSize: '0.7rem', fontWeight: 800,
                                            background: comprasViewMode === 'articulos' ? '#003B73' : 'transparent',
                                            color: comprasViewMode === 'articulos' ? '#FFFFFF' : '#003B73',
                                        }}
                                    >
                                        Lista Artículos
                                    </button>
                                </div>
                                <button
                                    type="button"
                                    onClick={handleExportFamiliasComprasExcel}
                                    style={{ padding: '5px 10px', borderRadius: '6px', border: 'none', background: '#059669', color: '#FFFFFF', fontSize: '0.71rem', fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                                >
                                    <Download size={12} /> Excel
                                </button>
                            </div>
                        </div>
                        <div style={{ maxHeight: '600px', overflowY: 'auto' }}>
                            {comprasViewMode === 'familias' ? (
                                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.73rem', fontVariantNumeric: 'tabular-nums' }}>
                                    <thead style={{ position: 'sticky', top: 0, background: '#F1F5F9', zIndex: 2 }}>
                                        <tr style={{ borderBottom: '1px solid #CBD5E1', color: '#475569' }}>
                                            <th style={{ padding: '7px 10px', textAlign: 'left' }}>Familia · Subfamilias</th>
                                            <th style={{ padding: '7px 6px', textAlign: 'right' }}>Art.</th>
                                            <th style={{ padding: '7px 6px', textAlign: 'right' }}>Unid.</th>
                                            <th style={{ padding: '7px 6px', textAlign: 'right' }}>%</th>
                                            <th style={{ padding: '7px 10px', textAlign: 'right' }}>Gasto Total ($)</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {comprasFamiliasList.map((g, idx) => {
                                            const isExp = expandedComprasFamilias.has(g.familia);
                                            const pct = totalComprasFam > 0 ? (g.importeTotal / totalComprasFam) * 100 : 0;
                                            return (
                                                <React.Fragment key={g.familia}>
                                                    <tr
                                                        onClick={() => toggleSetItem(setExpandedComprasFamilias, g.familia)}
                                                        style={{
                                                            borderBottom: '1px solid #E2E8F0',
                                                            background: isExp ? '#EFF6FF' : (idx % 2 ? '#F8FAFC' : '#FFFFFF'),
                                                            cursor: 'pointer',
                                                        }}
                                                    >
                                                        <td style={{ padding: '8px 10px', fontWeight: 800, color: '#003B73' }}>
                                                            <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                                                                {isExp ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                                                                <span>{g.familia}</span>
                                                            </div>
                                                            <div style={{ fontSize: '0.64rem', color: '#64748B', fontWeight: 600, paddingLeft: '19px' }}>
                                                                {g.seccion} · {g.subfamiliasSet.size} subfam.
                                                            </div>
                                                        </td>
                                                        <td style={{ padding: '8px 6px', textAlign: 'right', fontWeight: 700, color: '#334155' }}>{fmtNum(g.articulosCount)}</td>
                                                        <td style={{ padding: '8px 6px', textAlign: 'right', color: '#475569' }}>{fmtNum(g.cantidad)}</td>
                                                        <td style={{ padding: '8px 6px', textAlign: 'right', color: '#0284C7', fontWeight: 700 }}>{fmtNum(pct, 1)}%</td>
                                                        <td style={{ padding: '8px 10px', textAlign: 'right', fontWeight: 800, color: '#003B73' }}>{fmtARS(g.importeTotal)}</td>
                                                    </tr>
                                                    {isExp && g.items.map(a => {
                                                        const varPct = Number(a.variacion_pct || 0);
                                                        return (
                                                            <tr key={a.id_articulo} style={{ background: '#F8FAFC', borderBottom: '1px solid #F1F5F9' }}>
                                                                <td style={{ padding: '6px 10px 6px 28px', fontWeight: 600, color: '#0F172A' }}>
                                                                    <div>{a.articulo}</div>
                                                                    <div style={{ fontSize: '0.63rem', color: '#64748B' }}>
                                                                        Subfam: <strong>{a.subfamilia}</strong> · P. Prom: {fmtARS(a.precio_prom_periodo)}
                                                                    </div>
                                                                </td>
                                                                <td style={{ padding: '6px 6px', textAlign: 'right', color: '#64748B', fontSize: '0.68rem' }}>
                                                                    {a.proveedores_count} prov.
                                                                </td>
                                                                <td style={{ padding: '6px 6px', textAlign: 'right', color: '#334155', fontWeight: 600 }}>{fmtNum(a.cantidad)}</td>
                                                                <td style={{ padding: '6px 6px', textAlign: 'right' }}>
                                                                    <span style={{
                                                                        padding: '1px 5px', borderRadius: '5px', fontWeight: 700, fontSize: '0.65rem',
                                                                        background: varPct >= 50 ? '#FEE2E2' : varPct >= 20 ? '#FEF3C7' : '#ECFDF5',
                                                                        color: varPct >= 50 ? '#B91C1C' : varPct >= 20 ? '#B45309' : '#047857',
                                                                    }}>
                                                                        +{fmtNum(varPct, 1)}%
                                                                    </span>
                                                                </td>
                                                                <td style={{ padding: '6px 10px', textAlign: 'right', fontWeight: 700, color: '#0F172A' }}>{fmtARS(a.importe_total)}</td>
                                                            </tr>
                                                        );
                                                    })}
                                                </React.Fragment>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            ) : (
                                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.73rem', fontVariantNumeric: 'tabular-nums' }}>
                                    <thead style={{ position: 'sticky', top: 0, background: '#F1F5F9', zIndex: 2 }}>
                                        <tr style={{ borderBottom: '1px solid #CBD5E1', color: '#475569' }}>
                                            <th style={{ padding: '7px 10px', textAlign: 'left' }}>Artículo · Familia</th>
                                            <th style={{ padding: '7px 6px', textAlign: 'right' }}>Cant.</th>
                                            <th style={{ padding: '7px 6px', textAlign: 'right' }}>Precio Prom.</th>
                                            <th style={{ padding: '7px 6px', textAlign: 'right' }}>Var. vs Mín Hist.</th>
                                            <th style={{ padding: '7px 10px', textAlign: 'right' }}>Gasto Total ($)</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {filteredArt.map((a, idx) => {
                                            const varPct = Number(a.variacion_pct || 0);
                                            return (
                                                <tr key={a.id_articulo} style={{ borderBottom: '1px solid #F1F5F9', background: idx % 2 ? '#F8FAFC' : '#FFFFFF' }}>
                                                    <td style={{ padding: '7px 10px', fontWeight: 600, color: '#0F172A' }}>
                                                        <div>{a.articulo}</div>
                                                        <div style={{ fontSize: '0.63rem', color: '#003B73', fontWeight: 700 }}>{a.familia} · {a.subfamilia}</div>
                                                    </td>
                                                    <td style={{ padding: '7px 6px', textAlign: 'right', color: '#475569' }}>{fmtNum(a.cantidad)}</td>
                                                    <td style={{ padding: '7px 6px', textAlign: 'right', color: '#334155', fontWeight: 600 }}>{fmtARS(a.precio_prom_periodo)}</td>
                                                    <td style={{ padding: '7px 6px', textAlign: 'right' }}>
                                                        <span style={{
                                                            padding: '2px 6px', borderRadius: '5px', fontWeight: 700, fontSize: '0.68rem',
                                                            background: varPct >= 50 ? '#FEE2E2' : varPct >= 20 ? '#FEF3C7' : '#ECFDF5',
                                                            color: varPct >= 50 ? '#B91C1C' : varPct >= 20 ? '#B45309' : '#047857',
                                                        }}>
                                                            +{fmtNum(varPct, 1)}%
                                                        </span>
                                                    </td>
                                                    <td style={{ padding: '7px 10px', textAlign: 'right', fontWeight: 800, color: '#003B73' }}>{fmtARS(a.importe_total)}</td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            )}
                        </div>
                    </div>
                </div>
                );
            })()}

            {/* ═══ 3. CONSUMO POR SERVICIO Y ALMACÉN ═══ */}
            {activeTab === 'consumo' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                    <div style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: '12px', padding: '16px 18px' }}>
                        <div style={{ fontSize: '0.9rem', fontWeight: 800, color: '#003B73', marginBottom: '10px' }}>
                            Consumo Valorizado por Almacén / Servicio (Período Telar)
                        </div>
                        <div style={{ width: '100%', height: 320 }}>
                            <ResponsiveContainer>
                                <BarChart data={rankingAlmacenes.slice(0, 12)} layout="vertical" margin={{ top: 4, right: 24, left: 10, bottom: 4 }}>
                                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" horizontal={false} />
                                    <XAxis type="number" tickFormatter={v => fmtARS(v, true)} tick={{ fontSize: 11, fill: '#64748B' }} />
                                    <YAxis type="category" dataKey="almacen" width={180} tick={{ fontSize: 11, fill: '#334155', fontWeight: 600 }} />
                                    <Tooltip formatter={v => [fmtARS(v), 'Consumo']} contentStyle={{ borderRadius: '8px', fontSize: '0.78rem' }} />
                                    <Bar dataKey="consumoImp" fill="#0284C7" radius={[0, 6, 6, 0]} maxBarSize={22} />
                                </BarChart>
                            </ResponsiveContainer>
                        </div>
                    </div>

                    {/* Top 50 Artículos más consumidos (últimos 30 días) */}
                    <div style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: '12px', overflow: 'hidden' }}>
                        <div style={{ padding: '12px 16px', background: '#F8FAFC', borderBottom: '1px solid #E2E8F0', fontSize: '0.86rem', fontWeight: 800, color: '#003B73' }}>
                            Top 50 Artículos de Mayor Consumo Valorizado (Últimos 30 días)
                        </div>
                        <div style={{ maxHeight: '460px', overflowY: 'auto' }}>
                            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.75rem', fontVariantNumeric: 'tabular-nums' }}>
                                <thead style={{ position: 'sticky', top: 0, background: '#F1F5F9' }}>
                                    <tr style={{ borderBottom: '1px solid #CBD5E1', color: '#475569' }}>
                                        <th style={{ padding: '7px 10px', textAlign: 'left' }}>Artículo</th>
                                        <th style={{ padding: '7px 8px', textAlign: 'left' }}>Almacén</th>
                                        <th style={{ padding: '7px 8px', textAlign: 'right' }}>Consumo 30d</th>
                                        <th style={{ padding: '7px 8px', textAlign: 'right' }}>Consumo 90d</th>
                                        <th style={{ padding: '7px 8px', textAlign: 'right' }}>Stock Actual</th>
                                        <th style={{ padding: '7px 10px', textAlign: 'right' }}>Consumo 30d ($)</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {[...scopedStock]
                                        .sort((a, b) => (b.consumo_30d * b.ultimo_precio_compra) - (a.consumo_30d * a.ultimo_precio_compra))
                                        .slice(0, 50)
                                        .map((s, idx) => (
                                            <tr key={`${s.id_articulo}-${s.id_almacen}`} style={{ borderBottom: '1px solid #F1F5F9', background: idx % 2 ? '#F8FAFC' : '#FFFFFF' }}>
                                                <td style={{ padding: '7px 10px', fontWeight: 700, color: '#0F172A' }}>{s.articulo}</td>
                                                <td style={{ padding: '7px 8px', color: '#475569' }}>{s.almacen}</td>
                                                <td style={{ padding: '7px 8px', textAlign: 'right', fontWeight: 700 }}>{fmtNum(s.consumo_30d)}</td>
                                                <td style={{ padding: '7px 8px', textAlign: 'right', color: '#64748B' }}>{fmtNum(s.consumo_90d)}</td>
                                                <td style={{ padding: '7px 8px', textAlign: 'right', color: s.stock_actual <= 0 ? '#B91C1C' : '#0F172A', fontWeight: 700 }}>{fmtNum(s.stock_actual)}</td>
                                                <td style={{ padding: '7px 10px', textAlign: 'right', fontWeight: 800, color: '#059669' }}>{fmtARS(s.consumo_30d * s.ultimo_precio_compra)}</td>
                                            </tr>
                                        ))}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            )}

            {/* ═══ 4. STOCK, COBERTURA Y REPOSICIÓN ═══ */}
            {activeTab === 'stock' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    {/* Chips de estado */}
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center', justifyContent: 'space-between' }}>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                            {[
                                { id: 'TODOS', label: `Todos (${fmtNum(scopedStock.length)})` },
                                ...Object.entries(ESTADO_META).map(([k, m]) => ({
                                    id: k,
                                    label: `${m.label} (${fmtNum(scopedStock.filter(s => s.estado_stock === k).length)})`,
                                    meta: m,
                                })),
                            ].map(chip => {
                                const active = filterEstadoStock === chip.id;
                                return (
                                    <button
                                        key={chip.id}
                                        type="button"
                                        onClick={() => setFilterEstadoStock(chip.id)}
                                        style={{
                                            padding: '6px 11px',
                                            borderRadius: '999px',
                                            border: `1px solid ${active ? '#003B73' : (chip.meta?.border || '#CBD5E1')}`,
                                            background: active ? '#003B73' : (chip.meta?.bg || '#FFFFFF'),
                                            color: active ? '#FFFFFF' : (chip.meta?.color || '#334155'),
                                            fontSize: '0.73rem',
                                            fontWeight: 700,
                                            cursor: 'pointer',
                                        }}
                                    >
                                        {chip.label}
                                    </button>
                                );
                            })}
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                            <div style={{ display: 'inline-flex', background: '#E2E8F0', padding: '3px', borderRadius: '8px', gap: '2px' }}>
                                <button
                                    type="button"
                                    onClick={() => setStockViewMode('familias')}
                                    style={{
                                        padding: '5px 10px', borderRadius: '6px', border: 'none', cursor: 'pointer', fontSize: '0.73rem', fontWeight: 800,
                                        background: stockViewMode === 'familias' ? '#003B73' : 'transparent',
                                        color: stockViewMode === 'familias' ? '#FFFFFF' : '#475569',
                                    }}
                                >
                                    Por Familia ({stockPorFamilia.length})
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setStockViewMode('articulos')}
                                    style={{
                                        padding: '5px 10px', borderRadius: '6px', border: 'none', cursor: 'pointer', fontSize: '0.73rem', fontWeight: 800,
                                        background: stockViewMode === 'articulos' ? '#003B73' : 'transparent',
                                        color: stockViewMode === 'articulos' ? '#FFFFFF' : '#475569',
                                    }}
                                >
                                    Todos los Ítems ({fmtNum(stockFiltrado.length)})
                                </button>
                            </div>
                            <div style={{ position: 'relative' }}>
                                <Search size={14} color="#94A3B8" style={{ position: 'absolute', left: '9px', top: '50%', transform: 'translateY(-50%)' }} />
                                <input
                                    type="text"
                                    value={searchTerm}
                                    onChange={e => setSearchTerm(e.target.value)}
                                    placeholder="Buscar familia, artículo o almacén..."
                                    style={{ padding: '6px 10px 6px 28px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.76rem', width: '240px' }}
                                />
                            </div>
                        </div>
                    </div>

                    <div style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: '12px', overflow: 'hidden' }}>
                        <div style={{ maxHeight: '580px', overflow: 'auto' }}>
                            {stockViewMode === 'familias' ? (
                                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.74rem', fontVariantNumeric: 'tabular-nums' }}>
                                    <thead style={{ position: 'sticky', top: 0, background: '#F1F5F9', zIndex: 2 }}>
                                        <tr style={{ borderBottom: '1px solid #CBD5E1', color: '#334155' }}>
                                            <th style={{ padding: '8px 12px', textAlign: 'left' }}>Familia SALUS · Sección</th>
                                            <th style={{ padding: '8px 8px', textAlign: 'right' }}>Ítems</th>
                                            <th style={{ padding: '8px 8px', textAlign: 'center' }}>Quiebres / Crít.</th>
                                            <th style={{ padding: '8px 8px', textAlign: 'center' }}>A Reponer</th>
                                            <th style={{ padding: '8px 8px', textAlign: 'right' }}>Sugerencia Compra</th>
                                            <th style={{ padding: '8px 12px', textAlign: 'right' }}>Valor Stock ($)</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {stockPorFamilia.map((g, idx) => {
                                            const isExp = expandedStockFamilias.has(g.familia);
                                            return (
                                                <React.Fragment key={g.familia}>
                                                    <tr
                                                        onClick={() => toggleSetItem(setExpandedStockFamilias, g.familia)}
                                                        style={{
                                                            borderBottom: '1px solid #E2E8F0',
                                                            background: isExp ? '#EFF6FF' : (idx % 2 ? '#F8FAFC' : '#FFFFFF'),
                                                            cursor: 'pointer',
                                                        }}
                                                    >
                                                        <td style={{ padding: '9px 12px', fontWeight: 800, color: '#003B73' }}>
                                                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                                                {isExp ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                                                                <span>{g.familia}</span>
                                                                <span style={{ fontSize: '0.67rem', color: '#64748B', fontWeight: 600 }}>({g.seccion})</span>
                                                            </div>
                                                        </td>
                                                        <td style={{ padding: '9px 8px', textAlign: 'right', fontWeight: 700, color: '#334155' }}>{fmtNum(g.itemsCount)}</td>
                                                        <td style={{ padding: '9px 8px', textAlign: 'center' }}>
                                                            {g.quiebres > 0 ? (
                                                                <span style={{ background: '#FEE2E2', color: '#B91C1C', padding: '2px 8px', borderRadius: '999px', fontWeight: 800, fontSize: '0.69rem' }}>
                                                                    {g.quiebres}
                                                                </span>
                                                            ) : <span style={{ color: '#CBD5E1' }}>0</span>}
                                                        </td>
                                                        <td style={{ padding: '9px 8px', textAlign: 'center' }}>
                                                            {g.reponer > 0 ? (
                                                                <span style={{ background: '#FEF3C7', color: '#B45309', padding: '2px 8px', borderRadius: '999px', fontWeight: 800, fontSize: '0.69rem' }}>
                                                                    {g.reponer}
                                                                </span>
                                                            ) : <span style={{ color: '#CBD5E1' }}>0</span>}
                                                        </td>
                                                        <td style={{ padding: '9px 8px', textAlign: 'right', fontWeight: 800, color: g.sugerenciaTotal > 0 ? '#0284C7' : '#CBD5E1' }}>
                                                            {g.sugerenciaTotal > 0 ? `+${fmtNum(g.sugerenciaTotal)}` : '—'}
                                                        </td>
                                                        <td style={{ padding: '9px 12px', textAlign: 'right', fontWeight: 800, color: '#003B73' }}>{fmtARS(g.valorStock)}</td>
                                                    </tr>
                                                    {isExp && g.items.slice(0, 150).map(s => {
                                                        const meta = ESTADO_META[s.estado_stock] || ESTADO_META.OPTIMO;
                                                        return (
                                                            <tr key={`${s.id_articulo}-${s.id_almacen}`} style={{ background: '#F8FAFC', borderBottom: '1px solid #F1F5F9' }}>
                                                                <td style={{ padding: '6px 12px 6px 32px', fontWeight: 600, color: '#0F172A' }}>
                                                                    <div>{s.articulo}</div>
                                                                    <div style={{ fontSize: '0.64rem', color: '#64748B' }}>{s.almacen} · Subfam: {s.subfamilia || '—'}</div>
                                                                </td>
                                                                <td style={{ padding: '6px 8px', textAlign: 'right', fontWeight: 800, color: s.stock_actual <= 0 ? '#B91C1C' : '#0F172A' }}>
                                                                    Stock: {fmtNum(s.stock_actual)}
                                                                </td>
                                                                <td style={{ padding: '6px 8px', textAlign: 'center' }}>
                                                                    <span style={{ fontSize: '0.65rem', fontWeight: 800, padding: '2px 6px', borderRadius: '999px', background: meta.bg, color: meta.color, border: `1px solid ${meta.border}` }}>
                                                                        {meta.label}
                                                                    </span>
                                                                </td>
                                                                <td style={{ padding: '6px 8px', textAlign: 'center', fontWeight: 700, color: meta.color }}>
                                                                    {s.dias_cobertura !== null ? `${fmtNum(s.dias_cobertura, 1)} d` : '—'}
                                                                </td>
                                                                <td style={{ padding: '6px 8px', textAlign: 'right', fontWeight: 800, color: s.sugerencia_compra > 0 ? '#0284C7' : '#CBD5E1' }}>
                                                                    {s.sugerencia_compra > 0 ? `+${fmtNum(s.sugerencia_compra)}` : '—'}
                                                                </td>
                                                                <td style={{ padding: '6px 12px', textAlign: 'right', fontWeight: 700, color: '#0F172A' }}>{fmtARS(s.valor_stock)}</td>
                                                            </tr>
                                                        );
                                                    })}
                                                </React.Fragment>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            ) : (
                                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.74rem', fontVariantNumeric: 'tabular-nums' }}>
                                    <thead style={{ position: 'sticky', top: 0, background: '#F1F5F9', zIndex: 2 }}>
                                        <tr style={{ borderBottom: '1px solid #CBD5E1', color: '#334155' }}>
                                            <th style={{ padding: '8px 10px', textAlign: 'left' }}>Artículo · Familia</th>
                                            <th style={{ padding: '8px 8px', textAlign: 'left' }}>Almacén</th>
                                            <th style={{ padding: '8px 8px', textAlign: 'center' }}>Estado</th>
                                            <th style={{ padding: '8px 8px', textAlign: 'right' }}>Stock Actual</th>
                                            <th style={{ padding: '8px 8px', textAlign: 'right', color: '#047857' }}>Entradas 30d</th>
                                            <th style={{ padding: '8px 8px', textAlign: 'right', color: '#0369A1' }}>Salidas 30d</th>
                                            <th style={{ padding: '8px 8px', textAlign: 'right', color: '#475569' }}>Salidas 90d</th>
                                            <th style={{ padding: '8px 8px', textAlign: 'right' }}>Cobertura</th>
                                            <th style={{ padding: '8px 8px', textAlign: 'right' }}>Sugerencia Compra</th>
                                            <th style={{ padding: '8px 10px', textAlign: 'right' }}>Valor Stock ($)</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {stockFiltrado.slice(0, 300).map((s, idx) => {
                                            const meta = ESTADO_META[s.estado_stock] || ESTADO_META.OPTIMO;
                                            return (
                                                <tr key={`${s.id_articulo}-${s.id_almacen}`} style={{ borderBottom: '1px solid #F1F5F9', background: idx % 2 ? '#F8FAFC' : '#FFFFFF' }}>
                                                    <td style={{ padding: '7px 10px', fontWeight: 700, color: '#0F172A' }}>
                                                        <div>{s.articulo}</div>
                                                        <div style={{ fontSize: '0.64rem', color: '#003B73', fontWeight: 700 }}>{s.familia || 'Sin clasificar'} · {s.subfamilia || '—'}</div>
                                                    </td>
                                                    <td style={{ padding: '7px 8px', color: '#475569' }}>{s.almacen}</td>
                                                    <td style={{ padding: '7px 8px', textAlign: 'center' }}>
                                                        <span style={{ fontSize: '0.67rem', fontWeight: 800, padding: '2px 7px', borderRadius: '999px', background: meta.bg, color: meta.color, border: `1px solid ${meta.border}` }}>
                                                            {meta.label}
                                                        </span>
                                                    </td>
                                                    <td style={{ padding: '7px 8px', textAlign: 'right', fontWeight: 800, color: s.stock_actual <= 0 ? '#B91C1C' : '#0F172A' }}>{fmtNum(s.stock_actual)}</td>
                                                    <td style={{ padding: '7px 8px', textAlign: 'right', color: (s.entradas_30d || 0) > 0 ? '#047857' : '#CBD5E1', fontWeight: (s.entradas_30d || 0) > 0 ? 700 : 400 }}>
                                                        {(s.entradas_30d || 0) > 0 ? `+${fmtNum(s.entradas_30d)}` : '0'}
                                                    </td>
                                                    <td style={{ padding: '7px 8px', textAlign: 'right', color: (s.salidas_30d || 0) > 0 ? '#0369A1' : '#CBD5E1', fontWeight: (s.salidas_30d || 0) > 0 ? 700 : 400 }}>
                                                        {fmtNum(s.salidas_30d ?? s.consumo_30d ?? 0)}
                                                    </td>
                                                    <td style={{ padding: '7px 8px', textAlign: 'right', color: '#475569' }}>
                                                        {fmtNum(s.salidas_90d ?? s.consumo_90d ?? 0)}
                                                    </td>
                                                    <td style={{ padding: '7px 8px', textAlign: 'right', fontWeight: 700, color: meta.color }}>
                                                        {s.dias_cobertura !== null ? `${fmtNum(s.dias_cobertura, 1)} d` : '—'}
                                                    </td>
                                                    <td style={{ padding: '7px 8px', textAlign: 'right', fontWeight: 800, color: s.sugerencia_compra > 0 ? '#0284C7' : '#CBD5E1' }}>
                                                        {s.sugerencia_compra > 0 ? `+${fmtNum(s.sugerencia_compra)}` : '—'}
                                                    </td>
                                                    <td style={{ padding: '7px 10px', textAlign: 'right', fontWeight: 700, color: '#003B73' }}>{fmtARS(s.valor_stock)}</td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            )}
                        </div>
                    </div>
                </div>
            )}

            {/* ═══ 5. AUDITORÍA (REGULARIZACIONES REG & LOTES VENCIDOS) ═══ */}
            {activeTab === 'auditoria' && (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(440px, 1fr))', gap: '16px' }}>
                    <div style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: '12px', overflow: 'hidden' }}>
                        <div style={{ padding: '12px 14px', background: '#FEF2F2', borderBottom: '1px solid #FECACA' }}>
                            <div style={{ fontSize: '0.86rem', fontWeight: 800, color: '#991B1B' }}>Regularizaciones y Ajustes de Inventario (REG — Período Telar)</div>
                            <div style={{ fontSize: '0.72rem', color: '#B91C1C' }}>
                                Diferencias entre stock físico y sistema (ajustes positivos vs. mermas/faltantes)
                            </div>
                        </div>
                        <div style={{ maxHeight: '500px', overflowY: 'auto' }}>
                            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.74rem', fontVariantNumeric: 'tabular-nums' }}>
                                <thead style={{ background: '#F8FAFC' }}>
                                    <tr style={{ borderBottom: '1px solid #E2E8F0', color: '#475569' }}>
                                        <th style={{ padding: '7px 10px', textAlign: 'left' }}>Almacén</th>
                                        <th style={{ padding: '7px 8px', textAlign: 'right' }}>Ajustes (+)</th>
                                        <th style={{ padding: '7px 8px', textAlign: 'right' }}>Mermas (-)</th>
                                        <th style={{ padding: '7px 10px', textAlign: 'right' }}>Impacto Neto ($)</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {rankingAlmacenes
                                        .filter(a => a.regPos > 0 || a.regNeg > 0)
                                        .sort((a, b) => Math.abs(b.regNetoImp) - Math.abs(a.regNetoImp))
                                        .map((a, idx) => (
                                            <tr key={a.almacen} style={{ borderBottom: '1px solid #F1F5F9', background: idx % 2 ? '#F8FAFC' : '#FFFFFF' }}>
                                                <td style={{ padding: '7px 10px', fontWeight: 700, color: '#0F172A' }}>{a.almacen}</td>
                                                <td style={{ padding: '7px 8px', textAlign: 'right', color: '#059669' }}>+{fmtNum(a.regPos)}</td>
                                                <td style={{ padding: '7px 8px', textAlign: 'right', color: '#DC2626' }}>-{fmtNum(a.regNeg)}</td>
                                                <td style={{ padding: '7px 10px', textAlign: 'right', fontWeight: 800, color: a.regNetoImp < 0 ? '#B91C1C' : '#047857' }}>
                                                    {fmtARS(a.regNetoImp)}
                                                </td>
                                            </tr>
                                        ))}
                                </tbody>
                            </table>
                        </div>
                    </div>

                    <div style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: '12px', overflow: 'hidden' }}>
                        <div style={{ padding: '12px 14px', background: '#FFFBEB', borderBottom: '1px solid #FDE68A' }}>
                            <div style={{ fontSize: '0.86rem', fontWeight: 800, color: '#92400E' }}>Saneamiento de Lotes con Caducidad Vencida en SALUS</div>
                            <div style={{ fontSize: '0.72rem', color: '#B45309' }}>
                                Total detectado: {fmtNum(kpis.vencidosTotal)} lotes con stock &gt; 0 y fecha vencida para revisión de Farmacia
                            </div>
                        </div>
                        <div style={{ maxHeight: '500px', overflowY: 'auto' }}>
                            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.74rem', fontVariantNumeric: 'tabular-nums' }}>
                                <thead style={{ background: '#F8FAFC' }}>
                                    <tr style={{ borderBottom: '1px solid #E2E8F0', color: '#475569' }}>
                                        <th style={{ padding: '7px 10px', textAlign: 'left' }}>Artículo</th>
                                        <th style={{ padding: '7px 8px', textAlign: 'left' }}>Almacén</th>
                                        <th style={{ padding: '7px 8px', textAlign: 'right' }}>Lotes Venc.</th>
                                        <th style={{ padding: '7px 10px', textAlign: 'right' }}>Stock Actual</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {scopedStock
                                        .filter(s => s.lotes_vencidos > 0)
                                        .sort((a, b) => b.lotes_vencidos - a.lotes_vencidos)
                                        .slice(0, 100)
                                        .map((s, idx) => (
                                            <tr key={`${s.id_articulo}-${s.id_almacen}`} style={{ borderBottom: '1px solid #F1F5F9', background: idx % 2 ? '#F8FAFC' : '#FFFFFF' }}>
                                                <td style={{ padding: '7px 10px', fontWeight: 700, color: '#0F172A' }}>{s.articulo}</td>
                                                <td style={{ padding: '7px 8px', color: '#475569' }}>{s.almacen}</td>
                                                <td style={{ padding: '7px 8px', textAlign: 'right', fontWeight: 800, color: '#B45309' }}>{fmtNum(s.lotes_vencidos)}</td>
                                                <td style={{ padding: '7px 10px', textAlign: 'right', fontWeight: 700 }}>{fmtNum(s.stock_actual)}</td>
                                            </tr>
                                        ))}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            )}

            {/* ═══ 6. EXPLORADOR NOMINAL Y EXCEL ═══ */}
            {activeTab === 'explorador' && (
                <div style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: '12px', padding: '20px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
                        <div>
                            <div style={{ fontSize: '0.96rem', fontWeight: 800, color: '#003B73' }}>Centro de Exportación y Auditoría Logística</div>
                            <div style={{ fontSize: '0.76rem', color: '#64748B' }}>Descargá planillas listas para Compras, Farmacia y Dirección Médica.</div>
                        </div>
                        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                            <button
                                type="button"
                                onClick={handleExportFamiliasComprasExcel}
                                style={{ padding: '9px 16px', borderRadius: '8px', border: 'none', background: '#003B73', color: '#FFFFFF', fontWeight: 700, fontSize: '0.8rem', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                            >
                                <FolderTree size={15} /> Descargar Compras Agrupadas por Familia (.xlsx)
                            </button>
                            <button
                                type="button"
                                onClick={() => handleExportExcel(true)}
                                style={{ padding: '9px 16px', borderRadius: '8px', border: 'none', background: '#0284C7', color: '#FFFFFF', fontWeight: 700, fontSize: '0.8rem', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                            >
                                <Download size={15} /> Descargar Planilla Sugerencia de Compras (.xlsx)
                            </button>
                            <button
                                type="button"
                                onClick={() => handleExportExcel(false)}
                                style={{ padding: '9px 16px', borderRadius: '8px', border: '1px solid #059669', background: '#ECFDF5', color: '#065F46', fontWeight: 700, fontSize: '0.8rem', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                            >
                                <FileSpreadsheet size={15} /> Descargar Inventario Completo Valorizado (.xlsx)
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
