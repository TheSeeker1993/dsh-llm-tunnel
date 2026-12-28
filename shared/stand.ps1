param([switch]$Install)
$ErrorActionPreference = 'Stop'
Push-Location "$PSScriptRoot/.."
try {
    $target = Join-Path (Resolve-Path dist).Path ('isolated-' + [guid]::NewGuid())
    foreach ($role in 'remote','gateway') {
        $name = "dsh-llm-$role"
        $version = node -p "require('./$role/package.json').version"
        New-Item -ItemType Directory "$target/$name" | Out-Null
        tar.exe -xf "dist/$name-$version.tgz" -C "$target/$name" --strip-components 1
        if ($LASTEXITCODE) { throw "Cannot unpack $name" }
    }
    foreach ($version in '0.3.0-rc.5','0.4.0-rc.1') {
        $stand = ".tools/stand/$version"
        $legacy = $version.StartsWith('0.3.')
        if ($Install) {
            $packages = @('agent','llm','storage-domain','storage-json','web','tool-web','package-manifest','app-boot')
            $cordis = '4.2.1'
            if (!$legacy) {
                $packages += @('agent-team','auxiliary-model','tool-subagent','tool-subagent-control','subagent','session')
                $cordis = '4.3.0'
            }
            $specs = $packages | ForEach-Object { "@deepseek-ai/dsh-$_@$version" }
            npm.cmd install --prefix $stand --ignore-scripts --no-audit --no-fund --save-exact "@deepseek-ai/cordis@$cordis" @specs
            if ($LASTEXITCODE) { throw "Cannot prepare DSH $version" }
        }
        $env:DSH_INSTALL_DIR = (Resolve-Path $stand).Path
        $env:TUNNEL_CLIENT_RUNTIME = $env:DSH_INSTALL_DIR
        $env:TUNNEL_CLIENT_LEGACY = if ($legacy) { '1' } else { $null }
        $modules = "$stand/node_modules"
        node shared/compatibility.cjs
        if ($LASTEXITCODE) { throw 'DSH manifest check failed' }
        node shared/runtime-smoke.mjs $modules $target
        if ($LASTEXITCODE) { throw 'Host smoke failed' }
        node shared/dsh-web-smoke.mjs $modules
        if ($LASTEXITCODE) { throw 'Web smoke failed' }
        node shared/storage-smoke.mjs $modules "$target/dsh-llm-remote"
        if ($LASTEXITCODE) { throw 'Storage smoke failed' }
        $env:DSH_MODULES = $modules
        node --test shared/client.test.mjs remote/search-tool.test.js
        if ($LASTEXITCODE) { throw 'Client tests failed' }
        if (!$legacy) {
            node --test remote/delegation.test.js
            if ($LASTEXITCODE) { throw 'Delegation failed' }
        }
    }
} finally { Pop-Location }
