param([switch]$NoBrowser)
$ErrorActionPreference = 'Stop'
$url = 'http://127.0.0.1:5173'
$node = 'C:\Program Files\nodejs\node.exe'
if (-not (Test-Path -LiteralPath $node)) { throw 'Node.js was not found.' }
$npm = 'C:\Program Files\nodejs\node_modules\npm\bin\npm-cli.js'
$env:Path = 'C:\Program Files\nodejs;' + $env:Path
function Test-SyllabusReady {
    & $node -e "Promise.all([fetch('http://127.0.0.1:5173/'),fetch('http://127.0.0.1:3001/api/health')]).then(async ([web,api])=>{if(!web.ok||!api.ok||!(await web.text()).includes('Satbayev'))process.exit(1)}).catch(()=>process.exit(1))" 2>$null
    return ($LASTEXITCODE -eq 0)
}
$running = $false
$running = Test-SyllabusReady
if (-not $running) {
    $logs = Join-Path $PSScriptRoot 'work'
    New-Item -ItemType Directory -Force -Path $logs | Out-Null
    $process = Start-Process -FilePath $node -ArgumentList @(('"' + $npm + '"'), 'run', 'dev') -WorkingDirectory $PSScriptRoot -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $logs 'server.log') -RedirectStandardError (Join-Path $logs 'server-error.log')
    $process.Id | Set-Content (Join-Path $logs 'server.pid')
    for ($attempt = 0; $attempt -lt 30; $attempt++) {
        Start-Sleep -Milliseconds 300
        if (Test-SyllabusReady) { $running = $true; break }
    }
    if (-not $running) { throw 'Syllabus did not start. See work/server-error.log.' }
}
if (-not $NoBrowser) { Start-Process $url }
Write-Output "Syllabus: $url"
