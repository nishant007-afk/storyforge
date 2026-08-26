import { VOICES, findVoice } from "./voices.js";
import { buildScript, resolveDialogueVoice, synthesizeScript } from "./tts.js";
import { restorePunctuation, groupWordsIntoCues } from "./captions.js";
import { renderVideo, createBackground } from "./render.js";

const SAMPLES = [
  {
    name: "Pick a sample story…",
    text: ""
  },
  {
    name: "Sci-fi (multi-voice)",
    text:
      "The city slept under a violet sky.\n\n\"Who is there?\" whispered the stranger.\n\n\"No one you remember,\" came the reply.\n\nDust covered everything, except one chair. The machine had been waiting for centuries."
  },
  {
    name: "Horror",
    text:
      "The lights flickered, then died.\n\nSomething moved in the hallway.\n\n\"Run,\" she whispered.\n\nBut the door was already locked. The whispering grew louder, closer, until it was inside the room."
  },
  {
    name: "Motivation",
    text:
      "Every master was once a disaster.\n\nYou do not need to be great to start, but you must start to be great.\n\nShow up, do the work, and let time do the rest. Your future self is watching."
  },
  {
    name: "Bedtime",
    text:
      "The little fox walked through the snow.\n\n\"Are you cold?\" asked the moon.\n\n\"A little,\" said the fox, \"but the stars keep me warm.\"\n\nAnd so he slept, beneath a sky full of light."
  },
  {
    name: "Adventure",
    text:
      "They reached the edge of the map.\n\n\"What's out there?\" he asked.\n\n\"Nothing,\" the old sailor said, \"and everything.\"\n\nSo they sailed, past the last known star, into the unknown."
  }
];

const $ = (id) => document.getElementById(id);
const cancel = { cancelled: false };

function fillVoices(sel, selected) {
  const byLocale = {};
  for (const v of VOICES) (byLocale[v.Locale] = byLocale[v.Locale] || []).push(v);
  for (const loc of Object.keys(byLocale).sort()) {
    const og = document.createElement("optgroup");
    og.label = loc;
    for (const v of byLocale[loc]) {
      const o = document.createElement("option");
      o.value = v.ShortName;
      o.textContent = v.FriendlyName;
      if (v.ShortName === selected) o.selected = true;
      og.appendChild(o);
    }
    sel.appendChild(og);
  }
}

function setProgress(msg) {
  $("progress").textContent = msg;
}

function buildBackground() {
  if ($("bgFile").files && $("bgFile").files[0]) {
    return createBackground({ type: "video", url: URL.createObjectURL($("bgFile").files[0]), isBlob: true });
  }
  const u = $("bgUrl").value.trim();
  if (u) return createBackground({ type: "video", url: u, isBlob: false });
  return createBackground({ theme: $("bgTheme").value });
}

function showVideo(blob) {
  const url = URL.createObjectURL(blob);
  const video = $("video");
  video.src = url;
  video.style.display = "block";
  video.play().catch(() => {});
  const ext = blob.type.includes("mp4") ? "mp4" : "webm";
  const link = $("downloadLink");
  link.href = url;
  link.download = "story." + ext;
  link.style.display = "inline-block";
  link.textContent = "Download " + ext.toUpperCase();
}

async function create() {
  const text = $("story").value.trim();
  if (!text) {
    alert("Write a story first.");
    return;
  }
  $("createBtn").disabled = true; $("createBtn").textContent = "Creating…"; $("progress").textContent = "Connecting to TTS server…";
  try {
    const narrator = $("voiceNarrator").value;
    const mode = $("dialogueMode").value;
    const dOpt = mode === "custom" ? $("voiceDialogue").value : mode;
    const dialogue = resolveDialogueVoice(dOpt, narrator, VOICES);
    const rate = parseInt($("speed").value, 10) || 0;

    setProgress("Building script…");
    const segments = buildScript(text, narrator, dialogue, rate);

    setProgress(`Synthesizing speech… (${segments.length} parts)`);
    const { audioParts, pauses, words } = await synthesizeScript(segments);

    const restored = restorePunctuation(words, text);
    const cues = groupWordsIntoCues(restored);

    setProgress("Preparing background…");
    let bg = buildBackground();
    try { if (bg.prepare) await bg.prepare(); } catch (e) { setProgress("Background issue: " + e.message + "; using generated backdrop."); bg = createBackground({theme: $("bgTheme").value}); if (bg.prepare) await bg.prepare(); }

    setProgress("Rendering video… (this can take up to a minute)");
    const blob = await renderVideo({ audioParts, pauses, words, cues, styleKey: $("captionStyle").value, uppercase: $("uppercase").checked, background: bg, onProgress: setProgress, cancel });
    $("progress").textContent = "Done!";
    showVideo(blob);
    $("createBtn").disabled = false; $("createBtn").textContent = "Create video";
  } catch (err) {
    $("progress").textContent = "Error: " + (err.message || err);
    $("createBtn").disabled = false; $("createBtn").textContent = "Create video";
    alert("Failed to create video: " + (err.message || err));
  }
}
    } catch (e) {
      setProgress("Background issue: " + e.message + " Falling back to a generated backdrop.");
      bg = createBackground({ theme: $("bgTheme").value });
      if (bg.prepare) await bg.prepare();
    }

    setProgress("Rendering video… (this can take up to a minute)");
    const blob = await renderVideo({
      audioParts,
      pauses,
      words,
      cues,
      styleKey: $("captionStyle").value,
      uppercase: $("uppercase").checked,
      background: bg,
      onProgress: setProgress,
      cancel
    });
    showVideo(blob);
    setProgress("Done! Preview below — download to save.");
  } catch (err) {
    if (err && err.message === "cancelled") setProgress("Cancelled.");
    else setProgress("Error: " + (err ? err.message : err));
  } finally {
    $("createBtn").disabled = false;
    $("stopBtn").disabled = true;
  }
}

function init() {
  fillVoices($("voiceNarrator"), "en-US-AriaNeural");
  fillVoices($("voiceDialogue"), "en-US-GuyNeural");

  const sampleSel = $("sampleSelect");
  for (const s of SAMPLES) {
    const o = document.createElement("option");
    o.value = s.name;
    o.textContent = s.name;
    sampleSel.appendChild(o);
  }
  sampleSel.addEventListener("change", () => {
    const s = SAMPLES.find((x) => x.name === sampleSel.value);
    if (s) $("story").value = s.text;
  });

  $("dialogueMode").addEventListener("change", () => {
    $("voiceDialogue").style.display = $("dialogueMode").value === "custom" ? "block" : "none";
  });

  $("speed").addEventListener("input", () => {
    $("speedVal").textContent = $("speed").value + "%";
  });

  $("createBtn").addEventListener("click", create);
  $("stopBtn").addEventListener("click", () => {
    cancel.cancelled = true;
  });
}

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
else init();
