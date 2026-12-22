/**
 * portalClient.js — Cliente HTTP 100% autocontenido del Portal del Paciente
 * Cero dependencias internas de ADM-QUI (listo para extracción standalone).
 */

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || 'https://hakysnqiryimxbwdslwe.supabase.co';
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY || '';

const TOKEN_STORAGE_KEY = 'sanarg_portal_session_token_v1';
const PASSPORT_OFFLINE_KEY = 'sanarg_portal_emergency_passport_v1';

export function getPortalToken() {
    try {
        return localStorage.getItem(TOKEN_STORAGE_KEY) || '';
    } catch {
        return '';
    }
}

export function setPortalToken(token) {
    try {
        if (token) localStorage.setItem(TOKEN_STORAGE_KEY, token);
        else localStorage.removeItem(TOKEN_STORAGE_KEY);
    } catch { /* ignore */ }
}

export function saveOfflinePassport(data) {
    try {
        localStorage.setItem(PASSPORT_OFFLINE_KEY, JSON.stringify({ ...data, cachedAt: new Date().toISOString() }));
    } catch { /* ignore */ }
}

export function getOfflinePassport() {
    try {
        const raw = localStorage.getItem(PASSPORT_OFFLINE_KEY);
        return raw ? JSON.parse(raw) : null;
    } catch {
        return null;
    }
}

async function callPortalFunction(fnName, payload, { requireAuth = true } = {}) {
    const headers = {
        'Content-Type': 'application/json',
        'apikey': SUPABASE_ANON_KEY,
        'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
    };
    const token = getPortalToken();
    if (requireAuth && token) {
        headers['x-portal-token'] = token;
    }

    const res = await fetch(`${SUPABASE_URL}/functions/v1/${fnName}`, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload || {}),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
        if (res.status === 401 && requireAuth) {
            setPortalToken('');
        }
        throw new Error(data.error || `Error HTTP ${res.status}`);
    }
    return data;
}

export const portalAuthApi = {
    requestOtp: (dni) => callPortalFunction('portal-auth', { action: 'request_otp', dni }, { requireAuth: false }),
    verifyOtp: (dni, code, deviceLabel) => callPortalFunction('portal-auth', { action: 'verify_otp', dni, code, deviceLabel }, { requireAuth: false }),
    me: () => callPortalFunction('portal-auth', { action: 'me' }),
    logout: () => callPortalFunction('portal-auth', { action: 'logout' }),
    logoutAll: () => callPortalFunction('portal-auth', { action: 'logout_all' }),
    updateProfile: (patch) => callPortalFunction('portal-auth', { action: 'update_profile', ...patch }),
    acceptPrivacyConsent: (version = 'v1.0-2026') => callPortalFunction('portal-auth', { action: 'accept_privacy_consent', version }),
    addFamilyRequest: (payload) => callPortalFunction('portal-auth', { action: 'add_family_request', ...payload }),
    verifyFamilyOtp: (familiar_dni, code) => callPortalFunction('portal-auth', { action: 'verify_family_otp', familiar_dni, code }),
    revokeFamily: (link_id) => callPortalFunction('portal-auth', { action: 'revoke_family', link_id }),
};

export const portalDataApi = {
    getOverview: (targetDni, forceLive = false) => callPortalFunction('portal-api', { action: 'clinical_overview', targetDni, forceLive }),
    getFhirSummary: (targetDni) => callPortalFunction('portal-api', { action: 'fhir_summary', targetDni }),
    createDoctorShare: (targetDni, ttlMinutes = 30) => callPortalFunction('portal-api', { action: 'create_doctor_share', targetDni, ttlMinutes }),
    revokeDoctorShare: (shareId) => callPortalFunction('portal-api', { action: 'revoke_doctor_share', shareId }),
    getDoctorBrief: (shareToken) => callPortalFunction('portal-api', { action: 'doctor_brief', shareToken }, { requireAuth: false }),
    getDoctorBriefFhir: (shareToken) => callPortalFunction('portal-api', { action: 'doctor_brief_fhir', shareToken }, { requireAuth: false }),
    checkinTurno: (targetDni, turno) => callPortalFunction('portal-api', { action: 'checkin_turno', targetDni, ...turno }),
    cancelTurno: (targetDni, turno) => callPortalFunction('portal-api', { action: 'cancel_turno', targetDni, ...turno }),
    addOrderWallet: (targetDni, order) => callPortalFunction('portal-api', { action: 'add_order_wallet', targetDni, ...order }),
    uploadOrderWallet: (targetDni, payload) => callPortalFunction('portal-api', { action: 'upload_order_wallet', targetDni, ...payload }),
    getOrderFileUrl: (orderId) => callPortalFunction('portal-api', { action: 'get_order_file_url', orderId }),
    deleteOrderWallet: (orderId) => callPortalFunction('portal-api', { action: 'delete_order_wallet', orderId }),
    createSpecialRequest: (targetDni, payload) => callPortalFunction('portal-api', { action: 'create_special_request', targetDni, ...payload }),
    getTurnosCatalog: () => callPortalFunction('portal-api', { action: 'turnos_catalog' }),
    getTurnosSlots: (params) => callPortalFunction('portal-api', { action: 'turnos_slots', ...params }),
    bookTurno: (targetDni, params) => callPortalFunction('portal-api', { action: 'turnos_book', targetDni, ...params }),
    getMyAuditLogs: (targetDni) => callPortalFunction('portal-api', { action: 'my_audit_logs', targetDni }),
    listLegalRequests: (targetDni) => callPortalFunction('portal-api', { action: 'list_legal_requests', targetDni }),
    createLegalRequest: (targetDni, requestType, detalle) => callPortalFunction('portal-api', { action: 'create_legal_request', targetDni, requestType, detalle }),
    downloadSalusPdf: (targetDni, idImagen) => callPortalFunction('portal-api', { action: 'download_salus_pdf', targetDni, idImagen }),
    downloadSalusDoc: (targetDni, docId) => callPortalFunction('portal-api', { action: 'download_salus_doc', targetDni, docId }),
    getAgentChat: (targetDni, markRead = false) => callPortalFunction('portal-api', { action: 'agent_chat_status', targetDni, markRead }),
    sendAgentChatMessage: (targetDni, content) => callPortalFunction('portal-api', { action: 'agent_chat_send', targetDni, content }),
    getDoctorsDirectory: (params = {}) => callPortalFunction('portal-api', { action: 'doctors_directory', ...params }),
};

export const portalBetoApi = {
    sendMessage: (targetDni, message, history = []) =>
        callPortalFunction('portal-beto-chat', { targetDni, message, history }),
};
