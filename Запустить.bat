@echo off
chcp 65001 >nul
title Запуск проекта TZ.13 Pro

echo [1/2] Запуск локального сервера базы данных Node.js...
cd JSON
start /b node server.js
cd ..

timeout /t 2 /nobreak >nul

echo [2/2] Открытие канбан-доски в браузере...
start http://localhost:3000

echo Система успешно запущена в фоновом режиме!
timeout /t 2 /nobreak >nul
exit