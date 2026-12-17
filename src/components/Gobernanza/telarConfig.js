/**
 * telarConfig.js — Configuración centralizada de Sectores e Indicadores del Telar
 * Normado para Sanatorio Argentino (Calidad-QOAG)
 */

export const SECTORES_CONFIG = [
    { 
        id: 'UCI', 
        label: 'Cuidados Críticos (UCI)', 
        shortLabel: 'UCI',
        icon: '🏥', 
        camasDefault: 16,
        serviciosSalus: ['UCI', 'TERAPIA INTERMEDIA'],
        descripcion: '16 camas operativas (UTI 8 + Intermedia 8)',
        activo: true
    },
    { 
        id: 'QUIROFANO', 
        label: 'Quirófano Central & Hospital de Día', 
        shortLabel: 'Quirófano',
        icon: '🔪', 
        camasDefault: 0,
        serviciosSalus: ['QUIROFANO', 'HOSPITAL DE DIA'],
        descripcion: '',
        activo: true,
        badge: 'Activo'
    },
    { 
        id: 'INTERNACION_GENERAL', 
        label: 'Internación General', 
        shortLabel: 'Piso',
        icon: '🛏️', 
        camasDefault: 40,
        serviciosSalus: ['INTERNACION GENERAL'],
        descripcion: 'Salas de Internación 2° y 3° Piso',
        activo: false,
        badge: 'Próximamente'
    },
    { 
        id: 'MATERNIDAD_NEO', 
        label: 'Maternidad y Neonatología', 
        shortLabel: 'Maternidad & Neo',
        icon: '👶', 
        camasDefault: 20,
        serviciosSalus: ['NEONATOLOGIA', 'MATERNIDAD'],
        descripcion: 'Área Materno-Infantil y Cuidados Neonatales',
        activo: false,
        badge: 'Próximamente'
    },
    { 
        id: 'GUARDIA', 
        label: 'Guardia y Emergencias', 
        shortLabel: 'Guardia Clínica',
        icon: '🚑', 
        camasDefault: 6,
        serviciosSalus: ['GUARDIA', 'URGENCIAS'],
        descripcion: 'Urgencias Médicas, Triage y Shockroom',
        activo: true
    },
    { 
        id: 'GUARDIA_GGO', 
        label: 'Guardia Gineco-Obstétrica (GGO)', 
        shortLabel: 'Guardia GGO',
        icon: '🤰', 
        camasDefault: 0,
        serviciosSalus: ['GUARDIAS GINECOLOGIA'],
        descripcion: 'Demanda GGO (N1/N2/N3), derivación a Ecografía de Guardia y cuello de botella hacia Quirófano',
        activo: true,
        badge: 'Nuevo'
    },
    { 
        id: 'EPIDEMIOLOGIA', 
        label: 'Vigilancia Epidemiológica (Dr. Romano)', 
        shortLabel: 'Epidemiología',
        icon: '🦠', 
        camasDefault: 0,
        serviciosSalus: ['GUARDIA', 'CONSULTORIOS', 'PEDIATRIA', 'CLINICA'],
        descripcion: 'Planilla C2 y Vigilancia Nacional (Bronquiolitis, ETI, Neumonía, Diarreas, Varicela, ETS)',
        activo: true,
        badge: 'Romano'
    },
    { 
        id: 'DXI', 
        label: 'Diagnóstico por Imágenes (DxI)', 
        shortLabel: 'Imágenes (DxI)',
        icon: '🩻', 
        camasDefault: 0,
        serviciosSalus: ['RADIOLOGIA', 'ECOGRAFIA', 'TOMOGRAFIA', 'MAMOGRAFIA', 'DENSITOMETRIA'],
        descripcion: 'Ecografía, Mamografía, Tomografía (sin contrastes), Radiología y Densitometría Ósea (2022+)',
        activo: true,
        badge: 'Nuevo'
    },
    { 
        id: 'INTERNACION', 
        label: 'Internación (Tablero Integral)', 
        shortLabel: 'Internación',
        icon: '🛏️', 
        camasDefault: 40,
        serviciosSalus: ['INTERNADO', 'NEONATOLOGIA', 'PEDIATRIA', 'UCI', 'TERAPIA INTERMEDIA', 'HOSPITAL DE DIA'],
        descripcion: 'Neonatología, Pediatría (Piso y UTIP), Internado Adultos, Terapia Adultos, Hospital de Día y Matrices de Ocupación (2021+)',
        activo: true,
        badge: 'Nuevo'
    },
    { 
        id: 'COMPRAS_STOCK', 
        label: 'Compras · Consumo · Stock', 
        shortLabel: 'Compras & Stock',
        icon: '📦', 
        camasDefault: 0,
        serviciosSalus: ['COMPRAS', 'FARMACIA', 'QUIROFANO', 'INTERNADO', 'UCI'],
        descripcion: 'Tablero Integrado de Compras, Proveedores, Consumos por Servicio, Cobertura de Stock y Auditoría (2024+)',
        activo: true,
        badge: 'Nuevo'
    },
    {
        id: 'CHEQUEO',
        label: 'Chequeo Preventivo',
        shortLabel: 'Chequeo Preventivo',
        icon: '🩺',
        camasDefault: 0,
        serviciosSalus: ['CHEQUEO'],
        descripcion: 'Circuito Preventivo vs. Informe, Asistencia Interanual 2024–2026, Conversión WA → SALUS, NPS Calidad y Renovación Anual',
        activo: true,
        badge: 'Nuevo'
    },
    {
        id: 'TRAUMATOLOGIA',
        label: 'Traumatología y Ortopedia',
        shortLabel: 'Traumatología',
        icon: '🦴',
        camasDefault: 0,
        serviciosSalus: ['ORTOPEDIA / TRAUMATOLOGIA'],
        descripcion: 'Producción ambulatoria por prestador, franjas horarias, conversión quirúrgica y cadena derivada (RX, TAC, Kinesiología)',
        activo: true,
        badge: 'Nuevo'
    },
    {
        id: 'CARDIOLOGIA',
        label: 'Cardiología y Ecodoppler',
        shortLabel: 'Cardiología',
        icon: '❤️',
        camasDefault: 0,
        serviciosSalus: ['CARDIOLOGIA'],
        descripcion: 'Consultas, ECG consultorio/chequeo, Ecodoppler cardiológico/vascular, Ergometrías, Holter/MAPA, Interconsultas y Hemodinamia',
        activo: true,
        badge: 'Nuevo'
    }
];

export const INDICADORES_CATALOGO = [
    // ─── GRUPO 1: CAPACIDAD Y DOTACIÓN ───
    {
        id: 'kpi_dias_ocupados',
        label: 'Días Camas Ocupados',
        grupo: 'Capacidad y Dotación',
        tipo: 'kpi',
        icon: 'Bed',
        descripcion: 'Total de camas-día naturales ocupadas por pacientes internados en el período.',
        isDefault: true,
    },
    {
        id: 'kpi_dias_disponibles',
        label: 'Días Camas Disponibles',
        grupo: 'Capacidad y Dotación',
        tipo: 'kpi',
        icon: 'Activity',
        descripcion: 'Capacidad teórica máxima instalada (Camas operativas × Días del período).',
        isDefault: true,
    },
    {
        id: 'kpi_porc_ocupacion',
        label: '% de Ocupación',
        grupo: 'Capacidad y Dotación',
        tipo: 'kpi',
        icon: 'Activity',
        descripcion: 'Tasa de ocupación del servicio con semáforo de saturación.',
        isDefault: true,
    },
    {
        id: 'kpi_alos',
        label: 'Promedio de Estancia (ALOS)',
        grupo: 'Estancia y Rotación',
        tipo: 'kpi',
        icon: 'Clock',
        descripcion: 'Días promedio de permanencia por paciente egresado.',
        isDefault: false,
    },

    // ─── GRUPO 2: SEGURIDAD Y RESULTADOS ───
    {
        id: 'kpi_porc_defuncion',
        label: '% de Defunción (Mortalidad Cruda)',
        grupo: 'Seguridad y Calidad',
        tipo: 'kpi',
        icon: 'AlertTriangle',
        descripcion: 'Porcentaje de defunciones sobre el total de pacientes únicos egresados.',
        isDefault: true,
    },
    {
        id: 'chart_motivos_alta',
        label: 'Motivos de Egreso / Alta',
        grupo: 'Seguridad y Calidad',
        tipo: 'donut',
        icon: 'PieChart',
        descripcion: 'Distribución de egresos: Alta Médica, Traslado, Defunción, Voluntaria.',
        isDefault: true,
    },

    // ─── GRUPO 3: DEMANDA Y ESPECIALIDADES ───
    {
        id: 'chart_especialidades',
        label: 'Admisiones por Especialidad',
        grupo: 'Demanda y Especialidades',
        tipo: 'stacked_bar',
        icon: 'BarChart3',
        descripcion: 'Evolución mensual de admisiones segmentada por especialidad tratante.',
        isDefault: true,
    },
    {
        id: 'chart_admisiones_totales',
        label: 'Admisiones Totales por Mes',
        grupo: 'Demanda y Especialidades',
        tipo: 'bar',
        icon: 'BarChart3',
        descripcion: 'Volumen mensual de pacientes ingresados con etiquetas numéricas.',
        isDefault: true,
    },
    {
        id: 'chart_procedencia',
        label: 'Canal de Procedencia',
        grupo: 'Demanda y Especialidades',
        tipo: 'bar_horizontal',
        icon: 'Layers',
        descripcion: 'Origen del ingreso (Urgencias, Quirófano, Derivación Externa, Programado).',
        isDefault: false,
    },
    {
        id: 'chart_clientes',
        label: 'Obras Sociales y Financiadores',
        grupo: 'Demanda y Especialidades',
        tipo: 'bar_horizontal',
        icon: 'Users',
        descripcion: 'Distribución de internaciones por financiador principal.',
        isDefault: false,
    },

    // ─── GRUPO 4: DEMOGRAFÍA Y ESTANCIAS ───
    {
        id: 'chart_sexo_demografia',
        label: 'Distribución de Pacientes por Sexo',
        grupo: 'Demografía y Estancias',
        tipo: 'donut',
        icon: 'PieChart',
        descripcion: 'Distribución demográfica por sexo (% Mujer vs % Hombre) en la unidad de internación.',
        isDefault: true,
    },
    {
        id: 'chart_rango_etario',
        label: 'Distribución por Rango Etario',
        grupo: 'Demografía y Estancias',
        tipo: 'donut',
        icon: 'PieChart',
        descripcion: 'Proporción de pacientes: Pediátrico, Adulto Joven, Adulto, Mayor.',
        isDefault: true,
    },
    {
        id: 'chart_estancias',
        label: 'Categorías de Estancias',
        grupo: 'Demografía y Estancias',
        tipo: 'stacked_bar',
        icon: 'BarChart3',
        descripcion: 'Admisiones según tiempo de permanencia: Corta (1-2d), Media (3-7d), Larga (>7d).',
        isDefault: true,
    },
    {
        id: 'table_admisiones_resumen',
        label: 'Tabla Tabulada de Auditoría',
        grupo: 'Auditoría y Trazabilidad',
        tipo: 'table',
        icon: 'FileText',
        descripcion: 'Grilla de datos detallada de admisiones con buscador y exportación.',
        isDefault: false,
    },

    // ─── GRUPO 5: ESTUDIOS Y PRUEBAS CLÍNICAS (VLISE) ───
    {
        id: 'kpi_intensidad_diagnostica',
        label: 'Intensidad Diagnóstica (Estudios / Cama-Día)',
        grupo: 'Estudios y Pruebas Clínicas',
        tipo: 'kpi',
        icon: 'Activity',
        descripcion: 'Promedio de estudios diagnósticos solicitados por cada día-cama ocupado en la unidad.',
        isDefault: true,
    },
    {
        id: 'chart_produccion_origen',
        label: 'Composición Diagnóstica en UCI',
        grupo: 'Estudios y Pruebas Clínicas',
        tipo: 'donut',
        icon: 'PieChart',
        descripcion: 'Distribución dinámica de estudios solicitados según modalidad (Laboratorio, Diagnóstico por Imágenes, Anatomía Patológica) alineada a los filtros activos.',
        isDefault: true,
    },
    {
        id: 'chart_top_estudios_uci',
        label: 'Top Estudios Clínicos Solicitados',
        grupo: 'Estudios y Pruebas Clínicas',
        tipo: 'bar_horizontal',
        icon: 'Activity',
        descripcion: 'Ranking de los estudios más solicitados (Hemograma, Gases en sangre, Ionograma, Ecografías, TAC, etc.).',
        isDefault: true,
    },
    {
        id: 'chart_estudios_por_box',
        label: 'Distribución de Estudios por Box / Cama',
        grupo: 'Estudios y Pruebas Clínicas',
        tipo: 'bar',
        icon: 'Bed',
        descripcion: 'Demanda de estudios diagnósticos desagregada por Box de Terapia Intensiva y Unidades de Terapia Intermedia.',
        isDefault: true,
    },
    {
        id: 'chart_solicitantes_uci',
        label: 'Médicos Solicitantes Más Activos',
        grupo: 'Estudios y Pruebas Clínicas',
        tipo: 'bar_horizontal',
        icon: 'Users',
        descripcion: 'Profesionales médicos con mayor volumen de solicitudes de estudios clínicos.',
        isDefault: false,
    },
    {
        id: 'table_peticiones_detalle',
        label: 'Auditoría de Peticiones y Pruebas',
        grupo: 'Estudios y Pruebas Clínicas',
        tipo: 'table',
        icon: 'FileText',
        descripcion: 'Trazabilidad detallada de peticiones por paciente, fecha, estudio, modalidad, habitación y solicitante.',
        isDefault: false,
    }
];

export const DEFAULT_ACTIVE_INDICATOR_IDS = INDICADORES_CATALOGO
    .filter(i => i.isDefault)
    .map(i => i.id);

// ─── CATÁLOGO DE INDICADORES DE GUARDIA CLÍNICA (SALUS) ───
export const INDICADORES_GUARDIA_CATALOGO = [
    {
        id: 'guardia_conversion_cirugia',
        label: 'Tasa de Conversión a Cirugía',
        grupo: 'Resolutividad y Quirófano',
        tipo: 'kpi',
        icon: 'Activity',
        descripcion: 'Porcentaje de pacientes asistidos en Guardia que ingresan a Quirófano dentro de las 24 hs.',
        benchmark: '8% - 12%',
        origen: 'VLISE_Visitas cruzada con TABLEAU_Admisiones por NHC'
    },
    {
        id: 'guardia_tiempos_espera',
        label: 'Tiempos de Espera (Triage y Médico)',
        grupo: 'Oportunidad y Acceso',
        tipo: 'kpi',
        icon: 'Clock',
        descripcion: 'Minutos promedio desde el ingreso hasta la atención médica efectiva y permanencia total.',
        benchmark: '< 30 min (Atención)',
        origen: 'VLISE_Visitas (Marcas de Fecha Entrada Real, Fecha Hora Entrada, Fecha Salida Real)'
    },
    {
        id: 'guardia_cobertura_triage',
        label: 'Cobertura y Clasificación de Triage',
        grupo: 'Oportunidad y Acceso',
        tipo: 'kpi',
        icon: 'CheckCircle',
        descripcion: 'Porcentaje de pacientes con nivel de severidad asignado formalmente (N1 a N3).',
        benchmark: '> 95%',
        origen: 'VLISE_Visitas ([Tipo Visita] N1, N2, N3)'
    },
    {
        id: 'guardia_reconsulta_72h',
        label: 'Tasa de Reconsulta (72 hs)',
        grupo: 'Seguridad y Calidad Clínica',
        tipo: 'kpi',
        icon: 'RotateCcw',
        descripcion: 'Porcentaje de pacientes que retornan a la Guardia dentro de las 72 hs por el mismo episodio.',
        benchmark: '< 7%',
        origen: 'VLISE_Visitas (Autocruce temporal por NHC)'
    },
    {
        id: 'guardia_reinternacion_72h',
        label: 'Tasa de Reinternación Temprana (72 hs)',
        grupo: 'Seguridad y Calidad Clínica',
        tipo: 'kpi',
        icon: 'AlertTriangle',
        descripcion: 'Pacientes dados de alta de internación clínica que reingresan antes de las 72 horas.',
        benchmark: '< 5%',
        origen: 'TABLEAU_Admisiones (Procedencia Urgencias, Especialidad CLINICO)'
    },
    {
        id: 'guardia_volumen_imagenes',
        label: 'Volumen de TAC y Rx Solicitadas',
        grupo: 'Apoyo Diagnóstico',
        tipo: 'kpi',
        icon: 'Layers',
        descripcion: 'Intensidad diagnóstica de imágenes: total de estudios TAC y Rx y tasa cada 100 consultas.',
        benchmark: '25 - 35 / 100 consult.',
        origen: 'VLISE_PeticionesPruebasRadiologia vinculada a consultas de Guardia'
    },
    {
        id: 'guardia_destinos_post',
        label: 'Distribución de Destinos Post-Guardia',
        grupo: 'Gestión de Pacientes',
        tipo: 'donut',
        icon: 'PieChart',
        descripcion: 'Distribución de egresos: Domicilio, Piso de Internación, Terapia, Quirófano o Derivación.',
        benchmark: 'Trazabilidad 100%',
        origen: 'VLISE_Visitas cruzada con TABLEAU_Admisiones'
    },
    {
        id: 'guardia_demografia_sexo',
        label: 'Distribución Demográfica por Sexo',
        grupo: 'Gestión de Pacientes',
        tipo: 'donut',
        icon: 'PieChart',
        descripcion: 'Distribución de pacientes asistidos en Guardia por sexo (% Mujeres vs % Hombres).',
        benchmark: 'Demografía Institucional',
        origen: 'VLISE_Visitas cruzada con FE_Entidades por NHC'
    },
    {
        id: 'guardia_estada_clinica',
        label: 'Promedio de Días de Estada Clínica',
        grupo: 'Gestión de Camas',
        tipo: 'kpi',
        icon: 'Bed',
        descripcion: 'Días promedio de internación para pacientes derivados desde Urgencias a sala general clínica.',
        benchmark: '1.5 - 2.5 días',
        origen: 'TABLEAU_Admisiones (Especialidad CLINICO, campo Dias)'
    },
    {
        id: 'guardia_adherencia_epicrisis',
        label: 'Tasa de Adherencia a Epicrisis',
        grupo: 'Auditoría y Normativa',
        tipo: 'kpi',
        icon: 'FileText',
        descripcion: 'Porcentaje de pacientes egresados con Protocolo 382 (Epicrisis Médica) completado en SALUS.',
        benchmark: '100% obligatorio',
        origen: 'TABLEAU_Admisiones y PR RespuestasProtocolo (Protocolo 382)'
    },
    {
        id: 'guardia_articulacion_quirofano',
        label: 'Centro Quirúrgico: Quirófano & HdD',
        grupo: 'Articulación Quirúrgica',
        tipo: 'kpi',
        icon: 'Scissors',
        descripcion: 'Articulación directa Guardia - Quirófano: conversión a cirugía, cirugías de urgencia, ocupación de salas (Quirófanos 1 a 6 + Quirófano 7 / HdD) y trazabilidad.',
        benchmark: 'Resolutividad Integral',
        origen: 'SALUS: VLISE_Visitas, TABLEAU_Cirugias, ProtocolosQuirurgicos y SalasQuirurgicas'
    }
];

export const DEFAULT_ACTIVE_GUARDIA_IDS = INDICADORES_GUARDIA_CATALOGO.map(i => i.id);

// ─── CATÁLOGO DE INDICADORES DE CENTRO QUIRÚRGICO (QUIRÓFANO CENTRAL & HOSPITAL DE DÍA) ───
export const INDICADORES_QUIROFANO_CATALOGO = [
    {
        id: 'quirofano_hospital_de_dia_actividad',
        label: 'Hospital de Día: Quirúrgico vs Hierro',
        grupo: 'Capacidad y Ocupación',
        tipo: 'grafico',
        icon: 'Sun',
        descripcion: 'Segregación en QUIRÓFANOS HdD: Procedimientos Quirúrgicos (Qx 5 / 6) vs Pases de Hierro (Hemoterapia).',
        benchmark: 'Separación 100% trazable',
        origen: 'SALUS: VLISE_Visitas (Grupo Agenda QUIRÓFANOS HdD)',
        isDefault: true
    },
    {
        id: 'quirofano_ocupacion_salas',
        label: 'Ocupación por Sala & HdD (Qx 1 a 7)',
        grupo: 'Capacidad y Ocupación',
        tipo: 'grafico',
        icon: 'Scissors',
        descripcion: 'Distribución de horas efectivas y porcentaje de ocupación en Quirófanos 1 a 6 + Quirófano 7 (HdD) y Sala de Partos.',
        benchmark: '> 75% Quirófanos Centrales | > 60% HdD',
        origen: 'TABLEAU_Cirugias y SalasQuirurgicas'
    },
    {
        id: 'quirofano_tasa_suspension',
        label: 'Tasa de Suspensión Global & Oportunidad',
        grupo: 'Calidad y Oportunidad',
        tipo: 'kpi',
        icon: 'AlertTriangle',
        descripcion: 'Porcentaje global de turnos quirúrgicos suspendidos y tasa de cancelaciones anticipadas (>24 hs) vs en el día (<24 hs).',
        benchmark: '< 5.0% global',
        origen: 'TurnosQuirurgicos y ProtocolosQuirurgicos'
    },
    {
        id: 'quirofano_ranking_cirujanos',
        label: 'Rendimiento y Producción de Cirujanos',
        grupo: 'Gestión Médica',
        tipo: 'table',
        icon: 'Users',
        descripcion: 'Trazabilidad nominal de cirugías programadas, realizadas, suspendidas y tasa individual de suspensión por profesional.',
        benchmark: 'Tasa suspensión individual < 5.0%',
        origen: 'TABLEAU_Cirugias y ProtocolosQuirurgicos agrupados por IdMedicoCirujano'
    },
    {
        id: 'quirofano_especialidades',
        label: 'Distribución por Especialidad Quirúrgica',
        grupo: 'Demanda Asistencial',
        tipo: 'grafico',
        icon: 'Activity',
        descripcion: 'Peso relativo de cada especialidad quirúrgica (Cirugía General, Ginecología, Obstetricia, Gastroenterología, etc.).',
        benchmark: 'Equilibrio de cajas e instrumental',
        origen: 'ProtocolosQuirurgicos cruzada con Especialidades'
    },
    {
        id: 'quirofano_obras_sociales',
        label: 'Distribución por Financiador / Mutua',
        grupo: 'Gestión Administrativa',
        tipo: 'grafico',
        icon: 'Building2',
        descripcion: 'Concentración de la actividad quirúrgica según obra social o prepaga (OSP ~41.6%, OSDE ~12.8%, Particulares, etc.).',
        benchmark: '100% fojas conciliadas',
        origen: 'TABLEAU_Cirugias y VIS_Pacientes'
    },
    {
        id: 'quirofano_demografia_piramide',
        label: 'Pirámide Demográfica y Grupos Etarios',
        grupo: 'Demografía Quirúrgica',
        tipo: 'grafico',
        icon: 'Users',
        descripcion: 'Estructura por decenios de edad. Identifica la concentración en edad fértil (20-40 años ~50.3%) y gerontológica.',
        benchmark: 'Planificación de anestesia y neonatología',
        origen: 'Pacientes cruzada con ProtocolosQuirurgicos'
    },
    {
        id: 'quirofano_urgencias_electivas',
        label: 'Urgencias vs Electivas (Articulación Guardia)',
        grupo: 'Articulación Quirúrgica',
        tipo: 'kpi',
        icon: 'AlertCircle',
        descripcion: 'Proporción de cirugías no programadas derivadas de Guardia en ≤ 48 hs versus cirugías programadas en agenda.',
        benchmark: '8% - 12% Urgencias',
        origen: 'ProtocolosQuirurgicos (EsUrgencia=1) y VLISE_Visitas'
    },
    {
        id: 'quirofano_causales_suspension',
        label: 'Matriz Oficial de Suspensiones (1..13)',
        grupo: 'Calidad y Oportunidad',
        tipo: 'grafico',
        icon: 'AlertTriangle',
        descripcion: 'Auditoría de las 13 causales tipificadas: falta de autorización por obra social, causa médica, reprogramación, etc.',
        benchmark: 'Obra Social < 10% de suspensiones',
        origen: 'TurnosQuirurgicos y MotivosSuspension'
    },
    {
        id: 'quirofano_bloques_medicos',
        label: 'Eficiencia de Bloques (Regla a 7 Días)',
        grupo: 'Gestión de Quirófanos',
        tipo: 'kpi',
        icon: 'Clock',
        descripcion: 'Ocupación de horas asignadas por médico/servicio, horas ociosas y control de apertura a demanda 7 días antes.',
        benchmark: 'Eficiencia de Bloque > 80%',
        origen: 'BloquesQuirurgicos y TurnosQuirurgicos'
    },
    {
        id: 'quirofano_equipos_apoyo',
        label: 'Productividad de Equipos de Apoyo',
        grupo: 'Equipos Quirúrgicos',
        tipo: 'table',
        icon: 'UserCheck',
        descripcion: 'Participación y horas en quirófano de Circulantes, Técnicos de Anestesia, Anestesiólogos e Instrumentadores.',
        benchmark: 'Seguridad y rotación equitativa',
        origen: 'PartesQuirurgicos y ProtocolosQuirurgicos'
    },
    {
        id: 'quirofano_interanual_crecimiento',
        label: 'Evolución Interanual (2022 - 2026)',
        grupo: 'Tendencias Históricas',
        tipo: 'grafico',
        icon: 'TrendingUp',
        descripcion: 'Serie histórica de cirugías realizadas mes a mes y tasa de absorción ambulatoria en Hospital de Día.',
        benchmark: 'Crecimiento > 5% anual',
        origen: 'ProtocolosQuirurgicos históricos (2022-2026)'
    },
    {
        id: 'quirofano_hemoterapia_soporte',
        label: 'Hemoterapia y Soporte Transfusional',
        grupo: 'Seguridad Quirúrgica',
        tipo: 'kpi',
        icon: 'Droplets',
        descripcion: 'Unidades de glóbulos rojos, plasma y plaquetas requeridas en cirugías complejas y shockroom.',
        benchmark: 'Disponibilidad 100% sin diferimiento',
        origen: 'TransfusionesQuirurgicas y ProtocolosQuirurgicos'
    }
];

export const DEFAULT_ACTIVE_QUIROFANO_IDS = INDICADORES_QUIROFANO_CATALOGO.map(i => i.id);

// ─── CATÁLOGO DE INDICADORES DE VIGILANCIA EPIDEMIOLÓGICA (PEDIDO DR. ROMANO) ───
export const INDICADORES_EPIDEMIOLOGIA_CATALOGO = [
    {
        id: 'epi_bronquiolitis',
        label: 'Bronquiolitis Aguda (< 2 Años)',
        grupo: 'Patologías Respiratorias Pediátricas',
        tipo: 'kpi',
        icon: 'Baby',
        descripcion: 'Casos nominales de bronquiolitis (CIE-10 J21, J21.0, J21.9) en lactantes menores a 24 meses.',
        benchmark: 'Notificación C2 Vigilancia VRS',
        origen: 'TABLEAU_Diagnosticos y motivo consulta cruzada con VLISE_DatosPaciente (FechaNacimiento)'
    },
    {
        id: 'epi_eti_neumonia',
        label: 'Infecciones Respiratorias: ETI y Neumonía',
        grupo: 'Infecciones Respiratorias Agudas',
        tipo: 'kpi',
        icon: 'Activity',
        descripcion: 'Enfermedad Tipo Influenza (J10, J11, J09) y Neumonías (J12 a J18) con discriminación pediátricos (<15a) y adultos.',
        benchmark: 'Canal Endémico Semanal SNVS',
        origen: 'TABLEAU_Diagnosticos y motivo consulta (Diagnósticos CIE-10 Respiratorios)'
    },
    {
        id: 'epi_diarreas',
        label: 'Gastroenteritis y Diarreas Agudas',
        grupo: 'Patologías Gastroentéricas',
        tipo: 'kpi',
        icon: 'Bug',
        descripcion: 'Episodios de diarrea aguda e infecciosa (CIE-10 A09, A08, K52) discriminados por lactantes, niños y adultos.',
        benchmark: 'Alerta Temprana de Brotes',
        origen: 'TABLEAU_Diagnosticos y motivo consulta'
    },
    {
        id: 'epi_varicela',
        label: 'Vigilancia de Varicela (Inmunoprevenible)',
        grupo: 'Enfermedades Inmunoprevenibles',
        tipo: 'kpi',
        icon: 'ShieldAlert',
        descripcion: 'Casos confirmados de varicela (CIE-10 B01). Enfermedad de notificación obligatoria inmediata.',
        benchmark: 'Tasa 100% de Notificación',
        origen: 'TABLEAU_Diagnosticos y motivo consulta (CIE-10 B01)'
    },
    {
        id: 'epi_ets',
        label: 'Enfermedades de Transmisión Sexual (ETS/ITS)',
        grupo: 'Salud Sexual y Reproductiva',
        tipo: 'kpi',
        icon: 'Shield',
        descripcion: 'Diagnósticos de Sífilis (A50-A53), Gonorrea (A54), Clamidia (A56), Herpes genital (A60), HPV y VIH.',
        benchmark: 'Ficha Epidemiológica Específica',
        origen: 'TABLEAU_Diagnosticos y motivo consulta (CIE-10 A50 a A64)'
    }
];

export const DEFAULT_ACTIVE_EPIDEMIOLOGIA_IDS = INDICADORES_EPIDEMIOLOGIA_CATALOGO.map(i => i.id);

// ─── CATÁLOGO DE INDICADORES DE DIAGNÓSTICO POR IMÁGENES (DXI - 2022 EN ADELANTE) ───
export const INDICADORES_DXI_CATALOGO = [
    {
        id: 'dxi_volumen_total',
        label: 'Producción Total de Imágenes',
        grupo: 'Volumen y Capacidad',
        tipo: 'kpi',
        icon: 'Layers',
        descripcion: 'Total de estudios realizados en el período histórico (ECO, RX, MAM, TC sin contrastes, DE).',
        benchmark: 'Demanda asistencial global',
        origen: 'VLIS_PeticionesPruebas_ARGENTINA'
    },
    {
        id: 'dxi_modalidades',
        label: 'Distribución por Modalidad',
        grupo: 'Modalidades Diagnósticas',
        tipo: 'donut',
        icon: 'PieChart',
        descripcion: 'Segmentación porcentual por Ecografía, Radiología, Mamografía, Tomografía y Densitometría Ósea.',
        benchmark: 'Mix de estudios diagnósticos',
        origen: 'VLIS_PeticionesPruebas_ARGENTINA'
    },
    {
        id: 'dxi_agendas',
        label: 'Producción por Agenda Específica',
        grupo: 'Gestión de Agendas',
        tipo: 'bar',
        icon: 'Calendar',
        descripcion: 'Volumen nominal discriminado por cada Tipo de Visita / Agenda de turnos.',
        benchmark: 'Utilización de agenda',
        origen: 'VLIS_PeticionesPruebas_ARGENTINA ([Tipo Visita])'
    },
    {
        id: 'dxi_ambito',
        label: 'Diferenciación Ambulatorio vs Hospitalización',
        grupo: 'Ámbito Asistencial',
        tipo: 'donut',
        icon: 'Building2',
        descripcion: 'Relación entre pacientes de consulta ambulatoria vs internados en hospitalización.',
        benchmark: 'Composición de demanda ambulatoria/internados',
        origen: 'VLIS_PeticionesPruebas_ARGENTINA (Origen / Asistencia)'
    },
    {
        id: 'dxi_prestadores_realizan',
        label: 'Prestadores que la Realizan',
        grupo: 'Cuerpo Profesional',
        tipo: 'table',
        icon: 'UserCheck',
        descripcion: 'Médicos especialistas y técnicos responsables de la ejecución del estudio.',
        benchmark: 'Productividad por profesional',
        origen: 'VLIS_PeticionesPruebas_ARGENTINA (Responsable)'
    },
    {
        id: 'dxi_prestadores_solicitan',
        label: 'Prestadores que la Solicitan',
        grupo: 'Demanda Médica y Derivación',
        tipo: 'table',
        icon: 'UserPlus',
        descripcion: 'Médicos derivadores institucionales y externos que prescriben la práctica.',
        benchmark: 'Prescripción y derivación clínica',
        origen: 'VLIS_PeticionesPruebas_ARGENTINA (Solicitante)'
    },
    {
        id: 'dxi_prestadores_informan',
        label: 'Prestadores que Informan y Tasa de Firma',
        grupo: 'Informes Médicos',
        tipo: 'table',
        icon: 'FileCheck2',
        descripcion: 'Profesionales firmantes del informe diagnóstico y % de estudios informados vs pendientes.',
        benchmark: 'Oportunidad de entrega de informes',
        origen: 'VLIS_PeticionesPruebas_ARGENTINA ([Fecha Informado] / Responsable)'
    },
    {
        id: 'dxi_obras_sociales',
        label: 'Obras Sociales y Financiadores',
        grupo: 'Financiadores',
        tipo: 'bar_horizontal',
        icon: 'CreditCard',
        descripcion: 'Ranking de cobertura: OSP, Swiss Medical, PAMI, OSDE, Particular y convenios.',
        benchmark: 'Concentración de cartera financiadora',
        origen: 'VLIS_PeticionesPruebas_ARGENTINA (Cliente)'
    },
    {
        id: 'dxi_centros',
        label: 'Centros y Sedes de Atención',
        grupo: 'Infraestructura',
        tipo: 'bar',
        icon: 'MapPin',
        descripcion: 'Distribución física del volumen por sede (Santa Fe, San Luis Sur, Sede Central, Quirófano).',
        benchmark: 'Capacidad por sede física',
        origen: 'VLIS_PeticionesPruebas_ARGENTINA (VIS_Centro)'
    }
];

export const DEFAULT_ACTIVE_DXI_IDS = INDICADORES_DXI_CATALOGO.map(i => i.id);



