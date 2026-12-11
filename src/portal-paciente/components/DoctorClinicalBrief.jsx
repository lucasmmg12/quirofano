import { useState, useEffect } from 'react';
import {
    ShieldAlert, Pill, Scissors, FileText, Download, Code2,
    Clock, HeartPulse, User, AlertTriangle, CheckCircle2,
} from 'lucide-react';
import { portalDataApi } from '../services/portalClient';
import { downloadClinicalSummaryPdf, downloadFhirIpsJson } from '../utils/portalPdfExporter';

/**
 * DoctorClinicalBrief — Modo Médico (Ficha Clínica en 10 segundos)
 * Accesible mediante QR / enlace efímero (/portal/medico/:token).
 * Diseñado para lectura ultra rápida en consultorio o guardia + Exportación PDF y HL7 FHIR R4 (IPS).
 */
export default function DoctorClinicalBrief({ shareToken }) {
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [data, setData] = useState(null);
    const [exportingFhir, setExportingFhir] = useState(false);

    useEffect(() => {
        let mounted = true;
        portalDataApi.getDoctorBrief(shareToken)
            .then((res) => { if (mounted) setData(res); })
            .catch((err) => { if (mounted) setError(err.message || 'Acceso expirado o revocado.'); })
            .finally(() => { if (mounted) setLoading(false); });
        return () => { mounted = false; };
    }, [shareToken]);

    const handleExportFhir = async () => {
        setExportingFhir(true);
        try {
            const res = await portalDataApi.getDoctorBriefFhir(shareToken);
            if (res?.fhirBundle) {
                downloadFhirIpsJson(res.fhirBundle, data?.profile?.dni);
            }
        } catch (err) {
            alert(err.message || 'No se pudo exportar el bundle FHIR R4.');
        } finally {
            setExportingFhir(false);
        }
    };

    if (loading) {
        return (
            <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#F8FAFC', color: '#0D3B66', fontWeight: 700 }}>
                Cargando ficha clínica autorizada...
            </div>
        );
    }

    if (error || !data) {
        return (
            <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#F8FAFC', padding: '20px' }}>
                <div style={{ maxWidth: '420px', background: '#FFFFFF', borderRadius: '18px', padding: '28px', textAlign: 'center', border: '1px solid #FECACA', boxShadow: '0 12px 32px rgba(15,23,42,0.08)' }}>
                    <AlertTriangle size={38} color="#DC2626" style={{ marginBottom: '12px' }} />
                    <h2 style={{ margin: '0 0 8px', fontSize: '1.1rem', fontWeight: 800, color: '#0F172A' }}>Acceso clínico no disponible</h2>
                    <p style={{ margin: 0, fontSize: '0.84rem', color: '#475569', lineHeight: 1.5 }}>
                        {error || 'Este código QR expiró o fue revocado por el paciente.'}
                    </p>
                </div>
            </div>
        );
    }

    const { profile, clinical, expiresAt, allowFhirExport } = data;

    return (
        <div style={{
            minHeight: '100vh',
            background: '#F5F5F7',
            padding: '24px 20px 40px',
            fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Display', 'SF Pro Text', 'Inter', system-ui, sans-serif",
            WebkitFontSmoothing: 'antialiased',
        }}>
            <div style={{ maxWidth: '960px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '18px' }}>
                {/* Cabecera Clínica estilo Apple Medical ID */}
                <div style={{
                    background: '#FFFFFF',
                    borderRadius: '22px',
                    border: '1px solid rgba(0, 0, 0, 0.06)',
                    overflow: 'hidden',
                    boxShadow: '0 1px 3px rgba(0, 0, 0, 0.03), 0 12px 32px rgba(15, 23, 42, 0.05)',
                }}>
                    <div style={{ height: '4px', background: 'linear-gradient(90deg, #0A2540 0%, #0071E3 60%, #38BDF8 100%)' }} />
                    <div style={{ padding: '20px 24px', display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '14px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                            <div style={{
                                width: '48px', height: '48px', borderRadius: '13px',
                                background: '#EFF6FF', border: '1px solid #BFDBFE',
                                display: 'flex', alignItems: 'center', justifyContent: 'center',
                            }}>
                                <HeartPulse size={25} color="#0D3B66" />
                            </div>
                            <div>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                    <span style={{ fontSize: '0.68rem', fontWeight: 800, padding: '2px 8px', borderRadius: '999px', background: '#0D3B66', color: '#FFFFFF', textTransform: 'uppercase' }}>
                                        Modo Médico · Lectura Rápida
                                    </span>
                                    <span style={{ fontSize: '0.7rem', fontWeight: 700, color: '#059669', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                                        <Clock size={12} /> Válido hasta {new Date(expiresAt).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })}
                                    </span>
                                </div>
                                <h1 style={{ margin: '4px 0 0', fontSize: '1.35rem', fontWeight: 800, color: '#0F172A' }}>
                                    {profile.nombre}
                                </h1>
                                <div style={{ fontSize: '0.8rem', color: '#475569', marginTop: '2px' }}>
                                    DNI <strong>{profile.dni}</strong> · NHC <strong>{profile.nhc || '—'}</strong> · Cobertura: <strong>{profile.obraSocial}</strong>
                                    {profile.grupoSanguineo && <> · Grupo: <strong style={{ color: '#DC2626' }}>{profile.grupoSanguineo}</strong></>}
                                </div>
                            </div>
                        </div>

                        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                            <button
                                type="button"
                                onClick={() => downloadClinicalSummaryPdf(profile, clinical)}
                                style={{
                                    display: 'inline-flex', alignItems: 'center', gap: '6px',
                                    padding: '9px 14px', borderRadius: '10px', border: 'none',
                                    background: '#0D3B66', color: '#FFFFFF', fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer',
                                }}
                            >
                                <Download size={15} /> Resumen PDF
                            </button>
                            {allowFhirExport && (
                                <button
                                    type="button"
                                    disabled={exportingFhir}
                                    onClick={handleExportFhir}
                                    style={{
                                        display: 'inline-flex', alignItems: 'center', gap: '6px',
                                        padding: '9px 14px', borderRadius: '10px',
                                        border: '1.5px solid #2563EB', background: '#EFF6FF',
                                        color: '#1E40AF', fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer',
                                    }}
                                >
                                    <Code2 size={15} /> {exportingFhir ? 'Exportando...' : 'HL7 FHIR R4 (IPS)'}
                                </button>
                            )}
                        </div>
                    </div>
                </div>

                {/* Banda Roja de Alergias Críticas */}
                <div style={{
                    background: profile.alergias ? '#FEF2F2' : '#ECFDF5',
                    border: profile.alergias ? '1.5px solid #FCA5A5' : '1px solid #A7F3D0',
                    borderRadius: '14px',
                    padding: '14px 18px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '12px',
                }}>
                    {profile.alergias ? <ShieldAlert size={24} color="#DC2626" style={{ flexShrink: 0 }} /> : <CheckCircle2 size={22} color="#059669" style={{ flexShrink: 0 }} />}
                    <div>
                        <div style={{ fontSize: '0.72rem', fontWeight: 800, textTransform: 'uppercase', color: profile.alergias ? '#B91C1C' : '#047857' }}>
                            Alergias e Intolerancias Críticas
                        </div>
                        <div style={{ fontSize: '0.92rem', fontWeight: 700, color: '#0F172A', marginTop: '2px' }}>
                            {profile.alergias || 'Sin alergias críticas declaradas por el paciente.'}
                        </div>
                    </div>
                </div>

                {/* Grid Clínico 2 Columnas */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '16px' }}>
                    {/* Medicación Activa */}
                    <div style={{ background: '#FFFFFF', borderRadius: '16px', border: '1px solid #E2E8F0', padding: '18px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 800, color: '#0D3B66', fontSize: '0.92rem', marginBottom: '10px' }}>
                            <Pill size={18} color="#2563EB" /> Medicación y Tratamientos Activos
                        </div>
                        <div style={{ fontSize: '0.84rem', color: '#334155', lineHeight: 1.55, whiteSpace: 'pre-line' }}>
                            {profile.medicacion || 'Sin medicación habitual declarada.'}
                        </div>
                    </div>

                    {/* Cirugías Previas */}
                    <div style={{ background: '#FFFFFF', borderRadius: '16px', border: '1px solid #E2E8F0', padding: '18px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 800, color: '#0D3B66', fontSize: '0.92rem', marginBottom: '10px' }}>
                            <Scissors size={18} color="#0D9488" /> Cirugías Previas ({clinical.cirugias?.length || 0})
                        </div>
                        {(!clinical.cirugias || clinical.cirugias.length === 0) ? (
                            <div style={{ fontSize: '0.82rem', color: '#94A3B8' }}>Sin cirugías registradas en el Sanatorio.</div>
                        ) : (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                                {clinical.cirugias.slice(0, 6).map((c) => (
                                    <div key={c.id} style={{ padding: '8px 10px', borderRadius: '9px', background: '#F8FAFC', border: '1px solid #E2E8F0' }}>
                                        <div style={{ fontSize: '0.8rem', fontWeight: 800, color: '#0F172A' }}>{c.descripcion || c.modulo}</div>
                                        <div style={{ fontSize: '0.72rem', color: '#64748B', marginTop: '2px' }}>{c.fecha_cirugia || '—'} · Dr/a. {c.medico || '—'}</div>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>

                    {/* Internaciones / Altas */}
                    <div style={{ background: '#FFFFFF', borderRadius: '16px', border: '1px solid #E2E8F0', padding: '18px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 800, color: '#0D3B66', fontSize: '0.92rem', marginBottom: '10px' }}>
                            <User size={18} color="#4F46E5" /> Internaciones Recientes ({clinical.internaciones?.length || 0})
                        </div>
                        {(!clinical.internaciones || clinical.internaciones.length === 0) ? (
                            <div style={{ fontSize: '0.82rem', color: '#94A3B8' }}>Sin internaciones registradas.</div>
                        ) : (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                                {clinical.internaciones.slice(0, 6).map((a) => (
                                    <div key={a.id} style={{ padding: '8px 10px', borderRadius: '9px', background: '#F8FAFC', border: '1px solid #E2E8F0' }}>
                                        <div style={{ fontSize: '0.8rem', fontWeight: 800, color: '#0F172A' }}>{a.proceso || a.especialidad || 'Internación'}</div>
                                        <div style={{ fontSize: '0.72rem', color: '#64748B', marginTop: '2px' }}>Ingreso {a.fecha_ingreso || '—'} · Alta {a.fecha_alta || '—'} · {a.doctor || '—'}</div>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>

                    {/* Estudios DxI */}
                    <div style={{ background: '#FFFFFF', borderRadius: '16px', border: '1px solid #E2E8F0', padding: '18px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 800, color: '#0D3B66', fontSize: '0.92rem', marginBottom: '10px' }}>
                            <FileText size={18} color="#D97706" /> Diagnóstico por Imágenes ({clinical.estudiosDxi?.length || 0})
                        </div>
                        {(!clinical.estudiosDxi || clinical.estudiosDxi.length === 0) ? (
                            <div style={{ fontSize: '0.82rem', color: '#94A3B8' }}>Sin estudios de imágenes registrados.</div>
                        ) : (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                                {clinical.estudiosDxi.slice(0, 6).map((e) => (
                                    <div key={e.id} style={{ padding: '8px 10px', borderRadius: '9px', background: '#F8FAFC', border: '1px solid #E2E8F0' }}>
                                        <div style={{ fontSize: '0.8rem', fontWeight: 800, color: '#0F172A' }}>{e.modalidad} — {e.estudio}</div>
                                        <div style={{ fontSize: '0.72rem', color: '#64748B', marginTop: '2px' }}>{e.fecha_estudio || '—'} · {e.sede || 'Sanatorio Argentino'}</div>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                    {/* Evoluciones Clínicas SALUS */}
                    {clinical.evoluciones && clinical.evoluciones.length > 0 && (
                        <div style={{ background: '#FFFFFF', borderRadius: '16px', border: '1px solid #BFDBFE', padding: '18px', gridColumn: '1 / -1' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 800, color: '#0D3B66', fontSize: '0.92rem', marginBottom: '12px' }}>
                                <FileText size={18} color="#2563EB" /> Evoluciones Clínicas SALUS ({clinical.evoluciones.length})
                            </div>
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '10px' }}>
                                {clinical.evoluciones.slice(0, 10).map((ev, idx) => (
                                    <div key={ev.id || idx} style={{ padding: '10px 12px', borderRadius: '10px', background: '#F8FAFC', border: '1px solid #E2E8F0' }}>
                                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
                                            <span style={{ fontSize: '0.78rem', fontWeight: 800, color: '#0D3B66' }}>
                                                {ev.protocolo || 'Evolución'}{ev.parametro ? ` · ${ev.parametro}` : ''}
                                            </span>
                                            <span style={{ fontSize: '0.7rem', fontWeight: 600, color: '#64748B', whiteSpace: 'nowrap' }}>
                                                {ev.fecha ? String(ev.fecha).slice(0, 10) : '—'}
                                            </span>
                                        </div>
                                        <div style={{ fontSize: '0.79rem', color: '#334155', lineHeight: 1.5, whiteSpace: 'pre-line' }}>
                                            {ev.valor || ev.contenido || '—'}
                                        </div>
                                        {ev.profesional && (
                                            <div style={{ fontSize: '0.7rem', color: '#64748B', marginTop: '4px' }}>
                                                Prof.: {ev.profesional}
                                            </div>
                                        )}
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}
                </div>

                <div style={{ textAlign: 'center', fontSize: '0.72rem', color: '#64748B', padding: '6px 0' }}>
                    Acceso clínico temporal auditado bajo Ley 26.529 · Innovación y Transformación Digital — Sanatorio Argentino
                </div>
            </div>
        </div>
    );
}
