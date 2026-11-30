# Local preview server (this PC only). Stop with Ctrl+C.
param([int]$Port = 8080)
$root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..')).TrimEnd('\') + '\'
$types = @{ '.html'='text/html; charset=utf-8'; '.css'='text/css; charset=utf-8'; '.js'='text/javascript; charset=utf-8'; '.png'='image/png'; '.jpg'='image/jpeg'; '.m4a'='audio/mp4'; '.mp3'='audio/mpeg' }
$listener = New-Object Net.HttpListener
$listener.Prefixes.Add("http://localhost:$Port/")
$listener.Start()
Write-Host "Open http://localhost:$Port/"
try {
  while ($listener.IsListening) {
    # Wait in short steps so that Ctrl+C works
    $task = $listener.GetContextAsync()
    while (-not $task.Wait(200)) { }
    $context = $task.Result
    $response = $context.Response
    try {
      $path = [Uri]::UnescapeDataString($context.Request.Url.AbsolutePath).TrimStart('/')
      if ($path -eq '' -or $path.EndsWith('/')) { $path += 'index.html' }
      $file = [IO.Path]::GetFullPath((Join-Path $root $path))
      $inside = $file.StartsWith($root, [StringComparison]::OrdinalIgnoreCase)
      $hidden = $path -match '(^|[\\/])\.'
      if ($inside -and -not $hidden -and [IO.File]::Exists($file)) {
        $bytes = [IO.File]::ReadAllBytes($file)
        $type = $types[[IO.Path]::GetExtension($file).ToLower()]
        if (-not $type) { $type = 'application/octet-stream' }
        $response.ContentType = $type
        $response.Headers.Add('Cache-Control', 'no-store')
        $response.ContentLength64 = $bytes.Length
        $response.OutputStream.Write($bytes, 0, $bytes.Length)
      } else {
        $response.StatusCode = 404
      }
    } catch {
      Write-Host $_.Exception.Message
    } finally {
      try { $response.Close() } catch { }
    }
  }
} finally {
  $listener.Stop()
}
