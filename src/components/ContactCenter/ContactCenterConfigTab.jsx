import React, { useState, useEffect, useRef } from 'react';
import {
    Save, RotateCcw, Copy, Check, Sliders, Zap, Search,
    Play, GitBranch, User, Globe, Plus, Edit3, Trash2,
    RotateCw, Loader2, Radio, ChevronDown, ChevronUp
} from 'lucide-react';
import {
    fetchChatbotConfig,
    saveChatbotConfig,
    saveBotOverrides,
    DEFAULT_CHATBOT_SYSTEM_PROMPT,
    DEFAULT_HANDOFF_NORMAL,
    DEFAULT_HANDOFF_DELAY
} from '../../services/contactCenterService';
import ContactCenterBotTree from './ContactCenterBotTree';
import ContactCenterTestSandbox from './ContactCenterTestSandbox';
import {
    getContactCenterQuickReplies,
    saveQuickReply,
    deleteOrResetQuickReply,
    syncQuickRepliesFromDb
} from '../../data/contactCenterQuickReplies';

const VARIABLE_TAGS = [
    { tag: '{nombre}', label: 'Nombre' },
    { tag: '{dni}', label: 'DNI' },
    { tag: '{cobertura}', label: 'Obra Social' },
    { tag: '{turnos}', label: 'Turnos' },
    { tag: '{bot_name}', label: 'Bot' }
];

const SECTION_TABS = [
    { id: 'quick_replies', label: 'Respuestas Rápidas', icon: Zap },
    { id: 'tree', label: 'Flujograma del Bot', icon: GitBranch },
    { id: 'editor', label: 'Prompt & Parámetros', icon: Sliders },
    { id: 'simulator', label: 'Simulador Sandbox', icon: Play }
];

export default function ContactCenterConfigTab({ currentUser, activeAgent, addToast }) {
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [copied, setCopied] = useState(false);

    // Respuestas Rápidas es la primera pestaña y la vista por defecto
    const [activeSubTab, setActiveSubTab] = useState('quick_replies');

    // Overrides en vivo del Flujograma (app_config.contact_center_bot_overrides)
    const [botOverrides, setBotOverrides] = useState({});

    // Estado del Simulador
    const [sandboxInitialMessage, setSandboxInitialMessage] = useState('');
    const [sandboxInitialPatientType, setSandboxInitialPatientType] = useState('registrado');

    // Estado Respuestas Rápidas
    const currentAgentId = activeAgent?.id || currentUser?.usuario || 'daguilera';
    const [quickRepliesList, setQuickRepliesList] = useState(() => getContactCenterQuickReplies(currentAgentId));
    const [qrFilter, setQrFilter] = useState('');
    const [qrScopeFilter, setQrScopeFilter] = useState('all'); // 'all' | 'me' | 'institutional'
    const [editingQuickReply, setEditingQuickReply] = useState(null);
    const [isSavingQuickReply, setIsSavingQuickReply] = useState(false);

    // Estado Prompt & Parámetros en vivo
    const [systemPrompt, setSystemPrompt] = useState(DEFAULT_CHATBOT_SYSTEM_PROMPT);
    const [botName, setBotName] = useState('Betina');
    const [model, setModel] = useState('gpt-5.4-mini');
    const [temperature, setTemperature] = useState('0.3');
    const [handoffNormal, setHandoffNormal] = useState(DEFAULT_HANDOFF_NORMAL);
    const [handoffDelay, setHandoffDelay] = useState(DEFAULT_HANDOFF_DELAY);
    const [delayThreshold, setDelayThreshold] = useState(5);
    const [inactivityTimeout, setInactivityTimeout] = useState(15);
    const [unassignedQueueCount, setUnassignedQueueCount] = useState(0);
    const [showHandoffMessages, setShowHandoffMessages] = useState(false);

    const textareaRef = useRef(null);

    // Sincronizar Respuestas Rápidas desde BD
    useEffect(() => {
        syncQuickRepliesFromDb(currentAgentId)
            .then(list => {
                if (list && list.length > 0) setQuickRepliesList(list);
            })
            .catch(() => {});
    }, [currentAgentId]);

    // Cargar configuración real activa del Bot
    const loadConfig = async () => {
        setLoading(true);
        try {
            const cfg = await fetchChatbotConfig();
            setSystemPrompt(cfg.systemPrompt || DEFAULT_CHATBOT_SYSTEM_PROMPT);
            setBotName(cfg.botName || 'Betina');
            setModel(cfg.model || 'gpt-5.4-mini');
            setTemperature(String(cfg.temperature ?? '0.3'));
            setHandoffNormal(cfg.handoffNormal || DEFAULT_HANDOFF_NORMAL);
            setHandoffDelay(cfg.handoffDelay || DEFAULT_HANDOFF_DELAY);
            setDelayThreshold(cfg.delayThreshold ?? 5);
            setInactivityTimeout(cfg.inactivityTimeoutMinutes ?? 15);
            setBotOverrides(cfg.botOverrides || {});
            setUnassignedQueueCount(cfg.unassignedQueueCount || 0);
        } catch (err) {
            console.error('Error cargando configuración del bot:', err);
            addToast?.('Error al cargar la configuración del bot', 'error');
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        loadConfig();
    }, []);

    // Acciones Respuestas Rápidas
    const handleOpenEditQuickReply = (qr) => {
        setEditingQuickReply({
            id: qr.id || null,
            dbId: qr.dbId || null,
            shortcut: qr.shortcut || '',
            originalShortcut: qr.shortcut || '',
            title: qr.title || '',
            content: qr.content || '',
            category: qr.category || 'general',
            isPersonal: Boolean(qr.isPersonal),
            isNew: false
        });
    };

    const handleOpenNewQuickReply = () => {
        setEditingQuickReply({
            id: null,
            dbId: null,
            shortcut: '',
            originalShortcut: '',
            title: '',
            content: '',
            category: 'general',
            isPersonal: true,
            isNew: true
        });
    };

    const handleSaveQuickReplyAction = async (scope) => {
        if (!editingQuickReply) return;
        const cleanShortcut = editingQuickReply.shortcut.replace(/^\//, '').trim();
        if (!cleanShortcut) {
            addToast?.('Indicá un comando o atajo (ej: rx o saludo)', 'error');
            return;
        }
        if (!editingQuickReply.content.trim()) {
            addToast?.('El contenido del mensaje no puede estar vacío', 'error');
            return;
        }

        setIsSavingQuickReply(true);
        try {
            const updatedList = await saveQuickReply({
                id: editingQuickReply.dbId || editingQuickReply.id,
                shortcut: cleanShortcut,
                originalShortcut: editingQuickReply.originalShortcut,
                title: editingQuickReply.title.trim() || cleanShortcut,
                content: editingQuickReply.content.trim(),
                category: editingQuickReply.category || 'general',
                scope,
                agentId: currentAgentId
            });

            setQuickRepliesList(updatedList);
            setEditingQuickReply(null);
            addToast?.(
                scope === 'me'
                    ? `Atajo "/${cleanShortcut}" guardado solo para tu usuario`
                    : `Atajo "/${cleanShortcut}" guardado para todo el equipo`,
                'success'
            );
        } catch (err) {
            console.error('Error guardando atajo:', err);
            addToast?.(`Error al guardar: ${err.message || 'Intentá nuevamente'}`, 'error');
        } finally {
            setIsSavingQuickReply(false);
        }
    };

    const handleResetOrDeleteQuickReply = async (qr, forceMode = null) => {
        const isPersonalOverride = qr.isPersonal && (qr.hasInstitutionalBase || qr.hasGlobalFallback);
        const mode = forceMode || (isPersonalOverride ? 'reset' : 'delete');
        const scope = mode === 'delete' ? (qr.isPersonal && !isPersonalOverride ? 'me' : 'all') : 'me';
        const confirmMsg = mode === 'reset'
            ? `¿Restablecer "/${qr.shortcut}" a la versión oficial del equipo?`
            : `¿Eliminar la plantilla "/${qr.shortcut}"${scope === 'all' ? ' para todo el Contact Center' : ''}?`;
        if (!window.confirm(confirmMsg)) return;

        setIsSavingQuickReply(true);
        try {
            const updatedList = await deleteOrResetQuickReply(qr, currentAgentId, { mode, scope });
            setQuickRepliesList(updatedList);
            addToast?.(
                mode === 'reset'
                    ? `Plantilla "/${qr.shortcut}" restablecida`
                    : `Plantilla "/${qr.shortcut}" eliminada`,
                'info'
            );
        } catch (err) {
            console.error('Error actualizando atajo:', err);
            addToast?.('Error al eliminar o actualizar la plantilla', 'error');
        } finally {
            setIsSavingQuickReply(false);
        }
    };

    // Guardar override del Flujograma (en vivo en WhatsApp)
    const handleSaveBotOverrides = async (nextOverrides, label = '') => {
        setSaving(true);
        try {
            const userIdentifier = currentUser?.usuario || currentUser?.nombre || 'supervisor';
            const saved = await saveBotOverrides(nextOverrides, userIdentifier);
            setBotOverrides(saved);
            addToast?.(
                label
                    ? `"${label}" actualizado en vivo en el Bot de WhatsApp`
                    : 'Cambios aplicados en vivo en el Bot de WhatsApp',
                'success'
            );
        } catch (err) {
            console.error('Error guardando overrides del bot:', err);
            addToast?.('Error al guardar el mensaje del bot', 'error');
        } finally {
            setSaving(false);
        }
    };

    // Guardar Prompt & Parámetros (en vivo en WhatsApp)
    const handleSavePromptAndParams = async () => {
        if (!systemPrompt.trim()) {
            addToast?.('El System Prompt no puede estar vacío', 'warning');
            return;
        }
        setSaving(true);
        try {
            const userIdentifier = currentUser?.usuario || currentUser?.nombre || 'supervisor';
            await saveChatbotConfig({
                systemPrompt,
                model,
                temperature,
                botName,
                handoffNormal,
                handoffDelay,
                delayThreshold: parseInt(delayThreshold, 10) || 5,
                inactivityTimeoutMinutes: parseInt(inactivityTimeout, 10) || 15,
                user: userIdentifier
            });
            addToast?.('Prompt y parámetros aplicados en vivo al Bot de WhatsApp', 'success');
        } catch (err) {
            console.error('Error guardando parámetros del bot:', err);
            addToast?.('Error al guardar la configuración', 'error');
        } finally {
            setSaving(false);
        }
    };

    const handleResetPromptDefaults = () => {
        if (!window.confirm('¿Restablecer Prompt y Parámetros a los valores predeterminados? Luego debés hacer clic en "Guardar y aplicar al Bot".')) return;
        setSystemPrompt(DEFAULT_CHATBOT_SYSTEM_PROMPT);
        setModel('gpt-5.4-mini');
        setTemperature('0.3');
        setBotName('Betina');
        setHandoffNormal(DEFAULT_HANDOFF_NORMAL);
        setHandoffDelay(DEFAULT_HANDOFF_DELAY);
        setDelayThreshold(5);
        setInactivityTimeout(15);
        addToast?.('Valores restablecidos (pendiente de guardar)', 'info');
    };

    const handleInsertTag = (tag) => {
        const textarea = textareaRef.current;
        if (!textarea) return;
        const start = textarea.selectionStart;
        const end = textarea.selectionEnd;
        const updatedText = systemPrompt.substring(0, start) + tag + systemPrompt.substring(end);
        setSystemPrompt(updatedText);
        setTimeout(() => {
            textarea.focus();
            textarea.setSelectionRange(start + tag.length, start + tag.length);
        }, 40);
    };

    const handleCopyPrompt = () => {
        navigator.clipboard.writeText(systemPrompt);
        setCopied(true);
        setTimeout(() => setCopied(false), 1800);
    };

    const handleTestNodeInSimulator = ({ message, nodeTitle, patientType }) => {
        setSandboxInitialMessage(message);
        setSandboxInitialPatientType(patientType || 'registrado');
        setActiveSubTab('simulator');
        addToast?.(`Paso "${nodeTitle}" cargado en el Simulador`, 'info');
    };

    // Filtrado de Respuestas Rápidas
    const filteredQuickReplies = (() => {
        const cleanQuery = qrFilter.replace(/^\//, '').trim().toLowerCase();
        let base = Array.isArray(quickRepliesList) ? quickRepliesList : [];
        if (cleanQuery) {
            base = base.filter(q =>
                String(q.shortcut || '').toLowerCase().includes(cleanQuery) ||
                String(q.title || '').toLowerCase().includes(cleanQuery) ||
                String(q.content || '').toLowerCase().includes(cleanQuery) ||
                String(q.category || '').toLowerCase().includes(cleanQuery)
            );
        }
        if (qrScopeFilter === 'me') base = base.filter(q => q.isPersonal);
        if (qrScopeFilter === 'institutional') base = base.filter(q => !q.isPersonal);
        return base;
    })();

    return (
        <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: '18px' }}>
            {/* Barra limpia: SOLO los 4 botones de qué quiero hacer */}
            <div style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
                gap: '10px',
                background: '#FFFFFF',
                padding: '8px',
                borderRadius: '12px',
                border: '1px solid #E2E8F0',
                boxShadow: '0 1px 2px rgba(15, 41, 66, 0.04)'
            }}>
                {SECTION_TABS.map(tab => {
                    const Icon = tab.icon;
                    const active = activeSubTab === tab.id;
                    return (
                        <button
                            key={tab.id}
                            type="button"
                            onClick={() => setActiveSubTab(tab.id)}
                            style={{
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                gap: '8px',
                                padding: '12px 14px',
                                borderRadius: '8px',
                                border: 'none',
                                background: active ? '#003B73' : 'transparent',
                                color: active ? '#FFFFFF' : '#475569',
                                fontWeight: active ? 700 : 600,
                                fontSize: '0.86rem',
                                cursor: 'pointer',
                                transition: 'all 0.15s ease'
                            }}
                        >
                            <Icon size={16} />
                            <span>{tab.label}</span>
                        </button>
                    );
                })}
            </div>

            {/* ================================================================= */}
            {/* 1. RESPUESTAS RÁPIDAS (PRIMERA VISTA POR DEFECTO)                 */}
            {/* ================================================================= */}
            {activeSubTab === 'quick_replies' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                    {/* Barra de búsqueda + filtro + botón único de crear */}
                    <div style={{
                        background: '#FFFFFF',
                        border: '1px solid #E2E8F0',
                        borderRadius: '12px',
                        padding: '14px 16px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '12px',
                        flexWrap: 'wrap'
                    }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flex: '1 1 320px', flexWrap: 'wrap' }}>
                            <div style={{ position: 'relative', flex: '1 1 240px', maxWidth: '380px' }}>
                                <Search size={15} style={{ position: 'absolute', left: '11px', top: '50%', transform: 'translateY(-50%)', color: '#94A3B8' }} />
                                <input
                                    type="text"
                                    value={qrFilter}
                                    onChange={(e) => setQrFilter(e.target.value)}
                                    placeholder="Buscar atajo (ej: /rx, laboratorio, turno)..."
                                    style={{
                                        width: '100%',
                                        padding: '8px 12px 8px 34px',
                                        borderRadius: '8px',
                                        border: '1px solid #CBD5E1',
                                        fontSize: '0.84rem',
                                        color: '#0F172A',
                                        outline: 'none'
                                    }}
                                />
                            </div>

                            <div style={{
                                display: 'inline-flex',
                                background: '#F1F5F9',
                                padding: '3px',
                                borderRadius: '8px',
                                gap: '2px'
                            }}>
                                {[
                                    { id: 'all', label: `Todas (${quickRepliesList.length})` },
                                    { id: 'me', label: 'Mis atajos' },
                                    { id: 'institutional', label: 'Equipo' }
                                ].map(opt => (
                                    <button
                                        key={opt.id}
                                        type="button"
                                        onClick={() => setQrScopeFilter(opt.id)}
                                        style={{
                                            padding: '5px 11px',
                                            borderRadius: '6px',
                                            border: 'none',
                                            background: qrScopeFilter === opt.id ? '#FFFFFF' : 'transparent',
                                            color: qrScopeFilter === opt.id ? '#003B73' : '#64748B',
                                            fontSize: '0.78rem',
                                            fontWeight: qrScopeFilter === opt.id ? 700 : 600,
                                            cursor: 'pointer',
                                            boxShadow: qrScopeFilter === opt.id ? '0 1px 2px rgba(0,0,0,0.06)' : 'none'
                                        }}
                                    >
                                        {opt.label}
                                    </button>
                                ))}
                            </div>
                        </div>

                        <button
                            type="button"
                            onClick={handleOpenNewQuickReply}
                            style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '6px',
                                padding: '9px 16px',
                                borderRadius: '8px',
                                border: 'none',
                                background: '#003B73',
                                color: '#FFFFFF',
                                fontSize: '0.84rem',
                                fontWeight: 700,
                                cursor: 'pointer'
                            }}
                        >
                            <Plus size={16} />
                            Nuevo Atajo
                        </button>
                    </div>

                    {/* Grilla limpia de atajos */}
                    {filteredQuickReplies.length === 0 ? (
                        <div style={{
                            background: '#FFFFFF',
                            border: '1px dashed #CBD5E1',
                            borderRadius: '12px',
                            padding: '40px 20px',
                            textAlign: 'center',
                            color: '#64748B',
                            fontSize: '0.88rem'
                        }}>
                            No se encontraron respuestas rápidas para esa búsqueda.
                        </div>
                    ) : (
                        <div style={{
                            display: 'grid',
                            gridTemplateColumns: 'repeat(auto-fill, minmax(340px, 1fr))',
                            gap: '12px'
                        }}>
                            {filteredQuickReplies.map(qr => (
                                <div
                                    key={`${qr.shortcut}-${qr.isPersonal ? 'me' : 'all'}`}
                                    style={{
                                        background: '#FFFFFF',
                                        border: '1px solid #E2E8F0',
                                        borderRadius: '10px',
                                        padding: '14px 16px',
                                        display: 'flex',
                                        flexDirection: 'column',
                                        gap: '8px',
                                        boxShadow: '0 1px 2px rgba(15, 41, 66, 0.03)'
                                    }}
                                >
                                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                                            <span style={{
                                                fontFamily: 'ui-monospace, SFMono-Regular, monospace',
                                                fontSize: '0.82rem',
                                                fontWeight: 800,
                                                color: '#003B73',
                                                background: '#EFF6FF',
                                                border: '1px solid #BFDBFE',
                                                padding: '2px 8px',
                                                borderRadius: '6px',
                                                flexShrink: 0
                                            }}>
                                                /{qr.shortcut}
                                            </span>
                                            <span style={{
                                                fontSize: '0.84rem',
                                                fontWeight: 700,
                                                color: '#0F172A',
                                                whiteSpace: 'nowrap',
                                                overflow: 'hidden',
                                                textOverflow: 'ellipsis'
                                            }}>
                                                {qr.title || qr.shortcut}
                                            </span>
                                        </div>

                                        <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexShrink: 0 }}>
                                            <span style={{
                                                fontSize: '0.68rem',
                                                fontWeight: 700,
                                                padding: '2px 7px',
                                                borderRadius: '999px',
                                                background: qr.isPersonal ? '#F5F3FF' : '#F1F5F9',
                                                color: qr.isPersonal ? '#6D28D9' : '#475569'
                                            }}>
                                                {qr.isPersonal ? 'Personal' : 'Equipo'}
                                            </span>
                                            <button
                                                type="button"
                                                title="Editar atajo"
                                                onClick={() => handleOpenEditQuickReply(qr)}
                                                style={{
                                                    padding: '5px',
                                                    borderRadius: '6px',
                                                    border: 'none',
                                                    background: 'transparent',
                                                    color: '#475569',
                                                    cursor: 'pointer'
                                                }}
                                            >
                                                <Edit3 size={14} />
                                            </button>
                                            {qr.isPersonal && (qr.hasInstitutionalBase || qr.hasGlobalFallback) && (
                                                <button
                                                    type="button"
                                                    title="Restablecer a versión oficial"
                                                    onClick={() => handleResetOrDeleteQuickReply(qr, 'reset')}
                                                    style={{
                                                        padding: '5px',
                                                        borderRadius: '6px',
                                                        border: 'none',
                                                        background: 'transparent',
                                                        color: '#7C3AED',
                                                        cursor: 'pointer'
                                                    }}
                                                >
                                                    <RotateCw size={14} />
                                                </button>
                                            )}
                                            <button
                                                type="button"
                                                title="Eliminar plantilla"
                                                onClick={() => handleResetOrDeleteQuickReply(qr, 'delete')}
                                                style={{
                                                    padding: '5px',
                                                    borderRadius: '6px',
                                                    border: 'none',
                                                    background: 'transparent',
                                                    color: '#DC2626',
                                                    cursor: 'pointer'
                                                }}
                                            >
                                                <Trash2 size={14} />
                                            </button>
                                        </div>
                                    </div>

                                    <p style={{
                                        margin: 0,
                                        fontSize: '0.8rem',
                                        color: '#475569',
                                        lineHeight: 1.45,
                                        whiteSpace: 'pre-line',
                                        display: '-webkit-box',
                                        WebkitLineClamp: 3,
                                        WebkitBoxOrient: 'vertical',
                                        overflow: 'hidden'
                                    }}>
                                        {qr.content}
                                    </p>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            )}

            {/* ================================================================= */}
            {/* 2. FLUJOGRAMA DEL BOT (EN VIVO EN WHATSAPP)                       */}
            {/* ================================================================= */}
            {activeSubTab === 'tree' && (
                <ContactCenterBotTree
                    botOverrides={botOverrides}
                    onSaveOverrides={handleSaveBotOverrides}
                    onTestNode={handleTestNodeInSimulator}
                    saving={saving}
                />
            )}

            {/* ================================================================= */}
            {/* 3. PROMPT & PARÁMETROS (EN VIVO EN WHATSAPP)                      */}
            {/* ================================================================= */}
            {activeSubTab === 'editor' && (
                <div style={{
                    display: 'grid',
                    gridTemplateColumns: 'minmax(280px, 320px) minmax(0, 1fr)',
                    gap: '20px',
                    alignItems: 'start'
                }}>
                    {/* Columna Izquierda: Parámetros reales que lee whatsapp-webhook */}
                    <div style={{
                        background: '#FFFFFF',
                        border: '1px solid #E2E8F0',
                        borderRadius: '12px',
                        padding: '18px 20px',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '14px',
                        boxShadow: '0 1px 2px rgba(15, 41, 66, 0.04)'
                    }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                            <h3 style={{ margin: 0, fontSize: '0.92rem', fontWeight: 800, color: '#003B73' }}>
                                Parámetros del Bot
                            </h3>
                            <span style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                                fontSize: '0.7rem',
                                fontWeight: 700,
                                color: '#047857',
                                background: '#ECFDF5',
                                padding: '2px 8px',
                                borderRadius: '999px'
                            }}>
                                <Radio size={10} />
                                En vivo
                            </span>
                        </div>

                        <div>
                            <label style={{ display: 'block', fontSize: '0.76rem', fontWeight: 700, color: '#334155', marginBottom: '5px' }}>
                                Nombre del Asistente
                            </label>
                            <input
                                type="text"
                                value={botName}
                                onChange={(e) => setBotName(e.target.value)}
                                style={{
                                    width: '100%',
                                    padding: '8px 10px',
                                    borderRadius: '8px',
                                    border: '1px solid #CBD5E1',
                                    fontSize: '0.84rem',
                                    color: '#0F172A',
                                    boxSizing: 'border-box'
                                }}
                            />
                        </div>

                        <div>
                            <label style={{ display: 'block', fontSize: '0.76rem', fontWeight: 700, color: '#334155', marginBottom: '5px' }}>
                                Modelo de IA (OpenAI)
                            </label>
                            <select
                                value={model}
                                onChange={(e) => setModel(e.target.value)}
                                style={{
                                    width: '100%',
                                    padding: '8px 10px',
                                    borderRadius: '8px',
                                    border: '1px solid #CBD5E1',
                                    fontSize: '0.84rem',
                                    color: '#0F172A',
                                    background: '#FFFFFF'
                                }}
                            >
                                <option value="gpt-5.4-mini">gpt-5.4-mini (Activo actual)</option>
                                <option value="gpt-4o-mini">gpt-4o-mini</option>
                                <option value="gpt-4o">gpt-4o</option>
                            </select>
                        </div>

                        <div>
                            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
                                <label style={{ fontSize: '0.76rem', fontWeight: 700, color: '#334155' }}>
                                    Temperatura
                                </label>
                                <span style={{ fontSize: '0.76rem', fontWeight: 700, color: '#003B73' }}>
                                    {temperature}
                                </span>
                            </div>
                            <input
                                type="range"
                                min="0"
                                max="1"
                                step="0.1"
                                value={temperature}
                                onChange={(e) => setTemperature(e.target.value)}
                                style={{ width: '100%', accentColor: '#003B73' }}
                            />
                        </div>

                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                            <div>
                                <label style={{ display: 'block', fontSize: '0.74rem', fontWeight: 700, color: '#334155', marginBottom: '5px' }}>
                                    Umbral demora (chats)
                                </label>
                                <input
                                    type="number"
                                    min="1"
                                    max="50"
                                    value={delayThreshold}
                                    onChange={(e) => setDelayThreshold(e.target.value)}
                                    style={{
                                        width: '100%',
                                        padding: '8px 10px',
                                        borderRadius: '8px',
                                        border: '1px solid #CBD5E1',
                                        fontSize: '0.84rem',
                                        boxSizing: 'border-box'
                                    }}
                                />
                            </div>
                            <div>
                                <label style={{ display: 'block', fontSize: '0.74rem', fontWeight: 700, color: '#334155', marginBottom: '5px' }}>
                                    Reinicio menú (min)
                                </label>
                                <input
                                    type="number"
                                    min="5"
                                    max="120"
                                    value={inactivityTimeout}
                                    onChange={(e) => setInactivityTimeout(e.target.value)}
                                    style={{
                                        width: '100%',
                                        padding: '8px 10px',
                                        borderRadius: '8px',
                                        border: '1px solid #CBD5E1',
                                        fontSize: '0.84rem',
                                        boxSizing: 'border-box'
                                    }}
                                />
                            </div>
                        </div>

                        <div style={{
                            padding: '10px 12px',
                            borderRadius: '8px',
                            background: '#F8FAFC',
                            border: '1px solid #E2E8F0',
                            fontSize: '0.76rem',
                            color: '#475569'
                        }}>
                            Cola sin asignar actual: <strong style={{ color: '#003B73' }}>{unassignedQueueCount} chats</strong>
                        </div>
                    </div>

                    {/* Columna Derecha: System Prompt + Mensajes de Derivación */}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                        <div style={{
                            background: '#FFFFFF',
                            border: '1px solid #E2E8F0',
                            borderRadius: '12px',
                            padding: '18px 20px',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '12px',
                            boxShadow: '0 1px 2px rgba(15, 41, 66, 0.04)'
                        }}>
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
                                <div>
                                    <h3 style={{ margin: 0, fontSize: '0.96rem', fontWeight: 800, color: '#0F172A' }}>
                                        System Prompt (Instrucciones de la IA)
                                    </h3>
                                    <p style={{ margin: '2px 0 0', fontSize: '0.76rem', color: '#64748B' }}>
                                        Directivas activas que guían las respuestas conversacionales del bot ({Math.round(systemPrompt.length / 4)} tokens aprox.)
                                    </p>
                                </div>

                                <button
                                    type="button"
                                    onClick={handleCopyPrompt}
                                    style={{
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: '5px',
                                        padding: '6px 11px',
                                        borderRadius: '7px',
                                        border: '1px solid #CBD5E1',
                                        background: '#FFFFFF',
                                        color: '#475569',
                                        fontSize: '0.76rem',
                                        fontWeight: 600,
                                        cursor: 'pointer'
                                    }}
                                >
                                    {copied ? <Check size={13} color="#059669" /> : <Copy size={13} />}
                                    {copied ? 'Copiado' : 'Copiar'}
                                </button>
                            </div>

                            {/* Chips de variables */}
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                                <span style={{ fontSize: '0.72rem', color: '#64748B', fontWeight: 600 }}>Insertar:</span>
                                {VARIABLE_TAGS.map(v => (
                                    <button
                                        key={v.tag}
                                        type="button"
                                        onClick={() => handleInsertTag(v.tag)}
                                        style={{
                                            padding: '3px 8px',
                                            borderRadius: '6px',
                                            border: '1px solid #BFDBFE',
                                            background: '#EFF6FF',
                                            color: '#003B73',
                                            fontSize: '0.72rem',
                                            fontWeight: 700,
                                            cursor: 'pointer'
                                        }}
                                    >
                                        {v.tag}
                                    </button>
                                ))}
                            </div>

                            <textarea
                                ref={textareaRef}
                                value={systemPrompt}
                                onChange={(e) => setSystemPrompt(e.target.value)}
                                rows={14}
                                disabled={loading}
                                style={{
                                    width: '100%',
                                    padding: '12px 14px',
                                    borderRadius: '8px',
                                    border: '1px solid #CBD5E1',
                                    fontSize: '0.84rem',
                                    lineHeight: 1.55,
                                    color: '#0F172A',
                                    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                                    resize: 'vertical',
                                    outline: 'none',
                                    boxSizing: 'border-box'
                                }}
                            />

                            {/* Sección plegable: Mensajes de Derivación a Agente */}
                            <div style={{ borderTop: '1px solid #F1F5F9', paddingTop: '10px' }}>
                                <button
                                    type="button"
                                    onClick={() => setShowHandoffMessages(prev => !prev)}
                                    style={{
                                        width: '100%',
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'space-between',
                                        padding: '8px 10px',
                                        borderRadius: '8px',
                                        border: '1px solid #E2E8F0',
                                        background: '#F8FAFC',
                                        color: '#0F172A',
                                        fontSize: '0.82rem',
                                        fontWeight: 700,
                                        cursor: 'pointer'
                                    }}
                                >
                                    <span>Mensajes de Derivación a Agente (Normal y Alta Demanda)</span>
                                    {showHandoffMessages ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                                </button>

                                {showHandoffMessages && (
                                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginTop: '12px' }}>
                                        <div>
                                            <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 700, color: '#334155', marginBottom: '5px' }}>
                                                Derivación Normal (menos de {delayThreshold} chats)
                                            </label>
                                            <textarea
                                                rows={5}
                                                value={handoffNormal}
                                                onChange={(e) => setHandoffNormal(e.target.value)}
                                                style={{
                                                    width: '100%',
                                                    padding: '10px',
                                                    borderRadius: '8px',
                                                    border: '1px solid #CBD5E1',
                                                    fontSize: '0.8rem',
                                                    lineHeight: 1.45,
                                                    boxSizing: 'border-box'
                                                }}
                                            />
                                        </div>
                                        <div>
                                            <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 700, color: '#334155', marginBottom: '5px' }}>
                                                Derivación con Demora ({delayThreshold}+ chats en cola)
                                            </label>
                                            <textarea
                                                rows={5}
                                                value={handoffDelay}
                                                onChange={(e) => setHandoffDelay(e.target.value)}
                                                style={{
                                                    width: '100%',
                                                    padding: '10px',
                                                    borderRadius: '8px',
                                                    border: '1px solid #CBD5E1',
                                                    fontSize: '0.8rem',
                                                    lineHeight: 1.45,
                                                    boxSizing: 'border-box'
                                                }}
                                            />
                                        </div>
                                    </div>
                                )}
                            </div>

                            {/* Barra final con 1 sola acción principal */}
                            <div style={{
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                paddingTop: '8px',
                                borderTop: '1px solid #F1F5F9',
                                gap: '10px',
                                flexWrap: 'wrap'
                            }}>
                                <button
                                    type="button"
                                    onClick={handleResetPromptDefaults}
                                    disabled={saving}
                                    style={{
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: '6px',
                                        padding: '8px 12px',
                                        borderRadius: '8px',
                                        border: '1px solid #CBD5E1',
                                        background: '#FFFFFF',
                                        color: '#64748B',
                                        fontSize: '0.8rem',
                                        fontWeight: 600,
                                        cursor: 'pointer'
                                    }}
                                >
                                    <RotateCcw size={14} />
                                    Restablecer valores
                                </button>

                                <button
                                    type="button"
                                    onClick={handleSavePromptAndParams}
                                    disabled={saving || loading}
                                    style={{
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: '7px',
                                        padding: '10px 20px',
                                        borderRadius: '8px',
                                        border: 'none',
                                        background: '#003B73',
                                        color: '#FFFFFF',
                                        fontSize: '0.86rem',
                                        fontWeight: 700,
                                        cursor: saving ? 'not-allowed' : 'pointer'
                                    }}
                                >
                                    {saving ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
                                    {saving ? 'Aplicando...' : 'Guardar y aplicar al Bot'}
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* ================================================================= */}
            {/* 4. SIMULADOR SANDBOX                                              */}
            {/* ================================================================= */}
            {activeSubTab === 'simulator' && (
                <ContactCenterTestSandbox
                    systemPrompt={systemPrompt}
                    model={model}
                    temperature={temperature}
                    botName={botName}
                    handoffNormal={handoffNormal}
                    handoffDelay={handoffDelay}
                    delayThreshold={delayThreshold}
                    initialMessage={sandboxInitialMessage}
                    initialPatientType={sandboxInitialPatientType}
                    addToast={addToast}
                />
            )}

            {/* ================================================================= */}
            {/* MODAL EDITOR DE RESPUESTA RÁPIDA (SOLO PARA MÍ vs PARA TODOS)     */}
            {/* ================================================================= */}
            {editingQuickReply && (
                <div
                    style={{
                        position: 'fixed', inset: 0, zIndex: 10050,
                        background: 'rgba(15, 23, 42, 0.55)', backdropFilter: 'blur(3px)',
                        display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px'
                    }}
                    onClick={() => !isSavingQuickReply && setEditingQuickReply(null)}
                >
                    <div
                        onClick={(e) => e.stopPropagation()}
                        style={{
                            background: '#FFFFFF', width: '100%', maxWidth: '560px',
                            borderRadius: '14px', boxShadow: '0 20px 45px rgba(15, 23, 42, 0.22)',
                            display: 'flex', flexDirection: 'column', overflow: 'hidden', border: '1px solid #E2E8F0'
                        }}
                    >
                        <div style={{
                            padding: '16px 20px', borderBottom: '1px solid #E2E8F0',
                            display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                            background: '#003B73', color: '#FFFFFF'
                        }}>
                            <div>
                                <h3 style={{ margin: 0, fontSize: '0.98rem', fontWeight: 700 }}>
                                    {editingQuickReply.isNew ? 'Nueva Respuesta Rápida' : `Editar /${editingQuickReply.shortcut}`}
                                </h3>
                                <p style={{ margin: '2px 0 0', fontSize: '0.73rem', opacity: 0.85 }}>
                                    Sesión activa: {activeAgent?.name || currentAgentId}
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => !isSavingQuickReply && setEditingQuickReply(null)}
                                style={{ border: 'none', background: 'transparent', color: '#FFFFFF', cursor: 'pointer', fontSize: '1.1rem' }}
                            >
                                ✕
                            </button>
                        </div>

                        <div style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '14px', maxHeight: '68vh', overflowY: 'auto' }}>
                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                                <div>
                                    <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 700, color: '#334155', marginBottom: '4px' }}>
                                        Atajo (sin espacios) *
                                    </label>
                                    <div style={{ display: 'flex', alignItems: 'center', border: '1px solid #CBD5E1', borderRadius: '8px', overflow: 'hidden', background: '#F8FAFC' }}>
                                        <span style={{ padding: '0 8px', color: '#003B73', fontWeight: 800 }}>/</span>
                                        <input
                                            type="text"
                                            placeholder="ej: rx, saludo, lab"
                                            value={editingQuickReply.shortcut}
                                            onChange={(e) => setEditingQuickReply(prev => ({ ...prev, shortcut: e.target.value.replace(/^\//, '').toLowerCase().replace(/\s+/g, '') }))}
                                            style={{ flex: 1, border: 'none', background: '#FFFFFF', padding: '8px 10px', fontSize: '0.84rem', outline: 'none' }}
                                        />
                                    </div>
                                </div>

                                <div>
                                    <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 700, color: '#334155', marginBottom: '4px' }}>
                                        Título *
                                    </label>
                                    <input
                                        type="text"
                                        placeholder="ej: Rayos X / Guardia Pasiva"
                                        value={editingQuickReply.title}
                                        onChange={(e) => setEditingQuickReply(prev => ({ ...prev, title: e.target.value }))}
                                        style={{ width: '100%', border: '1px solid #CBD5E1', borderRadius: '8px', padding: '8px 10px', fontSize: '0.84rem', outline: 'none', boxSizing: 'border-box' }}
                                    />
                                </div>
                            </div>

                            <div>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                                    <label style={{ fontSize: '0.75rem', fontWeight: 700, color: '#334155' }}>
                                        Texto del mensaje *
                                    </label>
                                    <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                                        {[
                                            { code: '{{name}}', label: 'Paciente' },
                                            { code: '{{agent_name}}', label: 'Mi Nombre' },
                                            { code: '{{medico}}', label: 'Médico' }
                                        ].map(v => (
                                            <button
                                                key={v.code}
                                                type="button"
                                                onClick={() => setEditingQuickReply(prev => ({
                                                    ...prev,
                                                    content: (prev.content ? prev.content + ' ' : '') + v.code
                                                }))}
                                                style={{
                                                    border: '1px solid #BFDBFE', background: '#EFF6FF', color: '#003B73',
                                                    borderRadius: '5px', padding: '2px 7px', fontSize: '0.68rem', fontWeight: 700,
                                                    cursor: 'pointer'
                                                }}
                                            >
                                                + {v.label}
                                            </button>
                                        ))}
                                    </div>
                                </div>

                                <textarea
                                    rows={6}
                                    placeholder="Escribí el texto de la respuesta rápida..."
                                    value={editingQuickReply.content}
                                    onChange={(e) => setEditingQuickReply(prev => ({ ...prev, content: e.target.value }))}
                                    style={{
                                        width: '100%', border: '1px solid #CBD5E1', borderRadius: '8px',
                                        padding: '10px 12px', fontSize: '0.84rem', lineHeight: 1.5, outline: 'none',
                                        fontFamily: 'inherit', resize: 'vertical', boxSizing: 'border-box'
                                    }}
                                />
                            </div>
                        </div>

                        <div style={{
                            padding: '14px 20px', borderTop: '1px solid #E2E8F0', background: '#F8FAFC',
                            display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap'
                        }}>
                            <button
                                type="button"
                                disabled={isSavingQuickReply}
                                onClick={() => setEditingQuickReply(null)}
                                style={{
                                    padding: '8px 14px', borderRadius: '8px', border: '1px solid #CBD5E1',
                                    background: '#FFFFFF', color: '#475569', fontSize: '0.8rem', fontWeight: 600,
                                    cursor: 'pointer'
                                }}
                            >
                                Cancelar
                            </button>

                            <div style={{ display: 'flex', gap: '8px' }}>
                                <button
                                    type="button"
                                    disabled={isSavingQuickReply}
                                    onClick={() => handleSaveQuickReplyAction('me')}
                                    style={{
                                        padding: '8px 14px', borderRadius: '8px', border: '1px solid #003B73',
                                        background: '#FFFFFF', color: '#003B73', fontSize: '0.8rem', fontWeight: 700,
                                        cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px'
                                    }}
                                >
                                    {isSavingQuickReply ? <Loader2 size={14} className="animate-spin" /> : <User size={14} />}
                                    Solo para mí
                                </button>

                                <button
                                    type="button"
                                    disabled={isSavingQuickReply}
                                    onClick={() => handleSaveQuickReplyAction('all')}
                                    style={{
                                        padding: '8px 14px', borderRadius: '8px', border: 'none',
                                        background: '#003B73', color: '#FFFFFF', fontSize: '0.8rem', fontWeight: 700,
                                        cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px'
                                    }}
                                >
                                    {isSavingQuickReply ? <Loader2 size={14} className="animate-spin" /> : <Globe size={14} />}
                                    Para todo el equipo
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
