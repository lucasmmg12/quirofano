import { useState, useEffect, useMemo } from 'react';
import {
    Search, Stethoscope, MapPin, Clock, ShieldCheck, DollarSign,
    Calendar, Loader2, Sparkles, Info, X
} from 'lucide-react';
import { portalDataApi } from '../services/portalClient';

const POPULAR_OS = [
    { id: 'todas', label: 'Todas las coberturas' },
    { id: 'osde', label: 'OSDE' },
    { id: 'provincia', label: 'Obra Social Provincia (OSP)' },
    { id: 'swiss', label: 'Swiss Medical' },
    { id: 'damsu', label: 'DAMSU' },
    { id: 'sancor', label: 'SanCor Salud' },
    { id: 'medife', label: 'Medifé' },
    { id: 'galeno', label: 'Galeno' },
    { id: 'jerarquicos', label: 'Jerárquicos' },
    { id: 'boreal', label: 'Boreal' },
    { id: 'particular', label: 'Solo Particular' },
];

export default function PortalDoctorsDirectoryPanel({
    patientObraSocial = '',
    onBookDoctor,
    onAskBeto,
}) {
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [allDoctors, setAllDoctors] = useState([]);
    const [especialidades, setEspecialidades] = useState([]);
    const [disclaimer, setDisclaimer] = useState('');

    const [query, setQuery] = useState('');
    const [especialidad, setEspecialidad] = useState('todas');
    const [obraSocial, setObraSocial] = useState('todas');

    useEffect(() => {
        let cancelled = false;
        setLoading(true);
        setError('');
        portalDataApi.getDoctorsDirectory({})
            .then((res) => {
                if (cancelled) return;
                setAllDoctors(res.doctors || []);
                setEspecialidades(res.especialidades || []);
                setDisclaimer(res.disclaimer || 'Valores y coberturas orientativos sujetos a confirmación en recepción.');
            })
            .catch((err) => {
                if (!cancelled) setError(err.message || 'No se pudo cargar la cartilla médica.');
            })
            .finally(() => {
                if (!cancelled) setLoading(false);
            });
        return () => { cancelled = true; };
    }, []);

    // Re-consultar al backend cuando cambian filtros para traer hasta 120 coincidencias exactas sobre los 569 profesionales
    useEffect(() => {
        const timer = setTimeout(() => {
            if (!query.trim() && especialidad === 'todas' && obraSocial === 'todas') return;
            setLoading(true);
            portalDataApi.getDoctorsDirectory({
                query: query.trim(),
                especialidad: especialidad === 'todas' ? '' : especialidad,
                obraSocial: obraSocial === 'todas' ? '' : obraSocial,
            })
                .then((res) => setAllDoctors(res.doctors || []))
                .catch((err) => setError(err.message || 'Error buscando profesionales.'))
                .finally(() => setLoading(false));
        }, 260);
        return () => clearTimeout(timer);
    }, [query, especialidad, obraSocial]);

    const applyMyObraSocial = () => {
        if (!patientObraSocial) return;
        const low = patientObraSocial.toLowerCase();
        const found = POPULAR_OS.find((o) => o.id !== 'todas' && low.includes(o.id));
        if (found) {
            setObraSocial(found.id);
        } else {
            const cleanWord = patientObraSocial.replace(/^\d+\s*-\s*/, '').split(/\s+/)[0] || '';
            if (cleanWord) setQuery(cleanWord);
        }
    };

    const hasFilters = Boolean(query.trim()) || especialidad !== 'todas' || obraSocial !== 'todas';

    const clearFilters = () => {
        setQuery('');
        setEspecialidad('todas');
        setObraSocial('todas');
        setLoading(true);
        portalDataApi.getDoctorsDirectory({})
            .then((res) => setAllDoctors(res.doctors || []))
            .finally(() => setLoading(false));
    };

    const visibleDoctors = useMemo(() => allDoctors.slice(0, 60), [allDoctors]);

    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {/* Header estilo Apple / Calidad-QOAG */}
            <div style={{
                background: '#FFFFFF',
                border: '1px solid #E2E8F0',
                borderRadius: '16px',
                padding: '18px 20px',
                boxShadow: '0 2px 10px rgba(15, 23, 42, 0.04)',
                display: 'flex',
                flexDirection: 'column',
                gap: '14px',
            }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '10px' }}>
                    <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <Stethoscope size={20} color="#0D3B66" />
                            <h2 style={{ margin: 0, fontSize: '1.12rem', fontWeight: 800, color: '#0F172A', letterSpacing: '-0.02em' }}>
                                Cartilla Médica, Obras Sociales y Aranceles
                            </h2>
                        </div>
                        <p style={{ margin: '4px 0 0', fontSize: '0.8rem', color: '#64748B' }}>
                            Consultá qué obras sociales recibe cada profesional, valores orientativos de consulta particular, adicionales, sedes y horarios.
                        </p>
                    </div>
                    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                        {patientObraSocial && (
                            <button
                                type="button"
                                onClick={applyMyObraSocial}
                                style={{
                                    display: 'inline-flex', alignItems: 'center', gap: '6px',
                                    padding: '7px 12px', borderRadius: '999px',
                                    border: '1px solid #BFDBFE', background: '#EFF6FF', color: '#1E40AF',
                                    fontSize: '0.75rem', fontWeight: 700, cursor: 'pointer',
                                }}
                            >
                                <ShieldCheck size={14} /> Filtrar por mi obra social
                            </button>
                        )}
                        {onAskBeto && (
                            <button
                                type="button"
                                onClick={() => onAskBeto('¿Qué médicos reciben mi obra social y cuánto sale una consulta particular?')}
                                style={{
                                    display: 'inline-flex', alignItems: 'center', gap: '6px',
                                    padding: '7px 12px', borderRadius: '999px',
                                    border: 'none', background: '#0D3B66', color: '#FFFFFF',
                                    fontSize: '0.75rem', fontWeight: 700, cursor: 'pointer',
                                }}
                            >
                                <Sparkles size={13} color="#FDE047" /> Preguntarle a Beto
                            </button>
                        )}
                    </div>
                </div>

                {/* Buscador y Filtros */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '10px' }}>
                    <div style={{ position: 'relative' }}>
                        <Search size={15} color="#94A3B8" style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)' }} />
                        <input
                            type="text"
                            value={query}
                            onChange={(e) => setQuery(e.target.value)}
                            placeholder="Buscar médico, especialidad o práctica..."
                            style={{
                                width: '100%', padding: '10px 12px 10px 36px',
                                borderRadius: '10px', border: '1px solid #CBD5E1',
                                fontSize: '0.84rem', color: '#0F172A', background: '#F8FAFC',
                                boxSizing: 'border-box', outline: 'none',
                            }}
                        />
                    </div>

                    <select
                        value={especialidad}
                        onChange={(e) => setEspecialidad(e.target.value)}
                        style={{
                            width: '100%', padding: '10px 12px', borderRadius: '10px',
                            border: '1px solid #CBD5E1', fontSize: '0.84rem',
                            color: '#0F172A', background: '#FFFFFF',
                        }}
                    >
                        <option value="todas">Todas las especialidades ({especialidades.length})</option>
                        {especialidades.map((e) => (
                            <option key={e} value={e}>{e}</option>
                        ))}
                    </select>

                    <select
                        value={obraSocial}
                        onChange={(e) => setObraSocial(e.target.value)}
                        style={{
                            width: '100%', padding: '10px 12px', borderRadius: '10px',
                            border: '1px solid #CBD5E1', fontSize: '0.84rem',
                            color: '#0F172A', background: '#FFFFFF',
                        }}
                    >
                        {POPULAR_OS.map((os) => (
                            <option key={os.id} value={os.id}>{os.label}</option>
                        ))}
                    </select>
                </div>

                {/* Aviso legal / orientativo + contador */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', fontSize: '0.73rem', color: '#64748B' }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                        <Info size={13} color="#0284C7" />
                        {disclaimer}
                    </span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <span style={{ fontWeight: 700, color: '#334155' }}>
                            {loading ? 'Buscando...' : `${allDoctors.length} profesionales`}
                        </span>
                        {hasFilters && (
                            <button
                                type="button"
                                onClick={clearFilters}
                                style={{
                                    display: 'inline-flex', alignItems: 'center', gap: '3px',
                                    padding: '3px 8px', borderRadius: '999px',
                                    border: '1px solid #CBD5E1', background: '#FFFFFF',
                                    color: '#475569', fontSize: '0.7rem', fontWeight: 700, cursor: 'pointer',
                                }}
                            >
                                <X size={11} /> Limpiar
                            </button>
                        )}
                    </div>
                </div>
            </div>

            {error && (
                <div style={{ padding: '14px 16px', borderRadius: '12px', background: '#FEF2F2', border: '1px solid #FECACA', color: '#991B1B', fontSize: '0.82rem', fontWeight: 600 }}>
                    {error}
                </div>
            )}

            {/* Listado de tarjetas limpias */}
            {loading ? (
                <div style={{ padding: '48px', textAlign: 'center', color: '#64748B' }}>
                    <Loader2 size={26} className="spin" />
                    <div style={{ marginTop: '8px', fontSize: '0.82rem' }}>Consultando cartilla actualizada desde SALUS...</div>
                </div>
            ) : visibleDoctors.length === 0 ? (
                <div style={{
                    background: '#FFFFFF', border: '1px dashed #CBD5E1', borderRadius: '14px',
                    padding: '36px 20px', textAlign: 'center', color: '#64748B',
                }}>
                    <div style={{ fontWeight: 700, color: '#334155', marginBottom: '4px' }}>
                        No encontramos profesionales con ese criterio
                    </div>
                    <div style={{ fontSize: '0.8rem', marginBottom: '12px' }}>
                        Probá limpiando los filtros o consultale directamente a Beto.
                    </div>
                    <button
                        type="button"
                        onClick={clearFilters}
                        style={{ padding: '7px 14px', borderRadius: '8px', border: 'none', background: '#0D3B66', color: '#FFFFFF', fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer' }}
                    >
                        Ver toda la cartilla
                    </button>
                </div>
            ) : (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(310px, 1fr))', gap: '12px' }}>
                    {visibleDoctors.map((doc) => (
                        <div
                            key={doc.id}
                            style={{
                                background: '#FFFFFF',
                                border: '1px solid #E2E8F0',
                                borderRadius: '14px',
                                padding: '15px 16px',
                                display: 'flex',
                                flexDirection: 'column',
                                gap: '10px',
                                boxShadow: '0 1px 4px rgba(15, 23, 42, 0.04)',
                            }}
                        >
                            {/* Cabecera profesional */}
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                                <div style={{ minWidth: 0 }}>
                                    <div style={{ fontSize: '0.92rem', fontWeight: 800, color: '#0F172A', lineHeight: 1.25 }}>
                                        👨‍⚕️ {doc.nombre}
                                    </div>
                                    <div style={{ fontSize: '0.74rem', fontWeight: 700, color: '#0071E3', marginTop: '3px' }}>
                                        {doc.especialidad}
                                    </div>
                                </div>
                                {doc.soloParticular ? (
                                    <span style={{
                                        padding: '3px 8px', borderRadius: '999px', fontSize: '0.67rem', fontWeight: 700,
                                        background: '#FEF3C7', color: '#92400E', border: '1px solid #FDE68A', flexShrink: 0,
                                    }}>
                                        Solo Particular
                                    </span>
                                ) : doc.consultaParticular ? (
                                    <span style={{
                                        padding: '3px 8px', borderRadius: '999px', fontSize: '0.68rem', fontWeight: 800,
                                        background: '#DCFCE7', color: '#166534', border: '1px solid #86EFAC', flexShrink: 0,
                                    }}>
                                        Part. {doc.consultaParticular}
                                    </span>
                                ) : null}
                            </div>

                            {/* Aranceles y Obras Sociales */}
                            {(doc.consultaParticular || doc.adicionalPlus || doc.obrasSociales.length > 0 || (doc.obrasSocialesNoAceptadas?.length > 0) || (doc.practicasList?.length > 0)) && (
                                <div style={{
                                    background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: '12px',
                                    padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: '7px', fontSize: '0.76rem', color: '#334155',
                                }}>
                                    {doc.consultaParticular && (
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                            <DollarSign size={13} color="#059669" style={{ flexShrink: 0 }} />
                                            <span><strong>Consulta particular:</strong> {doc.consultaParticular}</span>
                                        </div>
                                    )}
                                    {doc.adicionalPlus && (
                                        <div style={{ display: 'flex', alignItems: 'flex-start', gap: '6px', lineHeight: 1.4 }}>
                                            <ShieldCheck size={13} color="#0D3B66" style={{ flexShrink: 0, marginTop: '2px' }} />
                                            <span>{doc.adicionalPlus}</span>
                                        </div>
                                    )}
                                    {doc.obrasSociales.length > 0 && (
                                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px', marginTop: '2px' }}>
                                            {doc.obrasSociales
                                                .filter((l) => l !== doc.adicionalPlus)
                                                .slice(0, 5)
                                                .map((os, i) => (
                                                    <span key={i} style={{
                                                        padding: '3px 8px', borderRadius: '999px', fontSize: '0.7rem', fontWeight: 600,
                                                        background: '#EFF6FF', color: '#1E40AF', border: '1px solid #DBEAFE',
                                                    }}>
                                                        ✓ {os}
                                                    </span>
                                                ))}
                                        </div>
                                    )}
                                    {doc.obrasSocialesNoAceptadas?.length > 0 && (
                                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px' }}>
                                            {doc.obrasSocialesNoAceptadas.slice(0, 4).map((os, i) => (
                                                <span key={i} style={{
                                                    padding: '2px 8px', borderRadius: '999px', fontSize: '0.69rem', fontWeight: 600,
                                                    background: '#FEF2F2', color: '#B91C1C', border: '1px solid #FECACA',
                                                }}>
                                                    ✕ No recibe: {os}
                                                </span>
                                            ))}
                                        </div>
                                    )}
                                    {doc.practicasList?.length > 0 && (
                                        <div style={{ borderTop: '1px dashed #E2E8F0', paddingTop: '6px', display: 'flex', flexDirection: 'column', gap: '3px' }}>
                                            <div style={{ fontSize: '0.68rem', fontWeight: 700, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                                                Prácticas y estudios
                                            </div>
                                            {doc.practicasList.slice(0, 3).map((pr, i) => (
                                                <div key={i} style={{ fontSize: '0.74rem', color: '#0F172A' }}>• {pr}</div>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            )}

                            {/* Sede, Horarios y Edades */}
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '0.74rem', color: '#475569' }}>
                                {doc.sedes && (
                                    <div style={{ display: 'flex', alignItems: 'flex-start', gap: '6px' }}>
                                        <MapPin size={13} color="#0D3B66" style={{ flexShrink: 0, marginTop: '2px' }} />
                                        <span style={{ fontWeight: 600, color: '#334155' }}>{doc.sedes}</span>
                                    </div>
                                )}
                                {doc.horariosList?.length > 0 ? (
                                    <div style={{ display: 'flex', alignItems: 'flex-start', gap: '6px' }}>
                                        <Clock size={13} color="#64748B" style={{ flexShrink: 0, marginTop: '4px' }} />
                                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                                            {doc.horariosList.map((h, i) => (
                                                <span key={i} style={{
                                                    padding: '2px 7px', borderRadius: '6px', fontSize: '0.7rem',
                                                    background: '#F1F5F9', color: '#334155', fontWeight: 500,
                                                }}>
                                                    {h}
                                                </span>
                                            ))}
                                        </div>
                                    </div>
                                ) : doc.horarios ? (
                                    <div style={{ display: 'flex', alignItems: 'flex-start', gap: '6px' }}>
                                        <Clock size={13} color="#64748B" style={{ flexShrink: 0, marginTop: '2px' }} />
                                        <span>{doc.horarios}</span>
                                    </div>
                                ) : null}
                                {doc.edadesCondiciones && (
                                    <div style={{
                                        display: 'inline-flex', alignItems: 'center', gap: '5px', alignSelf: 'flex-start',
                                        padding: '3px 9px', borderRadius: '999px', fontSize: '0.71rem', fontWeight: 600,
                                        background: '#F0F9FF', color: '#0369A1', border: '1px solid #BAE6FD', marginTop: '2px',
                                    }}>
                                        ℹ️ {doc.edadesCondiciones}
                                    </div>
                                )}
                                {doc.notasPublicas?.length > 0 && (
                                    <div style={{ fontSize: '0.72rem', color: '#64748B', lineHeight: 1.4 }}>
                                        {doc.notasPublicas[0]}
                                    </div>
                                )}
                            </div>

                            {/* Acciones */}
                            <div style={{ marginTop: 'auto', paddingTop: '6px', borderTop: '1px solid #F1F5F9', display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                                {onBookDoctor && (
                                    <button
                                        type="button"
                                        onClick={() => onBookDoctor(doc)}
                                        style={{
                                            display: 'inline-flex', alignItems: 'center', gap: '5px',
                                            padding: '7px 12px', borderRadius: '8px', border: 'none',
                                            background: '#0D3B66', color: '#FFFFFF',
                                            fontSize: '0.75rem', fontWeight: 700, cursor: 'pointer',
                                        }}
                                    >
                                        <Calendar size={13} /> Sacar Turno
                                    </button>
                                )}
                            </div>
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}
