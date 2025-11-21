const { google } = require('googleapis');
const dayjs = require('dayjs');

const serviceAccountJson = JSON.parse(process.env.GOOGLE_SERVICE_ACCOUNT_JSON);
const calendarId = process.env.GOOGLE_CALENDAR_ID; // tu calendario
const clinicTimeZone = 'America/Mexico_City';

const auth = new google.auth.GoogleAuth({
  credentials: serviceAccountJson,
  scopes: ['https://www.googleapis.com/auth/calendar']
});
const calendar = google.calendar({ version: 'v3', auth });

function getClinicSlotsForDate(date) {
  const d = dayjs(date);
  const weekday = d.day(); // 0 domingo, 6 sábado

  if (weekday === 0) return []; // domingo cerrado

  const slots = [];
  if (weekday >= 1 && weekday <= 5) {
    // L-V 10–14 y 16–20
    for (let h = 10; h < 14; h++) slots.push({ hour: h });
    for (let h = 16; h < 20; h++) slots.push({ hour: h });
  } else if (weekday === 6) {
    // sábado 9–13
    for (let h = 9; h < 13; h++) slots.push({ hour: h });
  }
  return slots;
}

async function getAvailableSlots(date) {
  const d = dayjs(date).tz(clinicTimeZone);
  const slots = getClinicSlotsForDate(d);

  if (!slots.length) return [];

  const startOfDay = d.startOf('day').toISOString();
  const endOfDay = d.endOf('day').toISOString();

  const eventsRes = await calendar.events.list({
    calendarId,
    timeMin: startOfDay,
    timeMax: endOfDay,
    singleEvents: true,
    orderBy: 'startTime'
  });

  const events = eventsRes.data.items || [];
  const busyTimes = events.map(e => ({
    start: dayjs(e.start.dateTime || e.start.date),
    end: dayjs(e.end.dateTime || e.end.date)
  }));

  const freeSlots = [];

  for (const slot of slots) {
    const start = d.hour(slot.hour).minute(0).second(0);
    const end = start.add(60, 'minute');

    const overlaps = busyTimes.some(b => {
      return start.isBefore(b.end) && end.isAfter(b.start);
    });

    if (!overlaps) {
      freeSlots.push({
        startIso: start.toISOString(),
        label: start.format('HH:mm')
      });
    }
  }

  return freeSlots.slice(0, 3); // 3 opciones máximo
}

async function createCalendarEvent({ patient_full_name, phone, startIso }) {
  const start = dayjs(startIso);
  const end = start.add(60, 'minute');

  const res = await calendar.events.insert({
    calendarId,
    requestBody: {
      summary: `Consulta valoración cirugía bariátrica - ${patient_full_name}`,
      description: `Paciente WhatsApp: ${phone}`,
      start: {
        dateTime: start.toISOString(),
        timeZone: clinicTimeZone
      },
      end: {
        dateTime: end.toISOString(),
        timeZone: clinicTimeZone
      }
    }
  });

  return res.data.id;
}

module.exports = {
  getAvailableSlots,
  createCalendarEvent
};
