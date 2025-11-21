const { getOrCreateConversation, updateConversation, createAppointment } = require('./services/supabaseService');
const { sendWhatsAppText } = require('./services/whatsappService');
const { calculateIMC } = require('./services/imcService');
const { getAvailableSlots, createCalendarEvent } = require('./services/calendarService');

const CLINIC_INTERNAL_PHONE = process.env.CLINIC_INTERNAL_PHONE || '+527717330123';

// Helpers simples para entender mensajes
function containsYes(text) {
  return /si|sí|claro|ok|vale/i.test(text);
}

async function handleIncomingMessage(body) {
  const entry = body.entry?.[0];
  if (!entry) return;

  const change = entry.changes?.[0];
  if (!change) return;

  const messageObj = change.value.messages?.[0];
  if (!messageObj || messageObj.type !== 'text') return;

  const from = messageObj.from; // número del usuario
  const text = messageObj.text.body.trim();
  const profileName = change.value.contacts?.[0]?.profile?.name || null;

  let conv = await getOrCreateConversation(from, profileName);

  // actualizar último mensaje
  conv = await updateConversation(conv.id, {
    last_user_message: text,
    last_user_message_at: new Date().toISOString()
  });

  const state = conv.state;

  if (state === 'ask_name') {
    await updateConversation(conv.id, {
      patient_name: text,
      state: 'ask_goal'
    });

    const msg = `Mucho gusto, ${text} 😊

¿Buscas información sobre cirugía bariátrica o quieres agendar una consulta de valoración?`;
    await sendWhatsAppText(from, msg);
    return;
  }

  if (state === 'ask_goal') {
    // no clasificamos con IA, solo texto libre
    await updateConversation(conv.id, { state: 'ask_for_whom' });

    const msg = `Perfecto, ${conv.patient_name || ''}.

La cirugía, ¿la estás considerando para ti o para otra persona (familiar, pareja, etc.)?`;
    await sendWhatsAppText(from, msg);
    return;
  }

  if (state === 'ask_for_whom') {
    let forWhom = 'self';
    if (/otra|mamá|mama|papa|papá|espos|hij|amig/i.test(text)) {
      forWhom = 'other';
    }

    await updateConversation(conv.id, {
      for_whom: forWhom,
      state: 'ask_data'
    });

    const msg = `Para orientarte mejor y saber si, en principio, podría ser candidato(a) a cirugía de pérdida de peso, ¿me compartes por favor:

• Peso (en kg)
• Estatura (en metros)
• Edad
• Y si tiene alguna enfermedad importante (diabetes, hipertensión, apnea del sueño, etc.)`;
    await sendWhatsAppText(from, msg);
    return;
  }

  if (state === 'ask_data') {
    // muy simple: extraer números. Si quieres lo refinamos luego con IA.
    const numbers = text.match(/[\d\.]+/g) || [];
    let weight_kg = conv.weight_kg;
    let height_m = conv.height_m;
    let age = conv.age;

    if (!weight_kg && numbers[0]) weight_kg = parseFloat(numbers[0]);
    if (!height_m && numbers[1]) height_m = parseFloat(numbers[1]);
    if (!age && numbers[2]) age = parseInt(numbers[2]);

    const comorbidities = text; // guardamos tal cual

    const imc = calculateIMC(weight_kg, height_m);
    const isCandidate = imc && imc >= 30;

    await updateConversation(conv.id, {
      weight_kg,
      height_m,
      age,
      comorbidities,
      imc,
      is_candidate: isCandidate,
      state: 'after_imc',
      followup_due_at: isCandidate
        ? null
        : null // si quieres seguimiento también aquí, lo defines luego
    });

    if (isCandidate) {
      const msg = `Ok ${conv.patient_name}. Por los datos que me das, el IMC es aproximadamente de ${imc}, por lo que sí es candidato(a) a la cirugía de pérdida de peso.

Para poder realizar este tipo de cirugías se necesita una valoración completa con el equipo multidisciplinario y algunos estudios. En esa consulta se ve tu caso a detalle y se define si lo ideal para ti es manga, bypass, balón intragástrico u otra opción.

¿Gustas que te agende una consulta de valoración o necesitas más información?`;
      await sendWhatsAppText(from, msg);
    } else {
      const msg = `Gracias por los datos, ${conv.patient_name || ''}.

Con esa información, el IMC es aproximadamente de ${imc}. En nuestro caso, somos una clínica enfocada exclusivamente en cirugía bariátrica, y estas cirugías se reservan para pacientes con obesidad más severa (generalmente IMC mayor a 30).

Por este motivo, en tu caso no serías candidato(a) a una cirugía de pérdida de peso.

Lo más recomendable es que acudas con un nutriólogo o un bariatra clínico, quienes pueden ayudarte con un plan alimenticio o manejo con medicamentos. Desafortunadamente nosotros no contamos con ese servicio.

¿Puedo ayudarte con alguna otra información?`;
      await sendWhatsAppText(from, msg);
      // podrías marcar estado como 'closed'
      await updateConversation(conv.id, { state: 'closed' });
    }
    return;
  }

  if (state === 'after_imc') {
    // aquí interpretamos consulta vs más info
    if (/consulta|cita|valoraci/i.test(text)) {
      await updateConversation(conv.id, { state: 'ask_date' });

      const msg = `Perfecto, ${conv.patient_name} 👍

¿Para qué día te gustaría tu consulta de valoración?`;
      await sendWhatsAppText(from, msg);
      return;
    } else {
      // más información
      await updateConversation(conv.id, { state: 'info_menu' });

      const msg = `Claro.

La consulta de valoración tiene un costo de 1,200 pesos y dura aproximadamente una hora y media. En esa consulta se platica sobre todas las opciones para bajar de peso: manga gástrica, bypass gástrico, balón intragástrico y medicamentos.

¿Te gustaría agendar una consulta o deseas más información?`;
      await sendWhatsAppText(from, msg);
      return;
    }
  }

  if (state === 'info_menu') {
    // si menciona costo/cirugía/protocolo puedes enviar más detalle
    if (/cirug/i.test(text) || /manga|bypass/i.test(text)) {
      const msg1 = `En relación al costo de las cirugías, este varía dependiendo del tipo de cirugía a la que seas candidato(a) y del hospital donde decidas operarte.

Para que tengas una idea:
• La manga gástrica inicia desde 70 mil pesos.
• El bypass gástrico desde 85 mil pesos.

Estos montos incluyen 1 noche de hospitalización y el equipo de grapeo que se utiliza en la cirugía.`;
      await sendWhatsAppText(from, msg1);

      const msg2 = `El costo que te comenté es el de la cirugía.

Adicionalmente, hay un costo del protocolo previo y del seguimiento, que incluye:
• Estudios de laboratorio
• Endoscopia
• Valoración por el equipo multidisciplinario
• Consultas de seguimiento después de la cirugía

En total, todo este protocolo suele estar aproximadamente entre 18 y 20 mil pesos.`;
      await sendWhatsAppText(from, msg2);

      const msg3 = `¿Te gustaría agendar una consulta o deseas más información?`;
      await sendWhatsAppText(from, msg3);
      return;
    }

    if (/consulta|cita|valora/i.test(text)) {
      await updateConversation(conv.id, { state: 'ask_date' });
      const msg = `Perfecto, ${conv.patient_name}.

¿Para qué día te gustaría tu consulta de valoración?`;
      await sendWhatsAppText(from, msg);
      return;
    }

    const msg = `¿Te gustaría agendar una consulta o deseas más información?`;
    await sendWhatsAppText(from, msg);
    return;
  }

  if (state === 'ask_date') {
    // guardamos la fecha textual y pedimos a calendarService opciones
    const dateStr = text; // por ahora el paciente pone "jueves 25" etc. Luego lo afinamos.
    // aquí deberías parsear dateStr a una fecha real; para no alargar, asumir que te manda YYYY-MM-DD
    const slots = await getAvailableSlots(dateStr);

    if (!slots.length) {
      const msg = `Ese día no tengo horarios disponibles dentro del horario de la clínica.

¿Te gustaría intentar con otra fecha?`;
      await sendWhatsAppText(from, msg);
      return;
    }

    await updateConversation(conv.id, {
      state: 'choose_time',
      temp_date: dateStr
    });

    let optionsText = 'Para ese día tengo estos horarios disponibles:\n\n';
    slots.forEach((s, i) => {
      optionsText += `${i + 1}) ${s.label}\n`;
    });
    optionsText += `\nResponde con el número del horario que prefieras.`;

    // guardamos slots en memoria de algún modo; por simplicidad, volvemos a calcular luego según índice
    await sendWhatsAppText(from, optionsText);
    return;
  }

  if (state === 'choose_time') {
    const index = parseInt(text) - 1;
    const dateStr = conv.temp_date;
    const slots = await getAvailableSlots(dateStr);

    if (!slots[index]) {
      await sendWhatsAppText(from, 'No reconocí ese horario. Por favor responde con el número de alguna de las opciones.');
      return;
    }

    const chosen = slots[index];

    await updateConversation(conv.id, {
      state: 'ask_full_name',
      temp_slot_iso: chosen.startIso
    });

    const msg = `Listo, te reservo el horario de ${chosen.label}.

¿Me compartes por favor tu nombre completo para registrar la cita?`;
    await sendWhatsAppText(from, msg);
    return;
  }

  if (state === 'ask_full_name') {
    const fullName = text;
    const startIso = conv.temp_slot_iso;

    // crear evento en calendar
    const eventId = await createCalendarEvent({
      patient_full_name: fullName,
      phone: from,
      startIso
    });

    await createAppointment({
      conversation_id: conv.id,
      patient_full_name: fullName,
      phone: from,
      scheduled_for: startIso,
      calendar_event_id: eventId
    });

    await updateConversation(conv.id, {
      patient_full_name: fullName,
      consultation_scheduled: true,
      state: 'scheduled',
      followup_due_at: null
    });

    const msg = `Perfecto, ${fullName} 🙌

Tu consulta de valoración quedó agendada para ${startIso} (hora de Pachuca), con el Dr. Luis Javier González, en GBC Gastro Bariatric Center.

En un momento, alguien de nuestro equipo se comunicará contigo para confirmar tu cita y resolver cualquier duda adicional.`;
    await sendWhatsAppText(from, msg);

    // Aviso interno al consultorio
    const internalMsg = `Nuevo paciente agendado para consulta de valoración de cirugía bariátrica:

• Nombre: ${fullName}
• WhatsApp: ${from}
• Fecha y hora: ${startIso}

Favor de comunicarse para confirmar la cita.`;
    await sendWhatsAppText(CLINIC_INTERNAL_PHONE, internalMsg);

    return;
  }

  if (state === 'scheduled' || state === 'closed') {
    const msg = `Gracias por tu mensaje.

Cuando lo desees puedes escribirnos por este medio para agendar una consulta de valoración o resolver cualquier otra duda que tengas.`;
    await sendWhatsAppText(from, msg);
    return;
  }
}

module.exports = { handleIncomingMessage };
