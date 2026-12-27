param([switch]$DownloadOnly)
$ErrorActionPreference = 'Stop'
$tools = (Resolve-Path "$PSScriptRoot/../.tools").Path
$go = "$tools/go/bin/go.exe"
$env:GOENV = 'off'
$env:GOTOOLCHAIN = 'local'
$env:GOPATH = "$tools/gopath"
$env:GOCACHE = "$tools/cache"
$env:GOTMPDIR = "$tools"
$env:GOOS = 'windows'
$env:GOARCH = 'amd64'
$env:CGO_ENABLED = '0'
$env:GOTELEMETRY = 'off'
Push-Location $PSScriptRoot
try {
    if ($DownloadOnly) {
        & $go get tailscale.com/tsnet@v1.106.7
        if ($LASTEXITCODE) { throw 'Go dependency download failed' }
        return
    }
    & $go test -tags ts_omit_logtail -mod=readonly -trimpath ./...
    if ($LASTEXITCODE) { throw 'Go tests failed' }
    & $go build -tags ts_omit_logtail -mod=readonly -trimpath -buildvcs=false -ldflags '-s -w' -o dsh-llm-tunnel.exe .
    if ($LASTEXITCODE) { throw 'Go build failed' }
    & $go run ./notices.go $go
    if ($LASTEXITCODE) { throw 'License collection failed' }
} finally { Pop-Location }
