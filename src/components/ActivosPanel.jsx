import { useState, useEffect, useCallback, useMemo } from 'react';
import { 
    Search, Plus, QrCode, Wrench, Shield, CheckCircle, AlertTriangle, 
    X, AlertCircle, RefreshCw, Upload, Image as ImageIcon, MapPin, Pencil, History, Clock, Filter,
    FileText, Download, ExternalLink, ZoomIn, ZoomOut, RotateCw
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { fetchSedes, fetchEquipos, crearEquipo, actualizarEquipo, registrarIntervencion, fetchIntervenciones } from '../services/activosService';

export default function ActivosPanel({ currentUser, addToast }) {
    const [equipos, setEquipos] = useState([]);
    const [sedes, setSedes] = useState([]);
    const [loading, setLoading] = useState(true);
    
    // Filtros
    const [searchTerm, setSearchTerm] = useState('');
    const [filterSede, setFilterSede] = useState('');
    const [filterAlert30Days, setFilterAlert30Days] = useState(false);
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

    // Estadísticas
    const stats = useMemo(() => {
        let total = equipos.length;
        let operativos = 0;
        let mantenimiento = 0;
        let alertas30d = 0;

        equipos.forEach(e => {
            if (e.estado_operativo === 'Operativo' || e.estado_operativo === 'Operativo (Quedó OK)') {
                operativos++;
            } else {
                mantenimiento++;
            }

            const days = getDaysUntilMaintenance(e.proximo_mantenimiento);
            if (days !== null && days <= 30) {
                alertas30d++;
            }
        });

        return { total, operativos, mantenimiento, alertas30d };
    }, [equipos]);

    const filteredEquipos = useMemo(() => {
        return equipos.filter(e => {
            const matchSearch = (e.nombre + ' ' + (e.modelo || '') + ' ' + (e.marca || '')).toLowerCase().includes(searchTerm.toLowerCase());
            const matchSede = filterSede ? e.sede_id === filterSede : true;
            
            let matchAlert = true;
            if (filterAlert30Days) {
                const days = getDaysUntilMaintenance(e.proximo_mantenimiento);
                matchAlert = days !== null && days <= 30;
            }

            return matchSearch && matchSede && matchAlert;
        });
    }, [equipos, searchTerm, filterSede, filterAlert30Days]);

    useEffect(() => {
        setCurrentPage(1);
    }, [searchTerm, filterSede, filterAlert30Days]);

    const paginatedEquipos = useMemo(() => {
        const start = (currentPage - 1) * pageSize;
        return filteredEquipos.slice(start, start + pageSize);
    }, [filteredEquipos, currentPage, pageSize]);

    const getStatusColor = (status) => {
        switch (status) {
            case 'Operativo': return { bg: '#dcfce7', text: '#16a34a' };
            case 'Operativo (Quedó OK)': return { bg: '#dcfce7', text: '#16a34a' };
            case 'Fuera de Servicio': return { bg: '#fee2e2', text: '#dc2626' };
            case 'Fuera de Servicio (Taller)': return { bg: '#fee2e2', text: '#dc2626' };
            case 'En Mantenimiento': return { bg: '#ffedd5', text: '#ea580c' };
            case 'En Revisión': return { bg: '#ffedd5', text: '#ea580c' };
            case 'En Calibración': return { bg: '#e0e7ff', text: '#4f46e5' };
            case 'Baja Definitiva': return { bg: '#94a3b8', text: '#ffffff' }; // Gris oscuro / blanco para baja
            default: return { bg: '#f1f5f9', text: '#64748b' };
        }
    };

    return (
        <div className="content animate-fade-in" style={{ padding: '24px', width: '100%', maxWidth: '100%', margin: 0, fontFamily: "'Inter', sans-serif" }}>
            
            {/* Header & Controls */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '24px', flexWrap: 'wrap', gap: '16px' }}>
                <div>
                    <h2 style={{ margin: '0 0 8px', fontSize: '1.5rem', color: '#1e293b', display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <Shield size={24} color="#3b82f6" /> Inventario de Activos Médicos
                    </h2>
                    <p style={{ margin: 0, color: '#64748b', fontSize: '0.9rem' }}>
                        Gestión de equipamiento, trazabilidad y control de mantenimientos preventivos.
                    </p>
                </div>
                
                <div style={{ display: 'flex', gap: '12px' }}>
                    <button 
                        onClick={() => setShowAltaModal(true)}
                        style={{
                            background: '#2563eb', color: 'white', border: 'none', borderRadius: '8px',
                            padding: '10px 16px', fontSize: '0.9rem', fontWeight: 600,
                            display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer',
                            boxShadow: '0 4px 6px -1px rgba(37, 99, 235, 0.1)'
                        }}
                    >
                        <Plus size={18} /> Nuevo Equipo
                    </button>
                    <button 
                        onClick={loadData}
                        style={{
                            background: 'white', color: '#475569', border: '1px solid #e2e8f0', borderRadius: '8px',
                            padding: '10px 12px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer',
                        }}
                        title="Actualizar"
                    >
                        <RefreshCw size={18} className={loading ? 'spin' : ''} />
                    </button>
                </div>
            </div>

            {/* Tarjetas de Estadísticas e Alertas */}
            <div style={{ 
                display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', 
                gap: '16px', marginBottom: '24px' 
            }}>
                <div style={{ background: 'white', padding: '16px 20px', borderRadius: '12px', border: '1px solid #e2e8f0', boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}>
                    <span style={{ fontSize: '0.8rem', color: '#64748b', fontWeight: 600 }}>Total Equipos</span>
                    <div style={{ fontSize: '1.6rem', fontWeight: 800, color: '#0f172a', marginTop: '4px' }}>{stats.total}</div>
                </div>

                <div style={{ background: 'white', padding: '16px 20px', borderRadius: '12px', border: '1px solid #e2e8f0', boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}>
                    <span style={{ fontSize: '0.8rem', color: '#16a34a', fontWeight: 600 }}>Operativos</span>
                    <div style={{ fontSize: '1.6rem', fontWeight: 800, color: '#15803d', marginTop: '4px' }}>{stats.operativos}</div>
                </div>

                <div style={{ background: 'white', padding: '16px 20px', borderRadius: '12px', border: '1px solid #e2e8f0', boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}>
                    <span style={{ fontSize: '0.8rem', color: '#ea580c', fontWeight: 600 }}>En Revisión / Taller</span>
                    <div style={{ fontSize: '1.6rem', fontWeight: 800, color: '#c2410c', marginTop: '4px' }}>{stats.mantenimiento}</div>
                </div>

                {/* Tarjeta Alerta Mantenimiento a 30 Días */}
                <div 
                    onClick={() => setFilterAlert30Days(!filterAlert30Days)}
                    style={{ 
                        background: filterAlert30Days ? '#fff7ed' : 'white', 
                        padding: '16px 20px', borderRadius: '12px', 
                        border: filterAlert30Days ? '2px solid #fdba74' : '1px solid #e2e8f0', 
                        boxShadow: '0 1px 3px rgba(0,0,0,0.05)',
                        cursor: 'pointer', transition: 'all 0.2s'
                    }}
                >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span style={{ fontSize: '0.8rem', color: '#c2410c', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <Clock size={16} color="#ea580c" /> Vencimiento 30 Días
                        </span>
                        {stats.alertas30d > 0 && (
                            <span style={{ background: '#ea580c', color: 'white', fontSize: '0.75rem', fontWeight: 800, padding: '2px 8px', borderRadius: '10px' }}>
                                !
                            </span>
                        )}
                    </div>
                    <div style={{ fontSize: '1.6rem', fontWeight: 800, color: '#9a3412', marginTop: '4px' }}>
                        {stats.alertas30d} {stats.alertas30d === 1 ? 'equipo' : 'equipos'}
                    </div>
                </div>
            </div>

            {/* Banner recordatorio de filtro de alertas activo */}
            {filterAlert30Days && (
                <div style={{ background: '#fff7ed', border: '1px solid #fdba74', color: '#c2410c', padding: '12px 16px', borderRadius: '10px', marginBottom: '20px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.9rem', fontWeight: 600 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <AlertTriangle size={18} /> Mostrando únicamente equipos con mantenimiento vencido o con vencimiento en los próximos 30 días.
                    </div>
                    <button 
                        onClick={() => setFilterAlert30Days(false)} 
                        style={{ background: 'none', border: 'none', color: '#9a3412', fontWeight: 700, cursor: 'pointer', textDecoration: 'underline' }}
                    >
                        Quitar filtro
                    </button>
                </div>
            )}

            {/* Filters */}
            <div style={{ 
                display: 'flex', flexWrap: 'wrap', gap: '16px', marginBottom: '24px', background: 'white', 
                padding: '16px', borderRadius: '12px', border: '1px solid #e2e8f0' 
            }}>
                <div style={{ flex: 1, position: 'relative' }}>
                    <Search size={18} style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: '#94a3b8' }} />
                    <input 
                        type="text" 
                        placeholder="Buscar por nombre, marca o modelo..."
                        value={searchTerm}
                        onChange={e => setSearchTerm(e.target.value)}
                        style={{
                            width: '100%', padding: '10px 12px 10px 38px', borderRadius: '8px',
                            border: '1px solid #cbd5e1', fontSize: '0.9rem', outline: 'none'
                        }}
                    />
                </div>
                <select 
                    value={filterSede} 
                    onChange={e => setFilterSede(e.target.value)}
                    style={{
                        padding: '10px 16px', borderRadius: '8px', border: '1px solid #cbd5e1', 
                        fontSize: '0.9rem', outline: 'none', background: 'white', minWidth: '180px'
                    }}
                >
                    <option value="">Todas las Sedes</option>
                    {sedes.map(s => <option key={s.id} value={s.id}>{s.nombre}</option>)}
                </select>

                <button
                    onClick={() => setFilterAlert30Days(!filterAlert30Days)}
                    style={{
                        padding: '10px 16px', borderRadius: '8px',
                        border: filterAlert30Days ? '2px solid #ea580c' : '1px solid #cbd5e1',
                        background: filterAlert30Days ? '#fff7ed' : 'white',
                        color: filterAlert30Days ? '#c2410c' : '#475569',
                        fontWeight: 600, fontSize: '0.85rem', cursor: 'pointer',
                        display: 'flex', alignItems: 'center', gap: '6px'
                    }}
                >
                    <Clock size={16} /> Ver Vencimientos (30 días)
                </button>
            </div>

            {/* Grid de Equipos */}
            {loading ? (
                <div style={{ textAlign: 'center', padding: '40px', color: '#64748b' }}>Cargando equipos...</div>
            ) : filteredEquipos.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '60px', background: 'white', borderRadius: '12px', border: '1px dashed #cbd5e1' }}>
                    <AlertCircle size={48} color="#cbd5e1" style={{ marginBottom: '16px' }} />
                    <h3 style={{ margin: '0 0 8px', color: '#475569' }}>No se encontraron equipos</h3>
                    <p style={{ margin: 0, color: '#94a3b8' }}>Ajusta los filtros o da de alta un nuevo activo.</p>
                </div>
            ) : (
                <div style={{ 
                    display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 280px), 1fr))', 
                    gap: '20px' 
                }}>
                    {paginatedEquipos.map((equipo, index) => {
                        const colors = getStatusColor(equipo.estado_operativo);
                        const cardBg = index % 2 === 0 ? 'white' : '#f0f9ff';
                        const days = getDaysUntilMaintenance(equipo.proximo_mantenimiento);

                        return (
                            <div key={equipo.id} style={{ 
                                background: cardBg, borderRadius: '16px', border: '1px solid #e2e8f0',
                                boxShadow: '0 4px 6px -1px rgba(0,0,0,0.05)', overflow: 'hidden',
                                display: 'flex', flexDirection: 'column',
                                transition: 'box-shadow 0.2s'
                            }}>
                                <div style={{ padding: '20px', borderBottom: '1px solid #f1f5f9', flex: 1 }}>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '12px' }}>
                                        <span style={{ 
                                            background: colors.bg, color: colors.text, 
                                            padding: '4px 10px', borderRadius: '20px', 
                                            fontSize: '0.75rem', fontWeight: 700 
                                        }}>
                                            {equipo.estado_operativo}
                                        </span>
                                        <span style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '0.75rem', color: '#64748b', fontWeight: 600 }}>
                                            <MapPin size={12} /> {equipo.activos_sedes?.nombre || 'Sede desc.'}
                                        </span>
                                    </div>

                                    <h3 style={{ margin: '0 0 4px', fontSize: '1.1rem', color: '#1e293b' }}>{equipo.nombre}</h3>
                                    <p style={{ margin: '0 0 12px', fontSize: '0.85rem', color: '#64748b' }}>
                                        {equipo.marca} {equipo.modelo ? `- ${equipo.modelo}` : ''}
                                    </p>

                                    {/* Tag de Alerta de Próximo Mantenimiento */}
                                    {days !== null && (
                                        <div style={{ 
                                            display: 'inline-flex', alignItems: 'center', gap: '6px',
                                            padding: '4px 10px', borderRadius: '8px', fontSize: '0.75rem', fontWeight: 700,
                                            background: days < 0 ? '#fef2f2' : days <= 30 ? '#fff7ed' : '#f0fdf4',
                                            color: days < 0 ? '#dc2626' : days <= 30 ? '#ea580c' : '#16a34a',
                                            border: `1px solid ${days < 0 ? '#fca5a5' : days <= 30 ? '#fdba74' : '#86efac'}`
                                        }}>
                                            <Clock size={12} />
                                            {days < 0 
                                                ? `Vencido hace ${Math.abs(days)}d (${new Date(equipo.proximo_mantenimiento + 'T00:00:00').toLocaleDateString('es-AR')})` 
                                                : days <= 30 
                                                    ? `Próx: ${days}d (${new Date(equipo.proximo_mantenimiento + 'T00:00:00').toLocaleDateString('es-AR')})`
                                                    : `Próx: ${new Date(equipo.proximo_mantenimiento + 'T00:00:00').toLocaleDateString('es-AR')}`
                                            }
                                        </div>
                                    )}
                                </div>

                                <div style={{ background: '#f8fafc', padding: '12px 20px', display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                                    <button 
                                        onClick={() => setShowHistorialModal(equipo)}
                                        style={{ 
                                            background: 'white', border: '1px solid #cbd5e1', 
                                            borderRadius: '6px', padding: '8px 12px', fontSize: '0.8rem', fontWeight: 600,
                                            color: '#0ea5e9', display: 'flex', alignItems: 'center', gap: '6px',
                                            cursor: 'pointer'
                                        }}
                                        title="Ver historial de intervenciones"
                                    >
                                        <History size={16} /> Historial
                                    </button>
                                    <button 
                                        onClick={() => setShowIntervencionModal(equipo)}
                                        style={{ 
                                            flex: 1, background: 'white', border: '1px solid #cbd5e1', 
                                            borderRadius: '6px', padding: '8px', fontSize: '0.8rem', fontWeight: 600,
                                            color: '#334155', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px',
                                            cursor: 'pointer'
                                        }}
                                    >
                                        <Wrench size={14} /> Intervención
                                    </button>
                                    <button 
                                        onClick={() => setShowQRModal(equipo)}
                                        style={{ 
                                            background: 'white', border: '1px solid #cbd5e1', 
                                            borderRadius: '6px', padding: '8px 12px', fontSize: '0.8rem', fontWeight: 600,
                                            color: '#0284c7', display: 'flex', alignItems: 'center', gap: '6px',
                                            cursor: 'pointer'
                                        }}
                                        title="Generar etiqueta QR"
                                    >
                                        <QrCode size={16} /> QR
                                    </button>
                                    <button 
                                        onClick={() => setEditEquipo(equipo)}
                                        style={{ 
                                            background: 'white', border: '1px solid #cbd5e1', 
                                            borderRadius: '6px', padding: '8px 12px', fontSize: '0.8rem', fontWeight: 600,
                                            color: '#64748b', display: 'flex', alignItems: 'center', gap: '6px',
                                            cursor: 'pointer'
                                        }}
                                        title="Editar equipo"
                                    >
                                        <Pencil size={16} />
                                    </button>
                                </div>
                            </div>
                        );
                    })}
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
                <HistorialModal equipo={showHistorialModal} onClose={() => setShowHistorialModal(null)} />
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

    const inputStyle = {
        width: '100%', padding: '10px', borderRadius: '8px', border: '1px solid #cbd5e1', 
        fontSize: '0.9rem', marginBottom: '16px', outline: 'none', boxSizing: 'border-box'
    };

    return (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.5)', zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <div style={{ background: 'white', borderRadius: '16px', width: '100%', maxWidth: '500px', padding: '24px', boxShadow: '0 20px 25px -5px rgba(0,0,0,0.1)' }} className="animate-fade-in">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
                    <h3 style={{ margin: 0, fontSize: '1.2rem', color: '#1e293b' }}>{equipoToEdit ? 'Editar Equipo' : 'Alta de Nuevo Equipo'}</h3>
                    <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#64748b' }}><X size={20} /></button>
                </div>
                
                <form onSubmit={handleSubmit}>
                    <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, color: '#475569', marginBottom: '6px' }}>Sede de Asignación *</label>
                    <select required style={inputStyle} value={form.sede_id} onChange={e => setForm({...form, sede_id: e.target.value})}>
                        <option value="">Seleccione una sede...</option>
                        {sedes.map(s => <option key={s.id} value={s.id}>{s.nombre}</option>)}
                    </select>

                    <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, color: '#475569', marginBottom: '6px' }}>Nombre del Equipo *</label>
                    <input required type="text" placeholder="Ej. Cabina de Seguridad Biológica" style={inputStyle} value={form.nombre} onChange={e => setForm({...form, nombre: e.target.value})} />

                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px' }}>
                        <div style={{ flex: '1 1 200px' }}>
                            <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, color: '#475569', marginBottom: '6px' }}>Marca</label>
                            <input type="text" placeholder="Ej. Biobase" style={inputStyle} value={form.marca} onChange={e => setForm({...form, marca: e.target.value})} />
                        </div>
                        <div style={{ flex: '1 1 200px' }}>
                            <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, color: '#475569', marginBottom: '6px' }}>Modelo</label>
                            <input type="text" placeholder="Ej. BSC-1300IIA2-x" style={inputStyle} value={form.modelo} onChange={e => setForm({...form, modelo: e.target.value})} />
                        </div>
                    </div>

                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px' }}>
                        <div style={{ flex: '1 1 200px' }}>
                            <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, color: '#475569', marginBottom: '6px' }}>Estado Inicial *</label>
                            <select required style={inputStyle} value={form.estado_operativo} onChange={e => setForm({...form, estado_operativo: e.target.value})}>
                                <option value="Operativo">Operativo</option>
                                <option value="En Revisión">En Revisión</option>
                                <option value="Fuera de Servicio (Taller)">Fuera de Servicio (Taller)</option>
                                <option value="Baja Definitiva">Baja Definitiva</option>
                            </select>
                        </div>
                        <div style={{ flex: '1 1 200px' }}>
                            <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, color: '#475569', marginBottom: '6px' }}>Próx. Mantenimiento</label>
                            <input type="date" style={inputStyle} value={form.proximo_mantenimiento} onChange={e => setForm({...form, proximo_mantenimiento: e.target.value})} />
                        </div>
                    </div>

                    <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, color: '#475569', marginBottom: '6px' }}>Observaciones</label>
                    <textarea rows={3} style={{...inputStyle, resize: 'none'}} value={form.observaciones} onChange={e => setForm({...form, observaciones: e.target.value})} />

                    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px', marginTop: '24px' }}>
                        <button type="button" onClick={onClose} style={{ padding: '10px 16px', borderRadius: '8px', background: '#f1f5f9', color: '#475569', border: 'none', fontWeight: 600, cursor: 'pointer' }}>
                            Cancelar
                        </button>
                        <button type="submit" disabled={saving} style={{ padding: '10px 16px', borderRadius: '8px', background: '#0ea5e9', color: 'white', border: 'none', fontWeight: 600, cursor: 'pointer', opacity: saving ? 0.7 : 1 }}>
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
                            <select required style={inputStyle} value={form.tipo_tarea} onChange={e => setForm({...form, tipo_tarea: e.target.value})}>
                                <option value="Mantenimiento Preventivo">Mantenimiento Preventivo</option>
                                <option value="Mantenimiento Correctivo">Mantenimiento Correctivo</option>
                                <option value="Calibración">Calibración</option>
                                <option value="Auditoría / Inspección">Auditoría / Inspección</option>
                            </select>
                        </div>
                        <div style={{ flex: '1 1 200px' }}>
                            <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, color: '#475569', marginBottom: '6px' }}>Estado Final *</label>
                            <select required style={inputStyle} value={form.estado_post} onChange={e => setForm({...form, estado_post: e.target.value})}>
                                <option value="Operativo">Operativo (Quedó OK)</option>
                                <option value="En Revisión">En Revisión (En progreso)</option>
                                <option value="Fuera de Servicio (Taller)">Fuera de Servicio (Taller)</option>
                                <option value="Baja Definitiva">Baja Definitiva (Retirado)</option>
                            </select>
                        </div>
                    </div>

                    <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, color: '#475569', marginBottom: '6px' }}>Responsable / Técnico *</label>
                    <input required type="text" style={inputStyle} value={form.responsable} onChange={e => setForm({...form, responsable: e.target.value})} />

                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px' }}>
                        <div style={{ flex: '1 1 200px' }}>
                            <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, color: '#475569', marginBottom: '6px' }}>Fecha Actual *</label>
                            <input required type="date" style={inputStyle} value={form.fecha_intervencion} onChange={e => setForm({...form, fecha_intervencion: e.target.value})} />
                        </div>
                        <div style={{ flex: '1 1 200px' }}>
                            <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, color: '#475569', marginBottom: '6px' }}>Próx. Mantenimiento</label>
                            <input type="date" style={inputStyle} value={form.proximo_mantenimiento} onChange={e => setForm({...form, proximo_mantenimiento: e.target.value})} />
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
                    <textarea rows={2} style={{...inputStyle, resize: 'none'}} value={form.notas} onChange={e => setForm({...form, notas: e.target.value})} />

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

function HistorialModal({ equipo, onClose }) {
    const [historial, setHistorial] = useState([]);
    const [loading, setLoading] = useState(true);
    const [activeAttachment, setActiveAttachment] = useState(null); // { url, title, subtitle, kind }
    const [imgZoom, setImgZoom] = useState(1);
    const [imgRotate, setImgRotate] = useState(0);

    useEffect(() => {
        const fetchHistory = async () => {
            try {
                const data = await fetchIntervenciones(equipo.id);
                setHistorial(data || []);
            } catch (err) {
                console.error(err);
            } finally {
                setLoading(false);
            }
        };
        fetchHistory();
    }, [equipo.id]);

    useEffect(() => {
        const onKeyDown = (e) => {
            if (e.key === 'Escape') {
                if (activeAttachment) setActiveAttachment(null);
                else onClose?.();
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [activeAttachment, onClose]);

    const openAttachmentViewer = (item) => {
        const fechaStr = item.fecha_intervencion
            ? new Date(item.fecha_intervencion + 'T00:00:00').toLocaleDateString('es-AR')
            : '';
        setImgZoom(1);
        setImgRotate(0);
        setActiveAttachment({
            url: item.doc_url,
            title: `${item.tipo_tarea || 'Registro Adjunto'} · ${equipo.nombre}`,
            subtitle: [fechaStr, item.responsable ? `Técnico: ${item.responsable}` : null, item.notas || null]
                .filter(Boolean)
                .join(' · '),
            kind: detectAttachmentKind(item.doc_url)
        });
    };

    return (
        <div
            onClick={(e) => { if (e.target === e.currentTarget) onClose?.(); }}
            style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(15,23,42,0.52)', backdropFilter: 'blur(2px)', zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}
        >
            <div style={{ background: 'white', borderRadius: '16px', width: '92%', maxWidth: '640px', maxHeight: '90vh', display: 'flex', flexDirection: 'column', padding: '24px', boxShadow: '0 20px 25px -5px rgba(0,0,0,0.14)' }} className="animate-fade-in">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
                    <div>
                        <h3 style={{ margin: 0, fontSize: '1.2rem', color: '#0D3B66', fontWeight: 800 }}>Historial del Equipo</h3>
                        <p style={{ margin: '2px 0 0', fontSize: '0.88rem', color: '#64748b' }}>{equipo.nombre} ({equipo.marca})</p>
                    </div>
                    <button onClick={onClose} style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '8px', width: '32px', height: '32px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: '#64748b' }}><X size={18} /></button>
                </div>
                
                <div style={{ flex: 1, overflowY: 'auto', paddingRight: '4px' }}>
                    {loading ? (
                        <div style={{ textAlign: 'center', padding: '40px', color: '#64748b' }}>Cargando historial...</div>
                    ) : historial.length === 0 ? (
                        <div style={{ textAlign: 'center', padding: '40px', background: '#f8fafc', borderRadius: '8px', border: '1px dashed #cbd5e1' }}>
                            <p style={{ margin: 0, color: '#64748b' }}>No hay registros de mantenimiento para este equipo.</p>
                        </div>
                    ) : (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                            {historial.map(item => {
                                const isPdf = detectAttachmentKind(item.doc_url) === 'pdf';
                                return (
                                    <div key={item.id} style={{ border: '1px solid #e2e8f0', borderRadius: '10px', padding: '16px', background: 'white' }}>
                                        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '8px', gap: '8px' }}>
                                            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' }}>
                                                <span style={{ fontSize: '0.8rem', fontWeight: 700, color: '#0284c7', background: '#e0f2fe', padding: '4px 9px', borderRadius: '6px' }}>{item.tipo_tarea}</span>
                                                <span style={{ fontSize: '0.8rem', fontWeight: 600, color: '#64748b' }}>{new Date(item.fecha_intervencion + 'T00:00:00').toLocaleDateString('es-AR')}</span>
                                            </div>
                                            {item.estado_post && (
                                                <span style={{ fontSize: '0.75rem', fontWeight: 600, color: '#475569', background: '#f1f5f9', padding: '4px 8px', borderRadius: '6px' }}>Estado: {item.estado_post}</span>
                                            )}
                                        </div>
                                        <p style={{ margin: '0 0 8px', fontSize: '0.9rem', color: '#1e293b' }}><strong>Técnico:</strong> {item.responsable}</p>
                                        {item.notas && <p style={{ margin: '0 0 12px', fontSize: '0.9rem', color: '#475569', background: '#f8fafc', padding: '8px 10px', borderRadius: '6px' }}>{item.notas}</p>}
                                        {item.doc_url && (
                                            <button
                                                type="button"
                                                onClick={() => openAttachmentViewer(item)}
                                                style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '0.84rem', color: '#0D3B66', fontWeight: 700, border: '1px solid #bae6fd', padding: '7px 13px', borderRadius: '8px', background: '#f0f9ff', cursor: 'pointer', transition: 'all 0.15s' }}
                                            >
                                                {isPdf ? <FileText size={14} color="#0284c7" /> : <ImageIcon size={14} color="#0284c7" />}
                                                Ver Registro Adjunto
                                            </button>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                    )}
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
