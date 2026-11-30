import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
    Activity, Calendar, FileSpreadsheet, Filter, RefreshCw, Search,
    Table2, BarChart3, Columns3, X, Clock, User, ShieldCheck
} from 'lucide-react';
import {
    ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend
} from 'recharts';
import { supabase } from '../../lib/supabase';
import { GobernanzaBarraPulso } from './GobernanzaPulseKit';
import { AnilloToroidal3D } from './GobernanzaCharts3D';
import { SANATORIO_LOGO_BASE64 } from '../../utils/sanatorioLogoBase64';

const COLOR_NAVY = '#003B73';
const MOD_META = {
    TOMOGRAFIA: { label: 'Tomografía (TC)', short: 'TC', color: '#6D28D9', bg: '#F5F3FF', border: '#DDD6FE', grad: 'linear-gradient(135deg, #5B21B6, #7C3AED)' },
    RADIOLOGIA: { label: 'Radiología (RX)', short: 'RX', color: '#003B73', bg: '#EFF6FF', border: '#BFDBFE', grad: 'linear-gradient(135deg, #003B73, #0284C7)' },
    ECOGRAFIA: { label: 'Guardias Ecografías', short: 'ECO', color: '#059669', bg: '#ECFDF5', border: '#A7F3D0', grad: 'linear-gradient(135deg, #047857, #10B981)' },
};

const MESES_CORTO = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
function fmtPeriodo(ym) {
    if (!ym || !ym.includes('-')) return ym || '—';
    const [y, m] = ym.split('-');
    return `${MESES_CORTO[Math.max(0, parseInt(m, 10) - 1)] || m} ${y.slice(2)}`;
}
function fmtFechaAR(iso) {
    if (!iso) return '—';
    const [y, m, d] = String(iso).slice(0, 10).split('-');
    return d && m && y ? `${d}/${m}/${y}` : iso;
}

const isEfectivo = (asist) => {
    const a = String(asist || '').toLowerCase();
    return a.includes('presente') || a.includes('urgencia') || a.includes('internado') || a.includes('sobreturno');
};

const isContrasteOMaterial = (estudio) => {
    const e = String(estudio || '').toUpperCase();
    return e.includes('CONTRASTE') || e.includes('AGUJA') || e.includes('DESCARTABLE');
};

export default function GuardiaDxiPanel({ fechaDesde, fechaHasta, addToast }) {
    const [rows, setRows] = useState([]);
    const [monthlyRows, setMonthlyRows] = useState([]);
    const [loading, setLoading] = useState(true);
    const [exporting, setExporting] = useState(false);

    const [activeView, setActiveView] = useState('nomina'); // 'nomina' | 'agenda' | 'stats'
    const [filterMod, setFilterMod] = useState('TODAS');
    const [filterCobertura, setFilterCobertura] = useState('TODAS');
    const [soloEfectivos, setSoloEfectivos] = useState(true);
    const [ocultarContraste, setOcultarContraste] = useState(true);
    const [searchText, setSearchText] = useState('');
    const [selectedDay, setSelectedDay] = useState('');
    const [page, setPage] = useState(1);
    const [pageSize, setPageSize] = useState(30);
    const [selectedRow, setSelectedRow] = useState(null);

    const effDesde = fechaDesde || new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().slice(0, 10);
    const effHasta = fechaHasta || new Date().toISOString().slice(0, 10);

    const loadData = useCallback(async () => {
        setLoading(true);
        try {
            // Carga paginada del período activo (supera el límite de 1000 filas de PostgREST)
            const all = [];
            let from = 0;
            const step = 1000;
            while (from < 15000) {
                const { data, error } = await supabase
                    .from('gob_dxi_guardia_estudios')
                    .select('*')
                    .gte('fecha', effDesde)
                    .lte('fecha', effHasta)
                    .order('fecha', { ascending: false })
                    .order('hora', { ascending: false })
                    .range(from, from + step - 1);
                if (error) throw error;
                if (!data || data.length === 0) break;
                all.push(...data);
                if (data.length < step) break;
                from += step;
            }
            setRows(all);
            if (all.length > 0) {
                setSelectedDay(prev => (prev && all.some(r => r.fecha === prev) ? prev : all[0].fecha));
            } else {
                setSelectedDay('');
            }
        } catch (err) {
            console.error('[GuardiaDxiPanel] Error cargando datos:', err);
            addToast?.('Error cargando agendas de Guardia DxI: ' + err.message, 'error');
        } finally {
            setLoading(false);
        }
    }, [effDesde, effHasta, addToast]);

    // Cargar resumen histórico anual (solo columnas livianas) cuando se abre Estadísticas
    const loadMonthlyStats = useCallback(async () => {
        try {
            const year = effHasta.slice(0, 4) || '2026';
            const all = [];
            let from = 0;
            const step = 1000;
            while (from < 30000) {
                const { data, error } = await supabase
                    .from('gob_dxi_guardia_estudios')
                    .select('periodo, modalidad, asistencia, estudio')
                    .gte('fecha', `${year}-01-01`)
                    .lte('fecha', `${year}-12-31`)
                    .range(from, from + step - 1);
                if (error) throw error;
                if (!data || data.length === 0) break;
                all.push(...data);
                if (data.length < step) break;
                from += step;
            }
            setMonthlyRows(all);
        } catch (err) {
            console.error('[GuardiaDxiPanel] Error cargando stats mensuales:', err);
        }
    }, [effHasta]);

    useEffect(() => {
        loadData();
    }, [loadData]);

    useEffect(() => {
        if (activeView === 'stats' && monthlyRows.length === 0) {
            loadMonthlyStats();
        }
    }, [activeView, monthlyRows.length, loadMonthlyStats]);

    const filteredRows = useMemo(() => {
        const q = searchText.trim().toLowerCase();
        return rows.filter(r => {
            if (soloEfectivos && !isEfectivo(r.asistencia)) return false;
            if (ocultarContraste && isContrasteOMaterial(r.estudio)) return false;
            if (filterMod !== 'TODAS' && r.modalidad !== filterMod) return false;
            if (filterCobertura === 'OBRA_SOCIAL' && String(r.tipo_financiador || '').toLowerCase().includes('part')) return false;
            if (filterCobertura === 'PARTICULAR' && !String(r.tipo_financiador || '').toLowerCase().includes('part')) return false;
            if (q) {
                const hay = `${r.paciente || ''} ${r.dni || ''} ${r.nhc || ''} ${r.obra_social || ''} ${r.codigo_estudio || ''} ${r.estudio || ''}`.toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });
    }, [rows, soloEfectivos, ocultarContraste, filterMod, filterCobertura, searchText]);

    useEffect(() => { setPage(1); }, [filterMod, filterCobertura, soloEfectivos, ocultarContraste, searchText, effDesde, effHasta]);

    const kpis = useMemo(() => {
        const total = filteredRows.length;
        const tc = filteredRows.filter(r => r.modalidad === 'TOMOGRAFIA').length;
        const rx = filteredRows.filter(r => r.modalidad === 'RADIOLOGIA').length;
        const eco = filteredRows.filter(r => r.modalidad === 'ECOGRAFIA').length;
        const part = filteredRows.filter(r => String(r.tipo_financiador || '').toLowerCase().includes('part')).length;
        const os = total - part;
        const pctOs = total > 0 ? (os * 100) / total : 0;
        const pacUnicos = new Set(filteredRows.map(r => r.nhc || r.dni || r.paciente)).size;
        return { total, tc, rx, eco, os, part, pctOs, pacUnicos };
    }, [filteredRows]);

    const availableDays = useMemo(() => {
        return [...new Set(filteredRows.map(r => r.fecha))].sort((a, b) => b.localeCompare(a));
    }, [filteredRows]);

    const agendaDayRows = useMemo(() => {
        const day = selectedDay && availableDays.includes(selectedDay) ? selectedDay : (availableDays[0] || '');
        if (!day) return [];
        return filteredRows.filter(r => r.fecha === day).sort((a, b) => String(a.hora || '').localeCompare(String(b.hora || '')));
    }, [filteredRows, selectedDay, availableDays]);

    const monthlySeries = useMemo(() => {
        const source = monthlyRows.length > 0 ? monthlyRows : rows;
        const map = {};
        source.forEach(r => {
            if (soloEfectivos && !isEfectivo(r.asistencia)) return;
            if (ocultarContraste && isContrasteOMaterial(r.estudio)) return;
            const p = r.periodo || String(r.fecha || '').slice(0, 7);
            if (!p) return;
            if (!map[p]) map[p] = { periodo: p, label: fmtPeriodo(p), RADIOLOGIA: 0, TOMOGRAFIA: 0, ECOGRAFIA: 0, total: 0 };
            if (r.modalidad === 'RADIOLOGIA') map[p].RADIOLOGIA += 1;
            else if (r.modalidad === 'TOMOGRAFIA') map[p].TOMOGRAFIA += 1;
            else if (r.modalidad === 'ECOGRAFIA') map[p].ECOGRAFIA += 1;
            map[p].total += 1;
        });
        return Object.values(map).sort((a, b) => a.periodo.localeCompare(b.periodo));
    }, [monthlyRows, rows, soloEfectivos, ocultarContraste]);

    const topEstudios = useMemo(() => {
        const map = {};
        filteredRows.forEach(r => {
            const key = `${r.codigo_estudio ? `[${r.codigo_estudio}] ` : ''}${r.estudio || 'Sin especificar'}`;
            if (!map[key]) map[key] = { label: key, modalidad: r.modalidad, count: 0 };
            map[key].count += 1;
        });
        return Object.values(map).sort((a, b) => b.count - a.count).slice(0, 12);
    }, [filteredRows]);

    const topObrasSociales = useMemo(() => {
        const map = {};
        filteredRows.forEach(r => {
            const os = r.obra_social || 'PARTICULAR';
            map[os] = (map[os] || 0) + 1;
        });
        return Object.entries(map).sort((a, b) => b[1] - a[1]).slice(0, 10);
    }, [filteredRows]);

    const totalPages = Math.max(1, Math.ceil(filteredRows.length / pageSize));
    const pagedRows = useMemo(() => {
        const start = (page - 1) * pageSize;
        return filteredRows.slice(start, start + pageSize);
    }, [filteredRows, page, pageSize]);

    // ─── EXPORTADOR EXCEL INSTITUCIONAL (LOGO SA + INNOVACIÓN Y TRANSFORMACIÓN DIGITAL) ───
    const handleExportExcel = async () => {
        if (!filteredRows.length) {
            addToast?.('No hay registros para exportar con los filtros actuales.', 'warning');
            return;
        }
        setExporting(true);
        try {
            const ExcelJS = (await import('exceljs')).default;
            const wb = new ExcelJS.Workbook();
            wb.creator = 'Sanatorio Argentino · Innovación y Transformación Digital';
            wb.created = new Date();

            let logoId = null;
            try { logoId = wb.addImage({ base64: SANATORIO_LOGO_BASE64, extension: 'png' }); } catch (_) {}

            const ws = wb.addWorksheet('Guardia DxI Nominal', {
                pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 }
            });

            ws.columns = [
                { width: 13 }, // Fecha
                { width: 9 },  // Hora
                { width: 16 }, // Modalidad
                { width: 32 }, // Paciente
                { width: 13 }, // DNI
                { width: 11 }, // NHC
                { width: 28 }, // Obra Social
                { width: 12 }, // Código
                { width: 36 }, // Estudio
                { width: 18 }, // Asistencia
                { width: 24 }, // Responsable
            ];

            // Cabecera institucional
            const r1 = ws.addRow(['', '', `GUARDIA DIAGNÓSTICO POR IMÁGENES — SAN LUIS SUR`, '', '', '', '', '', '', 'Período', `${fmtFechaAR(effDesde)} al ${fmtFechaAR(effHasta)}`]);
            r1.height = 34;
            ws.mergeCells(1, 1, 2, 2);
            ws.mergeCells(1, 3, 1, 9);
            const r2 = ws.addRow(['', '', 'Agendas: Tomografía · Radiología · Guardias Ecografías  |  Innovación y Transformación Digital', '', '', '', '', '', '', 'Registros', filteredRows.length]);
            r2.height = 22;
            ws.mergeCells(2, 3, 2, 9);

            const cOrg = ws.getCell(1, 1);
            cOrg.value = 'SANATORIO ARGENTINO\nInnovación y Transformación Digital';
            cOrg.font = { name: 'Calibri', size: 8.5, bold: true, color: { argb: 'FF003B73' } };
            cOrg.alignment = { vertical: 'bottom', horizontal: 'center', wrapText: true };

            const cTit = ws.getCell(1, 3);
            cTit.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF003B73' } };
            cTit.font = { name: 'Calibri', size: 13, bold: true, color: { argb: 'FFFFFFFF' } };
            cTit.alignment = { vertical: 'middle', horizontal: 'center' };

            const cSub = ws.getCell(2, 3);
            cSub.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E40AF' } };
            cSub.font = { name: 'Calibri', size: 9.5, bold: true, color: { argb: 'FFFFFFFF' } };
            cSub.alignment = { vertical: 'middle', horizontal: 'center' };

            [ws.getCell(1, 10), ws.getCell(2, 10)].forEach(c => {
                c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEFF6FF' } };
                c.font = { name: 'Calibri', size: 9, bold: true, color: { argb: 'FF003B73' } };
                c.alignment = { vertical: 'middle', horizontal: 'center' };
            });
            [ws.getCell(1, 11), ws.getCell(2, 11)].forEach(c => {
                c.font = { name: 'Calibri', size: 9.5, bold: true, color: { argb: 'FF0F172A' } };
                c.alignment = { vertical: 'middle', horizontal: 'center' };
            });
            if (logoId !== null) {
                ws.addImage(logoId, { tl: { col: 0.45, row: 0.08 }, ext: { width: 32, height: 32 } });
            }

            ws.addRow([]);
            const headRow = ws.addRow(['Fecha', 'Hora', 'Guardia', 'Paciente', 'DNI', 'NHC', 'Obra Social', 'Código', 'Estudio Realizado', 'Asistencia', 'Responsable']);
            headRow.height = 22;
            headRow.eachCell(cell => {
                cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF003B73' } };
                cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
                cell.alignment = { vertical: 'middle', horizontal: 'left' };
            });

            filteredRows.forEach((r, idx) => {
                const rr = ws.addRow([
                    fmtFechaAR(r.fecha),
                    r.hora || '—',
                    r.modalidad,
                    r.paciente,
                    r.dni || '—',
                    r.nhc || '—',
                    r.obra_social || 'PARTICULAR',
                    r.codigo_estudio || '—',
                    r.estudio,
                    r.asistencia || '—',
                    r.responsable || '—',
                ]);
                rr.height = 19;
                rr.eachCell(cell => {
                    cell.font = { name: 'Calibri', size: 9.5, color: { argb: 'FF0F172A' } };
                    if (idx % 2 === 1) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
                });
            });

            ws.addRow([]);
            const foot = ws.addRow([`Sanatorio Argentino · Innovación y Transformación Digital  |  Emitido: ${new Date().toLocaleString('es-AR')}`]);
            foot.height = 22;
            ws.mergeCells(foot.number, 1, foot.number, 11);
            foot.getCell(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEFF6FF' } };
            foot.getCell(1).font = { name: 'Calibri', size: 9.5, bold: true, color: { argb: 'FF003B73' } };
            foot.getCell(1).alignment = { vertical: 'middle', horizontal: 'center' };

            const buf = await wb.xlsx.writeBuffer();
            const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `Guardia_DxI_${effDesde}_a_${effHasta}.xlsx`;
            document.body.appendChild(a);
            a.click();
            setTimeout(() => { document.body.removeChild(a); URL.revokeObjectURL(url); }, 300);
            addToast?.(`Excel Guardia DxI descargado (${filteredRows.length} registros).`, 'success');
        } catch (err) {
            console.error('[GuardiaDxiPanel] Error exportando Excel:', err);
            addToast?.('Error exportando Excel: ' + err.message, 'error');
        } finally {
            setExporting(false);
        }
    };

    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', fontFamily: 'Inter, system-ui, sans-serif' }}>
            {/* ═══ HEADER LIMPIO CALIDAD-QOAG ═══ */}
            <div style={{
                background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: '12px',
                padding: '14px 20px', display: 'flex', justifyContent: 'space-between',
                alignItems: 'center', flexWrap: 'wrap', gap: '12px',
                boxShadow: '0 1px 3px rgba(15, 23, 42, 0.03)',
            }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                    <div style={{
                        width: '38px', height: '38px', borderRadius: '10px',
                        background: '#EFF6FF', border: '1px solid #BFDBFE',
                        display: 'flex', alignItems: 'center', justifyContent: 'center', color: COLOR_NAVY, flexShrink: 0,
                    }}>
                        <Activity size={20} />
                    </div>
                    <div>
                        <h2 style={{ margin: 0, fontSize: '1.12rem', fontWeight: 900, color: COLOR_NAVY, letterSpacing: '-0.015em' }}>
                            Guardia DxI — Tomografía · Radiología · Ecografía
                        </h2>
                        <div style={{ fontSize: '0.74rem', color: '#64748B', fontWeight: 500 }}>
                            Agendas SALUS Sede San Luis Sur · Período {fmtFechaAR(effDesde)} al {fmtFechaAR(effHasta)}
                        </div>
                    </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <button
                        type="button"
                        onClick={handleExportExcel}
                        disabled={exporting || loading}
                        style={{
                            background: COLOR_NAVY, border: `1px solid ${COLOR_NAVY}`, color: '#FFFFFF',
                            borderRadius: '8px', padding: '7px 13px', fontSize: '0.75rem', fontWeight: 700,
                            cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '6px',
                        }}
                    >
                        <FileSpreadsheet size={14} /> {exporting ? 'Generando...' : 'Exportar Excel'}
                    </button>
                    <button
                        type="button"
                        onClick={loadData}
                        style={{
                            background: '#FFFFFF', border: '1px solid #CBD5E1', color: '#475569',
                            borderRadius: '8px', padding: '7px 10px', cursor: 'pointer', display: 'inline-flex', alignItems: 'center',
                        }}
                        title="Actualizar datos"
                    >
                        <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
                    </button>
                </div>
            </div>

            {/* ═══ BARRA DE PULSO ANIMADA ═══ */}
            <GobernanzaBarraPulso
                loading={loading}
                items={[
                    {
                        key: 'total',
                        label: 'Total Estudios Guardia',
                        value: kpis.total,
                        barPct: kpis.pctOs,
                        barLeftLabel: `OS: ${kpis.os.toLocaleString('es-AR')} (${kpis.pctOs.toFixed(0)}%)`,
                        barRightLabel: `Part: ${kpis.part.toLocaleString('es-AR')}`,
                        sub: `${kpis.pacUnicos.toLocaleString('es-AR')} pac.`,
                        actionLabel: filterMod !== 'TODAS' ? 'Ver todas' : undefined,
                        onAction: filterMod !== 'TODAS' ? () => setFilterMod('TODAS') : undefined,
                    },
                    {
                        key: 'tc',
                        label: 'Guardia Tomografía (TC)',
                        value: kpis.tc,
                        accentColor: '#6D28D9',
                        sub: kpis.total > 0 ? `${((kpis.tc * 100) / kpis.total).toFixed(1)}% del total` : '0%',
                        actionLabel: filterMod === 'TOMOGRAFIA' ? 'Activa' : 'Filtrar',
                        actionActive: filterMod === 'TOMOGRAFIA',
                        onAction: () => setFilterMod(m => m === 'TOMOGRAFIA' ? 'TODAS' : 'TOMOGRAFIA'),
                    },
                    {
                        key: 'rx',
                        label: 'Guardia Radiología (RX)',
                        value: kpis.rx,
                        accentColor: COLOR_NAVY,
                        sub: kpis.total > 0 ? `${((kpis.rx * 100) / kpis.total).toFixed(1)}% · Interno 237` : '0%',
                        actionLabel: filterMod === 'RADIOLOGIA' ? 'Activa' : 'Filtrar',
                        actionActive: filterMod === 'RADIOLOGIA',
                        onAction: () => setFilterMod(m => m === 'RADIOLOGIA' ? 'TODAS' : 'RADIOLOGIA'),
                    },
                    {
                        key: 'eco',
                        label: 'Guardias Ecografías (ECO)',
                        value: kpis.eco,
                        accentColor: '#059669',
                        sub: kpis.total > 0 ? `${((kpis.eco * 100) / kpis.total).toFixed(1)}% del total` : '0%',
                        actionLabel: filterMod === 'ECOGRAFIA' ? 'Activa' : 'Filtrar',
                        actionActive: filterMod === 'ECOGRAFIA',
                        onAction: () => setFilterMod(m => m === 'ECOGRAFIA' ? 'TODAS' : 'ECOGRAFIA'),
                    },
                ]}
            />

            {/* ═══ BARRA DE VISTAS Y FILTROS ═══ */}
            <div style={{
                background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: '12px',
                padding: '10px 14px', display: 'flex', justifyContent: 'space-between',
                alignItems: 'center', flexWrap: 'wrap', gap: '10px',
            }}>
                <div style={{ display: 'inline-flex', background: '#F1F5F9', padding: '3px', borderRadius: '9px', border: '1px solid #E2E8F0', gap: '3px' }}>
                    {[
                        { id: 'nomina', label: 'Nómina y Códigos', icon: Table2 },
                        { id: 'agenda', label: 'Agenda 3 Guardias', icon: Columns3 },
                        { id: 'stats', label: 'Estadísticas Mensuales', icon: BarChart3 },
                    ].map(v => {
                        const Icon = v.icon;
                        const active = activeView === v.id;
                        return (
                            <button
                                key={v.id}
                                type="button"
                                onClick={() => setActiveView(v.id)}
                                style={{
                                    display: 'inline-flex', alignItems: 'center', gap: '6px',
                                    padding: '6px 12px', borderRadius: '7px', border: 'none',
                                    background: active ? COLOR_NAVY : 'transparent',
                                    color: active ? '#FFFFFF' : '#475569',
                                    fontSize: '0.76rem', fontWeight: 700, cursor: 'pointer',
                                }}
                            >
                                <Icon size={14} /> {v.label}
                            </button>
                        );
                    })}
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <select
                        value={filterCobertura}
                        onChange={e => setFilterCobertura(e.target.value)}
                        style={{ padding: '6px 10px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.76rem', color: '#0F172A' }}
                    >
                        <option value="TODAS">Cobertura: Todas</option>
                        <option value="OBRA_SOCIAL">Solo Obra Social</option>
                        <option value="PARTICULAR">Solo Particulares</option>
                    </select>

                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '0.74rem', fontWeight: 600, color: '#475569', cursor: 'pointer' }}>
                        <input type="checkbox" checked={soloEfectivos} onChange={e => setSoloEfectivos(e.target.checked)} />
                        Solo efectivos
                    </label>

                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '0.74rem', fontWeight: 600, color: '#475569', cursor: 'pointer' }}>
                        <input type="checkbox" checked={ocultarContraste} onChange={e => setOcultarContraste(e.target.checked)} />
                        Ocultar contrastes
                    </label>

                    <div style={{ position: 'relative' }}>
                        <Search size={13} color="#94A3B8" style={{ position: 'absolute', left: '9px', top: '50%', transform: 'translateY(-50%)' }} />
                        <input
                            type="text"
                            value={searchText}
                            onChange={e => setSearchText(e.target.value)}
                            placeholder="Paciente, DNI, NHC, código..."
                            style={{ padding: '6px 10px 6px 28px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.76rem', width: '215px' }}
                        />
                    </div>
                </div>
            </div>

            {/* ═══ VISTA 1: NÓMINA DE PACIENTES Y CÓDIGOS ═══ */}
            {activeView === 'nomina' && (
                <div style={{ background: '#FFFFFF', border: '1px solid #CBD5E1', borderRadius: '12px', overflow: 'hidden', boxShadow: '0 2px 6px rgba(15,23,42,0.04)' }}>
                    <div style={{
                        background: 'linear-gradient(135deg, #003B73 0%, #0B4F8A 100%)',
                        padding: '12px 18px', color: '#FFFFFF', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px'
                    }}>
                        <div>
                            <div style={{ fontSize: '0.92rem', fontWeight: 800 }}>Nómina de Pacientes y Códigos Realizados</div>
                            <div style={{ fontSize: '0.73rem', color: '#DBEAFE' }}>
                                {filteredRows.length.toLocaleString('es-AR')} estudio(s) encontrados · Clic en una fila para ver detalle SALUS
                            </div>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <select
                                value={pageSize}
                                onChange={e => { setPageSize(Number(e.target.value)); setPage(1); }}
                                style={{ padding: '4px 8px', borderRadius: '6px', border: 'none', fontSize: '0.73rem', fontWeight: 700, color: COLOR_NAVY }}
                            >
                                <option value={30}>30 por pág.</option>
                                <option value={100}>100 por pág.</option>
                            </select>
                        </div>
                    </div>

                    <div style={{ overflowX: 'auto' }}>
                        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.78rem' }}>
                            <thead>
                                <tr style={{ background: '#F8FAFC', borderBottom: '2px solid #E2E8F0', color: COLOR_NAVY, textAlign: 'left' }}>
                                    <th style={{ padding: '9px 12px' }}>Fecha / Hora</th>
                                    <th style={{ padding: '9px 10px' }}>Guardia</th>
                                    <th style={{ padding: '9px 10px' }}>Paciente</th>
                                    <th style={{ padding: '9px 10px' }}>DNI / NHC</th>
                                    <th style={{ padding: '9px 10px' }}>Obra Social</th>
                                    <th style={{ padding: '9px 10px' }}>Código</th>
                                    <th style={{ padding: '9px 10px' }}>Estudio Realizado</th>
                                    <th style={{ padding: '9px 12px' }}>Estado</th>
                                </tr>
                            </thead>
                            <tbody>
                                {loading ? (
                                    <tr><td colSpan={8} style={{ padding: '28px', textAlign: 'center', color: '#64748B' }}>Cargando registros de Guardia DxI...</td></tr>
                                ) : pagedRows.length === 0 ? (
                                    <tr><td colSpan={8} style={{ padding: '28px', textAlign: 'center', color: '#64748B' }}>No hay estudios para los filtros seleccionados.</td></tr>
                                ) : pagedRows.map((r, idx) => {
                                    const meta = MOD_META[r.modalidad] || MOD_META.RADIOLOGIA;
                                    const ef = isEfectivo(r.asistencia);
                                    return (
                                        <tr
                                            key={r.salus_visita_id}
                                            onClick={() => setSelectedRow(r)}
                                            style={{ borderBottom: '1px solid #F1F5F9', background: idx % 2 ? '#F8FAFC' : '#FFFFFF', cursor: 'pointer' }}
                                        >
                                            <td style={{ padding: '9px 12px', whiteSpace: 'nowrap' }}>
                                                <div style={{ fontWeight: 700, color: '#0F172A' }}>{fmtFechaAR(r.fecha)}</div>
                                                <div style={{ fontSize: '0.69rem', color: '#64748B' }}>{r.hora ? `${r.hora} hs` : '—'}</div>
                                            </td>
                                            <td style={{ padding: '9px 10px' }}>
                                                <span style={{
                                                    padding: '2px 8px', borderRadius: '6px', fontSize: '0.69rem', fontWeight: 800,
                                                    background: meta.bg, color: meta.color, border: `1px solid ${meta.border}`, whiteSpace: 'nowrap'
                                                }}>
                                                    {meta.short} · {r.modalidad}
                                                </span>
                                            </td>
                                            <td style={{ padding: '9px 10px', fontWeight: 700, color: '#0F172A' }}>{r.paciente}</td>
                                            <td style={{ padding: '9px 10px', whiteSpace: 'nowrap' }}>
                                                <div style={{ fontWeight: 700, color: '#0F172A' }}>{r.dni ? `DNI ${r.dni}` : '—'}</div>
                                                <div style={{ fontSize: '0.69rem', color: '#64748B' }}>NHC {r.nhc || '—'}</div>
                                            </td>
                                            <td style={{ padding: '9px 10px', color: '#334155', maxWidth: '210px' }}>{r.obra_social || 'PARTICULAR'}</td>
                                            <td style={{ padding: '9px 10px', whiteSpace: 'nowrap' }}>
                                                {r.codigo_estudio ? (
                                                    <span style={{
                                                        fontFamily: 'ui-monospace, monospace', fontSize: '0.72rem', fontWeight: 800,
                                                        background: '#F1F5F9', color: COLOR_NAVY, padding: '2px 6px', borderRadius: '5px', border: '1px solid #E2E8F0'
                                                    }}>
                                                        {r.codigo_estudio}
                                                    </span>
                                                ) : <span style={{ color: '#94A3B8' }}>—</span>}
                                            </td>
                                            <td style={{ padding: '9px 10px', fontWeight: 600, color: '#1E293B' }}>{r.estudio}</td>
                                            <td style={{ padding: '9px 12px', whiteSpace: 'nowrap' }}>
                                                <span style={{
                                                    padding: '2px 8px', borderRadius: '999px', fontSize: '0.69rem', fontWeight: 700,
                                                    background: ef ? '#DCFCE7' : '#FEF3C7', color: ef ? '#166534' : '#92400E'
                                                }}>
                                                    {r.asistencia || 'Sin Registrar'}
                                                </span>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>

                    {totalPages > 1 && (
                        <div style={{ padding: '10px 16px', background: '#F8FAFC', borderTop: '1px solid #E2E8F0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.75rem', color: '#475569' }}>
                            <span>Página <strong>{page}</strong> de <strong>{totalPages}</strong></span>
                            <div style={{ display: 'flex', gap: '6px' }}>
                                <button type="button" disabled={page <= 1} onClick={() => setPage(p => Math.max(1, p - 1))} style={{ padding: '4px 10px', borderRadius: '6px', border: '1px solid #CBD5E1', background: '#FFFFFF', cursor: page <= 1 ? 'not-allowed' : 'pointer', fontWeight: 700 }}>Anterior</button>
                                <button type="button" disabled={page >= totalPages} onClick={() => setPage(p => Math.min(totalPages, p + 1))} style={{ padding: '4px 10px', borderRadius: '6px', border: '1px solid #CBD5E1', background: '#FFFFFF', cursor: page >= totalPages ? 'not-allowed' : 'pointer', fontWeight: 700 }}>Siguiente</button>
                            </div>
                        </div>
                    )}
                </div>
            )}

            {/* ═══ VISTA 2: AGENDA 3 GUARDIAS (ESPEJO MODERNO SALUS) ═══ */}
            {activeView === 'agenda' && (
                <div style={{ background: '#FFFFFF', border: '1px solid #CBD5E1', borderRadius: '12px', overflow: 'hidden' }}>
                    <div style={{
                        background: 'linear-gradient(135deg, #003B73 0%, #0B4F8A 100%)',
                        padding: '12px 18px', color: '#FFFFFF', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px'
                    }}>
                        <div>
                            <div style={{ fontSize: '0.92rem', fontWeight: 800 }}>Agenda Simultánea de las 3 Guardias — San Luis Sur</div>
                            <div style={{ fontSize: '0.73rem', color: '#DBEAFE' }}>TOMOGRAFIA · RADIOLOGIA (Interno 237) · GUARDIAS ECOGRAFIAS</div>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <Calendar size={14} color="#BFDBFE" />
                            <select
                                value={selectedDay && availableDays.includes(selectedDay) ? selectedDay : (availableDays[0] || '')}
                                onChange={e => setSelectedDay(e.target.value)}
                                style={{ padding: '5px 10px', borderRadius: '7px', border: 'none', fontSize: '0.76rem', fontWeight: 700, color: COLOR_NAVY }}
                            >
                                {availableDays.map(d => <option key={d} value={d}>{fmtFechaAR(d)}</option>)}
                            </select>
                        </div>
                    </div>

                    <div style={{ padding: '14px', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '14px' }}>
                        {['TOMOGRAFIA', 'RADIOLOGIA', 'ECOGRAFIA'].map(modKey => {
                            const meta = MOD_META[modKey];
                            const colRows = agendaDayRows.filter(r => r.modalidad === modKey);
                            return (
                                <div key={modKey} style={{ border: '1px solid #E2E8F0', borderRadius: '10px', overflow: 'hidden', background: '#F8FAFC', display: 'flex', flexDirection: 'column' }}>
                                    <div style={{ background: meta.grad, color: '#FFFFFF', padding: '10px 14px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                        <div>
                                            <div style={{ fontWeight: 900, fontSize: '0.84rem' }}>{meta.label}</div>
                                            <div style={{ fontSize: '0.69rem', opacity: 0.9 }}>{modKey === 'RADIOLOGIA' ? 'Interno 237 · Placas / RX' : 'Guardia San Luis Sur'}</div>
                                        </div>
                                        <span style={{ background: 'rgba(255,255,255,0.22)', padding: '2px 9px', borderRadius: '999px', fontSize: '0.74rem', fontWeight: 800 }}>
                                            {colRows.length}
                                        </span>
                                    </div>
                                    <div style={{ padding: '10px', display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '520px', overflowY: 'auto' }}>
                                        {colRows.length === 0 ? (
                                            <div style={{ textAlign: 'center', color: '#94A3B8', fontSize: '0.75rem', padding: '28px 10px' }}>Sin estudios registrados este día.</div>
                                        ) : colRows.map(r => (
                                            <div
                                                key={r.salus_visita_id}
                                                onClick={() => setSelectedRow(r)}
                                                style={{
                                                    background: '#FFFFFF', border: '1px solid #E2E8F0', borderLeft: `4px solid ${meta.color}`,
                                                    borderRadius: '8px', padding: '9px 11px', cursor: 'pointer',
                                                    boxShadow: '0 1px 2px rgba(15,23,42,0.03)',
                                                }}
                                            >
                                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.7rem', color: '#64748B', fontWeight: 700 }}>
                                                    <span>{r.hora ? `${r.hora} hs` : 'Sin hora'}</span>
                                                    {r.codigo_estudio && (
                                                        <span style={{ fontFamily: 'ui-monospace, monospace', background: '#F1F5F9', color: COLOR_NAVY, padding: '1px 5px', borderRadius: '4px', fontWeight: 800 }}>
                                                            {r.codigo_estudio}
                                                        </span>
                                                    )}
                                                </div>
                                                <div style={{ fontSize: '0.82rem', fontWeight: 800, color: '#0F172A', margin: '3px 0' }}>{r.paciente}</div>
                                                <div style={{ fontSize: '0.74rem', color: '#334155', fontWeight: 600 }}>{r.estudio}</div>
                                                <div style={{ fontSize: '0.69rem', color: '#64748B', marginTop: '4px', display: 'flex', justifyContent: 'space-between', gap: '6px' }}>
                                                    <span>DNI {r.dni || '—'} · NHC {r.nhc || '—'}</span>
                                                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '140px' }}>{r.obra_social}</span>
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </div>
            )}

            {/* ═══ VISTA 3: ESTADÍSTICAS MENSUALES ═══ */}
            {activeView === 'stats' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                    {kpis.total > 0 && (
                        <AnilloToroidal3D
                            title="Mix de Estudios de Guardia DxI por Modalidad"
                            subtitle="Hacé clic en una guardia para inspeccionar su peso asistencial"
                            height={240}
                            segments={[
                                { label: 'Radiología (RX)', value: kpis.rx, color: '#003B73', valueLabel: kpis.rx.toLocaleString('es-AR'), detail: `${((kpis.rx * 100) / kpis.total).toFixed(1)}% del total`, onAction: () => { setFilterMod('RADIOLOGIA'); setActiveView('nomina'); }, actionLabel: 'Ver nómina RX →' },
                                { label: 'Tomografía (TC)', value: kpis.tc, color: '#6D28D9', valueLabel: kpis.tc.toLocaleString('es-AR'), detail: `${((kpis.tc * 100) / kpis.total).toFixed(1)}% del total`, onAction: () => { setFilterMod('TOMOGRAFIA'); setActiveView('nomina'); }, actionLabel: 'Ver nómina TC →' },
                                { label: 'Guardias Ecografías', value: kpis.eco, color: '#059669', valueLabel: kpis.eco.toLocaleString('es-AR'), detail: `${((kpis.eco * 100) / kpis.total).toFixed(1)}% del total`, onAction: () => { setFilterMod('ECOGRAFIA'); setActiveView('nomina'); }, actionLabel: 'Ver nómina ECO →' },
                            ].filter(s => s.value > 0)}
                        />
                    )}

                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(420px, 1fr))', gap: '16px' }}>
                        {/* Evolución Mensual */}
                        <div style={{ background: '#FFFFFF', border: '1px solid #CBD5E1', borderRadius: '12px', overflow: 'hidden' }}>
                            <div style={{ background: 'linear-gradient(135deg, #003B73 0%, #0B4F8A 100%)', padding: '12px 18px', color: '#FFFFFF' }}>
                                <div style={{ fontSize: '0.9rem', fontWeight: 800 }}>Evolución Mensual de Guardia DxI</div>
                                <div style={{ fontSize: '0.72rem', color: '#DBEAFE' }}>Cantidad de estudios realizados mes a mes por agenda</div>
                            </div>
                            <div style={{ padding: '16px', height: '290px' }}>
                                <ResponsiveContainer width="100%" height="100%">
                                    <BarChart data={monthlySeries} margin={{ top: 8, right: 12, left: -12, bottom: 4 }}>
                                        <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                                        <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748B' }} />
                                        <YAxis tick={{ fontSize: 11, fill: '#64748B' }} />
                                        <Tooltip contentStyle={{ borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.78rem' }} />
                                        <Legend wrapperStyle={{ fontSize: '0.76rem' }} />
                                        <Bar dataKey="RADIOLOGIA" name="Radiología (RX)" stackId="a" fill="#003B73" />
                                        <Bar dataKey="TOMOGRAFIA" name="Tomografía (TC)" stackId="a" fill="#6D28D9" />
                                        <Bar dataKey="ECOGRAFIA" name="Ecografía (ECO)" stackId="a" fill="#059669" radius={[4, 4, 0, 0]} />
                                    </BarChart>
                                </ResponsiveContainer>
                            </div>
                        </div>

                        {/* Top Códigos y Estudios */}
                        <div style={{ background: '#FFFFFF', border: '1px solid #CBD5E1', borderRadius: '12px', overflow: 'hidden' }}>
                            <div style={{ background: 'linear-gradient(135deg, #003B73 0%, #0B4F8A 100%)', padding: '12px 18px', color: '#FFFFFF' }}>
                                <div style={{ fontSize: '0.9rem', fontWeight: 800 }}>Top Estudios y Códigos de Guardia</div>
                                <div style={{ fontSize: '0.72rem', color: '#DBEAFE' }}>Prácticas más frecuentes del período filtrado</div>
                            </div>
                            <div style={{ padding: '12px 16px', maxHeight: '290px', overflowY: 'auto' }}>
                                {topEstudios.map((st, i) => {
                                    const pct = topEstudios[0]?.count ? (st.count * 100) / topEstudios[0].count : 0;
                                    const col = MOD_META[st.modalidad]?.color || COLOR_NAVY;
                                    return (
                                        <div key={i} style={{ padding: '6px 0', borderBottom: '1px solid #F1F5F9' }}>
                                            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', fontWeight: 700, color: '#0F172A', gap: '8px' }}>
                                                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{st.label}</span>
                                                <span style={{ color: col, flexShrink: 0 }}>{st.count.toLocaleString('es-AR')}</span>
                                            </div>
                                            <div style={{ height: '5px', borderRadius: '999px', background: '#E2E8F0', marginTop: '4px', overflow: 'hidden' }}>
                                                <div style={{ width: `${pct}%`, height: '100%', background: col }} />
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    </div>

                    {/* Top Obras Sociales */}
                    <div style={{ background: '#FFFFFF', border: '1px solid #CBD5E1', borderRadius: '12px', overflow: 'hidden' }}>
                        <div style={{ background: 'linear-gradient(135deg, #003B73 0%, #0B4F8A 100%)', padding: '12px 18px', color: '#FFFFFF' }}>
                            <div style={{ fontSize: '0.9rem', fontWeight: 800 }}>Top Obras Sociales y Financiadores en Guardia DxI</div>
                        </div>
                        <div style={{ padding: '12px 18px', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '10px' }}>
                            {topObrasSociales.map(([os, cnt], idx) => (
                                <div key={os} style={{ border: '1px solid #E2E8F0', borderRadius: '8px', padding: '9px 12px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                    <span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#0F172A', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                        {idx + 1}. {os}
                                    </span>
                                    <span style={{ fontSize: '0.82rem', fontWeight: 900, color: COLOR_NAVY, marginLeft: '8px' }}>{cnt.toLocaleString('es-AR')}</span>
                                </div>
                            ))}
                        </div>
                    </div>
                </div>
            )}

            {/* ═══ MODAL DETALLE DE ESTUDIO ═══ */}
            {selectedRow && (
                <div
                    onClick={() => setSelectedRow(null)}
                    style={{ position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.45)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}
                >
                    <div
                        onClick={e => e.stopPropagation()}
                        style={{ background: '#FFFFFF', borderRadius: '12px', maxWidth: '540px', width: '100%', overflow: 'hidden', boxShadow: '0 20px 45px rgba(15,23,42,0.25)' }}
                    >
                        <div style={{ background: COLOR_NAVY, color: '#FFFFFF', padding: '14px 18px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <div>
                                <div style={{ fontWeight: 800, fontSize: '0.95rem' }}>{selectedRow.paciente}</div>
                                <div style={{ fontSize: '0.73rem', color: '#DBEAFE' }}>ID Visita SALUS #{selectedRow.salus_visita_id} · {selectedRow.agenda_salus}</div>
                            </div>
                            <button type="button" onClick={() => setSelectedRow(null)} style={{ background: 'rgba(255,255,255,0.18)', border: 'none', color: '#FFFFFF', borderRadius: '6px', padding: '4px 8px', cursor: 'pointer' }}>
                                <X size={16} />
                            </button>
                        </div>
                        <div style={{ padding: '18px', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', fontSize: '0.8rem' }}>
                            <div><div style={{ fontSize: '0.67rem', fontWeight: 800, color: '#64748B', textTransform: 'uppercase' }}>DNI / NHC</div><div style={{ fontWeight: 700 }}>DNI {selectedRow.dni || '—'} · NHC {selectedRow.nhc || '—'}</div></div>
                            <div><div style={{ fontSize: '0.67rem', fontWeight: 800, color: '#64748B', textTransform: 'uppercase' }}>Fecha y Hora</div><div style={{ fontWeight: 700 }}>{fmtFechaAR(selectedRow.fecha)} · {selectedRow.hora || '—'} hs</div></div>
                            <div style={{ gridColumn: '1 / -1' }}><div style={{ fontSize: '0.67rem', fontWeight: 800, color: '#64748B', textTransform: 'uppercase' }}>Obra Social / Financiador</div><div style={{ fontWeight: 700 }}>{selectedRow.obra_social} ({selectedRow.tipo_financiador})</div></div>
                            <div style={{ gridColumn: '1 / -1' }}><div style={{ fontSize: '0.67rem', fontWeight: 800, color: '#64748B', textTransform: 'uppercase' }}>Código y Estudio</div><div style={{ fontWeight: 800, color: COLOR_NAVY }}>{selectedRow.codigo_estudio ? `[${selectedRow.codigo_estudio}] ` : ''}{selectedRow.estudio}</div></div>
                            <div><div style={{ fontSize: '0.67rem', fontWeight: 800, color: '#64748B', textTransform: 'uppercase' }}>Responsable</div><div style={{ fontWeight: 600 }}>{selectedRow.responsable || '—'}</div></div>
                            <div><div style={{ fontSize: '0.67rem', fontWeight: 800, color: '#64748B', textTransform: 'uppercase' }}>Asistencia</div><div style={{ fontWeight: 700 }}>{selectedRow.asistencia || '—'}</div></div>
                            {selectedRow.comentarios && (
                                <div style={{ gridColumn: '1 / -1', background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: '8px', padding: '10px 12px' }}>
                                    <div style={{ fontSize: '0.67rem', fontWeight: 800, color: '#64748B', textTransform: 'uppercase', marginBottom: '4px' }}>Detalle / Petición SALUS</div>
                                    <div style={{ fontSize: '0.76rem', color: '#334155', whiteSpace: 'pre-wrap' }}>{selectedRow.comentarios}</div>
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
