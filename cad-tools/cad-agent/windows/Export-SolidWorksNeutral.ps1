<#
.SYNOPSIS
    SoundWorkbench SolidWorks Neutral Deliverable Batch Exporter (.step + .pdf).

.DESCRIPTION
    Optional COM automation helper for Windows SolidWorks workstations.
    Attaches to an active SolidWorks session (or starts a headless background instance)
    to export AP214/AP242 3D STEP (.step) from .sldprt/.sldasm and 2D PDF (.pdf)
    from a matching .slddrw drawing, writing a staging JSON summary for
    `swb-cad-agent checkin --step <file> --pdf <file>`.

.EXAMPLE
    .\Export-SolidWorksNeutral.ps1 -ModelPath "C:\Work\101-ASM-2730\DemoDevice-X1_Housing.sldasm" `
        -DrawingPath "C:\Work\101-ASM-2730\DemoDevice-X1_Housing.slddrw" `
        -OutDir "C:\Work\101-ASM-2730\staging"
#>

[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [string]$ModelPath,

    [Parameter(Mandatory = $false)]
    [string]$DrawingPath = "",

    [Parameter(Mandatory = $true)]
    [string]$OutDir,

    [Parameter(Mandatory = $false)]
    [switch]$Headless
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

if (-not (Test-Path -LiteralPath $ModelPath)) {
    throw "3D 模型文件不存在: $ModelPath"
}

if (-not (Test-Path -LiteralPath $OutDir)) {
    New-Item -ItemType Directory -Path $OutDir -Force | Out-Null
}

$resolvedModel = (Resolve-Path -LiteralPath $ModelPath).Path
$resolvedOut = (Resolve-Path -LiteralPath $OutDir).Path
$baseName = [System.IO.Path]::GetFileNameWithoutExtension($resolvedModel)
$stepOut = Join-Path $resolvedOut "$baseName.step"
$pdfOut = ""

$startedNew = $false
$swApp = $null
try {
    $swApp = [System.Runtime.InteropServices.Marshal]::GetActiveObject("SldWorks.Application")
} catch {
    $swApp = New-Object -ComObject "SldWorks.Application"
    $startedNew = $true
    if ($Headless) {
        $swApp.Visible = $false
    }
}

if ($null -eq $swApp) {
    throw "无法连接或启动 SolidWorks COM 实例。"
}

function Get-DocTypeInt([string]$p) {
    switch ([System.IO.Path]::GetExtension($p).ToLowerInvariant()) {
        ".sldprt" { return 1 } # swDocPART
        ".sldasm" { return 2 } # swDocASSEMBLY
        ".slddrw" { return 3 } # swDocDRAWING
        default   { throw "不支持的 SolidWorks 扩展名: $p" }
    }
}

try {
    # 1. Export 3D STEP (AP214)
    $errors = 0
    $warnings = 0
    $docType = Get-DocTypeInt $resolvedModel
    # Open read-only + silent (options = 1 | 2 = 3)
    $modelDoc = $swApp.OpenDoc6($resolvedModel, $docType, 3, "", [ref]$errors, [ref]$warnings)
    if ($null -eq $modelDoc) {
        throw "SolidWorks 打开模型失败 (errors=$errors): $resolvedModel"
    }
    try {
        # swStepAP = 214
        $swApp.SetUserPreferenceIntegerValue(214, 214) | Out-Null
        $saveErr = 0
        $saveWarn = 0
        $ok = $modelDoc.Extension.SaveAs3($stepOut, 0, 1, $null, $null, [ref]$saveErr, [ref]$saveWarn)
        if (-not $ok) {
            throw "导出 STEP 失败 (errors=$saveErr): $stepOut"
        }
    } finally {
        $swApp.CloseDoc($modelDoc.GetTitle())
    }

    # 2. Export optional 2D Drawing PDF
    if (-not [string]::IsNullOrWhiteSpace($DrawingPath) -and (Test-Path -LiteralPath $DrawingPath)) {
        $resolvedDrw = (Resolve-Path -LiteralPath $DrawingPath).Path
        $pdfOut = Join-Path $resolvedOut "$([System.IO.Path]::GetFileNameWithoutExtension($resolvedDrw)).pdf"
        $drwErr = 0
        $drwWarn = 0
        $drwDoc = $swApp.OpenDoc6($resolvedDrw, 3, 3, "", [ref]$drwErr, [ref]$drwWarn)
        if ($null -eq $drwDoc) {
            throw "SolidWorks 打开工程图失败 (errors=$drwErr): $resolvedDrw"
        }
        try {
            $exportPdfData = $swApp.GetExportFileData(1) # swExportPdfData
            $saveErr = 0
            $saveWarn = 0
            $ok = $drwDoc.Extension.SaveAs3($pdfOut, 0, 1, $exportPdfData, $null, [ref]$saveErr, [ref]$saveWarn)
            if (-not $ok) {
                throw "导出 2D PDF 失败 (errors=$saveErr): $pdfOut"
            }
        } finally {
            $swApp.CloseDoc($drwDoc.GetTitle())
        }
    }

    $summary = [ordered]@{
        schema     = "soundworkbench.cad.neutral_export.v1"
        sourceTool = "SolidWorks"
        modelFile  = $resolvedModel
        stepPath   = $stepOut
        pdfPath    = if ([string]::IsNullOrWhiteSpace($pdfOut)) { $null } else { $pdfOut }
        exportedAt = (Get-Date).ToUniversalTime().ToString("o")
    }
    $summaryPath = Join-Path $resolvedOut "$baseName.neutral-export.json"
    $summary | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath $summaryPath -Encoding UTF8
    Write-Output "[OK] 中性交付件导出完成 -> STEP: $stepOut$(if ($pdfOut) { ", PDF: $pdfOut" })"
} finally {
    if ($startedNew -and $Headless) {
        $swApp.ExitApp()
    }
}
