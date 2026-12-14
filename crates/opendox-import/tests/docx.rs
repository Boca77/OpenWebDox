//! .docx import: what our own export writes comes back the same, and Word's ways of saying
//! things (styles, numbering, fields, tracked changes) end up as what they look like.
#![allow(clippy::unwrap_used)] // test helpers, not only #[test] fns

use opendox_export::{docx as export, DocxOptions as ExportOptions};
use opendox_import::{docx, DocxOptions, ImportError, Imported, Warning};
use opendox_layout::PageGeometry;
use opendox_model::*;

const OPTIONS: DocxOptions = DocxOptions {
    default_font: "Noto Sans, Noto Sans Arabic",
    default_size: 11.0,
};

const NS: &str = r#"xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape" xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml" xmlns:w15="http://schemas.microsoft.com/office/word/2012/wordml" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math""#;

/// A ZIP with stored entries. The reader doesn't look at checksums.
fn zip(files: &[(&str, &[u8])]) -> Vec<u8> {
    let mut out = Vec::new();
    let mut directory = Vec::new();
    for (name, data) in files {
        let at = out.len() as u32;
        let size = data.len() as u32;
        let name_len = name.len() as u16;
        let mut common = Vec::new();
        common.extend(20u16.to_le_bytes());
        common.extend([0; 8]); // flags, method, time, date
        common.extend([0; 4]); // checksum
        common.extend(size.to_le_bytes());
        common.extend(size.to_le_bytes());
        common.extend(name_len.to_le_bytes());
        common.extend([0; 2]); // extra
        out.extend(b"PK\x03\x04");
        out.extend(&common);
        out.extend(name.as_bytes());
        out.extend(*data);
        directory.extend(b"PK\x01\x02");
        directory.extend(20u16.to_le_bytes());
        directory.extend(&common);
        directory.extend([0; 10]); // comment, disk, attributes
        directory.extend(at.to_le_bytes());
        directory.extend(name.as_bytes());
    }
    let at = out.len() as u32;
    let n = files.len() as u16;
    out.extend(&directory);
    out.extend(b"PK\x05\x06\0\0\0\0");
    out.extend(n.to_le_bytes());
    out.extend(n.to_le_bytes());
    out.extend((directory.len() as u32).to_le_bytes());
    out.extend(at.to_le_bytes());
    out.extend([0; 2]);
    out
}

/// A document from its body and other parts, given as `(relationship, content)` without the
/// root element's namespaces.
fn file(body: &str, parts: &[(&str, &str)], pictures: &[(&str, &[u8])]) -> Vec<u8> {
    let mut files: Vec<(String, Vec<u8>)> = vec![
        (
            "_rels/.rels".into(),
            br#"<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>"#.to_vec(),
        ),
        (
            "word/document.xml".into(),
            format!("<w:document {NS}><w:body>{body}</w:body></w:document>").into_bytes(),
        ),
    ];
    let mut rels = String::from(
        r#"<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="web" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://example.com/" TargetMode="External"/><Relationship Id="bad" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="javascript:alert(1)" TargetMode="External"/><Relationship Id="linked" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="https://example.com/a.png" TargetMode="External"/>"#,
    );
    for (n, (kind, xml)) in parts.iter().enumerate() {
        let root = match *kind {
            "header" => "hdr",
            "footer" => "ftr",
            "commentsExtended" => "commentsEx",
            k => k,
        };
        files.push((
            format!("word/{kind}{n}.xml"),
            format!("<w:{root} {NS}>{xml}</w:{root}>").into_bytes(),
        ));
        rels.push_str(&format!(
            r#"<Relationship Id="{kind}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/{kind}" Target="{kind}{n}.xml"/>"#
        ));
    }
    for (name, data) in pictures {
        files.push((format!("word/media/{name}"), data.to_vec()));
        rels.push_str(&format!(
            r#"<Relationship Id="{name}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/{name}"/>"#
        ));
    }
    rels.push_str("</Relationships>");
    files.push(("word/_rels/document.xml.rels".into(), rels.into_bytes()));
    let files: Vec<(&str, &[u8])> = files
        .iter()
        .map(|(n, d)| (n.as_str(), d.as_slice()))
        .collect();
    zip(&files)
}

fn read(body: &str, parts: &[(&str, &str)]) -> Imported {
    docx(&file(body, parts, &[]), &OPTIONS).unwrap()
}

fn paragraphs(i: &Imported) -> Vec<&ContentParagraph> {
    i.content
        .blocks
        .iter()
        .map(|b| match b {
            ContentBlock::Paragraph(p) => p,
            ContentBlock::Table(_) => panic!("a table"),
        })
        .collect()
}

fn texts(i: &Imported) -> Vec<&str> {
    paragraphs(i).iter().map(|p| p.text.as_str()).collect()
}

/// The size Word itself writes as the default: 11pt, the editor's.
const STYLES: &str = r#"<w:docDefaults><w:rPrDefault><w:rPr><w:sz w:val="22"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="259" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="a"><w:name w:val="Normal"/></w:style>
<w:style w:type="paragraph" w:styleId="1"><w:name w:val="heading 1"/><w:basedOn w:val="a"/><w:pPr><w:spacing w:before="240" w:after="0"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:color w:val="2F5496"/><w:sz w:val="32"/></w:rPr></w:style>
<w:style w:type="paragraph" w:customStyle="1" w:styleId="Chapter"><w:name w:val="Chapter"/><w:basedOn w:val="1"/><w:rPr><w:i/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="TOC"><w:name w:val="TOC Heading"/><w:basedOn w:val="1"/><w:pPr><w:outlineLvl w:val="9"/></w:pPr></w:style>
<w:style w:type="paragraph" w:styleId="List"><w:name w:val="List Paragraph"/><w:basedOn w:val="a"/><w:pPr><w:ind w:left="720"/><w:contextualSpacing/></w:pPr></w:style>
<w:style w:type="character" w:styleId="Strong"><w:name w:val="Strong"/><w:rPr><w:b/></w:rPr></w:style>
<w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:rPr><w:color w:val="123456" w:themeColor="hyperlink"/><w:u w:val="single"/></w:rPr></w:style>
<w:style w:type="table" w:styleId="Grid"><w:name w:val="Table Grid"/><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:tblPr><w:tblBorders><w:top w:val="single"/></w:tblBorders></w:tblPr></w:style>"#;

fn png() -> Vec<u8> {
    let mut b = b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR".to_vec();
    b.extend([0, 0, 0, 40, 0, 0, 0, 20]);
    b
}

fn format(f: impl FnOnce(&mut CharFormat)) -> CharFormat {
    let mut out = CharFormat::default();
    f(&mut out);
    out
}

#[test]
fn what_we_export_comes_back_the_same() {
    let run = |range, f: CharFormat| FormatRun { range, format: f };
    let plain = |text: &str| ContentParagraph {
        text: text.into(),
        ..Default::default()
    };
    let styled = |text: &str, f: ParagraphFormat| ContentParagraph {
        format: f,
        ..plain(text)
    };
    let d = ParagraphFormat::default();
    let item = |text: &str, kind, level, id, checked| {
        styled(
            text,
            ParagraphFormat {
                list: Some(ListFormat {
                    kind,
                    level,
                    id,
                    checked,
                }),
                ..d
            },
        )
    };
    let image = ImageProps {
        width: 120.0,
        height: 60.0,
        rotation: 30.0,
        wrap: Wrap::Wrap,
        x: 40.0,
        y: 12.0,
        recolor: Recolor::Grayscale,
        brightness: 20.0,
        contrast: -10.0,
        transparency: 25.0,
        alt: "A \"cat\" & dog".into(),
    };
    let data = ImageData {
        bytes: png(),
        mime: "image/png".into(),
        px_width: 40,
        px_height: 20,
    };
    let everything = "bold italic 18pt font under strike colour mark H2O link end";
    let at = |s: &str| {
        let a = everything.find(s).unwrap();
        a..a + s.len()
    };
    let content = Content {
        blocks: vec![
            ContentBlock::Paragraph(styled(
                "Наслов",
                ParagraphFormat {
                    style: StyleName::Title,
                    align: Align::Center,
                    ..d
                },
            )),
            ContentBlock::Paragraph(styled(
                "Grey heading",
                ParagraphFormat {
                    style: StyleName::Heading(4),
                    ..d
                },
            )),
            ContentBlock::Paragraph(ContentParagraph {
                runs: vec![
                    run(at("bold"), format(|f| f.bold = true)),
                    run(at("italic"), format(|f| f.italic = true)),
                    run(at("18pt"), format(|f| f.size = Some(18.0))),
                    run(at("font"), format(|f| f.font = Some("Noto Serif".into()))),
                    run(at("under"), format(|f| f.underline = true)),
                    run(at("strike"), format(|f| f.strike = true)),
                    run(at("colour"), format(|f| f.color = Some("#cc3300".into()))),
                    run(at("mark"), format(|f| f.highlight = Some("#ffee88".into()))),
                    run(at("2"), format(|f| f.script = Script::Sub)),
                    run(
                        at("link"),
                        format(|f| f.link = Some("https://example.com/?a=1&b=2".into())),
                    ),
                ],
                ..plain(everything)
            }),
            ContentBlock::Paragraph(styled(
                "Spaced\tand indented",
                ParagraphFormat {
                    align: Align::Justify,
                    line_spacing: 1.5,
                    space_before: 6.0,
                    space_after: 12.0,
                    indent_start: 36.0,
                    indent_end: 18.0,
                    indent_first: -18.0,
                    page_break_before: true,
                    ..d
                },
            )),
            ContentBlock::Paragraph(item("one", ListKind::Number, 0, 1, false)),
            ContentBlock::Paragraph(item("one a", ListKind::Number, 1, 1, false)),
            ContentBlock::Paragraph(item("again one", ListKind::Number, 0, 2, false)),
            ContentBlock::Paragraph(item("dot", ListKind::Bullet, 2, 3, false)),
            ContentBlock::Paragraph(item("to do", ListKind::Check, 0, 4, false)),
            ContentBlock::Paragraph(item("done", ListKind::Check, 0, 4, true)),
            ContentBlock::Table(vec![
                vec![vec![plain("a"), plain("b")], vec![plain("عربي")]],
                vec![
                    vec![plain("")],
                    vec![item("x", ListKind::Bullet, 0, 5, false)],
                ],
            ]),
            ContentBlock::Paragraph(ContentParagraph {
                objects: vec![
                    (0, ContentObject::Image(Box::new(data), image)),
                    (
                        9,
                        ContentObject::Footnote(vec![
                            ContentParagraph {
                                runs: vec![run(0..3, format(|f| f.bold = true))],
                                ..plain("See this.")
                            },
                            plain("And this."),
                        ]),
                    ),
                ],
                comments: vec![
                    CommentEnd {
                        comment: 0,
                        offset: 2,
                        start: true,
                    },
                    CommentEnd {
                        comment: 0,
                        offset: 6,
                        start: false,
                    },
                ],
                ..plain("\u{FFFC} picture\u{FFFC} <&>")
            }),
        ],
        header: Some(vec![plain("Head")]),
        footer: Some(vec![ContentParagraph {
            runs: vec![run(5..6, format(|f| f.bold = true))],
            objects: vec![
                (5, ContentObject::Field(FieldKind::PageNumber)),
                (10, ContentObject::Field(FieldKind::PageCount)),
            ],
            ..plain("Page \u{FFFC} of \u{FFFC}")
        }]),
        page: Some(PageSetup {
            width: 500.0,
            height: 700.0,
            margin_left: 50.0,
            ..Default::default()
        }),
        comments: vec![ContentComment {
            author: "Ana".into(),
            text: "Why?".into(),
            created: 1_792_935_900_000.0,
            ..Default::default()
        }],
    };
    let doc = Document::new();
    doc.replace_content(&content).unwrap();
    let p = doc.page_setup();
    let bytes = export(
        &doc,
        &ExportOptions {
            default_font: OPTIONS.default_font,
            default_size: 11.0,
            page: PageGeometry {
                width: p.width,
                height: p.height,
                margin_top: p.margin_top,
                margin_right: p.margin_right,
                margin_bottom: p.margin_bottom,
                margin_left: p.margin_left,
                header_distance: 36.0,
                footer_distance: 36.0,
            },
            title: None,
        },
    )
    .unwrap();
    let back = docx(&bytes, &OPTIONS).unwrap();
    assert_eq!(back.warnings, []);
    // List ids are the document's own: the same lists, under other numbers.
    let mut ids: Vec<u64> = Vec::new();
    let mut back = back.content;
    let mut renumber = |p: &mut ContentParagraph| {
        if let Some(l) = &mut p.format.list {
            let n = ids.iter().position(|i| *i == l.id).unwrap_or_else(|| {
                ids.push(l.id);
                ids.len() - 1
            });
            l.id = n as u64 + 1;
        }
    };
    for b in &mut back.blocks {
        match b {
            ContentBlock::Paragraph(p) => renumber(p),
            ContentBlock::Table(t) => t.iter_mut().flatten().flatten().for_each(&mut renumber),
        }
    }
    // A picture's offsets go through whole EMU.
    for b in &mut back.blocks {
        let ContentBlock::Paragraph(p) = b else {
            continue;
        };
        for (_, o) in &mut p.objects {
            if let ContentObject::Image(_, i) = o {
                (i.x, i.y) = (i.x.round(), i.y.round());
            }
        }
    }
    assert_eq!(back.blocks.len(), content.blocks.len());
    for (a, b) in back.blocks.iter().zip(&content.blocks) {
        assert_eq!(a, b);
    }
    assert_eq!(back, content);
}

#[test]
fn styles_become_what_they_look_like() {
    let i = read(
        r#"<w:p><w:pPr><w:pStyle w:val="1"/></w:pPr><w:r><w:t>One</w:t></w:r><w:r><w:rPr><w:rStyle w:val="Strong"/></w:rPr><w:t>toggled</w:t></w:r></w:p>
        <w:p><w:pPr><w:pStyle w:val="Chapter"/></w:pPr><w:r><w:t>Two</w:t></w:r></w:p>
        <w:p><w:pPr><w:pStyle w:val="TOC"/></w:pPr><w:r><w:t>Three</w:t></w:r></w:p>
        <w:p><w:r><w:t xml:space="preserve">Plain </w:t></w:r><w:r><w:rPr><w:b/><w:b w:val="0"/></w:rPr><w:t>x</w:t></w:r><w:r><w:rPr><w:rStyle w:val="Strong"/></w:rPr><w:t>strong</w:t></w:r></w:p>"#,
        &[("styles", STYLES)],
    );
    let p = paragraphs(&i);
    assert_eq!(p[0].format.style, StyleName::Heading(1));
    // The editor's heading has 20pt before and 6pt after; Word's 12pt and nothing.
    assert_eq!(p[0].format.space_before, 12.0);
    assert_eq!(p[0].format.space_after, 0.01);
    assert_eq!(p[0].format.line_spacing, 1.079);
    let look = format(|f| {
        f.bold = true;
        f.color = Some("#2f5496".into());
        f.size = Some(16.0);
    });
    assert_eq!(p[0].runs[0].format, look);
    // A bold character style in a bold paragraph turns bold off.
    assert!(!p[0].runs[1].format.bold);
    assert_eq!(p[1].format.style, StyleName::Heading(1));
    assert!(p[1].runs[0].format.italic);
    // Looks like a heading, but says it isn't one.
    assert_eq!(p[2].format.style, StyleName::Normal);
    assert_eq!(p[2].runs[0].format, look);
    assert_eq!(p[3].format.space_after, 8.0);
    assert_eq!(p[3].runs.last().unwrap().format, format(|f| f.bold = true));
    assert_eq!(i.warnings, []);
}

#[test]
fn lists() {
    let numbering = r#"<w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/><w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr></w:lvl><w:lvl w:ilvl="1"><w:start w:val="1"/><w:numFmt w:val="lowerLetter"/><w:lvlText w:val="%2."/><w:pPr><w:ind w:left="1440" w:hanging="360"/></w:pPr></w:lvl></w:abstractNum>
    <w:abstractNum w:abstractNumId="1"><w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/><w:lvlText w:val="&#xF0B7;"/><w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr><w:rPr><w:rFonts w:ascii="Symbol"/></w:rPr></w:lvl></w:abstractNum>
    <w:abstractNum w:abstractNumId="2"><w:lvl w:ilvl="0"><w:numFmt w:val="upperRoman"/><w:lvlText w:val="%1)"/></w:lvl></w:abstractNum>
    <w:abstractNum w:abstractNumId="3"><w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/><w:lvlText w:val="&#xF0A8;"/><w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr><w:rPr><w:rFonts w:ascii="Wingdings"/></w:rPr></w:lvl></w:abstractNum>
    <w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num>
    <w:num w:numId="3"><w:abstractNumId w:val="0"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride></w:num>
    <w:num w:numId="4"><w:abstractNumId w:val="2"/></w:num><w:num w:numId="5"><w:abstractNumId w:val="3"/></w:num>"#;
    let p = |num: u32, level: u32, text: &str| {
        format!(
            r#"<w:p><w:pPr><w:pStyle w:val="List"/><w:numPr><w:ilvl w:val="{level}"/><w:numId w:val="{num}"/></w:numPr></w:pPr><w:r><w:t>{text}</w:t></w:r></w:p>"#
        )
    };
    let body = [
        p(1, 0, "one"),
        p(1, 1, "a"),
        p(3, 0, "restarted"),
        p(2, 0, "dot"),
        p(5, 0, "box"),
        p(0, 0, "not a list"),
    ]
    .concat();
    let i = read(&body, &[("styles", STYLES), ("numbering", numbering)]);
    let ps = paragraphs(&i);
    let l = |n: usize| ps[n].format.list.unwrap();
    assert_eq!((l(0).kind, l(0).level), (ListKind::Number, 0));
    assert_eq!((l(1).kind, l(1).level), (ListKind::Number, 1));
    assert_eq!(l(0).id, l(1).id);
    assert_ne!(l(0).id, l(2).id);
    assert_eq!(l(3).kind, ListKind::Bullet);
    assert_eq!((l(4).kind, l(4).checked), (ListKind::Check, false));
    assert_eq!(ps[5].format.list, None);
    // Word's usual indents are the editor's: nothing of the paragraph's own.
    for p in &ps[..5] {
        assert_eq!(
            (p.format.indent_start, p.format.indent_first),
            (0.0, 0.0),
            "{}",
            p.text
        );
    }
    assert_eq!(ps[5].format.indent_start, 36.0);
    // Neighbours of one style with "no space between": all but the last.
    assert_eq!(ps[0].format.space_after, 0.0);
    assert_eq!(ps[5].format.space_after, 8.0);
    assert_eq!(i.warnings, []);

    let i = read(&p(4, 0, "IV)"), &[("numbering", numbering)]);
    assert_eq!(i.warnings, [Warning::Numbering]);
}

#[test]
fn breaks_start_paragraphs() {
    let page = r#"<w:r><w:br w:type="page"/></w:r>"#;
    let t = |s: &str| format!("<w:r><w:t>{s}</w:t></w:r>");
    let body = format!(
        "<w:p>{}<w:r><w:br/></w:r>{}</w:p><w:p>{page}</w:p><w:p>{}</w:p><w:p>{}{page}{}</w:p><w:p>{page}{}</w:p><w:p>{page}</w:p><w:p>{page}</w:p><w:p>{}</w:p>",
        t("a"), t("b"), t("c"), t("d"), t("e"), t("f"), t("g")
    );
    let i = read(&body, &[("styles", STYLES)]);
    let got: Vec<(&str, bool, f32)> = paragraphs(&i)
        .iter()
        .map(|p| {
            (
                p.text.as_str(),
                p.format.page_break_before,
                p.format.space_after,
            )
        })
        .collect();
    assert_eq!(
        got,
        [
            // A line break: no space between the halves.
            ("a", false, 0.0),
            ("b", false, 8.0),
            // A break on its own line leaves no empty paragraph.
            ("c", true, 8.0),
            ("d", false, 0.0),
            ("e", true, 8.0),
            ("f", true, 8.0),
            // Two in a row leave an empty page.
            ("", true, 8.0),
            ("g", true, 8.0),
        ]
    );
    assert_eq!(i.warnings, []);
}

#[test]
fn sections_and_headers() {
    let sect = |extra: &str, w: u32| {
        format!(
            r#"<w:sectPr>{extra}<w:pgSz w:w="{w}" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="-1440" w:left="1440" w:gutter="200"/></w:sectPr>"#
        )
    };
    let refs = r#"<w:headerReference w:type="default" r:id="header"/><w:headerReference w:type="first" r:id="footer"/>"#;
    let p = |t: &str, pr: &str| format!("<w:p><w:pPr>{pr}</w:pPr><w:r><w:t>{t}</w:t></w:r></w:p>");
    let body = [
        p("cover", &sect(refs, 15840)),
        p("one", ""),
        p("two", &sect("", 12240)),
        p("three", ""),
        sect(r#"<w:type w:val="continuous"/><w:titlePg/>"#, 12240),
    ]
    .concat();
    let i = read(
        &body,
        &[
            ("header", "<w:p><w:r><w:t>Head</w:t></w:r></w:p>"),
            ("footer", "<w:p/>"),
        ],
    );
    let breaks: Vec<bool> = paragraphs(&i)
        .iter()
        .map(|p| p.format.page_break_before)
        .collect();
    assert_eq!(breaks, [false, true, false, false]);
    // The longest section's page, and the header it has from the one before.
    let page = i.content.page.unwrap();
    assert_eq!((page.width, page.margin_left), (612.0, 82.0));
    assert_eq!(page.margin_bottom, 72.0);
    assert_eq!(i.content.header.as_ref().unwrap()[0].text, "Head");
    assert_eq!(i.content.footer, None);
    assert_eq!(i.warnings, [Warning::Sections, Warning::HeaderVariants]);
}

#[test]
fn links_and_fields() {
    let field = |instr: &str, shows: &str| {
        format!(
            r#"<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> {instr} </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>{shows}</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>"#
        )
    };
    let body = format!(
        r#"<w:p><w:hyperlink r:id="web"><w:r><w:rPr><w:rStyle w:val="Hyperlink"/></w:rPr><w:t>web</w:t></w:r></w:hyperlink><w:hyperlink r:id="bad"><w:r><w:t>bad</w:t></w:r></w:hyperlink><w:hyperlink w:anchor="top"><w:r><w:t>inside</w:t></w:r></w:hyperlink></w:p><w:p>{}{}{}</w:p><w:sectPr><w:footerReference r:id="footer"/></w:sectPr>"#,
        field(r#"HYPERLINK "https://example.org/a b""#, "field"),
        field("DATE", "today"),
        field("PAGE", "7"),
    );
    let footer = format!(
        "<w:p>{}<w:r><w:t>/</w:t></w:r>{}</w:p>",
        field("PAGE", "1"),
        r#"<w:fldSimple w:instr=" NUMPAGES \* MERGEFORMAT "><w:r><w:rPr><w:b/></w:rPr><w:t>9</w:t></w:r></w:fldSimple>"#
    );
    let i = read(&body, &[("styles", STYLES), ("footer", &footer)]);
    let p = paragraphs(&i);
    assert_eq!(p[0].text, "webbadinside");
    // The link's usual look isn't a format of its own; a script isn't a link.
    assert_eq!(p[0].runs.len(), 1);
    assert_eq!(
        p[0].runs[0].format,
        format(|f| f.link = Some("https://example.com/".into()))
    );
    assert_eq!(p[1].text, "fieldtoday7");
    assert_eq!(
        p[1].runs[0].format.link.as_deref(),
        Some("https://example.org/a b")
    );
    let f = &i.content.footer.as_ref().unwrap()[0];
    assert_eq!(f.text, "\u{FFFC}/\u{FFFC}");
    assert_eq!(f.objects[0].1, ContentObject::Field(FieldKind::PageNumber));
    assert_eq!(f.objects[1].1, ContentObject::Field(FieldKind::PageCount));
    assert!(f.runs[0].format.bold && f.runs[0].range == (2..3));
}

#[test]
fn tracked_changes_are_accepted() {
    let i = read(
        r#"<w:p><w:r><w:t>keep</w:t></w:r><w:del><w:r><w:delText>gone</w:delText></w:r></w:del><w:ins><w:r><w:t>new</w:t></w:r></w:ins></w:p>
        <w:p><w:pPr><w:rPr><w:del/></w:rPr></w:pPr><w:r><w:t>joined </w:t></w:r></w:p>
        <w:p><w:r><w:t xml:space="preserve"> up</w:t></w:r></w:p>
        <w:p><w:pPr><w:rPr><w:del/></w:rPr></w:pPr><w:del><w:r><w:delText>all of it</w:delText></w:r></w:del></w:p>"#,
        &[],
    );
    assert_eq!(texts(&i), ["keepnew", "joined up"]);
    assert_eq!(i.warnings, [Warning::TrackedChanges]);
}

#[test]
fn tables_are_filled_out() {
    let i = docx(
        &file(
            r#"<w:p><w:r><w:br w:type="page"/></w:r></w:p><w:tbl><w:tblPr><w:tblStyle w:val="Grid"/></w:tblPr>
            <w:tr><w:tc><w:tcPr><w:gridSpan w:val="2"/></w:tcPr><w:p><w:r><w:t>wide</w:t></w:r></w:p></w:tc></w:tr>
            <w:sdt><w:sdtContent><w:tr><w:tc><w:tcPr><w:vMerge w:val="restart"/></w:tcPr><w:p><w:r><w:t>tall</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>x</w:t></w:r></w:p></w:tc></w:tr></w:sdtContent></w:sdt>
            <w:tr><w:trPr><w:gridBefore w:val="0"/></w:trPr><w:tc><w:tcPr><w:vMerge/></w:tcPr><w:p/></w:tc><w:tc><w:tbl><w:tr><w:tc><w:p><w:r><w:t>inner 1</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>inner 2</w:t></w:r></w:p></w:tc></w:tr></w:tbl><w:p/></w:tc></w:tr>
            </w:tbl>"#,
            &[("styles", STYLES)],
            &[],
        ),
        &OPTIONS,
    )
    .unwrap();
    // A table can't start a page by itself.
    let ContentBlock::Paragraph(p) = &i.content.blocks[0] else {
        panic!()
    };
    assert!(p.format.page_break_before);
    let ContentBlock::Table(rows) = &i.content.blocks[1] else {
        panic!()
    };
    let got: Vec<Vec<Vec<&str>>> = rows
        .iter()
        .map(|r| {
            r.iter()
                .map(|c| c.iter().map(|p| p.text.as_str()).collect())
                .collect()
        })
        .collect();
    assert_eq!(
        got,
        [
            vec![vec!["wide"], vec![]],
            vec![vec!["tall"], vec!["x"]],
            vec![vec![], vec!["inner 1", "inner 2", ""]]
        ]
    );
    // The table style's spacing, not the document's.
    assert_eq!(rows[0][0][0].format, ParagraphFormat::default());
    assert_eq!(i.warnings, [Warning::MergedCells, Warning::NestedTables]);
}

#[test]
fn white_text_on_a_colour_stays_readable() {
    let i = read(
        r#"<w:tbl><w:tblPr><w:tblBorders><w:top w:val="single"/></w:tblBorders></w:tblPr><w:tr><w:tc><w:tcPr><w:shd w:val="clear" w:fill="1F3864"/></w:tcPr><w:p><w:r><w:rPr><w:color w:val="FFFFFF"/></w:rPr><w:t>White</w:t></w:r></w:p></w:tc></w:tr></w:tbl>"#,
        &[("styles", STYLES)],
    );
    let ContentBlock::Table(t) = &i.content.blocks[0] else {
        panic!()
    };
    assert_eq!(t[0][0][0].runs, []);
    assert_eq!(i.warnings, [Warning::Shading]);
}

#[test]
fn pictures() {
    let pic = |id: &str, extra: &str| {
        format!(
            r#"<a:graphic><a:graphicData><pic:pic><pic:blipFill><a:blip r:embed="{id}"/>{extra}</pic:blipFill><pic:spPr/></pic:pic></a:graphicData></a:graphic>"#
        )
    };
    let inline = |id: &str, extra: &str| {
        format!(
            r#"<w:r><w:drawing><wp:inline><wp:extent cx="1270000" cy="635000"/><wp:docPr id="1" descr="Alt"/>{}</wp:inline></w:drawing></w:r>"#,
            pic(id, extra)
        )
    };
    let centred = format!(
        r#"<w:r><w:drawing><wp:anchor behindDoc="1"><wp:positionH relativeFrom="column"><wp:align>center</wp:align></wp:positionH><wp:positionV relativeFrom="page"><wp:posOffset>12700</wp:posOffset></wp:positionV><wp:extent cx="1270000" cy="635000"/><wp:wrapNone/>{}</wp:anchor></w:drawing></w:r>"#,
        pic("a.png", "")
    );
    let old = r#"<w:r><w:pict><v:shape style="width:30pt;height:1in" alt="Old"><v:imagedata r:id="a.png"/></v:shape></w:pict></w:r>"#;
    let body = format!(
        "<w:p>{}{centred}{old}{}{}{}</w:p>",
        inline("a.png", ""),
        inline("b.emf", ""),
        inline("linked", ""),
        inline("a.png", r#"<a:srcRect t="50000"/>"#),
    );
    let i = docx(
        &file(
            &body,
            &[("styles", STYLES)],
            &[("a.png", &png()), ("b.emf", b"not a picture we know")],
        ),
        &OPTIONS,
    )
    .unwrap();
    let images: Vec<&ImageProps> = paragraphs(&i)[0]
        .objects
        .iter()
        .map(|(_, o)| match o {
            ContentObject::Image(_, p) => p,
            o => panic!("{o:?}"),
        })
        .collect();
    assert_eq!(images.len(), 4);
    let d = ImageProps::default();
    assert_eq!(
        *images[0],
        ImageProps {
            width: 100.0,
            height: 50.0,
            alt: "Alt".into(),
            ..d.clone()
        }
    );
    assert_eq!((images[1].wrap, images[1].x), (Wrap::Behind, 184.0));
    assert_eq!((images[2].width, images[2].height), (30.0, 72.0));
    assert_eq!(images[2].alt, "Old");
    // Cropped in half: the whole picture, in its own proportions.
    assert_eq!((images[3].width, images[3].height), (100.0, 50.0));
    assert_eq!(i.warnings, [Warning::Pictures, Warning::PicturePlacement]);
}

#[test]
fn what_has_no_place_keeps_its_text() {
    let text_box = r#"<w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:drawing><wp:anchor><a:graphic><a:graphicData><wps:wsp><wps:txbx><w:txbxContent><w:p><w:r><w:t>In a box</w:t></w:r></w:p></w:txbxContent></wps:txbx></wps:wsp></a:graphicData></a:graphic></wp:anchor></w:drawing></mc:Choice><mc:Fallback><w:pict><v:textbox><w:txbxContent><w:p><w:r><w:t>In a box</w:t></w:r></w:p></w:txbxContent></v:textbox></w:pict></mc:Fallback></mc:AlternateContent></w:r>"#;
    let body = format!(
        r#"<w:p><w:r><w:t>Before</w:t></w:r>{text_box}</w:p>
        <w:p><m:oMath><m:r><m:t>x=1</m:t></m:r></m:oMath><w:r><w:sym w:font="Wingdings" w:char="F0E0"/><w:t>&#xF041;</w:t><w:noBreakHyphen/></w:r></w:p>
        <w:p><w:r><w:rPr><w:vanish/></w:rPr><w:t>secret</w:t></w:r><w:r><w:rPr><w:smallCaps/></w:rPr><w:t>Caps</w:t></w:r></w:p>
        <w:p><w:pPr><w:tabs><w:tab w:val="right" w:pos="9000"/></w:tabs><w:spacing w:line="480" w:lineRule="exact"/></w:pPr><w:r><w:t>a</w:t><w:tab/><w:t>b</w:t></w:r></w:p>
        <w:p><w:r><w:t>Note</w:t><w:endnoteReference w:id="2"/></w:r></w:p>"#
    );
    let i = read(
        &body,
        &[
            ("styles", STYLES),
            (
                "endnotes",
                r#"<w:endnote w:type="separator" w:id="0"><w:p/></w:endnote><w:endnote w:id="2"><w:p><w:r><w:endnoteRef/></w:r><w:r><w:t xml:space="preserve"> The note</w:t></w:r></w:p></w:endnote>"#,
            ),
        ],
    );
    assert_eq!(
        texts(&i),
        [
            "Before",
            "In a box",
            "x=1→A\u{2011}",
            "Caps",
            "a\tb",
            "Note\u{FFFC}"
        ]
    );
    let p = paragraphs(&i);
    // 24pt lines of 11pt text.
    assert!((p[4].format.line_spacing - 1.818).abs() < 0.01);
    let ContentObject::Footnote(note) = &p[5].objects[0].1 else {
        panic!()
    };
    assert_eq!(note[0].text, "The note");
    assert_eq!(
        i.warnings,
        [
            Warning::HiddenText,
            Warning::Equations,
            Warning::TextBoxes,
            Warning::LineHeights,
            Warning::TabStops,
            Warning::TextEffects,
            Warning::Endnotes,
        ]
    );
}

#[test]
fn comments_and_replies() {
    let comment = |id: u32, para: &str, text: &str| {
        format!(
            r#"<w:comment w:id="{id}" w:author="Ana" w:date="1970-01-01T00:00:01Z"><w:p w14:paraId="{para}"><w:r><w:t>{text}</w:t></w:r></w:p></w:comment>"#
        )
    };
    let comments = [
        comment(0, "AA", "First"),
        comment(1, "BB", "Reply"),
        comment(2, "CC", "No range"),
        comment(3, "DD", "Across"),
    ]
    .concat();
    let extended = r#"<w15:commentEx w15:paraId="AA" w15:done="1"/><w15:commentEx w15:paraId="BB" w15:paraIdParent="AA" w15:done="0"/>"#;
    let i = read(
        r#"<w:p><w:commentRangeStart w:id="0"/><w:commentRangeStart w:id="1"/><w:r><w:t>text</w:t></w:r><w:commentRangeEnd w:id="0"/><w:commentRangeEnd w:id="1"/><w:r><w:commentReference w:id="0"/></w:r><w:r><w:t>more</w:t><w:commentReference w:id="2"/></w:r></w:p>
        <w:commentRangeStart w:id="3"/><w:p><w:r><w:t>one</w:t></w:r></w:p><w:p><w:r><w:t>two</w:t></w:r></w:p><w:commentRangeEnd w:id="3"/>"#,
        &[("comments", &comments), ("commentsExtended", extended)],
    );
    let doc = Document::new();
    doc.replace_content(&i.content).unwrap();
    let o = doc.outline();
    let got: Vec<(String, String, bool, usize)> = doc
        .comments(&o)
        .into_iter()
        .map(|c| (c.text, o.slice(c.start, c.end), c.resolved, c.replies.len()))
        .collect();
    assert_eq!(
        got,
        [
            ("First".into(), "text".into(), true, 1),
            ("No range".into(), "e".into(), false, 0),
            ("Across".into(), "one\ntwo".into(), false, 0),
        ]
    );
}

#[test]
fn files_that_are_not_documents() {
    assert_eq!(docx(b"", &OPTIONS), Err(ImportError::NotDocx));
    assert_eq!(docx(b"Hello", &OPTIONS), Err(ImportError::NotDocx));
    assert_eq!(
        docx(b"\xD0\xCF\x11\xE0\xA1\xB1\x1A\xE1", &OPTIONS),
        Err(ImportError::OldOrEncrypted)
    );
    assert_eq!(
        docx(&zip(&[("a.txt", b"hi")]), &OPTIONS),
        Err(ImportError::NotDocx)
    );
    let sheet = zip(&[("word/document.xml", b"<workbook/>")]);
    assert_eq!(docx(&sheet, &OPTIONS), Err(ImportError::NotDocx));
    let broken = zip(&[("word/document.xml", b"<w:document>")]);
    assert!(matches!(
        docx(&broken, &OPTIONS),
        Err(ImportError::Damaged(_))
    ));
    // Entities that multiply: refused with the rest of what DTDs can do.
    let bomb = zip(&[(
        "word/document.xml",
        br#"<!DOCTYPE x [<!ENTITY a "aaaa"><!ENTITY b "&a;&a;">]><document><body>&b;</body></document>"#,
    )]);
    assert!(matches!(
        docx(&bomb, &OPTIONS),
        Err(ImportError::Damaged(_))
    ));
}

#[test]
fn damaged_files_never_panic() {
    let good = file(
        r#"<w:p><w:pPr><w:pStyle w:val="1"/></w:pPr><w:r><w:t>text</w:t></w:r></w:p>"#,
        &[("styles", STYLES)],
        &[("a.png", &png())],
    );
    for n in 0..good.len() {
        let _ = docx(&good[..n], &OPTIONS);
    }
    // Every byte changed, one at a time.
    for n in 0..good.len() {
        let mut bad = good.clone();
        bad[n] ^= 0xFF;
        let _ = docx(&bad, &OPTIONS);
    }
}

#[test]
fn nesting_is_limited() {
    let deep = |open: &str, close: &str, n: usize| {
        let body = format!("{}<w:p/>{}", open.repeat(n), close.repeat(n));
        docx(&file(&body, &[], &[]), &OPTIONS)
    };
    let table = ("<w:tbl><w:tr><w:tc>", "</w:tc></w:tr></w:tbl>");
    assert!(deep(table.0, table.1, 10).is_ok());
    for (open, close) in [table, ("<w:sdt>", "</w:sdt>")] {
        assert!(matches!(
            deep(open, close, 20_000),
            Err(ImportError::Damaged(_))
        ));
    }
    let runs = format!(
        "<w:p>{}{}</w:p>",
        "<w:ins>".repeat(20_000),
        "</w:ins>".repeat(20_000)
    );
    assert!(matches!(
        docx(&file(&runs, &[], &[]), &OPTIONS),
        Err(ImportError::Damaged(_))
    ));
    // A style based on itself, and a note that refers to itself.
    let i = read(
        r#"<w:p><w:pPr><w:pStyle w:val="x"/></w:pPr><w:r><w:footnoteReference w:id="1"/></w:r></w:p>"#,
        &[
            (
                "styles",
                r#"<w:style w:type="paragraph" w:styleId="x"><w:name w:val="x"/><w:basedOn w:val="x"/></w:style>"#,
            ),
            (
                "footnotes",
                r#"<w:footnote w:id="1"><w:p><w:r><w:t>n</w:t><w:footnoteReference w:id="1"/></w:r></w:p></w:footnote>"#,
            ),
        ],
    );
    assert_eq!(texts(&i), ["\u{FFFC}"]);
}

#[test]
fn every_warning_has_its_own_key() {
    let mut keys: Vec<&str> = Warning::ALL.iter().map(|w| w.key()).collect();
    keys.sort_unstable();
    keys.dedup();
    assert_eq!(keys.len(), Warning::ALL.len());
}

/// Saved by Word 16 with its default template: themed fonts and colours, styles by id, list
/// indents from numbering.
#[test]
fn a_file_word_made() {
    let i = docx(include_bytes!("files/word.docx"), &OPTIONS).unwrap();
    let outline: Vec<String> = i
        .content
        .blocks
        .iter()
        .map(|b| match b {
            ContentBlock::Paragraph(p) => {
                let mut out = p.format.style.key().to_owned();
                if let Some(l) = p.format.list {
                    out += match l.kind {
                        ListKind::Number => " #",
                        _ => " *",
                    };
                }
                if p.format.align == Align::Center {
                    out += " centred";
                }
                if p.format.page_break_before {
                    out += " new page";
                }
                format!("{out}: {}", p.text)
            }
            ContentBlock::Table(rows) => {
                let rows: Vec<String> = rows
                    .iter()
                    .map(|r| {
                        let cells: Vec<&str> = r.iter().map(|c| c[0].text.as_str()).collect();
                        cells.join("|")
                    })
                    .collect();
                rows.join(" / ")
            }
        })
        .collect();
    assert_eq!(
        outline,
        [
            "title: Word made this",
            "h1: First heading",
            "normal: Plain, bold, italic and red with a link and a note\u{FFFC}.",
            "normal: After a line break.",
            "h2: Second heading",
            "normal *: Bullet one",
            "normal *: Bullet two",
            "normal #: Number one",
            "normal #: Deeper",
            "normal #: Number two",
            "A1|B1|C1 / A2||C2",
            "normal centred: Centred",
            "normal new page: On page two",
        ]
    );
    assert_eq!(i.content.header.as_ref().unwrap()[0].text, "The header");
    assert_eq!(i.content.footer.as_ref().unwrap()[0].text, "Page \u{FFFC}");
    assert_eq!(i.content.comments[0].text, "A comment");
    assert_eq!(i.warnings, []);
}
