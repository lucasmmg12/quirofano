import { useState, useEffect, useCallback, useMemo } from 'react';
import {
    HeartPulse, Calendar, FileText, Users, QrCode, Wallet,
    LogOut, Sparkles, CheckCircle2, ShieldCheck, Download, Code2,
    Plus, Trash2, Copy, RefreshCw, ShieldAlert, Clock, Search, Stethoscope, Lock,
} from 'lucide-react';
import {
    portalAuthApi,
    portalDataApi,
    setPortalToken,
    saveOfflinePassport,
} from '../services/portalClient';
import { downloadClinicalSummaryPdf, downloadFhirIpsJson } from '../utils/portalPdfExporter';
import PortalBetoDrawer from './PortalBetoDrawer';

export default function PortalDashboard({ account, familyLinks, onAccountChange, onFamilyChange, onLoggedOut }) {
    const [activeTab, setActiveTab] = useState('inicio'); // inicio | turnos | hc | billetera | familia | medico
    const [activeDni, setActiveDni] = useState(account.dni);
    const [overview, setOverview] = useState(null);
    const [loading, setLoading] = useState(true);
    const [betoOpen, setBetoOpen] = useState(false);
    const [toast, setToast] = useState('');

    // Perfil médico autodeclarado (Pasaporte de Emergencia + Modo Médico)
    const [profileForm, setProfileForm] = useState({
        grupo_sanguineo: account.grupo_sanguineo || '',
        alergias_declaradas: account.alergias_declaradas || '',
        medicacion_habitual: account.medicacion_habitual || '',
        contacto_emergencia_nombre: account.contacto_emergencia_nombre || '',
        contacto_emergencia_tel: account.contacto_emergencia_tel || '',
    });
    const [savingProfile, setSavingProfile] = useState(false);

    // Buscador de Turnos en vivo (WSSalus)
    const [catalog, setCatalog] = useState(null);
    const [docSearch, setDocSearch] = useState('');
    const [selectedVg, setSelectedVg] = useState(null);
    const [slots, setSlots] = useState([]);
    const [loadingSlots, setLoadingSlots] = useState(false);

    // Billetera de órdenes
    const [newOrderTitle, setNewOrderTitle] = useState('');
    const [newOrderDoc, setNewOrderDoc] = useState('');

    // Núcleo familiar
    const [famForm, setFamForm] = useState({ familiar_dni: '', parentesco: 'Hijo/a', es_menor: true });
    const [pendingFamOtp, setPendingFamOtp] = useState(null); // { dni, maskedPhone }
    const [famOtpCode, setFamOtpCode] = useState('');

    // Modo Médico QR
    const [generatedShare, setGeneratedShare] = useState(null);
    const [auditLogs, setAuditLogs] = useState([]);

    const showToast = (msg) => {
        setToast(msg);
        setTimeout(() => setToast(''), 3500);
    };

    const verifiedFamily = useMemo(
        () => (familyLinks || []).filter((l) => l.status === 'verified'),
        [familyLinks]
    );

    const activeProfileSummary = useMemo(() => {
        if (activeDni === account.dni) {
            return { dni: account.dni, nombre: account.nombre_completo, tag: 'Titular' };
        }
        const fam = verifiedFamily.find((f) => f.familiar_dni === activeDni);
        return fam
            ? { dni: fam.familiar_dni, nombre: fam.familiar_nombre, tag: fam.parentesco }
            : { dni: account.dni, nombre: account.nombre_completo, tag: 'Titular' };
    }, [activeDni, account, verifiedFamily]);

    const loadOverview = useCallback(async (dniToLoad) => {
        setLoading(true);
        try {
            const res = await portalDataApi.getOverview(dniToLoad);
            setOverview(res);
            if (dniToLoad === account.dni && res?.profile) {
                saveOfflinePassport({
                    nombre: res.profile.nombre,
                    dni: res.profile.dni,
                    obraSocial: res.profile.obraSocial,
                    grupoSanguineo: res.profile.grupoSanguineo,
                    alergias: res.profile.alergias,
                    contactoEmergenciaNombre: res.profile.contactoEmergenciaNombre,
                    contactoEmergenciaTel: res.profile.contactoEmergenciaTel,
                });
            }
        } catch (err) {
            showToast(err.message || 'No pudimos cargar tu información.');
        } finally {
            setLoading(false);
        }
    }, [account.dni]);

    useEffect(() => {
        loadOverview(activeDni);
    }, [activeDni, loadOverview]);

    useEffect(() => {
        if (activeTab === 'medico') {
            portalDataApi.getMyAuditLogs(activeDni).then((r) => setAuditLogs(r.logs || [])).catch(() => {});
        }
        if (activeTab === 'turnos' && !catalog) {
            portalDataApi.getTurnosCatalog().then((r) => setCatalog(r)).catch(() => {});
        }
    }, [activeTab, activeDni, catalog]);

    const handleLogout = async (all = false) => {
        try {
            if (all) await portalAuthApi.logoutAll();
            else await portalAuthApi.logout();
        } catch { /* ignore */ }
        setPortalToken('');
        onLoggedOut();
    };

    const handleSaveClinicalProfile = async (e) => {
        e.preventDefault();
        setSavingProfile(true);
        try {
            const res = await portalAuthApi.updateProfile(profileForm);
            if (res.account) onAccountChange(res.account);
            await loadOverview(activeDni);
            showToast('Datos de salud y Pasaporte de Emergencia actualizados.');
        } catch (err) {
            showToast(err.message);
        } finally {
            setSavingProfile(false);
        }
    };

    const handleExportFhir = async () => {
        try {
            const res = await portalDataApi.getFhirSummary(activeDni);
            if (res.fhirBundle) {
                downloadFhirIpsJson(res.fhirBundle, activeDni);
                showToast('Bundle HL7 FHIR R4 (IPS) descargado.');
            }
        } catch (err) {
            showToast(err.message);
        }
    };

    const handleGenerateDoctorQr = async () => {
        try {
            const res = await portalDataApi.createDoctorShare(activeDni, 30);
            const url = `${window.location.origin}/portal/medico/${res.shareToken}`;
            setGeneratedShare({ url, pin: res.share.pin_code, expiresAt: res.share.expires_at, id: res.share.id });
            await loadOverview(activeDni);
            showToast('Acceso temporal Modo Médico generado (válido 30 min).');
        } catch (err) {
            showToast(err.message);
        }
    };

    const handleRevokeShare = async (shareId) => {
        try {
            await portalDataApi.revokeDoctorShare(shareId);
            if (generatedShare?.id === shareId) setGeneratedShare(null);
            await loadOverview(activeDni);
            showToast('Acceso revocado de inmediato.');
        } catch (err) {
            showToast(err.message);
        }
    };

    const handleCheckin = async (t) => {
        try {
            await portalDataApi.checkinTurno(activeDni, {
                visitRef: String(t.id || `${t.fecha}_${t.hora}`),
                sede: t.sede,
                profesional: t.medico,
                fecha: t.fecha,
                hora: t.hora,
            });
            await loadOverview(activeDni);
            showToast('¡Check-in digital confirmado! Recepción ya fue notificada.');
        } catch (err) {
            showToast(err.message);
        }
    };

    const handleAddOrder = async (e) => {
        e.preventDefault();
        if (!newOrderTitle.trim()) return;
        try {
            await portalDataApi.addOrderWallet(activeDni, {
                titulo: newOrderTitle.trim(),
                profesional_solicitante: newOrderDoc.trim() || null,
            });
            setNewOrderTitle('');
            setNewOrderDoc('');
            await loadOverview(activeDni);
            showToast('Orden guardada en tu Billetera.');
        } catch (err) {
            showToast(err.message);
        }
    };

    const handleAddFamily = async (e) => {
        e.preventDefault();
        try {
            const res = await portalAuthApi.addFamilyRequest(famForm);
            const refreshed = await portalAuthApi.me();
            onFamilyChange(refreshed.familyLinks || []);
            if (res.requiresConsentOtp) {
                setPendingFamOtp({ dni: famForm.familiar_dni.replace(/\D/g, ''), maskedPhone: res.maskedPhone });
                showToast(`Enviamos código de consentimiento al WhatsApp ${res.maskedPhone}`);
            } else {
                setFamForm({ familiar_dni: '', parentesco: 'Hijo/a', es_menor: true });
                showToast('Familiar asociado y verificado.');
            }
        } catch (err) {
            showToast(err.message);
        }
    };

    const handleVerifyFamOtp = async (e) => {
        e.preventDefault();
        if (!pendingFamOtp) return;
        try {
            await portalAuthApi.verifyFamilyOtp(pendingFamOtp.dni, famOtpCode);
            const refreshed = await portalAuthApi.me();
            onFamilyChange(refreshed.familyLinks || []);
            setPendingFamOtp(null);
            setFamOtpCode('');
            setFamForm({ familiar_dni: '', parentesco: 'Hijo/a', es_menor: true });
            showToast('¡Consentimiento confirmado! Familiar habilitado.');
        } catch (err) {
            showToast(err.message);
        }
    };

    const handleSearchSlots = async (vg) => {
        setSelectedVg(vg);
        setLoadingSlots(true);
        setSlots([]);
        try {
            const vt = vg.visittypes?.[0];
            const res = await portalDataApi.getTurnosSlots({
                virtualGroupId: vg.id,
                visitTypeId: vt?.visittypeid,
                insuranceId: null,
            });
            setSlots(res.slots || []);
        } catch (err) {
            showToast(err.message);
        } finally {
            setLoadingSlots(false);
        }
    };

    const handleBetoAction = (actionId) => {
        setBetoOpen(false);
        if (actionId === 'download_hc_pdf' && overview) {
            downloadClinicalSummaryPdf(overview.profile, overview.clinical);
            showToast('Resumen de Historia Clínica descargado en PDF.');
        } else if (actionId === 'open_doctor_qr') {
            setActiveTab('medico');
        } else if (actionId === 'open_turnos') {
            setActiveTab('turnos');
        }
    };

    const navItems = [
        { id: 'inicio', label: 'Inicio', icon: HeartPulse },
        { id: 'turnos', label: 'Turnos', icon: Calendar },
        { id: 'hc', label: 'Historia y Estudios', icon: FileText },
        { id: 'billetera', label: 'Billetera', icon: Wallet },
        { id: 'familia', label: 'Mi Familia', icon: Users },
        { id: 'medico', label: 'Modo Médico QR', icon: QrCode },
    ];

    const clinical = overview?.clinical || {};
    const profile = overview?.profile || { nombre: activeProfileSummary.nombre, dni: activeDni };

    const filteredVgs = useMemo(() => {
        const list = catalog?.virtualGroups || [];
        const q = docSearch.trim().toLowerCase();
        if (!q) return list.slice(0, 12);
        return list.filter((v) =>
            String(v.name || '').toLowerCase().includes(q) ||
            String(v.specialityName || '').toLowerCase().includes(q)
        ).slice(0, 15);
    }, [catalog, docSearch]);

    return (
        <div style={{
            minHeight: '100vh',
            background: '#F8FAFC',
            fontFamily: "'Inter', system-ui, -apple-system, sans-serif",
            color: '#0F172A',
            paddingBottom: '72px',
        }}>
            {/* Topbar institucional Calidad-QOAG */}
            <header style={{
                background: '#FFFFFF',
                borderBottom: '1px solid #E2E8F0',
                position: 'sticky',
                top: 0,
                zIndex: 50,
            }}>
                <div style={{
                    maxWidth: '1180px', margin: '0 auto', padding: '12px 18px',
                    display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap',
                }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <div style={{
                            width: '38px', height: '38px', borderRadius: '10px',
                            background: 'linear-gradient(135deg, #0D3B66 0%, #2563EB 100%)',
                            display: 'flex', alignItems: 'center', justifyContent: 'center',
                        }}>
                            <HeartPulse size={20} color="#FFFFFF" />
                        </div>
                        <div>
                            <div style={{ fontSize: '0.68rem', fontWeight: 800, color: '#2563EB', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                                Sanatorio Argentino
                            </div>
                            <div style={{ fontSize: '0.96rem', fontWeight: 800, color: '#0F172A' }}>
                                Portal del Paciente
                            </div>
                        </div>
                    </div>

                    {/* Selector de Núcleo Familiar */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        <select
                            value={activeDni}
                            onChange={(e) => setActiveDni(e.target.value)}
                            aria-label="Seleccionar perfil familiar"
                            style={{
                                padding: '7px 12px', borderRadius: '9px',
                                border: '1.5px solid #BFDBFE', background: '#EFF6FF',
                                color: '#0D3B66', fontSize: '0.78rem', fontWeight: 800, cursor: 'pointer',
                            }}
                        >
                            <option value={account.dni}>👤 {account.nombre_completo} (Titular)</option>
                            {verifiedFamily.map((f) => (
                                <option key={f.id} value={f.familiar_dni}>
                                    👨‍👩‍👧 {f.familiar_nombre} ({f.parentesco})
                                </option>
                            ))}
                        </select>

                        <button
                            type="button"
                            onClick={() => setBetoOpen(true)}
                            style={{
                                display: 'inline-flex', alignItems: 'center', gap: '6px',
                                padding: '7px 13px', borderRadius: '9px', border: 'none',
                                background: 'linear-gradient(135deg, #0D3B66 0%, #2563EB 100%)',
                                color: '#FFFFFF', fontSize: '0.78rem', fontWeight: 800, cursor: 'pointer',
                            }}
                        >
                            <Sparkles size={14} color="#FDE047" /> Consultar a Beto
                        </button>

                        <button
                            type="button"
                            onClick={() => handleLogout(false)}
                            title="Cerrar sesión"
                            style={{
                                padding: '7px 10px', borderRadius: '9px',
                                border: '1px solid #E2E8F0', background: '#FFFFFF',
                                color: '#64748B', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px',
                                fontSize: '0.75rem', fontWeight: 700,
                            }}
                        >
                            <LogOut size={14} /> Salir
                        </button>
                    </div>
                </div>

                {/* Tabs de navegación limpia */}
                <div style={{ maxWidth: '1180px', margin: '0 auto', padding: '0 18px 10px', display: 'flex', gap: '6px', overflowX: 'auto' }}>
                    {navItems.map((item) => {
                        const Icon = item.icon;
                        const active = activeTab === item.id;
                        return (
                            <button
                                key={item.id}
                                type="button"
                                onClick={() => setActiveTab(item.id)}
                                style={{
                                    display: 'inline-flex', alignItems: 'center', gap: '6px',
                                    padding: '7px 13px', borderRadius: '9px', border: active ? '1px solid #BFDBFE' : '1px solid transparent',
                                    background: active ? '#EFF6FF' : 'transparent',
                                    color: active ? '#0D3B66' : '#475569',
                                    fontSize: '0.79rem', fontWeight: active ? 800 : 600,
                                    cursor: 'pointer', whiteSpace: 'nowrap',
                                }}
                            >
                                <Icon size={15} /> {item.label}
                            </button>
                        );
                    })}
                </div>
            </header>

            {toast && (
                <div style={{
                    position: 'fixed', bottom: '24px', left: '50%', transform: 'translateX(-50%)',
                    zIndex: 10099, background: '#0D3B66', color: '#FFFFFF',
                    padding: '10px 18px', borderRadius: '999px', fontSize: '0.8rem', fontWeight: 700,
                    boxShadow: '0 10px 28px rgba(13, 59, 102, 0.28)',
                }}>
                    {toast}
                </div>
            )}

            {/* Contenido principal */}
            <main style={{ maxWidth: '1180px', margin: '0 auto', padding: '20px 18px' }}>
                {loading && !overview ? (
                    <div style={{ padding: '48px', textAlign: 'center', color: '#64748B' }}>Cargando tu Portal de Salud...</div>
                ) : (
                    <>
                        {/* ═══ TAB 1: INICIO ═══ */}
                        {activeTab === 'inicio' && (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                                <div style={{
                                    background: 'linear-gradient(135deg, #0D3B66 0%, #1E40AF 100%)',
                                    borderRadius: '18px', padding: '22px 24px', color: '#FFFFFF',
                                    display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '14px',
                                }}>
                                    <div>
                                        <div style={{ fontSize: '0.72rem', color: '#BFDBFE', fontWeight: 700, textTransform: 'uppercase' }}>
                                            Perfil activo · {activeProfileSummary.tag}
                                        </div>
                                        <h2 style={{ margin: '4px 0 2px', fontSize: '1.35rem', fontWeight: 800 }}>
                                            Hola, {profile.nombre}
                                        </h2>
                                        <div style={{ fontSize: '0.8rem', color: '#DBEAFE' }}>
                                            DNI {profile.dni} · NHC {profile.nhc || '—'} · Cobertura: <strong>{profile.obraSocial || 'A confirmar'}</strong>
                                        </div>
                                    </div>
                                    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                                        <button
                                            type="button"
                                            onClick={() => downloadClinicalSummaryPdf(profile, clinical)}
                                            style={{
                                                display: 'inline-flex', alignItems: 'center', gap: '6px',
                                                padding: '9px 14px', borderRadius: '10px', border: 'none',
                                                background: '#FFFFFF', color: '#0D3B66', fontSize: '0.78rem', fontWeight: 800, cursor: 'pointer',
                                            }}
                                        >
                                            <Download size={14} /> Resumen HC (PDF)
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setActiveTab('medico')}
                                            style={{
                                                display: 'inline-flex', alignItems: 'center', gap: '6px',
                                                padding: '9px 14px', borderRadius: '10px',
                                                border: '1px solid rgba(255,255,255,0.35)', background: 'rgba(255,255,255,0.14)',
                                                color: '#FFFFFF', fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer',
                                            }}
                                        >
                                            <QrCode size={14} /> Modo Médico QR
                                        </button>
                                    </div>
                                </div>

                                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(310px, 1fr))', gap: '16px' }}>
                                    {/* Próximo Turno + Check-in Digital */}
                                    <div style={{ background: '#FFFFFF', borderRadius: '16px', border: '1px solid #E2E8F0', padding: '18px' }}>
                                        <div style={{ fontWeight: 800, color: '#0D3B66', fontSize: '0.92rem', marginBottom: '12px', display: 'flex', alignItems: 'center', gap: '7px' }}>
                                            <Calendar size={17} color="#2563EB" /> Próximos Turnos y Check-in Digital
                                        </div>
                                        {(clinical.turnos || []).length === 0 ? (
                                            <div style={{ fontSize: '0.82rem', color: '#64748B' }}>
                                                No tenés turnos próximos agendados. Podés consultar horarios en vivo en la pestaña <strong>Turnos</strong>.
                                            </div>
                                        ) : (
                                            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                                                {clinical.turnos.slice(0, 3).map((t, i) => {
                                                    const checked = (clinical.checkins || []).some((c) => c.fecha_turno === t.fecha && c.hora_turno === t.hora);
                                                    return (
                                                        <div key={i} style={{ padding: '11px 13px', borderRadius: '11px', background: '#F8FAFC', border: '1px solid #E2E8F0' }}>
                                                            <div style={{ fontSize: '0.84rem', fontWeight: 800, color: '#0F172A' }}>{t.medico || 'Profesional'}</div>
                                                            <div style={{ fontSize: '0.75rem', color: '#475569', marginTop: '2px' }}>
                                                                {t.fecha} · {t.hora} hs · {t.especialidad || 'Consulta'} {t.sede ? `(${t.sede})` : ''}
                                                            </div>
                                                            <div style={{ marginTop: '8px' }}>
                                                                {checked ? (
                                                                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '0.72rem', fontWeight: 700, color: '#059669' }}>
                                                                        <CheckCircle2 size={14} /> Check-in digital confirmado
                                                                    </span>
                                                                ) : (
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => handleCheckin(t)}
                                                                        style={{
                                                                            padding: '5px 11px', borderRadius: '8px', border: 'none',
                                                                            background: '#059669', color: '#FFFFFF', fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer',
                                                                        }}
                                                                    >
                                                                        Confirmar llegada (Check-in)
                                                                    </button>
                                                                )}
                                                            </div>
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        )}
                                    </div>

                                    {/* Pasaporte de Emergencia Offline */}
                                    <div style={{ background: '#FFFFFF', borderRadius: '16px', border: '1.5px solid #FECACA', padding: '18px' }}>
                                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px' }}>
                                            <div style={{ fontWeight: 800, color: '#991B1B', fontSize: '0.92rem', display: 'flex', alignItems: 'center', gap: '7px' }}>
                                                <ShieldAlert size={17} color="#DC2626" /> Pasaporte de Emergencia
                                            </div>
                                            <span style={{ fontSize: '0.67rem', fontWeight: 700, padding: '2px 8px', borderRadius: '999px', background: '#ECFDF5', color: '#047857' }}>
                                                Guardado offline
                                            </span>
                                        </div>
                                        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '0.8rem', color: '#334155' }}>
                                            <div><strong>Grupo sanguíneo:</strong> {profile.grupoSanguineo || 'Sin cargar'}</div>
                                            <div><strong>Alergias críticas:</strong> <span style={{ color: profile.alergias ? '#B91C1C' : '#64748B', fontWeight: 700 }}>{profile.alergias || 'Ninguna declarada'}</span></div>
                                            <div><strong>Medicación habitual:</strong> {profile.medicacion || 'Sin cargar'}</div>
                                            <div><strong>Contacto de emergencia:</strong> {profile.contactoEmergenciaNombre ? `${profile.contactoEmergenciaNombre} (${profile.contactoEmergenciaTel || ''})` : 'Sin cargar'}</div>
                                        </div>
                                        <button
                                            type="button"
                                            onClick={() => setActiveTab('hc')}
                                            style={{
                                                marginTop: '12px', padding: '6px 11px', borderRadius: '8px',
                                                border: '1px solid #CBD5E1', background: '#F8FAFC',
                                                color: '#0D3B66', fontSize: '0.73rem', fontWeight: 700, cursor: 'pointer',
                                            }}
                                        >
                                            Actualizar mis datos de emergencia →
                                        </button>
                                    </div>
                                </div>
                            </div>
                        )}

                        {/* ═══ TAB 2: TURNOS EN VIVO (WSSALUS) ═══ */}
                        {activeTab === 'turnos' && (
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '16px' }}>
                                <div style={{ background: '#FFFFFF', borderRadius: '16px', border: '1px solid #E2E8F0', padding: '18px' }}>
                                    <h3 style={{ margin: '0 0 12px', fontSize: '0.98rem', fontWeight: 800, color: '#0D3B66' }}>
                                        Buscar horarios libres en vivo (SALUS)
                                    </h3>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '8px 11px', borderRadius: '10px', border: '1.5px solid #CBD5E1', marginBottom: '12px' }}>
                                        <Search size={15} color="#64748B" />
                                        <input
                                            type="text"
                                            value={docSearch}
                                            onChange={(e) => setDocSearch(e.target.value)}
                                            placeholder="Buscá por especialidad o apellido (ej: Cardiología, Albacar)..."
                                            style={{ border: 'none', outline: 'none', width: '100%', fontSize: '0.82rem' }}
                                        />
                                    </div>
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '360px', overflowY: 'auto' }}>
                                        {filteredVgs.map((vg) => (
                                            <button
                                                key={vg.id}
                                                type="button"
                                                onClick={() => handleSearchSlots(vg)}
                                                style={{
                                                    textAlign: 'left', padding: '9px 11px', borderRadius: '10px',
                                                    border: selectedVg?.id === vg.id ? '1.5px solid #2563EB' : '1px solid #E2E8F0',
                                                    background: selectedVg?.id === vg.id ? '#EFF6FF' : '#F8FAFC',
                                                    cursor: 'pointer',
                                                }}
                                            >
                                                <div style={{ fontSize: '0.81rem', fontWeight: 800, color: '#0F172A' }}>{vg.name}</div>
                                                <div style={{ fontSize: '0.71rem', color: '#64748B' }}>{vg.specialityName} · {vg.centerName}</div>
                                            </button>
                                        ))}
                                    </div>
                                </div>

                                <div style={{ background: '#FFFFFF', borderRadius: '16px', border: '1px solid #E2E8F0', padding: '18px' }}>
                                    <h3 style={{ margin: '0 0 12px', fontSize: '0.98rem', fontWeight: 800, color: '#0D3B66' }}>
                                        {selectedVg ? `Horarios libres · ${selectedVg.name}` : 'Seleccioná un profesional'}
                                    </h3>
                                    {loadingSlots ? (
                                        <div style={{ fontSize: '0.82rem', color: '#64748B' }}>Consultando SALUS en tiempo real...</div>
                                    ) : slots.length === 0 ? (
                                        <div style={{ fontSize: '0.82rem', color: '#64748B' }}>
                                            {selectedVg ? 'Sin lugares libres en los próximos 14 días.' : 'Tocá un profesional a la izquierda para consultar sus horarios reales disponibles.'}
                                        </div>
                                    ) : (
                                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(135px, 1fr))', gap: '8px' }}>
                                            {slots.map((s, idx) => (
                                                <div key={idx} style={{ padding: '10px', borderRadius: '10px', background: '#EFF6FF', border: '1px solid #BFDBFE', textAlign: 'center' }}>
                                                    <div style={{ fontSize: '0.78rem', fontWeight: 800, color: '#0D3B66' }}>{s.ddmmyyyy}</div>
                                                    <div style={{ fontSize: '0.92rem', fontWeight: 800, color: '#2563EB' }}>{s.hour} hs</div>
                                                    <div style={{ fontSize: '0.67rem', color: '#475569' }}>{s.centerName}</div>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            </div>
                        )}

                        {/* ═══ TAB 3: HISTORIA CLÍNICA, ESTUDIOS Y HL7 FHIR ═══ */}
                        {activeTab === 'hc' && (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
                                    <h2 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 800, color: '#0D3B66' }}>
                                        Historia Clínica y Estudios · {profile.nombre}
                                    </h2>
                                    <div style={{ display: 'flex', gap: '8px' }}>
                                        <button
                                            type="button"
                                            onClick={() => downloadClinicalSummaryPdf(profile, clinical)}
                                            style={{
                                                display: 'inline-flex', alignItems: 'center', gap: '6px',
                                                padding: '8px 14px', borderRadius: '9px', border: 'none',
                                                background: '#0D3B66', color: '#FFFFFF', fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer',
                                            }}
                                        >
                                            <Download size={14} /> Descargar Resumen PDF
                                        </button>
                                        <button
                                            type="button"
                                            onClick={handleExportFhir}
                                            style={{
                                                display: 'inline-flex', alignItems: 'center', gap: '6px',
                                                padding: '8px 14px', borderRadius: '9px',
                                                border: '1.5px solid #2563EB', background: '#EFF6FF',
                                                color: '#1E40AF', fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer',
                                            }}
                                        >
                                            <Code2 size={14} /> Exportar HL7 FHIR R4 (IPS)
                                        </button>
                                    </div>
                                </div>

                                {activeDni === account.dni && (
                                    <form onSubmit={handleSaveClinicalProfile} style={{ background: '#FFFFFF', borderRadius: '16px', border: '1px solid #E2E8F0', padding: '18px', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px' }}>
                                        <div>
                                            <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 800, color: '#334155', marginBottom: '4px' }}>Grupo Sanguíneo</label>
                                            <input value={profileForm.grupo_sanguineo} onChange={(e) => setProfileForm(f => ({ ...f, grupo_sanguineo: e.target.value }))} placeholder="Ej: O+, A-" style={{ width: '100%', padding: '8px 10px', borderRadius: '8px', border: '1px solid #CBD5E1', boxSizing: 'border-box' }} />
                                        </div>
                                        <div>
                                            <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 800, color: '#B91C1C', marginBottom: '4px' }}>Alergias Críticas</label>
                                            <input value={profileForm.alergias_declaradas} onChange={(e) => setProfileForm(f => ({ ...f, alergias_declaradas: e.target.value }))} placeholder="Ej: Penicilina, Yodo, Látex..." style={{ width: '100%', padding: '8px 10px', borderRadius: '8px', border: '1px solid #FCA5A5', boxSizing: 'border-box' }} />
                                        </div>
                                        <div>
                                            <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 800, color: '#334155', marginBottom: '4px' }}>Medicación Habitual</label>
                                            <input value={profileForm.medicacion_habitual} onChange={(e) => setProfileForm(f => ({ ...f, medicacion_habitual: e.target.value }))} placeholder="Ej: Levotiroxina 50mcg, Losartán..." style={{ width: '100%', padding: '8px 10px', borderRadius: '8px', border: '1px solid #CBD5E1', boxSizing: 'border-box' }} />
                                        </div>
                                        <div>
                                            <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 800, color: '#334155', marginBottom: '4px' }}>Contacto de Emergencia</label>
                                            <div style={{ display: 'flex', gap: '6px' }}>
                                                <input value={profileForm.contacto_emergencia_nombre} onChange={(e) => setProfileForm(f => ({ ...f, contacto_emergencia_nombre: e.target.value }))} placeholder="Nombre" style={{ flex: 1, padding: '8px 10px', borderRadius: '8px', border: '1px solid #CBD5E1', minWidth: 0 }} />
                                                <input value={profileForm.contacto_emergencia_tel} onChange={(e) => setProfileForm(f => ({ ...f, contacto_emergencia_tel: e.target.value }))} placeholder="Teléfono" style={{ width: '115px', padding: '8px 10px', borderRadius: '8px', border: '1px solid #CBD5E1' }} />
                                            </div>
                                        </div>
                                        <div style={{ gridColumn: '1 / -1', display: 'flex', justifyContent: 'flex-end' }}>
                                            <button type="submit" disabled={savingProfile} style={{ padding: '8px 16px', borderRadius: '9px', border: 'none', background: '#2563EB', color: '#FFFFFF', fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer' }}>
                                                {savingProfile ? 'Guardando...' : 'Guardar mis datos clínicos'}
                                            </button>
                                        </div>
                                    </form>
                                )}

                                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '16px' }}>
                                    <div style={{ background: '#FFFFFF', borderRadius: '16px', border: '1px solid #E2E8F0', padding: '18px' }}>
                                        <h3 style={{ margin: '0 0 10px', fontSize: '0.92rem', fontWeight: 800, color: '#0D3B66' }}>Cirugías Registradas ({clinical.cirugias?.length || 0})</h3>
                                        {(clinical.cirugias || []).length === 0 ? <div style={{ fontSize: '0.8rem', color: '#94A3B8' }}>Sin registros.</div> : (
                                            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                                                {clinical.cirugias.map((c) => (
                                                    <div key={c.id} style={{ padding: '10px', borderRadius: '10px', background: '#F8FAFC', border: '1px solid #E2E8F0' }}>
                                                        <div style={{ fontSize: '0.81rem', fontWeight: 800 }}>{c.descripcion || c.modulo}</div>
                                                        <div style={{ fontSize: '0.72rem', color: '#64748B' }}>{c.fecha_cirugia} · Dr/a. {c.medico}</div>
                                                    </div>
                                                ))}
                                            </div>
                                        )}
                                    </div>

                                    <div style={{ background: '#FFFFFF', borderRadius: '16px', border: '1px solid #E2E8F0', padding: '18px' }}>
                                        <h3 style={{ margin: '0 0 10px', fontSize: '0.92rem', fontWeight: 800, color: '#0D3B66' }}>Diagnóstico por Imágenes ({clinical.estudiosDxi?.length || 0})</h3>
                                        {(clinical.estudiosDxi || []).length === 0 ? <div style={{ fontSize: '0.8rem', color: '#94A3B8' }}>Sin estudios registrados.</div> : (
                                            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                                                {clinical.estudiosDxi.map((e) => (
                                                    <div key={e.id} style={{ padding: '10px', borderRadius: '10px', background: '#F8FAFC', border: '1px solid #E2E8F0' }}>
                                                        <div style={{ fontSize: '0.81rem', fontWeight: 800 }}>{e.modalidad} — {e.estudio}</div>
                                                        <div style={{ fontSize: '0.72rem', color: '#64748B' }}>{e.fecha_estudio} · {e.sede || 'Sanatorio Argentino'}</div>
                                                    </div>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                </div>
                            </div>
                        )}

                        {/* ═══ TAB 4: BILLETERA DE ÓRDENES Y ESTADO DE CUENTA ═══ */}
                        {activeTab === 'billetera' && (
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '16px' }}>
                                <div style={{ background: '#FFFFFF', borderRadius: '16px', border: '1px solid #E2E8F0', padding: '18px' }}>
                                    <h3 style={{ margin: '0 0 12px', fontSize: '0.95rem', fontWeight: 800, color: '#0D3B66' }}>Mis Órdenes y Autorizaciones</h3>
                                    <form onSubmit={handleAddOrder} style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '14px' }}>
                                        <input value={newOrderTitle} onChange={(e) => setNewOrderTitle(e.target.value)} placeholder="Práctica / Estudio (ej: Ecografía Abdominal)" required style={{ padding: '8px 11px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.82rem' }} />
                                        <div style={{ display: 'flex', gap: '8px' }}>
                                            <input value={newOrderDoc} onChange={(e) => setNewOrderDoc(e.target.value)} placeholder="Médico solicitante (opcional)" style={{ flex: 1, padding: '8px 11px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.82rem' }} />
                                            <button type="submit" style={{ padding: '8px 14px', borderRadius: '8px', border: 'none', background: '#0D3B66', color: '#FFFFFF', fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                                                <Plus size={14} /> Agregar
                                            </button>
                                        </div>
                                    </form>
                                    {(clinical.billetera || []).length === 0 ? <div style={{ fontSize: '0.8rem', color: '#94A3B8' }}>Todavía no cargaste órdenes en tu billetera.</div> : (
                                        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                                            {clinical.billetera.map((o) => (
                                                <div key={o.id} style={{ padding: '10px 12px', borderRadius: '10px', background: '#F8FAFC', border: '1px solid #E2E8F0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                                    <div>
                                                        <div style={{ fontSize: '0.82rem', fontWeight: 800 }}>{o.titulo}</div>
                                                        <div style={{ fontSize: '0.71rem', color: '#64748B' }}>{o.profesional_solicitante || 'Sin médico'} · Estado: <strong>{o.estado}</strong></div>
                                                    </div>
                                                    <button type="button" onClick={async () => { await portalDataApi.deleteOrderWallet(o.id); loadOverview(activeDni); }} style={{ border: 'none', background: 'none', color: '#DC2626', cursor: 'pointer' }}>
                                                        <Trash2 size={14} />
                                                    </button>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>

                                <div style={{ background: '#FFFFFF', borderRadius: '16px', border: '1px solid #E2E8F0', padding: '18px' }}>
                                    <h3 style={{ margin: '0 0 10px', fontSize: '0.95rem', fontWeight: 800, color: '#0D3B66' }}>Estado de Cuenta y Libre de Deuda</h3>
                                    {(clinical.deudas || []).length === 0 ? (
                                        <div style={{ padding: '14px', borderRadius: '12px', background: '#ECFDF5', border: '1px solid #A7F3D0', color: '#065F46', fontSize: '0.83rem', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '8px' }}>
                                            <CheckCircle2 size={18} /> Sin saldos pendientes registrados en Sanatorio Argentino.
                                        </div>
                                    ) : (
                                        clinical.deudas.map((d) => (
                                            <div key={d.id} style={{ padding: '12px', borderRadius: '11px', background: '#FFFBEB', border: '1px solid #FDE68A', fontSize: '0.82rem' }}>
                                                <strong>Estado:</strong> {d.estado} · <strong>Facturas:</strong> {d.cantidad_facturas || 0}
                                            </div>
                                        ))
                                    )}
                                </div>
                            </div>
                        )}

                        {/* ═══ TAB 5: NÚCLEO FAMILIAR ═══ */}
                        {activeTab === 'familia' && (
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '16px' }}>
                                <div style={{ background: '#FFFFFF', borderRadius: '16px', border: '1px solid #E2E8F0', padding: '18px' }}>
                                    <h3 style={{ margin: '0 0 10px', fontSize: '0.95rem', fontWeight: 800, color: '#0D3B66' }}>Asociar un Familiar</h3>
                                    <p style={{ margin: '0 0 12px', fontSize: '0.77rem', color: '#64748B' }}>
                                        Los menores de 18 años se vinculan directo. Los mayores requieren código de consentimiento enviado a su WhatsApp (Ley 26.529).
                                    </p>
                                    <form onSubmit={handleAddFamily} style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                                        <input value={famForm.familiar_dni} onChange={(e) => setFamForm(f => ({ ...f, familiar_dni: e.target.value.replace(/\D/g, '').slice(0, 9) }))} placeholder="DNI del familiar (sin puntos)" required style={{ padding: '9px 11px', borderRadius: '9px', border: '1px solid #CBD5E1', fontSize: '0.83rem' }} />
                                        <select value={famForm.parentesco} onChange={(e) => setFamForm(f => ({ ...f, parentesco: e.target.value }))} style={{ padding: '9px 11px', borderRadius: '9px', border: '1px solid #CBD5E1', fontSize: '0.83rem' }}>
                                            <option value="Hijo/a">Hijo / Hija</option>
                                            <option value="Esposo/a">Esposo / Esposa / Pareja</option>
                                            <option value="Madre / Padre">Madre / Padre</option>
                                            <option value="Otro familiar">Otro familiar a cargo</option>
                                        </select>
                                        <label style={{ display: 'inline-flex', alignItems: 'center', gap: '7px', fontSize: '0.78rem', fontWeight: 600 }}>
                                            <input type="checkbox" checked={famForm.es_menor} onChange={(e) => setFamForm(f => ({ ...f, es_menor: e.target.checked }))} />
                                            Es menor de 18 años a mi cargo
                                        </label>
                                        <button type="submit" style={{ padding: '9px 16px', borderRadius: '9px', border: 'none', background: '#0D3B66', color: '#FFFFFF', fontSize: '0.8rem', fontWeight: 700, cursor: 'pointer' }}>
                                            Asociar familiar
                                        </button>
                                    </form>

                                    {pendingFamOtp && (
                                        <form onSubmit={handleVerifyFamOtp} style={{ marginTop: '14px', padding: '12px', borderRadius: '11px', background: '#EFF6FF', border: '1px solid #BFDBFE', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                                            <div style={{ fontSize: '0.76rem', color: '#1E40AF', fontWeight: 700 }}>
                                                Ingresá el código de 6 dígitos enviado al WhatsApp {pendingFamOtp.maskedPhone} de tu familiar:
                                            </div>
                                            <div style={{ display: 'flex', gap: '8px' }}>
                                                <input value={famOtpCode} onChange={(e) => setFamOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="000000" required style={{ flex: 1, padding: '8px', borderRadius: '8px', border: '1px solid #2563EB', textAlign: 'center', fontWeight: 800, letterSpacing: '0.2em' }} />
                                                <button type="submit" style={{ padding: '8px 14px', borderRadius: '8px', border: 'none', background: '#2563EB', color: '#FFFFFF', fontWeight: 700, cursor: 'pointer' }}>Confirmar</button>
                                            </div>
                                        </form>
                                    )}
                                </div>

                                <div style={{ background: '#FFFFFF', borderRadius: '16px', border: '1px solid #E2E8F0', padding: '18px' }}>
                                    <h3 style={{ margin: '0 0 12px', fontSize: '0.95rem', fontWeight: 800, color: '#0D3B66' }}>Mi Grupo Familiar ({(familyLinks || []).length})</h3>
                                    {(familyLinks || []).length === 0 ? (
                                        <div style={{ fontSize: '0.8rem', color: '#94A3B8' }}>Aún no asociaste familiares.</div>
                                    ) : (
                                        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                                            {familyLinks.map((f) => (
                                                <div key={f.id} style={{ padding: '11px 13px', borderRadius: '11px', background: '#F8FAFC', border: '1px solid #E2E8F0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                                                    <div>
                                                        <div style={{ fontSize: '0.84rem', fontWeight: 800 }}>{f.familiar_nombre}</div>
                                                        <div style={{ fontSize: '0.72rem', color: '#64748B' }}>{f.parentesco} · DNI {f.familiar_dni} · <strong>{f.status === 'verified' ? 'Verificado' : 'Pendiente OTP'}</strong></div>
                                                    </div>
                                                    <div style={{ display: 'flex', gap: '6px' }}>
                                                        {f.status === 'verified' && (
                                                            <button type="button" onClick={() => { setActiveDni(f.familiar_dni); setActiveTab('inicio'); }} style={{ padding: '5px 9px', borderRadius: '7px', border: '1px solid #BFDBFE', background: '#EFF6FF', color: '#1E40AF', fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer' }}>
                                                                Ver perfil
                                                            </button>
                                                        )}
                                                        <button type="button" onClick={async () => { await portalAuthApi.revokeFamily(f.id); const r = await portalAuthApi.me(); onFamilyChange(r.familyLinks || []); if (activeDni === f.familiar_dni) setActiveDni(account.dni); }} style={{ padding: '5px 8px', borderRadius: '7px', border: '1px solid #FECACA', background: '#FEF2F2', color: '#DC2626', fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer' }}>
                                                            Quitar
                                                        </button>
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            </div>
                        )}

                        {/* ═══ TAB 6: MODO MÉDICO QR (30 MIN) + AUDITORÍA ZERO TRUST ═══ */}
                        {activeTab === 'medico' && (
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '16px' }}>
                                <div style={{ background: '#FFFFFF', borderRadius: '16px', border: '1.5px solid #BFDBFE', padding: '20px' }}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 800, color: '#0D3B66', fontSize: '1rem', marginBottom: '6px' }}>
                                        <QrCode size={20} color="#2563EB" /> Compartir Ficha Clínica (Modo Médico)
                                    </div>
                                    <p style={{ margin: '0 0 14px', fontSize: '0.8rem', color: '#475569', lineHeight: 1.5 }}>
                                        Generá un enlace/QR temporal válido por <strong>30 minutos</strong> para que tu médico vea en 10 segundos tus alergias, tratamientos, cirugías previas y pueda exportar tu resumen en <strong>HL7 FHIR R4 (IPS)</strong>.
                                    </p>
                                    <button
                                        type="button"
                                        onClick={handleGenerateDoctorQr}
                                        style={{
                                            display: 'inline-flex', alignItems: 'center', gap: '7px',
                                            padding: '10px 18px', borderRadius: '10px', border: 'none',
                                            background: 'linear-gradient(135deg, #0D3B66 0%, #2563EB 100%)',
                                            color: '#FFFFFF', fontSize: '0.82rem', fontWeight: 800, cursor: 'pointer',
                                        }}
                                    >
                                        <QrCode size={16} /> Generar QR / Enlace Temporal (30 min)
                                    </button>

                                    {generatedShare && (
                                        <div style={{ marginTop: '16px', padding: '16px', borderRadius: '14px', background: '#F8FAFC', border: '1.5px solid #93C5FD', textAlign: 'center' }}>
                                            <img
                                                src={`https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=${encodeURIComponent(generatedShare.url)}`}
                                                alt="QR Modo Médico"
                                                style={{ width: '170px', height: '170px', borderRadius: '10px', background: '#FFFFFF', padding: '6px', border: '1px solid #E2E8F0' }}
                                            />
                                            <div style={{ marginTop: '8px', fontSize: '0.78rem', fontWeight: 800, color: '#0D3B66' }}>
                                                PIN de respaldo: {generatedShare.pin}
                                            </div>
                                            <div style={{ fontSize: '0.7rem', color: '#64748B', marginTop: '2px' }}>
                                                Vence a las {new Date(generatedShare.expiresAt).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })}
                                            </div>
                                            <div style={{ display: 'flex', justifyContent: 'center', gap: '8px', marginTop: '10px', flexWrap: 'wrap' }}>
                                                <button type="button" onClick={() => { navigator.clipboard?.writeText(generatedShare.url); showToast('Enlace clínico copiado.'); }} style={{ padding: '6px 12px', borderRadius: '8px', border: '1px solid #CBD5E1', background: '#FFFFFF', fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                                                    <Copy size={13} /> Copiar enlace
                                                </button>
                                                <a href={generatedShare.url} target="_blank" rel="noreferrer" style={{ padding: '6px 12px', borderRadius: '8px', background: '#0D3B66', color: '#FFFFFF', fontSize: '0.74rem', fontWeight: 700, textDecoration: 'none' }}>
                                                    Abrir vista médico →
                                                </a>
                                                <button type="button" onClick={() => handleRevokeShare(generatedShare.id)} style={{ padding: '6px 12px', borderRadius: '8px', border: '1px solid #FECACA', background: '#FEF2F2', color: '#DC2626', fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer' }}>
                                                    Revocar ya
                                                </button>
                                            </div>
                                        </div>
                                    )}
                                </div>

                                {/* Auditoría de Accesos (Transparencia Ley 26.529) */}
                                <div style={{ background: '#FFFFFF', borderRadius: '16px', border: '1px solid #E2E8F0', padding: '20px' }}>
                                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px' }}>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '7px', fontWeight: 800, color: '#0D3B66', fontSize: '0.94rem' }}>
                                            <ShieldCheck size={18} color="#059669" /> Auditoría de Accesos (Ley 26.529)
                                        </div>
                                        <button type="button" onClick={() => handleLogout(true)} style={{ padding: '5px 10px', borderRadius: '7px', border: '1px solid #FECACA', background: '#FEF2F2', color: '#B91C1C', fontSize: '0.7rem', fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                                            <Lock size={12} /> Cerrar todas las sesiones
                                        </button>
                                    </div>
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '340px', overflowY: 'auto' }}>
                                        {auditLogs.length === 0 ? (
                                            <div style={{ fontSize: '0.78rem', color: '#94A3B8' }}>Sin eventos recientes.</div>
                                        ) : (
                                            auditLogs.map((l) => (
                                                <div key={l.id} style={{ padding: '8px 10px', borderRadius: '8px', background: '#F8FAFC', border: '1px solid #F1F5F9', fontSize: '0.74rem', display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
                                                    <span><strong>{l.action}</strong> ({l.actor_type})</span>
                                                    <span style={{ color: '#64748B', whiteSpace: 'nowrap' }}>{new Date(l.created_at).toLocaleString('es-AR')}</span>
                                                </div>
                                            ))
                                        )}
                                    </div>
                                </div>
                            </div>
                        )}
                    </>
                )}
            </main>

            {/* Drawer Beto del Paciente */}
            <PortalBetoDrawer
                open={betoOpen}
                onClose={() => setBetoOpen(false)}
                activeProfile={profile}
                onAction={handleBetoAction}
            />
        </div>
    );
}
