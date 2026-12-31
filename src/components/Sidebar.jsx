import { useState, useRef, useEffect, useCallback } from 'react';
import {
    ClipboardList, History, BookOpen, Settings, PanelLeftClose, PanelLeft,
    Stethoscope, ChevronDown, FileText, Home, MessageSquareText, MessageCircle,
    ClipboardPlus, BarChart3, Ticket, DollarSign, ClipboardCheck, Brain, Users, PackageCheck, Microscope,
    Activity, FileSpreadsheet, BookMarked, FolderOpen, Receipt, FileCheck, Shield, Wrench, ShieldCheck,
    Headphones, AlertTriangle, MessageSquare, CalendarCheck, PlusCircle, Award, CalendarX, BellRing, HeartPulse
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { canUserAccessContactCenter, isContactCenterExclusiveAgent, MASTER_ADMINS } from '../services/contactCenterService';

export default function Sidebar({ collapsed, onToggle, activeView, onViewChange, unreadMessageCount = 0, className = '', onOpenBeto, currentUser, selectedModules }) {
    const username = (currentUser?.usuario || '').toLowerCase().trim();
    const isContactCenterOnly = isContactCenterExclusiveAgent(currentUser);
    const isUciOnly = username === 'naguilera' || currentUser?.rol === 'uci';
    const isGobernanzaDashboardOnly = ['pgarcia', 'pgarcia@sanatorioargentino.com.ar'].includes(username) || currentUser?.rol === 'gobernanza_dashboard';
    const isGobernanzaStrictOnly = ['franciscoromano89', 'franciscoromano89@gmail.com', 'fromano'].includes(username);
    const isGobernanzaOnly = isGobernanzaStrictOnly || ['gobernanza', 'gobernanza@sanatorioargentino.com.ar', 'mjpavia', 'mjpavia@sanatorioargentino.com.ar'].includes(username) || currentUser?.rol === 'gobernanza';
    const isLMarinero = ['lmarinero', 'lucas marinero'].includes(username) || MASTER_ADMINS.includes(username);
    const isRickyUser = ['frojo'].includes(username);
    const isLeandritoUser = ['lsoto', 'lsoto@sanatorioargentino.com.ar'].includes(username) || username.startsWith('lsoto@');
    const isCustomRole = currentUser?.rol === 'personalizado' && Array.isArray(selectedModules);

    // Module visibility: null/empty = show all, array = only show listed + always-visible
    const ALWAYS_VISIBLE = ['inicio', 'config'];
    const CC_CHILD_IDS = ['contact_center', 'contact_center_chats', 'contact_center_portal', 'contact_center_nueva', 'contact_center_cancelaciones', 'turnos_online', 'contact_center_metricas', 'contact_center_incentivos', 'contact_center_config', 'contact_center_permisos'];
    const GUARDIA_OP_IDS = ['guardia_operativa', 'guardia_operativa_internado', 'guardia_operativa_dxi'];
    const isModuleVisible = (id) => {
        if (id === 'inicio') return true;

        // Rol Personalizado: control estricto por módulos y submódulos asignados por el Administrador
        if (isCustomRole) {
            if (id === 'contact_center') {
                return selectedModules.includes('contact_center') || CC_CHILD_IDS.some(cid => selectedModules.includes(cid));
            }
            if (id === 'guardia_operativa') {
                return GUARDIA_OP_IDS.some(gid => selectedModules.includes(gid));
            }
            if (id === 'contact_center_portal') {
                return selectedModules.includes('contact_center_portal') || selectedModules.includes('contact_center') || selectedModules.includes('contact_center_chats');
            }
            if (id === 'cirugias_particularidades_os') {
                return selectedModules.includes('cirugias_particularidades_os') || selectedModules.includes('cirugias');
            }
            if (id === 'cirugias_quirofano') {
                return selectedModules.includes('cirugias_quirofano') || selectedModules.includes('cirugias');
            }
            return selectedModules.includes(id);
        }

        if (isGobernanzaDashboardOnly) {
            return id === 'gobernanza_indicadores';
        }

        if (isGobernanzaStrictOnly) {
            return ['gobernanza', 'gobernanza_indicadores'].includes(id);
        }

        if (isGobernanzaOnly) {
            return ['gobernanza', 'gobernanza_indicadores', 'beto', 'simon', 'beto_rules', 'beto_analytics'].includes(id);
        }

        if (isUciOnly) {
            return id === 'gobernanza_indicadores' || ['beto', 'simon', 'beto_rules', 'beto_analytics'].includes(id);
        }

        if (isContactCenterOnly) {
            // Contact Center y el módulo Simon IA ENTERO (Chat, Documentos, Reglas, Analytics)
            return [
                'inicio',
                'contact_center', 'contact_center_chats', 'contact_center_portal', 'contact_center_nueva', 'contact_center_cancelaciones', 'turnos_online', 'contact_center_metricas', 'contact_center_incentivos', 'contact_center_config', 'contact_center_permisos',
                'beto', 'simon', 'beto_rules', 'beto_analytics'
            ].includes(id);
        }

        // Simon IA — Acceso completo y público para todos los usuarios
        if (['beto', 'simon', 'beto_rules', 'beto_analytics'].includes(id)) {
            return true;
        }

        // Master Admins can see everything
        if (MASTER_ADMINS.includes(username) || currentUser?.rol === 'admin') return true;

        // Contact Center items are visible for any authorized user (lmarinero, supervisor, CC agents)
        const CC_VIEWS = ['contact_center', 'contact_center_chats', 'contact_center_portal', 'contact_center_nueva', 'contact_center_cancelaciones', 'turnos_online', 'contact_center_metricas', 'contact_center_incentivos', 'contact_center_config'];
        if (CC_VIEWS.includes(id)) {
            return canUserAccessContactCenter(currentUser);
        }

        if (!selectedModules || selectedModules.length === 0) return true;
        if (ALWAYS_VISIBLE.includes(id)) return true;
        
        // Hide config and manual for users strictly limited to a single specific module (e.g., Soraya with 'activos')
        if (selectedModules.length === 1 && selectedModules[0] === 'activos') {
            return id === 'activos';
        }
        
        // Manual y usuarios_seguridad
        if (id === 'manual') return true;
        if (id === 'usuarios_seguridad') return MASTER_ADMINS.includes(username) || currentUser?.rol === 'admin';

        // Simon IA — Acceso completo y público para todos los usuarios
        if (['beto', 'simon', 'beto_rules', 'beto_analytics'].includes(id)) {
            return true;
        }

        // Guardia Operativa
        if (id === 'guardia_operativa') {
            return GUARDIA_OP_IDS.some(gid => selectedModules.includes(gid));
        }

        // Gobernanza
        if (id === 'gobernanza' || id === 'gobernanza_indicadores') {
            return selectedModules.includes('gobernanza') || selectedModules.includes('gobernanza_indicadores');
        }

        // Entrega de Fichas y Auditoría de HC — visible para todos los usuarios de administración (altas / facturación)
        if (id === 'entrega_fichas' || id === 'auditoria_historias') {
            return selectedModules.includes('altas') || selectedModules.includes('facturacion') || selectedModules.includes('entrega_fichas') || selectedModules.includes('auditoria_historias');
        }

        // Recetario Electrónico — visible para todos los que tienen Pedidos o Consultas
        if (id === 'recetario') {
            return selectedModules.includes('pedidos') || selectedModules.includes('recetario') || selectedModules.includes('consultas') || selectedModules.includes('pacientes');
        }

        // Particularidades OS y Bloque Quirúrgico (Quirófano)
        if (id === 'cirugias_particularidades_os') {
            return selectedModules.includes('cirugias_particularidades_os') || selectedModules.includes('cirugias');
        }
        if (id === 'cirugias_quirofano') {
            return selectedModules.includes('cirugias_quirofano') || selectedModules.includes('cirugias');
        }

        return selectedModules.includes(id);
    };
    // Acordeón exclusivo: solo un grupo abierto a la vez para mantener el Sidebar limpio y compacto
    const [openGroup, setOpenGroup] = useState(() => {
        if (isGobernanzaOnly || ['gobernanza', 'gobernanza_indicadores'].includes(activeView)) return 'gobernanza';
        if (['contact_center', 'contact_center_chats', 'contact_center_portal', 'contact_center_nueva', 'contact_center_cancelaciones', 'turnos_online', 'contact_center_metricas', 'contact_center_incentivos', 'contact_center_config', 'contact_center_permisos'].includes(activeView) || isContactCenterOnly) return 'contact_center';
        return null;
    });

    const makeGroupSetter = (groupId) => (valOrFn) => {
        setOpenGroup(prev => {
            const currentlyOpen = prev === groupId;
            const nextOpen = typeof valOrFn === 'function' ? valOrFn(currentlyOpen) : valOrFn;
            return nextOpen ? groupId : (currentlyOpen ? null : prev);
        });
    };

    const pedidosOpen = openGroup === 'pedidos';
    const setPedidosOpen = makeGroupSetter('pedidos');
    const mensajeriaOpen = openGroup === 'mensajeria';
    const setMensajeriaOpen = makeGroupSetter('mensajeria');
    const altasOpen = openGroup === 'altas';
    const setAltasOpen = makeGroupSetter('altas');
    const cirugiasOpen = openGroup === 'cirugias';
    const setCirugiasOpen = makeGroupSetter('cirugias');
    const simonOpen = openGroup === 'simon';
    const setSimonOpen = makeGroupSetter('simon');
    const gobernanzaOpen = openGroup === 'gobernanza';
    const setGobernanzaOpen = makeGroupSetter('gobernanza');
    const contactCenterOpen = openGroup === 'contact_center';
    const setContactCenterOpen = makeGroupSetter('contact_center');

    // Sub-items dentro de "Gobernanza" (solo Dashboard directo)
    const gobernanzaSubItems = [
        { id: 'gobernanza_indicadores', label: 'Dashboard', icon: BarChart3 },
    ].filter(i => isModuleVisible(i.id));

    // Sub-items dentro de "Simon IA"
    const simonSubItems = [
        { id: 'beto', label: 'Chat & Documentos', icon: Brain },
        { id: 'beto_rules', label: 'Gestión de Reglas', icon: BookMarked },
        { id: 'beto_analytics', label: 'Simon Analytics', icon: BarChart3 },
    ].filter(i => isModuleVisible(i.id));

    // Sub-items dentro de "Altas Adm"
    const altasSubItems = [
        { id: 'entrega_fichas', label: '1. Entrega de Fichas', icon: PackageCheck },
        { id: 'altas', label: '2. Control de Altas', icon: ClipboardCheck },
        { id: 'facturacion', label: '3. Facturación', icon: Receipt },
        { id: 'txt_provincia', label: 'Txt Provincia', icon: FileText },
        { id: 'asignaciones', label: 'Asignaciones', icon: Users },
        { id: 'auditoria_historias', label: 'Auditoría de HC', icon: FileCheck },
    ].filter(i => isModuleVisible(i.id));

    // Sub-items dentro de "Emisión de Pedidos"
    const pedidosSubItems = [
        { id: 'pedidos', label: 'Nuevo Pedido', icon: ClipboardList },
        { id: 'recetario', label: 'Recetario Electrónico', icon: FileCheck, badge: 'ReNaPDiS', badgeColor: '#059669' },
        { id: 'historial', label: 'Historial', icon: History },
        { id: 'nomenclador', label: 'Nomenclador', icon: BookOpen },
        { id: 'pedidos_marcela', label: 'Pedidos Marcela', icon: ClipboardPlus },
    ].filter(i => isModuleVisible(i.id));

    // Sub-items dentro de "Mensajería"
    const mensajeriaSubItems = [
        { id: 'mensajeria', label: 'Chat', icon: MessageCircle },
        { id: 'plantillas', label: 'Plantillas WhatsApp', icon: MessageSquareText },
    ].filter(i => isModuleVisible(i.id));

    // Sub-items dentro de "Control de Cirugías"
    const cirugiasSubItems = [
        { id: 'cirugias', label: 'Control de Cirugías', icon: Stethoscope },
        { id: 'cirugias_quirofano', label: 'Quirófano', icon: CalendarCheck },
        { id: 'cirugias_particularidades_os', label: 'Particularidades OS', icon: BellRing },
        { id: 'pacientes', label: 'Pacientes', icon: Users },
        { id: 'metricas', label: 'Métricas', icon: BarChart3 },
        { id: 'asociaciones_entrega', label: 'Entrega Asociaciones', icon: PackageCheck },
        { id: 'laboratorios', label: 'Anatomía Pat.', icon: Microscope },
    ].filter(i => isModuleVisible(i.id));

    // Sub-items dentro de "Contact Center" (con submódulos de Consola y Chats)
    const contactCenterSubItems = [
        { 
            id: 'contact_center', 
            label: 'Consola y Chats', 
            icon: Headphones,
            subChildren: [
                { id: 'contact_center_chats', label: 'Chats', icon: MessageSquare },
                ...(username === 'lmarinero' ? [{ id: 'contact_center_portal', label: 'Portal del Paciente', icon: HeartPulse }] : []),
                { id: 'contact_center_nueva', label: '+ Nueva Conv.', icon: PlusCircle },
                { id: 'contact_center_cancelaciones', label: 'Cancelaciones', icon: CalendarX },
                { id: 'turnos_online', label: 'Turnos', icon: CalendarCheck },
                { id: 'contact_center_metricas', label: 'Métricas', icon: BarChart3 },
                { id: 'contact_center_config', label: 'Configuración', icon: Settings },
                ...((isLMarinero || (isCustomRole && selectedModules.includes('contact_center_permisos'))) ? [{ id: 'contact_center_permisos', label: 'Permisos', icon: ShieldCheck }] : []),
            ].filter(child => !isCustomRole || isModuleVisible(child.id))
        },
        { 
            id: 'contact_center_incentivos', 
            label: 'Incentivos Contact Center', 
            icon: Award, 
            badge: '10 Esc.', 
            badgeColor: '#059669' 
        },
    ].filter(i => isModuleVisible(i.originalId || i.id));

    const isPedidosActive = pedidosSubItems.some(i => activeView === i.id);
    const isMensajeriaActive = mensajeriaSubItems.some(i => activeView === i.id);
    const isAltasActive = altasSubItems.some(i => activeView === i.id);
    const isCirugiasActive = cirugiasSubItems.some(i => activeView === i.id);
    const isSimonActive = simonSubItems.some(i => activeView === i.id);
    const isContactCenterActive = ['contact_center', 'contact_center_chats', 'contact_center_portal', 'contact_center_nueva', 'contact_center_cancelaciones', 'turnos_online', 'contact_center_metricas', 'contact_center_incentivos', 'contact_center_config', 'contact_center_permisos'].includes(activeView);

    useEffect(() => {
        if (isContactCenterActive) {
            setContactCenterOpen(true);
        }
    }, [isContactCenterActive]);

    // ── Smooth Accordion component ──
    function AccordionContent({ isOpen, children }) {
        const contentRef = useRef(null);
        const [maxHeight, setMaxHeight] = useState(isOpen ? 'none' : '0px');

        useEffect(() => {
            if (!contentRef.current) return;
            if (isOpen) {
                const h = contentRef.current.scrollHeight;
                setMaxHeight(`${h}px`);
                // After transition, set to 'none' so dynamic content can grow
                const timer = setTimeout(() => setMaxHeight('none'), 350);
                return () => clearTimeout(timer);
            } else {
                // First set explicit height, then collapse on next frame
                const h = contentRef.current.scrollHeight;
                setMaxHeight(`${h}px`);
                requestAnimationFrame(() => {
                    requestAnimationFrame(() => setMaxHeight('0px'));
                });
            }
        }, [isOpen]);

        return (
            <div
                ref={contentRef}
                className={`sidebar__accordion ${isOpen ? 'sidebar__accordion--open' : 'sidebar__accordion--closed'}`}
                style={{ maxHeight }}
            >
                {children}
            </div>
        );
    }

    // Helper to render a collapsible group
    function renderGroup({ label, icon: GroupIcon, isOpen, setOpen, isGroupActive, subItems, badge }) {
        if (!subItems || subItems.length === 0) return null; // All items filtered out
        if (collapsed) {
            return subItems.map(item => {
                const Icon = item.icon;
                const targetId = item.originalId || item.id;
                const isActive = activeView === targetId || (item.subChildren && item.subChildren.some(c => c.id === activeView));
                return (
                    <Link
                        key={item.id}
                        to={targetId === 'inicio' ? '/' : `/${targetId}`}
                        className={`sidebar__item ${isActive ? 'sidebar__item--active' : ''}`}
                        onClick={() => onViewChange && onViewChange(targetId, true)}
                        title={item.label}
                        style={{ display: 'flex', textDecoration: 'none' }}
                    >
                        <Icon size={20} className="sidebar__item-icon" />
                        {isActive && <div className="sidebar__item-indicator" />}
                    </Link>
                );
            });
        }

        return (
            <div style={{ marginBottom: '4px' }}>
                <button
                    onClick={() => setOpen(prev => !prev)}
                    style={{
                        display: 'flex', alignItems: 'center', gap: '10px',
                        width: '100%', padding: '10px 16px', border: 'none',
                        background: isGroupActive ? 'rgba(56, 189, 248, 0.14)' : 'transparent',
                        color: isGroupActive ? '#ffffff' : 'rgba(255, 255, 255, 0.75)',
                        cursor: 'pointer', borderRadius: 'var(--radius-md, 8px)',
                        fontSize: '0.82rem', fontWeight: 700, transition: 'all 0.15s ease',
                        textAlign: 'left',
                    }}
                >
                    <GroupIcon size={20} style={{ flexShrink: 0 }} />
                    <span style={{ flex: 1 }}>{label}</span>
                    {badge}
                    <ChevronDown size={14} style={{
                        transition: 'transform 0.35s cubic-bezier(0.4, 0, 0.2, 1)',
                        transform: isOpen ? 'rotate(0deg)' : 'rotate(-90deg)',
                        opacity: 0.5,
                    }} />
                </button>

                <AccordionContent isOpen={isOpen}>
                    <div style={{
                        marginLeft: '20px', borderLeft: '2px solid rgba(255, 255, 255, 0.2)',
                        paddingLeft: '0', marginTop: '2px',
                    }}>
                        {subItems.map(item => {
                            const Icon = item.icon;
                            const targetId = item.originalId || item.id;
                            const hasChildren = item.subChildren && item.subChildren.length > 0;
                            const isChildActive = hasChildren && item.subChildren.some(c => 
                                activeView === c.id || (c.id === 'contact_center_chats' && activeView === 'contact_center')
                            );
                            const isActive = activeView === targetId || isChildActive;

                            return (
                                <div key={item.id} style={{ display: 'flex', flexDirection: 'column' }}>
                                    <Link
                                        to={targetId === 'inicio' ? '/' : `/${targetId}`}
                                        className={`sidebar__item ${isActive ? 'sidebar__item--active' : ''}`}
                                        onClick={() => onViewChange && onViewChange(targetId, true)}
                                        style={{ paddingLeft: '14px', fontSize: '0.8rem', display: 'flex', textDecoration: 'none' }}
                                    >
                                        <Icon size={17} className="sidebar__item-icon" />
                                        <span className="sidebar__item-label" style={{ flex: 1 }}>{item.label}</span>
                                        {item.badge && (
                                            <span style={{
                                                background: item.badgeColor || '#059669',
                                                color: '#FFFFFF',
                                                fontSize: '0.60rem',
                                                padding: '2px 7px',
                                                borderRadius: '9999px',
                                                fontWeight: 800,
                                                marginRight: '6px',
                                                letterSpacing: '0.02em'
                                            }}>
                                                {item.badge}
                                            </span>
                                        )}
                                        {isActive && <div className="sidebar__item-indicator" />}
                                    </Link>

                                    {/* Sub-módulos anidados (ej: de Consola y Chats) */}
                                    {hasChildren && (
                                        <div style={{
                                            marginLeft: '22px',
                                            borderLeft: '1.5px solid rgba(255, 255, 255, 0.15)',
                                            paddingLeft: '4px',
                                            marginTop: '2px',
                                            marginBottom: '6px',
                                            display: 'flex',
                                            flexDirection: 'column',
                                            gap: '2px'
                                        }}>
                                            {item.subChildren.map(child => {
                                                const ChildIcon = child.icon;
                                                const isThisChildActive = activeView === child.id || (child.id === 'contact_center_chats' && activeView === 'contact_center');
                                                return (
                                                    <Link
                                                        key={child.id}
                                                        to={`/${child.id}`}
                                                        className={`sidebar__item ${isThisChildActive ? 'sidebar__item--active' : ''}`}
                                                        onClick={() => onViewChange && onViewChange(child.id, true)}
                                                        style={{
                                                            paddingLeft: '10px',
                                                            paddingTop: '5px',
                                                            paddingBottom: '5px',
                                                            fontSize: '0.74rem',
                                                            display: 'flex',
                                                            alignItems: 'center',
                                                            textDecoration: 'none',
                                                            borderRadius: '6px',
                                                            background: isThisChildActive ? 'rgba(56, 189, 248, 0.18)' : 'transparent',
                                                            color: isThisChildActive ? '#FFFFFF' : 'rgba(255, 255, 255, 0.7)',
                                                            fontWeight: isThisChildActive ? 700 : 500,
                                                            transition: 'all 0.12s ease'
                                                        }}
                                                    >
                                                        <ChildIcon size={13} style={{ marginRight: '7px', color: isThisChildActive ? '#38BDF8' : 'rgba(255, 255, 255, 0.6)' }} />
                                                        <span style={{ flex: 1 }}>{child.label}</span>
                                                        {child.badge && (
                                                            <span style={{
                                                                background: child.badgeColor || (child.badge === 'Alertas' ? '#EF4444' : '#059669'),
                                                                color: '#FFFFFF',
                                                                fontSize: '0.58rem',
                                                                padding: '1px 5px',
                                                                borderRadius: '8px',
                                                                fontWeight: 800,
                                                                marginRight: '6px'
                                                            }}>
                                                                {child.badge}
                                                            </span>
                                                        )}
                                                        {isThisChildActive && <div className="sidebar__item-indicator" style={{ height: '14px' }} />}
                                                    </Link>
                                                );
                                            })}
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                </AccordionContent>
            </div>
        );
    }

    return (
        <aside className={`sidebar ${collapsed ? 'sidebar--collapsed' : ''} ${className}`}>
            {/* Animated video background */}
            <div className="sidebar__video-bg">
                <video
                    src="/anima_la_imagen_202606091409.mp4"
                    autoPlay
                    loop
                    muted
                    playsInline
                />
            </div>
            <div className="sidebar__brand">
                <div className="sidebar__logo">
                    <img src="/logosanatorio.png" alt="Sanatorio Argentino" className="sidebar__logo-img" style={{ width: collapsed ? 32 : 38, height: collapsed ? 32 : 38, borderRadius: '8px', objectFit: 'contain' }} />
                    {!collapsed && (
                        <div className="sidebar__brand-text animate-fade-in">
                            <span className="sidebar__brand-name" style={{ display: 'flex' }}>
                                {'Sanatorio'.split('').map((char, i) => (
                                    <span key={i} style={{ display: 'inline-block', animation: 'title-wave 3s ease-in-out infinite', animationDelay: `${i * 0.08}s` }}>{char}</span>
                                ))}
                            </span>
                            <span className="sidebar__brand-sub" style={{ display: 'flex' }}>
                                {'Argentino'.split('').map((char, i) => (
                                    <span key={i} style={{ display: 'inline-block', animation: 'title-wave 3s ease-in-out infinite', animationDelay: `${(i + 9) * 0.08}s` }}>{char}</span>
                                ))}
                            </span>
                        </div>
                    )}
                </div>
                <button
                    className="sidebar__toggle"
                    onClick={onToggle}
                    aria-label={collapsed ? 'Expandir menú' : 'Colapsar menú'}
                >
                    {collapsed ? <PanelLeft size={18} /> : <PanelLeftClose size={18} />}
                </button>
            </div>

            <nav className="sidebar__nav">
                {/* ─── Inicio (Habilitado para TODOS los usuarios) ─── */}
                {(() => {
                    const isActive = activeView === 'inicio';
                    return (
                        <Link
                            to="/"
                            className={`sidebar__item ${isActive ? 'sidebar__item--active' : ''}`}
                            onClick={() => onViewChange && onViewChange('inicio', true)}
                            title={collapsed ? 'Inicio' : undefined}
                            style={{ display: 'flex', textDecoration: 'none' }}
                        >
                            <Home size={20} className="sidebar__item-icon" />
                            {!collapsed && <span className="sidebar__item-label">Inicio</span>}
                            {isActive && <div className="sidebar__item-indicator" />}
                        </Link>
                    );
                })()}

                {isGobernanzaDashboardOnly ? (
                    <Link
                        to="/gobernanza_indicadores"
                        className={`sidebar__item ${activeView === 'gobernanza_indicadores' ? 'sidebar__item--active' : ''}`}
                        onClick={() => onViewChange && onViewChange('gobernanza_indicadores', true)}
                        title={collapsed ? 'Dashboard e Indicadores' : undefined}
                        style={{ display: 'flex', textDecoration: 'none' }}
                    >
                        <BarChart3 size={20} className="sidebar__item-icon" />
                        {!collapsed && <span className="sidebar__item-label">Dashboard e Indicadores</span>}
                        {activeView === 'gobernanza_indicadores' && <div className="sidebar__item-indicator" />}
                    </Link>
                ) : isGobernanzaOnly ? (
                    <>
                        {/* Gobernanza de Datos (acceso directo al Dashboard) */}
                        <Link
                            to="/gobernanza_indicadores"
                            className={`sidebar__item ${activeView === 'gobernanza_indicadores' ? 'sidebar__item--active' : ''}`}
                            onClick={() => onViewChange && onViewChange('gobernanza_indicadores', true)}
                            title={collapsed ? 'Gobernanza' : undefined}
                            style={{ display: 'flex', textDecoration: 'none' }}
                        >
                            <ShieldCheck size={20} className="sidebar__item-icon" />
                            {!collapsed && <span className="sidebar__item-label">Gobernanza</span>}
                            {activeView === 'gobernanza_indicadores' && <div className="sidebar__item-indicator" />}
                        </Link>

                        {/* Simon IA para consultas (oculto para cuentas estrictamente exclusivas de Gobernanza) */}
                        {!isGobernanzaStrictOnly && renderGroup({
                            label: 'Simon IA',
                            icon: Brain,
                            isOpen: simonOpen,
                            setOpen: setSimonOpen,
                            isGroupActive: isSimonActive,
                            subItems: simonSubItems,
                        })}
                    </>
                ) : isUciOnly ? (
                    <>
                        <Link
                            to="/gobernanza_indicadores"
                            className={`sidebar__item ${activeView === 'gobernanza_indicadores' ? 'sidebar__item--active' : ''}`}
                            onClick={() => onViewChange && onViewChange('gobernanza_indicadores', true)}
                            title={collapsed ? 'Gobernanza UCI' : undefined}
                            style={{ display: 'flex', textDecoration: 'none' }}
                        >
                            <BarChart3 size={20} className="sidebar__item-icon" />
                            {!collapsed && <span className="sidebar__item-label">Gobernanza UCI</span>}
                            {activeView === 'gobernanza_indicadores' && <div className="sidebar__item-indicator" />}
                        </Link>

                        {/* Simon IA / Beto habilitado para UCI */}
                        {renderGroup({
                            label: 'Simon IA',
                            icon: Brain,
                            isOpen: simonOpen,
                            setOpen: setSimonOpen,
                            isGroupActive: isSimonActive,
                            subItems: simonSubItems,
                        })}
                    </>
                ) : (
                    <>
                {/* ─── Guardia Operativa (Módulo Externo: DxI Sede 2 + Internado Real-Time) ─── */}
                {isModuleVisible('guardia_operativa') && (
                    <Link
                        to="/guardia_operativa"
                        className={`sidebar__item ${activeView === 'guardia_operativa' ? 'sidebar__item--active' : ''}`}
                        onClick={() => onViewChange && onViewChange('guardia_operativa', true)}
                        title={collapsed ? 'Guardia Operativa' : undefined}
                        style={{ display: 'flex', textDecoration: 'none' }}
                    >
                        <Activity size={20} className="sidebar__item-icon" />
                        {!collapsed && <span className="sidebar__item-label">Guardia Operativa</span>}
                        {activeView === 'guardia_operativa' && <div className="sidebar__item-indicator" />}
                    </Link>
                )}

                {/* ─── Gobernanza (acceso directo al Dashboard) ─── */}
                {(isModuleVisible('gobernanza') || isModuleVisible('gobernanza_indicadores')) && (
                    <Link
                        to="/gobernanza_indicadores"
                        className={`sidebar__item ${activeView === 'gobernanza_indicadores' ? 'sidebar__item--active' : ''}`}
                        onClick={() => onViewChange && onViewChange('gobernanza_indicadores', true)}
                        title={collapsed ? 'Gobernanza' : undefined}
                        style={{ display: 'flex', textDecoration: 'none' }}
                    >
                        <ShieldCheck size={20} className="sidebar__item-icon" />
                        {!collapsed && <span className="sidebar__item-label">Gobernanza</span>}
                        {activeView === 'gobernanza_indicadores' && <div className="sidebar__item-indicator" />}
                    </Link>
                )}

                {/* ─── Mensajería (grupo colapsable) ─── */}
                {renderGroup({
                    label: 'Mensajería',
                    icon: MessageCircle,
                    isOpen: mensajeriaOpen,
                    setOpen: setMensajeriaOpen,
                    isGroupActive: isMensajeriaActive,
                    subItems: mensajeriaSubItems,
                    badge: unreadMessageCount > 0 ? (
                        <span style={{
                            display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                            minWidth: '20px', height: '20px', padding: '0 5px', borderRadius: '10px',
                            background: '#EF4444', color: '#fff', fontSize: '0.65rem', fontWeight: 800,
                            lineHeight: 1, animation: 'pulse 2s ease-in-out infinite',
                            boxShadow: '0 0 8px rgba(239, 68, 68, 0.4)',
                        }}>{unreadMessageCount > 99 ? '99+' : unreadMessageCount}</span>
                    ) : null,
                })}

                {/* ─── Emisión de Pedidos (grupo colapsable) ─── */}
                {renderGroup({
                    label: 'Pedidos',
                    icon: FileText,
                    isOpen: pedidosOpen,
                    setOpen: setPedidosOpen,
                    isGroupActive: isPedidosActive,
                    subItems: pedidosSubItems,
                })}

                {/* ─── Separador visual ─── */}
                {!collapsed && !isContactCenterOnly && (
                    <div style={{
                        height: '1px', background: 'rgba(255, 255, 255, 0.1)',
                        margin: '4px 16px 4px',
                    }} />
                )}

                {/* ─── Altas Adm (grupo colapsable) ─── */}
                {renderGroup({
                    label: 'Altas Adm',
                    icon: ClipboardCheck,
                    isOpen: altasOpen,
                    setOpen: setAltasOpen,
                    isGroupActive: isAltasActive,
                    subItems: altasSubItems,
                })}

                {/* ─── Items individuales ─── */}
                {[
                    { id: 'turnos', label: 'Cola de Turnos', icon: Ticket },
                    { id: 'deudas', label: 'Deudas', icon: DollarSign },
                    { id: 'documentos', label: 'Documentos', icon: FolderOpen },
                ].filter(item => isModuleVisible(item.id)).map(item => {
                    const Icon = item.icon;
                    const isActive = activeView === item.id;
                    return (
                        <Link
                            key={item.id}
                            to={`/${item.id}`}
                            className={`sidebar__item ${isActive ? 'sidebar__item--active' : ''}`}
                            onClick={() => onViewChange && onViewChange(item.id, true)}
                            title={collapsed ? item.label : undefined}
                            style={{ display: 'flex', textDecoration: 'none' }}
                        >
                            <Icon size={20} className="sidebar__item-icon" />
                            {!collapsed && <span className="sidebar__item-label">{item.label}</span>}
                            {isActive && <div className="sidebar__item-indicator" />}
                        </Link>
                    );
                })}

                {/* ─── Control de Cirugías (grupo colapsable) ─── */}
                {renderGroup({
                    label: 'Cirugías',
                    icon: Stethoscope,
                    isOpen: cirugiasOpen,
                    setOpen: setCirugiasOpen,
                    isGroupActive: isCirugiasActive,
                    subItems: cirugiasSubItems,
                })}

                {/* ─── Simon IA (grupo colapsable) ─── */}
                {renderGroup({
                    label: 'Simon IA',
                    icon: Brain,
                    isOpen: simonOpen,
                    setOpen: setSimonOpen,
                    isGroupActive: isSimonActive,
                    subItems: simonSubItems,
                })}

                {/* ─── Contact Center (grupo colapsable) ─── */}
                {(canUserAccessContactCenter(currentUser) || (isCustomRole && contactCenterSubItems.length > 0)) && renderGroup({
                    label: 'Contact Center',
                    icon: Headphones,
                    isOpen: contactCenterOpen,
                    setOpen: setContactCenterOpen,
                    isGroupActive: isContactCenterActive,
                    subItems: contactCenterSubItems,
                })}

                {/* ─── Items finales ─── */}
                {[
                    ...(['soribarale', ...MASTER_ADMINS].includes(username) || currentUser?.rol === 'activos' || currentUser?.rol === 'admin' || (isCustomRole && selectedModules.includes('activos')) ? [{ id: 'activos', label: 'Gestión de Activos', icon: Wrench }] : []),
                    ...(MASTER_ADMINS.includes(username) || currentUser?.rol === 'admin' || (isCustomRole && selectedModules.includes('usuarios_seguridad')) ? [
                        { id: 'usuarios_seguridad', label: 'Usuarios y Seguridad', icon: ShieldCheck },
                    ] : []),
                    { id: 'manual', label: 'Manual del Sistema', icon: BookMarked },
                    { id: 'config', label: 'Configuración', icon: Settings },
                ].filter(item => isModuleVisible(item.id)).map(item => {
                    const Icon = item.icon;
                    const isActive = activeView === item.id;
                    return (
                        <Link
                            key={item.id}
                            to={`/${item.id}`}
                            className={`sidebar__item ${isActive ? 'sidebar__item--active' : ''}`}
                            onClick={() => onViewChange && onViewChange(item.id, true)}
                            title={collapsed ? item.label : undefined}
                            style={{ display: 'flex', textDecoration: 'none' }}
                        >
                            <Icon size={20} className="sidebar__item-icon" />
                            {!collapsed && <span className="sidebar__item-label">{item.label}</span>}
                            {isActive && <div className="sidebar__item-indicator" />}
                        </Link>
                    );
                })}
                </>
            )}
            </nav>

            <div className="sidebar__footer" style={{ padding: collapsed ? '12px 0' : '16px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px' }}>
                {!isUciOnly && !isGobernanzaDashboardOnly && (
                    <>
                        {/* ─── Beto Animated Avatar ─── */}
                        <button
                            onClick={() => onOpenBeto?.()}
                            title={collapsed ? 'Hablar con Beto' : undefined}
                            style={{
                                background: 'none', border: 'none', cursor: 'pointer',
                                padding: 0, position: 'relative',
                                width: collapsed ? 44 : 64, height: collapsed ? 44 : 64,
                                display: 'flex', alignItems: 'center', justifyContent: 'center',
                                transition: 'all 0.3s ease',
                            }}
                        >
                            {/* Outer breathing glow */}
                            <div style={{
                                position: 'absolute', inset: -4,
                                borderRadius: '50%',
                                background: 'radial-gradient(circle, rgba(99,102,241,0.25) 0%, transparent 70%)',
                                animation: 'beto-breathe 3s ease-in-out infinite',
                            }} />
                            {/* Orbiting ring 1 */}
                            <div style={{
                                position: 'absolute', inset: -3,
                                borderRadius: '50%',
                                border: '1.5px solid rgba(129,140,248,0.35)',
                                animation: 'beto-orbit 8s linear infinite',
                            }} />
                            {/* Orbiting ring 2 (counter-rotate) */}
                            <div style={{
                                position: 'absolute', inset: -7,
                                borderRadius: '50%',
                                border: '1px dashed rgba(165,180,252,0.25)',
                                animation: 'beto-orbit-reverse 12s linear infinite',
                            }} />
                            {/* Pulsing dot on ring */}
                            <div style={{
                                position: 'absolute',
                                width: 6, height: 6, borderRadius: '50%',
                                background: '#818CF8',
                                boxShadow: '0 0 8px rgba(129,140,248,0.8)',
                                top: -5, left: '50%', marginLeft: -3,
                                animation: 'beto-orbit 8s linear infinite',
                                transformOrigin: `3px ${(collapsed ? 44 : 64) / 2 + 5}px`,
                            }} />
                            {/* Avatar image with glassmorphism border */}
                            <div style={{
                                width: collapsed ? 36 : 52, height: collapsed ? 36 : 52,
                                borderRadius: '50%', overflow: 'hidden',
                                border: '2px solid rgba(255,255,255,0.3)',
                                boxShadow: '0 0 20px rgba(99,102,241,0.4), 0 0 40px rgba(99,102,241,0.15), inset 0 0 10px rgba(255,255,255,0.1)',
                                animation: 'beto-float 4s ease-in-out infinite',
                                position: 'relative', zIndex: 2,
                                transition: 'all 0.3s ease',
                            }}>
                                {isRickyUser ? (
                                    <img
                                        src="/ricardo-fort-asistente.webp"
                                        alt="Ricky IA"
                                        style={{
                                            width: '100%', height: '100%', objectFit: 'cover',
                                            objectPosition: 'center top',
                                            pointerEvents: 'none',
                                        }}
                                    />
                                ) : isLeandritoUser ? (
                                    <img
                                        src="/paredes-4.webp"
                                        alt="Leandrito IA"
                                        style={{
                                            width: '100%', height: '100%', objectFit: 'cover',
                                            objectPosition: 'center top',
                                            pointerEvents: 'none',
                                        }}
                                    />
                                ) : (
                                    <video
                                        src="/the_avatar_is_greetings_202606091123.mp4"
                                        autoPlay
                                        loop
                                        muted
                                        playsInline
                                        style={{
                                            width: '100%', height: '100%', objectFit: 'cover',
                                            pointerEvents: 'none',
                                        }}
                                    />
                                )}
                            </div>
                            {/* Online indicator */}
                            <div style={{
                                position: 'absolute',
                                bottom: collapsed ? 0 : 2,
                                right: collapsed ? 0 : 4,
                                width: 10, height: 10,
                                borderRadius: '50%',
                                background: '#10B981',
                                border: '2px solid #1E3A5F',
                                zIndex: 3,
                                animation: 'beto-pulse-dot 2s ease-in-out infinite',
                            }} />
                        </button>

                        {!collapsed && (
                            <div className="animate-fade-in" style={{ textAlign: 'center' }}>
                                <p style={{
                                    margin: 0, fontSize: '0.72rem', fontWeight: 700,
                                    color: 'rgba(255,255,255,0.9)',
                                    letterSpacing: '0.5px',
                                }}>{isRickyUser ? 'RICKY' : isLeandritoUser ? 'LEANDRITO' : 'BETO'} <span style={{ fontWeight: 400, opacity: 0.7 }}>IA</span></p>
                                <p style={{
                                    margin: '2px 0 0', fontSize: '0.6rem',
                                    color: 'rgba(255,255,255,0.45)',
                                }}>{isRickyUser ? 'Tu Comandante personal' : isLeandritoUser ? 'Tu 5 de confianza' : 'Tu asistente personal'}</p>
                            </div>
                        )}
                    </>
                )}

                {!collapsed && (
                    <div className="animate-fade-in" style={{
                        borderTop: '1px solid rgba(255,255,255,0.08)',
                        paddingTop: '8px', width: '100%', textAlign: 'center',
                    }}>
                        <p className="sidebar__footer-version" style={{ fontSize: '0.58rem', margin: 0, opacity: 0.4 }}>ADM-QUI v1.0</p>
                        <p className="sidebar__footer-by" style={{ fontSize: '0.52rem', margin: '1px 0 0', opacity: 0.3 }}>Grow Labs × Sanatorio Argentino</p>
                    </div>
                )}
            </div>
        </aside>
    );
}
