# =============================================================================
# SoundWorkbench PLM - Cadence OrCAD Capture CIS One-Click Publish TCL Hook
#
# Installation:
#   Copy this file to:
#     %CDSROOT%\tools\capture\tclscripts\capAutoLoad\orcad_publish.tcl
#
# Environment Variables (configured locally per engineer; zero hardcoded secrets):
#   PLM_BASE_URL              (default: https://workbench.example.com)
#   PLM_API_TOKEN             (NocoBase API Key, or store in ~/.soundworkbench/plm-credentials.json)
#   SWB_ECAD_PUBLISHER   (path to swb_ecad_publish.py)
#   PYTHON_EXE                (optional, defaults to "python")
# =============================================================================

package require Tk

namespace eval ::soundworkbenchPlm {
    variable sapCode ""
    variable version "A.1"
    variable bomPath ""
    variable gerberDir ""
    variable cplPath ""
    variable pdfPath ""
    variable dryRun 0
}

proc ::soundworkbenchPlm::resolvePublisherScript {} {
    if {[info exists ::env(SWB_ECAD_PUBLISHER)] && [file exists $::env(SWB_ECAD_PUBLISHER)]} {
        return $::env(SWB_ECAD_PUBLISHER)
    }
    set scriptDir [file dirname [info script]]
    set candidate [file normalize [file join $scriptDir ".." "swb_ecad_publish.py"]]
    if {[file exists $candidate]} {
        return $candidate
    }
    return "C:/SoundWorkbench/cad-tools/ecad-bridge/swb_ecad_publish.py"
}

proc ::soundworkbenchPlm::browseFile {varName title patterns} {
    set chosen [tk_getOpenFile -title $title -filetypes $patterns]
    if {$chosen ne ""} {
        set $varName $chosen
    }
}

proc ::soundworkbenchPlm::browseDir {varName title} {
    set chosen [tk_chooseDirectory -title $title]
    if {$chosen ne ""} {
        set $varName $chosen
    }
}

proc ::soundworkbenchPlm::executePublish {win} {
    variable sapCode
    variable version
    variable bomPath
    variable gerberDir
    variable cplPath
    variable pdfPath
    variable dryRun

    if {[string trim $sapCode] eq "" || [string trim $bomPath] eq ""} {
        tk_messageBox -parent $win -icon error -title "SoundWorkbench PLM" \
            -message "请填写父件 SAP 料号并选择 BOM CSV 文件。"
        return
    }

    set pythonExe "python"
    if {[info exists ::env(PYTHON_EXE)] && $::env(PYTHON_EXE) ne ""} {
        set pythonExe $::env(PYTHON_EXE)
    }
    set scriptPath [::soundworkbenchPlm::resolvePublisherScript]
    if {![file exists $scriptPath]} {
        tk_messageBox -parent $win -icon error -title "SoundWorkbench PLM" \
            -message "未找到发布脚本：$scriptPath\n请设置环境变量 SWB_ECAD_PUBLISHER。"
        return
    }

    set cmd [list $pythonExe $scriptPath \
        --sap-code [string trim $sapCode] \
        --tool cadence \
        --version [string trim $version] \
        --bom $bomPath]

    if {[string trim $gerberDir] ne ""} {
        lappend cmd --gerber-dir $gerberDir
    }
    if {[string trim $cplPath] ne ""} {
        lappend cmd --cpl $cplPath
    }
    if {[string trim $pdfPath] ne ""} {
        lappend cmd --pdf $pdfPath
    }
    if {$dryRun == 1} {
        lappend cmd --dry-run
    }

    set exitCode 0
    if {[catch {set output [exec {*}$cmd 2>@1]} errMsg opts]} {
        set exitCode 1
        set output $errMsg
    }

    if {$exitCode == 0} {
        tk_messageBox -parent $win -icon info -title "SoundWorkbench PLM 发布成功" -message $output
        destroy $win
    } else {
        tk_messageBox -parent $win -icon error -title "SoundWorkbench PLM 发布阻断" -message $output
    }
}

proc ::soundworkbenchPlm::openPublishDialog {} {
    set win ".soundworkbenchPlmPublish"
    if {[winfo exists $win]} {
        raise $win
        return
    }
    toplevel $win
    wm title $win "SoundWorkbench PLM — OrCAD 一键校验与发布"
    wm resizable $win 0 0

    grid [label $win.lSap -text "父件 PCBA SAP 料号:"] -row 0 -column 0 -sticky w -padx 8 -pady 4
    grid [entry $win.eSap -textvariable ::soundworkbenchPlm::sapCode -width 42] -row 0 -column 1 -padx 4 -pady 4

    grid [label $win.lVer -text "发布版本号:"] -row 1 -column 0 -sticky w -padx 8 -pady 4
    grid [entry $win.eVer -textvariable ::soundworkbenchPlm::version -width 42] -row 1 -column 1 -padx 4 -pady 4

    grid [label $win.lBom -text "BOM CSV 文件 (必填):"] -row 2 -column 0 -sticky w -padx 8 -pady 4
    grid [entry $win.eBom -textvariable ::soundworkbenchPlm::bomPath -width 42] -row 2 -column 1 -padx 4 -pady 4
    grid [button $win.bBom -text "浏览..." -command {::soundworkbenchPlm::browseFile ::soundworkbenchPlm::bomPath "选择 BOM CSV" {{"CSV Files" {.csv}} {"All" {*}}}}] -row 2 -column 2 -padx 6

    grid [label $win.lGbr -text "Gerber 输出目录:"] -row 3 -column 0 -sticky w -padx 8 -pady 4
    grid [entry $win.eGbr -textvariable ::soundworkbenchPlm::gerberDir -width 42] -row 3 -column 1 -padx 4 -pady 4
    grid [button $win.bGbr -text "选择目录..." -command {::soundworkbenchPlm::browseDir ::soundworkbenchPlm::gerberDir "选择 Gerber 输出目录"}] -row 3 -column 2 -padx 6

    grid [label $win.lCpl -text "贴片坐标 CPL (可选):"] -row 4 -column 0 -sticky w -padx 8 -pady 4
    grid [entry $win.eCpl -textvariable ::soundworkbenchPlm::cplPath -width 42] -row 4 -column 1 -padx 4 -pady 4
    grid [button $win.bCpl -text "浏览..." -command {::soundworkbenchPlm::browseFile ::soundworkbenchPlm::cplPath "选择 CPL CSV" {{"CSV Files" {.csv}} {"All" {*}}}}] -row 4 -column 2 -padx 6

    grid [label $win.lPdf -text "原理图 PDF (可选):"] -row 5 -column 0 -sticky w -padx 8 -pady 4
    grid [entry $win.ePdf -textvariable ::soundworkbenchPlm::pdfPath -width 42] -row 5 -column 1 -padx 4 -pady 4
    grid [button $win.bPdf -text "浏览..." -command {::soundworkbenchPlm::browseFile ::soundworkbenchPlm::pdfPath "选择原理图 PDF" {{"PDF Files" {.pdf}} {"All" {*}}}}] -row 5 -column 2 -padx 6

    grid [checkbutton $win.cDry -text "仅预演校验 (--dry-run，不上传电子仓)" -variable ::soundworkbenchPlm::dryRun] \
        -row 6 -column 1 -sticky w -padx 4 -pady 6

    frame $win.btns
    pack [button $win.btns.ok -text "一键校验并发布到 PLM" -command [list ::soundworkbenchPlm::executePublish $win]] -side left -padx 8
    pack [button $win.btns.cancel -text "取消" -command [list destroy $win]] -side left -padx 8
    grid $win.btns -row 7 -column 0 -columnspan 3 -pady 10
}

# Register top-level menu inside OrCAD Capture when loaded via capAutoLoad
if {[llength [info commands InsertXMLMenu]] > 0} {
    InsertXMLMenu [list \
        [list "SoundWorkbench PLM" "" "" \
            [list "一键校验并发布到 PLM..." "::soundworkbenchPlm::openPublishDialog" "" ""]]]
}
