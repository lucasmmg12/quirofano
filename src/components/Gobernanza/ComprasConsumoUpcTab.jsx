import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
    Pill, Package, Building2, FileSpreadsheet, Search, AlertTriangle,
    CheckCircle2, Download, Layers, RefreshCw, ShieldCheck, ChevronDown, ChevronRight
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { supabase } from '../../lib/supabase';

const CLINICO_8_ORDER = [
    { key: 'INTERNADO (SLS)', label: 'Internado' },
    { key: 'UCI', label: 'UCI' },
    { key: 'QUIROFANO (SLS)', label: 'Quirófano' },
    { key: 'NEONATOLOGIA (SLS)', label: 'Neonatología' },
    { key: 'PEDIATRIA (SLS)', label: 'Pediatría' },
    { key: 'SHOCK ROOM', label: 'Shock Room' },
    { key: 'TOMOGRAFIA', label: 'Tomografía' },
    { key: 'HEMODINAMIA', label: 'Hemodinamia' },
];

const EXCLUDED_FOR_OTROS_LOG = [
    'HEMODINAMIA',
    'INTERNADO (SLS)',
    'NEONATOLOGIA (SLS)',
    'PEDIATRIA (SLS)',
    'QUIROFANO (SLS)',
    'SHOCK ROOM',
    'TOMOGRAFIA',
    'TRÁNSITO (SLS)',
    'UCI',
];

function fmtARS(n, dec = 0) {
    if (n === null || n === undefined || isNaN(n)) return '—';
    return Number(n).toLocaleString('es-AR', {
        style: 'currency',
        currency: 'ARS',
        minimumFractionDigits: dec,
        maximumFractionDigits: dec,
    });
}

function fmtNum(n, dec = 0) {
    if (n === null || n === undefined || isNaN(n)) return '—';
    return Number(n).toLocaleString('es-AR', {
        minimumFractionDigits: dec,
        maximumFractionDigits: dec,
    });
}

function normKey(s) {
    return String(s || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toUpperCase()
        .trim();
}

export default function ComprasConsumoUpcTab({ defaultYm = null }) {
    const [availableYms, setAvailableYms] = useState([]);
    const [selectedYm, setSelectedYm] = useState(defaultYm || '2026-10');
    const [rows, setRows] = useState([]);
    const [loading, setLoading] = useState(true);
    const [universo, setUniverso] = useState('CLINICO_8'); // 'CLINICO_8' | 'OTROS_SECTORES'
    const [modalidadFilter, setModalidadFilter] = useState('ALL');
    const [familiaFilter, setFamiliaFilter] = useState('TODAS');
    const [viewModeUpc, setViewModeUpc] = useState('familias'); // 'familias' | 'articulos'
    const [expandedFamiliasUpc, setExpandedFamiliasUpc] = useState(() => new Set());
    const [searchArt, setSearchArt] = useState('');
    const [showLog, setShowLog] = useState(false);

    const toggleFamiliaUpc = (fam) => {
        setExpandedFamiliasUpc(prev => {
            const next = new Set(prev);
            if (next.has(fam)) next.delete(fam);
            else next.add(fam);
            return next;
        });
    };

    // Cargar meses disponibles
    useEffect(() => {
        let active = true;
        (async () => {
            const { data } = await supabase
                .from('gob_ccs_consumo_upc_mensual')
                .select('ym')
                .order('ym', { ascending: false })
                .limit(3000);
            if (!active || !data) return;
            const unique = Array.from(new Set(data.map(d => d.ym).filter(Boolean))).sort().reverse();
            setAvailableYms(unique);
            if (unique.length > 0 && !unique.includes(selectedYm)) {
                setSelectedYm(unique[0]);
            }
        })();
        return () => { active = false; };
    }, []);

    const fetchMonth = useCallback(async (ym) => {
        if (!ym) return;
        setLoading(true);
        try {
            let all = [];
            let from = 0;
            const PAGE = 1000;
            while (true) {
                const { data, error } = await supabase
                    .from('gob_ccs_consumo_upc_mensual')
                    .select('*')
                    .eq('ym', ym)
                    .range(from, from + PAGE - 1);
                if (error) {
                    console.error('[ComprasConsumoUpcTab] Error:', error.message);
                    break;
                }
                if (!data || data.length === 0) break;
                all.push(...data);
                if (data.length < PAGE) break;
                from += PAGE;
            }
            setRows(all);
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        fetchMonth(selectedYm);
    }, [selectedYm, fetchMonth]);

    // Totales ejecutivos del mes
    const kpis = useMemo(() => {
        let medClin = 0;
        let descDirecto = 0;
        let descNc = 0;
        let otrosMed = 0;
        let otrosDesc = 0;
        const sinPrecioMap = new Map();

        for (const r of rows) {
            const imp = Number(r.importe_upc || 0);
            if (r.modalidad === 'MED_TRASPASO') medClin += imp;
            else if (r.modalidad === 'DESC_DIRECTO_PACIENTE') descDirecto += imp;
            else if (r.modalidad === 'DESC_NO_APLICADO_NC') descNc += imp;
            else if (r.modalidad === 'OTROS_MED') otrosMed += imp;
            else if (r.modalidad === 'OTROS_DESC') otrosDesc += imp;

            if (Number(r.upc || 0) <= 0 && !sinPrecioMap.has(r.id_articulo)) {
                sinPrecioMap.set(r.id_articulo, {
                    id_articulo: r.id_articulo,
                    articulo: r.articulo,
                    seccion: r.seccion,
                    cantidad: Number(r.cantidad || 0),
                });
            }
        }
        return {
            medClin,
            descDirecto,
            descNc,
            descClinTotal: descDirecto + descNc,
            otrosMed,
            otrosDesc,
            otrosTotal: otrosMed + otrosDesc,
            granTotal: medClin + descDirecto + descNc + otrosMed + otrosDesc,
            sinPrecio: Array.from(sinPrecioMap.values()),
        };
    }, [rows]);

    // Resumen por sector (según universo seleccionado)
    const resumenSectores = useMemo(() => {
        const map = new Map();
        if (universo === 'CLINICO_8') {
            for (const c of CLINICO_8_ORDER) {
                map.set(c.key, {
                    almacen: c.key,
                    label: c.label,
                    med: 0,
                    descDirecto: 0,
                    descNc: 0,
                    total: 0,
                });
            }
        }
        for (const r of rows) {
            if (r.grupo_sector !== universo) continue;
            const k = universo === 'CLINICO_8' ? normKey(r.almacen) : r.almacen;
            let entry = map.get(k);
            if (!entry) {
                entry = { almacen: r.almacen, label: r.almacen, med: 0, descDirecto: 0, descNc: 0, total: 0 };
                map.set(k, entry);
            }
            const imp = Number(r.importe_upc || 0);
            if (r.modalidad === 'MED_TRASPASO' || r.modalidad === 'OTROS_MED') entry.med += imp;
            else if (r.modalidad === 'DESC_DIRECTO_PACIENTE') entry.descDirecto += imp;
            else if (r.modalidad === 'DESC_NO_APLICADO_NC' || r.modalidad === 'OTROS_DESC') entry.descNc += imp;
            entry.total += imp;
        }
        const list = Array.from(map.values());
        if (universo === 'OTROS_SECTORES') {
            list.sort((a, b) => b.total - a.total);
        }
        return list;
    }, [rows, universo]);

    const totalUniverso = useMemo(
        () => resumenSectores.reduce((s, r) => s + r.total, 0),
        [resumenSectores]
    );

    const familiasDisponiblesUpc = useMemo(() => {
        const set = new Set();
        for (const r of rows) {
            if (r.grupo_sector !== universo) continue;
            if (modalidadFilter !== 'ALL' && r.modalidad !== modalidadFilter) continue;
            set.add(r.familia || 'Sin clasificar');
        }
        return Array.from(set).sort((a, b) => a.localeCompare(b, 'es'));
    }, [rows, universo, modalidadFilter]);

    // Matriz consolidada por artículo para la tabla exploradora
    const articulosAgrupados = useMemo(() => {
        const q = searchArt.trim().toLowerCase();
        const map = new Map();
        for (const r of rows) {
            if (r.grupo_sector !== universo) continue;
            if (modalidadFilter !== 'ALL' && r.modalidad !== modalidadFilter) continue;
            const fam = r.familia || 'Sin clasificar';
            const subfam = r.subfamilia || 'Sin clasificar';
            if (familiaFilter !== 'TODAS' && fam !== familiaFilter) continue;
            if (
                q &&
                !String(r.articulo).toLowerCase().includes(q) &&
                !String(r.id_articulo).includes(q) &&
                !String(r.almacen).toLowerCase().includes(q) &&
                !fam.toLowerCase().includes(q) &&
                !subfam.toLowerCase().includes(q)
            ) {
                continue;
            }
            const k = `${r.modalidad}|${r.id_articulo}`;
            let item = map.get(k);
            if (!item) {
                item = {
                    id_articulo: r.id_articulo,
                    articulo: r.articulo,
                    seccion: r.seccion,
                    familia: fam,
                    subfamilia: subfam,
                    modalidad: r.modalidad,
                    codigobarras: r.codigobarras,
                    upc: Number(r.upc || 0),
                    cantidad: 0,
                    importe: 0,
                    sectores: {},
                };
                map.set(k, item);
            }
            const c = Number(r.cantidad || 0);
            const imp = Number(r.importe_upc || 0);
            item.cantidad += c;
            item.importe += imp;
            item.sectores[r.almacen] = (item.sectores[r.almacen] || 0) + c;
        }
        return Array.from(map.values()).sort((a, b) => b.importe - a.importe);
    }, [rows, universo, modalidadFilter, familiaFilter, searchArt]);

    const familiasAgrupadasUpc = useMemo(() => {
        const map = new Map();
        for (const it of articulosAgrupados) {
            const fam = it.familia || 'Sin clasificar';
            let g = map.get(fam);
            if (!g) {
                g = {
                    familia: fam,
                    seccion: it.seccion || '—',
                    itemsCount: 0,
                    cantidad: 0,
                    importe: 0,
                    items: [],
                };
                map.set(fam, g);
            }
            g.itemsCount += 1;
            g.cantidad += it.cantidad;
            g.importe += it.importe;
            g.items.push(it);
        }
        return Array.from(map.values()).sort((a, b) => b.importe - a.importe);
    }, [articulosAgrupados]);

    // ═══ GENERADORES OFICIALES DE LOS 4 ARCHIVOS EXCEL (FORMATO EXACTO DE COMPRAS) ═══
    const buildMatrixSheet = (filteredRows, sectorDefs) => {
        const byArt = new Map();
        for (const r of filteredRows) {
            let item = byArt.get(r.id_articulo);
            if (!item) {
                item = {
                    id_articulo: r.id_articulo,
                    articulo: r.articulo,
                    upc: Number(r.upc || 0),
                    cantBySector: {},
                };
                byArt.set(r.id_articulo, item);
            }
            const sk = normKey(r.almacen);
            item.cantBySector[sk] = (item.cantBySector[sk] || 0) + Number(r.cantidad || 0);
        }

        const header = ['id articulo', 'descripcion', 'upc', 'totales', 'importe'];
        for (const s of sectorDefs) {
            header.push(`${s.label} cantidades`, `${s.label} total`);
        }

        const aoa = [header];
        const sorted = Array.from(byArt.values()).sort((a, b) => a.id_articulo - b.id_articulo);
        for (const item of sorted) {
            let totCant = 0;
            const secCols = [];
            for (const s of sectorDefs) {
                const c = Math.round((item.cantBySector[normKey(s.key)] || 0) * 100) / 100;
                totCant += c;
                secCols.push(c, Math.round(c * item.upc * 100) / 100);
            }
            aoa.push([
                item.id_articulo,
                item.articulo,
                item.upc,
                Math.round(totCant * 100) / 100,
                Math.round(totCant * item.upc * 100) / 100,
                ...secCols,
            ]);
        }
        return aoa;
    };

    const exportInformeMedicamentos = () => {
        const medRows = rows.filter(r => r.modalidad === 'MED_TRASPASO');
        const wb = XLSX.utils.book_new();
        const wsMat = XLSX.utils.aoa_to_sheet(buildMatrixSheet(medRows, CLINICO_8_ORDER));
        XLSX.utils.book_append_sheet(wb, wsMat, 'medicamentos atrib. a pacientes');

        const resumenAoa = [['almacen', 'total $ medicamentos atribuidos a pacientes']];
        let grand = 0;
        for (const s of CLINICO_8_ORDER) {
            const sum = medRows
                .filter(r => normKey(r.almacen) === s.key)
                .reduce((acc, r) => acc + Number(r.importe_upc || 0), 0);
            grand += sum;
            resumenAoa.push([s.label, Math.round(sum * 100) / 100]);
        }
        resumenAoa.push(['Total general', Math.round(grand * 100) / 100]);
        XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(resumenAoa), 'resumen');

        const otrosAlm = Array.from(new Set(rows.filter(r => r.modalidad === 'OTROS_MED').map(r => r.almacen))).sort();
        const sinPrecio = Array.from(new Set(medRows.filter(r => Number(r.upc) <= 0).map(r => `${r.id_articulo} - ${r.articulo}`)));
        const maxLen = Math.max(otrosAlm.length + 1, sinPrecio.length);
        const logAoa = [['almacenes_no_mapeados', 'articulos_sin_precio']];
        const otrosConTransito = [...otrosAlm, 'TRÁNSITO (SLS)'].sort();
        for (let i = 0; i < maxLen; i++) {
            logAoa.push([otrosConTransito[i] || '', sinPrecio[i] || '']);
        }
        XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(logAoa), 'log validaciones');

        XLSX.writeFile(wb, `Informe_Medicamentos_${selectedYm}.xlsx`);
    };

    const exportInformeDescartables = () => {
        const dirRows = rows.filter(r => r.modalidad === 'DESC_DIRECTO_PACIENTE');
        const ncRows = rows.filter(r => r.modalidad === 'DESC_NO_APLICADO_NC');
        const wb = XLSX.utils.book_new();

        XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(buildMatrixSheet(dirRows, CLINICO_8_ORDER)), 'consumo directo pacientes');
        XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(buildMatrixSheet(ncRows, CLINICO_8_ORDER)), 'consumo no aplicado a pacientes');

        const resAoa = [['almacen', 'consumo directo de pacientes', 'consumo no aplicado a pacientes', 'totales']];
        let gDir = 0;
        let gNc = 0;
        for (const s of CLINICO_8_ORDER) {
            const sDir = dirRows.filter(r => normKey(r.almacen) === s.key).reduce((a, r) => a + Number(r.importe_upc || 0), 0);
            const sNc = ncRows.filter(r => normKey(r.almacen) === s.key).reduce((a, r) => a + Number(r.importe_upc || 0), 0);
            gDir += sDir;
            gNc += sNc;
            resAoa.push([s.label, Math.round(sDir * 100) / 100, Math.round(sNc * 100) / 100, Math.round((sDir + sNc) * 100) / 100]);
        }
        resAoa.push(['Total general', Math.round(gDir * 100) / 100, Math.round(gNc * 100) / 100, Math.round((gDir + gNc) * 100) / 100]);
        XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(resAoa), 'resumen');

        const otrosAlm = Array.from(new Set([...rows.filter(r => r.modalidad === 'OTROS_DESC').map(r => r.almacen), 'TRÁNSITO (SLS)'])).sort();
        const sinPrecio = Array.from(new Set([...dirRows, ...ncRows].filter(r => Number(r.upc) <= 0).map(r => `${r.id_articulo} - ${r.articulo}`)));
        const maxLen = Math.max(otrosAlm.length, sinPrecio.length);
        const logAoa = [['almacenes_no_mapeados', 'articulos_sin_precio']];
        for (let i = 0; i < maxLen; i++) {
            logAoa.push([otrosAlm[i] || '', sinPrecio[i] || '']);
        }
        XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(logAoa), 'log validaciones');

        XLSX.writeFile(wb, `Informe_Descartables_${selectedYm}.xlsx`);
    };

    const exportInformeOtrosSectores = (tipo) => {
        const mod = tipo === 'med' ? 'OTROS_MED' : 'OTROS_DESC';
        const subRows = rows.filter(r => r.modalidad === mod);
        const sectoresUnicos = Array.from(new Set(subRows.map(r => r.almacen))).sort().map(a => ({ key: a, label: a }));

        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(buildMatrixSheet(subRows, sectoresUnicos)), 'resumen');

        const totAoa = tipo === 'med' ? [['almacen', 'cantidad total', 'valor total']] : [['almacen', 'valor total']];
        let gCant = 0;
        let gVal = 0;
        for (const s of sectoresUnicos) {
            const sRows = subRows.filter(r => r.almacen === s.key);
            const c = sRows.reduce((a, r) => a + Number(r.cantidad || 0), 0);
            const v = sRows.reduce((a, r) => a + Number(r.importe_upc || 0), 0);
            gCant += c;
            gVal += v;
            if (tipo === 'med') totAoa.push([s.label, Math.round(c * 100) / 100, Math.round(v * 100) / 100]);
            else totAoa.push([s.label, Math.round(v * 100) / 100]);
        }
        if (tipo === 'med') totAoa.push(['Total global', Math.round(gCant * 100) / 100, Math.round(gVal * 100) / 100]);
        else totAoa.push(['TOTAL GLOBAL', Math.round(gVal * 100) / 100]);
        XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(totAoa), 'totales por almacen');

        const sinPrecio = Array.from(new Set(subRows.filter(r => Number(r.upc) <= 0).map(r => `${r.id_articulo} - ${r.articulo}`)));
        const maxLen = Math.max(EXCLUDED_FOR_OTROS_LOG.length, sinPrecio.length);
        const logAoa = [['almacenes_excluidos', 'articulos_sin_precio']];
        for (let i = 0; i < maxLen; i++) {
            logAoa.push([EXCLUDED_FOR_OTROS_LOG[i] || '', sinPrecio[i] || '']);
        }
        XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(logAoa), 'log validaciones');

        XLSX.writeFile(wb, `Informe_OtrosSectores_${selectedYm}_${tipo}.xlsx`);
    };

    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {/* ── BARRA SUPERIOR: PERÍODO + 4 EXPORTACIONES OFICIALES EXCEL ── */}
            <div style={{
                background: '#FFFFFF',
                border: '1px solid #E2E8F0',
                borderRadius: '12px',
                padding: '14px 16px',
                display: 'flex',
                flexWrap: 'wrap',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '12px',
                boxShadow: '0 2px 8px rgba(15, 23, 42, 0.04)',
            }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: '#003B73', fontWeight: 800, fontSize: '0.88rem' }}>
                        <Pill size={17} /> Consumo Real a Costo UPC (Último Precio de Compra)
                    </div>
                    <select
                        value={selectedYm}
                        onChange={e => setSelectedYm(e.target.value)}
                        style={{
                            padding: '6px 10px',
                            borderRadius: '8px',
                            border: '1.5px solid #0284C7',
                            background: '#F0F9FF',
                            color: '#003B73',
                            fontWeight: 700,
                            fontSize: '0.8rem',
                            cursor: 'pointer',
                        }}
                    >
                        {availableYms.length === 0 && <option value={selectedYm}>{selectedYm}</option>}
                        {availableYms.map(ym => <option key={ym} value={ym}>Período {ym}</option>)}
                    </select>
                    <button
                        type="button"
                        onClick={() => fetchMonth(selectedYm)}
                        disabled={loading}
                        style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '5px',
                            padding: '6px 10px',
                            borderRadius: '8px',
                            border: '1px solid #CBD5E1',
                            background: '#FFFFFF',
                            color: '#334155',
                            fontSize: '0.75rem',
                            fontWeight: 600,
                            cursor: 'pointer',
                        }}
                    >
                        <RefreshCw size={13} className={loading ? 'spin' : ''} /> Actualizar
                    </button>
                </div>

                {/* 4 botones de descarga idénticos a los 4 informes Excel de Compras */}
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                    <button
                        type="button"
                        onClick={exportInformeMedicamentos}
                        disabled={loading || rows.length === 0}
                        style={{
                            display: 'inline-flex', alignItems: 'center', gap: '5px',
                            padding: '7px 11px', borderRadius: '8px', border: '1px solid #0284C7',
                            background: '#003B73', color: '#FFFFFF', fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer',
                        }}
                    >
                        <FileSpreadsheet size={13} /> Excel Med. 8 Clínicos
                    </button>
                    <button
                        type="button"
                        onClick={exportInformeDescartables}
                        disabled={loading || rows.length === 0}
                        style={{
                            display: 'inline-flex', alignItems: 'center', gap: '5px',
                            padding: '7px 11px', borderRadius: '8px', border: '1px solid #059669',
                            background: '#047857', color: '#FFFFFF', fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer',
                        }}
                    >
                        <FileSpreadsheet size={13} /> Excel Desc. 8 Clínicos
                    </button>
                    <button
                        type="button"
                        onClick={() => exportInformeOtrosSectores('med')}
                        disabled={loading || rows.length === 0}
                        style={{
                            display: 'inline-flex', alignItems: 'center', gap: '5px',
                            padding: '7px 11px', borderRadius: '8px', border: '1px solid #CBD5E1',
                            background: '#F8FAFC', color: '#0F172A', fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer',
                        }}
                    >
                        <Download size={13} /> Otros Sect. Med
                    </button>
                    <button
                        type="button"
                        onClick={() => exportInformeOtrosSectores('desc')}
                        disabled={loading || rows.length === 0}
                        style={{
                            display: 'inline-flex', alignItems: 'center', gap: '5px',
                            padding: '7px 11px', borderRadius: '8px', border: '1px solid #CBD5E1',
                            background: '#F8FAFC', color: '#0F172A', fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer',
                        }}
                    >
                        <Download size={13} /> Otros Sect. Desc
                    </button>
                </div>
            </div>

            {/* ── 5 KPI CARDS CALIDAD-QOAG ── */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '12px' }}>
                <div style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderTop: '3px solid #003B73', borderRadius: '10px', padding: '14px' }}>
                    <div style={{ fontSize: '0.7rem', fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>Medicamentos · 8 Clínicos</div>
                    <div style={{ fontSize: '1.35rem', fontWeight: 900, color: '#003B73', marginTop: '4px' }}>{fmtARS(kpis.medClin)}</div>
                    <div style={{ fontSize: '0.7rem', color: '#64748B', marginTop: '2px' }}>Traspaso recibido (sin Tránsito)</div>
                </div>

                <div style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderTop: '3px solid #0284C7', borderRadius: '10px', padding: '14px' }}>
                    <div style={{ fontSize: '0.7rem', fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>Desc. Directo a Pacientes</div>
                    <div style={{ fontSize: '1.35rem', fontWeight: 900, color: '#0369A1', marginTop: '4px' }}>{fmtARS(kpis.descDirecto)}</div>
                    <div style={{ fontSize: '0.7rem', color: '#64748B', marginTop: '2px' }}>Venta hoja de servicio (cargables)</div>
                </div>

                <div style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderTop: '3px solid #059669', borderRadius: '10px', padding: '14px' }}>
                    <div style={{ fontSize: '0.7rem', fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>Desc. No Aplicado (NC)</div>
                    <div style={{ fontSize: '1.35rem', fontWeight: 900, color: '#047857', marginTop: '4px' }}>{fmtARS(kpis.descNc)}</div>
                    <div style={{ fontSize: '0.7rem', color: '#64748B', marginTop: '2px' }}>Traspaso recibido · Cód. NC</div>
                </div>

                <div style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderTop: '3px solid #7C3AED', borderRadius: '10px', padding: '14px' }}>
                    <div style={{ fontSize: '0.7rem', fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>Otros Sectores (Med + Desc)</div>
                    <div style={{ fontSize: '1.35rem', fontWeight: 900, color: '#6D28D9', marginTop: '4px' }}>{fmtARS(kpis.otrosTotal)}</div>
                    <div style={{ fontSize: '0.7rem', color: '#64748B', marginTop: '2px' }}>Med: {fmtARS(kpis.otrosMed)} · Desc: {fmtARS(kpis.otrosDesc)}</div>
                </div>

                <div style={{ background: 'linear-gradient(135deg, #003B73 0%, #0284C7 100%)', borderRadius: '10px', padding: '14px', color: '#FFFFFF' }}>
                    <div style={{ fontSize: '0.7rem', fontWeight: 700, color: '#BAE6FD', textTransform: 'uppercase' }}>Total Institucional ({selectedYm})</div>
                    <div style={{ fontSize: '1.35rem', fontWeight: 900, color: '#FFFFFF', marginTop: '4px' }}>{fmtARS(kpis.granTotal)}</div>
                    <div style={{ fontSize: '0.7rem', color: '#E0F2FE', marginTop: '2px' }}>Valorizado a UPC · TRÁNSITO excluido</div>
                </div>
            </div>

            {/* ── SELECTOR DE UNIVERSO + LOG VALIDACIONES ── */}
            <div style={{
                background: '#FFFFFF',
                border: '1px solid #E2E8F0',
                borderRadius: '12px',
                padding: '12px 16px',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: '10px',
            }}>
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                    <button
                        type="button"
                        onClick={() => { setUniverso('CLINICO_8'); setModalidadFilter('ALL'); }}
                        style={{
                            padding: '7px 14px', borderRadius: '8px', cursor: 'pointer', fontSize: '0.78rem', fontWeight: 700,
                            border: universo === 'CLINICO_8' ? '1.5px solid #003B73' : '1px solid #CBD5E1',
                            background: universo === 'CLINICO_8' ? '#EFF6FF' : '#FFFFFF',
                            color: universo === 'CLINICO_8' ? '#003B73' : '#475569',
                        }}
                    >
                        8 Sectores Clínicos ({fmtARS(kpis.medClin + kpis.descClinTotal)})
                    </button>
                    <button
                        type="button"
                        onClick={() => { setUniverso('OTROS_SECTORES'); setModalidadFilter('ALL'); }}
                        style={{
                            padding: '7px 14px', borderRadius: '8px', cursor: 'pointer', fontSize: '0.78rem', fontWeight: 700,
                            border: universo === 'OTROS_SECTORES' ? '1.5px solid #6D28D9' : '1px solid #CBD5E1',
                            background: universo === 'OTROS_SECTORES' ? '#F5F3FF' : '#FFFFFF',
                            color: universo === 'OTROS_SECTORES' ? '#6D28D9' : '#475569',
                        }}
                    >
                        Otros Sectores ({fmtARS(kpis.otrosTotal)})
                    </button>
                </div>

                <button
                    type="button"
                    onClick={() => setShowLog(v => !v)}
                    style={{
                        display: 'inline-flex', alignItems: 'center', gap: '6px',
                        padding: '6px 12px', borderRadius: '8px', cursor: 'pointer', fontSize: '0.75rem', fontWeight: 700,
                        border: kpis.sinPrecio.length > 0 ? '1px solid #F59E0B' : '1px solid #10B981',
                        background: kpis.sinPrecio.length > 0 ? '#FFFBEB' : '#ECFDF5',
                        color: kpis.sinPrecio.length > 0 ? '#B45309' : '#047857',
                    }}
                >
                    {kpis.sinPrecio.length > 0 ? <AlertTriangle size={14} /> : <ShieldCheck size={14} />}
                    Log Validaciones: {kpis.sinPrecio.length} art. sin UPC
                </button>
            </div>

            {/* ── PANEL LOG VALIDACIONES (desplegable) ── */}
            {showLog && (
                <div style={{ background: '#FFFBEB', border: '1px solid #FDE68A', borderRadius: '10px', padding: '14px 16px' }}>
                    <div style={{ fontWeight: 800, fontSize: '0.82rem', color: '#92400E', marginBottom: '6px' }}>
                        Auditoría de Integridad (Log Validaciones · {selectedYm})
                    </div>
                    <div style={{ fontSize: '0.76rem', color: '#78350F', marginBottom: '8px' }}>
                        • <strong>Almacén TRÁNSITO (SLS/SLN/SF):</strong> excluido automáticamente para evitar duplicación de traspasos.<br />
                        • <strong>Artículos con UPC = $0 en el período ({kpis.sinPrecio.length}):</strong>
                    </div>
                    {kpis.sinPrecio.length === 0 ? (
                        <div style={{ fontSize: '0.76rem', color: '#047857', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <CheckCircle2 size={14} /> Todos los artículos del período cuentan con Último Precio de Compra (UPC) válido.
                        </div>
                    ) : (
                        <div style={{ maxHeight: '160px', overflowY: 'auto', background: '#FFFFFF', borderRadius: '8px', border: '1px solid #FDE68A', padding: '8px' }}>
                            {kpis.sinPrecio.map(a => (
                                <div key={a.id_articulo} style={{ fontSize: '0.74rem', padding: '3px 0', borderBottom: '1px solid #F1F5F9', display: 'flex', justifyContent: 'space-between' }}>
                                    <span><strong>#{a.id_articulo}</strong> {a.articulo} ({a.seccion})</span>
                                    <span style={{ color: '#B45309', fontWeight: 700 }}>{fmtNum(a.cantidad)} unid. · UPC $0</span>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            )}

            {/* ── TABLA RESUMEN POR SECTOR ── */}
            <div style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: '12px', overflow: 'hidden' }}>
                <div style={{ padding: '12px 16px', borderBottom: '1px solid #E2E8F0', background: '#F8FAFC', fontWeight: 800, fontSize: '0.84rem', color: '#003B73', display: 'flex', justifyContent: 'space-between' }}>
                    <span>Resumen por Sector — {universo === 'CLINICO_8' ? '8 Sectores Clínicos Principales' : 'Otros Sectores (Ambulatorio / Soporte)'}</span>
                    <span>Total: {fmtARS(totalUniverso)}</span>
                </div>
                <div style={{ overflowX: 'auto' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.78rem' }}>
                        <thead>
                            <tr style={{ background: '#F1F5F9', color: '#334155', textAlign: 'left' }}>
                                <th style={{ padding: '9px 14px' }}>Sector / Almacén</th>
                                <th style={{ padding: '9px 14px', textAlign: 'right' }}>Medicamentos</th>
                                {universo === 'CLINICO_8' && <th style={{ padding: '9px 14px', textAlign: 'right' }}>Desc. Directo Pacientes</th>}
                                <th style={{ padding: '9px 14px', textAlign: 'right' }}>{universo === 'CLINICO_8' ? 'Desc. No Aplicado (NC)' : 'Descartables'}</th>
                                <th style={{ padding: '9px 14px', textAlign: 'right' }}>Total Sector (UPC)</th>
                                <th style={{ padding: '9px 14px', textAlign: 'right' }}>%</th>
                            </tr>
                        </thead>
                        <tbody>
                            {resumenSectores.map(s => {
                                const pct = totalUniverso > 0 ? ((s.total / totalUniverso) * 100).toFixed(1) : '0.0';
                                return (
                                    <tr key={s.almacen} style={{ borderBottom: '1px solid #F1F5F9' }}>
                                        <td style={{ padding: '9px 14px', fontWeight: 700, color: '#0F172A' }}>{s.label}</td>
                                        <td style={{ padding: '9px 14px', textAlign: 'right', color: '#003B73' }}>{fmtARS(s.med)}</td>
                                        {universo === 'CLINICO_8' && (
                                            <td style={{ padding: '9px 14px', textAlign: 'right', color: '#0369A1' }}>{fmtARS(s.descDirecto)}</td>
                                        )}
                                        <td style={{ padding: '9px 14px', textAlign: 'right', color: '#047857' }}>{fmtARS(s.descNc)}</td>
                                        <td style={{ padding: '9px 14px', textAlign: 'right', fontWeight: 800, color: '#0F172A' }}>{fmtARS(s.total)}</td>
                                        <td style={{ padding: '9px 14px', textAlign: 'right', color: '#64748B', fontWeight: 600 }}>{pct}%</td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            </div>

            {/* ── TABLA DETALLE AGRUPADA POR FAMILIA / ARTÍCULO (CON BUSCADOR Y FILTRO DE MODALIDAD) ── */}
            <div style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: '12px', overflow: 'hidden' }}>
                <div style={{ padding: '12px 16px', borderBottom: '1px solid #E2E8F0', background: '#F8FAFC', display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '10px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                        <div style={{ fontWeight: 800, fontSize: '0.84rem', color: '#003B73' }}>
                            Consumo a Costo UPC ({familiasAgrupadasUpc.length} familias · {articulosAgrupados.length} artículos)
                        </div>
                        <div style={{ display: 'inline-flex', background: '#E2E8F0', padding: '2px', borderRadius: '7px', gap: '2px' }}>
                            <button
                                type="button"
                                onClick={() => setViewModeUpc('familias')}
                                style={{
                                    padding: '4px 10px', borderRadius: '5px', border: 'none', cursor: 'pointer',
                                    fontSize: '0.72rem', fontWeight: 700,
                                    background: viewModeUpc === 'familias' ? '#003B73' : 'transparent',
                                    color: viewModeUpc === 'familias' ? '#FFFFFF' : '#475569',
                                }}
                            >
                                Por Familia
                            </button>
                            <button
                                type="button"
                                onClick={() => setViewModeUpc('articulos')}
                                style={{
                                    padding: '4px 10px', borderRadius: '5px', border: 'none', cursor: 'pointer',
                                    fontSize: '0.72rem', fontWeight: 700,
                                    background: viewModeUpc === 'articulos' ? '#003B73' : 'transparent',
                                    color: viewModeUpc === 'articulos' ? '#FFFFFF' : '#475569',
                                }}
                            >
                                Lista de Artículos
                            </button>
                        </div>
                    </div>
                    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                        <select
                            value={familiaFilter}
                            onChange={e => setFamiliaFilter(e.target.value)}
                            style={{
                                padding: '6px 10px', borderRadius: '8px',
                                border: familiaFilter !== 'TODAS' ? '1.5px solid #0284C7' : '1px solid #CBD5E1',
                                background: familiaFilter !== 'TODAS' ? '#F0F9FF' : '#FFFFFF',
                                fontWeight: familiaFilter !== 'TODAS' ? 700 : 500,
                                fontSize: '0.76rem', maxWidth: '220px',
                            }}
                        >
                            <option value="TODAS">Familia: Todas ({familiasDisponiblesUpc.length})</option>
                            {familiasDisponiblesUpc.map(f => <option key={f} value={f}>{f}</option>)}
                        </select>
                        <select
                            value={modalidadFilter}
                            onChange={e => setModalidadFilter(e.target.value)}
                            style={{ padding: '6px 10px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.76rem' }}
                        >
                            <option value="ALL">Todas las modalidades</option>
                            {universo === 'CLINICO_8' ? (
                                <>
                                    <option value="MED_TRASPASO">Medicamentos (Traspaso)</option>
                                    <option value="DESC_DIRECTO_PACIENTE">Descartables Directo Pacientes</option>
                                    <option value="DESC_NO_APLICADO_NC">Descartables No Aplicado (NC)</option>
                                </>
                            ) : (
                                <>
                                    <option value="OTROS_MED">Otros Sectores — Medicamentos</option>
                                    <option value="OTROS_DESC">Otros Sectores — Descartables</option>
                                </>
                            )}
                        </select>
                        <div style={{ position: 'relative' }}>
                            <Search size={13} style={{ position: 'absolute', left: '9px', top: '9px', color: '#94A3B8' }} />
                            <input
                                type="text"
                                value={searchArt}
                                onChange={e => setSearchArt(e.target.value)}
                                placeholder="Buscar familia, artículo o sector..."
                                style={{ padding: '6px 10px 6px 28px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.76rem', width: '230px' }}
                            />
                        </div>
                    </div>
                </div>
                {viewModeUpc === 'familias' ? (
                    <div style={{ overflowX: 'auto', maxHeight: '480px', overflowY: 'auto' }}>
                        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.76rem' }}>
                            <thead style={{ position: 'sticky', top: 0, background: '#F1F5F9', zIndex: 1 }}>
                                <tr style={{ color: '#334155', textAlign: 'left', borderBottom: '1px solid #CBD5E1' }}>
                                    <th style={{ padding: '8px 12px' }}>Familia SALUS</th>
                                    <th style={{ padding: '8px 10px' }}>Sección</th>
                                    <th style={{ padding: '8px 10px', textAlign: 'right' }}>Artículos</th>
                                    <th style={{ padding: '8px 10px', textAlign: 'right' }}>Unidades</th>
                                    <th style={{ padding: '8px 12px', textAlign: 'right' }}>Importe UPC ($)</th>
                                </tr>
                            </thead>
                            <tbody>
                                {familiasAgrupadasUpc.map((g, idx) => {
                                    const isExp = expandedFamiliasUpc.has(g.familia);
                                    return (
                                        <React.Fragment key={g.familia}>
                                            <tr
                                                onClick={() => toggleFamiliaUpc(g.familia)}
                                                style={{
                                                    borderBottom: '1px solid #E2E8F0',
                                                    background: isExp ? '#EFF6FF' : (idx % 2 ? '#F8FAFC' : '#FFFFFF'),
                                                    cursor: 'pointer',
                                                }}
                                            >
                                                <td style={{ padding: '9px 12px', fontWeight: 800, color: '#003B73', display: 'flex', alignItems: 'center', gap: '6px' }}>
                                                    {isExp ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                                                    {g.familia}
                                                </td>
                                                <td style={{ padding: '9px 10px', color: '#475569', fontSize: '0.72rem', fontWeight: 600 }}>{g.seccion}</td>
                                                <td style={{ padding: '9px 10px', textAlign: 'right', fontWeight: 700, color: '#334155' }}>{fmtNum(g.itemsCount)}</td>
                                                <td style={{ padding: '9px 10px', textAlign: 'right', color: '#475569' }}>{fmtNum(g.cantidad, 0)}</td>
                                                <td style={{ padding: '9px 12px', textAlign: 'right', fontWeight: 800, color: '#003B73' }}>{fmtARS(g.importe)}</td>
                                            </tr>
                                            {isExp && g.items.map(item => (
                                                <tr key={`${item.modalidad}_${item.id_articulo}`} style={{ background: '#F8FAFC', borderBottom: '1px solid #F1F5F9' }}>
                                                    <td style={{ padding: '6px 12px 6px 34px', fontWeight: 600, color: '#0F172A' }}>
                                                        <span style={{ color: '#64748B', fontFamily: 'monospace', marginRight: '6px' }}>#{item.id_articulo}</span>
                                                        {item.articulo}
                                                    </td>
                                                    <td style={{ padding: '6px 10px', fontSize: '0.69rem', color: '#64748B' }}>
                                                        {item.subfamilia} · UPC {fmtARS(item.upc, 2)}
                                                    </td>
                                                    <td style={{ padding: '6px 10px', textAlign: 'right', fontSize: '0.68rem', color: '#0369A1', fontWeight: 700 }}>
                                                        {item.modalidad === 'MED_TRASPASO' ? 'Med. Clínico'
                                                            : item.modalidad === 'DESC_DIRECTO_PACIENTE' ? 'Desc. Directo'
                                                                : item.modalidad === 'DESC_NO_APLICADO_NC' ? 'Desc. NC'
                                                                    : item.modalidad === 'OTROS_MED' ? 'Otros Med.' : 'Otros Desc.'}
                                                    </td>
                                                    <td style={{ padding: '6px 10px', textAlign: 'right', fontWeight: 600 }}>{fmtNum(item.cantidad, 0)}</td>
                                                    <td style={{ padding: '6px 12px', textAlign: 'right', fontWeight: 700, color: '#0F172A' }}>{fmtARS(item.importe)}</td>
                                                </tr>
                                            ))}
                                        </React.Fragment>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                ) : (
                    <div style={{ overflowX: 'auto', maxHeight: '420px', overflowY: 'auto' }}>
                        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.76rem' }}>
                            <thead style={{ position: 'sticky', top: 0, background: '#F1F5F9', zIndex: 1 }}>
                                <tr style={{ color: '#334155', textAlign: 'left' }}>
                                    <th style={{ padding: '8px 12px' }}>ID</th>
                                    <th style={{ padding: '8px 12px' }}>Artículo</th>
                                    <th style={{ padding: '8px 10px' }}>Familia</th>
                                    <th style={{ padding: '8px 12px' }}>Tipo</th>
                                    <th style={{ padding: '8px 12px', textAlign: 'right' }}>UPC</th>
                                    <th style={{ padding: '8px 12px', textAlign: 'right' }}>Cantidad</th>
                                    <th style={{ padding: '8px 12px', textAlign: 'right' }}>Importe Total</th>
                                </tr>
                            </thead>
                            <tbody>
                                {articulosAgrupados.slice(0, 200).map(item => (
                                    <tr key={`${item.modalidad}_${item.id_articulo}`} style={{ borderBottom: '1px solid #F1F5F9' }}>
                                        <td style={{ padding: '7px 12px', color: '#64748B', fontFamily: 'monospace' }}>{item.id_articulo}</td>
                                        <td style={{ padding: '7px 12px', fontWeight: 600, color: '#0F172A' }}>{item.articulo}</td>
                                        <td style={{ padding: '7px 10px', fontSize: '0.71rem', color: '#003B73', fontWeight: 700 }}>{item.familia}</td>
                                        <td style={{ padding: '7px 12px' }}>
                                            <span style={{
                                                fontSize: '0.67rem', fontWeight: 700, padding: '2px 7px', borderRadius: '999px',
                                                background: item.modalidad.includes('MED') ? '#EFF6FF' : item.modalidad === 'DESC_DIRECTO_PACIENTE' ? '#E0F2FE' : '#ECFDF5',
                                                color: item.modalidad.includes('MED') ? '#003B73' : item.modalidad === 'DESC_DIRECTO_PACIENTE' ? '#0369A1' : '#047857',
                                            }}>
                                                {item.modalidad === 'MED_TRASPASO' ? 'Med. Clínico'
                                                    : item.modalidad === 'DESC_DIRECTO_PACIENTE' ? 'Desc. Directo'
                                                        : item.modalidad === 'DESC_NO_APLICADO_NC' ? 'Desc. NC'
                                                            : item.modalidad === 'OTROS_MED' ? 'Otros Med.' : 'Otros Desc.'}
                                            </span>
                                        </td>
                                        <td style={{ padding: '7px 12px', textAlign: 'right', color: item.upc <= 0 ? '#DC2626' : '#334155' }}>
                                            {fmtARS(item.upc, 2)}
                                        </td>
                                        <td style={{ padding: '7px 12px', textAlign: 'right', fontWeight: 600 }}>{fmtNum(item.cantidad, 0)}</td>
                                        <td style={{ padding: '7px 12px', textAlign: 'right', fontWeight: 800, color: '#0F172A' }}>{fmtARS(item.importe)}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>
        </div>
    );
}
