# PyInstaller recipe for bb4-server.exe, the backend inside the BB4 Agents installer.
# Built by scripts\build-installer.ps1; output in backend\packaging\dist\bb4-server.
from PyInstaller.utils.hooks import collect_all, collect_submodules

datas = [("../bb4/db/migrations", "bb4/db/migrations")]
binaries = []
hiddenimports = collect_submodules("bb4") + collect_submodules("uvicorn")

# Loaded lazily (voice, speech, what's playing, the calendar), so PyInstaller can't see them.
for package in ("faster_whisper", "ctranslate2", "onnxruntime", "tokenizers", "av",
                "kokoro_onnx", "espeakng_loader", "phonemizer", "piper",
                "winrt", "recurring_ical_events", "icalendar", "segno"):
    try:
        d, b, h = collect_all(package)
    except Exception:
        continue
    datas += d
    binaries += b
    hiddenimports += h

a = Analysis(
    ["bb4_server.py"],
    pathex=[".."],
    binaries=binaries,
    datas=datas,
    hiddenimports=hiddenimports,
    excludes=["tkinter", "pytest", "bb4.evals"],
)
pyz = PYZ(a.pure)
exe = EXE(pyz, a.scripts, [], exclude_binaries=True, name="bb4-server",
          console=False, icon="../../assets/bb4.ico")
coll = COLLECT(exe, a.binaries, a.datas, name="bb4-server")
