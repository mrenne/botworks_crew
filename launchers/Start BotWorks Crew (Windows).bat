@echo off
title BotWorks Crew - keep this window open while you work
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0launcher\server.ps1"
if errorlevel 1 pause
