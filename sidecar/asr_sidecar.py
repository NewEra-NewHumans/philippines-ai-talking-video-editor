#!/usr/bin/env python3
"""
Local ASR sidecar for Philippines AI Talking Video Editor (Phase 3).

Uses faster-whisper (CTranslate2). The Electron main process spawns this
script and reads JSON lines from stdout:
  {"type": "progress", "stage": "...", "pct": 0-100}
  {"type": "result", "transcript": {...}}
  {"type": "error", "code": "...", "message": "..."}

Usage:
  python asr_sidecar.py --check
  python asr_sidecar.py --input audio.wav --model small --language tl \
      --prompt "..." --device auto --vad

Local-only deployment: models are downloaded ONCE by the in-app model
manager into the local models folder (userData/models, or ./models in
portable mode) and loaded from disk with local_files_only=True. This
sidecar never downloads a model silently; HF_HUB_OFFLINE is set by the
Electron main process. Sizes: tiny ~75MB, base ~145MB, small ~490MB,
medium ~1.5GB, large-v3 ~3.1GB.
Dev setup (Windows): py -m pip install faster-whisper av==12.3.0
"""
import argparse
import json
import sys
import time


def emit(obj):
    print(json.dumps(obj, ensure_ascii=False), flush=True)


def fail(code, message):
    emit({"type": "error", "code": code, "message": message})
    sys.exit(1)


def check():
    info = {"type": "check", "ok": True, "python": sys.version.split()[0]}
    try:
        import faster_whisper
        info["fasterWhisper"] = faster_whisper.__version__
    except ImportError:
        emit({"type": "check", "ok": False, "python": info["python"],
              "error": "faster-whisper is not installed for this Python. "
                       "Run: py -m pip install faster-whisper av==12.3.0  (Windows) or "
                       "python3 -m pip install faster-whisper av==12.3.0  (Linux/macOS)."})
        return
    try:
        import ctranslate2
        info["cudaDevices"] = ctranslate2.get_cuda_device_count()
    except Exception:
        info["cudaDevices"] = 0
    emit(info)


def main():
    ap = argparse.ArgumentParser(description="faster-whisper ASR sidecar")
    ap.add_argument("--check", action="store_true", help="report python/faster-whisper/CUDA status as JSON")
    ap.add_argument("--input", help="audio/video file to transcribe")
    ap.add_argument("--model", default="small", choices=["tiny", "base", "small", "medium", "large-v3"],
                    help="model id label (tiny|base|small|medium|large-v3)")
    ap.add_argument("--model-dir", default="",
                    help="local model folder downloaded by the model manager; "
                         "when set, loaded offline with local_files_only=True")
    ap.add_argument("--language", default="", help="Whisper language code (tl, en, ...); empty = auto-detect")
    ap.add_argument("--prompt", default="", help="initial prompt to bias spelling/phrasing")
    ap.add_argument("--device", default="auto", choices=["auto", "cpu", "cuda"])
    ap.add_argument("--vad", action="store_true", help="enable Silero VAD filter")
    args = ap.parse_args()

    if args.check:
        check()
        return
    if not args.input:
        fail("no-input", "No --input file given.")
    import os as _os, re as _re
    if args.language and not _re.fullmatch(r"[a-z]{2,3}", args.language):
        fail("bad-language", "Invalid --language code.")
    if len(args.prompt or "") > 2000:
        fail("bad-prompt", "Prompt too long.")
    if not _os.path.isfile(args.input):
        fail("no-input", f"Input file not found: {args.input}")

    try:
        from faster_whisper import WhisperModel
    except ImportError:
        fail("missing-faster-whisper",
             "faster-whisper is not installed for this Python. Run: "
             "py -m pip install faster-whisper av==12.3.0  (Windows), then restart the app.")

    device = args.device
    if device == "auto":
        try:
            import ctranslate2
            device = "cuda" if ctranslate2.get_cuda_device_count() > 0 else "cpu"
        except Exception:
            device = "cpu"

    started = time.time()
    import os
    model_ref = args.model_dir or args.model
    if args.model_dir and not os.path.isfile(os.path.join(args.model_dir, "model.bin")):
        fail("model-not-downloaded",
             f"Local model '{args.model}' is not downloaded yet "
             f"(missing {os.path.join(args.model_dir, 'model.bin')}). "
             "Open Settings -> Model manager and download it once; "
             "after that, transcription works fully offline.")

    def attempt(dev):
        """Load + transcribe on one device; raises on failure.
        NOTE: segments_iter is lazy — CUDA library errors (missing
        cublas64_12.dll / cuDNN on Windows, common with the bundled
        sidecar) surface during iteration, so consume it fully here."""
        from faster_whisper import WhisperModel
        compute_type = "float16" if dev == "cuda" else "int8"
        emit({"type": "progress", "stage": f"Loading local model '{args.model}' on {dev}…", "pct": 5})
        model = WhisperModel(model_ref, device=dev, compute_type=compute_type,
                             local_files_only=bool(args.model_dir))
        emit({"type": "progress", "stage": "Transcribing…", "pct": 15})
        segments_iter, info = model.transcribe(
            args.input,
            language=args.language or None,
            initial_prompt=args.prompt or None,
            word_timestamps=True,
            vad_filter=args.vad,
            vad_parameters={"min_silence_duration_ms": 500} if args.vad else None,
        )
        segments, words, texts = [], [], []
        duration = float(getattr(info, "duration", 0) or 0)
        for seg in segments_iter:
            seg_words = []
            for w in (seg.words or []):
                word = {"word": w.word.strip(), "start": round(w.start, 3),
                        "end": round(w.end, 3), "probability": round(w.probability, 4)}
                if word["word"]:
                    seg_words.append(word)
                    words.append(word)
            segments.append({
                "start": round(seg.start, 3), "end": round(seg.end, 3),
                "text": seg.text.strip(),
                "avgLogprob": round(seg.avg_logprob, 4),
                "noSpeechProb": round(seg.no_speech_prob, 4),
                "words": seg_words,
            })
            texts.append(seg.text.strip())
            if duration > 0:
                pct = min(97, 15 + int(82 * seg.end / duration))
                emit({"type": "progress", "stage": "Transcribing…", "pct": pct})
        return segments, words, texts, info, duration

    try:
        segments, words, texts, info, duration = attempt(device)
    except Exception as e:
        if device == "cuda" and args.device != "cuda":
            # auto mode: GPU present but CUDA runtime incomplete is the
            # common Windows case — fall back to CPU instead of failing.
            emit({"type": "progress",
                  "stage": f"GPU recognition unavailable ({e}); retrying on CPU…",
                  "pct": 10})
            device = "cpu"
            try:
                segments, words, texts, info, duration = attempt(device)
            except Exception as e2:
                fail("transcribe-failed",
                     f"Transcription failed on GPU and CPU: {e2}. "
                     "The file may have no audio track or an unsupported codec.")
        elif device == "cuda":
            fail("model-load-failed",
                 f"Could not run local model '{args.model}' on cuda: {e}. "
                 "Check the NVIDIA driver + CUDA/cuDNN, or set device to auto/cpu "
                 "to fall back automatically.")
        else:
            fail("transcribe-failed",
                 f"Transcription failed: {e}. "
                 "The file may have no audio track or an unsupported codec.")

    transcript = {
        "text": " ".join(t for t in texts if t).strip(),
        "language": getattr(info, "language", "") or "",
        "languageProbability": round(float(getattr(info, "language_probability", 0) or 0), 4),
        "duration": round(duration, 3),
        "segments": segments,
        "words": words,
        "provider": "local",
        "model": args.model,
        "device": device,
        "runtimeSec": round(time.time() - started, 2),
    }
    emit({"type": "progress", "stage": "Done", "pct": 100})
    emit({"type": "result", "transcript": transcript})


if __name__ == "__main__":
    main()
