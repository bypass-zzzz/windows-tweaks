#Requires -Version 5.1
# Load the same profile and registry functions as the desktop backend.
$ErrorActionPreference = 'Stop'
$path = Join-Path (Split-Path -Parent $PSScriptRoot) 'server.ps1'
$tokens = $null
$errors = $null
$tree = [Management.Automation.Language.Parser]::ParseFile($path, [ref]$tokens, [ref]$errors)
if ($errors.Count) { throw $errors[0] }
$tables = @('$script:ProfileGroups','$script:RegTweaks','$script:ProfileTargets','$script:ProfileOptIn','$script:ProfileNotes','$script:ProfileExtras','$script:ProfileText')
foreach ($statement in $tree.EndBlock.Statements) {
    if ($statement -is [Management.Automation.Language.FunctionDefinitionAst] -or
        $statement.Left.Extent.Text -in $tables) {
        . ([scriptblock]::Create($statement.Extent.Text))
    }
}

# The power plan item talks to powercfg. Replace it with an in-memory plan list
# so this test never changes the real active plan.
$script:FakeBalanced = '381b4222-f694-41f0-9685-ff5bb260df2e'
$script:FakeFast = '11111111-2222-3333-4444-555555555555'
$script:FakeActive = $script:FakeBalanced
function powercfg.exe {
    if ($args[0] -eq '/getactivescheme') { return "Power Scheme GUID: $script:FakeActive  (Test) *" }
    if ($args[0] -eq '/setactive') { $script:FakeActive = "$($args[1])"; return }
    throw "Unexpected powercfg call: $args"
}
function Get-PreferredPowerScheme { return [pscustomobject]@{ Guid = $script:FakeFast; Name = 'Ultimate Performance' } }

$root = 'HKCU:\Software\WindowsTweaksTest-' + [guid]::NewGuid().ToString('N')
$script:ProfileStore = "$root\Backup"
$eligible = Get-ProfileSettings
foreach ($group in $script:ProfileGroups.Values) {
    foreach ($id in $group) {
        if (-not $eligible.ContainsKey($id)) { throw "Missing profile entry $id" }
    }
}
foreach ($group in $script:ProfileOptIn.Keys) {
    foreach ($id in $script:ProfileOptIn[$group].Keys) {
        if ($id -notin $script:ProfileGroups[$group]) { throw "Opt-in $id is not in the $group profile" }
    }
}
# Redirect every user and machine write to an isolated test key. Profile-only
# entries (pf*) mirror System tuning switches, so they are left out of the
# one-owner check that applies to catalog cards.
$owners = @{}
foreach ($def in (@($script:RegTweaks) + @($script:ProfileExtras))) {
    if ($def.kind -eq 'plan') { continue }
    if ($def.type -ne 'enum' -and $def.type -ne 'merge') {
        foreach ($item in $def['values']) {
            if ($def.id -notlike 'pf*') {
                $name = "$(Get-ValuePath $def $item)\$($item.name)"
                if ($owners.ContainsKey($name)) { throw "Duplicate registry target in $($def.id) and $($owners[$name])" }
                $owners[$name] = $def.id
            }
            if ($item.path) { $item.path = "$root\$($def.id)\extra" }
        }
    }
    $def.path = "$root\$($def.id)"
}
foreach ($def in $eligible.Values) {
    if ($def.kind -eq 'plan') { continue }
    foreach ($t in (Get-ProfileTargets $def)) {
        if ($t.path -notlike "$root\*") { throw "Profile target outside the test key at $($def.id)" }
    }
}

# Give half the items a custom starting value and leave the rest absent, so
# undo has to restore both a value nobody would guess and a missing value.
function Set-StartingState($def, $index) {
    if ($def.kind -eq 'plan') { $script:FakeActive = $script:FakeBalanced; return }
    New-Item -Path $def.path -Force | Out-Null
    if ($def.type -eq 'merge') {
        Set-ItemProperty -LiteralPath $def.path -Name $def.valueName -Value "Keep=7;$($def.mergeKey)=$($def.mergeOff);" -Type String
        return
    }
    if ($def.type -eq 'enum') {
        $other = @($def.options | Where-Object { "$($_.v)" -ne 'unset' -and "$($_.v)" -ne "$($script:ProfileTargets[$def.id])" } | Select-Object -First 1)
        if ($index % 2 -eq 0 -or -not $other.Count) { return }
        if ($def.valueType -eq 'String') { Set-ItemProperty -LiteralPath $def.path -Name $def.valueName -Value "$($other[0].v)" -Type String }
        else { Set-ItemProperty -LiteralPath $def.path -Name $def.valueName -Value ([int]$other[0].v) -Type DWord }
        return
    }
    if ($index % 2 -eq 0) { return }
    $first = $def['values'][0]
    $firstPath = Get-ValuePath $def $first
    if (-not (Test-Path -LiteralPath $firstPath)) { New-Item -Path $firstPath -Force | Out-Null }
    if ($first.type -eq 'String') { Set-ItemProperty -LiteralPath $firstPath -Name $first.name -Value 'custom' -Type String }
    else { Set-ItemProperty -LiteralPath $firstPath -Name $first.name -Value 12345 -Type DWord }
}

try {
    $DryRun = $false
    $ids = @($eligible.Keys | Sort-Object)
    $index = 0
    foreach ($id in $ids) { Set-StartingState $eligible[$id] $index; $index++ }
    $before = @{}
    foreach ($id in $ids) { $before[$id] = Get-ProfileSnapshotText $eligible[$id] }

    $invalid = Invoke-ProfileAction POST '{"action":"apply","ids":["adId","unlisted"]}'
    if ($invalid.success -or (Test-Path $script:ProfileStore)) { throw 'Invalid batch reached a write' }

    $review = Invoke-ProfileAction POST '{"action":"preview","group":"Gaming"}'
    if (-not $review.success -or @($review.items).Count -ne $script:ProfileGroups.Gaming.Count) { throw 'Gaming preview is incomplete' }
    if (@($review.items | Where-Object { $_.risk -and -not $_.optIn }).Count) { throw 'A risky item would start checked' }
    if (Test-Path $script:ProfileStore) { throw 'Preview wrote a backup' }

    $pending = @($ids | Where-Object { -not (Test-ProfileApplied $eligible[$_]) })
    $apply = @{ action='apply'; ids=$ids } | ConvertTo-Json -Compress
    $result = Invoke-ProfileAction POST $apply
    if (-not $result.success -or $result.changed.Count -ne $pending.Count) { throw ($result | ConvertTo-Json) }
    foreach ($id in $ids) { if (-not (Test-ProfileApplied $eligible[$id])) { throw "Not applied: $id" } }
    if ($script:FakeActive -ne $script:FakeFast) { throw 'Power plan was not switched' }
    $retry = Invoke-ProfileAction POST $apply
    if (-not $retry.success -or $retry.changed.Count) { throw 'Repeat apply changed something' }
    $listed = @((Invoke-ProfileAction GET '').saved)
    if ($listed.Count -ne $pending.Count) { throw 'Backups do not match the applied items' }

    $backupKey = Get-Item -LiteralPath $script:ProfileStore
    $backup = $backupKey.GetValue('pfGameMode')
    $altered = ConvertFrom-Json $backup
    $altered.values[1].p = "$root\Unexpected"
    Set-ItemProperty -LiteralPath $script:ProfileStore -Name 'pfGameMode' -Value (ConvertTo-Json -InputObject $altered -Depth 6 -Compress)
    $refused = Invoke-ProfileAction POST '{"action":"undo","ids":["pfGameMode"]}'
    if ($refused.success -or -not (Test-ProfileApplied $eligible.pfGameMode) -or (Test-Path "$root\Unexpected")) { throw 'Unexpected backup target accepted' }
    Set-ItemProperty -LiteralPath $script:ProfileStore -Name 'pfGameMode' -Value $backup
    Write-Output 'PASS backup target validation before any write'
    $result = Invoke-ProfileAction POST (@{ action='undo'; ids=$listed } | ConvertTo-Json -Compress)
    if (-not $result.success) { throw ($result | ConvertTo-Json) }
    foreach ($id in $ids) {
        if ((Get-ProfileSnapshotText $eligible[$id]) -ne $before[$id]) { throw "Undo did not restore $id exactly" }
    }
    if ((Invoke-ProfileAction GET '').saved.Count) { throw 'Stale backup' }
    Write-Output "PASS $($ids.Count) profile items: preview, validation, retry and exact restore"

    # A value changed by something else after the profile ran is kept on undo.
    $probe = $eligible['noCaptureHistory']
    $probeName = $probe['values'][0].name
    $result = Invoke-ProfileAction POST '{"action":"apply","ids":["noCaptureHistory"]}'
    if (-not $result.success) { throw ($result | ConvertTo-Json) }
    Set-ItemProperty -LiteralPath $probe.path -Name $probeName -Value 7 -Type DWord
    $result = Invoke-ProfileAction POST '{"action":"undo","ids":["noCaptureHistory"]}'
    if ($result.success -or (Read-ProfileRaw $probe.path $probeName) -ne 7) { throw 'Undo overwrote a newer value' }
    Remove-ItemProperty -LiteralPath $script:ProfileStore -Name 'noCaptureHistory'
    Write-Output 'PASS newer values are kept on undo'

    # Backups written by 3.2.0 and earlier still undo.
    $legacy = $eligible['adId']
    $value = $legacy['values'][0]
    New-Item -Path $legacy.path -Force | Out-Null
    Set-ItemProperty -LiteralPath $legacy.path -Name $value.name -Value $value.on -Type DWord
    New-Item -Path $script:ProfileStore -Force | Out-Null
    Set-ItemProperty -LiteralPath $script:ProfileStore -Name 'adId' -Value 'missing' -Type String
    $result = Invoke-ProfileAction POST '{"action":"undo","ids":["adId"]}'
    if (-not $result.success -or $null -ne (Read-ProfileRaw $legacy.path $value.name)) { throw ($result | ConvertTo-Json) }
    Write-Output 'PASS 3.2.0 backups restore'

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
