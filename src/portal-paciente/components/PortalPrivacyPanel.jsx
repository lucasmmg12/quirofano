import { useState, useEffect } from 'react';
import {
    ShieldCheck, Lock, FileCheck2, Eye, LogOut, CheckCircle2,
    Scale, Clock, Send, AlertTriangle,
} from 'lucide-react';
import { portalDataApi } from '../services/portalClient';
import { CURRENT_CONSENT_VERSION } from './PortalConsentModal';

const COMPLIANCE_ITEMS = [
    {
        law: 'Ley N° 26.529 (Arts. 13, 14 y 18)',
        title: 'Titularidad, Acceso en 48 hs e Inviolabilidad de tu Historia Clínica',
        how: 'Sos el único titular de tu HC. Podés descargar tu resumen PDF o HL7 FHIR al instante, o iniciar una solicitud formal de copia autenticada completa con vencimiento legal trazable de 48 horas. Conservación mínima garantizada por 10 años.',
        badge: 'Cumplimiento activo',
        color: '#0071E3',
        bg: 'rgba(0, 113, 227, 0.1)',
    },
    {
        law: 'Ley N° 25.326 (Arts. 5, 7, 8, 9 y 10) + Res. AAIP 240/2022',
        title: 'Protección de Datos Sensibles de Salud y Secreto Profesional',
        how: 'Autenticación de doble factor vía WhatsApp verificado en padrón, aislamiento estricto por DNI/NHC exacto (cero cruces por apellido), bases de datos con bloqueo Zero Trust (RLS DENY ALL), sesiones con hash SHA-256 y uso exclusivamente asistencial (jamás cedemos datos a empleadores ni con fines comerciales).',
        badge: 'Zero Trust',
        color: '#248A3D',
        bg: 'rgba(52, 199, 89, 0.12)',
    },
    {
        law: 'Ley N° 27.706 + Res. MSAL 115/2019',
        title: 'Interoperabilidad Federal de Historias Clínicas (HL7 FHIR R4)',
        how: 'Podés exportar tu International Patient Summary (IPS) en formato estándar HL7 FHIR R4 y compartir tu ficha con cualquier profesional mediante código QR efímero de 30 minutos revocable al instante.',
        badge: 'HL7 FHIR R4',
        color: '#AF52DE',
        bg: 'rgba(175, 82, 222, 0.1)',
    },
    {
        law: 'Ley N° 25.506 y Ley N° 27.553',
        title: 'Trazabilidad, Integridad Documental y Salud Digital',
        how: 'Cada documento PDF emitido incluye fecha/hora exacta de generación y huella criptográfica de integridad. Todo acceso a tu ficha (propio o de un médico autorizado) queda auditado y visible para vos en esta misma pantalla.',
        badge: 'Auditado',
        color: '#0D9488',
        bg: 'rgba(13, 148, 136, 0.1)',
    },
];

const ACTION_LABELS = {
    privacy_consent_accepted: 'Consentimiento de privacidad aceptado',
    doctor_share_created: 'Código QR Modo Médico generado',
    doctor_share_viewed: 'Profesional consultó tu ficha (Modo Médico)',
    doctor_share_revoked: 'Acceso Modo Médico revocado',
    fhir_ips_exported: 'Exportación HL7 FHIR R4 (IPS)',
    turno_booked_salus: 'Turno agendado en SALUS',
    digital_checkin: 'Check-in digital confirmado',
    legal_request_created: 'Solicitud formal Ley 26.529 / ARCO registrada',
    beto_chat_query: 'Consulta realizada a Beto IA',
    profile_updated: 'Ficha médica de emergencia actualizada',
};

const REQ_TYPE_LABELS = {
    copia_hc_48h: 'Copia autenticada completa de HC (Plazo legal ≤ 48 hs)',
    rectificacion_arco: 'Rectificación o corrección de datos (Art. 16 Ley 25.326)',
    actualizacion_datos: 'Actualización de cobertura o datos de contacto',
    consulta_privacidad: 'Consulta sobre privacidad o accesos',
};

export default function PortalPrivacyPanel({ account, activeDni, onLogoutAll, onToast }) {
    const [auditLogs, setAuditLogs] = useState([]);
    const [requests, setRequests] = useState([]);
    const [reqType, setReqType] = useState('copia_hc_48h');
    const [detalle, setDetalle] = useState('');
    const [submitting, setSubmitting] = useState(false);

    const loadComplianceData = async () => {
        try {
            const [logsRes, reqsRes] = await Promise.all([
                portalDataApi.getMyAuditLogs(activeDni),
                portalDataApi.listLegalRequests(activeDni),
            ]);
            setAuditLogs(logsRes.logs || []);
            setRequests(reqsRes.requests || []);
        } catch { /* ignore */ }
    };

    useEffect(() => {
        loadComplianceData();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [activeDni]);

    const handleSubmitRequest = async (e) => {
        e.preventDefault();
        if (!detalle.trim() || submitting) return;
        setSubmitting(true);
        try {
            const res = await portalDataApi.createLegalRequest(activeDni, reqType, detalle.trim());
            setDetalle('');
            onToast?.(`Solicitud registrada con constancia ${res.request.ticket_code}`);
            await loadComplianceData();
        } catch (err) {
            onToast?.(err.message || 'No se pudo registrar la solicitud.');
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
            {/* Header */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', flexWrap: 'wrap', gap: '12px' }}>
                <div>
                    <div style={{ fontSize: '0.73rem', fontWeight: 600, color: '#86868B', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: '3px' }}>
                        Centro de Transparencia y Marco Legal
                    </div>
                    <h2 style={{ margin: 0, fontSize: '1.6rem', fontWeight: 700, color: '#1D1D1F', letterSpacing: '-0.03em' }}>
                        Privacidad y Derechos del Paciente
                    </h2>
                    <div style={{ fontSize: '0.82rem', color: '#6E6E73', marginTop: '4px' }}>
                        Cómo protegemos tus datos sensibles de salud y cómo ejercer tus derechos bajo leyes argentinas.
                    </div>
                </div>
                <button type="button" onClick={onLogoutAll} className="portal-btn-secondary" style={{ color: '#FF3B30', borderColor: 'rgba(255, 59, 48, 0.25)' }}>
                    <LogOut size={14} /> Cerrar todas las sesiones
                </button>
            </div>

            {/* Constancia de Consentimiento Digital Activo */}
            <div className="portal-card" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px', background: 'linear-gradient(135deg, #FFFFFF 0%, #F5FBF7 100%)' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                    <span className="portal-squircle" style={{ background: 'rgba(52, 199, 89, 0.14)' }}>
                        <CheckCircle2 size={18} color="#248A3D" />
                    </span>
                    <div>
                        <div style={{ fontSize: '0.9rem', fontWeight: 700, color: '#1D1D1F' }}>
                            Consentimiento Digital de Privacidad ({account?.privacy_consent_version || CURRENT_CONSENT_VERSION})
                        </div>
                        <div className="portal-num" style={{ fontSize: '0.77rem', color: '#6E6E73', marginTop: '2px' }}>
                            {account?.privacy_consent_accepted_at
                                ? `Aceptado el ${new Date(account.privacy_consent_accepted_at).toLocaleString('es-AR')} · Resguardo conforme Ley 25.326`
                                : 'Pendiente de confirmación'}
                        </div>
                    </div>
                </div>
                <span style={{ fontSize: '0.72rem', fontWeight: 700, padding: '4px 11px', borderRadius: '999px', background: 'rgba(52, 199, 89, 0.14)', color: '#248A3D' }}>
                    Vigente y auditado
                </span>
            </div>

            {/* Matriz Visual de Cumplimiento Legal */}
            <div className="portal-card">
                <div style={{ display: 'flex', alignItems: 'center', gap: '9px', marginBottom: '14px' }}>
                    <span className="portal-squircle" style={{ width: '32px', height: '32px', background: 'rgba(13, 59, 102, 0.09)' }}>
                        <Scale size={16} color="#0D3B66" />
                    </span>
                    <h3 style={{ margin: 0, fontSize: '0.98rem', fontWeight: 700, color: '#1D1D1F' }}>
                        Cómo cumplimos cada norma con tus datos
                    </h3>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '12px' }}>
                    {COMPLIANCE_ITEMS.map((item) => (
                        <div key={item.law} style={{ padding: '15px 16px', borderRadius: '16px', background: '#F5F5F7', border: '1px solid rgba(0,0,0,0.05)' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', marginBottom: '6px', flexWrap: 'wrap' }}>
                                <span style={{ fontSize: '0.71rem', fontWeight: 700, color: item.color }}>{item.law}</span>
                                <span style={{ fontSize: '0.66rem', fontWeight: 700, padding: '2px 8px', borderRadius: '999px', background: item.bg, color: item.color }}>
                                    {item.badge}
                                </span>
                            </div>
                            <div style={{ fontSize: '0.86rem', fontWeight: 700, color: '#1D1D1F', marginBottom: '5px', lineHeight: 1.3 }}>
                                {item.title}
                            </div>
                            <div style={{ fontSize: '0.77rem', color: '#6E6E73', lineHeight: 1.5 }}>
                                {item.how}
                            </div>
                        </div>
                    ))}
                </div>
            </div>

            {/* 2 Columnas: Solicitudes Formales ARCO/48hs + Registro de Auditoría en Vivo */}
            <div className="portal-two-col" style={{ alignItems: 'start' }}>
                <div className="portal-card">
                    <div style={{ display: 'flex', alignItems: 'center', gap: '9px', marginBottom: '12px' }}>
                        <span className="portal-squircle" style={{ width: '32px', height: '32px', background: 'rgba(0, 113, 227, 0.1)' }}>
                            <FileCheck2 size={16} color="#0071E3" />
                        </span>
                        <div>
                            <h3 style={{ margin: 0, fontSize: '0.96rem', fontWeight: 700, color: '#1D1D1F' }}>
                                Ejercer tus Derechos (Ley 26.529 / ARCO)
                            </h3>
                            <div style={{ fontSize: '0.74rem', color: '#6E6E73' }}>
                                Generá una solicitud formal con constancia y plazo legal
                            </div>
                        </div>
                    </div>

                    <form onSubmit={handleSubmitRequest} style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginBottom: '16px' }}>
                        <div>
                            <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 600, color: '#6E6E73', marginBottom: '5px' }}>
                                Tipo de solicitud
                            </label>
                            <select className="portal-input" value={reqType} onChange={(e) => setReqType(e.target.value)}>
                                {Object.entries(REQ_TYPE_LABELS).map(([k, label]) => (
                                    <option key={k} value={k}>{label}</option>
                                ))}
                            </select>
                        </div>
                        <div>
                            <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 600, color: '#6E6E73', marginBottom: '5px' }}>
                                Detalle de tu solicitud
                            </label>
                            <textarea
                                className="portal-input"
                                rows={3}
                                required
                                value={detalle}
                                onChange={(e) => setDetalle(e.target.value)}
                                placeholder="Ej: Solicito copia autenticada de mi internación/consulta del mes de noviembre, o corrección de mi obra social..."
                                style={{ resize: 'vertical' }}
                            />
                        </div>
                        <button type="submit" disabled={submitting} className="portal-btn-primary" style={{ alignSelf: 'flex-start' }}>
                            <Send size={13} /> {submitting ? 'Registrando...' : 'Registrar solicitud formal'}
                        </button>
                    </form>

                    {requests.length > 0 && (
                        <div className="portal-list">
                            {requests.map((r) => (
                                <div key={r.id} className="portal-list-row">
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                                        <span className="portal-num" style={{ fontSize: '0.78rem', fontWeight: 700, color: '#0071E3' }}>{r.ticket_code}</span>
                                        <span style={{ fontSize: '0.67rem', fontWeight: 700, padding: '2px 8px', borderRadius: '999px', background: '#F5F5F7', color: '#1D1D1F', textTransform: 'uppercase' }}>
                                            {r.status}
                                        </span>
                                    </div>
                                    <div style={{ fontSize: '0.76rem', fontWeight: 600, color: '#1D1D1F', marginTop: '3px' }}>
                                        {REQ_TYPE_LABELS[r.request_type] || r.request_type}
                                    </div>
                                    <div style={{ fontSize: '0.73rem', color: '#6E6E73', marginTop: '2px' }}>{r.detalle}</div>
                                    {r.due_at && (
                                        <div className="portal-num" style={{ fontSize: '0.69rem', color: '#86868B', marginTop: '4px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                                            <Clock size={11} /> Plazo legal límite: {new Date(r.due_at).toLocaleString('es-AR')}
                                        </div>
                                    )}
                                </div>
                            ))}
                        </div>
                    )}
                </div>

                {/* Registro de Auditoría en Vivo */}
                <div className="portal-card">
                    <div style={{ display: 'flex', alignItems: 'center', gap: '9px', marginBottom: '12px' }}>
                        <span className="portal-squircle" style={{ width: '32px', height: '32px', background: 'rgba(13, 148, 136, 0.1)' }}>
                            <Eye size={16} color="#0D9488" />
                        </span>
                        <div>
                            <h3 style={{ margin: 0, fontSize: '0.96rem', fontWeight: 700, color: '#1D1D1F' }}>
                                Historial de Accesos a tu Historia Clínica
                            </h3>
                            <div style={{ fontSize: '0.74rem', color: '#6E6E73' }}>
                                Auditoría en tiempo real (Art. 13 Ley 26.529)
                            </div>
                        </div>
                    </div>

                    {auditLogs.length === 0 ? (
                        <div style={{ fontSize: '0.82rem', color: '#86868B', padding: '16px 0' }}>
                            Sin accesos registrados todavía para este perfil.
                        </div>
                    ) : (
                        <div className="portal-list" style={{ maxHeight: '360px', overflowY: 'auto' }}>
                            {auditLogs.map((log) => (
                                <div key={log.id} className="portal-list-row" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px' }}>
                                    <div>
                                        <div style={{ fontSize: '0.8rem', fontWeight: 600, color: '#1D1D1F' }}>
                                            {ACTION_LABELS[log.action] || log.action}
                                        </div>
                                        <div style={{ fontSize: '0.7rem', color: '#86868B', marginTop: '2px' }}>
                                            Actor: {log.actor_type === 'doctor_qr' ? 'Médico autorizado (QR)' : 'Titular'}
                                        </div>
                                    </div>
                                    <span className="portal-num" style={{ fontSize: '0.71rem', color: '#6E6E73', whiteSpace: 'nowrap' }}>
                                        {new Date(log.created_at).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                                    </span>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            </div>

            {/* Leyenda Oficial Obligatoria AAIP (Disp. 10/2008 & Ley 25.326) */}
            <div className="portal-card" style={{ background: '#FAFAFC', display: 'flex', gap: '12px', alignItems: 'flex-start' }}>
                <AlertTriangle size={18} color="#86868B" style={{ flexShrink: 0, marginTop: '2px' }} />
                <div style={{ fontSize: '0.75rem', color: '#6E6E73', lineHeight: 1.55 }}>
                    <strong style={{ color: '#1D1D1F' }}>Órgano de Control — Ley N° 25.326 (Disposición AAIP 10/2008):</strong> El titular de los datos personales tiene la facultad de ejercer el derecho de acceso a los mismos en forma gratuita a intervalos no inferiores a seis meses, salvo que se acredite un interés legítimo al efecto conforme lo establecido en el artículo 14, inciso 3 de la Ley N° 25.326. La <strong>AGENCIA DE ACCESO A LA INFORMACIÓN PÚBLICA (AAIP)</strong>, en su carácter de Órgano de Control de la Ley N° 25.326, tiene la atribución de atender las denuncias y reclamos que interpongan quienes resulten afectados en sus derechos por incumplimiento de las normas vigentes en materia de protección de datos personales.
                </div>
            </div>
        </div>
    );
}
