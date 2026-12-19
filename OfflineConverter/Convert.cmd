@echo off
setlocal
cd /d "%~dp0"
set "PY=.venv\Scripts\python.exe"
if not exist "%PY%" (
  python -m venv .venv
  if errorlevel 1 goto failed
)
"%PY%" -c "import PIL,numpy,reportlab,pypdfium2" >nul 2>&1
if errorlevel 1 (
  "%PY%" -m pip install -r requirements.txt
  if errorlevel 1 goto failed
)
"%PY%" -X utf8 convert.py %*
if errorlevel 1 goto failed
if "%~1"=="" pause
exit /b 0
:failed
echo Check the error above. First use needs Python 3.11+ and internet access.
if "%~1"=="" pause
exit /b 1
