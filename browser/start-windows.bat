@echo off
cd /d "%~dp0"
set PY=python
where python >nul 2>nul || set PY=py
echo Starting DummyTuber. Your browser will open it; keep this window open while you use it.
%PY% editor_server.py
pause
