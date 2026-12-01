$target = Join-Path $PSScriptRoot '.env'
if (Test-Path -LiteralPath $target) {
    Write-Host 'Existing .env kept.'
    exit 0
}
function New-Token {
    $bytes = New-Object byte[] 32
    $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
    return [BitConverter]::ToString($bytes).Replace('-', '').ToLowerInvariant()
}
@("API_KEY=$(New-Token)", "VIEW_KEY=$(New-Token)", "DB_PASSWORD=$(New-Token)") | Set-Content -Encoding ascii -LiteralPath $target
Write-Host 'Created .env. Use VIEW_KEY to unlock the dashboard.'
