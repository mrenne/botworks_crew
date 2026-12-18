# BotWorks Crew local server for Windows.
# Serves the "app" folder to this computer only (localhost) and opens the
# browser. Nothing is installed and nothing leaves this computer.
# Written for Windows PowerShell 5.1, which ships with Windows 10 and 11.
$ErrorActionPreference = "Stop"
$root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot "..\app".Replace("\", [IO.Path]::DirectorySeparatorChar)))
$base = "@BASE@"
# Always the same port: the browser keeps saved programs per address, so a
# different port would look like a different, empty app.
$port = 8377
if ($env:BOTWORKS_PORT) { $port = [int]$env:BOTWORKS_PORT }
$url = "http://localhost:$port$base/"

$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add("http://localhost:$port/")
try {
    $listener.Start()
} catch {
    Write-Host ""
    Write-Host "BotWorks Crew could not start on port $port."
    Write-Host "It may already be running: look for another BotWorks Crew window,"
    Write-Host "or open $url in Chrome or Edge."
    Write-Host ""
    Write-Host $_.Exception.Message
    exit 1
}

$types = @{
    ".html" = "text/html; charset=utf-8"; ".js" = "text/javascript; charset=utf-8"; ".css" = "text/css; charset=utf-8"
    ".json" = "application/json; charset=utf-8"; ".webmanifest" = "application/manifest+json"; ".svg" = "image/svg+xml"
    ".png" = "image/png"; ".jpg" = "image/jpeg"; ".gif" = "image/gif"; ".ico" = "image/x-icon"
    ".woff" = "font/woff"; ".woff2" = "font/woff2"; ".ttf" = "font/ttf"
    ".mp3" = "audio/mpeg"; ".wav" = "audio/wav"; ".ogg" = "audio/ogg"
    ".txt" = "text/plain; charset=utf-8"; ".ts" = "text/plain; charset=utf-8"
}

Write-Host ""
Write-Host "  BotWorks Crew is running."
Write-Host "  Address:  $url"
Write-Host ""
Write-Host "  Keep this window open while you work."
Write-Host "  Close it when you are finished."
Write-Host ""
if (-not $env:BOTWORKS_NO_BROWSER) { Start-Process $url }

while ($listener.IsListening) {
    $context = $listener.GetContext()
    $response = $context.Response
    try {
        $path = [Uri]::UnescapeDataString($context.Request.Url.AbsolutePath)
        if ($path.EndsWith("/")) { $path += "index.html" }
        $relative = $path.TrimStart("/").Replace("/", [IO.Path]::DirectorySeparatorChar)
        $file = [IO.Path]::GetFullPath((Join-Path $root $relative))
        if ($file.StartsWith($root + [IO.Path]::DirectorySeparatorChar) -and [IO.File]::Exists($file)) {
            $bytes = [IO.File]::ReadAllBytes($file)
            $extension = [IO.Path]::GetExtension($file).ToLowerInvariant()
            if ($types.ContainsKey($extension)) { $response.ContentType = $types[$extension] }
            else { $response.ContentType = "application/octet-stream" }
            $response.Headers.Add("Cache-Control", "no-cache")
            $response.ContentLength64 = $bytes.Length
            if ($context.Request.HttpMethod -ne "HEAD") { $response.OutputStream.Write($bytes, 0, $bytes.Length) }
        } else {
            $response.StatusCode = 404
        }
    } catch {
        try { $response.StatusCode = 500 } catch { }
    } finally {
        try { $response.Close() } catch { }
    }
}
