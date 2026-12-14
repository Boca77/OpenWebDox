//! Small helpers over roxmltree. Names are compared without their namespace: Word writes the
//! same elements in two sets of namespaces ("transitional" and "strict"), and the few names
//! that mean different things in different ones never meet in one place.

use roxmltree::Node;

/// A part's text: UTF-8, or UTF-16 with a byte order mark.
pub(crate) fn decode(bytes: &[u8]) -> String {
    let utf16 = |of: fn([u8; 2]) -> u16| {
        let units = bytes[2..].as_chunks::<2>().0.iter().map(|c| of(*c));
        char::decode_utf16(units)
            .map(|c| c.unwrap_or('\u{FFFD}'))
            .collect()
    };
    match bytes {
        [0xFF, 0xFE, ..] => utf16(u16::from_le_bytes),
        [0xFE, 0xFF, ..] => utf16(u16::from_be_bytes),
        [0xEF, 0xBB, 0xBF, rest @ ..] => String::from_utf8_lossy(rest).into_owned(),
        _ => String::from_utf8_lossy(bytes).into_owned(),
    }
}

pub(crate) trait NodeExt<'a, 'i: 'a>: Copy {
    /// Local name; empty for text.
    fn local(self) -> &'a str;
    fn child(self, name: &str) -> Option<Node<'a, 'i>>;
    /// Child elements.
    fn kids(self) -> impl Iterator<Item = Node<'a, 'i>>;
    /// Every element of this name below this one.
    fn all(self, name: &'static str) -> impl Iterator<Item = Node<'a, 'i>>;
    fn attr(self, name: &str) -> Option<&'a str>;
    /// A relationship attribute (`r:id`, `r:embed`), never `w:id`.
    fn rel(self, name: &str) -> Option<&'a str>;
    fn num(self, name: &str) -> Option<f32>;
    /// `w:val` of the child `name`.
    fn val(self, name: &str) -> Option<&'a str>;
    /// An on/off child: present means on unless its value says otherwise.
    fn flag(self, name: &str) -> Option<bool>;
}

impl<'a, 'i: 'a> NodeExt<'a, 'i> for Node<'a, 'i> {
    fn local(self) -> &'a str {
        if self.is_element() {
            self.tag_name().name()
        } else {
            ""
        }
    }

    fn child(self, name: &str) -> Option<Node<'a, 'i>> {
        self.children().find(|n| n.local() == name)
    }

    fn kids(self) -> impl Iterator<Item = Node<'a, 'i>> {
        self.children().filter(Node::is_element)
    }

    fn all(self, name: &'static str) -> impl Iterator<Item = Node<'a, 'i>> {
        self.descendants().filter(move |n| n.local() == name)
    }

    fn attr(self, name: &str) -> Option<&'a str> {
        self.attributes()
            .find(|a| a.name() == name && !is_relationship(a.namespace()))
            .map(|a| a.value())
    }

    fn rel(self, name: &str) -> Option<&'a str> {
        self.attributes()
            .find(|a| a.name() == name && is_relationship(a.namespace()))
            .map(|a| a.value())
    }

    fn num(self, name: &str) -> Option<f32> {
        number(self.attr(name)?)
    }

    fn val(self, name: &str) -> Option<&'a str> {
        self.child(name)?.attr("val")
    }

    fn flag(self, name: &str) -> Option<bool> {
        Some(on(self.child(name)?.attr("val")))
    }
}

fn is_relationship(ns: Option<&str>) -> bool {
    ns.is_some_and(|n| n.ends_with("/relationships"))
}

/// An on/off value; none at all means on.
pub(crate) fn on(v: Option<&str>) -> bool {
    !matches!(v, Some("0" | "false" | "off" | "none"))
}

/// A finite number. Strict files may give lengths with a unit; callers that take twips get them
/// through [`twips`].
pub(crate) fn number(s: &str) -> Option<f32> {
    s.trim().parse::<f32>().ok().filter(|v| v.is_finite())
}

/// A length in points: a plain number is twentieths of a point, otherwise a unit follows.
pub(crate) fn twips(s: &str) -> Option<f32> {
    let s = s.trim();
    match number(s) {
        Some(v) => Some(v / 20.0),
        None => length(s),
    }
}

/// A length with a unit (`12pt`, `1in`, `2.5cm`), in points.
pub(crate) fn length(s: &str) -> Option<f32> {
    let s = s.trim();
    let unit = s.get(s.len().checked_sub(2)?..)?;
    let per = match unit {
        "pt" => 1.0,
        "in" => 72.0,
        "cm" => 72.0 / 2.54,
        "mm" => 72.0 / 25.4,
        "pc" | "pi" => 12.0,
        "px" => 0.75,
        _ => return None,
    };
    Some(number(&s[..s.len() - 2])? * per)
}
