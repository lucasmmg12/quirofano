import { useState } from 'react';
import { ShieldCheck, KeyRound, ArrowRight, RefreshCw, HeartPulse, Lock, MessageCircle } from 'lucide-react';
import { portalAuthApi, setPortalToken } from '../services/portalClient';

export default function PortalLoginView({ onAuthenticated }) {
    const [step, setStep] = useState('dni'); // 'dni' | 'otp'
    const [dni, setDni] = useState('');
    const [code, setCode] = useState('');
    const [maskedPhone, setMaskedPhone] = useState('');
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');

    const handleRequestOtp = async (e) => {
        e.preventDefault();
        setError('');
        const cleanDni = dni.replace(/\D/g, '');
        if (cleanDni.length < 7) {
            setError('Ingresá tu DNI sin puntos (7 u 8 dígitos).');
            return;
        }
        setLoading(true);
        try {
            const res = await portalAuthApi.requestOtp(cleanDni);
            setMaskedPhone(res.maskedPhone || 'tu WhatsApp');
            setStep('otp');
        } catch (err) {
            setError(err.message || 'No pudimos enviar el código de acceso.');
        } finally {
            setLoading(false);
        }
    };

    const handleVerifyOtp = async (e) => {
        e.preventDefault();
        setError('');
        const cleanCode = code.replace(/\D/g, '');
        if (cleanCode.length !== 6) {
            setError('Ingresá el código de 6 dígitos que recibiste por WhatsApp.');
            return;
        }
        setLoading(true);
        try {
            const res = await portalAuthApi.verifyOtp(dni.replace(/\D/g, ''), cleanCode, navigator.userAgent.slice(0, 60));
            setPortalToken(res.sessionToken);
            onAuthenticated({ account: res.account, familyLinks: res.familyLinks || [] });
        } catch (err) {
            setError(err.message || 'Código inválido o vencido.');
        } finally {
            setLoading(false);
        }
    };

    return (
        <div style={{
            minHeight: '100vh',
            background: '#F5F5F7',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '20px',
            fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Display', 'SF Pro Text', 'Inter', system-ui, sans-serif",
            WebkitFontSmoothing: 'antialiased',
        }}>
            <div style={{
                width: '100%',
                maxWidth: '420px',
                background: '#FFFFFF',
                borderRadius: '26px',
                boxShadow: '0 2px 6px rgba(0, 0, 0, 0.03), 0 24px 60px rgba(15, 23, 42, 0.08)',
                border: '1px solid rgba(0, 0, 0, 0.06)',
                overflow: 'hidden',
            }}>
                {/* Banda superior institucional sutil */}
                <div style={{ height: '4px', background: 'linear-gradient(90deg, #0A2540 0%, #0071E3 60%, #38BDF8 100%)' }} />

                <div style={{ padding: '28px 26px 24px' }}>
                    {/* Logo + Título */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '20px' }}>
                        <img
                            src="/logosanatorio.png"
                            alt="Sanatorio Argentino"
                            style={{
                                width: '48px', height: '48px', borderRadius: '12px',
                                objectFit: 'contain', background: '#F8FAFC',
                                border: '1px solid #E2E8F0', padding: '4px', flexShrink: 0,
                            }}
                        />
                        <div>
                            <div style={{ fontSize: '0.7rem', fontWeight: 800, color: '#2563EB', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                                Sanatorio Argentino
                            </div>
                            <h1 style={{ margin: 0, fontSize: '1.35rem', fontWeight: 800, color: '#0F172A', letterSpacing: '-0.02em' }}>
                                Portal del Paciente
                            </h1>
                        </div>
                    </div>

                    <p style={{ margin: '0 0 20px', fontSize: '0.84rem', color: '#475569', lineHeight: 1.5 }}>
                        Gestioná tus turnos, historia clínica, estudios, grupo familiar y compartí tu ficha con tu médico de forma segura.
                    </p>

                    {error && (
                        <div style={{
                            marginBottom: '16px', padding: '10px 12px', borderRadius: '10px',
                            background: '#FEF2F2', border: '1px solid #FECACA',
                            color: '#B91C1C', fontSize: '0.79rem', fontWeight: 600, lineHeight: 1.4,
                        }}>
                            {error}
                        </div>
                    )}

                    {step === 'dni' ? (
                        <form onSubmit={handleRequestOtp} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                            <div>
                                <label style={{ display: 'block', fontSize: '0.76rem', fontWeight: 800, color: '#1E293B', marginBottom: '6px' }}>
                                    Ingresá tu DNI (sin puntos)
                                </label>
                                <input
                                    type="tel"
                                    inputMode="numeric"
                                    value={dni}
                                    onChange={(e) => setDni(e.target.value.replace(/\D/g, '').slice(0, 9))}
                                    placeholder="Ej: 37298023"
                                    required
                                    style={{
                                        width: '100%', padding: '12px 14px', borderRadius: '11px',
                                        border: '1.5px solid #CBD5E1', fontSize: '1rem', fontWeight: 700,
                                        letterSpacing: '0.04em', color: '#0F172A', outline: 'none',
                                        boxSizing: 'border-box',
                                    }}
                                />
                            </div>

                            <button
                                type="submit"
                                disabled={loading}
                                style={{
                                    width: '100%', padding: '12px 16px', borderRadius: '11px', border: 'none',
                                    background: 'linear-gradient(135deg, #0D3B66 0%, #2563EB 100%)',
                                    color: '#FFFFFF', fontSize: '0.88rem', fontWeight: 800,
                                    cursor: loading ? 'wait' : 'pointer',
                                    display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px',
                                    boxShadow: '0 6px 18px rgba(13, 59, 102, 0.22)',
                                }}
                            >
                                {loading ? <RefreshCw size={16} style={{ animation: 'spin 1s linear infinite' }} /> : <MessageCircle size={16} />}
                                {loading ? 'Enviando código seguro...' : 'Recibir código por WhatsApp'}
                            </button>
                        </form>
                    ) : (
                        <form onSubmit={handleVerifyOtp} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                            <div style={{
                                padding: '11px 13px', borderRadius: '11px',
                                background: '#ECFDF5', border: '1px solid #A7F3D0',
                                fontSize: '0.78rem', color: '#065F46', lineHeight: 1.45,
                            }}>
                                Te enviamos un código de 6 dígitos por WhatsApp al <strong>{maskedPhone}</strong>. Válido por 5 minutos.
                            </div>

                            <div>
                                <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.76rem', fontWeight: 800, color: '#1E293B', marginBottom: '6px' }}>
                                    <KeyRound size={14} color="#2563EB" /> Código de verificación (6 dígitos)
                                </label>
                                <input
                                    type="tel"
                                    inputMode="numeric"
                                    value={code}
                                    onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                                    placeholder="000000"
                                    required
                                    autoFocus
                                    style={{
                                        width: '100%', padding: '12px 14px', borderRadius: '11px',
                                        border: '1.5px solid #2563EB', fontSize: '1.35rem', fontWeight: 800,
                                        letterSpacing: '0.32em', textAlign: 'center', color: '#0D3B66',
                                        outline: 'none', boxSizing: 'border-box',
                                    }}
                                />
                            </div>

                            <button
                                type="submit"
                                disabled={loading}
                                style={{
                                    width: '100%', padding: '12px 16px', borderRadius: '11px', border: 'none',
                                    background: 'linear-gradient(135deg, #0D3B66 0%, #2563EB 100%)',
                                    color: '#FFFFFF', fontSize: '0.88rem', fontWeight: 800,
                                    cursor: loading ? 'wait' : 'pointer',
                                    display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px',
                                }}
                            >
                                {loading ? 'Verificando...' : 'Ingresar a mi Portal'} <ArrowRight size={16} />
                            </button>

                            <button
                                type="button"
                                onClick={() => { setStep('dni'); setCode(''); setError(''); }}
                                style={{
                                    background: 'none', border: 'none', color: '#64748B',
                                    fontSize: '0.76rem', fontWeight: 700, cursor: 'pointer', padding: '4px',
                                }}
                            >
                                ← Cambiar DNI o reenviar código
                            </button>
                        </form>
                    )}

                    {/* Sello Zero Trust */}
                    <div style={{
                        marginTop: '22px', paddingTop: '14px', borderTop: '1px solid #F1F5F9',
                        display: 'flex', alignItems: 'center', gap: '8px',
                        fontSize: '0.71rem', color: '#64748B',
                    }}>
                        <ShieldCheck size={16} color="#059669" style={{ flexShrink: 0 }} />
                        <span>Acceso sin contraseñas · Cifrado TLS y auditoría bajo Ley 26.529 de Historia Clínica.</span>
                    </div>
                </div>
            </div>
        </div>
    );
}
