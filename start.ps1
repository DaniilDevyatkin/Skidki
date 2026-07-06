# DEVSKIDKA: Build и запуск
Write-Host "=== DEVSKIDKA: Build и запуск ===" -ForegroundColor Cyan

Write-Host "`n[1/2] Сборка проекта..." -ForegroundColor Yellow
npx tsc
npx vite build

Write-Host "`n[2/2] Запуск сервера и прогон..." -ForegroundColor Yellow
$server = Start-Process powershell -ArgumentList "-Command", "cd D:\DEVyatkin\MarketPlace; `$env:JWT_SECRET='devskidka_local_secret'; npx tsx src/index.ts" -PassThru

Write-Host "Ожидание запуска сервера (10 сек)..."
Start-Sleep -Seconds 10

node run.js

Write-Host "`nОстановка сервера..."
Stop-Process -Id $server.Id -Force -ErrorAction SilentlyContinue
Write-Host "Готово!"
