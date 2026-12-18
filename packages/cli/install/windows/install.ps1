$ErrorActionPreference = "Stop"

$sourceDir = $PSScriptRoot
$exeSource = Join-Path $sourceDir "kikicode.exe"
if (-not (Test-Path -LiteralPath $exeSource)) {
  Write-Error "kikicode.exe was not found next to install.ps1"
  exit 1
}

$installDir = Join-Path $env:LOCALAPPDATA "Programs\KikiCode CLI"
New-Item -ItemType Directory -Force -Path $installDir | Out-Null

foreach ($name in @("kikicode.exe", "LICENSE", "NOTICE")) {
  $source = Join-Path $sourceDir $name
  if (Test-Path -LiteralPath $source) {
    Copy-Item -LiteralPath $source -Destination (Join-Path $installDir $name) -Force
  }
}

$current = [Environment]::GetEnvironmentVariable("Path", "User")
if ($null -eq $current) { $current = "" }

$target = $installDir.TrimEnd("\")
$normalizedTarget = $target.ToLowerInvariant()
$entries = @(
  $current -split ";" |
    ForEach-Object { $_.Trim() } |
    Where-Object { $_ -ne "" -and $_.TrimEnd("\").ToLowerInvariant() -ne $normalizedTarget }
)

$newPath = (@($target) + $entries) -join ";"
if ($newPath -ne $current) {
  [Environment]::SetEnvironmentVariable("Path", $newPath, "User")
  try {
    Add-Type -Namespace KikiCode -Name NativeMethods -MemberDefinition @"
using System;
using System.Runtime.InteropServices;
public static class NativeMethods {
  [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  public static extern IntPtr SendMessageTimeout(IntPtr hWnd, uint Msg, UIntPtr wParam, string lParam, uint fuFlags, uint uTimeout, out UIntPtr lpdwResult);
}
"@
    $result = [UIntPtr]::Zero
    [KikiCode.NativeMethods]::SendMessageTimeout([IntPtr]0xffff, 0x1a, [UIntPtr]::Zero, "Environment", 2, 5000, [ref]$result) | Out-Null
  } catch {
    # The PATH entry is saved in the registry either way; a new terminal will pick it up.
  }
}

Write-Host "Installed KikiCode CLI to: $installDir"
Write-Host "Added to user PATH: $target"
Write-Host "Open a new terminal and run: kikicode"
exit 0
