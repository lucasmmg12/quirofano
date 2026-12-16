import React, { useState, useEffect, useMemo } from 'react';
import {
    ArrowLeft, BookOpen, CheckCircle2, ClipboardCheck, Database,
    FileText, Layers, Loader2, RefreshCw, Search, Target, Zap
} from 'lucide-react';
import {
    fetchAllSectoresResumen,
    formatPeriodoLabel,
} from '../../services/reunionesServicioService';
import ReunionesServicioPanel from './ReunionesServicioPanel';

const COLOR_NAVY = '#003B73';

const FUENTE_BADGE = {
    SALUS: { bg: '#DCFCE7', color: '#166534', border: '#86EFAC', label: 'SALUS' },
    SUPABASE: { bg: '#EFF6FF', color: '#1E40AF', border: '#BFDBFE', label: 'Plataforma' },
    MIXTO: { bg: '#FEF3C7', color: '#92400E', border: '#FDE68A', label: 'SALUS + Manual' },
    MANUAL: { bg: '#F1F5F9', color: '#475569', border: '#CBD5E1', label: 'Manual' },
};

export default function GobernanzaSectoresDirectory({ onBack, addToast }) {
    const [sectores, setSectores] = useState([]);
    const [loading, setLoading] = useState(true);
    const [search, setSearch] = useState('');
    const [grupoFilter, setGrupoFilter] = useState('TODOS');
    const [fuenteFilter, setFuenteFilter] = useState('TODAS');
    const [selectedSectorId, setSelectedSectorId] = useState(null);

    const loadData = async () => {
        setLoading(true);
        try {
            const list = await fetchAllSectoresResumen();
            setSectores(list);
        } catch (err) {
            console.error('[GobernanzaSectoresDirectory] Error cargando sectores:', err);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        loadData();
    }, []);

    const grupos = useMemo(() => {
        const set = new Set(sectores.map(s => s.grupo).filter(Boolean));
        return ['TODOS', ...Array.from(set)];
    }, [sectores]);

    const filtered = useMemo(() => {
        const q = search.trim().toLowerCase();
        return sectores.filter(s => {
            if (grupoFilter !== 'TODOS' && s.grupo !== grupoFilter) return false;
            if (fuenteFilter !== 'TODAS' && s.fuente_automatizacion !== fuenteFilter) return false;
            if (!q) return true;
            return (
                String(s.nombre || '').toLowerCase().includes(q) ||
                String(s.sector_id || '').toLowerCase().includes(q) ||
                String(s.grupo || '').toLowerCase().includes(q)
            );
        });
    }, [sectores, search, grupoFilter, fuenteFilter]);

    const totals = useMemo(() => ({
        totalSectores: sectores.length,
        conInformes: sectores.filter(s => s.informesCount > 0).length,
        totalObjetivos: sectores.reduce((a, s) => a + (s.objetivosCount || 0), 0),
        conWord2026: sectores.filter(s => s.tieneResumenWord2026).length,
        automatizados: sectores.filter(s => s.fuente_automatizacion !== 'MANUAL').length,
    }), [sectores]);

    if (selectedSectorId) {
        return (
            <div style={{ padding: '20px 28px', background: '#F8FAFC', minHeight: '100vh' }}>
                <div style={{ marginBottom: '14px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
                    <button
                        type="button"
                        onClick={() => { setSelectedSectorId(null); loadData(); }}
                        style={{
                            display: 'inline-flex', alignItems: 'center', gap: '6px',
                            padding: '8px 14px', borderRadius: '8px', border: '1px solid #CBD5E1',
                            background: '#FFFFFF', color: COLOR_NAVY, fontSize: '0.8rem', fontWeight: 700, cursor: 'pointer'
                        }}
                    >
                        <ArrowLeft size={15} /> Volver a Matriz de Sectores ({sectores.length})
                    </button>
                </div>
                <ReunionesServicioPanel sectorId={selectedSectorId} addToast={addToast} />
            </div>
        );
    }

    return (
        <div style={{ padding: '24px 32px', background: '#F8FAFC', minHeight: '100vh', fontFamily: "'Inter', system-ui, sans-serif" }}>
            {/* Header Institucional */}
            <div style={{
                background: '#FFFFFF', border: '1px solid #CBD5E1', borderRadius: '12px',
                padding: '18px 22px', marginBottom: '18px', boxShadow: '0 2px 6px rgba(15, 23, 42, 0.04)',
                display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px'
            }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                    {onBack && (
                        <button
                            type="button"
                            onClick={onBack}
                            style={{
                                display: 'inline-flex', alignItems: 'center', gap: '5px',
                                padding: '8px 12px', borderRadius: '8px', border: '1px solid #CBD5E1',
                                background: '#F8FAFC', color: '#334155', fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer'
                            }}
                        >
                            <ArrowLeft size={15} /> Volver
                        </button>
                    )}
                    <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <ClipboardCheck size={22} color={COLOR_NAVY} />
                            <h2 style={{ margin: 0, fontSize: '1.25rem', fontWeight: 800, color: '#0F172A' }}>
                                Gobernanza de Datos · Directorio de Sectores ({totals.totalSectores})
                            </h2>
                        </div>
                        <p style={{ margin: '3px 0 0', fontSize: '0.8rem', color: '#64748B' }}>
                            Gestión unificada de Informes Ejecutivos (RDIR 04), Indicadores SALUS, Objetivos 2027 y Resúmenes Word 2026
                        </p>
                    </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                    <span style={{ padding: '5px 10px', borderRadius: '8px', background: '#EFF6FF', color: '#1E40AF', fontSize: '0.75rem', fontWeight: 700 }}>
                        {totals.conInformes}/{totals.totalSectores} con RDIR 04
                    </span>
                    <span style={{ padding: '5px 10px', borderRadius: '8px', background: '#DCFCE7', color: '#166534', fontSize: '0.75rem', fontWeight: 700 }}>
                        {totals.totalObjetivos} Objetivos 2027
                    </span>
                    <span style={{ padding: '5px 10px', borderRadius: '8px', background: '#F3E8FF', color: '#6B21A8', fontSize: '0.75rem', fontWeight: 700 }}>
                        {totals.conWord2026} Resúmenes Word 2026
                    </span>
                    <button
                        type="button"
                        onClick={loadData}
                        style={{
                            display: 'inline-flex', alignItems: 'center', gap: '6px',
                            padding: '7px 12px', borderRadius: '8px', border: '1px solid #CBD5E1',
                            background: '#FFFFFF', color: COLOR_NAVY, fontSize: '0.76rem', fontWeight: 700, cursor: 'pointer'
                        }}
                    >
                        <RefreshCw size={14} /> Actualizar
                    </button>
                </div>
            </div>

            {/* Filtros */}
            <div style={{
                background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: '10px',
                padding: '12px 16px', marginBottom: '16px',
                display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center'
            }}>
                <div style={{ position: 'relative', flex: '1 1 240px', maxWidth: '360px' }}>
                    <Search size={15} color="#94A3B8" style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)' }} />
                    <input
                        type="text"
                        value={search}
                        onChange={e => setSearch(e.target.value)}
                        placeholder="Buscar sector, código o grupo..."
                        style={{
                            width: '100%', padding: '8px 10px 8px 32px', borderRadius: '8px',
                            border: '1px solid #CBD5E1', fontSize: '0.8rem', boxSizing: 'border-box', outline: 'none'
                        }}
                    />
                </div>

                <select
                    value={grupoFilter}
                    onChange={e => setGrupoFilter(e.target.value)}
                    style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.8rem', color: '#0F172A', background: '#FFFFFF' }}
                >
                    {grupos.map(g => (
                        <option key={g} value={g}>{g === 'TODOS' ? 'Todos los Grupos' : g}</option>
                    ))}
                </select>

                <select
                    value={fuenteFilter}
                    onChange={e => setFuenteFilter(e.target.value)}
                    style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.8rem', color: '#0F172A', background: '#FFFFFF' }}
                >
                    <option value="TODAS">Todas las Fuentes</option>
                    <option value="SALUS">Automatizados SALUS</option>
                    <option value="SUPABASE">Automatizados Plataforma</option>
                    <option value="MIXTO">Mixto (SALUS + Manual)</option>
                    <option value="MANUAL">Carga Manual</option>
                </select>

                <span style={{ marginLeft: 'auto', fontSize: '0.76rem', color: '#64748B', fontWeight: 600 }}>
                    Mostrando {filtered.length} sectores
                </span>
            </div>

            {/* Tabla Consolidada */}
            {loading ? (
                <div style={{ padding: '60px', textAlign: 'center', color: '#64748B' }}>
                    <Loader2 size={28} className="spin" />
                    <div style={{ marginTop: '8px', fontSize: '0.85rem' }}>Cargando matriz de sectores...</div>
                </div>
            ) : (
                <div style={{
                    background: '#FFFFFF', border: '1px solid #CBD5E1', borderRadius: '12px',
                    overflow: 'hidden', boxShadow: '0 2px 8px rgba(15, 23, 42, 0.04)'
                }}>
                    <div style={{ overflowX: 'auto' }}>
                        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem' }}>
                            <thead>
                                <tr style={{ background: COLOR_NAVY, color: '#FFFFFF', textAlign: 'left' }}>
                                    <th style={{ padding: '11px 14px', fontWeight: 700 }}>Sector / Servicio</th>
                                    <th style={{ padding: '11px 12px', fontWeight: 700 }}>Fuente Datos</th>
                                    <th style={{ padding: '11px 12px', fontWeight: 700 }}>Informes RDIR 04</th>
                                    <th style={{ padding: '11px 12px', fontWeight: 700 }}>Indicadores</th>
                                    <th style={{ padding: '11px 12px', fontWeight: 700 }}>Objetivos 2027</th>
                                    <th style={{ padding: '11px 12px', fontWeight: 700 }}>Resumen Word 2026</th>
                                    <th style={{ padding: '11px 14px', fontWeight: 700, textAlign: 'right' }}>Acción</th>
                                </tr>
                            </thead>
                            <tbody>
                                {filtered.map((s, idx) => {
                                    const fb = FUENTE_BADGE[s.fuente_automatizacion] || FUENTE_BADGE.MANUAL;
                                    return (
                                        <tr
                                            key={s.sector_id}
                                            style={{
                                                borderBottom: '1px solid #E2E8F0',
                                                background: idx % 2 === 0 ? '#FFFFFF' : '#F8FAFC',
                                            }}
                                        >
                                            <td style={{ padding: '10px 14px' }}>
                                                <div style={{ fontWeight: 800, color: '#0F172A' }}>{s.nombre}</div>
                                                <div style={{ fontSize: '0.7rem', color: '#64748B', marginTop: '2px' }}>
                                                    <span style={{ fontWeight: 700, color: COLOR_NAVY }}>{s.sector_id}</span> · {s.grupo}
                                                </div>
                                            </td>
                                            <td style={{ padding: '10px 12px' }}>
                                                <span style={{
                                                    display: 'inline-flex', alignItems: 'center', gap: '4px',
                                                    padding: '3px 8px', borderRadius: '999px', fontSize: '0.7rem', fontWeight: 700,
                                                    background: fb.bg, color: fb.color, border: `1px solid ${fb.border}`
                                                }}>
                                                    {s.fuente_automatizacion !== 'MANUAL' && <Zap size={11} />}
                                                    {fb.label}
                                                </span>
                                                {s.kpisAutomatizadosCount > 0 && (
                                                    <div style={{ fontSize: '0.68rem', color: '#15803D', fontWeight: 600, marginTop: '3px' }}>
                                                        {s.kpisAutomatizadosCount} KPIs en caché live
                                                    </div>
                                                )}
                                            </td>
                                            <td style={{ padding: '10px 12px' }}>
                                                {s.informesCount > 0 ? (
                                                    <div>
                                                        <span style={{ fontWeight: 700, color: '#0F172A' }}>{s.informesCount} meses</span>
                                                        <div style={{ fontSize: '0.7rem', color: '#64748B' }}>
                                                            Últ: {formatPeriodoLabel(s.ultimoPeriodo)}
                                                        </div>
                                                    </div>
                                                ) : (
                                                    <span style={{ color: '#94A3B8', fontSize: '0.74rem' }}>Sin informes</span>
                                                )}
                                            </td>
                                            <td style={{ padding: '10px 12px', fontWeight: 700, color: '#334155' }}>
                                                {s.indicadoresCount || 0}
                                            </td>
                                            <td style={{ padding: '10px 12px' }}>
                                                {s.objetivosCount > 0 ? (
                                                    <div style={{ minWidth: '110px' }}>
                                                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.72rem', fontWeight: 700, color: '#0F172A', marginBottom: '3px' }}>
                                                            <span>{s.objetivosCount} obj.</span>
                                                            <span>{s.objetivosProgresoPct}%</span>
                                                        </div>
                                                        <div style={{ height: '6px', borderRadius: '999px', background: '#E2E8F0', overflow: 'hidden' }}>
                                                            <div style={{ width: `${s.objetivosProgresoPct}%`, height: '100%', background: '#059669' }} />
                                                        </div>
                                                    </div>
                                                ) : (
                                                    <span style={{ color: '#94A3B8', fontSize: '0.74rem' }}>Sin objetivos</span>
                                                )}
                                            </td>
                                            <td style={{ padding: '10px 12px' }}>
                                                {s.tieneResumenWord2026 ? (
                                                    <span style={{
                                                        display: 'inline-flex', alignItems: 'center', gap: '4px',
                                                        padding: '3px 8px', borderRadius: '999px', fontSize: '0.7rem', fontWeight: 700,
                                                        background: '#DCFCE7', color: '#166534', border: '1px solid #86EFAC'
                                                    }}>
                                                        <CheckCircle2 size={11} /> Cargado
                                                    </span>
                                                ) : (
                                                    <span style={{
                                                        display: 'inline-flex', alignItems: 'center', gap: '4px',
                                                        padding: '3px 8px', borderRadius: '999px', fontSize: '0.7rem', fontWeight: 600,
                                                        background: '#F1F5F9', color: '#64748B', border: '1px solid #E2E8F0'
                                                    }}>
                                                        Pendiente
                                                    </span>
                                                )}
                                            </td>
                                            <td style={{ padding: '10px 14px', textAlign: 'right' }}>
                                                <button
                                                    type="button"
                                                    onClick={() => setSelectedSectorId(s.sector_id)}
                                                    style={{
                                                        padding: '6px 12px', borderRadius: '8px', border: 'none',
                                                        background: COLOR_NAVY, color: '#FFFFFF',
                                                        fontSize: '0.75rem', fontWeight: 700, cursor: 'pointer'
                                                    }}
                                                >
                                                    Gestionar
                                                </button>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}
        </div>
    );
}
