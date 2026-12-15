import { useState, useMemo } from 'react';
import { Sparkles, RefreshCw, X, CheckCircle2, Quote } from 'lucide-react';

export const PAREDES_USERS = ['lsoto', 'lsoto@sanatorioargentino.com.ar'];
export const PAREDES_AVATAR = '/paredes-4.webp';

export const isParedesEnabledUser = (user) => {
    const u = (user?.usuario || user?.email || '').toLowerCase().trim();
    return PAREDES_USERS.includes(u) || u.startsWith('lsoto@');
};

const PAREDES_QUOTES = [
    'Cuando estás con la Copa del Mundo en la mano, cualquier lunes parece un viernes.',
    'Tranquila, jugá a un toque que hoy sale todo redondito.',
    'Pase filtrado al ángulo y deuda cobrada antes del entretiempo.',
    'En la mitad de la cancha se ordena el juego... y hoy vos sos la 5 titular.',
    'Si nos vamos a penales con los pendientes, yo pateo el primero y la clavo arriba.',
    'Con la de Boca y la Sudamericana encima, no hay planilla que te frene.',
    'La pausa justa, cabeza levantada y cambio de frente: así se gana este turno.',
    'Si te apuran, pisala, mirá el panorama y seguí jugando tranquila.',
    'Un cafecito, respirar hondo y a salir jugando desde el fondo con elegancia.',
    '¡Ojo que en cualquier momento te tiro una rabona administrativa!',
    'Al límite del alargue, pero con garra y tres estrellas en el pecho siempre se remonta.',
    'Cuando el partido se traba, metemos pierna fuerte y sacamos el resultado adelante.',
    'Menos drama y más juego asociado: hoy el equipo te acompaña.',
    'Un buen 5 nunca entra en pánico: lee la jugada dos pasos antes.',
    'La tercera ya la tenemos; hoy vamos por la gloria del día.',
    '¿Quién tiró ese pase tan largo? Respirá, controlá y devolvela redonda.',
];

const PAREDES_LEVELS = [
    {
        id: 'qatar',
        nivel: 'Nivel 1',
        titulo: 'Campeón del Mundo',
        subtitulo: 'Imparable, besando la gloria',
        img: '/paredes-6.webp',
        pos: 'center 18%',
        quoteIndices: [0, 1, 14, 2],
    },
    {
        id: 'bombonera',
        nivel: 'Nivel 2',
        titulo: 'Modo Bombonera',
        subtitulo: 'Con la Sudamericana al hombro',
        img: '/paredes-sudamericana.webp',
        pos: 'center 18%',
        quoteIndices: [5, 2, 14, 0],
    },
    {
        id: 'pase',
        nivel: 'Nivel 3',
        titulo: 'Pase filtrado',
        subtitulo: 'Todo sale redondito',
        img: '/paredes-3.webp',
        pos: 'center 18%',
        quoteIndices: [2, 3, 6, 9],
    },
    {
        id: 'cinco',
        nivel: 'Nivel 4',
        titulo: 'De 5 clásico',
        subtitulo: 'Ordenando la cancha',
        img: '/paredes-1.webp',
        pos: 'center 16%',
        quoteIndices: [3, 6, 7, 13],
    },
    {
        id: 'calentando',
        nivel: 'Nivel 5',
        titulo: 'Calentando motores',
        subtitulo: 'Mirando el partido con café',
        img: '/paredes-2.webp',
        pos: 'center 18%',
        quoteIndices: [8, 7, 12, 13],
    },
    {
        id: 'serio',
        nivel: 'Nivel 6',
        titulo: 'Modo serio',
        subtitulo: 'Foco total, no me busquen',
        img: '/paredes-4.webp',
        pos: 'center 18%',
        quoteIndices: [4, 11, 13, 7],
    },
    {
        id: 'alargue',
        nivel: 'Nivel 7',
        titulo: 'En el alargue',
        subtitulo: '¿Quién tiró ese pase?',
        img: '/paredes-5.webp',
        pos: 'center 18%',
        quoteIndices: [10, 15, 11, 8],
    },
];

export default function ParedesScaleCard({ currentUser }) {
    const todayKey = useMemo(() => {
        const d = new Date();
        const ymd = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        const u = (currentUser?.usuario || 'lsoto').toLowerCase().trim();
        return `admqui_paredes_scale_${u}_${ymd}`;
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

    if (!isParedesEnabledUser(currentUser)) return null;

    const selectedLevel = PAREDES_LEVELS.find((l) => l.id === selectedLevelId) || null;
    const activeQuote = typeof activeQuoteIdx === 'number' ? PAREDES_QUOTES[activeQuoteIdx] : null;

    const pickQuoteForLevel = (level, excludeIdx = null) => {
        const pool = level.quoteIndices.filter((i) => i !== excludeIdx);
        const list = pool.length > 0 ? pool : level.quoteIndices;
        return list[Math.floor(Math.random() * list.length)];
    };

    const handleSelectLevel = (level) => {
        const nextIdx = pickQuoteForLevel(level, activeQuoteIdx);
        setSelectedLevelId(level.id);
        setActiveQuoteIdx(nextIdx);
        setModalOpen(true);
        try {
            localStorage.setItem(todayKey, JSON.stringify({ levelId: level.id, quoteIdx: nextIdx }));
        } catch { /* ignore */ }
    };

    const handleNextQuote = () => {
        if (!selectedLevel) return;
        const nextIdx = (typeof activeQuoteIdx === 'number' ? (activeQuoteIdx + 1) % PAREDES_QUOTES.length : 0);
        setActiveQuoteIdx(nextIdx);
        try {
            localStorage.setItem(todayKey, JSON.stringify({ levelId: selectedLevel.id, quoteIdx: nextIdx }));
        } catch { /* ignore */ }
    };

    return (
        <>
            <div style={{
                background: '#FFFFFF',
                borderRadius: '14px',
                border: '1px solid #E2E8F0',
                padding: '16px 18px',
                marginBottom: '18px',
                boxShadow: '0 2px 10px rgba(13, 59, 102, 0.05)',
            }}>
                <div style={{
                    display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                    flexWrap: 'wrap', gap: '10px', marginBottom: '12px',
                }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <img
                            src={PAREDES_AVATAR}
                            alt="Leandrito"
                            style={{
                                width: '36px', height: '36px', borderRadius: '10px',
                                objectFit: 'cover', objectPosition: 'center top',
                                border: '1.5px solid #BFDBFE',
                            }}
                        />
                        <div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                <h3 style={{ margin: 0, fontSize: '0.92rem', fontWeight: 800, color: '#0D3B66', letterSpacing: '-0.01em' }}>
                                    En la escala de Paredes, ¿cómo te sentís hoy?
                                </h3>
                                <span style={{
                                    fontSize: '0.65rem', fontWeight: 700, padding: '2px 7px',
                                    borderRadius: '999px', background: '#EFF6FF', color: '#1D4ED8',
                                    border: '1px solid #BFDBFE', display: 'inline-flex', alignItems: 'center', gap: '3px',
                                }}>
                                    <Sparkles size={10} /> Edición 5 Titular
                                </span>
                            </div>
                            <p style={{ margin: '2px 0 0', fontSize: '0.74rem', color: '#64748B' }}>
                                Elegí tu foto de hoy y Leandrito te tira la frase del partido.
                            </p>
                        </div>
                    </div>

                    {selectedLevel && activeQuote && (
                        <button
                            type="button"
                            onClick={() => setModalOpen(true)}
                            style={{
                                display: 'inline-flex', alignItems: 'center', gap: '6px',
                                padding: '6px 12px', borderRadius: '999px',
                                border: '1px solid #BFDBFE', background: '#EFF6FF',
                                color: '#0D3B66', fontSize: '0.73rem', fontWeight: 700, cursor: 'pointer',
                            }}
                        >
                            <CheckCircle2 size={13} color="#1D4ED8" />
                            Hoy: {selectedLevel.titulo} · Ver frase
                        </button>
                    )}
                </div>

                <div style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(128px, 1fr))',
                    gap: '10px',
                }}>
                    {PAREDES_LEVELS.map((lvl) => {
                        const isSel = selectedLevelId === lvl.id;
                        return (
                            <button
                                key={lvl.id}
                                type="button"
                                onClick={() => handleSelectLevel(lvl)}
                                style={{
                                    padding: '8px',
                                    borderRadius: '12px',
                                    border: isSel ? '2px solid #0D3B66' : '1px solid #E2E8F0',
                                    background: isSel ? '#EFF6FF' : '#F8FAFC',
                                    cursor: 'pointer',
                                    textAlign: 'left',
                                    transition: 'all 0.16s ease',
                                    display: 'flex',
                                    flexDirection: 'column',
                                    gap: '7px',
                                }}
                            >
                                <div style={{
                                    width: '100%', height: '84px', borderRadius: '8px', overflow: 'hidden',
                                    position: 'relative', background: '#E2E8F0',
                                }}>
                                    <img
                                        src={lvl.img}
                                        alt={lvl.titulo}
                                        loading="lazy"
                                        style={{
                                            width: '100%', height: '100%', objectFit: 'cover',
                                            objectPosition: lvl.pos,
                                        }}
                                    />
                                    <span style={{
                                        position: 'absolute', top: '5px', left: '5px',
                                        fontSize: '0.62rem', fontWeight: 800,
                                        padding: '2px 6px', borderRadius: '6px',
                                        background: 'rgba(13, 59, 102, 0.85)', color: '#FFFFFF',
                                    }}>
                                        {lvl.nivel}
                                    </span>
                                </div>
                                <div>
                                    <div style={{ fontSize: '0.76rem', fontWeight: 800, color: '#0F172A', lineHeight: 1.2 }}>
                                        {lvl.titulo}
                                    </div>
                                    <div style={{ fontSize: '0.67rem', color: '#64748B', marginTop: '2px', lineHeight: 1.25 }}>
                                        {lvl.subtitulo}
                                    </div>
                                </div>
                            </button>
                        );
                    })}
                </div>
            </div>

            {/* Modal con la Frase del Día de Leandrito */}
            {modalOpen && selectedLevel && activeQuote && (
                <div
                    role="dialog"
                    aria-modal="true"
                    onClick={(e) => { if (e.target === e.currentTarget) setModalOpen(false); }}
                    style={{
                        position: 'fixed', inset: 0, zIndex: 10090,
                        background: 'rgba(15, 23, 42, 0.55)', backdropFilter: 'blur(6px)',
                        display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px',
                    }}
                >
                    <div style={{
                        width: 'min(440px, 100%)', background: '#FFFFFF', borderRadius: '18px',
                        overflow: 'hidden', boxShadow: '0 24px 64px rgba(15, 23, 42, 0.3)',
                        border: '1px solid #E2E8F0',
                    }}>
                        <div style={{ position: 'relative', height: '210px', background: '#0D3B66' }}>
                            <img
                                src={selectedLevel.img}
                                alt={selectedLevel.titulo}
                                style={{
                                    width: '100%', height: '100%', objectFit: 'cover',
                                    objectPosition: selectedLevel.pos,
                                }}
                            />
                            <div style={{
                                position: 'absolute', inset: 0,
                                background: 'linear-gradient(to top, rgba(13,59,102,0.92) 0%, rgba(13,59,102,0.1) 60%)',
                            }} />
                            <button
                                type="button"
                                onClick={() => setModalOpen(false)}
                                aria-label="Cerrar"
                                style={{
                                    position: 'absolute', top: '12px', right: '12px',
                                    width: '32px', height: '32px', borderRadius: '50%',
                                    border: 'none', background: 'rgba(15,23,42,0.55)', color: '#FFFFFF',
                                    display: 'inline-flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer',
                                }}
                            >
                                <X size={16} />
                            </button>
                            <div style={{ position: 'absolute', bottom: '12px', left: '16px', right: '16px', color: '#FFFFFF' }}>
                                <div style={{ fontSize: '0.68rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', color: '#93C5FD' }}>
                                    {selectedLevel.nivel} · Frase del día de Leandrito
                                </div>
                                <div style={{ fontSize: '1.1rem', fontWeight: 800, lineHeight: 1.2 }}>
                                    {selectedLevel.titulo}
                                </div>
                            </div>
                        </div>

                        <div style={{ padding: '20px' }}>
                            <div style={{
                                padding: '16px', borderRadius: '12px',
                                background: '#F8FAFC', border: '1px solid #E2E8F0',
                                position: 'relative',
                            }}>
                                <Quote size={18} color="#93C5FD" style={{ marginBottom: '6px' }} />
                                <p style={{
                                    margin: 0, fontSize: '0.96rem', fontWeight: 700,
                                    color: '#0D3B66', lineHeight: 1.45,
                                }}>
                                    «{activeQuote}»
                                </p>
                            </div>

                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', marginTop: '16px' }}>
                                <button
                                    type="button"
                                    onClick={handleNextQuote}
                                    style={{
                                        display: 'inline-flex', alignItems: 'center', gap: '6px',
                                        padding: '8px 14px', borderRadius: '9px',
                                        border: '1px solid #CBD5E1', background: '#FFFFFF',
                                        color: '#0D3B66', fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer',
                                    }}
                                >
                                    <RefreshCw size={13} /> Otra frase
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setModalOpen(false)}
                                    style={{
                                        padding: '8px 18px', borderRadius: '9px', border: 'none',
                                        background: '#0D3B66', color: '#FFFFFF',
                                        fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer',
                                    }}
                                >
                                    ¡A jugar!
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </>
    );
}
