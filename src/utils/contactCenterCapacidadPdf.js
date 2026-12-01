/**
 * contactCenterCapacidadPdf.js
 * Generador dinámico del Informe Oficial de Capacidad Instalada & Cuellos de Botella
 * Contact Center · Sanatorio Argentino
 *
 * 100% calculado en tiempo real a partir de las métricas del período seleccionado
 * (nunca un documento estanco). Comparte `computeCapacidadAnalysis(metrics)` con
 * `ContactCenterCapacidadTab.jsx` para garantizar consistencia exacta entre UI y PDF.
 */

import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { getSanatorioLogoBase64, SANATORIO_LOGO_BASE64 } from './sanatorioLogoBase64';

const THEME = {
    navy: [13, 59, 102],       // #0D3B66
    accent: [2, 132, 199],     // #0284C7
    orange: [194, 65, 12],     // #C2410C
    darkText: [15, 23, 42],    // #0F172A
    bodyText: [51, 65, 85],    // #334155
    mutedText: [100, 116, 139],// #64748B
    cardBg: [248, 250, 252],   // #F8FAFC
    border: [226, 232, 240],   // #E2E8F0
    success: [5, 150, 105],    // #059669
    danger: [220, 38, 38],     // #DC2626
    warning: [217, 119, 6],    // #D97706
    white: [255, 255, 255]
};

const WEEKDAY_ORDER = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];

function cleanText(text) {
    if (text === null || text === undefined) return '';
    return String(text)
        .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE00}-\u{FE0F}\u{1F900}-\u{1F9FF}\u{1F600}-\u{1F64F}\u{1F680}-\u{1F6FF}]/gu, '')
        .replace(/[^\x20-\x7E\xA0-\xFF\u00C0-\u017F]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

function fmtNum(n) {
    return Number(n || 0).toLocaleString('es-AR');
}

export function resolveCapacidadPeriodLabel({ periodLabel, selectedMonth, timeRange }) {
    if (periodLabel && String(periodLabel).trim()) return String(periodLabel).trim();
    if (timeRange === 'today') return 'Hoy';
    if (timeRange === 'last_7_days') return 'Últimos 7 días';
    if (timeRange === 'last_month') return 'Mes Anterior';
    if (selectedMonth && /^\d{4}-\d{2}$/.test(selectedMonth)) {
        const [y, m] = selectedMonth.split('-');
        const d = new Date(parseInt(y, 10), parseInt(m, 10) - 1, 1);
        const label = d.toLocaleDateString('es-AR', { month: 'long', year: 'numeric' });
        return label.charAt(0).toUpperCase() + label.slice(1);
    }
    return 'Período Activo';
}

/**
 * Núcleo de análisis cuantitativo compartido entre la vista UI y el PDF dinámico.
 */
export function computeCapacidadAnalysis(metrics) {
    const pq = metrics?.patientQuality || {};
    const sla = metrics?.slaStats || {};

    const dotacion = Math.max(1, (metrics?.byAgentList || []).length || 4);
    const nominalDailyCapacity = dotacion * 105; // ~105 chats/día por asesora (420 chats/día para 4 asesoras)

    const totalConversations = Number(metrics?.totalConversations || 0);
    const humanConversations = Number(metrics?.humanConversationsCount || 0);
    const botConversations = Number(
        metrics?.botOnlyConversationsCount ?? Math.max(0, totalConversations - humanConversations)
    );
    const botReliefPct = metrics?.botConversationAutomationPct !== undefined
        ? Number(metrics.botConversationAutomationPct)
        : (totalConversations > 0 ? Math.round((botConversations / totalConversations) * 100) : 0);

    const activeDays = Math.max(1, (metrics?.dailyTrend || []).length || 30);
    const avgDailyTotal = Math.round(totalConversations / activeDays);
    const avgDailyHuman = Math.round(humanConversations / activeDays);
    const loadPctHuman = nominalDailyCapacity > 0
        ? Math.round((avgDailyHuman / nominalDailyCapacity) * 100)
        : 0;
    const loadPctTotal = nominalDailyCapacity > 0
        ? Math.round((avgDailyTotal / nominalDailyCapacity) * 100)
        : 0;

    // 1. Semáforo de Sobrecarga por Día de la Semana (ordenado Lunes -> Domingo)
    const rawDelays = metrics?.dayOfWeekDelays || [];
    const delaysByName = {};
    rawDelays.forEach(d => {
        if (d?.dia) delaysByName[d.dia] = d;
    });

    const daysAnalysis = WEEKDAY_ORDER.map(dia => {
        const d = delaysByName[dia] || { dia, diaCorto: dia.slice(0, 3), demoraPromedioMin: 0, muestras: 0 };
        const avgMin = Number(d.demoraPromedioMin || 0);
        const samples = Number(d.muestras || 0);

        let status = 'normal';
        let statusLabel = 'Operación Normal';
        let statusColor = '#059669';
        let statusBg = '#ECFDF5';
        let statusBorder = '#A7F3D0';

        if (samples === 0) {
            status = 'sin_datos';
            statusLabel = 'Sin muestras auditadas en el período';
            statusColor = '#64748B';
            statusBg = '#F8FAFC';
            statusBorder = '#E2E8F0';
        } else if (dia === 'Domingo') {
            status = 'severo';
            statusLabel = 'Sin cobertura humana (Solo Bot 24/7)';
            statusColor = '#DC2626';
            statusBg = '#FEF2F2';
            statusBorder = '#FECACA';
        } else if (dia === 'Sábado') {
            if (avgMin > 180) {
                status = 'severo';
                statusLabel = 'Saturación Crítica (Cobertura reducida 08–12 hs)';
                statusColor = '#DC2626';
                statusBg = '#FEF2F2';
                statusBorder = '#FECACA';
            } else if (avgMin > 60) {
                status = 'alerta';
                statusLabel = 'Sobrecarga Alta (Cobertura reducida 08–12 hs)';
                statusColor = '#D97706';
                statusBg = '#FFFBEB';
                statusBorder = '#FDE68A';
            } else {
                status = 'normal';
                statusLabel = 'Operación Normal (Jornada reducida)';
            }
        } else if (dia === 'Lunes') {
            if (avgMin > 180) {
                status = 'severo';
                statusLabel = 'Sobrecarga Crítica (Arrastre de fin de semana)';
                statusColor = '#DC2626';
                statusBg = '#FEF2F2';
                statusBorder = '#FECACA';
            } else if (avgMin > 60) {
                status = 'alerta';
                statusLabel = 'Sobrecarga Alta (Arrastre de fin de semana)';
                statusColor = '#D97706';
                statusBg = '#FFFBEB';
                statusBorder = '#FDE68A';
            }
        } else {
            // Martes a Viernes
            if (avgMin > 240) {
                status = 'severo';
                statusLabel = 'Saturación Crítica (Demanda > Capacidad)';
                statusColor = '#DC2626';
                statusBg = '#FEF2F2';
                statusBorder = '#FECACA';
            } else if (avgMin > 120) {
                status = 'alerta';
                statusLabel = 'Sobrecarga Alta (Cola en horario pico)';
                statusColor = '#D97706';
                statusBg = '#FFFBEB';
                statusBorder = '#FDE68A';
            } else if (avgMin > 45) {
                status = 'moderado';
                statusLabel = 'Saturación Moderada';
                statusColor = '#0284C7';
                statusBg = '#F0F9FF';
                statusBorder = '#BAE6FD';
            }
        }

        return {
            ...d,
            dia,
            avgMin,
            samples,
            status,
            statusLabel,
            statusColor,
            statusBg,
            statusBorder,
            nominalCapacity: nominalDailyCapacity
        };
    });

    const daysWithSamples = daysAnalysis.filter(d => d.samples > 0);
    const bottleneckDay = daysWithSamples.length > 0
        ? [...daysWithSamples].sort((a, b) => b.avgMin - a.avgMin)[0]
        : {
            dia: metrics?.highestDelayDay || 'Sin datos',
            avgMin: Number(metrics?.highestDelayValue || 0),
            samples: 0
        };

    const weekdaysWithSamples = daysWithSamples.filter(d => d.dia !== 'Sábado' && d.dia !== 'Domingo');
    const weekdayBottleneck = weekdaysWithSamples.length > 0
        ? [...weekdaysWithSamples].sort((a, b) => b.avgMin - a.avgMin)[0]
        : null;

    // 2. Curva horaria 24h
    const hd = metrics?.hourlyDemand || [];
    const waitCurve = pq.hourlyWaitCurve || [];

    const hourlyData = Array.from({ length: 24 }, (_, h) => {
        const hourLabel = `${h.toString().padStart(2, '0')}:00`;
        const found = hd.find(x => x.hour === h || x.hora === hourLabel || x.hora === h) || {};
        const waitFound = waitCurve.find(x => x.hour === h || x.hora === hourLabel || x.hora === h) || {};
        const botCount = Number(found.bot ?? found.botMessages ?? 0);
        const humanCount = Number(found.human ?? found.agentes ?? found.agentMessages ?? 0);
        const total = (botCount + humanCount > 0) ? (botCount + humanCount) : Number(found.pacientes || 0);
        const waitMin = Number(Number(waitFound.avgWaitMin !== undefined ? waitFound.avgWaitMin : (waitFound.esperaMin || 0)).toFixed(1));

        return {
            hour: hourLabel,
            hourNum: h,
            bot: botCount,
            human: humanCount,
            total,
            waitMin,
            capacidadNominal: (h >= 8 && h < 16) ? 75 : 0
        };
    });

    const peakVolumeHour = [...hourlyData].sort((a, b) => b.total - a.total)[0] || { hour: '10:00', total: 0 };
    const peakWaitHour = [...hourlyData].sort((a, b) => b.waitMin - a.waitMin)[0] || { hour: '08:00', waitMin: 0 };

    // 3. Motivos de consulta reconciliados proporcionalmente a totalConversations
    const raw = metrics?.firstMessageChoices || {};
    const inq = metrics?.inquiryTypes || {};

    const baseMotivos = [
        { name: 'Turnos Médicos & Consultas', rawCount: Number(inq.turnos || raw.solicitar_turno || 0), color: '#0284C7' },
        { name: 'Estudios & Autorizaciones', rawCount: Number(inq.autorizaciones || raw.autorizar || 0), color: '#8B5CF6' },
        { name: 'Otras Consultas Generales', rawCount: Number(inq.otros || raw.otros || 0), color: '#64748B' },
        { name: 'Cancelación / Reprogramación', rawCount: Number(inq.reprogramaciones || raw.reprogramar_turno || 0), color: '#059669' },
        { name: 'Pase Directo a Asesora Humana', rawCount: Number(inq.asesora || 0), color: '#0F2942' },
        { name: 'Guardia & Urgencias 24hs', rawCount: Number(inq.guardia || raw.guardia || 0), color: '#DC2626' },
        { name: 'Informes, Resultados y Costos', rawCount: Number(inq.informes || raw.informes || 0), color: '#D97706' }
    ].filter(it => it.rawCount > 0);

    const rawSum = baseMotivos.reduce((acc, it) => acc + it.rawCount, 0);
    const targetTotal = totalConversations > 0 ? totalConversations : rawSum;

    let motivosData = baseMotivos
        .map(it => {
            const scaled = rawSum > 0 && targetTotal > 0
                ? Math.round((it.rawCount / rawSum) * targetTotal)
                : it.rawCount;
            return { ...it, count: scaled };
        })
        .sort((a, b) => b.count - a.count);

    // Ajuste de residuo de redondeo sobre la categoría líder para cuadre exacto
    if (motivosData.length > 0 && targetTotal > 0) {
        const scaledSum = motivosData.reduce((acc, it) => acc + it.count, 0);
        const diff = targetTotal - scaledSum;
        if (diff !== 0) {
            motivosData[0] = { ...motivosData[0], count: Math.max(0, motivosData[0].count + diff) };
        }
    }

    const finalMotivosTotal = motivosData.reduce((acc, it) => acc + it.count, 0) || 1;
    motivosData = motivosData.map(it => ({
        ...it,
        pct: ((it.count / finalMotivosTotal) * 100).toFixed(1)
    }));

    // 4. Conclusiones y Recomendaciones Dinámicas
    const queueWaitAvgMin = Number(pq.queueWaitAvgMin ?? metrics?.firstResponseTimeAvgMin ?? 0);
    const agentFRTAvgMin = Number(pq.agentFRTAvgMin ?? metrics?.agentFirstResponseAvgMin ?? 0);
    const agentFRTUnder3mPct = Number(pq.agentFRTUnder3mPct ?? 0);
    const slaPct = Number(sla.cumplimientoPct ?? 0);

    const recomendaciones = [];

    if (bottleneckDay && bottleneckDay.avgMin > 0) {
        const isWeekend = bottleneckDay.dia === 'Sábado' || bottleneckDay.dia === 'Domingo';
        if (isWeekend && weekdayBottleneck) {
            recomendaciones.push(
                `Cuello de botella crítico en ${bottleneckDay.dia} (${bottleneckDay.avgMin} min promedio en ${fmtNum(bottleneckDay.samples)} muestras) debido a cobertura humana reducida/nula. En días hábiles, el mayor estrés se concentra el ${weekdayBottleneck.dia} (${weekdayBottleneck.avgMin} min en ${fmtNum(weekdayBottleneck.samples)} muestras).`
            );
        } else {
            recomendaciones.push(
                `El mayor cuello de botella semanal se registra el día ${bottleneckDay.dia} con una espera promedio de ${bottleneckDay.avgMin} min (${fmtNum(bottleneckDay.samples)} muestras auditadas). Se recomienda reforzar dotación o priorizar barrido de cola a primera hora.`
            );
        }
    }

    if (peakVolumeHour.total > 0 || peakWaitHour.waitMin > 0) {
        recomendaciones.push(
            `La franja horaria de mayor volumen operativo es a las ${peakVolumeHour.hour} hs (${fmtNum(peakVolumeHour.total)} mensajes despachados), mientras que la espera en cola alcanza su pico a las ${peakWaitHour.hour} hs (${peakWaitHour.waitMin} min promedio).`
        );
    }

    recomendaciones.push(
        `El Asistente Virtual (Bot) absorbe el ${botReliefPct}% de la demanda (${fmtNum(botConversations)} de ${fmtNum(totalConversations)} conversaciones). La carga humana promedio es de ${fmtNum(avgDailyHuman)} chats/día (${loadPctHuman}% de la capacidad nominal de ${fmtNum(nominalDailyCapacity)} chats/día para ${dotacion} asesoras), con un 1er contacto humano de ${agentFRTAvgMin} min (${agentFRTUnder3mPct}% < 3 min).`
    );

    if (motivosData.length > 0) {
        const top = motivosData[0];
        recomendaciones.push(
            `El principal generador de presión operativa es "${top.name}" con ${fmtNum(top.count)} conversaciones (${top.pct}% del total). Automatizar respuestas frecuentes y pre-validación de datos en este motivo tendrá el mayor impacto en la reducción de colas.`
        );
    }

    return {
        dotacion,
        nominalDailyCapacity,
        activeDays,
        totalConversations,
        humanConversations,
        botConversations,
        botReliefPct,
        avgDailyTotal,
        avgDailyHuman,
        loadPctHuman,
        loadPctTotal,
        queueWaitAvgMin,
        agentFRTAvgMin,
        agentFRTUnder3mPct,
        slaPct,
        daysAnalysis,
        bottleneckDay,
        weekdayBottleneck,
        hourlyData,
        peakVolumeHour,
        peakWaitHour,
        motivosData,
        recomendaciones
    };
}

/**
 * Genera y descarga automáticamente el PDF oficial de Capacidad & Cuellos de Botella
 * para el período seleccionado.
 */
export async function generateContactCenterCapacidadPdf(metrics, options = {}) {
    if (!metrics) throw new Error('No hay métricas cargadas para generar el informe.');

    const periodLabel = resolveCapacidadPeriodLabel(options);
    const analysis = computeCapacidadAnalysis(metrics);

    const doc = new jsPDF({
        orientation: 'portrait',
        unit: 'mm',
        format: 'a4'
    });

    const pageW = doc.internal.pageSize.getWidth();
    const pageH = doc.internal.pageSize.getHeight();
    const margin = 14;
    const colW = pageW - margin * 2;
    const now = new Date();
    const generatedAtStr = now.toLocaleString('es-AR', {
        day: '2-digit', month: '2-digit', year: 'numeric',
        hour: '2-digit', minute: '2-digit'
    });

    let logoBase64 = null;
    try {
        logoBase64 = await getSanatorioLogoBase64();
    } catch {
        logoBase64 = SANATORIO_LOGO_BASE64;
    }

    // ─── ENCABEZADO INSTITUCIONAL ───
    doc.setFillColor(...THEME.navy);
    doc.rect(0, 0, pageW, 30, 'F');
    doc.setFillColor(...THEME.accent);
    doc.rect(0, 30, pageW, 2, 'F');

    if (logoBase64) {
        try {
            doc.addImage(logoBase64, 'PNG', margin, 5, 20, 20);
        } catch {
            // Si el logo falla, continuar sin bloquear el PDF
        }
    }

    const titleX = logoBase64 ? margin + 24 : margin;
    doc.setTextColor(...THEME.white);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13.5);
    doc.text('INFORME DE CAPACIDAD INSTALADA & CUELLOS DE BOTELLA', titleX, 13);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.text(cleanText(`Sanatorio Argentino · Contact Center WhatsApp · Período: ${periodLabel}`), titleX, 19.5);
    doc.setFontSize(7.8);
    doc.setTextColor(191, 219, 254);
    doc.text(cleanText(`Generado automáticamente el ${generatedAtStr} hs · Datos auditados en tiempo real`), titleX, 25);

    let y = 38;

    // ─── SECCIÓN 1: KPIs EJECUTIVOS DE CAPACIDAD ───
    doc.setTextColor(...THEME.navy);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.text('1. RESUMEN EJECUTIVO DE CAPACIDAD Y SATURACIÓN', margin, y);
    y += 4;

    const kpiCards = [
        {
            label: 'DOTACIÓN & CARGA DIARIA',
            value: `${analysis.dotacion} Asesoras`,
            sub: `${fmtNum(analysis.avgDailyHuman)} chats/día (${analysis.loadPctHuman}% cap. nom.)`,
            accent: THEME.accent
        },
        {
            label: 'CUELLO DE BOTELLA',
            value: cleanText(analysis.bottleneckDay.dia),
            sub: `Espera prom.: ${analysis.bottleneckDay.avgMin} min`,
            accent: THEME.danger
        },
        {
            label: '1ER CONTACTO HUMANO',
            value: `${analysis.agentFRTAvgMin} min`,
            sub: `${analysis.agentFRTUnder3mPct}% atendidos en < 3 min`,
            accent: THEME.warning
        },
        {
            label: 'ALIVIO POR BOT (24/7)',
            value: `${analysis.botReliefPct}%`,
            sub: `${fmtNum(analysis.botConversations)} de ${fmtNum(analysis.totalConversations)} conv.`,
            accent: THEME.success
        }
    ];

    const gap = 3.5;
    const cardW = (colW - gap * 3) / 4;
    const cardH = 22;

    kpiCards.forEach((card, idx) => {
        const x = margin + idx * (cardW + gap);
        doc.setFillColor(...THEME.cardBg);
        doc.setDrawColor(...THEME.border);
        doc.setLineWidth(0.3);
        doc.roundedRect(x, y, cardW, cardH, 2.5, 2.5, 'FD');

        // Franja superior de color
        doc.setFillColor(...card.accent);
        doc.rect(x, y, cardW, 1.5, 'F');

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(6.5);
        doc.setTextColor(...THEME.mutedText);
        doc.text(card.label, x + 3, y + 6);

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(12);
        doc.setTextColor(...THEME.darkText);
        doc.text(cleanText(card.value), x + 3, y + 13.5);

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6.6);
        doc.setTextColor(...THEME.bodyText);
        doc.text(cleanText(card.sub), x + 3, y + 18.8, { maxWidth: cardW - 6 });
    });

    y += cardH + 6;

    // Banda de contexto operativo
    doc.setFillColor(240, 249, 255);
    doc.setDrawColor(186, 230, 253);
    doc.roundedRect(margin, y, colW, 11, 2, 2, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.6);
    doc.setTextColor(...THEME.navy);
    const contextLine = cleanText(
        `Volumen del período (${analysis.activeDays} días): ${fmtNum(analysis.totalConversations)} conversaciones ingresadas ` +
        `(${fmtNum(analysis.avgDailyTotal)}/día totales · ${fmtNum(analysis.humanConversations)} derivadas a asesoras) · ` +
        `Espera en cola prom.: ${analysis.queueWaitAvgMin} min · SLA < 15 min: ${analysis.slaPct}%`
    );
    doc.text(contextLine, margin + 3.5, y + 6.8, { maxWidth: colW - 7 });
    y += 17;

    // ─── SECCIÓN 2: SEMÁFORO DE SOBRECARGA POR DÍA DE LA SEMANA ───
    doc.setTextColor(...THEME.navy);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.text('2. SEMÁFORO DE SOBRECARGA POR DÍA DE LA SEMANA', margin, y);
    y += 3;

    autoTable(doc, {
        startY: y,
        margin: { left: margin, right: margin },
        head: [['Día', 'Demora Promedio', 'Muestras Auditadas', 'Diagnóstico de Capacidad']],
        body: analysis.daysAnalysis.map(d => [
            cleanText(d.dia),
            d.samples > 0 ? `${d.avgMin.toLocaleString('es-AR')} min` : '—',
            `${fmtNum(d.samples)} conversaciones`,
            cleanText(d.statusLabel)
        ]),
        theme: 'grid',
        headStyles: {
            fillColor: THEME.navy,
            textColor: THEME.white,
            fontSize: 8,
            fontStyle: 'bold',
            halign: 'left'
        },
        bodyStyles: {
            fontSize: 8,
            textColor: THEME.darkText,
            cellPadding: 2.6
        },
        columnStyles: {
            0: { fontStyle: 'bold', cellWidth: 28 },
            1: { halign: 'right', cellWidth: 30, fontStyle: 'bold' },
            2: { halign: 'right', cellWidth: 38 },
            3: { cellWidth: 'auto' }
        },
        didParseCell: (data) => {
            if (data.section === 'body') {
                const row = analysis.daysAnalysis[data.row.index];
                if (!row) return;
                if (data.column.index === 1 && row.avgMin > 120) {
                    data.cell.styles.textColor = THEME.danger;
                }
                if (data.column.index === 3) {
                    if (row.status === 'severo') {
                        data.cell.styles.textColor = THEME.danger;
                        data.cell.styles.fontStyle = 'bold';
                    } else if (row.status === 'alerta') {
                        data.cell.styles.textColor = THEME.warning;
                        data.cell.styles.fontStyle = 'bold';
                    } else if (row.status === 'moderado') {
                        data.cell.styles.textColor = THEME.accent;
                    } else if (row.status === 'normal') {
                        data.cell.styles.textColor = THEME.success;
                    }
                }
            }
        }
    });

    y = doc.lastAutoTable.finalY + 8;

    // ─── SECCIÓN 3: TOP FRANJAS HORARIAS DE DEMANDA Y ESPERA ───
    if (y > pageH - 70) {
        doc.addPage();
        y = 18;
    }

    doc.setTextColor(...THEME.navy);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.text('3. FRANJAS HORARIAS DE MAYOR DEMANDA Y ESPERA EN COLA', margin, y);
    y += 3;

    // Seleccionar franjas operativas relevantes (07:00 a 21:00 o top 10 con mayor actividad)
    const activeHours = analysis.hourlyData
        .filter(h => h.total > 0 || h.waitMin > 0)
        .sort((a, b) => (b.total - a.total) || (b.waitMin - a.waitMin))
        .slice(0, 10)
        .sort((a, b) => a.hourNum - b.hourNum);

    autoTable(doc, {
        startY: y,
        margin: { left: margin, right: margin },
        head: [['Franja Horaria', 'Msgs Bot', 'Msgs Asesoras', 'Total Despachos', 'Espera Prom. en Cola']],
        body: activeHours.length > 0
            ? activeHours.map(h => [
                `${h.hour} hs`,
                fmtNum(h.bot),
                fmtNum(h.human),
                fmtNum(h.total),
                h.waitMin > 0 ? `${h.waitMin} min` : '0 min'
            ])
            : [['Sin actividad horaria registrada', '0', '0', '0', '0 min']],
        theme: 'striped',
        headStyles: {
            fillColor: THEME.accent,
            textColor: THEME.white,
            fontSize: 7.8,
            fontStyle: 'bold'
        },
        bodyStyles: {
            fontSize: 7.8,
            textColor: THEME.darkText,
            cellPadding: 2.3
        },
        columnStyles: {
            0: { fontStyle: 'bold', cellWidth: 30 },
            1: { halign: 'right' },
            2: { halign: 'right' },
            3: { halign: 'right', fontStyle: 'bold' },
            4: { halign: 'right', fontStyle: 'bold' }
        },
        didParseCell: (data) => {
            if (data.section === 'body' && data.column.index === 4) {
                const row = activeHours[data.row.index];
                if (row && row.waitMin > 30) data.cell.styles.textColor = THEME.danger;
                else if (row && row.waitMin > 10) data.cell.styles.textColor = THEME.warning;
            }
        }
    });

    y = doc.lastAutoTable.finalY + 8;

    // ─── SECCIÓN 4: MOTIVOS DE CONSULTA QUE PRESIONAN LA CAPACIDAD ───
    if (y > pageH - 65) {
        doc.addPage();
        y = 18;
    }

    doc.setTextColor(...THEME.navy);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.text('4. MOTIVOS DE CONSULTA QUE PRESIONAN LA CAPACIDAD INSTALADA', margin, y);
    y += 3;

    autoTable(doc, {
        startY: y,
        margin: { left: margin, right: margin },
        head: [['Categoría de Consulta / Triage', 'Conversaciones', '% Participación']],
        body: analysis.motivosData.length > 0
            ? analysis.motivosData.map(m => [
                cleanText(m.name),
                fmtNum(m.count),
                `${m.pct}%`
            ])
            : [['Sin clasificación de motivos en el período', '0', '0%']],
        theme: 'grid',
        headStyles: {
            fillColor: THEME.navy,
            textColor: THEME.white,
            fontSize: 8,
            fontStyle: 'bold'
        },
        bodyStyles: {
            fontSize: 8,
            textColor: THEME.darkText,
            cellPadding: 2.5
        },
        columnStyles: {
            0: { fontStyle: 'bold' },
            1: { halign: 'right', cellWidth: 36 },
            2: { halign: 'right', cellWidth: 32, fontStyle: 'bold' }
        }
    });

    y = doc.lastAutoTable.finalY + 8;

    // ─── SECCIÓN 5: DIAGNÓSTICO AUTOMÁTICO & RECOMENDACIONES OPERATIVAS ───
    if (y > pageH - 55) {
        doc.addPage();
        y = 18;
    }

    doc.setTextColor(...THEME.navy);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.text('5. DIAGNÓSTICO AUTOMÁTICO & RECOMENDACIONES OPERATIVAS', margin, y);
    y += 4;

    const bulletLines = [];
    analysis.recomendaciones.forEach((rec, idx) => {
        const wrapped = doc.splitTextToSize(`${idx + 1}. ${cleanText(rec)}`, colW - 8);
        bulletLines.push(wrapped);
    });
    const totalLines = bulletLines.reduce((acc, l) => acc + l.length, 0);
    const boxH = Math.max(24, totalLines * 4.3 + bulletLines.length * 2.5 + 7);

    if (y + boxH > pageH - 18) {
        doc.addPage();
        y = 18;
    }

    doc.setFillColor(...THEME.cardBg);
    doc.setDrawColor(...THEME.border);
    doc.roundedRect(margin, y, colW, boxH, 2.5, 2.5, 'FD');

    let textY = y + 6;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.2);
    doc.setTextColor(...THEME.bodyText);

    bulletLines.forEach(lines => {
        doc.text(lines, margin + 4, textY);
        textY += lines.length * 4.3 + 2.2;
    });

    // ─── PIE DE PÁGINA INSTITUCIONAL EN TODAS LAS PÁGINAS ───
    const pageCount = doc.internal.getNumberOfPages();
    for (let i = 1; i <= pageCount; i++) {
        doc.setPage(i);
        doc.setDrawColor(...THEME.border);
        doc.setLineWidth(0.3);
        doc.line(margin, pageH - 12, pageW - margin, pageH - 12);

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.2);
        doc.setTextColor(...THEME.mutedText);
        doc.text(
            cleanText(`Sanatorio Argentino · Innovación y Transformación Digital · Informe dinámico generado el ${generatedAtStr}`),
            margin,
            pageH - 7.5
        );
        doc.text(`Página ${i} de ${pageCount}`, pageW - margin, pageH - 7.5, { align: 'right' });
    }

    const safeSlug = cleanText(periodLabel)
        .replace(/[^a-zA-Z0-9]+/g, '_')
        .replace(/^_|_$/g, '');
    const filename = `Informe_Capacidad_Cuellos_de_Botella_${safeSlug || 'Periodo'}.pdf`;
    doc.save(filename);
    return filename;
}
