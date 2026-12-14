//! Footnotes in .docx: footnotes.xml with Word's separators and each note's text, a
//! footnoteReference run where each reference is, Word's footnote styles, and relationships
//! for links inside notes.
#![allow(clippy::unwrap_used)] // test helpers, not only #[test] fns

use opendox_export::{docx, DocxOptions};
use opendox_layout::PageGeometry;
use opendox_model::{Document, FormatChange, IMAGE_PLACEHOLDER};

fn parts(bytes: &[u8]) -> Vec<(String, String)> {
    let u16_at = |i: usize| u16::from_le_bytes([bytes[i], bytes[i + 1]]) as usize;
    let u32_at = |i: usize| u32::from_le_bytes(bytes[i..i + 4].try_into().unwrap()) as usize;
    let mut out = Vec::new();
    let mut at = 0;
    while u32_at(at) == 0x0403_4b50 {
        let method = u16_at(at + 8);
        let size = u32_at(at + 18);
        let name_len = u16_at(at + 26);
        let extra = u16_at(at + 28);
        let name = String::from_utf8(bytes[at + 30..at + 30 + name_len].to_vec()).unwrap();
        let start = at + 30 + name_len + extra;
        let data = &bytes[start..start + size];
        let raw = match method {
            8 => miniz_oxide::inflate::decompress_to_vec(data).unwrap(),
            _ => data.to_vec(),
        };
        out.push((name, String::from_utf8(raw).unwrap()));
        at = start + size;
    }
    out
}

fn options() -> DocxOptions<'static> {
    DocxOptions {
        default_font: "Noto Sans",
        default_size: 11.0,
        page: PageGeometry::letter(),
        title: None,
    }
}

#[test]
fn footnotes_become_word_footnotes() {
    let d = Document::with_replica_id(1).unwrap();
    d.insert(0, "First claim. Second claim.").unwrap();
    // Inserted out of order: Word ids follow the references' order, as the editor numbers.
    let second = d.insert_footnote_at(&d.outline(), 26).unwrap();
    let first = d.insert_footnote_at(&d.outline(), 12).unwrap();
    let o = d.outline();
    let start = |id: &str| o.slots[o.footnote(id).unwrap().slots.start].flat;
    let (a, b) = (start(&first), start(&second));
    // Later note first, so the earlier one's position still holds.
    d.insert_at(&o, b, "See the source & more.").unwrap();
    d.insert_at(&o, a, "Ibid.\nSecond paragraph.").unwrap();
    let o = d.outline();
    let s = o.slots[o.footnote(&second).unwrap().slots.start].flat;
    d.format_at(
        &o,
        s + 4,
        s + 10,
        &FormatChange::Link(Some("https://example.org/".into())),
    )
    .unwrap();

    let files = parts(&docx(&d, &options()).unwrap());
    let get = |n: &str| files.iter().find(|(f, _)| f == n).map(|(_, s)| s.clone());
    let document = get("word/document.xml").unwrap();
    let notes = get("word/footnotes.xml").unwrap();

    // References in the text, in order, and no placeholder characters left as text.
    let r1 = document.find(r#"<w:footnoteReference w:id="1"/>"#).unwrap();
    let r2 = document.find(r#"<w:footnoteReference w:id="2"/>"#).unwrap();
    assert!(r1 < r2);
    assert!(document.contains(r#"<w:rStyle w:val="FootnoteReference"/><"#));
    assert!(!document.contains(IMAGE_PLACEHOLDER));
    assert!(!notes.contains(IMAGE_PLACEHOLDER));
    // The note text is not in the body.
    assert!(!document.contains("Ibid."));

    // Separators, then note 1 (two paragraphs) and note 2 with its link.
    assert!(notes.contains(r#"<w:footnote w:type="separator" w:id="-1">"#));
    assert!(notes.contains(r#"<w:footnote w:type="continuationSeparator" w:id="0">"#));
    let n1 = notes.find(r#"<w:footnote w:id="1">"#).unwrap();
    let n2 = notes.find(r#"<w:footnote w:id="2">"#).unwrap();
    assert!(n1 < n2);
    let note1 = &notes[n1..n2];
    assert!(note1.contains("Ibid.") && note1.contains("Second paragraph."));
    assert_eq!(note1.matches("<w:footnoteRef/>").count(), 1);
    assert_eq!(
        note1.matches(r#"<w:pStyle w:val="FootnoteText"/>"#).count(),
        2,
        "{note1}"
    );
    let note2 = &notes[n2..];
    assert!(note2.contains(">the so<") && note2.contains("urce &amp; more."));
    assert!(note2.contains(r#"<w:hyperlink r:id="rIdLink1""#));

    // Styles, content type and relationships.
    let styles = get("word/styles.xml").unwrap();
    assert!(styles.contains(r#"w:styleId="FootnoteText""#));
    assert!(styles.contains(r#"w:styleId="FootnoteReference""#));
    assert!(get("[Content_Types].xml")
        .unwrap()
        .contains(r#"PartName="/word/footnotes.xml""#));
    assert!(get("word/_rels/document.xml.rels")
        .unwrap()
        .contains(r#"Target="footnotes.xml""#));
    let note_rels = get("word/_rels/footnotes.xml.rels").unwrap();
    assert!(note_rels.contains(r#"Id="rIdLink1""#));
    assert!(note_rels.contains("https://example.org/"));
}

#[test]
fn no_footnotes_no_footnotes_part() {
    let d = Document::with_replica_id(1).unwrap();
    d.insert(0, "Plain.").unwrap();
    let files = parts(&docx(&d, &options()).unwrap());
    assert!(files.iter().all(|(f, _)| f != "word/footnotes.xml"));
    let types = &files
        .iter()
        .find(|(f, _)| f == "[Content_Types].xml")
        .unwrap()
        .1;
    assert!(!types.contains("footnotes"));
}
