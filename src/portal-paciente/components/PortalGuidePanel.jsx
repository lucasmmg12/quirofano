/**
 * PortalGuidePanel.jsx — Centro de Sedes, Guardia 24 hs, Laboratorio / Rayos X sin turno
 * y Guía interactiva de Ayuno y Preparación de Estudios.
 * Estética Apple HIG + Calidad-QOAG · 100% autocontenido en src/portal-paciente/.
 */
import React, { useMemo, useState } from 'react';
import {
    MapPin, Clock, ShieldAlert, FlaskConical, Scan, Search,
    ExternalLink, CheckCircle2, Info, Baby, HeartPulse, Phone, ChevronDown, ChevronUp
} from 'lucide-react';

const SEDES = [
    {
        id: 'central',
        nombre: 'Sede 01 · Central y Guardia 24 hs',
        direccion: 'San Luis 432 Oeste, San Juan',
        horario: 'Guardia Médica 24 hs · Internación · Quirófanos · Diagnóstico por Imágenes',
        destacado: 'Guardia 24 hs',
        color: '#FF3B30',
        mapsUrl: 'https://www.google.com/maps/search/?api=1&query=Sanatorio+Argentino+San+Luis+432+Oeste+San+Juan',
    },
    {
        id: 'norte',
        nombre: 'Sede 02 · San Luis Norte',
        direccion: 'San Luis 433 Oeste, San Juan',
        horario: 'Lun a Vie 7:30 a 21:00 hs · Sáb 8:00 a 12:00 hs · Consultorios Externos y Laboratorio',
        destacado: 'Consultorios',
        color: '#0071E3',
        mapsUrl: 'https://www.google.com/maps/search/?api=1&query=San+Luis+433+Oeste+San+Juan+Argentina',
    },
    {
        id: 'sur',
        nombre: 'Sede 03 · San Luis Sur',
        direccion: 'San Luis 463 Oeste, San Juan',
        horario: 'Lun a Vie 8:00 a 20:00 hs · Especialidades Médicas y Prácticas Ambulatorias',
        destacado: 'Consultorios',
        color: '#0071E3',
        mapsUrl: 'https://www.google.com/maps/search/?api=1&query=San+Luis+463+Oeste+San+Juan+Argentina',
    },
    {
        id: 'santafe',
        nombre: 'Sede Santa Fe',
        direccion: 'Santa Fe 263 Este, San Juan',
        horario: 'Lun a Vie 8:00 a 20:00 hs · Consultorios Externos · Cardiología · Ginecología · Laboratorio',
        destacado: 'Sede Santa Fe',
        color: '#34C759',
        mapsUrl: 'https://www.google.com/maps/search/?api=1&query=Santa+Fe+263+Este+San+Juan+Argentina',
    },
];

const GUARDIA_ESPECIALIDADES = [
    { nombre: 'Clínica Médica', detalle: 'Atención las 24 hs · Adultos' },
    { nombre: 'Pediatría', detalle: 'Atención exclusiva por Guardia 24 hs (sin turno programado)', highlight: true },
    { nombre: 'Ginecología y Obstetricia', detalle: 'Guardia activa 24 hs · Urgencias materno-fetales' },
    { nombre: 'Traumatología', detalle: 'Guardia 24 hs · Fracturas, esguinces y curaciones' },
    { nombre: 'Enfermería / Suturas y Curaciones', detalle: 'Por orden de llegada en Guardia Central' },
];

const PREPARACIONES = [
    {
        id: 'lab-basico',
        categoria: 'Laboratorio',
        titulo: 'Análisis de Sangre (Rutina / Glucemia / Perfil Lipídico)',
        ayuno: '8 a 12 horas de ayuno',
        requisitos: [
            'Ayuno de 8 horas para análisis de rutina (glucemia, hemograma, hepatograma).',
            'Ayuno de 12 horas si incluye colesterol, triglicéridos o perfil lipídico.',
            'Podés tomar agua natural en pequeñas cantidades. No fumar ni mascar chicle.',
            'Concurrí con DNI, credencial de obra social y orden médica vigente (sin turno previo, por orden de llegada).',
        ],
    },
    {
        id: 'eco-abdo',
        categoria: 'Ecografía',
        titulo: 'Ecografía Abdominal / Hepatobiliopancreática',
        ayuno: '8 horas de ayuno sólido',
        requisitos: [
            '8 horas de ayuno de alimentos sólidos y lácteos.',
            'El día previo evitar gaseosas, legumbres y comidas muy grasas.',
            'Si tomás medicación crónica habitual, consultá si podés tomarla con un sorbo de agua.',
        ],
    },
    {
        id: 'eco-gine',
        categoria: 'Ecografía',
        titulo: 'Ecografía Ginecológica / Renal / Vesicoprostática',
        ayuno: 'Retención de orina (vejiga llena)',
        requisitos: [
            'No requiere ayuno de alimentos.',
            'Tomar 1 litro de agua 1 hora antes del estudio y NO orinar hasta finalizar.',
            'Para Ecografía Transvaginal, generalmente se realiza con vejiga vacía (confirmar con tu orden).',
        ],
    },
    {
        id: 'eco-obst',
        categoria: 'Ecografía',
        titulo: 'Ecografía Obstétrica / TN Plus / Scan Fetal',
        ayuno: 'Sin ayuno requerido',
        requisitos: [
            'No requiere ayuno. Traé ecografías previas y carnet perinatal.',
            'Para embarazo menor a 12 semanas puede requerirse retención moderada de orina.',
            'Recordá que las ecografías obstétricas especiales se coordinan con orden médica.',
        ],
    },
    {
        id: 'tac-contraste',
        categoria: 'Tomografía / RMN',
        titulo: 'Tomografía Computada (TAC) o Resonancia con Contraste',
        ayuno: '6 horas de ayuno',
        requisitos: [
            'Ayuno de 6 horas antes del estudio.',
            'Traer análisis de función renal (Creatinina / Urea) reciente si el médico lo solicitó.',
            'Avisar previamente si tenés alergia al yodo, asma severa o marcapasos/prótesis metálicas (RMN).',
            'Traer orden médica autorizada y estudios anteriores para comparación.',
        ],
    },
    {
        id: 'pap-colpo',
        categoria: 'Ginecología',
        titulo: 'Papanicolaou (PAP) y Colposcopía',
        ayuno: 'Sin ayuno · Preparación 48 hs antes',
        requisitos: [
            'No estar menstruando al momento del estudio.',
            '48 horas antes: no mantener relaciones sexuales, no usar óvulos, cremas vaginales ni duchas vaginales.',
            'Traer estudios ginecológicos previos si los tenés.',
        ],
    },
    {
        id: 'cardio-holter',
        categoria: 'Cardiología',
        titulo: 'Ergometría / Holter 24 hs / Presurometría (MAPA)',
        ayuno: 'Comida liviana 2 hs antes',
        requisitos: [
            'Asistir con ropa cómoda y calzado deportivo (para Ergometría).',
            'No aplicar cremas, aceites ni talco en el pecho antes de colocar electrodos.',
            'Para Holter/MAPA: bañarse antes de concurrir (no podrás mojarte durante las 24 hs del registro).',
        ],
    },
    {
        id: 'rx-simple',
        categoria: 'Radiología',
        titulo: 'Radiografías (Rayos X) — Sin turno previo',
        ayuno: 'Sin ayuno',
        requisitos: [
            'Se realizan por orden de llegada en Sede Central (San Luis 432 Oeste).',
            'Presentar orden médica vigente, DNI y credencial de obra social.',
            'Avisar al técnico si existe posibilidad de embarazo.',
        ],
    },
];

export default function PortalGuidePanel({ onOpenAgentChat }) {
    const [prepQuery, setPrepQuery] = useState('');
    const [openPrepId, setOpenPrepId] = useState('lab-basico');

    const filteredPreps = useMemo(() => {
        const q = prepQuery.trim().toLowerCase();
        if (!q) return PREPARACIONES;
        return PREPARACIONES.filter((p) =>
            `${p.titulo} ${p.categoria} ${p.ayuno} ${p.requisitos.join(' ')}`.toLowerCase().includes(q)
        );
    }, [prepQuery]);

    return (
        <div className="space-y-6">
            {/* Hero */}
            <div className="bg-white rounded-[24px] border border-black/[0.06] p-6 shadow-[0_2px_12px_rgba(0,0,0,0.03)] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-[#0071E3] mb-1">
                        Información Útil · Sanatorio Argentino
                    </p>
                    <h2 className="text-[22px] font-bold text-[#1D1D1F] tracking-tight">
                        Guía de Sedes, Guardia 24 hs y Estudios
                    </h2>
                    <p className="text-[13px] text-[#6E6E73] mt-1">
                        Direcciones con mapa, atención sin turno previo y requisitos de ayuno o preparación.
                    </p>
                </div>
                {onOpenAgentChat && (
                    <button
                        type="button"
                        onClick={onOpenAgentChat}
                        className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-full bg-[#0071E3] hover:bg-[#0077ED] text-white text-[13px] font-semibold transition-all shrink-0 shadow-sm"
                    >
                        <Phone className="w-4 h-4" />
                        Consultar con un Agente
                    </button>
                )}
            </div>

            {/* Guardia 24 hs + Sin Turno */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                {/* Guardia 24 hs */}
                <div className="bg-white rounded-[24px] border border-black/[0.06] p-6 shadow-[0_2px_12px_rgba(0,0,0,0.03)]">
                    <div className="flex items-center justify-between gap-2 mb-4">
                        <div className="flex items-center gap-2.5">
                            <div className="w-10 h-10 rounded-2xl bg-[#FF3B30]/10 text-[#FF3B30] flex items-center justify-center">
                                <ShieldAlert className="w-5 h-5" />
                            </div>
                            <div>
                                <h3 className="text-[16px] font-bold text-[#1D1D1F]">Guardia Médica 24 hs</h3>
                                <p className="text-[12px] text-[#6E6E73]">Sede Central · San Luis 432 Oeste</p>
                            </div>
                        </div>
                        <span className="px-2.5 py-1 rounded-full bg-[#FF3B30]/10 text-[#FF3B30] text-[11px] font-bold">
                            Abierta 24/7
                        </span>
                    </div>

                    <div className="mb-3 p-3 rounded-2xl bg-[#FFF8E6] border border-[#FFCC00]/40 flex items-start gap-2.5">
                        <Baby className="w-4 h-4 text-[#B25E00] shrink-0 mt-0.5" />
                        <p className="text-[12px] text-[#7A4100] leading-relaxed">
                            <strong>Importante sobre Pediatría:</strong> la atención pediátrica se brinda exclusivamente por{' '}
                            <strong>Guardia 24 hs</strong> por orden de llegada en Sede Central (sin turno previo).
                        </p>
                    </div>

                    <div className="space-y-2">
                        {GUARDIA_ESPECIALIDADES.map((esp) => (
                            <div
                                key={esp.nombre}
                                className={`flex items-start justify-between gap-3 px-3.5 py-2.5 rounded-2xl border ${
                                    esp.highlight
                                        ? 'bg-[#0071E3]/[0.04] border-[#0071E3]/20'
                                        : 'bg-[#F5F5F7]/70 border-black/[0.04]'
                                }`}
                            >
                                <div>
                                    <p className="text-[13px] font-semibold text-[#1D1D1F]">{esp.nombre}</p>
                                    <p className="text-[11.5px] text-[#6E6E73]">{esp.detalle}</p>
                                </div>
                                <HeartPulse className="w-4 h-4 text-[#0071E3] shrink-0 mt-0.5" />
                            </div>
                        ))}
                    </div>
                </div>

                {/* Servicios sin turno previo: Laboratorio & Rayos X */}
                <div className="bg-white rounded-[24px] border border-black/[0.06] p-6 shadow-[0_2px_12px_rgba(0,0,0,0.03)] flex flex-col justify-between gap-4">
                    <div>
                        <div className="flex items-center gap-2.5 mb-4">
                            <div className="w-10 h-10 rounded-2xl bg-[#34C759]/10 text-[#248A3D] flex items-center justify-center">
                                <FlaskConical className="w-5 h-5" />
                            </div>
                            <div>
                                <h3 className="text-[16px] font-bold text-[#1D1D1F]">Servicios sin Turno Previo</h3>
                                <p className="text-[12px] text-[#6E6E73]">Atención por orden de llegada con DNI y orden médica</p>
                            </div>
                        </div>

                        <div className="space-y-3">
                            <div className="p-4 rounded-2xl bg-[#F5F5F7]/70 border border-black/[0.04]">
                                <div className="flex items-center justify-between gap-2 mb-1.5">
                                    <span className="text-[14px] font-bold text-[#1D1D1F] flex items-center gap-2">
                                        <FlaskConical className="w-4 h-4 text-[#0071E3]" />
                                        Laboratorio de Análisis Clínicos
                                    </span>
                                    <span className="text-[11px] font-semibold text-[#248A3D] bg-[#34C759]/12 px-2 py-0.5 rounded-full">
                                        Sin turno
                                    </span>
                                </div>
                                <p className="text-[12.5px] text-[#424245] leading-relaxed">
                                    <strong>Extracciones:</strong> Lunes a Viernes de 7:00 a 10:30 hs · Sábados de 7:30 a 10:00 hs.
                                </p>
                                <p className="text-[12px] text-[#6E6E73] mt-1">
                                    Sedes: San Luis Norte (San Luis 433 Oeste) y Sede Santa Fe (Santa Fe 263 Este).
                                </p>
                            </div>

                            <div className="p-4 rounded-2xl bg-[#F5F5F7]/70 border border-black/[0.04]">
                                <div className="flex items-center justify-between gap-2 mb-1.5">
                                    <span className="text-[14px] font-bold text-[#1D1D1F] flex items-center gap-2">
                                        <Scan className="w-4 h-4 text-[#0071E3]" />
                                        Radiología (Rayos X)
                                    </span>
                                    <span className="text-[11px] font-semibold text-[#248A3D] bg-[#34C759]/12 px-2 py-0.5 rounded-full">
                                        Sin turno
                                    </span>
                                </div>
                                <p className="text-[12.5px] text-[#424245] leading-relaxed">
                                    <strong>Atención:</strong> Lunes a Viernes de 8:00 a 20:00 hs · Sábados de 8:00 a 12:00 hs (Guardia Rx 24 hs para urgencias).
                                </p>
                                <p className="text-[12px] text-[#6E6E73] mt-1">
                                    Sede Central (San Luis 432 Oeste). Traer orden médica vigente, DNI y credencial.
                                </p>
                            </div>
                        </div>
                    </div>

                    <div className="p-3.5 rounded-2xl bg-[#0071E3]/[0.05] border border-[#0071E3]/15 flex items-start gap-2.5">
                        <Info className="w-4 h-4 text-[#0071E3] shrink-0 mt-0.5" />
                        <p className="text-[12px] text-[#1D1D1F] leading-relaxed">
                            <strong>Horario del Contact Center:</strong> Lunes a Viernes de 7:30 a 21:00 hs · Sábados de 8:00 a 12:00 hs.
                        </p>
                    </div>
                </div>
            </div>

            {/* Sedes con Google Maps */}
            <div className="bg-white rounded-[24px] border border-black/[0.06] p-6 shadow-[0_2px_12px_rgba(0,0,0,0.03)]">
                <div className="flex items-center gap-2.5 mb-4">
                    <div className="w-10 h-10 rounded-2xl bg-[#0071E3]/10 text-[#0071E3] flex items-center justify-center">
                        <MapPin className="w-5 h-5" />
                    </div>
                    <div>
                        <h3 className="text-[16px] font-bold text-[#1D1D1F]">Nuestras Sedes en San Juan</h3>
                        <p className="text-[12px] text-[#6E6E73]">Tocá en "Cómo llegar" para abrir la ubicación directa en Google Maps</p>
                    </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                    {SEDES.map((s) => (
                        <div
                            key={s.id}
                            className="p-4 rounded-2xl bg-[#F5F5F7]/70 border border-black/[0.05] flex flex-col justify-between gap-3 hover:border-[#0071E3]/30 transition-colors"
                        >
                            <div>
                                <div className="flex items-center justify-between gap-2 mb-1">
                                    <h4 className="text-[14px] font-bold text-[#1D1D1F]">{s.nombre}</h4>
                                    <span
                                        className="px-2 py-0.5 rounded-full text-[10.5px] font-bold"
                                        style={{ backgroundColor: `${s.color}18`, color: s.color }}
                                    >
                                        {s.destacado}
                                    </span>
                                </div>
                                <p className="text-[13px] font-medium text-[#1D1D1F] flex items-center gap-1.5 mt-1">
                                    <MapPin className="w-3.5 h-3.5 text-[#0071E3] shrink-0" />
                                    {s.direccion}
                                </p>
                                <p className="text-[12px] text-[#6E6E73] flex items-start gap-1.5 mt-1.5 leading-relaxed">
                                    <Clock className="w-3.5 h-3.5 text-[#86868B] shrink-0 mt-0.5" />
                                    {s.horario}
                                </p>
                            </div>
                            <a
                                href={s.mapsUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-black/[0.08] text-[#0071E3] hover:bg-[#0071E3] hover:text-white text-[12.5px] font-semibold transition-all"
                            >
                                <MapPin className="w-3.5 h-3.5" />
                                Cómo llegar en Google Maps
                                <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                        </div>
                    ))}
                </div>
            </div>

            {/* Guía Buscable de Ayuno y Preparación */}
            <div className="bg-white rounded-[24px] border border-black/[0.06] p-6 shadow-[0_2px_12px_rgba(0,0,0,0.03)]">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-4">
                    <div>
                        <h3 className="text-[16px] font-bold text-[#1D1D1F]">Guía de Ayuno y Preparación de Estudios</h3>
                        <p className="text-[12px] text-[#6E6E73]">Buscá tu estudio para ver qué preparación necesitás antes de venir</p>
                    </div>
                    <div className="relative w-full sm:w-72">
                        <Search className="w-4 h-4 text-[#86868B] absolute left-3.5 top-1/2 -translate-y-1/2" />
                        <input
                            type="text"
                            value={prepQuery}
                            onChange={(e) => setPrepQuery(e.target.value)}
                            placeholder="Ej: ecografía, sangre, tomografía, PAP..."
                            className="w-full pl-9 pr-3.5 py-2 rounded-full bg-[#F5F5F7] border border-transparent focus:border-[#0071E3]/40 focus:bg-white text-[13px] text-[#1D1D1F] outline-none transition-all"
                        />
                    </div>
                </div>

                <div className="space-y-2.5">
                    {filteredPreps.length === 0 ? (
                        <div className="text-center py-8 text-[13px] text-[#86868B]">
                            No encontramos preparaciones para "{prepQuery}". Probá con otra palabra o consultale a un agente.
                        </div>
                    ) : (
                        filteredPreps.map((p) => {
                            const isOpen = openPrepId === p.id;
                            return (
                                <div
                                    key={p.id}
                                    className="rounded-2xl border border-black/[0.06] bg-[#F5F5F7]/50 overflow-hidden"
                                >
                                    <button
                                        type="button"
                                        onClick={() => setOpenPrepId(isOpen ? null : p.id)}
                                        className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-black/[0.02] transition-colors"
                                    >
                                        <div className="min-w-0">
                                            <div className="flex flex-wrap items-center gap-2 mb-0.5">
                                                <span className="px-2 py-0.5 rounded-full bg-[#0071E3]/10 text-[#0071E3] text-[10.5px] font-bold">
                                                    {p.categoria}
                                                </span>
                                                <span className="text-[11.5px] font-semibold text-[#248A3D]">
                                                    {p.ayuno}
                                                </span>
                                            </div>
                                            <p className="text-[13.5px] font-bold text-[#1D1D1F]">{p.titulo}</p>
                                        </div>
                                        {isOpen ? (
                                            <ChevronUp className="w-4 h-4 text-[#86868B] shrink-0" />
                                        ) : (
                                            <ChevronDown className="w-4 h-4 text-[#86868B] shrink-0" />
                                        )}
                                    </button>
                                    {isOpen && (
                                        <div className="px-4 pb-4 pt-1 border-t border-black/[0.05] bg-white space-y-2">
                                            {p.requisitos.map((req, idx) => (
                                                <div key={idx} className="flex items-start gap-2 text-[12.5px] text-[#424245] leading-relaxed">
                                                    <CheckCircle2 className="w-4 h-4 text-[#34C759] shrink-0 mt-0.5" />
                                                    <span>{req}</span>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            );
                        })
                    )}
                </div>
            </div>
        </div>
    );
}
