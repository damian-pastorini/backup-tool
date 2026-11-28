' Backup Tool - keeps a WSL distro running after an export started it again, without any window.
' Usage: wscript scripts\keep-distro-running.vbs <distro name>
' It starts "wsl.exe -d <distro> --exec sleep infinity" hidden and returns at once. Started from Node as a detached
' process, wsl.exe opens a visible empty console of its own, and started hidden by wscript it fails; PowerShell's
' Start-Process -WindowStyle Hidden runs it with a console nobody sees (like compact-wsl does). wscript has no console
' itself, so PowerShell starts hidden too. The sleep ends with "wsl --terminate <distro>" or "wsl --shutdown".
If WScript.Arguments.Count < 1 Then
    WScript.Quit 1
End If
Dim shell
Set shell = CreateObject("WScript.Shell")
shell.Run "powershell.exe -NoProfile -WindowStyle Hidden -Command ""Start-Process -FilePath wsl.exe" _
    & " -ArgumentList '-d','" & WScript.Arguments(0) & "','--exec','sleep','infinity' -WindowStyle Hidden""", 0, False
