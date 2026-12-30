# Comprobación completa en tu PC (necesita Docker Desktop abierto).
#   powershell -ExecutionPolicy Bypass -File scripts\comprobar.ps1             todo menos la pantalla
#   powershell -ExecutionPolicy Bypass -File scripts\comprobar.ps1 -Pantalla   además, Playwright
# Deja un registro por paso y resumen.txt en out\comprobar\. No borra volúmenes ni datos.
param([switch]$Pantalla)

$ErrorActionPreference = 'Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)
$env:CI = 'true'
$env:NX_TUI = 'false'
$carpeta = 'out/comprobar'
New-Item -ItemType Directory -Force $carpeta | Out-Null
Remove-Item "$carpeta/*.log", "$carpeta/resumen.txt" -ErrorAction SilentlyContinue
$resumen = [System.Collections.Generic.List[string]]::new()
$fallidos = [System.Collections.Generic.List[string]]::new()

function Guardar {
    $commit = git log -1 --format="%h %s"
    @("Comprobación $(Get-Date -Format 'yyyy-MM-dd HH:mm')", "Commit: $commit", '') + $resumen |
        Set-Content "$carpeta/resumen.txt" -Encoding UTF8
}

# Ejecuta un paso, guarda su salida y anota el resultado. Devuelve $true si salió bien.
function Paso($nombre, $comando) {
    Write-Host "... $nombre"
    $inicio = Get-Date
    if ($env:OS -eq 'Windows_NT') { cmd /c "$comando > $carpeta/$nombre.log 2>&1" }
    else { sh -c "$comando > $carpeta/$nombre.log 2>&1" }
    $bien = $LASTEXITCODE -eq 0
    $estado = if ($bien) { 'OK   ' } else { 'FALLA' }
    $segundos = [int]((Get-Date) - $inicio).TotalSeconds
    $resumen.Add("$estado  $nombre  (${segundos} s)")
    if (-not $bien) { $fallidos.Add($nombre) }
    Write-Host "    $estado"
    Guardar
    return $bien
}

function Omitir($nombre, $motivo) {
    $resumen.Add("OMITIDO  $nombre  ($motivo)")
    $fallidos.Add($nombre)
    Guardar
}

$hayDocker = Paso 'docker' 'docker info'
$dependencias = Paso 'dependencias' 'pnpm install --frozen-lockfile'
# Una clave que falta haría fallar el arranque después de 20 minutos; se avisa ahora. No crea ni muestra ninguna.
if (-not (Paso 'claves' 'node scripts/secrets-dev.mjs --check')) {
    Get-Content "$carpeta/claves.log" -Encoding UTF8
    $resumen.Add('')
    $resumen.Add('RESULTADO: FALLA (claves). Ejecuta "pnpm secrets:dev" y repite.')
    Guardar
    Write-Host ''
    Get-Content "$carpeta/resumen.txt" -Encoding UTF8
    exit 1
}
# Igual con las bases: un módulo nuevo trae la suya y, con datos anteriores, se crea a mano sin borrar nada.
if ($hayDocker -and -not (Paso 'bases' 'node scripts/check-databases.mjs')) {
    Get-Content "$carpeta/bases.log" -Encoding UTF8
    $resumen.Add('')
    $resumen.Add('RESULTADO: FALLA (bases). Ejecuta el comando que indica arriba y repite.')
    Guardar
    Write-Host ''
    Get-Content "$carpeta/resumen.txt" -Encoding UTF8
    exit 1
}
$null = Paso 'prisma' 'pnpm nx run-many -t generate'
$null = Paso 'calidad' 'pnpm nx run-many -t lint typecheck test build'

if ($hayDocker) {
    $null = Paso 'integracion-identidad' 'pnpm nx run svc-identity:integration'
    $null = Paso 'integracion-organizaciones' 'pnpm nx run svc-organizations:integration'
    $null = Paso 'integracion-catalogo' 'pnpm nx run svc-catalog:integration'
    $null = Paso 'integracion-reservas' 'pnpm nx run svc-reservations:integration'
    $null = Paso 'integracion-finanzas' 'pnpm nx run svc-finance:integration'
    $arriba = $false
    # Una por una: todas a la vez compilan todos los servicios juntos y una PC sin memoria de sobra se queda trabada.
    $servicios = ((docker compose config --format json) -join "`n" | ConvertFrom-Json).services.PSObject.Properties
    $imagenes = $true
    foreach ($servicio in ($servicios | Where-Object { $_.Value.build })) {
        if ($imagenes) { $imagenes = Paso "imagen-$($servicio.Name)" "docker compose build $($servicio.Name)" }
    }
    if ($imagenes) { $arriba = Paso 'arranque' 'docker compose up -d' }
    else { Omitir 'arranque' 'fallaron las imágenes' }
    # Espera (hasta 90 s) a que ningún contenedor siga arrancando.
    for ($i = 0; $arriba -and $i -lt 18 -and ((docker compose ps --format '{{.Health}}') -contains 'starting'); $i++) { Start-Sleep 5 }
    if ($arriba) { $null = Paso 'contenedores' 'node scripts/check-containers.mjs' }
    if ($Pantalla) {
        if ($arriba) { $null = Paso 'pantalla' 'pnpm nx run e2e:e2e' }
        else { Omitir 'pantalla' 'el entorno no arrancó' }
    }
    # El estado de cada contenedor va al final del resumen.
    $resumen.Add('')
    foreach ($linea in (docker compose ps -a --format '{{.Service}}: {{.State}} {{.Health}}')) { $resumen.Add($linea) }
}
else {
    Omitir 'integraciones, imágenes y arranque' 'abre Docker Desktop y repite'
}

$resumen.Add('')
if ($fallidos.Count) { $resumen.Add("RESULTADO: FALLA ($($fallidos -join ', '))") }
else { $resumen.Add('RESULTADO: TODO BIEN') }
Guardar
Write-Host ''
Get-Content "$carpeta/resumen.txt" -Encoding UTF8
exit $fallidos.Count
