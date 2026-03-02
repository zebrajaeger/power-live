import 'https://cdn.jsdelivr.net/npm/chartjs-adapter-date-fns@3';

const statusEl = document.getElementById('status');
const headerTimeEl = document.getElementById('header-time');
const currentTotalEl = document.getElementById('current-total');
const phaseEl = {
  l1: document.getElementById('p-l1'),
  l2: document.getElementById('p-l2'),
  l3: document.getElementById('p-l3'),
};
const energyTotalEl = document.getElementById('energy-total');
const energyPhaseEl = {
  l1: document.getElementById('e-l1'),
  l2: document.getElementById('e-l2'),
  l3: document.getElementById('e-l3'),
};
const chartCtx = document.getElementById('chart').getContext('2d');
const rangeControls = document.getElementById('range-controls');
const seriesControls = document.getElementById('series-controls');

const ranges = ['5m', '1h', '24h', 'today'];
const STORAGE_KEYS = {
  range: 'power_range',
  series: 'power_series_visibility',
};

function loadRange() {
  const stored = localStorage.getItem(STORAGE_KEYS.range);
  if (stored && ranges.includes(stored)) return stored;
  return '5m';
}

function loadSeriesVisibility() {
  const fallback = { total: true, l1: false, l2: false, l3: false };
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEYS.series) || '');
    if (!raw || typeof raw !== 'object') return fallback;
    return {
      total: raw.total !== false,
      l1: raw.l1 === true,
      l2: raw.l2 === true,
      l3: raw.l3 === true,
    };
  } catch {
    return fallback;
  }
}

const series = {
  total: [],
  l1: [],
  l2: [],
  l3: [],
};
let range = loadRange();
let seriesVisibility = loadSeriesVisibility();

async function loadHistory() {
  try {
    const res = await fetch('/history');
    if (!res.ok) return;
    const items = await res.json();
    items.forEach((entry) => addHistoryPoint(entry));
    pruneData();
    chart.update('none');
  } catch {
    // ignore
  }
}

function alignToFiveMinutes(ts) {
  const d = new Date(ts);
  d.setSeconds(0, 0);
  const m = d.getMinutes();
  const remainder = m % 5;
  if (remainder !== 0) d.setMinutes(m - remainder + 5);
  return d.getTime();
}
const chart = new Chart(chartCtx, {
  type: 'line',
  data: {
    datasets: [
      {
        label: 'Summe',
        data: series.total,
        borderColor: '#ff9f40',
        backgroundColor: 'rgba(255, 159, 64, 0.12)',
        tension: 0.25,
        pointRadius: 0,
        borderWidth: 2,
        hidden: !seriesVisibility.total,
      },
      {
        label: 'L1',
        data: series.l1,
        borderColor: '#5ac85a',
        backgroundColor: 'rgba(90, 200, 90, 0.12)',
        tension: 0.25,
        pointRadius: 0,
        borderWidth: 1.6,
        hidden: !seriesVisibility.l1,
      },
      {
        label: 'L2',
        data: series.l2,
        borderColor: '#4bc0ff',
        backgroundColor: 'rgba(75, 192, 255, 0.1)',
        tension: 0.25,
        pointRadius: 0,
        borderWidth: 1.6,
        hidden: !seriesVisibility.l2,
      },
      {
        label: 'L3',
        data: series.l3,
        borderColor: '#9966ff',
        backgroundColor: 'rgba(153, 102, 255, 0.1)',
        tension: 0.25,
        pointRadius: 0,
        borderWidth: 1.6,
        hidden: !seriesVisibility.l3,
      },
    ],
  },
  options: {
    locale: 'de-DE',
    responsive: true,
    animation: false,
    plugins: {
      legend: { display: false },
      tooltip: {
        enabled: true,
        callbacks: {
          title: (items) => items.map((i) => new Date(i.parsed.x).toLocaleTimeString('de-DE', { hour12: false })),
        },
      },
    },
    scales: {
      x: {
        type: 'time',
        time: { unit: 'minute', tooltipFormat: 'HH:mm:ss' },
        grid: { color: 'rgba(255,255,255,0.08)' },
        ticks: {
          color: '#9fb4ff',
          callback: (val) => new Date(val).toLocaleTimeString('de-DE', { hour12: false, hour: '2-digit', minute: '2-digit' }),
          stepSize: 1,
        },
      },
      y: {
        grid: { color: 'rgba(255,255,255,0.08)' },
        ticks: {
          color: '#9fb4ff',
          callback: (val) => `${Number(val).toLocaleString('de-DE')} W`,
        },
        min: 0,
      },
    },
  },
});

function prettyNumber(value, suffix) {
  const n = Number(value);
  if (!Number.isNaN(n)) {
    const formatted = n.toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    return `${formatted} ${suffix}`.trim();
  }
  return String(value);
}

function prettyValue(value) {
  return prettyNumber(value, 'W');
}

function prettyEnergy(value) {
  return prettyNumber(value, 'Wh');
}

function updateChart(entry) {
  const t = entry.ts;
  if (entry.total != null && !Number.isNaN(Number(entry.total))) {
    series.total.push({ x: t, y: Number(entry.total) });
  }
  if (entry.phases) {
    ['l1', 'l2', 'l3'].forEach((key) => {
      const v = entry.phases[key];
      if (v != null && !Number.isNaN(Number(v))) {
        series[key].push({ x: t, y: Number(v) });
      }
    });
  }
  pruneData();
  chart.update('none');
}

function addHistoryPoint(entry) {
  const t = entry.ts;
  if (entry.total != null && !Number.isNaN(Number(entry.total))) {
    series.total.push({ x: t, y: Number(entry.total) });
  }
  if (entry.phases) {
    ['l1', 'l2', 'l3'].forEach((key) => {
      const v = entry.phases[key];
      if (v != null && !Number.isNaN(Number(v))) {
        series[key].push({ x: t, y: Number(v) });
      }
    });
  }
}

function rangeStart() {
  const now = Date.now();
  if (range === '5m') return now - 5 * 60 * 1000;
  if (range === '1h') {
    const end = alignToFiveMinutes(now);
    return end - 60 * 60 * 1000;
  }
  if (range === '24h') return now - 24 * 60 * 60 * 1000;
  if (range === 'today') {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    return start.getTime();
  }
  return null;
}

function rangeEnd() {
  if (range === '1h') return alignToFiveMinutes(Date.now());
  if (range === 'today') {
    const end = new Date();
    end.setHours(24, 0, 0, 0);
    return end.getTime();
  }
  return null;
}

function updateTimeScale() {
  const xScale = chart.options.scales.x;
  // Tick-Schritt je Range
  if (range === '5m') {
    xScale.time.unit = 'minute';
    xScale.time.displayFormats = { minute: 'HH:mm' };
    xScale.ticks.stepSize = 1; // 1 Minute
  } else if (range === '1h') {
    xScale.time.unit = 'minute';
    xScale.time.displayFormats = { minute: 'HH:mm' };
    xScale.ticks.stepSize = 5; // alle 5 Minuten
  } else if (range === '24h') {
    xScale.time.unit = 'hour';
    xScale.time.displayFormats = { hour: 'HH:mm' };
    xScale.ticks.stepSize = 1; // jede Stunde
  } else if (range === 'today') {
    xScale.time.unit = 'hour';
    xScale.time.displayFormats = { hour: 'HH:mm' };
    xScale.ticks.stepSize = 1; // jede Stunde
  }
}

function setRange(next) {
  if (!ranges.includes(next) || next === range) return;
  range = next;
  localStorage.setItem(STORAGE_KEYS.range, range);
  document.querySelectorAll('.range-controls button').forEach((b) => b.classList.toggle('active', b.dataset.range === range));
  pruneData();
  updateTimeScale();
  chart.update('none');
}

function setSeriesVisibility(key, visible) {
  const datasetIndex = ['total', 'l1', 'l2', 'l3'].indexOf(key);
  if (datasetIndex < 0) return;
  const meta = chart.getDatasetMeta(datasetIndex);
  meta.hidden = visible ? false : true;
  chart.data.datasets[datasetIndex].hidden = meta.hidden;
  seriesVisibility[key] = visible;
  localStorage.setItem(STORAGE_KEYS.series, JSON.stringify(seriesVisibility));
  // Buttons syncen
  document.querySelectorAll('.series-controls button').forEach((b) => {
    if (b.dataset.series === key) b.classList.toggle('active', visible);
  });
  chart.update('none');
}

function pruneData() {
  const cutoff = rangeStart();
  const allSeries = Object.values(series);
  if (cutoff != null) {
    for (const arr of allSeries) {
      while (arr.length && arr[0].x < cutoff) {
        arr.shift();
      }
    }
    chart.options.scales.x.min = cutoff;
  } else {
    chart.options.scales.x.min = undefined;
  }
  const max = rangeEnd();
  chart.options.scales.x.max = max ?? undefined;
}

function updateCurrent(entry) {
  const total = entry.total != null ? entry.total : entry.value;
  currentTotalEl.textContent = total != null ? prettyValue(total) : '–';
  const phases = entry.phases || {};
  phaseEl.l1.textContent = `L1: ${phases.l1 != null ? prettyValue(phases.l1) : '–'}`;
  phaseEl.l2.textContent = `L2: ${phases.l2 != null ? prettyValue(phases.l2) : '–'}`;
  phaseEl.l3.textContent = `L3: ${phases.l3 != null ? prettyValue(phases.l3) : '–'}`;

  const energyTotal = entry.energyTotal;
  energyTotalEl.textContent = energyTotal != null ? prettyEnergy(energyTotal) : '–';
  const ePhases = entry.energyPhases || {};
  energyPhaseEl.l1.textContent = `L1: ${ePhases.l1 != null ? prettyEnergy(ePhases.l1) : '–'}`;
  energyPhaseEl.l2.textContent = `L2: ${ePhases.l2 != null ? prettyEnergy(ePhases.l2) : '–'}`;
  energyPhaseEl.l3.textContent = `L3: ${ePhases.l3 != null ? prettyEnergy(ePhases.l3) : '–'}`;
  headerTimeEl.textContent = new Date(entry.ts).toLocaleTimeString('de-DE', { hour12: false });
}

function connect() {
  const es = new EventSource('/events');
  statusEl.textContent = 'Verbunden';

  es.onmessage = (event) => {
    const entry = JSON.parse(event.data);
    if (entry.total == null && entry.value == null && (!entry.phases || Object.keys(entry.phases).length === 0)) return;
    updateCurrent(entry);
    updateChart(entry);
  };

  es.onerror = () => {
    statusEl.textContent = 'Verbindung getrennt – neu verbinden...';
  };

  es.onopen = () => {
    statusEl.textContent = 'Verbunden';
  };
}

function setupRanges() {
  rangeControls?.addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    const next = btn.dataset.range;
    if (!next) return;
    setRange(next);
  });

  // Click auf Chart: nächster Range in Reihenfolge
  chartCtx.canvas.addEventListener('click', (evt) => {
    // Nur umschalten, wenn nicht auf Buttons geklickt wurde
    const target = evt.target;
    if (target.closest('.chart-controls')) return;
    const idx = ranges.indexOf(range);
    const next = ranges[(idx + 1) % ranges.length];
    setRange(next);
  });
}

function setupSeriesControls() {
  seriesControls?.addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    const key = btn.dataset.series;
    if (!key) return;
    const willEnable = !btn.classList.contains('active');
    setSeriesVisibility(key, willEnable);
  });
}

connect();
setupRanges();
setupSeriesControls();
updateTimeScale();
loadHistory();

// Initial UI sync aus Storage
document.querySelectorAll('.range-controls button').forEach((b) => b.classList.toggle('active', b.dataset.range === range));
document.querySelectorAll('.series-controls button').forEach((b) => {
  const key = b.dataset.series;
  if (!key) return;
  b.classList.toggle('active', seriesVisibility[key]);
  // Sicherstellen, dass Chart-Visibility dem Stored-State entspricht
  setSeriesVisibility(key, seriesVisibility[key]);
});
