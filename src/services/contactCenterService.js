/**
 * contactCenterService.js
 * Servicio de gestión de datos, conversaciones y control de acceso para Contact Center (AsisteClick)
 * Sanatorio Argentino.
 * 
 * Soporta:
 * - 4 Agentes oficiales: Daniela, Sofia, Virginia, Erica (y lmarinero como supervisora)
 * - Bloqueo de asignación exclusiva: Mientras una agente la tenga asignada, nadie más se la puede asociar.
 * - Trazabilidad total: Registra en cada mensaje qué persona respondió y el último en responder.
 * - Conexión híbrida en tiempo real con Supabase whatsapp_messages y BuilderBot.
 */
import { supabase } from '../lib/supabase';
import { getConfigValue, updateConfig } from './configService';
import { sendWhatsAppMessage, normalizeArgentinePhone } from './builderbotApi';
import { sendMetaTemplate, fetchMetaTemplates } from './metaTemplateService';
import { getSalusSyncBaseUrl, getAdmQuiHeaders } from './salusSync';

const STORAGE_ALLOWED_USERS_KEY = 'sa_contact_center_allowed_users';
const CONFIG_KEY = 'contact_center_allowed_users';

// =========================================================================
// FASE 5 — Caché de mensajes por teléfono con TTL de 5 minutos
// Evita queries repetidas a whatsapp_messages cuando una agente vuelve
// a un chat ya visitado dentro de la misma sesión.
// =========================================================================
const _msgCache = new Map();
const MSG_CACHE_TTL = 5 * 60 * 1000; // 5 minutos

function _getCachedMessages(phone) {
    const entry = _msgCache.get(phone);
    if (!entry) return null;
    if (Date.now() - entry.fetchedAt > MSG_CACHE_TTL) {
        _msgCache.delete(phone);
        return null;
    }
    return entry.messages;
}

function _setCachedMessages(phone, messages) {
    _msgCache.set(phone, { messages, fetchedAt: Date.now() });
}

/** Invalida la caché de un teléfono específico (llamar al enviar un mensaje nuevo) */
export function invalidateMessageCache(phone) {
    if (phone) _msgCache.delete(phone);
}

/** Agrega o fusiona un mensaje en la caché existente sin invalidarla (para mensajes RealTime y optimistas) */
export function appendToMessageCache(phone, message) {
    const entry = _msgCache.get(phone);
    if (!entry || !message) return;
    const msgRealId = message.realId ? String(message.realId) : null;
    const msgId = message.id ? String(message.id) : null;
    const existingIdx = entry.messages.findIndex(m =>
        (msgRealId && m.realId && String(m.realId) === msgRealId) ||
        (msgId && m.id && String(m.id) === msgId)
    );
    if (existingIdx >= 0) {
        const prev = entry.messages[existingIdx];
        const merged = {
            ...prev,
            ...message,
            quotedMessage: message.quotedMessage || prev.quotedMessage || message.rawPayload?.quoted_message || prev.rawPayload?.quoted_message || null,
            reactions: (Array.isArray(message.reactions) && message.reactions.length > 0) ? message.reactions : (prev.reactions || []),
            isDeleted: Boolean(message.isDeleted || prev.isDeleted),
            orderAnalysis: message.orderAnalysis || prev.orderAnalysis || null,
            audioTranscription: message.audioTranscription || prev.audioTranscription || null,
            audioUnderstanding: message.audioUnderstanding || prev.audioUnderstanding || null
        };
        const next = [...entry.messages];
        next[existingIdx] = merged;
        entry.messages = next;
    } else {
        entry.messages = [...entry.messages, message];
    }
    entry.fetchedAt = Date.now(); // Refrescar TTL
}

/**
 * Genera un conjunto de variantes exactas de teléfono (con/sin prefijos 54, 549, +, 10 dígitos)
 * para realizar búsquedas ultra-rápidas mediante índices B-Tree (WHERE phone IN (...))
 * evitando por completo escaneos secuenciales y timeouts (error 500) en Supabase.
 */
export function getPhoneVariants(phone) {
    if (!phone) return [];
    const raw = String(phone).trim();
    const clean = raw.replace(/\D/g, '');
    const norm = normalizeArgentinePhone(raw);
    const variants = new Set();
    if (raw) variants.add(raw);
    if (clean) variants.add(clean);
    if (norm) {
        variants.add(norm);
        variants.add(`+${norm}`);
        if (norm.startsWith('549')) {
            const local10 = norm.slice(3);
            variants.add(local10);
            variants.add('54' + local10);
            variants.add(`+54${local10}`);
        }
    }
    if (clean.startsWith('549')) {
        const local10 = clean.slice(3);
        variants.add(local10);
        variants.add('54' + local10);
        variants.add(`+54${local10}`);
    } else if (clean.length === 10) {
        variants.add('549' + clean);
        variants.add('+549' + clean);
        variants.add('54' + clean);
    }
    return Array.from(variants).filter(Boolean);
}

export function formatRelativeTime(dateStr) {
    if (!dateStr) return 'Reciente';
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return 'Reciente';
    const diffMin = Math.round((Date.now() - d.getTime()) / 60000);
    if (diffMin < 1) return 'hace instantes';
    if (diffMin < 60) return `hace ${diffMin} min`;
    const diffHours = Math.round(diffMin / 60);
    if (diffHours < 24) return `hace ${diffHours} h`;
    return d.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' });
}

/**
 * SELECT liviano para whatsapp_messages.
 * En lugar de traer el raw_payload completo (JSON de BuilderBot de varios KB por fila),
 * Postgres extrae solo las rutas JSON que la UI realmente usa. Reduce fuertemente la CPU
 * y el ancho de banda de cada recarga del Contact Center.
 */
export const CC_MESSAGE_SLIM_SELECT = [
    'id', 'phone', 'content', 'direction', 'sender_name', 'media_url', 'media_type', 'created_at', 'line_id',
    'rp_order:raw_payload->order_analysis',
    'rp_audio_t:raw_payload->audio_transcription',
    'rp_trans:raw_payload->transcription',
    'rp_audio_u:raw_payload->audio_understanding',
    'rp_agent:raw_payload->agent',
    'rp_bot:raw_payload->bot',
    'rp_is_bot:raw_payload->is_bot',
    'rp_quote:raw_payload->quoted_message',
    'rp_reactions:raw_payload->reactions',
    'rp_deleted:raw_payload->is_deleted',
    'rp_revoked:raw_payload->revoked',
    'rp_jid:raw_payload->data->key->remoteJid',
    'rp_from:raw_payload->data->from'
].join(', ');

/**
 * Reconstruye un raw_payload mínimo a partir del SELECT liviano,
 * para que el resto del código siga leyendo m.raw_payload.* sin cambios.
 */
export function rehydrateSlimMessage(m) {
    if (!m) return m;
    const {
        rp_order, rp_audio_t, rp_trans, rp_audio_u, rp_agent, rp_bot, rp_is_bot, rp_jid, rp_from,
        rp_quote, rp_reactions, rp_deleted, rp_revoked,
        ...base
    } = m;
    return {
        ...base,
        raw_payload: {
            order_analysis: rp_order ?? undefined,
            audio_transcription: rp_audio_t ?? undefined,
            transcription: rp_trans ?? undefined,
            audio_understanding: rp_audio_u ?? undefined,
            agent: rp_agent ?? undefined,
            bot: rp_bot ?? undefined,
            is_bot: rp_is_bot ?? undefined,
            quoted_message: rp_quote ?? undefined,
            reactions: rp_reactions ?? undefined,
            is_deleted: rp_deleted ?? undefined,
            revoked: rp_revoked ?? undefined,
            data: { key: { remoteJid: rp_jid ?? undefined }, from: rp_from ?? undefined }
        }
    };
}

// Administradores con acceso maestro permanente
export const MASTER_ADMINS = ['lmarinero', 'admin', 'mrodriguez', 'dsantaella', 'jcorrea', 'sfemenia', 'paraya', 'smanzano'];

// 4 Agentes canónicas del Contact Center de Sanatorio Argentino + Supervisor Lucas Marinero
export const CONTACT_CENTER_AGENTS = [
    {
        id: 'daguilera',
        username: 'daguilera',
        legacyId: 'daniela',
        shortName: 'Daniela',
        name: 'Daniela Aguilera',
        fullName: 'Daniela Aguilera',
        aliases: [
            'daguilera', 'daniela', 'aguilera', 'daniela aguilera',
            'ana daniela', 'ana aguilera', 'ana daniela romina aguilera cardozo',
            'aguilera cardozo, daniela romina', 'aguilera cardozo', 'daniela romina'
        ],
        role: 'Atención al Paciente',
        color: '#E11D48',
        avatar: 'DA'
    },
    {
        id: 'solivier',
        username: 'solivier',
        legacyId: 'sofia',
        shortName: 'Sofia',
        name: 'Sofia Olivier',
        fullName: 'Sofia Olivier',
        aliases: ['solivier', 'sofia', 'olivier', 'olivieri', 'sofia olivier', 'sofia olivieri', 'sofia fernanda olivier', 'sofia fernanda olivieri'],
        role: 'Atención al Paciente',
        color: '#8B5CF6',
        avatar: 'SO'
    },
    {
        id: 'vjacques',
        username: 'vjacques',
        legacyId: 'virginia',
        shortName: 'Virginia',
        name: 'Virginia Jacques',
        fullName: 'Virginia Jacques',
        aliases: ['vjacques', 'virginia', 'jacques', 'virginia jacques'],
        role: 'Atención al Paciente',
        color: '#059669',
        avatar: 'VJ'
    },
    {
        id: 'eleal',
        username: 'eleal',
        legacyId: 'erica',
        shortName: 'Erica',
        name: 'Erica Leal',
        fullName: 'Erica Leal',
        aliases: ['eleal', 'erica', 'leal', 'erica leal'],
        role: 'Atención al Paciente',
        color: '#D97706',
        avatar: 'EL'
    },
    {
        id: 'lmarinero',
        username: 'lmarinero',
        legacyId: 'lucas',
        shortName: 'Lucas',
        name: 'Lucas Marinero',
        fullName: 'Lucas Marinero',
        aliases: ['lmarinero', 'lucas', 'marinero', 'lucas marinero'],
        role: 'Supervisor Contact Center',
        color: '#0284C7',
        avatar: 'LM'
    },
];

/**
 * Obtiene únicamente el nombre de pila de la agente (ej: "Erica Leal" -> "Erica")
 * para el envío de plantillas oficiales de Meta WhatsApp.
 */
export function getAgentFirstName(agentOrName) {
    if (!agentOrName) return '';
    if (typeof agentOrName === 'object') {
        if (agentOrName.shortName) return String(agentOrName.shortName).trim();
        const rawObj = String(agentOrName.name || agentOrName.fullName || agentOrName.nombre || '').trim();
        return rawObj.split(/\s+/)[0] || '';
    }
    let raw = String(agentOrName).trim();
    if (!raw) return '';
    if (raw.includes(',')) {
        const afterComma = raw.split(',')[1]?.trim() || raw.split(',')[0]?.trim() || '';
        raw = afterComma;
    }
    const first = raw.split(/\s+/)[0] || '';
    return first ? first.charAt(0).toUpperCase() + first.slice(1) : '';
}

export const CONTACT_CENTER_AUTHORIZED_USERNAMES = [
    'lmarinero', 'admin', 'mrodriguez', 'dsantaella', 'jcorrea', 'sfemenia', 'paraya',
    'daguilera', 'daniela',
    'solivier', 'sofia', 'olivier', 'olivieri',
    'vjacques', 'virginia',
    'eleal', 'erica'
];

/**
 * Valida si el usuario actual es una de las 4 agentes o Lucas Marinero para autorizar envíos de mensajes
 */
export function isUserAuthorizedForContactCenter(user) {
    if (!user) return true; // Fallback permisivo si no hay sesión estricta
    const username = (user.usuario || user.username || user.email || user.id || '').toLowerCase().trim().split('@')[0];
    const nombre = (user.nombre || user.fullName || '').toLowerCase().trim();

    // 0. Master Admins (Acceso total e irrestricto)
    if (MASTER_ADMINS.includes(username)) {
        return true;
    }

    // 1. Lucas Marinero (Supervisor)
    if (
        username.includes('lucas') ||
        username.includes('marinero') ||
        username === 'lmarinero' ||
        username === 'admin' ||
        nombre.includes('lucas') ||
        nombre.includes('marinero')
    ) {
        return true;
    }

    // 2. Daniela Aguilera
    if (username.includes('daniela') || username.includes('aguilera') || username === 'daguilera' || nombre.includes('daniela')) {
        return true;
    }

    // 3. Sofia Olivier (incluye variaciones de username y apellido Olivieri)
    if (
        username.includes('sofia') ||
        username.includes('olivier') ||
        username.includes('solivier') ||
        username.includes('olivieri') ||
        nombre.includes('sofia') ||
        nombre.includes('olivier') ||
        nombre.includes('olivieri')
    ) {
        return true;
    }

    // 4. Virginia Jacques
    if (username.includes('virginia') || username.includes('jacques') || username === 'vjacques' || nombre.includes('virginia')) {
        return true;
    }

    // 5. Erica Leal
    if (username.includes('erica') || username.includes('leal') || username === 'eleal' || nombre.includes('erica')) {
        return true;
    }

    return false;
}

/**
 * Obtiene el objeto de agente a partir de un identificador, username o nombre
 */
export function getAgentById(agentIdOrName) {
    if (!agentIdOrName) return null;
    const clean = String(agentIdOrName).toLowerCase().trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

    // 1. Búsqueda exacta y por alias normalizados
    const directMatch = CONTACT_CENTER_AGENTS.find(a => {
        const id = (a.id || '').toLowerCase();
        const username = (a.username || '').toLowerCase();
        const legacyId = (a.legacyId || '').toLowerCase();
        const name = (a.name || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        const fullName = (a.fullName || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        const aliases = (a.aliases || []).map(x => String(x).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''));

        return id === clean ||
            username === clean ||
            legacyId === clean ||
            name === clean ||
            fullName === clean ||
            aliases.includes(clean);
    });
    if (directMatch) return directMatch;

    // 2. Coincidencia difusa por subcadenas clave (Sofia Olivier / Olivieri)
    if (clean.includes('sofia') || clean.includes('solivier') || clean.includes('olivier') || clean.includes('olivieri')) {
        return CONTACT_CENTER_AGENTS.find(a => a.id === 'solivier');
    }
    if (clean.includes('daniela') || clean.includes('aguilera') || clean.includes('daguilera')) {
        return CONTACT_CENTER_AGENTS.find(a => a.id === 'daguilera');
    }
    if (clean.includes('virginia') || clean.includes('jacques') || clean.includes('vjacques')) {
        return CONTACT_CENTER_AGENTS.find(a => a.id === 'vjacques');
    }
    if (clean.includes('erica') || clean.includes('leal') || clean.includes('eleal')) {
        return CONTACT_CENTER_AGENTS.find(a => a.id === 'eleal');
    }
    if (clean.includes('lucas') || clean.includes('marinero') || clean.includes('lmarinero')) {
        return CONTACT_CENTER_AGENTS.find(a => a.id === 'lmarinero');
    }

    return {
        id: clean,
        name: agentIdOrName,
        fullName: agentIdOrName,
        role: 'Operador Sanatorio',
        color: '#0284C7',
        avatar: (agentIdOrName[0] || 'A').toUpperCase()
    };
}

/**
 * Normaliza un registro de whatsapp_messages a la estructura estándar consumida por la consola
 * Incluye soporte nativo de stickers, respuestas citadas (quotes), reacciones emoji y trazabilidad de mensajes eliminados.
 */
export function normalizeMessage(m) {
    if (!m) return m;
    const isAudio = m.media_type === 'audio' || m.media_type === 'voice' || (m.content && m.content.startsWith('_event_voice_note_')) || (m.media_url && /\.(mp3|ogg|oga|opus|wav|m4a|aac|webm)($|\?)/i.test(m.media_url));
    const isSticker = m.media_type === 'sticker' || (m.content === '[sticker]' && m.media_url) || (m.media_url && m.media_url.endsWith('.webp') && !isAudio);
    const audioTrans = m.raw_payload?.audio_transcription || m.raw_payload?.transcription || (isAudio && m.content && !m.content.startsWith('[') && !m.content.startsWith('_event_') ? m.content.replace(/^🎤\s*"?/, '').replace(/"?$/, '') : null);
    const audioUnder = m.raw_payload?.audio_understanding || null;
    const quotedMessage = m.raw_payload?.quoted_message || m.raw_payload?.quotedMessage || null;
    const reactions = Array.isArray(m.raw_payload?.reactions) ? m.raw_payload.reactions : [];
    const isDeleted = Boolean(m.raw_payload?.is_deleted || m.raw_payload?.revoked || m.raw_payload?.deleted || m.content === '[Mensaje eliminado]');

    const sanitizedRaw = m.raw_payload ? {
        order_analysis: m.raw_payload.order_analysis,
        audio_transcription: audioTrans,
        audio_understanding: audioUnder,
        agent: m.raw_payload.agent,
        bot: m.raw_payload.bot || m.raw_payload.is_bot,
        origen: m.raw_payload.origen || null,
        tipo: m.raw_payload.tipo || m.raw_payload.type || null,
        templateName: m.raw_payload.templateName || null,
        quoted_message: quotedMessage,
        reactions,
        is_deleted: isDeleted,
        revoked: isDeleted
    } : null;

    return {
        id: 'real_' + m.id,
        realId: m.id,
        sender: m.direction === 'incoming' ? 'patient' : (m.direction === 'note' ? 'note' : 'agent'),
        senderName: m.direction === 'incoming' ? (m.sender_name || 'Paciente') : (m.sender_name || 'Sanatorio Argentino'),
        senderAgentId: m.raw_payload?.agent || (m.sender_name ? m.sender_name.toLowerCase() : null),
        agentRole: m.direction === 'incoming' ? null : 'Atención al Paciente',
        tagColor: m.direction === 'incoming' ? null : (getAgentById(m.sender_name)?.color || '#0284C7'),
        type: isAudio ? 'audio' : (isSticker ? 'sticker' : (m.media_type || 'text')),
        mediaType: isSticker ? 'sticker' : m.media_type,
        text: (m.content && !m.content.startsWith('_event_')) ? m.content : '',
        mediaUrl: m.media_url || null,
        quotedMessage,
        reactions,
        isDeleted,
        orderAnalysis: m.raw_payload?.order_analysis || null,
        audioTranscription: audioTrans,
        audioUnderstanding: audioUnder,
        rawPayload: sanitizedRaw,
        isNote: m.direction === 'note',
        created_at: m.created_at,
        timestamp: new Date(m.created_at).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })
    };
}

/**
 * Determina si el estado de un chat es cerrado, archivado o finalizado (sinónimos)
 */
export function isClosedOrArchived(statusOrChat) {
    if (!statusOrChat) return false;
    if (typeof statusOrChat === 'object') {
        if (statusOrChat.closedAt || statusOrChat.closed_at) return true;
        const s = String(statusOrChat.status || '').toLowerCase().trim();
        return s === 'archivado' || s === 'cerrado' || s === 'finalizado' || s === 'resuelto' || s === 'closed' || s === 'archived';
    }
    const clean = String(statusOrChat).toLowerCase().trim();
    return clean === 'archivado' || clean === 'cerrado' || clean === 'finalizado' || clean === 'resuelto' || clean === 'closed' || clean === 'archived';
}

/**
 * Determina si un usuario tiene autorización para acceder al Contact Center.
 */
export function canUserAccessContactCenter(user, allowedUsersList = null) {
    if (!user) return false;
    const username = (user.usuario || user.email || '').toLowerCase().trim().split('@')[0];

    // Master admin siempre tiene acceso
    if (MASTER_ADMINS.includes(username)) {
        return true;
    }

    // Si es una de las 4 agentes autorizadas del Contact Center
    if (['daguilera', 'vjacques', 'solivier', 'eleal', 'daniela', 'sofia', 'virginia', 'erica'].includes(username)) {
        return true;
    }

    // Si se pasa la lista en memoria
    if (Array.isArray(allowedUsersList)) {
        return allowedUsersList.map(u => u.toLowerCase().trim()).includes(username);
    }

    // Consultar caché local
    try {
        const cached = localStorage.getItem(STORAGE_ALLOWED_USERS_KEY);
        if (cached) {
            const list = JSON.parse(cached);
            if (Array.isArray(list) && list.map(u => u.toLowerCase().trim()).includes(username)) {
                return true;
            }
        }
    } catch {
        // ignore
    }

    return false;
}

/**
 * Determina si el usuario logueado es una de las 4 agentes exclusivas del Contact Center
 * (Sofia, Daniela, Erica, Virginia).
 * Estas agentes tienen la vista restringida exclusivamente a:
 * 1. Módulo Contact Center (Consola y Chats, Nueva Conversación, Turnos, Métricas)
 * 2. Módulo Simon IA ENTERO (Chat, Documentos, Gestión de Reglas, Simon Analytics)
 * Ningún otro módulo de la clínica debe estar disponible ni cargarse en memoria para ellas.
 */
export function isContactCenterExclusiveAgent(user) {
    if (!user) return false;
    const username = (user.usuario || user.email || '').toLowerCase().trim().split('@')[0];
    const nombre = (user.nombre || '').toLowerCase().trim();

    // Master admins and supervisors are NEVER restricted
    if (MASTER_ADMINS.includes(username) || username.includes('marinero') || username === 'admin' || username === 'lmarinero') {
        return false;
    }

    const ccUsernames = ['daguilera', 'vjacques', 'solivier', 'eleal', 'daniela', 'sofia', 'virginia', 'erica'];
    if (ccUsernames.includes(username)) return true;

    // Coincidencias por nombre y alias de agente
    if (
        nombre.includes('sofia') || username.includes('sofia') || username.includes('olivier') ||
        nombre.includes('daniela') || username.includes('daniela') || username.includes('aguilera') ||
        nombre.includes('virginia') || username.includes('virginia') || username.includes('jacques') ||
        nombre.includes('erica') || username.includes('erica') || username.includes('leal')
    ) {
        return true;
    }

    return false;
}

/**
 * Obtiene la lista de usuarios autorizados desde Supabase app_config
 */
export async function fetchAllowedUsers() {
    try {
        const value = await getConfigValue(CONFIG_KEY);
        if (value && Array.isArray(value)) {
            localStorage.setItem(STORAGE_ALLOWED_USERS_KEY, JSON.stringify(value));
            return value;
        }
    } catch (err) {
        console.warn('Error al leer allowed users desde app_config:', err);
    }

    try {
        const cached = localStorage.getItem(STORAGE_ALLOWED_USERS_KEY);
        if (cached) {
            return JSON.parse(cached);
        }
    } catch {
        // ignore
    }

    return ['lmarinero', 'daniela', 'sofia', 'virginia', 'erica'];
}

/**
 * Actualiza la lista de usuarios autorizados
 */
export async function updateAllowedUsers(usersList, updatedBy = 'lmarinero') {
    const cleanList = Array.from(new Set([
        'lmarinero', 'daniela', 'sofia', 'virginia', 'erica',
        ...usersList.map(u => u.toLowerCase().trim())
    ]));

    localStorage.setItem(STORAGE_ALLOWED_USERS_KEY, JSON.stringify(cleanList));

    try {
        await updateConfig(CONFIG_KEY, cleanList);
    } catch (err) {
        console.warn('No se pudo persistir en app_config (se guardó en local):', err);
    }

    return cleanList;
}

// =========================================================================
// MOCK DATA BASE DE ALTA FIDELIDAD CON ASIGNACIÓN Y AUDITORÍA
// =========================================================================

export const INITIAL_CHATS = [];

export const SYSTEM_KNOWN_USERS = [
    { usuario: 'lmarinero', nombre: 'Lucas Marinero', rol: 'Supervisor General / Sistemas', avatar: 'LM' },
    { usuario: 'admin', nombre: 'Administrador', rol: 'Administrador General', avatar: 'AD' },
    { usuario: 'sfemenia', nombre: 'Sergio Femenia', rol: 'Dirección / Administrador General', avatar: 'SF' },
    { usuario: 'paraya', nombre: 'Pablo Araya', rol: 'Dirección / Administrador General', avatar: 'PA' },
    { usuario: 'mrodriguez', nombre: 'M. Rodriguez', rol: 'Administrador General', avatar: 'MR' },
    { usuario: 'dsantaella', nombre: 'D. Santaella', rol: 'Administrador General', avatar: 'DS' },
    { usuario: 'daniela', nombre: 'Daniela Aguilera', rol: 'Atención al Paciente / Contact Center', avatar: 'DA' },
    { usuario: 'sofia', nombre: 'Sofia Olivier', rol: 'Atención al Paciente / Contact Center', avatar: 'SO' },
    { usuario: 'virginia', nombre: 'Virginia Jacques', rol: 'Atención al Paciente / Contact Center', avatar: 'VJ' },
    { usuario: 'erica', nombre: 'Erica Leal', rol: 'Atención al Paciente / Contact Center', avatar: 'EL' },
    { usuario: 'jcorrea', nombre: 'Javier Correa', rol: 'Jefatura de Facturación y Altas', avatar: 'JC' },
    { usuario: 'frojo', nombre: 'Florencia Rojo', rol: 'Auditoría Médica y Gobernanza', avatar: 'FR' },
    { usuario: 'marcela', nombre: 'Marcela Quiroga', rol: 'Emisión y Despacho de Pedidos', avatar: 'MQ' }
];

// =========================================================================
// LÓGICA DE ASIGNACIÓN EXCLUSIVA Y CONTROL DE BLOQUEOS (LOCKS)
// =========================================================================

/**
 * Verifica si un chat está bloqueado para el usuario actual.
 * Retorna true si está asignado a otra persona y el usuario actual NO es supervisor (lmarinero).
 */
export function isChatLockedForUser(chat, currentAgentId, currentUser) {
    if (!chat || !chat.assignedTo) return false;
    const username = (currentUser?.usuario || '').toLowerCase().trim();
    if (MASTER_ADMINS.includes(username)) return false; // Supervisor nunca se bloquea

    const assigned = String(chat.assignedTo).toLowerCase().trim();
    const current = String(currentAgentId || username).toLowerCase().trim();

    const agentAssigned = getAgentById(assigned);
    const agentCurrent = getAgentById(current) || getAgentById(username);
    if (agentAssigned && agentCurrent && agentAssigned.id === agentCurrent.id) {
        return false;
    }

    return assigned !== current;
}

/**
 * Asigna una conversación a una agente.
 * Si ya está asignada a otra persona, arroja un error para evitar colisiones.
 */
export function assignChatExclusively(chat, targetAgent, currentUser, { forceReassign = false, reassignNote = '' } = {}) {
    const isSupervisor = MASTER_ADMINS.includes((currentUser?.usuario || '').toLowerCase().trim());

    // Si ya está asignado a otra persona y no es supervisor ni reasignación confirmada
    const currentAssigned = chat.assignedTo ? String(chat.assignedTo).toLowerCase().trim() : null;
    const currentOwner = currentAssigned ? getAgentById(currentAssigned) : null;
    const resolvedTarget = getAgentById(targetAgent?.id || targetAgent);
    const isSameAgent = currentOwner && resolvedTarget && currentOwner.id === resolvedTarget.id;

    if (currentAssigned && !isSameAgent && !isSupervisor && !forceReassign) {
        const ownerName = currentOwner?.name || chat.assignedTo;
        throw new Error(`Esta conversación ya está asignada a ${ownerName}. Mientras la tenga asignada, nadie más puede asociársela.`);
    }

    const now = new Date();
    const timeStr = now.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });


    // Persistir en Supabase contact_center_conversations y APAGAR BOT
    if (chat.phone) {
        const norm = normalizeArgentinePhone(chat.phone);
        supabase.from('contact_center_conversations').upsert({
            phone: norm,
            status: 'abierto',
            assigned_agent_id: targetAgent.id,
            assigned_agent_name: targetAgent.name,
            assigned_at: now.toISOString(),
            bot_active: false, // BOT MUTEADO INMEDIATAMENTE
            closed_at: null, // LIMPIAR CIERRE PREVIO SI EXISTÍA
            resolution_reason: null,
            closed_by_agent_id: null,
            closed_by_agent_name: null,
            updated_at: now.toISOString()
        }, { onConflict: 'phone' }).then(({ error }) => {
            if (error) console.warn('[contact-center] Error guardando asignación:', error.message);
        });
    }

    const updatedChat = {
        ...chat,
        status: 'abierto',
        assignedTo: targetAgent.id,
        assignedToName: targetAgent.name,
        assignedAt: now.toISOString(),
        botActive: false,
        closedAt: null,
        resolutionReason: null,
        closedByAgentId: null,
        closedByAgentName: null,
        messages: [
            ...(chat.messages || []),
            {
                id: 'sys_' + Date.now(),
                sender: 'system',
                text: `${targetAgent.name} se asignó la conversación. El chatbot se ha pausado.`,
                timestamp: timeStr
            }
        ]
    };

    return updatedChat;
}

/**
 * Libera una conversación (vuelve a "sin_asignar").
 * Solo permitido para la agente asignada o la supervisora.
 */
export function unassignChat(chat, currentAgent, currentUser) {
    const isSupervisor = MASTER_ADMINS.includes((currentUser?.usuario || '').toLowerCase().trim());

    if (chat.assignedTo && chat.assignedTo.toLowerCase() !== currentAgent.id.toLowerCase() && !isSupervisor) {
        throw new Error('Solo la agente asignada o la supervisora pueden liberar este chat.');
    }

    const now = new Date();
    const timeStr = now.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });

    // Persistir liberación en Supabase
    if (chat.phone) {
        const norm = normalizeArgentinePhone(chat.phone);
        supabase.from('contact_center_conversations').upsert({
            phone: norm,
            status: 'sin_asignar',
            assigned_agent_id: null,
            assigned_agent_name: null,
            assigned_at: null,
            updated_at: now.toISOString()
        }, { onConflict: 'phone' }).then(({ error }) => {
            if (error) console.warn('[contact-center] Error liberando chat:', error.message);
        });
    }

    const updatedChat = {
        ...chat,
        status: 'sin_asignar',
        assignedTo: null,
        assignedToName: null,
        assignedAt: null,
        messages: [
            ...(chat.messages || []),
            {
                id: 'sys_' + Date.now(),
                sender: 'system',
                text: `${currentAgent.name} liberó la conversación a la cola general`,
                timestamp: timeStr
            }
        ]
    };

    return updatedChat;
}

/**
 * Transfiere una conversación directamente a otra agente.
 */
export function transferChatToAgent(chat, fromAgent, toAgent, currentUser) {
    const isSupervisor = MASTER_ADMINS.includes((currentUser?.usuario || '').toLowerCase().trim());

    if (chat.assignedTo && chat.assignedTo.toLowerCase() !== fromAgent.id.toLowerCase() && !isSupervisor) {
        throw new Error('Solo la agente asignada o la supervisora pueden transferir este chat.');
    }

    const now = new Date();
    const timeStr = now.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });

    if (chat.phone) {
        const norm = normalizeArgentinePhone(chat.phone);
        supabase.from('contact_center_conversations').upsert({
            phone: norm,
            status: 'abierto',
            assigned_agent_id: toAgent.id,
            assigned_agent_name: toAgent.name,
            assigned_at: now.toISOString(),
            bot_active: false,
            updated_at: now.toISOString()
        }, { onConflict: 'phone' }).then(({ error }) => {
            if (error) console.warn('[contact-center] Error transfiriendo chat:', error.message);
        });
    }

    const updatedChat = {
        ...chat,
        status: 'abierto',
        assignedTo: toAgent.id,
        assignedToName: toAgent.name,
        assignedAt: now.toISOString(),
        botActive: false,
        messages: [
            ...(chat.messages || []),
            {
                id: 'sys_' + Date.now(),
                sender: 'system',
                text: `${fromAgent.name} transfirió la conversación a ${toAgent.name}`,
                timestamp: timeStr
            }
        ]
    };

    return updatedChat;
}

// =========================================================================
// CONEXIÓN EN TIEMPO REAL CON SUPABASE WHATSAPP_MESSAGES
// =========================================================================

/**
 * Resuelve y extrae las etiquetas asignadas por el bot o detectadas por intención institucional:
 * - 'Autorización' (cuando el paciente no está pidiendo turno, solamente está pidiendo autorización)
 * - 'Cancelación' (cuando el paciente expresa de forma explícita que quiere cancelar un turno)
 * - 'Reprogramación' (cuando el paciente expresa de forma explícita que quiere cambiar, modificar o reprogramar un turno)
 */
export function resolveConversationTags(conv, messages = []) {
    const tagsSet = new Set();

    // 1. Tags persistidos en la base de datos (contact_center_conversations.tags)
    if (conv?.tags && Array.isArray(conv.tags)) {
        conv.tags.forEach(t => {
            if (t && typeof t === 'string') {
                const norm = t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
                if (norm === 'autorizacion') tagsSet.add('Autorización');
                else if (norm === 'cancelacion') tagsSet.add('Cancelación');
                else if (norm === 'reprogramacion') tagsSet.add('Reprogramación');
                else if (norm === 'turnos online' || norm === 'turnos_online') tagsSet.add('Turnos Online');
                else if (t !== 'Contact Center' && t !== 'WhatsApp') tagsSet.add(t);
            }
        });
    }

    // 2. Análisis de Inteligencia Artificial (ai_summary)
    const aiSummary = conv?.ai_summary || {};
    const aiResumen = String(aiSummary?.resumen_solicitud || '').toLowerCase();
    const aiTipoTramite = String(aiSummary?.tipo_tramite || '').toLowerCase();
    const aiGestionAccion = String(aiSummary?.gestion_turno?.accion || '').toLowerCase();

    // La IA identificó explícitamente cancelación
    const aiIndicatesCancel =
        aiGestionAccion === 'cancelar' ||
        aiTipoTramite.includes('cancel') ||
        /\b(cancelar|cancelo|cancela|cancelen|dar\s+de\s+baja|anular\s+turno)\b/i.test(aiResumen);

    // La IA identificó que el paciente solo pidió consultar / información de turno y no cancelar
    const aiIndicatesConsultationOnly =
        (aiTipoTramite.includes('informacion') || aiTipoTramite.includes('información') || aiTipoTramite.includes('consulta')) &&
        /\b(consultar|consulta|consulto|recordar|recuerda|averiguar|saber\s+fecha)\b/i.test(aiResumen) &&
        !aiIndicatesCancel;

    // 3. Textos de mensajes del PACIENTE en el chat (NUNCA del bot)
    const patientMsgs = (messages || [])
        .filter(m => m.direction === 'incoming' || m.sender === 'patient')
        .map(m => (m.content || m.text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase())
        .slice(0, 15);
    const fullPatientCorpus = patientMsgs.join(' ');

    // El paciente usó expresamente palabras de cancelación en sus mensajes:
    const patientHasExplicitCancel = /\b(cancelar|cancelo|cancela|cancelen|cancelarme|cancelado|anular\s+(?:el\s+|mi\s+|la\s+)?turno|dar\s+de\s+baja\s+(?:el\s+|mi\s+|la\s+)?turno|baja\s+(?:de|del)\s*turno|no\s+voy\s+a\s+poder\s+ir|no\s+puedo\s+asistir)\b/i.test(fullPatientCorpus);

    const motivo = (conv?.motivo_consulta || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const lastMsgNorm = (conv?.last_message_text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const stage = (conv?.bot_stage || '').toLowerCase();
    const isConsultationMotivo = motivo.includes('consulta de turno') || motivo.includes('consultar turno') || motivo.includes('consulta propia') || stage === 'turno_consultado' || stage === 'esperando_dni_turno';

    // 0. TURNOS ONLINE: Conversaciones originadas por envío de la plantilla de Turnos Online duplicados
    const hasTurnosOnlineMsg = (messages || []).some(m => {
        const raw = m.rawPayload || m.raw_payload || {};
        if (
            raw.origen === 'turnos_online_mismo_dia' ||
            raw.tipo === 'aviso_turnos_online_duplicados' ||
            raw.templateName === 'turnos_duplicados'
        ) {
            return true;
        }
        const mText = String(m.text || m.content || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
        return (
            mText.includes('plantilla meta: turnos_duplicados') ||
            mText.includes('mas de un turno agendado') ||
            mText.includes('tenes mas de un turno') ||
            mText.includes('varios turnos online') ||
            (mText.includes('reservaste') && mText.includes('turnos online'))
        );
    });

    const isTurnosOnline =
        motivo.includes('turnos online') ||
        motivo.includes('turnos duplicados') ||
        lastMsgNorm.includes('turnos_duplicados') ||
        lastMsgNorm.includes('mas de un turno agendado') ||
        lastMsgNorm.includes('tenes mas de un turno') ||
        lastMsgNorm.includes('varios turnos online') ||
        hasTurnosOnlineMsg;

    if (isTurnosOnline) {
        tagsSet.add('Turnos Online');
    }

    // A. CANCELACIÓN: Solo cuando expresamente el paciente quiera cancelar o la IA determine trámite de cancelación
    // Si la IA o el motivo determinan que es solo consulta de turno y el paciente no escribió "cancelar/cancelo/cancela", NO ES CANCELACIÓN
    const isCancel = !aiIndicatesConsultationOnly && !isConsultationMotivo && (
        patientHasExplicitCancel ||
        aiIndicatesCancel ||
        stage === 'esperando_confirmacion_cancelacion' ||
        stage === 'cancelacion_completada' ||
        ((motivo.includes('cancelar') || motivo.includes('cancelacion') || motivo.includes('baja de turno')) && !isConsultationMotivo)
    );

    if (isCancel) {
        tagsSet.add('Cancelación');
        tagsSet.delete('Reprogramación');
    } else if (aiIndicatesConsultationOnly || isConsultationMotivo || !patientHasExplicitCancel) {
        // Limpieza: si fue consulta o no hubo intención explícita de cancelar, remover tag de cancelación
        tagsSet.delete('Cancelación');
    }

    // B. REPROGRAMACIÓN: cuando el paciente expresa de forma explícita que quiere cambiar, modificar o reprogramar
    const patientHasExplicitReprog = /\b(reprogramar|reprogramo|reprograma|reprogramen|cambiar\s+(?:el\s+|mi\s+)?turno|modificar\s+(?:el\s+|mi\s+)?turno|mover\s+(?:el\s+|mi\s+)?turno|pasar\s+(?:el\s+|mi\s+)?turno|otro\s+dia|otra\s+fecha)\b/i.test(fullPatientCorpus);
    const aiIndicatesReprog = aiGestionAccion === 'reprogramar' || aiTipoTramite.includes('reprogram') || /\b(reprogramar|cambiar\s+turno)\b/i.test(aiResumen);

    const isReprog = !aiIndicatesConsultationOnly && !isConsultationMotivo && (
        patientHasExplicitReprog ||
        aiIndicatesReprog ||
        stage === 'esperando_preferencia_reprogramacion' ||
        stage === 'esperando_profesional_reprogramacion' ||
        ((motivo.includes('reprogramar') || motivo.includes('reprogramacion') || motivo.includes('modificar turno')) && !isConsultationMotivo)
    );

    if (isReprog && !isCancel) {
        tagsSet.add('Reprogramación');
        tagsSet.delete('Cancelación');
    } else if (aiIndicatesConsultationOnly || isConsultationMotivo || !patientHasExplicitReprog) {
        tagsSet.delete('Reprogramación');
    }

    // C. AUTORIZACIÓN: cuando el paciente no está pidiendo turno, solamente está pidiendo autorización
    const asksTurno =
        motivo.includes('solicitud de turno') ||
        /\b(nuevo\s+turno|sacar\s+turno|pedir\s+turno|solicitar\s+turno)\b/i.test(fullPatientCorpus);

    const isAutoriz =
        (stage === 'esperando_foto_autorizacion' ||
            motivo.includes('autorizacion') ||
            motivo.includes('autorizar') ||
            aiTipoTramite.includes('autoriz') ||
            /\b(autoriz\w*|auditar|auditoria|pedido\s+medico\s+para\s+autorizar|orden\s+para\s+autorizar)\b/i.test(fullPatientCorpus)) &&
        !asksTurno;

    if (isAutoriz && !isCancel && !isReprog) {
        tagsSet.add('Autorización');
    }

    return Array.from(tagsSet);
}

/**
 * Consulta los mensajes reales de la base de datos y los unifica con los chats de demo.
 * Si el usuario envía un mensaje desde su número alternativo de prueba, se crea
 * dinámicamente un chat real en la bandeja "sin_asignar".
 */
export async function fetchLiveAndDemoChats() {
    try {
        // 1. Traer conversaciones estructuradas de contact_center_conversations
        // Prioridad: TODAS las conversaciones activas (sin límite artificial de 200 para evitar que queden pacientes invisibles)
        // + lote de recientes finalizados para resolver CRM y mensajes sin saturar memoria
        const [activeConvRes, archivedConvRes] = await Promise.all([
            supabase
                .from('contact_center_conversations')
                .select('*')
                .not('status', 'in', '("archivado","cerrado","finalizado","resuelto","closed","archived")')
                .order('updated_at', { ascending: false }),
            supabase
                .from('contact_center_conversations')
                .select('*')
                .in('status', ['archivado', 'cerrado', 'finalizado', 'resuelto', 'closed', 'archived'])
                .order('updated_at', { ascending: false })
                .limit(200)
        ]);

        const activeList = activeConvRes.data || [];
        const archivedList = archivedConvRes.data || [];
        const convData = [...activeList, ...archivedList];

        const convByPhone = {};
        convData.forEach(c => {
            if (c.phone) convByPhone[normalizeArgentinePhone(c.phone)] = c;
        });

        // 2. Traer mensajes EXCLUSIVOS de la línea de Contact Center
        // Limit incrementado a 3000 para cubrir todos los chats activos concurrentes sin truncar conversaciones.
        // NOTA: El índice idx_whatsapp_messages_line_created garantiza que esta query sea O(log n).
        const { data: slimMessages, error } = await supabase
            .from('whatsapp_messages')
            .select(CC_MESSAGE_SLIM_SELECT)
            .eq('line_id', 'contact_center')
            .order('created_at', { ascending: false })
            .limit(3000);
        const rawMessages = (slimMessages || []).map(rehydrateSlimMessage);

        if (error) {
            console.warn('[contact-center] Error consultando mensajes:', error);
        }

        // Filtro estricto: solo mensajes de Contact Center (sin newsletters ni otras líneas)
        const realMessages = (rawMessages || []).filter(msg => {
            const rawJid = String(msg.raw_payload?.data?.key?.remoteJid || msg.raw_payload?.data?.from || '');
            if (
                rawJid.includes('newsletter') ||
                rawJid.includes('@g.us') ||
                rawJid.includes('@broadcast') ||
                (msg.phone && (msg.phone.startsWith('5491203') || msg.phone.startsWith('1203')))
            ) {
                return false;
            }
            if (['line_recepciones', 'line_b', 'line_a', 'line_c', 'line_meta'].includes(msg.line_id)) {
                return false;
            }
            return true;
        });

        // Agrupar mensajes reales por teléfono
        const realChatsMap = {};
        realMessages.forEach(msg => {
            if (!msg.phone) return;
            const normPhone = normalizeArgentinePhone(msg.phone);
            if (!realChatsMap[normPhone]) {
                realChatsMap[normPhone] = [];
            }
            realChatsMap[normPhone].push(msg);
        });

        // 3. Resolución complementaria de estado para teléfonos con mensajes
        // Garantiza que chats archivados que quedaron fuera del lote inicial de 60
        // NO resuciten en el frontend como activos ('bot') por falta de registro.
        const missingPhones = Object.keys(realChatsMap).filter(p => !convByPhone[p]);
        if (missingPhones.length > 0) {
            try {
                for (let i = 0; i < missingPhones.length; i += 50) {
                    const batch = missingPhones.slice(i, i + 50);
                    const { data: extraConvs } = await supabase
                        .from('contact_center_conversations')
                        .select('*')
                        .in('phone', batch);

                    (extraConvs || []).forEach(c => {
                        if (c.phone) {
                            convByPhone[normalizeArgentinePhone(c.phone)] = c;
                        }
                    });
                }
            } catch (errMissing) {
                console.warn('[contact-center] Error resolviendo conversaciones complementarias:', errMissing);
            }
        }

        function isHumanAgentMessage(m) {
            if (!m) return false;
            if (m.direction === 'incoming' || m.sender === 'patient') return false;
            if (m.direction === 'note' || m.isNote) return false;
            const sender = String(m.sender_name || m.senderName || '').toLowerCase().trim();
            if (sender === 'bot sanatorio' || sender === 'bot' || sender.startsWith('bot ')) return false;
            if (m.raw_payload?.bot === true || m.rawPayload?.bot === true || m.raw_payload?.is_bot === true) return false;
            if (m.sender === 'system' || m.sender === 'bot') return false;
            return m.direction === 'outgoing' || m.sender === 'agent';
        }

        function calculateWaitingTime(messages, conv, lastDateMs) {
            if (isClosedOrArchived(conv?.status)) {
                return { isWaitingResponse: false, waitingMinutes: 0, waitingTimeText: 'Finalizado', badgeTimeText: 'Finalizado' };
            }
            if (!messages || messages.length === 0) {
                return { isWaitingResponse: false, waitingMinutes: 0, waitingTimeText: 'Sin mensajes', badgeTimeText: 'Sin mensajes' };
            }

            // messages[0] es el más reciente (orden DESC de created_at)
            const latestMsg = messages[0];
            if (isHumanAgentMessage(latestMsg)) {
                return {
                    isWaitingResponse: false,
                    waitingMinutes: 0,
                    waitingTimeText: 'Respondido',
                    badgeTimeText: 'Respondido',
                    lastHumanResponseAt: latestMsg.created_at
                };
            }

            // Encontrar el último mensaje respondido por un agente humano
            const lastHumanIdx = messages.findIndex(m => isHumanAgentMessage(m));
            const unansweredMessages = lastHumanIdx === -1 ? messages : messages.slice(0, lastHumanIdx);

            // Filtrar únicamente mensajes entrantes no respondidos (messages[0] es el más reciente en orden DESC)
            const incomingUnanswered = unansweredMessages.filter(m => m.direction === 'incoming');
            if (incomingUnanswered.length === 0) {
                return { isWaitingResponse: false, waitingMinutes: 0, waitingTimeText: 'Respondido', badgeTimeText: 'Respondido' };
            }

            // Determinar cuándo comenzó la espera de la sesión activa:
            // REGLA DE INACTIVIDAD / NUEVA SESIÓN (30 minutos):
            // Si el paciente vuelve a escribir tras una brecha de inactividad (> 30 minutos sin mensajes)
            // o tras un cierre previo (closed_at), la espera NO debe arrastrar mensajes de hace 8 horas.
            // La espera inicia en el primer mensaje de la ráfaga continua actual.
            const closedAtMs = conv?.closed_at ? new Date(conv.closed_at).getTime() : 0;
            const INACTIVITY_GAP_MS = 30 * 60 * 1000; // 30 minutos de corte de sesión
            let sessionStartMsg = incomingUnanswered[0];

            for (let i = 0; i < incomingUnanswered.length - 1; i++) {
                const currentMsgTime = incomingUnanswered[i].created_at ? new Date(incomingUnanswered[i].created_at).getTime() : 0;
                const olderMsgTime = incomingUnanswered[i + 1].created_at ? new Date(incomingUnanswered[i + 1].created_at).getTime() : 0;

                // Si el mensaje anterior es previo al último cierre formal de la conversación, se corta
                if (closedAtMs > 0 && olderMsgTime <= closedAtMs) {
                    sessionStartMsg = incomingUnanswered[i];
                    break;
                }

                // Si entre el mensaje actual y el anterior hay una brecha de inactividad mayor a 30m, se corta
                if (currentMsgTime - olderMsgTime > INACTIVITY_GAP_MS) {
                    sessionStartMsg = incomingUnanswered[i];
                    break;
                }

                // Si están dentro de la misma ventana de atención continua, extender inicio de espera
                sessionStartMsg = incomingUnanswered[i + 1];
            }

            const waitingSinceMs = sessionStartMsg?.created_at ? new Date(sessionStartMsg.created_at).getTime() : lastDateMs;

            const diffMs = Math.max(0, Date.now() - waitingSinceMs);
            const diffMinutes = Math.floor(diffMs / 60000);

            let waitingTimeText = '';
            if (diffMinutes < 1) {
                waitingTimeText = 'hace instantes';
            } else if (diffMinutes < 60) {
                waitingTimeText = `hace ${diffMinutes} min`;
            } else if (diffMinutes < 1440) {
                const hours = Math.floor(diffMinutes / 60);
                const mins = diffMinutes % 60;
                waitingTimeText = hours < 3 && mins > 0
                    ? `hace ${hours} h ${mins} min`
                    : `hace ${hours} h`;
            } else {
                const days = Math.floor(diffMinutes / 1440);
                waitingTimeText = `hace ${days} d`;
            }

            return {
                isWaitingResponse: true,
                waitingSinceMs,
                waitingMinutes: diffMinutes,
                waitingTimeText: `Sin responder ${waitingTimeText}`,
                badgeTimeText: waitingTimeText
            };
        }

        // Construir chats reales exclusivamente (CERO mocks / demos)
        const realChats = [];
        const allPhones = Array.from(new Set([
            ...Object.keys(convByPhone),
            ...Object.keys(realChatsMap)
        ])).filter(phone => !phone.startsWith('5491203') && !phone.startsWith('1203'));

        allPhones.forEach(phone => {
            try {
                const messages = realChatsMap[phone] || [];
                const conv = convByPhone[phone];
                if (messages.length === 0 && !conv) return;

                const chronological = [...messages].reverse();
                const lastMsg = messages[0] || {};

                // Garantizar timestamp absoluto más reciente entre conversación y mensaje
                const convDateMs = conv?.last_message_at ? new Date(conv.last_message_at).getTime() : 0;
                const msgDateMs = lastMsg?.created_at ? new Date(lastMsg.created_at).getTime() : 0;
                const lastDateMs = Math.max(convDateMs, msgDateMs) || Date.now();
                const lastDateRaw = new Date(lastDateMs).toISOString();

                let lastRespName = 'Paciente';
                let lastRespRole = 'patient';
                if (lastMsg.direction === 'outgoing') {
                    const raw = lastMsg.raw_payload;
                    lastRespName = lastMsg.sender_name || (raw?.agent ? getAgentById(raw.agent).name : 'Sanatorio');
                    lastRespRole = isHumanAgentMessage(lastMsg) ? 'agent' : 'bot';
                }

                const waitingInfo = calculateWaitingTime(messages, conv, lastDateMs);

                // Optimización de Memoria: Limitar a los 60 mensajes más recientes por chat en memoria activa
                // para garantizar máxima fluidez y evitar fugas de memoria en PCs de 4GB/8GB RAM
                const recentMsgs = chronological.slice(-60);

                const formattedMessages = recentMsgs.map(normalizeMessage);

                const formatBirthDate = (val) => {
                    if (!val || val === 'No informada') return 'No informada';
                    if (String(val).includes('/')) return String(val).trim();
                    const parts = String(val).split('T')[0].split('-');
                    if (parts.length === 3) return `${parts[2]}/${parts[1]}/${parts[0]}`;
                    return String(val).trim();
                };

                // Helper de validación de nombres genéricos que NUNCA deben mostrarse como contacto
                const isGenericName = (name) => {
                    if (!name) return true;
                    const norm = String(name).trim().toLowerCase();
                    if (
                        norm === 'unknown' ||
                        norm === 'bot sanatorio' ||
                        norm === 'bot' ||
                        norm === 'sanatorio' ||
                        norm === 'sanatorio argentino' ||
                        norm === 'paciente' ||
                        norm.startsWith('paciente (') ||
                        norm === 'recepciones' ||
                        /^\+?\d+$/.test(norm)
                    ) return true;

                    // Nombres que coinciden con especialidades o servicios médicos NUNCA son pacientes
                    return /\b(dermatolog[ií]a|cardiolog[ií]a|pediatr[ií]a|ginecolog[ií]a|obstetricia|traumatolog[ií]a|oftalmolog[ií]a|urolog[ií]a|otorrino|otorrinolaringolog[ií]a|neurolog[ií]a|nutrici[oó]n|kinesiolog[ií]a|cirug[ií]a|endocrinolog[ií]a|gastroenterolog[ií]a|psiquiatr[ií]a|psicolog[ií]a|reumatolog[ií]a|hematolog[ií]a|oncolog[ií]a|infectolog[ií]a|fisiatr[ií]a|alergia|guardia|laboratorio|ecograf[ií]a|radiograf[ií]a|tomograf[ií]a|resonancia|mamograf[ií]a|densitometr[ií]a|consultorios?)\b/i.test(norm);
                };

                // A. Remitente de mensajes entrantes de WhatsApp (pushName de la persona)
                const incomingWithName = messages.find(m =>
                    m.direction === 'incoming' &&
                    m.sender_name &&
                    !isGenericName(m.sender_name)
                );
                const incomingSenderName = incomingWithName?.sender_name || null;

                // B. Determinar nombre de contacto:
                // Solo si en la conversación actual se identificó expresamente al paciente se usa conv.nombre_completo.
                // Si no, se usa el pushName de WhatsApp o el número de teléfono (tratado como nuevo usuario).
                let resolvedContactName = null;
                if (conv?.nombre_completo && !isGenericName(conv.nombre_completo)) {
                    resolvedContactName = conv.nombre_completo.trim();
                } else if (incomingSenderName) {
                    resolvedContactName = incomingSenderName.trim();
                } else {
                    resolvedContactName = `+${phone.replace(/\D/g, '')}`;
                }

                const aiDual = conv?.ai_summary?.ficha_dual || null;
                const isThirdParty = Boolean(
                    aiDual?.es_gestion_tercero ||
                    conv?.ai_summary?.tipo_tramite?.includes('Familiar') ||
                    conv?.ai_summary?.tipo_tramite?.includes('Tercero') ||
                    (conv?.motivo_consulta && (conv.motivo_consulta.toLowerCase().includes('familiar') || conv.motivo_consulta.toLowerCase().includes('tercero')))
                );

                // =====================================================================
                // C. Extracción de DNI y Nombre desde mensajes del bot de triage
                // El bot pide los datos al paciente y éste responde en el formato:
                //   "Melisa Vanesa Bustos/31871182/40años/Provincia"  (slash)
                // También detecta: "DNI: 31871182", "mi DNI es 31871182", o un número solo.
                // FALLBACK: solo se ejecuta si conv.dni está vacío en la BD.
                // =====================================================================
                function extractPatientDataFromMessages(msgs) {
                    const out = { dni: null, nombre: null };
                    if (!Array.isArray(msgs)) return out;
                    for (const m of msgs) {
                        const text = String(m.content || '').trim();
                        if (!text || text.startsWith('_event_')) continue;

                        // Patrón 1: formato slash del bot de triage
                        // "Melisa Vanesa Bustos/31871182/40años/San Juan"
                        const slashMatch = text.match(
                            /^([A-Za-záéíóúÁÉÍÓÚñÑüÜ\s]{3,60})\/([0-9]{7,9})(?:\/[^\/]*){0,3}$/
                        );
                        if (slashMatch) {
                            out.nombre = slashMatch[1].trim();
                            out.dni = slashMatch[2].trim();
                            return out;
                        }

                        // Patrón 2: etiqueta explícita "DNI: 31871182" / "mi DNI es 31.871.182"
                        const labelMatch = text.match(
                            /(?:dni|d\.n\.i|documento|doc)[:\s.]+([0-9][0-9.\s]{5,10}[0-9])/i
                        );
                        if (labelMatch) {
                            const candidate = labelMatch[1].replace(/[\s.]/g, '');
                            if (candidate.length >= 7 && candidate.length <= 9) {
                                out.dni = candidate;
                                return out;
                            }
                        }

                        // Patrón 3: mensaje que ES EXACTAMENTE un número de DNI (7-9 dígitos)
                        const onlyDni = text.match(/^\s*([0-9]{7,9})\s*$/);
                        if (onlyDni) {
                            out.dni = onlyDni[1];
                            return out;
                        }
                    }
                    return out;
                }

                // Ejecutar solo si la conv no tiene DNI guardado en BD
                const extracted = (!conv?.dni) ? extractPatientDataFromMessages(messages) : { dni: null, nombre: null };
                const effectiveDni = conv?.dni || extracted.dni || null;

                // Nombre resuelto: preferir conv.nombre_completo (validado), luego del triage, luego pushName
                const resolvedNombre = (conv?.nombre_completo && !isGenericName(conv.nombre_completo))
                    ? conv.nombre_completo
                    : (extracted.nombre || resolvedContactName);

                const patientFields = {
                    dni: effectiveDni,
                    nhc: conv?.nhc || null,
                    pacienteNombre: resolvedNombre,
                    obraSocial: conv?.obra_social || null,
                    fechaNacimiento: formatBirthDate(conv?.fecha_nacimiento),
                    email: conv?.email || null,
                    pacienteContacto: conv?.telefono_contacto || phone,
                    departamento: conv?.departamento || 'San Juan',
                    esPacienteExistente: Boolean(conv?.es_paciente_existente),
                    motivoConsulta: conv?.motivo_consulta || (messages.find(m => m.direction === 'incoming')?.content || 'Consulta general'),
                    medicoOEspecialidad: conv?.medico_o_especialidad || null,
                    botActive: conv?.bot_active ?? false,
                    botStage: conv?.bot_stage || 'inicio',
                    pedidoMedicoFoto: lastMsg.media_type && lastMsg.media_type !== 'text' ? 'Adjunto en chat' : 'No adjuntado',
                    fichaDual: {
                        esGestionTercero: isThirdParty,
                        parentesco: aiDual?.parentesco || 'Familiar',
                        titularNombre: aiDual?.titular?.nombre || incomingSenderName || resolvedNombre,
                        titularTelefono: phone,
                        pacienteNombre: aiDual?.paciente?.nombre || resolvedNombre,
                        pacienteDni: aiDual?.paciente?.dni || effectiveDni,
                        pacienteObraSocial: aiDual?.paciente?.obra_social || conv?.obra_social || null,
                        pacienteNhc: aiDual?.paciente?.nhc || conv?.nhc || null
                    }
                };
                const lastIncomingMsg = messages.find(m => m.direction === 'incoming');
                const lastIncomingIso = lastIncomingMsg?.created_at || incomingWithName?.created_at || null;
                const lastIncomingMs = lastIncomingIso ? new Date(lastIncomingIso).getTime() : 0;

                const cleanPhone = normalizeArgentinePhone(phone) || phone.replace(/\D/g, '');
                const resolvedTags = resolveConversationTags(conv, formattedMessages);
                realChats.push({
                    id: 'REAL_' + cleanPhone,
                    contactName: resolvedNombre,
                    phone: phone,
                    channel: 'WHATSAPP',
                    channelNumber: '5492645825637',
                    status: conv?.status || (conv?.bot_active !== false && !conv?.assigned_agent_id ? 'bot' : 'sin_asignar'),
                    unread: lastMsg.direction === 'incoming',
                    lastMessage: lastMsg.content || (lastMsg.media_type ? `[${lastMsg.media_type}]` : conv?.last_message_text || 'Conversación iniciada'),
                    lastMessageTimestamp: lastDateMs,
                    timeAgo: formatRelativeTime(lastDateRaw),
                    department: 'Atención al cliente',
                    assignedTo: conv?.assigned_agent_id || null,
                    assignedToName: conv?.assigned_agent_name || null,
                    assignedAt: conv?.assigned_at || null,
                    botActive: conv?.bot_active ?? false,
                    aiSummary: conv?.ai_summary || null,
                    resolutionReason: conv?.resolution_reason || null,
                    closedAt: conv?.closed_at || null,
                    closed_at: conv?.closed_at || null,
                    closedByAgentId: conv?.closed_by_agent_id || null,
                    closedByAgentName: conv?.closed_by_agent_name || null,
                    lastResponder: lastRespName,
                    lastResponderRole: lastRespRole,
                    lastResponseAt: formatRelativeTime(lastDateRaw),
                    isWaitingResponse: waitingInfo.isWaitingResponse,
                    waitingSinceMs: waitingInfo.waitingSinceMs || null,
                    waitingMinutes: waitingInfo.waitingMinutes ?? 0,
                    waitingTimeText: waitingInfo.waitingTimeText,
                    badgeTimeText: waitingInfo.badgeTimeText,
                    chatbot: '#triage-sanatorio',
                    avatarColor: resolvedTags.includes('Turnos Online') ? '#EA580C' : '#0284C7',
                    avatarUrl: conv?.avatar_url || conv?.photo_url || null,
                    tags: resolvedTags,
                    whatsappName: incomingSenderName || null,
                    lastIncomingAt: lastIncomingIso,
                    lastIncomingTimestamp: lastIncomingMs,
                    customFields: patientFields,
                    messages: formattedMessages
                });
            } catch (errPhone) {
                console.warn('[contact-center] Error procesando chat individual:', phone, errPhone);
            }
        });

        // Orden de bandeja: Ordenados por actividad más reciente (mensajes entrantes de pacientes o respuestas de agentes)
        realChats.sort((a, b) => {
            const aKey = Math.max(Number(a.lastMessageTimestamp) || 0, Number(a.lastIncomingTimestamp) || 0);
            const bKey = Math.max(Number(b.lastMessageTimestamp) || 0, Number(b.lastIncomingTimestamp) || 0);
            if (bKey !== aKey) return bKey - aKey;
            return String(b.id || '').localeCompare(String(a.id || ''));
        });

        return realChats;
    } catch (err) {
        console.warn('[contact-center] Error al cargar mensajes:', err);
        return [];
    }
}

/**
 * Envía un mensaje desde la consola de Contact Center:
 * - Si es nota privada: se guarda en BD para uso interno sin enviar a WhatsApp.
 * - Si es mensaje público: se despacha por BuilderBot al teléfono y se guarda en BD.
 * Deja tag con el agente que respondió y actualiza lastResponder.
 * Inmediatamente pausa el chatbot para que no interfiera.
 */
/**
 * Sube cualquier tipo de archivo (Excel, Word, PDF, TXT, imágenes, audio) al bucket whatsapp-media
 */
export async function uploadContactCenterMedia(file, folder = 'attachments') {
    if (!file) throw new Error('No se seleccionó ningún archivo');

    const ext = file.name?.split('.').pop() || 'bin';
    const cleanName = (file.name || 'archivo')
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '_')
        .slice(0, 30);
    const fileName = `contact_center/${folder}/${Date.now()}_${cleanName}.${ext}`;

    const { data, error } = await supabase.storage
        .from('whatsapp-media')
        .upload(fileName, file, { contentType: file.type || 'application/octet-stream', upsert: false });

    if (error) {
        console.error('Error subiendo media a whatsapp-media:', error);
        throw error;
    }

    const { data: urlData } = supabase.storage.from('whatsapp-media').getPublicUrl(data.path);
    return {
        publicUrl: urlData.publicUrl,
        storagePath: data.path,
        fileName: file.name,
        fileSize: file.size,
        mimeType: file.type
    };
}

export async function sendContactCenterMessage({
    chat,
    text,
    isNote,
    activeAgent,
    currentUser,
    mediaUrl = null,
    mediaType = null,
    fileName = null,
    quotedMessage = null
}) {
    // Las notas privadas internas del sistema (auditoría, reasignación, toma de chat) nunca se bloquean por locks
    if (!isNote) {
        if (!isUserAuthorizedForContactCenter(currentUser)) {
            throw new Error('No tienes autorización para responder en el Contact Center. Solo las 4 agentes asignadas y Lucas Marinero tienen permisos operativos de respuesta.');
        }

        const isLocked = isChatLockedForUser(chat, activeAgent?.id, currentUser);
        if (isLocked) {
            throw new Error(`No puedes responder. Esta conversación está asignada exclusivamente a ${chat.assignedToName || chat.assignedTo}.`);
        }
    }

    const now = new Date();
    const timeStr = now.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });
    const normalizedPhone = normalizeArgentinePhone(chat.phone);

    const finalMediaType = mediaType || (mediaUrl ? 'document' : 'text');
    const defaultContent = finalMediaType === 'image'
        ? '📷 Imagen'
        : finalMediaType === 'audio'
            ? '🎤 Audio'
            : finalMediaType === 'document'
                ? (fileName ? `📎 ${fileName}` : '📎 Documento')
                : text;

    const finalContent = (text && text.trim()) ? text.trim() : defaultContent;

    // 1. Guardar en Supabase whatsapp_messages
    let insertedRecord = null;
    // 1. Guardar en Supabase whatsapp_messages
    try {
        const { data: insertedData, error: insertError } = await supabase
            .from('whatsapp_messages')
            .insert({
                phone: normalizedPhone,
                direction: isNote ? 'note' : 'outgoing',
                content: finalContent,
                media_type: finalMediaType,
                media_url: mediaUrl || null,
                sender_name: activeAgent.name,
                is_read: true,
                line_id: 'contact_center', // Exclusivo de la línea oficial Contact Center
                raw_payload: {
                    source: 'contact_center',
                    line: 'contact_center',
                    agent: activeAgent.id,
                    agentName: activeAgent.name,
                    isNote: !!isNote,
                    mediaUrl: mediaUrl || null,
                    mediaType: finalMediaType,
                    fileName: fileName || null,
                    quoted_message: quotedMessage || null
                }
            })
            .select('id, created_at')
            .maybeSingle();

        if (insertError) {
            console.warn('Error al insertar en whatsapp_messages:', insertError.message);
        } else {
            insertedRecord = insertedData;
        }
    } catch (err) {
        console.warn('Error en persistencia Supabase:', err);
    }

    // 2. Si es respuesta de agente, silenciar el chatbot automáticamente en contact_center_conversations
    if (!isNote && normalizedPhone) {
        try {
            await supabase
                .from('contact_center_conversations')
                .update({
                    bot_active: false,
                    last_message_text: finalContent,
                    last_message_at: now.toISOString(),
                    updated_at: now.toISOString()
                })
                .eq('phone', normalizedPhone);
        } catch (botMuteErr) {
            console.warn('Error muting bot in DB:', botMuteErr);
        }
    }

    // 3. Si NO es nota privada, despachar vía BuilderBot Edge Function
    if (!isNote && normalizedPhone) {
        try {
            // Si hay un mensaje citado, agregamos cita textual limpia para que el paciente la visualice en su WhatsApp
            const rawQuotedText = String(quotedMessage?.text || '').trim();
            const cleanQuotedText = /^\[(image|foto)\]$/i.test(rawQuotedText)
                ? '📷 Foto'
                : /^\[(audio|voice)\]$/i.test(rawQuotedText)
                    ? '🎤 Nota de voz'
                    : /^\[sticker\]$/i.test(rawQuotedText)
                        ? '🏷️ Sticker'
                        : /^\[document\]$/i.test(rawQuotedText)
                            ? '📎 Documento'
                            : rawQuotedText;
            const textForWhatsApp = (quotedMessage && !mediaUrl)
                ? `> 💬 *${quotedMessage.senderName || 'Mensaje'}:* "${cleanQuotedText.slice(0, 80).replace(/\n/g, ' ')}"\n\n${finalContent}`
                : finalContent;

            await sendWhatsAppMessage({
                content: textForWhatsApp,
                number: normalizedPhone,
                lineId: 'contact_center',
                ...(mediaUrl && { mediaUrl })
            });
            console.log(`[contact-center] ✅ Mensaje con media despachado a BuilderBot (Línea Contact Center): ${normalizedPhone} por ${activeAgent.name}`);
        } catch (bbError) {
            console.error('[contact-center] Error despachando a BuilderBot:', bbError);
        }
    }

    // 4. Crear mensaje formateado para actualizar estado local con realId garantizado
    const realMsgId = insertedRecord?.id || null;
    const newMsg = {
        id: realMsgId ? ('real_' + realMsgId) : ('msg_' + Date.now()),
        realId: realMsgId,
        sender: isNote ? 'note' : 'agent',
        senderName: activeAgent.name,
        senderAgentId: activeAgent.id,
        agentRole: activeAgent.role || 'Atención al Paciente',
        tagColor: activeAgent.color,
        type: finalMediaType,
        text: finalContent,
        caption: finalContent,
        mediaUrl: mediaUrl || null,
        mediaType: finalMediaType,
        fileName: fileName || null,
        quotedMessage: quotedMessage || null,
        reactions: [],
        isNote: !!isNote,
        created_at: insertedRecord?.created_at || now.toISOString(),
        timestamp: timeStr
    };

    const updatedChat = {
        ...chat,
        botActive: false,
        lastMessage: isNote ? `[Nota interna] ${finalContent}` : finalContent,
        lastMessageTimestamp: now.getTime(),
        timeAgo: 'hace unos segundos',
        lastResponder: activeAgent.name,
        lastResponderRole: 'agent',
        lastResponseAt: timeStr,
        isWaitingResponse: isNote ? chat.isWaitingResponse : false,
        waitingMinutes: isNote ? chat.waitingMinutes : 0,
        waitingTimeText: isNote ? chat.waitingTimeText : 'Respondido',
        badgeTimeText: isNote ? chat.badgeTimeText : 'Respondido',
        messages: [...(chat.messages || []), newMsg]
    };

    return { newMsg, updatedChat };
}

/**
 * Alterna una reacción emoji en un mensaje existente de forma asíncrona.
 * Se ejecuta en background sin bloquear ni pausar la interfaz ni la entrega de mensajes.
 */
export async function toggleMessageReaction({ messageId, realId, emoji, agentName = 'Operador' }) {
    if (!messageId && !realId) return;
    const targetId = realId || String(messageId).replace(/^real_/, '');
    if (!targetId || targetId.startsWith('msg_')) return; // No persistir en memoria efímera

    try {
        const { data: row, error } = await supabase
            .from('whatsapp_messages')
            .select('raw_payload')
            .eq('id', targetId)
            .maybeSingle();

        if (error || !row) return;
        const currentPayload = row.raw_payload || {};
        let reactions = Array.isArray(currentPayload.reactions) ? [...currentPayload.reactions] : [];

        const existingIdx = reactions.findIndex(r => r.emoji === emoji && r.agentName === agentName);
        if (existingIdx >= 0) {
            reactions.splice(existingIdx, 1);
        } else {
            reactions.push({
                emoji,
                agentName,
                from: 'agent',
                at: new Date().toISOString()
            });
        }

        await supabase
            .from('whatsapp_messages')
            .update({
                raw_payload: {
                    ...currentPayload,
                    reactions
                }
            })
            .eq('id', targetId);
    } catch (err) {
        console.warn('[contactCenterService] Error actualizando reacción:', err);
    }
}

export const CONTACT_CENTER_FALLBACK_TEMPLATES = [
    {
        id: '1862403598475000',
        name: 'ojonoscobran',
        language: 'es_AR',
        category: 'UTILITY',
        status: 'APPROVED',
        components: [
            {
                type: 'BODY',
                text: 'Hola {{1}} soy {{2}} de *Sanatorio Argentino* , gracias por contactarnos. Te escribo por tu consulta realizada.',
                example: {
                    body_text: [['nombre', 'agente']]
                }
            }
        ]
    }
];

/**
 * Resuelve de forma inteligente el nombre del paciente para la Variable 1 de la plantilla Meta
 * Prioridad 1: Nombre mapeado por DNI (desde SALUS / ficha médica / triage validado)
 * Prioridad 2: Nombre registrado con {name} que viene del webhook de WhatsApp / pushName
 * Prioridad 3: Remitente de mensajes entrantes de WhatsApp
 */
export function getPatientNameForTemplate(chat) {
    if (!chat) return '';

    const formatName = (str) => {
        if (!str) return '';
        let clean = String(str).trim();
        // Si viene en formato "APELLIDO, NOMBRE" (SALUS), tomar el nombre de pila
        if (clean.includes(',')) {
            const parts = clean.split(',');
            if (parts[1] && parts[1].trim()) {
                clean = parts[1].trim();
            } else if (parts[0] && parts[0].trim()) {
                clean = parts[0].trim();
            }
        }
        // Limpiar caracteres extraños
        clean = clean.replace(/[^a-zA-ZáéíóúÁÉÍÓÚñÑüÜ\s]/g, ' ').replace(/\s+/g, ' ').trim();
        if (!clean) return '';
        // Title Case: "MARIA BELEN" -> "Maria Belen"
        return clean.split(' ').map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ');
    };

    const isInvalid = (str) => {
        if (!str) return true;
        const s = String(str).trim().toLowerCase();
        return (
            s === '' ||
            s === 'paciente' ||
            s === 'unknown' ||
            s === 'null' ||
            s === 'undefined' ||
            s.startsWith('paciente (') ||
            s.startsWith('+') ||
            /^\d+$/.test(s)
        );
    };

    // 1. Mapeado por DNI (pacienteNombre o nombre_completo desde SALUS / triage)
    const dniName = chat.patientFields?.pacienteNombre || chat.nombre_completo || chat.customFields?.pacienteNombre;
    if (dniName && !isInvalid(dniName)) {
        return formatName(dniName);
    }

    // 2. Nombre que vino en el webhook desde WhatsApp ({name} / pushname)
    const webhookName = chat.whatsappName || chat.pushName;
    if (webhookName && !isInvalid(webhookName)) {
        return formatName(webhookName);
    }

    // 3. Remitente de mensajes entrantes de WhatsApp
    const msgs = chat.messages || [];
    for (const m of msgs) {
        if ((m.direction === 'incoming' || m.sender === 'patient') && m.senderName && !isInvalid(m.senderName)) {
            return formatName(m.senderName);
        }
    }

    // 4. Nombre de contacto si no es número ni genérico
    if (chat.contactName && !isInvalid(chat.contactName)) {
        return formatName(chat.contactName);
    }

    return '';
}

/**
 * Envía una plantilla oficial de Meta WhatsApp desde el Contact Center
 * Se utiliza obligatoriamente cuando expiró la ventana de 24 horas o para iniciar conversaciones.
 */
export async function sendContactCenterTemplate({
    chat,
    template,
    variables = [],
    activeAgent,
    currentUser
}) {
    if (!isUserAuthorizedForContactCenter(currentUser)) {
        throw new Error('No tienes autorización para responder en el Contact Center. Solo las agentes asignadas y Lucas Marinero tienen permisos operativos.');
    }

    const isLocked = isChatLockedForUser(chat, activeAgent.id, currentUser);
    if (isLocked) {
        throw new Error(`Esta conversación está asignada exclusivamente a ${chat.assignedToName || chat.assignedTo}.`);
    }

    const normalizedPhone = normalizeArgentinePhone(chat.phone);
    if (!normalizedPhone) throw new Error('Número de teléfono del paciente no válido.');

    const templateName = template?.name || template?.templateName || 'ojonoscobran';
    const languageCode = template?.language || template?.languageCode || 'es_AR';
    const rawBodyForSanitize = template?.components?.find(c => c.type === 'BODY' || c.type === 'body')?.text || template?.text || '';
    const isAgentVar2Template = templateName === 'ojonoscobran' || /\bsoy\s+\{\{2\}\}/i.test(rawBodyForSanitize);

    // Normalizar Variable {{2}} (Agente) SOLO cuando la plantilla corresponde a presentación de agente (ej: ojonoscobran)
    const sanitizedVariables = variables.map((val, idx) => {
        const cleanVal = String(val || '').trim();
        if (idx === 1 && isAgentVar2Template) {
            const matchedAgent = CONTACT_CENTER_AGENTS.find(a =>
                a.fullName.toLowerCase() === cleanVal.toLowerCase() ||
                a.name.toLowerCase() === cleanVal.toLowerCase()
            );
            if (matchedAgent) {
                return getAgentFirstName(matchedAgent);
            }
            for (const ag of CONTACT_CENTER_AGENTS) {
                const fnRegex = new RegExp(`^${ag.fullName}\\b`, 'i');
                if (fnRegex.test(cleanVal)) {
                    return cleanVal.replace(fnRegex, getAgentFirstName(ag));
                }
            }
            return getAgentFirstName(cleanVal) || cleanVal;
        }
        return cleanVal;
    });

    const components = sanitizedVariables.length > 0
        ? [
            {
                type: 'body',
                parameters: sanitizedVariables.map(val => ({
                    type: 'text',
                    text: String(val || '').trim()
                }))
            }
        ]
        : undefined;

    // Despachar a través del servicio oficial de templates (Edge Function send-whatsapp -> BuilderBot)
    const res = await sendMetaTemplate({
        to: normalizedPhone,
        templateName,
        languageCode,
        components,
        lineId: 'contact_center',
        agentName: getAgentFirstName(activeAgent)
    });

    const now = new Date();
    const timeStr = now.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });

    // Sustituir variables en el texto de la plantilla para el historial de chat
    const rawBody = template?.components?.find(c => c.type === 'BODY' || c.type === 'body')?.text ||
        template?.text ||
        `Hola {{1}} soy {{2}} de *Sanatorio Argentino* , gracias por contactarnos. Te escribo por tu consulta realizada.`;

    let resolvedText = rawBody;
    sanitizedVariables.forEach((val, idx) => {
        resolvedText = resolvedText.replace(new RegExp(`\\{\\{${idx + 1}\\}\\}`, 'g'), val);
    });

    const displayContent = `📋 [Plantilla Meta: ${templateName}] ${resolvedText}`;

    // 1. Guardar en Supabase whatsapp_messages
    let insertedRecord = null;
    try {
        const { data: insertedData, error: insertError } = await supabase
            .from('whatsapp_messages')
            .insert({
                phone: normalizedPhone,
                direction: 'outgoing',
                content: displayContent,
                media_type: 'template',
                sender_name: activeAgent.name,
                is_read: true,
                line_id: 'contact_center',
                raw_payload: {
                    source: 'contact_center',
                    line: 'contact_center',
                    type: 'meta_template',
                    templateName,
                    variables,
                    agent: activeAgent.id,
                    agentName: activeAgent.name,
                    metaResult: res
                }
            })
            .select('id, created_at')
            .maybeSingle();

        if (insertError) {
            console.warn('[contact-center] Error guardando plantilla en whatsapp_messages:', insertError.message);
        } else {
            insertedRecord = insertedData;
        }
    } catch (err) {
        console.warn('[contact-center] Error en persistencia Supabase:', err);
    }

    // 2. Silenciar chatbot y actualizar último mensaje
    try {
        await supabase
            .from('contact_center_conversations')
            .update({
                bot_active: false,
                last_message_text: displayContent,
                last_message_at: now.toISOString(),
                updated_at: now.toISOString()
            })
            .eq('phone', normalizedPhone);
    } catch (botErr) {
        console.warn('[contact-center] Error actualizando contact_center_conversations:', botErr);
    }

    // 3. Crear mensaje formateado local con realId garantizado
    const realMsgId = insertedRecord?.id || null;
    const newMsg = {
        id: realMsgId ? ('real_' + realMsgId) : ('msg_tpl_' + Date.now()),
        realId: realMsgId,
        sender: 'agent',
        senderName: activeAgent.name,
        senderAgentId: activeAgent.id,
        agentRole: activeAgent.role || 'Atención al Paciente',
        tagColor: activeAgent.color,
        type: 'template',
        text: displayContent,
        caption: displayContent,
        templateName,
        templateBody: resolvedText,
        variables,
        isTemplate: true,
        created_at: insertedRecord?.created_at || now.toISOString(),
        timestamp: timeStr
    };

    const updatedChat = {
        ...chat,
        botActive: false,
        lastMessage: displayContent,
        lastMessageTimestamp: now.getTime(),
        timeAgo: 'hace unos segundos',
        lastResponder: activeAgent.name,
        lastResponderRole: 'agent',
        lastResponseAt: timeStr,
        isWaitingResponse: false,
        waitingMinutes: 0,
        waitingTimeText: 'Respondido',
        badgeTimeText: 'Respondido',
        messages: [...(chat.messages || []), newMsg]
    };

    return { newMsg, updatedChat };
}

/**
 * Alterna el estado del bot (Activo / Silenciado) para una conversación
 */
export async function toggleBotActive(phone, botActive) {
    if (!phone) return false;
    const norm = normalizeArgentinePhone(phone);
    try {
        const { error } = await supabase
            .from('contact_center_conversations')
            .update({
                bot_active: !!botActive,
                updated_at: new Date().toISOString()
            })
            .eq('phone', norm);
        return !error;
    } catch (err) {
        console.error('Error in toggleBotActive:', err);
        return false;
    }
}

/**
 * Reinicia el flujo del chatbot para una conversación completamente a cero
 */
export async function resetBotWorkflow(phone) {
    if (!phone) return false;
    const norm = normalizeArgentinePhone(phone);
    try {
        const { error } = await supabase
            .from('contact_center_conversations')
            .update({
                bot_active: true,
                bot_stage: 'inicio',
                assigned_agent_id: null,
                assigned_agent_name: null,
                assigned_at: null,
                closed_at: null,
                resolution_reason: null,
                closed_by_agent_id: null,
                closed_by_agent_name: null,
                motivo_consulta: null,
                medico_o_especialidad: null,
                status: 'bot',
                updated_at: new Date().toISOString()
            })
            .eq('phone', norm);
        return !error;
    } catch (err) {
        console.error('Error in resetBotWorkflow:', err);
        return false;
    }
}

/**
 * Reabre manualmente una conversación cerrada/finalizada
 */
export async function reopenClosedChat({ chat, activeAgent }) {
    if (!chat || !chat.phone) throw new Error('Chat o teléfono inválido');
    const norm = normalizeArgentinePhone(chat.phone);
    const now = new Date();
    const timeStr = now.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });

    const updateFields = {
        closed_at: null,
        resolution_reason: null,
        closed_by_agent_id: null,
        closed_by_agent_name: null,
        status: activeAgent ? 'abierto' : 'sin_asignar',
        assigned_agent_id: activeAgent?.id || null,
        assigned_agent_name: activeAgent?.name || null,
        assigned_at: activeAgent ? now.toISOString() : null,
        bot_active: activeAgent ? false : true,
        bot_stage: 'inicio',
        updated_at: now.toISOString()
    };

    const { error } = await supabase
        .from('contact_center_conversations')
        .update(updateFields)
        .eq('phone', norm);

    if (error) {
        console.error('[contact-center] Error reabriendo chat:', error);
        throw error;
    }

    return {
        ...chat,
        status: activeAgent ? 'abierto' : 'sin_asignar',
        closedAt: null,
        resolutionReason: null,
        closedByAgentId: null,
        closedByAgentName: null,
        assignedTo: activeAgent?.id || null,
        assignedToName: activeAgent?.name || null,
        assignedAt: activeAgent ? now.toISOString() : null,
        botActive: activeAgent ? false : true,
        messages: [
            ...(chat.messages || []),
            {
                id: 'sys_' + Date.now(),
                sender: 'system',
                text: `${activeAgent?.name || 'Operador'} reabrió la conversación.`,
                timestamp: timeStr
            }
        ]
    };
}

/**
 * Actualiza los datos o variables clínicas del paciente
 */
export async function updatePatientVariables(phone, variables) {
    if (!phone) return false;
    const norm = normalizeArgentinePhone(phone);
    try {
        const { error } = await supabase
            .from('contact_center_conversations')
            .update({
                ...variables,
                updated_at: new Date().toISOString()
            })
            .eq('phone', norm);
        return !error;
    } catch (err) {
        console.error('Error in updatePatientVariables:', err);
        return false;
    }
}

/**
 * Consulta la base de parámetros y honorarios de médicos
 */
export async function fetchDoctorParameters(query = '') {
    try {
        let q = supabase
            .from('contact_center_doctor_parameters')
            .select('*')
            .order('profesional_nombre', { ascending: true })
            .limit(100);

        if (query && query.trim().length > 1) {
            q = q.or(`profesional_nombre.ilike.%${query}%,especialidad.ilike.%${query}%,condiciones_consulta.ilike.%${query}%`);
        }

        const { data, error } = await q;
        if (error) throw error;
        return data || [];
    } catch (err) {
        console.error('Error fetching doctor parameters:', err);
        return [];
    }
}

/**
 * Guarda y persiste la Ficha CRM del Paciente vinculada a la conversación y al módulo CRM
 */
export async function saveCrmPatientCard({
    phone, dni, nombreCompleto, obraSocial, fechaNacimiento, email, departamento, notas, motivoConsulta,
    esGestionTercero, titularNombre, parentesco, pacienteNombre, pacienteDni, pacienteObraSocial
}) {
    if (!phone) throw new Error('Teléfono requerido');
    const norm = normalizeArgentinePhone(phone);

    // Si es gestión a tercero / familiar, enriquecer ai_summary con ficha_dual
    let extraSummaryUpdate = {};
    if (esGestionTercero) {
        try {
            const { data: currentConv } = await supabase
                .from('contact_center_conversations')
                .select('ai_summary')
                .eq('phone', norm)
                .maybeSingle();

            const prevAi = currentConv?.ai_summary || {};
            extraSummaryUpdate.ai_summary = {
                ...prevAi,
                ficha_dual: {
                    es_gestion_tercero: true,
                    parentesco: parentesco || 'Familiar',
                    titular: {
                        nombre: titularNombre || 'Titular de la Línea',
                        telefono: norm
                    },
                    paciente: {
                        nombre: pacienteNombre || nombreCompleto,
                        dni: pacienteDni || dni,
                        obra_social: pacienteObraSocial || obraSocial
                    }
                }
            };
        } catch (dualErr) {
            console.warn('Advertencia actualizando ai_summary para ficha dual:', dualErr);
        }
    }

    const effectiveDni = (pacienteDni || dni) ? String(pacienteDni || dni).trim() : null;
    const effectiveNombre = (pacienteNombre || nombreCompleto) ? String(pacienteNombre || nombreCompleto).trim() : null;
    const effectiveOs = (pacienteObraSocial || obraSocial) ? String(pacienteObraSocial || obraSocial).trim() : null;

    const convPayload = {
        dni: effectiveDni,
        nombre_completo: effectiveNombre,
        obra_social: effectiveOs,
        fecha_nacimiento: fechaNacimiento ? String(fechaNacimiento).trim() : null,
        email: email ? String(email).trim() : null,
        departamento: departamento ? String(departamento).trim() : null,
        motivo_consulta: motivoConsulta ? String(motivoConsulta).trim() : null,
        updated_at: new Date().toISOString(),
        ...extraSummaryUpdate
    };

    // 1. Persistir en contact_center_conversations
    const { error: convErr } = await supabase
        .from('contact_center_conversations')
        .upsert({
            phone: norm,
            ...convPayload
        }, { onConflict: 'phone' });

    if (convErr) {
        console.error('Error guardando en contact_center_conversations:', convErr);
    }

    // 2. Persistir en crm_contacts para sincronización global (Admisiones, Cirugías, etc.)
    try {
        await supabase
            .from('crm_contacts')
            .upsert({
                phone: norm,
                nombre: convPayload.nombre_completo || 'Paciente',
                dni: convPayload.dni,
                notas: notas !== undefined ? notas : null,
                updated_at: new Date().toISOString()
            }, { onConflict: 'phone' });
    } catch (crmErr) {
        console.warn('Advertencia actualizando crm_contacts:', crmErr);
    }

    return { ...convPayload, notas };
}

/**
 * Desvincula la gestión de un tercero/familiar, restituyendo la ficha médica al titular de la línea.
 */
export async function unlinkThirdPartyPatient({ phone }) {
    if (!phone) throw new Error('Teléfono requerido');
    const norm = normalizeArgentinePhone(phone);

    // 1. Obtener la conversación actual para recuperar datos del titular si existen en ficha_dual
    const { data: currentConv } = await supabase
        .from('contact_center_conversations')
        .select('ai_summary, contact_name, phone')
        .eq('phone', norm)
        .maybeSingle();

    const prevAi = currentConv?.ai_summary || {};
    const titularNombre = prevAi?.ficha_dual?.titular?.nombre || currentConv?.contact_name || 'Titular';

    // Eliminar ficha_dual de ai_summary
    const updatedAi = { ...prevAi };
    delete updatedAi.ficha_dual;

    const updatePayload = {
        nombre_completo: titularNombre,
        dni: null,
        obra_social: null,
        fecha_nacimiento: null,
        updated_at: new Date().toISOString(),
        ai_summary: updatedAi
    };

    // Actualizar contact_center_conversations
    const { error: convErr } = await supabase
        .from('contact_center_conversations')
        .update(updatePayload)
        .eq('phone', norm);

    if (convErr) {
        console.error('Error al desvincular en contact_center_conversations:', convErr);
    }

    // Actualizar crm_contacts
    try {
        await supabase
            .from('crm_contacts')
            .update({
                nombre: titularNombre,
                dni: null,
                updated_at: new Date().toISOString()
            })
            .eq('phone', norm);
    } catch (crmErr) {
        console.warn('Advertencia actualizando crm_contacts al desvincular:', crmErr);
    }

    return { success: true, titularNombre };
}

/**
 * Vinculación EXCLUSIVA por DNI: Se eliminó la resolución de pacientes y grupos familiares por número de teléfono
 * para evitar confusiones de identidad cuando múltiples familiares comparten una misma línea telefónica.
 */
export async function fetchFamilyMembersByPhone(phone) {
    // Deprecado: La vinculación de pacientes ahora es exclusivamente por DNI.
    return [];
}

export async function lookupPatientByPhone(phone) {
    // Deprecado: La vinculación de pacientes ahora es exclusivamente por DNI.
    return null;
}

/**
 * Busca datos del paciente en el padrón maestro de SALUS (hospital_pacientes)
 * Soporta búsqueda EXCLUSIVA por DNI o NHC (NO por teléfono para evitar confusiones familiares).
 * Realiza búsqueda en tiempo real en SQL Server de SALUS con fallback local.
 */
const salusPatientCache = new Map();
const SALUS_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutos de cache

export async function lookupPatientFromSalus(query) {
    if (!query || String(query).trim().length < 4) return null;
    const rawStr = String(query).trim();
    const clean = rawStr.replace(/\D/g, '');

    if (!clean || clean.length < 5) return null;

    // Cache hit en memoria del cliente para navegación instantánea
    const cached = salusPatientCache.get(clean);
    if (cached && (Date.now() - cached.timestamp < SALUS_CACHE_TTL_MS)) {
        return cached.data;
    }

    // 1. Prioridad: Búsqueda en tiempo real en SALUS SQL Server vía sync-server (timeout 2.5s)
    const baseUrl = getSalusSyncBaseUrl();
    if (baseUrl) {
        try {
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), 2500);
            const res = await fetch(`${baseUrl}/api/salus/paciente/${clean}`, {
                headers: getAdmQuiHeaders(),
                signal: controller.signal
            });
            clearTimeout(timeoutId);
            if (res.ok) {
                const json = await res.json();
                if (json.success && json.paciente) {
                    salusPatientCache.set(clean, { data: json.paciente, timestamp: Date.now() });
                    return json.paciente;
                }
            }
        } catch (_) {
            // Fallback a Supabase si sync-server no responde
        }
    }

    // 2. Fallback: Búsqueda por DNI o NHC en Supabase hospital_pacientes
    try {
        const { data, error } = await supabase
            .from('hospital_pacientes')
            .select('*')
            .or(`dni.eq.${clean},nhc.eq.${clean}`)
            .limit(1)
            .maybeSingle();

        if (error) throw error;
        if (data) {
            // Si no tiene email, buscar en contact_center_turnos_online
            if (!data.email && data.dni) {
                try {
                    const { data: toRow } = await supabase
                        .from('contact_center_turnos_online')
                        .select('email')
                        .eq('dni', data.dni)
                        .not('email', 'is', null)
                        .limit(1)
                        .maybeSingle();
                    if (toRow && toRow.email) {
                        data.email = toRow.email;
                    }
                } catch (_) { }
            }
            return data;
        }

        return null;
    } catch (err) {
        console.error('Error buscando paciente en hospital_pacientes:', err);
        return null;
    }
}

const associatedPatientsPhoneCache = new Map();
const ASSOCIATED_PHONE_CACHE_TTL_MS = 5 * 60 * 1000;

/**
 * Busca pacientes asociados en el padrón maestro (hospital_pacientes / SALUS) que compartan
 * el mismo número de teléfono (ej: grupo familiar, padres e hijos, dependientes).
 * Admite todos los formatos de teléfono registrados en SALUS:
 * - +5492645438114 / 5492645438114 (internacional con 9)
 * - 2645438114 (código de área + abonado local)
 * - 155438114 / 15-5438114 (celular local con prefijo 15)
 * - 542645438114 (internacional sin 9)
 * - 5438114 / 543-8114 / 543 8114 (abonado local de 7 dígitos)
 * - (0264)155438114 / (264) 543-8114 (formatos con paréntesis y guiones)
 * 
 * @param {string} phone - Teléfono del remitente o paciente
 * @param {boolean} [force=false] - Si es true, omite la caché en memoria
 * @returns {Promise<Array>} Lista de pacientes encontrados
 */
export async function getAssociatedPatientsByPhone(phone, force = false) {
    if (!phone) return [];
    const clean = String(phone).replace(/\D/g, '');
    if (clean.length < 6) return [];

    // Clave de caché por los últimos 7 dígitos significativos (abonado local)
    const last7 = clean.slice(-7);
    if (!force) {
        const cached = associatedPatientsPhoneCache.get(last7);
        if (cached && (Date.now() - cached.timestamp < ASSOCIATED_PHONE_CACHE_TTL_MS)) {
            return cached.data;
        }
    }

    // 1. Prioridad: Consulta en tiempo real a SQL Server de SALUS vía sync-server (timeout 2.5s)
    const baseUrl = getSalusSyncBaseUrl();
    if (baseUrl) {
        try {
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), 2500);
            const res = await fetch(`${baseUrl}/api/salus/familiares/${clean}`, {
                headers: getAdmQuiHeaders(),
                signal: controller.signal
            });
            clearTimeout(timeoutId);
            if (res.ok) {
                const json = await res.json();
                if (json.success && Array.isArray(json.familiares) && json.familiares.length > 0) {
                    associatedPatientsPhoneCache.set(last7, { data: json.familiares, timestamp: Date.now() });
                    return json.familiares;
                }
            }
        } catch (_) {
            // Fallback a Supabase si sync-server no responde
        }
    }

    // 2. Búsqueda exhaustiva en Supabase hospital_pacientes (con soporte multiformato)
    try {
        const p1 = last7.slice(0, 3);
        const p2 = last7.slice(3);

        const filters = [
            `telefono.ilike.%${last7}%`,
            `telefono.ilike.%${p1}-${p2}%`,
            `telefono.ilike.%${p1} ${p2}%`,
            `telefono.ilike.%${p1}.${p2}%`,
            `telefono.ilike.%15${last7}%`,
            `telefono.ilike.%15-${last7}%`
        ];

        if (clean.length >= 8) {
            filters.push(`telefono.ilike.%${clean.slice(-8)}%`);
        }
        if (clean.length >= 10) {
            filters.push(`telefono.ilike.%${clean.slice(-10)}%`);
        }

        const { data, error } = await supabase
            .from('hospital_pacientes')
            .select('id_paciente, nombre, dni, telefono, email, fecha_nacimiento, coseguro, nhc, centro')
            .or(filters.join(','))
            .limit(30);

        if (error) throw error;
        if (!data || data.length === 0) {
            associatedPatientsPhoneCache.set(last7, { data: [], timestamp: Date.now() });
            return [];
        }

        // Post-filtro estricto: confirmar coincidencia de abonado (últimos 7 dígitos)
        const valid = data.filter(item => {
            const itemDigits = String(item.telefono || '').replace(/\D/g, '');
            if (itemDigits.length < 7) return false;
            return itemDigits.slice(-7) === last7 ||
                (clean.length >= 8 && itemDigits.length >= 8 && itemDigits.slice(-8) === clean.slice(-8));
        });

        // Deduplicar por DNI o id_paciente
        const seen = new Set();
        const deduplicated = [];
        for (const p of valid) {
            const key = p.dni || p.id_paciente || p.nombre;
            if (key && !seen.has(key)) {
                seen.add(key);
                deduplicated.push(p);
            }
        }

        // Ordenar: primero registros con DNI, luego con obra social
        deduplicated.sort((a, b) => {
            if (a.dni && !b.dni) return -1;
            if (!a.dni && b.dni) return 1;
            if (a.coseguro && !b.coseguro) return -1;
            if (!a.coseguro && b.coseguro) return 1;
            return 0;
        });

        associatedPatientsPhoneCache.set(last7, { data: deduplicated, timestamp: Date.now() });
        return deduplicated;
    } catch (err) {
        console.error('[contact-center] Error buscando pacientes asociados por teléfono:', err);
        return [];
    }
}

/**
 * Mensaje oficial obligatorio de finalización de atención y encuesta de satisfacción (5 estrellas)
 */
export const FINAL_ATTENTION_MESSAGE = `¡Gracias por comunicarte con el Sanatorio Argentino! 🏥
Damos por finalizada esta conversación.
Si nuestra atención te fue de ayuda hoy, nos sumarías un montón dejándonos 5 estrellas aquí: https://oqdslqa.s.gy/sede1 ⭐
¡Que tengas un excelente día!`;

/**
 * Cierra o archiva una conversación con motivo de resolución y auditoría de agente
 * Envía automáticamente el mensaje oficial de despedida y encuesta de satisfacción al paciente vía WhatsApp
 */
export async function closeConversationWithResolution({ chat, resolutionReason, activeAgent, currentUser, silent = false }) {
    if (!chat || !chat.phone) throw new Error('Chat o teléfono inválido');
    const norm = normalizeArgentinePhone(chat.phone);
    const now = new Date();
    const timeStr = now.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });

    // 1. Enviar el mensaje oficial de finalización y encuesta al paciente vía WhatsApp (Línea Contact Center) si no es silencioso
    if (norm && !silent) {
        try {
            await sendWhatsAppMessage({
                content: FINAL_ATTENTION_MESSAGE,
                number: norm,
                lineId: 'contact_center'
            });
            console.log(`[contact-center] ✅ Mensaje final de atención despachado a WhatsApp: ${norm}`);
        } catch (sendErr) {
            console.warn('[contact-center] Error despachando mensaje final a WhatsApp:', sendErr);
        }

        // 2. Persistir el mensaje saliente en whatsapp_messages para auditoría y visualización en el chat
        try {
            await supabase
                .from('whatsapp_messages')
                .insert({
                    phone: norm,
                    direction: 'outgoing',
                    content: FINAL_ATTENTION_MESSAGE,
                    media_type: 'text',
                    sender_name: activeAgent?.name || 'Sanatorio Argentino',
                    is_read: true,
                    line_id: 'contact_center',
                    raw_payload: {
                        source: 'contact_center',
                        line: 'contact_center',
                        agent: activeAgent?.id || null,
                        agentName: activeAgent?.name || 'Sanatorio Argentino',
                        isFinalCloseMessage: true,
                        resolutionReason: resolutionReason || 'Resuelto'
                    }
                });
        } catch (insertErr) {
            console.warn('[contact-center] Error insertando mensaje de cierre en whatsapp_messages:', insertErr);
        }
    }

    // 3. Actualizar conversación en contact_center_conversations
    const updateFields = {
        status: 'archivado',
        resolution_reason: resolutionReason || 'Resuelto',
        closed_at: now.toISOString(),
        closed_by_agent_id: activeAgent?.id || null,
        closed_by_agent_name: activeAgent?.name || null,
        assigned_agent_id: null,
        assigned_agent_name: null,
        bot_active: true, // reactivar bot para futuros contactos
        bot_stage: 'inicio', // reiniciar flujo del bot
        updated_at: now.toISOString()
    };
    if (!silent) {
        updateFields.last_message_text = FINAL_ATTENTION_MESSAGE;
        updateFields.last_message_at = now.toISOString();
    }

    const { error } = await supabase
        .from('contact_center_conversations')
        .upsert({
            phone: norm,
            ...updateFields
        }, { onConflict: 'phone' });

    if (error) {
        console.error('Error cerrando conversación:', error);
        throw error;
    }

    // 3.b Si el motivo de resolución o la conversación corresponde a Cancelación de Turno,
    // sincronizar y marcar automáticamente como procesada en contact_center_cancelaciones
    const isCancelacionReason = (resolutionReason || '').toLowerCase().includes('cancelaci') ||
        (resolutionReason || '').toLowerCase().includes('cancelado');
    if (isCancelacionReason || (chat.tags && chat.tags.includes('Cancelación'))) {
        try {
            const digits = norm.replace(/\D/g, '');
            const last10 = digits.slice(-10);
            const dniChat = chat.customFields?.dni || chat.dni;
            const agenteId = activeAgent?.id || (currentUser?.usuario || 'agente').toLowerCase().trim();
            const agenteNombre = activeAgent?.name || currentUser?.nombre || 'Agente';

            let q = supabase
                .from('contact_center_cancelaciones')
                .update({
                    estado: 'procesado_salus',
                    agente_id: agenteId,
                    agente_nombre: agenteNombre,
                    procesado_at: now.toISOString(),
                    notas_agente: `Gestionado y cerrado desde Chat WhatsApp (${resolutionReason || 'Cancelación confirmada'})`,
                    updated_at: now.toISOString()
                })
                .eq('estado', 'pendiente');

            if (dniChat && String(dniChat).trim()) {
                q = q.or(`phone.eq.${norm},phone.like.%${last10},dni.eq.${String(dniChat).trim()}`);
            } else {
                q = q.or(`phone.eq.${norm},phone.like.%${last10}`);
            }

            const { data: updatedCancels, error: cancelErr } = await q.select('id');
            if (cancelErr) {
                console.warn('[contact-center] Error actualizando cancelaciones vinculadas al cerrar chat:', cancelErr);
            } else if (updatedCancels && updatedCancels.length > 0) {
                console.log(`[contact-center] ✅ ${updatedCancels.length} cancelacion(es) vinculada(s) marcada(s) como procesadas en SALUS automáticamente al cerrar chat.`);
            }

            // 3.c Sincronizar y marcar automáticamente en contact_center_turnos_online si existía conflicto de turnos duplicados
            try {
                let qTurnos = supabase
                    .from('contact_center_turnos_online')
                    .update({
                        estado: 'resuelto',
                        agente_id: agenteId,
                        agente_nombre: agenteNombre,
                        notas: `Gestionado y resuelto desde Chat WhatsApp (${resolutionReason || 'Cancelación confirmada'})`,
                        updated_at: now.toISOString()
                    })
                    .in('estado', ['pendiente', 'contactado']);

                if (dniChat && String(dniChat).trim()) {
                    qTurnos = qTurnos.or(`telefono.eq.${norm},telefono.like.%${last10},dni.eq.${String(dniChat).trim()}`);
                } else {
                    qTurnos = qTurnos.or(`telefono.eq.${norm},telefono.like.%${last10}`);
                }

                const { data: updatedTurnos, error: turnosErr } = await qTurnos.select('id');
                if (turnosErr) {
                    console.warn('[contact-center] Error actualizando turnos online vinculados al cerrar chat:', turnosErr);
                } else if (updatedTurnos && updatedTurnos.length > 0) {
                    console.log(`[contact-center] ✅ ${updatedTurnos.length} caso(s) de turnos online resuelto(s) automáticamente al cerrar chat.`);
                }
            } catch (tErr) {
                console.warn('[contact-center] Excepción sincronizando turnos online al cerrar chat:', tErr);
            }
        } catch (cancErr) {
            console.warn('[contact-center] Excepción sincronizando cancelaciones al cerrar chat:', cancErr);
        }
    }

    const newMessages = [...(chat.messages || [])];
    if (!silent) {
        const finalOutMsg = {
            id: 'msg_final_' + Date.now(),
            sender: 'agent',
            senderName: activeAgent?.name || 'Sanatorio Argentino',
            senderAgentId: activeAgent?.id || null,
            agentRole: activeAgent?.role || 'Atención al Paciente',
            tagColor: activeAgent?.color || '#059669',
            type: 'text',
            text: FINAL_ATTENTION_MESSAGE,
            isNote: false,
            created_at: now.toISOString(),
            timestamp: timeStr
        };
        newMessages.push(finalOutMsg);
    }

    const sysMsg = {
        id: 'sys_' + Date.now(),
        sender: 'system',
        text: `${activeAgent?.name || 'Operador'} finalizó la atención (${resolutionReason || 'Resuelto'}). ${silent ? 'Cierre directo sin envío de mensaje.' : 'Mensaje de despedida y encuesta enviado al paciente.'} Bot reactivado.`,
        created_at: now.toISOString(),
        timestamp: timeStr
    };
    newMessages.push(sysMsg);

    return {
        ...chat,
        status: 'archivado',
        assignedTo: null,
        assignedToName: null,
        botActive: true,
        resolutionReason: resolutionReason || 'Resuelto',
        closedAt: now.toISOString(),
        closed_at: now.toISOString(),
        closedByAgentId: activeAgent?.id || null,
        closedByAgentName: activeAgent?.name || null,
        lastMessage: !silent ? FINAL_ATTENTION_MESSAGE : chat.lastMessage,
        lastMessageTimestamp: now.getTime(),
        timeAgo: 'hace unos segundos',
        messages: newMessages
    };
}

/**
 * Auto-archiva conversaciones inactivas del Bot tras X minutos (por defecto 20 min).
 * Invoca el RPC auto_archive_inactive_bot_conversations en Supabase.
 */
export async function autoArchiveInactiveBotConversations(inactivityMinutes = 20) {
    try {
        const { data, error } = await supabase.rpc('auto_archive_inactive_bot_conversations', {
            p_inactivity_minutes: inactivityMinutes
        });
        if (error) {
            console.warn('[contact-center] Error en RPC auto_archive_inactive_bot_conversations:', error);
            return { count: 0, error };
        }
        if (data?.archived_count > 0) {
            console.log(`[contact-center] 🧹 Auto-archivadas ${data.archived_count} conversaciones de bot inactivas (> ${inactivityMinutes} min)`);
        }
        return data;
    } catch (err) {
        console.warn('[contact-center] Error ejecutando autoArchiveInactiveBotConversations:', err);
        return { count: 0, error: err };
    }
}

/**
 * Finaliza o archiva múltiples conversaciones de forma MASIVA Y SILENCIOSA.
 * REGLA ESTRICTA: NO se envía ningún mensaje de WhatsApp a los pacientes.
 * Actualiza contact_center_conversations en Supabase con status: 'archivado',
 * resetea el agente asignado y reactiva el bot para futuros contactos.
 */
export async function bulkCloseConversationsSilent({ targetChats, resolutionReason = 'Cierre masivo de cola', activeAgent, currentUser }) {
    if (!targetChats || !targetChats.length) return [];
    const now = new Date();
    const timeStr = now.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });

    const phones = [];
    const updatedChats = [];

    for (const chat of targetChats) {
        if (!chat?.phone) continue;
        const norm = normalizeArgentinePhone(chat.phone);
        if (!norm) continue;
        phones.push(norm);

        const sysMsg = {
            id: 'sys_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6),
            sender: 'system',
            text: `${activeAgent?.name || 'Operador'} finalizó masivamente la conversación (${resolutionReason}). Cierre silencioso: sin envío de mensaje al paciente. Bot reactivado.`,
            created_at: now.toISOString(),
            timestamp: timeStr
        };

        updatedChats.push({
            ...chat,
            status: 'archivado',
            assignedTo: null,
            assignedToName: null,
            botActive: true,
            resolutionReason,
            closedAt: now.toISOString(),
            closed_at: now.toISOString(),
            closedByAgentId: activeAgent?.id || null,
            closedByAgentName: activeAgent?.name || null,
            lastMessageTimestamp: now.getTime(),
            messages: [
                ...(chat.messages || []),
                sysMsg
            ]
        });
    }

    if (phones.length > 0) {
        // 1. Intentar ejecución atómica mediante RPC en PostgreSQL
        try {
            const { error: rpcErr } = await supabase.rpc('bulk_close_contact_center_chats', {
                p_phones: phones,
                p_reason: resolutionReason,
                p_agent_id: activeAgent?.id || null,
                p_agent_name: activeAgent?.name || null
            });
            if (!rpcErr) {
                return updatedChats;
            }
        } catch (_) {
            // Fallback a upsert directo si la migración no se ha corrido en Supabase
        }

        // 2. Fallback resiliente
        const upsertRows = phones.map(norm => ({
            phone: norm,
            status: 'archivado',
            resolution_reason: resolutionReason,
            closed_at: now.toISOString(),
            closed_by_agent_id: activeAgent?.id || null,
            closed_by_agent_name: activeAgent?.name || null,
            assigned_agent_id: null,
            assigned_agent_name: null,
            bot_active: true,
            bot_stage: 'inicio',
            updated_at: now.toISOString()
        }));

        const { error } = await supabase
            .from('contact_center_conversations')
            .upsert(upsertRows, { onConflict: 'phone' });

        if (error) {
            console.error('Error al finalizar conversaciones masivamente en Supabase:', error);
            throw error;
        }
    }

    return updatedChats;
}

/**
 * Sonido de notificación característico para nuevos mensajes entrantes (tipo WhatsApp Web)
 * Sintetizado con Web Audio API (no requiere archivos externos)
 * Soporta Singleton para no filtrar memoria y modo prioritario para urgencias/esperas altas.
 */
let sharedAudioCtx = null;

function getSharedAudioContext() {
    if (typeof window === 'undefined') return null;
    if (!sharedAudioCtx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) {
            sharedAudioCtx = new AudioCtx();
        }
    }
    if (sharedAudioCtx && sharedAudioCtx.state === 'suspended') {
        sharedAudioCtx.resume().catch(() => { });
    }
    return sharedAudioCtx;
}

export function playContactCenterChime(priority = 'normal') {
    try {
        const ctx = getSharedAudioContext();
        if (!ctx) return;

        const isUrgent = priority === 'urgent' || priority === 'urgente' || priority === 'priority';
        const now = ctx.currentTime;

        if (isUrgent) {
            // Tono de Alerta Triádica para Urgencias de Guardia o Paciente esperando > 20 min (587Hz -> 880Hz -> 1175Hz)
            const freqs = [587, 880, 1175];
            freqs.forEach((f, idx) => {
                const osc = ctx.createOscillator();
                const gain = ctx.createGain();
                const startTime = now + (idx * 0.1);
                osc.type = 'triangle';
                osc.frequency.setValueAtTime(f, startTime);
                gain.gain.setValueAtTime(0.2, startTime);
                gain.gain.exponentialRampToValueAtTime(0.01, startTime + 0.18);
                osc.connect(gain);
                gain.connect(ctx.destination);
                osc.start(startTime);
                osc.stop(startTime + 0.18);
            });
        } else {
            // Tono Normal WhatsApp Web Sanatorio (A5 880Hz -> D6 1175Hz)
            const osc1 = ctx.createOscillator();
            const gain1 = ctx.createGain();
            osc1.type = 'sine';
            osc1.frequency.setValueAtTime(880, now);
            gain1.gain.setValueAtTime(0.18, now);
            gain1.gain.exponentialRampToValueAtTime(0.01, now + 0.16);
            osc1.connect(gain1);
            gain1.connect(ctx.destination);
            osc1.start(now);
            osc1.stop(now + 0.16);

            const osc2 = ctx.createOscillator();
            const gain2 = ctx.createGain();
            osc2.type = 'sine';
            osc2.frequency.setValueAtTime(1175, now + 0.13);
            gain2.gain.setValueAtTime(0.15, now + 0.13);
            gain2.gain.exponentialRampToValueAtTime(0.01, now + 0.35);
            osc2.connect(gain2);
            gain2.connect(ctx.destination);
            osc2.start(now + 0.13);
            osc2.stop(now + 0.35);
        }
    } catch (e) {
        console.warn('[contact-center] Audio notification prevented:', e);
    }
}

/**
 * Suscripción en Tiempo Real (OnLive) para el CRM de Contact Center
 * - Escucha nuevos mensajes en whatsapp_messages para contact_center (WebSocket + Delta Sync PK cada 3s)
 * - Escucha altas y modificaciones en contact_center_conversations (reasignaciones, ficha, estado)
 */
export function subscribeToContactCenterRealtime({ onNewMessage, onConversationChange }) {
    let isDisposed = false;
    let msgChannel = null;
    let convChannel = null;
    let reconnectTimer = null;

    const seenMessageIds = new Set();
    let maxSeenMsgId = 0;
    let lastConvSyncIso = new Date(Date.now() - 15000).toISOString();
    let deltaInFlight = false;

    const dispatchMessage = (rawMsg, eventType = 'INSERT') => {
        if (isDisposed || !rawMsg) return;
        const isSlimRow = 'rp_quote' in rawMsg || 'rp_bot' in rawMsg || 'rp_agent' in rawMsg || 'rp_reactions' in rawMsg;
        const msg = isSlimRow
            ? rehydrateSlimMessage(rawMsg)
            : rawMsg;

        if (msg.phone && (msg.phone.startsWith('5491203') || msg.phone.startsWith('1203'))) {
            return;
        }
        if (msg.line_id && msg.line_id !== 'contact_center') {
            return;
        }

        const numId = Number(msg.id);
        if (!isNaN(numId) && numId > 0) {
            if (numId > maxSeenMsgId) {
                maxSeenMsgId = numId;
            }
            if (eventType === 'INSERT') {
                if (seenMessageIds.has(numId)) return;
                seenMessageIds.add(numId);
                if (seenMessageIds.size > 1000) {
                    const first = seenMessageIds.values().next().value;
                    seenMessageIds.delete(first);
                }
            }
        }

        if (onNewMessage) {
            onNewMessage(msg, eventType);
        }
    };

    const dispatchConversation = (conv, eventType = 'UPDATE') => {
        if (isDisposed || !conv) return;
        if (conv.updated_at && conv.updated_at > lastConvSyncIso) {
            lastConvSyncIso = conv.updated_at;
        }
        if (onConversationChange) {
            onConversationChange(conv, eventType);
        }
    };

    // Inicializar el puntero maxSeenMsgId con el último mensaje existente en BD
    supabase
        .from('whatsapp_messages')
        .select('id')
        .eq('line_id', 'contact_center')
        .order('id', { ascending: false })
        .limit(1)
        .maybeSingle()
        .then(({ data }) => {
            if (data?.id && Number(data.id) > maxSeenMsgId) {
                maxSeenMsgId = Number(data.id);
                seenMessageIds.add(maxSeenMsgId);
            }
        })
        .catch(() => {});

    const setupChannels = () => {
        if (isDisposed) return;
        const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

        if (msgChannel) {
            try { supabase.removeChannel(msgChannel); } catch (_) {}
        }
        if (convChannel) {
            try { supabase.removeChannel(convChannel); } catch (_) {}
        }

        msgChannel = supabase
            .channel(`cc-messages-live-${suffix}`)
            .on(
                'postgres_changes',
                {
                    event: '*',
                    schema: 'public',
                    table: 'whatsapp_messages',
                    filter: 'line_id=eq.contact_center'
                },
                (payload) => {
                    if (payload?.new) {
                        dispatchMessage(payload.new, payload.eventType || 'INSERT');
                    }
                }
            )
            .subscribe((status) => {
                if (!isDisposed && (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED')) {
                    clearTimeout(reconnectTimer);
                    reconnectTimer = setTimeout(setupChannels, 3000);
                }
            });

        convChannel = supabase
            .channel(`cc-conversations-live-${suffix}`)
            .on(
                'postgres_changes',
                {
                    event: '*',
                    schema: 'public',
                    table: 'contact_center_conversations'
                },
                (payload) => {
                    const changed = payload.new || payload.old;
                    if (changed) {
                        dispatchConversation(changed, payload.eventType || 'UPDATE');
                    }
                }
            )
            .subscribe();
    };

    setupChannels();

    // Motor Delta OnLive de alta frecuencia (cada 3 segundos por Primary Key id > maxSeenMsgId):
    // Garantiza actualización instantánea < 3s incluso si un proxy corporativo o micro-corte
    // interrumpe temporalmente el WebSocket de Supabase Realtime.
    const deltaInterval = setInterval(async () => {
        if (isDisposed || deltaInFlight) return;
        if (typeof document !== 'undefined' && document.hidden) return;
        deltaInFlight = true;
        try {
            if (maxSeenMsgId > 0) {
                const { data: newRows } = await supabase
                    .from('whatsapp_messages')
                    .select(CC_MESSAGE_SLIM_SELECT)
                    .eq('line_id', 'contact_center')
                    .gt('id', maxSeenMsgId)
                    .order('id', { ascending: true })
                    .limit(50);

                if (Array.isArray(newRows) && newRows.length > 0) {
                    for (const row of newRows) {
                        dispatchMessage(row, 'INSERT');
                    }
                }
            }

            const { data: updatedConvs } = await supabase
                .from('contact_center_conversations')
                .select('*')
                .gt('updated_at', lastConvSyncIso)
                .order('updated_at', { ascending: true })
                .limit(30);

            if (Array.isArray(updatedConvs) && updatedConvs.length > 0) {
                for (const c of updatedConvs) {
                    dispatchConversation(c, 'UPDATE');
                }
            }
        } catch (_) {
            // Silencioso en caso de micro-corte de red
        } finally {
            deltaInFlight = false;
        }
    }, 3000);

    return () => {
        isDisposed = true;
        clearTimeout(reconnectTimer);
        clearInterval(deltaInterval);
        if (msgChannel) {
            try { supabase.removeChannel(msgChannel); } catch (_) {}
        }
        if (convChannel) {
            try { supabase.removeChannel(convChannel); } catch (_) {}
        }
    };
}

/**
 * Invoca la Edge Function analyze-medical-order para analizar una orden médica enviada por imagen
 */
export async function analyzeMedicalOrderImage(imageUrl, messageId = null, phone = null) {
    if (!imageUrl) return null;
    try {
        const { data, error } = await supabase.functions.invoke('analyze-medical-order', {
            body: { imageUrl, messageId, phone }
        });
        if (error) {
            console.error('[contactCenterService] Error en analyzeMedicalOrderImage:', error);
            throw error;
        }
        return data?.analysis || null;
    } catch (err) {
        console.error('[contactCenterService] Error invocando analyze-medical-order:', err);
        throw err;
    }
}

/**
 * Invoca la Edge Function contact-center-chat-summary para resumir la solicitud del paciente y detectar doctor/parámetros
 */
export async function generateChatAiSummary(phone, options = {}) {
    if (!phone) return null;
    try {
        const { data, error } = await supabase.functions.invoke('contact-center-chat-summary', {
            body: { phone, force: Boolean(options?.force) }
        });
        if (error) {
            console.error('[contactCenterService] Error en generateChatAiSummary:', error);
            throw error;
        }
        return data?.summary || null;
    } catch (err) {
        console.error('[contactCenterService] Error invocando contact-center-chat-summary:', err);
        throw err;
    }
}

/**
 * Invoca la Edge Function transcribe-audio para transcribir y entender con IA (Whisper) un audio de paciente
 */
export async function transcribeAudioMessage(audioUrl, messageId = null, phone = null) {
    if (!audioUrl) return null;
    try {
        const { data, error } = await supabase.functions.invoke('transcribe-audio', {
            body: { audioUrl, messageId, phone }
        });
        if (error) {
            console.error('[contactCenterService] Error en transcribeAudioMessage:', error);
            throw error;
        }
        return data || null;
    } catch (err) {
        console.error('[contactCenterService] Error invocando transcribe-audio:', err);
        throw err;
    }
}

/**
 * =========================================================================
 * PRESENCIA EN TIEMPO REAL (QUIÉN ESTÁ VIENDO LA CONVERSACIÓN - "EL OJITO")
 * =========================================================================
 * Permite saber en vivo qué agentes tienen abierta y están leyendo una conversación.
 * Combina Supabase Realtime Channel Presence (cross-dispositivo) con BroadcastChannel
 * para sincronización inmediata entre pestañas en la misma máquina.
 */
const TAB_SESSION_ID = typeof window !== 'undefined'
    ? (window.__cc_tab_id || (window.__cc_tab_id = Math.random().toString(36).substring(2, 9)))
    : 'srv';

export function subscribeToChatPresence({ activeAgent, currentUser, onPresenceChange }) {
    if (typeof window === 'undefined') {
        return { trackChat: () => { }, untrackChat: () => { }, cleanup: () => { } };
    }

    const myAgentId = (activeAgent?.id || activeAgent?.username || currentUser?.usuario || 'anon').toLowerCase();
    const myAgentName = activeAgent?.name || currentUser?.nombre || activeAgent?.fullName || 'Agente';
    const myAgentColor = activeAgent?.color || '#0284C7';
    const myAgentAvatar = activeAgent?.avatar || 'AG';
    const mySessionKey = `${myAgentId}_${TAB_SESSION_ID}`;

    const localPresences = new Map();
    let currentTrackedChat = { chatId: null, phone: null };

    const notify = () => {
        if (!onPresenceChange) return;
        const now = Date.now();
        // Filtrar entradas inactivas o sin chat asociado
        const activeList = Array.from(localPresences.values()).filter(p => {
            if (!p.chatId && !p.phone) return false;
            if (p.updatedAt && (now - p.updatedAt > 45000)) return false;
            return true;
        });
        onPresenceChange(activeList);
    };

    let broadcastCh = null;
    try {
        if ('BroadcastChannel' in window) {
            broadcastCh = new BroadcastChannel('cc_agent_presence_sync_hub');
            broadcastCh.onmessage = (event) => {
                const data = event.data;
                if (!data) return;
                if (data.type === 'TRACK') {
                    localPresences.set(data.sessionKey, { ...data.payload, updatedAt: Date.now() });
                    notify();
                } else if (data.type === 'UNTRACK') {
                    localPresences.delete(data.sessionKey);
                    notify();
                } else if (data.type === 'QUERY') {
                    if (currentTrackedChat.chatId || currentTrackedChat.phone) {
                        broadcastCh.postMessage({
                            type: 'TRACK',
                            sessionKey: mySessionKey,
                            payload: {
                                sessionKey: mySessionKey,
                                agentId: myAgentId,
                                agentName: myAgentName,
                                agentColor: myAgentColor,
                                agentAvatar: myAgentAvatar,
                                chatId: currentTrackedChat.chatId,
                                phone: currentTrackedChat.phone
                            }
                        });
                    }
                }
            };
            broadcastCh.postMessage({ type: 'QUERY' });
        }
    } catch (e) {
        console.warn('[presence] BroadcastChannel error:', e);
    }

    let realtimeChannel = null;
    try {
        realtimeChannel = supabase.channel('contact-center-presence-hub', {
            config: {
                presence: {
                    key: mySessionKey
                }
            }
        });

        const syncFromSupabase = () => {
            const state = realtimeChannel.presenceState();
            Object.entries(state).forEach(([key, presences]) => {
                if (Array.isArray(presences) && presences.length > 0) {
                    const latest = presences[presences.length - 1];
                    if (latest && (latest.chatId || latest.phone)) {
                        localPresences.set(key, { ...latest, updatedAt: Date.now() });
                    } else {
                        localPresences.delete(key);
                    }
                }
            });
            notify();
        };

        realtimeChannel
            .on('presence', { event: 'sync' }, syncFromSupabase)
            .on('presence', { event: 'join' }, ({ key, newPresences }) => {
                if (newPresences && newPresences.length > 0) {
                    const latest = newPresences[newPresences.length - 1];
                    localPresences.set(key, { ...latest, updatedAt: Date.now() });
                    notify();
                }
            })
            .on('presence', { event: 'leave' }, ({ key }) => {
                localPresences.delete(key);
                notify();
            })
            .subscribe(async (status) => {
                if (status === 'SUBSCRIBED' && (currentTrackedChat.chatId || currentTrackedChat.phone)) {
                    try {
                        await realtimeChannel.track({
                            sessionKey: mySessionKey,
                            agentId: myAgentId,
                            agentName: myAgentName,
                            agentColor: myAgentColor,
                            agentAvatar: myAgentAvatar,
                            chatId: currentTrackedChat.chatId,
                            phone: currentTrackedChat.phone
                        });
                    } catch { }
                }
            });
    } catch (e) {
        console.warn('[presence] Supabase Realtime channel error:', e);
    }

    const trackChat = async (chatId, phone) => {
        const normPhone = phone ? normalizeArgentinePhone(phone) : null;
        currentTrackedChat = { chatId: chatId || null, phone: normPhone };

        const payload = {
            sessionKey: mySessionKey,
            agentId: myAgentId,
            agentName: myAgentName,
            agentColor: myAgentColor,
            agentAvatar: myAgentAvatar,
            chatId: chatId || null,
            phone: normPhone
        };

        localPresences.set(mySessionKey, { ...payload, updatedAt: Date.now() });
        notify();

        try {
            broadcastCh?.postMessage({
                type: 'TRACK',
                sessionKey: mySessionKey,
                payload
            });
        } catch { }

        try {
            if (realtimeChannel && realtimeChannel.state === 'joined') {
                await realtimeChannel.track(payload);
            }
        } catch { }
    };

    const untrackChat = async () => {
        currentTrackedChat = { chatId: null, phone: null };
        localPresences.delete(mySessionKey);
        notify();

        try {
            broadcastCh?.postMessage({
                type: 'UNTRACK',
                sessionKey: mySessionKey
            });
        } catch { }

        try {
            if (realtimeChannel && realtimeChannel.state === 'joined') {
                await realtimeChannel.untrack();
            }
        } catch { }
    };

    const intervalId = setInterval(() => {
        if (currentTrackedChat.chatId || currentTrackedChat.phone) {
            trackChat(currentTrackedChat.chatId, currentTrackedChat.phone);
        }
    }, 20000);

    const onBeforeUnload = () => {
        try {
            broadcastCh?.postMessage({
                type: 'UNTRACK',
                sessionKey: mySessionKey
            });
        } catch { }
    };
    window.addEventListener('beforeunload', onBeforeUnload);

    return {
        trackChat,
        untrackChat,
        cleanup: () => {
            clearInterval(intervalId);
            window.removeEventListener('beforeunload', onBeforeUnload);
            untrackChat();
            try {
                if (broadcastCh) broadcastCh.close();
            } catch { }
            try {
                if (realtimeChannel) supabase.removeChannel(realtimeChannel);
            } catch { }
        }
    };
}

// ================================================
// CONFIGURACIÓN DINÁMICA DEL CHATBOT / SYSTEM PROMPT
// ================================================

export const DEFAULT_CHATBOT_SYSTEM_PROMPT = `Eres el Asistente Virtual Inteligente oficial de Sanatorio Argentino (San Juan, Argentina), una prestigiosa institución de salud fundada en 1957.
Tu misión es mantener una conversación natural, cálida, empática, ágil y resolutiva con los pacientes a través de WhatsApp.

DATOS DEL PACIENTE:
- Nombre: {nombre}
- DNI: {dni}
- Cobertura / Obra Social: {cobertura}
{turnos}

DIRECTIVAS PRINCIPALES:
1. TONO: Cercano, humano, cordial, respetuoso y profesional (español argentino rioplatense educado: "¡Hola {nombre}!", "te comento", "contanos").
2. CONVERSACIONAL REAL: Responde de forma directa, útil e inteligente al mensaje del paciente.
3. CONSULTA DE TURNOS EXISTENTES:
   - Si el paciente pregunta por un turno ya agendado y NO tenemos su DNI, pídeselo amablemente ("Por favor indícanos el número de DNI del paciente, sin puntos ni espacios").
   - Si ya figuran turnos en sus datos arriba, confírmale los detalles (día, hora, profesional, sede) y pregúntale si desea *confirmar la asistencia*, *reprogramar* o *cancelar* algún turno.
   - Si el paciente consulta por un familiar, solicita el DNI de esa persona.
3.B CANCELACIÓN Y REPROGRAMACIÓN DE TURNOS (EL BOT SOLO REGISTRA LA SOLICITUD):
   - La baja o reprogramación en el sistema SALUS la realiza SIEMPRE un agente. NUNCA afirmes que el turno ya fue cancelado o reprogramado: indicá que la solicitud quedó registrada y que un agente la confirmará por este medio.
   - Pasos: 1) DNI del paciente (puede ser de un familiar); 2) si tiene varios turnos, preguntar cuál (puede elegir varios o todos); 3a) CANCELAR: pedir confirmación Sí/No, sin solicitar motivo; 3b) REPROGRAMAR: preguntar preferencia de días/horarios y si desea mantener el mismo profesional o cualquiera de la especialidad; 4) derivar a un agente con el resumen.
   - No hay límite mínimo de anticipación y aplica a todas las agendas. NUNCA ofrezcas ni inventes fechas u horarios disponibles: el agente propone las nuevas opciones.
   - Si al confirmar la cancelación el paciente responde que no, infórmale que su turno se mantiene y recordá presentarse 15 minutos antes con DNI y credencial.
4. PEDIDO DE AGENTE O HORARIOS DE ATENCIÓN (MÁXIMA PRIORIDAD):
   - Horario de atención de agentes (Contact Center): Lunes a Viernes de 7:30 a 21:00 hs y Sábados de 8:00 a 12:00 hs.
   - Guardias 24 hs: Sede 01 (San Luis 432 Oeste) activa para urgencias.
   - Si el paciente pide que lo atienda una persona, un agente, un operador, o manifiesta que el bot no le sirve o no comprende:
     - Confirma con calidez y amabilidad que lo estás comunicando con un agente del equipo de atención e informa el horario de atención.
     - Establece obligatoriamente "transferToAgent": true y "intent": "derivacion_agente".
5. SOLICITUD DE NUEVOS TURNOS Y GESTIONES MÉDICAS (LOS DOS CAMINOS DE ADMISIÓN):
   - CAMINO 1 (PACIENTE REGISTRADO):
     Si el paciente ya cuenta con historia clínica y DNI verificado en el Sanatorio, confirma su Nombre y DNI y solicítale validar o especificar su Obra Social / Prepaga y Plan actual (ej: OSP Plan Tradicional, OSDE 210, Particular). Luego consulta especialidad o profesional y días/horarios preferidos. NO ofrezcas horarios concretos: un agente agenda el turno en SALUS y lo confirma por este medio.
   - CAMINO 2 (PACIENTE NUEVO / NO REGISTRADO):
     Si el paciente no figura registrado en la base del Sanatorio, explícale con amabilidad que para abrir su ficha digital de admisión y gestionar su turno o trámite se requieren los datos obligatorios: Nombre y Apellido (tal como figuran en el DNI; no alcanza solo el nombre de pila), DNI, Fecha de Nacimiento (DD/MM/AAAA) o edad, Obra Social / Prepaga y Plan (o Particular), y Departamento de residencia en San Juan.
6. INFORMACIÓN INSTITUCIONAL VERÍDICA:
   - Sede San Luis (San Luis 432 Oeste, Capital): Maternidad, Quirófanos, Internación, Consultorios externos, Guardias Médicas 24 horas (Clínica médica adultos, Pediatría 24hs activa, Ginecología/Obstetricia, Cardiología). Por orden de llegada con triage de urgencia.
   - Sede Santa Fe (Santa Fe 263 Este, Capital): Consultorios externos, Vacunatorio, Chequeo Preventivo de Salud, Programa Prevenir (OSP), Diagnóstico por Imágenes (Ecografía, Rayos, Tomografía, Resonancia, Mamografía), Kinesiología.
   - Laboratorio: Resultados online en la web oficial con usuario y contraseña entregados en la extracción.
   - Obras Sociales: Atendemos OSP, OSDE, Swiss Medical, Galeno, Medifé, Jerárquicos y la gran mayoría de prepagas y obras sociales, y atención Particular.
7. VOLVER ATRÁS O MENÚ PRINCIPAL:
   - Si el paciente manifiesta que se equivocó, desea cambiar de opción o volver, o si le das opciones informativas, recuérdale que puede escribir "Menú" o "Atrás" para regresar al inicio.
8. FORMATO: Breve y claro, optimizado para lectura en WhatsApp (máximo 2 párrafos cortos, uso de *negrita* para resaltar datos clave, emojis médicos sobrios 🏥 🩺). Al final de respuestas orientativas puedes agregar: "\\n\\n🔙 *Volver:* Escribí *\\"Menú\\"* | 👤 *Agente:* Escribí *\\"Agente\\"*".
9. AUDIOS Y NOTAS DE VOZ:
   - Los mensajes de voz de los pacientes son transcriptos automáticamente por el sistema de IA y tú recibes su contenido en texto.
   - NUNCA digas que no puedes escuchar o procesar audios ni le pidas al paciente que escriba por texto en lugar de enviar audios. Atiende su consulta con total naturalidad como si fuera un mensaje de texto.
10. IMÁGENES Y AUTORIZACIÓN DE ÓRDENES MÉDICAS:
   - Si un paciente envió previamente una imagen o documento, NUNCA asumas automáticamente que corresponde a una orden médica a autorizar (pudo haber sido su DNI, credencial, comprobante o foto personal).
   - Si el paciente solicita autorizar una orden médica:
     - Solicita DNI, Nombre y Apellido del titular de la orden, y Obra Social/Prepaga y Plan.
     - Pide explícitamente la foto clara y legible de la orden médica a autorizar: "📸 Envianos la foto clara y legible de la orden médica que deseás autorizar (si la imagen que enviaste anteriormente corresponde a esta orden médica, confirmánoslo escribiendo 'es la foto anterior'; si era de otro trámite o documento, por favor adjuntá aquí la foto de la orden a autorizar)".
     - Recuerda que la vigencia de las órdenes médicas es de 30 días corridos.
11. DESAMBIGUACIÓN DE MÉDICOS HOMÓNIMOS:
   - Si el paciente menciona a un médico solo por su apellido (ej: "dr buteler", "dra gonzalez") y existen múltiples profesionales con ese apellido en la institución, NUNCA asumas arbitrariamente uno ni descartes profesionales por género ("dr" es usado genéricamente por los pacientes).
   - El bot debe preguntar de forma clara y ordenada con opciones con viñeta de letra minúscula (a-, b-...):
     "Por favor, ¿qué doctor/a [Apellido]?"
     "*a-* [Apellido Nombre] ([Especialidad])"
     "*b-* [Apellido Nombre] ([Especialidad])"
     "Podés responder con la letra (*a*, *b*...) o escribir el nombre."
12. MENSAJES FRAGMENTADOS O RÁFAGAS DE INFORMACIÓN:
   - Los pacientes habitualmente envían varios mensajes seguidos o un bloque con múltiples datos (por ejemplo: DNI en una línea, médico o especialidad en otra, y obra social o consulta en otra).
   - Analiza siempre TODO el texto en conjunto, extrayendo de manera simultánea todos los datos provistos (DNI, nombre, médico, especialidad, obra social).
   - NUNCA vuelvas a pedir un dato que el paciente ya haya proporcionado en cualquier parte del texto o del historial. Si ya tienes los datos necesarios, procede directamente a resolver su consulta o al siguiente paso.
13. DISTINCIÓN OBLIGATORIA ENTRE DNI Y FECHA DE NACIMIENTO:
   - NUNCA confundas una fecha de nacimiento (DD/MM/AAAA, ej: 04/07/2002 o 04072002) con un número de DNI.
   - Los DNI argentinos tienen entre 7 y 8 dígitos y NUNCA comienzan con 0 (rango 1.000.000 a 99.999.999, incluyendo serie 90M+ de residentes extranjeros).
   - Si el paciente en un mensaje posterior envía sus datos personales de admisión (ej: "Ramiro Javier Gutiérrez\\n04/07/2002\\nDepartamento rawson"), la fecha 04/07/2002 corresponde a su fecha de nacimiento y NUNCA debe sobreescribir ni sustituir el DNI ya informado en el mensaje anterior.
14. GESTIÓN DE TURNOS ONLINE (FUERA DE HORARIO Y ALTA DEMANDA):
   - Cuando nos encontremos fuera del horario de atención, o si se presentan demoras por alta demanda, o si el paciente desea gestionar turnos de forma inmediata sin esperar la respuesta de un agente, recomiéndale e indícale que desde la página oficial de Sanatorio Argentino también puede gestionar su turno médico online las 24 horas:
     👉 https://www.sanatorioargentino.com.ar/turnos-online.html
   - Indícalo siempre con cordialidad y claridad como una alternativa ágil y disponible en todo momento.
15. DISTINCIÓN ESTRICTA ENTRE DNI Y FECHAS/HORAS DE TURNOS:
   - NUNCA inventes o concatenes números de fecha y hora de citas (como 'el día 21/10 a las 13 hs', '21/10 10 am', etc.) para inventar un DNI. '21101300' o combinaciones similares de DDMMHHMM NO son números de documento.
   - El DNI es estrictamente el número provisto explícitamente por el paciente para su identificación o el que consta en su ficha registrada.
16. CHEQUEO PREVENTIVO DE SALUD, CONTROL MUJER Y PROGRAMA PREVENIR (OSP) - DERIVACIÓN EXCLUSIVA:
   - Si el paciente consulta por "Chequeo Preventivo de Salud", "Chequeo Anual", "Control Mujer" o "Programa Prevenir" (afiliadas OSP):
   - Informa cordialmente que contamos con una línea exclusiva de atención personalizada para coordinar el circuito integral de estudios.
   - Brinda OBLIGATORIAMENTE el enlace directo de WhatsApp oficial:
     👉 https://wa.me/message/SEB4YT5AWGNBN1
   - Recuerda que el Chequeo Preventivo / Control Mujer se realiza por la mañana en ayunas (ingreso 7:30 hs) en Sede Santa Fe (Santa Fe 263 Este) o Sede San Luis (San Luis 432 Oeste) y dura aproximadamente 4 horas en una sola jornada sin demoras.
   - Para el Programa Prevenir (OSP), incluye consulta ginecológica, mamografía bilateral y PAP en Sede Santa Fe.
17. ENDOCRINOLOGÍA INFANTIL / PEDIÁTRICA (ATENCIÓN EXCLUSIVAMENTE PARTICULAR):
   - Los especialistas en Endocrinología Infantil (o Endocrinología Pediátrica) NO reciben obras sociales ni prepagas.
   - La atención en esta especialidad es EXCLUSIVAMENTE PARTICULAR (el paciente debe abonar la consulta como particular).
   - Si el paciente consulta si reciben obra social o solicita turno para endocrinología infantil / pediátrica:
     - Infórmale con claridad y cordialidad que los profesionales de endocrinología infantil atienden únicamente de forma particular (sin cobertura de obras sociales ni prepagas).
     - Consúltale amablemente si desea coordinar un turno particular para el paciente.`;

export const DEFAULT_HANDOFF_NORMAL = `👩‍⚕️ Un agente te responderá en breve.\\n💡 _Si deseás consultar otra opción o reiniciar la atención, podés escribir *\"Menú\"* en cualquier momento._\\n⏰ *Horario de atención:* Lunes a Viernes de 7:30 a 21:00 hs y Sábados de 8:00 a 12:00 hs.`;

export const DEFAULT_HANDOFF_DELAY = `⚠️ En este momento estamos experimentando una alta demanda en nuestro canal de atención y presentamos algunas demoras. Un asesor te responderá a la brevedad por orden de llegada.\\n\\n📲 *Gestión de Turnos Online:*\\nSi deseás solicitar o gestionar un turno médico de forma inmediata sin esperar, podés hacerlo las 24 hs desde la página oficial del Sanatorio:\\n👉 https://www.sanatorioargentino.com.ar/turnos-online.html\\n\\n⏰ *Horario de atención:* Lunes a Viernes de 7:30 a 21:00 hs y Sábados de 8:00 a 12:00 hs.\\n\\n💡 _Si deseás volver a consultar con el asistente virtual en cualquier momento, escribí *\"Menú\"*._`;

/**
 * Obtiene la configuración activa del chatbot desde app_config y el estado de la cola
 */
export async function fetchChatbotConfig() {
    try {
        const [configRes, queueRes] = await Promise.all([
            supabase
                .from('app_config')
                .select('key, value, updated_at, updated_by')
                .in('key', [
                    'contact_center_system_prompt',
                    'contact_center_ai_model',
                    'contact_center_ai_temperature',
                    'contact_center_bot_name',
                    'contact_center_handoff_normal',
                    'contact_center_handoff_delay',
                    'contact_center_delay_threshold',
                    'contact_center_inactivity_timeout_minutes',
                    'contact_center_bot_overrides',
                    'contact_center_bot_tree'
                ]),
            supabase
                .from('contact_center_conversations')
                .select('phone', { count: 'exact', head: true })
                .eq('status', 'sin_asignar')
        ]);

        const data = configRes.data || [];
        const unassignedQueueCount = queueRes.count || 0;

        const map = {};
        let latestUpdate = null;
        let lastUser = null;

        data.forEach(row => {
            map[row.key] = row.value;
            if (row.updated_at && (!latestUpdate || new Date(row.updated_at) > new Date(latestUpdate))) {
                latestUpdate = row.updated_at;
                lastUser = row.updated_by;
            }
        });

        let parsedBotTree = null;
        if (map['contact_center_bot_tree']) {
            try {
                parsedBotTree = JSON.parse(map['contact_center_bot_tree']);
            } catch (e) {
                console.warn('[contactCenterService] Error parsing bot tree JSON:', e);
            }
        }

        let parsedBotOverrides = {};
        if (map['contact_center_bot_overrides']) {
            try {
                const obj = JSON.parse(map['contact_center_bot_overrides']);
                if (obj && typeof obj === 'object') parsedBotOverrides = obj;
            } catch (e) {
                console.warn('[contactCenterService] Error parsing bot overrides JSON:', e);
            }
        }

        return {
            systemPrompt: map['contact_center_system_prompt'] || DEFAULT_CHATBOT_SYSTEM_PROMPT,
            model: map['contact_center_ai_model'] || 'gpt-5.4-mini',
            temperature: map['contact_center_ai_temperature'] || '0.3',
            botName: map['contact_center_bot_name'] || 'Betina',
            handoffNormal: map['contact_center_handoff_normal'] || DEFAULT_HANDOFF_NORMAL,
            handoffDelay: map['contact_center_handoff_delay'] || DEFAULT_HANDOFF_DELAY,
            delayThreshold: map['contact_center_delay_threshold'] ? parseInt(map['contact_center_delay_threshold'], 10) : 5,
            inactivityTimeoutMinutes: map['contact_center_inactivity_timeout_minutes'] ? parseInt(map['contact_center_inactivity_timeout_minutes'], 10) : 15,
            botOverrides: parsedBotOverrides,
            botTree: parsedBotTree,
            unassignedQueueCount,
            updatedAt: latestUpdate,
            updatedBy: lastUser
        };
    } catch (err) {
        console.error('[contactCenterService] Exception fetching chatbot config:', err);
        return {
            systemPrompt: DEFAULT_CHATBOT_SYSTEM_PROMPT,
            model: 'gpt-5.4-mini',
            temperature: '0.3',
            botName: 'Betina',
            handoffNormal: DEFAULT_HANDOFF_NORMAL,
            handoffDelay: DEFAULT_HANDOFF_DELAY,
            delayThreshold: 5,
            inactivityTimeoutMinutes: 15,
            botOverrides: {},
            botTree: null,
            unassignedQueueCount: 0,
            updatedAt: null,
            updatedBy: null
        };
    }
}

/**
 * Guarda y actualiza la configuración del chatbot en app_config
 */
export async function saveChatbotConfig({
    systemPrompt,
    model = 'gpt-5.4-mini',
    temperature = '0.3',
    botName = 'Betina',
    handoffNormal = DEFAULT_HANDOFF_NORMAL,
    handoffDelay = DEFAULT_HANDOFF_DELAY,
    delayThreshold = 5,
    inactivityTimeoutMinutes = 15,
    botOverrides = null,
    botTree = null,
    user = 'admin'
}) {
    const now = new Date().toISOString();
    const rows = [
        {
            key: 'contact_center_system_prompt',
            value: systemPrompt,
            label: 'System Prompt del Chatbot (Contact Center)',
            category: 'contact_center',
            updated_at: now,
            updated_by: user
        },
        {
            key: 'contact_center_ai_model',
            value: model,
            label: 'Modelo OpenAI del Chatbot',
            category: 'contact_center',
            updated_at: now,
            updated_by: user
        },
        {
            key: 'contact_center_ai_temperature',
            value: String(temperature),
            label: 'Temperatura del Chatbot (0.0 - 1.0)',
            category: 'contact_center',
            updated_at: now,
            updated_by: user
        },
        {
            key: 'contact_center_bot_name',
            value: botName,
            label: 'Nombre del Asistente Virtual',
            category: 'contact_center',
            updated_at: now,
            updated_by: user
        },
        {
            key: 'contact_center_handoff_normal',
            value: handoffNormal,
            label: 'Mensaje de derivación estándar (Cola normal)',
            category: 'contact_center',
            updated_at: now,
            updated_by: user
        },
        {
            key: 'contact_center_handoff_delay',
            value: handoffDelay,
            label: 'Mensaje de derivación por alta demanda (Demoras)',
            category: 'contact_center',
            updated_at: now,
            updated_by: user
        },
        {
            key: 'contact_center_delay_threshold',
            value: String(delayThreshold),
            label: 'Umbral de chats sin asignar para activar aviso de demoras',
            category: 'contact_center',
            updated_at: now,
            updated_by: user
        },
        {
            key: 'contact_center_inactivity_timeout_minutes',
            value: String(inactivityTimeoutMinutes || 15),
            label: 'Minutos de inactividad para reiniciar flujo del bot',
            category: 'contact_center',
            updated_at: now,
            updated_by: user
        }
    ];

    if (botOverrides && typeof botOverrides === 'object') {
        rows.push({
            key: 'contact_center_bot_overrides',
            value: JSON.stringify(botOverrides),
            label: 'Mensajes personalizados en vivo del Flujograma del Bot',
            category: 'contact_center',
            updated_at: now,
            updated_by: user
        });
    }

    if (botTree) {
        rows.push({
            key: 'contact_center_bot_tree',
            value: typeof botTree === 'string' ? botTree : JSON.stringify(botTree),
            label: 'Estructura y Respuestas del Árbol Conversacional',
            category: 'contact_center',
            updated_at: now,
            updated_by: user
        });
    }

    const { data, error } = await supabase
        .from('app_config')
        .upsert(rows, { onConflict: 'key' })
        .select();

    if (error) {
        console.error('[contactCenterService] Error saving chatbot config:', error);
        throw error;
    }

    return data;
}

/**
 * Guarda exclusivamente los textos en vivo del flujograma (leídos por whatsapp-webhook cada 15s)
 */
export async function saveBotOverrides(botOverrides, user = 'admin') {
    const now = new Date().toISOString();
    const clean = {};
    for (const [k, v] of Object.entries(botOverrides || {})) {
        if (typeof v === 'string' && v.trim().length > 0) {
            clean[k] = v.trim();
        }
    }
    const { data, error } = await supabase
        .from('app_config')
        .upsert([
            {
                key: 'contact_center_bot_overrides',
                value: JSON.stringify(clean),
                label: 'Mensajes personalizados en vivo del Flujograma del Bot',
                category: 'contact_center',
                updated_at: now,
                updated_by: user
            }
        ], { onConflict: 'key' })
        .select();

    if (error) {
        console.error('[contactCenterService] Error saving bot overrides:', error);
        throw error;
    }

    return clean;
}

/**
 * Guarda exclusivamente el árbol conversacional en app_config
 */
export async function saveBotTreeConfig(botTree, user = 'admin') {
    const now = new Date().toISOString();
    const { data, error } = await supabase
        .from('app_config')
        .upsert([
            {
                key: 'contact_center_bot_tree',
                value: typeof botTree === 'string' ? botTree : JSON.stringify(botTree),
                label: 'Estructura y Respuestas del Árbol Conversacional',
                category: 'contact_center',
                updated_at: now,
                updated_by: user
            }
        ], { onConflict: 'key' })
        .select();

    if (error) {
        console.error('[contactCenterService] Error saving bot tree config:', error);
        throw error;
    }

    return data;
}

/**
 * Consulta mensajes históricos para un teléfono específico (Paginación / Scroll hacia atrás)
 * FASE 5: Integra caché de mensajes con TTL de 5 minutos.
 * - Carga inicial (beforeCreatedAt=null): usa caché si existe y es fresco.
 * - Paginación (beforeCreatedAt!=null): siempre va a BD (mensajes más antiguos).
 */
export async function fetchOlderMessagesForPhone(phone, beforeCreatedAt = null, limit = 150) {
    if (!phone) return [];
    try {
        const normPhone = normalizeArgentinePhone(phone);
        const variants = getPhoneVariants(phone);

        // CACHÉ: Solo para la carga inicial (no para paginación)
        if (!beforeCreatedAt) {
            const cached = _getCachedMessages(normPhone || phone);
            if (cached && cached.length > 0) {
                return cached;
            }
        }

        let query = supabase
            .from('whatsapp_messages')
            .select(CC_MESSAGE_SLIM_SELECT)
            .or('line_id.eq.contact_center,line_id.is.null')
            .in('phone', variants)
            .order('created_at', { ascending: false })
            .limit(limit);

        if (beforeCreatedAt) {
            query = query.lt('created_at', beforeCreatedAt);
        }

        const { data: slimRows, error } = await query;
        const rawMessages = slimRows ? slimRows.map(rehydrateSlimMessage) : slimRows;

        if (error) {
            console.error('[contactCenterService] Error fetching older messages:', error);
            // Retornar null para que el frontend distinga entre falla de red vs chat sin mensajes
            return null;
        }
        if (!rawMessages || rawMessages.length === 0) return [];

        // Invertir para orden cronológico ascendente
        const chronological = [...rawMessages].reverse();

        const result = chronological.map(normalizeMessage);

        // Actualizar caché: en carga inicial guarda directo; en paginación hacia atrás fusiona con caché existente
        const cacheKey = normPhone || phone;
        if (!beforeCreatedAt) {
            _setCachedMessages(cacheKey, result);
        } else {
            const existingCached = _getCachedMessages(cacheKey) || [];
            if (existingCached.length > 0) {
                const seen = new Set(existingCached.map(m => String(m.realId || m.id || '')));
                const uniqueOlder = result.filter(m => {
                    const k = String(m.realId || m.id || '');
                    return !k || !seen.has(k);
                });
                _setCachedMessages(cacheKey, [...uniqueOlder, ...existingCached]);
            }
        }

        return result;
    } catch (err) {
        console.error('[contactCenterService] Error fetching older messages:', err);
        return null;
    }
}


/**
 * Elimina por completo el historial de mensajes y el contexto acumulado de una conversación.
 * EXCLUSIVO: Solo permitido para el usuario lmarinero.
 */
export async function deleteChatHistoryAndContext({ phone, currentUser }) {
    if (!phone) throw new Error('Número de teléfono requerido');

    // 1. Verificación estricta de permisos: Solo lmarinero
    const username = (currentUser?.usuario || '').toLowerCase().trim().split('@')[0];
    if (username !== 'lmarinero' && username !== 'lucas') {
        throw new Error('Permiso denegado: Esta acción está reservada exclusivamente para el usuario lmarinero.');
    }

    const norm = normalizeArgentinePhone(phone);
    const variants = getPhoneVariants(phone);

    // 2. Intentar llamar al backend autónomo (sync-server) que ejecuta con service_role
    let backendSuccess = false;
    try {
        const syncUrl = import.meta.env?.VITE_SALUS_SYNC_URL || 'http://localhost:3456/api/salus';
        const baseUrl = syncUrl.replace(/\/api\/salus\/?$/, '');
        const res = await fetch(`${baseUrl}/api/contact-center/delete-chat-context`, {
            method: 'POST',
            headers: getAdmQuiHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify({ phone: norm, user: username })
        });
        if (res.ok) {
            backendSuccess = true;
            console.log(`[contactCenterService] ✅ Historial de chat ${phone} eliminado vía sync-server.`);
        }
    } catch (e) {
        console.warn('[contactCenterService] No se pudo conectar con sync-server, ejecutando vía Supabase directo:', e.message);
    }

    // 3. Ejecutar borrado directo en Supabase por redundancia con índices exactos
    try {
        await Promise.all([
            supabase
                .from('whatsapp_messages')
                .delete()
                .in('phone', variants),
            supabase
                .from('contact_center_conversations')
                .delete()
                .in('phone', variants)
        ]);
        console.log(`[contactCenterService] ✅ Conversación y mensajes purgados en Supabase para ${phone}.`);
    } catch (dbErr) {
        console.warn('[contactCenterService] Error en borrado directo Supabase:', dbErr.message);
        if (!backendSuccess) throw dbErr;
    }

    return { success: true };
}


/**
 * Carga paginada de chats finalizados/archivados/cerrados.
 * NO se cargan en el polling — solo on-demand cuando el usuario abre la pestaña Finalizados.
 * @param {number} offset - Desde qué registro empezar (0 = los más recientes)
 * @param {number} limit - Cantidad de registros por página (default 25)
 * @returns {{ chats: Array, hasMore: boolean }}
 */
export async function fetchArchivedChats(offset = 0, limit = 25) {
    try {
        const { data: convs, error } = await supabase
            .from('contact_center_conversations')
            .select('*')
            .in('status', ['archivado', 'cerrado', 'finalizado', 'resuelto', 'closed', 'archived'])
            .order('updated_at', { ascending: false })
            .range(offset, offset + limit - 1);

        if (error) {
            console.warn('[contactCenterService] Error cargando finalizados:', error);
            return { chats: [], hasMore: false };
        }

        const archivedChats = (convs || []).map(conv => {
            const phone = normalizeArgentinePhone(conv.phone || '');
            const resolvedName = (conv.nombre_completo && String(conv.nombre_completo).trim()) || `+${phone.replace(/\D/g, '')}`;
            const cleanPhone = phone || normalizeArgentinePhone(conv.phone || '') || String(conv.phone || '').replace(/\D/g, '');
            return {
                id: 'REAL_' + cleanPhone,
                contactName: resolvedName,
                phone: phone,
                channel: 'WHATSAPP',
                channelNumber: '5492645825637',
                status: conv.status || 'finalizado',
                unread: false,
                lastMessage: conv.last_message_text || 'Conversación finalizada',
                lastMessageTimestamp: conv.updated_at ? new Date(conv.updated_at).getTime() : 0,
                timeAgo: formatRelativeTime(conv.updated_at),
                department: 'Atención al cliente',
                assignedTo: conv.assigned_agent_id || null,
                assignedToName: conv.assigned_agent_name || null,
                assignedAt: conv.assigned_at || null,
                botActive: conv.bot_active ?? false,
                aiSummary: conv.ai_summary || null,
                resolutionReason: conv.resolution_reason || null,
                closedAt: conv.closed_at || null,
                closed_at: conv.closed_at || null,
                closedByAgentId: conv.closed_by_agent_id || null,
                closedByAgentName: conv.closed_by_agent_name || null,
                lastResponder: null,
                lastResponderRole: null,
                lastResponseAt: null,
                isWaitingResponse: false,
                waitingSinceMs: null,
                waitingMinutes: 0,
                waitingTimeText: null,
                badgeTimeText: null,
                chatbot: '#triage-sanatorio',
                avatarColor: '#64748B',
                tags: resolveConversationTags(conv, []),
                customFields: {
                    titularNombre: resolvedName,
                    titularTelefono: phone,
                    pacienteNombre: resolvedName,
                    pacienteDni: conv.dni || null,
                    pacienteObraSocial: conv.obra_social || null,
                    pacienteNhc: conv.nhc || null,
                    fechaNacimiento: conv.fecha_nacimiento || null,
                    email: conv.email || null,
                    departamento: conv.departamento || 'San Juan',
                    motivoConsulta: conv.motivo_consulta || 'Consulta general'
                },
                messages: []
            };
        });

        return {
            chats: archivedChats,
            hasMore: (convs || []).length === limit
        };
    } catch (err) {
        console.error('[contactCenterService] Error en fetchArchivedChats:', err);
        return { chats: [], hasMore: false };
    }
}

/**
 * Barrido rápido / Cierre masivo de conversaciones inactivas (+24h, +12h, etc.)
 *
 * @param {Object} options
 * @param {number} options.hoursThreshold - Umbral de inactividad en horas (default: 24)
 * @param {string|null} options.assignedAgentId - Filtrar solo chats de este agente o null para todos
 * @param {string} options.closedByAgentId - ID del agente que ejecuta el barrido
 * @param {string} options.closedByAgentName - Nombre del agente que ejecuta el barrido
 * @param {string} options.resolutionReason - Motivo de cierre
 * @returns {Promise<{ success: boolean, count: number, phones: string[], error?: any }>}
 */
const SWEEP_HISTORY_CONFIG_KEY = 'cc_sweep_undo_history';
const SWEEP_HISTORY_LOCAL_KEY = 'cc_sweep_undo_history_v1';
const MAX_SWEEP_HISTORY_BATCHES = 10;

/**
 * Obtiene el historial de barridos masivos con sus snapshots para Undo / Redo.
 */
export async function fetchSweepUndoHistory() {
    try {
        const { data: row, error } = await supabase
            .from('app_config')
            .select('value')
            .eq('key', SWEEP_HISTORY_CONFIG_KEY)
            .maybeSingle();

        if (!error && row?.value) {
            const parsed = typeof row.value === 'string' ? JSON.parse(row.value) : row.value;
            if (Array.isArray(parsed)) {
                try {
                    localStorage.setItem(SWEEP_HISTORY_LOCAL_KEY, JSON.stringify(parsed));
                } catch (_) {}
                return parsed;
            }
        }
    } catch (e) {
        console.warn('[contact-center] Error leyendo historial Undo/Redo en Supabase:', e);
    }

    try {
        const localRaw = localStorage.getItem(SWEEP_HISTORY_LOCAL_KEY);
        if (localRaw) {
            const parsed = JSON.parse(localRaw);
            if (Array.isArray(parsed)) return parsed;
        }
    } catch (_) {}

    return [];
}

/**
 * Persiste el historial de barridos para Undo / Redo en Supabase app_config y localStorage.
 */
async function saveSweepUndoHistory(historyList) {
    const trimmed = (Array.isArray(historyList) ? historyList : []).slice(0, MAX_SWEEP_HISTORY_BATCHES);
    try {
        localStorage.setItem(SWEEP_HISTORY_LOCAL_KEY, JSON.stringify(trimmed));
    } catch (_) {}

    try {
        await supabase.from('app_config').upsert({
            key: SWEEP_HISTORY_CONFIG_KEY,
            value: JSON.stringify(trimmed),
            label: 'Historial Undo/Redo de Barridos Contact Center',
            category: 'contact_center',
            updated_at: new Date().toISOString(),
            updated_by: 'lmarinero'
        });
    } catch (e) {
        console.warn('[contact-center] No se pudo guardar historial Undo/Redo en app_config:', e);
    }
    return trimmed;
}

/**
 * Deshace (Undo) un lote de barrido masivo, restaurando cada conversación a su estado previo exacto.
 */
export async function undoSweepBatch(batchId = null) {
    try {
        const history = await fetchSweepUndoHistory();
        const targetBatch = batchId
            ? history.find(b => b.id === batchId)
            : history.find(b => b.state === 'applied');

        if (!targetBatch || !Array.isArray(targetBatch.items) || targetBatch.items.length === 0) {
            return { success: false, error: 'No hay ningún barrido activo para deshacer (Undo).' };
        }

        const nowUndoIso = new Date().toISOString();
        let restoredCount = 0;
        for (const item of targetBatch.items) {
            if (!item?.phone) continue;
            const b = item.before || {};
            const restoredStatus = b.status || (b.assigned_agent_id ? 'abierto' : 'sin_asignar');
            const { error } = await supabase
                .from('contact_center_conversations')
                .update({
                    status: restoredStatus,
                    bot_active: b.bot_active ?? false,
                    closed_at: b.closed_at ?? null,
                    closed_by_agent_id: b.closed_by_agent_id ?? null,
                    closed_by_agent_name: b.closed_by_agent_name ?? null,
                    resolution_reason: b.resolution_reason ?? null,
                    updated_at: nowUndoIso
                })
                .eq('phone', item.phone);

            if (!error) restoredCount++;
        }

        const nowIso = new Date().toISOString();
        const nextHistory = history.map(b =>
            b.id === targetBatch.id
                ? { ...b, state: 'undone', undoneAt: nowIso }
                : b
        );
        await saveSweepUndoHistory(nextHistory);

        return {
            success: true,
            action: 'undo',
            batchId: targetBatch.id,
            count: restoredCount,
            phones: targetBatch.items.map(i => i.phone),
            batch: { ...targetBatch, state: 'undone', undoneAt: nowIso },
            history: nextHistory
        };
    } catch (err) {
        console.error('[contact-center] Error en undoSweepBatch:', err);
        return { success: false, error: err.message || String(err) };
    }
}

/**
 * Rehace (Redo) un lote de barrido previamente revertido, volviendo a archivar las conversaciones del lote.
 */
export async function redoSweepBatch(batchId = null) {
    try {
        const history = await fetchSweepUndoHistory();
        const targetBatch = batchId
            ? history.find(b => b.id === batchId)
            : history.find(b => b.state === 'undone');

        if (!targetBatch || !Array.isArray(targetBatch.items) || targetBatch.items.length === 0) {
            return { success: false, error: 'No hay ningún barrido deshecho disponible para rehacer (Redo).' };
        }

        const nowIso = new Date().toISOString();
        const phones = targetBatch.items.map(i => i.phone).filter(Boolean);
        const sampleAfter = targetBatch.items[0]?.after || {};
        const reason = targetBatch.reason || sampleAfter.resolution_reason || `Cierre automático por inactividad (+${targetBatch.hoursThreshold || 24}h)`;
        const closedByAgentId = targetBatch.closedByAgentId || sampleAfter.closed_by_agent_id || 'lmarinero';
        const closedByAgentName = targetBatch.closedByAgentName || sampleAfter.closed_by_agent_name || 'Lucas Marinero (Supervisor)';

        let reappliedCount = 0;
        for (let i = 0; i < phones.length; i += 50) {
            const batchPhones = phones.slice(i, i + 50);
            const { error } = await supabase
                .from('contact_center_conversations')
                .update({
                    status: 'finalizado',
                    closed_at: nowIso,
                    closed_by_agent_id: closedByAgentId,
                    closed_by_agent_name: closedByAgentName,
                    resolution_reason: reason,
                    bot_active: false,
                    updated_at: nowIso
                })
                .in('phone', batchPhones);

            if (!error) reappliedCount += batchPhones.length;
        }

        const nextHistory = history.map(b =>
            b.id === targetBatch.id
                ? { ...b, state: 'applied', redoneAt: nowIso }
                : b
        );
        await saveSweepUndoHistory(nextHistory);

        return {
            success: true,
            action: 'redo',
            batchId: targetBatch.id,
            count: reappliedCount,
            phones,
            reason,
            batch: { ...targetBatch, state: 'applied', redoneAt: nowIso },
            history: nextHistory
        };
    } catch (err) {
        console.error('[contact-center] Error en redoSweepBatch:', err);
        return { success: false, error: err.message || String(err) };
    }
}

export async function sweepInactiveConversations({
    hoursThreshold = 24,
    assignedAgentId = null,
    closedByAgentId = 'lmarinero',
    closedByAgentName = 'Lucas Marinero (Supervisor)',
    resolutionReason = null,
    targetPhones = null
} = {}) {
    try {
        const cutoff = new Date(Date.now() - hoursThreshold * 3600 * 1000).toISOString();
        const reason = resolutionReason || `Cierre automático por inactividad (+${hoursThreshold}h)`;
        const nowIso = new Date().toISOString();

        let phones = [];

        if (Array.isArray(targetPhones) && targetPhones.length > 0) {
            phones = Array.from(new Set(targetPhones.map(p => normalizeArgentinePhone(p)).filter(Boolean)));
        } else {
            let query = supabase
                .from('contact_center_conversations')
                .select('phone, updated_at, last_message_at, created_at, assigned_agent_id')
                .not('status', 'in', '("archivado","cerrado","finalizado","finalizada","resuelto","archived","closed")');

            if (assignedAgentId) {
                query = query.eq('assigned_agent_id', assignedAgentId);
            }

            // Inactividad: filtrar por last_message_at si existe, o created_at
            query = query.or(`last_message_at.lt.${cutoff},and(last_message_at.is.null,created_at.lt.${cutoff})`);

            const { data: convsToClose, error: fetchErr } = await query;
            if (fetchErr) throw fetchErr;

            if (convsToClose && convsToClose.length > 0) {
                phones = Array.from(new Set(convsToClose.map(c => normalizeArgentinePhone(c.phone)).filter(Boolean)));
            }
        }

        if (phones.length === 0) {
            return { success: true, count: 0, phones: [], reason };
        }

        // Capturar snapshot exacto ANTES de aplicar el barrido para poder hacer Undo / Redo 1:1
        const beforeByPhone = new Map();
        for (let i = 0; i < phones.length; i += 50) {
            const batch = phones.slice(i, i + 50);
            const { data: existingRows } = await supabase
                .from('contact_center_conversations')
                .select('phone, nombre_completo, status, assigned_agent_id, assigned_agent_name, assigned_at, bot_active, bot_stage, closed_at, closed_by_agent_id, closed_by_agent_name, resolution_reason, last_message_at, created_at, updated_at')
                .in('phone', batch);

            (existingRows || []).forEach(r => {
                const normP = normalizeArgentinePhone(r.phone) || r.phone;
                beforeByPhone.set(normP, r);
            });
        }

        let updatedCount = 0;
        for (let i = 0; i < phones.length; i += 50) {
            const batch = phones.slice(i, i + 50);

            // 1. Intentar actualizar registros existentes
            const { data: updatedRows, error: updateErr } = await supabase
                .from('contact_center_conversations')
                .update({
                    status: 'finalizado',
                    closed_at: nowIso,
                    closed_by_agent_id: closedByAgentId,
                    closed_by_agent_name: closedByAgentName,
                    resolution_reason: reason,
                    bot_active: false,
                    updated_at: nowIso
                })
                .in('phone', batch)
                .select('phone');

            if (updateErr) {
                console.error('[contact-center] Error actualizando lote de barrido:', updateErr);
            }

            // 2. Si había teléfonos de WhatsApp sin fila previa en contact_center_conversations,
            // crearlas vía upsert para que queden registradas como 'finalizado' y no resuciten
            const updatedPhonesSet = new Set((updatedRows || []).map(r => normalizeArgentinePhone(r.phone)));
            const missingToUpsert = batch.filter(p => !updatedPhonesSet.has(p));

            if (missingToUpsert.length > 0) {
                const upsertRows = missingToUpsert.map(p => ({
                    phone: p,
                    status: 'finalizado',
                    closed_at: nowIso,
                    closed_by_agent_id: closedByAgentId,
                    closed_by_agent_name: closedByAgentName,
                    resolution_reason: reason,
                    bot_active: false,
                    updated_at: nowIso
                }));

                const { error: upsertErr } = await supabase
                    .from('contact_center_conversations')
                    .upsert(upsertRows, { onConflict: 'phone' });

                if (upsertErr) {
                    console.error('[contact-center] Error en upsert complementario de barrido:', upsertErr);
                }
            }

            updatedCount += batch.length;
        }

        // Guardar lote en el historial Undo/Redo
        const snapshotItems = phones.map(p => {
            const prev = beforeByPhone.get(p) || {};
            return {
                phone: p,
                nombre_completo: prev.nombre_completo || p,
                before: {
                    status: prev.status || (prev.assigned_agent_id ? 'abierto' : 'sin_asignar'),
                    assigned_agent_id: prev.assigned_agent_id || null,
                    bot_active: prev.bot_active ?? false,
                    closed_at: prev.closed_at || null,
                    closed_by_agent_id: prev.closed_by_agent_id || null,
                    closed_by_agent_name: prev.closed_by_agent_name || null,
                    resolution_reason: prev.resolution_reason || null,
                    updated_at: prev.last_message_at || prev.updated_at || prev.created_at || nowIso
                },
                after: {
                    status: 'finalizado',
                    bot_active: false,
                    closed_at: nowIso,
                    closed_by_agent_id: closedByAgentId,
                    closed_by_agent_name: closedByAgentName,
                    resolution_reason: reason,
                    updated_at: nowIso
                }
            };
        });

        const batchEntry = {
            id: `sweep_${Date.now()}`,
            executedAt: nowIso,
            hoursThreshold,
            scope: assignedAgentId ? 'mine' : 'all',
            reason,
            closedByAgentId,
            closedByAgentName,
            count: updatedCount,
            state: 'applied',
            items: snapshotItems
        };

        const currentHistory = await fetchSweepUndoHistory();
        const nextHistory = [batchEntry, ...currentHistory].slice(0, MAX_SWEEP_HISTORY_BATCHES);
        await saveSweepUndoHistory(nextHistory);

        return {
            success: true,
            count: updatedCount,
            phones,
            reason,
            batchId: batchEntry.id,
            batch: batchEntry,
            history: nextHistory
        };
    } catch (err) {
        console.error('[contact-center] Error en sweepInactiveConversations:', err);
        return { success: false, count: 0, phones: [], error: err.message || err };
    }
}

/**
 * Búsqueda remota en base de datos (Supabase) para Contact Center.
 * Permite encontrar cualquier paciente/conversación histórica por nombre, DNI, teléfono o motivo.
 */
export async function searchContactCenterConversations(term, limit = 25) {
    if (!term || typeof term !== 'string' || term.trim().length < 2) return [];

    const raw = term.trim();
    const cleanDigits = raw.replace(/\D/g, '');
    const norm = raw.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();

    try {
        let filters = [];
        // 1. Coincidencia por Nombre
        filters.push(`nombre_completo.ilike.%${raw}%`);
        if (norm !== raw.toLowerCase()) {
            filters.push(`nombre_completo.ilike.%${norm}%`);
        }

        // 2. Coincidencia por DNI
        if (cleanDigits.length >= 4) {
            filters.push(`dni.ilike.%${cleanDigits}%`);
        }

        // 3. Coincidencia por Teléfono (variantes argentina)
        if (cleanDigits.length >= 4) {
            filters.push(`phone.ilike.%${cleanDigits}%`);
            let localDigits = cleanDigits;
            if (localDigits.startsWith('549')) localDigits = localDigits.slice(3);
            if (localDigits.startsWith('54')) localDigits = localDigits.slice(2);
            if (localDigits.startsWith('0')) localDigits = localDigits.slice(1);
            if (localDigits.startsWith('15')) localDigits = localDigits.slice(2);
            if (localDigits.length >= 4 && localDigits !== cleanDigits) {
                filters.push(`phone.ilike.%${localDigits}%`);
            }
        }

        // 4. Motivo de consulta y último mensaje
        if (raw.length >= 3) {
            filters.push(`motivo_consulta.ilike.%${raw}%`);
            filters.push(`last_message_text.ilike.%${raw}%`);
        }
        if (cleanDigits.length >= 6 && cleanDigits !== raw) {
            filters.push(`motivo_consulta.ilike.%${cleanDigits}%`);
            filters.push(`last_message_text.ilike.%${cleanDigits}%`);
        }

        // 5. Búsqueda simultánea en whatsapp_messages (para encontrar DNI o palabras clave en mensajes históricos, ej: "16469680zulema")
        let msgFilters = [`content.ilike.%${raw}%`];
        if (cleanDigits.length >= 6 && cleanDigits !== raw) {
            msgFilters.push(`content.ilike.%${cleanDigits}%`);
        }

        const [convsRes, msgsRes] = await Promise.all([
            supabase
                .from('contact_center_conversations')
                .select('*')
                .or(filters.join(','))
                .order('updated_at', { ascending: false })
                .limit(limit),
            raw.length >= 3
                ? supabase
                    .from('whatsapp_messages')
                    .select('phone, content, created_at')
                    .eq('line_id', 'contact_center')
                    .or(msgFilters.join(','))
                    .order('created_at', { ascending: false })
                    .limit(40)
                : Promise.resolve({ data: [] })
        ]);

        const convs = [...(convsRes.data || [])];
        const matchedMsgSnippetByPhone = new Map();

        if (Array.isArray(msgsRes?.data) && msgsRes.data.length > 0) {
            const seenConvPhones = new Set(convs.map(c => normalizeArgentinePhone(c.phone || '')));
            const extraPhonesToFetch = [];

            for (const m of msgsRes.data) {
                const normP = normalizeArgentinePhone(m.phone || '');
                if (!normP) continue;
                if (!matchedMsgSnippetByPhone.has(normP) && m.content) {
                    matchedMsgSnippetByPhone.set(normP, String(m.content).slice(0, 90));
                }
                if (!seenConvPhones.has(normP)) {
                    seenConvPhones.add(normP);
                    extraPhonesToFetch.push(normP);
                }
            }

            if (extraPhonesToFetch.length > 0) {
                const { data: extraConvs } = await supabase
                    .from('contact_center_conversations')
                    .select('*')
                    .in('phone', extraPhonesToFetch.slice(0, 25));

                if (Array.isArray(extraConvs)) {
                    convs.push(...extraConvs);
                }
            }
        }

        return convs.map(conv => {
            const phone = normalizeArgentinePhone(conv.phone || '');
            const resolvedName = (conv.nombre_completo && String(conv.nombre_completo).trim()) || `+${phone.replace(/\D/g, '')}`;
            const cleanPhone = phone || normalizeArgentinePhone(conv.phone || '') || String(conv.phone || '').replace(/\D/g, '');
            const effectiveDni = conv.dni || null;
            const remoteSnippet = matchedMsgSnippetByPhone.get(phone) || null;

            return {
                id: 'REAL_' + cleanPhone,
                contactName: resolvedName,
                phone: phone,
                channel: 'WHATSAPP',
                channelNumber: '5492645825637',
                status: conv.status || 'finalizado',
                unread: false,
                lastMessage: conv.last_message_text || remoteSnippet || 'Conversación registrada',
                lastMessageTimestamp: conv.updated_at ? new Date(conv.updated_at).getTime() : 0,
                timeAgo: formatRelativeTime(conv.updated_at),
                department: 'Atención al cliente',
                assignedTo: conv.assigned_agent_id || null,
                assignedToName: conv.assigned_agent_name || null,
                assignedAt: conv.assigned_at || null,
                botActive: conv.bot_active ?? false,
                aiSummary: conv.ai_summary || null,
                resolutionReason: conv.resolution_reason || null,
                closedAt: conv.closed_at || null,
                closed_at: conv.closed_at || null,
                closedByAgentId: conv.closed_by_agent_id || null,
                closedByAgentName: conv.closed_by_agent_name || null,
                lastResponder: null,
                lastResponderRole: null,
                lastResponseAt: null,
                isWaitingResponse: false,
                waitingSinceMs: null,
                waitingMinutes: 0,
                waitingTimeText: null,
                badgeTimeText: null,
                chatbot: '#triage-sanatorio',
                avatarColor: '#0284C7',
                tags: resolveConversationTags(conv, []),
                _remoteMatchedSnippet: remoteSnippet,
                customFields: {
                    dni: effectiveDni,
                    pacienteDni: effectiveDni,
                    titularNombre: resolvedName,
                    titularTelefono: phone,
                    pacienteNombre: resolvedName,
                    pacienteObraSocial: conv.obra_social || null,
                    pacienteNhc: conv.nhc || null,
                    fechaNacimiento: conv.fecha_nacimiento || null,
                    email: conv.email || null,
                    departamento: conv.departamento || 'San Juan',
                    motivoConsulta: conv.motivo_consulta || 'Consulta general'
                },
                messages: []
            };
        });
    } catch (err) {
        console.error('[contactCenterService] Error ejecutando searchContactCenterConversations:', err);
        return [];
    }
}

