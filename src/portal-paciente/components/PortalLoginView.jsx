import { useState, useRef, useEffect, useMemo } from 'react';
import {
    ShieldCheck, ArrowRight, RefreshCw, MessageCircle,
    Calendar, FileText, Stethoscope, CreditCard, ChevronLeft,
    MapPin, PhoneCall, HelpCircle, Users, Sparkles, X, ExternalLink, Clock
} from 'lucide-react';
import { portalAuthApi, setPortalToken } from '../services/portalClient';

const LAST_DNI_STORAGE_KEY = 'sa_portal_last_dni';

const SEDES_SANATORIO = [
    {
        nombre: 'Sede Central · San Luis Norte',
        direccion: 'San Luis 433 (Oeste), Capital, San Juan',
        detalle: 'Internación · Quirófano · Consultorios · Guardia 24 hs',
        maps: 'https://www.google.com/maps/search/?api=1&query=San+Luis+433+Oeste+San+Juan+Argentina',
    },
    {
        nombre: 'San Luis Sur',
        direccion: 'San Luis 432 (Oeste), Capital, San Juan',
        detalle: 'Consultorios Externos · Diagnóstico por Imágenes · UCI',
        maps: 'https://www.google.com/maps/search/?api=1&query=San+Luis+432+Oeste+San+Juan+Argentina',
    },
    {
        nombre: 'San Luis Sede 3',
        direccion: 'San Luis 463 (Oeste), Capital, San Juan',
        detalle: 'Cardiología · Traumatología · Chequeo Preventivo',
        maps: 'https://www.google.com/maps/search/?api=1&query=San+Luis+463+Oeste+San+Juan+Argentina',
    },
    {
        nombre: 'Sede Santa Fe',
        direccion: 'Santa Fe 264 (Este), Capital, San Juan',
        detalle: 'Consultorios Externos y Atención Ambulatoria',
        maps: 'https://www.google.com/maps/search/?api=1&query=Santa+Fe+264+Este+San+Juan+Argentina',
    },
];

function formatDniVisual(digits) {
    const clean = String(digits || '').replace(/\D/g, '').slice(0, 9);
    if (clean.length <= 3) return clean;
    if (clean.length <= 6) return `${clean.slice(0, clean.length - 3)}.${clean.slice(-3)}`;
    return `${clean.slice(0, clean.length - 6)}.${clean.slice(clean.length - 6, clean.length - 3)}.${clean.slice(-3)}`;
}

function getSanJuanGreetingAndStatus() {
    try {
        const now = new Date();
        const parts = new Intl.DateTimeFormat('es-AR', {
            timeZone: 'America/Argentina/San_Juan',
            hour: 'numeric',
            weekday: 'short',
            hour12: false,
        }).formatToParts(now);
        const hour = Number(parts.find(p => p.type === 'hour')?.value ?? now.getHours());
        const weekday = (parts.find(p => p.type === 'weekday')?.value || '').toLowerCase();
        const isWeekend = weekday.includes('sáb') || weekday.includes('sab') || weekday.includes('dom');
        const isContactCenterOpen = !isWeekend && hour >= 8 && hour < 20;

        let greeting = 'Buenas noches';
        if (hour >= 6 && hour < 13) greeting = 'Buen día';
        else if (hour >= 13 && hour < 20) greeting = 'Buenas tardes';

        return {
            greeting,
            liveStatus: isContactCenterOpen
                ? 'Contact Center en línea · Guardia 24 hs activa'
                : 'Guardia 24 hs activa · Turnos Online disponibles',
        };
    } catch {
        return { greeting: 'Bienvenido', liveStatus: 'Guardia 24 hs activa · Turnos Online disponibles' };
    }
}

export default function PortalLoginView({ onAuthenticated }) {
    const [step, setStep] = useState('dni'); // 'dni' | 'otp'
    const [savedDni, setSavedDni] = useState(() => {
        try {
            return (localStorage.getItem(LAST_DNI_STORAGE_KEY) || '').replace(/\D/g, '');
        } catch {
            return '';
        }
    });
    const [dni, setDni] = useState(() => {
        try {
            return (localStorage.getItem(LAST_DNI_STORAGE_KEY) || '').replace(/\D/g, '');
        } catch {
            return '';
        }
    });
    const [code, setCode] = useState('');
    const [maskedPhone, setMaskedPhone] = useState('');
    const [loading, setLoading] = useState(false);
    const [resending, setResending] = useState(false);
    const [resendCountdown, setResendCountdown] = useState(0);
    const [error, setError] = useState('');
    const [dniFocused, setDniFocused] = useState(false);
    const [quickModal, setQuickModal] = useState(null); // null | 'sedes' | 'guardia' | 'whatsapp'
    const otpInputsRef = useRef([]);
    const autoSubmittedRef = useRef(false);

    const { greeting, liveStatus } = useMemo(() => getSanJuanGreetingAndStatus(), []);

    // Cuenta regresiva para reenviar código OTP
    useEffect(() => {
        if (resendCountdown <= 0) return undefined;
        const timer = setInterval(() => {
            setResendCountdown(prev => (prev <= 1 ? 0 : prev - 1));
        }, 1000);
        return () => clearInterval(timer);
    }, [resendCountdown]);

    const requestOtpForDni = async (cleanDni, isResend = false) => {
        setError('');
        if (cleanDni.length < 7) {
            setError('Ingresá tu DNI (7 u 8 dígitos).');
            return;
        }
        if (isResend) setResending(true);
        else setLoading(true);

        try {
            const res = await portalAuthApi.requestOtp(cleanDni);
            try { localStorage.setItem(LAST_DNI_STORAGE_KEY, cleanDni); } catch {}
            setSavedDni(cleanDni);
            setMaskedPhone(res.maskedPhone || 'tu WhatsApp');
            setCode('');
            autoSubmittedRef.current = false;
            setStep('otp');
            setResendCountdown(45);
            setTimeout(() => otpInputsRef.current[0]?.focus(), 80);
        } catch (err) {
            setError(err.message || 'No pudimos enviar el código de acceso.');
        } finally {
            setLoading(false);
            setResending(false);
        }
    };

    const handleRequestOtp = async (e) => {
        e.preventDefault();
        await requestOtpForDni(dni.replace(/\D/g, ''), false);
    };

    const submitOtpCode = async (cleanCode) => {
        if (cleanCode.length !== 6) {
            setError('Ingresá el código de 6 dígitos que recibiste por WhatsApp.');
            return;
        }
        setError('');
        setLoading(true);
        try {
            const cleanDni = dni.replace(/\D/g, '');
            const res = await portalAuthApi.verifyOtp(cleanDni, cleanCode, navigator.userAgent.slice(0, 60));
            try { localStorage.setItem(LAST_DNI_STORAGE_KEY, cleanDni); } catch {}
            setPortalToken(res.sessionToken);
            onAuthenticated({ account: res.account, familyLinks: res.familyLinks || [] });
        } catch (err) {
            autoSubmittedRef.current = false;
            setError(err.message || 'Código inválido o vencido.');
        } finally {
            setLoading(false);
        }
    };

    const handleVerifyOtp = async (e) => {
        e.preventDefault();
        await submitOtpCode(code.replace(/\D/g, ''));
    };

    // Auto-envío al completar el 6° dígito del OTP
    useEffect(() => {
        const clean = code.replace(/\D/g, '');
        if (step === 'otp' && clean.length === 6 && !loading && !autoSubmittedRef.current) {
            autoSubmittedRef.current = true;
            submitOtpCode(clean);
        }
    }, [code, step, loading]);

    const handleOtpDigitChange = (index, rawVal) => {
        const digits = rawVal.replace(/\D/g, '');
        if (!digits) {
            const arr = Array.from({ length: 6 }, (_, i) => code[i] || '');
            arr[index] = '';
            setCode(arr.join(''));
            autoSubmittedRef.current = false;
            return;
        }
        if (digits.length > 1) {
            const nextCode = digits.slice(0, 6);
            setCode(nextCode);
            otpInputsRef.current[Math.min(nextCode.length, 5)]?.focus();
            return;
        }
        const arr = Array.from({ length: 6 }, (_, i) => code[i] || '');
        arr[index] = digits;
        const nextCode = arr.join('');
        setCode(nextCode);
        if (index < 5) {
            otpInputsRef.current[index + 1]?.focus();
        }
    };

    const handleOtpKeyDown = (index, e) => {
        if (e.key === 'Backspace' && !code[index] && index > 0) {
            otpInputsRef.current[index - 1]?.focus();
        }
    };

    const handleOtpPaste = (e) => {
        const pasted = (e.clipboardData?.getData('text') || '').replace(/\D/g, '').slice(0, 6);
        if (pasted.length > 0) {
            e.preventDefault();
            setCode(pasted);
            otpInputsRef.current[Math.min(pasted.length, 5)]?.focus();
        }
    };

    const handleForgetSavedDni = () => {
        try { localStorage.removeItem(LAST_DNI_STORAGE_KEY); } catch {}
        setSavedDni('');
        setDni('');
        setError('');
    };

    const formattedCountdown = `00:${String(resendCountdown).padStart(2, '0')}`;

    return (
        <div className="sa-portal-login-root">
            <style>{`
                .sa-portal-login-root {
                    min-height: 100dvh;
                    width: 100%;
                    display: flex;
                    flex-direction: column;
                    background: linear-gradient(155deg, #002042 0%, #003B73 48%, #0369A1 100%);
                    font-family: -apple-system, BlinkMacSystemFont, 'SF Pro Display', 'SF Pro Text', 'Inter', system-ui, sans-serif;
                    -webkit-font-smoothing: antialiased;
                    position: relative;
                    overflow-x: hidden;
                }
                .sa-portal-hero {
                    position: relative;
                    padding: 36px 24px 30px;
                    display: flex;
                    flex-direction: column;
                    justify-content: space-between;
                    color: #FFFFFF;
                    overflow: hidden;
                }
                .sa-portal-hero-cards {
                    display: none;
                }
                .sa-portal-sheet {
                    flex: 1;
                    background: #FFFFFF;
                    border-radius: 30px 30px 0 0;
                    padding: 28px 22px 26px;
                    display: flex;
                    flex-direction: column;
                    justify-content: space-between;
                    box-shadow: 0 -10px 40px rgba(0, 20, 48, 0.22);
                    position: relative;
                    z-index: 2;
                }
                .sa-portal-form-wrap {
                    width: 100%;
                    max-width: 410px;
                    margin: 0 auto;
                }
                .sa-pulse-dot {
                    width: 8px;
                    height: 8px;
                    border-radius: 999px;
                    background: #34D399;
                    box-shadow: 0 0 0 4px rgba(52, 211, 153, 0.25);
                    flex-shrink: 0;
                }
                .sa-quick-grid {
                    display: grid;
                    grid-template-columns: repeat(3, 1fr);
                    gap: 8px;
                    margin-top: 18px;
                }
                .sa-quick-btn {
                    display: flex;
                    flex-direction: column;
                    align-items: center;
                    justify-content: center;
                    gap: 5px;
                    padding: 10px 6px;
                    border-radius: 12px;
                    border: 1px solid #E2E8F0;
                    background: #F8FAFC;
                    color: #334155;
                    font-size: 0.7rem;
                    font-weight: 700;
                    cursor: pointer;
                    text-align: center;
                    transition: all 0.15s ease;
                }
                .sa-quick-btn:hover {
                    background: #EFF6FF;
                    border-color: #93C5FD;
                    color: #003B73;
                }
                @media (min-width: 960px) {
                    .sa-portal-login-root {
                        flex-direction: row;
                    }
                    .sa-portal-hero {
                        flex: 1.18;
                        padding: 56px 64px;
                        justify-content: space-between;
                    }
                    .sa-portal-hero-cards {
                        display: grid;
                        grid-template-columns: repeat(2, minmax(0, 1fr));
                        gap: 14px;
                        margin-top: 32px;
                        max-width: 560px;
                    }
                    .sa-portal-sheet {
                        flex: 0.88;
                        border-radius: 0;
                        padding: 48px 56px;
                        justify-content: center;
                        box-shadow: -12px 0 40px rgba(0, 20, 48, 0.14);
                    }
                }
            `}</style>

            {/* ─── PANEL SUPERIOR (MOBILE) / IZQUIERDO (DESKTOP): EXPERIENCIA SANATORIO ARGENTINO ─── */}
            <div className="sa-portal-hero">
                {/* Halos decorativos suaves */}
                <div style={{
                    position: 'absolute', top: '-90px', right: '-70px',
                    width: '280px', height: '280px', borderRadius: '50%',
                    background: 'radial-gradient(circle, rgba(56, 189, 248, 0.24) 0%, transparent 70%)',
                    pointerEvents: 'none',
                }} />
                <div style={{
                    position: 'absolute', bottom: '-80px', left: '-60px',
                    width: '240px', height: '240px', borderRadius: '50%',
                    background: 'radial-gradient(circle, rgba(14, 165, 233, 0.2) 0%, transparent 70%)',
                    pointerEvents: 'none',
                }} />

                {/* Top brand bar */}
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', position: 'relative', zIndex: 1 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                        <div style={{
                            width: '50px', height: '50px', borderRadius: '14px',
                            background: '#FFFFFF', padding: '5px',
                            boxShadow: '0 8px 20px rgba(0, 0, 0, 0.22)',
                            display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
                        }}>
                            <img src="/logosanatorio.png" alt="Sanatorio Argentino" style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
                        </div>
                        <div>
                            <div style={{ fontSize: '0.68rem', fontWeight: 800, color: '#93C5FD', textTransform: 'uppercase', letterSpacing: '0.12em' }}>
                                Sanatorio Argentino
                            </div>
                            <div style={{ fontSize: '1.05rem', fontWeight: 800, color: '#FFFFFF', letterSpacing: '-0.015em' }}>
                                Portal del Paciente
                            </div>
                        </div>
                    </div>
                </div>

                {/* Mensaje humano */}
                <div style={{ marginTop: '26px', position: 'relative', zIndex: 1 }}>
                    <h1 style={{
                        margin: '0 0 8px',
                        fontSize: 'clamp(1.65rem, 3.2vw, 2.55rem)',
                        fontWeight: 800,
                        lineHeight: 1.12,
                        letterSpacing: '-0.03em',
                        color: '#FFFFFF',
                    }}>
                        {greeting}.<br />Tu salud, en un solo lugar.
                    </h1>
                    <p style={{
                        margin: 0,
                        fontSize: '0.88rem',
                        color: '#BAE6FD',
                        lineHeight: 1.5,
                        maxWidth: '460px',
                    }}>
                        Sacá turnos online, descargá tus estudios y gestioná la salud de tu familia desde cualquier dispositivo.
                    </p>

                    {/* Grilla de valor visible en Desktop */}
                    <div className="sa-portal-hero-cards">
                        {[
                            { icon: Calendar, title: 'Turnos en 30 segundos', desc: 'Elegí especialidad, médico, aranceles y horario al instante.' },
                            { icon: FileText, title: 'Estudios e Informes PDF', desc: 'Laboratorio, imágenes y biopsias listos para descargar.' },
                            { icon: Users, title: 'Grupo Familiar', desc: 'Administrá turnos e historia clínica de tus hijos o mayores.' },
                            { icon: Sparkles, title: 'Asistente Beto IA 24/7', desc: 'Consultá obras sociales, aranceles, sedes y preparaciones.' },
                        ].map(({ icon: Icon, title, desc }) => (
                            <div key={title} style={{
                                padding: '14px 16px',
                                borderRadius: '16px',
                                background: 'rgba(255, 255, 255, 0.09)',
                                border: '1px solid rgba(255, 255, 255, 0.15)',
                                backdropFilter: 'blur(8px)',
                            }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '5px', color: '#FFFFFF', fontWeight: 700, fontSize: '0.82rem' }}>
                                    <Icon size={16} color="#7DD3FC" /> {title}
                                </div>
                                <div style={{ fontSize: '0.73rem', color: '#CBD5E1', lineHeight: 1.4 }}>{desc}</div>
                            </div>
                        ))}
                    </div>
                </div>
            </div>

            {/* ─── PANEL INFERIOR (MOBILE iOS SHEET) / DERECHO (DESKTOP): INGRESO LIMPIO ─── */}
            <div className="sa-portal-sheet">
                <div className="sa-portal-form-wrap">
                    <div style={{ marginBottom: '20px' }}>
                        <h2 style={{ margin: '0 0 5px', fontSize: '1.35rem', fontWeight: 800, color: '#0F172A', letterSpacing: '-0.02em' }}>
                            {step === 'dni'
                                ? (savedDni ? 'Hola de nuevo' : 'Ingresá a tu Portal')
                                : 'Verificá tu WhatsApp'}
                        </h2>
                        <p style={{ margin: 0, fontSize: '0.82rem', color: '#64748B', lineHeight: 1.45 }}>
                            {step === 'dni'
                                ? 'Ingresá tu DNI para recibir el código de verificación en tu WhatsApp.'
                                : `Ingresá los 6 dígitos enviados al ${maskedPhone}.`}
                        </p>
                    </div>

                    {error && (
                        <div style={{
                            marginBottom: '16px',
                            padding: '11px 13px',
                            borderRadius: '12px',
                            background: '#FEF2F2',
                            border: '1px solid #FECACA',
                            color: '#B91C1C',
                            fontSize: '0.79rem',
                            fontWeight: 600,
                            lineHeight: 1.45,
                        }}>
                            {error}
                        </div>
                    )}

                    {step === 'dni' ? (
                        <form onSubmit={handleRequestOtp} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                            {savedDni && dni === savedDni && (
                                <div style={{
                                    display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px',
                                    padding: '10px 12px', borderRadius: '12px',
                                    background: '#EFF6FF', border: '1px solid #BFDBFE',
                                    fontSize: '0.76rem', color: '#1E3A8A',
                                }}>
                                    <span>Dispositivo recordado · DNI <strong>{formatDniVisual(savedDni)}</strong></span>
                                    <button
                                        type="button"
                                        onClick={handleForgetSavedDni}
                                        style={{
                                            border: 'none', background: 'transparent', color: '#0284C7',
                                            fontWeight: 700, fontSize: '0.74rem', cursor: 'pointer', padding: 0,
                                        }}
                                    >
                                        Usar otro DNI
                                    </button>
                                </div>
                            )}

                            <div>
                                <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: '#334155', marginBottom: '7px' }}>
                                    Número de DNI
                                </label>
                                <div style={{
                                    display: 'flex', alignItems: 'center', gap: '10px',
                                    padding: '0 14px', borderRadius: '13px',
                                    background: '#F8FAFC',
                                    border: dniFocused ? '1.5px solid #003B73' : '1.5px solid #CBD5E1',
                                    boxShadow: dniFocused ? '0 0 0 4px rgba(0, 59, 115, 0.1)' : 'none',
                                    transition: 'all 0.15s ease',
                                }}>
                                    <CreditCard size={18} color={dniFocused ? '#003B73' : '#94A3B8'} style={{ flexShrink: 0 }} />
                                    <input
                                        type="tel"
                                        inputMode="numeric"
                                        autoComplete="username"
                                        value={formatDniVisual(dni)}
                                        onFocus={() => setDniFocused(true)}
                                        onBlur={() => setDniFocused(false)}
                                        onChange={(e) => setDni(e.target.value.replace(/\D/g, '').slice(0, 9))}
                                        placeholder="Ej: 37.298.023"
                                        required
                                        style={{
                                            width: '100%', padding: '14px 0', border: 'none', background: 'transparent',
                                            fontSize: '1.08rem', fontWeight: 700, letterSpacing: '0.04em',
                                            color: '#0F172A', outline: 'none',
                                        }}
                                    />
                                </div>
                            </div>

                            <button
                                type="submit"
                                disabled={loading}
                                style={{
                                    width: '100%', padding: '14px 18px', borderRadius: '13px', border: 'none',
                                    background: loading ? '#64748B' : 'linear-gradient(135deg, #003B73 0%, #0284C7 100%)',
                                    color: '#FFFFFF', fontSize: '0.92rem', fontWeight: 700,
                                    cursor: loading ? 'wait' : 'pointer',
                                    display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px',
                                    boxShadow: '0 10px 22px -6px rgba(0, 59, 115, 0.4)',
                                }}
                            >
                                {loading ? <RefreshCw size={17} style={{ animation: 'spin 1s linear infinite' }} /> : <MessageCircle size={17} />}
                                {loading ? 'Enviando código...' : 'Continuar con WhatsApp'}
                            </button>
                        </form>
                    ) : (
                        <form onSubmit={handleVerifyOtp} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                            <div style={{
                                padding: '11px 13px', borderRadius: '12px',
                                background: '#F0FDF4', border: '1px solid #BBF7D0',
                                fontSize: '0.78rem', color: '#166534', lineHeight: 1.45,
                            }}>
                                Código enviado al <strong>{maskedPhone}</strong>. Al completar los 6 dígitos ingresás automáticamente.
                            </div>

                            <div onPaste={handleOtpPaste} style={{ display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: '8px' }}>
                                {[0, 1, 2, 3, 4, 5].map((idx) => (
                                    <input
                                        key={idx}
                                        ref={(el) => { otpInputsRef.current[idx] = el; }}
                                        type="tel"
                                        inputMode="numeric"
                                        autoComplete={idx === 0 ? 'one-time-code' : 'off'}
                                        maxLength={6}
                                        value={code[idx] || ''}
                                        onChange={(e) => handleOtpDigitChange(idx, e.target.value)}
                                        onKeyDown={(e) => handleOtpKeyDown(idx, e)}
                                        style={{
                                            width: '100%', height: '54px', borderRadius: '13px',
                                            border: code[idx] ? '1.5px solid #003B73' : '1.5px solid #CBD5E1',
                                            background: code[idx] ? '#F0F7FF' : '#F8FAFC',
                                            fontSize: '1.35rem', fontWeight: 800, textAlign: 'center',
                                            color: '#003B73', outline: 'none', boxSizing: 'border-box',
                                        }}
                                    />
                                ))}
                            </div>

                            <button
                                type="submit"
                                disabled={loading || code.replace(/\D/g, '').length !== 6}
                                style={{
                                    width: '100%', padding: '14px 18px', borderRadius: '13px', border: 'none',
                                    background: (loading || code.replace(/\D/g, '').length !== 6)
                                        ? '#94A3B8'
                                        : 'linear-gradient(135deg, #003B73 0%, #0284C7 100%)',
                                    color: '#FFFFFF', fontSize: '0.92rem', fontWeight: 700,
                                    cursor: loading ? 'wait' : 'pointer',
                                    display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px',
                                }}
                            >
                                {loading ? 'Verificando...' : 'Ingresar a mi Portal'} <ArrowRight size={17} />
                            </button>

                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', fontSize: '0.76rem' }}>
                                <button
                                    type="button"
                                    onClick={() => { setStep('dni'); setCode(''); setError(''); autoSubmittedRef.current = false; }}
                                    style={{
                                        background: 'none', border: 'none', color: '#64748B',
                                        fontWeight: 600, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '3px', padding: 0,
                                    }}
                                >
                                    <ChevronLeft size={15} /> Cambiar DNI
                                </button>

                                {resendCountdown > 0 ? (
                                    <span style={{ color: '#64748B', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                                        <Clock size={13} /> Reenviar en {formattedCountdown}
                                    </span>
                                ) : (
                                    <button
                                        type="button"
                                        disabled={resending}
                                        onClick={() => requestOtpForDni(dni.replace(/\D/g, ''), true)}
                                        style={{
                                            background: 'none', border: 'none', color: '#0284C7',
                                            fontWeight: 700, cursor: 'pointer', padding: 0,
                                        }}
                                    >
                                        {resending ? 'Reenviando...' : 'Reenviar código'}
                                    </button>
                                )}
                            </div>
                        </form>
                    )}

                    {/* Micro-accesos útiles antes de loguearse */}
                    <div className="sa-quick-grid">
                        <button type="button" className="sa-quick-btn" onClick={() => setQuickModal('sedes')}>
                            <MapPin size={17} color="#003B73" />
                            <span>Sedes y mapas</span>
                        </button>
                        <button type="button" className="sa-quick-btn" onClick={() => setQuickModal('guardia')}>
                            <PhoneCall size={17} color="#DC2626" />
                            <span>Guardia 24 hs</span>
                        </button>
                        <button type="button" className="sa-quick-btn" onClick={() => setQuickModal('whatsapp')}>
                            <HelpCircle size={17} color="#0284C7" />
                            <span>¿Otro WhatsApp?</span>
                        </button>
                    </div>

                    {/* Pie institucional limpio */}
                    <div style={{
                        marginTop: '20px', paddingTop: '14px', borderTop: '1px solid #F1F5F9',
                        display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '7px',
                        fontSize: '0.71rem', color: '#64748B', textAlign: 'center',
                    }}>
                        <ShieldCheck size={15} color="#059669" style={{ flexShrink: 0 }} />
                        <span>Conexión cifrada · Protección de datos Ley 25.326 y Ley 26.529</span>
                    </div>
                </div>
            </div>

            {/* ─── MODAL / SHEET DE ACCESOS RÁPIDOS PÚBLICOS ─── */}
            {quickModal && (
                <div
                    onClick={() => setQuickModal(null)}
                    style={{
                        position: 'fixed', inset: 0, zIndex: 1000,
                        background: 'rgba(15, 23, 42, 0.55)', backdropFilter: 'blur(4px)',
                        display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px',
                    }}
                >
                    <div
                        onClick={(e) => e.stopPropagation()}
                        style={{
                            width: '100%', maxWidth: '430px', background: '#FFFFFF',
                            borderRadius: '20px', overflow: 'hidden',
                            boxShadow: '0 24px 60px rgba(0, 0, 0, 0.25)',
                        }}
                    >
                        <div style={{
                            padding: '16px 20px', background: '#003B73', color: '#FFFFFF',
                            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                        }}>
                            <div style={{ fontWeight: 800, fontSize: '0.95rem' }}>
                                {quickModal === 'sedes' && '📍 Sedes Sanatorio Argentino'}
                                {quickModal === 'guardia' && '🚨 Guardia y Urgencias 24 hs'}
                                {quickModal === 'whatsapp' && '💬 ¿Cambiaste tu número de WhatsApp?'}
                            </div>
                            <button
                                type="button"
                                onClick={() => setQuickModal(null)}
                                style={{
                                    border: 'none', background: 'rgba(255,255,255,0.16)', color: '#FFFFFF',
                                    width: '30px', height: '30px', borderRadius: '8px', cursor: 'pointer',
                                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                                }}
                            >
                                <X size={16} />
                            </button>
                        </div>

                        <div style={{ padding: '18px 20px', display: 'flex', flexDirection: 'column', gap: '10px', fontSize: '0.82rem', color: '#334155' }}>
                            {quickModal === 'sedes' && SEDES_SANATORIO.map((s) => (
                                <div key={s.nombre} style={{ padding: '11px 12px', borderRadius: '12px', background: '#F8FAFC', border: '1px solid #E2E8F0' }}>
                                    <div style={{ fontWeight: 800, color: '#003B73' }}>{s.nombre}</div>
                                    <div style={{ fontSize: '0.78rem', color: '#0F172A', marginTop: '2px' }}>{s.direccion}</div>
                                    <div style={{ fontSize: '0.72rem', color: '#64748B', marginTop: '2px' }}>{s.detalle}</div>
                                    <a
                                        href={s.maps}
                                        target="_blank"
                                        rel="noreferrer"
                                        style={{
                                            display: 'inline-flex', alignItems: 'center', gap: '4px', marginTop: '6px',
                                            fontSize: '0.74rem', fontWeight: 700, color: '#0284C7', textDecoration: 'none',
                                        }}
                                    >
                                        Abrir en Google Maps <ExternalLink size={12} />
                                    </a>
                                </div>
                            ))}

                            {quickModal === 'guardia' && (
                                <>
                                    <div style={{ padding: '13px 14px', borderRadius: '12px', background: '#FEF2F2', border: '1px solid #FECACA', color: '#991B1B' }}>
                                        <strong>Guardias Activas las 24 horas</strong>
                                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '8px', marginBottom: '8px' }}>
                                            {['Clínica Médica', 'Pediátrica', 'Gineco-Obstétrica', 'Traumatología', 'Cardiología'].map(g => (
                                                <span key={g} style={{
                                                    padding: '3px 9px', borderRadius: '999px',
                                                    background: '#FFFFFF', border: '1px solid #FCA5A5',
                                                    color: '#991B1B', fontSize: '0.73rem', fontWeight: 700,
                                                }}>
                                                    {g}
                                                </span>
                                            ))}
                                        </div>
                                        <div style={{ fontSize: '0.78rem' }}>
                                            Atención presencial las 24 horas en <strong>San Luis 433 (Oeste)</strong>, Capital, San Juan.
                                        </div>
                                    </div>
                                    <a
                                        href="https://www.google.com/maps/search/?api=1&query=San+Luis+433+Oeste+San+Juan+Argentina"
                                        target="_blank"
                                        rel="noreferrer"
                                        style={{
                                            display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px',
                                            padding: '12px', borderRadius: '12px', background: '#003B73', color: '#FFFFFF',
                                            fontWeight: 800, textDecoration: 'none',
                                        }}
                                    >
                                        <MapPin size={16} /> Cómo llegar a la Guardia (Google Maps)
                                    </a>
                                </>
                            )}

                            {quickModal === 'whatsapp' && (
                                <>
                                    <p style={{ margin: 0, lineHeight: 1.5 }}>
                                        El código de acceso se envía al número de celular registrado en tu ficha del Sanatorio. Si cambiaste tu WhatsApp o es tu primera vez, escribinos para actualizarlo en el acto:
                                    </p>
                                    <a
                                        href="https://wa.me/5492644106880?text=Hola%2C%20necesito%20actualizar%20mi%20n%C3%BAmero%20de%20WhatsApp%20para%20ingresar%20al%20Portal%20del%20Paciente."
                                        target="_blank"
                                        rel="noreferrer"
                                        style={{
                                            display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px',
                                            padding: '12px', borderRadius: '12px', background: '#16A34A', color: '#FFFFFF',
                                            fontWeight: 800, textDecoration: 'none',
                                        }}
                                    >
                                        <MessageCircle size={16} /> Actualizar mi número por WhatsApp
                                    </a>
                                </>
                            )}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
