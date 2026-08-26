export const MP3_BYTES_PER_SEC = 6000;
export const PAUSES = { comma: 220, sentence: 420, paragraph: 600, dialogue: 200 };

let PROXY = typeof localStorage !== "undefined" ? localStorage.getItem("ttsProxy") || "http://localhost:3000" : "http://localhost:3000";

export function setProxyUrl(u) {
  PROXY = (u || "").replace(/\/+$/, "");
  if (typeof localStorage !== "undefined") localStorage.setItem("ttsProxy", PROXY);
}
export function getProxyUrl() {
  return PROXY;
}

function b64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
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

export async function synthesizeScript(segments) {
  if (!PROXY) {
    throw new Error("No TTS server configured. Enter your TTS server URL in the 'TTS server' field.");
  }
  const res = await fetch(PROXY + "/api/tts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ segments })
  });
  if (!res.ok) {
    let msg = "TTS proxy error " + res.status;
    try {
      const j = await res.json();
      if (j && j.error) msg = j.error;
    } catch (_) {}
    throw new Error(msg);
  }
  const data = await res.json();
  const audioParts = (data.audioParts || []).map(b64ToBytes);
  return { audioParts, pauses: data.pauses || [], words: data.words || [] };
}
