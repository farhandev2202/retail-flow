@echo off
cd /d "%~dp0"
rem Set WAREHOUSE_HOST to the LAN IP of the server when ready.
set "WAREHOUSE_HOST=127.0.0.1"
set "WAREHOUSE_PORT=5175"
rem Ganti PIN contoh ini; MySQL dibaca dari .env.retail.local atau TESTER_RETAIL_*.
set "WAREHOUSE_PIN=123456"
node server/start-warehouse.ts
