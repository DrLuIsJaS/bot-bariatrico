const dayjs = require('dayjs');
const { getPendingFollowups, updateConversation } = require('./supabaseService');
const { sendWhatsAppText } = require('./whatsappService');

const CLINIC_FOLLOWUP_START = 8;  // 8:00
const CLINIC_FOLLOWUP_END = 20;   // 20:00

async function runFollowups() {
  const now = dayjs().tz('America/Mexico_City');
  const pending = await getPendingFollowups(now.toISOString());

  for (const conv of pending) {
    const hour = now.hour();
    if (hour < CLINIC_FOLLOWUP_START || hour >= CLINIC_FOLLOWUP_END) {
      // reprogramar para mañana 8:00
      const next = now.add(1, 'day').hour(CLINIC_FOLLOWUP_START).minute(0).second(0);
      await updateConversation(conv.id, { followup_due_at: next.toISOString() });
      continue;
    }

    const body = `Hola ${conv.patient_name || ''} 👋

Ayer platicamos sobre la cirugía bariátrica con el Dr. Luis Javier González.
Solo quería saber si te gustaría agendar tu consulta de valoración o si tienes alguna otra duda en la que te pueda ayudar.`;

    await sendWhatsAppText(conv.phone, body.trim());
    await updateConversation(conv.id, { followup_done: true });
  }
}

module.exports = { runFollowups };
