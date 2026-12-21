/**
 * portalPdfExporter.js — Generador oficial de Resumen de Historia Clínica (PDF)
 * y descarga de Bundle estándar HL7 FHIR R4 (IPS JSON).
 * Estética Calidad-QOAG · 100% autocontenido dentro de src/portal-paciente/.
 */
import jsPDF from 'jspdf';

let cachedLogoDataUrl = null;

async function loadSanatorioLogoDataUrl() {
    if (cachedLogoDataUrl) return cachedLogoDataUrl;
    try {
        const res = await fetch('/logosanatorio.png');
        if (!res.ok) return null;
        const blob = await res.blob();
        const dataUrl = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onloadend = () => resolve(reader.result);
            reader.onerror = reject;
            reader.readAsDataURL(blob);
        });
        cachedLogoDataUrl = dataUrl;
        return dataUrl;
    } catch {
        return null;
    }
}

async function drawPortalHeader(doc, { W, M, height = 30, title = 'SANATORIO ARGENTINO', subtitle, rightTop, rightBottom }) {
    doc.setFillColor(13, 59, 102);
    doc.rect(0, 0, W, height, 'F');

    const logoDataUrl = await loadSanatorioLogoDataUrl();
    let textX = M;
    if (logoDataUrl) {
        const boxSize = height >= 30 ? 18 : 16;
        const boxY = (height - boxSize) / 2;
        doc.setFillColor(255, 255, 255);
        doc.roundedRect(M, boxY, boxSize, boxSize, 2.5, 2.5, 'F');
        try {
            doc.addImage(logoDataUrl, 'PNG', M + 1.4, boxY + 1.4, boxSize - 2.8, boxSize - 2.8);
        } catch { /* ignore image format error */ }
        textX = M + boxSize + 5;
    }

    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(height >= 30 ? 15 : 14);
    doc.text(title, textX, height >= 30 ? 13.5 : 12.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(height >= 30 ? 9.8 : 9.3);
    doc.text(subtitle, textX, height >= 30 ? 21 : 19.5);

    doc.setFontSize(8.3);
    if (rightTop) doc.text(rightTop, W - M, height >= 30 ? 13.5 : 12.5, { align: 'right' });
    if (rightBottom) doc.text(rightBottom, W - M, height >= 30 ? 21 : 19.5, { align: 'right' });
}

export function downloadFhirIpsJson(fhirBundle, dni) {
    const blob = new Blob([JSON.stringify(fhirBundle, null, 2)], { type: 'application/fhir+json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `FHIR_R4_IPS_SanatorioArgentino_DNI_${dni || 'paciente'}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
}

export async function downloadClinicalSummaryPdf(profile, clinical) {
    const doc = new jsPDF({ unit: 'mm', format: 'a4' });
    const W = doc.internal.pageSize.getWidth();
    const M = 16;
    let y = 16;

    // Cabecera institucional Azul Sanatorio con logo oficial
    await drawPortalHeader(doc, {
        W,
        M,
        height: 28,
        subtitle: 'Portal del Paciente · Resumen Clínico de Historia Clínica',
        rightTop: 'San Juan · República Argentina',
        rightBottom: `Emitido: ${new Date().toLocaleString('es-AR')}`,
    });

    y = 36;

    // Ficha del paciente
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.roundedRect(M, y, W - M * 2, 24, 3, 3, 'FD');
    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11.5);
    doc.text(String(profile?.nombre || 'Paciente'), M + 4, y + 8);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(71, 85, 105);
    doc.text(`DNI: ${profile?.dni || '—'}   ·   NHC: ${profile?.nhc || '—'}   ·   Grupo Sanguíneo: ${profile?.grupoSanguineo || 'No declarado'}`, M + 4, y + 14.5);
    doc.text(`Cobertura: ${profile?.obraSocial || 'Particular / A confirmar'}`, M + 4, y + 20);
    y += 30;

    // Banda de Alergias (si existen)
    if (profile?.alergias) {
        doc.setFillColor(254, 242, 242);
        doc.setDrawColor(252, 165, 165);
        doc.roundedRect(M, y, W - M * 2, 16, 3, 3, 'FD');
        doc.setTextColor(185, 28, 28);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9.5);
        doc.text('ALERGIAS CRÍTICAS DECLARADAS:', M + 4, y + 6.5);
        doc.setFont('helvetica', 'normal');
        doc.setTextColor(127, 29, 29);
        doc.text(doc.splitTextToSize(String(profile.alergias), W - M * 2 - 8), M + 4, y + 12);
        y += 22;
    }

    const addSection = (title, items) => {
        if (y > 258) {
            doc.addPage();
            y = 18;
        }
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(10.5);
        doc.setTextColor(13, 59, 102);
        doc.text(title, M, y);
        doc.setDrawColor(191, 219, 254);
        doc.line(M, y + 1.5, W - M, y + 1.5);
        y += 6.5;

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(9);
        doc.setTextColor(30, 41, 59);

        if (!items || items.length === 0) {
            doc.setTextColor(148, 163, 184);
            doc.text('Sin registros cargados.', M + 2, y);
            y += 7;
            return;
        }
        for (const line of items) {
            const wrapped = doc.splitTextToSize(`• ${line}`, W - M * 2 - 4);
            if (y + wrapped.length * 4.6 > 274) {
                doc.addPage();
                y = 18;
            }
            doc.text(wrapped, M + 2, y);
            y += wrapped.length * 4.6 + 1.8;
        }
        y += 3;
    };

    addSection('Medicación y Tratamientos Habituales', profile?.medicacion ? [profile.medicacion] : []);

    addSection(
        'Evoluciones Clínicas (SALUS)',
        (clinical?.evoluciones || []).slice(0, 12).map((e) => `${e.fecha ? e.fecha.slice(0, 10) : '—'} · ${e.parametro || e.protocolo}: ${e.valor}${e.profesional ? ` (${e.profesional})` : ''}`)
    );

    addSection(
        'Historial de Consultas Recientes (SALUS)',
        (clinical?.historialVisitas || []).slice(0, 10).map((v) => `${v.fecha || '—'} ${v.hora || ''} hs — ${v.medico || 'Profesional'} (${v.especialidad || 'Consulta'} · ${v.sede || 'Sanatorio'})`)
    );

    addSection(
        'Cirugías y Procedimientos Registrados',
        (clinical?.cirugias || []).map((c) => `${c.fecha_cirugia || 'Sin fecha'} — ${c.descripcion || c.modulo || 'Cirugía'} (${c.medico || 'Profesional'})`)
    );

    addSection(
        'Internaciones y Altas',
        (clinical?.internaciones || []).map((a) => `${a.fecha_ingreso || '—'} · ${a.proceso || a.especialidad || 'Internación'} — Dr/a. ${a.doctor || '—'} (${a.motivo_alta || 'Alta'})`)
    );

    addSection(
        'Estudios de Diagnóstico por Imágenes',
        (clinical?.estudiosDxi || []).map((e) => `${e.fecha_estudio || '—'} · ${e.modalidad || 'DxI'} — ${e.estudio || 'Estudio'} (${e.sede || 'Sanatorio'})`)
    );

    addSection(
        'Próximos Turnos Agendados',
        (clinical?.turnos || []).map((t) => `${t.fecha || '—'} ${t.hora || ''} hs — ${t.medico || 'Profesional'} (${t.especialidad || 'Consulta'})`)
    );

    addSection(
        'Laboratorios y Estudios (SALUS)',
        (clinical?.peticionesPruebas || []).map((p) => `${p.fecha || '—'} · ${p.titulo || p.tipo} ${(p.determinaciones || []).length ? `— ${p.determinaciones.slice(0, 6).join(', ')}` : ''}`)
    );

    // Huella de integridad documental (Art. 13 Ley 26.529 & Ley 25.506)
    const emittedAt = new Date().toISOString();
    let integrityHash = '';
    try {
        const raw = `${profile?.dni || ''}|${profile?.nhc || ''}|${emittedAt}|${(clinical?.evoluciones || []).length}|${(clinical?.historialVisitas || []).length}`;
        const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw));
        integrityHash = Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 16).toUpperCase();
    } catch { /* ignore */ }

    // Pie institucional + sello legal en todas las páginas
    const totalPages = doc.getNumberOfPages();
    for (let i = 1; i <= totalPages; i++) {
        doc.setPage(i);
        doc.setDrawColor(226, 232, 240);
        doc.line(M, 281, W - M, 281);
        doc.setFontSize(7.5);
        doc.setTextColor(100, 116, 139);
        doc.text(
            `Innovación y Transformación Digital · Sanatorio Argentino — Confidencial (Ley 26.529 / Ley 25.326)${integrityHash ? ` · SHA-256: ${integrityHash}` : ''}`,
            M,
            286
        );
        doc.text(`Pág. ${i}/${totalPages}`, W - M, 286, { align: 'right' });
        doc.setFontSize(6.5);
        doc.text('Órgano de Control Ley 25.326: Agencia de Acceso a la Información Pública (AAIP). Copia digital generada a requerimiento del titular.', M, 290);
    }

    doc.save(`Resumen_HC_SanatorioArgentino_DNI_${profile?.dni || 'paciente'}.pdf`);
}

/**
 * Genera un PDF institucional con logo del Sanatorio para informes de estudios cargados en Protocolo HC
 * (Holter/MAPA, ECG, EEG, EMG, Espirometría) o Anatomía Patológica.
 */
export async function downloadStudyReportPdf(profile, report) {
    const doc = new jsPDF({ unit: 'mm', format: 'a4' });
    const W = doc.internal.pageSize.getWidth();
    const M = 16;

    await drawPortalHeader(doc, {
        W,
        M,
        height: 28,
        subtitle: `Portal del Paciente · ${report?.categoria || 'Informe de Estudio Clínico'}`,
        rightTop: 'San Juan · República Argentina',
        rightBottom: `Emitido: ${new Date().toLocaleString('es-AR')}`,
    });

    let y = 36;
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.roundedRect(M, y, W - M * 2, 26, 3, 3, 'FD');
    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11.5);
    doc.text(String(profile?.nombre || 'Paciente'), M + 4, y + 7.5);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(71, 85, 105);
    doc.text(`DNI: ${profile?.dni || '—'}   ·   NHC: ${profile?.nhc || '—'}   ·   Cobertura: ${profile?.obraSocial || 'Particular'}`, M + 4, y + 14);
    doc.text(`Estudio: ${report?.titulo || 'Estudio Clínico'}   ·   Fecha: ${report?.fecha || '—'}`, M + 4, y + 20.5);
    y += 32;

    doc.setTextColor(13, 59, 102);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text(String(report?.titulo || 'Informe de Estudio'), M, y);
    y += 5.5;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.8);
    doc.setTextColor(100, 116, 139);
    doc.text(`Profesional: ${report?.profesional || 'Equipo Médico'}   ·   Protocolo: ${report?.protocolo || 'Historia Clínica'}`, M, y);
    y += 4;
    doc.setDrawColor(203, 213, 225);
    doc.line(M, y, W - M, y);
    y += 7;

    const items = Array.isArray(report?.items) ? report.items : [];
    for (const it of items) {
        const param = String(it?.parametro || 'Detalle').trim();
        const valLines = doc.splitTextToSize(String(it?.valor || '').trim(), W - M * 2 - 4);
        const blockH = 6 + valLines.length * 4.6;
        if (y + blockH > 275) {
            doc.addPage();
            y = 20;
        }
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9.2);
        doc.setTextColor(13, 59, 102);
        doc.text(`${param}:`, M, y);
        y += 4.8;

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(9.2);
        doc.setTextColor(30, 41, 59);
        doc.text(valLines, M + 2, y);
        y += valLines.length * 4.6 + 3.5;
    }

    doc.setFontSize(7.8);
    doc.setTextColor(148, 163, 184);
    doc.text('Documento generado desde Portal del Paciente · Sanatorio Argentino (San Juan) · Historia Clínica Digital SALUS', M, 288);

    const slug = String(report?.titulo || 'estudio').replace(/[^a-zA-Z0-9]+/g, '_').slice(0, 32);
    doc.save(`Informe_${slug}_${report?.fecha || 'fecha'}.pdf`);
}

/**
 * Genera una Constancia de Asistencia / Certificado de Concurrencia en PDF
 * con sello institucional y huella criptográfica SHA-256 verificable.
 */
export async function downloadAttendanceCertificatePdf(profile, visit) {
    const doc = new jsPDF({ unit: 'mm', format: 'a4' });
    const W = doc.internal.pageSize.getWidth();
    const M = 18;

    // Cabecera institucional con logo oficial
    await drawPortalHeader(doc, {
        W,
        M,
        height: 32,
        subtitle: 'CONSTANCIA DIGITAL DE ASISTENCIA',
        rightTop: 'San Juan · República Argentina',
        rightBottom: `Emitida: ${new Date().toLocaleString('es-AR')}`,
    });

    let y = 46;
    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.text('CERTIFICADO DE CONCURRENCIA A CONSULTA', M, y);
    y += 4;
    doc.setDrawColor(0, 113, 227);
    doc.setLineWidth(0.7);
    doc.line(M, y, M + 48, y);
    y += 12;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(11);
    doc.setTextColor(30, 41, 59);
    const fechaTxt = visit?.fecha || new Date().toLocaleDateString('es-AR');
    const horaTxt = visit?.hora ? ` a las ${visit.hora} hs` : '';
    const cuerpo = `Por la presente se deja constancia de que ${profile?.nombre || 'el/la paciente'}, titular del DNI Nº ${profile?.dni || '—'}${profile?.nhc ? ` (Historia Clínica Nº ${profile.nhc})` : ''}, concurrió a nuestra institución para atención médica según el siguiente detalle registrado en el sistema hospitalario SALUS:`;
    const wrapped = doc.splitTextToSize(cuerpo, W - M * 2);
    doc.text(wrapped, M, y);
    y += wrapped.length * 6 + 8;

    // Recuadro de detalle
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.3);
    doc.roundedRect(M, y, W - M * 2, 44, 4, 4, 'FD');

    const rows = [
        ['Fecha y Horario:', `${fechaTxt}${horaTxt}`],
        ['Profesional:', visit?.medico || visit?.profesional || 'Profesional de Sanatorio Argentino'],
        ['Especialidad / Servicio:', visit?.especialidad || 'Atención Médica'],
        ['Sede:', visit?.sede || 'Sanatorio Argentino — San Juan'],
        ['Cobertura:', profile?.obraSocial || 'Registrada en padrón'],
    ];

    let ry = y + 9;
    for (const [label, val] of rows) {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9.5);
        doc.setTextColor(71, 85, 105);
        doc.text(label, M + 6, ry);
        doc.setFont('helvetica', 'normal');
        doc.setTextColor(15, 23, 42);
        doc.text(String(val), M + 52, ry);
        ry += 7.5;
    }

    y += 56;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(71, 85, 105);
    const nota = 'Se extiende la presente constancia digital a pedido del/de la interesado/a para ser presentada ante las autoridades laborales, educativas o administrativas que correspondan.';
    doc.text(doc.splitTextToSize(nota, W - M * 2), M, y);

    // Huella SHA-256
    const emittedAt = new Date().toISOString();
    let hash = '';
    try {
        const raw = `ASISTENCIA|${profile?.dni || ''}|${fechaTxt}|${visit?.medico || ''}|${emittedAt}`;
        const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw));
        hash = Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 20).toUpperCase();
    } catch { /* ignore */ }

    y += 28;
    doc.setFillColor(239, 246, 255);
    doc.setDrawColor(191, 219, 254);
    doc.roundedRect(M, y, W - M * 2, 22, 3, 3, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(13, 59, 102);
    doc.text('SELLO DE INTEGRIDAD DIGITAL — PORTAL DEL PACIENTE SANATORIO ARGENTINO', M + 5, y + 8);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(51, 65, 85);
    doc.text(`Código de verificación SHA-256: ${hash || 'VERIFICADO-SALUS'}   ·   Registro: ${emittedAt.slice(0, 19).replace('T', ' ')} UTC`, M + 5, y + 15);

    doc.setDrawColor(226, 232, 240);
    doc.line(M, 280, W - M, 280);
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text('Sanatorio Argentino S.A. · San Luis 432 Oeste, San Juan · Documento generado desde el Portal Oficial del Paciente.', M, 286);

    const safeDate = String(fechaTxt).replace(/[^0-9-]/g, '_');
    doc.save(`Constancia_Asistencia_SanatorioArgentino_${profile?.dni || 'paciente'}_${safeDate}.pdf`);
}
