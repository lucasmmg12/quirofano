/**
 * CirugiasAutoReplyBar.jsx
 * Selector manual de 3 estados para Respuestas Automáticas de Control de Cirugías (WhatsApp line_b):
 *   - 'off'           → Activo / Operando (sin respuesta automática)
 *   - 'reposo'        → En Reposo (pausa temporal durante la jornada)
 *   - 'fuera_horario' → Fuera de Horario (fin de jornada, Lun-Vie 07:00 a 16:00 hs)
 *
 * Incluye modal para editar ambos mensajes y el tiempo de cooldown anti-spam.
 */
import { useState, useEffect, useCallback } from 'react';
import { Power, PauseCircle, Moon, Settings, X, Check, Clock, AlertCircle } from 'lucide-react';
import { supabase } from '../lib/supabase';

export const DEFAULT_MSG_REPOSO =
    'Gracias por su respuesta. En este momento el sector de Control de Cirugías se encuentra en una breve pausa; en cuanto retomemos, un operador verificará la información enviada. ¡Muchas gracias!';

export const DEFAULT_MSG_FUERA_HORARIO =
    'Gracias por comunicarse con Administración de Cirugías de Sanatorio Argentino. Nuestro horario de atención es de lunes a viernes de 07:00 a 16:00 hs. Su mensaje fue recibido y será verificado a la brevedad en el próximo horario hábil.';

const APP_CONFIG_KEYS = [
    'cirugias_auto_reply_mode',
    'cirugias_auto_reply_enabled',
    'cirugias_auto_reply_message',
    'cirugias_auto_reply_msg_reposo',
    'cirugias_auto_reply_msg_fuera_horario',
    'cirugias_auto_reply_cooldown_min',
    'cirugias_auto_reply_updated_by',
    'cirugias_auto_reply_updated_at',
];

const MODES = [
    {
        id: 'off',
        label: 'Activo',
        shortTitle: 'Operando normalmente (sin respuesta automática)',
        icon: Power,
        activeBg: '#ECFDF5',
        activeColor: '#047857',
        activeBorder: '#6EE7B7',
    },
    {
        id: 'reposo',
        label: 'En Reposo',
        shortTitle: 'Pausa temporal — responde automáticamente avisando que pronto un operador verificará',
        icon: PauseCircle,
        activeBg: '#FFFBEB',
        activeColor: '#B45309',
        activeBorder: '#FCD34D',
    },
    {
        id: 'fuera_horario',
        label: 'Fuera de Horario',
        shortTitle: 'Fuera de jornada laboral (Lun-Vie 07:00 a 16:00 hs)',
        icon: Moon,
        activeBg: '#EEF2FF',
        activeColor: '#3730A3',
        activeBorder: '#A5B4FC',
    },
];

export default function CirugiasAutoReplyBar({ currentUser, addToast, showBanner = true, compact = false }) {
    const [mode, setMode] = useState('off');
    const [msgReposo, setMsgReposo] = useState(DEFAULT_MSG_REPOSO);
    const [msgFueraHorario, setMsgFueraHorario] = useState(DEFAULT_MSG_FUERA_HORARIO);
    const [cooldownMin, setCooldownMin] = useState(60);
    const [updatedBy, setUpdatedBy] = useState('');
    const [updatedAt, setUpdatedAt] = useState('');
    const [saving, setSaving] = useState(false);
    const [showConfigModal, setShowConfigModal] = useState(false);

    // Drafts para el modal de configuración
    const [draftReposo, setDraftReposo] = useState(DEFAULT_MSG_REPOSO);
    const [draftFuera, setDraftFuera] = useState(DEFAULT_MSG_FUERA_HORARIO);
    const [draftCooldown, setDraftCooldown] = useState(60);

    const loadConfig = useCallback(async () => {
        try {
            const { data, error } = await supabase
                .from('app_config')
                .select('key, value')
                .in('key', APP_CONFIG_KEYS);
            if (error) return;
            const map = {};
            for (const row of data || []) map[row.key] = String(row.value || '');

            let resolvedMode = (map.cirugias_auto_reply_mode || '').trim().toLowerCase();
            if (!resolvedMode) {
                resolvedMode = map.cirugias_auto_reply_enabled === 'true' ? 'reposo' : 'off';
            }
            if (!['off', 'reposo', 'fuera_horario'].includes(resolvedMode)) resolvedMode = 'off';

            const reposoText = (map.cirugias_auto_reply_msg_reposo || map.cirugias_auto_reply_message || '').trim() || DEFAULT_MSG_REPOSO;
            const fueraText = (map.cirugias_auto_reply_msg_fuera_horario || '').trim() || DEFAULT_MSG_FUERA_HORARIO;
            const cd = Math.max(5, parseInt(map.cirugias_auto_reply_cooldown_min || '60', 10) || 60);

            setMode(resolvedMode);
            setMsgReposo(reposoText);
            setMsgFueraHorario(fueraText);
            setCooldownMin(cd);
            setUpdatedBy(map.cirugias_auto_reply_updated_by || '');
            setUpdatedAt(map.cirugias_auto_reply_updated_at || '');
        } catch (err) {
            console.warn('[CirugiasAutoReplyBar] Error leyendo app_config:', err);
        }
    }, []);

    useEffect(() => {
        loadConfig();
        const interval = setInterval(loadConfig, 30000);
        return () => clearInterval(interval);
    }, [loadConfig]);

    const operatorName = currentUser?.full_name || currentUser?.nombre || currentUser?.email || 'Operador ADM';

    const handleChangeMode = async (nextMode) => {
        if (saving || nextMode === mode) return;
        setSaving(true);
        const nowIso = new Date().toISOString();
        try {
            const rows = [
                { key: 'cirugias_auto_reply_mode', value: nextMode },
                { key: 'cirugias_auto_reply_enabled', value: nextMode !== 'off' ? 'true' : 'false' },
                { key: 'cirugias_auto_reply_updated_by', value: operatorName },
                { key: 'cirugias_auto_reply_updated_at', value: nowIso },
            ];
            const { error } = await supabase.from('app_config').upsert(rows, { onConflict: 'key' });
            if (error) throw error;

            setMode(nextMode);
            setUpdatedBy(operatorName);
            setUpdatedAt(nowIso);

            const labelMap = {
                off: 'Control de Cirugías en modo ACTIVO (respuestas automáticas desactivadas)',
                reposo: 'Modo EN REPOSO activado — los pacientes recibirán aviso de pausa temporal',
                fuera_horario: 'Modo FUERA DE HORARIO activado — los pacientes recibirán aviso de horario (07:00 a 16:00)',
            };
            addToast?.(labelMap[nextMode], nextMode === 'off' ? 'success' : 'info');
        } catch (err) {
            console.error('[CirugiasAutoReplyBar] Error guardando modo:', err);
            addToast?.('No se pudo actualizar el modo de respuesta automática', 'error');
        } finally {
            setSaving(false);
        }
    };

    const openConfig = () => {
        setDraftReposo(msgReposo);
        setDraftFuera(msgFueraHorario);
        setDraftCooldown(cooldownMin);
        setShowConfigModal(true);
    };

    const handleSaveConfig = async () => {
        setSaving(true);
        try {
            const cleanReposo = (draftReposo || '').trim() || DEFAULT_MSG_REPOSO;
            const cleanFuera = (draftFuera || '').trim() || DEFAULT_MSG_FUERA_HORARIO;
            const cleanCd = Math.max(5, Math.min(1440, parseInt(draftCooldown, 10) || 60));

            const rows = [
                { key: 'cirugias_auto_reply_msg_reposo', value: cleanReposo },
                { key: 'cirugias_auto_reply_message', value: cleanReposo },
                { key: 'cirugias_auto_reply_msg_fuera_horario', value: cleanFuera },
                { key: 'cirugias_auto_reply_cooldown_min', value: String(cleanCd) },
            ];
            const { error } = await supabase.from('app_config').upsert(rows, { onConflict: 'key' });
            if (error) throw error;

            setMsgReposo(cleanReposo);
            setMsgFueraHorario(cleanFuera);
            setCooldownMin(cleanCd);
            setShowConfigModal(false);
            addToast?.('Mensajes automáticos de Control de Cirugías actualizados', 'success');
        } catch (err) {
            console.error('[CirugiasAutoReplyBar] Error guardando textos:', err);
            addToast?.('Error al guardar los mensajes automáticos', 'error');
        } finally {
            setSaving(false);
        }
    };

    const formattedUpdatedAt = updatedAt
        ? new Date(updatedAt).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
        : '';

    return (
        <>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', width: showBanner && mode !== 'off' ? '100%' : 'auto' }}>
                {/* Selector segmentado de 3 estados */}
                <div style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    padding: '3px',
                    background: '#F1F5F9',
                    borderRadius: '10px',
                    border: '1px solid #CBD5E1',
                    flexWrap: 'wrap',
                    alignSelf: 'flex-start',
                }}>
                    {!compact && (
                        <span style={{
                            fontSize: '0.68rem',
                            fontWeight: 700,
                            color: '#475569',
                            padding: '0 6px',
                            textTransform: 'uppercase',
                            letterSpacing: '0.03em',
                        }}>
                            Auto-Respuesta:
                        </span>
                    )}
                    {MODES.map((m) => {
                        const Icon = m.icon;
                        const isActive = mode === m.id;
                        return (
                            <button
                                key={m.id}
                                type="button"
                                disabled={saving}
                                title={m.shortTitle}
                                onClick={() => handleChangeMode(m.id)}
                                style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '5px',
                                    padding: compact ? '4px 9px' : '5px 11px',
                                    borderRadius: '7px',
                                    border: `1px solid ${isActive ? m.activeBorder : 'transparent'}`,
                                    background: isActive ? m.activeBg : 'transparent',
                                    color: isActive ? m.activeColor : '#475569',
                                    fontSize: '0.74rem',
                                    fontWeight: isActive ? 800 : 600,
                                    cursor: saving ? 'wait' : 'pointer',
                                    transition: 'all 0.15s ease',
                                    boxShadow: isActive ? '0 1px 3px rgba(15, 23, 42, 0.08)' : 'none',
                                }}
                            >
                                <Icon size={13} />
                                <span>{m.label}</span>
                            </button>
                        );
                    })}

                    <button
                        type="button"
                        onClick={openConfig}
                        title="Editar textos de En Reposo / Fuera de Horario y cooldown"
                        style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            width: '28px',
                            height: '28px',
                            borderRadius: '7px',
                            border: '1px solid transparent',
                            background: '#FFFFFF',
                            color: '#0D3B66',
                            cursor: 'pointer',
                            marginLeft: '2px',
                        }}
                    >
                        <Settings size={14} />
                    </button>
                </div>

                {/* Banner visible cuando está en Reposo o Fuera de Horario para no olvidarlo activo */}
                {showBanner && mode !== 'off' && (
                    <div style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        flexWrap: 'wrap',
                        gap: '10px',
                        padding: '8px 14px',
                        borderRadius: '10px',
                        background: mode === 'reposo' ? '#FFFBEB' : '#EEF2FF',
                        border: `1.5px solid ${mode === 'reposo' ? '#F59E0B' : '#6366F1'}`,
                        color: mode === 'reposo' ? '#92400E' : '#312E81',
                        fontSize: '0.78rem',
                    }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                            <AlertCircle size={16} />
                            <strong>
                                {mode === 'reposo'
                                    ? 'MODO EN REPOSO ACTIVO'
                                    : 'MODO FUERA DE HORARIO ACTIVO'}
                            </strong>
                            <span>
                                — Todo paciente que escriba a Control de Cirugías recibirá respuesta automática (cooldown {cooldownMin} min).
                            </span>
                            {updatedBy && (
                                <span style={{ opacity: 0.8, fontSize: '0.72rem' }}>
                                    (Activado por {updatedBy}{formattedUpdatedAt ? ` · ${formattedUpdatedAt}` : ''})
                                </span>
                            )}
                        </div>
                        <button
                            type="button"
                            disabled={saving}
                            onClick={() => handleChangeMode('off')}
                            style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '5px',
                                padding: '5px 12px',
                                borderRadius: '8px',
                                border: 'none',
                                background: '#0D3B66',
                                color: '#FFFFFF',
                                fontSize: '0.74rem',
                                fontWeight: 700,
                                cursor: 'pointer',
                            }}
                        >
                            <Power size={13} />
                            Volver a Activo
                        </button>
                    </div>
                )}
            </div>

            {/* Modal de edición de textos y cooldown */}
            {showConfigModal && (
                <div
                    role="dialog"
                    aria-modal="true"
                    onClick={(e) => { if (e.target === e.currentTarget) setShowConfigModal(false); }}
                    style={{
                        position: 'fixed', inset: 0, zIndex: 10100,
                        background: 'rgba(15, 23, 42, 0.5)', backdropFilter: 'blur(4px)',
                        display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px',
                    }}
                >
                    <div style={{
                        width: 'min(580px, 100%)',
                        background: '#FFFFFF',
                        borderRadius: '14px',
                        boxShadow: '0 24px 60px rgba(15, 23, 42, 0.28)',
                        border: '1px solid #CBD5E1',
                        overflow: 'hidden',
                    }}>
                        <div style={{
                            padding: '14px 18px',
                            background: '#0D3B66',
                            color: '#FFFFFF',
                            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                        }}>
                            <div>
                                <div style={{ fontSize: '0.7rem', fontWeight: 700, opacity: 0.85, textTransform: 'uppercase' }}>
                                    Control de Cirugías · WhatsApp (Línea B)
                                </div>
                                <h3 style={{ margin: '2px 0 0', fontSize: '1rem', fontWeight: 800 }}>
                                    Configurar Mensajes Automáticos Manuales
                                </h3>
                            </div>
                            <button
                                type="button"
                                onClick={() => setShowConfigModal(false)}
                                style={{
                                    width: '30px', height: '30px', borderRadius: '50%', border: 'none',
                                    background: 'rgba(255,255,255,0.18)', color: '#FFFFFF',
                                    display: 'inline-flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer',
                                }}
                            >
                                <X size={16} />
                            </button>
                        </div>

                        <div style={{ padding: '18px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
                            <div>
                                <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.78rem', fontWeight: 800, color: '#B45309', marginBottom: '6px' }}>
                                    <PauseCircle size={15} /> Mensaje de modo "En Reposo" (pausa temporal)
                                </label>
                                <textarea
                                    rows={3}
                                    value={draftReposo}
                                    onChange={(e) => setDraftReposo(e.target.value)}
                                    style={{
                                        width: '100%', padding: '10px 12px', borderRadius: '8px',
                                        border: '1px solid #CBD5E1', fontSize: '0.82rem', fontFamily: 'inherit',
                                        resize: 'vertical', boxSizing: 'border-box',
                                    }}
                                />
                            </div>

                            <div>
                                <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.78rem', fontWeight: 800, color: '#3730A3', marginBottom: '6px' }}>
                                    <Moon size={15} /> Mensaje de modo "Fuera de Horario" (Lun–Vie 07:00 a 16:00 hs)
                                </label>
                                <textarea
                                    rows={3}
                                    value={draftFuera}
                                    onChange={(e) => setDraftFuera(e.target.value)}
                                    style={{
                                        width: '100%', padding: '10px 12px', borderRadius: '8px',
                                        border: '1px solid #CBD5E1', fontSize: '0.82rem', fontFamily: 'inherit',
                                        resize: 'vertical', boxSizing: 'border-box',
                                    }}
                                />
                            </div>

                            <div style={{
                                display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px',
                                padding: '10px 12px', borderRadius: '8px', background: '#F8FAFC', border: '1px solid #E2E8F0',
                            }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                    <Clock size={15} color="#0D3B66" />
                                    <div>
                                        <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#0F172A' }}>
                                            Tiempo mínimo entre respuestas al mismo paciente (cooldown)
                                        </div>
                                        <div style={{ fontSize: '0.7rem', color: '#64748B' }}>
                                            Evita repetir el mensaje si el paciente envía varias fotos o textos seguidos.
                                        </div>
                                    </div>
                                </div>
                                <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                                    <input
                                        type="number"
                                        min={5}
                                        max={1440}
                                        value={draftCooldown}
                                        onChange={(e) => setDraftCooldown(e.target.value)}
                                        style={{
                                            width: '72px', padding: '6px 8px', borderRadius: '7px',
                                            border: '1px solid #CBD5E1', fontSize: '0.82rem', fontWeight: 700, textAlign: 'center',
                                        }}
                                    />
                                    <span style={{ fontSize: '0.76rem', color: '#475569', fontWeight: 600 }}>min</span>
                                </div>
                            </div>
                        </div>

                        <div style={{
                            padding: '12px 18px',
                            background: '#F8FAFC',
                            borderTop: '1px solid #E2E8F0',
                            display: 'flex', justifyContent: 'flex-end', gap: '8px',
                        }}>
                            <button
                                type="button"
                                onClick={() => setShowConfigModal(false)}
                                style={{
                                    padding: '7px 14px', borderRadius: '8px',
                                    border: '1px solid #CBD5E1', background: '#FFFFFF',
                                    color: '#334155', fontSize: '0.8rem', fontWeight: 600, cursor: 'pointer',
                                }}
                            >
                                Cancelar
                            </button>
                            <button
                                type="button"
                                disabled={saving}
                                onClick={handleSaveConfig}
                                style={{
                                    display: 'inline-flex', alignItems: 'center', gap: '6px',
                                    padding: '7px 16px', borderRadius: '8px', border: 'none',
                                    background: '#0D3B66', color: '#FFFFFF',
                                    fontSize: '0.8rem', fontWeight: 700, cursor: 'pointer',
                                }}
                            >
                                <Check size={15} />
                                Guardar Configuración
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </>
    );
}
