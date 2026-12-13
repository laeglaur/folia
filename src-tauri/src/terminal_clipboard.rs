// CF_HTML offsets count UTF-8 bytes, not Unicode characters. Keep the document
// context (including terminal CSS), but never expose the clipboard header as text.
#[cfg(any(target_os = "windows", test))]
fn windows_html_document(value: &str) -> Result<String, String> {
    let value = value.trim_end_matches('\0');
    if !value.starts_with("Version:") && !value.starts_with("StartHTML:") {
        return Ok(value.to_owned());
    }
    let offset = |key: &str| value.lines().take(12)
        .find_map(|line| line.strip_prefix(key)?.trim().parse::<usize>().ok());
    if let (Some(start), Some(end)) = (offset("StartHTML:"), offset("EndHTML:")) {
        if let Some(html) = value.get(start..end) {
            if start < end { return Ok(html.to_owned()); }
        }
    }
    if let Some(start) = value.find("<!--StartFragment-->") {
        let start = start + "<!--StartFragment-->".len();
        if let Some(end) = value[start..].find("<!--EndFragment-->") {
            return Ok(value[start..start + end].to_owned());
        }
    }
    Err("Invalid Windows HTML clipboard offsets. Copy the terminal selection again.".into())
}

#[cfg(target_os = "windows")]
pub(super) fn read() -> Result<super::TerminalClipboard, String> {
    use std::io::Read;
    use std::os::windows::process::CommandExt;
    use std::process::{Command, Stdio};
    use std::time::{Duration, Instant};
    // Use the OS-bundled STA host for the Windows clipboard and WPF RTF reader.
    // No script files, clipboard writes, shell interpolation or external installs.
    let host = std::path::PathBuf::from(std::env::var_os("SystemRoot").ok_or("SystemRoot is missing")?)
        .join("System32/WindowsPowerShell/v1.0/powershell.exe");
    let mut child = Command::new(host)
        .args(["-NoLogo", "-NoProfile", "-NonInteractive", "-STA", "-Command", include_str!("windows-terminal-clipboard.ps1")])
        .creation_flags(0x08000000) // CREATE_NO_WINDOW
        .stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped())
        .spawn().map_err(|e| format!("Could not start Windows clipboard reader: {e}"))?;
    let stdout = child.stdout.take().ok_or("Clipboard reader has no output")?;
    let stderr = child.stderr.take().ok_or("Clipboard reader has no error output")?;
    let reader = std::thread::spawn(move || {
        let mut bytes = Vec::new();
        stdout.take(12_000_001).read_to_end(&mut bytes).map(|_| bytes)
    });
    let errors = std::thread::spawn(move || {
        let mut bytes = Vec::new();
        stderr.take(65536).read_to_end(&mut bytes).map(|_| bytes)
    });
    let deadline = Instant::now() + Duration::from_secs(15);
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break Ok(status),
            Ok(None) if Instant::now() < deadline => std::thread::sleep(Duration::from_millis(25)),
            result => {
                let _ = child.kill();
                let _ = child.wait();
                break Err(match result { Err(e) => e.to_string(), _ => "Windows clipboard reader timed out. Copy a smaller terminal selection and retry.".into() });
            }
        }
    };
    let output = reader.join().map_err(|_| "Clipboard reader failed")?.map_err(|e| e.to_string())?;
    let error = errors.join().map_err(|_| "Clipboard error reader failed")?.map_err(|e| e.to_string())?;
    if !status?.success() { return Err(String::from_utf8_lossy(&error).trim().to_owned()); }
    if output.len() > 12_000_000 { return Err("Clipboard response is too large".into()); }
    let mut data: super::TerminalClipboard = serde_json::from_slice(&output).map_err(|e| format!("Invalid Windows clipboard response: {e}"))?;
    data.html = windows_html_document(&data.html)?;
    if data.html.len() > 2_000_000 || data.text.len() > 2_000_000 { return Err("Clipboard is too large (2 MB limit)".into()); }
    Ok(data)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn cf_html_uses_byte_offsets_and_keeps_styles() {
        let html = "<html><head><style>pre{color:red}</style></head><body><!--StartFragment-->中文😀<!--EndFragment--></body></html>";
        let header = "Version:1.0\r\nStartHTML:0000000000\r\nEndHTML:0000000000\r\n";
        let value = format!("Version:1.0\r\nStartHTML:{:010}\r\nEndHTML:{:010}\r\n{}\0", header.len(), header.len() + html.len(), html);
        assert_eq!(windows_html_document(&value).unwrap(), html);
    }
    #[test]
    fn missing_document_offsets_use_fragment_markers() {
        assert_eq!(windows_html_document("Version:0.9\r\nStartHTML:-1\r\nEndHTML:-1\r\n<!--StartFragment--><pre>终端</pre><!--EndFragment-->").unwrap(), "<pre>终端</pre>");
    }
    #[test]
    fn malformed_offsets_do_not_panic_or_paste_headers() {
        assert!(windows_html_document("Version:1.0\r\nStartHTML:999\r\nEndHTML:2").is_err());
        assert_eq!(windows_html_document("<pre>plain HTML</pre>").unwrap(), "<pre>plain HTML</pre>");
        assert_eq!(windows_html_document("").unwrap(), "");
    }
}
