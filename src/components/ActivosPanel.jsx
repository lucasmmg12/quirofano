import { useState, useEffect, useCallback, useMemo } from 'react';
import {
    Search, Plus, QrCode, Wrench, Shield, CheckCircle, AlertTriangle,
    X, AlertCircle, RefreshCw, Upload, Image as ImageIcon, MapPin, Pencil, History, Clock, Filter,
    FileText, Download, ExternalLink, ZoomIn, ZoomOut, RotateCw, LayoutGrid, List, Activity
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import {
    fetchSedes, fetchEquipos, crearEquipo, actualizarEquipo,
    registrarIntervencion, fetchIntervenciones,
    actualizarIntervencion, agregarDocumentosAIntervencion, normalizeIntervencionDocs
} from '../services/activosService';

export default function ActivosPanel({ currentUser, addToast }) {
    const [equipos, setEquipos] = useState([]);
    const [sedes, setSedes] = useState([]);
    const [loading, setLoading] = useState(true);

    // Filtros
    const [searchTerm, setSearchTerm] = useState('');
    const [filterSede, setFilterSede] = useState('');
    const [filterStatus, setFilterStatus] = useState('TODOS'); // 'TODOS' | 'OPERATIVO' | 'REVISION'
    const [filterAlert30Days, setFilterAlert30Days] = useState(false);
    const [viewMode, setViewMode] = useState('grid'); // 'grid' | 'table'
    const [currentPage, setCurrentPage] = useState(1);
    const pageSize = 50;

    // Modals
    const [showAltaModal, setShowAltaModal] = useState(false);
    const [editEquipo, setEditEquipo] = useState(null);
    const [showQRModal, setShowQRModal] = useState(null); // equipo
    const [showIntervencionModal, setShowIntervencionModal] = useState(null); // equipo
    const [showHistorialModal, setShowHistorialModal] = useState(null); // equipo

    const loadData = useCallback(async () => {
        setLoading(true);
        try {
            const [sData, eData] = await Promise.all([
                fetchSedes(),
                fetchEquipos()
            ]);
            setSedes(sData || []);
            setEquipos(eData || []);
        } catch (err) {
            console.error(err);
            addToast?.('Error al cargar activos: ' + err.message, 'error');
        } finally {
            setLoading(false);
        }
    }, [addToast]);

    useEffect(() => {
        loadData();
    }, [loadData]);

    const getDaysUntilMaintenance = (dateStr) => {
        if (!dateStr) return null;
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const target = new Date(dateStr + 'T00:00:00');
        return Math.ceil((target - today) / (1000 * 60 * 60 * 24));
    };

    const isOperativoStatus = (status) => status === 'Operativo' || status === 'Operativo (Quedó OK)';

    // Estadísticas
    const stats = useMemo(() => {
        let total = equipos.length;
        let operativos = 0;
        let mantenimiento = 0;
        let alertas30d = 0;
        const sedesMap = {};

        equipos.forEach(e => {
            if (isOperativoStatus(e.estado_operativo)) {
                operativos++;
            } else {
                mantenimiento++;
            }

            const sName = e.activos_sedes?.nombre || 'Sin sede';
            sedesMap[sName] = (sedesMap[sName] || 0) + 1;

            const days = getDaysUntilMaintenance(e.proximo_mantenimiento);
            if (days !== null && days <= 30) {
                alertas30d++;
            }
        });

        const disponibilidadPct = total > 0 ? Number(((operativos / total) * 100).toFixed(1)) : 0;
        const revisionPct = total > 0 ? Number(((mantenimiento / total) * 100).toFixed(1)) : 0;
        const sedesResumen = Object.entries(sedesMap)
            .sort((a, b) => b[1] - a[1])
            .slice(0, 3)
            .map(([n, c]) => `${n} (${c})`)
            .join(' · ');

        return { total, operativos, mantenimiento, alertas30d, disponibilidadPct, revisionPct, sedesResumen, sedesCount: Object.keys(sedesMap).length };
    }, [equipos]);

    const filteredEquipos = useMemo(() => {
        return equipos.filter(e => {
            const matchSearch = `${e.nombre || ''} ${e.modelo || ''} ${e.marca || ''} ${e.activos_sedes?.nombre || ''}`
                .toLowerCase()
                .includes(searchTerm.toLowerCase());
            const matchSede = filterSede ? e.sede_id === filterSede : true;
            const matchStatus = filterStatus === 'TODOS'
                ? true
                : filterStatus === 'OPERATIVO'
                    ? isOperativoStatus(e.estado_operativo)
                    : !isOperativoStatus(e.estado_operativo);

            let matchAlert = true;
            if (filterAlert30Days) {
                const days = getDaysUntilMaintenance(e.proximo_mantenimiento);
                matchAlert = days !== null && days <= 30;
            }

            return matchSearch && matchSede && matchStatus && matchAlert;
        });
    }, [equipos, searchTerm, filterSede, filterStatus, filterAlert30Days]);

    useEffect(() => {
        setCurrentPage(1);
    }, [searchTerm, filterSede, filterStatus, filterAlert30Days]);

    const paginatedEquipos = useMemo(() => {
        const start = (currentPage - 1) * pageSize;
        return filteredEquipos.slice(start, start + pageSize);
    }, [filteredEquipos, currentPage, pageSize]);

    const getStatusVisual = (status) => {
        if (isOperativoStatus(status)) {
            return { bg: '#ECFDF5', text: '#047857', border: '#A7F3D0', dot: '#059669', strip: 'linear-gradient(90deg, #10B981, #34D399)', isAlert: false };
        }
        if (status === 'Fuera de Servicio' || status === 'Fuera de Servicio (Taller)') {
            return { bg: '#FEF2F2', text: '#B91C1C', border: '#FECACA', dot: '#DC2626', strip: 'linear-gradient(90deg, #DC2626, #F87171)', isAlert: true };
        }
        if (status === 'Baja Definitiva') {
            return { bg: '#F1F5F9', text: '#475569', border: '#CBD5E1', dot: '#64748B', strip: 'linear-gradient(90deg, #64748B, #94A3B8)', isAlert: true };
        }
        return { bg: '#FFFBEB', text: '#B45309', border: '#FDE68A', dot: '#D97706', strip: 'linear-gradient(90deg, #F59E0B, #FBBF24)', isAlert: true };
    };

    return (
        <div className="content animate-fade-in" style={{ padding: '20px 24px 36px', width: '100%', maxWidth: '100%', margin: 0, fontFamily: "'Inter', sans-serif", display: 'flex', flexDirection: 'column', gap: '18px' }}>
            {/* Estilos scoped + animaciones suaves al pasar el cursor */}
            <style>{`
                .activos-v2-kpi {
                    background: #FFFFFF;
                    border: 1px solid #E2E8F0;
                    border-radius: 14px;
                    padding: 16px 18px;
                    box-shadow: 0 1px 3px rgba(15, 23, 42, 0.04);
                    display: flex;
                    flex-direction: column;
                    gap: 9px;
                    position: relative;
                    overflow: hidden;
                    cursor: pointer;
                    transition: transform 0.22s cubic-bezier(0.22, 1, 0.36, 1), box-shadow 0.22s ease, border-color 0.22s ease;
                }
                .activos-v2-kpi:hover {
                    transform: translateY(-4px);
                    border-color: #93C5FD;
                    box-shadow: 0 12px 26px -8px rgba(13, 59, 102, 0.14), 0 4px 10px -4px rgba(15, 23, 42, 0.05);
                }
                .activos-v2-kpi .activos-v2-kpi-icon {
                    transition: transform 0.22s cubic-bezier(0.22, 1, 0.36, 1);
                }
                .activos-v2-kpi:hover .activos-v2-kpi-icon {
                    transform: scale(1.1) rotate(-4deg);
                }

                .activos-v2-card {
                    background: #FFFFFF;
                    border: 1px solid #E2E8F0;
                    border-radius: 14px;
                    box-shadow: 0 1px 3px rgba(15, 23, 42, 0.04);
                    display: flex;
                    flex-direction: column;
                    overflow: hidden;
                    position: relative;
                    transition: transform 0.24s cubic-bezier(0.22, 1, 0.36, 1), box-shadow 0.24s ease, border-color 0.24s ease;
                }
                .activos-v2-card:hover {
                    transform: translateY(-5px);
                    border-color: #93C5FD;
                    box-shadow: 0 16px 32px -10px rgba(13, 59, 102, 0.16), 0 4px 12px -4px rgba(2, 132, 199, 0.08);
                }
                .activos-v2-card .activos-v2-avatar {
                    transition: transform 0.24s cubic-bezier(0.22, 1, 0.36, 1), background-color 0.2s ease, border-color 0.2s ease;
                }
                .activos-v2-card:hover .activos-v2-avatar {
                    transform: scale(1.08) rotate(-3deg);
                }
                .activos-v2-card .activos-v2-strip {
                    height: 3.5px;
                    width: 100%;
                    transition: height 0.2s ease;
                }
                .activos-v2-card:hover .activos-v2-strip {
                    height: 5px;
                }

                .activos-v2-btn {
                    display: inline-flex;
                    align-items: center;
                    justify-content: center;
                    gap: 5px;
                    padding: 6.5px 10px;
                    border-radius: 7px;
                    border: 1px solid #E2E8F0;
                    background: #FFFFFF;
                    color: #475569;
                    font-size: 0.75rem;
                    font-weight: 700;
                    cursor: pointer;
                    transition: all 0.16s ease;
                }
                .activos-v2-btn:hover {
                    border-color: #0284C7;
                    color: #0284C7;
                    background: #F0F9FF;
                    transform: translateY(-1px);
                }
                .activos-v2-btn-primary {
                    background: #F0F9FF;
                    border-color: #BAE6FD;
                    color: #0D3B66;
                    flex: 1;
                }
                .activos-v2-btn-primary:hover {
                    background: #0D3B66;
                    border-color: #0D3B66;
                    color: #FFFFFF;
                }
                .activos-v2-icon-btn {
                    width: 30px;
                    height: 30px;
                    padding: 0;
                    border-radius: 7px;
                    border: 1px solid #E2E8F0;
                    background: #FFFFFF;
                    color: #64748B;
                    display: inline-flex;
                    align-items: center;
                    justify-content: center;
                    cursor: pointer;
                    transition: all 0.16s ease;
                }
                .activos-v2-icon-btn:hover {
                    border-color: #0D3B66;
                    color: #0D3B66;
                    background: #F1F5F9;
                    transform: translateY(-1px);
                }
                .activos-v2-row {
                    border-bottom: 1px solid #F1F5F9;
                    transition: background-color 0.14s ease;
                }
                .activos-v2-row:hover {
                    background: #F8FBFF;
                }
            `}</style>

            {/* 1. ENCABEZADO INSTITUCIONAL */}
            <div style={{
                background: 'linear-gradient(135deg, #FFFFFF 0%, #F8FBFF 100%)',
                border: '1px solid #E2E8F0',
                borderRadius: '14px',
                padding: '18px 22px',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: '14px',
                boxShadow: '0 1px 3px rgba(15, 23, 42, 0.04)'
            }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                    <div style={{
                        width: '46px', height: '46px', borderRadius: '12px',
                        background: 'linear-gradient(135deg, #0D3B66 0%, #0284C7 100%)',
                        color: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'center',
                        boxShadow: '0 6px 16px rgba(13, 59, 102, 0.22)', flexShrink: 0
                    }}>
                        <Shield size={22} />
                    </div>
                    <div>
                        <h2 style={{ margin: 0, fontSize: '1.28rem', fontWeight: 800, color: '#0D3B66', letterSpacing: '-0.3px' }}>
                            Inventario de Activos Médicos
                        </h2>
                        <p style={{ margin: '2px 0 0', color: '#64748B', fontSize: '0.8rem' }}>
                            Trazabilidad de equipamiento biomédico, control de sedes y mantenimientos preventivos
                        </p>
                    </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <button
                        type="button"
                        onClick={() => setShowAltaModal(true)}
                        style={{
                            background: 'linear-gradient(135deg, #0D3B66 0%, #155E95 100%)',
                            color: '#FFFFFF', border: 'none', borderRadius: '9px',
                            padding: '9px 16px', fontSize: '0.82rem', fontWeight: 700,
                            display: 'inline-flex', alignItems: 'center', gap: '7px', cursor: 'pointer',
                            boxShadow: '0 3px 10px rgba(13, 59, 102, 0.22)'
                        }}
                    >
                        <Plus size={16} /> Nuevo Equipo
                    </button>
                    <button
                        type="button"
                        onClick={loadData}
                        style={{
                            background: '#FFFFFF', color: '#475569', border: '1px solid #E2E8F0', borderRadius: '9px',
                            padding: '9px 11px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer'
                        }}
                        title="Actualizar inventario"
                    >
                        <RefreshCw size={16} className={loading ? 'spin' : ''} />
                    </button>
                </div>
            </div>

            {/* 2. TARJETAS KPI CON JERARQUÍA Y ANIMACIÓN HOVER */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '14px' }}>
                {/* KPI 1: Total Equipos */}
                <div
                    className="activos-v2-kpi"
                    onClick={() => { setFilterStatus('TODOS'); setFilterAlert30Days(false); }}
                    style={{ borderColor: filterStatus === 'TODOS' && !filterAlert30Days ? '#93C5FD' : '#E2E8F0' }}
                >
                    <div style={{ position: 'absolute', top: 0, left: 0, right: 0, height: '3px', background: '#0D3B66' }} />
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span style={{ fontSize: '0.7rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.4px', color: '#64748B' }}>Total Equipos</span>
                        <div className="activos-v2-kpi-icon" style={{ width: '32px', height: '32px', borderRadius: '9px', background: '#E0F2FE', color: '#0D3B66', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                            <Shield size={16} />
                        </div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'baseline', gap: '9px' }}>
                        <span style={{ fontSize: '1.7rem', fontWeight: 900, color: '#0F172A', letterSpacing: '-0.6px', lineHeight: 1 }}>{stats.total}</span>
                        <span style={{ fontSize: '0.7rem', fontWeight: 700, padding: '2px 8px', borderRadius: '999px', background: '#E0F2FE', color: '#0D3B66' }}>
                            {stats.sedesCount} {stats.sedesCount === 1 ? 'Sede' : 'Sedes'}
                        </span>
                    </div>
                    <div style={{ fontSize: '0.72rem', color: '#64748B', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {stats.sedesResumen || 'Sin sedes registradas'}
                    </div>
                </div>

                {/* KPI 2: Operativos */}
                <div
                    className="activos-v2-kpi"
                    onClick={() => { setFilterStatus(filterStatus === 'OPERATIVO' ? 'TODOS' : 'OPERATIVO'); setFilterAlert30Days(false); }}
                    style={{ borderColor: filterStatus === 'OPERATIVO' ? '#10B981' : '#E2E8F0' }}
                >
                    <div style={{ position: 'absolute', top: 0, left: 0, right: 0, height: '3px', background: '#059669' }} />
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span style={{ fontSize: '0.7rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.4px', color: '#64748B' }}>Operativos</span>
                        <div className="activos-v2-kpi-icon" style={{ width: '32px', height: '32px', borderRadius: '9px', background: '#ECFDF5', color: '#059669', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                            <CheckCircle size={16} />
                        </div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'baseline', gap: '9px' }}>
                        <span style={{ fontSize: '1.7rem', fontWeight: 900, color: '#059669', letterSpacing: '-0.6px', lineHeight: 1 }}>{stats.operativos}</span>
                        <span style={{ fontSize: '0.7rem', fontWeight: 700, padding: '2px 8px', borderRadius: '999px', background: '#ECFDF5', color: '#047857' }}>
                            {stats.disponibilidadPct}% disponibilidad
                        </span>
                    </div>
                    <div style={{ width: '100%', height: '5px', borderRadius: '999px', background: '#E2E8F0', overflow: 'hidden' }}>
                        <div style={{ height: '100%', width: `${stats.disponibilidadPct}%`, background: '#059669', borderRadius: '999px', transition: 'width 0.4s ease' }} />
                    </div>
                </div>

                {/* KPI 3: En Revisión / Taller */}
                <div
                    className="activos-v2-kpi"
                    onClick={() => { setFilterStatus(filterStatus === 'REVISION' ? 'TODOS' : 'REVISION'); setFilterAlert30Days(false); }}
                    style={{ borderColor: filterStatus === 'REVISION' ? '#D97706' : '#E2E8F0' }}
                >
                    <div style={{ position: 'absolute', top: 0, left: 0, right: 0, height: '3px', background: '#D97706' }} />
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span style={{ fontSize: '0.7rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.4px', color: '#64748B' }}>En Revisión / Taller</span>
                        <div className="activos-v2-kpi-icon" style={{ width: '32px', height: '32px', borderRadius: '9px', background: '#FFFBEB', color: '#D97706', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                            <Wrench size={16} />
                        </div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'baseline', gap: '9px' }}>
                        <span style={{ fontSize: '1.7rem', fontWeight: 900, color: '#D97706', letterSpacing: '-0.6px', lineHeight: 1 }}>{stats.mantenimiento}</span>
                        <span style={{ fontSize: '0.7rem', fontWeight: 700, padding: '2px 8px', borderRadius: '999px', background: '#FFFBEB', color: '#B45309' }}>
                            {stats.revisionPct}% del parque
                        </span>
                    </div>
                    <div style={{ fontSize: '0.72rem', color: '#64748B' }}>
                        {stats.mantenimiento > 0 ? 'Equipos en seguimiento o taller' : 'Todo el equipamiento operativo'}
                    </div>
                </div>

                {/* KPI 4: Preventivo 30 Días */}
                <div
                    className="activos-v2-kpi"
                    onClick={() => setFilterAlert30Days(!filterAlert30Days)}
                    style={{
                        background: filterAlert30Days ? '#FFFBEB' : '#FFFFFF',
                        borderColor: filterAlert30Days ? '#F59E0B' : '#E2E8F0'
                    }}
                >
                    <div style={{ position: 'absolute', top: 0, left: 0, right: 0, height: '3px', background: stats.alertas30d > 0 ? '#EA580C' : '#0284C7' }} />
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span style={{ fontSize: '0.7rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.4px', color: '#64748B' }}>Preventivo (30 días)</span>
                        <div className="activos-v2-kpi-icon" style={{ width: '32px', height: '32px', borderRadius: '9px', background: stats.alertas30d > 0 ? '#FFF7ED' : '#F0F9FF', color: stats.alertas30d > 0 ? '#EA580C' : '#0284C7', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                            <Clock size={16} />
                        </div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'baseline', gap: '9px' }}>
                        <span style={{ fontSize: '1.7rem', fontWeight: 900, color: stats.alertas30d > 0 ? '#EA580C' : '#0D3B66', letterSpacing: '-0.6px', lineHeight: 1 }}>{stats.alertas30d}</span>
                        <span style={{
                            fontSize: '0.7rem', fontWeight: 700, padding: '2px 8px', borderRadius: '999px',
                            background: stats.alertas30d > 0 ? '#FEF2F2' : '#ECFDF5',
                            color: stats.alertas30d > 0 ? '#DC2626' : '#059669'
                        }}>
                            {stats.alertas30d > 0 ? 'Requiere atención' : 'Al día'}
                        </span>
                    </div>
                    <div style={{ fontSize: '0.72rem', color: '#64748B' }}>
                        {stats.alertas30d > 0 ? 'Clic para filtrar próximos vencimientos' : 'Sin calibraciones vencidas en 30d'}
                    </div>
                </div>
            </div>

            {/* Banner recordatorio de filtro de alertas activo */}
            {filterAlert30Days && (
                <div style={{ background: '#FFF7ED', border: '1px solid #FDBA74', color: '#C2410C', padding: '10px 16px', borderRadius: '10px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.82rem', fontWeight: 600 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <AlertTriangle size={16} /> Mostrando únicamente equipos con mantenimiento vencido o con vencimiento en los próximos 30 días.
                    </div>
                    <button
                        type="button"
                        onClick={() => setFilterAlert30Days(false)}
                        style={{ background: 'none', border: 'none', color: '#9A3412', fontWeight: 800, cursor: 'pointer', textDecoration: 'underline' }}
                    >
                        Quitar filtro
                    </button>
                </div>
            )}

            {/* 3. TOOLBAR UNIFICADA: BÚSQUEDA + PILLS DE ESTADO + SEDE + SWITCHER TARJETAS/TABLA */}
            <div style={{
                background: '#FFFFFF',
                border: '1px solid #E2E8F0',
                borderRadius: '14px',
                padding: '12px 16px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: '12px',
                boxShadow: '0 1px 3px rgba(15, 23, 42, 0.04)'
            }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flex: 1, minWidth: '260px', flexWrap: 'wrap' }}>
                    <div style={{ position: 'relative', flex: 1, minWidth: '210px', maxWidth: '360px' }}>
                        <Search size={15} style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: '#94A3B8' }} />
                        <input
                            type="text"
                            placeholder="Buscar por equipo, marca, modelo o sede..."
                            value={searchTerm}
                            onChange={e => setSearchTerm(e.target.value)}
                            style={{
                                width: '100%', padding: '8.5px 12px 8.5px 35px', borderRadius: '9px',
                                border: '1px solid #E2E8F0', background: '#F8FAFC', fontSize: '0.8rem', outline: 'none'
                            }}
                        />
                    </div>

                    {/* Pills de estado */}
                    <div style={{ display: 'inline-flex', background: '#F1F5F9', padding: '3px', borderRadius: '9px', border: '1px solid #E2E8F0', gap: '2px' }}>
                        {[
                            { key: 'TODOS', label: 'Todos', count: stats.total },
                            { key: 'OPERATIVO', label: 'Operativos', count: stats.operativos },
                            { key: 'REVISION', label: 'En Revisión', count: stats.mantenimiento }
                        ].map(pill => {
                            const active = filterStatus === pill.key;
                            return (
                                <button
                                    key={pill.key}
                                    type="button"
                                    onClick={() => setFilterStatus(pill.key)}
                                    style={{
                                        border: 'none',
                                        background: active ? '#FFFFFF' : 'transparent',
                                        color: active ? '#0D3B66' : '#475569',
                                        fontWeight: active ? 800 : 600,
                                        fontSize: '0.75rem',
                                        padding: '5.5px 10px',
                                        borderRadius: '7px',
                                        cursor: 'pointer',
                                        display: 'inline-flex', alignItems: 'center', gap: '6px',
                                        boxShadow: active ? '0 1px 3px rgba(15, 23, 42, 0.08)' : 'none'
                                    }}
                                >
                                    {pill.label}
                                    <span style={{
                                        fontSize: '0.68rem', fontWeight: 800, padding: '1px 6px', borderRadius: '999px',
                                        background: active ? '#E0F2FE' : '#E2E8F0',
                                        color: active ? '#0284C7' : '#475569'
                                    }}>
                                        {pill.count}
                                    </span>
                                </button>
                            );
                        })}
                    </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                    <select
                        value={filterSede}
                        onChange={e => setFilterSede(e.target.value)}
                        style={{
                            padding: '8px 12px', borderRadius: '9px', border: '1px solid #E2E8F0',
                            fontSize: '0.8rem', fontWeight: 600, color: '#0F172A', outline: 'none', background: '#FFFFFF', minWidth: '165px', cursor: 'pointer'
                        }}
                    >
                        <option value="">Todas las Sedes</option>
                        {sedes.map(s => <option key={s.id} value={s.id}>{s.nombre}</option>)}
                    </select>

                    {/* Switcher Tarjetas | Tabla */}
                    <div style={{ display: 'inline-flex', background: '#F1F5F9', padding: '3px', borderRadius: '9px', border: '1px solid #E2E8F0' }}>
                        <button
                            type="button"
                            onClick={() => setViewMode('grid')}
                            style={{
                                border: 'none',
                                background: viewMode === 'grid' ? '#FFFFFF' : 'transparent',
                                color: viewMode === 'grid' ? '#0D3B66' : '#64748B',
                                fontWeight: viewMode === 'grid' ? 800 : 600,
                                padding: '5.5px 10px', borderRadius: '7px', fontSize: '0.75rem', cursor: 'pointer',
                                display: 'inline-flex', alignItems: 'center', gap: '5px',
                                boxShadow: viewMode === 'grid' ? '0 1px 3px rgba(15, 23, 42, 0.08)' : 'none'
                            }}
                        >
                            <LayoutGrid size={13} /> Tarjetas
                        </button>
                        <button
                            type="button"
                            onClick={() => setViewMode('table')}
                            style={{
                                border: 'none',
                                background: viewMode === 'table' ? '#FFFFFF' : 'transparent',
                                color: viewMode === 'table' ? '#0D3B66' : '#64748B',
                                fontWeight: viewMode === 'table' ? 800 : 600,
                                padding: '5.5px 10px', borderRadius: '7px', fontSize: '0.75rem', cursor: 'pointer',
                                display: 'inline-flex', alignItems: 'center', gap: '5px',
                                boxShadow: viewMode === 'table' ? '0 1px 3px rgba(15, 23, 42, 0.08)' : 'none'
                            }}
                        >
                            <List size={13} /> Tabla
                        </button>
                    </div>
                </div>
            </div>

            {/* 4. CONTENIDO PRINCIPAL: GRILLA DE TARJETAS O TABLA CLÍNICA */}
            {loading ? (
                <div style={{ textAlign: 'center', padding: '48px', color: '#64748B', background: '#FFFFFF', borderRadius: '14px', border: '1px solid #E2E8F0' }}>
                    Cargando equipamiento médico...
                </div>
            ) : filteredEquipos.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '56px', background: '#FFFFFF', borderRadius: '14px', border: '1px dashed #CBD5E1' }}>
                    <AlertCircle size={44} color="#CBD5E1" style={{ marginBottom: '12px' }} />
                    <h3 style={{ margin: '0 0 6px', color: '#475569', fontSize: '1rem' }}>No se encontraron equipos</h3>
                    <p style={{ margin: 0, color: '#94A3B8', fontSize: '0.84rem' }}>Ajustá los filtros o registrá un nuevo activo médico.</p>
                </div>
            ) : viewMode === 'grid' ? (
                <div style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 305px), 1fr))',
                    gap: '16px'
                }}>
                    {paginatedEquipos.map((equipo) => {
                        const vis = getStatusVisual(equipo.estado_operativo);
                        const days = getDaysUntilMaintenance(equipo.proximo_mantenimiento);
                        const mantLabel = days === null
                            ? 'Sin programar'
                            : days < 0
                                ? `Vencido (${Math.abs(days)}d)`
                                : new Date(equipo.proximo_mantenimiento + 'T00:00:00').toLocaleDateString('es-AR');
                        const mantColor = days === null ? '#64748B' : days < 0 ? '#DC2626' : days <= 30 ? '#D97706' : '#059669';

                        return (
                            <article key={equipo.id} className="activos-v2-card">
                                <div className="activos-v2-strip" style={{ background: vis.strip }} />

                                <div style={{ padding: '16px 18px 14px', display: 'flex', flexDirection: 'column', gap: '12px', flex: 1 }}>
                                    {/* Fila superior: Estado + Sede */}
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                                        <span style={{
                                            display: 'inline-flex', alignItems: 'center', gap: '6px',
                                            background: vis.bg, color: vis.text, border: `1px solid ${vis.border}`,
                                            padding: '3px 10px', borderRadius: '999px', fontSize: '0.7rem', fontWeight: 700
                                        }}>
                                            <span style={{ width: '6.5px', height: '6.5px', borderRadius: '50%', background: vis.dot }} />
                                            {equipo.estado_operativo}
                                        </span>
                                        <span style={{
                                            display: 'inline-flex', alignItems: 'center', gap: '4px',
                                            fontSize: '0.7rem', fontWeight: 600, color: '#64748B',
                                            background: '#F8FAFC', border: '1px solid #F1F5F9',
                                            padding: '3px 8px', borderRadius: '6px'
                                        }}>
                                            <MapPin size={11} color="#0284C7" /> {equipo.activos_sedes?.nombre || 'Sede desc.'}
                                        </span>
                                    </div>

                                    {/* Identidad con avatar */}
                                    <div style={{ display: 'flex', alignItems: 'flex-start', gap: '12px' }}>
                                        <div
                                            className="activos-v2-avatar"
                                            style={{
                                                width: '40px', height: '40px', borderRadius: '10px', flexShrink: 0,
                                                background: vis.isAlert ? vis.bg : '#F0F9FF',
                                                border: `1px solid ${vis.isAlert ? vis.border : '#E0F2FE'}`,
                                                color: vis.isAlert ? vis.dot : '#0D3B66',
                                                display: 'flex', alignItems: 'center', justifyContent: 'center'
                                            }}
                                        >
                                            <Activity size={19} />
                                        </div>
                                        <div style={{ minWidth: 0 }}>
                                            <h3
                                                title={equipo.nombre}
                                                style={{
                                                    margin: 0, fontSize: '0.88rem', fontWeight: 800, color: '#0D3B66',
                                                    lineHeight: 1.28, letterSpacing: '-0.15px',
                                                    display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden'
                                                }}
                                            >
                                                {equipo.nombre}
                                            </h3>
                                            <p style={{ margin: '3px 0 0', fontSize: '0.74rem', color: '#64748B', fontWeight: 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                                {[equipo.marca, equipo.modelo].filter(Boolean).join(' · ') || 'Sin marca/modelo especificado'}
                                            </p>
                                        </div>
                                    </div>

                                    {/* Bloque de metadatos técnicos */}
                                    <div style={{
                                        display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px',
                                        background: '#F8FAFC', border: '1px solid #F1F5F9',
                                        borderRadius: '9px', padding: '9px 11px', marginTop: 'auto'
                                    }}>
                                        <div>
                                            <div style={{ fontSize: '0.62rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.3px', color: '#94A3B8' }}>Sede</div>
                                            <div style={{ fontSize: '0.74rem', fontWeight: 700, color: '#334155', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                                {equipo.activos_sedes?.nombre || '—'}
                                            </div>
                                        </div>
                                        <div>
                                            <div style={{ fontSize: '0.62rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.3px', color: '#94A3B8' }}>Próx. Preventivo</div>
                                            <div style={{ fontSize: '0.74rem', fontWeight: 700, color: mantColor, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                                {mantLabel}
                                            </div>
                                        </div>
                                    </div>
                                </div>

                                {/* Footer en 1 sola fila ordenada */}
                                <div style={{
                                    borderTop: '1px solid #F1F5F9',
                                    padding: '10px 14px',
                                    background: '#FCFDFE',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'space-between',
                                    gap: '6px'
                                }}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flex: 1 }}>
                                        <button
                                            type="button"
                                            className="activos-v2-btn"
                                            onClick={() => setShowHistorialModal(equipo)}
                                            title="Ver historial de intervenciones"
                                        >
                                            <History size={13} /> Historial
                                        </button>
                                        <button
                                            type="button"
                                            className="activos-v2-btn activos-v2-btn-primary"
                                            onClick={() => setShowIntervencionModal(equipo)}
                                            title="Registrar intervención o mantenimiento"
                                        >
                                            <Wrench size={13} /> Intervención
                                        </button>
                                    </div>
                                    <button
                                        type="button"
                                        className="activos-v2-icon-btn"
                                        onClick={() => setShowQRModal(equipo)}
                                        title="Generar etiqueta QR"
                                    >
                                        <QrCode size={14} />
                                    </button>
                                    <button
                                        type="button"
                                        className="activos-v2-icon-btn"
                                        onClick={() => setEditEquipo(equipo)}
                                        title="Editar equipo"
                                    >
                                        <Pencil size={14} />
                                    </button>
                                </div>
                            </article>
                        );
                    })}
                </div>
            ) : (
                /* VISTA TABLA CLÍNICA DE AUDITORÍA */
                <div style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: '14px', boxShadow: '0 1px 3px rgba(15, 23, 42, 0.04)', overflowX: 'auto' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem' }}>
                        <thead>
                            <tr style={{ background: '#F8FAFC', borderBottom: '1px solid #E2E8F0' }}>
                                <th style={{ textAlign: 'left', padding: '12px 16px', fontSize: '0.7rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.4px', color: '#64748B' }}>Equipo / Marca y Modelo</th>
                                <th style={{ textAlign: 'left', padding: '12px 16px', fontSize: '0.7rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.4px', color: '#64748B' }}>Estado</th>
                                <th style={{ textAlign: 'left', padding: '12px 16px', fontSize: '0.7rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.4px', color: '#64748B' }}>Sede</th>
                                <th style={{ textAlign: 'left', padding: '12px 16px', fontSize: '0.7rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.4px', color: '#64748B' }}>Próx. Preventivo</th>
                                <th style={{ textAlign: 'right', padding: '12px 16px', fontSize: '0.7rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.4px', color: '#64748B' }}>Acciones</th>
                            </tr>
                        </thead>
                        <tbody>
                            {paginatedEquipos.map((equipo) => {
                                const vis = getStatusVisual(equipo.estado_operativo);
                                const days = getDaysUntilMaintenance(equipo.proximo_mantenimiento);
                                const mantLabel = days === null
                                    ? 'Sin programar'
                                    : days < 0
                                        ? `Vencido hace ${Math.abs(days)}d`
                                        : new Date(equipo.proximo_mantenimiento + 'T00:00:00').toLocaleDateString('es-AR');
                                const mantColor = days === null ? '#64748B' : days < 0 ? '#DC2626' : days <= 30 ? '#D97706' : '#059669';

                                return (
                                    <tr key={equipo.id} className="activos-v2-row">
                                        <td style={{ padding: '12px 16px' }}>
                                            <div style={{ fontWeight: 800, color: '#0D3B66' }}>{equipo.nombre}</div>
                                            <div style={{ fontSize: '0.73rem', color: '#64748B' }}>{[equipo.marca, equipo.modelo].filter(Boolean).join(' · ') || '—'}</div>
                                        </td>
                                        <td style={{ padding: '12px 16px' }}>
                                            <span style={{
                                                display: 'inline-flex', alignItems: 'center', gap: '6px',
                                                background: vis.bg, color: vis.text, border: `1px solid ${vis.border}`,
                                                padding: '3px 10px', borderRadius: '999px', fontSize: '0.7rem', fontWeight: 700
                                            }}>
                                                <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: vis.dot }} />
                                                {equipo.estado_operativo}
                                            </span>
                                        </td>
                                        <td style={{ padding: '12px 16px', fontWeight: 600, color: '#334155' }}>
                                            {equipo.activos_sedes?.nombre || '—'}
                                        </td>
                                        <td style={{ padding: '12px 16px', fontWeight: 700, color: mantColor }}>
                                            {mantLabel}
                                        </td>
                                        <td style={{ padding: '12px 16px', textAlign: 'right' }}>
                                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                                                <button type="button" className="activos-v2-btn" onClick={() => setShowHistorialModal(equipo)}>
                                                    <History size={13} /> Historial
                                                </button>
                                                <button type="button" className="activos-v2-btn activos-v2-btn-primary" style={{ flex: 'none' }} onClick={() => setShowIntervencionModal(equipo)}>
                                                    <Wrench size={13} /> Intervención
                                                </button>
                                                <button type="button" className="activos-v2-icon-btn" onClick={() => setShowQRModal(equipo)} title="QR">
                                                    <QrCode size={14} />
                                                </button>
                                                <button type="button" className="activos-v2-icon-btn" onClick={() => setEditEquipo(equipo)} title="Editar">
                                                    <Pencil size={14} />
                                                </button>
                                            </div>
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            )}

            {/* Controles de Paginación */}
            {!loading && filteredEquipos.length > pageSize && (
                <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '16px', marginTop: '24px' }}>
                    <button
                        disabled={currentPage === 1}
                        onClick={() => setCurrentPage(prev => prev - 1)}
                        style={{ padding: '8px 16px', borderRadius: '8px', border: '1px solid #cbd5e1', background: currentPage === 1 ? '#f8fafc' : 'white', cursor: currentPage === 1 ? 'not-allowed' : 'pointer', fontWeight: 600, color: '#475569' }}
                    >
                        Anterior
                    </button>
                    <span style={{ fontSize: '0.9rem', color: '#64748b', fontWeight: 500 }}>
                        Página {currentPage} de {Math.ceil(filteredEquipos.length / pageSize)}
                    </span>
                    <button
                        disabled={currentPage >= Math.ceil(filteredEquipos.length / pageSize)}
                        onClick={() => setCurrentPage(prev => prev + 1)}
                        style={{ padding: '8px 16px', borderRadius: '8px', border: '1px solid #cbd5e1', background: currentPage >= Math.ceil(filteredEquipos.length / pageSize) ? '#f8fafc' : 'white', cursor: currentPage >= Math.ceil(filteredEquipos.length / pageSize) ? 'not-allowed' : 'pointer', fontWeight: 600, color: '#475569' }}
                    >
                        Siguiente
                    </button>
                </div>
            )}

            {/* Modal Alta/Edición Equipo */}
            {(showAltaModal || editEquipo) && (
                <AltaEquipoModal
                    sedes={sedes}
                    currentUser={currentUser}
                    equipoToEdit={editEquipo}
                    onClose={() => { setShowAltaModal(false); setEditEquipo(null); }}
                    onSuccess={() => { setShowAltaModal(false); setEditEquipo(null); loadData(); }}
                    addToast={addToast}
                />
            )}

            {/* Modal QR */}
            {showQRModal && (
                <QRModal
                    equipo={showQRModal}
                    onClose={() => setShowQRModal(null)}
                />
            )}

            {/* Modal Intervención */}
            {showIntervencionModal && (
                <IntervencionModal
                    equipo={showIntervencionModal}
                    currentUser={currentUser}
                    onClose={() => setShowIntervencionModal(null)}
                    onSuccess={() => { setShowIntervencionModal(null); loadData(); }}
                    addToast={addToast}
                />
            )}

            {showHistorialModal && (
                <HistorialModal
                    equipo={showHistorialModal}
                    onClose={() => setShowHistorialModal(null)}
                    addToast={addToast}
                    onEquipoUpdated={loadData}
                />
            )}
        </div>
    );
}

// ---------------------------
// Alta / Edición Equipo Modal
// ---------------------------
function AltaEquipoModal({ sedes, currentUser, equipoToEdit, onClose, onSuccess, addToast }) {
    const [form, setForm] = useState(equipoToEdit ? {
        nombre: equipoToEdit.nombre || '',
        marca: equipoToEdit.marca || '',
        modelo: equipoToEdit.modelo || '',
        sede_id: equipoToEdit.sede_id || '',
        estado_operativo: equipoToEdit.estado_operativo || 'Operativo',
        proximo_mantenimiento: equipoToEdit.proximo_mantenimiento || '',
        observaciones: equipoToEdit.observaciones || ''
    } : {
        nombre: '', marca: '', modelo: '', sede_id: '', estado_operativo: 'Operativo', proximo_mantenimiento: '', observaciones: ''
    });
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        const onKeyDown = (e) => { if (e.key === 'Escape') onClose?.(); };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [onClose]);

    const addMonthsQuick = (months) => {
        const d = new Date();
        d.setMonth(d.getMonth() + months);
        const yyyy = d.getFullYear();
        const mm = String(d.getMonth() + 1).padStart(2, '0');
        const dd = String(d.getDate()).padStart(2, '0');
        setForm(prev => ({ ...prev, proximo_mantenimiento: `${yyyy}-${mm}-${dd}` }));
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        setSaving(true);
        try {
            if (equipoToEdit) {
                await actualizarEquipo(equipoToEdit.id, { ...form });
                addToast('Equipo actualizado con éxito', 'success');
            } else {
                await crearEquipo({
                    ...form,
                    created_by: currentUser.id || currentUser.nombre
                });
                addToast('Equipo registrado con éxito', 'success');
            }
            onSuccess();
        } catch (error) {
            addToast('Error al guardar el equipo', 'error');
        } finally {
            setSaving(false);
        }
    };

    const STATUS_OPTIONS = [
        { value: 'Operativo', label: 'Operativo', dot: '#059669', bg: '#ECFDF5', border: '#A7F3D0', color: '#047857' },
        { value: 'En Revisión', label: 'En Revisión', dot: '#D97706', bg: '#FFFBEB', border: '#FDE68A', color: '#B45309' },
        { value: 'Fuera de Servicio (Taller)', label: 'Taller / Fuera de Serv.', dot: '#DC2626', bg: '#FEF2F2', border: '#FECACA', color: '#B91C1C' },
        { value: 'Baja Definitiva', label: 'Baja Definitiva', dot: '#64748B', bg: '#F1F5F9', border: '#CBD5E1', color: '#475569' }
    ];

    const labelStyle = {
        display: 'block',
        fontSize: '0.74rem',
        fontWeight: 700,
        color: '#475569',
        marginBottom: '5px',
        letterSpacing: '0.15px'
    };

    const inputStyle = {
        width: '100%',
        padding: '9.5px 12px',
        borderRadius: '9px',
        border: '1px solid #CBD5E1',
        background: '#FFFFFF',
        color: '#0F172A',
        fontSize: '0.86rem',
        fontWeight: 500,
        outline: 'none',
        boxSizing: 'border-box',
        transition: 'border-color 0.15s ease, box-shadow 0.15s ease'
    };

    const sectionStyle = {
        background: '#F8FAFC',
        border: '1px solid #E2E8F0',
        borderRadius: '12px',
        padding: '14px 16px',
        display: 'flex',
        flexDirection: 'column',
        gap: '12px'
    };

    const sectionTitleStyle = {
        fontSize: '0.68rem',
        fontWeight: 800,
        textTransform: 'uppercase',
        letterSpacing: '0.5px',
        color: '#0D3B66',
        display: 'flex',
        alignItems: 'center',
        gap: '6px'
    };

    return (
        <div
            onClick={(e) => { if (e.target === e.currentTarget) onClose?.(); }}
            style={{
                position: 'fixed', inset: 0,
                background: 'rgba(15, 23, 42, 0.55)',
                backdropFilter: 'blur(3px)',
                zIndex: 9999,
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                padding: '16px'
            }}
        >
            <div
                style={{
                    background: '#FFFFFF',
                    borderRadius: '16px',
                    width: '100%',
                    maxWidth: '580px',
                    maxHeight: '92vh',
                    display: 'flex',
                    flexDirection: 'column',
                    overflow: 'hidden',
                    boxShadow: '0 24px 50px -12px rgba(13, 59, 102, 0.28)',
                    border: '1px solid #E2E8F0'
                }}
                className="animate-fade-in"
            >
                {/* Header Institucional */}
                <div style={{
                    background: 'linear-gradient(135deg, #0D3B66 0%, #155E95 100%)',
                    color: '#FFFFFF',
                    padding: '18px 22px',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '12px'
                }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
                        <div style={{
                            width: '38px', height: '38px', borderRadius: '10px',
                            background: 'rgba(255,255,255,0.14)',
                            border: '1px solid rgba(255,255,255,0.22)',
                            display: 'flex', alignItems: 'center', justifyContent: 'center',
                            flexShrink: 0
                        }}>
                            {equipoToEdit ? <Pencil size={18} /> : <Shield size={18} />}
                        </div>
                        <div style={{ minWidth: 0 }}>
                            <h3 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 800, letterSpacing: '-0.2px' }}>
                                {equipoToEdit ? 'Editar Ficha de Equipo' : 'Alta de Nuevo Equipo Médico'}
                            </h3>
                            <p style={{ margin: '2px 0 0', fontSize: '0.75rem', color: '#BAE6FD', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                {equipoToEdit ? `${equipoToEdit.nombre}${equipoToEdit.marca ? ` · ${equipoToEdit.marca}` : ''}` : 'Registro y trazabilidad de equipamiento biomédico'}
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        title="Cerrar (Esc)"
                        style={{
                            background: 'rgba(255,255,255,0.12)',
                            border: '1px solid rgba(255,255,255,0.2)',
                            borderRadius: '8px',
                            width: '32px', height: '32px',
                            display: 'flex', alignItems: 'center', justifyContent: 'center',
                            cursor: 'pointer', color: '#FFFFFF', flexShrink: 0
                        }}
                    >
                        <X size={17} />
                    </button>
                </div>

                {/* Cuerpo del Formulario */}
                <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
                    <div style={{ padding: '18px 22px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '14px' }}>

                        {/* SECCIÓN 1: IDENTIFICACIÓN Y SEDE */}
                        <div style={sectionStyle}>
                            <div style={sectionTitleStyle}>
                                <MapPin size={13} color="#0284C7" />
                                Identificación y Ubicación
                            </div>

                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.6fr', gap: '12px' }}>
                                <div>
                                    <label style={labelStyle}>Sede de Asignación *</label>
                                    <select
                                        required
                                        style={inputStyle}
                                        value={form.sede_id}
                                        onChange={e => setForm({ ...form, sede_id: e.target.value })}
                                    >
                                        <option value="">Seleccione sede...</option>
                                        {sedes.map(s => <option key={s.id} value={s.id}>{s.nombre}</option>)}
                                    </select>
                                </div>
                                <div>
                                    <label style={labelStyle}>Nombre del Equipo *</label>
                                    <input
                                        required
                                        type="text"
                                        placeholder="Ej. Coagulómetro Automatizado"
                                        style={inputStyle}
                                        value={form.nombre}
                                        onChange={e => setForm({ ...form, nombre: e.target.value })}
                                    />
                                </div>
                            </div>

                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                                <div>
                                    <label style={labelStyle}>Marca / Fabricante</label>
                                    <input
                                        type="text"
                                        placeholder="Ej. Sysmex"
                                        style={inputStyle}
                                        value={form.marca}
                                        onChange={e => setForm({ ...form, marca: e.target.value })}
                                    />
                                </div>
                                <div>
                                    <label style={labelStyle}>Modelo / Serie</label>
                                    <input
                                        type="text"
                                        placeholder="Ej. CA600 series"
                                        style={inputStyle}
                                        value={form.modelo}
                                        onChange={e => setForm({ ...form, modelo: e.target.value })}
                                    />
                                </div>
                            </div>
                        </div>

                        {/* SECCIÓN 2: ESTADO OPERATIVO Y MANTENIMIENTO */}
                        <div style={sectionStyle}>
                            <div style={sectionTitleStyle}>
                                <Wrench size={13} color="#0284C7" />
                                Estado Operativo y Mantenimiento Preventivo
                            </div>

                            <div>
                                <label style={labelStyle}>Estado Actual *</label>
                                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '8px' }}>
                                    {STATUS_OPTIONS.map(opt => {
                                        const selected = form.estado_operativo === opt.value;
                                        return (
                                            <button
                                                key={opt.value}
                                                type="button"
                                                onClick={() => setForm({ ...form, estado_operativo: opt.value })}
                                                style={{
                                                    display: 'flex', alignItems: 'center', gap: '8px',
                                                    padding: '8.5px 11px',
                                                    borderRadius: '9px',
                                                    border: selected ? `1.5px solid ${opt.dot}` : '1px solid #E2E8F0',
                                                    background: selected ? opt.bg : '#FFFFFF',
                                                    color: selected ? opt.color : '#475569',
                                                    fontSize: '0.78rem',
                                                    fontWeight: selected ? 800 : 600,
                                                    cursor: 'pointer',
                                                    textAlign: 'left',
                                                    transition: 'all 0.14s ease'
                                                }}
                                            >
                                                <span style={{
                                                    width: '8px', height: '8px', borderRadius: '50%',
                                                    background: opt.dot, flexShrink: 0,
                                                    boxShadow: selected ? `0 0 0 3px ${opt.border}` : 'none'
                                                }} />
                                                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{opt.label}</span>
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>

                            <div>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '5px', flexWrap: 'wrap', gap: '6px' }}>
                                    <label style={{ ...labelStyle, marginBottom: 0 }}>Próximo Mantenimiento</label>
                                    <div style={{ display: 'inline-flex', gap: '4px' }}>
                                        {[
                                            { label: '+3m', m: 3 },
                                            { label: '+6m', m: 6 },
                                            { label: '+1 año', m: 12 }
                                        ].map(q => (
                                            <button
                                                key={q.label}
                                                type="button"
                                                onClick={() => addMonthsQuick(q.m)}
                                                style={{
                                                    fontSize: '0.68rem', fontWeight: 700,
                                                    padding: '2px 7px', borderRadius: '6px',
                                                    border: '1px solid #BAE6FD',
                                                    background: '#F0F9FF', color: '#0369A1',
                                                    cursor: 'pointer'
                                                }}
                                            >
                                                {q.label}
                                            </button>
                                        ))}
                                        {form.proximo_mantenimiento && (
                                            <button
                                                type="button"
                                                onClick={() => setForm(prev => ({ ...prev, proximo_mantenimiento: '' }))}
                                                style={{
                                                    fontSize: '0.68rem', fontWeight: 700,
                                                    padding: '2px 7px', borderRadius: '6px',
                                                    border: '1px solid #E2E8F0',
                                                    background: '#FFFFFF', color: '#64748B',
                                                    cursor: 'pointer'
                                                }}
                                            >
                                                Limpiar
                                            </button>
                                        )}
                                    </div>
                                </div>
                                <input
                                    type="date"
                                    style={inputStyle}
                                    value={form.proximo_mantenimiento}
                                    onChange={e => setForm({ ...form, proximo_mantenimiento: e.target.value })}
                                />
                            </div>
                        </div>

                        {/* SECCIÓN 3: OBSERVACIONES */}
                        <div>
                            <label style={labelStyle}>Observaciones Técnicas</label>
                            <textarea
                                rows={3}
                                placeholder="Notas sobre ubicación exacta, número de serie interno, proveedor técnico o recomendaciones..."
                                style={{ ...inputStyle, resize: 'vertical', minHeight: '72px', lineHeight: 1.45 }}
                                value={form.observaciones}
                                onChange={e => setForm({ ...form, observaciones: e.target.value })}
                            />
                        </div>
                    </div>

                    {/* Footer de Acciones */}
                    <div style={{
                        padding: '14px 22px',
                        borderTop: '1px solid #E2E8F0',
                        background: '#F8FAFC',
                        display: 'flex',
                        justifyContent: 'flex-end',
                        alignItems: 'center',
                        gap: '10px'
                    }}>
                        <button
                            type="button"
                            onClick={onClose}
                            style={{
                                padding: '9px 16px',
                                borderRadius: '9px',
                                background: '#FFFFFF',
                                color: '#475569',
                                border: '1px solid #CBD5E1',
                                fontSize: '0.84rem',
                                fontWeight: 700,
                                cursor: 'pointer'
                            }}
                        >
                            Cancelar
                        </button>
                        <button
                            type="submit"
                            disabled={saving}
                            style={{
                                padding: '9px 20px',
                                borderRadius: '9px',
                                background: 'linear-gradient(135deg, #0D3B66 0%, #0284C7 100%)',
                                color: '#FFFFFF',
                                border: 'none',
                                fontSize: '0.84rem',
                                fontWeight: 800,
                                cursor: saving ? 'wait' : 'pointer',
                                opacity: saving ? 0.7 : 1,
                                boxShadow: '0 4px 12px rgba(13, 59, 102, 0.22)'
                            }}
                        >
                            {saving ? 'Guardando...' : (equipoToEdit ? 'Guardar Cambios' : 'Registrar Equipo')}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
}

// ---------------------------
// Modal Intervención / Mantenimiento
// ---------------------------
function IntervencionModal({ equipo, currentUser, onClose, onSuccess, addToast }) {
    const [form, setForm] = useState({
        tipo_tarea: 'Mantenimiento Preventivo',
        responsable: currentUser.nombre || '',
        fecha_intervencion: new Date().toISOString().split('T')[0],
        proximo_mantenimiento: equipo.proximo_mantenimiento || '',
        estado_post: equipo.estado_operativo,
        notas: ''
    });
    const [file, setFile] = useState(null);
    const [saving, setSaving] = useState(false);

    const addMonthsToDate = (months) => {
        const base = form.fecha_intervencion ? new Date(form.fecha_intervencion + 'T00:00:00') : new Date();
        base.setMonth(base.getMonth() + months);
        const yyyy = base.getFullYear();
        const mm = String(base.getMonth() + 1).padStart(2, '0');
        const dd = String(base.getDate()).padStart(2, '0');
        setForm(prev => ({ ...prev, proximo_mantenimiento: `${yyyy}-${mm}-${dd}` }));
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        setSaving(true);
        try {
            await registrarIntervencion({
                equipo_id: equipo.id,
                ...form,
                created_by: currentUser.usuario || currentUser.nombre
            }, file);
            addToast?.('Intervención registrada correctamente', 'success');
            onSuccess();
        } catch (err) {
            addToast?.('Error al registrar intervención: ' + err.message, 'error');
        } finally {
            setSaving(false);
        }
    };

    const inputStyle = {
        width: '100%', padding: '10px', borderRadius: '8px', border: '1px solid #cbd5e1',
        fontSize: '0.9rem', marginBottom: '16px', outline: 'none', boxSizing: 'border-box'
    };

    return (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.5)', zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}>
            <div style={{ background: 'white', borderRadius: '16px', width: '100%', maxWidth: '500px', padding: '24px', boxShadow: '0 20px 25px -5px rgba(0,0,0,0.1)', maxHeight: '90vh', overflowY: 'auto' }} className="animate-fade-in">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
                    <h3 style={{ margin: 0, fontSize: '1.2rem', color: '#1e293b' }}>Registrar Intervención</h3>
                    <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#64748b' }}><X size={20} /></button>
                </div>

                <div style={{ background: '#f8fafc', padding: '12px', borderRadius: '8px', marginBottom: '20px', border: '1px solid #e2e8f0' }}>
                    <p style={{ margin: '0 0 4px', fontSize: '0.8rem', color: '#64748b', fontWeight: 600 }}>Equipo seleccionado:</p>
                    <p style={{ margin: 0, fontSize: '1rem', color: '#0f172a', fontWeight: 700 }}>{equipo.nombre} ({equipo.marca})</p>
                </div>

                <form onSubmit={handleSubmit}>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px' }}>
                        <div style={{ flex: '1 1 200px' }}>
                            <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, color: '#475569', marginBottom: '6px' }}>Tipo de Tarea *</label>
                            <select required style={inputStyle} value={form.tipo_tarea} onChange={e => setForm({ ...form, tipo_tarea: e.target.value })}>
                                <option value="Mantenimiento Preventivo">Mantenimiento Preventivo</option>
                                <option value="Mantenimiento Correctivo">Mantenimiento Correctivo</option>
                                <option value="Calibración">Calibración</option>
                                <option value="Auditoría / Inspección">Auditoría / Inspección</option>
                            </select>
                        </div>
                        <div style={{ flex: '1 1 200px' }}>
                            <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, color: '#475569', marginBottom: '6px' }}>Estado Final *</label>
                            <select required style={inputStyle} value={form.estado_post} onChange={e => setForm({ ...form, estado_post: e.target.value })}>
                                <option value="Operativo">Operativo (Quedó OK)</option>
                                <option value="En Revisión">En Revisión (En progreso)</option>
                                <option value="Fuera de Servicio (Taller)">Fuera de Servicio (Taller)</option>
                                <option value="Baja Definitiva">Baja Definitiva (Retirado)</option>
                            </select>
                        </div>
                    </div>

                    <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, color: '#475569', marginBottom: '6px' }}>Responsable / Técnico *</label>
                    <input required type="text" style={inputStyle} value={form.responsable} onChange={e => setForm({ ...form, responsable: e.target.value })} />

                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px' }}>
                        <div style={{ flex: '1 1 200px' }}>
                            <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, color: '#475569', marginBottom: '6px' }}>Fecha Actual *</label>
                            <input required type="date" style={inputStyle} value={form.fecha_intervencion} onChange={e => setForm({ ...form, fecha_intervencion: e.target.value })} />
                        </div>
                        <div style={{ flex: '1 1 200px' }}>
                            <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, color: '#475569', marginBottom: '6px' }}>Próx. Mantenimiento</label>
                            <input type="date" style={inputStyle} value={form.proximo_mantenimiento} onChange={e => setForm({ ...form, proximo_mantenimiento: e.target.value })} />
                        </div>
                    </div>

                    {/* Presets rápidos de fecha */}
                    <div style={{ marginBottom: '16px', background: '#f8fafc', padding: '10px', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
                        <span style={{ fontSize: '0.75rem', fontWeight: 600, color: '#64748b', display: 'block', marginBottom: '6px' }}>
                            Programar Vencimiento en:
                        </span>
                        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                            <button type="button" onClick={() => addMonthsToDate(1)} style={{ padding: '4px 10px', borderRadius: '6px', background: 'white', border: '1px solid #cbd5e1', fontSize: '0.75rem', fontWeight: 600, color: '#334155', cursor: 'pointer' }}>+1 Mes</button>
                            <button type="button" onClick={() => addMonthsToDate(3)} style={{ padding: '4px 10px', borderRadius: '6px', background: 'white', border: '1px solid #cbd5e1', fontSize: '0.75rem', fontWeight: 600, color: '#334155', cursor: 'pointer' }}>+3 Meses</button>
                            <button type="button" onClick={() => addMonthsToDate(6)} style={{ padding: '4px 10px', borderRadius: '6px', background: 'white', border: '1px solid #cbd5e1', fontSize: '0.75rem', fontWeight: 600, color: '#334155', cursor: 'pointer' }}>+6 Meses</button>
                            <button type="button" onClick={() => addMonthsToDate(12)} style={{ padding: '4px 10px', borderRadius: '6px', background: 'white', border: '1px solid #cbd5e1', fontSize: '0.75rem', fontWeight: 600, color: '#334155', cursor: 'pointer' }}>+1 Año</button>
                        </div>
                    </div>

                    <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, color: '#475569', marginBottom: '6px' }}>Notas Técnicas</label>
                    <textarea rows={2} style={{ ...inputStyle, resize: 'none' }} value={form.notas} onChange={e => setForm({ ...form, notas: e.target.value })} />

                    <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, color: '#475569', marginBottom: '6px' }}>Adjuntar Certificado / Foto (Opcional)</label>
                    <div style={{
                        border: '1px dashed #cbd5e1', borderRadius: '8px', padding: '16px', textAlign: 'center',
                        background: '#f8fafc', marginBottom: '20px', position: 'relative'
                    }}>
                        <input type="file" onChange={e => setFile(e.target.files[0])} style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', opacity: 0, cursor: 'pointer' }} accept="image/*,.pdf" />
                        {file ? (
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', color: '#0f172a', fontWeight: 600 }}>
                                <CheckCircle size={18} color="#10b981" /> {file.name}
                            </div>
                        ) : (
                            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', color: '#64748b', gap: '8px' }}>
                                <Upload size={20} />
                                <span style={{ fontSize: '0.8rem' }}>Haz clic para adjuntar archivo (PDF o Imagen)</span>
                            </div>
                        )}
                    </div>

                    <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', gap: '12px' }}>
                        <button type="button" onClick={onClose} style={{ flex: '1 1 auto', padding: '10px 16px', borderRadius: '8px', background: '#f1f5f9', color: '#475569', border: 'none', fontWeight: 600, cursor: 'pointer' }}>Cancelar</button>
                        <button type="submit" disabled={saving} style={{ flex: '1 1 auto', padding: '10px 16px', borderRadius: '8px', background: '#2563eb', color: 'white', border: 'none', fontWeight: 600, cursor: saving ? 'not-allowed' : 'pointer', opacity: saving ? 0.7 : 1 }}>
                            {saving ? 'Guardando...' : 'Guardar Intervención'}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
}

// ---------------------------
// Modal Etiqueta QR
// ---------------------------
function QRModal({ equipo, onClose }) {
    const qrUrl = `${window.location.origin}/recepcion/equipo/${equipo.id}`;

    return (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.7)', zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <div style={{ background: 'white', borderRadius: '16px', width: '90%', maxWidth: '320px', padding: '32px 24px', textAlign: 'center', position: 'relative' }} className="animate-fade-in">
                <button onClick={onClose} style={{ position: 'absolute', top: '16px', right: '16px', background: 'none', border: 'none', cursor: 'pointer', color: '#64748b' }}><X size={20} /></button>

                <Shield size={32} color="#3b82f6" style={{ marginBottom: '12px' }} />
                <h3 style={{ margin: '0 0 4px', fontSize: '1.2rem', color: '#1e293b' }}>{equipo.nombre}</h3>
                <p style={{ margin: '0 0 24px', fontSize: '0.9rem', color: '#64748b' }}>{equipo.marca}</p>

                <div style={{ background: 'white', padding: '16px', borderRadius: '12px', border: '2px solid #e2e8f0', display: 'inline-block', marginBottom: '24px' }}>
                    <QRCodeSVG value={qrUrl} size={180} level="H" />
                </div>

                <p style={{ margin: '0 0 16px', fontSize: '0.8rem', color: '#94a3b8' }}>
                    Escanea este código con cualquier celular para acceder al historial de auditoría y registrar mantenimientos.
                </p>

                <button
                    onClick={() => window.print()}
                    style={{ padding: '10px 16px', borderRadius: '8px', background: '#f1f5f9', color: '#334155', border: '1px solid #cbd5e1', fontWeight: 600, cursor: 'pointer', width: '100%' }}
                >
                    Imprimir Etiqueta
                </button>

                {/* Etiqueta imprimible oculta en pantalla */}
                <div className="print-area print-only">
                    <div className="print-page" style={{ padding: '10mm', fontFamily: "'Inter', sans-serif", border: '2px solid #1e4078', borderRadius: '4mm' }}>

                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '4mm', marginBottom: '6mm', borderBottom: '3px solid #2563eb', paddingBottom: '4mm' }}>
                            <img src="/logosanatorio.png" alt="Sanatorio Argentino" style={{ height: '14mm', objectFit: 'contain' }} />
                            <div style={{ textAlign: 'left', color: '#1e4078' }}>
                                <div style={{ fontSize: '14pt', fontWeight: 800, lineHeight: 1 }}>SANATORIO ARGENTINO</div>
                                <div style={{ fontSize: '9pt', fontWeight: 600, opacity: 0.8 }}>GESTIÓN DE ACTIVOS CMMS</div>
                            </div>
                        </div>

                        <div style={{ textAlign: 'center' }}>
                            <h2 style={{ fontSize: '16pt', margin: '0 0 2mm', color: '#0f172a', fontWeight: 800 }}>{equipo.nombre}</h2>
                            <h3 style={{ fontSize: '12pt', margin: '0 0 8mm', color: '#475569', fontWeight: 600 }}>{equipo.marca} {equipo.modelo ? `- ${equipo.modelo}` : ''}</h3>

                            <QRCodeSVG value={qrUrl} size={220} level="H" />

                            <p style={{ marginTop: '8mm', fontSize: '11pt', color: '#2563eb', fontWeight: 700 }}>
                                Escanee el código para registrar una intervención técnica o consultar el historial.
                            </p>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}

// ---------------------------
// Modal Historial de Equipo
// ---------------------------
function detectAttachmentKind(url = '') {
    const clean = String(url).split('?')[0].split('#')[0].toLowerCase();
    if (/\.(jpg|jpeg|png|gif|webp|bmp|svg)$/.test(clean)) return 'image';
    if (/\.pdf$/.test(clean)) return 'pdf';
    return 'iframe';
}

function getTaskStyle(tipo = '') {
    const t = String(tipo).toLowerCase();
    if (t.includes('correctiv') || t.includes('reparac') || t.includes('falla')) {
        return { color: '#B45309', bg: '#FFFBEB', border: '#FDE68A', dot: '#D97706' };
    }
    if (t.includes('calibrac')) {
        return { color: '#6D28D9', bg: '#F5F3FF', border: '#DDD6FE', dot: '#7C3AED' };
    }
    if (t.includes('auditor') || t.includes('inspecc')) {
        return { color: '#047857', bg: '#ECFDF5', border: '#A7F3D0', dot: '#059669' };
    }
    return { color: '#0369A1', bg: '#E0F2FE', border: '#BAE6FD', dot: '#0284C7' };
}

function getEstadoBadgeStyle(estado = '') {
    const e = String(estado).toLowerCase();
    if (e.includes('operativo')) {
        return { color: '#047857', bg: '#ECFDF5', border: '#A7F3D0', dot: '#059669' };
    }
    if (e.includes('revis')) {
        return { color: '#B45309', bg: '#FFFBEB', border: '#FDE68A', dot: '#D97706' };
    }
    if (e.includes('fuera') || e.includes('taller') || e.includes('baja')) {
        return { color: '#B91C1C', bg: '#FEF2F2', border: '#FECACA', dot: '#DC2626' };
    }
    return { color: '#475569', bg: '#F1F5F9', border: '#CBD5E1', dot: '#64748B' };
}

function formatFechaCorta(dateStr) {
    if (!dateStr) return 'Sin fecha';
    try {
        const d = new Date(dateStr.length === 10 ? `${dateStr}T00:00:00` : dateStr);
        return d.toLocaleDateString('es-AR', { day: '2-digit', month: 'short', year: 'numeric' });
    } catch {
        return dateStr;
    }
}

function HistorialModal({ equipo, onClose, addToast, onEquipoUpdated }) {
    const [historial, setHistorial] = useState([]);
    const [loading, setLoading] = useState(true);
    const [filterTipo, setFilterTipo] = useState('TODOS');
    const [activeAttachment, setActiveAttachment] = useState(null); // { url, title, subtitle, kind, siblings, activeIdx }
    const [imgZoom, setImgZoom] = useState(1);
    const [imgRotate, setImgRotate] = useState(0);

    // Estado de edición inline y carga rápida de documentos
    const [editingId, setEditingId] = useState(null);
    const [editForm, setEditForm] = useState(null);
    const [editNewFiles, setEditNewFiles] = useState([]);
    const [savingEdit, setSavingEdit] = useState(false);
    const [uploadingForId, setUploadingForId] = useState(null);

    const fetchHistory = useCallback(async () => {
        try {
            const data = await fetchIntervenciones(equipo.id);
            setHistorial(data || []);
        } catch (err) {
            console.error(err);
        } finally {
            setLoading(false);
        }
    }, [equipo.id]);

    useEffect(() => {
        fetchHistory();
    }, [fetchHistory]);

    useEffect(() => {
        const onKeyDown = (e) => {
            if (e.key === 'Escape') {
                if (activeAttachment) setActiveAttachment(null);
                else if (editingId) { setEditingId(null); setEditForm(null); setEditNewFiles([]); }
                else onClose?.();
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [activeAttachment, editingId, onClose]);

    const tiposDisponibles = useMemo(() => {
        const set = new Set();
        historial.forEach(item => { if (item.tipo_tarea) set.add(item.tipo_tarea); });
        return Array.from(set);
    }, [historial]);

    const filteredHistorial = useMemo(() => {
        if (filterTipo === 'TODOS') return historial;
        return historial.filter(item => item.tipo_tarea === filterTipo);
    }, [historial, filterTipo]);

    const adjuntosCount = useMemo(
        () => historial.reduce((acc, i) => acc + normalizeIntervencionDocs(i).length, 0),
        [historial]
    );

    const openAttachmentViewer = (item, docObj = null, docIdx = 0) => {
        const docs = normalizeIntervencionDocs(item);
        const target = docObj || docs[docIdx] || { url: item.doc_url, nombre: 'Registro Adjunto' };
        if (!target?.url) return;
        const fechaStr = formatFechaCorta(item.fecha_intervencion);
        setImgZoom(1);
        setImgRotate(0);
        setActiveAttachment({
            url: target.url,
            title: `${target.nombre || item.tipo_tarea || 'Registro Adjunto'} · ${equipo.nombre}`,
            subtitle: [fechaStr, item.responsable ? `Técnico: ${item.responsable}` : null, item.notas || null]
                .filter(Boolean)
                .join(' · '),
            kind: detectAttachmentKind(target.url),
            siblings: docs,
            activeIdx: docIdx,
            itemRef: item,
        });
    };

    const startEditing = (item) => {
        setEditingId(item.id);
        setEditNewFiles([]);
        setEditForm({
            tipo_tarea: item.tipo_tarea || 'Mantenimiento Preventivo',
            fecha_intervencion: item.fecha_intervencion ? String(item.fecha_intervencion).slice(0, 10) : '',
            proximo_mantenimiento: item.proximo_mantenimiento ? String(item.proximo_mantenimiento).slice(0, 10) : '',
            responsable: item.responsable || '',
            estado_post: item.estado_post || 'Operativo',
            notas: item.notas || '',
            docs: normalizeIntervencionDocs(item).map(d => ({ ...d })),
        });
    };

    const cancelEditing = () => {
        setEditingId(null);
        setEditForm(null);
        setEditNewFiles([]);
    };

    const handleSaveEdit = async (item, isMostRecent) => {
        if (!editForm) return;
        setSavingEdit(true);
        try {
            const updated = await actualizarIntervencion(item.id, {
                equipoId: equipo.id,
                tipo_tarea: editForm.tipo_tarea,
                responsable: editForm.responsable,
                fecha_intervencion: editForm.fecha_intervencion,
                proximo_mantenimiento: editForm.proximo_mantenimiento || null,
                estado_post: editForm.estado_post,
                notas: editForm.notas,
                existingDocs: editForm.docs,
                newFiles: editNewFiles,
                syncEquipoEstado: isMostRecent,
            });
            setHistorial(prev => prev.map(h => (h.id === item.id ? updated : h)));
            cancelEditing();
            addToast?.('Intervención actualizada correctamente.', 'success');
            if (isMostRecent) onEquipoUpdated?.();
        } catch (err) {
            addToast?.('Error actualizando intervención: ' + err.message, 'error');
        } finally {
            setSavingEdit(false);
        }
    };

    const handleQuickAddDocs = async (item, fileList) => {
        if (!fileList || fileList.length === 0) return;
        setUploadingForId(item.id);
        try {
            const updated = await agregarDocumentosAIntervencion(item, fileList);
            setHistorial(prev => prev.map(h => (h.id === item.id ? updated : h)));
            addToast?.(`${fileList.length === 1 ? 'Documento adjuntado' : `${fileList.length} documentos adjuntados`} correctamente.`, 'success');
        } catch (err) {
            addToast?.('Error adjuntando documento: ' + err.message, 'error');
        } finally {
            setUploadingForId(null);
        }
    };

    const eqEstadoStyle = getEstadoBadgeStyle(equipo.estado_operativo);

    return (
        <div
            onClick={(e) => { if (e.target === e.currentTarget) onClose?.(); }}
            style={{
                position: 'fixed', inset: 0,
                background: 'rgba(15, 23, 42, 0.56)',
                backdropFilter: 'blur(3px)',
                zIndex: 9999,
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                padding: '16px'
            }}
        >
            <div
                style={{
                    background: '#FFFFFF',
                    borderRadius: '16px',
                    width: '94%',
                    maxWidth: '720px',
                    maxHeight: '90vh',
                    display: 'flex',
                    flexDirection: 'column',
                    overflow: 'hidden',
                    boxShadow: '0 24px 55px -12px rgba(13, 59, 102, 0.30)',
                    border: '1px solid #E2E8F0'
                }}
                className="animate-fade-in"
            >
                {/* Header Institucional */}
                <div style={{
                    background: 'linear-gradient(135deg, #0D3B66 0%, #155E95 100%)',
                    color: '#FFFFFF',
                    padding: '18px 22px',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '12px'
                }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
                        <div style={{
                            width: '40px', height: '40px', borderRadius: '10px',
                            background: 'rgba(255,255,255,0.14)',
                            border: '1px solid rgba(255,255,255,0.22)',
                            display: 'flex', alignItems: 'center', justifyContent: 'center',
                            flexShrink: 0
                        }}>
                            <History size={20} />
                        </div>
                        <div style={{ minWidth: 0 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                <h3 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 800, letterSpacing: '-0.2px' }}>
                                    Historial del Equipo
                                </h3>
                                {equipo.estado_operativo && (
                                    <span style={{
                                        display: 'inline-flex', alignItems: 'center', gap: '5px',
                                        fontSize: '0.68rem', fontWeight: 800,
                                        background: eqEstadoStyle.bg, color: eqEstadoStyle.color,
                                        border: `1px solid ${eqEstadoStyle.border}`,
                                        padding: '2px 8px', borderRadius: '999px'
                                    }}>
                                        <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: eqEstadoStyle.dot }} />
                                        {equipo.estado_operativo}
                                    </span>
                                )}
                            </div>
                            <p style={{ margin: '2px 0 0', fontSize: '0.78rem', color: '#BAE6FD', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                {equipo.nombre}{equipo.marca ? ` · ${equipo.marca}` : ''}{equipo.modelo ? ` (${equipo.modelo})` : ''}
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        title="Cerrar (Esc)"
                        style={{
                            background: 'rgba(255,255,255,0.12)',
                            border: '1px solid rgba(255,255,255,0.2)',
                            borderRadius: '8px',
                            width: '32px', height: '32px',
                            display: 'flex', alignItems: 'center', justifyContent: 'center',
                            cursor: 'pointer', color: '#FFFFFF', flexShrink: 0
                        }}
                    >
                        <X size={17} />
                    </button>
                </div>

                {/* Banda de Resumen Ejecutivo + Filtros por Tipo */}
                <div style={{
                    background: '#F8FAFC',
                    borderBottom: '1px solid #E2E8F0',
                    padding: '12px 22px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '10px'
                }}>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '8px' }}>
                        <div style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: '9px', padding: '8px 10px' }}>
                            <div style={{ fontSize: '0.64rem', fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>Intervenciones</div>
                            <div style={{ fontSize: '0.98rem', fontWeight: 900, color: '#0D3B66', marginTop: '2px' }}>{historial.length}</div>
                        </div>
                        <div style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: '9px', padding: '8px 10px' }}>
                            <div style={{ fontSize: '0.64rem', fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>Último Registro</div>
                            <div style={{ fontSize: '0.8rem', fontWeight: 800, color: '#0F172A', marginTop: '3px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                {historial[0]?.fecha_intervencion ? formatFechaCorta(historial[0].fecha_intervencion) : '—'}
                            </div>
                        </div>
                        <div style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: '9px', padding: '8px 10px' }}>
                            <div style={{ fontSize: '0.64rem', fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>Adjuntos</div>
                            <div style={{ fontSize: '0.98rem', fontWeight: 900, color: '#0284C7', marginTop: '2px' }}>{adjuntosCount}</div>
                        </div>
                        <div style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: '9px', padding: '8px 10px' }}>
                            <div style={{ fontSize: '0.64rem', fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>Próx. Preventivo</div>
                            <div style={{ fontSize: '0.8rem', fontWeight: 800, color: equipo.proximo_mantenimiento ? '#059669' : '#64748B', marginTop: '3px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                {equipo.proximo_mantenimiento ? formatFechaCorta(equipo.proximo_mantenimiento) : 'Sin programar'}
                            </div>
                        </div>
                    </div>

                    {tiposDisponibles.length > 1 && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                            <button
                                type="button"
                                onClick={() => setFilterTipo('TODOS')}
                                style={{
                                    border: filterTipo === 'TODOS' ? '1px solid #0D3B66' : '1px solid #CBD5E1',
                                    background: filterTipo === 'TODOS' ? '#0D3B66' : '#FFFFFF',
                                    color: filterTipo === 'TODOS' ? '#FFFFFF' : '#475569',
                                    fontSize: '0.72rem', fontWeight: 700,
                                    padding: '4px 10px', borderRadius: '999px', cursor: 'pointer'
                                }}
                            >
                                Todos ({historial.length})
                            </button>
                            {tiposDisponibles.map(tipo => {
                                const active = filterTipo === tipo;
                                const st = getTaskStyle(tipo);
                                const count = historial.filter(i => i.tipo_tarea === tipo).length;
                                return (
                                    <button
                                        key={tipo}
                                        type="button"
                                        onClick={() => setFilterTipo(tipo)}
                                        style={{
                                            border: active ? `1px solid ${st.dot}` : '1px solid #CBD5E1',
                                            background: active ? st.bg : '#FFFFFF',
                                            color: active ? st.color : '#475569',
                                            fontSize: '0.72rem', fontWeight: 700,
                                            padding: '4px 10px', borderRadius: '999px', cursor: 'pointer',
                                            display: 'inline-flex', alignItems: 'center', gap: '5px'
                                        }}
                                    >
                                        <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: st.dot }} />
                                        {tipo} ({count})
                                    </button>
                                );
                            })}
                        </div>
                    )}
                </div>

                {/* Cuerpo: Timeline Clínica Vertical */}
                <div style={{ flex: 1, overflowY: 'auto', padding: '18px 22px', background: '#FFFFFF' }}>
                    {loading ? (
                        <div style={{ textAlign: 'center', padding: '44px', color: '#64748b', fontSize: '0.88rem' }}>Cargando historial del equipo...</div>
                    ) : filteredHistorial.length === 0 ? (
                        <div style={{ textAlign: 'center', padding: '44px', background: '#f8fafc', borderRadius: '12px', border: '1px dashed #cbd5e1' }}>
                            <p style={{ margin: 0, color: '#64748b', fontSize: '0.88rem' }}>No hay registros de mantenimiento para mostrar.</p>
                        </div>
                    ) : (
                        <div style={{ position: 'relative', paddingLeft: '22px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
                            {/* Línea vertical de timeline */}
                            <div style={{
                                position: 'absolute', left: '7px', top: '12px', bottom: '12px',
                                width: '2px', background: '#E2E8F0', borderRadius: '2px'
                            }} />

                            {filteredHistorial.map((item, idx) => {
                                const docs = normalizeIntervencionDocs(item);
                                const taskSt = getTaskStyle(item.tipo_tarea);
                                const estSt = getEstadoBadgeStyle(item.estado_post);
                                const isEditing = editingId === item.id;
                                const isMostRecentGlobal = historial[0]?.id === item.id;
                                const isUploading = uploadingForId === item.id;

                                return (
                                    <div key={item.id} style={{ position: 'relative' }}>
                                        {/* Nodo de la timeline */}
                                        <span style={{
                                            position: 'absolute', left: '-20px', top: '16px',
                                            width: '12px', height: '12px', borderRadius: '50%',
                                            background: taskSt.dot,
                                            border: '2.5px solid #FFFFFF',
                                            boxShadow: `0 0 0 2px ${taskSt.border}`
                                        }} />

                                        <div style={{
                                            border: isEditing ? '1.5px solid #0284C7' : '1px solid #E2E8F0',
                                            borderRadius: '12px',
                                            padding: '14px 16px',
                                            background: isEditing ? '#F8FAFC' : '#FFFFFF',
                                            boxShadow: '0 1px 3px rgba(15,23,42,0.03)'
                                        }}>
                                            {isEditing && editForm ? (
                                                /* ═══════ MODO EDICIÓN INLINE DE INTERVENCIÓN Y DOCUMENTOS ═══════ */
                                                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                                        <span style={{ fontSize: '0.82rem', fontWeight: 800, color: '#0D3B66' }}>
                                                            Editar Intervención y Documentos
                                                        </span>
                                                        <button type="button" onClick={cancelEditing} style={{ border: 'none', background: 'transparent', color: '#64748B', cursor: 'pointer' }}>
                                                            <X size={16} />
                                                        </button>
                                                    </div>

                                                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                                                        <div>
                                                            <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 700, color: '#475569', marginBottom: '4px' }}>Tipo de Tarea</label>
                                                            <select
                                                                value={editForm.tipo_tarea}
                                                                onChange={e => setEditForm(f => ({ ...f, tipo_tarea: e.target.value }))}
                                                                style={{ width: '100%', padding: '7px 9px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.8rem', background: '#FFF' }}
                                                            >
                                                                {!['Mantenimiento Preventivo', 'Mantenimiento Correctivo', 'Calibración', 'Auditoría / Inspección'].includes(editForm.tipo_tarea) && (
                                                                    <option value={editForm.tipo_tarea}>{editForm.tipo_tarea}</option>
                                                                )}
                                                                <option value="Mantenimiento Preventivo">Mantenimiento Preventivo</option>
                                                                <option value="Mantenimiento Correctivo">Mantenimiento Correctivo</option>
                                                                <option value="Calibración">Calibración</option>
                                                                <option value="Auditoría / Inspección">Auditoría / Inspección</option>
                                                            </select>
                                                        </div>
                                                        <div>
                                                            <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 700, color: '#475569', marginBottom: '4px' }}>Estado Post-Intervención</label>
                                                            <select
                                                                value={editForm.estado_post}
                                                                onChange={e => setEditForm(f => ({ ...f, estado_post: e.target.value }))}
                                                                style={{ width: '100%', padding: '7px 9px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.8rem', background: '#FFF' }}
                                                            >
                                                                <option value="Operativo">Operativo</option>
                                                                <option value="En Revisión">En Revisión</option>
                                                                <option value="Fuera de Servicio">Fuera de Servicio</option>
                                                            </select>
                                                        </div>
                                                        <div>
                                                            <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 700, color: '#475569', marginBottom: '4px' }}>Fecha Intervención</label>
                                                            <input
                                                                type="date"
                                                                value={editForm.fecha_intervencion}
                                                                onChange={e => setEditForm(f => ({ ...f, fecha_intervencion: e.target.value }))}
                                                                style={{ width: '100%', padding: '7px 9px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.8rem', background: '#FFF' }}
                                                            />
                                                        </div>
                                                        <div>
                                                            <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 700, color: '#475569', marginBottom: '4px' }}>Técnico / Proveedor</label>
                                                            <input
                                                                type="text"
                                                                value={editForm.responsable}
                                                                onChange={e => setEditForm(f => ({ ...f, responsable: e.target.value }))}
                                                                placeholder="Nombre del técnico o proveedor"
                                                                style={{ width: '100%', padding: '7px 9px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.8rem', background: '#FFF' }}
                                                            />
                                                        </div>
                                                    </div>

                                                    <div>
                                                        <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 700, color: '#475569', marginBottom: '4px' }}>Notas / Observaciones</label>
                                                        <textarea
                                                            rows={2}
                                                            value={editForm.notas}
                                                            onChange={e => setEditForm(f => ({ ...f, notas: e.target.value }))}
                                                            placeholder="Detalle del trabajo realizado..."
                                                            style={{ width: '100%', padding: '7px 9px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.8rem', background: '#FFF', resize: 'vertical' }}
                                                        />
                                                    </div>

                                                    {/* Gestión de documentos existentes */}
                                                    <div>
                                                        <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 700, color: '#475569', marginBottom: '6px' }}>
                                                            Documentos Adjuntos ({editForm.docs.length})
                                                        </label>
                                                        {editForm.docs.length > 0 && (
                                                            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginBottom: '8px' }}>
                                                                {editForm.docs.map((d, dIdx) => (
                                                                    <div key={d.url + dIdx} style={{
                                                                        display: 'flex', alignItems: 'center', gap: '8px',
                                                                        background: '#FFFFFF', border: '1px solid #E2E8F0',
                                                                        borderRadius: '8px', padding: '6px 8px'
                                                                    }}>
                                                                        <FileText size={14} color="#0284C7" style={{ flexShrink: 0 }} />
                                                                        <input
                                                                            type="text"
                                                                            value={d.nombre}
                                                                            onChange={e => setEditForm(f => ({
                                                                                ...f,
                                                                                docs: f.docs.map((x, k) => (k === dIdx ? { ...x, nombre: e.target.value } : x))
                                                                            }))}
                                                                            placeholder="Nombre del documento"
                                                                            style={{ flex: 1, border: '1px solid #E2E8F0', borderRadius: '6px', padding: '4px 7px', fontSize: '0.76rem' }}
                                                                        />
                                                                        <button
                                                                            type="button"
                                                                            onClick={() => openAttachmentViewer(item, d, dIdx)}
                                                                            style={{ border: '1px solid #BAE6FD', background: '#F0F9FF', color: '#0369A1', borderRadius: '6px', padding: '4px 8px', fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer' }}
                                                                        >
                                                                            Ver
                                                                        </button>
                                                                        <button
                                                                            type="button"
                                                                            title="Quitar documento"
                                                                            onClick={() => setEditForm(f => ({
                                                                                ...f,
                                                                                docs: f.docs.filter((_, k) => k !== dIdx)
                                                                            }))}
                                                                            style={{ border: '1px solid #FECACA', background: '#FEF2F2', color: '#DC2626', borderRadius: '6px', padding: '4px 7px', fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer' }}
                                                                        >
                                                                            Quitar
                                                                        </button>
                                                                    </div>
                                                                ))}
                                                            </div>
                                                        )}

                                                        {/* Subir nuevos documentos */}
                                                        <label style={{
                                                            display: 'inline-flex', alignItems: 'center', gap: '6px',
                                                            padding: '7px 12px', borderRadius: '8px',
                                                            border: '1px dashed #0284C7', background: '#F0F9FF',
                                                            color: '#0369A1', fontSize: '0.76rem', fontWeight: 700, cursor: 'pointer'
                                                        }}>
                                                            <Upload size={14} />
                                                            Agregar PDF o Imágenes
                                                            <input
                                                                type="file"
                                                                accept=".pdf,image/*"
                                                                multiple
                                                                style={{ display: 'none' }}
                                                                onChange={e => {
                                                                    const files = Array.from(e.target.files || []);
                                                                    if (files.length > 0) setEditNewFiles(prev => [...prev, ...files]);
                                                                    e.target.value = '';
                                                                }}
                                                            />
                                                        </label>

                                                        {editNewFiles.length > 0 && (
                                                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '8px' }}>
                                                                {editNewFiles.map((nf, nfIdx) => (
                                                                    <span key={nfIdx} style={{
                                                                        display: 'inline-flex', alignItems: 'center', gap: '5px',
                                                                        background: '#ECFDF5', border: '1px solid #A7F3D0', color: '#065F46',
                                                                        borderRadius: '6px', padding: '3px 8px', fontSize: '0.72rem', fontWeight: 700
                                                                    }}>
                                                                        + {nf.name}
                                                                        <button
                                                                            type="button"
                                                                            onClick={() => setEditNewFiles(prev => prev.filter((_, k) => k !== nfIdx))}
                                                                            style={{ border: 'none', background: 'transparent', color: '#DC2626', cursor: 'pointer', padding: 0, display: 'flex' }}
                                                                        >
                                                                            <X size={12} />
                                                                        </button>
                                                                    </span>
                                                                ))}
                                                            </div>
                                                        )}
                                                    </div>

                                                    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', paddingTop: '6px', borderTop: '1px solid #E2E8F0' }}>
                                                        <button
                                                            type="button"
                                                            onClick={cancelEditing}
                                                            disabled={savingEdit}
                                                            style={{ padding: '7px 14px', borderRadius: '8px', border: '1px solid #CBD5E1', background: '#FFFFFF', color: '#475569', fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer' }}
                                                        >
                                                            Cancelar
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => handleSaveEdit(item, isMostRecentGlobal)}
                                                            disabled={savingEdit}
                                                            style={{ padding: '7px 16px', borderRadius: '8px', border: 'none', background: '#0D3B66', color: '#FFFFFF', fontSize: '0.78rem', fontWeight: 700, cursor: savingEdit ? 'wait' : 'pointer' }}
                                                        >
                                                            {savingEdit ? 'Guardando...' : 'Guardar Cambios'}
                                                        </button>
                                                    </div>
                                                </div>
                                            ) : (
                                                /* ═══════ MODO LECTURA + ACCIONES RÁPIDAS ═══════ */
                                                <>
                                                    {/* Fila superior: Tipo + Fecha + Editar + Estado post */}
                                                    <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '8px', marginBottom: '10px' }}>
                                                        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' }}>
                                                            <span style={{
                                                                fontSize: '0.74rem', fontWeight: 800,
                                                                color: taskSt.color, background: taskSt.bg,
                                                                border: `1px solid ${taskSt.border}`,
                                                                padding: '3px 9px', borderRadius: '6px'
                                                            }}>
                                                                {item.tipo_tarea}
                                                            </span>
                                                            <span style={{
                                                                display: 'inline-flex', alignItems: 'center', gap: '4px',
                                                                fontSize: '0.76rem', fontWeight: 700, color: '#475569'
                                                            }}>
                                                                <Clock size={12} color="#94A3B8" />
                                                                {formatFechaCorta(item.fecha_intervencion)}
                                                            </span>
                                                            {idx === 0 && filterTipo === 'TODOS' && (
                                                                <span style={{
                                                                    fontSize: '0.64rem', fontWeight: 800,
                                                                    color: '#0D3B66', background: '#E0F2FE',
                                                                    padding: '2px 7px', borderRadius: '999px',
                                                                    textTransform: 'uppercase'
                                                                }}>
                                                                    Más reciente
                                                                </span>
                                                            )}
                                                        </div>

                                                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                                            <button
                                                                type="button"
                                                                onClick={() => startEditing(item)}
                                                                title="Editar intervención o gestionar documentos"
                                                                style={{
                                                                    display: 'inline-flex', alignItems: 'center', gap: '5px',
                                                                    fontSize: '0.72rem', fontWeight: 700,
                                                                    color: '#0D3B66', background: '#F8FAFC',
                                                                    border: '1px solid #CBD5E1',
                                                                    padding: '3px 9px', borderRadius: '7px', cursor: 'pointer'
                                                                }}
                                                            >
                                                                <Pencil size={12} /> Editar
                                                            </button>

                                                            {item.estado_post && (
                                                                <span style={{
                                                                    display: 'inline-flex', alignItems: 'center', gap: '5px',
                                                                    fontSize: '0.72rem', fontWeight: 700,
                                                                    color: estSt.color, background: estSt.bg,
                                                                    border: `1px solid ${estSt.border}`,
                                                                    padding: '3px 9px', borderRadius: '999px'
                                                                }}>
                                                                    <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: estSt.dot }} />
                                                                    {item.estado_post}
                                                                </span>
                                                            )}
                                                        </div>
                                                    </div>

                                                    {/* Técnico */}
                                                    <div style={{ fontSize: '0.82rem', color: '#334155', marginBottom: '10px' }}>
                                                        <span style={{ color: '#64748B', fontWeight: 600 }}>Técnico / Proveedor:</span>{' '}
                                                        <strong style={{ color: '#0F172A' }}>{item.responsable || 'No especificado'}</strong>
                                                    </div>

                                                    {/* Notas con barra lateral */}
                                                    {item.notas && (
                                                        <div style={{
                                                            marginBottom: '12px',
                                                            fontSize: '0.83rem',
                                                            color: '#334155',
                                                            background: '#F8FAFC',
                                                            borderLeft: `3px solid ${taskSt.dot}`,
                                                            padding: '9px 12px',
                                                            borderRadius: '0 8px 8px 0',
                                                            lineHeight: 1.45
                                                        }}>
                                                            {item.notas}
                                                        </div>
                                                    )}

                                                    {/* Documentos Adjuntos + Botón rápido "+ Agregar documento" */}
                                                    <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                                                        {docs.map((docObj, dIdx) => {
                                                            const docIsPdf = detectAttachmentKind(docObj.url) === 'pdf';
                                                            const label = docs.length === 1 && docObj.nombre === 'Registro Adjunto'
                                                                ? `Ver Registro Adjunto ${docIsPdf ? '(PDF)' : '(Imagen)'}`
                                                                : `${docObj.nombre} ${docIsPdf ? '(PDF)' : '(Img)'}`;
                                                            return (
                                                                <button
                                                                    key={docObj.url + dIdx}
                                                                    type="button"
                                                                    onClick={() => openAttachmentViewer(item, docObj, dIdx)}
                                                                    style={{
                                                                        display: 'inline-flex', alignItems: 'center', gap: '7px',
                                                                        fontSize: '0.78rem', color: '#0D3B66', fontWeight: 700,
                                                                        border: '1px solid #BAE6FD', padding: '7px 13px',
                                                                        borderRadius: '8px', background: '#F0F9FF',
                                                                        cursor: 'pointer', transition: 'all 0.15s'
                                                                    }}
                                                                >
                                                                    {docIsPdf ? <FileText size={14} color="#0284C7" /> : <ImageIcon size={14} color="#0284C7" />}
                                                                    {label}
                                                                </button>
                                                            );
                                                        })}

                                                        <label style={{
                                                            display: 'inline-flex', alignItems: 'center', gap: '5px',
                                                            fontSize: '0.75rem', color: '#0369A1', fontWeight: 700,
                                                            border: '1px dashed #93C5FD', padding: '6px 11px',
                                                            borderRadius: '8px', background: '#FFFFFF',
                                                            cursor: isUploading ? 'wait' : 'pointer'
                                                        }}>
                                                            <Plus size={13} />
                                                            {isUploading ? 'Subiendo...' : 'Agregar documento'}
                                                            <input
                                                                type="file"
                                                                accept=".pdf,image/*"
                                                                multiple
                                                                disabled={isUploading}
                                                                style={{ display: 'none' }}
                                                                onChange={e => {
                                                                    const files = Array.from(e.target.files || []);
                                                                    if (files.length > 0) handleQuickAddDocs(item, files);
                                                                    e.target.value = '';
                                                                }}
                                                            />
                                                        </label>
                                                    </div>
                                                </>
                                            )}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>

                {/* Footer */}
                <div style={{
                    padding: '12px 22px',
                    borderTop: '1px solid #E2E8F0',
                    background: '#F8FAFC',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center'
                }}>
                    <span style={{ fontSize: '0.75rem', color: '#64748B', fontWeight: 600 }}>
                        Mostrando {filteredHistorial.length} de {historial.length} {historial.length === 1 ? 'registro' : 'registros'}
                    </span>
                    <button
                        type="button"
                        onClick={onClose}
                        style={{
                            padding: '8px 16px', borderRadius: '8px',
                            background: '#0D3B66', color: '#FFFFFF',
                            border: 'none', fontSize: '0.8rem', fontWeight: 700,
                            cursor: 'pointer'
                        }}
                    >
                        Cerrar
                    </button>
                </div>
            </div>

            {/* VISOR INTEGRADO DE ARCHIVOS ADJUNTOS (PDF / IMAGEN) */}
            {activeAttachment && (
                <div
                    onClick={(e) => { if (e.target === e.currentTarget) setActiveAttachment(null); }}
                    style={{ position: 'fixed', inset: 0, background: 'rgba(10, 25, 47, 0.78)', backdropFilter: 'blur(4px)', zIndex: 10010, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '18px' }}
                >
                    <div
                        style={{
                            background: '#ffffff',
                            borderRadius: '14px',
                            width: '96%',
                            maxWidth: '1080px',
                            height: '90vh',
                            display: 'flex',
                            flexDirection: 'column',
                            overflow: 'hidden',
                            boxShadow: '0 25px 60px rgba(0, 0, 0, 0.35)'
                        }}
                    >
                        {/* Header del Visor */}
                        <div style={{
                            background: '#0D3B66',
                            color: '#ffffff',
                            padding: '12px 18px',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: '12px',
                            flexWrap: 'wrap'
                        }}>
                            <div style={{ minWidth: 0, flex: 1 }}>
                                <div style={{ fontSize: '0.95rem', fontWeight: 800, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                    {activeAttachment.title}
                                </div>
                                {activeAttachment.subtitle && (
                                    <div style={{ fontSize: '0.75rem', color: '#bae6fd', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', marginTop: '2px' }}>
                                        {activeAttachment.subtitle}
                                    </div>
                                )}
                            </div>

                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                {activeAttachment.kind === 'image' && (
                                    <>
                                        <button
                                            type="button"
                                            onClick={() => setImgZoom(z => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
                                            title="Alejar"
                                            style={{ background: 'rgba(255,255,255,0.12)', border: '1px solid rgba(255,255,255,0.2)', color: '#fff', borderRadius: '7px', padding: '6px 8px', cursor: 'pointer', display: 'inline-flex', alignItems: 'center' }}
                                        >
                                            <ZoomOut size={15} />
                                        </button>
                                        <span style={{ fontSize: '0.75rem', fontWeight: 700, minWidth: '42px', textAlign: 'center', color: '#e0f2fe' }}>
                                            {Math.round(imgZoom * 100)}%
                                        </span>
                                        <button
                                            type="button"
                                            onClick={() => setImgZoom(z => Math.min(3, Number((z + 0.25).toFixed(2))))}
                                            title="Acercar"
                                            style={{ background: 'rgba(255,255,255,0.12)', border: '1px solid rgba(255,255,255,0.2)', color: '#fff', borderRadius: '7px', padding: '6px 8px', cursor: 'pointer', display: 'inline-flex', alignItems: 'center' }}
                                        >
                                            <ZoomIn size={15} />
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setImgRotate(r => (r + 90) % 360)}
                                            title="Rotar 90°"
                                            style={{ background: 'rgba(255,255,255,0.12)', border: '1px solid rgba(255,255,255,0.2)', color: '#fff', borderRadius: '7px', padding: '6px 8px', cursor: 'pointer', display: 'inline-flex', alignItems: 'center' }}
                                        >
                                            <RotateCw size={15} />
                                        </button>
                                    </>
                                )}
                                <a
                                    href={activeAttachment.url}
                                    download
                                    target="_blank"
                                    rel="noreferrer"
                                    title="Descargar archivo"
                                    style={{ background: 'rgba(255,255,255,0.12)', border: '1px solid rgba(255,255,255,0.2)', color: '#fff', borderRadius: '7px', padding: '6px 10px', textDecoration: 'none', fontSize: '0.76rem', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '5px' }}
                                >
                                    <Download size={14} /> Descargar
                                </a>
                                <a
                                    href={activeAttachment.url}
                                    target="_blank"
                                    rel="noreferrer"
                                    title="Abrir en nueva pestaña"
                                    style={{ background: 'rgba(255,255,255,0.12)', border: '1px solid rgba(255,255,255,0.2)', color: '#fff', borderRadius: '7px', padding: '6px 8px', textDecoration: 'none', display: 'inline-flex', alignItems: 'center' }}
                                >
                                    <ExternalLink size={14} />
                                </a>
                                <button
                                    type="button"
                                    onClick={() => setActiveAttachment(null)}
                                    title="Cerrar visor (Esc)"
                                    style={{ background: '#dc2626', border: 'none', color: '#fff', borderRadius: '7px', padding: '6px 9px', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', marginLeft: '4px' }}
                                >
                                    <X size={16} />
                                </button>
                            </div>
                        </div>

                        {/* Selector de múltiples documentos de la misma intervención */}
                        {Array.isArray(activeAttachment.siblings) && activeAttachment.siblings.length > 1 && (
                            <div style={{
                                background: '#E2E8F0', padding: '8px 16px',
                                display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center',
                                borderBottom: '1px solid #CBD5E1'
                            }}>
                                <span style={{ fontSize: '0.73rem', fontWeight: 700, color: '#475569', marginRight: '4px' }}>
                                    Documentos de esta intervención:
                                </span>
                                {activeAttachment.siblings.map((sib, sIdx) => {
                                    const isSel = sIdx === activeAttachment.activeIdx;
                                    return (
                                        <button
                                            key={sib.url + sIdx}
                                            type="button"
                                            onClick={() => openAttachmentViewer(activeAttachment.itemRef, sib, sIdx)}
                                            style={{
                                                padding: '4px 10px', borderRadius: '6px', fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer',
                                                border: isSel ? '1px solid #0D3B66' : '1px solid #CBD5E1',
                                                background: isSel ? '#0D3B66' : '#FFFFFF',
                                                color: isSel ? '#FFFFFF' : '#334155'
                                            }}
                                        >
                                            {sib.nombre || `Documento ${sIdx + 1}`}
                                        </button>
                                    );
                                })}
                            </div>
                        )}

                        {/* Cuerpo del Visor */}
                        <div style={{ flex: 1, background: '#f1f5f9', overflow: 'auto', display: 'flex', alignItems: 'center', justifyContent: 'center', position: 'relative' }}>
                            {activeAttachment.kind === 'image' ? (
                                <div style={{ padding: '20px', display: 'flex', alignItems: 'center', justifyContent: 'center', minWidth: '100%', minHeight: '100%' }}>
                                    <img
                                        src={activeAttachment.url}
                                        alt={activeAttachment.title}
                                        style={{
                                            maxWidth: imgZoom === 1 ? '100%' : 'none',
                                            maxHeight: imgZoom === 1 ? 'calc(90vh - 96px)' : 'none',
                                            transform: `scale(${imgZoom}) rotate(${imgRotate}deg)`,
                                            transformOrigin: 'center center',
                                            transition: 'transform 0.15s ease',
                                            borderRadius: '8px',
                                            boxShadow: '0 8px 24px rgba(15,23,42,0.18)',
                                            background: '#fff'
                                        }}
                                    />
                                </div>
                            ) : (
                                <iframe
                                    src={activeAttachment.url}
                                    title={activeAttachment.title}
                                    style={{ width: '100%', height: '100%', border: 'none', background: '#fff' }}
                                />
                            )}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
