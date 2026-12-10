const RANGES = {
    '1h': 3600e3,
    '6h': 6 * 3600e3,
    '24h': 86400e3,
    '7d': 7 * 86400e3
};

let currentRange = '1h';
let chart = null;
let timer = null;

const $ = id => document.getElementById(id);

// ---------- Configuración ----------

const DEFAULT_BASE = 'https://script.google.com/macros/s/AKfycbwv23B9se5ADYOp6g0dExFYH0nbcS025etOhRHOeURo1ffzcT_G-S2f3iHQGFfAItQF/exec';
const getBase = () => localStorage.getItem('apiBase') || DEFAULT_BASE;

$('apiBase').value = getBase();
$('btnSave').onclick = () => {
    localStorage.setItem('apiBase', $('apiBase').value.trim());
    load();
};

// ---------- Formato ----------

const fmtTime = ms => new Date(ms).toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' });
const fmtDateTime = ms => new Date(ms).toLocaleString('es', {
    day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit'
});
const fmtAxis = (ms, rangeMs) => rangeMs > 86400e3
    ? new Date(ms).toLocaleDateString('es', { day: '2-digit', month: '2-digit' })
    : fmtTime(ms);

// ---------- Datos ----------

function fetchData(rangeMs) {
    return new Promise((resolve, reject) => {
        const to = Date.now();
        const from = to - rangeMs;
        const cb = 'cb_' + Math.random().toString(36).slice(2);
        const s = document.createElement('script');

        const cleanup = () => {
            delete window[cb];
            s.remove();
            clearTimeout(timer);
        };
        const timer = setTimeout(() => { cleanup(); reject(new Error('tiempo agotado')); }, 15000);

        window[cb] = data => { cleanup(); resolve(data); };
        s.onerror = () => { cleanup(); reject(new Error('no se pudo conectar')); };
        s.src = `${getBase()}?from=${from}&to=${to}&callback=${cb}`;
        document.head.appendChild(s);
    });
}

function downsample(samples, rangeMs, maxPoints = 1000) {
    const bucket = Math.max(1000, Math.ceil(rangeMs / maxPoints));
    const map = new Map();
    for (const s of samples) {
        const key = Math.floor(s.timestamp / bucket) * bucket;
        const acc = map.get(key) || { sum: 0, n: 0 };
        acc.sum += Number(s.bpm);
        acc.n++;
        map.set(key, acc);
    }
    return [...map.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([t, a]) => ({ x: t + bucket / 2, y: Math.round(a.sum / a.n) }));
}

// ---------- Render ----------

function renderStats(samples) {
    if (!samples.length) {
        $('sMin').textContent = $('sAvg').textContent = $('sMax').textContent = '--';
        $('sN').textContent = '0';
        return null;
    }
    const bpms = samples.map(s => Number(s.bpm));
    const min = Math.min(...bpms);
    const max = Math.max(...bpms);
    const avg = Math.round(bpms.reduce((a, b) => a + b, 0) / bpms.length);
    $('sMin').textContent = min;
    $('sMax').textContent = max;
    $('sAvg').textContent = avg;
    $('sN').textContent = samples.length;
    return { min, max };
}

function renderNotes(notes) {
    const list = $('notes');
    list.innerHTML = '';
    if (!notes.length) {
        list.innerHTML = '<li>Sin actividades registradas</li>';
        return;
    }
    for (const n of [...notes].sort((a, b) => b.timestamp - a.timestamp)) {
        const li = document.createElement('li');
        li.textContent = `${fmtDateTime(n.timestamp)}: ${n.text}`;
        list.appendChild(li);
    }
}

function renderChart(payload, rangeMs) {
    const to = Date.now();
    const from = to - rangeMs;
    const samples = payload.samples || [];
    const notes = payload.notes || [];

    const stats = renderStats(samples);
    renderNotes(notes);

    const points = downsample(samples, rangeMs);
    const noteMarks = notes
        .filter(n => n.timestamp >= from && n.timestamp <= to)
        .map(n => ({ x: n.timestamp, y: 40, text: n.text }));

    const data = {
        datasets: [
            {
                label: 'BPM',
                data: points,
                parsing: false,
                borderColor: '#e53935',
                backgroundColor: 'rgba(229,57,53,.15)',
                fill: true,
                pointRadius: 0,
                borderWidth: 1.5,
                tension: 0.25
            },
            {
                label: 'Actividad',
                type: 'scatter',
                data: noteMarks,
                parsing: false,
                pointStyle: 'triangle',
                pointRadius: 7,
                backgroundColor: '#1565c0'
            }
        ]
    };

    const options = {
        animation: false,
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'nearest', intersect: false },
        scales: {
            x: {
                type: 'linear',
                min: from,
                max: to,
                ticks: { maxTicksLimit: 6, callback: v => fmtAxis(v, rangeMs) }
            },
            y: {
                min: 40,
                max: 150,
                title: { display: true, text: 'bpm', color: '#9ca3af' },
                ticks: { color: '#9ca3af', stepSize: 25 },
                grid: { display: true, color: 'rgba(156,163,175,0.35)', lineWidth: 1 }
            }
        },
        plugins: {
            legend: { display: false },
            tooltip: {
                callbacks: {
                    title: items => fmtDateTime(items[0].parsed.x),
                    label: ctx => ctx.dataset.type === 'scatter' ? ctx.raw.text : `${ctx.parsed.y} bpm`
                }
            }
        }
    };

    if (chart) {
        chart.data = data;
        chart.options = options;
        chart.update('none');
    } else {
        chart = new Chart($('chart'), { type: 'line', data, options });
    }
}

// ---------- Carga ----------

async function load() {
    const rangeMs = RANGES[currentRange];
    const cacheKey = `cache_${currentRange}`;
    $('status').textContent = 'Cargando…';

    try {
        const payload = await fetchData(rangeMs);
        localStorage.setItem(cacheKey, JSON.stringify(payload));
        renderChart(payload, rangeMs);
        $('status').textContent = `Actualizado ${fmtDateTime(Date.now())}`;
    } catch (err) {
        const cached = localStorage.getItem(cacheKey);
        if (cached) {
            renderChart(JSON.parse(cached), rangeMs);
            $('status').textContent = 'Sin conexión: mostrando la última copia guardada';
        } else {
            $('status').textContent = `Error al cargar: ${err.message}`;
        }
    }
}

// ---------- Eventos ----------

document.querySelectorAll('[data-range]').forEach(btn => {
    btn.onclick = () => {
        currentRange = btn.dataset.range;
        document.querySelectorAll('[data-range]').forEach(b =>
            b.classList.toggle('active', b === btn));
        load();
    };
});

$('btnRefresh').onclick = load;

function startAutoRefresh() {
    clearInterval(timer);
    timer = setInterval(() => { if (!document.hidden) load(); }, 60_000);
}
document.addEventListener('visibilitychange', () => {
    if (!document.hidden) load();
});

if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js');
}

load();
startAutoRefresh();