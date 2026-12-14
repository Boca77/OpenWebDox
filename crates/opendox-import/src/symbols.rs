//! Characters of Word's symbol fonts. Symbol and Wingdings put pictures at codes that mean
//! something else (or nothing) in every other font; the common ones have a real character.

/// `code` in `font` (a symbol font's name, or anything for private-use codes) as a character.
/// `None` if it isn't known.
pub(crate) fn symbol(font: &str, code: u32) -> Option<char> {
    // The fonts' codes, either plain or moved to the private use area.
    let c = match code {
        0xF020..=0xF0FF => (code - 0xF000) as u8,
        0x20..=0xFF => code as u8,
        _ => return char::from_u32(code),
    };
    if c == b' ' || c == 0xA0 {
        return Some(' ');
    }
    let font = font.to_ascii_lowercase();
    if font == "symbol" {
        return greek(c);
    }
    if font == "wingdings" {
        return Some(match c {
            0x4A => '☺',
            0x4C => '☹',
            0x6C => '●',
            0x6E => '■',
            0x6F | 0x71 | 0x72 | 0xA8 => '☐',
            0x76 => '❖',
            0x77 => '⬥',
            0x9F | 0xA0 => '•',
            0xA1 => '○',
            0xA7 => '▪',
            0xAB => '★',
            0xD8 => '➢',
            0xDF | 0xE7 => '←',
            0xE0 | 0xE8 => '→',
            0xE1 | 0xE9 => '↑',
            0xE2 | 0xEA => '↓',
            0xFB => '✗',
            0xFC => '✓',
            0xFD => '☒',
            0xFE => '☑',
            0x21 => '✏',
            0x22 => '✂',
            0x28 => '☎',
            0x2A => '✉',
            _ => return None,
        });
    }
    if font.starts_with("wingdings") || font == "webdings" {
        return None;
    }
    // Private-use codes in an ordinary font are what that font has at the plain code.
    Some(char::from(c))
}

fn greek(c: u8) -> Option<char> {
    const LETTERS: &str = "ΑΒΧΔΕΦΓΗΙϑΚΛΜΝΟΠΘΡΣΤΥςΩΞΨΖ";
    const SMALL: &str = "αβχδεφγηιϕκλμνοπθρστυϖωξψζ";
    Some(match c {
        b'A'..=b'Z' => return LETTERS.chars().nth(usize::from(c - b'A')),
        b'a'..=b'z' => return SMALL.chars().nth(usize::from(c - b'a')),
        b'0'..=b'9'
        | b'('
        | b')'
        | b'+'
        | b','
        | b'.'
        | b'/'
        | b':'
        | b';'
        | b'<'
        | b'='
        | b'>'
        | b'?'
        | b'['
        | b']'
        | b'{'
        | b'|'
        | b'}'
        | b'!'
        | b'#'
        | b'%'
        | b'&' => char::from(c),
        0x2D => '−',
        0xA3 => '≤',
        0xA5 => '∞',
        0xAB => '↔',
        0xAC => '←',
        0xAD => '↑',
        0xAE => '→',
        0xAF => '↓',
        0xB0 => '°',
        0xB1 => '±',
        0xB3 => '≥',
        0xB4 => '×',
        0xB6 => '∂',
        0xB7 => '•',
        0xB8 => '÷',
        0xB9 => '≠',
        0xBA => '≡',
        0xBB => '≈',
        0xBC => '…',
        0xC6 => '∅',
        0xC7 => '∩',
        0xC8 => '∪',
        0xCE => '∈',
        0xD0 => '∠',
        0xD2 => '®',
        0xD3 => '©',
        0xD4 => '™',
        0xD6 => '√',
        0xD7 => '⋅',
        0xDE => '⇒',
        0xE5 => '∑',
        0xF2 => '∫',
        _ => return None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn common_symbols() {
        assert_eq!(symbol("Symbol", 0xF0B7), Some('•'));
        assert_eq!(symbol("Symbol", 0x70), Some('π'));
        assert_eq!(symbol("Symbol", u32::from(b'z')), Some('ζ'));
        assert_eq!(symbol("Symbol", u32::from(b'Z')), Some('Ζ'));
        assert_eq!(symbol("Wingdings", 0xF0E0), Some('→'));
        assert_eq!(symbol("Wingdings 3", 0xF0E0), None);
        assert_eq!(symbol("Calibri", 0xF041), Some('A'));
        assert_eq!(symbol("Calibri", 0x2192), Some('→'));
    }
}
