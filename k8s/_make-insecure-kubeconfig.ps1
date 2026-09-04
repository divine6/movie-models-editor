param(
    [Parameter(Mandatory = $true)][string]$Source,
    [Parameter(Mandatory = $true)][string]$Output
)

if (-not (Test-Path $Source)) {
    Write-Error "Source kubeconfig not found: $Source"
    exit 1
}

$cfg = Get-Content $Source -Raw | ConvertFrom-Json
foreach ($clusterEntry in $cfg.clusters) {
    $cluster = $clusterEntry.cluster
    if ($cluster.'certificate-authority-data') {
        $cluster.PSObject.Properties.Remove('certificate-authority-data')
    }
    if ($cluster.'certificate-authority') {
        $cluster.PSObject.Properties.Remove('certificate-authority')
    }
    if (-not $cluster.'insecure-skip-tls-verify') {
        $cluster | Add-Member -NotePropertyName 'insecure-skip-tls-verify' -NotePropertyValue $true -Force
    }
}

$json = $cfg | ConvertTo-Json -Depth 20
[System.IO.File]::WriteAllText($Output, $json, [System.Text.UTF8Encoding]::new($false))
Write-Host "Generated: $Output"
