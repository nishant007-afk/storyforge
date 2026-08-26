const express = require("express");
const path = require("path");
const crypto = require("crypto");
const fs = require("fs");
const busboy = require("busboy");
const { spawn } = require("child_process");
const tts = require("./tts");
const { getCatalog, resolveBackground, ensureDirs, listUploads, saveUpload, UPLOADS_DIR } = require("./backgrounds");
const { createJob, runJob, getJob } = require("./render");

const FFMPEG_PATH = require("ffmpeg-static");

const app = express();
app.use(express.json({ limit: "2mb" }));
app.use(express.static(path.join(__dirname, "..", "public"), {
  maxAge: 0,
  setHeaders: (res) => res.setHeader("Cache-Control", "no-cache")
}));
app.use("/output", express.static(path.join(__dirname, "..", "output"), { acceptRanges: true }));
app.use("/uploads", express.static(UPLOADS_DIR, { acceptRanges: true }));

app.get("/api/voices", async (req, res) => {
  try {
    res.json(await tts.getVoices());
  } catch (_) {
    res.json(tts.FALLBACK_VOICES);
  }
});

function cors(req, res, next) {
  res.set("Access-Control-Allow-Origin", "*");
  res.set("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.set("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") return res.sendStatus(204);
  next();
}

app.post("/api/tts", cors, async (req, res) => {
  let body = "";
  req.on("data", chunk => { body += chunk; });
  req.on("end", async () => {
    try {
      const data = JSON.parse(body);
      const { segments } = data;
      if (!Array.isArray(segments) || !segments.length) {
        return res.status(400).json({ error: "No segments provided" });
      }
      const r = await tts.synthesizeScript(segments);
      res.json({
        audioParts: r.audioParts.map((b) => Buffer.from(b).toString("base64")),
        pauses: r.pauses,
        words: r.words
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });
});

app.get("/api/backgrounds", (req, res) => {
  const catalog = getCatalog().map(({ id, title, thumb, tag }) => ({ id, title, thumb, tag, custom: false }));
  res.json([...listUploads(), ...catalog]);
});

const THUMBS_DIR = path.join(__dirname, "..", "data", "thumbs");
fs.mkdirSync(THUMBS_DIR, { recursive: true });

app.get("/thumb/:id", async (req, res) => {
  const id = req.params.id.replace(/[^a-z0-9_-]/gi, "_");
  const entry = getCatalog().find((b) => b.id === req.params.id);
  if (!entry || !entry.thumb) return res.status(404).end();
  const thumbFile = path.join(THUMBS_DIR, id + ".jpg");
  try {
    if (!fs.existsSync(thumbFile) || fs.statSync(thumbFile).size < 1000) {
      const r = await fetch(entry.thumb, {
        headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36" }
      });
      if (!r.ok) return res.status(404).end();
      fs.writeFileSync(thumbFile, Buffer.from(await r.arrayBuffer()));
    }
    res.set("Content-Type", "image/jpeg");
    res.set("Cache-Control", "public, max-age=604800");
    res.sendFile(thumbFile);
  } catch (_) {
    res.status(404).end();
  }
});

app.post("/api/upload-bg", (req, res) => {
  ensureDirs();
  const bb = busboy({ headers: req.headers, limits: { fileSize: 500 * 1024 * 1024 } });
  const id = crypto.randomBytes(6).toString("hex");
  const tmpPath = path.join(UPLOADS_DIR, id + ".tmp");
  let originalName = "My clip";
  let fileType = "";
  let aborted = false;
  let fileDone;

  const filePromise = new Promise((resolveFile) => { fileDone = resolveFile; });

  bb.on("file", (_, file, info) => {
    originalName = (info.filename || "My clip").replace(/\.[^.]+$/, "").slice(0, 60) || "My clip";
    fileType = (info.mimeType || "").toLowerCase();
    if (fileType && !/video|mp4|octet-stream|quicktime|webm/.test(fileType)) {
      aborted = true;
      file.resume();
      fileDone();
      return;
    }
    const out = fs.createWriteStream(tmpPath);
    file.pipe(out);
    out.on("close", fileDone);
    out.on("error", fileDone);
  });

  bb.on("error", () => {
    try { fs.unlinkSync(tmpPath); } catch (_) {}
    if (!res.headersSent) res.status(500).json({ error: "Upload failed" });
  });

  bb.on("finish", async () => {
    await filePromise;
    if (aborted) {
      try { fs.unlinkSync(tmpPath); } catch (_) {}
      return res.status(400).json({ error: "Only video files are supported" });
    }
    let size = 0;
    try { size = fs.statSync(tmpPath).size; } catch (_) {}
    if (size < 10240) {
      try { fs.unlinkSync(tmpPath); } catch (_) {}
      return res.status(400).json({ error: "File looks empty or is not a valid video" });
    }
    saveUpload(tmpPath, id, originalName);
    const thumbProc = spawn(FFMPEG_PATH, [
      "-y", "-ss", "1", "-i", path.join(UPLOADS_DIR, id + ".mp4"),
      "-frames:v", "1", "-vf", "scale=180:-2", path.join(UPLOADS_DIR, id + ".jpg")
    ], { windowsHide: true });
    thumbProc.on("error", () => {});
    res.json({ id: `upload:${id}`, title: originalName });
  });

  req.pipe(bb);
});

app.post("/api/preview", async (req, res) => {
  try {
    const { text, voice, rate = 0 } = req.body || {};
    if (!text || !text.trim()) return res.status(400).json({ error: "No text" });
    const voices = await tts.getVoices();
    const chosenVoice = voice && voices.some((v) => v.ShortName === voice) ? voice : "en-US-AriaNeural";
    const ratePct = Math.max(-50, Math.min(100, Number(rate) || 0));
    const { audio } = await tts.synthesize(text.trim().slice(0, 300), chosenVoice, ratePct);
    res.set("Content-Type", "audio/mpeg");
    res.send(audio);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/jobs", async (req, res) => {
  try {
    const { text, voice, rate = 0, background, captionStyle = "classic", uppercase = false, captionPosition = "bottom", dialogueVoice = "auto" } = req.body || {};

    if (!text || !text.trim()) return res.status(400).json({ error: "Story text is required" });
    if (text.length > 100000) return res.status(400).json({ error: "Story too long (max 100,000 characters)" });

    const voices = await tts.getVoices();
    const chosenVoice = voice && voices.some((v) => v.ShortName === voice)
      ? voice
      : (voices.find((v) => v.ShortName === "en-US-AriaNeural") ? "en-US-AriaNeural" : voices[0].ShortName);

    const ratePct = Math.max(-50, Math.min(100, Number(rate) || 0));
    const id = crypto.randomBytes(8).toString("hex");

    const job = createJob(id, {
      text: text.trim(),
      captionStyle,
      uppercase: !!uppercase,
      captionPosition,
      backgroundSpec: String(background || "")
    });

    res.json({ jobId: id });

    setImmediate(async () => {
      try {
        job.state = "running";
        job.stage = "Generating AI voiceover...";
        const dialogue = tts.resolveDialogueVoice(dialogueVoice, chosenVoice, voices);
        job.dialogueVoice = dialogue ? dialogue.voice : null;
        const script = tts.buildScript(job.text, chosenVoice, dialogue, ratePct);
        job.ttsResult = await tts.synthesizeScript(script);
        if (!job.ttsResult.words.length) throw new Error("TTS produced no word timings");

        job.stage = "Fetching background video...";
        job.bgPath = await resolveBackground(background, (pct) => {
          setStageProgress(job, `Downloading background... ${pct}%`);
        });
        await runJob(id);
      } catch (err) {
        job.state = "error";
        job.error = err.message;
      }
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

function setStageProgress(job, stageText) {
  job.stage = stageText;
}

app.get("/api/jobs/:id", (req, res) => {
  const job = getJob(req.params.id);
  if (!job) return res.status(404).json({ error: "Job not found" });
  const { state, stage, percent, error, resultUrl, durationSec } = job;
  res.json({ id: job.id, state, stage, percent, error, resultUrl, durationSec });
});

app.post("/api/jobs/:id/cancel", (req, res) => {
  const job = getJob(req.params.id);
  if (!job) return res.status(404).json({ error: "Job not found" });
  if (job.child) {
    try { job.child.kill(); } catch (_) {}
  }
  job.state = "error";
  job.error = "Cancelled";
  res.json({ ok: true });
});

app.listen(3000, () => {
  console.log("Story Video Studio running at http://localhost:3000");
});
