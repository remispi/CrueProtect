@echo off
setlocal
chcp 65001 >nul
title CrueProtect
cd /d "%~dp0"
if not defined PORT set PORT=8000

echo.
echo   CrueProtect - prevention des inondations (CASGBS)
echo   ------------------------------------------------
echo.

rem --- 1. Environnement Python (premier lancement uniquement)
if not exist ".venv\installe.ok" (
  where python >nul 2>nul || (echo [ERREUR] Python 3.11+ est requis : https://www.python.org/downloads/ & pause & exit /b 1)
  echo [1/3] Creation de l'environnement Python...
  call :installer_uv || call :installer_pip || (pause & exit /b 1)
  echo ok> ".venv\installe.ok"
) else (
  echo [1/3] Environnement Python : OK
)

rem --- 2. Interface web compilee (premier lancement uniquement)
if not exist "frontend\dist\index.html" (
  where npm >nul 2>nul || (echo [ERREUR] Node.js 20+ est requis pour compiler l'interface : https://nodejs.org & pause & exit /b 1)
  echo [2/3] Compilation de l'interface...
  pushd frontend
  call npm install --silent || (popd & echo [ERREUR] npm install a echoue. & pause & exit /b 1)
  call npm run build --silent || (popd & echo [ERREUR] La compilation a echoue. & pause & exit /b 1)
  popd
) else (
  echo [2/3] Interface web : OK
)

rem --- 3. Serveur + ouverture du navigateur des qu'il repond
echo [3/3] Demarrage sur http://localhost:%PORT%  (fermez cette fenetre ou Ctrl+C pour arreter)
echo.
if not defined NOBROWSER start "" /b powershell -NoProfile -WindowStyle Hidden -Command "for($i=0;$i -lt 60;$i++){try{Invoke-WebRequest -UseBasicParsing http://127.0.0.1:%PORT%/api/meta -TimeoutSec 2 | Out-Null; Start-Process 'http://localhost:%PORT%'; break}catch{Start-Sleep 1}}"
".venv\Scripts\python.exe" -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port %PORT%
echo.
echo Serveur arrete.
pause
exit /b

rem --- Installation des dependances Python : uv (quelques secondes) s'il est present, sinon pip
:installer_uv
where uv >nul 2>nul || exit /b 1
uv venv --quiet --seed --python python .venv || exit /b 1
uv pip install --quiet --python .venv\Scripts\python.exe -r backend\requirements.txt
exit /b

:installer_pip
python -m venv .venv || (echo [ERREUR] Creation de l'environnement impossible. & exit /b 1)
".venv\Scripts\python.exe" -m pip install --quiet --disable-pip-version-check -r backend\requirements.txt || (echo [ERREUR] Installation des dependances Python impossible. & exit /b 1)
