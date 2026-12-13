# Read one clipboard snapshot. Clipboard contents are data, never PowerShell source.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
Add-Type -AssemblyName PresentationFramework
$limit = 2000000
function Check-Size([string]$value) {
    if ([Text.Encoding]::UTF8.GetByteCount($value) -gt $limit) { throw 'Clipboard is too large (2 MB limit).' }
}
function Escape-Html([string]$value) { return [System.Net.WebUtility]::HtmlEncode($value) }
function Brush-Css($brush) {
    if ($brush -is [Windows.Media.SolidColorBrush]) {
        $c = $brush.Color
        return ('rgba({0},{1},{2},{3})' -f $c.R, $c.G, $c.B, ($c.A / 255.0).ToString([Globalization.CultureInfo]::InvariantCulture))
    }
    return ''
}
function Element-Css($element) {
    $css = 'white-space:pre-wrap;'
    $foreground = Brush-Css $element.Foreground
    $background = Brush-Css $element.Background
    if ($foreground) { $css += "color:$foreground;" }
    if ($background) { $css += "background-color:$background;" }
    $family = $element.FontFamily.Source.Replace('\', '\\').Replace('"', '\"')
    $css += 'font-family:"' + $family + '";font-size:' + $element.FontSize.ToString([Globalization.CultureInfo]::InvariantCulture) + 'px;'
    $css += 'font-weight:' + $element.FontWeight.ToOpenTypeWeight() + ';font-style:' + $element.FontStyle.ToString().ToLowerInvariant() + ';'
    $decorations = @()
    foreach ($decoration in $element.TextDecorations) {
        if ($decoration.Location -eq [Windows.TextDecorationLocation]::Underline) { $decorations += 'underline' }
        if ($decoration.Location -eq [Windows.TextDecorationLocation]::Strikethrough) { $decorations += 'line-through' }
    }
    if ($decorations.Count) { $css += 'text-decoration:' + ($decorations -join ' ') + ';' }
    return $css
}
function Append-Element($element, [Text.StringBuilder]$builder) {
    if ($element -is [Windows.Documents.LineBreak]) { [void]$builder.Append('<br>'); return }
    if ($element -is [Windows.Documents.Run]) {
        [void]$builder.Append('<span style="').Append((Escape-Html (Element-Css $element))).Append('">').Append((Escape-Html $element.Text)).Append('</span>')
    } elseif ($element -is [Windows.Documents.Span]) {
        [void]$builder.Append('<span style="').Append((Escape-Html (Element-Css $element))).Append('">')
        foreach ($child in $element.Inlines) { Append-Element $child $builder }
        [void]$builder.Append('</span>')
    } elseif ($element -is [Windows.Documents.Paragraph]) {
        [void]$builder.Append('<div style="').Append((Escape-Html (Element-Css $element))).Append('">')
        if ($element.Inlines.Count -eq 0) { [void]$builder.Append('<br>') }
        foreach ($child in $element.Inlines) { Append-Element $child $builder }
        [void]$builder.Append('</div>')
    } elseif ($element -is [Windows.Documents.Section]) {
        foreach ($child in $element.Blocks) { Append-Element $child $builder }
    }
    if ($builder.Length -gt $limit) { throw 'Converted terminal fragment is too large (2 MB limit).' }
}
try {
    $data = $null
    for ($attempt = 0; $attempt -lt 5; $attempt++) {
        try { $data = [Windows.Clipboard]::GetDataObject(); break }
        catch { if ($attempt -eq 4) { throw }; Start-Sleep -Milliseconds 40 }
    }
    $html = ''; $text = ''; $rtf = ''
    if ($null -ne $data) {
        if ($data.GetDataPresent([Windows.DataFormats]::UnicodeText, $true)) { $text = [string]$data.GetData([Windows.DataFormats]::UnicodeText, $true) }
        if ($data.GetDataPresent([Windows.DataFormats]::Html, $false)) { $html = [string]$data.GetData([Windows.DataFormats]::Html, $false) }
        if (!$html -and $data.GetDataPresent([Windows.DataFormats]::Rtf, $false)) { $rtf = [string]$data.GetData([Windows.DataFormats]::Rtf, $false) }
    }
    Check-Size $text; Check-Size $html; Check-Size $rtf
    if (!$html -and $rtf) {
        $document = New-Object Windows.Documents.FlowDocument
        $range = New-Object Windows.Documents.TextRange($document.ContentStart, $document.ContentEnd)
        $codePage = 1252
        if ($rtf -match '\\ansicpg(\d+)') { $codePage = [int]$Matches[1] }
        $bytes = [Text.Encoding]::GetEncoding($codePage).GetBytes($rtf)
        $stream = New-Object IO.MemoryStream(,$bytes)
        try { $range.Load($stream, [Windows.DataFormats]::Rtf) } finally { $stream.Dispose() }
        $builder = New-Object Text.StringBuilder
        foreach ($block in $document.Blocks) { Append-Element $block $builder }
        $html = $builder.ToString()
        if (!$text) { $text = $range.Text }
        Check-Size $html; Check-Size $text
    }
    [Console]::Write((@{ html = $html; text = $text } | ConvertTo-Json -Compress))
} catch {
    [Console]::Error.Write($_.Exception.Message)
    exit 1
}
