' Watchdog for the Tree Host host agent: runs every 5 minutes via Task Scheduler and starts the
' agent (hidden) only if no node.exe is already running host-agent.js. Safe to run any time.
Dim svc, proc, found
found = False
Set svc = GetObject("winmgmts:root\cimv2")
For Each proc In svc.ExecQuery("SELECT CommandLine FROM Win32_Process WHERE Name='node.exe'")
  If InStr(1, proc.CommandLine, "host-agent.js", 1) > 0 Then found = True
Next
If Not found Then
  CreateObject("WScript.Shell").Run "wscript.exe ""D:\Tree Host Updated\Tree-Host\tools\host-agent-hidden.vbs""", 0, False
End If
