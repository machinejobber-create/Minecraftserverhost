# Tree Host stream music player: plays the original Tree Host tracks in this folder (*.mp3) in shuffled order,
# forever, with a soft fade between tracks. Writes now-playing.txt (for an OBS Text source) and
# public/overlay/now-playing.json for the "now playing" overlay (http://localhost:8770/overlay/music.html). With a
# Tree Host API token in site-token.txt here (the owner account's: Account -> API tokens), it also tells the hosted site,
# so the overlay works from https://demo.treehost.online/overlay/music.html. site-url.txt changes the site.
#   Keys:  N next   P pause/resume   + / - volume   A-Z pick a track   1-9,0 pick a track on loop
#          O loop this track   Q quit
# Track letters are A, B, C... down the list. The command keys (N P O Q) win over track letters,
# so tracks at those positions are picked with the number row or by looping first.
# Chat control (tools/stream-overlays/chat-control.js) writes "next" to command.txt here when chat votes !skip.
# In OBS, capture it with an Application Audio Capture of this window ("Tree Host Stream Music").
param([double]$Volume = 0.5)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName PresentationCore
$here = $PSScriptRoot
$Host.UI.RawUI.WindowTitle = 'Tree Host Stream Music'
$tracks = @(Get-ChildItem -Path $here -Filter *.mp3 | Sort-Object Name)
if (-not $tracks.Count) { Write-Host 'No music yet. Run: python make_music.py' -ForegroundColor Yellow; Read-Host 'Press Enter'; exit 1 }
$nowFile = Join-Path $here 'now-playing.txt'
$commandFile = Join-Path $here 'command.txt'
$jsonFile = [IO.Path]::GetFullPath((Join-Path $here '..\..\public\overlay\now-playing.json'))
$utf8 = New-Object Text.UTF8Encoding $false
# The hosted site (optional): where to send what's playing, and the token that's allowed to.
$tokenFile = Join-Path $here 'site-token.txt'
$siteToken = if (Test-Path $tokenFile) { (Get-Content $tokenFile -Raw).Trim() } else { '' }
$siteUrl = if (Test-Path (Join-Path $here 'site-url.txt')) { (Get-Content (Join-Path $here 'site-url.txt') -Raw).Trim().TrimEnd('/') } else { 'https://demo.treehost.online' }
$lastSent = ''
$lastSentAt = [DateTime]::MinValue
$names = @{ dawn = 'Dawn (lo-fi)'; chillhop = 'Chillhop'; warm = 'Warm'; pluck = 'Pluck (upbeat)'; tension = 'Tension (ambient)'
  midnight = 'Midnight (lo-fi piano)'; sunset = 'Sunset (jazzy)'; blocks = 'Blocks (upbeat)'; rain = 'Rain (ambient)'; builder = 'Builder (focus)' }
$player = New-Object System.Windows.Media.MediaPlayer
$order = New-Object System.Collections.ArrayList
$current = $null
$loopOne = $false
$paused = $false
$quitting = $false
$changedAt = 0

function Title($t) { $k = [IO.Path]::GetFileNameWithoutExtension($t.Name); if ($names.ContainsKey($k)) { $names[$k] } else { $k } }
function Draw {
  Clear-Host
  Write-Host ''
  Write-Host '  Tree Host Stream Music' -ForegroundColor Green
  Write-Host '  Original music, synthesized from scratch: no copyright, safe on Twitch and YouTube' -ForegroundColor DarkGray
  Write-Host ''
  Write-Host ("  Now playing:  " + (Title $current) + $(if ($paused) { '   (paused)' } elseif ($loopOne) { '   (looping this track)' } else { '' })) -ForegroundColor White
  Write-Host ("  Volume:       {0}%" -f [math]::Round($player.Volume * 100)) -ForegroundColor White
  Write-Host ''
  for ($i = 0; $i -lt $tracks.Count; $i++) { $label = if ($i -lt 26) { [string][char]([int][char]'A' + $i) } else { "$($i + 1)" }; Write-Host ("   {0}  {1}" -f $label, (Title $tracks[$i])) -ForegroundColor $(if ($tracks[$i] -eq $current) { 'Green' } else { 'Gray' }) }
  Write-Host ''
  Write-Host '  N next   P pause   + / - volume   A-Z pick   1-9,0 pick + loop   O loop this track   Q quit' -ForegroundColor DarkGray
}
# What the overlay shows: the track, when it started (so it can draw the progress), and whether it's paused.
function Publish {
  $k = if ($current) { [IO.Path]::GetFileNameWithoutExtension($current.Name) } else { $null }
  $dur = if ($player.NaturalDuration.HasTimeSpan) { [math]::Round($player.NaturalDuration.TimeSpan.TotalSeconds, 1) } else { 0 }
  $pos = [math]::Round($player.Position.TotalSeconds, 1)
  $data = [ordered]@{
    playing = [bool]($current -and -not $paused -and -not $script:quitting)
    key = $k
    title = if ($current) { Title $current } else { $null }
    duration = $dur
    position = $pos
    at = [DateTimeOffset]::Now.ToUnixTimeMilliseconds()
    loop = $loopOne
    changed = $script:changedAt
  }
  $json = $data | ConvertTo-Json -Compress
  try { [IO.File]::WriteAllText($jsonFile, $json, $utf8) } catch {}
  # The hosted site: on every change, and every 20 seconds so the overlay knows the player is still there. Sent in the
  # background (UploadStringAsync), so a slow network never holds up the music.
  if ($siteToken) {
    $key = "$($data.playing)|$($data.key)|$($data.loop)|$($data.changed)"
    if ($key -ne $script:lastSent -or ((Get-Date) - $script:lastSentAt).TotalSeconds -ge 20) {
      $script:lastSent = $key
      $script:lastSentAt = Get-Date
      try {
        $wc = New-Object System.Net.WebClient
        $wc.Headers['Content-Type'] = 'application/json'
        $wc.Headers['Authorization'] = "Bearer $siteToken"
        $wc.UploadStringAsync([Uri]"$siteUrl/api/overlay/now-playing", 'POST', $json)
      } catch {}
    }
  }
}
function Fade($from, $to, $ms) {
  $steps = 20
  for ($s = 1; $s -le $steps; $s++) { $player.Volume = $from + ($to - $from) * $s / $steps; Start-Sleep -Milliseconds ($ms / $steps) }
}
function Play($t) {
  $script:current = $t
  if ($player.Source) { Fade $player.Volume 0 600 }
  $player.Open([Uri]$t.FullName)
  $player.Volume = 0
  $player.Play()
  for ($w = 0; $w -lt 20 -and -not $player.NaturalDuration.HasTimeSpan; $w++) { Start-Sleep -Milliseconds 100 }
  $script:changedAt = [DateTimeOffset]::Now.ToUnixTimeMilliseconds()
  Publish
  Fade 0 $script:Volume 1200
  Set-Content -Path $nowFile -Value ("Music: Tree Host - " + (Title $t)) -Encoding utf8
  Draw
}
function NextTrack {
  if (-not $order.Count) { $tracks | Get-Random -Count $tracks.Count | ForEach-Object { [void]$order.Add($_) } }
  $t = $order[0]; $order.RemoveAt(0)
  if ($t -eq $current -and $tracks.Count -gt 1 -and $order.Count) { [void]$order.Add($t); $t = $order[0]; $order.RemoveAt(0) }
  Play $t
}

NextTrack
try {
  while ($true) {
    Start-Sleep -Milliseconds 150
    # A track ends: start it again (looping) or go on to the next one. The tracks loop seamlessly on their own.
    if (-not $paused -and $player.NaturalDuration.HasTimeSpan -and $player.Position -ge ($player.NaturalDuration.TimeSpan - [TimeSpan]::FromMilliseconds(200))) {
      if ($loopOne) { $player.Position = [TimeSpan]::Zero; $player.Play(); Publish } else { NextTrack }
    }
    if (Test-Path $commandFile) {
      $cmd = try { (Get-Content $commandFile -Raw).Trim().ToLower() } catch { '' }
      Remove-Item $commandFile -ErrorAction SilentlyContinue
      if ($cmd -eq 'next') { NextTrack }
    }
    if (-not [Console]::KeyAvailable) { continue }
    $k = [Console]::ReadKey($true)
    $ch = $k.KeyChar.ToString().ToLower()
    # Commands first: N/P/O/Q are also letter positions, so they keep their jobs. Letters pick a
    # track (loop off); digits pick the same position but loop it (loop on).
    if ($ch -eq 'q') { $script:quitting = $true; Publish; Fade $player.Volume 0 600; return }
    elseif ($ch -eq 'n') { NextTrack }
    elseif ($ch -eq 'p') { if ($paused) { $player.Play(); $paused = $false } else { $player.Pause(); $paused = $true }; Publish; Draw }
    # 1.0 and 0.0, not 1 and 0: with whole numbers PowerShell picks Math.Min(int, int) and rounds the volume to 0 or 1.
    elseif ($ch -eq '+' -or $ch -eq '=') { $Volume = [math]::Round([math]::Min(1.0, $Volume + 0.05), 2); $player.Volume = $Volume; Draw }
    elseif ($ch -eq '-' -or $ch -eq '_') { $Volume = [math]::Round([math]::Max(0.0, $Volume - 0.05), 2); $player.Volume = $Volume; Draw }
    elseif ($ch -eq 'o') { $loopOne = -not $loopOne; Publish; Draw }
    elseif ($ch -ge '1' -and $ch -le '9' -or $ch -eq '0') {
      $i = if ($ch -eq '0') { 9 } else { [int]$ch - 1 }
      if ($i -lt $tracks.Count) { $loopOne = $true; Play $tracks[$i] }
    }
    elseif ($ch -ge 'a' -and $ch -le 'z') {
      $i = [int][char]$ch - [int][char]'a'
      if ($i -lt $tracks.Count) { $loopOne = $false; Play $tracks[$i] }
    }
  }
} finally {
  $player.Stop()
  $script:quitting = $true
  Publish
  Set-Content -Path $nowFile -Value '' -Encoding utf8
}
