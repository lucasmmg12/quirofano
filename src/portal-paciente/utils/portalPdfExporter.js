/**
 * portalPdfExporter.js — Generador oficial de Resumen de Historia Clínica (PDF)
 * y descarga de Bundle estándar HL7 FHIR R4 (IPS JSON).
 * Estética Calidad-QOAG · 100% autocontenido dentro de src/portal-paciente/.
 */
import jsPDF from 'jspdf';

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

    // Cabecera institucional Azul Sanatorio
    doc.setFillColor(13, 59, 102);
    doc.rect(0, 0, W, 28, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.text('SANATORIO ARGENTINO', M, 12);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.text('Portal del Paciente · Resumen Clínico de Historia Clínica', M, 19);
    doc.setFontSize(8.5);
    doc.text(`Emitido: ${new Date().toLocaleString('es-AR')}`, W - M, 19, { align: 'right' });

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
