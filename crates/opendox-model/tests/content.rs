//! Replacing a whole document's content (what importing a file does).

use opendox_model::*;

fn para(text: &str) -> ContentParagraph {
    ContentParagraph {
        text: text.into(),
        ..Default::default()
    }
}

fn bold(range: std::ops::Range<usize>) -> FormatRun {
    FormatRun {
        range,
        format: CharFormat {
            bold: true,
            ..Default::default()
        },
    }
}

fn texts(doc: &Document) -> Vec<String> {
    doc.outline().slots.iter().map(|s| s.text.clone()).collect()
}

fn png() -> ImageData {
    ImageData {
        bytes: vec![1, 2, 3],
        mime: "image/png".into(),
        px_width: 4,
        px_height: 2,
    }
}

/// A bit of everything.
fn sample() -> Content {
    let heading = ContentParagraph {
        text: "Наслов".into(),
        format: ParagraphFormat {
            style: StyleName::Heading(1),
            align: Align::Center,
            ..Default::default()
        },
        ..Default::default()
    };
    let item = |text: &str, id| ContentParagraph {
        text: text.into(),
        format: ParagraphFormat {
            list: Some(ListFormat {
                kind: ListKind::Number,
                level: 1,
                id,
                checked: false,
            }),
            ..Default::default()
        },
        ..Default::default()
    };
    let with_objects = ContentParagraph {
        text: "ab\u{FFFC}cd\u{FFFC}".into(),
        runs: vec![bold(0..2)],
        objects: vec![
            (
                2,
                ContentObject::Image(
                    Box::new(png()),
                    ImageProps {
                        width: 40.0,
                        height: 20.0,
                        wrap: Wrap::Wrap,
                        alt: "A cat".into(),
                        ..Default::default()
                    },
                ),
            ),
            (5, ContentObject::Footnote(vec![para("one"), para("two")])),
        ],
        comments: vec![
            CommentEnd {
                comment: 0,
                offset: 3,
                start: true,
            },
            CommentEnd {
                comment: 0,
                offset: 5,
                start: false,
            },
        ],
        ..Default::default()
    };
    let cell = ContentParagraph {
        runs: vec![bold(0..4)],
        format: ParagraphFormat {
            align: Align::Right,
            ..Default::default()
        },
        comments: vec![
            CommentEnd {
                comment: 1,
                offset: 0,
                start: true,
            },
            CommentEnd {
                comment: 1,
                offset: 4,
                start: false,
            },
        ],
        ..para("cell")
    };
    Content {
        blocks: vec![
            ContentBlock::Paragraph(heading),
            ContentBlock::Table(vec![
                vec![vec![para("a"), para("b")], vec![cell]],
                vec![vec![para("short row")]],
            ]),
            ContentBlock::Paragraph(item("first", 7)),
            ContentBlock::Paragraph(item("second", 7)),
            ContentBlock::Paragraph(item("other list", 8)),
            ContentBlock::Paragraph(with_objects),
        ],
        header: Some(vec![para("Top")]),
        footer: Some(vec![ContentParagraph {
            objects: vec![(5, ContentObject::Field(FieldKind::PageNumber))],
            ..para("Page \u{FFFC}")
        }]),
        page: Some(PageSetup {
            width: 500.0,
            ..Default::default()
        }),
        comments: vec![
            ContentComment {
                author: "Ana".into(),
                text: "Why?".into(),
                created: 5.0,
                resolved: true,
                replies: vec![("Bo".into(), "Because".into(), 6.0)],
            },
            ContentComment {
                author: "Bo".into(),
                text: "In a cell".into(),
                ..Default::default()
            },
            // Its range isn't in the text: dropped.
            ContentComment::default(),
        ],
    }
}

#[test]
fn everything_lands_where_it_should() {
    let doc = Document::new();
    doc.replace_content(&sample()).unwrap();
    let o = doc.outline();
    assert_eq!(
        texts(&doc),
        [
            "Наслов",
            "a",
            "b",
            "cell",
            "short row",
            "",
            "first",
            "second",
            "other list",
            "ab\u{FFFC}cd\u{FFFC}",
            "Top",
            "Page \u{FFFC}",
            "one",
            "two"
        ]
    );
    let f = doc.formats(&o);
    assert_eq!(f[0].paragraph.style, StyleName::Heading(1));
    assert_eq!(f[0].paragraph.align, Align::Center);
    assert_eq!(f[1].paragraph, ParagraphFormat::default());
    assert_eq!(f[3].paragraph.align, Align::Right);
    assert!(f[3].runs[0].format.bold);
    // Lists get new ids that keep items together and lists apart.
    let list = |i: usize| f[i].paragraph.list.unwrap();
    assert_eq!(list(6).id, list(7).id);
    assert_ne!(list(6).id, list(8).id);
    assert_eq!(list(6).level, 1);
    // Bold ends where the run ends.
    assert_eq!(f[9].runs, [bold(0..2)]);
    assert_eq!(f[9].paragraph, ParagraphFormat::default());

    let image = &f[9].images[0];
    assert_eq!(image.offset, 2);
    let props = doc.image_props(&image.id).unwrap();
    assert_eq!((props.wrap, props.alt.as_str()), (Wrap::Wrap, "A cat"));
    assert_eq!(doc.image_data(&image.id).unwrap(), png());
    assert_eq!(o.footnotes.len(), 1);
    assert_eq!(f[11].fields[0].kind, FieldKind::PageNumber);
    assert_eq!(doc.page_setup().width, 500.0);

    let c = doc.comments(&o);
    assert_eq!(c.len(), 2);
    let (cell, body) = (&c[0], &c[1]);
    assert_eq!(o.slice(cell.start, cell.end), "cell");
    assert_eq!(o.slice(body.start, body.end), "cd");
    assert!(body.resolved && !cell.resolved);
    assert_eq!(body.replies.len(), 1);
    assert_eq!(body.replies[0].text, "Because");
}

#[test]
fn what_was_there_is_gone_and_one_undo_brings_it_back() {
    let doc = Document::new();
    doc.replace_content(&Content {
        blocks: vec![
            ContentBlock::Paragraph(ContentParagraph {
                runs: vec![bold(0..3)],
                format: ParagraphFormat {
                    align: Align::Center,
                    ..Default::default()
                },
                ..para("old")
            }),
            ContentBlock::Paragraph(ContentParagraph {
                runs: vec![bold(0..4)],
                format: ParagraphFormat {
                    align: Align::Right,
                    ..Default::default()
                },
                comments: vec![
                    CommentEnd {
                        comment: 0,
                        offset: 0,
                        start: true,
                    },
                    CommentEnd {
                        comment: 0,
                        offset: 2,
                        start: false,
                    },
                ],
                ..para("text")
            }),
        ],
        header: Some(vec![para("old header")]),
        comments: vec![ContentComment::default()],
        ..Default::default()
    })
    .unwrap();
    let before = (texts(&doc), doc.formats(&doc.outline()));

    let mut history = History::new(&doc);
    doc.replace_content(&Content {
        blocks: vec![
            ContentBlock::Paragraph(para("new")),
            ContentBlock::Paragraph(para("plain")),
        ],
        ..Default::default()
    })
    .unwrap();
    let o = doc.outline();
    assert_eq!(texts(&doc), ["new", "plain"]);
    assert!(!doc.has_header());
    assert!(doc.comments(&o).is_empty());
    for f in doc.formats(&o) {
        assert_eq!(f.paragraph, ParagraphFormat::default());
        assert!(f.runs.iter().all(|r| r.format == CharFormat::default()));
    }

    history.undo(&doc, &doc.outline(), 0, 0).unwrap();
    assert_eq!((texts(&doc), doc.formats(&doc.outline())), before);
    assert_eq!(doc.comments(&doc.outline()).len(), 1);
    assert!(doc.has_header());
}

#[test]
fn empty_content_and_tables_at_the_edges() {
    let doc = Document::new();
    doc.replace_content(&Content::default()).unwrap();
    assert_eq!(texts(&doc), [""]);

    let table = |t: &str| ContentBlock::Table(vec![vec![vec![para(t)]]]);
    doc.replace_content(&Content {
        blocks: vec![table("x"), table("y")],
        ..Default::default()
    })
    .unwrap();
    // Always somewhere to type after a final table.
    assert_eq!(texts(&doc), ["x", "y", ""]);
    doc.replace_content(&Content {
        blocks: vec![ContentBlock::Table(vec![])],
        ..Default::default()
    })
    .unwrap();
    assert_eq!(texts(&doc), ["", ""]);
}

#[test]
fn text_is_made_safe() {
    let doc = Document::new();
    doc.replace_content(&Content {
        // A line break, and a placeholder nothing stands behind.
        blocks: vec![ContentBlock::Paragraph(para("a\nb\u{FFFC}c"))],
        ..Default::default()
    })
    .unwrap();
    assert_eq!(texts(&doc), ["a b\u{200B}c"]);
}

#[test]
fn another_replica_gets_the_same_document() {
    let a = Document::new();
    let b = Document::new();
    b.insert(0, "text typed by someone else").unwrap();
    b.import(&a.export_snapshot().unwrap()).unwrap();
    a.import(&b.export_snapshot().unwrap()).unwrap();
    a.replace_content(&sample()).unwrap();
    b.import(&a.export_snapshot().unwrap()).unwrap();
    assert_eq!(texts(&a), texts(&b));
    assert_eq!(a.formats(&a.outline()), b.formats(&b.outline()));
    assert_eq!(a.comments(&a.outline()), b.comments(&b.outline()));
}

#[test]
fn a_long_document_is_quick() {
    let blocks = (0..5000)
        .map(|i| {
            ContentBlock::Paragraph(ContentParagraph {
                runs: vec![bold(0..5)],
                format: ParagraphFormat {
                    space_after: 8.0,
                    ..Default::default()
                },
                ..para(&format!(
                    "Paragraph {i} with a sentence or so of ordinary text in it."
                ))
            })
        })
        .collect();
    let doc = Document::new();
    let start = std::time::Instant::now();
    doc.replace_content(&Content {
        blocks,
        ..Default::default()
    })
    .unwrap();
    // Generous: a debug build on a busy machine. The point is that it isn't quadratic.
    assert!(start.elapsed().as_secs() < 20, "{:?}", start.elapsed());
}
