<#
.SYNOPSIS
    SoundWorkbench SolidWorks Document Manager Headless BOM & Custom Property Extractor.

.DESCRIPTION
    Uses SolidWorks.Interop.SwDocumentMgr (SwDocumentMgr.dll) to traverse a .sldasm
    assembly tree and read custom properties WITHOUT launching the SolidWorks GUI.
    Outputs a standardized JSON manifest (schema: soundworkbench.cad.bom_manifest.v1)
    consumed directly by `swb-cad-agent checkin --bom <json>` or `extract-bom`.

.SECURITY
    NEVER hardcode a SolidWorks Document Manager license key in this script.
    Provide the key exclusively via the environment variable SW_DM_LICENSE_KEY.

.EXAMPLE
    $env:SW_DM_LICENSE_KEY = "<your-sw-dm-license-key>"
    .\Extract-SolidWorksBom.ps1 -InputPath "C:\Work\101-ASM-2730\DemoDevice-X1_Housing.sldasm" `
        -OutputJson "C:\Work\101-ASM-2730\bom_manifest.json"
#>

[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [string]$InputPath,

    [Parameter(Mandatory = $true)]
    [string]$OutputJson,

    [Parameter(Mandatory = $false)]
    [string]$Configuration = "",

    [Parameter(Mandatory = $false)]
    [string]$SwDmDllPath = "C:\Program Files\Common Files\SOLIDWORKS Shared\SolidWorks.Interop.swdocumentmgr.dll"
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

if (-not (Test-Path -LiteralPath $InputPath)) {
    throw "输入装配体/零件文件不存在: $InputPath"
}

$licenseKey = $env:SW_DM_LICENSE_KEY
if ([string]::IsNullOrWhiteSpace($licenseKey)) {
    throw "缺少环境变量 SW_DM_LICENSE_KEY（SolidWorks Document Manager 许可密钥严禁硬编码，请通过环境变量注入）。"
}

if (-not (Test-Path -LiteralPath $SwDmDllPath)) {
    $fallbackDll = "C:\Program Files\SOLIDWORKS Corp\SOLIDWORKS\api\redist\SolidWorks.Interop.swdocumentmgr.dll"
    if (Test-Path -LiteralPath $fallbackDll) {
        $SwDmDllPath = $fallbackDll
    } else {
        throw "未找到 SolidWorks.Interop.swdocumentmgr.dll，请通过 -SwDmDllPath 参数指定正确路径。"
    }
}

Add-Type -Path $SwDmDllPath

$swClassFactory = New-Object SolidWorks.Interop.swdocumentmgr.SwDMClassFactoryClass
$swDmApp = $swClassFactory.GetApplication($licenseKey)
if ($null -eq $swDmApp) {
    throw "无法初始化 SwDMApplication，请检查 SW_DM_LICENSE_KEY 是否有效。"
}

function Get-SwDocType([string]$path) {
    switch ([System.IO.Path]::GetExtension($path).ToLowerInvariant()) {
        ".sldasm" { return [SolidWorks.Interop.swdocumentmgr.SwDmDocumentType]::swDmDocumentAssembly }
        ".sldprt" { return [SolidWorks.Interop.swdocumentmgr.SwDmDocumentType]::swDmDocumentPart }
        ".slddrw" { return [SolidWorks.Interop.swdocumentmgr.SwDmDocumentType]::swDmDocumentDrawing }
        default   { return [SolidWorks.Interop.swdocumentmgr.SwDmDocumentType]::swDmDocumentUnknown }
    }
}

function Read-SwCustomProperties($dmDoc, [string]$configName) {
    $props = @{}
    $propNames = $dmDoc.GetCustomPropertyNames()
    if ($null -ne $propNames) {
        foreach ($name in $propNames) {
            $typeVal = [SolidWorks.Interop.swdocumentmgr.SwDmCustomInfoType]::swDmCustomInfoText
            $val = $dmDoc.GetCustomProperty($name, [ref]$typeVal)
            if ($null -ne $val) { $props[$name] = "$val".Trim() }
        }
    }
    if (-not [string]::IsNullOrWhiteSpace($configName)) {
        $cfgMgr = $dmDoc.ConfigurationManager
        $cfg = $cfgMgr.GetConfigurationByName($configName)
        if ($null -ne $cfg) {
            $cfgPropNames = $cfg.GetCustomPropertyNames()
            if ($null -ne $cfgPropNames) {
                foreach ($name in $cfgPropNames) {
                    $typeVal = [SolidWorks.Interop.swdocumentmgr.SwDmCustomInfoType]::swDmCustomInfoText
                    $val = $cfg.GetCustomProperty($name, [ref]$typeVal)
                    if ($null -ne $val -and -not [string]::IsNullOrWhiteSpace("$val")) {
                        $props[$name] = "$val".Trim()
                    }
                }
            }
        }
    }
    return $props
}

function Pick-Prop([hashtable]$props, [string[]]$keys, [string]$defaultVal = "") {
    foreach ($k in $keys) {
        foreach ($existingKey in $props.Keys) {
            if ($existingKey.Equals($k, [System.StringComparison]::OrdinalIgnoreCase)) {
                $v = "$($props[$existingKey])".Trim()
                if (-not [string]::IsNullOrWhiteSpace($v)) { return $v }
            }
        }
    }
    return $defaultVal
}

$resolvedInput = (Resolve-Path -LiteralPath $InputPath).Path
$docType = Get-SwDocType $resolvedInput
$openErr = [SolidWorks.Interop.swdocumentmgr.SwDmDocumentOpenError]::swDmDocumentOpenErrorNone
$rootDoc = $swDmApp.GetDocument($resolvedInput, $docType, $true, [ref]$openErr)
if ($null -eq $rootDoc -or $openErr -ne [SolidWorks.Interop.swdocumentmgr.SwDmDocumentOpenError]::swDmDocumentOpenErrorNone) {
    throw "打开 SolidWorks 文档失败 ($openErr): $resolvedInput"
}

$items = New-Object System.Collections.Generic.List[object]

try {
    $cfgMgr = $rootDoc.ConfigurationManager
    $activeCfgName = if ([string]::IsNullOrWhiteSpace($Configuration)) {
        $cfgMgr.GetActiveConfigurationName()
    } else {
        $Configuration
    }

    $rootProps = Read-SwCustomProperties $rootDoc $activeCfgName
    $parentSap = Pick-Prop $rootProps @("SAP_Code", "PartNumber", "Part Number", "IPN") ([System.IO.Path]::GetFileNameWithoutExtension($resolvedInput))
    $parentName = Pick-Prop $rootProps @("Description", "PartName", "Title") ([System.IO.Path]::GetFileNameWithoutExtension($resolvedInput))

    if ($docType -eq [SolidWorks.Interop.swdocumentmgr.SwDmDocumentType]::swDmDocumentAssembly) {
        $cfg = $cfgMgr.GetConfigurationByName($activeCfgName)
        $components = $cfg.GetComponents()
        $counts = @{}

        if ($null -ne $components) {
            foreach ($comp in $components) {
                if ($comp.IsSuppressed() -or $comp.ExcludeFromBOM) { continue }
                $compPath = $comp.PathName
                $compCfg = $comp.ConfigurationName
                $key = "$($compPath.ToLowerInvariant())||$compCfg"
                if (-not $counts.ContainsKey($key)) {
                    $counts[$key] = @{
                        Path = $compPath
                        Config = $compCfg
                        Qty = 0
                    }
                }
                $counts[$key].Qty += 1
            }
        }

        $seq = 1
        foreach ($entry in ($counts.Values | Sort-Object -Property Path)) {
            $cPath = $entry.Path
            $cCfg = $entry.Config
            $cQty = $entry.Qty
            $cProps = @{}

            if (Test-Path -LiteralPath $cPath) {
                $cType = Get-SwDocType $cPath
                $cErr = [SolidWorks.Interop.swdocumentmgr.SwDmDocumentOpenError]::swDmDocumentOpenErrorNone
                $cDoc = $swDmApp.GetDocument($cPath, $cType, $true, [ref]$cErr)
                if ($null -ne $cDoc) {
                    try {
                        $cProps = Read-SwCustomProperties $cDoc $cCfg
                    } finally {
                        $cDoc.CloseDoc()
                    }
                }
            }

            $baseNoExt = [System.IO.Path]::GetFileNameWithoutExtension($cPath)
            $sap = Pick-Prop $cProps @("SAP_Code", "PartNumber", "Part Number", "IPN") $baseNoExt
            $desc = Pick-Prop $cProps @("Description", "PartName", "Title") $baseNoExt
            $unit = Pick-Prop $cProps @("Unit", "BaseUnit") "EA"
            $mat = Pick-Prop $cProps @("Material", "材质") ""
            $rev = Pick-Prop $cProps @("Revision", "Rev") ""

            $items.Add([ordered]@{
                itemNo   = "$seq"
                level    = 1
                sapCode  = $sap
                name     = $desc
                qty      = $cQty
                unit     = $unit
                material = $mat
                revision = $rev
                note     = "File: $([System.IO.Path]::GetFileName($cPath)) ($cCfg)"
            })
            $seq++
        }
    }

    $manifest = [ordered]@{
        schema        = "soundworkbench.cad.bom_manifest.v1"
        sourceTool    = "SolidWorks"
        parentSapCode = $parentSap
        parentName    = $parentName
        assemblyFile  = [System.IO.Path]::GetFileName($resolvedInput)
        extractedAt   = (Get-Date).ToUniversalTime().ToString("o")
        properties    = $rootProps
        items         = $items
    }

    $outDir = Split-Path -Parent $OutputJson
    if (-not [string]::IsNullOrWhiteSpace($outDir) -and -not (Test-Path -LiteralPath $outDir)) {
        New-Item -ItemType Directory -Path $outDir -Force | Out-Null
    }
    $manifest | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath $OutputJson -Encoding UTF8
    Write-Output "[OK] SolidWorks Document Manager 提取完成：$($items.Count) 项子件 -> $OutputJson"
} finally {
    $rootDoc.CloseDoc()
}
