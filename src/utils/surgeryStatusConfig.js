/**
 * surgeryStatusConfig.js
 * Configuración única de colores y estados administrativos de Control de Cirugías.
 * Compartida entre Control de Cirugías (Administración) y el Bloque Quirúrgico (Quirófano)
 * para garantizar correspondencia exacta ante cualquier actualización futura.
 */

export const SURGERY_STATUS_CONFIG = {
    lila:        { label: 'Sin Mensaje',             color: '#6B7280', bg: '#F3F4F6', border: '#CBD5E1', icon: '⚪' },
    enviado:     { label: 'Mensaje Enviado',         color: '#7C2D12', bg: '#F7EFE7', border: '#D6B89C', icon: '🟤' },
    amarillo:    { label: 'En Revisión',             color: '#EC4899', bg: '#FDF2F8', border: '#F9A8D4', icon: '🩷' },
    seguimiento: { label: 'Seguimiento Especial',    color: '#EA580C', bg: '#FFF7ED', border: '#FDBA74', icon: '🟠' },
    precaucion:  { label: 'Problema Administrativo', color: '#CA8A04', bg: '#FEFCE8', border: '#FDE047', icon: '🟡' },
    verde:       { label: 'Autorizado',              color: '#16A34A', bg: '#F0FDF4', border: '#86EFAC', icon: '🟢' },
    azul:        { label: 'Confirmado',              color: '#2563EB', bg: '#EFF6FF', border: '#93C5FD', icon: '🔵' },
    rojo:        { label: 'Teléfono Erróneo',        color: '#DC2626', bg: '#FEF2F2', border: '#FCA5A5', icon: '🔴' },
    fertilidad:  { label: 'Fertilidad',              color: '#9333EA', bg: '#FAF5FF', border: '#D8B4FE', icon: '🟣' },
    suspendida:  { label: 'Suspendida',              color: '#DC2626', bg: '#FEF2F2', border: '#F87171', icon: '⛔', strikethrough: true },
};

/** Verifica si el teléfono tiene formato WhatsApp argentino válido (549 + 10 dígitos) */
export function hasValidSurgeryPhone(phone) {
    if (!phone) return false;
    const digits = String(phone).replace(/\D/g, '');
    return digits.startsWith('549') && digits.length === 13;
}

/** Devuelve el status efectivo considerando ausente y teléfono faltante/inválido */
export function getEffectiveSurgeryStatus(surgery) {
    if (!surgery) return 'lila';
    if (surgery.ausente === '1') return 'suspendida';
    const rawStatus = surgery.status || 'lila';
    if (rawStatus === 'lila' && !hasValidSurgeryPhone(surgery.telefono)) {
        return 'rojo';
    }
    return rawStatus;
}

export function getSurgeryStatusMeta(surgery) {
    const key = getEffectiveSurgeryStatus(surgery);
    return {
        key,
        ...(SURGERY_STATUS_CONFIG[key] || SURGERY_STATUS_CONFIG.lila),
    };
}
