import { useState } from 'react';
import { ShieldCheck, Lock, FileCheck2, AlertCircle } from 'lucide-react';
import { portalAuthApi } from '../services/portalClient';

export const CURRENT_CONSENT_VERSION = 'v1.0-2026';

/**
 * PortalConsentModal — Consentimiento Informado Digital Obligatorio
 * Cumplimiento Ley 25.326 (Arts. 5, 6, 7 y 8), Res. AAIP 240/2022 y Ley 26.529 (Arts. 13 y 14).
 */
export default function PortalConsentModal({ account, onAccepted, onLogout }) {
    const [checked, setChecked] = useState(false);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');

    if (!account || account.privacy_consent_accepted_at) return null;

    const handleAccept = async () => {
        if (!checked || saving) return;
        setSaving(true);
        setError('');
        try {
            const res = await portalAuthApi.acceptPrivacyConsent(CURRENT_CONSENT_VERSION);
            if (res?.account) onAccepted(res.account);
        } catch (err) {
            setError(err.message || 'No pudimos registrar tu consentimiento. Intentá nuevamente.');
        } finally {
            setSaving(false);
        }
    };

    return (
        <div style={{
            position: 'fixed', inset: 0, zIndex: 10200,
            background: 'rgba(15, 23, 42, 0.52)',
            backdropFilter: 'blur(8px)',
            WebkitBackdropFilter: 'blur(8px)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            padding: '18px',
            fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Display', 'SF Pro Text', 'Inter', system-ui, sans-serif",
        }}>
            <div style={{
                width: '100%', maxWidth: '560px', maxHeight: '90vh',
                background: '#FFFFFF', borderRadius: '24px',
                border: '1px solid rgba(0, 0, 0, 0.08)',
                boxShadow: '0 24px 64px rgba(15, 23, 42, 0.24)',
                display: 'flex', flexDirection: 'column', overflow: 'hidden',
            }}>
                <div style={{ height: '4px', background: 'linear-gradient(90deg, #0A2540 0%, #0071E3 60%, #38BDF8 100%)' }} />

                <div style={{ padding: '24px 26px 16px', borderBottom: '1px solid rgba(0, 0, 0, 0.06)' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                        <span style={{
                            width: '42px', height: '42px', borderRadius: '12px',
                            background: 'rgba(0, 113, 227, 0.1)',
                            display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
                        }}>
                            <ShieldCheck size={22} color="#0071E3" />
                        </span>
                        <div>
                            <div style={{ fontSize: '0.7rem', fontWeight: 700, color: '#0071E3', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                                Protección de Datos Sensibles · Versión {CURRENT_CONSENT_VERSION}
                            </div>
                            <h2 style={{ margin: '2px 0 0', fontSize: '1.22rem', fontWeight: 700, color: '#1D1D1F', letterSpacing: '-0.02em' }}>
                                Tu privacidad y derechos sobre tu Historia Clínica
                            </h2>
                        </div>
                    </div>
                </div>

                <div style={{ padding: '18px 26px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '12px', fontSize: '0.83rem', color: '#3A3A3C', lineHeight: 1.55 }}>
                    <p style={{ margin: 0 }}>
                        Antes de ingresar al <strong>Portal del Paciente de Sanatorio Argentino</strong>, te informamos de forma transparente cómo resguardamos tus datos de salud conforme al marco legal argentino:
                    </p>

                    <div style={{ padding: '12px 14px', borderRadius: '14px', background: '#F5F5F7', display: 'flex', gap: '10px' }}>
                        <FileCheck2 size={17} color="#0D3B66" style={{ flexShrink: 0, marginTop: '2px' }} />
                        <div>
                            <strong style={{ color: '#1D1D1F' }}>Titularidad de tu Historia Clínica (Ley 26.529, Art. 13 y 14):</strong> Vos sos el único titular de tu historia clínica. Podés consultarla y descargarla en PDF o estándar interoperable <strong>HL7 FHIR R4</strong> (Ley 27.706) en el acto, o solicitar copia autenticada completa dentro del plazo legal máximo de 48 horas.
                        </div>
                    </div>

                    <div style={{ padding: '12px 14px', borderRadius: '14px', background: '#F5F5F7', display: 'flex', gap: '10px' }}>
                        <Lock size={17} color="#0071E3" style={{ flexShrink: 0, marginTop: '2px' }} />
                        <div>
                            <strong style={{ color: '#1D1D1F' }}>Finalidad estrictamente asistencial (Ley 25.326, Arts. 5, 7, 8, 9 y 10):</strong> Tus datos sensibles de salud se utilizan exclusivamente para tu atención médica y autogestión de turnos. <strong>Nunca se comparten con empleadores, aseguradoras no autorizadas ni con fines comerciales o de marketing</strong> (Res. AAIP 240/2022). Cada acceso queda registrado en tu auditoría personal.
                        </div>
                    </div>

                    <div style={{ padding: '12px 14px', borderRadius: '14px', background: '#F5F5F7', display: 'flex', gap: '10px' }}>
                        <AlertCircle size={17} color="#FF9500" style={{ flexShrink: 0, marginTop: '2px' }} />
                        <div>
                            <strong style={{ color: '#1D1D1F' }}>Asistente virtual Beto IA:</strong> Beto te ayuda a ubicar tus turnos y explicar términos de tu ficha en lenguaje claro, pero <strong>no reemplaza el criterio ni el diagnóstico de tu médico</strong>. Ante una urgencia, acudí a la Guardia 24 hs o llamá al 107.
                        </div>
                    </div>

                    <div style={{ fontSize: '0.73rem', color: '#6E6E73', padding: '8px 10px', borderRadius: '10px', border: '1px solid rgba(0,0,0,0.06)' }}>
                        <strong>Leyenda obligatoria AAIP (Ley 25.326):</strong> El titular de los datos personales tiene la facultad de ejercer el derecho de acceso a los mismos en forma gratuita a intervalos no inferiores a seis meses (Art. 14 inc. 3). La Agencia de Acceso a la Información Pública, en su carácter de Órgano de Control, tiene la atribución de atender las denuncias y reclamos por incumplimiento de las normas sobre protección de datos personales.
                    </div>

                    {error && (
                        <div style={{ padding: '10px 12px', borderRadius: '10px', background: 'rgba(255, 59, 48, 0.1)', color: '#C93400', fontSize: '0.78rem', fontWeight: 600 }}>
                            {error}
                        </div>
                    )}
                </div>

                <div style={{ padding: '16px 26px 22px', borderTop: '1px solid rgba(0, 0, 0, 0.06)', background: '#FAFAFC' }}>
                    <label style={{ display: 'flex', alignItems: 'flex-start', gap: '10px', cursor: 'pointer', fontSize: '0.81rem', color: '#1D1D1F', marginBottom: '14px' }}>
                        <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => setChecked(e.target.checked)}
                            style={{ marginTop: '3px', width: '16px', height: '16px', accentColor: '#0071E3', cursor: 'pointer' }}
                        />
                        <span>
                            Declaro haber leído y acepto los <strong>Términos de Uso y Política de Privacidad de Datos Sensibles de Salud ({CURRENT_CONSENT_VERSION})</strong> de Sanatorio Argentino.
                        </span>
                    </label>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                        <button type="button" onClick={onLogout} className="portal-btn-secondary">
                            Salir sin aceptar
                        </button>
                        <button
                            type="button"
                            disabled={!checked || saving}
                            onClick={handleAccept}
                            className="portal-btn-primary"
                            style={{ opacity: !checked || saving ? 0.5 : 1, cursor: !checked ? 'not-allowed' : 'pointer' }}
                        >
                            {saving ? 'Registrando consentimiento...' : 'Aceptar y continuar'}
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
}
