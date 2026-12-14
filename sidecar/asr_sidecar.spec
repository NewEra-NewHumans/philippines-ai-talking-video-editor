# PyInstaller spec — build the bundled ASR sidecar binary (per-OS).
# Windows: py -m PyInstaller sidecar/asr_sidecar.spec --distpath sidecar/dist --workpath build/pyinstaller --noconfirm
# macOS:   python3 -m PyInstaller sidecar/asr_sidecar.spec --distpath sidecar/dist --workpath build/pyinstaller --noconfirm
# Output: sidecar/dist/asr_sidecar(.exe) — electron-builder copies it via
# extraResources to resources/sidecar/, and the app spawns it directly
# (no system Python needed). Models are NOT embedded; the in-app model
# manager downloads them once to the local models folder.
from PyInstaller.utils.hooks import collect_all

datas, binaries, hiddenimports = [], [], []
for pkg in ("faster_whisper", "ctranslate2", "av", "tokenizers", "huggingface_hub"):
    try:
        d, b, h = collect_all(pkg)
        datas += d; binaries += b; hiddenimports += h
    except Exception:
        pass

a = Analysis(
    ["asr_sidecar.py"],
    pathex=[],
    binaries=binaries,
    datas=datas,
    hiddenimports=hiddenimports,
    hookspath=[],
    runtime_hooks=[],
    excludes=["tkinter", "matplotlib"],
    noarchive=False,
)
pyz = PYZ(a.pure)
exe = EXE(
    pyz, a.scripts, a.binaries, a.datas, [],
    name="asr_sidecar",
    debug=False,
    strip=False,
    upx=False,
    console=True,  # JSON-lines protocol on stdout
)
