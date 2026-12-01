param(
    [Parameter(Mandatory = $true)]
    [string]$PanelRoot
)

$ErrorActionPreference = 'Stop'
$taskRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$taskPanelRoot = [IO.Path]::GetFullPath($PanelRoot)
$taskPanelFrontend = Join-Path $taskPanelRoot 'frontend'
$taskPanelModules = Join-Path $taskPanelFrontend 'node_modules'
$taskLocalModules = Join-Path $taskRoot 'frontend\node_modules'
$taskCreatedLink = $false
$taskOldEsbuildPath = $env:SELFSERVICE_ESBUILD_PATH
$taskConfigPath = Join-Path $taskRoot 'frontend\tsconfig.verify.json'

if (!(Test-Path -LiteralPath (Join-Path $taskPanelModules 'zod'))) {
    throw "Panel frontend dependencies not found: $taskPanelModules"
}
if (Test-Path -LiteralPath $taskConfigPath) {
    throw "Refusing to replace an existing verification config: $taskConfigPath"
}

try {
    if (!(Test-Path -LiteralPath $taskLocalModules)) {
        New-Item -ItemType Junction -Path $taskLocalModules -Target $taskPanelModules | Out-Null
        $taskCreatedLink = $true
    }
    $taskEsbuild = Get-ChildItem -LiteralPath (Join-Path $taskPanelModules '.pnpm') -Directory -Filter 'esbuild@*' |
        Sort-Object Name -Descending | Select-Object -First 1
    if ($taskEsbuild) {
        $env:SELFSERVICE_ESBUILD_PATH = Join-Path $taskEsbuild.FullName 'node_modules\esbuild'
    }
    Push-Location (Join-Path $taskRoot 'frontend')
    try {
        & node --experimental-strip-types --test src/resourceDefaults.test.ts
        if ($LASTEXITCODE -ne 0) { throw "Frontend tests failed: $LASTEXITCODE" }
    } finally {
        Pop-Location
    }

    # Declaration checking is skipped because the panel's dependency declarations
    # have unrelated Monaco/React errors. Extension and imported TS/TSX are checked.
    $taskConfig = @{
        compilerOptions = @{
            jsx = 'react-jsx'; moduleResolution = 'bundler'; module = 'esnext'; target = 'esnext'
            allowImportingTsExtensions = $true; noEmit = $true; skipLibCheck = $true
            paths = @{
                '@/*' = @("$taskPanelFrontend/src/*")
                'react' = @("$taskPanelModules/@types/react/index.d.ts")
                'react/*' = @("$taskPanelModules/@types/react/*")
            }
            typeRoots = @("$taskPanelModules/@types")
            types = @("$taskPanelFrontend/src/vite-env.d.ts", 'node')
        }
        include = @('src', "$taskPanelFrontend/src/virtual.d.ts")
    }
    $taskConfig | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath $taskConfigPath -Encoding utf8
    & (Join-Path $taskPanelModules '.bin\tsc.cmd') -p $taskConfigPath
    if ($LASTEXITCODE -ne 0) { throw "TypeScript checking failed: $LASTEXITCODE" }
} finally {
    $env:SELFSERVICE_ESBUILD_PATH = $taskOldEsbuildPath
    if (Test-Path -LiteralPath $taskConfigPath) {
        Remove-Item -LiteralPath $taskConfigPath
    }
    if ($taskCreatedLink) {
        $taskLink = Get-Item -LiteralPath $taskLocalModules -Force
        $taskTarget = [IO.Path]::GetFullPath([string]$taskLink.Target)
        if ($taskLink.LinkType -ne 'Junction' -or $taskTarget -ne $taskPanelModules) {
            throw 'Refusing to remove an unverified node_modules junction.'
        }
        Remove-Item -LiteralPath $taskLocalModules -Force
    }
}
