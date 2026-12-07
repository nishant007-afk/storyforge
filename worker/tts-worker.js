// Optional hosted TTS proxy for StoryForge (Cloudflare Worker).
//
// Direct in-browser synthesis only works in Microsoft Edge because the
// service requires an Edge user agent. This Worker bridges that gap for any
// browser: it speaks the same Edge TTS websocket protocol server-side
// (where the Edge user agent can be set) and exposes POST /api/tts with the
// same JSON contract as server/edge_tts_server.py:
//   request:  { segments: [{ text, voice, pitch, rate, pauseAfter }] }
//   response: { audioParts: [base64 mp3...], pauses: [...], words: [{t0,t1,text}] }
//
// Deploy (free tier is enough):
//   npx wrangler login
//   npx wrangler deploy
// Then set WORKER_TTS_URL in assets/tts.js to the deployed URL.

import { generateSecMsGec } from "../assets/sec-ms-gec.js";

const TRUSTED_TOKEN = "6A5AA1D4EAFF4E9FB37E23D68491D6F4";
const BASE_WSS =
  "wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1";
const EDGE_VERSION = "2-143.0.3650.75";
const EDGE_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0";
const MP3_BYTES_PER_SEC = 6000;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...CORS },
  });
}

function xTimestamp() {
  const d = new Date();
  const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const p = (n) => String(n).padStart(2, "0");
  return `${days[d.getUTCDay()]} ${months[d.getUTCMonth()]} ${p(d.getUTCDate())} ${d.getUTCFullYear()} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())} GMT+0000 (Coordinated Universal Time)`;
}

function escapeXml(text) {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function indexOfSub(haystack, needle) {
  outer: for (let i = 0; i <= haystack.length - needle.length; i++) {
    for (let j = 0; j < needle.length; j++) {
      if (haystack[i + j] !== needle[j]) continue outer;
    }
    return i;
  }
  return -1;
}

function concatBytes(parts) {
  let total = 0;
  for (const p of parts) total += p.length;
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

function bytesToB64(bytes) {
  let bin = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    bin += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(bin);
}

class EdgeTTSConnection {
  constructor() {
    this.ws = null;
    this.current = null;
  }

  async connect() {
    const url =
      `${BASE_WSS}?TrustedClientToken=${TRUSTED_TOKEN}` +
      `&ConnectionId=${crypto.randomUUID().replace(/-/g, "")}` +
      `&Sec-MS-GEC=${generateSecMsGec()}&Sec-MS-GEC-Version=${EDGE_VERSION}`;
    const resp = await fetch(url, {
      headers: {
        Upgrade: "websocket",
        "User-Agent": EDGE_UA,
        Origin: "chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold",
      },
    });
    if (!resp.webSocket) throw new Error("TTS websocket upgrade failed: " + resp.status);
    const ws = resp.webSocket;
    ws.accept();
    this.ws = ws;
    ws.addEventListener("message", (ev) => this.onMessage(ev));
    ws.addEventListener("close", () => {
      if (this.current && !this.current.settled) {
        this.settle(new Error("TTS connection closed mid-request"));
      }
    });
    ws.addEventListener("error", () => {
      if (this.current && !this.current.settled) {
        this.settle(new Error("TTS websocket error"));
      }
    });
    ws.send(
      `X-Timestamp:${xTimestamp()}\r\nContent-Type:application/json; charset=utf-8\r\nPath:speech.config\r\n\r\n` +
        JSON.stringify({
          context: {
            synthesis: {
              audio: {
                metadataoptions: { sentenceBoundaryEnabled: "false", wordBoundaryEnabled: "true" },
                outputFormat: "audio-24khz-48kbitrate-mono-mp3",
              },
            },
          },
        })
    );
  }

  settle(err, result) {
    const cur = this.current;
    if (!cur || cur.settled) return;
    cur.settled = true;
    clearTimeout(cur.timer);
    if (err) cur.reject(err);
    else cur.resolve(result);
  }

  onMessage(ev) {
    const cur = this.current;
    if (!cur || cur.settled) return;
    if (typeof ev.data === "string") {
      const msg = ev.data;
      if (msg.includes("Path:audio.metadata")) {
        try {
          const body = msg.slice(msg.indexOf("\r\n\r\n") + 4);
          const parsed = JSON.parse(body);
          for (const m of parsed.Metadata || []) {
            if (m.Type === "WordBoundary" && m.Data) {
              const t0 = Math.max(0, m.Data.Offset / 1e7);
              const t1 = t0 + m.Data.Duration / 1e7;
              const w = (m.Data.text && m.Data.text.Text) || "";
              if (w.trim()) cur.words.push({ t0, t1, text: w });
            }
          }
        } catch (_) {}
      } else if (msg.includes("Path:turn.end")) {
        if (!cur.audio.length) {
          this.settle(new Error("No audio received from TTS service"));
        } else {
          this.settle(null, { audio: concatBytes(cur.audio), words: cur.words });
        }
      }
      return;
    }
    const bytes = new Uint8Array(ev.data);
    const marker = new TextEncoder().encode("Path:audio\r\n");
    const idx = indexOfSub(bytes, marker);
    if (idx !== -1 && bytes.length > idx + marker.length) {
      let start = idx + marker.length;
      const eoh = indexOfSub(bytes.subarray(start), new TextEncoder().encode("\r\n\r\n"));
      if (eoh !== -1 && eoh < 200) start = idx + marker.length + eoh + 4;
      cur.audio.push(bytes.subarray(start));
    }
  }

  synthesize(text, voice, ratePct = 0, pitchPct = 0) {
    return new Promise((resolve, reject) => {
      this.current = { audio: [], words: [], settled: false, resolve, reject };
      this.current.timer = setTimeout(() => {
        this.settle(new Error("TTS request timed out"));
        try { this.ws.close(); } catch (_) {}
      }, 45000);
      const requestId = crypto.randomUUID().replace(/-/g, "");
      const pitchAttr = ` pitch='${pitchPct >= 0 ? "+" : ""}${pitchPct || 0}%'`;
      const ssml =
        "<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='en-US'>" +
        `<voice name='${voice}'>` +
        `<prosody rate='${ratePct >= 0 ? "+" : ""}${ratePct}%' volume='+0%'${pitchAttr}>` +
        escapeXml(text) +
        "</prosody></voice></speak>";
      this.ws.send(
        `X-RequestId:${requestId}\r\nContent-Type:application/ssml+xml\r\nX-Timestamp:${xTimestamp()}Z\r\nPath:ssml\r\n\r\n${ssml}`
      );
    });
  }

  close() {
    if (this.ws) {
      try { this.ws.close(); } catch (_) {}
      this.ws = null;
    }
  }
}

async function synthesize(segments) {
  const conn = new EdgeTTSConnection();
  await conn.connect();
  const audioParts = [];
  const pauses = [];
  const words = [];
  let cursor = 0;
  try {
    for (const seg of segments) {
      const text = (seg.text || "").trim();
      if (!text) continue;
      const r = await conn.synthesize(text, seg.voice || "en-US-AriaNeural", seg.rate || 0, seg.pitch || 0);
      const dur = r.audio.length / MP3_BYTES_PER_SEC;
      for (const w of r.words) words.push({ t0: w.t0 + cursor, t1: w.t1 + cursor, text: w.text });
      audioParts.push(bytesToB64(r.audio));
      pauses.push(seg.pauseAfter || 0);
      cursor += dur + (seg.pauseAfter || 0) / 1000;
    }
  } finally {
    conn.close();
  }
  return { audioParts, pauses, words };
}

export default {
  async fetch(request) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS });
    }
    if (url.pathname === "/health") return json({ ok: true });
    if (url.pathname !== "/api/tts" || request.method !== "POST") {
      return json({ error: "Not found. POST /api/tts or GET /health" }, 404);
    }
    try {
      const payload = await request.json();
      const segments = payload.segments || [];
      if (!Array.isArray(segments) || !segments.length) {
        return json({ error: "No segments provided" }, 400);
      }
      return json(await synthesize(segments));
    } catch (e) {
      return json({ error: String((e && e.message) || e) }, 500);
    }
  },
};
