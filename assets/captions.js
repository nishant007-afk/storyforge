export function normalizeWord(s) {
  return s.toLowerCase().replace(/[^\p{L}\p{N}']/gu, "");
}

export function restorePunctuation(words, text) {
  if (!words.length) return words;
  const tokens = text.match(/\S+/g) || [];
  const out = [];
  let j = 0;
  let last = null;

  for (const tok of tokens) {
    const key = normalizeWord(tok);
    if (!key) {
      if (last) last.text += " " + tok;
      continue;
    }
    let found = -1;
    const window = Math.min(words.length, j + 10);
    for (let k = j; k < window; k++) {
      if (normalizeWord(words[k].text) === key) {
        found = k;
        break;
      }
    }
    if (found !== -1) {
      const w = { t0: words[found].t0, t1: words[found].t1, text: tok };
      out.push(w);
      last = w;
      j = found + 1;
    } else if (last) {
      last.text += " " + tok;
    }
  }

  if (out.length < words.length * 0.5) return words;
  if (out.length && words.length) {
    out[out.length - 1].t1 = Math.max(out[out.length - 1].t1, words[words.length - 1].t1);
  }
  return out;
}

export function groupWordsIntoCues(words, { maxChars = 30, maxDur = 4.2, pauseBreak = 0.55 } = {}) {
  const raw = [];
  let cur = [];
  let curChars = 0;

  const flush = () => {
    if (!cur.length) return;
    raw.push({ start: cur[0].t0, end: cur[cur.length - 1].t1, words: cur.slice() });
    cur = [];
    curChars = 0;
  };

  for (const w of words) {
    if (
      cur.length &&
      (curChars + w.text.length + 1 > maxChars ||
        w.t0 - cur[cur.length - 1].t1 > pauseBreak ||
        w.t1 - cur[0].t0 > maxDur)
    ) {
      flush();
    }
    cur.push(w);
    curChars += w.text.length + 1;

    if (/[.!?…]["')\]]?$/.test(w.text) && cur.length >= 4) flush();
    else if (/[,;:—–]["')\]]?$/.test(w.text) && curChars >= 20) flush();
  }
  flush();

  const merged = [];
  for (const cue of raw) {
    const prev = merged[merged.length - 1];
    const text = cue.words.map((w) => w.text).join(" ");
    const prevText = prev ? prev.words.map((w) => w.text).join(" ") : "";
    if (
      prev &&
      (cue.end - cue.start < 0.9 || text.length < 9) &&
      prev.words.length + cue.words.length <= 9 &&
      prevText.length + text.length + 1 <= 34 &&
      cue.start - prev.end < 0.6
    ) {
      prev.words.push(...cue.words);
      prev.end = cue.end;
    } else {
      merged.push(cue);
    }
  }

  for (const cue of merged) {
    cue.start = Math.max(0, cue.start - 0.06);
  }

  for (let i = 0; i < merged.length; i++) {
    const cue = merged[i];
    const limit = i + 1 < merged.length ? merged[i + 1].start - 0.02 : Number.POSITIVE_INFINITY;
    const chars = cue.words.map((w) => w.text).join(" ").length;
    const readTime = Math.min(1.9, Math.max(0.95, chars * 0.052));
    let end = Math.max(cue.end + 0.3, cue.start + readTime);
    end = Math.min(end, limit);
    if (end <= cue.start + 0.15) end = cue.start + 0.15;
    cue.end = end;
  }

  return merged;
}
