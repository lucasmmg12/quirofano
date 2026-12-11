import { useState, useEffect } from 'react';
import { getPortalToken, portalAuthApi, setPortalToken } from './services/portalClient';
import PortalLoginView from './components/PortalLoginView';
import PortalDashboard from './components/PortalDashboard';
import DoctorClinicalBrief from './components/DoctorClinicalBrief';

/**
 * PortalPacienteApp — Entrypoint único y 100% extraíble del Portal del Paciente.
 * Rutas soportadas:
 *   - /portal                  -> Login OTP WhatsApp / Dashboard del Paciente
 *   - /portal/medico/:token    -> Modo Médico (Ficha Clínica en 10 segundos por QR temporal)
 */
export default function PortalPacienteApp() {
    const pathname = typeof window !== 'undefined' ? window.location.pathname : '/portal';
    const doctorMatch = pathname.match(/^\/portal\/medico\/([^/?#]+)/i);

    const [checkingSession, setCheckingSession] = useState(!doctorMatch);
    const [account, setAccount] = useState(null);
    const [familyLinks, setFamilyLinks] = useState([]);

    useEffect(() => {
        if (doctorMatch) return;
        const token = getPortalToken();
        if (!token) {
            setCheckingSession(false);
            return;
        }
        portalAuthApi.me()
            .then((res) => {
                setAccount(res.account);
                setFamilyLinks(res.familyLinks || []);
            })
            .catch(() => {
                setPortalToken('');
                setAccount(null);
            })
            .finally(() => setCheckingSession(false));
    }, [doctorMatch]);

    // Vista Modo Médico por QR efímero (sin requerir login del paciente)
    if (doctorMatch && doctorMatch[1]) {
        return <DoctorClinicalBrief shareToken={decodeURIComponent(doctorMatch[1])} />;
    }

    if (checkingSession) {
        return (
            <div style={{
                minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center',
                background: '#F8FAFC', color: '#0D3B66', fontWeight: 700, fontFamily: "'Inter', sans-serif",
            }}>
                Verificando sesión segura...
            </div>
        );
    }

    if (!account) {
        return (
            <PortalLoginView
                onAuthenticated={({ account: acc, familyLinks: links }) => {
                    setAccount(acc);
                    setFamilyLinks(links || []);
                }}
            />
        );
    }

    return (
        <PortalDashboard
            account={account}
            familyLinks={familyLinks}
            onAccountChange={setAccount}
            onFamilyChange={setFamilyLinks}
            onLoggedOut={() => {
                setAccount(null);
                setFamilyLinks([]);
            }}
        />
    );
}
