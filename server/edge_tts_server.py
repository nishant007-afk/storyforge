"""Optional local TTS proxy for StoryForge.

In-browser synthesis works in Microsoft Edge, but the voice service rejects
other browsers (it requires an Edge user agent). This tiny server bridges
that gap: it serves the static site and answers POST /api/tts using the
maintained `edge-tts` Python package, which handles the handshake details.

Run:
    pip install edge-tts
    python server/edge_tts_server.py
Then open http://localhost:8000 in any modern browser.
"""

import asyncio
import base64
import json
import os
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import edge_tts

ROOT = Path(__file__).resolve().parent.parent
PORT = int(os.environ.get("PORT", "8000"))
MP3_BYTES_PER_SEC = 6000  # 48 kbit/s mono MP3, matches assets/tts.js


async def synthesize(segments):
    audio_parts = []
    pauses = []
    words = []
    cursor = 0.0
    for seg in segments:
        text = (seg.get("text") or "").strip()
        if not text:
            continue
        voice = seg.get("voice") or "en-US-AriaNeural"
        rate = int(seg.get("rate") or 0)
        pitch = int(seg.get("pitch") or 0)
        communicate = edge_tts.Communicate(
            text,
            voice,
            rate=f"{rate:+d}%",
            # The browser client expresses pitch as a percentage; edge-tts
            # wants Hz. Approximate 2 Hz per percent (a +14% styled dialogue
            # voice lands near +28 Hz, in the right ballpark).
            pitch=f"{pitch * 2:+d}Hz",
            boundary="WordBoundary",
        )
        audio = bytearray()
        seg_words = []
        async for chunk in communicate.stream():
            if chunk["type"] == "audio":
                audio.extend(chunk["data"])
            elif chunk["type"] == "WordBoundary":
                # edge-tts reports offsets/durations in 100-ns ticks.
                seg_words.append(
                    {
                        "t0": cursor + float(chunk["offset"]) / 1e7,
                        "t1": cursor + (float(chunk["offset"]) + float(chunk["duration"])) / 1e7,
                        "text": chunk["text"],
                    }
                )
        if not audio:
            raise RuntimeError(f"No audio returned for voice {voice}")
        words.extend(seg_words)
        audio_parts.append(base64.b64encode(bytes(audio)).decode("ascii"))
        pause_after = int(seg.get("pauseAfter") or 0)
        pauses.append(pause_after)
        cursor += len(audio) / MP3_BYTES_PER_SEC + pause_after / 1000
    return {"audioParts": audio_parts, "pauses": pauses, "words": words}


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def end_headers(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        super().end_headers()

    def do_OPTIONS(self):
        self.send_response(204)
        self.end_headers()

    def do_POST(self):
        if self.path.split("?")[0] != "/api/tts":
            self.send_error(404)
            return
        try:
            length = int(self.headers.get("Content-Length") or 0)
            payload = json.loads(self.rfile.read(length) or b"{}")
            segments = payload.get("segments") or []
            if not segments:
                raise ValueError("No segments provided")
            result = asyncio.run(synthesize(segments))
            body = json.dumps(result).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
        except Exception as exc:  # noqa: BLE001 - surface a readable JSON error
            body = json.dumps({"error": str(exc)}).encode("utf-8")
            self.send_response(500)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

    def log_message(self, format, *args):  # keep the console readable
        pass


if __name__ == "__main__":
    server = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    print(f"StoryForge running at http://localhost:{PORT}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        server.shutdown()
