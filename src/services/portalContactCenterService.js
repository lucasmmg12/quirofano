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
