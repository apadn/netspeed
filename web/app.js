(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const ui = {
    startBtn: $('startBtn'),
    startLabel: $('startLabel'),
    phase: $('phase'),
    value: $('readingValue'),
    unit: $('readingUnit'),
    sub: $('readingSub'),
    gauge: $('gaugeValue'),
    gaugeBox: $('gaugeBox'),
    hint: $('hint'),
    version: $('version'),
    status: $('status'),
    statusText: $('statusText'),
    themeToggle: $('themeToggle'),
    themeColor: $('themeColor'),
    cards: {
      ping: { value: $('pingValue'), detail: $('pingDetail'), bar: $('pingBar') },
      download: { value: $('downloadValue'), detail: $('downloadDetail'), bar: $('downloadBar') },
      upload: { value: $('uploadValue'), detail: $('uploadDetail'), bar: $('uploadBar') },
    },
  };

  const ARC = 2 * Math.PI * 100 * 0.75;
  const CIRCUMFERENCE = 2 * Math.PI * 100;
  const GRAD = {
    idle: 'url(#gradIdle)',
    ping: 'url(#gradPing)',
    download: 'url(#gradDownload)',
    upload: 'url(#gradUpload)',
    done: 'url(#gradDone)',
  };
  const PHASE = {
    idle: '准备就绪',
    ping: '正在测试延迟',
    download: '正在测试下载',
    upload: '正在测试上传',
    done: '测速完成',
    error: '测速失败',
  };

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const mean = (arr) => arr.reduce((a, b) => a + b, 0) / (arr.length || 1);
  const speedScore = (mbps) => clamp(Math.log10(1 + Math.max(0, mbps)) / 3, 0, 1);
  const pingScore = (rtt) => clamp(1 - rtt / 200, 0, 1);

  let running = false;
  let uploadPayload = null;

  function setGauge(mode, score) {
    ui.gauge.setAttribute('stroke', GRAD[mode] || GRAD.idle);
    ui.gauge.setAttribute('stroke-dasharray', `${(clamp(score, 0, 1) * ARC).toFixed(2)} ${CIRCUMFERENCE.toFixed(2)}`);
  }

  function setPhase(mode) {
    ui.phase.textContent = PHASE[mode] || mode;
    if (mode === 'idle') setGauge('idle', 0);
    if (mode === 'done' || mode === 'error') setGauge(mode, 1);
  }

  function setReading(value, unit, sub) {
    ui.value.textContent = value;
    ui.unit.textContent = unit;
    if (sub !== undefined) ui.sub.textContent = sub;
    ui.gaugeBox.setAttribute('aria-label', `${ui.phase.textContent} ${value} ${unit}`);
  }

  function setBusy(busy) {
    running = busy;
    ui.startBtn.disabled = busy;
    ui.startLabel.textContent = busy ? '测速中…' : '重新测速';
    ui.status.classList.toggle('busy', busy);
  }

  function makeSampler() {
    const samples = [];
    return {
      push(bytes) {
        samples.push({ t: performance.now(), bytes });
      },
      speed(windowMs = 800) {
        if (samples.length < 2) return 0;
        const last = samples[samples.length - 1];
        let first = samples[0];
        for (const s of samples) {
          if (s.t >= last.t - windowMs) { first = s; break; }
        }
        const dt = (last.t - first.t) / 1000;
        return dt > 0 ? ((last.bytes - first.bytes) * 8) / dt / 1e6 : 0;
      },
      average(skipMs = 900) {
        if (samples.length < 2) return 0;
        const last = samples[samples.length - 1];
        const threshold = samples[0].t + skipMs;
        let first = samples[0];
        for (const s of samples) {
          if (s.t >= threshold) { first = s; break; }
        }
        const dt = (last.t - first.t) / 1000;
        if (dt <= 0) return this.speed();
        return ((last.bytes - first.bytes) * 8) / dt / 1e6;
      },
    };
  }

  async function testPing(onTick) {
    const rtts = [];
    for (let i = 0; i < 12; i++) {
      const t0 = performance.now();
      const url = `/api/ping?t=${t0.toFixed(3)}&cb=${Math.random().toString(36).slice(2)}`;
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) throw new Error('延迟接口不可用');
      await res.json();
      const rtt = performance.now() - t0;
      rtts.push(rtt);
      onTick(rtt);
      await sleep(100);
    }
    const sorted = [...rtts].sort((a, b) => a - b);
    let jitter = 0;
    for (let i = 1; i < rtts.length; i++) jitter += Math.abs(rtts[i] - rtts[i - 1]);
    jitter /= rtts.length - 1;
    return { min: sorted[0], avg: mean(rtts), max: sorted[sorted.length - 1], jitter };
  }

  async function testDownload(onTick, durationMs = 8000) {
    const sampler = makeSampler();
    const url = `/api/download?cb=${Math.random().toString(36).slice(2)}`;
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok || !res.body) throw new Error('下载接口不可用');

    const reader = res.body.getReader();
    let bytes = 0;
    const started = performance.now();
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        sampler.push(bytes);
        onTick(sampler.speed());
        if (performance.now() - started >= durationMs) break;
      }
    } finally {
      try { await reader.cancel(); } catch (_) { /* connection already closed */ }
    }
    return sampler.average();
  }

  function getUploadPayload() {
    if (uploadPayload) return uploadPayload;
    const piece = new Uint8Array(4 * 1024 * 1024);
    let seed = 0x2f6e2b1;
    for (let i = 0; i < piece.length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      piece[i] = seed >>> 24;
    }
    const parts = [];
    for (let i = 0; i < 8; i++) parts.push(piece);
    uploadPayload = new Blob(parts, { type: 'application/octet-stream' });
    return uploadPayload;
  }

  function uploadOnce(blob, onProgress) {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', `/api/upload?cb=${Math.random().toString(36).slice(2)}`, true);
      let last = 0;
      xhr.upload.onprogress = (e) => {
        last = e.loaded;
        onProgress(e.loaded);
      };
      xhr.onload = () => resolve(last || blob.size);
      xhr.onerror = () => reject(new Error('上传请求失败'));
      xhr.send(blob);
    });
  }

  async function testUpload(onTick, durationMs = 8000) {
    const sampler = makeSampler();
    const payload = getUploadPayload();
    const started = performance.now();
    let total = 0;
    while (performance.now() - started < durationMs) {
      const sent = await uploadOnce(payload, (n) => {
        sampler.push(total + n);
        onTick(sampler.speed());
      });
      total += sent;
    }
    return sampler.average();
  }

  function renderPing(r) {
    ui.cards.ping.value.textContent = r.avg.toFixed(1);
    ui.cards.ping.detail.textContent = `最低 ${r.min.toFixed(1)} · 最高 ${r.max.toFixed(1)} · 抖动 ${r.jitter.toFixed(1)} ms`;
    ui.cards.ping.bar.style.width = `${(pingScore(r.avg) * 100).toFixed(1)}%`;
  }

  function renderSpeed(kind, mbps) {
    ui.cards[kind].value.textContent = mbps.toFixed(1);
    ui.cards[kind].detail.textContent = `≈ ${(mbps / 8).toFixed(1)} MB/s`;
    ui.cards[kind].bar.style.width = `${(speedScore(mbps) * 100).toFixed(1)}%`;
  }

  function resetResults() {
    Object.keys(ui.cards).forEach((key) => {
      ui.cards[key].value.textContent = '--';
      ui.cards[key].detail.textContent = '等待测试';
      ui.cards[key].bar.style.width = '0%';
    });
  }

  async function run() {
    if (running) return;
    setBusy(true);
    resetResults();
    setGauge('idle', 0);

    try {
      setPhase('ping');
      setReading('--', 'ms', '采样 12 次');
      const ping = await testPing((rtt) => {
        setReading(rtt.toFixed(1), 'ms', '往返时延');
        setGauge('ping', pingScore(rtt));
      });
      renderPing(ping);

      setPhase('download');
      setReading('0.0', 'Mbps', '正在接收数据');
      const down = await testDownload((mbps) => {
        setReading(mbps.toFixed(1), 'Mbps', '实时下载速度');
        setGauge('download', speedScore(mbps));
      });
      renderSpeed('download', down);

      setPhase('upload');
      setReading('0.0', 'Mbps', '正在发送数据');
      const up = await testUpload((mbps) => {
        setReading(mbps.toFixed(1), 'Mbps', '实时上传速度');
        setGauge('upload', speedScore(mbps));
      });
      renderSpeed('upload', up);

      setPhase('done');
      setReading(down.toFixed(1), 'Mbps', `上传 ${up.toFixed(1)} Mbps · 延迟 ${ping.avg.toFixed(1)} ms`);
      ui.hint.textContent = '测速完成，可随时重新测试';
    } catch (err) {
      setPhase('error');
      setReading('--', 'Mbps', '');
      ui.hint.textContent = `测速未完成：${err.message}`;
      setGauge('idle', 0);
    } finally {
      setBusy(false);
    }
  }

  function applyTheme(mode) {
    if (mode) document.documentElement.setAttribute('data-theme', mode);
    else document.documentElement.removeAttribute('data-theme');
    const systemDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    const dark = mode === 'dark' || (!mode && systemDark);
    ui.themeColor.setAttribute('content', dark ? '#000000' : '#f2f2f7');
  }

  function savedTheme() {
    try { return localStorage.getItem('netspeed-theme'); } catch (_) { return null; }
  }

  function setupTheme() {
    const saved = savedTheme();
    applyTheme(saved === 'light' || saved === 'dark' ? saved : null);

    ui.themeToggle.addEventListener('click', () => {
      const current = document.documentElement.getAttribute('data-theme');
      const isDark = current === 'dark' || (!current && window.matchMedia('(prefers-color-scheme: dark)').matches);
      const next = isDark ? 'light' : 'dark';
      applyTheme(next);
      try { localStorage.setItem('netspeed-theme', next); } catch (_) { /* storage disabled */ }
    });

    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
      if (!savedTheme()) applyTheme(null);
    });
  }

  async function checkHealth() {
    try {
      const res = await fetch('/healthz', { cache: 'no-store' });
      if (!res.ok) throw new Error('unhealthy');
      ui.status.classList.remove('off');
      ui.statusText.textContent = '服务正常';
    } catch (_) {
      ui.status.classList.add('off');
      ui.statusText.textContent = '服务不可用';
    }
  }

  async function init() {
    setupTheme();
    ui.startBtn.addEventListener('click', run);

    try {
      const res = await fetch('/api/version', { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        ui.version.textContent = `v${data.version}`;
      }
    } catch (_) { /* version stays blank */ }

    await checkHealth();
    setInterval(checkHealth, 15000);
  }

  init();
})();
