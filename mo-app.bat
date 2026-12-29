@echo off
title Doc Han - dung dong cua so nay khi dang hoc
cd /d "%~dp0"
start "" msedge http://localhost:8080/
python -m http.server 8080 --bind 127.0.0.1
echo.
echo May chu da dung. Neu ban khong tu tat, hay chup lai dong loi phia tren.
pause
