Set WshShell = CreateObject("WScript.Shell") 
WshShell.CurrentDirectory = "c:\Users\user\Desktop\tx628-web\backend"
WshShell.Run "venv\Scripts\python.exe -m uvicorn main:app --host 0.0.0.0 --port 8000", 0
Set WshShell = Nothing 
