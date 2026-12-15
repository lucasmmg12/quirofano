import { useState, useRef, useCallback, useEffect, useMemo, lazy, Suspense } from 'react';
import { v4 as uuidv4 } from 'uuid';
import Sidebar from './components/Sidebar.jsx';
import PatientHeader from './components/PatientHeader.jsx';
import PracticeSearch from './components/PracticeSearch.jsx';
import Cart from './components/Cart.jsx';
import PrintTemplate from './components/PrintTemplate.jsx';
import PrintTemplateInternacion from './components/PrintTemplateInternacion.jsx';
import InternacionSearch from './components/InternacionSearch.jsx';
import WhatsAppModal from './components/WhatsAppModal.jsx';
import LoginScreen from './components/LoginScreen.jsx';
import ChangePasswordModal from './components/ChangePasswordModal.jsx';
import UserProfileModal from './components/UserProfileModal.jsx';
import { getTodayISO } from './utils/searchUtils';
import { sendWhatsAppMessage, formatOrderForWhatsApp } from './services/builderbotApi';
import { createOrder, markOrderPrinted, markOrderSent, fetchOrderHistory } from './services/dataService';
import { getCurrentUser, logout as authLogout, verifyActiveUserSession, reclaimCurrentUserSession, DEFAULT_GEO_EXEMPT_USERS, getGeoExemptUsers, isUserGeoExempt } from './services/authService';
import { logAction } from './services/auditService';
import { subscribeToAllIncoming, fetchUnreadCounts } from './services/chatService';
import { Clock, Printer, Send, CheckCircle, LogOut, KeyRound, ChevronDown, ChevronRight, RotateCcw, Moon, Sun, Menu, X, AlertCircle, Info, Home as HomeIcon, Laptop, Monitor, MapPin, MapPinOff, ShieldCheck, RefreshCw, Lock } from 'lucide-react';
import SnowBackground from './components/SnowBackground';
import IdleHomerOverlay from './components/IdleHomerOverlay.jsx';
import BetoWidget from './components/BetoWidget.jsx';
import CommandPalette from './components/CommandPalette.jsx';
import HelpButton from './components/HelpButton.jsx';
import SystemOutageReporter from './components/SystemOutageReporter.jsx';
import SystemAlertBanner from './components/SystemAlertBanner.jsx';
import WelcomeOnboarding from './components/WelcomeOnboarding.jsx';
import ModuleOnboarding from './components/ModuleOnboarding.jsx';
import FrojoCelebration from './components/FrojoCelebration.jsx';
import BetoGuidePopup from './components/Gobernanza/BetoGuidePopup.jsx';
import { canUserAccessContactCenter, isContactCenterExclusiveAgent, MASTER_ADMINS } from './services/contactCenterService';
import { startSession, endSession, trackModuleChange, subscribeTelemetry, requestAndRecordGeolocation } from './lib/activityTracker';
import { supabase } from './lib/supabase';
import { Routes, Route, Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import './App.css';

// Lazy-loaded modules (code-splitting bajo demanda para minimizar RAM y tiempo de arranque)
const SurgeryPanel = lazy(() => import('./components/SurgeryPanel.jsx'));
const ConfigPanel = lazy(() => import('./components/ConfigPanel.jsx'));
const HomePanel = lazy(() => import('./components/HomePanel.jsx'));
const NomencladorView = lazy(() => import('./components/NomencladorView.jsx'));
const TemplateManager = lazy(() => import('./components/TemplateManager.jsx'));
const MessagingPanel = lazy(() => import('./components/MessagingPanel.jsx'));
const PedidosMarcela = lazy(() => import('./components/PedidosMarcela.jsx'));
const MetricsPanel = lazy(() => import('./components/MetricsPanel.jsx'));
const TurnoAdminPanel = lazy(() => import('./components/TurnoAdminPanel.jsx'));
const PublicRecepcionView = lazy(() => import('./components/PublicRecepcionView.jsx'));
const PublicFichasAdmisionesView = lazy(() => import('./components/PublicFichasAdmisionesView.jsx'));
const FichasAdmisionesPanel = lazy(() => import('./components/FichasAdmisionesPanel.jsx'));
const DeudasPanel = lazy(() => import('./components/DeudasPanel.jsx'));
const AltasPanel = lazy(() => import('./components/AltasPanel.jsx'));
const GuardiaOperativaPanel = lazy(() => import('./components/GuardiaOperativa/GuardiaOperativaPanel.jsx'));
const FacturacionPanel = lazy(() => import('./components/FacturacionPanel.jsx'));
const TxtProvinciaPanel = lazy(() => import('./components/TxtProvinciaPanel.jsx'));
const AsignacionPanel = lazy(() => import('./components/AsignacionPanel.jsx'));
const ConsultasPanel = lazy(() => import('./components/ConsultasPanel.jsx'));
const AuditoriaHistoriasPanel = lazy(() => import('./components/AuditoriaHistoriasPanel.jsx'));
const AuditoriaPDFPanel = lazy(() => import('./components/AuditoriaPDFPanel.jsx'));
const BetoPanel = lazy(() => import('./components/BetoPanel.jsx'));
const PublicSimonChat = lazy(() => import('./components/simon/PublicSimonChat.jsx'));
const AsociacionesEntregaPanel = lazy(() => import('./components/AsociacionesEntregaPanel.jsx'));
const CirugiasOsParticularidadesPanel = lazy(() => import('./components/CirugiasOsParticularidadesPanel.jsx'));
const QuirofanoBloquePanel = lazy(() => import('./components/QuirofanoBloquePanel.jsx'));
const LaboratoriosPanel = lazy(() => import('./components/LaboratoriosPanel.jsx'));
const LabPortal = lazy(() => import('./components/LabPortal.jsx'));
const ManualProcedimientos = lazy(() => import('./components/ManualProcedimientos.jsx'));
const DocumentosPanel = lazy(() => import('./components/DocumentosPanel.jsx'));
const PacientesPanel = lazy(() => import('./components/PacientesPanel.jsx'));
const UserSecurityAdminPanel = lazy(() => import('./components/UserSecurityAdminPanel.jsx'));
const ActivosPanel = lazy(() => import('./components/ActivosPanel.jsx'));
const EquipoAuditoriaView = lazy(() => import('./components/EquipoAuditoriaView.jsx'));
const GobernanzaPanel = lazy(() => import('./components/GobernanzaPanel.jsx'));
const GobernanzaIndicadoresPanel = lazy(() => import('./components/Gobernanza/GobernanzaIndicadoresPanel.jsx'));
const LiquidacionesPanel = lazy(() => import('./components/LiquidacionesPanel.jsx'));
const PublicRecordView = lazy(() => import('./components/PublicShare/PublicRecordView.jsx'));
const PortalPacienteApp = lazy(() => import('./portal-paciente/index.jsx'));
const RecetarioElectronicoPanel = lazy(() => import('./components/RecetarioElectronicoPanel.jsx'));
const PublicRecetaPrestacionView = lazy(() => import('./components/Recetario/PublicRecetaPrestacionView.jsx'));
const ContactCenterPanel = lazy(() => import('./components/ContactCenter/ContactCenterPanel.jsx'));
const RecepcionView = lazy(() => import('./components/RecepcionView.jsx'));
const TurnoKiosco = lazy(() => import('./components/TurnoKiosco.jsx'));

function ModuleLoadingFallback() {
    return (
        <div style={{
            display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
            minHeight: '45vh', gap: '12px', color: '#64748B', fontFamily: "'Inter', -apple-system, sans-serif"
        }}>
            <RefreshCw size={28} className="animate-spin" style={{ color: '#003B73' }} />
            <span style={{ fontSize: '0.84rem', fontWeight: 600 }}>Cargando módulo...</span>
        </div>
    );
}

// Wrappers for path params
function EquipoAuditoriaViewWrapper() {
    const { equipoId } = useParams();
    return <EquipoAuditoriaView equipoId={equipoId} />;
}

function LegacyLabRedirect() {
    const { hash } = useParams();
    try {
        const labName = decodeURIComponent(atob(hash));
        const slugMap = {
            'LDA - Dra. Aguero o Dra Rios': 'aguero',
            'LAB. CEDAP': 'cedap',
            'LAB.INST.PATOLOG.CUYO': 'cuyo',
        };
        const slug = slugMap[labName];
        if (slug) {
            return <Navigate to={`/lab/${slug}`} replace />;
        }
    } catch (e) {
        // ignore
    }
    return <div style={{ padding: '40px', textAlign: 'center' }}>Enlace público inválido.</div>;
}

function LabPortalWrapper() {
    const { labSlug } = useParams();
    return <LabPortal labSlug={labSlug} />;
}

const HERMOSA_MANANA_DATE = '2026-11-24';
const HERMOSA_MANANA_USERS = ['ctorres', 'gcortez', 'frojo', 'lmarinero'];

function isHermosaMananaToday() {
    try {
        const argDate = new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
        return argDate === HERMOSA_MANANA_DATE;
    } catch {
        return false;
    }
}

function getHermosaMananaUsername(user) {
    return String(user?.usuario || '').toLowerCase().trim().split('@')[0];
}

export default function AppRoot() {
    const [currentUser, setCurrentUser] = useState(() => getCurrentUser());
    const [displacedConflict, setDisplacedConflict] = useState(null);
    const [reclaimingSession, setReclaimingSession] = useState(false);
    const [hermosaMananaOpen, setHermosaMananaOpen] = useState(false);

    // Solo hoy (2026-11-24): obligar a reingresar 1 vez a ctorres, gcortez y frojo para que vean la imagen al loguearse
    useEffect(() => {
        if (!currentUser || !isHermosaMananaToday()) return;
        const uname = getHermosaMananaUsername(currentUser);
        if (!HERMOSA_MANANA_USERS.includes(uname)) return;
        const key = `admqui_hermosa_manana_relogin_${HERMOSA_MANANA_DATE}_${uname}`;
        try {
            if (localStorage.getItem(key) !== 'done') {
                authLogout();
                setCurrentUser(null);
            }
        } catch {
            // ignore storage errors
        }
    }, [currentUser]);

    const handleLogin = useCallback((user) => {
        if (typeof window !== 'undefined') {
            window.__merentielCountedThisLoad = false;
        }
        setDisplacedConflict(null);
        setCurrentUser(user);
        if (isHermosaMananaToday()) {
            const uname = getHermosaMananaUsername(user);
            if (HERMOSA_MANANA_USERS.includes(uname)) {
                try {
                    localStorage.setItem(`admqui_hermosa_manana_relogin_${HERMOSA_MANANA_DATE}_${uname}`, 'done');
                } catch {}
                setHermosaMananaOpen(true);
            }
        }
        // Start activity tracking session
        startSession(user);
    }, []);

    const handleLogout = useCallback(async () => {
        setDisplacedConflict(null);
        await logAction('logout', { usuario: currentUser?.usuario });
        await endSession();
        authLogout();
        setCurrentUser(null);
    }, [currentUser]);

    const handleReclaimSessionHere = useCallback(async () => {
        if (!currentUser) return;
        try {
            setReclaimingSession(true);
            const updatedUser = await reclaimCurrentUserSession(currentUser);
            setCurrentUser(updatedUser);
            setDisplacedConflict(null);
            await logAction('concurrent_session_reclaimed', {
                usuario: currentUser.usuario,
            });
        } catch (err) {
            console.error('[AppRoot] Error reclamando sesión:', err);
            await handleLogout();
        } finally {
            setReclaimingSession(false);
        }
    }, [currentUser, handleLogout]);

    // Sincronización multi-ventana en la MISMA PC (localStorage 'admqui_session')
    useEffect(() => {
        const handleStorageSync = (e) => {
            if (e.key !== 'admqui_session') return;
            if (!e.newValue) {
                setDisplacedConflict(null);
                setCurrentUser(null);
                return;
            }
            try {
                const syncedUser = JSON.parse(e.newValue);
                if (syncedUser?.id && syncedUser?.usuario) {
                    sessionStorage.setItem('admqui_session', e.newValue);
                    setDisplacedConflict(null);
                    setCurrentUser(syncedUser);
                }
            } catch {
                // ignore malformed storage payload
            }
        };
        window.addEventListener('storage', handleStorageSync);
        return () => window.removeEventListener('storage', handleStorageSync);
    }, []);

    // Verificación continua en vivo del estado de la cuenta y bloqueo de sesiones simultáneas en distinta PC
    useEffect(() => {
        if (!currentUser?.id) return;
        let cancelled = false;

        const checkAccountAndSession = async () => {
            const status = await verifyActiveUserSession(currentUser.id, currentUser.sessionToken);
            if (cancelled) return;

            if (status.active === false || status.invalidSession || status.status === 'invalid_session') {
                await logAction('forced_logout_account_disabled', { usuario: currentUser.usuario, reason: status.status || 'invalid_session' });
                await endSession();
                authLogout();
                setDisplacedConflict(null);
                setCurrentUser(null);
                return;
            }

            if (status.status === 'displaced') {
                setDisplacedConflict({
                    otherDeviceLabel: status.otherDeviceLabel || 'Otra PC / Dispositivo',
                    otherStartedAt: status.otherStartedAt,
                    otherLastHeartbeat: status.otherLastHeartbeat,
                });
            } else if (status.status === 'ok') {
                setDisplacedConflict(null);
                const needsSync =
                    (status.sessionToken && status.sessionToken !== currentUser.sessionToken) ||
                    (status.usuario && status.usuario !== currentUser.usuario) ||
                    (status.nombre && status.nombre !== currentUser.nombre) ||
                    (status.iniciales && status.iniciales !== currentUser.iniciales) ||
                    (status.rol && status.rol !== currentUser.rol);
                if (needsSync) {
                    setCurrentUser(prev => prev ? {
                        ...prev,
                        ...(status.sessionToken ? { sessionToken: status.sessionToken } : {}),
                        ...(status.usuario ? { usuario: status.usuario } : {}),
                        ...(status.nombre ? { nombre: status.nombre } : {}),
                        ...(status.iniciales ? { iniciales: status.iniciales } : {}),
                        ...(status.rol ? { rol: status.rol } : {}),
                    } : prev);
                }
            }
        };

        checkAccountAndSession();
        const intervalId = setInterval(checkAccountAndSession, 8000);
        const onFocus = () => checkAccountAndSession();
        window.addEventListener('focus', onFocus);

        return () => {
            cancelled = true;
            clearInterval(intervalId);
            window.removeEventListener('focus', onFocus);
        };
    }, [currentUser?.id, currentUser?.usuario, currentUser?.sessionToken]);

    return (
        <>
            {currentUser && displacedConflict && (
                <div style={{
                    position: 'fixed', inset: 0, zIndex: 999999,
                    background: 'rgba(15, 23, 42, 0.78)', backdropFilter: 'blur(6px)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    padding: '20px', fontFamily: "'Inter', -apple-system, sans-serif",
                }}>
                    <div style={{
                        background: '#FFFFFF', borderRadius: '18px', width: '100%', maxWidth: '460px',
                        padding: '28px 26px', boxShadow: '0 25px 60px rgba(0, 0, 0, 0.35)',
                        border: '1px solid #E2E8F0', textAlign: 'center',
                    }}>
                        <div style={{
                            width: '60px', height: '60px', borderRadius: '50%',
                            background: '#FEF3C7', border: '2px solid #F59E0B',
                            display: 'flex', alignItems: 'center', justifyContent: 'center',
                            margin: '0 auto 14px', color: '#D97706',
                        }}>
                            <Monitor size={30} />
                        </div>

                        <div style={{
                            display: 'inline-flex', alignItems: 'center', gap: '6px',
                            padding: '4px 12px', borderRadius: '999px',
                            background: '#FEF3C7', color: '#B45309',
                            fontSize: '0.72rem', fontWeight: 800, marginBottom: '10px',
                            textTransform: 'uppercase', letterSpacing: '0.4px',
                        }}>
                            <AlertCircle size={13} /> Control de Sesión Única
                        </div>

                        <h2 style={{ margin: '0 0 8px', fontSize: '1.22rem', fontWeight: 800, color: '#0F172A' }}>
                            Tenés Abierta una Sesión en Otra PC
                        </h2>

                        <p style={{ margin: '0 0 16px', fontSize: '0.84rem', color: '#475569', lineHeight: 1.5 }}>
                            Se detectó que el usuario <strong>@{currentUser.usuario}</strong> inició o mantiene activa una sesión en <strong>otra PC diferente</strong>. Podés abrir varias ventanas en la misma PC, pero por seguridad no se permite el uso simultáneo en 2 equipos distintos.
                        </p>

                        <div style={{
                            background: '#F8FAFC', border: '1.5px solid #E2E8F0',
                            borderRadius: '12px', padding: '12px 14px', marginBottom: '18px',
                            textAlign: 'left',
                        }}>
                            <div style={{ fontSize: '0.7rem', fontWeight: 800, color: '#64748B', textTransform: 'uppercase', marginBottom: '4px' }}>
                                Otro dispositivo detectado:
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.88rem', fontWeight: 800, color: '#0F172A' }}>
                                <Monitor size={16} color="#1E4078" />
                                <span>{displacedConflict.otherDeviceLabel || 'Otro dispositivo / navegador'}</span>
                            </div>
                            {displacedConflict.otherLastHeartbeat && (
                                <div style={{ fontSize: '0.73rem', color: '#059669', fontWeight: 600, marginTop: '4px' }}>
                                    ● Sesión activa ({new Date(displacedConflict.otherLastHeartbeat).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })})
                                </div>
                            )}
                        </div>

                        <div style={{
                            fontSize: '0.78rem', fontWeight: 700, color: '#334155',
                            marginBottom: '12px',
                        }}>
                            Elegí obligatoriamente una opción para continuar:
                        </div>

                        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                            <button
                                type="button"
                                disabled={reclaimingSession}
                                onClick={handleReclaimSessionHere}
                                style={{
                                    width: '100%', padding: '13px 16px', borderRadius: '10px', border: 'none',
                                    background: 'linear-gradient(135deg, #1E4078 0%, #1E3A8A 100%)',
                                    color: '#FFFFFF', fontSize: '0.86rem', fontWeight: 800,
                                    cursor: reclaimingSession ? 'not-allowed' : 'pointer',
                                    display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px',
                                    boxShadow: '0 4px 12px rgba(30, 64, 120, 0.25)',
                                }}
                            >
                                <CheckCircle size={17} />
                                {reclaimingSession
                                    ? 'Cerrando la otra sesión...'
                                    : 'Cerrar la sesión en el otro dispositivo y permanecer en este'}
                            </button>

                            <button
                                type="button"
                                disabled={reclaimingSession}
                                onClick={handleLogout}
                                style={{
                                    width: '100%', padding: '12px 16px', borderRadius: '10px',
                                    border: '1.5px solid #CBD5E1', background: '#FFFFFF',
                                    color: '#475569', fontSize: '0.83rem', fontWeight: 700,
                                    cursor: reclaimingSession ? 'not-allowed' : 'pointer',
                                    display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px',
                                }}
                            >
                                <LogOut size={16} />
                                Cerrar sesión en este dispositivo y mantener la otra
                            </button>
                        </div>
                    </div>
                </div>
            )}
            {hermosaMananaOpen && isHermosaMananaToday() && (
                <div
                    onClick={() => setHermosaMananaOpen(false)}
                    style={{
                        position: 'fixed',
                        inset: 0,
                        background: 'rgba(15, 23, 42, 0.82)',
                        backdropFilter: 'blur(6px)',
                        zIndex: 100001,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        padding: '20px',
                    }}
                >
                    <div
                        onClick={(e) => e.stopPropagation()}
                        style={{
                            background: '#FFFFFF',
                            borderRadius: '18px',
                            maxWidth: '540px',
                            width: '100%',
                            overflow: 'hidden',
                            boxShadow: '0 25px 60px rgba(0, 0, 0, 0.45)',
                            border: '2px solid #0284C7',
                            textAlign: 'center',
                        }}
                    >
                        <img
                            src="/hermosa-manana.jpeg"
                            alt="Hermosa mañana"
                            style={{
                                width: '100%',
                                maxHeight: '72vh',
                                objectFit: 'contain',
                                display: 'block',
                                background: '#0F172A',
                            }}
                        />
                        <div style={{ padding: '16px 20px', background: '#FFFFFF' }}>
                            <button
                                type="button"
                                onClick={() => setHermosaMananaOpen(false)}
                                style={{
                                    width: '100%',
                                    padding: '12px 20px',
                                    borderRadius: '10px',
                                    border: 'none',
                                    background: '#003B73',
                                    color: '#FFFFFF',
                                    fontSize: '0.92rem',
                                    fontWeight: 800,
                                    cursor: 'pointer',
                                    boxShadow: '0 4px 12px rgba(0, 59, 115, 0.25)',
                                }}
                            >
                                Continuar al sistema
                            </button>
                        </div>
                    </div>
                </div>
            )}
            <Suspense fallback={<ModuleLoadingFallback />}>
            <Routes>
            {/* Rutas públicas operativas acotadas (Tótem de Turnos, QR de Equipos, Validación de Recetas por Token y Laboratorios con su propio login) */}
            <Route path="/turno" element={<TurnoKiosco />} />
            <Route path="/recepcion/equipo/:equipoId" element={<EquipoAuditoriaViewWrapper />} />
            <Route path="/prestacion" element={<PublicRecetaPrestacionView />} />
            <Route path="/prestacion/:token" element={<PublicRecetaPrestacionView />} />
            <Route path="/receta/:token" element={<PublicRecetaPrestacionView />} />
            <Route path="/share/*" element={<PublicRecordView />} />
            <Route path="/portal/*" element={<PortalPacienteApp />} />
            <Route path="/lab/:labSlug" element={<LabPortalWrapper />} />
            <Route path="/publico/laboratorio/:hash" element={<LegacyLabRedirect />} />
            <Route path="/simon-publico" element={<PublicSimonChat />} />
            <Route path="/public-simon" element={<PublicSimonChat />} />
            <Route path="/chat-simon" element={<PublicSimonChat />} />

            {/* Portales de Recepción y Fichas: requieren sesión iniciada del Sanatorio */}
            <Route path="/recepcion" element={
                !currentUser ? <LoginScreen onLogin={handleLogin} /> : <RecepcionView />
            } />
            <Route path="/recepcion/garantias" element={
                !currentUser ? <LoginScreen onLogin={handleLogin} /> : <PublicRecepcionView />
            } />
            <Route path="/recepcion/fichas" element={
                !currentUser ? <LoginScreen onLogin={handleLogin} /> : <PublicFichasAdmisionesView />
            } />
            <Route path="/entrega-fichas-publico" element={
                !currentUser ? <LoginScreen onLogin={handleLogin} /> : <PublicFichasAdmisionesView />
            } />
            <Route path="/simon" element={
                !currentUser ? (
                    <PublicSimonChat />
                ) : (
                    <App currentUser={currentUser} onLogout={handleLogout} onUserUpdated={setCurrentUser} />
                )
            } />
            <Route path="*" element={
                !currentUser ? (
                    <LoginScreen onLogin={handleLogin} />
                ) : (
                    <App currentUser={currentUser} onLogout={handleLogout} onUserUpdated={setCurrentUser} />
                )
            } />
        </Routes>
            </Suspense>
        </>
    );
}


// View labels for breadcrumbs
const VIEW_LABELS = {
    inicio: 'Inicio',
    pedidos: 'Pedidos',
    recetario: 'Recetario Electrónico (ReNaPDiS)',
    mensajeria: 'Mensajería',
    cirugias: 'Control de Cirugías',
    nomenclador: 'Nomenclador',
    config: 'Configuración',
    templates: 'Plantillas WhatsApp',
    wa_status: 'Estado WhatsApp',
    metricas: 'Métricas',
    turnos: 'Cola de Turnos',
    deudas: 'Deudas',
    altas: '2. Control de Altas',
    guardia_operativa: 'Guardia Operativa (DxI & Internado)',
    facturacion: '3. Facturación',
    txt_provincia: 'Txt Provincia (OSP)',
    asignacion: 'Asignación',
    consultas: 'Consultas',
    auditoria_historias: 'Auditoría de Historias',
    beto: 'Simon IA',
    simon: 'Simon IA',
    beto_rules: 'Gestión de Reglas',
    asociaciones_entrega: 'Asociaciones Entrega',
    cirugias_particularidades_os: 'Particularidades OS',
    cirugias_quirofano: 'Quirófano — Bloque Quirúrgico',
    entrega_fichas: '1. Entrega de Fichas',
    laboratorios: 'Laboratorios',
    pedidos_marcela: 'Pedidos Especiales',
    beto_analytics: 'Beto Analytics',
    manual: 'Manual del Sistema',
    documentos: 'Documentos',
    pacientes: 'Pacientes',
    actividad_usuarios: 'Actividad de Usuarios',
    activos: 'Gestión de Activos',
    liquidaciones: 'Liquidaciones Médicas',
    contact_center: 'Contact Center',
    contact_center_chats: 'Contact Center - Chats',
    contact_center_portal: 'Contact Center - Portal del Paciente',
    contact_center_nueva: 'Contact Center - Nueva Conversación',
    contact_center_cancelaciones: 'Contact Center - Cancelaciones',
    turnos_online: 'Contact Center - Turnos',
    contact_center_metricas: 'Contact Center - Métricas y Costos',
    contact_center_incentivos: 'Contact Center - Incentivos y Productividad',
    contact_center_config: 'Contact Center - Configuración',
    contact_center_permisos: 'Contact Center - Permisos',
    gobernanza: 'Gobernanza de Datos',
    gobernanza_indicadores: 'Gobernanza UCI',
    usuarios_seguridad: 'Usuarios y Seguridad',
};

function App({ currentUser, onLogout, onUserUpdated }) {
    // Sidebar — persist active view across refreshes
    const [sidebarCollapsed, setSidebarCollapsed] = useState(() => localStorage.getItem('sidebar_collapsed') === 'true');
    // #4 Command Palette
    const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
    const betoWidgetRef = useRef(null);
    const [showFrojoCelebration, setShowFrojoCelebration] = useState(() => {
        if (currentUser?.usuario !== 'frojo') return false;
        if (Date.now() > new Date('2026-07-25T00:00:00-03:00').getTime()) return false;
        return true;
    });
    // GIF temporal de Merentiel (solo para ctorres, frojo y lmarinero, máximo 3 apariciones)
    const [merentielPopup, setMerentielPopup] = useState({ open: false, stage: 'countdown', countdownLoaded: false, count: 0, max: 3, ts: 0 });

    useEffect(() => {
        const rawUser = (currentUser?.usuario || '').toLowerCase().trim().split('@')[0];
        const targetUsers = ['ctorres', 'frojo', 'lmarinero'];
        if (!targetUsers.includes(rawUser)) {
            setMerentielPopup({ open: false, stage: 'countdown', countdownLoaded: false, count: 0, max: 3, ts: 0 });
            return;
        }
        if (typeof window !== 'undefined' && window.__merentielCountedThisLoad === rawUser) {
            return;
        }
        const storageKey = `admqui_merentiel_boca_v5_count_${rawUser}`;
        const prevCount = parseInt(localStorage.getItem(storageKey) || '0', 10) || 0;
        if (prevCount < 3) {
            const nextCount = prevCount + 1;
            localStorage.setItem(storageKey, String(nextCount));
            if (typeof window !== 'undefined') {
                window.__merentielCountedThisLoad = rawUser;
            }
            // Precargar el gif de Merentiel para transición instantánea al terminar los 4000ms del countdown
            const preloadImg = new window.Image();
            preloadImg.src = '/merentiel-cumbia.gif';
            setMerentielPopup({ open: true, stage: 'countdown', countdownLoaded: false, count: nextCount, max: 3, ts: Date.now() });
        } else {
            setMerentielPopup({ open: false, stage: 'countdown', countdownLoaded: false, count: prevCount, max: 3, ts: 0 });
        }
    }, [currentUser?.usuario]);

    // Transición automática de countdown.gif (4000ms desde que carga el GIF) -> merentiel-cumbia.gif + estética Boca
    useEffect(() => {
        if (!merentielPopup.open || merentielPopup.stage !== 'countdown' || !merentielPopup.countdownLoaded) return;
        const timer = setTimeout(() => {
            setMerentielPopup(prev => prev.open ? { ...prev, stage: 'merentiel', ts: Date.now() } : prev);
        }, 4000);
        return () => clearTimeout(timer);
    }, [merentielPopup.open, merentielPopup.stage, merentielPopup.countdownLoaded]);
    // Beto widget open state (controlled from sidebar avatar)
    const [betoWidgetOpen, setBetoWidgetOpen] = useState(false);
    // Router hooks
    const location = useLocation();
    const navigate = useNavigate();

    // Restricted viewer check (soporta tanto usuario histórico como rol en base de datos)
    const cleanUsernameLower = (currentUser?.usuario || '').toLowerCase().trim();
    const isUciOnly = cleanUsernameLower === 'naguilera' || currentUser?.rol === 'uci';
    const isGobernanzaDashboardOnly = ['pgarcia', 'pgarcia@sanatorioargentino.com.ar'].includes(cleanUsernameLower) || currentUser?.rol === 'gobernanza_dashboard';
    const isGobernanzaStrictOnly = ['franciscoromano89', 'franciscoromano89@gmail.com', 'fromano'].includes(cleanUsernameLower);
    const isGobernanzaOnly = isGobernanzaStrictOnly || ['gobernanza', 'gobernanza@sanatorioargentino.com.ar', 'mjpavia', 'mjpavia@sanatorioargentino.com.ar'].includes(cleanUsernameLower) || currentUser?.rol === 'gobernanza';

    // Derive activeView directly from the URL pathname
    // If it's "/" or unrecognized, it will default to 'inicio' visually (handled below)
    const pathSegments = location.pathname.split('/').filter(Boolean);
    const activeView = pathSegments.length === 0 ? 'inicio' : pathSegments[0];

    // Dark mode
    const [darkMode, setDarkMode] = useState(() => localStorage.getItem('dark_mode') === 'true');
    // UI Scale for Laptops vs 27" monitors ('auto' | 'compact' | 'normal')
    const [uiScale, setUiScale] = useState(() => localStorage.getItem('ui_scale_preference') || 'auto');
    // View transition key — bumps on view change to trigger CSS animation
    const [viewKey, setViewKey] = useState(0);
    // Mobile sidebar
    const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
    // Module preferences (onboarding)
    const [selectedModules, setSelectedModules] = useState(null); // null = loading/all
    const [needsModuleOnboarding, setNeedsModuleOnboarding] = useState(false); // flag: needs onboarding after welcome
    const [showModuleOnboarding, setShowModuleOnboarding] = useState(false);
    const [showModuleReconfig, setShowModuleReconfig] = useState(false);

    useEffect(() => {
        document.documentElement.setAttribute('data-theme', darkMode ? 'dark' : 'light');
        localStorage.setItem('dark_mode', darkMode);
    }, [darkMode]);

    useEffect(() => {
        if (uiScale === 'auto') {
            document.body.removeAttribute('data-ui-scale');
        } else {
            document.body.setAttribute('data-ui-scale', uiScale);
        }
        localStorage.setItem('ui_scale_preference', uiScale);
    }, [uiScale]);

    const cycleUiScale = () => {
        setUiScale(prev => {
            if (prev === 'auto') return 'compact';
            if (prev === 'compact') return 'normal';
            return 'auto';
        });
    };

    // Estado de geolocalización obligatoria por Ciberseguridad
    const [geoVerifyFeedback, setGeoVerifyFeedback] = useState(null);
    const [geoModalShake, setGeoModalShake] = useState(false);
    const [geoExemptUsers, setGeoExemptUsers] = useState(DEFAULT_GEO_EXEMPT_USERS);

    useEffect(() => {
        getGeoExemptUsers().then(list => {
            if (Array.isArray(list)) setGeoExemptUsers(list);
        }).catch(() => {});
    }, [currentUser?.usuario]);

    const handleManualVerifyGeolocation = useCallback(async () => {
        setGeoVerifyFeedback(null);
        setTelemetryState(prev => ({ ...prev, geo_checking: true }));
        const [ctx] = await Promise.all([
            requestAndRecordGeolocation(),
            new Promise(r => setTimeout(r, 400)),
        ]);
        if (!ctx || ctx.geo_permission !== 'granted') {
            setGeoModalShake(true);
            setTimeout(() => setGeoModalShake(false), 450);
            setGeoVerifyFeedback(prev => ({
                attempts: (prev?.attempts || 0) + 1,
                time: new Date().toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
                message: ctx?.geo_os_blocked
                    ? 'Aún no se ha activado la ubicación en tu sistema operativo (Windows / macOS). Activala en Configuración → Privacidad y seguridad → Ubicación.'
                    : 'Aún no se ha activado la ubicación en tu navegador. Primero tocá el botón de ubicación tachado arriba a la derecha en la barra de direcciones de Chrome, seleccioná "Permitir siempre" y luego volvé a verificar (o presioná Recargar página).',
            }));
        } else {
            setGeoVerifyFeedback(null);
        }
    }, []);
    const [telemetryState, setTelemetryState] = useState({
        geo_permission: 'prompt',
        geo_checked: false,
        geo_checking: false,
        geo_os_blocked: false,
    });

    useEffect(() => {
        const unsub = subscribeTelemetry((ctx) => {
            setTelemetryState({
                geo_permission: ctx.geo_permission || 'prompt',
                geo_checked: Boolean(ctx.geo_checked),
                geo_checking: Boolean(ctx.geo_checking),
                geo_os_blocked: Boolean(ctx.geo_os_blocked),
            });
        });

        requestAndRecordGeolocation();

        const onWindowFocus = () => {
            requestAndRecordGeolocation();
        };
        window.addEventListener('focus', onWindowFocus);

        return () => {
            unsub();
            window.removeEventListener('focus', onWindowFocus);
        };
    }, []);

    // Start activity tracking + fetch module preferences on mount
    useEffect(() => {
        if (currentUser) {
            const isContactCenterOnly = isContactCenterExclusiveAgent(currentUser);

            const initActivity = async () => {
                await startSession(currentUser);
                // Track initial module
                const initialView = (isGobernanzaDashboardOnly || isGobernanzaOnly || isUciOnly)
                    ? 'gobernanza_indicadores' 
                    : isContactCenterOnly 
                        ? 'contact_center' 
                        : (localStorage.getItem('active_view') || 'inicio');
                trackModuleChange(initialView, VIEW_LABELS[initialView] || initialView);
            };
            initActivity();
            
            if (isGobernanzaDashboardOnly) {
                setSelectedModules(['inicio', 'gobernanza_indicadores']);
                setNeedsModuleOnboarding(false);
                setShowModuleOnboarding(false);
                if (!['inicio', 'gobernanza_indicadores'].includes(activeView)) {
                    navigate('/gobernanza_indicadores', { replace: true });
                }
                return;
            }

            if (isGobernanzaOnly) {
                const GOB_ALLOWED_VIEWS = isGobernanzaStrictOnly
                    ? ['inicio', 'gobernanza', 'gobernanza_indicadores']
                    : ['inicio', 'gobernanza', 'gobernanza_indicadores', 'beto', 'simon', 'beto_rules', 'beto_analytics'];
                setSelectedModules(GOB_ALLOWED_VIEWS);
                setNeedsModuleOnboarding(false);
                setShowModuleOnboarding(false);
                if (!GOB_ALLOWED_VIEWS.includes(activeView)) {
                    navigate('/gobernanza_indicadores', { replace: true });
                }
                return;
            }

            if (isUciOnly) {
                const UCI_ALLOWED_VIEWS = ['inicio', 'gobernanza_indicadores', 'beto', 'simon', 'beto_rules', 'beto_analytics'];
                setSelectedModules(UCI_ALLOWED_VIEWS);
                setNeedsModuleOnboarding(false);
                setShowModuleOnboarding(false);
                if (!UCI_ALLOWED_VIEWS.includes(activeView)) {
                    navigate('/gobernanza_indicadores', { replace: true });
                }
                return;
            }

            if (isContactCenterOnly) {
                // Módulo Inicio, Contact Center y módulo Simon IA ENTERO (Chat, Reglas, Analytics)
                setSelectedModules(['inicio', 'contact_center', 'turnos_online', 'beto', 'beto_rules', 'beto_analytics']);
                setNeedsModuleOnboarding(false);
                setShowModuleOnboarding(false);
                const CC_AND_SIMON_VIEWS = [
                    'inicio',
                    'contact_center', 'contact_center_chats', 'contact_center_portal', 'contact_center_nueva', 'contact_center_cancelaciones', 'turnos_online', 'contact_center_metricas', 'contact_center_incentivos', 'contact_center_config',
                    'beto', 'simon', 'beto_rules', 'beto_analytics'
                ];
                if (!CC_AND_SIMON_VIEWS.includes(activeView)) {
                    navigate('/contact_center', { replace: true });
                }
                return;
            }

            const username = (currentUser?.usuario || '').toLowerCase().trim();
            if (MASTER_ADMINS.includes(username)) {
                setSelectedModules(null); // null = acceso total e irrestricto a todos los módulos
                setNeedsModuleOnboarding(false);
                setShowModuleOnboarding(false);
                return;
            }

            // Fetch module preferences
            supabase.from('user_module_preferences')
                .select('selected_modules, completed_onboarding')
                .eq('user_id', currentUser.id)
                .maybeSingle()
                .then(({ data }) => {
                    if (currentUser?.rol === 'personalizado') {
                        setSelectedModules(Array.isArray(data?.selected_modules) ? data.selected_modules : ['inicio']);
                        setNeedsModuleOnboarding(false);
                        setShowModuleOnboarding(false);
                        return;
                    }
                    if (data?.completed_onboarding) {
                        setSelectedModules(data.selected_modules || null);
                    } else {
                        // No preferences yet — defer to after WelcomeOnboarding closes
                        const alreadyShownWelcome = sessionStorage.getItem('admqui_onboarding_shown');
                        if (alreadyShownWelcome) {
                            // Welcome already dismissed this session → show module onboarding now
                            setShowModuleOnboarding(true);
                        } else {
                            // Welcome will show first → set flag for after it closes
                            setNeedsModuleOnboarding(true);
                        }
                    }
                })
                .catch(err => console.warn('[App] module prefs fetch error:', err));
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const setActiveView = useCallback((view, skipNavigate = false) => {
        setViewKey(k => k + 1);
        setMobileMenuOpen(false);
        // Use React Router for navigation if not triggered by Link
        if (!skipNavigate) {
            navigate(view === 'inicio' ? '/' : `/${view}`);
        }
        
        // Track module navigation
        trackModuleChange(view, VIEW_LABELS[view] || view);
        // Audit log click
        logAction('Clic', { modulo: view, label: VIEW_LABELS[view] || view });
    }, []);

    // Enforce module access control on activeView
    useEffect(() => {
        // Todos los usuarios tienen habilitado el Inicio ('inicio')
        if (activeView === 'inicio') return;

        const username = (currentUser?.usuario || '').toLowerCase().trim();
        const isContactCenterOnly = isContactCenterExclusiveAgent(currentUser);
        const CC_ALL_VIEWS = ['inicio', 'contact_center', 'contact_center_chats', 'contact_center_portal', 'contact_center_nueva', 'contact_center_cancelaciones', 'turnos_online', 'contact_center_metricas', 'contact_center_incentivos', 'contact_center_config'];

        if (isGobernanzaDashboardOnly) {
            if (!['inicio', 'gobernanza_indicadores'].includes(activeView)) {
                setActiveView('gobernanza_indicadores');
            }
            return;
        }

        if (isGobernanzaOnly) {
            const GOB_ALLOWED_VIEWS = isGobernanzaStrictOnly
                ? ['inicio', 'gobernanza', 'gobernanza_indicadores']
                : ['inicio', 'gobernanza', 'gobernanza_indicadores', 'beto', 'simon', 'beto_rules', 'beto_analytics'];
            if (!GOB_ALLOWED_VIEWS.includes(activeView)) {
                setActiveView('gobernanza_indicadores');
            }
            return;
        }

        if (isUciOnly) {
            const UCI_ALLOWED_VIEWS = ['inicio', 'gobernanza_indicadores', 'beto', 'simon', 'beto_rules', 'beto_analytics'];
            if (!UCI_ALLOWED_VIEWS.includes(activeView)) {
                setActiveView('gobernanza_indicadores');
            }
            return;
        }

        if (isContactCenterOnly) {
            // Inicio + Contact Center + Simon IA ENTERO
            const ALLOWED_VIEWS = [...CC_ALL_VIEWS, 'beto', 'simon', 'beto_rules', 'beto_analytics'];
            if (!ALLOWED_VIEWS.includes(activeView)) {
                setActiveView('contact_center');
            }
            return;
        }

        // Master Admins have full access to all views
        if (MASTER_ADMINS.includes(username) || currentUser?.rol === 'admin') {
            return;
        }

        // Rol Personalizado: acceso estricto a los módulos y submódulos asignados por el Administrador
        if (currentUser?.rol === 'personalizado' && Array.isArray(selectedModules)) {
            const CC_PARENT_ALLOWED = activeView === 'contact_center' && selectedModules.some(m => CC_ALL_VIEWS.includes(m));
            const CC_PORTAL_ALLOWED = activeView === 'contact_center_portal' && selectedModules.some(m => CC_ALL_VIEWS.includes(m));
            const GUARDIA_OP_ALLOWED = activeView === 'guardia_operativa' && ['guardia_operativa', 'guardia_operativa_internado', 'guardia_operativa_dxi'].some(m => selectedModules.includes(m));
            const CIRUGIAS_PART_ALLOWED = activeView === 'cirugias_particularidades_os' && selectedModules.includes('cirugias');
            const CIRUGIAS_QUI_ALLOWED = activeView === 'cirugias_quirofano' && (selectedModules.includes('cirugias_quirofano') || selectedModules.includes('cirugias'));
            const isAllowed = activeView === 'inicio' || selectedModules.includes(activeView) || CC_PARENT_ALLOWED || CC_PORTAL_ALLOWED || GUARDIA_OP_ALLOWED || CIRUGIAS_PART_ALLOWED || CIRUGIAS_QUI_ALLOWED;
            if (!isAllowed) {
                const firstRaw = selectedModules[0] || 'inicio';
                const firstAvailable = ['guardia_operativa_internado', 'guardia_operativa_dxi'].includes(firstRaw) ? 'guardia_operativa' : firstRaw;
                setActiveView(firstAvailable);
            }
            return;
        }

        // Simon IA: Acceso completo y público para todos los usuarios
        if (['beto', 'simon', 'beto_rules', 'beto_analytics'].includes(activeView)) {
            return;
        }

        if (!selectedModules || selectedModules.length === 0) return;
        const ALWAYS_VISIBLE = ['inicio', 'config'];
        let isVisible = true;

        if (selectedModules.length === 1 && selectedModules[0] === 'activos') {
            isVisible = activeView === 'activos' || activeView === 'inicio';
        } else {
            if (CC_ALL_VIEWS.includes(activeView)) isVisible = canUserAccessContactCenter(currentUser);
            else if (['config', 'manual'].includes(activeView)) isVisible = true;
            else if (activeView === 'actividad_usuarios' || activeView === 'usuarios_seguridad') isVisible = MASTER_ADMINS.includes(username) || currentUser?.rol === 'admin';
            // Simon IA: Acceso completo y público para todos los usuarios
            else if (['beto', 'simon', 'beto_rules', 'beto_analytics'].includes(activeView)) isVisible = true;
            else if (['gobernanza', 'gobernanza_indicadores'].includes(activeView)) isVisible = selectedModules.includes('gobernanza') || selectedModules.includes('gobernanza_indicadores');
            else if (activeView === 'guardia_operativa') isVisible = ['guardia_operativa', 'guardia_operativa_internado', 'guardia_operativa_dxi'].some(m => selectedModules.includes(m));
            else if (activeView === 'entrega_fichas') isVisible = selectedModules.includes('altas') || selectedModules.includes('facturacion') || selectedModules.includes('entrega_fichas');
            else if (activeView === 'cirugias_particularidades_os') isVisible = selectedModules.includes('cirugias_particularidades_os') || selectedModules.includes('cirugias');
            else if (activeView === 'cirugias_quirofano') isVisible = selectedModules.includes('cirugias_quirofano') || selectedModules.includes('cirugias');
            else if (activeView === 'recetario') isVisible = selectedModules.includes('pedidos') || selectedModules.includes('recetario') || selectedModules.includes('consultas') || selectedModules.includes('pacientes');
            else if (ALWAYS_VISIBLE.includes(activeView)) isVisible = true;
            else isVisible = selectedModules.includes(activeView);
        }

        if (activeView === 'activos' && !['soribarale', ...MASTER_ADMINS].includes(username)) {
            isVisible = false;
        }

        if (CC_ALL_VIEWS.includes(activeView) && !canUserAccessContactCenter(currentUser)) {
            isVisible = false;
        }

        if (!isVisible) {
            const firstAvailable = selectedModules[0] || 'inicio';
            setActiveView(firstAvailable);
        }
    }, [selectedModules, activeView, currentUser, setActiveView]);


    // Patient data
    const [patientData, setPatientData] = useState({
        nombre: '',
        obraSocial: '',
        afiliado: '',
        diagnostico: '',
        tratamiento: '',
        cirugia: '',
        fecha: getTodayISO(),
        medico: '',
    });

    // Cart items (unified — holds both prácticas and internación items)
    const [cartItems, setCartItems] = useState([]);

    // Print
    const printRef = useRef(null);
    const printInternacionRef = useRef(null);
    const [printItems, setPrintItems] = useState(null); // null = all, object = single

    // WhatsApp Modal
    const [showWhatsApp, setShowWhatsApp] = useState(false);

    // Change Password Modal
    const [showChangePassword, setShowChangePassword] = useState(false);
    const [showUserProfile, setShowUserProfile] = useState(false);

    // Toast notifications
    const [toasts, setToasts] = useState([]);

    // July 1st Meme Modal
    const [showJulioMeme, setShowJulioMeme] = useState(false);

    useEffect(() => {
        const today = new Date();
        // Activo desde "ahora" hasta el 2 de Julio de 2026 inclusive
        const endLimit = new Date('2026-07-02T23:59:59');
        
        if (today <= endLimit) {
            if (!sessionStorage.getItem('julio_meme_shown')) {
                setShowJulioMeme(true);
            }
        }
    }, []);

    const closeJulioMeme = () => {
        sessionStorage.setItem('julio_meme_shown', 'true');
        setShowJulioMeme(false);
    };

    // === GLOBAL UNREAD MESSAGE COUNT (persists across all views) ===
    const [globalUnreadCount, setGlobalUnreadCount] = useState(0);

    const addToast = useCallback((message, type = 'info') => {
        const id = uuidv4();
        setToasts(prev => [...prev, { id, message, type }]);
        setTimeout(() => {
            setToasts(prev => prev.filter(t => t.id !== id));
        }, 3500);
    }, []);

    // === GLOBAL NOTIFICATION SOUND (WhatsApp style) ===
    const playNotificationSound = useCallback(() => {
        try {
            const ctx = new (window.AudioContext || window.webkitAudioContext)();
            const osc1 = ctx.createOscillator();
            const gain1 = ctx.createGain();
            osc1.type = 'sine';
            osc1.frequency.value = 880;
            gain1.gain.setValueAtTime(0.15, ctx.currentTime);
            gain1.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.15);
            osc1.connect(gain1);
            gain1.connect(ctx.destination);
            osc1.start(ctx.currentTime);
            osc1.stop(ctx.currentTime + 0.15);
            const osc2 = ctx.createOscillator();
            const gain2 = ctx.createGain();
            osc2.type = 'sine';
            osc2.frequency.value = 1175;
            gain2.gain.setValueAtTime(0.12, ctx.currentTime + 0.12);
            gain2.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.3);
            osc2.connect(gain2);
            gain2.connect(ctx.destination);
            osc2.start(ctx.currentTime + 0.12);
            osc2.stop(ctx.currentTime + 0.3);
            setTimeout(() => ctx.close(), 500);
        } catch (e) { /* Audio not available */ }
    }, []);

    // Ref to track activeView inside realtime callback without re-subscribing
    const activeViewRef = useRef(activeView);
    useEffect(() => { activeViewRef.current = activeView; }, [activeView]);

    // === GLOBAL REALTIME SUBSCRIPTION — works from ANY view ===
    // Dependencies: only stable refs, so the channel stays open permanently
    useEffect(() => {
        // Load initial unread count
        fetchUnreadCounts().then(counts => {
            const total = Object.values(counts).reduce((sum, c) => sum + c, 0);
            setGlobalUnreadCount(total);
        }).catch(console.error);

        // Subscribe to ALL incoming messages globally
        const unsub = subscribeToAllIncoming((newMsg) => {
            if (newMsg.direction === 'incoming') {
                playNotificationSound();
                setGlobalUnreadCount(prev => prev + 1);
            }
        });

        return () => unsub();
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [playNotificationSound, addToast]);

    // Reset unread count when entering messaging view
    useEffect(() => {
        if (activeView === 'mensajeria') {
            // Refresh unread count when leaving messaging (it may have been marked as read)
            return () => {
                fetchUnreadCounts().then(counts => {
                    const total = Object.values(counts).reduce((sum, c) => sum + c, 0);
                    setGlobalUnreadCount(total);
                }).catch(console.error);
            };
        }
    }, [activeView]);

    // #4 — Ctrl+K listener for Command Palette
    useEffect(() => {
        const handler = (e) => {
            if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
                if (isUciOnly || isGobernanzaOnly || isGobernanzaDashboardOnly) return;
                e.preventDefault();
                setCommandPaletteOpen(prev => !prev);
            }
        };
        window.addEventListener('keydown', handler);
        return () => window.removeEventListener('keydown', handler);
    }, [isUciOnly, isGobernanzaOnly, isGobernanzaDashboardOnly]);

    // === CART OPERATIONS (unified: prácticas + internación) ===
    const handleAddToCart = useCallback((practice) => {
        setCartItems(prev => {
            // For internación items, use encabezado as uniqueness key to allow same code with different headers
            // For practices with customField (e.g. Interconsulta with specialty), always add as new line
            const hasCustomField = !!practice.customField;
            const matchKey = practice.isInternacion
                ? (item => item.code === practice.code && item.encabezado === practice.encabezado)
                : (item => item.code === practice.code && !item.isInternacion && !item.customField);

            const existing = !hasCustomField ? prev.find(matchKey) : null;
            if (existing) {
                addToast(`"${practice.name}" ya está en el carrito — cantidad incrementada`, 'info');
                return prev.map(item =>
                    matchKey(item) ? { ...item, quantity: item.quantity + 1 } : item
                );
            }

            addToast(`Agregado: ${practice.encabezado || practice.name}`, 'success');
            return [...prev, {
                id: uuidv4(),
                code: practice.code,
                name: practice.name,
                displayName: practice.encabezado || practice.name,
                category: practice.category,
                quantity: 1,
                date: patientData.fecha,
                customField: practice.customField || null,
                customLabel: practice.customLabel || null,
                customValue: '',
                // Internación-specific fields
                encabezado: practice.encabezado || null,
                isInternacion: practice.isInternacion || false,
            }];
        });
    }, [patientData.fecha, addToast]);

    const handleUpdateItem = useCallback((id, field, value) => {
        setCartItems(prev => prev.map(item => {
            if (item.id !== id) return item;

            const updated = { ...item, [field]: value };

            // Update displayName for custom fields
            if (field === 'customValue' && item.customField) {
                if (item.customField === 'specialty') {
                    updated.displayName = `Interconsulta de ${value}`;
                } else if (item.customField === 'days') {
                    updated.displayName = `Solicito autorización de prórroga por ${value} días desde fecha indicada`;
                } else if (item.customField === 'roman') {
                    updated.displayName = `Solicito autorización de complejidad de anestesia ${value}`;
                } else if (item.customField === 'text') {
                    updated.displayName = value ? `${item.name} - ${value.toUpperCase()}` : item.name;
                }
            }

            return updated;
        }));
    }, []);

    const handleRemoveItem = useCallback((id) => {
        setCartItems(prev => prev.filter(item => item.id !== id));
        addToast('Práctica eliminada del carrito', 'info');
    }, [addToast]);

    const handleClearCart = useCallback(() => {
        if (cartItems.length === 0) return;
        if (window.confirm(`¿Eliminar ${cartItems.length} práctica(s) del carrito?`)) {
            setCartItems([]);
            addToast('Carrito limpiado', 'info');
        }
    }, [cartItems.length, addToast]);

    // === PRINT OPERATIONS ===
    // Separate items by type for dual-template rendering
    const practiceItems = cartItems.filter(i => !i.isInternacion);
    const internacionItems = cartItems.filter(i => i.isInternacion);

    const handlePrint = useCallback(async (singleItem = null) => {
        setPrintItems(singleItem);
        // Save order to Supabase
        try {
            const itemsToSave = singleItem ? [singleItem] : cartItems;
            const order = await createOrder(patientData, itemsToSave);
            await markOrderPrinted(order.id);
            addToast('Pedido guardado en historial', 'success');
        } catch (e) {
            console.warn('No se pudo guardar en DB, imprimiendo igual:', e);
        }
        setTimeout(() => window.print(), 100);
    }, [patientData, cartItems, addToast]);

    const handlePrintAll = useCallback(() => {
        if (cartItems.length === 0) {
            addToast('El carrito está vacío', 'error');
            return;
        }
        handlePrint(null);
    }, [cartItems.length, handlePrint, addToast]);

    const handlePrintSingle = useCallback((item) => {
        handlePrint(item);
    }, [handlePrint]);

    // === WHATSAPP ===
    const handleSendWhatsApp = useCallback(async (phoneNumber) => {
        try {
            const content = formatOrderForWhatsApp(patientData, cartItems);
            await sendWhatsAppMessage({ content, number: phoneNumber });
            // Save to Supabase
            try {
                const order = await createOrder(patientData, cartItems);
                await markOrderSent(order.id, phoneNumber);
            } catch (e) {
                console.warn('No se pudo guardar en DB:', e);
            }
            addToast('Pedido enviado por WhatsApp exitosamente', 'success');
        } catch (error) {
            addToast('Error al enviar por WhatsApp: ' + error.message, 'error');
            throw error;
        }
    }, [patientData, cartItems, addToast]);


    // === HISTORIAL ===
    const [orderHistory, setOrderHistory] = useState([]);
    const [historialLoading, setHistorialLoading] = useState(false);
    const [expandedOrders, setExpandedOrders] = useState({});
    const [historialPrintData, setHistorialPrintData] = useState(null); // { patientData, items }
    const printHistorialRef = useRef(null);

    useEffect(() => {
        if (activeView === 'historial') {
            setHistorialLoading(true);
            fetchOrderHistory(50)
                .then(data => setOrderHistory(data || []))
                .catch(e => { console.error(e); addToast('Error al cargar historial', 'error'); })
                .finally(() => setHistorialLoading(false));
        }
    }, [activeView, addToast]);

    const toggleOrderExpand = useCallback((orderId) => {
        setExpandedOrders(prev => ({ ...prev, [orderId]: !prev[orderId] }));
    }, []);

    const handleReprintOrder = useCallback((order, singleItem = null) => {
        const pd = {
            nombre: order.nombre_paciente || '',
            obraSocial: order.obra_social || '',
            afiliado: order.afiliado || '',
            diagnostico: order.diagnostico || '',
            tratamiento: order.tratamiento || '',
            fecha: order.fecha || '',
            medico: order.medico || '',
        };

        const mapItem = (oi) => ({
            id: oi.id,
            code: oi.code,
            name: oi.name,
            displayName: oi.display_name || oi.name,
            category: oi.category,
            quantity: oi.quantity || 1,
            date: oi.fecha || order.fecha,
            customField: oi.custom_field,
            customValue: oi.custom_value,
            isInternacion: oi.category === 'internacion',
            encabezado: oi.display_name || oi.name,
        });

        if (singleItem) {
            setHistorialPrintData({ patientData: pd, items: null, singleItem: mapItem(singleItem) });
        } else {
            const items = (order.order_items || []).sort((a, b) => (a.position || 0) - (b.position || 0)).map(mapItem);
            setHistorialPrintData({ patientData: pd, items, singleItem: null });
        }

        setTimeout(() => window.print(), 150);
        addToast('Reimprimiendo pedido...', 'info');
    }, [addToast]);

    // Clear historial print data after printing so the normal PrintTemplate is restored
    useEffect(() => {
        const clearAfterPrint = () => setHistorialPrintData(null);
        window.addEventListener('afterprint', clearAfterPrint);
        return () => window.removeEventListener('afterprint', clearAfterPrint);
    }, []);

    return (
        <div className="app">
            {/* Bloqueo obligatorio por Ciberseguridad si la ubicación del navegador no está habilitada */}
            {telemetryState.geo_checked && telemetryState.geo_permission !== 'granted' && !isUserGeoExempt(currentUser?.usuario, geoExemptUsers) && (
                <div className="no-print" style={{
                    position: 'fixed', inset: 0, zIndex: 999998,
                    background: 'rgba(15, 23, 42, 0.84)', backdropFilter: 'blur(8px)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    padding: '20px', fontFamily: "'Inter', -apple-system, sans-serif",
                }}>
                    <div style={{
                        background: '#FFFFFF', borderRadius: '18px', width: '100%', maxWidth: '490px',
                        padding: '28px 26px', boxShadow: '0 25px 60px rgba(0, 0, 0, 0.42)',
                        border: geoVerifyFeedback ? '2px solid #EF4444' : '1px solid #E2E8F0', textAlign: 'center',
                        transform: geoModalShake ? 'translateX(-6px)' : 'translateX(0)',
                        transition: 'transform 0.1s ease-in-out, border-color 0.2s',
                    }}>
                        <div style={{
                            width: '155px', height: '175px', borderRadius: '0', overflow: 'visible',
                            background: 'transparent',
                            border: 'none', boxShadow: 'none',
                            display: 'flex', alignItems: 'center', justifyContent: 'center',
                            margin: '0 auto 14px',
                            color: telemetryState.geo_permission === 'denied' ? '#DC2626' : '#1E4078',
                        }}>
                            <img src="/beto-enojado.png" alt="Dr. Beto - Activar Ubicación" style={{ width: '100%', height: '100%', objectFit: 'contain', objectPosition: 'center bottom', display: 'block' }} />
                        </div>

                        <h2 style={{ margin: '0 0 8px', fontSize: '1.22rem', fontWeight: 800, color: '#0F172A' }}>
                            {telemetryState.geo_permission === 'denied'
                                ? 'Ubicación del Navegador Desactivada'
                                : 'Habilitá la Ubicación para Continuar'}
                        </h2>

                        <p style={{ margin: '0 0 16px', fontSize: '0.83rem', color: '#475569', lineHeight: 1.5 }}>
                            Estamos mejorando nuestra <strong>Ciberseguridad</strong>. Por políticas de seguridad y auditoría institucional de <strong>Sanatorio Argentino</strong>, el sistema no permite continuar sin activar el permiso de ubicación en tu navegador.
                        </p>

                        <div style={{
                            background: '#F8FAFC', border: '1.5px solid #E2E8F0',
                            borderRadius: '12px', padding: '14px 16px', marginBottom: '18px',
                            textAlign: 'left',
                        }}>
                            {telemetryState.geo_os_blocked ? (
                                <>
                                    <div style={{ fontSize: '0.74rem', fontWeight: 800, color: '#B91C1C', textTransform: 'uppercase', marginBottom: '8px' }}>
                                        ⚠️ Ubicación desactivada en tu Sistema Operativo:
                                    </div>
                                    <ol style={{ margin: 0, paddingLeft: '18px', fontSize: '0.8rem', color: '#334155', lineHeight: 1.6 }}>
                                        <li>Tu navegador tiene permiso, pero la ubicación de <strong>Windows / macOS</strong> está desactivada.</li>
                                        <li>Abrí <strong>Configuración de Windows → Privacidad y seguridad → Ubicación</strong>.</li>
                                        <li>Activá <strong>Servicios de ubicación</strong> y <strong>Permitir que las aplicaciones de escritorio accedan a tu ubicación</strong>.</li>
                                        <li>Volvé a esta pantalla y hacé clic en <strong>Verificar Ubicación Ahora</strong>.</li>
                                    </ol>
                                </>
                            ) : telemetryState.geo_permission === 'denied' ? (
                                <>
                                    <div style={{ fontSize: '0.74rem', fontWeight: 800, color: '#1E4078', textTransform: 'uppercase', marginBottom: '8px' }}>
                                        Pasos para activarla en Google Chrome (10 segundos):
                                    </div>

                                    {/* Mini guía visual de la barra de direcciones de Chrome */}
                                    <div style={{
                                        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                                        background: '#1E293B', color: '#E2E8F0', borderRadius: '999px',
                                        padding: '6px 12px', marginBottom: '10px', fontSize: '0.73rem',
                                        border: '1px solid #334155',
                                    }}>
                                        <span style={{ color: '#94A3B8', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                            sanatorioargentino.app/...
                                        </span>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
                                            <span style={{
                                                display: 'inline-flex', alignItems: 'center', gap: '4px',
                                                background: '#DC2626', color: '#FFFFFF',
                                                padding: '3px 8px', borderRadius: '999px',
                                                fontWeight: 800, fontSize: '0.7rem',
                                                boxShadow: '0 0 0 3px rgba(239, 68, 68, 0.35)',
                                            }}>
                                                <MapPinOff size={13} /> Tocá aquí a la derecha
                                            </span>
                                            <span style={{ color: '#94A3B8', fontSize: '0.82rem' }}>☆</span>
                                        </div>
                                    </div>

                                    <ol style={{ margin: 0, paddingLeft: '18px', fontSize: '0.8rem', color: '#334155', lineHeight: 1.65 }}>
                                        <li>
                                            En <strong>Google Chrome</strong>, desplazate hacia la <strong>derecha de la barra de direcciones</strong> (arriba, al lado de la estrella ☆) y tocá el <strong>botón de ubicación tachado</strong>{' '}
                                            <span style={{
                                                display: 'inline-flex', alignItems: 'center', verticalAlign: 'middle',
                                                background: '#FEE2E2', color: '#DC2626', padding: '2px 5px', borderRadius: '4px',
                                            }}>
                                                <MapPinOff size={13} />
                                            </span>.
                                        </li>
                                        <li>
                                            Marcá la opción <strong style={{ color: '#059669' }}>"Permitir siempre que este sitio acceda a tu ubicación"</strong> y tocá en <strong>"Hecho"</strong>.
                                        </li>
                                        <li>
                                            Presioná el botón azul <strong>"Ya activé la ubicación — Verificar ahora"</strong> aquí abajo.
                                        </li>
                                    </ol>
                                </>
                            ) : (
                                <>
                                    <div style={{ fontSize: '0.74rem', fontWeight: 800, color: '#1E4078', textTransform: 'uppercase', marginBottom: '8px' }}>
                                        ¿Cómo habilitarla ahora?
                                    </div>
                                    <ol style={{ margin: 0, paddingLeft: '18px', fontSize: '0.8rem', color: '#334155', lineHeight: 1.65 }}>
                                        <li>Hacé clic en el botón azul <strong>"Activar Ubicación Ahora"</strong> aquí abajo.</li>
                                        <li>En el cartel que mostrará tu navegador arriba a la izquierda, seleccioná <strong style={{ color: '#059669' }}>"Permitir"</strong> (o <em>Allow mientras se usa el sitio</em>).</li>
                                    </ol>
                                </>
                            )}
                        </div>

                        {geoVerifyFeedback && (
                            <div style={{
                                background: '#FEF2F2', border: '1.5px solid #FCA5A5',
                                borderRadius: '10px', padding: '11px 14px', marginBottom: '14px',
                                textAlign: 'left', display: 'flex', alignItems: 'flex-start', gap: '10px',
                            }}>
                                <AlertCircle size={18} color="#DC2626" style={{ flexShrink: 0, marginTop: '2px' }} />
                                <div style={{ fontSize: '0.78rem', color: '#991B1B', lineHeight: 1.45 }}>
                                    <div style={{ fontWeight: 800, color: '#DC2626', marginBottom: '2px' }}>
                                        ⚠️ Todavía no se ha activado la ubicación ({geoVerifyFeedback.time})
                                    </div>
                                    <div>{geoVerifyFeedback.message}</div>
                                </div>
                            </div>
                        )}

                        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                            <button
                                type="button"
                                disabled={telemetryState.geo_checking}
                                onClick={handleManualVerifyGeolocation}
                                style={{
                                    width: '100%', padding: '13px 16px', borderRadius: '10px', border: 'none',
                                    background: 'linear-gradient(135deg, #1E4078 0%, #2563EB 100%)',
                                    color: '#FFFFFF', fontSize: '0.88rem', fontWeight: 800,
                                    cursor: telemetryState.geo_checking ? 'wait' : 'pointer',
                                    display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px',
                                    boxShadow: '0 4px 12px rgba(30, 64, 120, 0.25)',
                                }}
                            >
                                <MapPin size={17} />
                                {telemetryState.geo_checking
                                    ? 'Verificando permiso de ubicación...'
                                    : telemetryState.geo_permission === 'denied'
                                        ? 'Ya activé la ubicación — Verificar ahora'
                                        : 'Activar Ubicación Ahora'}
                            </button>

                            <div style={{ display: 'flex', gap: '8px' }}>
                                <button
                                    type="button"
                                    onClick={() => window.location.reload()}
                                    style={{
                                        flex: 1, padding: '10px 12px', borderRadius: '10px',
                                        border: '1.5px solid #CBD5E1', background: '#F8FAFC',
                                        color: '#334155', fontSize: '0.8rem', fontWeight: 700,
                                        cursor: 'pointer',
                                        display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px',
                                    }}
                                >
                                    <RefreshCw size={14} />
                                    Recargar página
                                </button>

                                <button
                                    type="button"
                                    onClick={onLogout}
                                    style={{
                                        flex: 1, padding: '10px 12px', borderRadius: '10px',
                                        border: '1.5px solid #CBD5E1', background: '#FFFFFF',
                                        color: '#64748B', fontSize: '0.8rem', fontWeight: 700,
                                        cursor: 'pointer',
                                        display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px',
                                    }}
                                >
                                    <LogOut size={14} />
                                    Cerrar sesión
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* Mobile Sidebar Backdrop */}
            {mobileMenuOpen && <div className="sidebar--mobile-backdrop" onClick={() => setMobileMenuOpen(false)} />}

            <Sidebar
                collapsed={sidebarCollapsed}
                onToggle={() => setSidebarCollapsed(prev => { const next = !prev; localStorage.setItem('sidebar_collapsed', next); return next; })}
                activeView={activeView}
                onViewChange={setActiveView}
                unreadMessageCount={globalUnreadCount}
                className={mobileMenuOpen ? 'sidebar--mobile-open' : ''}
                onOpenBeto={() => setBetoWidgetOpen(true)}
                currentUser={currentUser}
                selectedModules={selectedModules}
            />

            <main className={`main ${sidebarCollapsed ? 'main--expanded' : ''}`}>
                {/* Top Bar */}
                <header className="topbar no-print" style={{ flexShrink: 0 }}>
                    {/* Background video */}
                    <div className="topbar__video-bg">
                        <video
                            src="/Blue_drop_moving_left_right_202606091400.mp4"
                            autoPlay
                            loop
                            muted
                            playsInline
                        />
                    </div>
                    {/* Mobile hamburger */}
                    <button
                        className="topbar__mobile-menu"
                        onClick={() => setMobileMenuOpen(true)}
                        style={{ display: 'none', alignItems: 'center', justifyContent: 'center', width: '28px', height: '28px', borderRadius: '6px', background: 'var(--neutral-50)', border: '1px solid var(--neutral-200)', cursor: 'pointer', color: 'var(--neutral-600)', marginRight: '6px' }}
                    >
                        <Menu size={15} />
                    </button>
                    <div className="topbar__left" style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                        <h1 className="topbar__title topbar__title--wave" style={{ margin: 0, whiteSpace: 'nowrap' }}>
                            {'Plataforma'.split('').map((char, i) => (
                                <span key={`a-${i}`} className="topbar__wave-letter topbar__title-accent" style={{ animationDelay: `${i * 0.08}s` }}>{char === ' ' ? '\u00A0' : char}</span>
                            ))}
                            <span className="topbar__wave-letter" style={{ animationDelay: `${10 * 0.08}s` }}>&nbsp;</span>
                            {'Sanatorio Argentino'.split('').map((char, i) => (
                                <span key={`s-${i}`} className="topbar__wave-letter" style={{ animationDelay: `${(11 + i) * 0.08}s` }}>{char === ' ' ? '\u00A0' : char}</span>
                            ))}
                        </h1>
                        {activeView !== 'inicio' && (
                            <span style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '0.75rem', color: 'var(--neutral-400)', fontWeight: 500, whiteSpace: 'nowrap' }}>
                                <ChevronRight size={12} />
                                <span style={{ color: 'var(--primary-500)', fontWeight: 600 }}>{VIEW_LABELS[activeView] || activeView}</span>
                                <HelpButton moduleId={activeView} />
                            </span>
                        )}
                        <span className="topbar__subtitle hide-mobile" style={{ fontSize: '0.68rem', color: 'var(--neutral-400)', borderLeft: '1px solid var(--neutral-200)', paddingLeft: '8px', marginLeft: '2px', whiteSpace: 'nowrap', lineHeight: 1 }}>
                            Sistema de gestión integral
                        </span>
                    </div>
                    <div className="topbar__right" style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <SystemOutageReporter currentUser={currentUser} addToast={addToast} />
                        {/* Dark Mode Toggle */}
                        <button
                            onClick={() => setDarkMode(d => !d)}
                            title={darkMode ? 'Modo claro' : 'Modo oscuro'}
                            style={{
                                width: '26px', height: '26px', borderRadius: '6px',
                                background: darkMode ? '#1E293B' : 'var(--neutral-50)',
                                border: `1px solid ${darkMode ? '#334155' : 'var(--neutral-200)'}`,
                                display: 'flex', alignItems: 'center', justifyContent: 'center',
                                cursor: 'pointer', color: darkMode ? '#FBBF24' : 'var(--neutral-500)',
                                transition: 'all 0.2s',
                            }}
                        >
                            {darkMode ? <Sun size={13} /> : <Moon size={13} />}
                        </button>
                        {/* Selector de Escala Adaptativa (Notebook 85% vs Monitor 27" 100%) */}
                        <button
                            onClick={cycleUiScale}
                            title={`Escala visual: ${uiScale === 'auto' ? 'Automática (Notebook 85% / Monitor 27" 100%)' : uiScale === 'compact' ? 'Forzado Compacto (85% para notebooks)' : 'Forzado Normal (100% para monitores grandes)'}`}
                            style={{
                                height: '26px',
                                padding: '0 7px',
                                borderRadius: '6px',
                                background: uiScale !== 'auto' 
                                    ? (darkMode ? '#1E3A8A' : '#EFF6FF') 
                                    : (darkMode ? '#1E293B' : 'var(--neutral-50)'),
                                border: `1px solid ${uiScale !== 'auto' ? '#3B82F6' : (darkMode ? '#334155' : 'var(--neutral-200)')}`,
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                                cursor: 'pointer',
                                color: uiScale !== 'auto' 
                                    ? (darkMode ? '#93C5FD' : '#2563EB') 
                                    : (darkMode ? '#94A3B8' : 'var(--neutral-500)'),
                                fontSize: '0.68rem',
                                fontWeight: 700,
                                transition: 'all 0.2s',
                            }}
                        >
                            {uiScale === 'compact' ? <Laptop size={13} /> : <Monitor size={13} />}
                            <span style={{ fontSize: '0.67rem' }}>
                                {uiScale === 'auto' ? 'Auto' : uiScale === 'compact' ? '85%' : '100%'}
                            </span>
                        </button>
                        <span className="topbar__date">
                            {new Date().toLocaleDateString('es-AR', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}
                        </span>
                        {/* User Badge + Personalizar Perfil + Logout */}
                        <div style={{
                            display: 'flex', alignItems: 'center', gap: '6px',
                            padding: '2px 4px 2px 8px',
                            background: 'var(--neutral-50)',
                            borderRadius: '14px',
                            border: '1px solid var(--neutral-200)',
                            height: '28px',
                        }}>
                            <button
                                type="button"
                                onClick={() => setShowUserProfile(true)}
                                title="Personalizar mi perfil, foto y número de celular"
                                style={{
                                    display: 'flex', alignItems: 'center', gap: '6px',
                                    background: 'none', border: 'none', padding: 0,
                                    cursor: 'pointer',
                                }}
                            >
                                <span style={{
                                    fontSize: '0.72rem', fontWeight: 600,
                                    color: 'var(--neutral-700)',
                                    whiteSpace: 'nowrap',
                                }}>
                                    {currentUser.nombre?.includes('@')
                                        ? currentUser.nombre.split('@')[0].replace(/^\w/, c => c.toUpperCase())
                                        : currentUser.nombre}
                                </span>
                                {currentUser.avatar_url ? (
                                    <img
                                        src={currentUser.avatar_url}
                                        alt={currentUser.nombre}
                                        style={{
                                            width: '22px', height: '22px', borderRadius: '50%',
                                            objectFit: 'cover', border: '1.5px solid #4F46E5',
                                        }}
                                    />
                                ) : (
                                    <div style={{
                                        width: '22px', height: '22px', borderRadius: '50%',
                                        background: 'linear-gradient(135deg, #1E4078, #2563EB)',
                                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                                        fontSize: '0.6rem', fontWeight: 800, color: '#fff',
                                    }}>
                                        {currentUser.iniciales}
                                    </div>
                                )}
                            </button>
                            <button
                                onClick={() => setShowUserProfile(true)}
                                title="Mi Perfil Personal / Cambiar contraseña"
                                style={{
                                    width: '20px', height: '20px', borderRadius: '50%',
                                    background: 'none', border: '1px solid var(--neutral-200)',
                                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                                    cursor: 'pointer', color: 'var(--neutral-400)',
                                    transition: 'all 0.2s',
                                }}
                                onMouseOver={e => { e.currentTarget.style.background = '#EEF2FF'; e.currentTarget.style.color = '#4F46E5'; e.currentTarget.style.borderColor = '#A5B4FC'; }}
                                onMouseOut={e => { e.currentTarget.style.background = 'none'; e.currentTarget.style.color = 'var(--neutral-400)'; e.currentTarget.style.borderColor = 'var(--neutral-200)'; }}
                            >
                                <KeyRound size={11} />
                            </button>
                            <button
                                onClick={onLogout}
                                title="Cerrar sesión"
                                style={{
                                    width: '20px', height: '20px', borderRadius: '50%',
                                    background: 'none', border: '1px solid var(--neutral-200)',
                                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                                    cursor: 'pointer', color: 'var(--neutral-400)',
                                    transition: 'all 0.2s',
                                }}
                                onMouseOver={e => { e.currentTarget.style.background = '#FEE2E2'; e.currentTarget.style.color = '#DC2626'; e.currentTarget.style.borderColor = '#FCA5A5'; }}
                                onMouseOut={e => { e.currentTarget.style.background = 'none'; e.currentTarget.style.color = 'var(--neutral-400)'; e.currentTarget.style.borderColor = 'var(--neutral-200)'; }}
                            >
                                <LogOut size={11} />
                            </button>
                        </div>
                    </div>
                </header>
                <SystemAlertBanner />

                {/* Content */}
                <Suspense fallback={<ModuleLoadingFallback />}>
                {activeView === 'inicio' && (
                    <HomePanel
                        key={viewKey}
                        onNavigate={setActiveView}
                        currentUser={currentUser}
                        selectedModules={selectedModules}
                        onOpenCommandPalette={() => setCommandPaletteOpen(true)}
                        onOpenProfile={() => setShowUserProfile(true)}
                    />
                )}

                {activeView === 'mensajeria' && (
                    <MessagingPanel addToast={addToast} currentUser={currentUser} />
                )}

                {activeView === 'pedidos' && (
                    <div className="content no-print">
                        <PatientHeader
                            patientData={patientData}
                            setPatientData={setPatientData}
                        />

                        {/* === Internación Search (encabezados institucionales) === */}
                        <InternacionSearch onAddToCart={handleAddToCart} />

                        {/* === Práctica Search (nomenclador general) === */}
                        <PracticeSearch onAddToCart={handleAddToCart} />

                        {/* === Carrito Unificado === */}
                        <Cart
                            items={cartItems}
                            onUpdateItem={handleUpdateItem}
                            onRemoveItem={handleRemoveItem}
                            onClearCart={handleClearCart}
                            onPrintAll={handlePrintAll}
                            onPrintSingle={handlePrintSingle}
                            onSendWhatsApp={() => {
                                if (cartItems.length === 0) {
                                    addToast('El carrito está vacío', 'error');
                                    return;
                                }
                                setShowWhatsApp(true);
                            }}
                        />
                    </div>
                )}

                {activeView === 'activos' && (
                    <ActivosPanel currentUser={currentUser} addToast={addToast} />
                )}

                {['contact_center', 'contact_center_chats', 'contact_center_portal', 'contact_center_nueva', 'contact_center_cancelaciones', 'turnos_online', 'contact_center_metricas', 'contact_center_config', 'contact_center_incentivos', 'contact_center_permisos'].includes(activeView) && canUserAccessContactCenter(currentUser) && (
                    <ContactCenterPanel 
                        currentUser={currentUser} 
                        addToast={addToast} 
                        initialTab={
                            activeView === 'contact_center_portal' ? 'portal_paciente' :
                            activeView === 'contact_center_nueva' ? 'nueva_conversacion' :
                            activeView === 'contact_center_cancelaciones' ? 'cancelaciones' :
                            activeView === 'turnos_online' ? 'turnos_online' :
                            activeView === 'contact_center_metricas' ? 'metricas' :
                            activeView === 'contact_center_config' ? 'configuracion' :
                            activeView === 'contact_center_incentivos' ? 'incentivos' :
                            activeView === 'contact_center_permisos' ? 'permisos' :
                            'conversaciones'
                        }
                        onTabChange={(tab) => {
                            const tabToView = {
                                conversaciones: 'contact_center_chats',
                                portal_paciente: 'contact_center_portal',
                                nueva_conversacion: 'contact_center_nueva',
                                cancelaciones: 'contact_center_cancelaciones',
                                turnos_online: 'turnos_online',
                                metricas: 'contact_center_metricas',
                                configuracion: 'contact_center_config',
                                incentivos: 'contact_center_incentivos',
                                permisos: 'contact_center_permisos',
                            };
                            if (tabToView[tab] && activeView !== tabToView[tab]) {
                                setActiveView(tabToView[tab]);
                            }
                        }}
                    />
                )}

                {activeView === 'historial' && (
                    <div className="content no-print">
                        <div className="cart animate-fade-in">
                            <div className="cart__header" style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', padding: '16px 24px 0 24px', overflow: 'hidden' }}>
                                <div className="cart__title-group" style={{ paddingBottom: '16px' }}>
                                    <div className="cart__icon-badge"><Clock size={18} /></div>
                                    <h3 className="cart__title">Historial de Pedidos</h3>
                                    <span className="cart__badge">{orderHistory.length} pedido{orderHistory.length !== 1 ? 's' : ''}</span>
                                </div>

                                {/* Ilustración Dr. Beto (Pedidos) */}
                                <div style={{
                                    display: 'flex',
                                    alignItems: 'flex-end',
                                    justifyContent: 'center',
                                    marginTop: '-10px',
                                    pointerEvents: 'none',
                                    userSelect: 'none'
                                }}>
                                    <img
                                        src="/pedidos-beto.png"
                                        alt="Dr. Beto - Pedidos"
                                        style={{
                                            height: '112px',
                                            width: 'auto',
                                            objectFit: 'contain',
                                            objectPosition: 'bottom center',
                                            display: 'block',
                                            filter: 'drop-shadow(0 6px 14px rgba(15, 41, 66, 0.14))'
                                        }}
                                    />
                                </div>
                            </div>
                            {historialLoading ? (
                                <div className="cart__empty-state"><p>Cargando...</p></div>
                            ) : orderHistory.length === 0 ? (
                                <div className="cart__empty-state">
                                    <Clock size={48} strokeWidth={1.2} />
                                    <h3>Sin pedidos registrados</h3>
                                    <p>Los pedidos impresos o enviados aparecerán aquí.</p>
                                </div>
                            ) : (
                                <div className="cart__table-wrapper">
                                    <table className="cart__table">
                                        <thead>
                                            <tr>
                                                <th className="cart__th" style={{ width: '36px' }}></th>
                                                <th className="cart__th">Paciente</th>
                                                <th className="cart__th">OS</th>
                                                <th className="cart__th">Prácticas</th>
                                                <th className="cart__th">Fecha</th>
                                                <th className="cart__th">Estado</th>
                                                <th className="cart__th" style={{ width: '100px', textAlign: 'center' }}>Acciones</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {orderHistory.map(order => (
                                                <>
                                                    <tr key={order.id} className="cart__row" style={{ cursor: 'pointer' }} onClick={() => toggleOrderExpand(order.id)}>
                                                        <td className="cart__td" style={{ textAlign: 'center', padding: '0 4px' }}>
                                                            {expandedOrders[order.id]
                                                                ? <ChevronDown size={16} style={{ color: 'var(--primary-500)', transition: 'transform 0.2s' }} />
                                                                : <ChevronRight size={16} style={{ color: 'var(--neutral-400)', transition: 'transform 0.2s' }} />
                                                            }
                                                        </td>
                                                        <td className="cart__td" style={{ fontWeight: 600 }}>{order.nombre_paciente}</td>
                                                        <td className="cart__td">{order.obra_social || '—'}</td>
                                                        <td className="cart__td">
                                                            {order.order_items?.length || 0} práctica{(order.order_items?.length || 0) !== 1 ? 's' : ''}
                                                        </td>
                                                        <td className="cart__td">
                                                            {new Date(order.created_at).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' })}
                                                        </td>
                                                        <td className="cart__td">
                                                            <span className={`patient-header__status patient-header__status--complete`} style={
                                                                order.status === 'sent' ? { background: '#dcfce7', color: '#16a34a' } :
                                                                    order.status === 'printed' ? { background: '#dbeafe', color: '#2563eb' } :
                                                                        { background: '#f1f5f9', color: '#64748b' }
                                                            }>
                                                                {order.status === 'sent' ? '✓ Enviado' : order.status === 'printed' ? '🖨 Impreso' : '● Creado'}
                                                            </span>
                                                        </td>
                                                        <td className="cart__td" style={{ textAlign: 'center' }}>
                                                            <button
                                                                className="cart__action-btn cart__action-btn--print"
                                                                onClick={(e) => { e.stopPropagation(); handleReprintOrder(order); }}
                                                                title="Reimprimir pedido completo"
                                                                style={{
                                                                    display: 'inline-flex', alignItems: 'center', gap: '4px',
                                                                    padding: '4px 10px', fontSize: '0.75rem', fontWeight: 600,
                                                                    borderRadius: '6px', border: '1px solid #93C5FD',
                                                                    background: '#EFF6FF', color: '#2563EB',
                                                                    cursor: 'pointer', transition: 'all 0.2s',
                                                                }}
                                                                onMouseOver={e => { e.currentTarget.style.background = '#DBEAFE'; e.currentTarget.style.borderColor = '#60A5FA'; }}
                                                                onMouseOut={e => { e.currentTarget.style.background = '#EFF6FF'; e.currentTarget.style.borderColor = '#93C5FD'; }}
                                                            >
                                                                <RotateCcw size={13} />
                                                                Reimprimir
                                                            </button>
                                                        </td>
                                                    </tr>
                                                    {/* Expanded detail rows */}
                                                    {expandedOrders[order.id] && order.order_items && order.order_items.length > 0 && (
                                                        <tr key={`${order.id}-detail`} className="animate-fade-in">
                                                            <td colSpan={7} style={{ padding: 0, border: 'none' }}>
                                                                <div style={{
                                                                    background: 'var(--neutral-50, #F8FAFC)',
                                                                    borderLeft: '3px solid var(--primary-400, #60A5FA)',
                                                                    margin: '0 8px 8px 24px',
                                                                    borderRadius: '0 8px 8px 0',
                                                                    padding: '8px 0',
                                                                }}>
                                                                    <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                                                                        <thead>
                                                                            <tr>
                                                                                <th style={{ padding: '4px 12px', fontSize: '0.7rem', fontWeight: 700, color: 'var(--neutral-500)', textTransform: 'uppercase', letterSpacing: '0.05em', textAlign: 'left' }}>Código</th>
                                                                                <th style={{ padding: '4px 12px', fontSize: '0.7rem', fontWeight: 700, color: 'var(--neutral-500)', textTransform: 'uppercase', letterSpacing: '0.05em', textAlign: 'left' }}>Práctica</th>
                                                                                <th style={{ padding: '4px 12px', fontSize: '0.7rem', fontWeight: 700, color: 'var(--neutral-500)', textTransform: 'uppercase', letterSpacing: '0.05em', textAlign: 'center' }}>Cant.</th>
                                                                                <th style={{ padding: '4px 12px', fontSize: '0.7rem', fontWeight: 700, color: 'var(--neutral-500)', textTransform: 'uppercase', letterSpacing: '0.05em', textAlign: 'center', width: '80px' }}></th>
                                                                            </tr>
                                                                        </thead>
                                                                        <tbody>
                                                                            {[...order.order_items].sort((a, b) => (a.position || 0) - (b.position || 0)).map((oi) => (
                                                                                <tr key={oi.id} style={{ borderTop: '1px solid var(--neutral-100, #F1F5F9)' }}>
                                                                                    <td style={{ padding: '6px 12px' }}>
                                                                                        <span className="cart__code-chip">{oi.code}</span>
                                                                                    </td>
                                                                                    <td style={{ padding: '6px 12px', fontSize: '0.82rem', color: 'var(--neutral-700)' }}>
                                                                                        {oi.display_name || oi.name}
                                                                                    </td>
                                                                                    <td style={{ padding: '6px 12px', textAlign: 'center', fontSize: '0.82rem', fontWeight: 600 }}>
                                                                                        {oi.quantity || 1}
                                                                                    </td>
                                                                                    <td style={{ padding: '6px 12px', textAlign: 'center' }}>
                                                                                        <button
                                                                                            className="cart__action-btn cart__action-btn--print"
                                                                                            onClick={() => handleReprintOrder(order, oi)}
                                                                                            title={`Reimprimir: ${oi.display_name || oi.name}`}
                                                                                            style={{ padding: '3px 6px', cursor: 'pointer' }}
                                                                                        >
                                                                                            <Printer size={14} />
                                                                                        </button>
                                                                                    </td>
                                                                                </tr>
                                                                            ))}
                                                                        </tbody>
                                                                    </table>
                                                                </div>
                                                            </td>
                                                        </tr>
                                                    )}
                                                </>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            )}
                        </div>
                    </div>
                )}

                {activeView === 'pedidos_marcela' && (
                    <PedidosMarcela addToast={addToast} />
                )}

                {activeView === 'recetario' && (
                    <RecetarioElectronicoPanel addToast={addToast} currentUser={currentUser} />
                )}

                {activeView === 'cirugias' && (
                    <SurgeryPanel addToast={addToast} currentUser={currentUser} />
                )}

                {activeView === 'nomenclador' && (
                    <NomencladorView onAddToCart={handleAddToCart} />
                )}



                {activeView === 'turnos' && (
                    <TurnoAdminPanel addToast={addToast} currentUser={currentUser} />
                )}

                {activeView === 'deudas' && (
                    <DeudasPanel addToast={addToast} currentUser={currentUser} />
                )}

                {activeView === 'consultas' && (
                    <ConsultasPanel addToast={addToast} currentUser={currentUser} />
                )}

                {activeView === 'liquidaciones' && (
                    <LiquidacionesPanel addToast={addToast} currentUser={currentUser} />
                )}

                {activeView === 'documentos' && (
                    <DocumentosPanel addToast={addToast} currentUser={currentUser} />
                )}

                {activeView === 'pacientes' && (
                    <PacientesPanel addToast={addToast} currentUser={currentUser} />
                )}

                {activeView === 'altas' && (
                    <AltasPanel addToast={addToast} currentUser={currentUser} />
                )}

                {activeView === 'guardia_operativa' && (
                    <GuardiaOperativaPanel addToast={addToast} currentUser={currentUser} selectedModules={selectedModules} />
                )}



                {activeView === 'facturacion' && (
                    <FacturacionPanel addToast={addToast} currentUser={currentUser} />
                )}

                {activeView === 'txt_provincia' && (
                    <TxtProvinciaPanel addToast={addToast} currentUser={currentUser} />
                )}

                {activeView === 'asignaciones' && (
                    <AsignacionPanel addToast={addToast} currentUser={currentUser} />
                )}

                {activeView === 'auditoria_historias' && (
                    <AuditoriaHistoriasPanel addToast={addToast} currentUser={currentUser} />
                )}

                {activeView === 'auditoria_pdf' && (
                    <AuditoriaPDFPanel addToast={addToast} currentUser={currentUser} />
                )}

                {(activeView === 'beto' || activeView === 'simon' || activeView === 'beto_rules' || activeView === 'beto_analytics') && (
                    <BetoPanel activeView={activeView} addToast={addToast} />
                )}

                {activeView === 'config' && (
                    <ConfigPanel addToast={addToast} onReconfigModules={() => setShowModuleReconfig(true)} currentUser={currentUser} />
                )}

                {activeView === 'metricas' && (
                    <MetricsPanel addToast={addToast} />
                )}

                {activeView === 'asociaciones_entrega' && (
                    <AsociacionesEntregaPanel addToast={addToast} currentUser={currentUser} />
                )}

                {activeView === 'cirugias_particularidades_os' && (
                    <CirugiasOsParticularidadesPanel addToast={addToast} currentUser={currentUser} />
                )}

                {activeView === 'cirugias_quirofano' && (
                    <QuirofanoBloquePanel />
                )}

                {(activeView === 'entrega_fichas' || activeView === 'fichas_admisiones') && (
                    <FichasAdmisionesPanel currentUser={currentUser} />
                )}

                {activeView === 'laboratorios' && (
                    <LaboratoriosPanel addToast={addToast} currentUser={currentUser} />
                )}

                {activeView === 'plantillas' && (
                    <div className="content no-print">
                        <TemplateManager addToast={addToast} />
                    </div>
                )}

                {activeView === 'manual' && (
                    <ManualProcedimientos />
                )}

                {(activeView === 'usuarios_seguridad' || activeView === 'actividad_usuarios') && (
                    <UserSecurityAdminPanel addToast={addToast} currentUser={currentUser} />
                )}

                {activeView === 'gobernanza' && (
                    <GobernanzaPanel currentUser={currentUser} />
                )}

                {activeView === 'gobernanza_indicadores' && (
                    <GobernanzaIndicadoresPanel currentUser={currentUser} addToast={addToast} />
                )}
                </Suspense>
            </main>

            {/* Print Templates (hidden on screen, visible on print) */}
            {/* When printing from historial, use historial data; otherwise use current cart */}
            {historialPrintData ? (
                <>
                    {/* Historial reprint — práctica items */}
                    <PrintTemplate
                        ref={printHistorialRef}
                        patientData={historialPrintData.patientData}
                        items={(historialPrintData.items || []).filter(i => !i.isInternacion)}
                        singleItem={historialPrintData.singleItem && !historialPrintData.singleItem.isInternacion ? historialPrintData.singleItem : null}
                    />
                    {/* Historial reprint — internación items */}
                    <PrintTemplateInternacion
                        ref={printInternacionRef}
                        patientData={historialPrintData.patientData}
                        items={(historialPrintData.items || []).filter(i => i.isInternacion)}
                        singleItem={historialPrintData.singleItem && historialPrintData.singleItem.isInternacion ? historialPrintData.singleItem : null}
                    />
                </>
            ) : (
                <>
                    {/* Normal print — práctica items */}
                    <PrintTemplate
                        ref={printRef}
                        patientData={patientData}
                        items={printItems ? [] : practiceItems}
                        singleItem={printItems && !printItems.isInternacion ? printItems : null}
                    />
                    {/* Normal print — internación items */}
                    <PrintTemplateInternacion
                        ref={printInternacionRef}
                        patientData={patientData}
                        items={printItems ? [] : internacionItems}
                        singleItem={printItems && printItems.isInternacion ? printItems : null}
                    />
                </>
            )}

            {/* WhatsApp Modal */}
            <WhatsAppModal
                isOpen={showWhatsApp}
                onClose={() => setShowWhatsApp(false)}
                onSend={handleSendWhatsApp}
                patientData={patientData}
                items={cartItems}
            />

            {/* Change Password Modal */}
            <ChangePasswordModal
                isOpen={showChangePassword}
                onClose={() => setShowChangePassword(false)}
                currentUser={currentUser}
                addToast={addToast}
            />

            <UserProfileModal
                isOpen={showUserProfile}
                onClose={() => setShowUserProfile(false)}
                currentUser={currentUser}
                onUserUpdated={(updatedUser) => {
                    onUserUpdated?.(updatedUser);
                }}
                addToast={addToast}
            />

            {/* Toast Notifications (Enhanced) */}
            {toasts.length > 0 && (
                <div className="toast-container">
                    {toasts.map(toast => (
                        <div key={toast.id} className={`toast toast--${toast.type}`}>
                            <div className="toast__icon">
                                {toast.type === 'success' && <CheckCircle size={16} />}
                                {toast.type === 'error' && <AlertCircle size={16} />}
                                {toast.type === 'info' && <Info size={16} />}
                            </div>
                            <span className="toast__message">{toast.message}</span>
                            <div className="toast__progress" />
                        </div>
                    ))}
                </div>
            )}

            {/* Beto — AI Assistant Widget (FAB hidden, opened from sidebar avatar) */}
            <BetoWidget
                currentUser={currentUser}
                currentModule={activeView}
                onNavigate={(mod) => setActiveView(mod)}
                hideFab={false}
                externalOpen={betoWidgetOpen}
                onExternalClose={() => setBetoWidgetOpen(false)}
            />

            {/* Modales y Asistentes complementarios (desactivados para usuario restringido UCI) */}
            {!isUciOnly && (
                <>
                    {/* Beto Guide Popup on Dashboard & Gobernanza entry */}
                    <BetoGuidePopup activeView={activeView} />

                    {/* #4 — Command Palette (Ctrl+K) */}
                    <CommandPalette
                        isOpen={commandPaletteOpen}
                        onClose={() => setCommandPaletteOpen(false)}
                        currentUser={currentUser}
                        onNavigate={(mod) => { setActiveView(mod); setCommandPaletteOpen(false); }}
                        onBetoQuery={(query) => {
                            // Open Beto and send the query
                            const betoFab = document.getElementById('beto-fab');
                            if (betoFab) betoFab.click();
                            // Small delay to let Beto open, then type the query
                            setTimeout(() => {
                                const betoInput = document.querySelector('#beto-chat-panel textarea');
                                if (betoInput) {
                                    const nativeInputValueSetter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
                                    nativeInputValueSetter.call(betoInput, query);
                                    betoInput.dispatchEvent(new Event('input', { bubbles: true }));
                                    // Trigger send
                                    setTimeout(() => {
                                        const sendBtn = document.querySelector('#beto-chat-panel button:last-child');
                                        if (sendBtn) sendBtn.click();
                                    }, 200);
                                }
                            }, 2500);
                        }}
                    />

                    {/* Welcome Onboarding — post-login, once per session */}
                    <WelcomeOnboarding
                        currentUser={currentUser}
                        onOpenBeto={() => setBetoWidgetOpen(true)}
                        onClose={() => {
                            // After welcome closes, show module onboarding if needed
                            if (needsModuleOnboarding) {
                                setTimeout(() => setShowModuleOnboarding(true), 500);
                                setNeedsModuleOnboarding(false);
                            }
                        }}
                    />

                    {/* Module Onboarding — first-time module selection */}
                    {showModuleOnboarding && (
                        <ModuleOnboarding
                            currentUser={currentUser}
                            onComplete={(modules) => {
                                setShowModuleOnboarding(false);
                                if (modules) setSelectedModules(modules);
                            }}
                        />
                    )}
                </>
            )}

            {/* Module Reconfiguration — from ConfigPanel */}
            {showModuleReconfig && (
                <ModuleOnboarding
                    currentUser={{ ...currentUser, _modulePrefs: selectedModules }}
                    isReconfig
                    onComplete={(modules) => {
                        setShowModuleReconfig(false);
                        if (modules) setSelectedModules(modules);
                    }}
                />
            )}

            {/* July 1st Meme Modal */}
            {showJulioMeme && (
                <div style={{
                    position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
                    background: 'rgba(0,0,0,0.85)', zIndex: 999999,
                    display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
                    overflow: 'hidden'
                }}>
                    <SnowBackground />
                    <div style={{
                        position: 'relative',
                        background: 'white', padding: '24px', borderRadius: '16px',
                        display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '20px',
                        maxWidth: '90%', maxHeight: '90vh', boxShadow: '0 20px 40px rgba(0,0,0,0.4)',
                        zIndex: 1
                    }}>
                        <h2 style={{ margin: 0, color: '#1e293b', fontSize: '24px' }}>¡Bienvenido Julio!</h2>
                        <img 
                            src="/julio.jpg" 
                            alt="Julio Meme" 
                            style={{ maxWidth: '100%', maxHeight: '60vh', objectFit: 'contain', borderRadius: '8px' }} 
                        />
                        <button 
                            onClick={closeJulioMeme}
                            style={{
                                padding: '12px 32px', background: '#3b82f6', color: 'white', 
                                border: 'none', borderRadius: '8px', cursor: 'pointer', fontWeight: 'bold',
                                fontSize: '16px', transition: 'all 0.2s', boxShadow: '0 4px 12px rgba(59, 130, 246, 0.3)'
                            }}
                            onMouseOver={e => e.target.style.transform = 'translateY(-2px)'}
                            onMouseOut={e => e.target.style.transform = 'none'}
                        >
                            Empezar a trabajar
                        </button>
                    </div>
                </div>
            )}

            {showFrojoCelebration && (
                <FrojoCelebration onClose={() => setShowFrojoCelebration(false)} />
            )}

            {merentielPopup.open && (
                <div
                    className="no-print"
                    style={{
                        position: 'fixed',
                        inset: 0,
                        zIndex: 9999999,
                        background: merentielPopup.stage === 'merentiel'
                            ? 'rgba(6, 17, 46, 0.88)'
                            : 'rgba(15, 23, 42, 0.92)',
                        backdropFilter: 'blur(8px)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        padding: '20px',
                        fontFamily: "'Inter', -apple-system, sans-serif",
                        transition: 'background 0.25s ease',
                    }}
                >
                    {merentielPopup.stage === 'countdown' ? (
                        <div
                            style={{
                                position: 'relative',
                                background: '#0B0F19',
                                border: '2px solid #334155',
                                borderRadius: '20px',
                                padding: '20px',
                                maxWidth: '460px',
                                width: '100%',
                                boxShadow: '0 25px 60px rgba(0, 0, 0, 0.7)',
                                display: 'flex',
                                flexDirection: 'column',
                                alignItems: 'center',
                                justifyContent: 'center',
                                textAlign: 'center',
                            }}
                        >
                            <div
                                style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    maxWidth: '100%',
                                    borderRadius: '14px',
                                    overflow: 'hidden',
                                    background: '#000000',
                                }}
                            >
                                <img
                                    src={`/countdown.gif?t=${merentielPopup.ts}`}
                                    alt="Cuenta regresiva"
                                    onLoad={() => setMerentielPopup(prev => ({ ...prev, countdownLoaded: true }))}
                                    style={{
                                        width: 'auto',
                                        maxWidth: '100%',
                                        maxHeight: '62vh',
                                        objectFit: 'contain',
                                        display: 'block',
                                    }}
                                />
                            </div>
                        </div>
                    ) : (
                        <div
                            style={{
                                position: 'relative',
                                background: 'linear-gradient(180deg, #002B7F 0%, #001A52 100%)',
                                border: '4px solid #FACC15',
                                borderRadius: '20px',
                                padding: '20px 24px 20px',
                                maxWidth: '480px',
                                maxHeight: '94vh',
                                width: '100%',
                                boxShadow: '0 25px 60px rgba(0, 0, 0, 0.55), 0 0 40px rgba(250, 204, 21, 0.28)',
                                display: 'flex',
                                flexDirection: 'column',
                                alignItems: 'center',
                                textAlign: 'center',
                            }}
                        >
                            <button
                                type="button"
                                onClick={() => setMerentielPopup(prev => ({ ...prev, open: false }))}
                                title="Cerrar"
                                style={{
                                    position: 'absolute',
                                    top: '12px',
                                    right: '12px',
                                    width: '32px',
                                    height: '32px',
                                    borderRadius: '50%',
                                    border: '1.5px solid rgba(250, 204, 21, 0.5)',
                                    background: 'rgba(0, 0, 0, 0.35)',
                                    color: '#FACC15',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    cursor: 'pointer',
                                }}
                            >
                                <X size={16} />
                            </button>

                            {/* Contador de apariciones (1/3, 2/3, 3/3) */}
                            <div
                                style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '8px',
                                    padding: '5px 14px',
                                    borderRadius: '999px',
                                    background: 'rgba(250, 204, 21, 0.16)',
                                    border: '1.5px solid #FACC15',
                                    color: '#FACC15',
                                    fontSize: '0.76rem',
                                    fontWeight: 800,
                                    letterSpacing: '0.04em',
                                    textTransform: 'uppercase',
                                    marginBottom: '12px',
                                }}
                            >
                                <span>Aparición {merentielPopup.count} de {merentielPopup.max}</span>
                                <span style={{ display: 'inline-flex', gap: '4px', marginLeft: '2px' }}>
                                    {[1, 2, 3].map((step) => (
                                        <span
                                            key={step}
                                            style={{
                                                width: '8px',
                                                height: '8px',
                                                borderRadius: '50%',
                                                background: step <= merentielPopup.count ? '#FACC15' : 'rgba(255, 255, 255, 0.25)',
                                                border: '1px solid #FACC15',
                                            }}
                                        />
                                    ))}
                                </span>
                            </div>

                            {/* GIF de Merentiel completo sin recortar */}
                            <div
                                style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    maxWidth: '100%',
                                    borderRadius: '14px',
                                    overflow: 'hidden',
                                    border: '3px solid #FACC15',
                                    boxShadow: '0 10px 25px rgba(0, 0, 0, 0.45)',
                                    background: '#000d29',
                                }}
                            >
                                <img
                                    src={`/merentiel-cumbia.gif?t=${merentielPopup.ts}`}
                                    alt="Merentiel - Boca boca boca"
                                    style={{
                                        width: 'auto',
                                        maxWidth: '100%',
                                        maxHeight: '62vh',
                                        objectFit: 'contain',
                                        display: 'block',
                                    }}
                                />
                            </div>

                            {/* Título debajo del GIF */}
                            <h2
                                style={{
                                    margin: '14px 0 4px',
                                    fontSize: '1.9rem',
                                    fontWeight: 900,
                                    color: '#FACC15',
                                    textTransform: 'uppercase',
                                    letterSpacing: '0.04em',
                                    textShadow: '0 3px 12px rgba(0, 0, 0, 0.5)',
                                }}
                            >
                                Boca boca boca
                            </h2>

                            <p
                                style={{
                                    margin: '0 0 18px',
                                    fontSize: '0.78rem',
                                    color: '#DBEAFE',
                                    fontWeight: 600,
                                }}
                            >
                                {merentielPopup.count >= merentielPopup.max
                                    ? 'Última aparición (3/3) — luego de cerrar ya no volverá a mostrarse'
                                    : `Te quedan ${merentielPopup.max - merentielPopup.count} aparición(es) más al iniciar sesión`}
                            </p>

                            <button
                                type="button"
                                onClick={() => setMerentielPopup(prev => ({ ...prev, open: false }))}
                                style={{
                                    width: '100%',
                                    padding: '12px 24px',
                                    borderRadius: '12px',
                                    border: 'none',
                                    background: '#FACC15',
                                    color: '#001A52',
                                    fontSize: '0.95rem',
                                    fontWeight: 900,
                                    cursor: 'pointer',
                                    boxShadow: '0 6px 16px rgba(250, 204, 21, 0.35)',
                                    transition: 'transform 0.15s ease',
                                }}
                                onMouseOver={e => { e.currentTarget.style.transform = 'scale(1.02)'; }}
                                onMouseOut={e => { e.currentTarget.style.transform = 'scale(1)'; }}
                            >
                                Continuar al sistema
                            </button>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}
