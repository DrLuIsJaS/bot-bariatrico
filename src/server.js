require('dotenv').config();
const express = require('express');
const bodyParser = require('body-parser');
const { handleIncomingMessage } = require('./whatsappWebhook');
const { runFollowups } = require('./services/followupService');

const app = express();
const PORT = process.env.PORT || 3000;
const VERIFY_TOKEN = process.env.WA_VERIFY_TOKEN;

app.use(bodyParser.json());

// Verificación del webhook (GET)
app.get('/webhook/whatsapp', (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  if (mode && token && mode === 'subscribe' && token === VERIFY_TOKEN) {
    console.log('WEBHOOK_VERIFIED');
    res.status(200).send(challenge);
  } else {
    res.sendStatus(403);
  }
});

// Recepción de mensajes (POST)
app.post('/webhook/whatsapp', async (req, res) => {
  try {
    await handleIncomingMessage(req.body);
  } catch (err) {
    console.error('Error handling message', err);
  }
  // WhatsApp exige 200 rápido
  res.sendStatus(200);
});

// Endpoint para job de seguimiento (cron de Render)
app.post('/jobs/followups', async (req, res) => {
  try {
    await runFollowups();
    res.status(200).send('ok');
  } catch (err) {
    console.error('Error running followups', err);
    res.sendStatus(500);
  }
});

app.listen(PORT, () => {
  console.log(`Server listening on port ${PORT}`);
});
