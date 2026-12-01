import { GOBERNANZA_PROJECTS_DOSSIER_DATA } from './gobernanzaServiceProjectPdf';
import { RENDICION_GOBIERNO_DATA } from './gobernanzaRendicionGobiernoPdf';

/**
 * Sincronizador Maestro de Contexto en Tiempo Real para Beto IA — Sanatorio Argentino
 *
 * REGLA DE ARQUITECTURA (FUENTE ÚNICA DE VERDAD):
 * - NUNCA inyecta snapshots estáticos/hardcoded de meses pasados (evita desfasajes con los dashboards).
 * - Envía únicamente los contextos reales en vivo que estén montados en pantalla.
 * - Para cualquier sector o período que no esté abierto en pantalla, Beto consulta directamente
 *   Supabase en tiempo real mediante `consultar_metricas_gobernanza` y `consultar_metricas_deudas`
 *   usando exactamente las mismas tablas y fórmulas que cada Dashboard.
 */
export function buildUnifiedBetoContext(activeModule = 'global') {
    if (typeof window === 'undefined') return null;

    const activeTelarSector = window.__telar_active_sector || null;
    const uciCtx = window.__uci_active_context || null;
    const guardiaCtx = window.__guardia_active_context || null;
    const ggoCtx = window.__ggo_active_context || null;
    const quirofanoCtx = window.__quirofano_active_context || null;
    const dxiCtx = window.__dxi_active_context || null;
    const internacionCtx = window.__internacion_active_context || null;
    const hddCtx = window.__hdd_active_context || null;
    const ccsCtx = window.__ccs_active_context || null;
    const chequeoCtx = window.__chequeo_active_context || null;
    const epidemiologiaCtx = window.__epidemiologia_active_context || null;
    const reunionesCtx = window.__reuniones_active_context || null;
    const contactCenterCtx = window.__contact_center_active_context || null;
    const proyectosCtx = window.__gobernanza_proyectos_context || null;
    const deudasCtx = window.__deudas_active_context || null;
    const legacyIndCtx = window.__indicadores_active_context || null;

    const sectorMap = {
        UCI: uciCtx,
        GUARDIA: guardiaCtx,
        GUARDIA_GGO: ggoCtx,
        QUIROFANO: quirofanoCtx,
        DXI: dxiCtx,
        INTERNACION: internacionCtx,
        HOSPITAL_DE_DIA: hddCtx,
        COMPRAS_STOCK: ccsCtx,
        CHEQUEO: chequeoCtx,
        EPIDEMIOLOGIA: epidemiologiaCtx,
        REUNIONES: reunionesCtx
    };

    const pantallaActiva = {
        moduloGeneral: activeModule,
        sectorGobernanzaActivo: activeModule === 'gobernanza_indicadores' ? activeTelarSector : null,
        datosEnPantallaAhoraMismo: null
    };

    if (activeModule === 'gobernanza_indicadores') {
        pantallaActiva.datosEnPantallaAhoraMismo = (activeTelarSector && sectorMap[activeTelarSector]) || legacyIndCtx;
    } else if (activeModule === 'gobernanza') {
        pantallaActiva.datosEnPantallaAhoraMismo = proyectosCtx;
    } else if (activeModule === 'deudas') {
        pantallaActiva.datosEnPantallaAhoraMismo = deudasCtx;
    } else if (activeModule === 'contact_center' || activeModule === 'mensajeria') {
        pantallaActiva.datosEnPantallaAhoraMismo = contactCenterCtx;
    }

    // Solo incluir dashboards realmente sincronizados en vivo (sin datos estancos de meses viejos)
    const dashboardsEnVivoSincronizados = {};
    if (uciCtx) dashboardsEnVivoSincronizados.UCI_CuidadosCriticos = uciCtx;
    if (guardiaCtx) dashboardsEnVivoSincronizados.GuardiaClinica_Internado = guardiaCtx;
    if (ggoCtx) dashboardsEnVivoSincronizados.GuardiaGinecoObstetrica_GGO = ggoCtx;
    if (quirofanoCtx) dashboardsEnVivoSincronizados.QuirofanoCentral_HospitalDeDia = quirofanoCtx;
    if (dxiCtx) dashboardsEnVivoSincronizados.DiagnosticoPorImagenes_DxI = dxiCtx;
    if (internacionCtx) dashboardsEnVivoSincronizados.InternacionGeneral = internacionCtx;
    if (hddCtx) dashboardsEnVivoSincronizados.HospitalDeDia = hddCtx;
    if (ccsCtx) dashboardsEnVivoSincronizados.ComprasConsumoStock = ccsCtx;
    if (chequeoCtx) dashboardsEnVivoSincronizados.ChequeoPreventivo = chequeoCtx;
    if (epidemiologiaCtx) dashboardsEnVivoSincronizados.VigilanciaEpidemiologica_SNVS_C2 = epidemiologiaCtx;
    if (reunionesCtx) dashboardsEnVivoSincronizados.ReunionesYObjetivos = reunionesCtx;
    if (contactCenterCtx) dashboardsEnVivoSincronizados.ContactCenterWhatsApp = contactCenterCtx;
    if (proyectosCtx) dashboardsEnVivoSincronizados.ProyectosGobernanza = proyectosCtx;
    if (deudasCtx) dashboardsEnVivoSincronizados.Deudas_Cobranzas = deudasCtx;

    // Compendio estructural de los Dossiers Oficiales (solo metadatos y reglas SQL, sin cifras congeladas)
    const catalogoServiciosGobernanza = Object.values(GOBERNANZA_PROJECTS_DOSSIER_DATA).map((d) => ({
        key: d.key,
        codigo: d.codigo,
        titulo: d.titulo,
        servicio: d.servicio,
        estado: d.estado,
        resumen: d.resumenCorto
    }));

    return {
        REGLA_PRIORIDAD_ABSOLUTA:
            'FUENTE ÚNICA DE VERDAD: Si el usuario consulta cifras de cualquier sector o período (ej. ecografías/DxI, UCI, Guardia Clínica, Guardia GGO, Quirófano, Internación, Hospital de Día, Compras/Stock, Chequeo, Epidemiología, Reuniones/Objetivos 2027 o Contact Center), llamá SIEMPRE a la tool consultar_metricas_gobernanza con el sector y período/rango exacto para obtener los datos en vivo de Supabase con paridad 1:1. Para Deudas y Cobranzas usá siempre consultar_metricas_deudas. Si pantallaActiva.datosEnPantallaAhoraMismo corresponde al mismo sector y período consultado, verificá coincidencia exacta 1:1.',
        pantallaActiva,
        dashboardsEnVivoSincronizados,
        baseConocimientoGobernanzaDatos: {
            resumenEjecutivo:
                'Programa Institucional de Gobernanza Clínica y de Datos del Sanatorio Argentino (Innovación y Transformación Digital). Arquitectura híbrida SALUS SQL Server -> Sync Server -> Supabase PostgreSQL + Edge Functions IA + Dashboards React/Vite Telar.',
            sectoresConsultablesEnVivo: [
                'DXI', 'UCI', 'GUARDIA', 'GUARDIA_GGO', 'QUIROFANO',
                'INTERNACION', 'HOSPITAL_DE_DIA', 'COMPRAS_STOCK',
                'CHEQUEO', 'EPIDEMIOLOGIA', 'REUNIONES', 'CONTACT_CENTER', 'PROYECTOS'
            ],
            equipoOperativoGobernanza: [
                { integrante: 'Pamela (Jefa de Tecnología y Sistemas - TyS)', rol: 'Relevamiento institucional y entrevistas con los 29 sectores.' },
                { integrante: 'Matías (Analista de Datos)', rol: 'Ingeniería SQL en SALUS, reglas de negocio y vistas analíticas.' },
                { integrante: 'Lucas (Responsable de Innovación y Transformación Digital)', rol: 'Arquitectura, Dashboards Telar, Contact Center y Beto IA.' }
            ],
            catalogoServiciosGobernanza,
            rendicionGobiernoSanJuan: {
                programa: RENDICION_GOBIERNO_DATA?.programa || 'Programa de Fortalecimiento de la Economía del Conocimiento',
                organismo: RENDICION_GOBIERNO_DATA?.organismoContralor || 'Gobierno de San Juan',
                presupuestoTotal: RENDICION_GOBIERNO_DATA?.resumenFinanciero?.totalProyecto || '$ 25.565.000,00 ARS',
                aporteAgenciaANR: RENDICION_GOBIERNO_DATA?.resumenFinanciero?.aporteAgenciaANR || '$ 18.000.000,00 ARS',
                contraparteSanatorio: RENDICION_GOBIERNO_DATA?.resumenFinanciero?.aporteContraparte || '$ 7.565.000,00 ARS'
            }
        }
    };
}
