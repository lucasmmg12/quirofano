/**
 * PortalGuidePanel.jsx — Centro de Sedes, Guardia 24 hs, Laboratorio / Rayos X sin turno
 * y Guía interactiva de Ayuno y Preparación de Estudios.
 * Estética Calidad-QOAG + Apple HIG · 100% estilos nativos (sin dependencias de Tailwind).
 */
import React, { useMemo, useState } from 'react';
import {
    MapPin, Clock, ShieldAlert, FlaskConical, Scan, Search, X,
    ExternalLink, CheckCircle2, Info, Baby, HeartPulse, MessageCircle,
    ChevronDown, ChevronUp
} from 'lucide-react';

const SEDES = [
    {
        id: 'central',
        nombre: 'Sede 01 · Central y Guardia 24 hs',
        direccion: 'San Luis 432 Oeste, Capital, San Juan',
        horario: 'Guardia Médica 24 hs · Internación · Quirófanos · Diagnóstico por Imágenes',
        destacado: 'Guardia 24 hs',
        color: '#DC2626',
        bgBadge: '#FEF2F2',
        mapsUrl: 'https://www.google.com/maps/search/?api=1&query=Sanatorio+Argentino+San+Luis+432+Oeste+San+Juan',
    },
    {
        id: 'norte',
        nombre: 'Sede 02 · San Luis Norte',
        direccion: 'San Luis 433 Oeste, Capital, San Juan',
        horario: 'Lun a Vie 7:30 a 21:00 hs · Sáb 8:00 a 12:00 hs · Consultorios Externos y Laboratorio',
        destacado: 'Consultorios',
        color: '#0056A6',
        bgBadge: '#EFF6FF',
        mapsUrl: 'https://www.google.com/maps/search/?api=1&query=San+Luis+433+Oeste+San+Juan+Argentina',
    },
    {
        id: 'sur',
        nombre: 'Sede 03 · San Luis Sur',
        direccion: 'San Luis 463 Oeste, Capital, San Juan',
        horario: 'Lun a Vie 8:00 a 20:00 hs · Especialidades Médicas y Prácticas Ambulatorias',
        destacado: 'Consultorios',
        color: '#0056A6',
        bgBadge: '#EFF6FF',
        mapsUrl: 'https://www.google.com/maps/search/?api=1&query=San+Luis+463+Oeste+San+Juan+Argentina',
    },
    {
        id: 'santafe',
        nombre: 'Sede Santa Fe',
        direccion: 'Santa Fe 263 Este, Capital, San Juan',
        horario: 'Lun a Vie 8:00 a 20:00 hs · Consultorios Externos · Cardiología · Ginecología · Laboratorio',
        destacado: 'Sede Santa Fe',
        color: '#15803D',
        bgBadge: '#F0FDF4',
        mapsUrl: 'https://www.google.com/maps/search/?api=1&query=Santa+Fe+263+Este+San+Juan+Argentina',
    },
];

const GUARDIA_ESPECIALIDADES = [
    { nombre: 'Clínica Médica', detalle: 'Atención las 24 hs · Adultos' },
    { nombre: 'Pediatría', detalle: 'Atención exclusiva por Guardia 24 hs (sin turno programado)', highlight: true },
    { nombre: 'Ginecología y Obstetricia', detalle: 'Guardia activa 24 hs · Urgencias materno-fetales' },
    { nombre: 'Traumatología', detalle: 'Guardia 24 hs · Fracturas, esguinces y curaciones' },
    { nombre: 'Cardiología', detalle: 'Guardia activa 24 hs · Urgencias cardiovasculares' },
    { nombre: 'Enfermería / Suturas y Curaciones', detalle: 'Por orden de llegada en Guardia Central' },
];

const PREPARACIONES = [
    {
        id: 'lab-basico',
        categoria: 'Laboratorio',
        titulo: 'Análisis de Sangre (Rutina / Glucemia / Perfil Lipídico)',
        ayuno: '8 a 12 hs de ayuno',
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
        ayuno: '8 hs de ayuno sólido',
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
        ayuno: '6 hs de ayuno',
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
        ayuno: 'Sin ayuno · Prep. 48 hs antes',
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

const PREP_CATEGORIES = ['Todas', 'Laboratorio', 'Ecografía', 'Tomografía / RMN', 'Cardiología', 'Ginecología', 'Radiología'];

export default function PortalGuidePanel({ onOpenAgentChat }) {
    const [prepQuery, setPrepQuery] = useState('');
    const [activeCat, setActiveCat] = useState('Todas');
    const [openPrepId, setOpenPrepId] = useState('lab-basico');

    const filteredPreps = useMemo(() => {
        const q = prepQuery.trim().toLowerCase();
        return PREPARACIONES.filter((p) => {
            if (activeCat !== 'Todas' && p.categoria !== activeCat) return false;
            if (!q) return true;
            return `${p.titulo} ${p.categoria} ${p.ayuno} ${p.requisitos.join(' ')}`.toLowerCase().includes(q);
        });
    }, [prepQuery, activeCat]);

    const scrollToSection = (id) => {
        const el = document.getElementById(id);
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };

    return (
        <div className="pg-root">
            <style>{`
                .pg-root {
                    display: flex;
                    flex-direction: column;
                    gap: 18px;
                    padding-bottom: 96px;
                    font-family: -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif;
                    color: #0F172A;
                }
                .pg-card {
                    background: #FFFFFF;
                    border: 1px solid #E2E8F0;
                    border-radius: 20px;
                    padding: 20px;
                    box-shadow: 0 2px 12px rgba(15, 23, 42, 0.04);
                }
                .pg-hero {
                    background: linear-gradient(135deg, #002B5B 0%, #004E92 60%, #0066B3 100%);
                    color: #FFFFFF;
                    border: none;
                    border-radius: 22px;
                    padding: 22px;
                    box-shadow: 0 10px 28px rgba(0, 43, 91, 0.16);
                    display: flex;
                    flex-direction: column;
                    gap: 16px;
                }
                .pg-hero-top {
                    display: flex;
                    flex-direction: column;
                    gap: 14px;
                }
                .pg-quick-nav {
                    display: flex;
                    flex-wrap: wrap;
                    gap: 8px;
                }
                .pg-quick-pill {
                    display: inline-flex;
                    align-items: center;
                    gap: 6px;
                    padding: 7px 12px;
                    border-radius: 999px;
                    border: 1px solid rgba(255, 255, 255, 0.24);
                    background: rgba(255, 255, 255, 0.12);
                    color: #FFFFFF;
                    font-size: 12px;
                    font-weight: 600;
                    cursor: pointer;
                    transition: background 0.15s ease, transform 0.15s ease;
                }
                .pg-quick-pill:hover {
                    background: rgba(255, 255, 255, 0.22);
                    transform: translateY(-1px);
                }
                .pg-two-col {
                    display: grid;
                    grid-template-columns: 1fr;
                    gap: 18px;
                }
                .pg-sedes-grid {
                    display: grid;
                    grid-template-columns: 1fr;
                    gap: 14px;
                }
                .pg-sede-card {
                    background: #F8FAFC;
                    border: 1px solid #E2E8F0;
                    border-radius: 16px;
                    padding: 16px;
                    display: flex;
                    flex-direction: column;
                    justify-content: space-between;
                    gap: 14px;
                    transition: border-color 0.15s ease, box-shadow 0.15s ease;
                }
                .pg-sede-card:hover {
                    border-color: #93C5FD;
                    box-shadow: 0 4px 14px rgba(0, 86, 166, 0.08);
                }
                .pg-maps-btn {
                    display: inline-flex;
                    align-items: center;
                    justify-content: center;
                    gap: 7px;
                    width: 100%;
                    padding: 10px 14px;
                    border-radius: 12px;
                    background: #FFFFFF;
                    border: 1px solid #CBD5E1;
                    color: #0056A6;
                    font-size: 13px;
                    font-weight: 700;
                    text-decoration: none;
                    box-sizing: border-box;
                    transition: all 0.15s ease;
                }
                .pg-maps-btn:hover {
                    background: #0056A6;
                    border-color: #0056A6;
                    color: #FFFFFF;
                }
                .pg-prep-header {
                    display: flex;
                    flex-direction: column;
                    gap: 12px;
                    margin-bottom: 14px;
                }
                .pg-search-wrap {
                    position: relative;
                    width: 100%;
                }
                .pg-search-input {
                    width: 100%;
                    box-sizing: border-box;
                    padding: 10px 36px 10px 38px;
                    border-radius: 999px;
                    border: 1px solid #CBD5E1;
                    background: #F8FAFC;
                    font-size: 13.5px;
                    color: #0F172A;
                    outline: none;
                    transition: border-color 0.15s ease, background 0.15s ease, box-shadow 0.15s ease;
                }
                .pg-search-input:focus {
                    background: #FFFFFF;
                    border-color: #0056A6;
                    box-shadow: 0 0 0 3px rgba(0, 86, 166, 0.12);
                }
                .pg-cat-row {
                    display: flex;
                    gap: 6px;
                    overflow-x: auto;
                    padding-bottom: 4px;
                    margin-bottom: 14px;
                    scrollbar-width: none;
                }
                .pg-cat-row::-webkit-scrollbar {
                    display: none;
                }
                .pg-cat-chip {
                    flex-shrink: 0;
                    padding: 6px 12px;
                    border-radius: 999px;
                    font-size: 12px;
                    font-weight: 600;
                    border: 1px solid #E2E8F0;
                    background: #F8FAFC;
                    color: #475569;
                    cursor: pointer;
                    transition: all 0.15s ease;
                }
                .pg-cat-chip.active {
                    background: #003B73;
                    border-color: #003B73;
                    color: #FFFFFF;
                }
                .pg-acc-item {
                    border: 1px solid #E2E8F0;
                    border-radius: 16px;
                    background: #F8FAFC;
                    overflow: hidden;
                    transition: border-color 0.15s ease;
                }
                .pg-acc-item.open {
                    border-color: #93C5FD;
                    background: #FFFFFF;
                }
                .pg-acc-btn {
                    width: 100%;
                    padding: 14px 16px;
                    display: flex;
                    align-items: center;
                    justify-content: space-between;
                    gap: 12px;
                    text-align: left;
                    background: transparent;
                    border: none;
                    cursor: pointer;
                }
                @media (min-width: 720px) {
                    .pg-hero-top {
                        flex-direction: row;
                        align-items: center;
                        justify-content: space-between;
                    }
                    .pg-sedes-grid {
                        grid-template-columns: repeat(2, minmax(0, 1fr));
                    }
                    .pg-prep-header {
                        flex-direction: row;
                        align-items: center;
                        justify-content: space-between;
                    }
                    .pg-search-wrap {
                        width: 300px;
                        flex-shrink: 0;
                    }
                }
                @media (min-width: 960px) {
                    .pg-two-col {
                        grid-template-columns: repeat(2, minmax(0, 1fr));
                    }
                }
            `}</style>

            {/* Hero */}
            <div className="pg-hero">
                <div className="pg-hero-top">
                    <div>
                        <p style={{
                            margin: 0,
                            fontSize: '11px',
                            fontWeight: 700,
                            letterSpacing: '0.08em',
                            textTransform: 'uppercase',
                            color: '#BAE6FD',
                        }}>
                            Información Útil · Sanatorio Argentino
                        </p>
                        <h2 style={{
                            margin: '4px 0 6px',
                            fontSize: '21px',
                            fontWeight: 800,
                            letterSpacing: '-0.02em',
                            color: '#FFFFFF',
                            lineHeight: 1.2,
                        }}>
                            Guía de Sedes, Guardia 24 hs y Estudios
                        </h2>
                        <p style={{
                            margin: 0,
                            fontSize: '13.5px',
                            color: 'rgba(255,255,255,0.85)',
                            lineHeight: 1.45,
                        }}>
                            Direcciones con mapa, atención sin turno previo y requisitos de ayuno o preparación.
                        </p>
                    </div>

                    {onOpenAgentChat && (
                        <button
                            type="button"
                            onClick={onOpenAgentChat}
                            style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                gap: '8px',
                                padding: '11px 18px',
                                borderRadius: '999px',
                                border: 'none',
                                background: '#FFFFFF',
                                color: '#003B73',
                                fontSize: '13px',
                                fontWeight: 700,
                                cursor: 'pointer',
                                flexShrink: 0,
                                boxShadow: '0 4px 12px rgba(0,0,0,0.12)',
                            }}
                        >
                            <MessageCircle size={16} />
                            Consultar con un Agente
                        </button>
                    )}
                </div>

                {/* Accesos rápidos */}
                <div className="pg-quick-nav">
                    <button type="button" className="pg-quick-pill" onClick={() => scrollToSection('pg-guardia')}>
                        <ShieldAlert size={13} /> Guardia 24 hs
                    </button>
                    <button type="button" className="pg-quick-pill" onClick={() => scrollToSection('pg-sinturno')}>
                        <FlaskConical size={13} /> Sin Turno Previo
                    </button>
                    <button type="button" className="pg-quick-pill" onClick={() => scrollToSection('pg-sedes')}>
                        <MapPin size={13} /> Nuestras Sedes
                    </button>
                    <button type="button" className="pg-quick-pill" onClick={() => scrollToSection('pg-preparaciones')}>
                        <Search size={13} /> Ayuno y Preparación
                    </button>
                </div>
            </div>

            {/* Guardia 24 hs + Sin Turno */}
            <div className="pg-two-col">
                {/* Guardia 24 hs */}
                <section id="pg-guardia" className="pg-card">
                    <div style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '12px',
                        marginBottom: '14px',
                    }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
                            <div style={{
                                width: '42px',
                                height: '42px',
                                borderRadius: '14px',
                                background: '#FEF2F2',
                                color: '#DC2626',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                flexShrink: 0,
                            }}>
                                <ShieldAlert size={20} />
                            </div>
                            <div style={{ minWidth: 0 }}>
                                <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 800, color: '#0F172A' }}>
                                    Guardia Médica 24 hs
                                </h3>
                                <p style={{ margin: '2px 0 0', fontSize: '12.5px', color: '#64748B' }}>
                                    Sede Central · San Luis 432 Oeste
                                </p>
                            </div>
                        </div>
                        <span style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '5px',
                            padding: '5px 10px',
                            borderRadius: '999px',
                            background: '#FEF2F2',
                            border: '1px solid #FECACA',
                            color: '#DC2626',
                            fontSize: '11px',
                            fontWeight: 700,
                            flexShrink: 0,
                        }}>
                            <span style={{
                                width: '6px',
                                height: '6px',
                                borderRadius: '50%',
                                background: '#DC2626',
                            }} />
                            Abierta 24/7
                        </span>
                    </div>

                    {/* Aviso Pediatría */}
                    <div style={{
                        marginBottom: '14px',
                        padding: '12px 14px',
                        borderRadius: '14px',
                        background: '#FFFBEB',
                        border: '1px solid #FDE68A',
                        display: 'flex',
                        alignItems: 'flex-start',
                        gap: '10px',
                    }}>
                        <Baby size={18} color="#B45309" style={{ flexShrink: 0, marginTop: '1px' }} />
                        <p style={{ margin: 0, fontSize: '12.5px', color: '#78350F', lineHeight: 1.45 }}>
                            <strong>Importante sobre Pediatría:</strong> la atención pediátrica se brinda exclusivamente por{' '}
                            <strong>Guardia 24 hs</strong> por orden de llegada en Sede Central (sin turno previo).
                        </p>
                    </div>

                    {/* Especialidades de Guardia */}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                        {GUARDIA_ESPECIALIDADES.map((esp) => (
                            <div
                                key={esp.nombre}
                                style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'space-between',
                                    gap: '12px',
                                    padding: '11px 14px',
                                    borderRadius: '14px',
                                    background: esp.highlight ? '#EFF6FF' : '#F8FAFC',
                                    border: esp.highlight ? '1px solid #BFDBFE' : '1px solid #E2E8F0',
                                }}
                            >
                                <div style={{ minWidth: 0 }}>
                                    <p style={{ margin: 0, fontSize: '13.5px', fontWeight: 700, color: '#0F172A' }}>
                                        {esp.nombre}
                                    </p>
                                    <p style={{ margin: '2px 0 0', fontSize: '12px', color: '#64748B', lineHeight: 1.35 }}>
                                        {esp.detalle}
                                    </p>
                                </div>
                                <div style={{
                                    width: '30px',
                                    height: '30px',
                                    borderRadius: '10px',
                                    background: esp.highlight ? '#DBEAFE' : '#FFFFFF',
                                    border: '1px solid #E2E8F0',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    flexShrink: 0,
                                }}>
                                    <HeartPulse size={15} color="#0056A6" />
                                </div>
                            </div>
                        ))}
                    </div>
                </section>

                {/* Servicios sin turno previo: Laboratorio & Rayos X */}
                <section
                    id="pg-sinturno"
                    className="pg-card"
                    style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: '16px' }}
                >
                    <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '16px' }}>
                            <div style={{
                                width: '42px',
                                height: '42px',
                                borderRadius: '14px',
                                background: '#F0FDF4',
                                color: '#15803D',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                flexShrink: 0,
                            }}>
                                <FlaskConical size={20} />
                            </div>
                            <div>
                                <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 800, color: '#0F172A' }}>
                                    Servicios sin Turno Previo
                                </h3>
                                <p style={{ margin: '2px 0 0', fontSize: '12.5px', color: '#64748B' }}>
                                    Atención por orden de llegada con DNI y orden médica
                                </p>
                            </div>
                        </div>

                        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                            {/* Laboratorio */}
                            <div style={{
                                padding: '16px',
                                borderRadius: '16px',
                                background: '#F8FAFC',
                                border: '1px solid #E2E8F0',
                            }}>
                                <div style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'space-between',
                                    gap: '8px',
                                    marginBottom: '8px',
                                    flexWrap: 'wrap',
                                }}>
                                    <span style={{
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: '8px',
                                        fontSize: '14px',
                                        fontWeight: 700,
                                        color: '#0F172A',
                                    }}>
                                        <FlaskConical size={16} color="#0056A6" />
                                        Laboratorio de Análisis Clínicos
                                    </span>
                                    <span style={{
                                        padding: '3px 10px',
                                        borderRadius: '999px',
                                        background: '#DCFCE7',
                                        color: '#15803D',
                                        fontSize: '11px',
                                        fontWeight: 700,
                                    }}>
                                        Sin turno
                                    </span>
                                </div>
                                <p style={{ margin: 0, fontSize: '13px', color: '#334155', lineHeight: 1.5 }}>
                                    <strong>Extracciones:</strong> Lunes a Viernes de 7:00 a 10:30 hs · Sábados de 7:30 a 10:00 hs.
                                </p>
                                <p style={{ margin: '6px 0 0', fontSize: '12px', color: '#64748B', lineHeight: 1.4 }}>
                                    Sedes: San Luis Norte (San Luis 433 Oeste) y Sede Santa Fe (Santa Fe 263 Este).
                                </p>
                            </div>

                            {/* Rayos X */}
                            <div style={{
                                padding: '16px',
                                borderRadius: '16px',
                                background: '#F8FAFC',
                                border: '1px solid #E2E8F0',
                            }}>
                                <div style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'space-between',
                                    gap: '8px',
                                    marginBottom: '8px',
                                    flexWrap: 'wrap',
                                }}>
                                    <span style={{
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: '8px',
                                        fontSize: '14px',
                                        fontWeight: 700,
                                        color: '#0F172A',
                                    }}>
                                        <Scan size={16} color="#0056A6" />
                                        Radiología (Rayos X)
                                    </span>
                                    <span style={{
                                        padding: '3px 10px',
                                        borderRadius: '999px',
                                        background: '#DCFCE7',
                                        color: '#15803D',
                                        fontSize: '11px',
                                        fontWeight: 700,
                                    }}>
                                        Sin turno
                                    </span>
                                </div>
                                <p style={{ margin: 0, fontSize: '13px', color: '#334155', lineHeight: 1.5 }}>
                                    <strong>Atención:</strong> Lunes a Viernes de 8:00 a 20:00 hs · Sábados de 8:00 a 12:00 hs (Guardia Rx 24 hs para urgencias).
                                </p>
                                <p style={{ margin: '6px 0 0', fontSize: '12px', color: '#64748B', lineHeight: 1.4 }}>
                                    Sede Central (San Luis 432 Oeste). Traer orden médica vigente, DNI y credencial.
                                </p>
                            </div>
                        </div>
                    </div>

                    {/* Horario Contact Center */}
                    <div style={{
                        padding: '13px 14px',
                        borderRadius: '14px',
                        background: '#EFF6FF',
                        border: '1px solid #BFDBFE',
                        display: 'flex',
                        alignItems: 'flex-start',
                        gap: '10px',
                    }}>
                        <Info size={17} color="#0056A6" style={{ flexShrink: 0, marginTop: '1px' }} />
                        <p style={{ margin: 0, fontSize: '12.5px', color: '#1E3A8A', lineHeight: 1.45 }}>
                            <strong>Horario del Contact Center:</strong> Lunes a Viernes de 7:30 a 21:00 hs · Sábados de 8:00 a 12:00 hs.
                        </p>
                    </div>
                </section>
            </div>

            {/* Sedes con Google Maps */}
            <section id="pg-sedes" className="pg-card">
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '16px' }}>
                    <div style={{
                        width: '42px',
                        height: '42px',
                        borderRadius: '14px',
                        background: '#EFF6FF',
                        color: '#0056A6',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                    }}>
                        <MapPin size={20} />
                    </div>
                    <div>
                        <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 800, color: '#0F172A' }}>
                            Nuestras Sedes en San Juan
                        </h3>
                        <p style={{ margin: '2px 0 0', fontSize: '12.5px', color: '#64748B' }}>
                            Tocá en "Cómo llegar" para abrir la ubicación directa en Google Maps
                        </p>
                    </div>
                </div>

                <div className="pg-sedes-grid">
                    {SEDES.map((s) => (
                        <div key={s.id} className="pg-sede-card">
                            <div>
                                <div style={{
                                    display: 'flex',
                                    alignItems: 'flex-start',
                                    justifyContent: 'space-between',
                                    gap: '8px',
                                    marginBottom: '8px',
                                }}>
                                    <h4 style={{ margin: 0, fontSize: '14.5px', fontWeight: 800, color: '#0F172A', lineHeight: 1.3 }}>
                                        {s.nombre}
                                    </h4>
                                    <span style={{
                                        padding: '3px 9px',
                                        borderRadius: '999px',
                                        fontSize: '11px',
                                        fontWeight: 700,
                                        backgroundColor: s.bgBadge,
                                        color: s.color,
                                        flexShrink: 0,
                                    }}>
                                        {s.destacado}
                                    </span>
                                </div>
                                <p style={{
                                    margin: '6px 0 0',
                                    fontSize: '13px',
                                    fontWeight: 600,
                                    color: '#1E293B',
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: '6px',
                                }}>
                                    <MapPin size={14} color="#0056A6" style={{ flexShrink: 0 }} />
                                    {s.direccion}
                                </p>
                                <p style={{
                                    margin: '6px 0 0',
                                    fontSize: '12px',
                                    color: '#64748B',
                                    display: 'flex',
                                    alignItems: 'flex-start',
                                    gap: '6px',
                                    lineHeight: 1.45,
                                }}>
                                    <Clock size={14} color="#94A3B8" style={{ flexShrink: 0, marginTop: '2px' }} />
                                    <span>{s.horario}</span>
                                </p>
                            </div>

                            <a
                                href={s.mapsUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="pg-maps-btn"
                            >
                                <MapPin size={14} />
                                Cómo llegar en Google Maps
                                <ExternalLink size={13} />
                            </a>
                        </div>
                    ))}
                </div>
            </section>

            {/* Guía Buscable de Ayuno y Preparación */}
            <section id="pg-preparaciones" className="pg-card">
                <div className="pg-prep-header">
                    <div>
                        <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 800, color: '#0F172A' }}>
                            Guía de Ayuno y Preparación de Estudios
                        </h3>
                        <p style={{ margin: '3px 0 0', fontSize: '12.5px', color: '#64748B' }}>
                            Buscá tu estudio para ver qué preparación necesitás antes de venir
                        </p>
                    </div>

                    <div className="pg-search-wrap">
                        <Search
                            size={15}
                            color="#94A3B8"
                            style={{ position: 'absolute', left: '14px', top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }}
                        />
                        <input
                            type="text"
                            value={prepQuery}
                            onChange={(e) => setPrepQuery(e.target.value)}
                            placeholder="Ej: ecografía, sangre, TAC, PAP..."
                            className="pg-search-input"
                        />
                        {prepQuery && (
                            <button
                                type="button"
                                onClick={() => setPrepQuery('')}
                                aria-label="Limpiar búsqueda"
                                style={{
                                    position: 'absolute',
                                    right: '10px',
                                    top: '50%',
                                    transform: 'translateY(-50%)',
                                    background: '#E2E8F0',
                                    border: 'none',
                                    borderRadius: '50%',
                                    width: '20px',
                                    height: '20px',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    cursor: 'pointer',
                                    color: '#475569',
                                }}
                            >
                                <X size={12} />
                            </button>
                        )}
                    </div>
                </div>

                {/* Filtros por categoría */}
                <div className="pg-cat-row">
                    {PREP_CATEGORIES.map((cat) => (
                        <button
                            key={cat}
                            type="button"
                            onClick={() => setActiveCat(cat)}
                            className={`pg-cat-chip${activeCat === cat ? ' active' : ''}`}
                        >
                            {cat}
                        </button>
                    ))}
                </div>

                {/* Lista de acordeones */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    {filteredPreps.length === 0 ? (
                        <div style={{
                            textAlign: 'center',
                            padding: '28px 16px',
                            fontSize: '13px',
                            color: '#64748B',
                            background: '#F8FAFC',
                            borderRadius: '14px',
                            border: '1px dashed #CBD5E1',
                        }}>
                            No encontramos preparaciones para "<strong>{prepQuery}</strong>". Probá con otra palabra o consultale a un agente.
                        </div>
                    ) : (
                        filteredPreps.map((p) => {
                            const isOpen = openPrepId === p.id;
                            return (
                                <div key={p.id} className={`pg-acc-item${isOpen ? ' open' : ''}`}>
                                    <button
                                        type="button"
                                        onClick={() => setOpenPrepId(isOpen ? null : p.id)}
                                        className="pg-acc-btn"
                                    >
                                        <div style={{ minWidth: 0 }}>
                                            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '7px', marginBottom: '5px' }}>
                                                <span style={{
                                                    padding: '2px 9px',
                                                    borderRadius: '999px',
                                                    background: '#EFF6FF',
                                                    color: '#0056A6',
                                                    fontSize: '11px',
                                                    fontWeight: 700,
                                                }}>
                                                    {p.categoria}
                                                </span>
                                                <span style={{
                                                    padding: '2px 9px',
                                                    borderRadius: '999px',
                                                    background: '#F0FDF4',
                                                    color: '#15803D',
                                                    fontSize: '11px',
                                                    fontWeight: 700,
                                                }}>
                                                    {p.ayuno}
                                                </span>
                                            </div>
                                            <p style={{ margin: 0, fontSize: '14px', fontWeight: 700, color: '#0F172A', lineHeight: 1.3 }}>
                                                {p.titulo}
                                            </p>
                                        </div>
                                        <div style={{
                                            width: '28px',
                                            height: '28px',
                                            borderRadius: '50%',
                                            background: isOpen ? '#EFF6FF' : '#FFFFFF',
                                            border: '1px solid #E2E8F0',
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            flexShrink: 0,
                                            color: isOpen ? '#0056A6' : '#64748B',
                                        }}>
                                            {isOpen ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                                        </div>
                                    </button>

                                    {isOpen && (
                                        <div style={{
                                            padding: '12px 16px 16px',
                                            borderTop: '1px solid #F1F5F9',
                                            background: '#FFFFFF',
                                            display: 'flex',
                                            flexDirection: 'column',
                                            gap: '9px',
                                        }}>
                                            {p.requisitos.map((req, idx) => (
                                                <div
                                                    key={idx}
                                                    style={{
                                                        display: 'flex',
                                                        alignItems: 'flex-start',
                                                        gap: '9px',
                                                        fontSize: '13px',
                                                        color: '#334155',
                                                        lineHeight: 1.45,
                                                    }}
                                                >
                                                    <CheckCircle2 size={16} color="#16A34A" style={{ flexShrink: 0, marginTop: '2px' }} />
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
            </section>
        </div>
    );
}
