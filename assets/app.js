import { VOICES } from "./voices.js";
import { buildScript, resolveDialogueVoice, synthesizeScript, WORKER_TTS_URL } from "./tts.js";
import { restorePunctuation, groupWordsIntoCues } from "./captions.js";
import { renderVideo, createBackground } from "./render.js";

const SAMPLES = [
  {
    name: "Sci-fi",
    text:
      "The city slept under a violet sky.\n\n\"Who is there?\" whispered the stranger.\n\n\"No one you remember,\" came the reply.\n\nDust covered everything, except one chair. The machine had been waiting for centuries.",
  },
  {
    name: "Horror",
    text:
      "The lights flickered, then died.\n\nSomething moved in the hallway.\n\n\"Run,\" she whispered.\n\nBut the door was already locked. The whispering grew louder, closer, until it was inside the room.",
  },
  {
    name: "Motivation",
    text:
      "Every master was once a disaster.\n\nYou do not need to be great to start, but you must start to be great.\n\nShow up, do the work, and let time do the rest. Your future self is watching.",
  },
  {
    name: "Bedtime",
    text:
      "The little fox walked through the snow.\n\n\"Are you cold?\" asked the moon.\n\n\"A little,\" said the fox, \"but the stars keep me warm.\"\n\nAnd so he slept, beneath a sky full of light.",
  },
  {
    name: "Adventure",
    text:
      "They reached the edge of the map.\n\n\"What's out there?\" he asked.\n\n\"Nothing,\" the old sailor said, \"and everything.\"\n\nSo they sailed, past the last known star, into the unknown.",
  },
];

const STEP_ORDER = ["script", "voice", "background", "render", "done"];
const $ = (id) => document.getElementById(id);

let selectedCaptionStyle = "classic";
let selectedTheme = "nebula";
let currentCancel = { cancelled: false };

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

function setProgress(msg, step) {
  $("progress").textContent = msg;
  if (!step) return;
  const idx = STEP_ORDER.indexOf(step);
  document.querySelectorAll("#pipeline li").forEach((li) => {
    const i = STEP_ORDER.indexOf(li.dataset.step);
    li.classList.toggle("is-done", i < idx || step === "done");
    li.classList.toggle("is-active", i === idx && step !== "done");
  });
  $("progressBar").style.width = step === "done" ? "100%" : `${Math.round(((idx + 1) / STEP_ORDER.length) * 100)}%`;
}

function showError(msg) {
  const box = $("errorBox");
  if (!msg) {
    box.hidden = true;
    box.textContent = "";
    return;
  }
  box.hidden = false;
  box.textContent = msg;
}

function updateStoryMeta() {
  const text = $("story").value.trim();
  const words = text ? text.split(/\s+/).length : 0;
  $("wordCount").textContent = `${words} word${words === 1 ? "" : "s"}`;
  $("readTime").textContent = words ? `\u2248${Math.max(1, Math.round((words / 150) * 60))}s spoken` : "";
}

function buildBackground() {
  const file = $("bgFile").files && $("bgFile").files[0];
  if (file) {
    return createBackground({ type: "video", url: URL.createObjectURL(file), isBlob: true });
  }
  const u = $("bgUrl").value.trim();
  if (u) return createBackground({ type: "video", url: u, isBlob: false });
  return createBackground({ theme: selectedTheme });
}

function showVideo(blob) {
  const url = URL.createObjectURL(blob);
  const video = $("video");
  video.src = url;
  video.hidden = false;
  $("emptyState").hidden = true;
  video.play().catch(() => {});
  const ext = blob.type.includes("mp4") ? "mp4" : "webm";
  const link = $("downloadLink");
  link.href = url;
  link.download = "story." + ext;
  link.hidden = false;
  link.textContent = `Download ${ext.toUpperCase()}`;
  const mb = (blob.size / 1048576).toFixed(1);
  $("fileMeta").textContent = `${ext.toUpperCase()} \u00b7 ${mb} MB`;
}

async function create() {
  const text = $("story").value.trim();
  if (!text) {
    showError("Write a story first, or pick a sample above to get started.");
    $("story").focus();
    return;
  }
  showError("");
  currentCancel = { cancelled: false };
  const createBtn = $("createBtn");
  const stopBtn = $("stopBtn");
  createBtn.disabled = true;
  stopBtn.disabled = false;
  $("renderState").hidden = false;
  try {
    const narrator = $("voiceNarrator").value;
    const mode = $("dialogueMode").value;
    const dialogueOption = mode === "custom" ? $("voiceDialogue").value : mode;
    const dialogue = resolveDialogueVoice(dialogueOption, narrator, VOICES);
    const rate = parseInt($("speed").value, 10) || 0;

    setProgress("Building your script\u2026", "script");
    const segments = buildScript(text, narrator, dialogue, rate);
    if (!segments.length) throw new Error("That story has no speakable text. Try adding some words.");

    setProgress("Synthesising speech in your browser\u2026", "voice");
    const { audioParts, pauses, words } = await synthesizeScript(segments);
    if (currentCancel.cancelled) throw new Error("cancelled");

    const restored = restorePunctuation(words, text);
    const cues = groupWordsIntoCues(restored);

    setProgress("Preparing the background\u2026", "background");
    let bg = buildBackground();
    try {
      if (bg.prepare) await bg.prepare();
    } catch (e) {
      setProgress("That background could not load. Using a generated backdrop instead.", "background");
      bg = createBackground({ theme: selectedTheme });
      if (bg.prepare) await bg.prepare();
    }

    setProgress("Rendering your video\u2026 (this can take up to a minute)", "render");
    const blob = await renderVideo({
      audioParts,
      pauses,
      words,
      cues,
      styleKey: selectedCaptionStyle,
      uppercase: $("uppercase").checked,
      background: bg,
      onProgress: (msg) => {
        if (!currentCancel.cancelled) setProgress(msg, "render");
      },
      cancel: currentCancel,
    });

    showVideo(blob);
    setProgress("Done! Preview your video on the right, or download it to post.", "done");
  } catch (err) {
    if (err && err.message === "cancelled") {
      setProgress("Cancelled. Your story and settings are still here when you are ready.", "script");
      $("progressBar").style.width = "0%";
      document.querySelectorAll("#pipeline li").forEach((li) => li.classList.remove("is-active", "is-done"));
    } else {
      const msg = err && err.message ? err.message : String(err);
      setProgress("Something went wrong. See below.", "script");
      showError(
        `${msg} On this hosted page, voice synthesis works in Microsoft Edge. In another browser, run the local server (python server/edge_tts_server.py) and open http://localhost:8000, or open this page in Edge.`
      );
    }
  } finally {
    createBtn.disabled = false;
    stopBtn.disabled = true;
    $("renderState").hidden = true;
  }
}

function init() {
  fillVoices($("voiceNarrator"), "en-US-AriaNeural");
  fillVoices($("voiceDialogue"), "en-US-GuyNeural");

  // Sample story chips
  const chipWrap = $("sampleChips");
  for (const s of SAMPLES) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "chip";
    b.textContent = s.name;
    b.addEventListener("click", () => {
      $("story").value = s.text;
      chipWrap.querySelectorAll(".chip").forEach((c) => c.classList.remove("is-selected"));
      b.classList.add("is-selected");
      updateStoryMeta();
      showError("");
    });
    chipWrap.appendChild(b);
  }

  $("story").addEventListener("input", () => {
    updateStoryMeta();
    chipWrap.querySelectorAll(".chip").forEach((c) => c.classList.remove("is-selected"));
  });
  $("story").addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
      e.preventDefault();
      create();
    }
  });

  $("dialogueMode").addEventListener("change", () => {
    $("voiceDialogueWrap").hidden = $("dialogueMode").value !== "custom";
  });

  $("speed").addEventListener("input", () => {
    $("speedVal").textContent = $("speed").value + "%";
  });

  // Caption style chips
  $("captionStyles").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-style]");
    if (!btn) return;
    selectedCaptionStyle = btn.dataset.style;
    document.querySelectorAll("#captionStyles .style-chip").forEach((c) => {
      const on = c === btn;
      c.classList.toggle("is-selected", on);
      c.setAttribute("aria-pressed", String(on));
    });
  });

  // Background theme swatches
  $("bgThemes").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-theme]");
    if (!btn) return;
    selectedTheme = btn.dataset.theme;
    document.querySelectorAll("#bgThemes .theme-chip").forEach((c) => {
      const on = c === btn;
      c.classList.toggle("is-selected", on);
      c.setAttribute("aria-pressed", String(on));
    });
    $("bgFile").value = "";
    $("bgFileName").textContent = "Gameplay or any video. It fills the 9:16 frame";
    $("bgUrl").value = "";
  });

  // Custom background file
  const dropzone = $("dropzone");
  $("bgFile").addEventListener("change", () => {
    const f = $("bgFile").files && $("bgFile").files[0];
    $("bgFileName").textContent = f ? f.name : "Gameplay or any video. It fills the 9:16 frame";
    if (f) $("bgUrl").value = "";
  });
  for (const evt of ["dragover", "dragenter"]) {
    dropzone.addEventListener(evt, (e) => {
      e.preventDefault();
      dropzone.classList.add("is-dragover");
    });
  }
  for (const evt of ["dragleave", "drop"]) {
    dropzone.addEventListener(evt, (e) => {
      e.preventDefault();
      dropzone.classList.remove("is-dragover");
    });
  }
  dropzone.addEventListener("drop", (e) => {
    const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (f && f.type.startsWith("video")) {
      const dt = new DataTransfer();
      dt.items.add(f);
      $("bgFile").files = dt.files;
      $("bgFile").dispatchEvent(new Event("change"));
    }
  });

  $("createBtn").addEventListener("click", create);
  $("stopBtn").addEventListener("click", () => {
    currentCancel.cancelled = true;
    setProgress("Cancelling\u2026");
  });

  // The hosted page can only synthesise speech directly in Microsoft Edge
  // (the service requires an Edge user agent). Say so up front instead of
  // failing mysteriously on Create. Pages served by the local proxy server
  // (localhost) work in any browser, so no notice there.
  const isEdge = /\bEdg(A|iOS)?\//.test(navigator.userAgent || "");
  const isLocal = ["localhost", "127.0.0.1"].includes(window.location.hostname);
  if (!isEdge && !isLocal && !WORKER_TTS_URL) $("browserNotice").hidden = false;

  updateStoryMeta();
  document.body.dataset.ready = "true";
}

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
else init();
