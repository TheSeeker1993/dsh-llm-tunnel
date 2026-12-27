$ErrorActionPreference = 'Stop'
Push-Location $PSScriptRoot
try {
    & "$PSScriptRoot/transport/build.ps1"
    if ($LASTEXITCODE) { throw 'Transport build failed' }
    node pack.mjs
    if ($LASTEXITCODE) { throw 'Tests or packaging failed' }
    foreach ($role in 'gateway', 'remote') {
        npm.cmd pack "./$role" --ignore-scripts --offline --silent --pack-destination dist
        if ($LASTEXITCODE) { throw "npm pack failed: $role" }
    }
    $sums = node shared/verify-pack.mjs
    if ($LASTEXITCODE) { throw 'Package verification failed' }
    $sums | Set-Content -Encoding ascii dist/SHA256SUMS.txt
    $sums
} finally { Pop-Location }
