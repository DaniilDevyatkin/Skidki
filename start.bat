@echo off
echo === DEVSKIDKA: Build и запуск ===

echo.
echo [1/3] Сборка проекта...
call npx tsc
call npx vite build

echo.
echo [2/3] Запуск сервера...
start /b npx tsx src/index.ts > nul 2>&1

echo Ожидание запуска сервера...
timeout /t 5 /nobreak > nul

echo.
echo [3/3] Запуск автоматического прогона...
node run.js

echo.
echo Завершено. Нажмите любую клавишу для выхода.
pause > nul
