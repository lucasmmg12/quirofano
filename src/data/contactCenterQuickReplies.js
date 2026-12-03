/**
 * contactCenterQuickReplies.js
 * Catálogo exclusivo de Atajos y Respuestas Rápidas para el CONTACT CENTER.
 * 
 * NOTA DE ARQUITECTURA:
 * Totalmente aislado del sistema de Control de Cirugías (ADM-QUI).
 * Optimizado para máxima velocidad y mínimo consumo de RAM con indexación O(1).
 */

import { supabase } from '../lib/supabase.js';

// Catálogo inmutable institucional precargado en memoria (0 ms latencia)
export const DEFAULT_QUICK_REPLIES = Object.freeze([
    // Saludos de agentes de Contact Center
    {
        id: 'dan',
        shortcut: 'dan',
        title: 'Saludo Daniela Aguilera',
        content: '¡Hola! Mi nombre es Daniela Aguilera de Sanatorio Argentino, ¿en qué puedo ayudarte hoy?',
        category: 'saludo',
        agentId: 'daguilera'
    },
    {
        id: 'dani',
        shortcut: 'dani',
        title: 'Saludo Daniela Aguilera (alt)',
        content: '¡Hola! Mi nombre es Daniela Aguilera de Sanatorio Argentino, ¿en qué puedo ayudarte hoy?',
        category: 'saludo',
        agentId: 'daguilera'
    },
    {
        id: 'daniela',
        shortcut: 'daniela',
        title: 'Saludo Daniela Aguilera (nombre completo)',
        content: '¡Hola! Mi nombre es Daniela Aguilera de Sanatorio Argentino, ¿en qué puedo ayudarte hoy?',
        category: 'saludo',
        agentId: 'daguilera'
    },
    {
        id: 'vir',
        shortcut: 'vir',
        title: 'Saludo Virginia Jacques',
        content: '¡Hola! Mi nombre es Virginia Jacques de Sanatorio Argentino, ¿en qué puedo ayudarte hoy?',
        category: 'saludo',
        agentId: 'vjacques'
    },
    {
        id: 'virginia',
        shortcut: 'virginia',
        title: 'Saludo Virginia Jacques (alt)',
        content: '¡Hola! Mi nombre es Virginia Jacques de Sanatorio Argentino, ¿en qué puedo ayudarte hoy?',
        category: 'saludo',
        agentId: 'vjacques'
    },
    {
        id: 'vic',
        shortcut: 'vic',
        title: 'Saludo Virginia Jacques (alias vic)',
        content: '¡Hola! Mi nombre es Virginia Jacques de Sanatorio Argentino, ¿en qué puedo ayudarte hoy?',
        category: 'saludo',
        agentId: 'vjacques'
    },
    {
        id: 'sof',
        shortcut: 'sof',
        title: 'Saludo Sofia Olivier',
        content: '¡Hola! Mi nombre es Sofia Olivier de Sanatorio Argentino, ¿en qué puedo ayudarte hoy?',
        category: 'saludo',
        agentId: 'solivier'
    },
    {
        id: 'sofi',
        shortcut: 'sofi',
        title: 'Saludo Sofia Olivier (sofi)',
        content: '¡Hola! Mi nombre es Sofia Olivier de Sanatorio Argentino, ¿en qué puedo ayudarte hoy?',
        category: 'saludo',
        agentId: 'solivier'
    },
    {
        id: 'sofia',
        shortcut: 'sofia',
        title: 'Saludo Sofia Olivier (sofia)',
        content: '¡Hola! Mi nombre es Sofia Olivier de Sanatorio Argentino, ¿en qué puedo ayudarte hoy?',
        category: 'saludo',
        agentId: 'solivier'
    },
    {
        id: 'sil',
        shortcut: 'sil',
        title: 'Saludo Sofia Olivier (alias sil)',
        content: '¡Hola! Mi nombre es Sofia Olivier de Sanatorio Argentino, ¿en qué puedo ayudarte hoy?',
        category: 'saludo',
        agentId: 'solivier'
    },
    {
        id: 'eri',
        shortcut: 'eri',
        title: 'Saludo Erica Leal',
        content: '¡Hola! Mi nombre es Erica Leal de Sanatorio Argentino, ¿en qué puedo ayudarte hoy?',
        category: 'saludo',
        agentId: 'eleal'
    },
    {
        id: 'erica',
        shortcut: 'erica',
        title: 'Saludo Erica Leal (alt)',
        content: '¡Hola! Mi nombre es Erica Leal de Sanatorio Argentino, ¿en qué puedo ayudarte hoy?',
        category: 'saludo',
        agentId: 'eleal'
    },
    {
        id: 'emi',
        shortcut: 'emi',
        title: 'Saludo Erica Leal (alias emi)',
        content: '¡Hola! Mi nombre es Erica Leal de Sanatorio Argentino, ¿en qué puedo ayudarte hoy?',
        category: 'saludo',
        agentId: 'eleal'
    },

    // Respuestas médicas y de prevención de Contact Center (según panel institucional)
    {
        id: 'chequeo',
        shortcut: 'chequeo',
        title: 'Chequeo Preventivo de Salud / Control Mujer',
        content: 'Para coordinar turnos e información del *Chequeo Preventivo de Salud*, *Control Mujer* o *Chequeo Anual*, contamos con una línea exclusiva de WhatsApp:\n\n📲 *WhatsApp exclusivo:* https://wa.me/message/SEB4YT5AWGNBN1\n\n🕒 *Circuito:* Lunes a viernes por la mañana en ayunas (~4 hs de duración en una sola jornada, sin traslados ni demoras).\n🏢 *Sedes:* Sede Santa Fe (Santa Fe 263 Este) y Sede San Luis (San Luis 432 Oeste).\n🩺 *Incluye:* Laboratorio completo, ECG y evaluación cardiológica, RX de tórax, ecografías, mamografía/estudios complementarios y consulta clínica integral.',
        category: 'general'
    },
    {
        id: 'controlmujer',
        shortcut: 'controlmujer',
        title: 'Control Mujer (Línea Exclusiva)',
        content: 'Para coordinar turnos e información del *Control Mujer* / *Chequeo Preventivo*, podés comunicarte directamente con la línea exclusiva de WhatsApp:\n\n📲 https://wa.me/message/SEB4YT5AWGNBN1\n\nUn asesor especializado coordinará todos tus estudios en una sola mañana.',
        category: 'general'
    },
    {
        id: 'prevenir',
        shortcut: 'prevenir',
        title: 'Programa Prevenir (OSP)',
        content: 'Para coordinar turnos e información del *Programa Prevenir (OSP)*, podés comunicarte directamente con la línea exclusiva de WhatsApp:\n\n📲 https://wa.me/message/SEB4YT5AWGNBN1\n\n🩺 *Incluye:* Consulta ginecológica, Mamografía digital bilateral y PAP en *Sede Santa Fe* (Santa Fe 263 Este).',
        category: 'general'
    },
    {
        id: 'psiquiatras',
        shortcut: 'psiquiatras',
        title: 'Psiquiatras',
        content: '*En Sede 3 (calle San Luis 463 oeste)*\n- Dra Diaz Mariangeles: Consulta $90.000 atiende los dias miercoles, jueves y viernes\n- Dr Varea. Consulta $90.000 debe solicitar turno de manera personal en Sede 3 (calle San Luis 463 oeste)\n\n*En Sede Santa Fe (Santa Fe 263 este)*\n- Dra Vidal: Consulta $60.000 Atiende los dias martes en la mañana.',
        category: 'medicos'
    },
    {
        id: 'psi',
        shortcut: 'psi',
        title: 'Psiquiatras (corto)',
        content: '*En Sede 3 (calle San Luis 463 oeste)*\n- Dra Diaz Mariangeles: Consulta $90.000 atiende los dias miercoles, jueves y viernes\n- Dr Varea. Consulta $90.000 debe solicitar turno de manera personal en Sede 3 (calle San Luis 463 oeste)\n\n*En Sede Santa Fe (Santa Fe 263 este)*\n- Dra Vidal: Consulta $60.000 Atiende los dias martes en la mañana.',
        category: 'medicos'
    },
    {
        id: 'bosi',
        shortcut: 'bosi',
        title: 'Bosi',
        content: 'El Dr Bosi trabaja en Sede 2 (calle San Luis 433 oeste) los días miércoles de 17 a 20 hs, jueves de 9 a 12 hs y viernes de 13 a 16 hs.',
        category: 'medicos'
    },
    {
        id: 'depositolab',
        shortcut: 'depositolab',
        title: 'deposito lab',
        content: 'Su obra social requiere autorización previa en laboratorio, por lo tanto para evitar demoras en el circuito de chequeo le solicitaremos un depósito ($30.000) para realizar la extracción. Al finalizar el chequeo se verificara la autorización.',
        category: 'laboratorio'
    },
    {
        id: 'lab',
        shortcut: 'lab',
        title: 'deposito lab (corto)',
        content: 'Su obra social requiere autorización previa en laboratorio, por lo tanto para evitar demoras en el circuito de chequeo le solicitaremos un depósito ($30.000) para realizar la extracción. Al finalizar el chequeo se verificara la autorización.',
        category: 'laboratorio'
    },
    {
        id: 'despedida',
        shortcut: 'despedida',
        title: 'despedida',
        content: 'Apreciamos mucho tu tiempo y confianza. En este momento, damos por finalizada la conversación con nuestro agente. Si necesitas ayuda nuevamente, no dudes en escribirnos! ¡Gracias por elegirnos!',
        category: 'cierre'
    },
    {
        id: 'varea',
        shortcut: 'varea',
        title: 'Varea',
        content: 'Por nueva disposicion del Dr ya no se otorgan turnos por este medio. Debera solicitarlo de manera presencial por Sede 3 (calle San Luis 463 oeste). Disculpe.',
        category: 'medicos'
    },
    {
        id: 'stolsing',
        shortcut: 'stolsing',
        title: 'Stolsing Carlos',
        content: 'Para solicitar turnos con Dr Stolsing Carlos debe comunicarse al siguiente numero 2645470600 y sera atendido por su secretaria.',
        category: 'medicos'
    },
    {
        id: 'depositolabo',
        shortcut: 'depositolabo',
        title: 'Deposito Labo',
        content: 'Su obra social requiere autorizacion previa, por lo tanto para evitar demoras en el circuito de chequeo le solicitaremos un deposito ($30.000) para realizar la extraccion. Al finalizar el chequeo se verificara la autorizacion.',
        category: 'laboratorio'
    },
    {
        id: 'polisomnografia',
        shortcut: 'polisomnografia',
        title: 'polisomnografia',
        content: 'Para Polisomnografia debe comunicarse al siguiente numero 2645664252 Camila secretaria de Dr Fullana.',
        category: 'estudios'
    },
    {
        id: 'poliso',
        shortcut: 'poliso',
        title: 'polisomnografia (corto)',
        content: 'Para Polisomnografia debe comunicarse al siguiente numero 2645664252 Camila secretaria de Dr Fullana.',
        category: 'estudios'
    },
    {
        id: 'beltran',
        shortcut: 'beltran',
        title: 'Beltran',
        content: 'Si ud desea solicitar turno con la dra Beltran Ana María, debe comunicarse al 2644173996.\nLa dra no atenderá por el momento de manera presencial, si por videollamada y se coordina directamente con ella.',
        category: 'medicos'
    },
    {
        id: 'disculpas',
        shortcut: 'disculpas',
        title: 'disculpas',
        content: 'Le pedimos disculpas por las demoras, nos encontramos sin internet en el Servidor imposibilitando el envio de msj.',
        category: 'general'
    },
    {
        id: 'tiempo',
        shortcut: 'tiempo',
        title: 'tiempo',
        content: 'En caso de no recibir respuesta, cerraremos el chat en los próximos minutos.',
        category: 'cierre'
    },
    {
        id: 'turnosonline',
        shortcut: 'turnosonline',
        title: 'Turnos Online Web',
        content: 'Recordá que también podés autogestionar tus turnos médicos las 24 horas ingresando en la página web oficial de Sanatorio Argentino: https://www.sanatorioargentino.com.ar/turnos-online.html 📲🩺',
        category: 'general'
    },
    {
        id: 'web',
        shortcut: 'web',
        title: 'Turnos Web Online',
        content: 'Recordá que también podés autogestionar tus turnos médicos las 24 horas ingresando en la página web oficial de Sanatorio Argentino: https://www.sanatorioargentino.com.ar/turnos-online.html 📲🩺',
        category: 'general'
    },
    {
        id: 'campanachequeo',
        shortcut: 'campanachequeo',
        title: 'Campana chequeo',
        content: '¡Hola {{name}}! ¡Tu salud es lo primero! 🩺 En Sanatorio Argentino, te ofrecemos un Chequeo Preventivo de Salud integral para detectar factores de riesgo y orientarte en su control.\n\n¿Qué incluye?\n\n- Consulta clínica inicial\n- Análisis completos de sangre y orina\n- Consulta cardiológica y ECG\n- Ecografías (según criterio médico)\n- Radiografía de tórax\n- Densitometría ósea y mamografía (según indicación)\n- Consulta clínica final con recomendaciones personalizadas y derivación a especialistas si es necesario.\n\n¿Cuándo? De lunes a sábados por la mañana, a partir de las 8 hs. ¡Completa tu chequeo en aproximadamente 4 horas!\n\n¿Para quién? ¡Para todos! No esperes a sentirte mal para priorizar tu bienestar.',
        category: 'chequeo'
    },
    {
        id: 'chequeo',
        shortcut: 'chequeo',
        title: 'Chequeo',
        content: '¡Hola {{name}}! 🩺 En Sanatorio Argentino, tu salud es lo primero. Te invitamos a realizar un Chequeo Preventivo de Salud integral para detectar factores de riesgo y orientarte en su control. Incluye consulta clínica, análisis de sangre y orina, consulta cardiológica, ecografías, radiografía de tórax, y más. ¡Agenda tu turno y cuida tu salud! 💙',
        category: 'chequeo'
    },
    {
        id: 'gempel',
        shortcut: 'gempel',
        title: 'sobreturno GEMPEL JP',
        content: 'En caso de necesitar SOBRETURNO, debe asistir personalmente el día de atención de su médico y consultarle a la secretaria si puede agendarse.\nDias de atencion: *Martes 12.30hs y Jueves 13.30hs* en Sede 3 (calle San Luis 463 oeste)',
        category: 'medicos'
    },
    {
        id: 'sobreturnogempel',
        shortcut: 'sobreturnogempel',
        title: 'sobreturno GEMPEL JP (alt)',
        content: 'En caso de necesitar SOBRETURNO, debe asistir personalmente el día de atención de su médico y consultarle a la secretaria si puede agendarse.\nDias de atencion: *Martes 12.30hs y Jueves 13.30hs* en Sede 3 (calle San Luis 463 oeste)',
        category: 'medicos'
    },
    {
        id: 'ecomamaria',
        shortcut: 'ecomamaria',
        title: 'ecomamaria',
        content: 'OSP autoriza la Ecografía mamaria presentando el informe de la mamografia, le parece que primero agendemos el turno de la mamografia. Y una vez que ya tenga el informe agendamos para las ecografias?',
        category: 'estudios'
    },
    {
        id: 'gastro',
        shortcut: 'gastro',
        title: 'gastro',
        content: '*En Sede 2 (calle San Luis 433 oeste)*\n\nDr. Ponce: Martes y Jueves a las 13hs\nDr. Galvarini: Martes y jueves a las 8.30hs\nDr. Arancibia: Miercoles a las 13hs\n\n*En Sede 3 (calle San Luis 463 oeste)*\n\nDr. Arancibia: Martes a las 17hs',
        category: 'medicos'
    },
    {
        id: 'sj',
        shortcut: 'sj',
        title: 'sj',
        content: 'Hola! gracias por tu contacto.\nUsted se esta comunicando a Sanatorio Argentino de la provincia de *San Juan*.',
        category: 'general'
    },
    {
        id: 'cito',
        shortcut: 'cito',
        title: 'cito',
        content: 'Usted debe comunicarse con citología al 2644552540.',
        category: 'laboratorio'
    },
    {
        id: 'sobreturno',
        shortcut: 'sobreturno',
        title: 'sobreturno',
        content: 'En caso de necesitar SOBRETURNO, debe asistir personalmente el día de atención de su médico y consultarle a la secretaria si puede agendarse.',
        category: 'general'
    },
    {
        id: 'cancelar',
        shortcut: 'cancelar',
        title: 'cancelar',
        content: 'Su turno fue cancelado, muchas gracias.',
        category: 'general'
    },
    {
        id: 'kerman',
        shortcut: 'kerman',
        title: 'kerman',
        content: 'Para solicitar turno con el Dr Kerman Javier debe comunicarse con su secretaria al 2645222005.',
        category: 'medicos'
    },
    {
        id: 'ojonoscobran',
        shortcut: 'ojonoscobran',
        title: 'Ojonoscobran',
        content: 'Hola {{name}}, soy {{agent_name}} de *Sanatorio Argentino*, gracias por contactarnos.Te escribo por tu consulta realizada {{tipo_consulta}}',
        category: 'general'
    },
    {
        id: 'neurociruj',
        shortcut: 'neurociruj',
        title: 'neurociruj',
        content: 'El Dr Jacamo es neurocirujano.\nTiene turno para . Para reservar el turno debe abonar la consulta con anticipación, el valor es de $20 mil.\npato.neuro.mp',
        category: 'medicos'
    },
    {
        id: 'prevenir',
        shortcut: 'prevenir',
        title: 'prevenir',
        content: '*Importante:*Requisitos para realizarse el Papanicolaou\n-No estar en el periodo menstrual\n-No tener relaciones sexuales 48 hs anteriores al estudio\n-No realizar duchas vaginales en el lapso de 48 hs antes\n-No aplicar ningún tratamiento medico vaginal (óvulos o cremas) durante las ultimas 48 hs\n-No tener infección vaginal.\n\nA fin de asegurarse de que los resultados de la prueba sean lo mas preciso posibles.',
        category: 'estudios'
    },
    {
        id: 'holainicial',
        shortcut: 'holainicial',
        title: 'Hola inicial',
        content: 'Hola {{name}}, soy {{agent_name}} de Sanatorio Argentino, gracias por tu contacto.Te escribo por tu consulta realizada {{tipo_consulta}}',
        category: 'saludo'
    },
    {
        id: 'hola',
        shortcut: 'hola',
        title: 'Hola inicial (alt)',
        content: 'Hola {{name}}, soy {{agent_name}} de Sanatorio Argentino, gracias por tu contacto.Te escribo por tu consulta realizada {{tipo_consulta}}',
        category: 'saludo'
    },

    // Atajos generales de Contact Center
    {
        id: 'turnos',
        shortcut: 'turnos',
        title: 'Gestión de Turnos',
        content: 'Para solicitar o reprogramar un turno, por favor indícanos el nombre del profesional o la especialidad que buscas, junto con tu franja horaria de preferencia.',
        category: 'general'
    },
    {
        id: 'autorizaciones',
        shortcut: 'autorizaciones',
        title: 'Autorizaciones y Cobertura',
        content: 'Para gestionar autorizaciones de estudios, por favor envíanos una foto nítida de la orden médica donde se observe el diagnóstico, firma y sello profesional, junto con tu DNI.',
        category: 'general'
    },
    {
        id: 'sedes',
        shortcut: 'sedes',
        title: 'Sedes y Direcciones',
        content: '*Nuestras Sedes en San Juan:*\n• Sede Central: San Luis 432 Oeste\n• Sede 2: San Luis 433 Oeste\n• Sede 3: San Luis 463 Oeste\n• Sede Santa Fe: Santa Fe 263 Este',
        category: 'general'
    },

    // Nuevas plantillas institucionales (Sedes, Especialidades, Aranceles y Circuitos)
    {
        id: 'saldivar',
        shortcut: 'saldivar',
        title: 'saldivar',
        content: 'La dra Saldivar no tiene turnos pronto, por lo general.\nEn caso de necesitar un sobreturno, es como particular, abonando 35 mil.',
        category: 'medicos'
    },
    {
        id: 'sedesf',
        shortcut: 'sedesf',
        title: 'sedesf',
        content: 'SEDE SANTA FE: Santa Fe 263 -e- Capital\nSector1\nhttps://wa.me/5492645291593\nSector2\nhttps://wa.me/5492645810760\nCitología\nhttps://wa.me/5492644552540\nLaboratorio\nhttps://wa.me/5492644609384\nDiagnóstico por Imagen\nhttps://wa.me/5492644368557',
        category: 'sedes'
    },
    {
        id: 'sede3',
        shortcut: 'sede3',
        title: 'sede3',
        content: 'SEDE 03: San Luis 463 (oeste)\n\nRecepción de consultorios\nhttps://wa.link/q1khuw',
        category: 'sedes'
    },
    {
        id: 'sede2',
        shortcut: 'sede2',
        title: 'sede2',
        content: 'SEDE 02: San Luis 433 -o- Capital\n\nRecepción de Consultorios\nhttps://wa.link/x0ov0y\nAdministración\nhttps://wa.link/4po00r\nFertilidad\nhttps://wa.link/kfqzc2\nFundación\nhttps://wa.link/iazmw0',
        category: 'sedes'
    },
    {
        id: 'sede1',
        shortcut: 'sede1',
        title: 'sede1',
        content: 'SEDE 01: San Luis 432 -o- Capital\n\nPrimer piso: Consultorios, Diagnóstico por imágen. Atención recién nacido\nhttps://wa.link/ori86c\nChequeo\nhttps://wa.link/ori86c\nLaboratorio\nhttps://wa.link/17bfdt\nRecepción internación\nhttps://wa.link/xpsjx4',
        category: 'sedes'
    },
    {
        id: 'fertilidad',
        shortcut: 'fertilidad',
        title: 'fertilidad',
        content: 'Sanatorio Argentino cuenta con un *Centro de Medicina Reproductiva*, desde este contacto le brindarán información. ✅\n\n*Centro Fertilidad:*\nhttps://wa.link/kfqzc2',
        category: 'especialidades'
    },
    {
        id: 'chequeoinfo',
        shortcut: 'chequeoinfo',
        title: 'chequeo (completo con detalles)',
        content: 'El *Chequeo Preventivo de Salud en Sanatorio Argentino* tiene como finalidad detectar e identificar los factores de riesgo y, además, orientar a las personas en el tratamiento de los mismos y su control.\nSe completa en 4 horas aprox. y la consulta clínica final se agenda en el mismo momento, incluye:\n🩺 Consulta clínica inicial.\n💉 Análisis de sangre y orina completos (Estudios de laboratorio bioquímico).\n🫀 Consulta cardiológica y ECG.\n🧖‍♀️ Ecografías (según criterio médico ecografía mamaria, abdominal, renal y vesical, tiroidea).\n☢️ Radiografía de tórax.\n📑 Según indicación del médico clínico: Densitometría Ósea y Mamografía.\nConsulta clínica final con recomendaciones personales realizadas por el médico en base a los estudios. Derivación a médico ginecólogo, urólogo, gastroenterólogo, endocrinólogo, nutricionista u otros especialistas.\nEste chequeo anual lo deben realizar todas las personas, sin relación a la presencia de malestar o síntomas de enfermedad.\n¿Desea un turno? ✅',
        category: 'chequeo'
    },
    {
        id: 'sedesantafe',
        shortcut: 'sedesantafe',
        title: 'sede santa fe',
        content: 'Sede Santa Fe (calle santa fe 263 este)',
        category: 'sedes'
    },
    {
        id: 'sede3dir',
        shortcut: 'sede3dir',
        title: 'sede3 (dirección)',
        content: 'Sede 3 (calle San Luis oeste 463)',
        category: 'sedes'
    },
    {
        id: 'sede2dir',
        shortcut: 'sede2dir',
        title: 'sede2 (dirección)',
        content: 'Sede 2 (calle San Luis oeste 433)',
        category: 'sedes'
    },
    {
        id: 'sede1dir',
        shortcut: 'sede1dir',
        title: 'sede1 (dirección)',
        content: 'Sede 1 (calle San Luis oeste 432)',
        category: 'sedes'
    },
    {
        id: 'hierro',
        shortcut: 'hierro',
        title: 'hierro',
        content: '*Gestión previa al turno:*\n1- Consultar en Administración cobertura de su obra socia para la práctica Sede 2 (calle San Luis) wsp 2644809396\n\n*Dia del turno*\n1- NO hace falta ayuno\n2- Asistir una hora antes del turno\n3- Anunciarse con el guardia de seguridad\n4- Esperar ser llamado por recepción para admisión de internación.\n5- DeBe asistir con un acompañante (mayor de edad) SIN EXCEPCIÓN\n6- En caso de no poder asistir o cancelar el turno comunicarse al 2645314479 (solo mensaje de wsp)',
        category: 'estudios'
    },
    {
        id: 'labwsps',
        shortcut: 'labwsps',
        title: 'lab (teléfonos whatsapp)',
        content: 'Comuníquese con laboratorio al WhatsApp:\n🎆 Sede santa fe 2644609384\n🎆 Sede san Luis 2644867408\nSaludos cordiales. 👉🏼',
        category: 'laboratorio'
    },
    {
        id: 'especialidad',
        shortcut: 'especialidad',
        title: 'especialidad',
        content: 'Disculpe, lamentablemente no poseemos en este momento la especialidad solicitada 😔.',
        category: 'general'
    },
    {
        id: 'eco',
        shortcut: 'eco',
        title: 'ECO (arancel)',
        content: 'Debe abonar por protocolo de la Cámara de Diagnóstico 4000',
        category: 'estudios'
    },
    {
        id: 'plus',
        shortcut: 'plus',
        title: 'PLUS (adicional médico)',
        content: 'El Dr. cobra adicional de 8000.',
        category: 'medicos'
    },
    {
        id: 'confirmo',
        shortcut: 'confirmo',
        title: 'CONFIRMO',
        content: 'Coloque CONFIRMO si acepta el mismo.',
        category: 'general'
    },
    {
        id: 'laboratoriolink',
        shortcut: 'laboratoriolink',
        title: 'laboratorio (enlace directo)',
        content: 'Sanatorio Argentino cuenta con 4 Sedes de atención los teléfonos son los siguientes, desde estos contactos le brindaran información sobre Servicios y Especialidades de cada una. ✅\n\nLaboratorio\nhttps://wa.link/17bfdt',
        category: 'laboratorio'
    },
    {
        id: 'godoymeglioli',
        shortcut: 'godoymeglioli',
        title: 'Dr. Godoy Meglioli',
        content: 'Para solicitar turno con el Dr, elegí el mejor horario ingresando al siguiente link: https://www.neocita.com/drenriquegodoymeglioli\no comunicate al 2645698113',
        category: 'medicos'
    },
    {
        id: 'godoy',
        shortcut: 'godoy',
        title: 'Dr. Godoy Meglioli (corto)',
        content: 'Para solicitar turno con el Dr, elegí el mejor horario ingresando al siguiente link: https://www.neocita.com/drenriquegodoymeglioli\no comunicate al 2645698113',
        category: 'medicos'
    },
    {
        id: 'monitoreofetal',
        shortcut: 'monitoreofetal',
        title: 'Monitoreo fetal',
        content: 'Preparación: Comer algo dulce media hora antes del estudio (chocolate, bebida cola) esto favorecerá para que el bebé se mueva mientras se realiza el estudio.',
        category: 'estudios'
    },
    {
        id: 'monitoreo',
        shortcut: 'monitoreo',
        title: 'Monitoreo fetal (corto)',
        content: 'Preparación: Comer algo dulce media hora antes del estudio (chocolate, bebida cola) esto favorecerá para que el bebé se mueva mientras se realiza el estudio.',
        category: 'estudios'
    },

    // Tercer lote institucional (Densitometría, Vacunatorio, RN, Administración, Reintegros, Turnos y Sedes)
    {
        id: 'densitometria',
        shortcut: 'densitometria',
        title: 'Densitometria',
        content: 'Preparación: Suspender suplemento de calcio (si toma) al menos 72 hs antes del estudio. Concurrir con ropa cómoda y sin metales (tachas, broches, etc)',
        category: 'estudios'
    },
    {
        id: 'densito',
        shortcut: 'densito',
        title: 'Densitometria (corto)',
        content: 'Preparación: Suspender suplemento de calcio (si toma) al menos 72 hs antes del estudio. Concurrir con ropa cómoda y sin metales (tachas, broches, etc)',
        category: 'estudios'
    },
    {
        id: 'radiografia',
        shortcut: 'radiografia',
        title: 'Radiografía / Rayos X (Guardia Pasiva Sede 1)',
        content: '¡Hola {{name}}! 🩻 Para realizarte una *Radiografía (Rayos X / RX)* no necesitás solicitar turno previo ni autorizar con anticipación por chat:\n\n📍 *Lugar:* Sede 1 — Calle San Luis 432 Oeste (Primer Piso).\n⏰ *Horarios de Guardia Pasiva (por orden de llegada):*\n• Lunes a viernes de 8:00 a 20:00 hs.\n• Sábados de 8:00 a 12:00 hs.\n\n📋 *Requisitos:*\n• Concurrir con el *pedido médico* prescripto.\n• *La autorización se gestiona directamente en el momento* al ingresar.\n\n¡Te esperamos directamente en los días y horarios indicados! 🏥',
        category: 'estudios'
    },
    {
        id: 'rx',
        shortcut: 'rx',
        title: 'RX / Rayos X (Guardia Pasiva Sede 1)',
        content: '¡Hola {{name}}! 🩻 Para realizarte una *Radiografía (Rayos X / RX)* no necesitás solicitar turno previo ni autorizar con anticipación por chat:\n\n📍 *Lugar:* Sede 1 — Calle San Luis 432 Oeste (Primer Piso).\n⏰ *Horarios de Guardia Pasiva (por orden de llegada):*\n• Lunes a viernes de 8:00 a 20:00 hs.\n• Sábados de 8:00 a 12:00 hs.\n\n📋 *Requisitos:*\n• Concurrir con el *pedido médico* prescripto.\n• *La autorización se gestiona directamente en el momento* al ingresar.\n\n¡Te esperamos directamente en los días y horarios indicados! 🏥',
        category: 'estudios'
    },
    {
        id: 'rayos',
        shortcut: 'rayos',
        title: 'Rayos X / Radiografía (Guardia Pasiva Sede 1)',
        content: '¡Hola {{name}}! 🩻 Para realizarte una *Radiografía (Rayos X / RX)* no necesitás solicitar turno previo ni autorizar con anticipación por chat:\n\n📍 *Lugar:* Sede 1 — Calle San Luis 432 Oeste (Primer Piso).\n⏰ *Horarios de Guardia Pasiva (por orden de llegada):*\n• Lunes a viernes de 8:00 a 20:00 hs.\n• Sábados de 8:00 a 12:00 hs.\n\n📋 *Requisitos:*\n• Concurrir con el *pedido médico* prescripto.\n• *La autorización se gestiona directamente en el momento* al ingresar.\n\n¡Te esperamos directamente en los días y horarios indicados! 🏥',
        category: 'estudios'
    },
    {
        id: 'despedidag',
        shortcut: 'despedidag',
        title: 'despedidag (con enlace encuesta)',
        content: '¡Gracias por comunicarte con el Sanatorio Argentino! 🏥\nDamos por finalizada esta conversación.\nSi nuestra atención te fue de ayuda hoy, nos sumarías un montón dejándonos 5 estrellas aquí: https://oqdslqa.s.gy/sede1 ⭐\n¡Que tengas un excelente día!',
        category: 'cierre'
    },
    {
        id: 'pendiente',
        shortcut: 'pendiente',
        title: 'pendiente',
        content: '¡Listo, su solicitud de autorización ha sido cargada correctamente! ✔️\nQuedando la misma *pendiente de auditoria.*\nEn 24/48 hs habiles 🕒 consulte si autorizaron o no su estudio por este medio o mediante la APP CIDI.\nEn el caso de que no lo autorice, de igual manera puede realizarse su estudio abonando de manera particular con posibilidad de reintegro.',
        category: 'autorizaciones'
    },
    {
        id: 'mamariados',
        shortcut: 'mamariados',
        title: 'mamaria Dos',
        content: 'Obra Social Provincia autoriza la ecografía mamaria una vez que posea el informe de su mamografía.',
        category: 'estudios'
    },
    {
        id: 'mamografia',
        shortcut: 'mamografia',
        title: 'mamografia',
        content: 'Para solicitar autorización de ecografía mamaria necesitamos que realice una *captura* del resultado de la mamografía.\n*No PDF*',
        category: 'estudios'
    },
    {
        id: 'administracion',
        shortcut: 'administracion',
        title: 'administracion',
        content: 'Comuníquese con Sede San Luis Norte sector Administración:\n📱 WhatsApp 2644809396\nO acercarse personalmente en primer piso de Sede 2 (calle San Luis 433 oeste) en horario de Lunes a Viernes para reintegros de 7hs a 16hs y para consultas generales y autorizaciones de 7hs a 20hs\nSaludos cordiales.👉🏼',
        category: 'administracion'
    },
    {
        id: 'admin',
        shortcut: 'admin',
        title: 'administracion (corto)',
        content: 'Comuníquese con Sede San Luis Norte sector Administración:\n📱 WhatsApp 2644809396\nO acercarse personalmente en primer piso de Sede 2 (calle San Luis 433 oeste) en horario de Lunes a Viernes para reintegros de 7hs a 16hs y para consultas generales y autorizaciones de 7hs a 20hs\nSaludos cordiales.👉🏼',
        category: 'administracion'
    },
    {
        id: 'rn',
        shortcut: 'rn',
        title: 'RN (Recién Nacido)',
        content: 'Se realiza de Lunes a Viernes por orden de llegada\nNEONATOLOGÍA: DE 14 A 17 HS\nOFTALMOLOGÍA (RECIÉN NACIDO HASTA 1 AÑO ): DE 14 A 15:30 HS\nOTOEMISIONES (RECIÉN NACIDO HASTA 3 AÑOS ): DE 14 A 16 HS\nCONSULTE POR AUTORIZACIONES Y OBRAS SOCIALES',
        category: 'pediatria'
    },
    {
        id: 'vacunatorio',
        shortcut: 'vacunatorio',
        title: 'vacunatorio',
        content: 'Vacunatorio: 💉\nFunciona Sede 2 - calle San Luis 433 (o)\n\nCuenta con todas las vacunas oficiales y extraoficiales;\ny se adhiere a las campañas nacionales de vacunación. Para la compra de vacunas extraoficiales se aceptan obras sociales, tarjetas de crédito y débito.\n\nHorario de atención: 🕒\nDe lunes a viernes de 7:30 a 20:30 hs y sábados de 8:30 a 12:30 hs\n\nDesde el siguiente link puedes ver y descargar\nel calendario 📅 de vacunas:\n\nhttp://www.sanatorioargentino.com.ar/uploads/calendariovacunacion2018-sanatorioargentino-4082.pdf\n\n0️⃣ Cero para volver al Menu Principal ❗',
        category: 'vacunatorio'
    },
    {
        id: 'vacunas',
        shortcut: 'vacunas',
        title: 'vacunatorio (corto)',
        content: 'Vacunatorio: 💉\nFunciona Sede 2 - calle San Luis 433 (o)\n\nCuenta con todas las vacunas oficiales y extraoficiales;\ny se adhiere a las campañas nacionales de vacunación. Para la compra de vacunas extraoficiales se aceptan obras sociales, tarjetas de crédito y débito.\n\nHorario de atención: 🕒\nDe lunes a viernes de 7:30 a 20:30 hs y sábados de 8:30 a 12:30 hs\n\nDesde el siguiente link puedes ver y descargar\nel calendario 📅 de vacunas:\n\nhttp://www.sanatorioargentino.com.ar/uploads/calendariovacunacion2018-sanatorioargentino-4082.pdf\n\n0️⃣ Cero para volver al Menu Principal ❗',
        category: 'vacunatorio'
    },
    {
        id: 'reintegros',
        shortcut: 'reintegros',
        title: 'reintegros',
        content: '▪️ *Reintegros* : 🔄\n\n*Horarios de reintegros* 🕒 :\n\n✔️De Lunes a Viernes de *8 hs a 12 hs*, debe presentarse con *comprobante de pago/factura (Requisito Obligatorio)* .\n\n⚠️ _Los Reintegros por autorizaciones pendientes, pueden demorar hasta *72 hs hábiles* para su correcta autorización._',
        category: 'administracion'
    },
    {
        id: 'reintegro',
        shortcut: 'reintegro',
        title: 'reintegros (corto)',
        content: '▪️ *Reintegros* : 🔄\n\n*Horarios de reintegros* 🕒 :\n\n✔️De Lunes a Viernes de *8 hs a 12 hs*, debe presentarse con *comprobante de pago/factura (Requisito Obligatorio)* .\n\n⚠️ _Los Reintegros por autorizaciones pendientes, pueden demorar hasta *72 hs hábiles* para su correcta autorización._',
        category: 'administracion'
    },
    {
        id: 'rx',
        shortcut: 'rx',
        title: 'RX (Rayos X)',
        content: 'Rx es por orden de llegada, guardia pasiva de 8 a 20 hs de lunes a viernes y días sábados de 8 a 12 hs',
        category: 'estudios'
    },
    {
        id: 'gineco',
        shortcut: 'gineco',
        title: 'gineco (preparación)',
        content: 'Preparación: beber 1 litro de agua en el transcurso de media hora anterior al estudio, reteniendo el líquido (no orinar)',
        category: 'estudios'
    },
    {
        id: 'pedidomedico',
        shortcut: 'pedidomedico',
        title: 'pedido medico',
        content: 'Para una mejor atención le pedimos por favor adjunte captura del pedido médico',
        category: 'general'
    },
    {
        id: 'ordenmedica',
        shortcut: 'ordenmedica',
        title: 'pedido medico (alt)',
        content: 'Para una mejor atención le pedimos por favor adjunte captura del pedido médico',
        category: 'general'
    },
    {
        id: 'abdomen',
        shortcut: 'abdomen',
        title: 'abdomen (preparación)',
        content: 'Preparación: Ayuno de 6 hs previas al estudio. Puede tomar té con poca cantidad de endulzante o agua en caso que lo desee. No ingerir nada sólido',
        category: 'estudios'
    },
    {
        id: 'hemato',
        shortcut: 'hemato',
        title: 'hemato (CELSA)',
        content: 'Es un servicio tercerizado del Sanatorio.\nDebe comunicarse con CELSA tel: 0264 422-7065 Dra Roca Maria del Rosario.\nSaludos',
        category: 'especialidades'
    },
    {
        id: 'autorizado',
        shortcut: 'autorizado',
        title: 'autorizado',
        content: 'Sus estudios fueron autorizados con éxito',
        category: 'autorizaciones'
    },
    {
        id: 'datos',
        shortcut: 'datos',
        title: 'Datos',
        content: 'Indíqueme los siguientes datos del paciente:\nDNI (sin puntos ni espacios):\nNombre y Apellido :\nObra social:\nDepartamento donde vive:\nFecha de nacimiento:',
        category: 'admision'
    },
    {
        id: 'datospaciente',
        shortcut: 'datospaciente',
        title: 'Datos (alt)',
        content: 'Indíqueme los siguientes datos del paciente:\nDNI (sin puntos ni espacios):\nNombre y Apellido :\nObra social:\nDepartamento donde vive:\nFecha de nacimiento:',
        category: 'admision'
    },
    {
        id: 'dni',
        shortcut: 'dni',
        title: 'Dni',
        content: 'Por favor indique numero de DNI del paciente sin puntos ni espacios.',
        category: 'admision'
    },
    {
        id: 'turnoasignado',
        shortcut: 'turnoasignado',
        title: 'turno asignado',
        content: 'Su turno fue asignado para el día {{fecha_turno}} con el Dr. {{medico}} en Sede {{sede}} . Lo esperamos.',
        category: 'turnos'
    },
    {
        id: 'sedescompletas',
        shortcut: 'sedescompletas',
        title: 'Sedes (completo institucional)',
        content: 'Sanatorio Argentino cuenta con 4 Sedes de atención los teléfonos son los siguientes, desde estos contactos le brindaran información sobre Servicios y Especialidades de cada una. ✅\n\nSEDE 01: San Luis 432 -o- Capital\n\nPrimer piso: Consultorios, Diagnóstico por imágen. Atención recién nacido\nhttps://wa.link/ori86c\nChequeo\nhttps://wa.link/ori86c\nLaboratorio\nhttps://wa.link/17bfdt\nRecepción internación\nhttps://wa.link/xpsjx4\n\nSEDE 02: San Luis 433 -o- Capital\n\nRecepción de Consultorios\nhttps://wa.link/x0ov0y\nAdministración\nhttps://wa.link/4po00r\nFertilidad\nhttps://wa.link/kfqzc2\nFundación\nhttps://wa.link/iazmw0\n\nSEDE 03: San Luis 463 (oeste)\n\nRecepción de consultorios\nhttps://wa.link/q1khuw\n\nSEDE SANTA FE: Santa Fe 263 -e- Capital\nSector1\nhttps://wa.me/5492645291593\nSector2\nhttps://wa.me/5492645810760\nCitología\nhttps://wa.me/5492644552540\nLaboratorio\nhttps://wa.me/5492644609384\nDiagnóstico por Imagen\nhttps://wa.me/5492644368557',
        category: 'sedes'
    }
]);

/**
 * Resuelve variables dinámicas de plantillas institucionales
 * {{name}} -> Nombre del paciente o 'Paciente'
 * {{agent_name}} -> Nombre del operador/agente activo
 * {{tipo_consulta}} -> Motivo de consulta o 'por turnos y consultas médicas'
 * {{fecha_turno}} / {{fecha turno}} -> Fecha del turno asignado
 * {{medico}} -> Nombre del médico asignado
 * {{sede}} -> Sede institucional
 */
export function interpolateQuickReplyVariables(text, context = {}) {
    if (!text) return '';
    let result = text;
    const name = context.patientName || 'Paciente';
    const rawAgent = String(context.agentName || '').trim();
    const agentName = rawAgent ? (rawAgent.split(/\s+/)[0] || rawAgent) : 'Atención al Paciente';
    const queryType = context.queryType || 'por turnos y consultas médicas';
    const fechaTurno = context.fechaTurno || context.fecha_turno || '[Fecha y hora]';
    const medico = context.medico || '[Profesional]';
    const sede = context.sede || '[Sede]';

    result = result.replace(/\{\{\s*name\s*\}\}/gi, name);
    result = result.replace(/\{\{\s*agent_name\s*\}\}/gi, agentName);
    result = result.replace(/\{\{\s*tipo_consulta\s*\}\}/gi, queryType);
    result = result.replace(/\{\{\s*(?:fecha_turno|fecha\s+turno|fecha)\s*\}\}/gi, fechaTurno);
    result = result.replace(/\{\{\s*medico\s*\}\}/gi, medico);
    result = result.replace(/\{\{\s*sede\s*\}\}/gi, sede);
    return result;
}

// Mapa O(1) en memoria para coincidencia ultra veloz por comando
const SHORTCUT_MAP = new Map();
/**
 * Normaliza el ID del agente para comparar de forma uniforme (minúsculas, sin espacios ni dominios)
 */
export function normalizeAgentId(agentId) {
    if (!agentId) return '';
    return String(agentId).toLowerCase().trim().split('@')[0];
}

// Almacén reactivo de todas las respuestas rápidas (globales + personalizadas cargadas de Supabase o predeterminadas)
let rawQuickReplies = [...DEFAULT_QUICK_REPLIES];

/**
 * Obtiene la lista resuelta de respuestas rápidas para un operador/agente específico.
 * Lógica de resolución:
 * 1. Incluye las respuestas institucionales globales (agentId es null o vacío).
 * 2. Si el operador tiene una versión personalizada (agentId coincide con el suyo),
 *    ésta toma PRECEDENCIA y sobrescribe la versión global para dicho operador.
 * 3. Las personalizaciones de OTRAS operadoras quedan excluidas.
 *
 * @param {string|null} [agentId] ID o username del operador activo (ej: 'daguilera', 'vjacques')
 * @returns {Array<Object>} Lista de respuestas rápidas resueltas para este operador
 */
export function getContactCenterQuickReplies(agentId = null) {
    const norm = normalizeAgentId(agentId);

    // Separar globales de institucionales y personalizadas
    const globals = rawQuickReplies.filter(r => !r.agentId);
    const personals = norm ? rawQuickReplies.filter(r => normalizeAgentId(r.agentId) === norm) : [];

    const resultMap = new Map();

    // 1. Cargar institucionales globales activas (excluyendo las marcadas isDeleted)
    globals.forEach(g => {
        if (g.isDeleted) return;
        const key = g.shortcut.toLowerCase();
        resultMap.set(key, {
            ...g,
            isPersonal: false,
            scope: 'all'
        });
    });

    // 2. Sobrescribir, añadir u ocultar según las personalizadas del operador actual
    personals.forEach(p => {
        const key = p.shortcut.toLowerCase();
        if (p.isDeleted) {
            resultMap.delete(key);
            return;
        }
        const existingGlobal = resultMap.get(key);
        const hasFallback = Boolean(existingGlobal);
        resultMap.set(key, {
            ...p,
            isPersonal: true,
            scope: 'me',
            hasGlobalFallback: hasFallback,
            hasInstitutionalBase: hasFallback,
            originalGlobalContent: existingGlobal ? existingGlobal.content : null
        });
    });

    return Array.from(resultMap.values()).sort((a, b) => a.title.localeCompare(b.title));
}

/**
 * Busca coincidencia exacta O(1) de atajo (ej: "dan" o "rx") para el operador activo.
 * @param {string} cmd Comando ingresado (con o sin barra, ej: "/rx" o "rx")
 * @param {string|null} [agentId] ID del operador activo
 */
export function findQuickReplyByShortcut(cmd, agentId = null) {
    if (!cmd) return null;
    const cleanCmd = cmd.replace(/^\//, '').toLowerCase().trim();
    if (!cleanCmd) return null;

    const list = getContactCenterQuickReplies(agentId);
    return list.find(r => r.shortcut.toLowerCase() === cleanCmd) || null;
}

/**
 * Filtra respuestas rápidas en memoria para el operador activo según término de búsqueda o categoría
 * @param {string} query Término de búsqueda
 * @param {string|null} [agentId] ID del operador activo
 * @param {string} [categoryFilter] 'all' | 'me' | 'institutional' | categoría específica
 */
export function filterQuickReplies(query, agentId = null, categoryFilter = 'all') {
    let list = getContactCenterQuickReplies(agentId);

    // Filtro por categoría o ámbito
    if (categoryFilter === 'me') {
        list = list.filter(r => r.isPersonal);
    } else if (categoryFilter === 'institutional') {
        list = list.filter(r => !r.isPersonal);
    } else if (categoryFilter && categoryFilter !== 'all') {
        list = list.filter(r => r.category === categoryFilter);
    }

    if (!query) return list;
    const clean = query.replace(/^\//, '').toLowerCase().trim();
    if (!clean) return list;

    return list.filter(r => 
        r.shortcut.toLowerCase().startsWith(clean) ||
        r.shortcut.toLowerCase().includes(clean) ||
        r.title.toLowerCase().includes(clean) ||
        r.content.toLowerCase().includes(clean) ||
        (r.category && r.category.toLowerCase().includes(clean))
    );
}

/**
 * Sincroniza en background con la tabla contact_center_quick_replies en Supabase.
 * Integra todas las filas institucionales y personalizadas existentes.
 * @param {string|null} [agentId] ID del operador activo
 */
export async function syncQuickRepliesFromDb(agentId = null) {
    try {
        const { data, error } = await supabase
            .from('contact_center_quick_replies')
            .select('*')
            .order('title', { ascending: true });

        if (!error && data && data.length > 0) {
            const mappedDb = data.map(d => ({
                id: String(d.id || d.shortcut),
                dbId: d.id,
                shortcut: d.shortcut,
                title: d.title,
                content: d.content,
                category: d.category || 'general',
                agentId: d.agent_id ? normalizeAgentId(d.agent_id) : null,
                isDeleted: Boolean(d.is_deleted)
            }));

            // Combinar DEFAULT_QUICK_REPLIES con la base de datos
            // Si la DB tiene un registro para ese shortcut y ese agentId, la DB tiene prioridad
            const mergedMap = new Map();
            DEFAULT_QUICK_REPLIES.forEach(item => {
                const k = `${normalizeAgentId(item.agentId)}_${item.shortcut.toLowerCase()}`;
                mergedMap.set(k, { ...item, agentId: item.agentId ? normalizeAgentId(item.agentId) : null });
            });
            mappedDb.forEach(item => {
                const k = `${normalizeAgentId(item.agentId)}_${item.shortcut.toLowerCase()}`;
                mergedMap.set(k, item);
            });

            rawQuickReplies = Array.from(mergedMap.values());
            return getContactCenterQuickReplies(agentId);
        }
    } catch (e) {
        console.warn('[QuickReplies] Fallback a respuestas en memoria estática:', e);
    }
    return getContactCenterQuickReplies(agentId);
}

/**
 * Guarda o actualiza una respuesta rápida con mapeo por usuario ('me') o institucional ('all').
 * @param {Object} params
 * @param {string|number} [params.id] ID existente
 * @param {string} params.shortcut Atajo de teclado (ej: "saludo", "rx")
 * @param {string} params.title Título identificador
 * @param {string} params.content Contenido del mensaje
 * @param {string} [params.category] Categoría
 * @param {'me'|'all'} params.scope 'me' = Solo para mí (no afecta a los demás) | 'all' = Cambiar para todos
 * @param {string} params.agentId ID del operador actual (ej: "daguilera", "vjacques")
 * @param {string} [params.originalShortcut] Atajo original si fue renombrado
 */
export async function saveQuickReply({
    id,
    shortcut,
    title,
    content,
    category = 'general',
    scope = 'me',
    agentId,
    originalShortcut = null
}) {
    const cleanShortcut = (shortcut || '').replace(/^\//, '').toLowerCase().trim();
    if (!cleanShortcut) throw new Error('El atajo es obligatorio (ej: rx o saludo)');
    if (!content?.trim()) throw new Error('El contenido del mensaje no puede estar vacío');

    const normAgentId = normalizeAgentId(agentId);
    const targetAgentId = scope === 'me' ? normAgentId : null;

    if (scope === 'me' && !targetAgentId) {
        throw new Error('No se pudo determinar el usuario actual para guardar de forma personal.');
    }

    try {
        // 1. Verificar si ya existe en Supabase un registro para este shortcut y este scope
        let query = supabase
            .from('contact_center_quick_replies')
            .select('id, shortcut, agent_id')
            .eq('shortcut', cleanShortcut);

        if (targetAgentId) {
            query = query.eq('agent_id', targetAgentId);
        } else {
            query = query.is('agent_id', null);
        }

        const { data: existingRows } = await query;
        const existingRow = existingRows && existingRows.length > 0 ? existingRows[0] : null;

        if (existingRow?.id) {
            // Actualizar registro existente (reactivándolo si estaba eliminado)
            const { error: updErr } = await supabase
                .from('contact_center_quick_replies')
                .update({
                    title: title || cleanShortcut,
                    content,
                    category,
                    shortcut: cleanShortcut,
                    is_deleted: false
                })
                .eq('id', existingRow.id);

            if (updErr) throw updErr;
        } else {
            // Insertar nuevo registro
            const { error: insErr } = await supabase
                .from('contact_center_quick_replies')
                .insert({
                    shortcut: cleanShortcut,
                    title: title || cleanShortcut,
                    content,
                    category,
                    agent_id: targetAgentId,
                    is_deleted: false
                });

            if (insErr) throw insErr;
        }

        // Si se renombró el shortcut y existía un registro personal con el atajo viejo, limpiarlo
        if (originalShortcut && originalShortcut.toLowerCase() !== cleanShortcut && targetAgentId) {
            await supabase
                .from('contact_center_quick_replies')
                .delete()
                .eq('shortcut', originalShortcut.toLowerCase())
                .eq('agent_id', targetAgentId);
        }

        // 2. Refrescar datos desde DB
        await syncQuickRepliesFromDb(normAgentId);
        return getContactCenterQuickReplies(normAgentId);
    } catch (err) {
        console.error('[QuickReplies] Error persistiendo en base de datos:', err);
        throw new Error(err?.message || 'No se pudo guardar la respuesta rápida en la base de datos.');
    }
}

/**
 * Elimina o restablece una plantilla / respuesta rápida del Contact Center.
 * @param {Object} qr Objeto de la respuesta rápida a eliminar o restablecer
 * @param {string} agentId ID del operador actual
 * @param {Object} [options]
 * @param {'delete'|'reset'} [options.mode='delete'] 'reset' vuelve a la institucional; 'delete' elimina la plantilla
 * @param {'me'|'all'} [options.scope] 'me' elimina solo para el agente; 'all' elimina para todo el Contact Center
 */
export async function deleteOrResetQuickReply(qr, agentId, options = {}) {
    const normAgentId = normalizeAgentId(agentId);
    const cleanShortcut = (qr.shortcut || '').replace(/^\//, '').toLowerCase().trim();
    const mode = options.mode || 'delete';
    const targetScope = options.scope || (qr.isPersonal ? 'me' : 'all');

    const upsertTombstone = async (targetAgent) => {
        let q = supabase
            .from('contact_center_quick_replies')
            .select('id')
            .eq('shortcut', cleanShortcut);
        q = targetAgent ? q.eq('agent_id', targetAgent) : q.is('agent_id', null);
        const { data: rows } = await q;
        const existingId = rows?.[0]?.id;

        if (existingId) {
            const { error } = await supabase
                .from('contact_center_quick_replies')
                .update({ is_deleted: true })
                .eq('id', existingId);
            if (error) throw error;
        } else {
            const { error } = await supabase
                .from('contact_center_quick_replies')
                .insert({
                    shortcut: cleanShortcut,
                    title: qr.title || cleanShortcut,
                    content: qr.content || '[eliminado]',
                    category: qr.category || 'general',
                    agent_id: targetAgent,
                    is_deleted: true,
                });
            if (error) throw error;
        }
    };

    try {
        if (mode === 'reset') {
            if (qr.dbId && !isNaN(Number(qr.dbId))) {
                const { error } = await supabase.from('contact_center_quick_replies').delete().eq('id', qr.dbId);
                if (error) throw error;
            } else if (normAgentId) {
                const { error } = await supabase
                    .from('contact_center_quick_replies')
                    .delete()
                    .eq('shortcut', cleanShortcut)
                    .eq('agent_id', normAgentId);
                if (error) throw error;
            }
        } else if (targetScope === 'all') {
            // Eliminar para todo el Contact Center
            if (normAgentId) {
                await supabase
                    .from('contact_center_quick_replies')
                    .delete()
                    .eq('shortcut', cleanShortcut)
                    .eq('agent_id', normAgentId);
            }
            const existsInDefaultsGlobal = DEFAULT_QUICK_REPLIES.some(
                d => !d.agentId && d.shortcut.toLowerCase() === cleanShortcut
            );
            if (existsInDefaultsGlobal) {
                await upsertTombstone(null);
            } else {
                const { error } = await supabase
                    .from('contact_center_quick_replies')
                    .delete()
                    .eq('shortcut', cleanShortcut)
                    .is('agent_id', null);
                if (error) throw error;
            }
            // Si también existía un saludo precargado por defecto para este agente, ocultarlo también
            const existsInDefaultsPersonal = normAgentId && DEFAULT_QUICK_REPLIES.some(
                d => normalizeAgentId(d.agentId) === normAgentId && d.shortcut.toLowerCase() === cleanShortcut
            );
            if (existsInDefaultsPersonal) {
                await upsertTombstone(normAgentId);
            }
        } else {
            // targetScope === 'me': Eliminar / ocultar solo para este agente
            if (!normAgentId) throw new Error('No se pudo identificar al agente actual.');
            const hasGlobalOrDefault = Boolean(qr.hasGlobalFallback || qr.hasInstitutionalBase)
                || rawQuickReplies.some(r => !r.agentId && !r.isDeleted && r.shortcut.toLowerCase() === cleanShortcut)
                || DEFAULT_QUICK_REPLIES.some(
                    d => d.shortcut.toLowerCase() === cleanShortcut
                        && (!d.agentId || normalizeAgentId(d.agentId) === normAgentId)
                );

            if (hasGlobalOrDefault) {
                await upsertTombstone(normAgentId);
            } else {
                const { error } = await supabase
                    .from('contact_center_quick_replies')
                    .delete()
                    .eq('shortcut', cleanShortcut)
                    .eq('agent_id', normAgentId);
                if (error) throw error;
            }
        }

        await syncQuickRepliesFromDb(normAgentId);
        return getContactCenterQuickReplies(normAgentId);
    } catch (err) {
        console.error('[QuickReplies] Error eliminando o restableciendo plantilla:', err);
        throw new Error(err?.message || 'No se pudo eliminar la plantilla.');
    }
}
