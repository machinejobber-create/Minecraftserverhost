' Starts the Tree Host host agent with no console window. Output goes to the testers data folder.
' Used by the TreeHost-HostAgent scheduled task (see host-agent-check.vbs).
Set sh = CreateObject("WScript.Shell")
sh.CurrentDirectory = "D:\Tree Host Updated\Tree-Host\agent"
sh.Run "cmd /c """"C:\Program Files\nodejs\node.exe"" ""D:\Tree Host Updated\Tree-Host\agent\host-agent.js"" >> ""D:\tree-host-testers\host-agent.log"" 2>&1""", 0, False
