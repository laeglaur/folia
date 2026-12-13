# Run in the disposable Windows CI desktop (STA); no Folia user database is used.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
Add-Type -AssemblyName PresentationFramework
$reader = Join-Path $PSScriptRoot '../src-tauri/src/windows-terminal-clipboard.ps1'
$original = [Windows.Clipboard]::GetDataObject()
function Read-Terminal {
    $result = & powershell.exe -NoLogo -NoProfile -NonInteractive -STA -File $reader
    if ($LASTEXITCODE -ne 0) { throw "Clipboard reader failed: $result" }
    return ($result | ConvertFrom-Json)
}
function Assert-True($condition, [string]$message) { if (!$condition) { throw $message } }
try {
    $data = New-Object Windows.DataObject
    $data.SetData([Windows.DataFormats]::Html, '<html><body><pre style="color:#ff0000;background-color:#101010">ERROR  aligned</pre></body></html>')
    $data.SetData([Windows.DataFormats]::UnicodeText, "ERROR  aligned`nsecond line")
    [Windows.Clipboard]::SetDataObject($data, $true)
    $result = Read-Terminal
    Assert-True ($result.html.Contains('color:#ff0000')) 'HTML terminal colors were lost'
    Assert-True ($result.text -eq "ERROR  aligned`nsecond line") 'Clipboard text was altered'

    $data = New-Object Windows.DataObject
    $rtf = '{\rtf1\ansi\ansicpg1252\deff0{\fonttbl{\f0 Consolas;}}{\colortbl;\red255\green0\blue0;\red16\green32\blue48;}\f0\fs24\cf1\highlight2\b ERROR\b0\tab aligned\line \u20013?\u25991?\line third line}'
    $data.SetData([Windows.DataFormats]::Rtf, $rtf)
    [Windows.Clipboard]::SetDataObject($data, $true)
    $result = Read-Terminal
    Assert-True ($result.html.Contains('rgba(255,0,0,1)')) 'RTF foreground was lost'
    Assert-True ($result.html.Contains('rgba(16,32,48,1)')) 'RTF background was lost'
    Assert-True ($result.html.Contains('font-weight:700')) 'RTF bold formatting was lost'
    Assert-True ($result.html.Contains('Consolas')) 'Terminal font was lost'
    Assert-True ($result.text.Contains([string][char]20013 + [char]25991)) 'RTF Unicode was lost'
    Assert-True ($result.text.Contains("`t")) 'RTF tab was lost'
    Assert-True ($result.text.Contains('third line')) 'RTF lines were lost'

    [Windows.Clipboard]::SetText("plain terminal`n  indented")
    $result = Read-Terminal
    Assert-True (!$result.html -and $result.text -eq "plain terminal`n  indented") 'Plain terminal fallback failed'
    [Windows.Clipboard]::Clear()
    $result = Read-Terminal
    Assert-True (!$result.html -and !$result.text) 'Empty clipboard was not handled'
    Write-Output 'PASS: Windows terminal HTML, RTF styles, Unicode, tabs, plain text and empty clipboard'
} finally {
    if ($null -ne $original) { [Windows.Clipboard]::SetDataObject($original, $true) }
    else { [Windows.Clipboard]::Clear() }
}
