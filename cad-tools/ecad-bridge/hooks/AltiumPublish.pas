{ =============================================================================
  SoundWorkbench PLM - Altium Designer One-Click Release Publisher (DelphiScript)

  Usage inside Altium Designer:
    1. Run your standard SoundWorkbench OutJob (generating Release\BOM, Release\Gerber,
       Release\PickPlace, Release\PDF).
    2. Set Project Parameters: SAP_Code (e.g. 101-PCBA-2730) and Revision (e.g. B.2).
    3. Configure user environment variables (never hardcode secrets in script):
         PLM_BASE_URL=https://workbench.example.com
         PLM_API_TOKEN=<your NocoBase API key>
         SWB_ECAD_PUBLISHER=C:\SoundWorkbench\cad-tools\ecad-bridge\swb_ecad_publish.py
    4. Run: DXP -> Run Script -> AltiumPublish.pas -> soundworkbenchPublishToPlm
  ============================================================================= }

Function IsSafeIdentifier(S : String) : Boolean;
Var
    I  : Integer;
    Ch : Char;
Begin
    Result := False;
    If Length(Trim(S)) = 0 Then Exit;
    For I := 1 To Length(S) Do
    Begin
        Ch := S[I];
        If Not (((Ch >= 'A') And (Ch <= 'Z')) Or
                ((Ch >= 'a') And (Ch <= 'z')) Or
                ((Ch >= '0') And (Ch <= '9')) Or
                (Ch = '-') Or (Ch = '_') Or (Ch = '.')) Then
            Exit;
    End;
    Result := True;
End;

Function HasForbiddenShellChars(S : String) : Boolean;
Var
    I  : Integer;
    Ch : Char;
Begin
    Result := False;
    For I := 1 To Length(S) Do
    Begin
        Ch := S[I];
        If (Ch = '"') Or (Ch = '&') Or (Ch = '|') Or (Ch = '^') Or
           (Ch = '%') Or (Ch = '<') Or (Ch = '>') Or (Ch = ';') Or
           (Ch = '`') Or (Ch = '$') Or (Ch = #13) Or (Ch = #10) Then
        Begin
            Result := True;
            Exit;
        End;
    End;
End;

Function FindFirstFileWithExt(DirPath : String; Pattern : String) : String;
Var
    SearchRec : TSearchRec;
Begin
    Result := '';
    If Not DirectoryExists(DirPath) Then Exit;
    If FindFirst(IncludeTrailingPathDelimiter(DirPath) + Pattern, faAnyFile, SearchRec) = 0 Then
    Begin
        Result := IncludeTrailingPathDelimiter(DirPath) + SearchRec.Name;
        FindClose(SearchRec);
    End;
End;

Function GetProjectParam(Proj : IProject; ParamName : String; DefaultVal : String) : String;
Var
    I     : Integer;
    Param : IParameter;
Begin
    Result := DefaultVal;
    If Proj = Nil Then Exit;
    For I := 0 To Proj.DM_ParameterCount - 1 Do
    Begin
        Param := Proj.DM_Parameters(I);
        If UpperCase(Param.DM_Name) = UpperCase(ParamName) Then
        Begin
            Result := Trim(Param.DM_Value);
            Exit;
        End;
    End;
End;

Procedure soundworkbenchPublishToPlm;
Var
    Workspace     : IWorkspace;
    Proj          : IProject;
    ProjDir       : String;
    ReleaseRoot   : String;
    BomFile       : String;
    GerberDir     : String;
    CplFile       : String;
    PdfFile       : String;
    SapCode       : String;
    Version       : String;
    PublisherPath : String;
    CmdLine       : String;
    ReportFile    : String;
    ExitCode      : Integer;
    Lines         : TStringList;
Begin
    Workspace := GetWorkspace;
    If Workspace = Nil Then
    Begin
        ShowError('SoundWorkbench PLM: 请先打开 Altium 工程后再执行发布。');
        Exit;
    End;

    Proj := Workspace.DM_FocusedProject;
    If Proj = Nil Then
    Begin
        ShowError('SoundWorkbench PLM: 未检测到当前活动工程（Focused Project）。');
        Exit;
    End;

    ProjDir := ExtractFilePath(Proj.DM_ProjectFullPath);
    SapCode := GetProjectParam(Proj, 'SAP_Code', '');
    Version := GetProjectParam(Proj, 'Revision', 'A.1');

    If SapCode = '' Then
    Begin
        SapCode := InputBox('SoundWorkbench PLM 一键发布', '请输入父件 PCBA SAP 料号（如 101-PCBA-2730）:', '');
        If Trim(SapCode) = '' Then Exit;
    End;

    PublisherPath := GetEnvironmentVariable('SWB_ECAD_PUBLISHER');
    If Trim(PublisherPath) = '' Then
        PublisherPath := 'C:\SoundWorkbench\cad-tools\ecad-bridge\swb_ecad_publish.py';

    If Not FileExists(PublisherPath) Then
    Begin
        ShowError('SoundWorkbench PLM: 未找到发布脚本：' + PublisherPath + #13#10 +
                  '请设置环境变量 SWB_ECAD_PUBLISHER 指向 swb_ecad_publish.py。');
        Exit;
    End;

    ReleaseRoot := IncludeTrailingPathDelimiter(ProjDir) + 'Project Outputs for ' +
                   ChangeFileExt(ExtractFileName(Proj.DM_ProjectFullPath), '') + '\Release';
    If Not DirectoryExists(ReleaseRoot) Then
        ReleaseRoot := IncludeTrailingPathDelimiter(ProjDir) + 'Release';

    BomFile   := FindFirstFileWithExt(ReleaseRoot + '\BOM', '*.csv');
    GerberDir := ReleaseRoot + '\Gerber';
    CplFile   := FindFirstFileWithExt(ReleaseRoot + '\PickPlace', '*.csv');
    PdfFile   := FindFirstFileWithExt(ReleaseRoot + '\PDF', '*.pdf');

    If BomFile = '' Then
    Begin
        ShowError('SoundWorkbench PLM: 在 ' + ReleaseRoot + '\BOM 下未找到 BOM CSV 文件，请先运行标准 OutJob。');
        Exit;
    End;

    If Not IsSafeIdentifier(SapCode) Then
    Begin
        ShowError('SoundWorkbench PLM: 非法的 SAP_Code 参数（仅允许字母、数字、点、下划线、短横线）：' + SapCode);
        Exit;
    End;
    If Not IsSafeIdentifier(Version) Then
    Begin
        ShowError('SoundWorkbench PLM: 非法的 Revision 参数（仅允许字母、数字、点、下划线、短横线）：' + Version);
        Exit;
    End;

    If HasForbiddenShellChars(PublisherPath) Or HasForbiddenShellChars(BomFile) Or
       HasForbiddenShellChars(GerberDir) Or HasForbiddenShellChars(CplFile) Or
       HasForbiddenShellChars(PdfFile) Then
    Begin
        ShowError('SoundWorkbench PLM: 检测到文件路径包含危险 Shell 特殊字符（如 "&|^%<>;`$），已拦截执行。');
        Exit;
    End;

    ReportFile := IncludeTrailingPathDelimiter(GetEnvironmentVariable('TEMP')) + 'swb_ecad_publish_report.txt';
    CmdLine := 'cmd.exe /C python "' + PublisherPath + '"' +
               ' --sap-code "' + SapCode + '"' +
               ' --tool altium' +
               ' --version "' + Version + '"' +
               ' --bom "' + BomFile + '"';

    If DirectoryExists(GerberDir) Then
        CmdLine := CmdLine + ' --gerber-dir "' + GerberDir + '"';
    If CplFile <> '' Then
        CmdLine := CmdLine + ' --cpl "' + CplFile + '"';
    If PdfFile <> '' Then
        CmdLine := CmdLine + ' --pdf "' + PdfFile + '"';

    CmdLine := CmdLine + ' > "' + ReportFile + '" 2>&1';

    ExitCode := RunApplication(CmdLine);
    If FileExists(ReportFile) Then
    Begin
        Lines := TStringList.Create;
        Try
            Lines.LoadFromFile(ReportFile);
            If ExitCode = 0 Then
                ShowMessage('SoundWorkbench PLM 发布完成：' + #13#10 + Lines.Text)
            Else
                ShowError('SoundWorkbench PLM 发布被阻断（退出码 ' + IntToStr(ExitCode) + '）：' + #13#10 + Lines.Text);
        Finally
            Lines.Free;
        End;
    End
    Else
    Begin
        ShowMessage('SoundWorkbench PLM 发布命令已执行，请检查控制台输出。');
    End;
End;
