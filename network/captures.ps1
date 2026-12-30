# powershell -ExecutionPolicy Bypass -File captures.ps1 [pow|poa]
# Opens one real console per node, runs the Geth commands in it and saves an image of that window
# only (never the rest of the screen). Windows only. Start the network first.
param([ValidateSet("pow", "poa")][string]$Network = "poa")
$ErrorActionPreference = "Stop"
$dataDir = if ($env:BLOCKCHAIN_TP_HOME) { $env:BLOCKCHAIN_TP_HOME } else { Join-Path $env:LOCALAPPDATA "blockchain-tp" }
$gethDir = Join-Path $dataDir "dl\geth-windows-amd64-1.11.6-ea9e62ca"
$output = Join-Path $PSScriptRoot "..\results\network\captures"
New-Item -ItemType Directory -Force $output | Out-Null

Add-Type -AssemblyName System.Drawing
Add-Type @"
using System; using System.Runtime.InteropServices;
public static class Win {
  public struct Rect { public int L, T, R, B; }
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr FindWindow(string c, string title);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out Rect r);
  [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr h, IntPtr dc, uint flags);
}
"@
[Win]::SetProcessDPIAware() | Out-Null

$url = "http://127.0.0.1:" + $(if ($Network -eq "pow") { 8042 } else { 8142 })
function Get-Height {
  $body = '{"jsonrpc":"2.0","id":1,"method":"eth_blockNumber","params":[]}'
  (Invoke-RestMethod $url -Method Post -ContentType "application/json" -Body $body).result
}
# Start just after a block, so that the three nodes are read before the next one.
$height = Get-Height
while ((Get-Height) -eq $height) { Start-Sleep -Milliseconds 200 }

$actors = "university", "ministry", "verifier"
$windows = foreach ($i in 1..3) {
  $title = "$Network - node $i ($($actors[$i - 1]))"
  $done = Join-Path $env:TEMP "capture-$Network-$i.done"
  Remove-Item $done -ErrorAction SilentlyContinue
  $batch = Join-Path $env:TEMP "capture-$Network-$i.cmd"
  $pipe = "\\.\pipe\blockchain-tp-$Network-$i"
  @"
@echo off
title $title
mode con cols=150 lines=62
set "PATH=$gethDir;%PATH%"
prompt node$i`$G`$S
@echo on
geth attach --exec "[eth.blockNumber, eth.getBlock('latest').hash]" $pipe
geth attach --exec "admin.peers" $pipe
@echo off
echo done> "$done"
pause > nul
"@ | Set-Content $batch -Encoding Default
  $process = Start-Process conhost.exe -ArgumentList "cmd.exe /d /c `"$batch`"" -PassThru
  @{ Title = $title; Done = $done; Batch = $batch; Process = $process; File = Join-Path $output "$Network-node$i-$($actors[$i - 1]).png" }
}
try {
  foreach ($w in $windows) {
    $limit = (Get-Date).AddSeconds(20)
    while (-not (Test-Path $w.Done)) {
      if ((Get-Date) -gt $limit) { throw "The console '$($w.Title)' did not finish" }
      Start-Sleep -Milliseconds 100
    }
    Start-Sleep -Milliseconds 500
    $handle = [Win]::FindWindow("ConsoleWindowClass", $w.Title)
    if ($handle -eq [IntPtr]::Zero) { throw "Window '$($w.Title)' not found" }
    $r = New-Object Win+Rect
    [Win]::GetWindowRect($handle, [ref]$r) | Out-Null
    $image = New-Object Drawing.Bitmap ($r.R - $r.L), ($r.B - $r.T)
    $graphics = [Drawing.Graphics]::FromImage($image)
    $dc = $graphics.GetHdc()
    [Win]::PrintWindow($handle, $dc, 2) | Out-Null
    $graphics.ReleaseHdc($dc)
    $image.Save($w.File, [Drawing.Imaging.ImageFormat]::Png)
    $graphics.Dispose(); $image.Dispose()
    Write-Output "Saved: $($w.File)"
  }
} finally {
  foreach ($w in $windows) {
    Get-CimInstance Win32_Process -Filter "ParentProcessId=$($w.Process.Id)" | ForEach-Object { Stop-Process $_.ProcessId -Force -ErrorAction SilentlyContinue }
    Stop-Process $w.Process.Id -Force -ErrorAction SilentlyContinue
    Remove-Item $w.Batch, $w.Done -ErrorAction SilentlyContinue
  }
}
