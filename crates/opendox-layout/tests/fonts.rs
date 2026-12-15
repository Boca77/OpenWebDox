//! Fonts added at run time (an app's font library, a file someone dropped in): reading a
//! file's family names, refusing what isn't a usable font, and not storing a file twice.
#![allow(clippy::unwrap_used)] // test helpers, not only #[test] fns

use opendox_layout::{
    font_families, FontId, FontLibrary, LayoutEngine, ParagraphLayout, ParagraphStyle, TextStyle,
};

const SANS: &[u8] = include_bytes!("../../../fonts/noto/NotoSans-Regular.ttf");
const SANS_BOLD: &[u8] = include_bytes!("../../../fonts/noto/NotoSans-Bold.ttf");
const SERIF: &[u8] = include_bytes!("../../../fonts/noto/NotoSerif-Regular.ttf");
const ARABIC: &[u8] = include_bytes!("../../../fonts/noto/NotoSansArabic-Regular.ttf");

fn serif_paragraph(engine: &mut LayoutEngine) -> ParagraphLayout {
    let style = TextStyle {
        font_family: "Noto Serif, Noto Sans".into(),
        font_size: 12.0,
        ..TextStyle::default()
    };
    engine.layout_paragraph_styled("Hello", &style, &[], &ParagraphStyle::default(), 400.0)
}

fn fonts_used(l: &ParagraphLayout) -> Vec<FontId> {
    let mut v: Vec<FontId> = l
        .lines
        .iter()
        .flat_map(|line| line.runs.iter().map(|r| r.font))
        .collect();
    v.dedup();
    v
}

#[test]
fn a_font_file_names_its_family() {
    assert_eq!(font_families(SANS), ["Noto Sans"]);
    // Every face of a family names the family, not the face.
    assert_eq!(font_families(SANS_BOLD), ["Noto Sans"]);
    assert_eq!(font_families(SERIF), ["Noto Serif"]);
    assert_eq!(font_families(ARABIC), ["Noto Sans Arabic"]);
}

#[test]
fn what_isnt_a_usable_font_names_nothing() {
    assert!(font_families(b"").is_empty());
    assert!(font_families(b"not a font at all, just some text").is_empty());
    // WOFF and WOFF2 web fonts: compressed, so layout can't read them.
    let mut woff = b"wOFF".to_vec();
    woff.extend_from_slice(&SANS[4..2000]);
    assert!(font_families(&woff).is_empty());
    let mut woff2 = b"wOF2".to_vec();
    woff2.extend_from_slice(&SANS[4..2000]);
    assert!(font_families(&woff2).is_empty());
    // A real font cut short.
    assert!(font_families(&SANS[..SANS.len() / 50]).is_empty());
}

#[test]
fn the_same_file_registered_twice_is_stored_once() {
    let mut fonts = FontLibrary::new();
    let sans = fonts.register(SANS.to_vec());
    let serif = fonts.register(SERIF.to_vec());
    assert_ne!(sans, serif);
    assert_eq!(fonts.register(SANS.to_vec()), sans);
    assert_eq!(fonts.register(SERIF.to_vec()), serif);
    assert_eq!(fonts.data(FontId(2)), None, "no third file");
}

#[test]
fn a_family_added_later_is_used_from_then_on() {
    let mut fonts = FontLibrary::new();
    let sans = fonts.register(SANS.to_vec());
    let mut engine = LayoutEngine::new(fonts);
    // Before: the next family in the list stands in.
    assert_eq!(fonts_used(&serif_paragraph(&mut engine)), vec![sans]);
    let serif = engine.fonts_mut().register(SERIF.to_vec());
    assert_eq!(fonts_used(&serif_paragraph(&mut engine)), vec![serif]);
}
