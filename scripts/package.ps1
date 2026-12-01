param([string]$Output = '')
$ErrorActionPreference = 'Stop'
$taskRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
if (!$Output) { $Output = Join-Path $taskRoot 'ily_gfs_selfservice.c7s.zip' }
$taskOutput = [IO.Path]::GetFullPath($Output)
if ($taskOutput -notlike "$taskRoot\*") { throw 'Output must stay inside the source directory.' }

Add-Type -AssemblyName System.IO.Compression
$taskFiles = [Collections.Generic.List[object]]::new()
$taskFiles.Add(@{ Source = (Join-Path $taskRoot 'Metadata.toml'); Entry = 'Metadata.toml' })
$taskFiles.Add(@{ Source = (Join-Path $taskRoot 'Cargo.toml'); Entry = 'backend/Cargo.toml' })
foreach ($taskMapping in @(@('src', 'backend/src'), @('frontend/src', 'frontend/src'), @('frontend/public', 'frontend/public'))) {
    $taskDirectory = [IO.Path]::GetFullPath((Join-Path $taskRoot $taskMapping[0]))
    foreach ($taskFile in Get-ChildItem -LiteralPath $taskDirectory -File -Recurse) {
        $taskRelative = [IO.Path]::GetRelativePath($taskDirectory, $taskFile.FullName).Replace('\', '/')
        $taskFiles.Add(@{ Source = $taskFile.FullName; Entry = "$($taskMapping[1])/$taskRelative" })
    }
}
foreach ($taskName in @('package.json', 'tsconfig.json')) {
    $taskFiles.Add(@{ Source = (Join-Path $taskRoot "frontend/$taskName"); Entry = "frontend/$taskName" })
}

$taskStream = [IO.File]::Open($taskOutput, [IO.FileMode]::Create, [IO.FileAccess]::ReadWrite, [IO.FileShare]::None)
$taskArchive = [IO.Compression.ZipArchive]::new($taskStream, [IO.Compression.ZipArchiveMode]::Create)
$taskDirectories = [Collections.Generic.HashSet[string]]::new()
try {
    foreach ($taskFile in $taskFiles) {
        $taskComponents = $taskFile.Entry.Split('/')
        $taskParent = ''
        for ($taskIndex = 0; $taskIndex -lt $taskComponents.Length - 1; $taskIndex++) {
            $taskParent += $taskComponents[$taskIndex] + '/'
            if ($taskDirectories.Add($taskParent)) { $taskArchive.CreateEntry($taskParent) | Out-Null }
        }
        $taskEntry = $taskArchive.CreateEntry($taskFile.Entry, [IO.Compression.CompressionLevel]::Optimal)
        $taskInput = [IO.File]::OpenRead($taskFile.Source)
        $taskEntryStream = $taskEntry.Open()
        try { $taskInput.CopyTo($taskEntryStream) } finally { $taskEntryStream.Dispose(); $taskInput.Dispose() }
    }
} finally {
    $taskArchive.Dispose()
    $taskStream.Dispose()
}

Get-FileHash -LiteralPath $taskOutput -Algorithm SHA256
Write-Output $taskOutput
