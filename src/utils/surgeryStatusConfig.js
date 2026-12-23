/**
 * surgeryStatusConfig.js
 * Configuración única de colores y estados administrativos de Control de Cirugías.
 * Compartida entre Control de Cirugías (Administración) y el Bloque Quirúrgico (Quirófano)
 * para garantizar correspondencia exacta ante cualquier actualización futura.
 */

export const SURGERY_STATUS_CONFIG = {
    lila:        { label: 'Sin Mensaje',             color: '#6B7280', bg: '#F3F4F6', border: '#CBD5E1', icon: '⚪' },
    enviado:     { label: 'Mensaje Enviado',         color: '#0284C7', bg: '#E0F2FE', border: '#7DD3FC', icon: '🩵' },
    amarillo:    { label: 'En Revisión',             color: '#EC4899', bg: '#FDF2F8', border: '#F9A8D4', icon: '🩷' },
    seguimiento: { label: 'Seguimiento Especial',    color: '#EA580C', bg: '#FFF7ED', border: '#FDBA74', icon: '🟠' },
    precaucion:  { label: 'Problema Administrativo', color: '#CA8A04', bg: '#FEFCE8', border: '#FDE047', icon: '🟡' },
    verde:       { label: 'Autorizado',              color: '#16A34A', bg: '#F0FDF4', border: '#86EFAC', icon: '🟢' },
    azul:        { label: 'Confirmado',              color: '#2563EB', bg: '#EFF6FF', border: '#93C5FD', icon: '🔵' },
    rojo:        { label: 'Problema',                color: '#DC2626', bg: '#FEF2F2', border: '#FCA5A5', icon: '🔴' },
    fertilidad:  { label: 'Fertilidad',              color: '#9333EA', bg: '#FAF5FF', border: '#D8B4FE', icon: '🟣' },
    realizada:   { label: 'Realizada',               color: '#059669', bg: '#ECFDF5', border: '#6EE7B7', icon: '✅' },
    suspendida:  { label: 'Suspendida',              color: '#DC2626', bg: '#FEF2F2', border: '#F87171', icon: '⛔', strikethrough: true },
};

/** Devuelve el status efectivo considerando la columna ausente */
export function getEffectiveSurgeryStatus(surgery) {
    if (!surgery) return 'lila';
    if (surgery.ausente === '0') return 'realizada';
    if (surgery.ausente === '1') return 'suspendida';
    return surgery.status || 'lila';
}

export function getSurgeryStatusMeta(surgery) {
    const key = getEffectiveSurgeryStatus(surgery);
    return {
        key,
        ...(SURGERY_STATUS_CONFIG[key] || SURGERY_STATUS_CONFIG.lila),
    };
}
