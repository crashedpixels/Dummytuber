"""Assemble the browser version of DummyTuber (no Electron needed) into build/browser.

    python3 browser/make_browser_build.py
    python3 build/browser/editor_server.py      # then open the address it prints

It copies the shared page (app/), the default model and rig project, and the small Python server.
"""
import os, shutil
HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.dirname(HERE)
OUT = os.path.join(SRC, 'build', 'browser')
if os.path.exists(OUT):
    shutil.rmtree(OUT)
shutil.copytree(os.path.join(SRC, 'app'), OUT, ignore=shutil.ignore_patterns('defaults'))
for d in ('models', 'rig_project'):
    shutil.copytree(os.path.join(SRC, 'app', 'defaults', d), os.path.join(OUT, d))
for f in ('editor_server.py', 'start-mac-linux.sh', 'start-windows.bat'):
    shutil.copy2(os.path.join(HERE, f), OUT)
shutil.copy2(os.path.join(HERE, 'README_browser_version.md'), os.path.join(OUT, 'README.md'))
print('Browser version ready in', OUT)
