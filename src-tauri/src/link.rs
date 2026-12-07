//! The pages that an agent asks the user to go to.

use tauri::Url;

use crate::error::{Error, Result};

/// The address as Touge shows and opens it, if it is one that Touge opens:
/// a page over HTTPS, or over HTTP on this computer. `None` for anything
/// else, such as a file, another program's scheme, or an address that
/// carries a user name or a password.
pub fn accepted(address: &str) -> Option<String> {
    let url = Url::parse(address).ok()?;
    let host = url.host_str()?;
    let local = matches!(host, "localhost" | "127.0.0.1" | "[::1]");
    let open = match url.scheme() {
        "https" => true,
        "http" => local,
        _ => false,
    };
    let named = !url.username().is_empty() || url.password().is_some();
    (open && !named).then(|| url.into())
}

/// Opens the page in the system's browser. Touge never loads it itself.
pub fn open(address: &str) -> Result<()> {
    // Checked again here, because this starts a program with it.
    let address = accepted(address).ok_or_else(|| Error::Link(address.to_owned()))?;
    let mut command = if cfg!(target_os = "macos") {
        std::process::Command::new("open")
    } else if cfg!(windows) {
        // Not `cmd /c start`, which reads `&` in an address as its own.
        let mut command = std::process::Command::new("rundll32");
        command.arg("url.dll,FileProtocolHandler");
        command
    } else {
        std::process::Command::new("xdg-open")
    };
    let opened = command.arg(&address).spawn();
    opened.map(drop).map_err(|e| Error::Link(e.to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn opens_only_pages_and_none_with_a_password() {
        let page = "https://agent.example.com/connect?id=1&next=a%20b";
        assert_eq!(accepted(page).as_deref(), Some(page));
        assert!(accepted("http://localhost:3000/login").is_some());
        assert!(accepted("http://127.0.0.1/login").is_some());
        assert!(accepted("http://[::1]:8080/").is_some());
        // The host is what a browser would go to, not what it looks like.
        let odd = accepted("https://EXAMPLE.com\\@evil.test/").unwrap();
        assert!(odd.starts_with("https://example.com/"));

        assert_eq!(accepted("http://example.com/"), None);
        assert_eq!(accepted("http://localhost.example.com/"), None);
        assert_eq!(accepted("https://user:secret@example.com/"), None);
        assert_eq!(accepted("https://user@example.com/"), None);
        assert_eq!(accepted("file:///etc/passwd"), None);
        assert_eq!(accepted("javascript:alert(1)"), None);
        assert_eq!(accepted("vscode://open"), None);
        assert_eq!(accepted("example.com"), None);
        assert_eq!(accepted(""), None);
    }
}
