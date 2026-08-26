const CANVAS_STYLES = {
  classic: { font: "Arial", bold: true, fontSize: 96, primary: "#ffffff", outline: "#000000", outlineWidth: 9, boxed: false, karaoke: false },
  yellow: { font: "Arial", bold: true, fontSize: 100, primary: "#ffe000", outline: "#000000", outlineWidth: 10, boxed: false },
  boxed: { font: "Arial", bold: true, fontSize: 86, primary: "#ffffff", outline: "#000000", outlineWidth: 4, boxed: true, boxColor: "rgba(0,0,0,0.55)" },
  karaoke: { font: "Arial", bold: true, fontSize: 98, primary: "#ffffff", spoken: "#ffe000", outline: "#000000", outlineWidth: 10, karaoke: true }
};

function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const THEMES = {
  nebula: { colors: ["#1b1035", "#3b1d6e", "#0c1330"], speed: 0.05, stars: true },
  sunset: { colors: ["#2b1055", "#ff7e5f", "#feb47b"], speed: 0.04, stars: false },
  ocean: { colors: ["#021b2e", "#0a6e8c", "#023b4a"], speed: 0.05, stars: false },
  forest: { colors: ["#08260f", "#1f7a3d", "#0b3d1a"], speed: 0.045, stars: false },
  cyberpunk: { colors: ["#1a0033", "#ff00c8", "#00e5ff"], speed: 0.07, stars: true },
  noir: { colors: ["#0a0a0a", "#2b2b2b", "#000000"], speed: 0.03, stars: false },
  paper: { colors: ["#efe7d6", "#d9c7a3", "#f5efe2"], speed: 0.02, stars: false }
};

function themeBackground(name) {
  const cfg = THEMES[name] || THEMES.nebula;
  const rng = mulberry32(hashStr(name));
  const particles = Array.from({ length: 70 }, () => ({
    x: rng(),
    y: rng(),
    r: 0.0015 + rng() * 0.006,
    sp: 0.02 + rng() * 0.07,
    a: 0.25 + rng() * 0.5
  }));
  return {
    async prepare() {},
    draw(g, W, H, t) {
      const off = (t * cfg.speed) % 1;
      const grd = g.createLinearGradient(0, 0, W, H);
      grd.addColorStop(0, cfg.colors[0]);
      grd.addColorStop(Math.min(1, 0.45 + off * 0.55), cfg.colors[1]);
      grd.addColorStop(1, cfg.colors[2] || cfg.colors[0]);
      g.fillStyle = grd;
      g.fillRect(0, 0, W, H);

      const cx = W * (0.5 + 0.38 * Math.sin(t * 0.3));
      const cy = H * (0.4 + 0.3 * Math.cos(t * 0.23));
      const rg = g.createRadialGradient(cx, cy, 0, cx, cy, H * 0.6);
      rg.addColorStop(0, "rgba(255,255,255,0.16)");
      rg.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = rg;
      g.fillRect(0, 0, W, H);

      if (cfg.stars) {
        for (const p of particles) {
          const y = (p.y + t * p.sp) % 1;
          const x = p.x * W;
          g.beginPath();
          g.arc(x, y * H, p.r * H, 0, Math.PI * 2);
          g.fillStyle = `rgba(255,255,255,${p.a})`;
          g.fill();
        }
      }
    }
  };
}

function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function videoBackground(url, isBlob) {
  const v = document.createElement("video");
  v.src = url;
  v.loop = true;
  v.muted = true;
  v.playsInline = true;
  if (!isBlob) v.crossOrigin = "anonymous";
  return {
    async prepare() {
      await new Promise((res, rej) => {
        const to = setTimeout(() => res(), 10000);
        v.oncanplay = () => {
          clearTimeout(to);
          v.play().catch(() => {});
          res();
        };
        v.onerror = () => {
          clearTimeout(to);
          rej(new Error("Could not load background video (likely blocked by CORS). Using a generated backdrop instead."));
        };
        v.load();
      });
    },
    draw(g, W, H) {
      const vw = v.videoWidth;
      const vh = v.videoHeight;
      if (!vw || !vh) {
        g.fillStyle = "#000";
        g.fillRect(0, 0, W, H);
        return;
      }
      const scale = Math.max(W / vw, H / vh);
      const dw = vw * scale;
      const dh = vh * scale;
      const dx = (W - dw) / 2;
      const dy = (H - dh) / 2;
      try {
        g.drawImage(v, dx, dy, dw, dh);
      } catch (_) {
        g.fillStyle = "#000";
        g.fillRect(0, 0, W, H);
      }
    }
  };
}

export function createBackground(opts) {
  if (opts && opts.type === "video" && opts.url) {
    return videoBackground(opts.url, opts.isBlob);
  }
  const name = (opts && opts.theme) || "nebula";
  return themeBackground(name);
}

function pickMime() {
  const cands = [
    "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
    "video/webm;codecs=vp9,opus",
    "video/webm;codecs=vp8,opus",
    "video/webm"
  ];
  for (const c of cands) {
    if (typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(c)) return c;
  }
  return "";
}

function combineBuffers(decoded, pauses, ctx) {
  const rate = decoded[0].sampleRate;
  const arrays = [];
  let total = 0;
  decoded.forEach((buf, i) => {
    const data = buf.getChannelData(0);
    arrays.push(data);
    total += data.length;
    if (i < pauses.length) {
      const sil = Math.round(((pauses[i] || 0) / 1000) * rate);
      arrays.push(new Float32Array(sil));
      total += sil;
    }
  });
  const out = ctx.createBuffer(1, total, rate);
  const d = out.getChannelData(0);
  let off = 0;
  for (const a of arrays) {
    d.set(a, off);
    off += a.length;
  }
  return out;
}

function roundRect(g, x, y, w, h, r) {
  if (g.roundRect) {
    g.beginPath();
    g.roundRect(x, y, w, h, r);
    return;
  }
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

function layoutWords(g, words, maxW, W, baseCenterY, lineH) {
  const spaceW = g.measureText(" ").width;
  const lines = [];
  let line = [];
  let curW = 0;
  for (const w of words) {
    const ww = g.measureText(w).width + spaceW;
    if (curW + ww > maxW && line.length) {
      lines.push(line);
      line = [];
      curW = 0;
    }
    line.push({ text: w, w: ww - spaceW });
    curW += ww;
  }
  if (line.length) lines.push(line);
  const out = [];
  const blockH = lines.length * lineH;
  const top = baseCenterY - blockH / 2 + lineH / 2;
  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i];
    const totalW = ln.reduce((a, o) => a + o.w, 0) + spaceW * (ln.length - 1);
    let x = W / 2 - totalW / 2;
    const y = top + i * lineH;
    for (const o of ln) {
      out.push({ text: o.text, x: x + o.w / 2, y, w: o.w });
      x += o.w + spaceW;
    }
  }
  return out;
}

function drawCaption(g, W, H, cues, t, styleKey, uppercase) {
  const cue = cues.find((c) => t >= c.start && t < c.end);
  if (!cue) return;
  const st = CANVAS_STYLES[styleKey] || CANVAS_STYLES.classic;
  const age = t - cue.start;
  const fade = Math.min(1, age / 0.09);
  const pop = 1 + 0.14 * (1 - Math.min(1, age / 0.18));
  const fs = st.fontSize * pop;
  g.font = `${st.bold ? "bold " : ""}${fs}px ${st.font}, Arial, sans-serif`;
  const maxW = W * 0.86;
  const lineH = fs * 1.12;
  const wordsRaw = cue.words.map((w) => (uppercase ? w.text.toUpperCase() : w.text));
  const layout = layoutWords(g, wordsRaw, maxW, W, H - 240, lineH);

  if (st.boxed) {
    let minX = Infinity,
      maxX = -Infinity,
      minY = Infinity,
      maxY = -Infinity;
    for (const o of layout) {
      const hw = o.w / 2;
      minX = Math.min(minX, o.x - hw);
      maxX = Math.max(maxX, o.x + hw);
      minY = Math.min(minY, o.y - lineH / 2);
      maxY = Math.max(maxY, o.y + lineH / 2);
    }
    const padX = fs * 0.5;
    const padY = fs * 0.3;
    roundRect(g, minX - padX, minY - padY, maxX - minX + padX * 2, maxY - minY + padY * 2, fs * 0.22);
    g.fillStyle = st.boxColor;
    g.fill();
  }

  g.globalAlpha = fade;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.lineJoin = "round";
  g.lineWidth = st.outlineWidth;
  g.strokeStyle = st.outline;
  for (const o of layout) {
    let color = st.primary;
    if (st.karaoke) {
      const wobj = cue.words.find((w) => (uppercase ? w.text.toUpperCase() : w.text) === o.text);
      const mid = wobj ? (wobj.t0 + wobj.t1) / 2 : 0;
      color = t >= mid ? st.spoken : st.primary;
    }
    g.strokeText(o.text, o.x, o.y);
    g.fillStyle = color;
    g.fillText(o.text, o.x, o.y);
  }
  g.globalAlpha = 1;
}

export async function renderVideo({ audioParts, pauses, words, cues, styleKey = "classic", uppercase = false, background, onProgress, cancel }) {
  if (typeof MediaRecorder === "undefined" || !document.createElement("canvas").captureStream) {
    throw new Error("Your browser does not support in-browser video recording. Use a recent Chrome, Edge, or Firefox.");
  }
  const AC = window.AudioContext || window.webkitAudioContext;
  const ctx = new AC();
  await ctx.resume();
  const decoded = [];
  for (let i = 0; i < audioParts.length; i++) {
    const ab = audioParts[i].buffer.slice(0);
    const buf = await ctx.decodeAudioData(ab);
    decoded.push(buf);
    if (onProgress) onProgress(`Decoded audio ${i + 1}/${audioParts.length}`);
  }
  const combined = combineBuffers(decoded, pauses, ctx);
  const totalDur = combined.duration;
  if (background && background.prepare) await background.prepare();

  const W = 1080;
  const H = 1920;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext("2d");

  const src = ctx.createBufferSource();
  src.buffer = combined;
  const audioDest = ctx.createMediaStreamDestination();
  src.connect(audioDest);
  src.connect(ctx.destination);

  const videoStream = canvas.captureStream(30);
  const outStream = new MediaStream([videoStream.getVideoTracks()[0], audioDest.stream.getAudioTracks()[0]]);
  const mime = pickMime();
  const rec = new MediaRecorder(outStream, mime ? { mimeType: mime, videoBitsPerSecond: 6000000 } : undefined);
  const chunks = [];
  rec.ondataavailable = (e) => {
    if (e.data && e.data.size) chunks.push(e.data);
  };
  const done = new Promise((res) => {
    rec.onstop = () => res(new Blob(chunks, { type: mime || "video/webm" }));
  });

  const lead = 0.15;
  const startTime = ctx.currentTime + lead;
  src.start(startTime);
  rec.start();

  return new Promise((resolve, reject) => {
    function frame() {
      if (cancel && cancel.cancelled) {
        try { src.stop(); } catch (_) {}
        try { rec.stop(); } catch (_) {}
        try { ctx.close(); } catch (_) {}
        return reject(new Error("cancelled"));
      }
      const t = ctx.currentTime - startTime;
      if (background && background.draw) background.draw(g, W, H, t);
      else {
        g.fillStyle = "#101018";
        g.fillRect(0, 0, W, H);
      }
      drawCaption(g, W, H, cues, t, styleKey, uppercase);
      if (t < totalDur + 0.6) {
        requestAnimationFrame(frame);
      } else {
        try { src.stop(); } catch (_) {}
        rec.stop();
        done.then((blob) => {
          try { ctx.close(); } catch (_) {}
          resolve(blob);
        });
      }
    }
    requestAnimationFrame(frame);
  });
}
