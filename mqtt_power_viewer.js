// Simple MQTT subscriber to view power consumption values.
// Requires: npm install mqtt

const mqtt = require('mqtt');

const HOST = process.env.MQTT_HOST || '192.168.178.2';
const PORT = Number(process.env.MQTT_PORT || 1883);
const TOPIC = process.env.MQTT_TOPIC || '/power';
const URL = `mqtt://${HOST}:${PORT}`;

function formatPayload(buffer) {
  const text = buffer.toString('utf8').trim();
  try {
    const data = JSON.parse(text);
    if (typeof data === 'number') return `${data}`;
    if (data && typeof data === 'object') {
      for (const key of ['power', 'value', 'watt', 'watts']) {
        if (typeof data[key] === 'number') return `${data[key]}`;
      }
    }
    return text;
  } catch {
    return text;
  }
}

const client = mqtt.connect(URL);

client.on('connect', () => {
  console.log(`Connected to ${URL}, subscribing to ${TOPIC}`);
  client.subscribe(TOPIC, (err) => {
    if (err) console.error('Subscribe error:', err.message);
  });
});

client.on('message', (topic, message) => {
  const ts = new Date().toISOString().replace('T', ' ').replace('Z', '');
  console.log(`${ts} | ${topic} | ${formatPayload(message)}`);
});

client.on('error', (err) => {
  console.error('MQTT error:', err.message);
});

const stop = () => {
  console.log('\nStopping...');
  client.end(true, () => process.exit(0));
};

process.on('SIGINT', stop);
process.on('SIGTERM', stop);
