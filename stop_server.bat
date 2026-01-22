@echo off
echo Looking for process on port 8000...
for /f "tokens=5" %%a in ('netstat -aon ^| find ":8000" ^| find "LISTENING"') do (
    echo Killing process %%a
    taskkill /f /pid %%a
)
echo Server stopped (if it was running).
pause
