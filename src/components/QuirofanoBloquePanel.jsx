/**
 * QuirofanoBloquePanel.jsx
 * Bloque Quirúrgico Visual para el Servicio de Quirófano (Submódulo "Quirófano" de Control de Cirugías)
 *
 * Características:
 *  - Réplica visual moderna de la grilla horaria por quirófano de SALUS (Q1, Q2, Q3, Q4, SALA DE PARTO)
 *  - Permisos estrictos de SOLO LECTURA (no modifica estados ni expone `notas` internas de ADM)
 *  - Colores sincronizados automáticamente con `SURGERY_STATUS_CONFIG` de Control de Cirugías
 *  - Cirugías suspendidas visibles con tachado y señalización roja
 *  - Indicador visual destacado para cirugías con `INSTRUCCIONES DE ADMINISTRACIÓN PARA QUIRÓFANO`
 *  - Ventana emergente rápida al hacer clic en cada cirugía
 *  - Modo Pantalla Completa para monitor en Quirófano + actualización en tiempo real (Supabase Realtime + polling 60s)
 */
import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
    ChevronLeft, ChevronRight, Calendar, Maximize2, Minimize2,
    RefreshCw, ClipboardList, Clock, Stethoscope, Building2,
    AlertOctagon, X, ShieldCheck, Info
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { SURGERY_STATUS_CONFIG, getSurgeryStatusMeta } from '../utils/surgeryStatusConfig';

// Columnas base estilo SALUS con colores de cabecera suaves identificatorios
const CENTRAL_ROOMS = [
    { key: 'Q1', label: 'Q1', headerBg: '#F2C6CE', headerText: '#7F1D1D', border: '#E5A3B0' },
    { key: 'Q2', label: 'Q2', headerBg: '#E2E8F0', headerText: '#1E293B', border: '#CBD5E1' },
    { key: 'Q3', label: 'Q3', headerBg: '#B8D8DA', headerText: '#134E4A', border: '#8EC2C5' },
    { key: 'Q4', label: 'Q4', headerBg: '#C4B5FD', headerText: '#4C1D95', border: '#A78BFA' },
    { key: 'SALA DE PARTO', label: 'SALA DE PARTO', headerBg: '#BBF7D0', headerText: '#14532D', border: '#86EFAC' },
];

const HDD_ROOMS = [
    { key: 'Q5 - HDD', label: 'Q5 - HDD', headerBg: '#FEF08A', headerText: '#713F12', border: '#FDE047' },
    { key: 'Q6 - HDD', label: 'Q6 - HDD', headerBg: '#FED7AA', headerText: '#7C2D12', border: '#FDBA74' },
];

const HEMODINAMIA_ROOMS = [
    { key: 'HEMODINAMIA', label: 'HEMODINAMIA', headerBg: '#BAE6FD', headerText: '#0C4A6E', border: '#7DD3FC' },
];

// Orden canónico para "Todos los sectores": Q1..Q4 → SALA DE PARTO → Q5-HDD, Q6-HDD → HEMODINAMIA
const ALL_ROOMS = [...CENTRAL_ROOMS, ...HDD_ROOMS, ...HEMODINAMIA_ROOMS];

const DEFAULT_START_HOUR = 7;  // 07:00
const DEFAULT_END_HOUR = 22;   // 22:00

// Solo campos autorizados para Quirófano (EXCLUYE `notas` internas de ADM)
const QUIROFANO_SELECT_COLS = [
    'id',
    'id_visita_salus',
    'nombre',
    'dni',
    'obra_social',
    'fecha_cirugia',
    'medico',
    'modulo',
    'descripcion',
    'status',
    'ausente',
    'motivo',
    'grupo_agendas',
    'sala_quirofano',
    'hora_inicio',
    'duracion_minutos',
    'instrucciones_quirofano',
    'instrucciones_quirofano_at',
    'instrucciones_quirofano_por',
    'updated_at',
].join(',');

function getTodayIsoArg() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

function addDaysIso(iso, delta) {
    const [y, m, d] = iso.split('-').map(Number);
    const dt = new Date(y, m - 1, d + delta);
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

function formatLongDateAr(iso) {
    if (!iso) return '';
    const [y, m, d] = iso.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    const str = dt.toLocaleDateString('es-AR', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' });
    return str.charAt(0).toUpperCase() + str.slice(1);
}

function normalizeRoomKey(rawSala) {
    const s = String(rawSala || '').trim().toUpperCase();
    if (!s) return 'SIN SALA';
    if (/^(Q1|QX\s*1|QUIROFANO\s*1|QUIRÓFANO\s*1)$/.test(s)) return 'Q1';
    if (/^(Q2|QX\s*2|QUIROFANO\s*2|QUIRÓFANO\s*2)$/.test(s)) return 'Q2';
    if (/^(Q3|QX\s*3|QUIROFANO\s*3|QUIRÓFANO\s*3)$/.test(s)) return 'Q3';
    if (/^(Q4|QX\s*4|QUIROFANO\s*4|QUIRÓFANO\s*4)$/.test(s)) return 'Q4';
    if (/^(Q5|QX\s*5)\b.*HDD/.test(s) || s === 'Q5 - HDD' || s === 'QX 5 - HDD') return 'Q5 - HDD';
    if (/^(Q6|QX\s*6)\b.*HDD/.test(s) || s === 'Q6 - HDD' || s === 'QX 6 - HDD') return 'Q6 - HDD';
    if (s.includes('PARTO') || s === 'SP') return 'SALA DE PARTO';
    if (s.includes('HEMOD')) return 'HEMODINAMIA';
    return s;
}

function parseMinutesOfDay(horaStr) {
    if (!horaStr) return null;
    const m = String(horaStr).match(/(\d{1,2}):(\d{2})/);
    if (!m) return null;
    return Number(m[1]) * 60 + Number(m[2]);
}

function computeEndTime(horaStr, durMin) {
    if (!horaStr) return '';
    const m = String(horaStr).match(/(\d{1,2}):(\d{2})/);
    if (!m) return '';
    const total = Number(m[1]) * 60 + Number(m[2]) + (Number(durMin) || 60);
    const hh = String(Math.floor(total / 60) % 24).padStart(2, '0');
    const mm = String(total % 60).padStart(2, '0');
    return `${hh}:${mm}`;
}

export default function QuirofanoBloquePanel() {
    const [selectedDate, setSelectedDate] = useState(getTodayIsoArg);
    const [sector, setSector] = useState('QUIRÓFANOS CENTRALES'); // 'QUIRÓFANOS CENTRALES' | 'QUIRÓFANOS HdD' | 'HEMODINAMIA' | 'TODOS'
    const [surgeries, setSurgeries] = useState([]);
    const [loading, setLoading] = useState(true);
    const [lastUpdated, setLastUpdated] = useState(null);
    const [selectedSurgery, setSelectedSurgery] = useState(null);
    const [isFullscreen, setIsFullscreen] = useState(false);
    const [nowMinutesOfDay, setNowMinutesOfDay] = useState(() => {
        const n = new Date();
        return n.getHours() * 60 + n.getMinutes();
    });

    const containerRef = useRef(null);

    const loadSurgeries = useCallback(async (silent = false) => {
        if (!silent) setLoading(true);
        try {
            let q = supabase
                .from('surgeries')
                .select(QUIROFANO_SELECT_COLS)
                .eq('fecha_cirugia', selectedDate)
                .or('excluido.is.null,excluido.eq.false')
                .order('hora_inicio', { ascending: true });

            if (sector !== 'TODOS') {
                q = q.eq('grupo_agendas', sector);
            }

            const { data, error } = await q;
            if (error) throw error;
            setSurgeries(data || []);
            setLastUpdated(new Date());
            // Si el modal está abierto, refrescar sus datos en vivo
            setSelectedSurgery((prev) => {
                if (!prev) return null;
                return (data || []).find((s) => s.id === prev.id) || prev;
            });
        } catch (err) {
            console.error('[QuirofanoBloquePanel] Error cargando cirugías:', err);
        } finally {
            if (!silent) setLoading(false);
        }
    }, [selectedDate, sector]);

    useEffect(() => {
        loadSurgeries(false);
    }, [loadSurgeries]);

    // Auto-actualización en tiempo real (Supabase Realtime) + respaldo cada 60s
    useEffect(() => {
        const channel = supabase
            .channel(`quirofano-bloque-${selectedDate}`)
            .on(
                'postgres_changes',
                { event: '*', schema: 'public', table: 'surgeries' },
                () => { loadSurgeries(true); }
            )
            .subscribe();

        const interval = setInterval(() => {
            loadSurgeries(true);
            const n = new Date();
            setNowMinutesOfDay(n.getHours() * 60 + n.getMinutes());
        }, 60000);

        return () => {
            supabase.removeChannel(channel);
            clearInterval(interval);
        };
    }, [selectedDate, loadSurgeries]);

    // Listener Fullscreen nativo
    useEffect(() => {
        const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
        document.addEventListener('fullscreenchange', onFsChange);
        return () => document.removeEventListener('fullscreenchange', onFsChange);
    }, []);

    const toggleFullscreen = async () => {
        try {
            if (!document.fullscreenElement && containerRef.current) {
                await containerRef.current.requestFullscreen();
            } else if (document.fullscreenElement) {
                await document.exitFullscreen();
            }
        } catch (err) {
            console.warn('Fullscreen no disponible:', err);
        }
    };

    // Determinar columnas (salas) dinámicamente según el sector
    const columns = useMemo(() => {
        const byRoom = new Map();
        for (const s of surgeries) {
            const rk = normalizeRoomKey(s.sala_quirofano);
            if (!byRoom.has(rk)) byRoom.set(rk, []);
            byRoom.get(rk).push(s);
        }

        const buildWithBase = (baseList) => {
            const baseKeys = new Set(baseList.map((r) => r.key));
            const extras = Array.from(byRoom.keys())
                .filter((k) => !baseKeys.has(k))
                .sort()
                .map((k) => ({ key: k, label: k, headerBg: '#E2E8F0', headerText: '#1E293B', border: '#CBD5E1' }));
            return [...baseList, ...extras].map((col) => ({
                ...col,
                items: byRoom.get(col.key) || [],
            }));
        };

        if (sector === 'QUIRÓFANOS CENTRALES') return buildWithBase(CENTRAL_ROOMS);
        if (sector === 'QUIRÓFANOS HdD') return buildWithBase(HDD_ROOMS);
        if (sector === 'HEMODINAMIA') return buildWithBase(HEMODINAMIA_ROOMS);
        return buildWithBase(ALL_ROOMS);
    }, [surgeries, sector]);

    // Rango horario dinámico: 07:00–22:00 por defecto, pero se expande automáticamente
    // si hay partos o urgencias de madrugada (ej: 00:00–06:59) o después de las 22:00
    const { startHour, endHour, totalMinutes } = useMemo(() => {
        let minH = DEFAULT_START_HOUR;
        let maxH = DEFAULT_END_HOUR;
        for (const s of surgeries) {
            const mins = parseMinutesOfDay(s.hora_inicio);
            if (mins != null) {
                const hStart = Math.floor(mins / 60);
                const hEnd = Math.ceil((mins + Math.max(30, Number(s.duracion_minutos) || 60)) / 60);
                if (hStart < minH) minH = Math.max(0, hStart);
                if (hEnd > maxH) maxH = Math.min(24, hEnd);
            }
        }
        return { startHour: minH, endHour: maxH, totalMinutes: (maxH - minH) * 60 };
    }, [surgeries]);

    const nowMinutes = nowMinutesOfDay - startHour * 60;

    // Altura por minuto (más amplia en pantalla completa para leer a distancia)
    const pxPerMin = isFullscreen ? 1.55 : 1.3;
    const gridHeight = totalMinutes * pxPerMin;
    const hourSlots = useMemo(() => {
        const arr = [];
        for (let h = startHour; h < endHour; h++) arr.push(h);
        return arr;
    }, [startHour, endHour]);

    const isToday = selectedDate === getTodayIsoArg();

    // Calcular layout de columnas solapadas dentro de una misma sala
    const layoutRoomItems = (items) => {
        const positioned = items.map((s, idx) => {
            const minsOfDay = parseMinutesOfDay(s.hora_inicio);
            const startMinRaw = minsOfDay != null ? minsOfDay - startHour * 60 : null;
            const startMin = startMinRaw != null ? Math.max(0, startMinRaw) : idx * 65;
            const dur = Math.max(30, Number(s.duracion_minutos) || 60);
            const endMin = Math.min(totalMinutes, startMin + dur);
            return { surgery: s, startMin, endMin, dur, colIdx: 0, totalCols: 1 };
        }).sort((a, b) => a.startMin - b.startMin);

        // Detección simple de solapamientos horizontales dentro de la misma sala
        for (let i = 0; i < positioned.length; i++) {
            const overlaps = [positioned[i]];
            for (let j = i + 1; j < positioned.length; j++) {
                if (positioned[j].startMin < positioned[i].endMin) {
                    overlaps.push(positioned[j]);
                }
            }
            if (overlaps.length > 1) {
                overlaps.forEach((o, k) => {
                    o.totalCols = Math.max(o.totalCols, overlaps.length);
                    o.colIdx = Math.max(o.colIdx, k);
                });
            }
        }
        return positioned;
    };

    const legendStatuses = ['enviado', 'amarillo', 'seguimiento', 'precaucion', 'verde', 'azul', 'rojo', 'suspendida'];

    return (
        <div
            ref={containerRef}
            style={{
                background: isFullscreen ? '#F8FAFC' : 'transparent',
                padding: isFullscreen ? '14px 18px' : '14px 18px',
                height: isFullscreen ? '100vh' : 'auto',
                boxSizing: 'border-box',
                display: 'flex',
                flexDirection: 'column',
                gap: '12px',
                fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
                overflow: isFullscreen ? 'auto' : 'visible',
            }}
        >
            {/* ─── BARRA SUPERIOR DE CONTROL Y NAVEGACIÓN ─── */}
            <div style={{
                background: '#FFFFFF',
                borderRadius: '12px',
                border: '1px solid #E2E8F0',
                padding: '12px 16px',
                boxShadow: '0 2px 8px rgba(15, 23, 42, 0.04)',
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '12px',
            }}>
                {/* Izquierda: Título + Navegador de fecha */}
                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '12px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <div style={{
                            width: '32px', height: '32px', borderRadius: '8px',
                            background: '#0D3B66', color: '#FFFFFF',
                            display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                        }}>
                            <Stethoscope size={17} />
                        </div>
                        <div>
                            <div style={{ fontSize: isFullscreen ? '1.08rem' : '0.96rem', fontWeight: 800, color: '#0D3B66', lineHeight: 1.1 }}>
                                Bloque Quirúrgico — Quirófano
                            </div>
                            <div style={{ fontSize: '0.7rem', color: '#64748B', fontWeight: 600 }}>
                                Solo lectura · {surgeries.length} cirugías programadas
                            </div>
                        </div>
                    </div>

                    {/* Navegación de fechas estilo SALUS */}
                    <div style={{
                        display: 'inline-flex', alignItems: 'center', gap: '4px',
                        padding: '3px', borderRadius: '9px', background: '#F1F5F9', border: '1px solid #CBD5E1',
                    }}>
                        <button
                            type="button"
                            onClick={() => setSelectedDate((d) => addDaysIso(d, -1))}
                            title="Día anterior"
                            style={{
                                width: '28px', height: '28px', borderRadius: '6px', border: 'none',
                                background: '#FFFFFF', color: '#0D3B66', cursor: 'pointer',
                                display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                            }}
                        >
                            <ChevronLeft size={16} />
                        </button>
                        <button
                            type="button"
                            onClick={() => setSelectedDate(getTodayIsoArg())}
                            style={{
                                height: '28px', padding: '0 10px', borderRadius: '6px', border: 'none',
                                background: isToday ? '#0D3B66' : '#FFFFFF',
                                color: isToday ? '#FFFFFF' : '#0D3B66',
                                fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer',
                            }}
                        >
                            Hoy
                        </button>
                        <input
                            type="date"
                            value={selectedDate}
                            onChange={(e) => e.target.value && setSelectedDate(e.target.value)}
                            style={{
                                height: '28px', padding: '0 8px', borderRadius: '6px',
                                border: '1px solid #CBD5E1', background: '#FFFFFF',
                                fontSize: '0.76rem', fontWeight: 700, color: '#0F172A', cursor: 'pointer',
                            }}
                        />
                        <button
                            type="button"
                            onClick={() => setSelectedDate((d) => addDaysIso(d, 1))}
                            title="Día siguiente"
                            style={{
                                width: '28px', height: '28px', borderRadius: '6px', border: 'none',
                                background: '#FFFFFF', color: '#0D3B66', cursor: 'pointer',
                                display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                            }}
                        >
                            <ChevronRight size={16} />
                        </button>
                    </div>

                    <span style={{ fontSize: isFullscreen ? '0.96rem' : '0.84rem', fontWeight: 800, color: '#0F172A' }}>
                        {formatLongDateAr(selectedDate)}
                    </span>
                </div>

                {/* Derecha: Selector de sector + Actualización + Pantalla completa */}
                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' }}>
                    <select
                        value={sector}
                        onChange={(e) => setSector(e.target.value)}
                        style={{
                            height: '32px', padding: '0 10px', borderRadius: '8px',
                            border: '1px solid #CBD5E1', background: '#FFFFFF',
                            fontSize: '0.76rem', fontWeight: 700, color: '#0D3B66', cursor: 'pointer',
                        }}
                    >
                        <option value="QUIRÓFANOS CENTRALES">Quirófanos Centrales</option>
                        <option value="QUIRÓFANOS HdD">Quirófanos HdD</option>
                        <option value="HEMODINAMIA">Hemodinamia</option>
                        <option value="TODOS">Todos los sectores</option>
                    </select>

                    <span style={{
                        display: 'inline-flex', alignItems: 'center', gap: '5px',
                        padding: '4px 10px', borderRadius: '999px',
                        background: '#ECFDF5', border: '1px solid #A7F3D0',
                        fontSize: '0.71rem', fontWeight: 700, color: '#065F46',
                    }}>
                        <span style={{ width: '7px', height: '7px', borderRadius: '50%', background: '#10B981' }} />
                        En vivo {lastUpdated ? `· ${lastUpdated.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })}` : ''}
                    </span>

                    <button
                        type="button"
                        onClick={() => loadSurgeries(false)}
                        title="Actualizar ahora"
                        style={{
                            height: '32px', padding: '0 10px', borderRadius: '8px',
                            border: '1px solid #CBD5E1', background: '#FFFFFF', color: '#334155',
                            display: 'inline-flex', alignItems: 'center', gap: '5px',
                            fontSize: '0.75rem', fontWeight: 700, cursor: 'pointer',
                        }}
                    >
                        <RefreshCw size={13} />
                    </button>

                    <button
                        type="button"
                        onClick={toggleFullscreen}
                        style={{
                            height: '32px', padding: '0 12px', borderRadius: '8px', border: 'none',
                            background: '#0D3B66', color: '#FFFFFF',
                            display: 'inline-flex', alignItems: 'center', gap: '6px',
                            fontSize: '0.76rem', fontWeight: 700, cursor: 'pointer',
                        }}
                    >
                        {isFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
                        <span>{isFullscreen ? 'Salir Pantalla Completa' : 'Pantalla Completa'}</span>
                    </button>
                </div>
            </div>

            {/* ─── LEYENDA DE ESTADOS ADMINISTRATIVOS (SINCRONIZADA CON CONTROL DE CIRUGÍAS) ─── */}
            <div style={{
                display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px',
                padding: '7px 14px', borderRadius: '10px',
                background: '#FFFFFF', border: '1px solid #E2E8F0',
                fontSize: '0.72rem', fontWeight: 700,
            }}>
                <span style={{ color: '#64748B', marginRight: '4px' }}>Estados ADM:</span>
                {legendStatuses.map((k) => {
                    const st = SURGERY_STATUS_CONFIG[k];
                    if (!st) return null;
                    return (
                        <span
                            key={k}
                            style={{
                                display: 'inline-flex', alignItems: 'center', gap: '5px',
                                padding: '2px 9px', borderRadius: '999px',
                                background: st.bg, color: st.color, border: `1px solid ${st.border}`,
                                textDecoration: st.strikethrough ? 'line-through' : 'none',
                            }}
                        >
                            <span>{st.icon}</span>
                            <span>{st.label}</span>
                        </span>
                    );
                })}
                <span style={{
                    marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', gap: '5px',
                    padding: '2px 9px', borderRadius: '999px',
                    background: '#0D3B66', color: '#FFFFFF',
                }}>
                    <ClipboardList size={12} /> Instrucciones ADM cargadas
                </span>
            </div>

            {/* ─── GRILLA DEL BLOQUE QUIRÚRGICO ESTILO SALUS ─── */}
            <div style={{
                background: '#FFFFFF',
                borderRadius: '12px',
                border: '1px solid #CBD5E1',
                boxShadow: '0 2px 10px rgba(15, 23, 42, 0.05)',
                overflowX: 'auto',
                flex: 1,
            }}>
                <div style={{ minWidth: `${Math.max(820, columns.length * 210 + 64)}px` }}>
                    {/* Cabecera naranja del día + columnas de quirófanos estilo SALUS */}
                    <div style={{
                        background: '#F59E0B',
                        color: '#FFFFFF',
                        textAlign: 'center',
                        padding: '4px 10px',
                        fontSize: '0.76rem',
                        fontWeight: 800,
                        letterSpacing: '0.04em',
                        textTransform: 'uppercase',
                    }}>
                        {formatLongDateAr(selectedDate)}
                    </div>

                    <div style={{
                        display: 'grid',
                        gridTemplateColumns: `64px repeat(${columns.length}, minmax(180px, 1fr))`,
                        borderBottom: '2px solid #94A3B8',
                        position: 'sticky',
                        top: 0,
                        zIndex: 5,
                        background: '#FFFFFF',
                    }}>
                        <div style={{
                            padding: '8px 6px', fontSize: '0.72rem', fontWeight: 800,
                            color: '#64748B', textAlign: 'center', background: '#F8FAFC',
                            borderRight: '1px solid #CBD5E1',
                            display: 'flex', alignItems: 'center', justifyContent: 'center',
                        }}>
                            HORA
                        </div>
                        {columns.map((col) => (
                            <div
                                key={col.key}
                                style={{
                                    background: col.headerBg,
                                    color: col.headerText,
                                    padding: '8px 10px',
                                    textAlign: 'center',
                                    borderRight: '2px solid #22C55E',
                                }}
                            >
                                <div style={{ fontSize: isFullscreen ? '0.96rem' : '0.86rem', fontWeight: 900, letterSpacing: '0.02em' }}>
                                    {col.label}
                                </div>
                                <div style={{
                                    marginTop: '3px',
                                    display: 'inline-block',
                                    padding: '1px 8px',
                                    borderRadius: '999px',
                                    background: 'rgba(255,255,255,0.78)',
                                    fontSize: '0.68rem',
                                    fontWeight: 700,
                                    color: '#334155',
                                }}>
                                    {col.items.length} {col.items.length === 1 ? 'cirugía' : 'cirugías'}
                                </div>
                            </div>
                        ))}
                    </div>

                    {/* Cuerpo cronológico de la grilla */}
                    {loading ? (
                        <div style={{ padding: '60px 20px', textAlign: 'center', color: '#64748B', fontSize: '0.88rem', fontWeight: 600 }}>
                            Cargando programación del Bloque Quirúrgico...
                        </div>
                    ) : (
                        <div style={{
                            display: 'grid',
                            gridTemplateColumns: `64px repeat(${columns.length}, minmax(180px, 1fr))`,
                            position: 'relative',
                        }}>
                            {/* Columna de horas */}
                            <div style={{ position: 'relative', height: `${gridHeight}px`, background: '#F8FAFC', borderRight: '1px solid #CBD5E1' }}>
                                {hourSlots.map((h) => (
                                    <div
                                        key={h}
                                        style={{
                                            position: 'absolute',
                                            top: `${(h - startHour) * 60 * pxPerMin}px`,
                                            left: 0, right: 0,
                                            height: `${60 * pxPerMin}px`,
                                            borderBottom: '1px solid #CBD5E1',
                                            padding: '4px 6px',
                                            fontSize: isFullscreen ? '0.82rem' : '0.74rem',
                                            fontWeight: 800,
                                            color: '#475569',
                                            textAlign: 'right',
                                            boxSizing: 'border-box',
                                        }}
                                    >
                                        {String(h).padStart(2, '0')}:00
                                    </div>
                                ))}
                            </div>

                            {/* Columnas por Quirófano */}
                            {columns.map((col) => {
                                const positioned = layoutRoomItems(col.items);
                                return (
                                    <div
                                        key={col.key}
                                        style={{
                                            position: 'relative',
                                            height: `${gridHeight}px`,
                                            borderRight: '2px solid #22C55E',
                                            background: '#FFFFFF',
                                        }}
                                    >
                                        {/* Líneas horizontales cada 30 min */}
                                        {hourSlots.map((h) => (
                                            <div key={h}>
                                                <div style={{
                                                    position: 'absolute',
                                                    top: `${(h - startHour) * 60 * pxPerMin}px`,
                                                    left: 0, right: 0, height: '1px',
                                                    background: '#E2E8F0',
                                                }} />
                                                <div style={{
                                                    position: 'absolute',
                                                    top: `${((h - startHour) * 60 + 30) * pxPerMin}px`,
                                                    left: 0, right: 0, height: '1px',
                                                    background: '#F1F5F9',
                                                }} />
                                            </div>
                                        ))}

                                        {/* Línea de hora actual */}
                                        {isToday && nowMinutes >= 0 && nowMinutes <= totalMinutes && (
                                            <div style={{
                                                position: 'absolute',
                                                top: `${nowMinutes * pxPerMin}px`,
                                                left: 0, right: 0, height: '2px',
                                                background: '#EF4444',
                                                zIndex: 4,
                                                pointerEvents: 'none',
                                            }} />
                                        )}

                                        {/* Tarjetas de cirugías */}
                                        {positioned.map(({ surgery: s, startMin, dur, colIdx, totalCols }) => {
                                            const st = getSurgeryStatusMeta(s);
                                            const isSuspended = st.key === 'suspendida';
                                            const hasInstrucciones = Boolean(s.instrucciones_quirofano && s.instrucciones_quirofano.trim());
                                            const topPx = startMin * pxPerMin;
                                            const heightPx = Math.max(54, dur * pxPerMin - 3);
                                            const widthPct = 100 / totalCols;
                                            const leftPct = colIdx * widthPct;
                                            const horaFin = computeEndTime(s.hora_inicio, dur);

                                            return (
                                                <button
                                                    key={s.id}
                                                    type="button"
                                                    onClick={() => setSelectedSurgery(s)}
                                                    style={{
                                                        position: 'absolute',
                                                        top: `${topPx + 1}px`,
                                                        left: `calc(${leftPct}% + 3px)`,
                                                        width: `calc(${widthPct}% - 6px)`,
                                                        height: `${heightPx}px`,
                                                        background: isSuspended ? '#FEF2F2' : st.bg,
                                                        border: isSuspended ? '2px solid #DC2626' : `1.5px solid ${st.border}`,
                                                        borderLeft: `5px solid ${st.color}`,
                                                        borderRadius: '8px',
                                                        padding: '5px 7px',
                                                        textAlign: 'left',
                                                        cursor: 'pointer',
                                                        overflow: 'hidden',
                                                        display: 'flex',
                                                        flexDirection: 'column',
                                                        gap: '2px',
                                                        boxShadow: '0 2px 5px rgba(15, 23, 42, 0.08)',
                                                        zIndex: 3,
                                                        opacity: isSuspended ? 0.92 : 1,
                                                    }}
                                                >
                                                    {/* Cabecera tarjeta: Horario + Estado + Badge Instrucciones */}
                                                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '4px', width: '100%' }}>
                                                        <span style={{
                                                            fontSize: isFullscreen ? '0.78rem' : '0.69rem',
                                                            fontWeight: 800,
                                                            color: st.color,
                                                            whiteSpace: 'nowrap',
                                                        }}>
                                                            {s.hora_inicio || 'S/H'}{horaFin ? `–${horaFin}` : ''} · {st.icon}
                                                        </span>
                                                        <div style={{ display: 'flex', alignItems: 'center', gap: '3px', flexShrink: 0 }}>
                                                            {hasInstrucciones && (
                                                                <span
                                                                    title="Tiene Instrucciones de Administración para Quirófano"
                                                                    style={{
                                                                        display: 'inline-flex', alignItems: 'center', gap: '2px',
                                                                        padding: '1px 5px', borderRadius: '5px',
                                                                        background: '#0D3B66', color: '#FFFFFF',
                                                                        fontSize: '0.62rem', fontWeight: 800,
                                                                    }}
                                                                >
                                                                    <ClipboardList size={10} /> ADM
                                                                </span>
                                                            )}
                                                            {isSuspended && (
                                                                <span style={{
                                                                    padding: '1px 5px', borderRadius: '5px',
                                                                    background: '#DC2626', color: '#FFFFFF',
                                                                    fontSize: '0.6rem', fontWeight: 900,
                                                                }}>
                                                                    SUSPENDIDA
                                                                </span>
                                                            )}
                                                        </div>
                                                    </div>

                                                    {/* Nombre Paciente */}
                                                    <div style={{
                                                        fontSize: isFullscreen ? '0.86rem' : '0.76rem',
                                                        fontWeight: 800,
                                                        color: isSuspended ? '#991B1B' : '#0F172A',
                                                        textDecoration: isSuspended ? 'line-through' : 'none',
                                                        lineHeight: 1.18,
                                                        whiteSpace: 'nowrap',
                                                        overflow: 'hidden',
                                                        textOverflow: 'ellipsis',
                                                    }}>
                                                        {s.nombre}
                                                    </div>

                                                    {/* Procedimiento */}
                                                    <div style={{
                                                        fontSize: isFullscreen ? '0.76rem' : '0.69rem',
                                                        fontWeight: 600,
                                                        color: isSuspended ? '#B91C1C' : '#334155',
                                                        textDecoration: isSuspended ? 'line-through' : 'none',
                                                        lineHeight: 1.2,
                                                        display: '-webkit-box',
                                                        WebkitLineClamp: heightPx > 95 ? 3 : 2,
                                                        WebkitBoxOrient: 'vertical',
                                                        overflow: 'hidden',
                                                    }}>
                                                        {s.descripcion || s.modulo || 'Procedimiento programado'}
                                                    </div>

                                                    {/* Médico y Obra Social si entra */}
                                                    {heightPx >= 82 && (
                                                        <div style={{
                                                            marginTop: 'auto',
                                                            fontSize: isFullscreen ? '0.7rem' : '0.64rem',
                                                            color: '#475569',
                                                            fontWeight: 600,
                                                            whiteSpace: 'nowrap',
                                                            overflow: 'hidden',
                                                            textOverflow: 'ellipsis',
                                                        }}>
                                                            {s.medico || '—'}{s.obra_social ? ` · ${s.obra_social}` : ''}
                                                        </div>
                                                    )}
                                                </button>
                                            );
                                        })}
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>
            </div>

            {/* ─── VENTANA EMERGENTE DE CONSULTA INDIVIDUAL (SOLO LECTURA) ─── */}
            {selectedSurgery && (() => {
                const st = getSurgeryStatusMeta(selectedSurgery);
                const isSuspended = st.key === 'suspendida';
                const horaFin = computeEndTime(selectedSurgery.hora_inicio, selectedSurgery.duracion_minutos);
                return (
                    <div
                        role="dialog"
                        aria-modal="true"
                        onClick={(e) => { if (e.target === e.currentTarget) setSelectedSurgery(null); }}
                        style={{
                            position: 'fixed', inset: 0, zIndex: 10095,
                            background: 'rgba(15, 23, 42, 0.55)', backdropFilter: 'blur(5px)',
                            display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px',
                        }}
                    >
                        <div style={{
                            width: 'min(540px, 100%)',
                            background: '#FFFFFF',
                            borderRadius: '16px',
                            overflow: 'hidden',
                            boxShadow: '0 24px 64px rgba(15, 23, 42, 0.3)',
                            border: '1px solid #CBD5E1',
                        }}>
                            {/* Header Modal */}
                            <div style={{
                                padding: '14px 18px',
                                background: isSuspended ? '#991B1B' : '#0D3B66',
                                color: '#FFFFFF',
                                display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px',
                            }}>
                                <div>
                                    <div style={{ fontSize: '0.68rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', opacity: 0.85 }}>
                                        Consulta de Cirugía · Solo Lectura
                                    </div>
                                    <h3 style={{
                                        margin: '2px 0 0', fontSize: '1.06rem', fontWeight: 800,
                                        textDecoration: isSuspended ? 'line-through' : 'none',
                                    }}>
                                        {selectedSurgery.nombre}
                                    </h3>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setSelectedSurgery(null)}
                                    aria-label="Cerrar"
                                    style={{
                                        width: '32px', height: '32px', borderRadius: '50%', border: 'none',
                                        background: 'rgba(255,255,255,0.18)', color: '#FFFFFF',
                                        display: 'inline-flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer',
                                    }}
                                >
                                    <X size={16} />
                                </button>
                            </div>

                            {/* Body Modal */}
                            <div style={{ padding: '18px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                                {isSuspended && (() => {
                                    const rawMotivo = (selectedSurgery.motivo || '').trim();
                                    const tagMatch = rawMotivo.match(/^\[([^\]]+)\]\s*(.*)$/s);
                                    const suspTipo = tagMatch ? tagMatch[1].trim() : null;
                                    const suspTexto = tagMatch ? tagMatch[2].trim() : rawMotivo;
                                    return (
                                        <div style={{
                                            padding: '10px 12px', borderRadius: '10px',
                                            background: '#FEF2F2', border: '1.5px solid #F87171',
                                            color: '#991B1B',
                                            display: 'flex', flexDirection: 'column', gap: '8px',
                                        }}>
                                            <div style={{
                                                fontSize: '0.82rem', fontWeight: 800,
                                                display: 'flex', alignItems: 'center', gap: '8px',
                                            }}>
                                                <AlertOctagon size={18} color="#DC2626" style={{ flexShrink: 0 }} />
                                                <span>CIRUGÍA SUSPENDIDA — Verificar reprogramación con Administración</span>
                                            </div>
                                            <div style={{
                                                padding: '8px 10px', borderRadius: '8px',
                                                background: '#FFFFFF', border: '1px solid #FECACA',
                                                display: 'flex', flexDirection: 'column', gap: '4px',
                                            }}>
                                                <div style={{
                                                    display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px',
                                                }}>
                                                    <span style={{
                                                        fontSize: '0.68rem', fontWeight: 800, color: '#991B1B',
                                                        textTransform: 'uppercase', letterSpacing: '0.04em',
                                                    }}>
                                                        Motivo de Suspensión
                                                    </span>
                                                    {suspTipo && (
                                                        <span style={{
                                                            fontSize: '0.66rem', fontWeight: 800,
                                                            padding: '2px 7px', borderRadius: '999px',
                                                            background: '#FEE2E2', color: '#B91C1C',
                                                            border: '1px solid #FCA5A5',
                                                        }}>
                                                            {suspTipo}
                                                        </span>
                                                    )}
                                                </div>
                                                {suspTexto ? (
                                                    <div style={{
                                                        fontSize: '0.84rem', fontWeight: 700, color: '#7F1D1D',
                                                        whiteSpace: 'pre-wrap', lineHeight: 1.4,
                                                    }}>
                                                        {suspTexto}
                                                    </div>
                                                ) : suspTipo ? (
                                                    <div style={{ fontSize: '0.78rem', fontWeight: 600, color: '#991B1B', fontStyle: 'italic' }}>
                                                        Sin detalle adicional registrado en SALUS.
                                                    </div>
                                                ) : (
                                                    <div style={{ fontSize: '0.78rem', fontWeight: 500, color: '#94A3B8', fontStyle: 'italic' }}>
                                                        Sin motivo de suspensión registrado en SALUS.
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                    );
                                })()}

                                {/* Estado Administrativo */}
                                <div style={{
                                    display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                                    padding: '10px 12px', borderRadius: '10px',
                                    background: st.bg, border: `1px solid ${st.border}`,
                                }}>
                                    <span style={{ fontSize: '0.76rem', fontWeight: 700, color: '#475569' }}>Estado Administrativo</span>
                                    <span style={{
                                        fontSize: '0.82rem', fontWeight: 800, color: st.color,
                                        display: 'inline-flex', alignItems: 'center', gap: '5px',
                                    }}>
                                        <span>{st.icon}</span>
                                        <span>{st.label}</span>
                                    </span>
                                </div>

                                {/* Ficha técnica */}
                                <div style={{
                                    display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px',
                                    padding: '12px', borderRadius: '10px',
                                    background: '#F8FAFC', border: '1px solid #E2E8F0', fontSize: '0.8rem',
                                }}>
                                    <div style={{ gridColumn: '1 / -1' }}>
                                        <div style={{ fontSize: '0.68rem', fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>Procedimiento Programado</div>
                                        <div style={{ fontWeight: 800, color: '#0F172A', marginTop: '2px' }}>
                                            {selectedSurgery.descripcion || selectedSurgery.modulo || '—'}
                                        </div>
                                    </div>
                                    <div>
                                        <div style={{ fontSize: '0.68rem', fontWeight: 700, color: '#64748B', textTransform: 'uppercase', display: 'flex', alignItems: 'center', gap: '4px' }}>
                                            <Building2 size={11} /> Quirófano / Sala
                                        </div>
                                        <div style={{ fontWeight: 800, color: '#0D3B66', marginTop: '2px' }}>
                                            {normalizeRoomKey(selectedSurgery.sala_quirofano)} · {selectedSurgery.grupo_agendas || 'Quirófano'}
                                        </div>
                                    </div>
                                    <div>
                                        <div style={{ fontSize: '0.68rem', fontWeight: 700, color: '#64748B', textTransform: 'uppercase', display: 'flex', alignItems: 'center', gap: '4px' }}>
                                            <Clock size={11} /> Horario Programado
                                        </div>
                                        <div style={{ fontWeight: 800, color: '#0F172A', marginTop: '2px' }}>
                                            {selectedSurgery.hora_inicio || 'Sin horario'}{horaFin ? ` a ${horaFin} hs` : ''} ({selectedSurgery.duracion_minutos || 60} min)
                                        </div>
                                    </div>
                                    <div>
                                        <div style={{ fontSize: '0.68rem', fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>Profesional / Cirujano</div>
                                        <div style={{ fontWeight: 700, color: '#334155', marginTop: '2px' }}>{selectedSurgery.medico || '—'}</div>
                                    </div>
                                    <div>
                                        <div style={{ fontSize: '0.68rem', fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>Obra Social</div>
                                        <div style={{ fontWeight: 700, color: '#334155', marginTop: '2px' }}>{selectedSurgery.obra_social || 'Particular / Sin especificar'}</div>
                                    </div>
                                </div>

                                {/* INSTRUCCIONES DE ADMINISTRACIÓN PARA QUIRÓFANO */}
                                <div style={{
                                    padding: '12px 14px', borderRadius: '10px',
                                    background: selectedSurgery.instrucciones_quirofano ? '#EFF6FF' : '#F8FAFC',
                                    border: selectedSurgery.instrucciones_quirofano ? '1.5px solid #3B82F6' : '1px solid #E2E8F0',
                                }}>
                                    <div style={{
                                        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                                        gap: '8px', marginBottom: '6px',
                                    }}>
                                        <span style={{
                                            fontSize: '0.73rem', fontWeight: 800, color: '#0D3B66',
                                            textTransform: 'uppercase', display: 'inline-flex', alignItems: 'center', gap: '5px',
                                        }}>
                                            <ClipboardList size={14} /> Instrucciones de Administración para Quirófano
                                        </span>
                                        {selectedSurgery.instrucciones_quirofano_at && (
                                            <span style={{ fontSize: '0.67rem', color: '#1E40AF', fontWeight: 600 }}>
                                                {selectedSurgery.instrucciones_quirofano_por || 'ADM'} · {new Date(selectedSurgery.instrucciones_quirofano_at).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                                            </span>
                                        )}
                                    </div>
                                    {selectedSurgery.instrucciones_quirofano ? (
                                        <p style={{ margin: 0, fontSize: '0.86rem', fontWeight: 600, color: '#0F172A', lineHeight: 1.5, whiteSpace: 'pre-line' }}>
                                            {selectedSurgery.instrucciones_quirofano}
                                        </p>
                                    ) : (
                                        <p style={{ margin: 0, fontSize: '0.78rem', color: '#64748B', display: 'flex', alignItems: 'center', gap: '6px' }}>
                                            <Info size={14} /> Sin instrucciones particulares cargadas por Administración para esta cirugía.
                                        </p>
                                    )}
                                </div>

                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: '4px' }}>
                                    <span style={{ fontSize: '0.7rem', color: '#94A3B8', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                                        <ShieldCheck size={12} /> Modo Solo Lectura — Servicio de Quirófano
                                    </span>
                                    <button
                                        type="button"
                                        onClick={() => setSelectedSurgery(null)}
                                        style={{
                                            padding: '8px 18px', borderRadius: '8px', border: 'none',
                                            background: '#0D3B66', color: '#FFFFFF',
                                            fontSize: '0.8rem', fontWeight: 700, cursor: 'pointer',
                                        }}
                                    >
                                        Cerrar
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>
                );
            })()}
        </div>
    );
}
