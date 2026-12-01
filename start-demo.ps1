$ErrorActionPreference = 'Stop'
Push-Location $PSScriptRoot
try {
    docker info --format '{{.ServerVersion}}' | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Open Docker Desktop with the Linux engine running, then run this launcher again.' }
    & .\setup.ps1
    docker compose up --build -d
    if ($LASTEXITCODE -ne 0) { throw 'Compose startup failed. Read the service error above.' }
    $deadline = (Get-Date).AddMinutes(4)
    do {
        try {
            $health = Invoke-RestMethod 'http://127.0.0.1:8080/api/health' -TimeoutSec 3
            if ($health.api -eq 'running') { break }
        } catch {}
        Start-Sleep -Seconds 2
    } while ((Get-Date) -lt $deadline)
    if ($health.api -ne 'running') { throw 'API startup timed out. Check docker compose logs api.' }
    docker compose exec -T api python demo.py
    if ($LASTEXITCODE -ne 0) { throw 'Demo ingestion failed. Check docker compose logs api kafka.' }
    Write-Host 'Dashboard: http://localhost:8080'
    Write-Host 'Use VIEW_KEY from .env to sign in. Alert inbox: http://localhost:8025'
} finally {
    Pop-Location
}
