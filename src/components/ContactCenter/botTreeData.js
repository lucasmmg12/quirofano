/**
 * botTreeData.js
 * Catálogo oficial y 100% sincronizado con `supabase/functions/whatsapp-webhook/index.ts`.
 * Cada nodo en `LIVE_BOT_FLOW_NODES` corresponde a una clave real en
 * `app_config.contact_center_bot_overrides` que el bot de WhatsApp lee en vivo (caché 15s).
 */

export const LIVE_BOT_FLOW_GROUPS = [
    { id: 'menu', label: 'Menú y Navegación' },
    { id: 'estudios', label: 'Guardias, Estudios e Informes' },
    { id: 'programas', label: 'Programas Preventivos' }
];

export const LIVE_BOT_FLOW_NODES = [
    {
        key: 'menu_principal',
        group: 'menu',
        order: 1,
        badge: 'Inicio',
        title: 'Saludo Inicial y Menú Principal',
        trigger: 'Saludo inicial ("Hola", "Buen día"), "Menú", "Atrás" o reapertura tras inactividad',
        action: 'Despliega las 5 opciones oficiales del Sanatorio. Soporta la variable {nombre}.',
        variables: ['{nombre}'],
        testMessage: 'Hola',
        defaultText: `¡Hola{nombre}! 🏥 Te damos la bienvenida a *Sanatorio Argentino*.

¿En qué podemos ayudarte hoy? Por favor seleccioná una opción:

1️⃣ *Solicitar un nuevo turno médico* 🩺
2️⃣ *Consultar mi próximo turno o visita agendada* 📅
3️⃣ *Autorizaciones y órdenes médicas* 📋
4️⃣ *Guardia médica 24 horas y urgencias* 🚨
5️⃣ *Más información* ℹ️ _(laboratorio, radiografías, otras consultas o hablar con un agente)_

Podés responder con el número (*1*, *2*, *3*, *4* o *5*) o escribirnos tu consulta.
💡 _Si en cualquier momento deseás volver, escribí *"Menú"* o *"Atrás"*._`
    },
    {
        key: 'menu_mas_info',
        group: 'menu',
        order: 2,
        badge: 'Opción 5',
        title: 'Submenú: Más Información',
        trigger: 'Paciente elige "5" en el menú principal o escribe "Más información"',
        action: 'Muestra accesos a Laboratorio, Radiografías o derivación a agente humano.',
        variables: [],
        testMessage: '5',
        defaultText: `ℹ️ *Más información*

¿Sobre qué te gustaría saber? Seleccioná una opción:

1️⃣ *Laboratorio* (análisis, extracciones, preparación, resultados) 🩸
2️⃣ *Radiografías / Rayos X* 🩻
3️⃣ *Hablar con un agente* 👤 _(Lun a Vie 7:30 a 21 hs, Sáb 8 a 12 hs)_

También podés escribirnos directamente tu consulta.
🔙 *Volver:* Escribí *"Menú"* o *"Atrás"*`
    },
    {
        key: 'pie_resolucion',
        group: 'menu',
        order: 3,
        badge: 'Cierre',
        title: 'Pie de Cierre en Respuestas Informativas',
        trigger: 'Se adjunta automáticamente al final de respuestas informativas (Guardia, RX, Informes, Chequeo)',
        action: 'Permite al paciente cerrar la consulta con "1" o pedir agente humano con "2".',
        variables: [],
        testMessage: 'Guardia',
        defaultText: `¿Pudimos ayudarte con tu consulta?
1️⃣ *Sí, todo claro* (Finalizar consulta) ✅
2️⃣ *Necesito hablar con un agente* 👤

💡 _Podés responder con *1*, *2* o escribir *"Menú"* para volver al inicio._`
    },
    {
        key: 'fuera_horario',
        group: 'menu',
        order: 4,
        badge: 'Horario',
        title: 'Aviso Fuera de Horario de Atención',
        trigger: 'Cuando el paciente solicita derivación fuera del horario (Lun–Vie 7:30–21hs, Sáb 8–12hs)',
        action: 'Informa horarios de atención, enlace de Turnos Online 24hs y Guardia Sede 01.',
        variables: [],
        testMessage: 'Quiero hablar con un agente',
        defaultText: `🕒 *Fuera de horario de atención:*
Nuestro horario de Contact Center es de Lunes a Viernes de 7:30 a 21:00 hs y Sábados de 8:00 a 12:00 hs.
Tu mensaje quedó registrado y un agente te responderá al inicio del próximo día hábil.

📲 *Gestión de Turnos Online 24 hs:*
Recordá que también podés autogestionar tu turno médico desde la página web del Sanatorio:
👉 https://www.sanatorioargentino.com.ar/turnos-online.html

🚨 *Guardias 24 hs:* Sede 01 (San Luis 432 Oeste) activa para urgencias.`
    },
    {
        key: 'guardia_24hs',
        group: 'estudios',
        order: 5,
        badge: 'Opción 4',
        title: 'Guardia Médica 24 Horas y Urgencias',
        trigger: 'Paciente elige "4", o consulta por "Guardia", "Urgencia", "Emergencia"',
        action: 'Informa ubicación Sede 01 y especialidades activas y pasivas de guardia.',
        variables: [],
        testMessage: '4',
        defaultText: `🚨 *Guardias Médicas las 24 Horas — Sanatorio Argentino*

Contamos con un servicio permanente de guardia médica activa las 24 horas, todos los días del año, por orden de llegada con triage de urgencia en nuestra *SEDE 01*:

📍 *Lugar de atención:* San Luis 432 Oeste, Capital, San Juan.

🩺 *Especialidades disponibles de guardia:*
• *Clínica Médica Adultos*
• *Pediatría*
• *Ginecología y Obstetricia*
• *Cardiología*
• *Traumatología* (Guardia pasiva especializada)
• *Cirugía General* (Guardia pasiva especializada)
• *Urología* (Guardia pasiva especializada)

🌐 Para más información institucional podés ingresar a:
👉 https://www.sanatorioargentino.com.ar/`
    },
    {
        key: 'radiografias_rx',
        group: 'estudios',
        order: 6,
        badge: 'DxI',
        title: 'Radiografías / Rayos X (Guardia Pasiva)',
        trigger: 'Opción 2 en "Más info", o mensajes con "Radiografía", "Rayos X", "RX", "Placa"',
        action: 'Indica atención sin turno previo por orden de llegada en Sede 1, 1° Piso. Soporta {nombre}.',
        variables: ['{nombre}'],
        testMessage: 'Necesito hacerme una radiografía',
        defaultText: `¡Hola{nombre}! 🩻 Para realizarte una *Radiografía (Rayos X / RX)* no necesitás solicitar turno previo ni autorizar con anticipación por chat:

📍 *Lugar:* Sede 1 — Calle San Luis 432 Oeste (Primer Piso).
⏰ *Horarios de Guardia Pasiva (por orden de llegada):*
• Lunes a viernes de 8:00 a 20:00 hs.
• Sábados de 8:00 a 12:00 hs.

📋 *Requisitos:*
• Concurrir con el *pedido médico* prescripto.
• *La autorización se gestiona directamente en el momento* al ingresar.

¡Te esperamos directamente en los días y horarios indicados! 🏥`
    },
    {
        key: 'informes_laboratorio',
        group: 'estudios',
        order: 7,
        badge: 'Laboratorio',
        title: 'Resultados de Laboratorio (Portal Web GLIMS)',
        trigger: '"Resultados de laboratorio", "Análisis clínicos", "Descargar laboratorio"',
        action: 'Brinda enlace directo al portal web GLIMS y aclaración de prácticas confidenciales.',
        variables: [],
        testMessage: 'Quiero ver mis resultados de laboratorio',
        defaultText: `🔬 *Consulta de Resultados de Laboratorio*

Para consultar los resultados de tus análisis clínicos de laboratorio:

🔑 *Acceso Web:*
Al momento de la extracción, el laboratorio te entrega tu *usuario y contraseña*. Esta clave es permanente y no es necesario gestionarla cada vez que concurras.

👉 *Ingresá a consultar tus resultados aquí:*
http://6430052dd12b.sn.myname.net:8082/glymsweb?tipo_u=4

⚠️ *Prácticas confidenciales:* Aquellos estudios que requieran estricta confidencialidad médica no se publican por web y deben ser retirados personalmente en el laboratorio.

🌐 Para más información sobre el Sanatorio visitá:
👉 https://www.sanatorioargentino.com.ar/`
    },
    {
        key: 'informes_imagenes',
        group: 'estudios',
        order: 8,
        badge: 'Imágenes',
        title: 'Informes de Diagnóstico por Imágenes (Portal ITS)',
        trigger: '"Informes de imágenes", "Resultados de ecografía/tomografía/resonancia"',
        action: 'Brinda acceso al Portal de Pacientes ITS con DNI y contraseña.',
        variables: [],
        testMessage: 'Dónde descargo el informe de mi tomografía',
        defaultText: `🖼️ *Portal de Diagnóstico por Imágenes*

Para consultar y descargar tus estudios de imágenes (radiografías, ecografías, tomografías, resonancias, mamografías):

👉 *Portal de Pacientes ITS - Diagnóstico por Imágenes:*
https://imagenes.itsanarg.com.ar/patientportal/index.php

Podés acceder con tu número de DNI y la contraseña provista al momento de realizar la práctica médica.

🌐 Para conocer sedes y servicios podés ingresar a:
👉 https://www.sanatorioargentino.com.ar/`
    },
    {
        key: 'informes_biopsia_pap',
        group: 'estudios',
        order: 9,
        badge: 'Patología',
        title: 'Citología (PAP) y Biopsias',
        trigger: '"Resultado de PAP", "Citología", "Retirar biopsia"',
        action: 'Diferencia retiro según médico interno (Historia Clínica Digital) o externo.',
        variables: [],
        testMessage: 'Cómo retiro el resultado de un PAP',
        defaultText: `📄 *Entrega de Resultados de Citología (PAP) y Biopsias*

Por favor tené en cuenta las siguientes indicaciones institucionales:

👨‍⚕️ *Si tu médico atiende en Consultorios del Sanatorio:*
• NO es necesario retirar el informe en papel: queda registrado en tu *Historia Clínica Digital* y el profesional te indicará el resultado en tu próxima consulta médica.

🏢 *Si tu médico es externo (no atiende en consultorios de Sanatorio Argentino):*
• *Biopsias:* Se retiran personalmente en Administración (Sede 02: San Luis 433 Oeste, 1° Piso).
• *Citología (PAP):* Podés solicitar tu informe por WhatsApp en el siguiente link:
👉 https://wa.me/5492644552540?text=Hola%20quiero%20solicitar%20un%20informe

🌐 Para más información institucional visitá:
👉 https://www.sanatorioargentino.com.ar/`
    },
    {
        key: 'chequeo_preventivo',
        group: 'programas',
        order: 10,
        badge: 'Preventivo',
        title: 'Chequeo Preventivo de Salud / Control Mujer',
        trigger: '"Chequeo preventivo", "Control mujer", "Chequeo anual"',
        action: 'Informa el circuito integral y deriva al WhatsApp exclusivo de coordinación. Soporta {nombre}.',
        variables: ['{nombre}'],
        testMessage: 'Quiero información del chequeo preventivo',
        defaultText: `¡Hola{nombre}! 🏥 Para coordinar turnos e información del *Chequeo Preventivo de Salud*, *Control Mujer* o *Chequeo Anual*, contamos con una línea exclusiva de atención directa personalizada:

📲 *Comunicate directamente por WhatsApp aquí:*
👉 https://wa.me/message/SEB4YT5AWGNBN1

🕒 *¿Cómo funciona el circuito?*
• Se realiza de *lunes a viernes por la mañana* (ingreso a partir de las 7:30 hs en ayunas).
• Es un circuito completo y coordinado en una sola jornada (aproximadamente 4 horas de duración, sin traslados ni demoras).

🏢 *Sedes disponibles:*
• *Sede Santa Fe* (Santa Fe 263 Este)
• *Sede San Luis* (San Luis 432 Oeste)

🩺 *¿Qué estudios incluye?*
• Análisis de laboratorio completos (sangre y orina)
• Evaluación cardiológica con Electrocardiograma (ECG)
• Radiografía de tórax y ecografías de control
• Estudios complementarios según edad y perfil (mamografía, etc.)
• Consulta médica clínica integral de apertura y cierre

🌐 Más detalles: https://www.sanatorioargentino.com.ar/chequeo-preventivo-de-salud.html

💬 *Para coordinar tu fecha y turno, por favor escribinos al enlace anterior:* https://wa.me/message/SEB4YT5AWGNBN1 (un asesor especializado coordinará todos tus estudios juntos).`
    },
    {
        key: 'programa_prevenir',
        group: 'programas',
        order: 11,
        badge: 'OSP',
        title: 'Programa Prevenir (Obra Social Provincia)',
        trigger: '"Programa Prevenir", "Prevenir OSP"',
        action: 'Informa cobertura en Sede Santa Fe y deriva al WhatsApp exclusivo del programa. Soporta {nombre}.',
        variables: ['{nombre}'],
        testMessage: 'Info sobre Programa Prevenir',
        defaultText: `¡Hola{nombre}! 🏥 Para coordinar turnos e información del *Programa Prevenir* de Obra Social Provincia (OSP), contamos con una línea exclusiva de atención directa personalizada:

📲 *Comunicate directamente por WhatsApp aquí:*
👉 https://wa.me/message/SEB4YT5AWGNBN1

🩺 *¿De qué se trata el Programa Prevenir?*
Es un circuito coordinado para la detección precoz del cáncer de mama y cuello uterino destinado a afiliadas de OSP.

📋 *¿Qué incluye?*
• Consulta con especialista en Ginecología
• Mamografía digital bilateral y PAP
• Se realiza de manera integrada en *Sede Santa Fe* (Santa Fe 263 Este).

👉 Más información: https://www.sanatorioargentino.com.ar/especialidades-medicas/programa-prevenir.html

💬 *Para coordinar tu turno, por favor escribinos al enlace anterior:* https://wa.me/message/SEB4YT5AWGNBN1 (un asesor del programa coordinará tu fecha y requisitos).`
    }
];

export const AUTOMATED_SALUS_FLOWS = [
    {
        option: 'Opción 1',
        title: 'Solicitar un Nuevo Turno Médico',
        detail: 'Valida DNI en SALUS, detecta especialidad o profesional en padrón, verifica requisitos de orden médica y deriva al agente con ficha completa.'
    },
    {
        option: 'Opción 2',
        title: 'Consultar Próximo Turno o Visita',
        detail: 'Consulta en tiempo real la agenda de SALUS del paciente (o de un familiar por DNI) y permite confirmar, cancelar o reprogramar.'
    },
    {
        option: 'Opción 3',
        title: 'Autorizaciones y Órdenes Médicas',
        detail: 'Solicita foto clara de la orden médica, datos de cobertura y transfiere automáticamente a la cola de agentes.'
    }
];

// Exports de compatibilidad hacia atrás
export const DEFAULT_BOT_TREE_NODES = LIVE_BOT_FLOW_NODES;
export function generatePromptDirectivesFromTree() {
    return '';
}
