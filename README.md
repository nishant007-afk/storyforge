# StoryForge

An AI story video studio for creating narrated vertical (9:16) videos in the browser.

Write or paste a story, pick a narrator (and a second voice for dialogue in "quotes"), choose a caption style and background, and StoryForge renders a captioned, narrated 1080×1920 video you can preview and download — all in the current tab. Nothing is uploaded and no account or server is required.

**Live site:** https://nishant007-afk.github.io/storyforge/

## How it works

- **Speech** (`assets/tts.js`, `assets/sec-ms-gec.js`, `assets/voices.js`) — Edge text-to-speech over a WebSocket, synthesised in-page (including the current Sec-MS-GEC v2 handshake token), with automatic fallback to the local proxy server in browsers the service rejects. Quoted text is routed to a dialogue voice (auto opposite-gender, styled same-voice, or a custom voice), with pauses after commas, sentences, and paragraphs.
- **Captions** (`assets/captions.js`) — word-boundary timings from the speech response are re-aligned with your original punctuation and grouped into readable cues.
- **Rendering** (`assets/render.js`) — a 1080×1920 canvas draws the background (generated theme, uploaded clip, or video URL) and animated captions while `MediaRecorder` captures canvas + audio into a downloadable MP4/WebM.
- **UI** (`index.html`, `assets/app.js`, `assets/style.css`) — a single-page studio: story, voices, captions, and background controls beside a live 9:16 preview.

## Browsers and the local proxy

Direct in-page synthesis speaks to Microsoft's Edge Read Aloud service, which since late 2025 requires an Edge user agent — so on the hosted site, creating videos works in **Microsoft Edge**. In Chrome, Firefox, or Safari the studio automatically falls back to the optional local proxy server (`server/edge_tts_server.py`), which uses the maintained [`edge-tts`](https://pypi.org/project/edge-tts/) Python package and serves the site itself:

```sh
pip install edge-tts
python server/edge_tts_server.py
```

Then open http://localhost:8000 in any modern browser. To just serve the static files (Edge only), any static server works, e.g. `npx serve .`.

Prefer a hosted proxy you own? `worker/tts-worker.js` is the same `/api/tts` contract as a single-file Cloudflare Worker. Deploy it free with `npx wrangler login && npx wrangler deploy`, then set `WORKER_TTS_URL` in `assets/tts.js` to your `*.workers.dev` URL — the hosted page will then work in any browser.

## Notes

- Rendering uses `MediaRecorder` and canvas capture, so use a recent desktop-class browser.
- If synthesis cannot reach the voice service in any available way, the studio shows a readable error instead of hanging.
- The legacy `server/index.js` is not used by the current site; `server/edge_tts_server.py` is the supported local server.
