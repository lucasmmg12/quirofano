import { useState, useEffect, useCallback, useMemo } from 'react';
import {
    HeartPulse, Calendar, FileText, Users, QrCode, Wallet,
    LogOut, Sparkles, CheckCircle2, ShieldCheck, Download, Code2,
    Plus, Trash2, Copy, RefreshCw, ShieldAlert, Search, Stethoscope, Lock, Activity, Clock,
    PanelLeft, PanelLeftClose, X, MapPin, Upload, ExternalLink, CalendarX2, RotateCcw,
    FileCheck2, Microscope, Send, Eye, Printer,
} from 'lucide-react';
import {
    portalAuthApi,
    portalDataApi,
    setPortalToken,
    saveOfflinePassport,
} from '../services/portalClient';
import { downloadClinicalSummaryPdf, downloadFhirIpsJson, downloadAttendanceCertificatePdf, downloadStudyReportPdf } from '../utils/portalPdfExporter';
import PortalBetoDrawer from './PortalBetoDrawer';
import PortalAgentChatDrawer from './PortalAgentChatDrawer';
import PortalConsentModal from './PortalConsentModal';
import PortalPrivacyPanel from './PortalPrivacyPanel';
import PortalGuidePanel from './PortalGuidePanel';
import PortalDoctorsDirectoryPanel from './PortalDoctorsDirectoryPanel';
import '../styles/portal.css';

function prettyName(raw) {
    const clean = String(raw || '').trim();
    if (!clean) return 'Paciente';
    if (clean.includes(',')) {
        const [ap, nom] = clean.split(',').map((s) => s.trim());
        const first = (nom || '').split(' ')[0] || ap;
        return first.charAt(0).toUpperCase() + first.slice(1).toLowerCase();
    }
    return clean.split(' ')[0].charAt(0).toUpperCase() + clean.split(' ')[0].slice(1).toLowerCase();
}

function prettyFull(raw) {
    return String(raw || '')
        .toLowerCase()
        .replace(/(^|[\s,/-])([a-záéíóúñ])/g, (_, sep, ch) => sep + ch.toUpperCase())
        .trim();
}

function fmtDateAr(iso) {
    if (!iso) return '—';
    const part = String(iso).slice(0, 10);
    const [y, m, d] = part.split('-');
    if (!y || !m || !d) return part;
    return `${d}/${m}/${y}`;
}

export default function PortalDashboard({ account, familyLinks, onAccountChange, onFamilyChange, onLoggedOut }) {
    const [activeTab, setActiveTab] = useState('inicio');
    const [hcSection, setHcSection] = useState('evoluciones');
    const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
        try { return localStorage.getItem('portal_sidebar_collapsed') === 'true'; } catch { return false; }
    });
    const toggleSidebar = () => {
        setSidebarCollapsed((prev) => {
            const next = !prev;
            try { localStorage.setItem('portal_sidebar_collapsed', String(next)); } catch { /* ignore */ }
            return next;
        });
    }; // inicio | turnos | hc | billetera | familia | medico
    const [activeDni, setActiveDni] = useState(account.dni);
    const [overview, setOverview] = useState(null);
    const [loading, setLoading] = useState(true);
    const [refreshingLive, setRefreshingLive] = useState(false);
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

    // Buscador de Turnos en vivo (WSSalus — flujo Cita Online)
    const [catalog, setCatalog] = useState(null);
    const [docSearch, setDocSearch] = useState('');
    const [selectedSpecialty, setSelectedSpecialty] = useState('');
    const [selectedCenter, setSelectedCenter] = useState('');
    const [selectedVg, setSelectedVg] = useState(null);
    const [selectedVgParams, setSelectedVgParams] = useState(null);
    const [loadingVgParams, setLoadingVgParams] = useState(false);

    useEffect(() => {
        if (!selectedVg?.name) {
            setSelectedVgParams(null);
            return;
        }
        let cancelled = false;
        const cleanName = String(selectedVg.name)
            .replace(/\([^)]*\)/g, ' ')
            .replace(/^(dr\.?|dra\.?)\s+/i, '')
            .replace(/,/g, ' ')
            .trim();
        const tokens = cleanName.split(/\s+/).filter((t) => t.length >= 3);
        const searchKey = tokens.slice(0, 2).join(' ') || cleanName;
        if (!searchKey) {
            setSelectedVgParams(null);
            return;
        }
        setLoadingVgParams(true);
        portalDataApi.getDoctorsDirectory({ query: searchKey })
            .then((res) => {
                if (cancelled) return;
                const list = res?.doctors || [];
                // Buscar mejor coincidencia por apellido + especialidad
                const surname = (tokens[0] || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
                const espLow = String(selectedVg.specialityName || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
                const best = list.find((d) => {
                    const dn = `${d.nombre} ${d.nombreOriginal || ''}`.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
                    const de = String(d.especialidad || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
                    return dn.includes(surname) && (!espLow || de.includes(espLow.split(/\s+/)[0]));
                }) || list[0] || null;
                setSelectedVgParams(best);
            })
            .catch(() => { if (!cancelled) setSelectedVgParams(null); })
            .finally(() => { if (!cancelled) setLoadingVgParams(false); });
        return () => { cancelled = true; };
    }, [selectedVg?.id, selectedVg?.name, selectedVg?.specialityName]);
    const [selectedVisitTypeId, setSelectedVisitTypeId] = useState('');
    const [selectedInsuranceId, setSelectedInsuranceId] = useState('');
    const [slots, setSlots] = useState([]);
    const [selectedDayKey, setSelectedDayKey] = useState('');
    const [slotsOffsetDays, setSlotsOffsetDays] = useState(0);
    const [loadingSlots, setLoadingSlots] = useState(false);
    const [selectedSlot, setSelectedSlot] = useState(null);
    const [bookingSlot, setBookingSlot] = useState(false);
    const [bookedResult, setBookedResult] = useState(null);

    // Billetera de órdenes (con carga de Foto/PDF + Lectura IA + Envío a Contact Center)
    const [newOrderTitle, setNewOrderTitle] = useState('');
    const [newOrderDoc, setNewOrderDoc] = useState('');
    const [newOrderFile, setNewOrderFile] = useState(null); // { base64, name, mime }
    const [newOrderReqAuth, setNewOrderReqAuth] = useState(true);
    const [uploadingOrder, setUploadingOrder] = useState(false);
    const [openingOrderId, setOpeningOrderId] = useState(null);

    // Cancelación de turnos (Bolsa de Cancelaciones Contact Center)
    const [cancelModalTurno, setCancelModalTurno] = useState(null);
    const [cancelReason, setCancelReason] = useState('');
    const [cancelingTurno, setCancelingTurno] = useState(false);

    // Solicitud guiada de prácticas especiales (Chequeo Mujer, TAC/RMN, Eco Obstétrica, Presupuesto Qx)
    const [specialModalTipo, setSpecialModalTipo] = useState('');
    const [specialDetalle, setSpecialDetalle] = useState('');
    const [specialPrefHorario, setSpecialPrefHorario] = useState('Mañana');
    const [sendingSpecial, setSendingSpecial] = useState(false);

    // Núcleo familiar
    const [famForm, setFamForm] = useState({ familiar_dni: '', parentesco: 'Hijo/a', es_menor: true });
    const [pendingFamOtp, setPendingFamOtp] = useState(null);
    const [famOtpCode, setFamOtpCode] = useState('');

    // Modo Médico QR
    const [generatedShare, setGeneratedShare] = useState(null);
    const [auditLogs, setAuditLogs] = useState([]);
    const [downloadingPdfId, setDownloadingPdfId] = useState(null);
    const [loadingDocId, setLoadingDocId] = useState(null);
    const [docViewer, setDocViewer] = useState(null);

    const handleDownloadSalusPdf = async (idImagen, title = 'Estudio PDF', date = '') => {
        setDownloadingPdfId(idImagen);
        try {
            const res = await portalDataApi.downloadSalusPdf(activeDni, idImagen);
            if (res?.signedUrl) {
                setDocViewer({
                    title,
                    date,
                    fileName: res.fileName || 'estudio.pdf',
                    signedUrl: res.signedUrl,
                    isPdf: true,
                    previewHtml: null,
                });
            }
        } catch (err) {
            showToast(err.message || 'No pudimos abrir el PDF del estudio.');
        } finally {
            setDownloadingPdfId(null);
        }
    };

    const handleOpenSalusDoc = async (doc, mode = 'view') => {
        if (!doc?.id) return;
        setLoadingDocId(doc.id);
        try {
            const res = await portalDataApi.downloadSalusDoc(activeDni, doc.id);
            if (!res?.signedUrl) throw new Error('No se pudo obtener el documento.');
            if (mode === 'download') {
                const a = document.createElement('a');
                a.href = res.signedUrl;
                a.download = res.fileName || 'documento';
                a.target = '_blank';
                a.rel = 'noopener noreferrer';
                document.body.appendChild(a);
                a.click();
                a.remove();
                showToast('Descargando documento (enlace seguro 5 min).');
            } else {
                setDocViewer({
                    title: cleanDocTitle(doc.documento || res.titulo || 'Documento clínico'),
                    date: doc.fecha,
                    fileName: res.fileName || 'documento',
                    signedUrl: res.signedUrl,
                    isPdf: Boolean(res.isPdf),
                    previewHtml: res.previewHtml || null,
                });
            }
        } catch (err) {
            showToast(err.message || 'No pudimos abrir el documento clínico.');
        } finally {
            setLoadingDocId(null);
        }
    };

    const handlePrintViewerDoc = () => {
        if (!docViewer) return;
        if (docViewer.isPdf && docViewer.signedUrl) {
            window.open(docViewer.signedUrl, '_blank', 'noopener,noreferrer');
            return;
        }
        if (docViewer.previewHtml) {
            const iframe = document.createElement('iframe');
            iframe.style.position = 'fixed';
            iframe.style.right = '0';
            iframe.style.bottom = '0';
            iframe.style.width = '0';
            iframe.style.height = '0';
            iframe.style.border = '0';
            document.body.appendChild(iframe);
            const htmlDoc = `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"/><title>${docViewer.title}</title><style>body{font-family:Calibri,Arial,sans-serif;padding:24px;color:#0F172A;line-height:1.45;}table{border-collapse:collapse;width:100%;margin:10px 0;}td,th{border:1px solid #CBD5E1;padding:6px 8px;font-size:12px;}img{max-width:100%;height:auto;}</style></head><body>${docViewer.previewHtml}</body></html>`;
            iframe.contentWindow.document.open();
            iframe.contentWindow.document.write(htmlDoc);
            iframe.contentWindow.document.close();
            setTimeout(() => {
                iframe.contentWindow.focus();
                iframe.contentWindow.print();
                setTimeout(() => iframe.remove(), 1500);
            }, 250);
        }
    };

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

    const loadOverview = useCallback(async (dniToLoad, forceLive = false) => {
        if (forceLive) setRefreshingLive(true);
        else setLoading(true);
        try {
            const res = await portalDataApi.getOverview(dniToLoad, forceLive);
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
            if (forceLive) showToast('Datos actualizados desde SALUS.');
        } catch (err) {
            showToast(err.message || 'No pudimos cargar tu información.');
        } finally {
            setLoading(false);
            setRefreshingLive(false);
        }
    }, [account.dni]);

    useEffect(() => {
        loadOverview(activeDni, false);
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
            await loadOverview(activeDni, false);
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
            await loadOverview(activeDni, false);
            showToast('Acceso temporal Modo Médico generado (válido 30 min).');
        } catch (err) {
            showToast(err.message);
        }
    };

    const handleRevokeShare = async (shareId) => {
        try {
            await portalDataApi.revokeDoctorShare(shareId);
            if (generatedShare?.id === shareId) setGeneratedShare(null);
            await loadOverview(activeDni, false);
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
            await loadOverview(activeDni, false);
            showToast('¡Check-in digital confirmado!');
        } catch (err) {
            showToast(err.message);
        }
    };

    const handleConfirmCancelTurno = async (e) => {
        e.preventDefault();
        if (!cancelModalTurno) return;
        setCancelingTurno(true);
        try {
            await portalDataApi.cancelTurno(activeDni, {
                turnoId: cancelModalTurno.id ? String(cancelModalTurno.id) : null,
                fecha: cancelModalTurno.fecha,
                hora: cancelModalTurno.hora,
                medico: cancelModalTurno.medico,
                especialidad: cancelModalTurno.especialidad,
                sede: cancelModalTurno.sede,
                motivo: cancelReason.trim() || 'Cancelación solicitada desde Portal del Paciente',
            });
            setCancelModalTurno(null);
            setCancelReason('');
            await loadOverview(activeDni, false);
            showToast('Cancelación enviada al Contact Center. Te avisaremos al liberar el turno.');
        } catch (err) {
            showToast(err.message || 'No se pudo registrar la cancelación.');
        } finally {
            setCancelingTurno(false);
        }
    };

    const handleRescheduleTurno = async (t) => {
        const rawDoc = String(t.medico || '').trim();
        const surname = rawDoc.includes(',') ? rawDoc.split(',')[0].trim() : rawDoc.split(/\s+/)[0] || '';
        setActiveTab('turnos');
        setSelectedSpecialty('');
        setSelectedCenter('');
        setDocSearch(surname);
        if (catalog?.virtualGroups?.length && surname) {
            const match = catalog.virtualGroups.find((vg) =>
                String(vg.name || '').toLowerCase().includes(surname.toLowerCase())
            );
            if (match) {
                handleSearchSlots(match);
            }
        }
        showToast(`Buscando nuevos horarios${surname ? ` para ${prettyFull(surname)}` : ''}...`);
    };

    const handleOrderFileChange = (e) => {
        const file = e.target.files?.[0];
        if (!file) {
            setNewOrderFile(null);
            return;
        }
        if (file.size > 4.5 * 1024 * 1024) {
            showToast('El archivo supera el máximo de 4,5 MB.');
            e.target.value = '';
            return;
        }
        const reader = new FileReader();
        reader.onload = () => {
            setNewOrderFile({
                base64: String(reader.result || ''),
                name: file.name,
                mime: file.type || 'image/jpeg',
            });
        };
        reader.readAsDataURL(file);
    };

    const handleAddOrder = async (e) => {
        e.preventDefault();
        if (!newOrderTitle.trim() && !newOrderFile) {
            showToast('Escribí el estudio o adjuntá una foto/PDF de tu orden.');
            return;
        }
        setUploadingOrder(true);
        try {
            const res = await portalDataApi.uploadOrderWallet(activeDni, {
                titulo: newOrderTitle.trim(),
                profesional_solicitante: newOrderDoc.trim() || null,
                fileBase64: newOrderFile?.base64 || null,
                fileName: newOrderFile?.name || null,
                mimeType: newOrderFile?.mime || null,
                requestAuthorization: newOrderReqAuth,
            });
            setNewOrderTitle('');
            setNewOrderDoc('');
            setNewOrderFile(null);
            await loadOverview(activeDni, false);
            if (res?.extractedAi?.titulo && !newOrderTitle.trim()) {
                showToast(`Orden leída con IA ("${res.extractedAi.titulo}")${newOrderReqAuth ? ' y enviada a Contact Center.' : ' y guardada.'}`);
            } else {
                showToast(newOrderReqAuth ? 'Orden guardada y enviada a autorizar al Contact Center.' : 'Orden guardada en tu Billetera.');
            }
        } catch (err) {
            showToast(err.message || 'No se pudo subir la orden.');
        } finally {
            setUploadingOrder(false);
        }
    };

    const handleOpenOrderFile = async (orderId) => {
        setOpeningOrderId(orderId);
        try {
            const res = await portalDataApi.getOrderFileUrl(orderId);
            if (res?.signedUrl) {
                window.open(res.signedUrl, '_blank', 'noopener,noreferrer');
            }
        } catch (err) {
            showToast(err.message || 'No se pudo abrir el archivo adjunto.');
        } finally {
            setOpeningOrderId(null);
        }
    };

    const handleSendSpecialRequest = async (e) => {
        e.preventDefault();
        if (!specialModalTipo) return;
        setSendingSpecial(true);
        try {
            await portalDataApi.createSpecialRequest(activeDni, {
                tipo: specialModalTipo,
                detalle: specialDetalle.trim(),
                preferenciaHorario: specialPrefHorario,
                obraSocial: overview?.profile?.obraSocial || 'A confirmar',
            });
            setSpecialModalTipo('');
            setSpecialDetalle('');
            showToast('¡Solicitud enviada! Una agente del Contact Center te responderá por el chat del Portal.');
        } catch (err) {
            showToast(err.message || 'No se pudo enviar la solicitud.');
        } finally {
            setSendingSpecial(false);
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

    const fetchSlotsFor = async (vg, visitTypeId, insuranceId, offsetDays = 0) => {
        setLoadingSlots(true);
        setSlots([]);
        setSelectedDayKey('');
        setSelectedSlot(null);
        setSlotsOffsetDays(offsetDays);
        try {
            const res = await portalDataApi.getTurnosSlots({
                virtualGroupId: vg.id,
                visitTypeId: Number(visitTypeId || vg.visittypes?.[0]?.visittypeid),
                insuranceId: insuranceId ? Number(insuranceId) : null,
                offsetDays,
            });
            const list = res.slots || [];
            setSlots(list);
            if (list.length > 0) {
                setSelectedDayKey(list[0].ddmmyyyy);
            }
        } catch (err) {
            showToast(err.message);
        } finally {
            setLoadingSlots(false);
        }
    };

    const handleSearchSlots = async (vg) => {
        setSelectedVg(vg);
        setBookedResult(null);
        const defaultVtId = vg.visittypes?.[0]?.visittypeid || '';
        setSelectedVisitTypeId(String(defaultVtId));

        // Pre-seleccionar automáticamente la Obra Social del paciente si coincide en el catálogo
        let insId = selectedInsuranceId;
        if (!insId && catalog?.insurances?.length && overview?.profile?.obraSocial) {
            const normOs = String(overview.profile.obraSocial).toLowerCase();
            const match = catalog.insurances.find((i) => {
                const n = String(i.name || '').toLowerCase();
                const words = n.split(/\s+/).filter((w) => w.length >= 4);
                return normOs.includes(n) || words.some((w) => normOs.includes(w));
            });
            if (match) {
                insId = String(match.id);
                setSelectedInsuranceId(insId);
            }
        }
        await fetchSlotsFor(vg, defaultVtId, insId);
    };

    const handleConfirmBookSlot = async () => {
        if (!selectedVg || !selectedSlot) return;
        setBookingSlot(true);
        try {
            const vtObj = selectedVg.visittypes?.find((v) => String(v.visittypeid) === String(selectedVisitTypeId)) || selectedVg.visittypes?.[0];
            const insObj = catalog?.insurances?.find((i) => String(i.id) === String(selectedInsuranceId));
            const res = await portalDataApi.bookTurno(activeDni, {
                virtualGroupId: selectedVg.id,
                visitTypeId: vtObj?.visittypeid,
                visitTypeName: vtObj?.name || 'Consulta',
                specialityId: selectedVg.specialityId,
                specialityName: selectedVg.specialityName,
                centerId: selectedSlot.centerId,
                centerName: selectedSlot.centerName,
                centerDirection: selectedSlot.centerDirection,
                selecteddate: selectedSlot.selecteddate,
                insuranceId: insObj ? insObj.id : null,
                insuranceName: insObj ? insObj.name : (overview?.profile?.obraSocial || 'Particular'),
            });
            setBookedResult(res.reservation);
            setSlots((prev) => prev.filter((s) => s.selecteddate !== selectedSlot.selecteddate));
            setSelectedSlot(null);
            showToast('¡Turno agendado correctamente en SALUS!');
            loadOverview(activeDni, true).catch(() => {});
        } catch (err) {
            showToast(err.message || 'No se pudo confirmar el turno.');
        } finally {
            setBookingSlot(false);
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
        } else if (actionId === 'open_cartilla') {
            setActiveTab('cartilla');
        }
    };

    const navItems = [
        { id: 'inicio', label: 'Inicio', icon: HeartPulse },
        { id: 'turnos', label: 'Turnos', icon: Calendar },
        { id: 'cartilla', label: 'Cartilla y Aranceles', icon: Stethoscope },
        { id: 'hc', label: 'Historia y Estudios', icon: FileText },
        { id: 'billetera', label: 'Billetera', icon: Wallet },
        { id: 'guia', label: 'Guía y Sedes', icon: MapPin },
        { id: 'familia', label: 'Mi Familia', icon: Users },
        { id: 'medico', label: 'Modo Médico QR', icon: QrCode },
        { id: 'privacidad', label: 'Privacidad y Derechos', icon: ShieldCheck },
    ];

    const clinical = overview?.clinical || {};
    const profile = overview?.profile || { nombre: activeProfileSummary.nombre, dni: activeDni };
    const salusStatus = clinical.salusLiveStatus || {};
    const historialVisitas = clinical.historialVisitas || [];
    const evoluciones = clinical.evoluciones || [];

    const specialtiesList = useMemo(() => {
        const list = catalog?.virtualGroups || [];
        const counts = new Map();
        for (const v of list) {
            const sp = String(v.specialityName || 'Consulta').trim();
            counts.set(sp, (counts.get(sp) || 0) + 1);
        }
        return Array.from(counts.entries())
            .map(([name, count]) => ({ name, count }))
            .sort((a, b) => a.name.localeCompare(b.name, 'es'));
    }, [catalog]);

    const centersList = useMemo(() => {
        const list = catalog?.virtualGroups || [];
        const set = new Set();
        for (const v of list) {
            if (!selectedSpecialty || v.specialityName === selectedSpecialty) {
                if (v.centerName) set.add(String(v.centerName).trim());
            }
        }
        return Array.from(set).sort((a, b) => a.localeCompare(b, 'es'));
    }, [catalog, selectedSpecialty]);

    const filteredVgs = useMemo(() => {
        let list = catalog?.virtualGroups || [];
        if (selectedSpecialty) {
            list = list.filter((v) => String(v.specialityName || '').trim() === selectedSpecialty);
        }
        if (selectedCenter) {
            list = list.filter((v) => String(v.centerName || '').trim() === selectedCenter);
        }
        const q = docSearch.trim().toLowerCase();
        if (q) {
            list = list.filter((v) =>
                String(v.name || '').toLowerCase().includes(q) ||
                String(v.specialityName || '').toLowerCase().includes(q) ||
                String(v.centerName || '').toLowerCase().includes(q)
            );
        }
        return list.slice(0, 60);
    }, [catalog, selectedSpecialty, selectedCenter, docSearch]);

    // Pre-seleccionar automáticamente la Obra Social del paciente apenas carga el catálogo
    useEffect(() => {
        if (!selectedInsuranceId && catalog?.insurances?.length && overview?.profile?.obraSocial) {
            const normOs = String(overview.profile.obraSocial).toLowerCase();
            const match = catalog.insurances.find((i) => {
                const n = String(i.name || '').toLowerCase();
                const words = n.split(/\s+/).filter((w) => w.length >= 4);
                return normOs.includes(n) || words.some((w) => normOs.includes(w));
            });
            if (match) setSelectedInsuranceId(String(match.id));
        }
    }, [catalog, overview?.profile?.obraSocial, selectedInsuranceId]);

    const currentTabLabel = navItems.find((n) => n.id === activeTab)?.label || 'Inicio';

    return (
        <>
            <div className="portal-accent-line" />
            <div className="portal-shell">
                {/* ═══ SIDEBAR DESKTOP INSTITUCIONAL (ESTÉTICA ADM-QUI) ═══ */}
                <aside className={`portal-sidebar ${sidebarCollapsed ? 'portal-sidebar--collapsed' : ''}`}>
                    <div className="portal-sidebar__brand">
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                            <img
                                src="/logosanatorio.png"
                                alt="Sanatorio Argentino"
                                style={{
                                    width: sidebarCollapsed ? '34px' : '38px',
                                    height: sidebarCollapsed ? '34px' : '38px',
                                    borderRadius: '8px',
                                    objectFit: 'contain',
                                    background: 'rgba(255,255,255,0.95)',
                                    padding: '3px',
                                    flexShrink: 0,
                                }}
                            />
                            {!sidebarCollapsed && (
                                <div style={{ minWidth: 0 }}>
                                    <div style={{ fontSize: '0.86rem', fontWeight: 800, color: '#FFFFFF', lineHeight: 1.1, letterSpacing: '-0.01em' }}>
                                        Sanatorio Argentino
                                    </div>
                                    <div style={{ fontSize: '0.67rem', fontWeight: 600, color: '#93C5FD', marginTop: '2px' }}>
                                        Portal del Paciente
                                    </div>
                                </div>
                            )}
                        </div>
                        <button
                            type="button"
                            className="portal-sidebar__toggle"
                            onClick={toggleSidebar}
                            title={sidebarCollapsed ? 'Expandir menú' : 'Colapsar menú'}
                            aria-label={sidebarCollapsed ? 'Expandir menú' : 'Colapsar menú'}
                        >
                            {sidebarCollapsed ? <PanelLeft size={16} /> : <PanelLeftClose size={16} />}
                        </button>
                    </div>

                    {/* Navegación lateral */}
                    <nav className="portal-sidebar__nav">
                        {navItems.map((item) => {
                            const Icon = item.icon;
                            const active = activeTab === item.id;
                            return (
                                <button
                                    key={item.id}
                                    type="button"
                                    onClick={() => setActiveTab(item.id)}
                                    title={sidebarCollapsed ? item.label : undefined}
                                    className={`portal-nav-btn ${active ? 'is-active' : ''}`}
                                >
                                    <Icon size={18} color={active ? '#38BDF8' : 'rgba(255,255,255,0.72)'} style={{ flexShrink: 0 }} />
                                    {!sidebarCollapsed && <span>{item.label}</span>}
                                    {active && <div className="portal-nav-indicator" />}
                                </button>
                            );
                        })}
                    </nav>

                    {/* Footer Sidebar: Beto IA animado (igual al sistema ADM-QUI) + Salir */}
                    <div className="portal-sidebar__footer">
                        <button
                            type="button"
                            onClick={() => setBetoOpen(true)}
                            title="Consultar a Beto IA"
                            style={{
                                background: 'none', border: 'none', cursor: 'pointer', padding: 0,
                                display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '7px',
                            }}
                        >
                            <div style={{
                                position: 'relative',
                                width: sidebarCollapsed ? '42px' : '56px',
                                height: sidebarCollapsed ? '42px' : '56px',
                                display: 'flex', alignItems: 'center', justifyContent: 'center',
                            }}>
                                <div style={{
                                    position: 'absolute', inset: -3, borderRadius: '50%',
                                    border: '1.5px solid rgba(56, 189, 248, 0.45)',
                                    animation: 'portal-beto-orbit 8s linear infinite',
                                }} />
                                <img
                                    src="/beto.jpg"
                                    alt="Beto IA"
                                    style={{
                                        width: sidebarCollapsed ? '36px' : '48px',
                                        height: sidebarCollapsed ? '36px' : '48px',
                                        borderRadius: '50%',
                                        objectFit: 'cover',
                                        border: '2px solid rgba(255,255,255,0.35)',
                                        boxShadow: '0 0 18px rgba(56, 189, 248, 0.35)',
                                        animation: 'portal-beto-float 4s ease-in-out infinite',
                                    }}
                                />
                            </div>
                            {!sidebarCollapsed && (
                                <div style={{ textAlign: 'center' }}>
                                    <div style={{ fontSize: '0.77rem', fontWeight: 800, color: '#FFFFFF', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                                        Beto IA <Sparkles size={11} color="#FDE047" />
                                    </div>
                                    <div style={{ fontSize: '0.65rem', color: '#93C5FD' }}>Asistente de tu salud</div>
                                </div>
                            )}
                        </button>

                        <button
                            type="button"
                            onClick={() => handleLogout(false)}
                            title="Cerrar sesión"
                            style={{
                                width: '100%',
                                display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px',
                                padding: sidebarCollapsed ? '8px 0' : '8px 10px',
                                borderRadius: '9px',
                                border: '1px solid rgba(255, 255, 255, 0.14)',
                                background: 'rgba(255, 255, 255, 0.06)',
                                color: 'rgba(255, 255, 255, 0.8)',
                                fontSize: '0.75rem', fontWeight: 700, cursor: 'pointer',
                            }}
                        >
                            <LogOut size={14} />
                            {!sidebarCollapsed && <span>Cerrar sesión</span>}
                        </button>
                    </div>
                </aside>

                {/* ═══ ÁREA PRINCIPAL ═══ */}
                <div className="portal-main">
                    {/* ═══ TOP BAR INSTITUCIONAL (DESKTOP + MOBILE) CON LOGO ═══ */}
                    <header className="portal-topbar">
                        <div className="portal-topbar__left">
                            <img
                                src="/logosanatorio.png"
                                alt="Sanatorio Argentino"
                                style={{
                                    width: '32px', height: '32px', borderRadius: '8px',
                                    objectFit: 'contain', background: '#F8FAFC',
                                    border: '1px solid #E2E8F0', padding: '2px', flexShrink: 0,
                                }}
                            />
                            <div className="portal-topbar__desktop-only" style={{ alignItems: 'center', gap: '8px', minWidth: 0 }}>
                                <span style={{ fontSize: '0.92rem', fontWeight: 800, color: '#0D3B66', letterSpacing: '-0.01em', whiteSpace: 'nowrap' }}>
                                    Sanatorio Argentino
                                </span>
                                <span style={{ color: '#CBD5E1', fontWeight: 700 }}>/</span>
                                <span style={{
                                    fontSize: '0.76rem', fontWeight: 800, color: '#2563EB',
                                    background: '#EFF6FF', border: '1px solid #BFDBFE',
                                    padding: '3px 10px', borderRadius: '999px', whiteSpace: 'nowrap',
                                }}>
                                    Portal del Paciente · {currentTabLabel}
                                </span>
                            </div>

                            {/* Selector compacto solo en Mobile */}
                            <select
                                className="portal-topbar__mobile-only"
                                value={activeDni}
                                onChange={(e) => setActiveDni(e.target.value)}
                                style={{
                                    border: '1px solid #BFDBFE', background: '#EFF6FF', color: '#0D3B66',
                                    borderRadius: '8px', padding: '5px 8px', fontSize: '0.74rem', fontWeight: 800,
                                    maxWidth: '170px',
                                }}
                            >
                                <option value={account.dni}>{prettyName(account.nombre_completo)} (Yo)</option>
                                {verifiedFamily.map((f) => (
                                    <option key={f.id} value={f.familiar_dni}>{prettyName(f.familiar_nombre)} ({f.parentesco})</option>
                                ))}
                            </select>
                        </div>

                        <div className="portal-topbar__right">
                            {/* Controles Desktop */}
                            <select
                                className="portal-topbar__desktop-only"
                                value={activeDni}
                                onChange={(e) => setActiveDni(e.target.value)}
                                style={{
                                    padding: '6px 10px', borderRadius: '9px',
                                    border: '1px solid #BFDBFE', background: '#EFF6FF',
                                    color: '#0D3B66', fontSize: '0.76rem', fontWeight: 800, cursor: 'pointer',
                                    maxWidth: '230px',
                                }}
                            >
                                <option value={account.dni}>👤 {prettyFull(account.nombre_completo)} (Titular)</option>
                                {verifiedFamily.map((f) => (
                                    <option key={f.id} value={f.familiar_dni}>
                                        👨‍👩‍👧 {prettyFull(f.familiar_nombre)} ({f.parentesco})
                                    </option>
                                ))}
                            </select>

                            <button
                                type="button"
                                className="portal-topbar__desktop-only"
                                onClick={() => setBetoOpen(true)}
                                style={{
                                    alignItems: 'center', gap: '7px',
                                    padding: '5px 12px 5px 6px', borderRadius: '999px',
                                    border: 'none',
                                    background: 'linear-gradient(135deg, #0D3B66 0%, #1E40AF 100%)',
                                    color: '#FFFFFF', fontSize: '0.75rem', fontWeight: 800, cursor: 'pointer',
                                    boxShadow: '0 2px 8px rgba(13, 59, 102, 0.22)',
                                }}
                            >
                                <img src="/beto.jpg" alt="Beto" style={{ width: '22px', height: '22px', borderRadius: '50%', objectFit: 'cover', border: '1.5px solid #93C5FD' }} />
                                <span>Consultar a Beto</span>
                            </button>

                            {/* Botones rápidos Mobile */}
                            <button type="button" className="portal-topbar__mobile-only" onClick={() => setActiveTab('cartilla')} style={{ padding: '6px 8px', borderRadius: '8px', border: '1px solid #E2E8F0', background: '#FFFFFF', color: '#0D3B66' }} title="Cartilla y Aranceles">
                                <Stethoscope size={15} />
                            </button>
                            <button type="button" className="portal-topbar__mobile-only" onClick={() => setActiveTab('guia')} style={{ padding: '6px 8px', borderRadius: '8px', border: '1px solid #E2E8F0', background: '#FFFFFF', color: '#0071E3' }} title="Guía y Sedes">
                                <MapPin size={15} />
                            </button>
                            <button type="button" className="portal-topbar__mobile-only" onClick={() => setActiveTab('privacidad')} style={{ padding: '6px 8px', borderRadius: '8px', border: '1px solid #E2E8F0', background: '#FFFFFF', color: '#0071E3' }} title="Privacidad y Derechos">
                                <ShieldCheck size={15} />
                            </button>
                            <button type="button" className="portal-topbar__mobile-only" onClick={() => setActiveTab('familia')} style={{ padding: '6px 8px', borderRadius: '8px', border: '1px solid #E2E8F0', background: '#FFFFFF', color: '#334155' }} title="Mi Familia">
                                <Users size={15} />
                            </button>
                            <button type="button" className="portal-topbar__mobile-only" onClick={() => setActiveTab('billetera')} style={{ padding: '6px 8px', borderRadius: '8px', border: '1px solid #E2E8F0', background: '#FFFFFF', color: '#334155' }} title="Billetera">
                                <Wallet size={15} />
                            </button>
                            <button type="button" className="portal-topbar__mobile-only" onClick={() => handleLogout(false)} style={{ padding: '6px 8px', borderRadius: '8px', border: '1px solid #E2E8F0', background: '#FFFFFF', color: '#64748B' }} title="Salir">
                                <LogOut size={15} />
                            </button>
                        </div>
                    </header>

                {toast && (
                    <div style={{
                        position: 'fixed', bottom: '84px', left: '50%', transform: 'translateX(-50%)',
                        zIndex: 10099, background: '#0D3B66', color: '#FFFFFF',
                        padding: '10px 18px', borderRadius: '999px', fontSize: '0.8rem', fontWeight: 700,
                        boxShadow: '0 10px 28px rgba(13, 59, 102, 0.28)', whiteSpace: 'nowrap', maxWidth: '90vw', overflow: 'hidden', textOverflow: 'ellipsis',
                    }}>
                        {toast}
                    </div>
                )}

                <main className="portal-content">
                    {loading && !overview ? (
                        <div style={{ padding: '56px 20px', textAlign: 'center', color: '#64748B', fontWeight: 600 }}>
                            Conectando con tu historia clínica en SALUS...
                        </div>
                    ) : (
                        <>
                            {/* ═══ TAB 1: INICIO (ESTÉTICA APPLE HEALTH / iOS 18) ═══ */}
                            {activeTab === 'inicio' && (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                                    {/* Hero limpio estilo Apple */}
                                    <div className="portal-card" style={{
                                        background: 'linear-gradient(135deg, #FFFFFF 0%, #F7FAFF 100%)',
                                        display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px',
                                        padding: '26px 28px',
                                    }}>
                                        <div>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '6px' }}>
                                                <span style={{
                                                    display: 'inline-flex', alignItems: 'center', gap: '5px',
                                                    padding: '3px 10px', borderRadius: '999px',
                                                    background: salusStatus.connected ? 'rgba(52, 199, 89, 0.12)' : 'rgba(255, 149, 0, 0.12)',
                                                    color: salusStatus.connected ? '#248A3D' : '#C93400',
                                                    fontSize: '0.7rem', fontWeight: 600,
                                                }}>
                                                    <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: salusStatus.connected ? '#34C759' : '#FF9500' }} />
                                                    {salusStatus.connected ? 'Datos sincronizados' : 'Actualizando ficha'}
                                                </span>
                                                <span className="portal-num" style={{ fontSize: '0.73rem', color: '#86868B', fontWeight: 500 }}>
                                                    DNI {profile.dni} · NHC {profile.nhc || '—'}
                                                </span>
                                            </div>
                                            <h1 style={{ margin: 0, fontSize: '1.78rem', fontWeight: 700, color: '#1D1D1F', letterSpacing: '-0.03em', lineHeight: 1.15 }}>
                                                Hola, {prettyName(profile.nombre)}
                                            </h1>
                                            <div style={{ fontSize: '0.86rem', color: '#6E6E73', marginTop: '5px', fontWeight: 500 }}>
                                                Cobertura: <span style={{ color: '#1D1D1F', fontWeight: 600 }}>{prettyFull(profile.obraSocial || 'Particular / A confirmar')}</span>
                                            </div>
                                        </div>
                                    </div>

                                    {/* 4 KPIs estilo Apple Health con icon squircles */}
                                    <div className="portal-kpi-grid">
                                        {[
                                            { label: 'Próximos Turnos', val: (clinical.turnos || []).length, color: '#0071E3', bg: 'rgba(0, 113, 227, 0.1)', icon: Calendar, tab: 'turnos' },
                                            { label: 'Consultas', val: historialVisitas.length, color: '#0D3B66', bg: 'rgba(13, 59, 102, 0.09)', icon: Stethoscope, tab: 'hc' },
                                            { label: 'Evoluciones', val: evoluciones.length, color: '#0D9488', bg: 'rgba(13, 148, 136, 0.1)', icon: Activity, tab: 'hc' },
                                            { label: 'Estudios y Labs', val: (clinical.recursosPdf?.length || 0) + (clinical.informesEstudiosHc?.length || 0) + (clinical.peticionesPruebas?.length || 0) + (clinical.estudiosDxi?.length || 0) + (clinical.cirugias?.length || 0) + (clinical.documentos?.length || 0), color: '#AF52DE', bg: 'rgba(175, 82, 222, 0.1)', icon: FileText, tab: 'hc' },
                                        ].map((k) => {
                                            const KIcon = k.icon;
                                            return (
                                                <button
                                                    key={k.label}
                                                    type="button"
                                                    onClick={() => setActiveTab(k.tab)}
                                                    className="portal-card portal-card--interactive"
                                                    style={{ textAlign: 'left', padding: '18px 20px', display: 'flex', flexDirection: 'column', gap: '12px' }}
                                                >
                                                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
                                                        <span style={{ fontSize: '0.76rem', fontWeight: 600, color: '#6E6E73', letterSpacing: '-0.01em' }}>
                                                            {k.label}
                                                        </span>
                                                        <span className="portal-squircle" style={{ width: '30px', height: '30px', borderRadius: '9px', background: k.bg }}>
                                                            <KIcon size={15} color={k.color} />
                                                        </span>
                                                    </div>
                                                    <span className="portal-num" style={{ fontSize: '1.9rem', fontWeight: 700, color: '#1D1D1F', letterSpacing: '-0.03em', lineHeight: 1 }}>
                                                        {k.val}
                                                    </span>
                                                </button>
                                            );
                                        })}
                                    </div>

                                    {/* 2 Columnas: Actividad Clínica (iOS Grouped List) + Próximos Turnos & Medical ID */}
                                    <div className="portal-two-col">
                                        <div className="portal-card">
                                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
                                                <div style={{ fontWeight: 700, color: '#1D1D1F', fontSize: '0.98rem', letterSpacing: '-0.015em', display: 'flex', alignItems: 'center', gap: '9px' }}>
                                                    <span className="portal-squircle" style={{ width: '30px', height: '30px', borderRadius: '9px', background: 'rgba(13, 148, 136, 0.1)' }}>
                                                        <Activity size={16} color="#0D9488" />
                                                    </span>
                                                    Actividad Clínica Reciente
                                                </div>
                                                <button type="button" onClick={() => setActiveTab('hc')} style={{ border: 'none', background: 'none', color: '#0071E3', fontSize: '0.78rem', fontWeight: 600, cursor: 'pointer' }}>
                                                    Ver todo ›
                                                </button>
                                            </div>
                                            {historialVisitas.length === 0 && evoluciones.length === 0 ? (
                                                <div style={{ fontSize: '0.84rem', color: '#86868B', padding: '8px 0' }}>
                                                    Sin actividad clínica reciente registrada.
                                                </div>
                                            ) : (
                                                <div className="portal-list">
                                                    {historialVisitas.slice(0, 5).map((v, idx) => (
                                                        <div key={idx} className="portal-list-row">
                                                            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '10px', alignItems: 'baseline' }}>
                                                                <span style={{ fontSize: '0.86rem', fontWeight: 600, color: '#1D1D1F', letterSpacing: '-0.01em' }}>
                                                                    {prettyFull(v.medico || 'Profesional')}
                                                                </span>
                                                                <span className="portal-num" style={{ fontSize: '0.74rem', fontWeight: 600, color: '#0071E3', whiteSpace: 'nowrap' }}>
                                                                    {fmtDateAr(v.fecha)}
                                                                </span>
                                                            </div>
                                                            <div style={{ fontSize: '0.76rem', color: '#6E6E73', marginTop: '3px' }}>
                                                                {prettyFull(v.especialidad || v.tipoVisita)} · {prettyFull(v.sede || 'Sanatorio Argentino')}
                                                            </div>
                                                        </div>
                                                    ))}
                                                </div>
                                            )}
                                        </div>

                                        {/* Derecha: Próximos Turnos + Ficha Médica de Emergencia (Apple Medical ID) */}
                                        <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
                                            <div className="portal-card">
                                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
                                                    <div style={{ fontWeight: 700, color: '#1D1D1F', fontSize: '0.98rem', letterSpacing: '-0.015em', display: 'flex', alignItems: 'center', gap: '9px' }}>
                                                        <span className="portal-squircle" style={{ width: '30px', height: '30px', borderRadius: '9px', background: 'rgba(0, 113, 227, 0.1)' }}>
                                                            <Calendar size={16} color="#0071E3" />
                                                        </span>
                                                        Próximos Turnos
                                                    </div>
                                                    <button type="button" onClick={() => setActiveTab('turnos')} style={{ border: 'none', background: 'none', color: '#0071E3', fontSize: '0.78rem', fontWeight: 600, cursor: 'pointer' }}>
                                                        Sacar turno ›
                                                    </button>
                                                </div>
                                                {(clinical.turnos || []).length === 0 ? (
                                                    <div style={{ fontSize: '0.84rem', color: '#86868B', padding: '4px 0' }}>
                                                        No tenés turnos futuros agendados en este momento.
                                                    </div>
                                                ) : (
                                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                                                        {clinical.turnos.slice(0, 3).map((t, i) => {
                                                            const checked = (clinical.checkins || []).some((c) => c.fecha_turno === t.fecha && c.hora_turno === t.hora);
                                                            const isCanceling = (clinical.cancelacionesPendientes || []).some(
                                                                (c) => c.estado === 'pendiente' && c.fecha_turno === t.fecha && (!c.hora_turno || c.hora_turno === t.hora)
                                                            );
                                                            return (
                                                                <div key={i} style={{ padding: '13px 15px', borderRadius: '14px', background: '#F5F5F7', border: '1px solid rgba(0,0,0,0.05)' }}>
                                                                    <div style={{ fontSize: '0.86rem', fontWeight: 600, color: '#1D1D1F' }}>{prettyFull(t.medico)}</div>
                                                                    <div className="portal-num" style={{ fontSize: '0.77rem', color: '#6E6E73', marginTop: '3px' }}>
                                                                        {fmtDateAr(t.fecha)} · {t.hora} hs · {prettyFull(t.sede || 'Sanatorio')}
                                                                    </div>
                                                                    <div style={{ marginTop: '10px', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '7px' }}>
                                                                        {isCanceling ? (
                                                                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '0.72rem', fontWeight: 700, color: '#B45309', background: '#FEF3C7', padding: '4px 10px', borderRadius: '999px' }}>
                                                                                <Clock size={12} /> Cancelación en trámite
                                                                            </span>
                                                                        ) : (
                                                                            <>
                                                                                {checked ? (
                                                                                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '0.73rem', fontWeight: 600, color: '#248A3D', background: 'rgba(52,199,89,0.12)', padding: '5px 10px', borderRadius: '999px' }}>
                                                                                        <CheckCircle2 size={13} /> Asistencia confirmada
                                                                                    </span>
                                                                                ) : (
                                                                                    <button type="button" onClick={() => handleCheckin(t)} style={{ padding: '5px 11px', borderRadius: '999px', border: 'none', background: '#34C759', color: '#FFFFFF', fontSize: '0.72rem', fontWeight: 600, cursor: 'pointer' }}>
                                                                                        Confirmar
                                                                                    </button>
                                                                                )}
                                                                                <button type="button" onClick={() => handleRescheduleTurno(t)} style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', padding: '5px 10px', borderRadius: '999px', border: '1px solid rgba(0,113,227,0.25)', background: '#FFFFFF', color: '#0071E3', fontSize: '0.72rem', fontWeight: 600, cursor: 'pointer' }}>
                                                                                    <RotateCcw size={12} /> Reprogramar
                                                                                </button>
                                                                                <button type="button" onClick={() => { setCancelModalTurno(t); setCancelReason(''); }} style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', padding: '5px 10px', borderRadius: '999px', border: '1px solid rgba(255,59,48,0.22)', background: '#FFFFFF', color: '#DC2626', fontSize: '0.72rem', fontWeight: 600, cursor: 'pointer' }}>
                                                                                    <CalendarX2 size={12} /> Cancelar
                                                                                </button>
                                                                            </>
                                                                        )}
                                                                    </div>
                                                                </div>
                                                            );
                                                        })}
                                                    </div>
                                                )}
                                            </div>

                                            <div className="portal-card">
                                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
                                                    <div style={{ fontWeight: 700, color: '#1D1D1F', fontSize: '0.96rem', letterSpacing: '-0.015em', display: 'flex', alignItems: 'center', gap: '9px' }}>
                                                        <span className="portal-squircle" style={{ width: '30px', height: '30px', borderRadius: '9px', background: 'rgba(255, 59, 48, 0.12)' }}>
                                                            <ShieldAlert size={16} color="#FF3B30" />
                                                        </span>
                                                        Ficha de Emergencia
                                                    </div>
                                                    <span style={{ fontSize: '0.67rem', fontWeight: 600, padding: '3px 9px', borderRadius: '999px', background: 'rgba(52, 199, 89, 0.12)', color: '#248A3D' }}>
                                                        Disponible offline
                                                    </span>
                                                </div>
                                                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '10px', fontSize: '0.8rem', color: '#6E6E73' }}>
                                                    <div style={{ padding: '10px 12px', borderRadius: '12px', background: '#F5F5F7' }}>
                                                        <div style={{ fontSize: '0.68rem', fontWeight: 600, color: '#86868B', textTransform: 'uppercase' }}>Grupo</div>
                                                        <div style={{ fontSize: '0.88rem', fontWeight: 700, color: '#1D1D1F', marginTop: '2px' }}>{profile.grupoSanguineo || '—'}</div>
                                                    </div>
                                                    <div style={{ padding: '10px 12px', borderRadius: '12px', background: '#F5F5F7' }}>
                                                        <div style={{ fontSize: '0.68rem', fontWeight: 600, color: '#86868B', textTransform: 'uppercase' }}>Alergias</div>
                                                        <div style={{ fontSize: '0.86rem', fontWeight: 700, color: profile.alergias ? '#FF3B30' : '#1D1D1F', marginTop: '2px' }}>{profile.alergias || 'Ninguna'}</div>
                                                    </div>
                                                    <div style={{ gridColumn: '1 / -1', padding: '10px 12px', borderRadius: '12px', background: '#F5F5F7' }}>
                                                        <div style={{ fontSize: '0.68rem', fontWeight: 600, color: '#86868B', textTransform: 'uppercase' }}>Medicación Habitual</div>
                                                        <div style={{ fontSize: '0.83rem', fontWeight: 600, color: '#1D1D1F', marginTop: '2px' }}>{profile.medicacion || 'Sin cargar'}</div>
                                                    </div>
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            )}

                            {/* ═══ TAB 2: TURNOS EN VIVO (FLUJO CITA ONLINE × APPLE HIG) ═══ */}
                            {activeTab === 'turnos' && (() => {
                                const splitProviderName = (raw) => {
                                    const str = String(raw || '').trim();
                                    const m = str.match(/^([^(]+?)\s*\((.+)\)\s*$/);
                                    if (m) return { main: prettyFull(m[1]), note: m[2].trim() };
                                    return { main: prettyFull(str), note: '' };
                                };
                                const getInitials = (name) => {
                                    const parts = String(name || '').replace(/,/g, ' ').trim().split(/\s+/).filter(Boolean);
                                    return ((parts[0]?.[0] || '') + (parts[1]?.[0] || '')).toUpperCase() || 'PR';
                                };
                                // Agrupar slots por fecha (ddmmyyyy)
                                const slotsByDay = [];
                                const dayMap = new Map();
                                for (const s of slots) {
                                    if (!dayMap.has(s.ddmmyyyy)) {
                                        const dObj = { ddmmyyyy: s.ddmmyyyy, iso: s.iso, items: [] };
                                        dayMap.set(s.ddmmyyyy, dObj);
                                        slotsByDay.push(dObj);
                                    }
                                    dayMap.get(s.ddmmyyyy).items.push(s);
                                }
                                const activeDayObj = dayMap.get(selectedDayKey) || slotsByDay[0] || null;
                                const formatShortDay = (iso, fallback) => {
                                    if (!iso) return fallback;
                                    const d = new Date(`${iso}T12:00:00`);
                                    if (Number.isNaN(d.getTime())) return fallback;
                                    const w = d.toLocaleDateString('es-AR', { weekday: 'short' }).replace('.', '');
                                    return `${w.charAt(0).toUpperCase() + w.slice(1)} ${fallback.slice(0, 5)}`;
                                };

                                return (
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                                         {/* Cabecera limpia */}
                                         <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', flexWrap: 'wrap', gap: '12px' }}>
                                             <div>
                                                 <div style={{ fontSize: '0.73rem', fontWeight: 600, color: '#86868B', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: '3px' }}>
                                                     Cita Online · Sanatorio Argentino
                                                 </div>
                                                 <h2 style={{ margin: 0, fontSize: '1.6rem', fontWeight: 700, color: '#1D1D1F', letterSpacing: '-0.03em', lineHeight: 1.15 }}>
                                                     Sacar un Turno
                                                 </h2>
                                                 <div style={{ fontSize: '0.82rem', color: '#6E6E73', marginTop: '4px' }}>
                                                     Paciente: <strong style={{ color: '#1D1D1F' }}>{prettyFull(profile.nombre)}</strong> · Elegí cobertura, especialidad y prestador
                                                 </div>
                                             </div>
                                             {selectedInsuranceId && catalog?.insurances?.length > 0 && (() => {
                                                 const matchedIns = catalog.insurances.find((i) => String(i.id) === String(selectedInsuranceId));
                                                 if (!matchedIns) return null;
                                                 return (
                                                     <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', padding: '7px 13px', borderRadius: '999px', background: 'rgba(0,113,227,0.08)', border: '1px solid rgba(0,113,227,0.18)', fontSize: '0.74rem', fontWeight: 600, color: '#0071E3' }}>
                                                         <ShieldCheck size={14} />
                                                         Cobertura activa: <strong>{prettyFull(matchedIns.name)}</strong> · {catalog.virtualGroups?.length || 0} agendas disponibles
                                                     </div>
                                                 );
                                             })()}
                                         </div>

                                         {/* GESTIÓN RÁPIDA DE MIS TURNOS PRÓXIMOS (CONFIRMAR / REPROGRAMAR / CANCELAR) */}
                                         {(clinical.turnos || []).length > 0 && (
                                             <div className="portal-card" style={{ padding: '16px 20px' }}>
                                                 <div style={{ fontSize: '0.74rem', fontWeight: 700, color: '#86868B', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: '10px' }}>
                                                     Tus Próximos Turnos Agendados ({clinical.turnos.length})
                                                 </div>
                                                 <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: '10px' }}>
                                                     {clinical.turnos.map((t, idx) => {
                                                         const checked = (clinical.checkins || []).some((c) => c.fecha_turno === t.fecha && c.hora_turno === t.hora);
                                                         const isCanceling = (clinical.cancelacionesPendientes || []).some(
                                                             (c) => c.estado === 'pendiente' && c.fecha_turno === t.fecha && (!c.hora_turno || c.hora_turno === t.hora)
                                                         );
                                                         return (
                                                             <div key={idx} style={{ padding: '12px 14px', borderRadius: '14px', background: '#F5F5F7', border: '1px solid rgba(0,0,0,0.06)' }}>
                                                                 <div style={{ fontSize: '0.85rem', fontWeight: 700, color: '#1D1D1F' }}>{prettyFull(t.medico)}</div>
                                                                 <div className="portal-num" style={{ fontSize: '0.75rem', color: '#6E6E73', marginTop: '2px' }}>
                                                                     {fmtDateAr(t.fecha)} · {t.hora} hs · {prettyFull(t.especialidad || 'Consulta')} · {prettyFull(t.sede || 'Sanatorio')}
                                                                 </div>
                                                                 <div style={{ marginTop: '9px', display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center' }}>
                                                                     {isCanceling ? (
                                                                         <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '0.71rem', fontWeight: 700, color: '#B45309', background: '#FEF3C7', padding: '4px 10px', borderRadius: '999px' }}>
                                                                             <Clock size={12} /> Cancelación en trámite
                                                                         </span>
                                                                     ) : (
                                                                         <>
                                                                             {checked ? (
                                                                                 <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '0.71rem', fontWeight: 600, color: '#248A3D', background: 'rgba(52,199,89,0.12)', padding: '4px 9px', borderRadius: '999px' }}>
                                                                                     <CheckCircle2 size={12} /> Confirmado
                                                                                 </span>
                                                                             ) : (
                                                                                 <button type="button" onClick={() => handleCheckin(t)} style={{ padding: '4px 10px', borderRadius: '999px', border: 'none', background: '#34C759', color: '#FFFFFF', fontSize: '0.71rem', fontWeight: 600, cursor: 'pointer' }}>
                                                                                     Confirmar
                                                                                 </button>
                                                                             )}
                                                                             <button type="button" onClick={() => handleRescheduleTurno(t)} style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', padding: '4px 9px', borderRadius: '999px', border: '1px solid rgba(0,113,227,0.25)', background: '#FFFFFF', color: '#0071E3', fontSize: '0.71rem', fontWeight: 600, cursor: 'pointer' }}>
                                                                                 <RotateCcw size={11} /> Reprogramar
                                                                             </button>
                                                                             <button type="button" onClick={() => { setCancelModalTurno(t); setCancelReason(''); }} style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', padding: '4px 9px', borderRadius: '999px', border: '1px solid rgba(255,59,48,0.22)', background: '#FFFFFF', color: '#DC2626', fontSize: '0.71rem', fontWeight: 600, cursor: 'pointer' }}>
                                                                                 <CalendarX2 size={11} /> Cancelar
                                                                             </button>
                                                                         </>
                                                                     )}
                                                                 </div>
                                                             </div>
                                                         );
                                                     })}
                                                 </div>
                                             </div>
                                         )}

                                        {/* PASOS 1, 2 Y 3 (ANCHO COMPLETO — AL SELECCIONAR MÉDICO SE ABRE MODAL POR ENCIMA) */}
                                        <div className="portal-card" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                                            {/* Paso 1 y 2 en grilla limpia */}
                                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px' }}>
                                                {catalog?.insurances?.length > 0 && (
                                                    <div>
                                                        <label style={{ display: 'block', fontSize: '0.71rem', fontWeight: 700, color: '#86868B', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: '6px' }}>
                                                            1. Obra Social / Cobertura
                                                        </label>
                                                        <select
                                                            className="portal-input"
                                                            value={selectedInsuranceId}
                                                            onChange={(e) => {
                                                                setSelectedInsuranceId(e.target.value);
                                                                if (selectedVg) fetchSlotsFor(selectedVg, selectedVisitTypeId, e.target.value, 0);
                                                            }}
                                                        >
                                                            <option value="">Particular / Sin cobertura</option>
                                                            {catalog.insurances.map((ins) => (
                                                                <option key={ins.id} value={ins.id}>{prettyFull(ins.name)}</option>
                                                            ))}
                                                        </select>
                                                    </div>
                                                )}

                                                <div>
                                                    <label style={{ display: 'block', fontSize: '0.71rem', fontWeight: 700, color: '#86868B', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: '6px' }}>
                                                        2. Especialidad
                                                    </label>
                                                    <select
                                                        className="portal-input"
                                                        value={selectedSpecialty}
                                                        onChange={(e) => {
                                                            setSelectedSpecialty(e.target.value);
                                                            setSelectedCenter('');
                                                            setSelectedVg(null);
                                                            setSlots([]);
                                                            setSelectedSlot(null);
                                                        }}
                                                    >
                                                        <option value="">Todas las especialidades ({specialtiesList.length})</option>
                                                        {specialtiesList.map((sp) => (
                                                            <option key={sp.name} value={sp.name}>
                                                                {prettyFull(sp.name)} ({sp.count})
                                                            </option>
                                                        ))}
                                                    </select>
                                                </div>

                                                {centersList.length > 1 && (
                                                    <div>
                                                        <label style={{ display: 'block', fontSize: '0.71rem', fontWeight: 700, color: '#86868B', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: '6px' }}>
                                                            Sede
                                                        </label>
                                                        <select
                                                            className="portal-input"
                                                            value={selectedCenter}
                                                            onChange={(e) => setSelectedCenter(e.target.value)}
                                                        >
                                                            <option value="">Todas las sedes</option>
                                                            {centersList.map((c) => (
                                                                <option key={c} value={c}>{prettyFull(c)}</option>
                                                            ))}
                                                        </select>
                                                    </div>
                                                )}
                                            </div>

                                            {/* Paso 3: Buscador + Lista de Prestadores */}
                                            <div>
                                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                                                    <label style={{ fontSize: '0.71rem', fontWeight: 700, color: '#86868B', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                                                        3. Elegí el Prestador ({filteredVgs.length}) — tocá un profesional para ver sus turnos
                                                    </label>
                                                    {(selectedSpecialty || selectedCenter || docSearch) && (
                                                        <button
                                                            type="button"
                                                            onClick={() => { setSelectedSpecialty(''); setSelectedCenter(''); setDocSearch(''); }}
                                                            style={{ border: 'none', background: 'none', color: '#0071E3', fontSize: '0.73rem', fontWeight: 600, cursor: 'pointer' }}
                                                        >
                                                            Limpiar filtros
                                                        </button>
                                                    )}
                                                </div>

                                                <div style={{ position: 'relative', marginBottom: '12px' }}>
                                                    <Search size={15} color="#86868B" style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }} />
                                                    <input
                                                        type="text"
                                                        className="portal-input"
                                                        value={docSearch}
                                                        onChange={(e) => setDocSearch(e.target.value)}
                                                        placeholder="Buscar por apellido o especialidad..."
                                                        style={{ paddingLeft: '36px' }}
                                                    />
                                                </div>

                                                {!catalog ? (
                                                    <div style={{ fontSize: '0.82rem', color: '#86868B', padding: '18px 0', textAlign: 'center' }}>
                                                        Cargando especialidades y prestadores...
                                                    </div>
                                                ) : filteredVgs.length === 0 ? (
                                                    <div style={{ fontSize: '0.82rem', color: '#86868B', padding: '18px 0', textAlign: 'center' }}>
                                                        No encontramos prestadores con ese filtro.
                                                    </div>
                                                ) : (
                                                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: '9px' }}>
                                                        {filteredVgs.map((vg) => {
                                                            const active = selectedVg?.id === vg.id;
                                                            const parsed = splitProviderName(vg.name);
                                                            return (
                                                                <button
                                                                    key={vg.id}
                                                                    type="button"
                                                                    onClick={() => handleSearchSlots(vg)}
                                                                    style={{
                                                                        display: 'flex', alignItems: 'center', gap: '12px', textAlign: 'left',
                                                                        padding: '12px 14px', borderRadius: '14px',
                                                                        border: active ? '1.5px solid #0071E3' : '1px solid rgba(0,0,0,0.06)',
                                                                        background: active ? 'rgba(0, 113, 227, 0.06)' : '#F5F5F7',
                                                                        cursor: 'pointer', transition: 'all 0.15s ease',
                                                                    }}
                                                                >
                                                                    <span style={{
                                                                        width: '40px', height: '40px', borderRadius: '50%', flexShrink: 0,
                                                                        background: active ? '#0071E3' : '#FFFFFF',
                                                                        border: active ? 'none' : '1px solid rgba(0,0,0,0.08)',
                                                                        display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                                                                        fontSize: '1.25rem', lineHeight: 1,
                                                                    }}>
                                                                        <span role="img" aria-label="Doctor">👨‍⚕️</span>
                                                                    </span>
                                                                    <div style={{ minWidth: 0, flex: 1 }}>
                                                                        <div style={{ fontSize: '0.86rem', fontWeight: 700, color: '#1D1D1F', letterSpacing: '-0.01em' }}>
                                                                            {parsed.main}
                                                                        </div>
                                                                        <div style={{ fontSize: '0.73rem', color: '#6E6E73', marginTop: '1px' }}>
                                                                            {prettyFull(vg.specialityName)} · {prettyFull(vg.centerName)}
                                                                        </div>
                                                                        {parsed.note && (
                                                                            <div style={{ fontSize: '0.69rem', color: '#0071E3', marginTop: '3px', fontWeight: 500, lineHeight: 1.3 }}>
                                                                                {parsed.note}
                                                                            </div>
                                                                        )}
                                                                    </div>
                                                                </button>
                                                            );
                                                        })}
                                                    </div>
                                                )}
                                            </div>
                                        </div>

                                        {/* VENTANA MODAL POR ENCIMA CON PARÁMETROS Y TURNOS DEL MÉDICO SELECCIONADO */}
                                        {selectedVg && (() => {
                                            const parsedSel = splitProviderName(selectedVg.name);
                                            const activeInsObj = (catalog?.insurances || []).find((i) => String(i.id) === String(selectedInsuranceId));
                                            const activeVtObj = (selectedVg.visittypes || []).find((vt) => String(vt.visittypeid) === String(selectedVisitTypeId)) || selectedVg.visittypes?.[0];
                                            const closeModal = () => {
                                                setSelectedVg(null);
                                                setSelectedSlot(null);
                                                setBookedResult(null);
                                            };
                                            return (
                                                <div
                                                    role="dialog"
                                                    aria-modal="true"
                                                    aria-label={`Turnos de ${parsedSel.main}`}
                                                    onClick={(e) => { if (e.target === e.currentTarget) closeModal(); }}
                                                    style={{
                                                        position: 'fixed',
                                                        inset: 0,
                                                        zIndex: 10070,
                                                        background: 'rgba(15, 23, 42, 0.48)',
                                                        backdropFilter: 'blur(8px)',
                                                        WebkitBackdropFilter: 'blur(8px)',
                                                        display: 'flex',
                                                        alignItems: 'center',
                                                        justifyContent: 'center',
                                                        padding: '16px',
                                                    }}
                                                >
                                                    <div style={{
                                                        width: 'min(620px, 100%)',
                                                        maxHeight: 'calc(100vh - 36px)',
                                                        background: '#FFFFFF',
                                                        borderRadius: '22px',
                                                        boxShadow: '0 24px 64px rgba(15, 23, 42, 0.28)',
                                                        border: '1px solid rgba(0,0,0,0.08)',
                                                        display: 'flex',
                                                        flexDirection: 'column',
                                                        overflow: 'hidden',
                                                    }}>
                                                        {/* Cabecera del Modal */}
                                                        <div style={{
                                                            padding: '16px 20px',
                                                            borderBottom: '1px solid rgba(0,0,0,0.07)',
                                                            display: 'flex',
                                                            alignItems: 'center',
                                                            justifyContent: 'space-between',
                                                            gap: '12px',
                                                            background: 'linear-gradient(135deg, #FFFFFF 0%, #F7FAFF 100%)',
                                                            flexShrink: 0,
                                                        }}>
                                                            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
                                                                <span style={{
                                                                    width: '44px', height: '44px', borderRadius: '50%', flexShrink: 0,
                                                                    background: '#EFF6FF', border: '1px solid #BFDBFE',
                                                                    display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                                                                    fontSize: '1.35rem', lineHeight: 1,
                                                                }}>
                                                                    <span role="img" aria-label="Doctor">👨‍⚕️</span>
                                                                </span>
                                                                <div style={{ minWidth: 0 }}>
                                                                    <h3 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 700, color: '#1D1D1F', letterSpacing: '-0.02em', lineHeight: 1.2 }}>
                                                                        {parsedSel.main}
                                                                    </h3>
                                                                    <div style={{ fontSize: '0.77rem', color: '#6E6E73', marginTop: '2px' }}>
                                                                        {prettyFull(selectedVg.specialityName)} · Sede {prettyFull(selectedVg.centerName)}
                                                                    </div>
                                                                </div>
                                                            </div>
                                                            <button
                                                                type="button"
                                                                onClick={closeModal}
                                                                aria-label="Cerrar ventana de turnos"
                                                                style={{
                                                                    width: '34px', height: '34px', borderRadius: '50%',
                                                                    border: '1px solid rgba(0,0,0,0.08)', background: '#F5F5F7',
                                                                    color: '#1D1D1F', display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                                                                    cursor: 'pointer', flexShrink: 0,
                                                                }}
                                                            >
                                                                <X size={16} />
                                                            </button>
                                                        </div>

                                                        {/* Cuerpo scrolleable */}
                                                        <div style={{ padding: '16px 20px 20px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '14px' }}>
                                                            {/* Parámetros e Indicaciones del Profesional */}
                                                            <div style={{
                                                                padding: '12px 14px',
                                                                borderRadius: '14px',
                                                                background: '#F8FAFC',
                                                                border: '1px solid #E2E8F0',
                                                                display: 'flex',
                                                                flexDirection: 'column',
                                                                gap: '10px',
                                                            }}>
                                                                <div style={{ fontSize: '0.69rem', fontWeight: 700, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                                                                    Parámetros del turno
                                                                </div>

                                                                {parsedSel.note && (
                                                                    <div style={{
                                                                        padding: '9px 12px',
                                                                        borderRadius: '10px',
                                                                        background: '#EFF6FF',
                                                                        border: '1px solid #BFDBFE',
                                                                        color: '#0C4A6E',
                                                                        fontSize: '0.78rem',
                                                                        fontWeight: 600,
                                                                        lineHeight: 1.4,
                                                                    }}>
                                                                        ℹ️ <strong>Indicación del profesional:</strong> {parsedSel.note}
                                                                    </div>
                                                                )}

                                                                {/* Parámetros IA del profesional (aranceles, obras sociales, edades) */}
                                                                {loadingVgParams ? (
                                                                    <div style={{ fontSize: '0.74rem', color: '#64748B' }}>
                                                                        Consultando condiciones y aranceles del profesional...
                                                                    </div>
                                                                ) : selectedVgParams && (selectedVgParams.consultaParticular || selectedVgParams.adicionalPlus || selectedVgParams.obrasSociales?.length > 0 || selectedVgParams.obrasSocialesNoAceptadas?.length > 0 || selectedVgParams.edadesCondiciones || selectedVgParams.practicasList?.length > 0) ? (
                                                                    <div style={{
                                                                        padding: '10px 12px',
                                                                        borderRadius: '10px',
                                                                        background: '#FFFFFF',
                                                                        border: '1px solid #CBD5E1',
                                                                        display: 'flex',
                                                                        flexDirection: 'column',
                                                                        gap: '6px',
                                                                        fontSize: '0.76rem',
                                                                        color: '#334155',
                                                                    }}>
                                                                        <div style={{ fontSize: '0.68rem', fontWeight: 800, color: '#0D3B66', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                                                                            Condiciones y Aranceles Orientativos
                                                                        </div>
                                                                        {selectedVgParams.consultaParticular && (
                                                                            <div>💵 <strong>Consulta particular:</strong> {selectedVgParams.consultaParticular}</div>
                                                                        )}
                                                                        {selectedVgParams.adicionalPlus && (
                                                                            <div>🛡️ {selectedVgParams.adicionalPlus}</div>
                                                                        )}
                                                                        {selectedVgParams.obrasSociales?.length > 0 && (
                                                                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                                                                                {selectedVgParams.obrasSociales.slice(0, 4).map((os, i) => (
                                                                                    <span key={i} style={{ padding: '2px 7px', borderRadius: '999px', fontSize: '0.69rem', fontWeight: 600, background: '#EFF6FF', color: '#1E40AF', border: '1px solid #DBEAFE' }}>
                                                                                        ✓ {os}
                                                                                    </span>
                                                                                ))}
                                                                            </div>
                                                                        )}
                                                                        {selectedVgParams.obrasSocialesNoAceptadas?.length > 0 && (
                                                                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                                                                                {selectedVgParams.obrasSocialesNoAceptadas.slice(0, 3).map((os, i) => (
                                                                                    <span key={i} style={{ padding: '2px 7px', borderRadius: '999px', fontSize: '0.69rem', fontWeight: 600, background: '#FEF2F2', color: '#B91C1C', border: '1px solid #FECACA' }}>
                                                                                        ✕ No recibe: {os}
                                                                                    </span>
                                                                                ))}
                                                                            </div>
                                                                        )}
                                                                        {selectedVgParams.practicasList?.length > 0 && (
                                                                            <div style={{ fontSize: '0.73rem', color: '#0F172A' }}>
                                                                                • {selectedVgParams.practicasList.slice(0, 2).join(' · ')}
                                                                            </div>
                                                                        )}
                                                                        {selectedVgParams.edadesCondiciones && (
                                                                            <div style={{ fontSize: '0.72rem', color: '#0369A1', fontWeight: 600 }}>
                                                                                ℹ️ {selectedVgParams.edadesCondiciones}
                                                                            </div>
                                                                        )}
                                                                    </div>
                                                                ) : null}

                                                                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                                                                    <span style={{ fontSize: '0.72rem', fontWeight: 600, padding: '4px 10px', borderRadius: '999px', background: '#FFFFFF', border: '1px solid #E2E8F0', color: '#334155' }}>
                                                                        Paciente: <strong>{prettyFull(profile.nombre)}</strong>
                                                                    </span>
                                                                    <span style={{ fontSize: '0.72rem', fontWeight: 600, padding: '4px 10px', borderRadius: '999px', background: '#FFFFFF', border: '1px solid #E2E8F0', color: '#334155' }}>
                                                                        Sede: <strong>{prettyFull(selectedVg.centerName)}</strong>
                                                                    </span>
                                                                    {selectedVg.visittypes?.length === 1 && activeVtObj && (
                                                                        <span style={{ fontSize: '0.72rem', fontWeight: 600, padding: '4px 10px', borderRadius: '999px', background: '#FFFFFF', border: '1px solid #E2E8F0', color: '#334155' }}>
                                                                            Práctica: <strong>{prettyFull(activeVtObj.name)}</strong>
                                                                        </span>
                                                                    )}
                                                                    <span style={{ fontSize: '0.72rem', fontWeight: 600, padding: '4px 10px', borderRadius: '999px', background: '#FFFFFF', border: '1px solid #E2E8F0', color: '#0071E3' }}>
                                                                        Cobertura: <strong>{activeInsObj ? prettyFull(activeInsObj.name) : 'Particular / Sin cobertura'}</strong>
                                                                    </span>
                                                                </div>

                                                                {/* Selectores editables de Cobertura y Tipo de Visita dentro del modal */}
                                                                <div style={{ display: 'grid', gridTemplateColumns: selectedVg.visittypes?.length > 1 ? 'repeat(auto-fit, minmax(200px, 1fr))' : '1fr', gap: '10px' }}>
                                                                    {catalog?.insurances?.length > 0 && (
                                                                        <div>
                                                                            <label style={{ display: 'block', fontSize: '0.68rem', fontWeight: 700, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.03em', marginBottom: '4px' }}>
                                                                                Cambiar cobertura
                                                                            </label>
                                                                            <select
                                                                                className="portal-input"
                                                                                value={selectedInsuranceId}
                                                                                onChange={(e) => {
                                                                                    setSelectedInsuranceId(e.target.value);
                                                                                    fetchSlotsFor(selectedVg, selectedVisitTypeId, e.target.value, 0);
                                                                                }}
                                                                            >
                                                                                <option value="">Particular / Sin cobertura</option>
                                                                                {catalog.insurances.map((ins) => (
                                                                                    <option key={ins.id} value={ins.id}>{prettyFull(ins.name)}</option>
                                                                                ))}
                                                                            </select>
                                                                        </div>
                                                                    )}

                                                                    {selectedVg.visittypes?.length > 1 && (
                                                                        <div>
                                                                            <label style={{ display: 'block', fontSize: '0.68rem', fontWeight: 700, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.03em', marginBottom: '4px' }}>
                                                                                Tipo de visita
                                                                            </label>
                                                                            <select
                                                                                className="portal-input"
                                                                                value={selectedVisitTypeId}
                                                                                onChange={(e) => {
                                                                                    setSelectedVisitTypeId(e.target.value);
                                                                                    fetchSlotsFor(selectedVg, e.target.value, selectedInsuranceId, 0);
                                                                                }}
                                                                            >
                                                                                {selectedVg.visittypes.map((vt) => (
                                                                                    <option key={vt.visittypeid} value={vt.visittypeid}>{prettyFull(vt.name)}</option>
                                                                                ))}
                                                                            </select>
                                                                        </div>
                                                                    )}
                                                                </div>
                                                            </div>

                                                            {/* Banner de Turno Confirmado */}
                                                            {bookedResult && (
                                                                <div style={{ padding: '16px', borderRadius: '16px', background: 'rgba(52, 199, 89, 0.1)', border: '1px solid rgba(52, 199, 89, 0.35)' }}>
                                                                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 700, color: '#248A3D', fontSize: '0.9rem', marginBottom: '6px' }}>
                                                                        <CheckCircle2 size={18} /> ¡Turno agendado con éxito!
                                                                    </div>
                                                                    <div style={{ fontSize: '0.8rem', color: '#1D1D1F', lineHeight: 1.6 }}>
                                                                        <div><strong>Prestador:</strong> {prettyFull(bookedResult.profesional)} ({prettyFull(bookedResult.especialidad)})</div>
                                                                        <div className="portal-num"><strong>Fecha y hora:</strong> {bookedResult.fechaHora} hs · <strong>Sede:</strong> {prettyFull(bookedResult.sede)}</div>
                                                                        <div><strong>Cobertura:</strong> {prettyFull(bookedResult.cobertura)} · <strong>Paciente:</strong> {prettyFull(bookedResult.paciente)}</div>
                                                                    </div>
                                                                </div>
                                                            )}

                                                            {/* Caja de Confirmación del Horario Seleccionado */}
                                                            {selectedSlot && (
                                                                <div style={{ padding: '16px', borderRadius: '16px', background: 'rgba(0, 113, 227, 0.06)', border: '1.5px solid rgba(0, 113, 227, 0.35)' }}>
                                                                    <div style={{ fontSize: '0.69rem', fontWeight: 700, textTransform: 'uppercase', color: '#0071E3', letterSpacing: '0.04em' }}>
                                                                        Confirmar reserva
                                                                    </div>
                                                                    <div className="portal-num" style={{ fontSize: '0.94rem', fontWeight: 700, color: '#1D1D1F', marginTop: '3px' }}>
                                                                        {parsedSel.main} · {selectedSlot.ddmmyyyy} a las {selectedSlot.hour} hs
                                                                    </div>
                                                                    <div style={{ fontSize: '0.76rem', color: '#6E6E73', marginTop: '2px', marginBottom: '12px' }}>
                                                                        Sede {prettyFull(selectedSlot.centerName)} · Paciente: {prettyFull(profile.nombre)}
                                                                    </div>
                                                                    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                                                                        <button
                                                                            type="button"
                                                                            onClick={handleConfirmBookSlot}
                                                                            disabled={bookingSlot}
                                                                            className="portal-btn-primary"
                                                                            style={{ opacity: bookingSlot ? 0.75 : 1 }}
                                                                        >
                                                                            {bookingSlot ? 'Confirmando turno...' : 'Confirmar y Agendar'}
                                                                        </button>
                                                                        <button
                                                                            type="button"
                                                                            onClick={() => setSelectedSlot(null)}
                                                                            disabled={bookingSlot}
                                                                            className="portal-btn-secondary"
                                                                        >
                                                                            Cancelar
                                                                        </button>
                                                                    </div>
                                                                </div>
                                                            )}

                                                            {/* Días y Horarios Disponibles */}
                                                            {loadingSlots ? (
                                                                <div style={{ fontSize: '0.84rem', color: '#86868B', padding: '28px 0', textAlign: 'center' }}>
                                                                    Consultando horarios disponibles en SALUS...
                                                                </div>
                                                            ) : slotsByDay.length === 0 ? (
                                                                <div style={{ textAlign: 'center', padding: '24px 16px', background: '#F5F5F7', borderRadius: '14px' }}>
                                                                    <div style={{ fontSize: '0.84rem', color: '#6E6E73', marginBottom: '10px' }}>
                                                                        Sin lugares libres en este período de 14 días.
                                                                    </div>
                                                                    <button
                                                                        type="button"
                                                                        className="portal-btn-secondary"
                                                                        onClick={() => fetchSlotsFor(selectedVg, selectedVisitTypeId, selectedInsuranceId, slotsOffsetDays + 14)}
                                                                    >
                                                                        Buscar próximos 14 días ›
                                                                    </button>
                                                                </div>
                                                            ) : (
                                                                <>
                                                                    <div style={{ fontSize: '0.71rem', fontWeight: 700, color: '#86868B', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                                                                        Elegí día y horario disponible
                                                                    </div>

                                                                    {/* Selector horizontal de Días */}
                                                                    <div style={{ display: 'flex', gap: '7px', overflowX: 'auto', paddingBottom: '4px', alignItems: 'center' }}>
                                                                        {slotsByDay.map((d) => {
                                                                            const isDayActive = activeDayObj?.ddmmyyyy === d.ddmmyyyy;
                                                                            return (
                                                                                <button
                                                                                    key={d.ddmmyyyy}
                                                                                    type="button"
                                                                                    onClick={() => { setSelectedDayKey(d.ddmmyyyy); setSelectedSlot(null); }}
                                                                                    style={{
                                                                                        padding: '8px 13px', borderRadius: '12px', flexShrink: 0, cursor: 'pointer',
                                                                                        border: isDayActive ? '1.5px solid #0071E3' : '1px solid rgba(0,0,0,0.07)',
                                                                                        background: isDayActive ? '#0071E3' : '#F5F5F7',
                                                                                        color: isDayActive ? '#FFFFFF' : '#1D1D1F',
                                                                                        fontSize: '0.78rem', fontWeight: 600,
                                                                                        transition: 'all 0.15s ease',
                                                                                    }}
                                                                                >
                                                                                    <span className="portal-num">{formatShortDay(d.iso, d.ddmmyyyy)}</span>
                                                                                    <span style={{ marginLeft: '6px', fontSize: '0.68rem', opacity: isDayActive ? 0.9 : 0.65 }}>
                                                                                        ({d.items.length})
                                                                                    </span>
                                                                                </button>
                                                                            );
                                                                        })}
                                                                        <button
                                                                            type="button"
                                                                            onClick={() => fetchSlotsFor(selectedVg, selectedVisitTypeId, selectedInsuranceId, slotsOffsetDays + 14)}
                                                                            style={{
                                                                                padding: '8px 12px', borderRadius: '12px', flexShrink: 0, cursor: 'pointer',
                                                                                border: '1px dashed rgba(0, 113, 227, 0.4)', background: 'transparent',
                                                                                color: '#0071E3', fontSize: '0.75rem', fontWeight: 600,
                                                                            }}
                                                                        >
                                                                            Más fechas ›
                                                                        </button>
                                                                    </div>

                                                                    {/* Grilla limpia de Horarios del día elegido */}
                                                                    {activeDayObj && (
                                                                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(96px, 1fr))', gap: '9px' }}>
                                                                            {activeDayObj.items.map((s, idx) => {
                                                                                const isSelected = selectedSlot?.selecteddate === s.selecteddate;
                                                                                return (
                                                                                    <button
                                                                                        key={idx}
                                                                                        type="button"
                                                                                        onClick={() => { setSelectedSlot(s); setBookedResult(null); }}
                                                                                        className={`portal-slot-btn ${isSelected ? 'is-selected' : ''}`}
                                                                                        style={{ padding: '11px 8px' }}
                                                                                    >
                                                                                        <div className="portal-num" style={{ fontSize: '0.94rem', fontWeight: 700, color: isSelected ? '#FFFFFF' : '#1D1D1F', letterSpacing: '-0.02em' }}>
                                                                                            {s.hour}
                                                                                        </div>
                                                                                        <div style={{ fontSize: '0.64rem', color: isSelected ? 'rgba(255,255,255,0.85)' : '#86868B', marginTop: '2px' }}>
                                                                                            {prettyFull(s.centerName)}
                                                                                        </div>
                                                                                    </button>
                                                                                );
                                                                            })}
                                                                        </div>
                                                                    )}

                                                                    {slotsOffsetDays > 0 && (
                                                                        <div style={{ display: 'flex', justifyContent: 'flex-start' }}>
                                                                            <button
                                                                                type="button"
                                                                                onClick={() => fetchSlotsFor(selectedVg, selectedVisitTypeId, selectedInsuranceId, Math.max(0, slotsOffsetDays - 14))}
                                                                                style={{ border: 'none', background: 'none', color: '#0071E3', fontSize: '0.75rem', fontWeight: 600, cursor: 'pointer' }}
                                                                            >
                                                                                ‹ Volver a fechas anteriores
                                                                            </button>
                                                                        </div>
                                                                    )}
                                                                </>
                                                            )}
                                                        </div>
                                                    </div>
                                                </div>
                                            );
                                        })()}
                                        {/* PRÁCTICAS ESPECIALES / SOLICITUD GUIADA (FUERA DE CITA ONLINE) */}
                                        <div className="portal-card" style={{ padding: '20px 22px' }}>
                                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '12px' }}>
                                                <div>
                                                    <div style={{ fontSize: '0.71rem', fontWeight: 700, color: '#0071E3', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                                                        Coordinación Directa con Contact Center
                                                    </div>
                                                    <h3 style={{ margin: '2px 0 0', fontSize: '1.02rem', fontWeight: 700, color: '#1D1D1F' }}>
                                                        Prácticas Especiales sin Agenda Online
                                                    </h3>
                                                </div>
                                                <span style={{ fontSize: '0.73rem', color: '#6E6E73' }}>
                                                    Tus datos de paciente y cobertura se envían pre-cargados
                                                </span>
                                            </div>
                                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '10px' }}>
                                                {[
                                                    { id: 'Chequeo Preventivo Mujer', desc: 'PAP, colposcopía, mamografía y ecografía mamaria en un solo circuito.', emoji: '🌸' },
                                                    { id: 'Tomografía / Resonancia', desc: 'Coordinación con contraste o sin contraste según orden médica.', emoji: '🩻' },
                                                    { id: 'Ecografía Obstétrica / Scan Fetal', desc: 'TN Plus, Scan Fetal 4D/5D y controles obstétricos especiales.', emoji: '🤰' },
                                                    { id: 'Presupuesto Quirúrgico', desc: 'Cotización de cirugías programadas, honorarios y cobertura.', emoji: '🏥' },
                                                ].map((sp) => (
                                                    <button
                                                        key={sp.id}
                                                        type="button"
                                                        onClick={() => { setSpecialModalTipo(sp.id); setSpecialDetalle(''); }}
                                                        style={{
                                                            textAlign: 'left', padding: '14px 15px', borderRadius: '16px',
                                                            background: '#F5F5F7', border: '1px solid rgba(0,0,0,0.06)',
                                                            cursor: 'pointer', display: 'flex', flexDirection: 'column', gap: '5px',
                                                        }}
                                                    >
                                                        <div style={{ fontSize: '1.15rem' }}>{sp.emoji}</div>
                                                        <div style={{ fontSize: '0.84rem', fontWeight: 700, color: '#1D1D1F' }}>{sp.id}</div>
                                                        <div style={{ fontSize: '0.73rem', color: '#6E6E73', lineHeight: 1.4 }}>{sp.desc}</div>
                                                        <div style={{ fontSize: '0.73rem', fontWeight: 600, color: '#0071E3', marginTop: '4px' }}>Solicitar turno ›</div>
                                                    </button>
                                                ))}
                                            </div>
                                        </div>
                                    </div>
                                );
                            })()}

                            {/* ═══ TAB 3: HISTORIA CLÍNICA Y ESTUDIOS (ESTILO APPLE HEALTH / iOS 18) ═══ */}
                            {activeTab === 'hc' && (() => {
                                // Agrupar evoluciones por fecha (YYYY-MM-DD) + profesional + protocolo
                                const groupedEvs = [];
                                const groupMap = new Map();
                                for (const ev of evoluciones) {
                                    const dayKey = ev.fecha ? String(ev.fecha).slice(0, 10) : 'sin-fecha';
                                    const profKey = String(ev.profesional || '').trim();
                                    const protoKey = String(ev.protocolo || 'Evolución clínica').trim();
                                    const k = `${dayKey}|${profKey}|${protoKey}`;
                                    if (!groupMap.has(k)) {
                                        const g = { key: k, fecha: ev.fecha, profesional: profKey, protocolo: protoKey, items: [] };
                                        groupMap.set(k, g);
                                        groupedEvs.push(g);
                                    }
                                    groupMap.get(k).items.push(ev);
                                }

                                const cleanDet = (raw) => prettyFull(String(raw || '').replace(/^\s*<\d+>\s*/, '').replace(/^\s*\d+\s*-\s*/, '').trim());
                                const cleanDocTitle = (raw) => String(raw || '').replace(/\s*\(\d{2}-\d{2}-\d{4}[^)]*\)/g, '').replace(/^\([^)]+\)\s*/, '').trim() || raw;
                                const recursosPdf = clinical.recursosPdf || [];
                                const informesEstudiosHc = clinical.informesEstudiosHc || [];
                                const biopsias = clinical.biopsias || [];
                                const totalEstudios = recursosPdf.length + informesEstudiosHc.length + biopsias.length + (clinical.peticionesPruebas?.length || 0) + (clinical.estudiosDxi?.length || 0) + (clinical.cirugias?.length || 0);
                                const totalDocs = (clinical.documentos || []).length;

                                const hcTabs = [
                                    { id: 'evoluciones', label: 'Evoluciones', count: groupedEvs.length },
                                    { id: 'consultas', label: 'Consultas', count: historialVisitas.length },
                                    { id: 'estudios', label: 'Estudios y Labs', count: totalEstudios },
                                    ...(totalDocs > 0 ? [{ id: 'documentos', label: 'Documentos', count: totalDocs }] : []),
                                    ...(activeDni === account.dni ? [{ id: 'emergencia', label: 'Ficha Emergencia', count: null }] : []),
                                ];

                                return (
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                                        {/* Cabecera limpia Apple Health */}
                                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', flexWrap: 'wrap', gap: '14px' }}>
                                            <div>
                                                <div style={{ fontSize: '0.73rem', fontWeight: 600, color: '#86868B', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: '3px' }}>
                                                    Registro Clínico Personal
                                                </div>
                                                <h2 style={{ margin: 0, fontSize: '1.6rem', fontWeight: 700, color: '#1D1D1F', letterSpacing: '-0.03em', lineHeight: 1.15 }}>
                                                    Historia Clínica
                                                </h2>
                                                <div style={{ fontSize: '0.82rem', color: '#6E6E73', marginTop: '4px' }}>
                                                    {prettyFull(profile.nombre)} · <span className="portal-num">{historialVisitas.length}</span> consultas · <span className="portal-num">{totalEstudios}</span> estudios
                                                </div>
                                            </div>
                                            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                                                <button type="button" onClick={() => downloadClinicalSummaryPdf(profile, clinical)} className="portal-btn-primary">
                                                    <Download size={14} /> Resumen PDF
                                                </button>
                                                <button type="button" onClick={handleExportFhir} className="portal-btn-secondary" style={{ color: '#0071E3', borderColor: 'rgba(0, 113, 227, 0.22)', background: 'rgba(0, 113, 227, 0.06)' }}>
                                                    <Code2 size={14} /> HL7 FHIR R4
                                                </button>
                                            </div>
                                        </div>

                                        {/* iOS 18 Segmented Control */}
                                        <div>
                                            <div className="portal-segmented">
                                                {hcTabs.map((t) => (
                                                    <button
                                                        key={t.id}
                                                        type="button"
                                                        onClick={() => setHcSection(t.id)}
                                                        className={`portal-segmented-btn ${hcSection === t.id ? 'is-active' : ''}`}
                                                    >
                                                        <span>{t.label}</span>
                                                        {t.count !== null && (
                                                            <span className="portal-num" style={{
                                                                fontSize: '0.68rem', fontWeight: 700, padding: '1px 7px', borderRadius: '999px',
                                                                background: hcSection === t.id ? 'rgba(0, 113, 227, 0.12)' : 'rgba(0, 0, 0, 0.06)',
                                                                color: hcSection === t.id ? '#0071E3' : '#6E6E73',
                                                            }}>
                                                                {t.count}
                                                            </span>
                                                        )}
                                                    </button>
                                                ))}
                                            </div>
                                        </div>

                                        {/* SUB-VISTA 1: EVOLUCIONES AGRUPADAS POR CONSULTA (TIMELINE APPLE HEALTH) */}
                                        {hcSection === 'evoluciones' && (
                                            groupedEvs.length === 0 ? (
                                                <div className="portal-card" style={{ textAlign: 'center', padding: '40px 20px', color: '#86868B', fontSize: '0.86rem' }}>
                                                    No hay evoluciones clínicas registradas para este perfil.
                                                </div>
                                            ) : (
                                                <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                                                    {groupedEvs.map((grp) => (
                                                        <article key={grp.key} className="portal-card" style={{ padding: '22px 24px' }}>
                                                            {/* Encabezado limpio de la consulta */}
                                                            <div style={{
                                                                display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                                                                flexWrap: 'wrap', gap: '10px', paddingBottom: '14px',
                                                                borderBottom: '1px solid rgba(0, 0, 0, 0.06)', marginBottom: '14px',
                                                            }}>
                                                                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                                                                    <span className="portal-squircle" style={{ background: 'rgba(13, 148, 136, 0.1)' }}>
                                                                        <Stethoscope size={17} color="#0D9488" />
                                                                    </span>
                                                                    <div>
                                                                        <div style={{ fontSize: '0.94rem', fontWeight: 700, color: '#1D1D1F', letterSpacing: '-0.015em' }}>
                                                                            {grp.profesional ? prettyFull(grp.profesional) : prettyFull(grp.protocolo)}
                                                                        </div>
                                                                        <div style={{ fontSize: '0.75rem', color: '#6E6E73', marginTop: '1px' }}>
                                                                            {prettyFull(grp.protocolo)}
                                                                        </div>
                                                                    </div>
                                                                </div>
                                                                <span className="portal-num" style={{
                                                                    fontSize: '0.74rem', fontWeight: 600, color: '#0071E3',
                                                                    background: 'rgba(0, 113, 227, 0.08)', padding: '5px 11px', borderRadius: '999px',
                                                                }}>
                                                                    {fmtDateAr(grp.fecha)}
                                                                </span>
                                                            </div>

                                                            {/* Campos clínicos agrupados con tipografía prolija */}
                                                            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                                                                {grp.items.map((ev) => (
                                                                    <div key={ev.id}>
                                                                        <div style={{
                                                                            fontSize: '0.71rem', fontWeight: 700, color: '#86868B',
                                                                            textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: '4px',
                                                                        }}>
                                                                            {ev.parametro || 'Nota clínica'}
                                                                        </div>
                                                                        <div style={{
                                                                            fontSize: '0.88rem', color: '#1D1D1F', lineHeight: 1.6,
                                                                            whiteSpace: 'pre-line', fontWeight: 400,
                                                                        }}>
                                                                            {ev.valor}
                                                                        </div>
                                                                    </div>
                                                                ))}
                                                            </div>
                                                        </article>
                                                    ))}
                                                </div>
                                            )
                                        )}

                                        {/* SUB-VISTA 2: HISTORIAL DE CONSULTAS (iOS GROUPED INSET LIST) */}
                                        {hcSection === 'consultas' && (
                                            <div className="portal-card">
                                                {historialVisitas.length === 0 ? (
                                                    <div style={{ textAlign: 'center', padding: '32px 16px', color: '#86868B', fontSize: '0.85rem' }}>
                                                        Sin consultas registradas para este perfil.
                                                    </div>
                                                ) : (
                                                    <div className="portal-list">
                                                        {historialVisitas.map((v, i) => (
                                                            <div key={i} className="portal-list-row" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '14px', flexWrap: 'wrap' }}>
                                                                <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
                                                                    <span className="portal-squircle" style={{ width: '34px', height: '34px', background: 'rgba(0, 113, 227, 0.08)' }}>
                                                                        <Calendar size={15} color="#0071E3" />
                                                                    </span>
                                                                    <div style={{ minWidth: 0 }}>
                                                                        <div style={{ fontSize: '0.88rem', fontWeight: 600, color: '#1D1D1F', letterSpacing: '-0.01em' }}>
                                                                            {prettyFull(v.medico || 'Profesional')}
                                                                        </div>
                                                                        <div style={{ fontSize: '0.77rem', color: '#6E6E73', marginTop: '2px' }}>
                                                                            {prettyFull(v.especialidad || v.tipoVisita)} · {prettyFull(v.sede || 'Sanatorio Argentino')}
                                                                        </div>
                                                                    </div>
                                                                </div>
                                                                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                                                                    <div style={{ textAlign: 'right' }}>
                                                                        <div className="portal-num" style={{ fontSize: '0.8rem', fontWeight: 600, color: '#1D1D1F' }}>{fmtDateAr(v.fecha)}</div>
                                                                        {v.hora && <div className="portal-num" style={{ fontSize: '0.72rem', color: '#86868B' }}>{v.hora} hs</div>}
                                                                    </div>
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => {
                                                                            downloadAttendanceCertificatePdf(profile, v);
                                                                            showToast('Constancia de Asistencia descargada en PDF.');
                                                                        }}
                                                                        title="Descargar Constancia de Asistencia en PDF"
                                                                        style={{
                                                                            display: 'inline-flex', alignItems: 'center', gap: '5px',
                                                                            padding: '6px 11px', borderRadius: '999px',
                                                                            border: '1px solid rgba(0,113,227,0.22)',
                                                                            background: 'rgba(0,113,227,0.06)', color: '#0071E3',
                                                                            fontSize: '0.72rem', fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap',
                                                                        }}
                                                                    >
                                                                        <FileCheck2 size={13} /> Constancia PDF
                                                                    </button>
                                                                </div>
                                                            </div>
                                                        ))}
                                                    </div>
                                                )}
                                            </div>
                                        )}

                                        {/* SUB-VISTA 3: ESTUDIOS, LABORATORIOS, PDFs Y CIRUGÍAS */}
                                        {hcSection === 'estudios' && (
                                            totalEstudios === 0 ? (
                                                <div className="portal-card" style={{ textAlign: 'center', padding: '40px 20px', color: '#86868B', fontSize: '0.86rem' }}>
                                                    Sin estudios, laboratorios ni cirugías registradas para este perfil.
                                                </div>
                                            ) : (
                                                <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                                                    {/* Seguimiento de Anatomía Patológica / Biopsias */}
                                                    {biopsias.length > 0 && (
                                                        <div className="portal-card">
                                                            <div style={{ display: 'flex', alignItems: 'center', gap: '9px', marginBottom: '12px' }}>
                                                                <span className="portal-squircle" style={{ width: '32px', height: '32px', background: 'rgba(175, 82, 222, 0.12)' }}>
                                                                    <Microscope size={16} color="#AF52DE" />
                                                                </span>
                                                                <div>
                                                                    <div style={{ fontSize: '0.94rem', fontWeight: 700, color: '#1D1D1F' }}>
                                                                        Anatomía Patológica / Biopsias ({biopsias.length})
                                                                    </div>
                                                                    <div style={{ fontSize: '0.73rem', color: '#6E6E73' }}>
                                                                        Seguimiento en tiempo real del estado de tus muestras
                                                                    </div>
                                                                </div>
                                                            </div>
                                                            <div className="portal-list">
                                                                {biopsias.map((b) => {
                                                                    const isDelivered = Boolean(b.entregado_at);
                                                                    const isClassified = Boolean(b.clasificado_at);
                                                                    const statusLabel = isDelivered ? 'Entregada' : (isClassified ? 'Clasificada / Lista' : 'En proceso de análisis');
                                                                    const statusBg = isDelivered ? 'rgba(52,199,89,0.14)' : (isClassified ? 'rgba(0,113,227,0.12)' : 'rgba(255,149,0,0.14)');
                                                                    const statusColor = isDelivered ? '#248A3D' : (isClassified ? '#0071E3' : '#B25E00');
                                                                    const matDesc = [
                                                                        b.biopsia_congelacion ? 'Biopsia por congelación' : null,
                                                                        b.biopsia_simple ? `Biopsia simple${b.material_biopsia_simple ? ` (${b.material_biopsia_simple})` : ''}` : null,
                                                                        b.biopsia_ampliada ? `Biopsia ampliada${b.material_biopsia_ampliada ? ` (${b.material_biopsia_ampliada})` : ''}` : null,
                                                                    ].filter(Boolean).join(' · ') || 'Muestra de Anatomía Patológica';
                                                                    return (
                                                                        <div key={b.id} className="portal-list-row" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                                                                            <div style={{ minWidth: 0, flex: 1 }}>
                                                                                <div style={{ fontSize: '0.85rem', fontWeight: 600, color: '#1D1D1F' }}>{matDesc}</div>
                                                                                <div className="portal-num" style={{ fontSize: '0.73rem', color: '#86868B', marginTop: '2px' }}>
                                                                                    Fecha muestra: {fmtDateAr(b.fecha_visita)} {b.laboratorio ? `· Lab: ${prettyFull(b.laboratorio)}` : ''} {b.entregado_at ? `· Entregada: ${fmtDateAr(b.entregado_at)}` : ''}
                                                                                </div>
                                                                            </div>
                                                                            <span style={{ fontSize: '0.71rem', fontWeight: 700, padding: '4px 10px', borderRadius: '999px', background: statusBg, color: statusColor }}>
                                                                                {statusLabel}
                                                                            </span>
                                                                        </div>
                                                                    );
                                                                })}
                                                            </div>
                                                        </div>
                                                    )}

                                                    {/* Informes y Estudios en PDF (descarga directa desde SALUS) */}
                                                    {recursosPdf.length > 0 && (
                                                        <div className="portal-card">
                                                            <div style={{ display: 'flex', alignItems: 'center', gap: '9px', marginBottom: '12px' }}>
                                                                <span className="portal-squircle" style={{ width: '32px', height: '32px', background: 'rgba(255, 59, 48, 0.1)' }}>
                                                                    <Download size={16} color="#FF3B30" />
                                                                </span>
                                                                <div>
                                                                    <div style={{ fontSize: '0.94rem', fontWeight: 700, color: '#1D1D1F' }}>
                                                                        Informes y Estudios en PDF ({recursosPdf.length})
                                                                    </div>
                                                                    <div style={{ fontSize: '0.73rem', color: '#6E6E73' }}>
                                                                        Descarga segura temporal (5 min) directa desde tu Historia Clínica
                                                                    </div>
                                                                </div>
                                                            </div>
                                                            <div className="portal-list">
                                                                {recursosPdf.map((pdf) => {
                                                                    const isBusy = downloadingPdfId === pdf.idImagen;
                                                                    return (
                                                                        <div key={pdf.idImagen} className="portal-list-row" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                                                                            <div style={{ minWidth: 0, flex: 1 }}>
                                                                                <div style={{ fontSize: '0.85rem', fontWeight: 600, color: '#1D1D1F' }}>
                                                                                    {prettyFull(pdf.titulo)}
                                                                                </div>
                                                                                <div className="portal-num" style={{ fontSize: '0.73rem', color: '#86868B', marginTop: '2px' }}>
                                                                                    {fmtDateAr(pdf.fecha)} · {pdf.tamanoBytes ? `${Math.max(1, Math.round(pdf.tamanoBytes / 1024))} KB` : 'PDF'}
                                                                                </div>
                                                                            </div>
                                                                            <button
                                                                                type="button"
                                                                                disabled={isBusy}
                                                                                onClick={() => handleDownloadSalusPdf(pdf.idImagen, prettyFull(pdf.titulo), pdf.fecha)}
                                                                                className="portal-btn-primary"
                                                                                style={{ padding: '7px 14px', fontSize: '0.76rem', opacity: isBusy ? 0.7 : 1 }}
                                                                            >
                                                                                <Download size={13} /> {isBusy ? 'Preparando...' : 'Ver PDF'}
                                                                            </button>
                                                                        </div>
                                                                    );
                                                                })}
                                                            </div>
                                                        </div>
                                                    )}
                                                    {/* Informes de Protocolo HC (Holter/MAPA, EEG/EMG/Espiro, ECG) y Anatomía Patológica */}
                                                    {informesEstudiosHc.length > 0 && (
                                                        <div className="portal-card">
                                                            <div style={{ display: 'flex', alignItems: 'center', gap: '9px', marginBottom: '12px' }}>
                                                                <span className="portal-squircle" style={{ width: '32px', height: '32px', background: 'rgba(13, 59, 102, 0.1)' }}>
                                                                    <FileText size={16} color="#0D3B66" />
                                                                </span>
                                                                <div>
                                                                    <div style={{ fontSize: '0.94rem', fontWeight: 700, color: '#1D1D1F' }}>
                                                                        Informes Clínicos y Anatomía Patológica ({informesEstudiosHc.length})
                                                                    </div>
                                                                    <div style={{ fontSize: '0.73rem', color: '#6E6E73' }}>
                                                                        Holter/MAPA, ECG, EEG/EMG/Espirometría y Biopsias registradas en tu Historia Clínica
                                                                    </div>
                                                                </div>
                                                            </div>
                                                            <div className="portal-list">
                                                                {informesEstudiosHc.map((inf) => (
                                                                    <div key={inf.id} className="portal-list-row" style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                                                                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px', flexWrap: 'wrap' }}>
                                                                            <div style={{ minWidth: 0, flex: 1 }}>
                                                                                <div style={{ display: 'flex', alignItems: 'center', gap: '7px', flexWrap: 'wrap' }}>
                                                                                    <span style={{ fontSize: '0.86rem', fontWeight: 700, color: '#1D1D1F' }}>
                                                                                        {prettyFull(inf.titulo)}
                                                                                    </span>
                                                                                    <span style={{
                                                                                        fontSize: '0.67rem', fontWeight: 700, padding: '2px 8px',
                                                                                        borderRadius: '999px', background: '#EFF6FF', color: '#0D3B66'
                                                                                    }}>
                                                                                        {inf.categoria}
                                                                                    </span>
                                                                                </div>
                                                                                <div className="portal-num" style={{ fontSize: '0.73rem', color: '#86868B', marginTop: '2px' }}>
                                                                                    {fmtDateAr(inf.fecha)} · {prettyFull(inf.profesional || 'Equipo Médico')}
                                                                                </div>
                                                                            </div>
                                                                            <button
                                                                                type="button"
                                                                                onClick={() => downloadStudyReportPdf(activeProfile, inf)}
                                                                                className="portal-btn-primary"
                                                                                style={{ padding: '7px 14px', fontSize: '0.76rem' }}
                                                                            >
                                                                                <Download size={13} /> Descargar PDF
                                                                            </button>
                                                                        </div>
                                                                        <div style={{
                                                                            background: '#F8FAFC', border: '1px solid #E2E8F0',
                                                                            borderRadius: '8px', padding: '9px 11px',
                                                                            display: 'flex', flexDirection: 'column', gap: '4px',
                                                                            fontSize: '0.77rem', color: '#334155', lineHeight: 1.45,
                                                                        }}>
                                                                            {(inf.items || []).slice(0, 6).map((it, i) => (
                                                                                <div key={i}>
                                                                                    <strong style={{ color: '#0D3B66' }}>{it.parametro}:</strong> {it.valor}
                                                                                </div>
                                                                            ))}
                                                                            {(inf.items || []).length > 6 && (
                                                                                <div style={{ fontSize: '0.71rem', color: '#64748B', fontStyle: 'italic' }}>
                                                                                    + {inf.items.length - 6} campo(s) más en el PDF descargable...
                                                                                </div>
                                                                            )}
                                                                        </div>
                                                                    </div>
                                                                ))}
                                                            </div>
                                                        </div>
                                                    )}
                                                    {(clinical.peticionesPruebas || []).map((p) => {
                                                        const isLab = p.categoria === 'laboratorio';
                                                        const isImg = p.categoria === 'imagenes';
                                                        const accent = isLab ? '#AF52DE' : (isImg ? '#0071E3' : '#0D9488');
                                                        const accentBg = isLab ? 'rgba(175, 82, 222, 0.1)' : (isImg ? 'rgba(0, 113, 227, 0.1)' : 'rgba(13, 148, 136, 0.1)');
                                                        const badgeLabel = isLab ? 'Laboratorio' : (isImg ? 'Imágenes' : 'Práctica');
                                                        return (
                                                            <div key={p.id} className="portal-card" style={{ padding: '18px 22px' }}>
                                                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                                                                    <div style={{ display: 'flex', alignItems: 'center', gap: '11px' }}>
                                                                        <span className="portal-squircle" style={{ width: '34px', height: '34px', background: accentBg }}>
                                                                            <FileText size={16} color={accent} />
                                                                        </span>
                                                                        <div>
                                                                            <div style={{ fontSize: '0.9rem', fontWeight: 700, color: '#1D1D1F', letterSpacing: '-0.01em' }}>
                                                                                {prettyFull(p.titulo)}
                                                                            </div>
                                                                            <div className="portal-num" style={{ fontSize: '0.75rem', color: '#6E6E73', marginTop: '2px' }}>
                                                                                {fmtDateAr(p.fecha)} {p.origen ? `· ${p.origen}` : ''} {p.solicitante ? `· ${prettyFull(p.solicitante)}` : ''}
                                                                            </div>
                                                                        </div>
                                                                    </div>
                                                                    <span style={{ fontSize: '0.7rem', fontWeight: 600, padding: '4px 10px', borderRadius: '999px', background: accentBg, color: accent }}>
                                                                        {badgeLabel}
                                                                    </span>
                                                                </div>
                                                                {p.determinaciones?.length > 0 && (
                                                                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '12px', paddingTop: '12px', borderTop: '1px solid rgba(0,0,0,0.05)' }}>
                                                                        {p.determinaciones.slice(0, 12).map((d, idx) => (
                                                                            <span key={idx} className="portal-chip">{cleanDet(d)}</span>
                                                                        ))}
                                                                        {p.determinaciones.length > 12 && (
                                                                            <span className="portal-chip" style={{ color: '#6E6E73' }}>+{p.determinaciones.length - 12} más</span>
                                                                        )}
                                                                    </div>
                                                                )}
                                                            </div>
                                                        );
                                                    })}

                                                    {(clinical.cirugias || []).map((c) => (
                                                        <div key={c.id} className="portal-card" style={{ padding: '18px 22px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                                                            <div>
                                                                <div style={{ fontSize: '0.9rem', fontWeight: 700, color: '#1D1D1F' }}>{prettyFull(c.descripcion || c.modulo)}</div>
                                                                <div className="portal-num" style={{ fontSize: '0.76rem', color: '#6E6E73', marginTop: '2px' }}>{fmtDateAr(c.fecha_cirugia)} · Dr/a. {prettyFull(c.medico)}</div>
                                                            </div>
                                                            <span style={{ fontSize: '0.7rem', fontWeight: 600, padding: '4px 10px', borderRadius: '999px', background: 'rgba(13, 59, 102, 0.09)', color: '#0D3B66' }}>Cirugía</span>
                                                        </div>
                                                    ))}

                                                    {(clinical.estudiosDxi || []).map((e) => (
                                                        <div key={e.id} className="portal-card" style={{ padding: '18px 22px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                                                            <div>
                                                                <div style={{ fontSize: '0.9rem', fontWeight: 700, color: '#1D1D1F' }}>{e.modalidad} — {prettyFull(e.estudio)}</div>
                                                                <div className="portal-num" style={{ fontSize: '0.76rem', color: '#6E6E73', marginTop: '2px' }}>{fmtDateAr(e.fecha_estudio)} · {prettyFull(e.sede || 'Sanatorio')}</div>
                                                            </div>
                                                            <span style={{ fontSize: '0.7rem', fontWeight: 600, padding: '4px 10px', borderRadius: '999px', background: 'rgba(0, 113, 227, 0.1)', color: '#0071E3' }}>Imágenes</span>
                                                        </div>
                                                    ))}
                                                </div>
                                            )
                                        )}

                                        {/* SUB-VISTA 4: DOCUMENTOS CLÍNICOS */}
                                        {hcSection === 'documentos' && (
                                            <div className="portal-card">
                                                <div className="portal-list">
                                                    {(clinical.documentos || []).map((doc) => {
                                                        const isBusy = loadingDocId === doc.id;
                                                        return (
                                                            <div key={doc.id} className="portal-list-row" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
                                                                <div style={{ display: 'flex', alignItems: 'center', gap: '11px', minWidth: 0, flex: 1 }}>
                                                                    <span className="portal-squircle" style={{ width: '32px', height: '32px', background: '#EFF6FF', flexShrink: 0 }}>
                                                                        <FileText size={15} color="#0D3B66" />
                                                                    </span>
                                                                    <div style={{ minWidth: 0 }}>
                                                                        <div style={{ fontSize: '0.84rem', fontWeight: 600, color: '#1D1D1F', lineHeight: 1.35 }}>
                                                                            {cleanDocTitle(doc.documento)}
                                                                        </div>
                                                                        <div className="portal-num" style={{ fontSize: '0.73rem', color: '#86868B', marginTop: '2px' }}>
                                                                            {fmtDateAr(doc.fecha)}
                                                                        </div>
                                                                    </div>
                                                                </div>
                                                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
                                                                    <button
                                                                        type="button"
                                                                        disabled={isBusy}
                                                                        onClick={() => handleOpenSalusDoc(doc, 'view')}
                                                                        className="portal-btn-primary"
                                                                        style={{ padding: '7px 13px', fontSize: '0.75rem', opacity: isBusy ? 0.7 : 1 }}
                                                                    >
                                                                        <Eye size={13} /> {isBusy ? 'Cargando...' : 'Ver'}
                                                                    </button>
                                                                    <button
                                                                        type="button"
                                                                        disabled={isBusy}
                                                                        onClick={() => handleOpenSalusDoc(doc, 'download')}
                                                                        style={{
                                                                            display: 'inline-flex', alignItems: 'center', gap: '5px',
                                                                            padding: '7px 12px', borderRadius: '999px',
                                                                            border: '1px solid #CBD5E1', background: '#FFFFFF', color: '#0D3B66',
                                                                            fontSize: '0.75rem', fontWeight: 700, cursor: isBusy ? 'wait' : 'pointer',
                                                                            opacity: isBusy ? 0.7 : 1,
                                                                        }}
                                                                    >
                                                                        <Download size={13} /> Descargar
                                                                    </button>
                                                                </div>
                                                            </div>
                                                        );
                                                    })}
                                                </div>
                                            </div>
                                        )}

                                        {/* SUB-VISTA 5: FICHA DE EMERGENCIA (MEDICAL ID) */}
                                        {hcSection === 'emergencia' && activeDni === account.dni && (
                                            <form onSubmit={handleSaveClinicalProfile} className="portal-card" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: '16px' }}>
                                                <div style={{ gridColumn: '1 / -1', display: 'flex', alignItems: 'center', gap: '10px' }}>
                                                    <span className="portal-squircle" style={{ background: 'rgba(255, 59, 48, 0.12)' }}>
                                                        <ShieldAlert size={17} color="#FF3B30" />
                                                    </span>
                                                    <div>
                                                        <div style={{ fontWeight: 700, fontSize: '0.96rem', color: '#1D1D1F' }}>Ficha Médica de Emergencia</div>
                                                        <div style={{ fontSize: '0.75rem', color: '#6E6E73' }}>Estos datos se muestran en Modo Médico y se guardan offline en tu dispositivo.</div>
                                                    </div>
                                                </div>
                                                <div>
                                                    <label style={{ display: 'block', fontSize: '0.73rem', fontWeight: 600, color: '#6E6E73', marginBottom: '6px' }}>Grupo Sanguíneo</label>
                                                    <input className="portal-input" value={profileForm.grupo_sanguineo} onChange={(e) => setProfileForm(f => ({ ...f, grupo_sanguineo: e.target.value }))} placeholder="Ej: O+, A-" />
                                                </div>
                                                <div>
                                                    <label style={{ display: 'block', fontSize: '0.73rem', fontWeight: 600, color: '#FF3B30', marginBottom: '6px' }}>Alergias Críticas</label>
                                                    <input className="portal-input" value={profileForm.alergias_declaradas} onChange={(e) => setProfileForm(f => ({ ...f, alergias_declaradas: e.target.value }))} placeholder="Ej: Penicilina, Yodo..." />
                                                </div>
                                                <div>
                                                    <label style={{ display: 'block', fontSize: '0.73rem', fontWeight: 600, color: '#6E6E73', marginBottom: '6px' }}>Medicación Habitual</label>
                                                    <input className="portal-input" value={profileForm.medicacion_habitual} onChange={(e) => setProfileForm(f => ({ ...f, medicacion_habitual: e.target.value }))} placeholder="Ej: Levotiroxina 100mcg..." />
                                                </div>
                                                <div>
                                                    <label style={{ display: 'block', fontSize: '0.73rem', fontWeight: 600, color: '#6E6E73', marginBottom: '6px' }}>Contacto de Emergencia</label>
                                                    <div style={{ display: 'flex', gap: '8px' }}>
                                                        <input className="portal-input" value={profileForm.contacto_emergencia_nombre} onChange={(e) => setProfileForm(f => ({ ...f, contacto_emergencia_nombre: e.target.value }))} placeholder="Nombre" style={{ flex: 1 }} />
                                                        <input className="portal-input" value={profileForm.contacto_emergencia_tel} onChange={(e) => setProfileForm(f => ({ ...f, contacto_emergencia_tel: e.target.value }))} placeholder="Tel." style={{ width: '125px' }} />
                                                    </div>
                                                </div>
                                                <div style={{ gridColumn: '1 / -1', display: 'flex', justifyContent: 'flex-end', paddingTop: '4px' }}>
                                                    <button type="submit" disabled={savingProfile} className="portal-btn-primary">
                                                        {savingProfile ? 'Guardando...' : 'Guardar Ficha Médica'}
                                                    </button>
                                                </div>
                                            </form>
                                        )}
                                    </div>
                                );
                            })()}

                            {/* ═══ TAB 4: BILLETERA, DEUDAS Y FACTURAS (SALUS EN VIVO) ═══ */}
                            {activeTab === 'billetera' && (() => {
                                const deudasSalus = clinical.deudasSalus || [];
                                const facturas = clinical.facturas || [];
                                const deudasParticulares = deudasSalus.filter((d) => d.esParticular);
                                const saldoPendiente = deudasParticulares.reduce((acc, d) => acc + Number(d.deuda || 0), 0);
                                const fmtMoney = (n) => Number(n || 0).toLocaleString('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 2 });

                                return (
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                                        <div className="portal-two-col">
                                            {/* Estado de Cuenta e Historial Completo de Deudas */}
                                            <div className="portal-card">
                                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', marginBottom: '12px', flexWrap: 'wrap' }}>
                                                    <h3 style={{ margin: 0, fontSize: '0.96rem', fontWeight: 800, color: '#0D3B66' }}>
                                                        Estado de Cuenta y Deudas ({deudasSalus.length})
                                                    </h3>
                                                    <button
                                                        type="button"
                                                        onClick={() => loadOverview(activeDni, true)}
                                                        disabled={refreshingLive}
                                                        style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', padding: '5px 10px', borderRadius: '8px', border: '1px solid #CBD5E1', background: '#FFFFFF', color: '#0D3B66', fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer' }}
                                                    >
                                                        <RefreshCw size={12} /> {refreshingLive ? 'Consultando...' : 'Actualizar SALUS'}
                                                    </button>
                                                </div>

                                                {saldoPendiente <= 0.5 && (clinical.deudas || []).length === 0 ? (
                                                    <div style={{ padding: '12px 14px', borderRadius: '11px', background: '#ECFDF5', border: '1px solid #A7F3D0', color: '#065F46', fontSize: '0.82rem', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
                                                        <CheckCircle2 size={18} style={{ flexShrink: 0 }} /> Sin saldos particulares pendientes registrados en Sanatorio Argentino.
                                                    </div>
                                                ) : (
                                                    <div style={{ padding: '12px 14px', borderRadius: '11px', background: '#FFFBEB', border: '1px solid #FDE68A', color: '#92400E', fontSize: '0.82rem', fontWeight: 700, marginBottom: '12px' }}>
                                                        Saldo particular pendiente: <strong style={{ fontSize: '0.92rem' }}>{fmtMoney(saldoPendiente)}</strong>
                                                    </div>
                                                )}

                                                {deudasSalus.length === 0 ? (
                                                    <div style={{ fontSize: '0.79rem', color: '#64748B' }}>
                                                        Sin movimientos de deuda registrados en SALUS para este perfil.
                                                    </div>
                                                ) : (
                                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '340px', overflowY: 'auto' }}>
                                                        {deudasSalus.map((d) => {
                                                            const isPend = d.estado === 'pendiente' && Number(d.deuda || 0) > 0.5;
                                                            return (
                                                                <div key={d.id} style={{
                                                                    padding: '10px 12px', borderRadius: '10px',
                                                                    background: isPend ? '#FEF2F2' : '#F8FAFC',
                                                                    border: isPend ? '1px solid #FECACA' : '1px solid #E2E8F0',
                                                                }}>
                                                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                                                        <span style={{ fontSize: '0.78rem', fontWeight: 800, color: '#0F172A' }}>
                                                                            {d.folio} · {fmtDateAr(d.fecha)}
                                                                        </span>
                                                                        <span style={{
                                                                            fontSize: '0.67rem', fontWeight: 800, padding: '2px 8px', borderRadius: '999px',
                                                                            background: isPend ? '#FEE2E2' : '#DCFCE7',
                                                                            color: isPend ? '#B91C1C' : '#166534',
                                                                            textTransform: 'uppercase',
                                                                        }}>
                                                                            {isPend ? `Pendiente ${fmtMoney(d.deuda)}` : 'Saldada'}
                                                                        </span>
                                                                    </div>
                                                                    <div style={{ fontSize: '0.73rem', color: '#475569', marginTop: '3px' }}>
                                                                        {prettyFull(d.tarifa)} {d.cobrado > 0 ? `· Cobrado: ${fmtMoney(d.cobrado)}` : ''}
                                                                    </div>
                                                                    {d.conceptos?.length > 0 && (
                                                                        <div style={{ fontSize: '0.72rem', color: '#64748B', marginTop: '4px', lineHeight: 1.4 }}>
                                                                            {d.conceptos.slice(0, 3).join(' · ')}
                                                                        </div>
                                                                    )}
                                                                </div>
                                                            );
                                                        })}
                                                    </div>
                                                )}
                                            </div>

                                            {/* Mis Órdenes y Autorizaciones (Con Foto/PDF + Lectura IA + Envío a Contact Center) */}
                                            <div className="portal-card">
                                                <h3 style={{ margin: '0 0 4px', fontSize: '0.95rem', fontWeight: 800, color: '#0D3B66' }}>Mis Órdenes y Autorizaciones</h3>
                                                <p style={{ margin: '0 0 12px', fontSize: '0.74rem', color: '#64748B' }}>
                                                    Subí una foto o PDF de tu orden médica. Si dejás el título vacío, nuestra IA lo lee automáticamente.
                                                </p>
                                                <form onSubmit={handleAddOrder} style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '14px' }}>
                                                    <input value={newOrderTitle} onChange={(e) => setNewOrderTitle(e.target.value)} placeholder="Práctica / Estudio (o dejalo vacío si subís foto)" style={{ padding: '9px 11px', borderRadius: '9px', border: '1px solid #CBD5E1', fontSize: '0.82rem' }} />
                                                    <input value={newOrderDoc} onChange={(e) => setNewOrderDoc(e.target.value)} placeholder="Médico solicitante (opcional)" style={{ padding: '9px 11px', borderRadius: '9px', border: '1px solid #CBD5E1', fontSize: '0.82rem' }} />
                                                    <label style={{
                                                        display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px',
                                                        padding: '9px 12px', borderRadius: '10px', border: '1.5px dashed #93C5FD',
                                                        background: newOrderFile ? '#EFF6FF' : '#F8FAFC', cursor: 'pointer', fontSize: '0.78rem', color: '#0D3B66', fontWeight: 600,
                                                    }}>
                                                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '7px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                                            <Upload size={15} color="#0071E3" />
                                                            {newOrderFile ? newOrderFile.name : 'Adjuntar foto de la orden o PDF (máx. 4,5 MB)'}
                                                        </span>
                                                        <input type="file" accept="image/*,application/pdf" onChange={handleOrderFileChange} style={{ display: 'none' }} />
                                                        {newOrderFile && (
                                                            <button type="button" onClick={(ev) => { ev.preventDefault(); setNewOrderFile(null); }} style={{ border: 'none', background: 'none', color: '#DC2626', fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer' }}>
                                                                Quitar
                                                            </button>
                                                        )}
                                                    </label>
                                                    <label style={{ display: 'flex', alignItems: 'center', gap: '7px', fontSize: '0.76rem', color: '#334155', cursor: 'pointer', padding: '2px 0' }}>
                                                        <input type="checkbox" checked={newOrderReqAuth} onChange={(e) => setNewOrderReqAuth(e.target.checked)} />
                                                        <span>Enviar también a autorizar al <strong>Contact Center</strong></span>
                                                    </label>
                                                    <button type="submit" disabled={uploadingOrder} style={{ padding: '10px 14px', borderRadius: '10px', border: 'none', background: '#0D3B66', color: '#FFFFFF', fontSize: '0.8rem', fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '6px', opacity: uploadingOrder ? 0.7 : 1 }}>
                                                        <Plus size={15} /> {uploadingOrder ? 'Subiendo y analizando...' : (newOrderReqAuth ? 'Guardar y Enviar a Autorizar' : 'Guardar en mi Billetera')}
                                                    </button>
                                                </form>
                                                {(clinical.billetera || []).length === 0 ? <div style={{ fontSize: '0.8rem', color: '#94A3B8' }}>Todavía no cargaste órdenes en tu billetera.</div> : (
                                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                                                        {clinical.billetera.map((o) => {
                                                            const est = String(o.estado || 'pendiente');
                                                            const estColor = est === 'autorizada' ? '#166534' : (est === 'en_gestion' ? '#0071E3' : '#92400E');
                                                            const estBg = est === 'autorizada' ? '#DCFCE7' : (est === 'en_gestion' ? '#EFF6FF' : '#FEF3C7');
                                                            const estLabel = est === 'autorizada' ? 'Autorizada' : (est === 'en_gestion' ? 'En gestión Contact Center' : 'Pendiente');
                                                            return (
                                                                <div key={o.id} style={{ padding: '10px 12px', borderRadius: '10px', background: '#F8FAFC', border: '1px solid #E2E8F0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                                                    <div style={{ minWidth: 0, flex: 1 }}>
                                                                        <div style={{ fontSize: '0.82rem', fontWeight: 800, color: '#0F172A' }}>{o.titulo}</div>
                                                                        <div style={{ fontSize: '0.71rem', color: '#64748B', marginTop: '2px', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px' }}>
                                                                            <span>{o.profesional_solicitante || 'Sin médico'}</span>
                                                                            <span style={{ padding: '1px 7px', borderRadius: '999px', background: estBg, color: estColor, fontWeight: 700, fontSize: '0.67rem' }}>{estLabel}</span>
                                                                        </div>
                                                                    </div>
                                                                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                                                        {o.archivo_path && (
                                                                            <button
                                                                                type="button"
                                                                                disabled={openingOrderId === o.id}
                                                                                onClick={() => handleOpenOrderFile(o.id)}
                                                                                style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', padding: '5px 9px', borderRadius: '8px', border: '1px solid #BFDBFE', background: '#EFF6FF', color: '#0071E3', fontSize: '0.71rem', fontWeight: 700, cursor: 'pointer' }}
                                                                            >
                                                                                <ExternalLink size={12} /> {openingOrderId === o.id ? '...' : 'Ver archivo'}
                                                                            </button>
                                                                        )}
                                                                        <button type="button" onClick={async () => { await portalDataApi.deleteOrderWallet(o.id); loadOverview(activeDni, false); }} style={{ border: 'none', background: 'none', color: '#DC2626', cursor: 'pointer', padding: '4px' }} title="Eliminar orden">
                                                                            <Trash2 size={14} />
                                                                        </button>
                                                                    </div>
                                                                </div>
                                                            );
                                                        })}
                                                    </div>
                                                )}
                                            </div>
                                        </div>

                                        {/* Todas las Facturas Asociadas al Paciente en SALUS */}
                                        <div className="portal-card">
                                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', flexWrap: 'wrap', gap: '8px' }}>
                                                <h3 style={{ margin: 0, fontSize: '0.96rem', fontWeight: 800, color: '#0D3B66', display: 'flex', alignItems: 'center', gap: '7px' }}>
                                                    <FileText size={17} color="#2563EB" /> Facturas Asociadas en SALUS ({facturas.length})
                                                </h3>
                                                <span style={{ fontSize: '0.72rem', color: '#64748B', fontWeight: 600 }}>
                                                    Comprobantes emitidos (particulares y por cobertura)
                                                </span>
                                            </div>
                                            {facturas.length === 0 ? (
                                                <div style={{ fontSize: '0.81rem', color: '#64748B' }}>
                                                    Sin facturas emitidas registradas en SALUS para este perfil (tocá <strong>Actualizar SALUS</strong> si acabás de sincronizar).
                                                </div>
                                            ) : (
                                                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))', gap: '10px' }}>
                                                    {facturas.map((f) => (
                                                        <div key={f.id} style={{
                                                            padding: '12px 14px', borderRadius: '12px',
                                                            background: f.esNotaCredito ? '#FFF7ED' : '#F8FAFC',
                                                            border: f.esNotaCredito ? '1px solid #FED7AA' : '1px solid #E2E8F0',
                                                        }}>
                                                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                                                                <span style={{ fontSize: '0.78rem', fontWeight: 800, color: '#0D3B66' }}>
                                                                    {f.serie} · #{f.id}
                                                                </span>
                                                                <span style={{ fontSize: '0.84rem', fontWeight: 800, color: f.esNotaCredito ? '#C2410C' : '#0F172A' }}>
                                                                    {fmtMoney(f.importeTotal)}
                                                                </span>
                                                            </div>
                                                            <div style={{ fontSize: '0.71rem', color: '#64748B', marginTop: '3px' }}>
                                                                {fmtDateAr(f.fecha)} · {prettyFull(f.sede)}
                                                            </div>
                                                            {f.conceptos?.length > 0 && (
                                                                <div style={{ fontSize: '0.73rem', color: '#334155', marginTop: '6px', lineHeight: 1.45 }}>
                                                                    {f.conceptos.slice(0, 4).join(' · ')}
                                                                    {f.conceptos.length > 4 ? ` (+${f.conceptos.length - 4} más)` : ''}
                                                                </div>
                                                            )}
                                                        </div>
                                                    ))}
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                );
                            })()}

                            {/* ═══ TAB 5: FAMILIA ═══ */}
                            {activeTab === 'familia' && (
                                <div className="portal-two-col">
                                    <div className="portal-card">
                                        <h3 style={{ margin: '0 0 10px', fontSize: '0.95rem', fontWeight: 800, color: '#0D3B66' }}>Asociar un Familiar</h3>
                                        <p style={{ margin: '0 0 12px', fontSize: '0.77rem', color: '#64748B' }}>
                                            Menores de 18 años se vinculan directo. Mayores requieren código de consentimiento enviado a su WhatsApp (Ley 26.529).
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
                                            <button type="submit" style={{ padding: '10px 16px', borderRadius: '9px', border: 'none', background: '#0D3B66', color: '#FFFFFF', fontSize: '0.8rem', fontWeight: 700, cursor: 'pointer' }}>
                                                Asociar familiar
                                            </button>
                                        </form>

                                        {pendingFamOtp && (
                                            <form onSubmit={handleVerifyFamOtp} style={{ marginTop: '14px', padding: '12px', borderRadius: '11px', background: '#EFF6FF', border: '1px solid #BFDBFE', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                                                <div style={{ fontSize: '0.76rem', color: '#1E40AF', fontWeight: 700 }}>
                                                    Código de 6 dígitos enviado al WhatsApp {pendingFamOtp.maskedPhone}:
                                                </div>
                                                <div style={{ display: 'flex', gap: '8px' }}>
                                                    <input value={famOtpCode} onChange={(e) => setFamOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="000000" required style={{ flex: 1, padding: '8px', borderRadius: '8px', border: '1px solid #2563EB', textAlign: 'center', fontWeight: 800, letterSpacing: '0.2em' }} />
                                                    <button type="submit" style={{ padding: '8px 14px', borderRadius: '8px', border: 'none', background: '#2563EB', color: '#FFFFFF', fontWeight: 700, cursor: 'pointer' }}>Confirmar</button>
                                                </div>
                                            </form>
                                        )}
                                    </div>

                                    <div className="portal-card">
                                        <h3 style={{ margin: '0 0 12px', fontSize: '0.95rem', fontWeight: 800, color: '#0D3B66' }}>Mi Grupo Familiar ({(familyLinks || []).length})</h3>
                                        {(familyLinks || []).length === 0 ? (
                                            <div style={{ fontSize: '0.8rem', color: '#94A3B8' }}>Aún no asociaste familiares.</div>
                                        ) : (
                                            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                                                {familyLinks.map((f) => (
                                                    <div key={f.id} style={{ padding: '11px 13px', borderRadius: '11px', background: '#F8FAFC', border: '1px solid #E2E8F0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                                        <div>
                                                            <div style={{ fontSize: '0.84rem', fontWeight: 800 }}>{prettyFull(f.familiar_nombre)}</div>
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

                            {/* ═══ TAB 6: MODO MÉDICO QR + AUDITORÍA ═══ */}
                            {activeTab === 'medico' && (
                                <div className="portal-two-col">
                                    <div className="portal-card" style={{ borderColor: '#BFDBFE' }}>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 800, color: '#0D3B66', fontSize: '1rem', marginBottom: '6px' }}>
                                            <QrCode size={20} color="#2563EB" /> Compartir Ficha Clínica (Modo Médico)
                                        </div>
                                        <p style={{ margin: '0 0 14px', fontSize: '0.8rem', color: '#475569', lineHeight: 1.5 }}>
                                            Generá un QR temporal válido por <strong>30 minutos</strong> para que tu médico vea en 10 segundos tus alergias, evoluciones, tratamientos y pueda exportar tu resumen en <strong>HL7 FHIR R4 (IPS)</strong>.
                                        </p>
                                        <button type="button" onClick={handleGenerateDoctorQr} style={{ display: 'inline-flex', alignItems: 'center', gap: '7px', padding: '10px 18px', borderRadius: '10px', border: 'none', background: 'linear-gradient(135deg, #0D3B66 0%, #2563EB 100%)', color: '#FFFFFF', fontSize: '0.82rem', fontWeight: 800, cursor: 'pointer' }}>
                                            <QrCode size={16} /> Generar QR / Enlace Temporal (30 min)
                                        </button>

                                        {generatedShare && (
                                            <div style={{ marginTop: '16px', padding: '16px', borderRadius: '14px', background: '#F8FAFC', border: '1.5px solid #93C5FD', textAlign: 'center' }}>
                                                <img
                                                    src={`https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=${encodeURIComponent(generatedShare.url)}`}
                                                    alt="QR Modo Médico"
                                                    style={{ width: '170px', height: '170px', borderRadius: '10px', background: '#FFFFFF', padding: '6px', border: '1px solid #E2E8F0' }}
                                                />
                                                <div style={{ marginTop: '8px', fontSize: '0.8rem', fontWeight: 800, color: '#0D3B66' }}>
                                                    PIN de respaldo: {generatedShare.pin}
                                                </div>
                                                <div style={{ fontSize: '0.7rem', color: '#64748B', marginTop: '2px' }}>
                                                    Vence a las {new Date(generatedShare.expiresAt).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })}
                                                </div>
                                                <div style={{ display: 'flex', justifyContent: 'center', gap: '8px', marginTop: '10px', flexWrap: 'wrap' }}>
                                                    <button type="button" onClick={() => { navigator.clipboard?.writeText(generatedShare.url); showToast('Enlace clínico copiado.'); }} style={{ padding: '6px 12px', borderRadius: '8px', border: '1px solid #CBD5E1', background: '#FFFFFF', fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                                                        <Copy size={13} /> Copiar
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

                                    <div className="portal-card">
                                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px', gap: '8px', flexWrap: 'wrap' }}>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '7px', fontWeight: 800, color: '#0D3B66', fontSize: '0.94rem' }}>
                                                <ShieldCheck size={18} color="#059669" /> Auditoría de Accesos (Ley 26.529)
                                            </div>
                                            <button type="button" onClick={() => handleLogout(true)} style={{ padding: '5px 10px', borderRadius: '7px', border: '1px solid #FECACA', background: '#FEF2F2', color: '#B91C1C', fontSize: '0.7rem', fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                                                <Lock size={12} /> Cerrar sesiones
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
                            {/* ═══ TAB: CARTILLA MÉDICA, OBRAS SOCIALES Y ARANCELES ═══ */}
                            {activeTab === 'cartilla' && (
                                <PortalDoctorsDirectoryPanel
                                    patientObraSocial={profile?.obraSocial || ''}
                                    onBookDoctor={(doc) => {
                                        const apellido = String(doc?.nombre || '').replace(/^\([^)]+\)\s*/i, '').replace(/^(dr\.?|dra\.?)\s*/i, '').split(/\s+/)[0] || '';
                                        if (apellido) setDocSearch(apellido);
                                        setActiveTab('turnos');
                                    }}
                                    onAskBeto={() => setBetoOpen(true)}
                                />
                            )}

                            {/* ═══ TAB: GUÍA DE SEDES, GUARDIA 24 HS Y PREPARACIÓN DE ESTUDIOS ═══ */}
                            {activeTab === 'guia' && (
                                <PortalGuidePanel />
                            )}

                            {/* ═══ TAB 7: PRIVACIDAD Y DERECHOS DEL PACIENTE (LEY 26.529 / 25.326 / 27.706) ═══ */}
                            {activeTab === 'privacidad' && (
                                <PortalPrivacyPanel
                                    account={account}
                                    activeDni={activeDni}
                                    onLogoutAll={() => handleLogout(true)}
                                    onToast={showToast}
                                />
                            )}
                        </>
                    )}
                </main>
            </div>

            {/* MODAL CONFIRMAR CANCELACIÓN DE TURNO (BOLSA DE CANCELACIONES CONTACT CENTER) */}
            {cancelModalTurno && (
                <div
                    role="dialog"
                    aria-modal="true"
                    onClick={(e) => { if (e.target === e.currentTarget && !cancelingTurno) setCancelModalTurno(null); }}
                    style={{
                        position: 'fixed', inset: 0, zIndex: 10085,
                        background: 'rgba(15, 23, 42, 0.48)', backdropFilter: 'blur(8px)',
                        display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px',
                    }}
                >
                    <form onSubmit={handleConfirmCancelTurno} style={{
                        width: 'min(440px, 100%)', background: '#FFFFFF', borderRadius: '22px',
                        padding: '22px', boxShadow: '0 24px 64px rgba(15,23,42,0.28)',
                        display: 'flex', flexDirection: 'column', gap: '14px',
                    }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '9px' }}>
                                <span style={{ width: '36px', height: '36px', borderRadius: '12px', background: 'rgba(255,59,48,0.12)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
                                    <CalendarX2 size={18} color="#DC2626" />
                                </span>
                                <h3 style={{ margin: 0, fontSize: '1.02rem', fontWeight: 700, color: '#1D1D1F' }}>Cancelar Turno</h3>
                            </div>
                            <button type="button" onClick={() => setCancelModalTurno(null)} style={{ border: 'none', background: '#F5F5F7', width: '30px', height: '30px', borderRadius: '50%', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
                                <X size={15} />
                            </button>
                        </div>
                        <div style={{ padding: '12px 14px', borderRadius: '14px', background: '#F5F5F7', fontSize: '0.82rem', color: '#1D1D1F' }}>
                            <div style={{ fontWeight: 700 }}>{prettyFull(cancelModalTurno.medico)}</div>
                            <div style={{ color: '#6E6E73', marginTop: '2px' }}>
                                {fmtDateAr(cancelModalTurno.fecha)} · {cancelModalTurno.hora} hs · {prettyFull(cancelModalTurno.sede || 'Sanatorio')}
                            </div>
                        </div>
                        <div>
                            <label style={{ display: 'block', fontSize: '0.73rem', fontWeight: 600, color: '#6E6E73', marginBottom: '5px' }}>
                                Motivo (opcional)
                            </label>
                            <input
                                className="portal-input"
                                value={cancelReason}
                                onChange={(e) => setCancelReason(e.target.value)}
                                placeholder="Ej: No puedo asistir, necesito reprogramar..."
                            />
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '4px' }}>
                            <button type="button" onClick={() => setCancelModalTurno(null)} className="portal-btn-secondary">
                                Volver
                            </button>
                            <button type="submit" disabled={cancelingTurno} style={{ padding: '10px 16px', borderRadius: '999px', border: 'none', background: '#DC2626', color: '#FFFFFF', fontSize: '0.82rem', fontWeight: 700, cursor: 'pointer', opacity: cancelingTurno ? 0.7 : 1 }}>
                                {cancelingTurno ? 'Enviando...' : 'Confirmar Cancelación'}
                            </button>
                        </div>
                    </form>
                </div>
            )}

            {/* MODAL SOLICITUD GUIADA DE PRÁCTICAS ESPECIALES */}
            {specialModalTipo && (
                <div
                    role="dialog"
                    aria-modal="true"
                    onClick={(e) => { if (e.target === e.currentTarget && !sendingSpecial) setSpecialModalTipo(''); }}
                    style={{
                        position: 'fixed', inset: 0, zIndex: 10085,
                        background: 'rgba(15, 23, 42, 0.48)', backdropFilter: 'blur(8px)',
                        display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px',
                    }}
                >
                    <form onSubmit={handleSendSpecialRequest} style={{
                        width: 'min(480px, 100%)', background: '#FFFFFF', borderRadius: '22px',
                        padding: '22px', boxShadow: '0 24px 64px rgba(15,23,42,0.28)',
                        display: 'flex', flexDirection: 'column', gap: '14px',
                    }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <div>
                                <div style={{ fontSize: '0.7rem', fontWeight: 700, color: '#0071E3', textTransform: 'uppercase' }}>Solicitud Guiada</div>
                                <h3 style={{ margin: '2px 0 0', fontSize: '1.05rem', fontWeight: 700, color: '#1D1D1F' }}>{specialModalTipo}</h3>
                            </div>
                            <button type="button" onClick={() => setSpecialModalTipo('')} style={{ border: 'none', background: '#F5F5F7', width: '30px', height: '30px', borderRadius: '50%', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
                                <X size={15} />
                            </button>
                        </div>
                        <div style={{ padding: '10px 13px', borderRadius: '12px', background: '#EFF6FF', fontSize: '0.76rem', color: '#0C4A6E' }}>
                            Paciente: <strong>{prettyFull(profile.nombre)}</strong> (DNI {profile.dni}) · Cobertura: <strong>{prettyFull(profile.obraSocial || 'A confirmar')}</strong>
                        </div>
                        <div>
                            <label style={{ display: 'block', fontSize: '0.73rem', fontWeight: 600, color: '#6E6E73', marginBottom: '5px' }}>
                                Preferencia horaria
                            </label>
                            <select className="portal-input" value={specialPrefHorario} onChange={(e) => setSpecialPrefHorario(e.target.value)}>
                                <option value="Mañana (8:00 a 13:00 hs)">Mañana (8:00 a 13:00 hs)</option>
                                <option value="Tarde (14:00 a 20:00 hs)">Tarde (14:00 a 20:00 hs)</option>
                                <option value="Indistinto / Primer turno disponible">Indistinto / Primer turno disponible</option>
                            </select>
                        </div>
                        <div>
                            <label style={{ display: 'block', fontSize: '0.73rem', fontWeight: 600, color: '#6E6E73', marginBottom: '5px' }}>
                                Detalle del estudio o indicación médica
                            </label>
                            <textarea
                                className="portal-input"
                                rows={3}
                                value={specialDetalle}
                                onChange={(e) => setSpecialDetalle(e.target.value)}
                                placeholder="Contanos qué práctica necesitás, si ya tenés orden médica o cualquier dato útil..."
                                style={{ resize: 'vertical' }}
                            />
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                            <button type="button" onClick={() => setSpecialModalTipo('')} className="portal-btn-secondary">
                                Cancelar
                            </button>
                            <button type="submit" disabled={sendingSpecial} className="portal-btn-primary">
                                <Send size={14} /> {sendingSpecial ? 'Enviando...' : 'Enviar al Contact Center'}
                            </button>
                        </div>
                    </form>
                </div>
            )}

            {/* Consentimiento Informado Digital Obligatorio (1er ingreso — Ley 25.326 & Res. AAIP 240/2022) */}
            <PortalConsentModal
                account={account}
                onAccepted={(updatedAcc) => {
                    onAccountChange(updatedAcc);
                    showToast('Consentimiento registrado. ¡Bienvenido al Portal del Paciente!');
                }}
                onLogout={() => handleLogout(false)}
            />

            {/* ═══ BARRA INFERIOR MOBILE APP NATIVA ═══ */}
            <nav className="portal-bottom-nav" aria-label="Navegación móvil">
                <button type="button" onClick={() => setActiveTab('inicio')} className={`portal-bottom-btn ${activeTab === 'inicio' ? 'is-active' : ''}`}>
                    <HeartPulse size={20} />
                    <span>Inicio</span>
                </button>
                <button type="button" onClick={() => setActiveTab('turnos')} className={`portal-bottom-btn ${activeTab === 'turnos' ? 'is-active' : ''}`}>
                    <Calendar size={20} />
                    <span>Turnos</span>
                </button>
                <button type="button" onClick={() => setActiveTab('hc')} className={`portal-bottom-btn ${activeTab === 'hc' ? 'is-active' : ''}`}>
                    <FileText size={20} />
                    <span>Historia</span>
                </button>
                <button type="button" onClick={() => setBetoOpen(true)} className="portal-bottom-btn" style={{ color: '#2563EB' }}>
                    <Sparkles size={20} />
                    <span>Beto IA</span>
                </button>
                <button type="button" onClick={() => setActiveTab('medico')} className={`portal-bottom-btn ${activeTab === 'medico' ? 'is-active' : ''}`}>
                    <QrCode size={20} />
                    <span>Médico QR</span>
                </button>
            </nav>

            {/* Drawer Beto del Paciente */}
            <PortalBetoDrawer
                open={betoOpen}
                onClose={() => setBetoOpen(false)}
                activeProfile={profile}
                onAction={handleBetoAction}
            />

            {/* Burbuja flotante y Chat en Vivo con Contact Center ("Hablar con un agente") */}
            <PortalAgentChatDrawer
                activeDni={activeDni}
                profile={profile}
            />

            {/* Visualizador Integrado de Documentos y Estudios PDF */}
            {docViewer && (
                <div
                    onClick={() => setDocViewer(null)}
                    style={{
                        position: 'fixed', inset: 0, zIndex: 1200,
                        background: 'rgba(15, 23, 42, 0.65)', backdropFilter: 'blur(4px)',
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                        padding: '16px',
                    }}
                >
                    <div
                        onClick={(e) => e.stopPropagation()}
                        style={{
                            width: '100%', maxWidth: '920px', height: '88vh',
                            background: '#FFFFFF', borderRadius: '14px',
                            boxShadow: '0 24px 60px rgba(15, 23, 42, 0.35)',
                            display: 'flex', flexDirection: 'column', overflow: 'hidden',
                        }}
                    >
                        {/* Cabecera del Visualizador */}
                        <div style={{
                            background: '#0D3B66', color: '#FFFFFF',
                            padding: '12px 18px', display: 'flex', alignItems: 'center',
                            justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap',
                        }}>
                            <div style={{ minWidth: 0, flex: 1 }}>
                                <div style={{ fontSize: '0.92rem', fontWeight: 800, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                    {docViewer.title}
                                </div>
                                <div style={{ fontSize: '0.72rem', opacity: 0.85, marginTop: '2px' }}>
                                    {docViewer.date ? `${fmtDateAr(docViewer.date)} · ` : ''}{docViewer.fileName}
                                </div>
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
                                {(docViewer.previewHtml || docViewer.isPdf) && (
                                    <button
                                        type="button"
                                        onClick={handlePrintViewerDoc}
                                        style={{
                                            display: 'inline-flex', alignItems: 'center', gap: '6px',
                                            padding: '7px 12px', borderRadius: '8px',
                                            border: '1px solid rgba(255,255,255,0.3)', background: 'rgba(255,255,255,0.12)',
                                            color: '#FFFFFF', fontSize: '0.76rem', fontWeight: 700, cursor: 'pointer',
                                        }}
                                    >
                                        <Printer size={14} /> Imprimir / PDF
                                    </button>
                                )}
                                {docViewer.signedUrl && (
                                    <a
                                        href={docViewer.signedUrl}
                                        download={docViewer.fileName}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        style={{
                                            display: 'inline-flex', alignItems: 'center', gap: '6px',
                                            padding: '7px 13px', borderRadius: '8px',
                                            background: '#10B981', color: '#FFFFFF', textDecoration: 'none',
                                            fontSize: '0.76rem', fontWeight: 800,
                                        }}
                                    >
                                        <Download size={14} /> Descargar
                                    </a>
                                )}
                                <button
                                    type="button"
                                    onClick={() => setDocViewer(null)}
                                    title="Cerrar visualizador"
                                    style={{
                                        width: '32px', height: '32px', borderRadius: '8px',
                                        border: '1px solid rgba(255,255,255,0.28)', background: 'rgba(255,255,255,0.12)',
                                        color: '#FFFFFF', display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                                        cursor: 'pointer',
                                    }}
                                >
                                    <X size={16} />
                                </button>
                            </div>
                        </div>

                        {/* Cuerpo del Visualizador */}
                        <div style={{ flex: 1, overflow: 'auto', background: '#F1F5F9', padding: docViewer.isPdf ? '0' : '20px' }}>
                            {docViewer.isPdf && docViewer.signedUrl ? (
                                <iframe
                                    src={docViewer.signedUrl}
                                    title={docViewer.title}
                                    style={{ width: '100%', height: '100%', border: 'none', background: '#FFFFFF' }}
                                />
                            ) : docViewer.previewHtml ? (
                                <div
                                    style={{
                                        maxWidth: '760px', margin: '0 auto', background: '#FFFFFF',
                                        padding: '28px 34px', borderRadius: '10px',
                                        boxShadow: '0 4px 16px rgba(15, 23, 42, 0.08)',
                                        fontSize: '0.88rem', color: '#0F172A', lineHeight: 1.55,
                                    }}
                                    dangerouslySetInnerHTML={{ __html: docViewer.previewHtml }}
                                />
                            ) : (
                                <div style={{
                                    maxWidth: '520px', margin: '48px auto', textAlign: 'center',
                                    background: '#FFFFFF', padding: '28px', borderRadius: '12px',
                                    border: '1px solid #E2E8F0',
                                }}>
                                    <FileText size={32} color="#0D3B66" style={{ marginBottom: '10px' }} />
                                    <div style={{ fontWeight: 700, color: '#0F172A', marginBottom: '6px' }}>
                                        Vista previa no disponible para este formato
                                    </div>
                                    <div style={{ fontSize: '0.8rem', color: '#64748B', marginBottom: '16px' }}>
                                        Podés descargar el archivo original directamente en tu dispositivo.
                                    </div>
                                    {docViewer.signedUrl && (
                                        <a
                                            href={docViewer.signedUrl}
                                            download={docViewer.fileName}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="portal-btn-primary"
                                            style={{ display: 'inline-flex', textDecoration: 'none' }}
                                        >
                                            <Download size={14} /> Descargar {docViewer.fileName}
                                        </a>
                                    )}
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            )}
        </div>
        </>
    );
}
