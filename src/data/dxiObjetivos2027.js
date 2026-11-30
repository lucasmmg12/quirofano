/**
 * dxiObjetivos2027.js
 * Objetivos mensuales oficiales de Diagnóstico por Imágenes (Fuente: Objetivos DXI 2027.xlsx).
 * - ECOGRAFIA = ECO STA FE + ECO SAN LUIS + ECO SEDE 3
 * - MAMOGRAFIA = MAMO STA FE + MAMO SAN LUIS
 * - RADIOLOGIA = RAYOS X
 * - TOMOGRAFIA = TOMOGRAFIA
 * - DENSITOMETRIA = DENSITOMETRIA
 */

export const DXI_OBJETIVOS_MENSUALES = {
    ECOGRAFIA: {
        '2025-11': 6030, '2025-12': 6030,
        '2026-01': 6030, '2026-02': 6030, '2026-03': 6030, '2026-04': 6030,
        '2026-05': 6030, '2026-06': 6030, '2026-07': 6030, '2026-08': 6030,
        '2026-09': 6030, '2026-10': 6030, '2026-11': 6630, '2026-12': 6630,
        '2027-01': 6560, '2027-02': 6830, '2027-03': 6840, '2027-04': 6940,
        '2027-05': 6950, '2027-06': 7050, '2027-07': 7050, '2027-08': 7050,
        '2027-09': 7050, '2027-10': 7050,
    },
    MAMOGRAFIA: {
        '2025-11': 900, '2025-12': 900,
        '2026-01': 900, '2026-02': 900, '2026-03': 900, '2026-04': 900,
        '2026-05': 900, '2026-06': 900, '2026-07': 900, '2026-08': 900,
        '2026-09': 900, '2026-10': 900, '2026-11': 960, '2026-12': 1000,
        '2027-01': 1000, '2027-02': 1080, '2027-03': 1140, '2027-04': 1180,
        '2027-05': 1200, '2027-06': 1240, '2027-07': 1240, '2027-08': 1240,
        '2027-09': 1260, '2027-10': 1260,
    },
    TOMOGRAFIA: {
        '2025-11': 450, '2025-12': 450,
        '2026-01': 450, '2026-02': 450, '2026-03': 450, '2026-04': 450,
        '2026-05': 450, '2026-06': 450, '2026-07': 450, '2026-08': 450,
        '2026-09': 450, '2026-10': 450, '2026-11': 430, '2026-12': 439,
        '2027-01': 447, '2027-02': 456, '2027-03': 465, '2027-04': 475,
        '2027-05': 185, '2027-06': 493, '2027-07': 504, '2027-08': 514,
        '2027-09': 524, '2027-10': 534,
    },
    DENSITOMETRIA: {
        '2025-11': 180, '2025-12': 180,
        '2026-01': 180, '2026-02': 180, '2026-03': 180, '2026-04': 180,
        '2026-05': 180, '2026-06': 180, '2026-07': 180, '2026-08': 180,
        '2026-09': 180, '2026-10': 180, '2026-11': 180, '2026-12': 180,
        '2027-01': 180, '2027-02': 190, '2027-03': 210, '2027-04': 210,
        '2027-05': 210, '2027-06': 210, '2027-07': 210, '2027-08': 210,
        '2027-09': 210, '2027-10': 210,
    },
    RADIOLOGIA: {
        '2025-11': 1400, '2025-12': 1400,
        '2026-01': 1400, '2026-02': 1400, '2026-03': 1400, '2026-04': 1400,
        '2026-05': 1400, '2026-06': 1400, '2026-07': 1400, '2026-08': 1400,
        '2026-09': 1400, '2026-10': 1400, '2026-11': 1400, '2026-12': 1400,
        '2027-01': 1500, '2027-02': 1500, '2027-03': 1550, '2027-04': 1550,
        '2027-05': 1550, '2027-06': 1550, '2027-07': 1600, '2027-08': 1600,
        '2027-09': 1600, '2027-10': 1600,
    },
};

export function normalizeDxiModalityKey(raw) {
    if (!raw) return null;
    const up = String(raw).toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (up.includes('ECOCARD')) return 'ECOCARDIO';
    if (up.includes('ECO')) return 'ECOGRAFIA';
    if (up.includes('MAMO')) return 'MAMOGRAFIA';
    if (up.includes('TOMO')) return 'TOMOGRAFIA';
    if (up.includes('DENSI')) return 'DENSITOMETRIA';
    if (up.includes('RADIO') || up.includes('RAYO') || up === 'RX') return 'RADIOLOGIA';
    return null;
}

/**
 * Devuelve el objetivo mensual y el valor ajustado a la granularidad ('mes' o 'dia')
 * para un punto del gráfico de Evolución Temporal.
 */
export function getDxiTargetForPoint(modalityKey, fullDateOrKey, granularity = 'mes') {
    const normKey = normalizeDxiModalityKey(modalityKey);
    if (!normKey || !DXI_OBJETIVOS_MENSUALES[normKey]) return null;
    const table = DXI_OBJETIVOS_MENSUALES[normKey];
    const ym = String(fullDateOrKey || '').slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(ym)) return null;

    let monthly = table[ym];
    if (monthly == null) {
        const keys = Object.keys(table).sort();
        if (ym < keys[0]) monthly = table[keys[0]];
        else if (ym > keys[keys.length - 1]) monthly = table[keys[keys.length - 1]];
        else return null;
    }

    if (granularity === 'dia') {
        const [y, m] = ym.split('-').map(Number);
        const daysInMonth = new Date(y, m, 0).getDate() || 30;
        return {
            monthly,
            value: Math.round(monthly / daysInMonth),
        };
    }
    return {
        monthly,
        value: monthly,
    };
}
