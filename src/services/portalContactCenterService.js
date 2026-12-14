/**
 * portalContactCenterService.js
 * Servicio exclusivo para gestionar conversaciones en vivo provenientes del
 * Portal del Paciente (/portal) desde la pestaña "Portal del Paciente" del Contact Center.
 * No interfiere con WhatsApp ni BuilderBot.
 */
import { supabase } from '../lib/supabase';

export async function fetchPortalConversations() {
    const [activeRes, closedRes] = await Promise.all([
        supabase
            .from('portal_agent_conversations')
            .select('*')
            .in('status', ['waiting', 'assigned'])
            .order('last_message_at', { ascending: false }),
        supabase
            .from('portal_agent_conversations')
            .select('*')
            .eq('status', 'closed')
            .order('closed_at', { ascending: false })
            .limit(80),
    ]);

    if (activeRes.error) {
        console.warn('[portal-cc] Error cargando conversaciones activas:', activeRes.error);
    }
    if (closedRes.error) {
        console.warn('[portal-cc] Error cargando conversaciones cerradas:', closedRes.error);
    }

    return [...(activeRes.data || []), ...(closedRes.data || [])];
}

/**
 * Devuelve las conversaciones del Portal del Paciente con sus mensajes ya mapeadas
 * al formato nativo de ContactCenterChatConsole (idéntico al de WhatsApp) para que
 * las agentes puedan atenderlas con las mismas plantillas (/), macros, emojis y CRM.
 */
export async function fetchPortalChatsAsConsoleItems() {
    const convs = await fetchPortalConversations();
    if (convs.length === 0) return [];

    const convIds = convs.map((c) => c.id);
    const msgsByConv = new Map();
    for (let i = 0; i < convIds.length; i += 50) {
        const { data: msgRows } = await supabase
            .from('portal_agent_messages')
            .select('*')
            .in('conversation_id', convIds.slice(i, i + 50))
            .order('created_at', { ascending: true });
        for (const m of (msgRows || [])) {
            if (!msgsByConv.has(m.conversation_id)) msgsByConv.set(m.conversation_id, []);
            msgsByConv.get(m.conversation_id).push(m);
        }
    }

    const nowMs = Date.now();
    return convs.map((conv) => {
        const rawMsgs = msgsByConv.get(conv.id) || [];
        const mappedMsgs = rawMsgs.map((m) => {
            const d = m.created_at ? new Date(m.created_at) : new Date();
            const timeStr = d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });
            const isPatient = m.sender_type === 'patient';
            const isSystem = m.sender_type === 'system';
            return {
                id: `portal_msg_${m.id}`,
                realId: m.id,
                sender: isPatient ? 'patient' : isSystem ? 'note' : 'agent',
                senderName: m.sender_name || (isPatient ? conv.patient_nombre : 'Agente'),
                senderAgentId: !isPatient && !isSystem ? m.sender_id : null,
                direction: isPatient ? 'incoming' : isSystem ? 'note' : 'outgoing',
                type: 'text',
                text: m.content,
                caption: m.content,
                isNote: isSystem,
                reactions: [],
                created_at: m.created_at,
                timestamp: timeStr,
            };
        });

        const lastMsgAt = conv.last_message_at ? new Date(conv.last_message_at).getTime() : nowMs;
        const lastPatientMsg = [...rawMsgs].reverse().find((m) => m.sender_type === 'patient');
        const lastIncomingMs = lastPatientMsg?.created_at ? new Date(lastPatientMsg.created_at).getTime() : lastMsgAt;
        const isClosed = conv.status === 'closed';
        const isWaitingResp = !isClosed && conv.last_message_sender === 'patient';
        const waitMins = isWaitingResp ? Math.max(0, Math.floor((nowMs - lastIncomingMs) / 60000)) : 0;

        const tags = ['Portal del Paciente'];
        if (conv.parentesco && conv.parentesco !== 'Titular') {
            tags.push(`Familiar: ${conv.parentesco}`);
        }

        return {
            id: `PORTAL_${conv.id}`,
            isPortalChat: true,
            portalConvId: conv.id,
            portalConversation: conv,
            contactName: conv.patient_nombre || `DNI ${conv.patient_dni}`,
            phone: conv.patient_telefono || `DNI ${conv.patient_dni}`,
            channel: 'PORTAL_PACIENTE',
            channelNumber: 'Portal del Paciente',
            status: conv.status === 'waiting' ? 'sin_asignar' : conv.status === 'assigned' ? 'abierto' : 'archivado',
            unread: (conv.unread_agent_count || 0) > 0,
            unreadCount: conv.unread_agent_count || 0,
            lastMessage: conv.last_message_text || 'Nueva consulta desde Portal del Paciente',
            lastMessageTimestamp: lastMsgAt,
            lastIncomingTimestamp: lastIncomingMs,
            lastIncomingAt: new Date(lastIncomingMs).toISOString(),
            timeAgo: waitMins > 0 ? `hace ${waitMins} min` : 'reciente',
            department: 'Portal del Paciente',
            assignedTo: conv.assigned_agent_id || null,
            assignedToName: conv.assigned_agent_name || null,
            assignedAt: conv.assigned_at || null,
            closedAt: conv.closed_at || null,
            closed_at: conv.closed_at || null,
            closedByAgentId: conv.closed_by_agent_id || null,
            closedByAgentName: conv.closed_by_agent_name || null,
            resolutionReason: conv.resolution_reason || null,
            botActive: false,
            isWaitingResponse: isWaitingResp,
            waitingMinutes: waitMins,
            waitingTimeText: isClosed ? 'Finalizado' : isWaitingResp ? `${waitMins} min` : 'Respondido',
            badgeTimeText: isClosed ? 'Finalizado' : isWaitingResp ? `${waitMins}m` : 'OK',
            avatarColor: '#0071E3',
            tags,
            customFields: {
                dni: conv.patient_dni || '',
                nhc: conv.patient_nhc || '',
                pacienteNombre: conv.patient_nombre || '',
                obraSocial: conv.patient_obra_social || '',
                pacienteContacto: conv.patient_telefono || '',
                email: conv.patient_email || '',
                fechaNacimiento: conv.patient_fecha_nacimiento || '',
                motivoConsulta: conv.account_dni && conv.account_dni !== conv.patient_dni
                    ? `Portal del Paciente (gestionado por ${conv.account_nombre || 'Titular'} · DNI ${conv.account_dni})`
                    : 'Consulta en vivo desde Portal del Paciente (/portal)',
                botActive: false,
            },
            messages: mappedMsgs,
        };
    });
}

export async function getPendingPortalChatsCount() {
    const { count, error } = await supabase
        .from('portal_agent_conversations')
        .select('id', { count: 'exact', head: true })
        .eq('status', 'waiting');

    if (error) {
        console.warn('[portal-cc] Error contando pendientes:', error);
        return 0;
    }
    return count || 0;
}

export async function fetchPortalMessages(conversationId, markAgentRead = true) {
    if (!conversationId) return [];
    const { data, error } = await supabase
        .from('portal_agent_messages')
        .select('*')
        .eq('conversation_id', conversationId)
        .order('created_at', { ascending: true })
        .limit(200);

    if (error) {
        console.warn('[portal-cc] Error cargando mensajes:', error);
        return [];
    }

    if (markAgentRead) {
        supabase
            .from('portal_agent_conversations')
            .update({ unread_agent_count: 0 })
            .eq('id', conversationId)
            .then(() => {})
            .catch(() => {});
    }

    return data || [];
}

export async function assignPortalConversation(conversationId, agent) {
    const nowIso = new Date().toISOString();
    const agentId = agent?.id || 'agente';
    const agentName = agent?.name || agent?.fullName || 'Agente';

    const { data, error } = await supabase
        .from('portal_agent_conversations')
        .update({
            status: 'assigned',
            assigned_agent_id: agentId,
            assigned_agent_name: agentName,
            assigned_at: nowIso,
            unread_agent_count: 0,
            updated_at: nowIso,
        })
        .eq('id', conversationId)
        .select('*')
        .single();

    if (error) throw error;

    await supabase.from('portal_agent_messages').insert({
        conversation_id: conversationId,
        sender_type: 'system',
        sender_id: agentId,
        sender_name: 'Sistema',
        content: `${agentName} tomó tu consulta y te responderá a continuación.`,
        is_read: true,
    });

    return data;
}

export async function unassignPortalConversation(conversationId) {
    const nowIso = new Date().toISOString();
    const { data, error } = await supabase
        .from('portal_agent_conversations')
        .update({
            status: 'waiting',
            assigned_agent_id: null,
            assigned_agent_name: null,
            assigned_at: null,
            updated_at: nowIso,
        })
        .eq('id', conversationId)
        .select('*')
        .single();

    if (error) throw error;
    return data;
}

export async function sendPortalAgentMessage({ conversation, content, agent }) {
    const clean = String(content || '').trim();
    if (!clean || !conversation?.id) throw new Error('Mensaje vacío.');

    const nowIso = new Date().toISOString();
    const agentId = agent?.id || 'agente';
    const agentName = agent?.name || agent?.fullName || 'Agente Contact Center';

    // Insertar mensaje de la agente
    const { data: msg, error: msgErr } = await supabase
        .from('portal_agent_messages')
        .insert({
            conversation_id: conversation.id,
            sender_type: 'agent',
            sender_id: agentId,
            sender_name: agentName,
            content: clean,
            is_read: false,
        })
        .select('*')
        .single();

    if (msgErr) throw msgErr;

    // Actualizar cabecera de la conversación (auto-asigna si estaba en espera)
    const patch = {
        last_message_text: clean,
        last_message_sender: 'agent',
        last_message_at: nowIso,
        unread_agent_count: 0,
        unread_patient_count: (conversation.unread_patient_count || 0) + 1,
        updated_at: nowIso,
    };

    if (conversation.status === 'waiting') {
        patch.status = 'assigned';
        patch.assigned_agent_id = agentId;
        patch.assigned_agent_name = agentName;
        patch.assigned_at = nowIso;
    }

    const { data: updatedConv } = await supabase
        .from('portal_agent_conversations')
        .update(patch)
        .eq('id', conversation.id)
        .select('*')
        .single();

    return { message: msg, conversation: updatedConv || { ...conversation, ...patch } };
}

export async function closePortalConversation({ conversationId, agent, reason = 'Consulta resuelta' }) {
    const nowIso = new Date().toISOString();
    const agentId = agent?.id || 'agente';
    const agentName = agent?.name || agent?.fullName || 'Agente';

    const { data, error } = await supabase
        .from('portal_agent_conversations')
        .update({
            status: 'closed',
            closed_at: nowIso,
            closed_by_agent_id: agentId,
            closed_by_agent_name: agentName,
            resolution_reason: reason,
            unread_agent_count: 0,
            updated_at: nowIso,
        })
        .eq('id', conversationId)
        .select('*')
        .single();

    if (error) throw error;

    await supabase.from('portal_agent_messages').insert({
        conversation_id: conversationId,
        sender_type: 'system',
        sender_id: agentId,
        sender_name: 'Sistema',
        content: `Conversación finalizada por ${agentName} (${reason}). ¡Gracias por comunicarte con Sanatorio Argentino!`,
        is_read: true,
    });

    return data;
}

export function subscribeToPortalContactCenter(onEvent) {
    const channel = supabase
        .channel(`portal_cc_live_${Date.now()}`)
        .on(
            'postgres_changes',
            { event: '*', schema: 'public', table: 'portal_agent_conversations' },
            (payload) => onEvent && onEvent('conversation', payload)
        )
        .on(
            'postgres_changes',
            { event: 'INSERT', schema: 'public', table: 'portal_agent_messages' },
            (payload) => onEvent && onEvent('message', payload)
        )
        .subscribe();

    return () => {
        try {
            supabase.removeChannel(channel);
        } catch {
            // ignore
        }
    };
}
