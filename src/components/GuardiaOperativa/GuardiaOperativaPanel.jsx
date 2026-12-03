import { useState, useEffect, useCallback } from 'react';
import { Activity, BedDouble, ShieldCheck } from 'lucide-react';
import { fetchGarantiasIndex } from '../../services/guardiaOperativaService';
import GuardiaDxiTab from './GuardiaDxiTab';
import InternadoRealTimeTab from './InternadoRealTimeTab';

export default function GuardiaOperativaPanel({ currentUser, addToast, selectedModules = null }) {
    const isCustomRole = currentUser?.rol === 'personalizado' && Array.isArray(selectedModules);
    const hasFullGuardia = !isCustomRole || selectedModules.includes('guardia_operativa');
    const canSeeInternado = hasFullGuardia || selectedModules.includes('guardia_operativa_internado');
    const canSeeDxi = hasFullGuardia || selectedModules.includes('guardia_operativa_dxi');

    const [activeTab, setActiveTab] = useState(() => (canSeeInternado ? 'internado' : 'dxi')); // 'internado' | 'dxi'
    const [garantiasIndex, setGarantiasIndex] = useState({ byAdmision: new Map(), byDni: new Map(), byPaciente: new Map() });

    useEffect(() => {
        if (activeTab === 'internado' && !canSeeInternado && canSeeDxi) setActiveTab('dxi');
        else if (activeTab === 'dxi' && !canSeeDxi && canSeeInternado) setActiveTab('internado');
    }, [activeTab, canSeeInternado, canSeeDxi]);

    const loadGarantias = useCallback(async () => {
        try {
            const idx = await fetchGarantiasIndex();
            setGarantiasIndex(idx);
        } catch (err) {
            console.warn('[GuardiaOperativaPanel] No se pudo cargar índice de garantías:', err.message);
        }
    }, []);

    useEffect(() => {
        loadGarantias();
    }, [loadGarantias]);

    return (
        <div style={{
            padding: '18px 22px 32px',
            background: '#F8FAFC',
            minHeight: '100%',
            fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, sans-serif",
            display: 'flex',
            flexDirection: 'column',
            gap: '16px',
        }}>
            {/* Encabezado Institucional Calidad-QOAG */}
            <div style={{
                background: '#FFFFFF',
                borderRadius: '10px',
                border: '1px solid #E2E8F0',
                padding: '16px 20px',
                boxShadow: '0 1px 3px rgba(15,23,42,0.04)',
                display: 'flex',
                flexWrap: 'wrap',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '14px',
            }}>
                <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <span style={{
                            display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                            width: '34px', height: '34px', borderRadius: '9px',
                            background: '#003B73', color: '#FFFFFF'
                        }}>
                            <Activity size={18} />
                        </span>
                        <div>
                            <h1 style={{ margin: 0, fontSize: '1.18rem', fontWeight: 800, color: '#003B73', lineHeight: 1.2 }}>
                                Guardia Operativa · DxI Sede 2 & Internado en Tiempo Real
                            </h1>
                            <p style={{ margin: '2px 0 0', fontSize: '0.78rem', color: '#64748B' }}>
                                Sanatorio Argentino · Innovación y Transformación Digital
                            </p>
                        </div>
                    </div>
                </div>

                {/* Selector de Bloque */}
                <div style={{ display: 'inline-flex', background: '#F1F5F9', padding: '4px', borderRadius: '10px', border: '1px solid #E2E8F0', gap: '4px' }}>
                    {canSeeInternado && (
                        <button
                            type="button"
                            onClick={() => setActiveTab('internado')}
                            style={{
                                display: 'flex', alignItems: 'center', gap: '7px',
                                padding: '8px 16px', borderRadius: '8px', border: 'none', cursor: 'pointer',
                                fontSize: '0.84rem', fontWeight: 800, transition: 'all 0.15s ease',
                                background: activeTab === 'internado' ? '#003B73' : 'transparent',
                                color: activeTab === 'internado' ? '#FFFFFF' : '#475569',
                                boxShadow: activeTab === 'internado' ? '0 1px 3px rgba(0,59,115,0.25)' : 'none',
                            }}
                        >
                            <BedDouble size={16} />
                            Internado en Tiempo Real
                        </button>
                    )}
                    {canSeeDxi && (
                        <button
                            type="button"
                            onClick={() => setActiveTab('dxi')}
                            style={{
                                display: 'flex', alignItems: 'center', gap: '7px',
                                padding: '8px 16px', borderRadius: '8px', border: 'none', cursor: 'pointer',
                                fontSize: '0.84rem', fontWeight: 800, transition: 'all 0.15s ease',
                                background: activeTab === 'dxi' ? '#003B73' : 'transparent',
                                color: activeTab === 'dxi' ? '#FFFFFF' : '#475569',
                                boxShadow: activeTab === 'dxi' ? '0 1px 3px rgba(0,59,115,0.25)' : 'none',
                            }}
                        >
                            <Activity size={16} />
                            Guardia DxI · Sede 2 (TC · RX · ECO)
                        </button>
                    )}
                </div>
            </div>

            {/* Contenido del Tab Activo */}
            {activeTab === 'internado' ? (
                <InternadoRealTimeTab
                    garantiasIndex={garantiasIndex}
                    onRefreshGarantias={loadGarantias}
                    currentUser={currentUser}
                    addToast={addToast}
                />
            ) : (
                <GuardiaDxiTab
                    garantiasIndex={garantiasIndex}
                    onRefreshGarantias={loadGarantias}
                    currentUser={currentUser}
                    addToast={addToast}
                />
            )}
        </div>
    );
}
