import { useState, useEffect, useMemo, useCallback } from 'react';
import {
    BellRing, Plus, Search, Edit3, Trash2, CheckCircle2, PauseCircle,
    AlertTriangle, Info, ShieldAlert, X, Building2, Stethoscope, RefreshCw, Sparkles, UserCheck,
} from 'lucide-react';
import {
    ALL_OBRAS_SOCIALES_VALUE,
    isAllObrasSociales,
    fetchParticularidadesOS,
    createParticularidadOS,
    updateParticularidadOS,
    toggleParticularidadOS,
    deleteParticularidadOS,
    fetchCatalogosParaParticularidades,
} from '../services/cirugiasOsParticularidadesService';

const SEVERITY_META = {
    alta: {
        label: 'Crítica / Alta',
        bg: '#FEF2F2',
        border: '#FECACA',
        color: '#B91C1C',
        badgeBg: '#DC2626',
        icon: ShieldAlert,
    },
    media: {
        label: 'Atención / Media',
        bg: '#FFFBEB',
        border: '#FDE68A',
        color: '#B45309',
        badgeBg: '#D97706',
        icon: AlertTriangle,
    },
    info: {
        label: 'Informativa',
        bg: '#EFF6FF',
        border: '#BFDBFE',
        color: '#1D4ED8',
        badgeBg: '#2563EB',
        icon: Info,
    },
};

const EMPTY_FORM = {
    obra_social: '',
    cirugia_patron: '',
    medico_patron: '',
    titulo: '',
    detalle: '',
    severidad: 'alta',
    activa: true,
};

function normSearch(s) {
    return String(s || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim();
}

function SearchableCombobox({
    value,
    onChange,
    options = [],
    placeholder,
    required = false,
    emptyLabel = 'Sin coincidencias (podés dejar el texto escrito)',
}) {
    const [open, setOpen] = useState(false);

    const filtered = useMemo(() => {
        const q = normSearch(value);
        if (!q) return options.slice(0, 60);
        const terms = q.split(/\s+/).filter(Boolean);
        return options
            .filter((opt) => {
                const n = normSearch(opt);
                return terms.every((t) => n.includes(t));
            })
            .slice(0, 60);
    }, [options, value]);

    return (
        <div style={{ position: 'relative', width: '100%' }}>
            <div style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                padding: '0 10px',
                borderRadius: '9px',
                border: open ? '1.5px solid #2563EB' : '1.5px solid #CBD5E1',
                boxShadow: open ? '0 0 0 3px rgba(37, 99, 235, 0.12)' : 'none',
                background: '#FFFFFF',
                transition: 'all 0.15s',
            }}>
                <Search size={15} color={open ? '#2563EB' : '#64748B'} style={{ flexShrink: 0 }} />
                <input
                    type="text"
                    required={required}
                    value={value}
                    onFocus={() => setOpen(true)}
                    onBlur={() => setTimeout(() => setOpen(false), 160)}
                    onChange={(e) => {
                        onChange(e.target.value);
                        if (!open) setOpen(true);
                    }}
                    placeholder={placeholder}
                    autoComplete="off"
                    style={{
                        width: '100%',
                        padding: '9px 0',
                        border: 'none',
                        outline: 'none',
                        fontSize: '0.84rem',
                        color: '#0F172A',
                        background: 'transparent',
                    }}
                />
                {value && (
                    <button
                        type="button"
                        onMouseDown={(e) => {
                            e.preventDefault();
                            onChange('');
                            setOpen(true);
                        }}
                        title="Limpiar"
                        style={{
                            border: 'none', background: '#F1F5F9', color: '#475569',
                            borderRadius: '6px', width: '22px', height: '22px',
                            display: 'flex', alignItems: 'center', justifyContent: 'center',
                            cursor: 'pointer', flexShrink: 0,
                        }}
                    >
                        <X size={13} />
                    </button>
                )}
            </div>

            {open && (
                <div style={{
                    position: 'absolute',
                    top: 'calc(100% + 5px)',
                    left: 0,
                    right: 0,
                    zIndex: 10080,
                    background: '#FFFFFF',
                    border: '1.5px solid #BFDBFE',
                    borderRadius: '11px',
                    boxShadow: '0 14px 32px rgba(15, 23, 42, 0.16)',
                    maxHeight: '220px',
                    overflowY: 'auto',
                    padding: '4px',
                }}>
                    {filtered.length === 0 ? (
                        <div style={{ padding: '10px 12px', fontSize: '0.76rem', color: '#64748B' }}>
                            {emptyLabel}
                        </div>
                    ) : (
                        filtered.map((opt) => {
                            const isExact = normSearch(opt) === normSearch(value);
                            return (
                                <button
                                    key={opt}
                                    type="button"
                                    onMouseDown={(e) => {
                                        e.preventDefault();
                                        onChange(opt);
                                        setOpen(false);
                                    }}
                                    style={{
                                        width: '100%',
                                        textAlign: 'left',
                                        padding: '8px 10px',
                                        borderRadius: '7px',
                                        border: 'none',
                                        background: isExact ? '#EFF6FF' : 'transparent',
                                        color: isExact ? '#1E40AF' : '#0F172A',
                                        fontSize: '0.8rem',
                                        fontWeight: isExact ? 700 : 500,
                                        cursor: 'pointer',
                                        display: 'block',
                                    }}
                                    onMouseEnter={(e) => { e.currentTarget.style.background = '#EFF6FF'; }}
                                    onMouseLeave={(e) => { e.currentTarget.style.background = isExact ? '#EFF6FF' : 'transparent'; }}
                                >
                                    {opt}
                                </button>
                            );
                        })
                    )}
                </div>
            )}
        </div>
    );
}

export default function CirugiasOsParticularidadesPanel({ addToast, currentUser }) {
    const [rules, setRules] = useState([]);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);

    const [catalogos, setCatalogos] = useState({ obrasSociales: [], cirugias: [], medicos: [] });

    // Filtros
    const [search, setSearch] = useState('');
    const [filterOs, setFilterOs] = useState('all');
    const [filterScope, setFilterScope] = useState('all'); // all | general | specific
    const [filterStatus, setFilterStatus] = useState('active'); // all | active | paused

    // Modal ABM
    const [modalOpen, setModalOpen] = useState(false);
    const [editingRule, setEditingRule] = useState(null);
    const [form, setForm] = useState(EMPTY_FORM);

    // Confirmación de borrado
    const [deleteTarget, setDeleteTarget] = useState(null);

    const loadAll = useCallback(async () => {
        setLoading(true);
        try {
            const [list, cats] = await Promise.all([
                fetchParticularidadesOS(),
                fetchCatalogosParaParticularidades(),
            ]);
            setRules(list);
            setCatalogos(cats);
        } catch (err) {
            console.error('[ParticularidadesOS] Error cargando:', err);
            addToast?.('Error al cargar particularidades de obras sociales', 'error');
        } finally {
            setLoading(false);
        }
    }, [addToast]);

    useEffect(() => {
        loadAll();
    }, [loadAll]);

    const uniqueRulesOs = useMemo(() => {
        const s = new Set(rules.map(r => r.obra_social).filter(Boolean));
        return Array.from(s).sort((a, b) => a.localeCompare(b, 'es'));
    }, [rules]);

    const filteredRules = useMemo(() => {
        const q = search.trim().toLowerCase();
        return rules.filter(r => {
            if (filterStatus === 'active' && !r.activa) return false;
            if (filterStatus === 'paused' && r.activa) return false;
            if (filterOs !== 'all' && r.obra_social !== filterOs) return false;
            if (filterScope === 'general' && (r.cirugia_patron || r.medico_patron)) return false;
            if (filterScope === 'specific' && !r.cirugia_patron && !r.medico_patron) return false;
            if (q) {
                const hay = [r.obra_social, r.cirugia_patron, r.medico_patron, r.titulo, r.detalle, r.created_by]
                    .filter(Boolean)
                    .join(' ')
                    .toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });
    }, [rules, search, filterOs, filterScope, filterStatus]);

    const stats = useMemo(() => ({
        total: rules.length,
        activas: rules.filter(r => r.activa).length,
        especificas: rules.filter(r => r.activa && (r.cirugia_patron || r.medico_patron)).length,
        obrasSociales: new Set(rules.filter(r => r.activa).map(r => r.obra_social)).size,
    }), [rules]);

    const openCreate = () => {
        setEditingRule(null);
        setForm(EMPTY_FORM);
        setModalOpen(true);
    };

    const openEdit = (rule) => {
        setEditingRule(rule);
        setForm({
            obra_social: rule.obra_social || '',
            cirugia_patron: rule.cirugia_patron || '',
            medico_patron: rule.medico_patron || '',
            titulo: rule.titulo || '',
            detalle: rule.detalle || '',
            severidad: rule.severidad || 'alta',
            activa: rule.activa !== false,
        });
        setModalOpen(true);
    };

    const handleSave = async (e) => {
        e.preventDefault();
        if (!form.obra_social.trim()) {
            addToast?.('Seleccioná una Obra Social o tocá "Todas las Obras Sociales"', 'warning');
            return;
        }
        if (isAllObrasSociales(form.obra_social) && !form.cirugia_patron.trim() && !form.medico_patron.trim()) {
            addToast?.('Cuando aplicás la regla a TODAS las Obras Sociales, indicá al menos una Cirugía/Procedimiento o un Médico.', 'warning');
            return;
        }
        if (!form.titulo.trim() || !form.detalle.trim()) {
            addToast?.('Completá el título y el detalle de lo que hay que tener en cuenta', 'warning');
            return;
        }
        setSaving(true);
        try {
            if (editingRule) {
                const updated = await updateParticularidadOS(editingRule.id, form, currentUser);
                setRules(prev => prev.map(r => (r.id === updated.id ? updated : r)));
                addToast?.('Particularidad actualizada correctamente', 'success');
            } else {
                const created = await createParticularidadOS(form, currentUser);
                setRules(prev => [created, ...prev]);
                addToast?.('Particularidad creada — ya activa el globito en Control de Cirugías', 'success');
            }
            setModalOpen(false);
        } catch (err) {
            console.error('[ParticularidadesOS] Error guardando:', err);
            addToast?.('No se pudo guardar la particularidad: ' + (err.message || 'error'), 'error');
        } finally {
            setSaving(false);
        }
    };

    const handleToggle = async (rule) => {
        try {
            const updated = await toggleParticularidadOS(rule.id, !rule.activa, currentUser);
            setRules(prev => prev.map(r => (r.id === updated.id ? updated : r)));
            addToast?.(updated.activa ? 'Particularidad activada' : 'Particularidad pausada', 'info');
        } catch (err) {
            addToast?.('Error al cambiar estado: ' + (err.message || ''), 'error');
        }
    };

    const handleConfirmDelete = async () => {
        if (!deleteTarget) return;
        try {
            await deleteParticularidadOS(deleteTarget.id);
            setRules(prev => prev.filter(r => r.id !== deleteTarget.id));
            addToast?.('Particularidad eliminada', 'info');
        } catch (err) {
            addToast?.('Error al eliminar: ' + (err.message || ''), 'error');
        } finally {
            setDeleteTarget(null);
        }
    };

    return (
        <div className="content view-transition-enter" style={{ width: '100%', maxWidth: '100%', paddingBottom: '28px' }}>
            {/* Header institucional Calidad-QOAG */}
            <div style={{
                background: 'linear-gradient(135deg, #0D3B66 0%, #1E4078 58%, #2563EB 100%)',
                borderRadius: '16px',
                padding: '20px 24px',
                color: '#FFFFFF',
                marginBottom: '18px',
                boxShadow: '0 8px 24px rgba(13, 59, 102, 0.16)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: '14px',
            }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                    <div style={{
                        width: '46px', height: '46px', borderRadius: '12px',
                        background: 'rgba(255,255,255,0.16)', border: '1px solid rgba(255,255,255,0.28)',
                        display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
                    }}>
                        <BellRing size={23} color="#FDE047" />
                    </div>
                    <div>
                        <h1 style={{ margin: 0, fontSize: '1.3rem', fontWeight: 800, color: '#FFFFFF', letterSpacing: '-0.02em' }}>
                            Particularidades de Obras Sociales · Cirugías
                        </h1>
                        <p style={{ margin: '3px 0 0', fontSize: '0.8rem', color: '#DBEAFE', fontWeight: 500 }}>
                            Definí alertas por Obra Social (generales o asociadas a una cirugía específica) que activan el globito de alarma en Control de Cirugías.
                        </p>
                    </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <button
                        type="button"
                        onClick={loadAll}
                        disabled={loading}
                        style={{
                            display: 'inline-flex', alignItems: 'center', gap: '6px',
                            padding: '9px 13px', borderRadius: '10px',
                            border: '1px solid rgba(255,255,255,0.28)', background: 'rgba(255,255,255,0.12)',
                            color: '#FFFFFF', fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer',
                        }}
                    >
                        <RefreshCw size={14} style={{ animation: loading ? 'spin 1s linear infinite' : 'none' }} />
                        Actualizar
                    </button>
                    <button
                        type="button"
                        onClick={openCreate}
                        style={{
                            display: 'inline-flex', alignItems: 'center', gap: '7px',
                            padding: '10px 16px', borderRadius: '10px',
                            border: 'none', background: '#FFFFFF',
                            color: '#0D3B66', fontSize: '0.82rem', fontWeight: 800,
                            cursor: 'pointer', boxShadow: '0 4px 12px rgba(15, 23, 42, 0.16)',
                        }}
                    >
                        <Plus size={16} /> Nueva Particularidad
                    </button>
                </div>
            </div>

            {/* KPIs rápidos */}
            <div style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
                gap: '12px',
                marginBottom: '16px',
            }}>
                {[
                    { label: 'Reglas Activas', value: stats.activas, color: '#059669', bg: '#ECFDF5', border: '#A7F3D0' },
                    { label: 'Obras Sociales cubiertas', value: stats.obrasSociales, color: '#1E40AF', bg: '#EFF6FF', border: '#BFDBFE' },
                    { label: 'Específicas (OS + Cirugía)', value: stats.especificas, color: '#B45309', bg: '#FFFBEB', border: '#FDE68A' },
                    { label: 'Total cargadas', value: stats.total, color: '#334155', bg: '#F8FAFC', border: '#E2E8F0' },
                ].map((k) => (
                    <div key={k.label} style={{
                        background: '#FFFFFF', borderRadius: '12px', border: `1px solid ${k.border}`,
                        padding: '12px 16px', boxShadow: '0 2px 6px rgba(15, 23, 42, 0.04)',
                    }}>
                        <div style={{ fontSize: '0.72rem', fontWeight: 700, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                            {k.label}
                        </div>
                        <div style={{ fontSize: '1.55rem', fontWeight: 800, color: k.color, marginTop: '2px' }}>
                            {k.value}
                        </div>
                    </div>
                ))}
            </div>

            {/* Barra de filtros */}
            <div style={{
                background: '#FFFFFF',
                borderRadius: '14px',
                border: '1px solid #E2E8F0',
                padding: '12px 16px',
                marginBottom: '14px',
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                gap: '10px',
                boxShadow: '0 2px 8px rgba(15, 23, 42, 0.04)',
            }}>
                <div style={{
                    display: 'flex', alignItems: 'center', gap: '8px', flex: '1 1 240px',
                    background: '#F8FAFC', border: '1px solid #CBD5E1', borderRadius: '9px', padding: '7px 11px',
                }}>
                    <Search size={15} color="#64748B" />
                    <input
                        type="text"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Buscar por obra social, cirugía, título o detalle..."
                        style={{
                            border: 'none', outline: 'none', background: 'transparent',
                            width: '100%', fontSize: '0.8rem', color: '#0F172A',
                        }}
                    />
                </div>

                <select
                    value={filterOs}
                    onChange={(e) => setFilterOs(e.target.value)}
                    style={{
                        padding: '8px 11px', borderRadius: '9px', border: '1px solid #CBD5E1',
                        fontSize: '0.78rem', fontWeight: 600, color: '#1E293B', background: '#FFFFFF',
                        maxWidth: '240px',
                    }}
                >
                    <option value="all">Todas las Obras Sociales</option>
                    {uniqueRulesOs.map(os => <option key={os} value={os}>{os}</option>)}
                </select>

                <div style={{ display: 'flex', gap: '4px', background: '#F1F5F9', padding: '3px', borderRadius: '9px' }}>
                    {[
                        { id: 'all', label: 'Todas' },
                        { id: 'general', label: 'Generales OS' },
                        { id: 'specific', label: 'OS + Cirugía' },
                    ].map(opt => (
                        <button
                            key={opt.id}
                            type="button"
                            onClick={() => setFilterScope(opt.id)}
                            style={{
                                padding: '5px 10px', borderRadius: '7px', border: 'none',
                                fontSize: '0.73rem', fontWeight: 700, cursor: 'pointer',
                                background: filterScope === opt.id ? '#FFFFFF' : 'transparent',
                                color: filterScope === opt.id ? '#0D3B66' : '#64748B',
                                boxShadow: filterScope === opt.id ? '0 1px 3px rgba(0,0,0,0.08)' : 'none',
                            }}
                        >
                            {opt.label}
                        </button>
                    ))}
                </div>

                <div style={{ display: 'flex', gap: '4px', background: '#F1F5F9', padding: '3px', borderRadius: '9px' }}>
                    {[
                        { id: 'active', label: 'Activas' },
                        { id: 'paused', label: 'Pausadas' },
                        { id: 'all', label: 'Todas' },
                    ].map(opt => (
                        <button
                            key={opt.id}
                            type="button"
                            onClick={() => setFilterStatus(opt.id)}
                            style={{
                                padding: '5px 10px', borderRadius: '7px', border: 'none',
                                fontSize: '0.73rem', fontWeight: 700, cursor: 'pointer',
                                background: filterStatus === opt.id ? '#FFFFFF' : 'transparent',
                                color: filterStatus === opt.id ? '#0D3B66' : '#64748B',
                                boxShadow: filterStatus === opt.id ? '0 1px 3px rgba(0,0,0,0.08)' : 'none',
                            }}
                        >
                            {opt.label}
                        </button>
                    ))}
                </div>
            </div>

            {/* Tabla principal Calidad-QOAG */}
            <div style={{
                background: '#FFFFFF',
                borderRadius: '14px',
                border: '1px solid #E2E8F0',
                overflow: 'hidden',
                boxShadow: '0 2px 10px rgba(15, 23, 42, 0.04)',
            }}>
                {loading ? (
                    <div style={{ padding: '42px', textAlign: 'center', color: '#64748B', fontSize: '0.86rem' }}>
                        Cargando particularidades...
                    </div>
                ) : filteredRules.length === 0 ? (
                    <div style={{ padding: '48px 20px', textAlign: 'center' }}>
                        <BellRing size={34} color="#94A3B8" style={{ marginBottom: '10px' }} />
                        <div style={{ fontSize: '0.95rem', fontWeight: 700, color: '#334155' }}>
                            No hay particularidades que coincidan con este filtro
                        </div>
                        <div style={{ fontSize: '0.78rem', color: '#64748B', marginTop: '4px', marginBottom: '14px' }}>
                            Cargá una regla para OSDE, Sancor, Provincia, DAMSU o cualquier cobertura y el globito aparecerá automáticamente en Control de Cirugías.
                        </div>
                        <button
                            type="button"
                            onClick={openCreate}
                            style={{
                                display: 'inline-flex', alignItems: 'center', gap: '6px',
                                padding: '9px 16px', borderRadius: '9px', border: 'none',
                                background: '#0D3B66', color: '#FFFFFF', fontSize: '0.8rem', fontWeight: 700, cursor: 'pointer',
                            }}
                        >
                            <Plus size={15} /> Cargar primera particularidad
                        </button>
                    </div>
                ) : (
                    <div style={{ overflowX: 'auto' }}>
                        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem' }}>
                            <thead>
                                <tr style={{ background: '#F8FAFC', borderBottom: '1.5px solid #E2E8F0', textAlign: 'left' }}>
                                    <th style={{ padding: '11px 14px', color: '#475569', fontWeight: 800, fontSize: '0.71rem', textTransform: 'uppercase' }}>Severidad</th>
                                    <th style={{ padding: '11px 14px', color: '#475569', fontWeight: 800, fontSize: '0.71rem', textTransform: 'uppercase' }}>Obra Social</th>
                                    <th style={{ padding: '11px 14px', color: '#475569', fontWeight: 800, fontSize: '0.71rem', textTransform: 'uppercase' }}>Cirugía / Médico asociado</th>
                                    <th style={{ padding: '11px 14px', color: '#475569', fontWeight: 800, fontSize: '0.71rem', textTransform: 'uppercase' }}>Qué tener en cuenta</th>
                                    <th style={{ padding: '11px 14px', color: '#475569', fontWeight: 800, fontSize: '0.71rem', textTransform: 'uppercase' }}>Estado</th>
                                    <th style={{ padding: '11px 14px', color: '#475569', fontWeight: 800, fontSize: '0.71rem', textTransform: 'uppercase', textAlign: 'right' }}>Acciones</th>
                                </tr>
                            </thead>
                            <tbody>
                                {filteredRules.map((rule) => {
                                    const sev = SEVERITY_META[rule.severidad] || SEVERITY_META.alta;
                                    const SevIcon = sev.icon;
                                    return (
                                        <tr
                                            key={rule.id}
                                            style={{
                                                borderBottom: '1px solid #F1F5F9',
                                                opacity: rule.activa ? 1 : 0.58,
                                                background: '#FFFFFF',
                                            }}
                                        >
                                            <td style={{ padding: '12px 14px', whiteSpace: 'nowrap' }}>
                                                <span style={{
                                                    display: 'inline-flex', alignItems: 'center', gap: '5px',
                                                    padding: '4px 9px', borderRadius: '999px',
                                                    background: sev.bg, border: `1px solid ${sev.border}`,
                                                    color: sev.color, fontSize: '0.71rem', fontWeight: 800,
                                                }}>
                                                    <SevIcon size={12} /> {sev.label}
                                                </span>
                                            </td>
                                            <td style={{ padding: '12px 14px', fontWeight: 800, color: '#0F172A' }}>
                                                {rule.obra_social}
                                            </td>
                                            <td style={{ padding: '12px 14px' }}>
                                                {rule.cirugia_patron || rule.medico_patron ? (
                                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', alignItems: 'flex-start' }}>
                                                        {rule.cirugia_patron && (
                                                            <span style={{
                                                                display: 'inline-flex', alignItems: 'center', gap: '5px',
                                                                padding: '4px 9px', borderRadius: '8px',
                                                                background: '#EFF6FF', border: '1px solid #BFDBFE',
                                                                color: '#1E40AF', fontSize: '0.72rem', fontWeight: 700,
                                                            }}>
                                                                <Stethoscope size={12} /> {rule.cirugia_patron}
                                                            </span>
                                                        )}
                                                        {rule.medico_patron && (
                                                            <span style={{
                                                                display: 'inline-flex', alignItems: 'center', gap: '5px',
                                                                padding: '4px 9px', borderRadius: '8px',
                                                                background: '#F0FDFA', border: '1px solid #99F6E4',
                                                                color: '#0F766E', fontSize: '0.72rem', fontWeight: 700,
                                                            }}>
                                                                <UserCheck size={12} /> {rule.medico_patron}
                                                            </span>
                                                        )}
                                                    </div>
                                                ) : (
                                                    <span style={{
                                                        display: 'inline-flex', alignItems: 'center', gap: '4px',
                                                        padding: '4px 9px', borderRadius: '8px',
                                                        background: '#F1F5F9', color: '#475569',
                                                        fontSize: '0.72rem', fontWeight: 600,
                                                    }}>
                                                        Todas las cirugías y médicos
                                                    </span>
                                                )}
                                            </td>
                                            <td style={{ padding: '12px 14px', maxWidth: '420px' }}>
                                                <div style={{ fontWeight: 800, color: '#0F172A', marginBottom: '2px' }}>
                                                    {rule.titulo}
                                                </div>
                                                <div style={{
                                                    fontSize: '0.76rem', color: '#475569', lineHeight: 1.4,
                                                    whiteSpace: 'pre-line',
                                                }}>
                                                    {rule.detalle}
                                                </div>
                                                {rule.updated_by && (
                                                    <div style={{ fontSize: '0.66rem', color: '#94A3B8', marginTop: '4px' }}>
                                                        Actualizado por {rule.updated_by} · {new Date(rule.updated_at).toLocaleDateString('es-AR')}
                                                    </div>
                                                )}
                                            </td>
                                            <td style={{ padding: '12px 14px', whiteSpace: 'nowrap' }}>
                                                <button
                                                    type="button"
                                                    onClick={() => handleToggle(rule)}
                                                    title={rule.activa ? 'Pausar alerta' : 'Activar alerta'}
                                                    style={{
                                                        display: 'inline-flex', alignItems: 'center', gap: '5px',
                                                        padding: '4px 10px', borderRadius: '999px', cursor: 'pointer',
                                                        border: rule.activa ? '1px solid #A7F3D0' : '1px solid #CBD5E1',
                                                        background: rule.activa ? '#ECFDF5' : '#F8FAFC',
                                                        color: rule.activa ? '#059669' : '#64748B',
                                                        fontSize: '0.72rem', fontWeight: 700,
                                                    }}
                                                >
                                                    {rule.activa ? <CheckCircle2 size={13} /> : <PauseCircle size={13} />}
                                                    {rule.activa ? 'Activa' : 'Pausada'}
                                                </button>
                                            </td>
                                            <td style={{ padding: '12px 14px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                                                <div style={{ display: 'inline-flex', gap: '6px' }}>
                                                    <button
                                                        type="button"
                                                        onClick={() => openEdit(rule)}
                                                        title="Editar particularidad"
                                                        style={{
                                                            padding: '6px 9px', borderRadius: '8px',
                                                            border: '1px solid #CBD5E1', background: '#FFFFFF',
                                                            color: '#1E40AF', cursor: 'pointer',
                                                            display: 'inline-flex', alignItems: 'center', gap: '4px',
                                                            fontSize: '0.73rem', fontWeight: 700,
                                                        }}
                                                    >
                                                        <Edit3 size={13} /> Editar
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => setDeleteTarget(rule)}
                                                        title="Eliminar particularidad"
                                                        style={{
                                                            padding: '6px 8px', borderRadius: '8px',
                                                            border: '1px solid #FECACA', background: '#FEF2F2',
                                                            color: '#DC2626', cursor: 'pointer',
                                                            display: 'inline-flex', alignItems: 'center',
                                                        }}
                                                    >
                                                        <Trash2 size={13} />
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
            </div>

            {/* Modal Alta / Edición */}
            {modalOpen && (
                <div
                    onClick={() => !saving && setModalOpen(false)}
                    style={{
                        position: 'fixed', inset: 0, zIndex: 10050,
                        background: 'rgba(15, 23, 42, 0.55)', backdropFilter: 'blur(3px)',
                        display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px',
                    }}
                >
                    <div
                        onClick={(e) => e.stopPropagation()}
                        style={{
                            width: '100%', maxWidth: '580px',
                            background: '#FFFFFF', borderRadius: '16px',
                            boxShadow: '0 24px 60px rgba(15, 23, 42, 0.25)',
                            border: '1px solid #BFDBFE', overflow: 'visible',
                        }}
                    >
                        <div style={{
                            background: 'linear-gradient(135deg, #0D3B66 0%, #1E40AF 100%)',
                            padding: '16px 20px', color: '#FFFFFF',
                            borderTopLeftRadius: '15px', borderTopRightRadius: '15px',
                            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                        }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                <BellRing size={19} color="#FDE047" />
                                <div>
                                    <div style={{ fontSize: '1rem', fontWeight: 800 }}>
                                        {editingRule ? 'Editar Particularidad de Obra Social' : 'Nueva Particularidad de Obra Social'}
                                    </div>
                                    <div style={{ fontSize: '0.72rem', color: '#BFDBFE' }}>
                                        Activará un globito de alarma en Control de Cirugías cuando se cumpla la condición
                                    </div>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => !saving && setModalOpen(false)}
                                style={{
                                    width: '32px', height: '32px', borderRadius: '8px',
                                    border: '1px solid rgba(255,255,255,0.22)', background: 'rgba(255,255,255,0.12)',
                                    color: '#FFFFFF', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center',
                                }}
                            >
                                <X size={16} />
                            </button>
                        </div>

                        <form onSubmit={handleSave} style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
                            {/* Obra Social (obligatoria o TODAS) — Buscador interactivo + botón rápido Todas */}
                            <div>
                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', marginBottom: '5px', flexWrap: 'wrap' }}>
                                    <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.76rem', fontWeight: 800, color: '#1E293B' }}>
                                        <Building2 size={14} color="#1E40AF" /> Obra Social *
                                    </label>
                                    <button
                                        type="button"
                                        onClick={() => setForm(f => ({
                                            ...f,
                                            obra_social: isAllObrasSociales(f.obra_social) ? '' : ALL_OBRAS_SOCIALES_VALUE,
                                        }))}
                                        style={{
                                            display: 'inline-flex', alignItems: 'center', gap: '5px',
                                            padding: '3px 10px', borderRadius: '999px',
                                            fontSize: '0.71rem', fontWeight: 700, cursor: 'pointer',
                                            border: isAllObrasSociales(form.obra_social) ? '1.5px solid #1E40AF' : '1px solid #CBD5E1',
                                            background: isAllObrasSociales(form.obra_social) ? '#1E40AF' : '#EFF6FF',
                                            color: isAllObrasSociales(form.obra_social) ? '#FFFFFF' : '#1E40AF',
                                            transition: 'all 0.15s ease',
                                        }}
                                    >
                                        {isAllObrasSociales(form.obra_social) ? '✓ Todas las Obras Sociales' : '🌐 Seleccionar todas las OS'}
                                    </button>
                                </div>
                                <SearchableCombobox
                                    required
                                    value={form.obra_social}
                                    onChange={(val) => setForm(f => ({ ...f, obra_social: val }))}
                                    options={[ALL_OBRAS_SOCIALES_VALUE, ...(catalogos.obrasSociales || [])]}
                                    placeholder="Escribí para buscar (ej: OSDE, Sancor, DAMSU) o elegí TODAS LAS OBRAS SOCIALES..."
                                    emptyLabel="No figura en cirugías recientes — podés dejar el nombre escrito igual"
                                />
                                {isAllObrasSociales(form.obra_social) && (
                                    <div style={{ fontSize: '0.69rem', color: '#1E40AF', fontWeight: 600, marginTop: '4px' }}>
                                        🌐 Regla transversal: se activará para <strong>cualquier Obra Social</strong> siempre que coincida el procedimiento o médico indicado abajo.
                                    </div>
                                )}
                            </div>

                            {/* Cirugía específica (OPCIONAL) — Buscador interactivo */}
                            <div>
                                <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '0.76rem', fontWeight: 800, color: '#1E293B', marginBottom: '5px' }}>
                                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                                        <Stethoscope size={14} color="#2563EB" /> Cirugía / Procedimiento específico
                                    </span>
                                    <span style={{ fontSize: '0.68rem', fontWeight: 700, color: '#64748B', background: '#F1F5F9', padding: '2px 7px', borderRadius: '999px' }}>
                                        Opcional
                                    </span>
                                </label>
                                <SearchableCombobox
                                    value={form.cirugia_patron}
                                    onChange={(val) => setForm(f => ({ ...f, cirugia_patron: val }))}
                                    options={catalogos.cirugias}
                                    placeholder="Buscá una cirugía o dejalo vacío para TODAS (ej: MASTOPLASTIA, CESAREA...)"
                                    emptyLabel="Sin coincidencia exacta — se usará como palabra clave de búsqueda"
                                />
                                <div style={{ fontSize: '0.69rem', color: '#64748B', marginTop: '4px' }}>
                                    💡 Si escribís una palabra clave (ej. <strong>MASTOPLASTIA</strong>), el globito aparecerá solo en cirugías de esta Obra Social cuyo módulo o descripción incluya ese texto.
                                </div>
                            </div>

                            {/* Médico / Profesional específico (OPCIONAL) — Buscador interactivo */}
                            <div>
                                <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '0.76rem', fontWeight: 800, color: '#1E293B', marginBottom: '5px' }}>
                                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                                        <UserCheck size={14} color="#0D9488" /> Médico / Profesional específico
                                    </span>
                                    <span style={{ fontSize: '0.68rem', fontWeight: 700, color: '#64748B', background: '#F1F5F9', padding: '2px 7px', borderRadius: '999px' }}>
                                        Opcional
                                    </span>
                                </label>
                                <SearchableCombobox
                                    value={form.medico_patron}
                                    onChange={(val) => setForm(f => ({ ...f, medico_patron: val }))}
                                    options={catalogos.medicos || []}
                                    placeholder="Buscá un médico o dejalo vacío para TODOS (ej: QUIROGA, ALBACAR...)"
                                    emptyLabel="Sin coincidencia exacta — se usará el apellido escrito para filtrar"
                                />
                            </div>

                            {/* Título + Severidad */}
                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 185px', gap: '10px' }}>
                                <div>
                                    <label style={{ display: 'block', fontSize: '0.76rem', fontWeight: 800, color: '#1E293B', marginBottom: '5px' }}>
                                        Título de la alerta *
                                    </label>
                                    <input
                                        type="text"
                                        required
                                        value={form.titulo}
                                        onChange={(e) => setForm(f => ({ ...f, titulo: e.target.value }))}
                                        placeholder="Ej: Requiere autorización previa con presupuesto"
                                        style={{
                                            width: '100%', padding: '9px 12px', borderRadius: '9px',
                                            border: '1.5px solid #CBD5E1', fontSize: '0.84rem', outline: 'none',
                                        }}
                                    />
                                </div>
                                <div>
                                    <label style={{ display: 'block', fontSize: '0.76rem', fontWeight: 800, color: '#1E293B', marginBottom: '5px' }}>
                                        Nivel de alerta
                                    </label>
                                    <select
                                        value={form.severidad}
                                        onChange={(e) => setForm(f => ({ ...f, severidad: e.target.value }))}
                                        style={{
                                            width: '100%', padding: '9px 10px', borderRadius: '9px',
                                            border: '1.5px solid #CBD5E1', fontSize: '0.82rem', fontWeight: 700,
                                            background: '#FFFFFF', color: '#0F172A',
                                        }}
                                    >
                                        <option value="alta">🔴 Crítica / Alta</option>
                                        <option value="media">🟡 Atención / Media</option>
                                        <option value="info">🔵 Informativa</option>
                                    </select>
                                </div>
                            </div>

                            {/* Detalle */}
                            <div>
                                <label style={{ display: 'block', fontSize: '0.76rem', fontWeight: 800, color: '#1E293B', marginBottom: '5px' }}>
                                    Qué debe tener en cuenta el equipo *
                                </label>
                                <textarea
                                    required
                                    rows={4}
                                    value={form.detalle}
                                    onChange={(e) => setForm(f => ({ ...f, detalle: e.target.value }))}
                                    placeholder="Escribí las indicaciones claras: documentación obligatoria, plazos de autorización, coseguros, excepciones, etc."
                                    style={{
                                        width: '100%', padding: '10px 12px', borderRadius: '9px',
                                        border: '1.5px solid #CBD5E1', fontSize: '0.83rem', lineHeight: 1.5,
                                        outline: 'none', resize: 'vertical', fontFamily: 'inherit',
                                    }}
                                />
                            </div>

                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingTop: '6px', borderTop: '1px solid #F1F5F9' }}>
                                <label style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontSize: '0.78rem', fontWeight: 700, color: '#334155', cursor: 'pointer' }}>
                                    <input
                                        type="checkbox"
                                        checked={form.activa}
                                        onChange={(e) => setForm(f => ({ ...f, activa: e.target.checked }))}
                                    />
                                    Regla activa (visible en Control de Cirugías)
                                </label>

                                <div style={{ display: 'flex', gap: '8px' }}>
                                    <button
                                        type="button"
                                        disabled={saving}
                                        onClick={() => setModalOpen(false)}
                                        style={{
                                            padding: '9px 14px', borderRadius: '9px',
                                            border: '1px solid #CBD5E1', background: '#FFFFFF',
                                            color: '#475569', fontSize: '0.8rem', fontWeight: 700, cursor: 'pointer',
                                        }}
                                    >
                                        Cancelar
                                    </button>
                                    <button
                                        type="submit"
                                        disabled={saving}
                                        style={{
                                            display: 'inline-flex', alignItems: 'center', gap: '6px',
                                            padding: '9px 18px', borderRadius: '9px', border: 'none',
                                            background: 'linear-gradient(135deg, #0D3B66 0%, #2563EB 100%)',
                                            color: '#FFFFFF', fontSize: '0.8rem', fontWeight: 800, cursor: 'pointer',
                                        }}
                                    >
                                        <Sparkles size={14} /> {saving ? 'Guardando...' : (editingRule ? 'Guardar cambios' : 'Guardar particularidad')}
                                    </button>
                                </div>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Modal confirmación de borrado */}
            {deleteTarget && (
                <div
                    onClick={() => setDeleteTarget(null)}
                    style={{
                        position: 'fixed', inset: 0, zIndex: 10060,
                        background: 'rgba(15, 23, 42, 0.5)', backdropFilter: 'blur(2px)',
                        display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px',
                    }}
                >
                    <div
                        onClick={(e) => e.stopPropagation()}
                        style={{
                            width: '100%', maxWidth: '420px', background: '#FFFFFF',
                            borderRadius: '14px', padding: '20px', boxShadow: '0 20px 50px rgba(15,23,42,0.22)',
                            border: '1px solid #FECACA',
                        }}
                    >
                        <div style={{ fontSize: '0.98rem', fontWeight: 800, color: '#991B1B', marginBottom: '6px' }}>
                            ¿Eliminar esta particularidad?
                        </div>
                        <div style={{ fontSize: '0.8rem', color: '#475569', lineHeight: 1.45, marginBottom: '16px' }}>
                            Se quitará <strong>{deleteTarget.titulo}</strong> ({deleteTarget.obra_social}) y dejará de mostrar el globito de alarma en Control de Cirugías.
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                            <button
                                type="button"
                                onClick={() => setDeleteTarget(null)}
                                style={{
                                    padding: '8px 14px', borderRadius: '8px', border: '1px solid #CBD5E1',
                                    background: '#FFFFFF', color: '#334155', fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer',
                                }}
                            >
                                Cancelar
                            </button>
                            <button
                                type="button"
                                onClick={handleConfirmDelete}
                                style={{
                                    padding: '8px 14px', borderRadius: '8px', border: 'none',
                                    background: '#DC2626', color: '#FFFFFF', fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer',
                                }}
                            >
                                Sí, eliminar
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
