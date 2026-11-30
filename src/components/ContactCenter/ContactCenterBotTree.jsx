import React, { useState, useEffect, useMemo } from 'react';
import {
    Save, RotateCcw, Play, Search, CheckCircle2,
    Loader2, Radio, Database, Sparkles
} from 'lucide-react';
import {
    LIVE_BOT_FLOW_NODES,
    LIVE_BOT_FLOW_GROUPS,
    AUTOMATED_SALUS_FLOWS
} from './botTreeData';

/**
 * ContactCenterBotTree
 * Editor minimalista y 100% conectado en vivo con `whatsapp-webhook`.
 * Cada edición se guarda en `app_config.contact_center_bot_overrides` y
 * modifica directamente lo que el Bot de WhatsApp responde (caché 15s).
 */
export default function ContactCenterBotTree({
    botOverrides = {},
    onSaveOverrides,
    onTestNode,
    saving = false
}) {
    const [selectedKey, setSelectedKey] = useState(LIVE_BOT_FLOW_NODES[0].key);
    const [searchQuery, setSearchQuery] = useState('');
    const [draftText, setDraftText] = useState('');

    const selectedNode = useMemo(
        () => LIVE_BOT_FLOW_NODES.find(n => n.key === selectedKey) || LIVE_BOT_FLOW_NODES[0],
        [selectedKey]
    );

    const activeText = useMemo(() => {
        const override = botOverrides?.[selectedNode.key];
        return (typeof override === 'string' && override.trim().length > 0)
            ? override
            : selectedNode.defaultText;
    }, [botOverrides, selectedNode]);

    const isCustomized = Boolean(
        botOverrides?.[selectedNode.key] &&
        botOverrides[selectedNode.key].trim() !== selectedNode.defaultText.trim()
    );

    const hasUnsavedChanges = draftText.trim() !== activeText.trim();

    useEffect(() => {
        setDraftText(activeText);
    }, [selectedNode.key, activeText]);

    const filteredNodes = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        if (!q) return LIVE_BOT_FLOW_NODES;
        return LIVE_BOT_FLOW_NODES.filter(n =>
            n.title.toLowerCase().includes(q) ||
            n.trigger.toLowerCase().includes(q) ||
            n.badge.toLowerCase().includes(q) ||
            (botOverrides?.[n.key] || n.defaultText).toLowerCase().includes(q)
        );
    }, [searchQuery, botOverrides]);

    const handleSaveNode = async () => {
        if (!onSaveOverrides) return;
        const next = { ...(botOverrides || {}) };
        const trimmed = draftText.trim();
        if (!trimmed || trimmed === selectedNode.defaultText.trim()) {
            delete next[selectedNode.key];
        } else {
            next[selectedNode.key] = trimmed;
        }
        await onSaveOverrides(next, selectedNode.title);
    };

    const handleRestoreDefault = async () => {
        if (!window.confirm(`¿Restaurar "${selectedNode.title}" al texto original del bot?`)) return;
        setDraftText(selectedNode.defaultText);
        if (isCustomized && onSaveOverrides) {
            const next = { ...(botOverrides || {}) };
            delete next[selectedNode.key];
            await onSaveOverrides(next, `${selectedNode.title} (restaurado)`);
        }
    };

    const customizedCount = Object.keys(botOverrides || {}).filter(k =>
        botOverrides[k] && botOverrides[k].trim().length > 0
    ).length;

    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {/* Grid principal: Lista izquierda (340px) + Editor enfocado derecha */}
            <div style={{
                display: 'grid',
                gridTemplateColumns: 'minmax(290px, 340px) minmax(0, 1fr)',
                gap: '20px',
                alignItems: 'start'
            }}>
                {/* COLUMNA IZQUIERDA: Pasos reales del Bot */}
                <div style={{
                    background: '#FFFFFF',
                    border: '1px solid #E2E8F0',
                    borderRadius: '12px',
                    overflow: 'hidden',
                    boxShadow: '0 1px 2px rgba(15, 41, 66, 0.04)'
                }}>
                    <div style={{
                        padding: '14px 16px',
                        borderBottom: '1px solid #F1F5F9',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '10px'
                    }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                            <span style={{ fontSize: '0.82rem', fontWeight: 800, color: '#003B73', letterSpacing: '0.02em' }}>
                                MENSAJES DEL BOT ({LIVE_BOT_FLOW_NODES.length})
                            </span>
                            {customizedCount > 0 && (
                                <span style={{
                                    fontSize: '0.7rem',
                                    fontWeight: 700,
                                    color: '#047857',
                                    background: '#ECFDF5',
                                    border: '1px solid #A7F3D0',
                                    padding: '2px 8px',
                                    borderRadius: '999px'
                                }}>
                                    {customizedCount} editado{customizedCount > 1 ? 's' : ''}
                                </span>
                            )}
                        </div>
                        <div style={{ position: 'relative' }}>
                            <Search size={14} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: '#94A3B8' }} />
                            <input
                                type="text"
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                placeholder="Buscar mensaje..."
                                style={{
                                    width: '100%',
                                    padding: '7px 10px 7px 32px',
                                    border: '1px solid #E2E8F0',
                                    borderRadius: '8px',
                                    fontSize: '0.82rem',
                                    color: '#0F172A',
                                    background: '#F8FAFC',
                                    outline: 'none'
                                }}
                            />
                        </div>
                    </div>

                    <div style={{ maxHeight: '600px', overflowY: 'auto', padding: '8px' }}>
                        {LIVE_BOT_FLOW_GROUPS.map(group => {
                            const groupItems = filteredNodes.filter(n => n.group === group.id);
                            if (groupItems.length === 0) return null;
                            return (
                                <div key={group.id} style={{ marginBottom: '12px' }}>
                                    <div style={{
                                        fontSize: '0.68rem',
                                        fontWeight: 700,
                                        color: '#64748B',
                                        textTransform: 'uppercase',
                                        letterSpacing: '0.06em',
                                        padding: '4px 10px 6px'
                                    }}>
                                        {group.label}
                                    </div>
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                                        {groupItems.map(node => {
                                            const active = node.key === selectedNode.key;
                                            const edited = Boolean(
                                                botOverrides?.[node.key] &&
                                                botOverrides[node.key].trim() !== node.defaultText.trim()
                                            );
                                            return (
                                                <button
                                                    key={node.key}
                                                    type="button"
                                                    onClick={() => setSelectedKey(node.key)}
                                                    style={{
                                                        width: '100%',
                                                        textAlign: 'left',
                                                        padding: '10px 12px',
                                                        borderRadius: '8px',
                                                        border: active ? '1px solid #003B73' : '1px solid transparent',
                                                        background: active ? '#EFF6FF' : 'transparent',
                                                        cursor: 'pointer',
                                                        display: 'flex',
                                                        alignItems: 'center',
                                                        justifyContent: 'space-between',
                                                        gap: '8px',
                                                        transition: 'all 0.12s ease'
                                                    }}
                                                >
                                                    <div style={{ minWidth: 0 }}>
                                                        <div style={{
                                                            fontSize: '0.84rem',
                                                            fontWeight: active ? 700 : 600,
                                                            color: active ? '#003B73' : '#1E293B',
                                                            whiteSpace: 'nowrap',
                                                            overflow: 'hidden',
                                                            textOverflow: 'ellipsis'
                                                        }}>
                                                            {node.title}
                                                        </div>
                                                        <div style={{
                                                            fontSize: '0.72rem',
                                                            color: '#64748B',
                                                            marginTop: '2px'
                                                        }}>
                                                            {node.badge}
                                                        </div>
                                                    </div>
                                                    {edited && (
                                                        <span
                                                            title="Personalizado en vivo"
                                                            style={{
                                                                width: '8px',
                                                                height: '8px',
                                                                borderRadius: '50%',
                                                                background: '#10B981',
                                                                flexShrink: 0
                                                            }}
                                                        />
                                                    )}
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>
                            );
                        })}

                        {/* Referencia compacta de flujos dinámicos SALUS */}
                        <div style={{
                            marginTop: '8px',
                            padding: '10px 12px',
                            borderRadius: '8px',
                            background: '#F8FAFC',
                            border: '1px solid #E2E8F0'
                        }}>
                            <div style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: '6px',
                                fontSize: '0.72rem',
                                fontWeight: 700,
                                color: '#475569',
                                marginBottom: '6px'
                            }}>
                                <Database size={13} />
                                Flujos Dinámicos SALUS (Automáticos)
                            </div>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                                {AUTOMATED_SALUS_FLOWS.map(f => (
                                    <div key={f.option} style={{ fontSize: '0.73rem', color: '#64748B', lineHeight: 1.35 }}>
                                        <strong style={{ color: '#334155' }}>{f.option}:</strong> {f.title}
                                    </div>
                                ))}
                            </div>
                        </div>
                    </div>
                </div>

                {/* COLUMNA DERECHA: Editor en vivo del paso seleccionado */}
                <div style={{
                    background: '#FFFFFF',
                    border: '1px solid #E2E8F0',
                    borderRadius: '12px',
                    boxShadow: '0 1px 2px rgba(15, 41, 66, 0.04)',
                    overflow: 'hidden'
                }}>
                    {/* Header del editor */}
                    <div style={{
                        padding: '18px 22px',
                        borderBottom: '1px solid #F1F5F9',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '12px',
                        flexWrap: 'wrap'
                    }}>
                        <div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800, color: '#0F172A' }}>
                                    {selectedNode.title}
                                </h3>
                                <span style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '5px',
                                    fontSize: '0.72rem',
                                    fontWeight: 700,
                                    color: '#047857',
                                    background: '#ECFDF5',
                                    border: '1px solid #A7F3D0',
                                    padding: '2px 9px',
                                    borderRadius: '999px'
                                }}>
                                    <Radio size={11} />
                                    En vivo en WhatsApp
                                </span>
                                {isCustomized && (
                                    <span style={{
                                        fontSize: '0.72rem',
                                        fontWeight: 700,
                                        color: '#003B73',
                                        background: '#EFF6FF',
                                        border: '1px solid #BFDBFE',
                                        padding: '2px 9px',
                                        borderRadius: '999px'
                                    }}>
                                        Personalizado
                                    </span>
                                )}
                            </div>
                            <p style={{ margin: '5px 0 0', fontSize: '0.8rem', color: '#64748B' }}>
                                <strong style={{ color: '#334155' }}>Se dispara cuando:</strong> {selectedNode.trigger}
                            </p>
                        </div>

                        {onTestNode && (
                            <button
                                type="button"
                                onClick={() => onTestNode({
                                    message: selectedNode.testMessage,
                                    nodeId: selectedNode.key,
                                    nodeTitle: selectedNode.title,
                                    patientType: 'registrado'
                                })}
                                style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '6px',
                                    padding: '8px 14px',
                                    borderRadius: '8px',
                                    border: '1px solid #CBD5E1',
                                    background: '#FFFFFF',
                                    color: '#003B73',
                                    fontSize: '0.8rem',
                                    fontWeight: 700,
                                    cursor: 'pointer'
                                }}
                            >
                                <Play size={14} />
                                Probar en Simulador
                            </button>
                        )}
                    </div>

                    {/* Cuerpo del editor */}
                    <div style={{ padding: '20px 22px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
                        <div style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: '12px',
                            flexWrap: 'wrap'
                        }}>
                            <label style={{ fontSize: '0.82rem', fontWeight: 700, color: '#334155' }}>
                                Mensaje que envía el Bot en WhatsApp
                            </label>
                            {selectedNode.variables?.length > 0 && (
                                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                    <span style={{ fontSize: '0.74rem', color: '#64748B' }}>Variable disponible:</span>
                                    {selectedNode.variables.map(v => (
                                        <button
                                            key={v}
                                            type="button"
                                            onClick={() => setDraftText(prev => `${prev}${v}`)}
                                            style={{
                                                padding: '2px 8px',
                                                borderRadius: '6px',
                                                border: '1px solid #BFDBFE',
                                                background: '#EFF6FF',
                                                color: '#003B73',
                                                fontSize: '0.74rem',
                                                fontWeight: 700,
                                                cursor: 'pointer'
                                            }}
                                        >
                                            {v}
                                        </button>
                                    ))}
                                </div>
                            )}
                        </div>

                        <textarea
                            value={draftText}
                            onChange={(e) => setDraftText(e.target.value)}
                            rows={15}
                            style={{
                                width: '100%',
                                padding: '14px 16px',
                                borderRadius: '10px',
                                border: hasUnsavedChanges ? '1.5px solid #003B73' : '1px solid #CBD5E1',
                                background: '#FFFFFF',
                                color: '#0F172A',
                                fontSize: '0.88rem',
                                lineHeight: 1.55,
                                fontFamily: 'ui-sans-serif, system-ui, -apple-system, sans-serif',
                                resize: 'vertical',
                                outline: 'none'
                            }}
                        />

                        <div style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: '12px',
                            flexWrap: 'wrap',
                            paddingTop: '4px'
                        }}>
                            <div style={{ fontSize: '0.76rem', color: '#64748B', display: 'flex', alignItems: 'center', gap: '6px' }}>
                                <Sparkles size={13} color="#003B73" />
                                Al guardar, el Bot de WhatsApp aplica el nuevo texto en menos de 15 segundos.
                            </div>

                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                {(isCustomized || hasUnsavedChanges) && (
                                    <button
                                        type="button"
                                        onClick={handleRestoreDefault}
                                        disabled={saving}
                                        style={{
                                            display: 'inline-flex',
                                            alignItems: 'center',
                                            gap: '6px',
                                            padding: '9px 14px',
                                            borderRadius: '8px',
                                            border: '1px solid #CBD5E1',
                                            background: '#FFFFFF',
                                            color: '#475569',
                                            fontSize: '0.82rem',
                                            fontWeight: 600,
                                            cursor: saving ? 'not-allowed' : 'pointer'
                                        }}
                                    >
                                        <RotateCcw size={14} />
                                        Restaurar original
                                    </button>
                                )}

                                <button
                                    type="button"
                                    onClick={handleSaveNode}
                                    disabled={saving || !hasUnsavedChanges}
                                    style={{
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: '7px',
                                        padding: '9px 18px',
                                        borderRadius: '8px',
                                        border: 'none',
                                        background: hasUnsavedChanges ? '#003B73' : '#CBD5E1',
                                        color: '#FFFFFF',
                                        fontSize: '0.84rem',
                                        fontWeight: 700,
                                        cursor: (saving || !hasUnsavedChanges) ? 'not-allowed' : 'pointer',
                                        transition: 'background 0.15s ease'
                                    }}
                                >
                                    {saving ? (
                                        <Loader2 size={15} className="animate-spin" />
                                    ) : hasUnsavedChanges ? (
                                        <Save size={15} />
                                    ) : (
                                        <CheckCircle2 size={15} />
                                    )}
                                    {saving ? 'Aplicando...' : hasUnsavedChanges ? 'Guardar y aplicar en el Bot' : 'Aplicado en vivo'}
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}
