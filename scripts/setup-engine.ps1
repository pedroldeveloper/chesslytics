$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$projectRoot = Split-Path -Parent $PSScriptRoot
$engineDir = Join-Path $projectRoot 'vendor\stockfish'
$jsName = 'stockfish-19-lite-single.js'
$wasmName = 'stockfish-19-lite-single.wasm'
$jsPath = Join-Path $engineDir $jsName
$wasmPath = Join-Path $engineDir $wasmName

New-Item -ItemType Directory -Force -Path $engineDir | Out-Null

function Test-StockfishFiles {
    if (!(Test-Path $jsPath) -or !(Test-Path $wasmPath)) { return $false }
    $jsInfo = Get-Item $jsPath
    $wasmInfo = Get-Item $wasmPath
    if ($jsInfo.Length -lt 20000 -or $wasmInfo.Length -lt 1000000) { return $false }
    $bytes = [System.IO.File]::ReadAllBytes($wasmPath)
    return ($bytes.Length -ge 4 -and $bytes[0] -eq 0 -and $bytes[1] -eq 97 -and $bytes[2] -eq 115 -and $bytes[3] -eq 109)
}

if (Test-StockfishFiles) {
    Write-Host 'Stockfish 19 WASM local já está instalado.' -ForegroundColor Green
    exit 0
}

$sources = @(
    @{ Name = 'UNPKG'; Base = 'https://unpkg.com/stockfish@19.0.2/bin/' },
    @{ Name = 'jsDelivr'; Base = 'https://cdn.jsdelivr.net/npm/stockfish@19.0.2/bin/' },
    @{ Name = 'GitHub Releases'; Base = 'https://github.com/nmrugg/stockfish.js/releases/download/v19.0.2/' }
)

$installed = $false
foreach ($source in $sources) {
    $jsTemp = "$jsPath.download"
    $wasmTemp = "$wasmPath.download"
    Remove-Item $jsTemp, $wasmTemp -Force -ErrorAction SilentlyContinue
    try {
        Write-Host "Baixando Stockfish 19 de $($source.Name)..." -ForegroundColor Cyan
        Invoke-WebRequest -Uri ($source.Base + $jsName) -OutFile $jsTemp -UseBasicParsing -TimeoutSec 120
        Invoke-WebRequest -Uri ($source.Base + $wasmName) -OutFile $wasmTemp -UseBasicParsing -TimeoutSec 180

        $jsLength = (Get-Item $jsTemp).Length
        $wasmBytes = [System.IO.File]::ReadAllBytes($wasmTemp)
        if ($jsLength -ne 28360) { throw "Tamanho inesperado do JavaScript ($jsLength bytes; esperado 28360)." }
        if ($wasmBytes.Length -ne 1845971) { throw "Tamanho inesperado do WASM ($($wasmBytes.Length) bytes; esperado 1845971)." }
        if ($wasmBytes[0] -ne 0 -or $wasmBytes[1] -ne 97 -or $wasmBytes[2] -ne 115 -or $wasmBytes[3] -ne 109) { throw 'O arquivo recebido não possui a assinatura válida de WebAssembly.' }

        Move-Item $jsTemp $jsPath -Force
        Move-Item $wasmTemp $wasmPath -Force
        $installed = $true
        Write-Host "Stockfish instalado: $jsLength bytes de JavaScript e $($wasmBytes.Length) bytes de WASM." -ForegroundColor Green
        break
    }
    catch {
        Write-Warning "$($source.Name) falhou: $($_.Exception.Message)"
        Remove-Item $jsTemp, $wasmTemp -Force -ErrorAction SilentlyContinue
    }
}

if (!$installed -or !(Test-StockfishFiles)) {
    throw 'Não foi possível instalar os arquivos do Stockfish 19. Verifique a conexão, o firewall ou tente novamente. O projeto não iniciará a análise com um motor fictício.'
}
