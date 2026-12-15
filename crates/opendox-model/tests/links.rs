//! Which links may be followed or written out.

use opendox_model::link_target;

#[test]
fn web_mail_and_phone_links_pass_as_they_are() {
    for url in [
        "https://example.com/a?b=c#d",
        "HTTP://EXAMPLE.COM",
        "mailto:someone@example.com",
        "tel:+38970123456",
    ] {
        assert_eq!(link_target(url).as_deref(), Some(url), "{url}");
    }
}

#[test]
fn bare_addresses_go_over_https() {
    assert_eq!(
        link_target("example.org/was").as_deref(),
        Some("https://example.org/was")
    );
    assert_eq!(
        link_target(" docs.example.co.uk ").as_deref(),
        Some("https://docs.example.co.uk")
    );
    assert_eq!(
        link_target("localhost:5174/demo/").as_deref(),
        Some("https://localhost:5174/demo/")
    );
    assert_eq!(
        link_target("пример.мк").as_deref(),
        Some("https://пример.мк")
    );
    assert_eq!(
        link_target("//cdn.example.com/x").as_deref(),
        Some("https://cdn.example.com/x")
    );
}

#[test]
fn scripts_files_and_other_schemes_are_refused() {
    for url in [
        "javascript:alert(1)",
        "JavaScript:alert(1)",
        " javascript:alert(1)",
        "data:text/html,<script>alert(1)</script>",
        "vbscript:msgbox",
        "file:///etc/passwd",
        "ftp://example.com",
        "http:example.com",
        "mailto:",
        "",
        "   ",
        "not a link",
        "word",
        "1.5",
        "java script:alert(1)",
    ] {
        assert_eq!(link_target(url), None, "{url:?}");
    }
}
