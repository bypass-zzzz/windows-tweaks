#Requires -Version 5.1
# Load the same profile and registry functions as the desktop backend.
$ErrorActionPreference = 'Stop'
$path = Join-Path (Split-Path -Parent $PSScriptRoot) 'server.ps1'
$tokens = $null
$errors = $null
$tree = [Management.Automation.Language.Parser]::ParseFile($path, [ref]$tokens, [ref]$errors)
if ($errors.Count) { throw $errors[0] }
foreach ($statement in $tree.EndBlock.Statements) {
    if ($statement -is [Management.Automation.Language.FunctionDefinitionAst] -or
        $statement.Left.Extent.Text -in @('$script:ProfileGroups','$script:RegTweaks')) {
        . ([scriptblock]::Create($statement.Extent.Text))
    }
}

$root = 'HKCU:\Software\WindowsTweaksTest-' + [guid]::NewGuid().ToString('N')
$script:ProfileStore = "$root\Backup"
$eligible = Get-ProfileSettings
foreach ($group in $script:ProfileGroups.Values) {
    foreach ($id in $group) {
        if (-not $eligible.ContainsKey($id)) { throw "Missing profile entry $id" }
    }
}
# Redirect every user and machine write to an isolated test key.
$owners = @{}
foreach ($def in $script:RegTweaks) {
    if ($def.type -eq 'enum' -or $def.type -eq 'merge') { continue }
    foreach ($item in $def['values']) {
        $name = "$(Get-ValuePath $def $item)\$($item.name)"
        if ($owners.ContainsKey($name)) { throw "Duplicate registry target in $($def.id) and $($owners[$name])" }
        $owners[$name] = $def.id
        if ($item.path) { $item.path = "$root\$($def.id)\extra" }
    }
    $def.path = "$root\$($def.id)"
}
try {
    $DryRun = $false
    $ids = @($eligible.Keys)
    $first = $eligible[$ids[0]]
    New-Item -Path $first.path -Force | Out-Null
    $original = 1 - $first['values'][0].on
    Set-ItemProperty -LiteralPath $first.path -Name $first['values'][0].name -Value $original -Type DWord
    $apply = @{ action='apply'; ids=$ids } | ConvertTo-Json -Compress
    $undo = @{ action='undo'; ids=$ids } | ConvertTo-Json -Compress
    $invalid = Invoke-ProfileAction POST '{"action":"apply","ids":["adId","unlisted"]}'
    if ($invalid.success -or (Test-Path $script:ProfileStore)) { throw 'Invalid batch reached a write' }
    $result = Invoke-ProfileAction POST $apply
    if (-not $result.success -or $result.changed.Count -ne $ids.Count) { throw ($result | ConvertTo-Json) }
    $retry = Invoke-ProfileAction POST $apply
    if (-not $retry.success -or $retry.changed.Count) { throw 'Repeat apply changed the backup' }
    $result = Invoke-ProfileAction POST $undo
    if (-not $result.success -or (Read-ProfileValue $first) -ne "$original") { throw ($result | ConvertTo-Json) }
    foreach ($id in $ids[1..($ids.Count-1)]) {
        if ((Read-ProfileValue $eligible[$id]) -ne 'missing') { throw "Left a value at $id" }
    }
    if ((Invoke-ProfileAction GET '').saved.Count) { throw 'Stale backup' }
    Write-Output "PASS $($ids.Count) profile settings, validation, retry and exact restore"
    # Test the actual catalog definitions, including shared DirectX values.
    $tested = 0
    foreach ($def in $script:RegTweaks) {
        if ($def.type -eq 'enum') { continue }
        if ($def.type -eq 'merge') {
            $def.path = "$root\Graphics"
            New-Item -Path $def.path -Force | Out-Null
            Set-ItemProperty -LiteralPath $def.path -Name $def.valueName -Value 'Keep=7;' -Type String
        } else {
            foreach ($item in $def['values']) {
                if ((Get-ValuePath $def $item) -notlike "$root\*") { throw 'Target outside the test key' }
            }
        }
        if ($def.path -notlike "$root\*") { throw 'Target outside the test key' }
        Set-RegTweak -def $def -on $true
        if (-not (Get-RegTweakState $def)) { throw "Could not apply $($def.id)" }
        Set-RegTweak -def $def -on $false
        if ($def.type -eq 'merge') {
            $raw = (Get-Item -LiteralPath $def.path).GetValue($def.valueName)
            if ($raw -notmatch 'Keep=7;' -or (Get-MergeStringValue $def) -ne $def.mergeOff) { throw "Bad merge at $($def.id)" }
        } else {
            foreach ($item in $def['values']) {
                $actual = (Get-Item -LiteralPath (Get-ValuePath $def $item)).GetValue($item.name)
                if ($item.off -eq '__REMOVE__') {
                    if ($null -ne $actual) { throw "Value left behind at $($def.id)" }
                } elseif ("$actual" -ne "$($item.off)") { throw "Bad off value at $($def.id)" }
            }
        }
        $tested++
    }
    Write-Output "PASS $tested catalog toggles applied and reverted in isolated keys"
} finally {
    if (Test-Path -LiteralPath $root) { Remove-Item -LiteralPath $root -Recurse -Force }
}
