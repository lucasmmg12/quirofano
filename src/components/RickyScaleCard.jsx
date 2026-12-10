import { useState, useMemo } from 'react';
import { Sparkles, RefreshCw, X, CheckCircle2, Quote } from 'lucide-react';

export const RICKY_USERS = ['frojo', 'lmarinero'];

export const isRickyEnabledUser = (user) =>
    RICKY_USERS.includes((user?.usuario || '').toLowerCase().trim());

// 20 frases exactas contenidas entre « »
const RICKY_QUOTES = [
    '¡Maaiaaamiiii!',
    '¡Mamá, sacá la mano de ahí, carajo! ¡Cortaste toda la loooz!',
    'Acabás de cortar la electricidad porque metiste el "cutucuchillo", te podés quedar electrificada, loca.',
    '¡Basta, chicos!',
    'Yo no manejo el rating, yo manejo un Rolls-Royce.',
    'El tren Fort pasa una sola vez en la vida.',
    'Este tren no para, este tren sigue... Te subís y la pasás genial.',
    'Yendo o llendo... es igual porque voy arriba de mi Rolls-Royce. Así que a llorar al campito.',
    'Bueno, me voy fuera del Twitter porque parece que se conectaron todos los pelotudos juntos. Hablen entre ustedes a ver si llegan a un acuerdo.',
    'Es asqueroso cómo esta gente se sientan para hablar de mí.',
    'Llegamos la semana pasada y estaba lloviendo tremendamente. Pero llega Ricardo Fort y sale el sol, chicos.',
    'Siempre a las corridas yo... sin un segundo de paz.',
    'Me siento un animal en el zoológico, boludo.',
    'Nunca quise ser mediático, sí artista.',
    'Quiero que me quieran por lo que soy... un artista.',
    'Este país no perdona a quienes tenemos éxito.',
    'El secreto es la Ley de Atracción. Yo todo lo que quiero lo imagino como que va a pasar.',
    'Soy evitista.',
    'El mejor presidente de nuestra historia.',
    'Un periodista de segunda selección que vive contando intimidades ajenas.',
];

// Todas las fotos de Ricardo Fort en formato WebP optimizado
const RICKY_LEVELS = [
    {
        id: 'miami',
        nivel: 'Nivel 1',
        titulo: 'Modo Miami',
        subtitulo: 'Imparable y con sol',
        img: '/ricardo-fort-miami.webp',
        pos: 'center 20%',
        quoteIndices: [0, 10, 4, 16],
    },
    {
        id: 'comandante',
        nivel: 'Nivel 2',
        titulo: 'En Rolls-Royce',
        subtitulo: 'Todo bajo control',
        img: '/ricardo-fort-1.webp',
        pos: 'center 15%',
        quoteIndices: [4, 5, 6, 7, 15],
    },
    {
        id: 'asistente',
        nivel: 'Nivel 3',
        titulo: 'Artista en acción',
        subtitulo: 'A las corridas, pero divino',
        img: '/ricardo-fort-asistente.webp',
        pos: 'center 18%',
        quoteIndices: [11, 13, 14, 17, 18],
    },
    {
        id: 'basta',
        nivel: 'Nivel 4',
        titulo: '¡Basta, chicos!',
        subtitulo: 'Paciencia en reserva',
        img: '/ricardo-fort-2.webp',
        pos: 'center 15%',
        quoteIndices: [3, 9, 19, 12],
    },
    {
        id: 'cutucuchillo',
        nivel: 'Nivel 5',
        titulo: 'Al borde del colapso',
        subtitulo: 'Mirando el cutucuchillo',
        img: '/ricardo-fort-3.webp',
        pos: 'center 20%',
        quoteIndices: [2, 8, 12, 19],
    },
    {
        id: 'loooz',
        nivel: 'Nivel 6',
        titulo: 'Sin la loooz',
        subtitulo: 'Necesito café urgente',
        img: '/ricardo-fort-4.webp',
        pos: 'center 15%',
        quoteIndices: [1, 2, 8, 3],
    },
];

export default function RickyScaleCard({ currentUser }) {
    const todayKey = useMemo(() => {
        const d = new Date();
        const ymd = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        const u = (currentUser?.usuario || 'user').toLowerCase().trim();
        return `admqui_ricky_scale_${u}_${ymd}`;
    }, [currentUser?.usuario]);

    const [selectedLevelId, setSelectedLevelId] = useState(() => {
        try {
            const saved = JSON.parse(localStorage.getItem(todayKey) || 'null');
            return saved?.levelId || null;
        } catch {
            return null;
        }
    });

    const [activeQuoteIdx, setActiveQuoteIdx] = useState(() => {
        try {
            const saved = JSON.parse(localStorage.getItem(todayKey) || 'null');
            return typeof saved?.quoteIdx === 'number' ? saved.quoteIdx : null;
        } catch {
            return null;
        }
    });

    const [modalOpen, setModalOpen] = useState(false);

    if (!isRickyEnabledUser(currentUser)) return null;

    const selectedLevel = RICKY_LEVELS.find(l => l.id === selectedLevelId) || null;
    const activeQuote = activeQuoteIdx !== null ? RICKY_QUOTES[activeQuoteIdx] : null;

    const persistChoice = (levelId, quoteIdx) => {
        try {
            localStorage.setItem(todayKey, JSON.stringify({ levelId, quoteIdx }));
        } catch { /* ignore */ }
    };

    const handleSelectLevel = (level) => {
        const pool = level.quoteIndices;
        // Elegir una frase temática distinta a la actual si es posible
        const candidates = pool.filter(i => i !== activeQuoteIdx);
        const pickPool = candidates.length > 0 ? candidates : pool;
        const nextIdx = pickPool[Math.floor(Math.random() * pickPool.length)];
        setSelectedLevelId(level.id);
        setActiveQuoteIdx(nextIdx);
        persistChoice(level.id, nextIdx);
        setModalOpen(true);
    };

    const handleNextQuote = () => {
        const nextIdx = activeQuoteIdx === null
            ? Math.floor(Math.random() * RICKY_QUOTES.length)
            : (activeQuoteIdx + 1) % RICKY_QUOTES.length;
        setActiveQuoteIdx(nextIdx);
        if (selectedLevelId) persistChoice(selectedLevelId, nextIdx);
    };

    return (
        <>
            <div style={{
                background: '#FFFFFF',
                borderRadius: '16px',
                border: '1.5px solid #BFDBFE',
                padding: '18px 20px',
                marginBottom: '18px',
                boxShadow: '0 4px 16px rgba(30, 58, 138, 0.06)',
            }}>
                {/* Encabezado limpio y clínico */}
                <div style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: '10px',
                    marginBottom: '14px',
                    paddingBottom: '12px',
                    borderBottom: '1px solid #F1F5F9',
                }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <div style={{
                            width: '36px', height: '36px', borderRadius: '10px',
                            background: '#EFF6FF', border: '1px solid #BFDBFE',
                            display: 'flex', alignItems: 'center', justifyContent: 'center',
                            overflow: 'hidden', flexShrink: 0,
                        }}>
                            <img
                                src="/ricardo-fort-asistente.webp"
                                alt="Ricky"
                                style={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: 'center top' }}
                            />
                        </div>
                        <div>
                            <div style={{ fontSize: '0.95rem', fontWeight: 800, color: '#0F172A', display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                <span>En la escala de Ricky Fort, ¿cómo te sentís hoy?</span>
                                <span style={{
                                    fontSize: '0.67rem', fontWeight: 700, padding: '2px 8px',
                                    borderRadius: '999px', background: '#EFF6FF', color: '#1E40AF',
                                    border: '1px solid #BFDBFE',
                                }}>
                                    Chequeo Diario del Comandante
                                </span>
                            </div>
                            <div style={{ fontSize: '0.74rem', color: '#64748B', fontWeight: 500, marginTop: '2px' }}>
                                Elegí el Ricky que mejor representa tu jornada para desbloquear tu frase oficial del día
                            </div>
                        </div>
                    </div>

                    {selectedLevel && activeQuote && (
                        <button
                            type="button"
                            onClick={() => setModalOpen(true)}
                            style={{
                                display: 'inline-flex', alignItems: 'center', gap: '6px',
                                padding: '6px 12px', borderRadius: '8px',
                                border: '1px solid #BFDBFE', background: '#EFF6FF',
                                color: '#1E40AF', fontSize: '0.74rem', fontWeight: 700,
                                cursor: 'pointer',
                            }}
                        >
                            <Sparkles size={13} /> Ver mi frase del día
                        </button>
                    )}
                </div>

                {/* Grilla de las 6 opciones de la escala */}
                <div style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(145px, 1fr))',
                    gap: '12px',
                }}>
                    {RICKY_LEVELS.map((lvl) => {
                        const isSelected = selectedLevelId === lvl.id;
                        return (
                            <button
                                key={lvl.id}
                                type="button"
                                onClick={() => handleSelectLevel(lvl)}
                                style={{
                                    display: 'flex',
                                    flexDirection: 'column',
                                    alignItems: 'stretch',
                                    padding: '8px',
                                    borderRadius: '12px',
                                    background: isSelected ? '#EFF6FF' : '#F8FAFC',
                                    border: isSelected ? '2px solid #2563EB' : '1px solid #E2E8F0',
                                    boxShadow: isSelected
                                        ? '0 6px 16px rgba(37, 99, 235, 0.16)'
                                        : '0 1px 3px rgba(15, 23, 42, 0.04)',
                                    cursor: 'pointer',
                                    textAlign: 'left',
                                    transition: 'all 0.16s ease',
                                    position: 'relative',
                                }}
                                onMouseEnter={(e) => {
                                    if (!isSelected) {
                                        e.currentTarget.style.borderColor = '#93C5FD';
                                        e.currentTarget.style.background = '#FFFFFF';
                                        e.currentTarget.style.transform = 'translateY(-2px)';
                                    }
                                }}
                                onMouseLeave={(e) => {
                                    if (!isSelected) {
                                        e.currentTarget.style.borderColor = '#E2E8F0';
                                        e.currentTarget.style.background = '#F8FAFC';
                                        e.currentTarget.style.transform = 'translateY(0)';
                                    }
                                }}
                            >
                                <div style={{
                                    position: 'relative',
                                    width: '100%',
                                    aspectRatio: '4 / 3',
                                    borderRadius: '8px',
                                    overflow: 'hidden',
                                    background: '#E2E8F0',
                                    marginBottom: '8px',
                                }}>
                                    <img
                                        src={lvl.img}
                                        alt={lvl.titulo}
                                        loading="lazy"
                                        style={{
                                            width: '100%',
                                            height: '100%',
                                            objectFit: 'cover',
                                            objectPosition: lvl.pos,
                                            display: 'block',
                                        }}
                                    />
                                    <span style={{
                                        position: 'absolute', top: '6px', left: '6px',
                                        fontSize: '0.62rem', fontWeight: 800,
                                        padding: '2px 7px', borderRadius: '999px',
                                        background: 'rgba(15, 23, 42, 0.72)', color: '#FFFFFF',
                                        backdropFilter: 'blur(4px)',
                                    }}>
                                        {lvl.nivel}
                                    </span>
                                    {isSelected && (
                                        <span style={{
                                            position: 'absolute', top: '6px', right: '6px',
                                            width: '20px', height: '20px', borderRadius: '50%',
                                            background: '#2563EB', color: '#FFFFFF',
                                            display: 'flex', alignItems: 'center', justifyContent: 'center',
                                            boxShadow: '0 2px 6px rgba(37, 99, 235, 0.4)',
                                        }}>
                                            <CheckCircle2 size={13} />
                                        </span>
                                    )}
                                </div>
                                <div style={{ fontSize: '0.8rem', fontWeight: 800, color: isSelected ? '#1E3A8A' : '#0F172A', lineHeight: 1.2 }}>
                                    {lvl.titulo}
                                </div>
                                <div style={{ fontSize: '0.69rem', color: '#64748B', fontWeight: 500, marginTop: '2px' }}>
                                    {lvl.subtitulo}
                                </div>
                            </button>
                        );
                    })}
                </div>

                {/* Frase activa embebida de forma discreta si ya eligió hoy */}
                {selectedLevel && activeQuote && (
                    <div style={{
                        marginTop: '14px',
                        padding: '11px 14px',
                        borderRadius: '10px',
                        background: '#F8FAFC',
                        border: '1px solid #DBEAFE',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '12px',
                        flexWrap: 'wrap',
                    }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flex: '1 1 260px', minWidth: 0 }}>
                            <Quote size={16} color="#2563EB" style={{ flexShrink: 0 }} />
                            <div style={{ fontSize: '0.82rem', color: '#1E293B', fontWeight: 600, lineHeight: 1.4 }}>
                                <span style={{ color: '#1E40AF', fontWeight: 800 }}>Frase del día: </span>
                                «{activeQuote}»
                            </div>
                        </div>
                        <button
                            type="button"
                            onClick={handleNextQuote}
                            style={{
                                display: 'inline-flex', alignItems: 'center', gap: '5px',
                                padding: '5px 10px', borderRadius: '8px',
                                border: '1px solid #CBD5E1', background: '#FFFFFF',
                                color: '#334155', fontSize: '0.72rem', fontWeight: 700,
                                cursor: 'pointer', flexShrink: 0,
                            }}
                        >
                            <RefreshCw size={12} /> Otra frase
                        </button>
                    </div>
                )}
            </div>

            {/* Modal limpio y elegante con la frase del día */}
            {modalOpen && selectedLevel && activeQuote && (
                <div
                    onClick={() => setModalOpen(false)}
                    style={{
                        position: 'fixed',
                        inset: 0,
                        zIndex: 10050,
                        background: 'rgba(15, 23, 42, 0.55)',
                        backdropFilter: 'blur(4px)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        padding: '16px',
                    }}
                >
                    <div
                        onClick={(e) => e.stopPropagation()}
                        style={{
                            width: '100%',
                            maxWidth: '480px',
                            background: '#FFFFFF',
                            borderRadius: '18px',
                            overflow: 'hidden',
                            boxShadow: '0 24px 60px rgba(15, 23, 42, 0.28)',
                            border: '1px solid #BFDBFE',
                        }}
                    >
                        {/* Cabecera institucional Azul Sanatorio */}
                        <div style={{
                            background: 'linear-gradient(135deg, #1E3A8A 0%, #1E4078 55%, #2563EB 100%)',
                            padding: '16px 20px',
                            color: '#FFFFFF',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: '12px',
                        }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                <div style={{
                                    width: '42px', height: '42px', borderRadius: '10px',
                                    overflow: 'hidden', border: '2px solid rgba(255,255,255,0.45)',
                                    flexShrink: 0,
                                }}>
                                    <img
                                        src={selectedLevel.img}
                                        alt={selectedLevel.titulo}
                                        style={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: selectedLevel.pos }}
                                    />
                                </div>
                                <div>
                                    <div style={{ fontSize: '0.68rem', fontWeight: 700, color: '#BFDBFE', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                                        Diagnóstico de hoy · {selectedLevel.nivel}
                                    </div>
                                    <div style={{ fontSize: '1rem', fontWeight: 800, color: '#FFFFFF' }}>
                                        {selectedLevel.titulo}
                                    </div>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => setModalOpen(false)}
                                aria-label="Cerrar"
                                style={{
                                    width: '32px', height: '32px', borderRadius: '8px',
                                    border: '1px solid rgba(255,255,255,0.22)',
                                    background: 'rgba(255,255,255,0.12)',
                                    color: '#FFFFFF', cursor: 'pointer',
                                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                                }}
                            >
                                <X size={16} />
                            </button>
                        </div>

                        {/* Cuerpo con la frase exacta entre « » */}
                        <div style={{ padding: '22px 22px 18px' }}>
                            <div style={{
                                background: '#F8FAFC',
                                border: '1.5px solid #DBEAFE',
                                borderRadius: '14px',
                                padding: '20px 18px',
                                textAlign: 'center',
                                position: 'relative',
                            }}>
                                <div style={{
                                    display: 'inline-flex', alignItems: 'center', gap: '5px',
                                    fontSize: '0.7rem', fontWeight: 700, color: '#1E40AF',
                                    background: '#EFF6FF', border: '1px solid #BFDBFE',
                                    padding: '3px 10px', borderRadius: '999px', marginBottom: '12px',
                                }}>
                                    <Sparkles size={12} /> Frase del día de Ricky
                                </div>
                                <p style={{
                                    margin: 0,
                                    fontSize: '1.12rem',
                                    fontWeight: 800,
                                    color: '#0F172A',
                                    lineHeight: 1.45,
                                    letterSpacing: '-0.01em',
                                }}>
                                    «{activeQuote}»
                                </p>
                            </div>

                            <div style={{
                                marginTop: '16px',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: '10px',
                            }}>
                                <button
                                    type="button"
                                    onClick={handleNextQuote}
                                    style={{
                                        display: 'inline-flex', alignItems: 'center', gap: '6px',
                                        padding: '9px 14px', borderRadius: '10px',
                                        border: '1px solid #CBD5E1', background: '#FFFFFF',
                                        color: '#1E293B', fontSize: '0.8rem', fontWeight: 700,
                                        cursor: 'pointer',
                                    }}
                                >
                                    <RefreshCw size={14} /> Tirame otra frase
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setModalOpen(false)}
                                    style={{
                                        padding: '9px 18px', borderRadius: '10px',
                                        border: 'none',
                                        background: 'linear-gradient(135deg, #1E3A8A 0%, #2563EB 100%)',
                                        color: '#FFFFFF', fontSize: '0.8rem', fontWeight: 700,
                                        cursor: 'pointer',
                                        boxShadow: '0 4px 12px rgba(37, 99, 235, 0.25)',
                                    }}
                                >
                                    ¡A darle con todo!
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </>
    );
}
