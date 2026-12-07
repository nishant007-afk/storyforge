// In-browser Edge TTS: synthesises speech over a WebSocket directly from the
// page, so the static GitHub Pages site needs no local TTS server. Returns
// MP3 audio parts plus word-boundary timings for the caption renderer.
// Note: the service requires an Edge user agent since late 2025, so direct
// synthesis works in Microsoft Edge; other browsers need the local proxy
// (see server/edge_tts_server.py) or fail with a clear error.
import { generateSecMsGec } from "./sec-ms-gec.js";

const TRUSTED_TOKEN = "6A5AA1D4EAFF4E9FB37E23D68491D6F4";
const BASE_WSS = "wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1";
const EDGE_VERSION = "2-143.0.3650.75";
export const MP3_BYTES_PER_SEC = 6000;
export const PAUSES = { comma: 220, sentence: 420, paragraph: 600, dialogue: 200 };

function secMsGec() {
  return generateSecMsGec();
}

function connectionId() {
  if (typeof crypto !== "undefined" && crypto.randomUUID) {
    return crypto.randomUUID().replace(/-/g, "");
  }
  let s = "";
  for (let i = 0; i < 32; i++) s += Math.floor(Math.random() * 16).toString(16);
  return s;
}

function xTimestamp() {
  const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const d = new Date();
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
  for (let i = 0; i <= haystack.length - needle.length; i++) {
    let ok = true;
    for (let j = 0; j < needle.length; j++) {
      if (haystack[i + j] !== needle[j]) {
        ok = false;
        break;
      }
    }
    if (ok) return i;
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

class TTSConnection {
  constructor() {
    this.ws = null;
    this.current = null;
  }

  async _connect() {
    const token = secMsGec();
    const url = `${BASE_WSS}?TrustedClientToken=${TRUSTED_TOKEN}&ConnectionId=${connectionId()}&Sec-MS-GEC=${token}&Sec-MS-GEC-Version=${EDGE_VERSION}`;
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(url);
      ws.binaryType = "arraybuffer";
      const timer = setTimeout(() => {
        try { ws.close(); } catch (_) {}
        reject(new Error("TTS connection timed out"));
      }, 20000);
      ws.onopen = () => {
        clearTimeout(timer);
        ws.send(
          `X-Timestamp:${xTimestamp()}\r\nContent-Type:application/json; charset=utf-8\r\nPath:speech.config\r\n\r\n${JSON.stringify({
            context: {
              synthesis: {
                audio: {
                  metadataoptions: { sentenceBoundaryEnabled: "false", wordBoundaryEnabled: "true" },
                  outputFormat: "audio-24khz-48kbitrate-mono-mp3"
                }
              }
            }
          })}`
        );
        this.ws = ws;
        resolve();
      };
      ws.onerror = () => {
        clearTimeout(timer);
        reject(new Error("Could not connect to the Edge TTS service (in-browser synthesis currently requires Microsoft Edge, or run the local proxy server)"));
      };
      ws.onclose = () => {
        this.ws = null;
        if (this.current && !this.current.settled) {
          this._settleCurrent(new Error("TTS connection closed mid-request"));
        }
      };
      ws.onmessage = (ev) => this._onMessage(ev);
    });
  }

  _settleCurrent(err, result) {
    const cur = this.current;
    if (!cur || cur.settled) return;
    cur.settled = true;
    clearTimeout(cur.timer);
    err ? cur.reject(err) : cur.resolve(result);
  }

  _onMessage(ev) {
    const cur = this.current;
    if (!cur || cur.settled) return;
    if (typeof ev.data === "string") {
      const msg = ev.data;
      if (msg.includes("Path:audio.metadata")) {
        try {
          const body = msg.slice(msg.indexOf("\r\n\r\n") + 4);
          const parsed = JSON.parse(body);
          for (const m of parsed.Metadata || parsed.metadata || []) {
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
          return this._settleCurrent(new Error("No audio received from TTS service"));
        }
        this._settleCurrent(null, { audio: concatBytes(cur.audio), words: cur.words });
      }
      return;
    }
    const bytes = new Uint8Array(ev.data);
    const marker = new TextEncoder().encode("Path:audio\r\n");
    const idx = indexOfSub(bytes, marker);
    if (idx !== -1 && bytes.length > idx + marker.length) {
      let start = idx + marker.length;
      const tail = bytes.subarray(start);
      const eoh = indexOfSub(tail, new TextEncoder().encode("\r\n\r\n"));
      if (eoh !== -1 && eoh < 200) start = idx + marker.length + eoh + 4;
      cur.audio.push(bytes.subarray(start));
    }
  }

  async synthesize(text, voice, ratePct = 0, pitchPct = 0) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      await this._connect();
    }
    return new Promise((resolve, reject) => {
      const requestId = connectionId();
      this.current = { audio: [], words: [], settled: false, resolve, reject };
      this.current.timer = setTimeout(() => {
        this._settleCurrent(new Error("TTS request timed out"));
        try { this.ws.close(); } catch (_) {}
        this.ws = null;
      }, 45000);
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

export function splitIntoChunks(text, maxLen = 600) {
  const sentences = text.replace(/\s+/g, " ").trim().match(/[^.!?…]+[.!?…]*\s*/g) || [text];
  const chunks = [];
  let cur = "";
  for (const s of sentences) {
    if ((cur + s).length > maxLen && cur) {
      chunks.push(cur.trim());
      cur = "";
    }
    if (s.length > maxLen) {
      const parts = s.match(new RegExp(`.{1,${maxLen}}(\\s|$)`, "g")) || [s];
      for (const part of parts) {
        if ((cur + part).length > maxLen && cur) {
          chunks.push(cur.trim());
          cur = "";
        }
        cur += part;
      }
    } else {
      cur += s;
    }
  }
  if (cur.trim()) chunks.push(cur.trim());
  return chunks.filter(Boolean);
}

export function chunkPause(chunk) {
  const m = chunk.trim().match(/([.,;:!?…—])["')\]]*$/);
  if (!m) return 0;
  const c = m[1];
  if (/[.!?…]/.test(c)) return PAUSES.sentence;
  return PAUSES.comma;
}

function hasLetters(s) {
  return /\p{L}|\p{N}/u.test(s);
}

export function buildScript(text, narratorVoice, dialogue, narratorRate = 0) {
  const segments = [];
  const pushPart = (raw, voice, pitch, rate, endPause) => {
    const paras = raw.split(/\r?\n\s*\r?\n|\r?\n/);
    paras.forEach((para, pi) => {
      if (!para.trim()) return;
      const chunks = splitIntoChunks(para, 600);
      chunks.forEach((chunk, ci) => {
        const trimmed = chunk.trim();
        if (!hasLetters(trimmed)) {
          if (segments.length) segments[segments.length - 1].pauseAfter += chunkPause(trimmed) + PAUSES.comma;
          return;
        }
        let pause;
        if (ci < chunks.length - 1) pause = chunkPause(trimmed) || PAUSES.comma;
        else if (pi < paras.length - 1) pause = PAUSES.paragraph;
        else pause = endPause;
        segments.push({ text: trimmed, voice, pitch, rate, pauseAfter: Math.max(pause, chunkPause(trimmed)) });
      });
    });
  };

  const parts = text.split(/("[^"]*"|“[^”]*”)/g);
  for (const part of parts) {
    if (!part || !part.trim()) continue;
    if (/^["“]/.test(part.trim()) && dialogue) {
      const inner = part.replace(/^["“]\s*|["”]\s*$/g, "");
      if (segments.length) {
        segments[segments.length - 1].pauseAfter = Math.max(segments[segments.length - 1].pauseAfter, PAUSES.dialogue);
      }
      pushPart(inner, dialogue.voice, dialogue.pitch, dialogue.rate, PAUSES.sentence);
    } else {
      pushPart(part, narratorVoice, 0, narratorRate || 0, PAUSES.sentence);
    }
  }
  return segments;
}

export function resolveDialogueVoice(option, narratorVoice, voices) {
  if (!option || option === "none") return null;
  if (option === "auto" || option === "same") {
    const narrator = voices.find((v) => v.ShortName === narratorVoice);
    if (option === "same" || !narrator) {
      return { voice: narratorVoice, pitch: 14, rate: 6 };
    }
    const sameLocale = voices.filter((v) => v.Locale === narrator.Locale && v.ShortName !== narratorVoice);
    const opposite = sameLocale.find((v) => v.Gender !== narrator.Gender) || sameLocale[0];
    if (opposite) return { voice: opposite.ShortName, pitch: 0, rate: 0 };
    return { voice: narratorVoice, pitch: 14, rate: 6 };
  }
  if (option === narratorVoice) return { voice: narratorVoice, pitch: 14, rate: 6 };
  return { voice: option, pitch: 0, rate: 0 };
}

async function synthesizeInBrowser(segments) {
  const conn = new TTSConnection();
  const audioParts = [];
  const pauses = [];
  const words = [];
  let cursor = 0;
  try {
    for (const seg of segments) {
      const chunks = splitIntoChunks(seg.text, 600);
      const segAudio = [];
      const segWords = [];
      for (const chunk of chunks) {
        const r = await conn.synthesize(chunk, seg.voice, seg.rate || 0, seg.pitch || 0);
        segAudio.push(r.audio);
        for (const w of r.words) segWords.push(w);
        await new Promise((res) => setTimeout(res, 120));
      }
      const audio = concatBytes(segAudio);
      const dur = audio.length / MP3_BYTES_PER_SEC;
      for (const w of segWords) {
        words.push({ t0: w.t0 + cursor, t1: w.t1 + cursor, text: w.text });
      }
      audioParts.push(audio);
      pauses.push(seg.pauseAfter || 0);
      cursor += dur + (seg.pauseAfter || 0) / 1000;
    }
  } finally {
    conn.close();
  }
  return { audioParts, pauses, words };
}

function b64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// Fallback for browsers the voice service rejects (it requires an Edge
// user agent): POST the same segments to the optional local proxy server
// (server/edge_tts_server.py), which uses the maintained edge-tts package.
// Optional deployed proxy endpoint (see worker/tts-worker.js). Set this to
// your Worker URL, e.g. "https://storyforge-tts.<subdomain>.workers.dev", to
// make the hosted page work in any browser. Empty = local proxy only.
export const WORKER_TTS_URL = "https://storyforge-tts.nishantdahal18.workers.dev";

async function synthesizeViaProxy(segments) {
  const bases = [WORKER_TTS_URL, "http://localhost:8000", "http://127.0.0.1:8000"].filter(Boolean);
  let lastErr = null;
  for (const base of bases) {
    try {
      const res = await fetch(base + "/api/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ segments }),
      });
      if (!res.ok) throw new Error("proxy returned " + res.status);
      const data = await res.json();
      return {
        audioParts: (data.audioParts || []).map(b64ToBytes),
        pauses: data.pauses || [],
        words: data.words || [],
      };
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr || new Error("local TTS proxy unreachable");
}

export async function synthesizeScript(segments) {
  try {
    return await synthesizeInBrowser(segments);
  } catch (directErr) {
    try {
      return await synthesizeViaProxy(segments);
    } catch (_) {
      throw directErr;
    }
  }
}
