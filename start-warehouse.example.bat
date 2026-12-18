@echo off
cd /d "%~dp0"
rem Set WAREHOUSE_HOST to the LAN IP of the server when ready.
set "WAREHOUSE_HOST=127.0.0.1"
set "WAREHOUSE_PORT=5175"
node server/start-warehouse.ts
