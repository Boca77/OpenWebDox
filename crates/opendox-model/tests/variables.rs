//! Variables: a named placeholder in any text; inserting one, turning a selection or every
//! place some text is written into one, names compared without case or spacing, renaming and
//! removing all of a name, filling them in (values, blanks, the screen's mark), undo and sync.
#![allow(clippy::unwrap_used)] // test helpers, not only #[test] fns

use std::collections::HashMap;

use opendox_model::{
    variable_key, Document, FormatChange, History, ModelError, TextRef, BLANK, IMAGE_PLACEHOLDER,
};

const V: char = IMAGE_PLACEHOLDER;

fn doc(text: &str) -> Document {
    let d = Document::with_replica_id(1).unwrap();
    d.insert(0, text).unwrap();
    d
}

fn names(d: &Document) -> Vec<(usize, String)> {
    d.variables(&d.outline())
        .into_iter()
        .map(|v| (v.pos, v.name))
        .collect()
}

fn values(pairs: &[(&str, &str)]) -> HashMap<String, String> {
    pairs
        .iter()
        .map(|(k, v)| (variable_key(k), v.to_string()))
        .collect()
}

#[test]
fn a_variable_is_one_placeholder_with_its_name() {
    let d = doc("Dear , welcome.");
    let o = d.outline();
    let after = d.insert_variable_at(&o, 5, "  Client   name ").unwrap();
    assert_eq!(after, 6);
    assert_eq!(d.text(), format!("Dear {V}, welcome."));
    // Stored trimmed, inner spaces made one.
    assert_eq!(names(&d), vec![(5, "Client name".to_string())]);
    let o = d.outline();
    assert_eq!(d.variable_at(&o, 5).as_deref(), Some("Client name"));
    assert_eq!(d.variable_at(&o, 4), None);
    assert_eq!(d.variable_at(&o, 6), None);
    // Layout gets it with the paragraph's formatting.
    let f = &d.formats(&o)[0];
    assert_eq!(f.variables.len(), 1);
    assert_eq!(
        (f.variables[0].offset, f.variables[0].name.as_str()),
        (5, "Client name")
    );
    assert!(f.fields.is_empty() && f.images.is_empty());
    assert!(matches!(
        d.insert_variable_at(&o, 0, " \t "),
        Err(ModelError::EmptyVariableName)
    ));
}

#[test]
fn a_variable_takes_the_format_typing_there_would_get_but_never_a_link() {
    let d = doc("bold plain");
    let o = d.outline();
    d.format_at(&o, 0, 4, &FormatChange::Bold(true)).unwrap();
    d.format_at(
        &o,
        0,
        4,
        &FormatChange::Link(Some("https://example.com".into())),
    )
    .unwrap();
    let o = d.outline();
    d.insert_variable_at(&o, 4, "x").unwrap();
    let o = d.outline();
    let f = d.char_format_at(&o, 4, 5);
    assert!(f.bold);
    assert_eq!(f.link, None);
}

#[test]
fn typing_beside_a_variable_never_joins_it_and_backspace_removes_it_whole() {
    let d = doc("ab");
    let o = d.outline();
    d.insert_variable_at(&o, 1, "name").unwrap();
    let o = d.outline();
    d.insert_at(&o, 2, "xy").unwrap();
    let o = d.outline();
    d.insert_at(&o, 1, "z").unwrap();
    assert_eq!(d.text(), format!("az{V}xyb"));
    assert_eq!(names(&d), vec![(2, "name".to_string())]);
    let o = d.outline();
    assert_eq!(d.variable_at(&o, 3), None);
    d.delete_backward_at(&o, 3).unwrap();
    assert_eq!(d.text(), "azxyb");
    assert!(names(&d).is_empty());
}

#[test]
fn a_selection_becomes_a_variable_in_its_first_characters_format() {
    let d = doc("Client: Marko Petrovski, Skopje\nNext");
    let o = d.outline();
    d.format_at(&o, 8, 13, &FormatChange::Italic(true)).unwrap();
    let o = d.outline();
    let after = d.replace_with_variable(&o, 23, 8, "Client name").unwrap();
    assert_eq!(after, 9);
    assert_eq!(d.text(), format!("Client: {V}, Skopje\nNext"));
    let o = d.outline();
    assert!(d.char_format_at(&o, 8, 9).italic);
    assert_eq!(names(&d), vec![(8, "Client name".to_string())]);
    // Never across paragraphs.
    assert!(matches!(
        d.replace_with_variable(&o, 12, 20, "x"),
        Err(ModelError::VariableAcrossParagraphs)
    ));
}

#[test]
fn names_match_without_case_or_spacing_for_renaming_and_removing() {
    assert_eq!(variable_key("  Име на   КЛИЕНТ "), "име на клиент");
    let d = doc("a b c");
    for (pos, name) in [(5, "Client"), (3, "client "), (1, "Other")] {
        let o = d.outline();
        d.insert_variable_at(&o, pos, name).unwrap();
    }
    let o = d.outline();
    assert_eq!(d.rename_variable(&o, "CLIENT", "Име на клиент").unwrap(), 2);
    let got: Vec<String> = names(&d).into_iter().map(|(_, n)| n).collect();
    assert_eq!(got, ["Other", "Име на клиент", "Име на клиент"]);
    let o = d.outline();
    assert_eq!(d.rename_variable(&o, "missing", "x").unwrap(), 0);
    assert!(matches!(
        d.rename_variable(&o, "other", ""),
        Err(ModelError::EmptyVariableName)
    ));
    assert_eq!(d.remove_variable(&o, "име на  клиент").unwrap(), 2);
    assert_eq!(d.text(), format!("a{V} b c"));
    assert_eq!(names(&d), vec![(1, "Other".to_string())]);
}

#[test]
fn every_place_a_text_is_written_is_found_and_swapped_in_one_step() {
    let d = doc("Marko signs. Marko pays.\nmarko\n");
    // In a table cell and in the header too.
    let o = d.outline();
    d.insert_table(d.len(), 1, 1).unwrap();
    let o2 = d.outline();
    let cell = o2
        .cell_start(&o2.tables().next().unwrap().id, 0, 0)
        .unwrap();
    d.insert_at(&o2, cell, "for Marko").unwrap();
    d.set_header(true).unwrap();
    let o3 = d.outline();
    let header = o3.slots[o3.header.start].flat;
    d.insert_at(&o3, header, "Marko").unwrap();
    drop(o);

    let o = d.outline();
    let found = d.find_text(&o, "Marko");
    // Case counts: "marko" isn't one of them.
    assert_eq!(found.len(), 4);
    assert_eq!(found[0], 0..5);
    assert_eq!(found[1], 13..18);
    assert!(d.find_text(&o, "").is_empty());
    assert!(d.find_text(&o, "signs.\nMarko").is_empty());

    let mut h = History::new(&d);
    h.before_edit(&d, &o, 0, 0, false);
    assert_eq!(d.text_to_variable(&o, "Marko", "Client").unwrap(), 4);
    let o = d.outline();
    assert!(d.find_text(&o, "Marko").is_empty());
    assert!(d
        .text()
        .starts_with(&format!("{V} signs. {V} pays.\nmarko")));
    let vars = d.variables(&o);
    assert_eq!(vars.len(), 4);
    assert!(vars.iter().all(|v| v.name == "Client"));
    assert_eq!(d.text_in(&TextRef::Header).unwrap(), V.to_string());
    // One undo step brings every place back.
    h.undo(&d, &o, 0, 0).unwrap();
    let o = d.outline();
    assert_eq!(d.find_text(&o, "Marko").len(), 4);
    assert!(d.variables(&o).is_empty());
}

#[test]
fn filling_in_writes_each_value_in_the_variables_format_and_blanks_the_rest() {
    let d = doc("To  and , from .");
    for (pos, name) in [(15, "Office"), (8, "Spouse"), (8, "client"), (3, "Client")] {
        let o = d.outline();
        d.insert_variable_at(&o, pos, name).unwrap();
    }
    let o = d.outline();
    d.format_at(&o, 3, 4, &FormatChange::Bold(true)).unwrap();
    let o = d.outline();
    let vals = values(&[
        ("CLIENT", "Marko\nPetrovski"),
        ("Spouse", "   "),
        ("Office", "Skopje"),
    ]);
    assert_eq!(d.fill_variables(&o, &vals, true).unwrap(), 4);
    assert_eq!(
        d.text(),
        format!("To Marko Petrovski and Marko Petrovski{BLANK}, from Skopje.")
    );
    let o = d.outline();
    assert!(d.variables(&o).is_empty());
    // The bold variable's value is bold, the next one's isn't.
    assert!(d.char_format_at(&o, 3, 18).bold);
    assert!(!d.char_format_at(&o, 23, 38).bold);
    // The screen's mark: each value with its variable's name.
    let f = &d.formats(&o)[0];
    let runs: Vec<(std::ops::Range<usize>, &str)> = f
        .filled
        .iter()
        .map(|r| (r.range.clone(), r.name.as_str()))
        .collect();
    assert_eq!(
        runs,
        vec![
            (3..18, "Client"),
            (23..38, "client"),
            (38..46, "Spouse"),
            (53..59, "Office"),
        ]
    );
    assert_eq!(d.filled_at(&o, 3).as_deref(), Some("Client"));
    assert_eq!(d.filled_at(&o, 18).as_deref(), Some("Client"));
    assert_eq!(d.filled_at(&o, 20), None);
    // Typing at a value's end isn't part of it.
    d.insert_at(&o, 59, "!").unwrap();
    assert_eq!(d.filled_at(&d.outline(), 60), None);
}

#[test]
fn filling_in_without_the_mark_leaves_plain_text_and_an_empty_fill_blanks_everything() {
    let d = doc("Name: ");
    let o = d.outline();
    d.insert_variable_at(&o, 6, "Name").unwrap();
    d.set_footer(true).unwrap();
    let o = d.outline();
    let footer = o.slots[o.footer.start].flat;
    d.insert_variable_at(&o, footer, "name").unwrap();
    let o = d.outline();
    assert_eq!(d.fill_variables(&o, &HashMap::new(), false).unwrap(), 2);
    assert_eq!(d.text(), format!("Name: {BLANK}"));
    assert_eq!(d.text_in(&TextRef::Footer).unwrap(), BLANK);
    let o = d.outline();
    assert!(d.formats(&o).iter().all(|f| f.filled.is_empty()));
    // Nothing left to fill.
    assert_eq!(d.fill_variables(&o, &HashMap::new(), false).unwrap(), 0);
}

#[test]
fn variables_sync_and_merge_with_concurrent_typing() {
    let a = doc("Hello , bye");
    let b = Document::with_replica_id(2).unwrap();
    b.import(&a.export_snapshot().unwrap()).unwrap();
    a.insert_variable_at(&a.outline(), 6, "Name").unwrap();
    b.insert_at(&b.outline(), 11, "!").unwrap();
    b.import(&a.export_updates_since(&b.version()).unwrap())
        .unwrap();
    a.import(&b.export_updates_since(&a.version()).unwrap())
        .unwrap();
    assert_eq!(a.text(), b.text());
    assert_eq!(names(&a), names(&b));
    assert_eq!(names(&a), vec![(6, "Name".to_string())]);
    // A rename on one replica reaches the other.
    a.rename_variable(&a.outline(), "name", "Full name")
        .unwrap();
    b.import(&a.export_updates_since(&b.version()).unwrap())
        .unwrap();
    assert_eq!(names(&b), vec![(6, "Full name".to_string())]);
}

#[test]
fn copy_and_paste_keep_variables_between_documents_but_not_in_other_apps() {
    let d = doc("Dear , see you.\nBye");
    let o = d.outline();
    d.format_at(&o, 0, 4, &FormatChange::Bold(true)).unwrap();
    let o = d.outline();
    d.insert_variable_at(&o, 4, "Name").unwrap();
    let o = d.outline();
    d.insert_variable_at(&o, 6, "Title").unwrap();
    assert_eq!(d.text(), format!("Dear{V} {V}, see you.\nBye"));
    let o = d.outline();
    let clip = d.copy_at(&o, 2, d.len());
    assert_eq!(clip.plain_text(), "ar , see you.\nBye");
    let vars: Vec<(usize, &str)> = clip.paragraphs[0]
        .variables
        .iter()
        .map(|v| (v.at, v.name.as_str()))
        .collect();
    assert_eq!(vars, [(2, "Name"), (3, "Title")]);
    assert!(clip.to_html().contains("Name"));

    // Through JSON into another document.
    let clip = opendox_model::Clip::from_json(&clip.to_json()).unwrap();
    let e = doc("X");
    let after = e.paste_at(&e.outline(), 1, &clip).unwrap();
    assert_eq!(e.text(), format!("Xar{V} {V}, see you.\nBye"));
    assert_eq!(after, e.len());
    let o = e.outline();
    let got: Vec<(usize, String)> = e
        .variables(&o)
        .into_iter()
        .map(|v| (v.pos, v.name))
        .collect();
    assert_eq!(got, [(3, "Name".to_string()), (5, "Title".to_string())]);
    // The first takes the bold of the text before it.
    assert!(e.char_format_at(&o, 3, 4).bold);
    assert!(!e.char_format_at(&o, 5, 6).bold);
}
