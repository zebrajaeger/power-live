const http = require('http');
const path = require('path');
const fs = require('fs');
const mqtt = require('mqtt');

const MQTT_HOST = process.env.MQTT_HOST || '192.168.178.2';
const MQTT_PORT = Number(process.env.MQTT_PORT || 1883);
const MQTT_TOPIC = process.env.MQTT_TOPIC || '/power';
const HTTP_PORT = Number(process.env.PORT || 3000);
const HISTORY_FILE = path.join(__dirname, 'data', 'history.ndjson');
const HISTORY_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const FLUSH_INTERVAL_MS = 5_000;

const mqttClient = mqtt.connect({ host: MQTT_HOST, port: MQTT_PORT });

const sseClients = new Set();
const history = [];
let pendingWrites = [];
let flushTimer = null;

ensureHistoryDir();
loadHistoryFromFile();

function ensureHistoryDir() {
  fs.mkdirSync(path.dirname(HISTORY_FILE), { recursive: true });
}

function loadHistoryFromFile() {
  try {
    if (!fs.existsSync(HISTORY_FILE)) return;
    const content = fs.readFileSync(HISTORY_FILE, 'utf-8');
    const cutoff = Date.now() - HISTORY_MAX_AGE_MS;
    content
      .split('\n')
      .filter(Boolean)
      .forEach((line) => {
        try {
          const obj = JSON.parse(line);
          if (obj.ts && obj.ts >= cutoff) history.push(obj);
        } catch {
          /* ignore bad line */
        }
      });
    // trim in case file had more than 24h
    while (history.length && history[0].ts < cutoff) history.shift();
  } catch (err) {
    console.error('History load error:', err.message);
  }
}

function scheduleFlush() {
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    flushPending();
  }, FLUSH_INTERVAL_MS);
}

function flushPending() {
  if (!pendingWrites.length) return;
  const lines = pendingWrites.map((obj) => `${JSON.stringify(obj)}\n`).join('');
  pendingWrites = [];
  fs.appendFile(HISTORY_FILE, lines, (err) => {
    if (err) console.error('History append error:', err.message);
  });
}

function addToHistory(entry) {
  history.push(entry);
  pendingWrites.push(entry);
  scheduleFlush();
  const cutoff = Date.now() - HISTORY_MAX_AGE_MS;
  while (history.length && history[0].ts < cutoff) {
    history.shift();
  }
}

function isDateLike(value) {
  if (typeof value !== 'string') return false;
  return /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(value) || /\d{4}-\d{2}-\d{2}/.test(value);
}

function asNumber(value, keyHint = '') {
  if (value == null) return null;
  const lowerKey = String(keyHint).toLowerCase();
  if (isDateLike(value) || /(date|time|dayid|ts|timestamp)/.test(lowerKey)) return null;

  if (typeof value === 'string') {
    const match = value.match(/[-+]?\d+[\d\s]*([\.,]\d+)?/);
    if (!match) return null;
    const normalized = match[0].replace(/\s+/g, '').replace(',', '.');
    const n = Number(normalized);
    return Number.isNaN(n) ? null : n;
  }
  const n = Number(value);
  return Number.isNaN(n) ? null : n;
}

function scanNumbers(obj, phases = {}, energyPhases = {}) {
  let firstNumeric = null;
  if (Array.isArray(obj)) {
    // map index 0/1/2 to L1/L2/L3 if plausible
    ['l1', 'l2', 'l3'].forEach((label, idx) => {
      const num = asNumber(obj[idx]);
      if (num != null) phases[label] = num;
    });
    for (const val of obj) {
      if (val && typeof val === 'object') {
        const nested = scanNumbers(val, phases, energyPhases);
        if (nested.firstNumeric != null && firstNumeric == null) firstNumeric = nested.firstNumeric;
      } else {
        const num = asNumber(val);
        if (num != null && firstNumeric == null) firstNumeric = num;
      }
    }
    return { firstNumeric, phases, energyPhases };
  }

  if (!obj || typeof obj !== 'object') return { firstNumeric, phases, energyPhases };

  for (const [keyRaw, val] of Object.entries(obj)) {
    const key = String(keyRaw).toLowerCase();
    const num = asNumber(val, key);

    // Phase container with power field (e.g., L1:{power:89})
    if (/^(l1|phase1|p1)$/.test(key) && val && typeof val === 'object') {
      const p = asNumber(val.power ?? val.p ?? val.value, key);
      if (p != null) phases.l1 = p;
      const e = asNumber(val.total_day ?? val.energy_day ?? val.wh ?? val.kwh, 'energy');
      if (e != null) energyPhases.l1 = e;
    }
    if (/^(l2|phase2|p2)$/.test(key) && val && typeof val === 'object') {
      const p = asNumber(val.power ?? val.p ?? val.value, key);
      if (p != null) phases.l2 = p;
      const e = asNumber(val.total_day ?? val.energy_day ?? val.wh ?? val.kwh, 'energy');
      if (e != null) energyPhases.l2 = e;
    }
    if (/^(l3|phase3|p3)$/.test(key) && val && typeof val === 'object') {
      const p = asNumber(val.power ?? val.p ?? val.value, key);
      if (p != null) phases.l3 = p;
      const e = asNumber(val.total_day ?? val.energy_day ?? val.wh ?? val.kwh, 'energy');
      if (e != null) energyPhases.l3 = e;
    }

    // Phasen-Erkennung
    if (/^(l1|phase1|p1)$/.test(key) && num != null) phases.l1 = num;
    if (/^(l2|phase2|p2)$/.test(key) && num != null) phases.l2 = num;
    if (/^(l3|phase3|p3)$/.test(key) && num != null) phases.l3 = num;

    // Total-Erkennung
    if (/total_power|totalpower/.test(key) && num != null) {
      return { firstNumeric: num, phases, energyPhases };
    }

    if (/total|gesamt|sum/.test(key) && num != null) {
      return { firstNumeric: num, phases, energyPhases };
    }
    if (/^(power|watt|watts|p_total|ptotal|p)$/.test(key) && num != null) {
      firstNumeric = firstNumeric ?? num;
    }

    if (num != null && firstNumeric == null) firstNumeric = num;

    // Rekursiv in Objekte/Arrays
    if (val && typeof val === 'object') {
      const nested = scanNumbers(val, phases, energyPhases);
      if (nested.firstNumeric != null && firstNumeric == null) {
        firstNumeric = nested.firstNumeric;
      }
    }
  }

  return { firstNumeric, phases, energyPhases };
}

function normalizePayload(payload) {
  const text = payload.toString('utf8').trim();
  if (!text) return { total: null, phases: {}, value: null, raw: '' };

  const direct = asNumber(text);
  if (direct != null) {
    return { total: direct, value: direct, phases: {}, raw: direct };
  }

  try {
    const data = JSON.parse(text);
    if (typeof data === 'number') return { total: data, value: data, phases: {}, raw: data };
    if (data && typeof data === 'object') {
      const { firstNumeric, phases, energyPhases } = scanNumbers(data, {}, {});
      const total =
        asNumber(data.total_power, 'total_power') ??
        asNumber(data.total, 'total') ??
        asNumber(data.sum, 'sum') ??
        asNumber(data.power, 'power') ??
        asNumber(data.watt, 'watt') ??
        firstNumeric ??
        (Object.keys(phases).length ? Object.values(phases).reduce((a, b) => a + b, 0) : null);
      const value = total ?? firstNumeric;
      const energyTotal =
        asNumber(data.total_day, 'total_day') ??
        asNumber(data.energy_day, 'energy_day') ??
        asNumber(data.wh, 'wh') ??
        asNumber(data.kwh, 'kwh');
      return { total, value, phases, energyTotal, energyPhases, raw: data };
    }
    return { total: null, value: null, phases: {}, raw: data };
  } catch {
    return { total: null, value: null, phases: {}, raw: text };
  }
}

function broadcast(message) {
  const payload = `data: ${JSON.stringify(message)}\n\n`;
  for (const res of sseClients) {
    res.write(payload);
  }
}

mqttClient.on('connect', () => {
  console.log(`Connected to MQTT ${MQTT_HOST}:${MQTT_PORT}, subscribing to ${MQTT_TOPIC}`);
  mqttClient.subscribe(MQTT_TOPIC, (err) => {
    if (err) console.error('Subscribe error:', err.message);
  });
});

mqttClient.on('message', (topic, payload) => {
  const normalized = normalizePayload(payload);
  const message = { ts: Date.now(), topic, ...normalized };
  addToHistory(message);
  broadcast(message);
});

mqttClient.on('error', (err) => {
  console.error('MQTT error:', err.message);
});

function serveStatic(filePath, res) {
  const resolved = path.join(__dirname, 'public', filePath);
  fs.readFile(resolved, (err, data) => {
    if (err) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    const ext = path.extname(resolved).toLowerCase();
    const type = {
      '.html': 'text/html; charset=utf-8',
      '.js': 'application/javascript; charset=utf-8',
      '.css': 'text/css; charset=utf-8',
      '.json': 'application/json; charset=utf-8',
    }[ext] || 'text/plain; charset=utf-8';
    res.writeHead(200, { 'Content-Type': type });
    res.end(data);
  });
}

const server = http.createServer((req, res) => {
  if (!req.url) {
    res.writeHead(400);
    res.end('Bad request');
    return;
  }

  const url = new URL(req.url, `http://${req.headers.host}`);

  if (url.pathname === '/events') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'Access-Control-Allow-Origin': '*',
    });
    res.write('retry: 3000\n\n');
    sseClients.add(res);
    req.on('close', () => sseClients.delete(res));
    return;
  }

  if (url.pathname === '/history') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(history));
    return;
  }

  const filePath = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
  serveStatic(filePath, res);
});

server.listen(HTTP_PORT, () => {
  console.log(`UI available on http://localhost:${HTTP_PORT}`);
});

function shutdown() {
  console.log('\nShutting down...');
  flushPending();
  server.close(() => process.exit(0));
  mqttClient.end(true);
  for (const res of sseClients) {
    res.end();
  }
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
