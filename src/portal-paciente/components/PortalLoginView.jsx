import { useState, useRef } from 'react';
import {
    ShieldCheck, ArrowRight, RefreshCw, MessageCircle,
    Calendar, FileText, Stethoscope, CreditCard, ChevronLeft
} from 'lucide-react';
import { portalAuthApi, setPortalToken } from '../services/portalClient';

export default function PortalLoginView({ onAuthenticated }) {
    const [step, setStep] = useState('dni'); // 'dni' | 'otp'
    const [dni, setDni] = useState('');
    const [code, setCode] = useState('');
    const [maskedPhone, setMaskedPhone] = useState('');
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    const [dniFocused, setDniFocused] = useState(false);
    const otpInputsRef = useRef([]);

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
            setCode('');
            setStep('otp');
            setTimeout(() => otpInputsRef.current[0]?.focus(), 80);
        } catch (err) {
            setError(err.message || 'No pudimos enviar el código de acceso.');
        } finally {
            setLoading(false);
        }
    };

    const submitOtpCode = async (cleanCode) => {
        if (cleanCode.length !== 6) {
            setError('Ingresá el código de 6 dígitos que recibiste por WhatsApp.');
            return;
        }
        setError('');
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

    const handleVerifyOtp = async (e) => {
        e.preventDefault();
        await submitOtpCode(code.replace(/\D/g, ''));
    };

    const handleOtpDigitChange = (index, rawVal) => {
        const digits = rawVal.replace(/\D/g, '');
        if (!digits) {
            const arr = code.padEnd(6, ' ').split('');
            arr[index] = ' ';
            setCode(arr.join('').replace(/\s+$/, ''));
            return;
        }
        if (digits.length > 1) {
            const nextCode = digits.slice(0, 6);
            setCode(nextCode);
            const focusIdx = Math.min(nextCode.length, 5);
            otpInputsRef.current[focusIdx]?.focus();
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

    return (
        <div style={{
            minHeight: '100vh',
            background: 'radial-gradient(circle at 15% 10%, rgba(0, 59, 115, 0.09) 0%, transparent 45%), radial-gradient(circle at 85% 90%, rgba(2, 132, 199, 0.09) 0%, transparent 45%), linear-gradient(180deg, #F8FAFC 0%, #EEF4FA 100%)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '24px 16px',
            fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Display', 'SF Pro Text', 'Inter', system-ui, sans-serif",
            WebkitFontSmoothing: 'antialiased',
        }}>
            <div style={{
                width: '100%',
                maxWidth: '416px',
                background: '#FFFFFF',
                borderRadius: '24px',
                boxShadow: '0 4px 12px rgba(15, 23, 42, 0.04), 0 24px 56px -12px rgba(0, 59, 115, 0.14)',
                border: '1px solid rgba(15, 23, 42, 0.06)',
                overflow: 'hidden',
            }}>
                {/* Hero institucional limpio */}
                <div style={{
                    background: 'linear-gradient(145deg, #002B55 0%, #003B73 55%, #0B5394 100%)',
                    padding: '30px 26px 24px',
                    textAlign: 'center',
                    position: 'relative',
                }}>
                    <div style={{
                        width: '66px',
                        height: '66px',
                        margin: '0 auto 14px',
                        borderRadius: '18px',
                        background: '#FFFFFF',
                        padding: '7px',
                        boxShadow: '0 10px 26px rgba(0, 0, 0, 0.22)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                    }}>
                        <img
                            src="/logosanatorio.png"
                            alt="Sanatorio Argentino"
                            style={{ width: '100%', height: '100%', objectFit: 'contain' }}
                        />
                    </div>

                    <div style={{
                        fontSize: '0.69rem',
                        fontWeight: 700,
                        color: '#93C5FD',
                        textTransform: 'uppercase',
                        letterSpacing: '0.12em',
                        marginBottom: '4px',
                    }}>
                        Sanatorio Argentino
                    </div>
                    <h1 style={{
                        margin: '0 0 14px',
                        fontSize: '1.48rem',
                        fontWeight: 800,
                        color: '#FFFFFF',
                        letterSpacing: '-0.025em',
                    }}>
                        Portal del Paciente
                    </h1>

                    {/* Chips de beneficios minimalistas */}
                    <div style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '6px',
                        flexWrap: 'wrap',
                    }}>
                        {[
                            { icon: Calendar, label: 'Turnos' },
                            { icon: FileText, label: 'Estudios' },
                            { icon: Stethoscope, label: 'Historia Clínica' },
                        ].map(({ icon: Icon, label }) => (
                            <span key={label} style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                                padding: '4px 10px',
                                borderRadius: '999px',
                                background: 'rgba(255, 255, 255, 0.13)',
                                border: '1px solid rgba(255, 255, 255, 0.18)',
                                color: '#F1F5F9',
                                fontSize: '0.7rem',
                                fontWeight: 600,
                            }}>
                                <Icon size={12} /> {label}
                            </span>
                        ))}
                    </div>
                </div>

                {/* Cuerpo del formulario */}
                <div style={{ padding: '26px 26px 22px' }}>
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
                            <div>
                                <label style={{
                                    display: 'block',
                                    fontSize: '0.78rem',
                                    fontWeight: 700,
                                    color: '#334155',
                                    marginBottom: '7px',
                                }}>
                                    Número de DNI
                                </label>
                                <div style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: '10px',
                                    padding: '0 14px',
                                    borderRadius: '12px',
                                    background: '#F8FAFC',
                                    border: dniFocused ? '1.5px solid #003B73' : '1.5px solid #E2E8F0',
                                    boxShadow: dniFocused ? '0 0 0 4px rgba(0, 59, 115, 0.09)' : 'none',
                                    transition: 'all 0.15s ease',
                                }}>
                                    <CreditCard size={18} color={dniFocused ? '#003B73' : '#94A3B8'} style={{ flexShrink: 0 }} />
                                    <input
                                        type="tel"
                                        inputMode="numeric"
                                        autoComplete="username"
                                        value={dni}
                                        onFocus={() => setDniFocused(true)}
                                        onBlur={() => setDniFocused(false)}
                                        onChange={(e) => setDni(e.target.value.replace(/\D/g, '').slice(0, 9))}
                                        placeholder="Ingresá tu DNI sin puntos"
                                        required
                                        style={{
                                            width: '100%',
                                            padding: '13px 0',
                                            border: 'none',
                                            background: 'transparent',
                                            fontSize: '1.02rem',
                                            fontWeight: 700,
                                            letterSpacing: '0.04em',
                                            color: '#0F172A',
                                            outline: 'none',
                                        }}
                                    />
                                </div>
                                <div style={{ marginTop: '6px', fontSize: '0.72rem', color: '#64748B' }}>
                                    Te enviaremos un código de verificación por WhatsApp para validar tu identidad.
                                </div>
                            </div>

                            <button
                                type="submit"
                                disabled={loading}
                                style={{
                                    width: '100%',
                                    padding: '13px 18px',
                                    borderRadius: '12px',
                                    border: 'none',
                                    background: loading ? '#64748B' : 'linear-gradient(135deg, #003B73 0%, #0284C7 100%)',
                                    color: '#FFFFFF',
                                    fontSize: '0.9rem',
                                    fontWeight: 700,
                                    cursor: loading ? 'wait' : 'pointer',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    gap: '8px',
                                    boxShadow: '0 8px 20px -4px rgba(0, 59, 115, 0.35)',
                                    transition: 'transform 0.12s ease, box-shadow 0.12s ease',
                                }}
                            >
                                {loading ? <RefreshCw size={17} style={{ animation: 'spin 1s linear infinite' }} /> : <MessageCircle size={17} />}
                                {loading ? 'Enviando código...' : 'Continuar con WhatsApp'}
                            </button>
                        </form>
                    ) : (
                        <form onSubmit={handleVerifyOtp} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                            <div style={{
                                padding: '12px 14px',
                                borderRadius: '12px',
                                background: '#F0FDF4',
                                border: '1px solid #BBF7D0',
                                fontSize: '0.79rem',
                                color: '#166534',
                                lineHeight: 1.45,
                            }}>
                                Enviamos un código de 6 dígitos por WhatsApp al <strong>{maskedPhone}</strong>. Es válido por 5 minutos.
                            </div>

                            <div>
                                <label style={{
                                    display: 'block',
                                    fontSize: '0.78rem',
                                    fontWeight: 700,
                                    color: '#334155',
                                    marginBottom: '8px',
                                    textAlign: 'center',
                                }}>
                                    Código de verificación
                                </label>
                                <div
                                    onPaste={handleOtpPaste}
                                    style={{ display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: '8px' }}
                                >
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
                                                width: '100%',
                                                height: '50px',
                                                borderRadius: '12px',
                                                border: code[idx] ? '1.5px solid #003B73' : '1.5px solid #CBD5E1',
                                                background: code[idx] ? '#F0F7FF' : '#F8FAFC',
                                                fontSize: '1.3rem',
                                                fontWeight: 800,
                                                textAlign: 'center',
                                                color: '#003B73',
                                                outline: 'none',
                                                boxSizing: 'border-box',
                                            }}
                                        />
                                    ))}
                                </div>
                            </div>

                            <button
                                type="submit"
                                disabled={loading || code.replace(/\D/g, '').length !== 6}
                                style={{
                                    width: '100%',
                                    padding: '13px 18px',
                                    borderRadius: '12px',
                                    border: 'none',
                                    background: (loading || code.replace(/\D/g, '').length !== 6)
                                        ? '#94A3B8'
                                        : 'linear-gradient(135deg, #003B73 0%, #0284C7 100%)',
                                    color: '#FFFFFF',
                                    fontSize: '0.9rem',
                                    fontWeight: 700,
                                    cursor: loading ? 'wait' : 'pointer',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    gap: '8px',
                                    boxShadow: '0 8px 20px -4px rgba(0, 59, 115, 0.3)',
                                }}
                            >
                                {loading ? 'Verificando...' : 'Ingresar a mi Portal'} <ArrowRight size={17} />
                            </button>

                            <button
                                type="button"
                                onClick={() => { setStep('dni'); setCode(''); setError(''); }}
                                style={{
                                    background: 'none',
                                    border: 'none',
                                    color: '#64748B',
                                    fontSize: '0.78rem',
                                    fontWeight: 600,
                                    cursor: 'pointer',
                                    padding: '4px',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    gap: '4px',
                                }}
                            >
                                <ChevronLeft size={15} /> Cambiar DNI o reenviar código
                            </button>
                        </form>
                    )}

                    {/* Pie institucional limpio */}
                    <div style={{
                        marginTop: '22px',
                        paddingTop: '14px',
                        borderTop: '1px solid #F1F5F9',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '7px',
                        fontSize: '0.71rem',
                        color: '#64748B',
                        textAlign: 'center',
                    }}>
                        <ShieldCheck size={15} color="#059669" style={{ flexShrink: 0 }} />
                        <span>Conexión cifrada · Protección de datos Ley 25.326 y Ley 26.529</span>
                    </div>
                </div>
            </div>
        </div>
    );
}
