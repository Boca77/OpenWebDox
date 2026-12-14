//! Pictures: what kind they are, how large, and where they sit on the page.

use opendox_model::{ImageData, ImageProps, Recolor, Wrap};
use roxmltree::Node;

use crate::xml::{length, number, NodeExt};
use crate::{Warning, Warnings};

/// EMU per point.
const EMU: f32 = 12_700.0;

/// Where text goes on the page, for placing pictures.
#[derive(Debug, Clone, Copy)]
pub(crate) struct Column {
    pub page_width: f32,
    pub margin_left: f32,
    pub width: f32,
}

/// A picture file's type and pixel size; `None` if it isn't a PNG or JPEG.
pub(crate) fn picture(bytes: Vec<u8>) -> Option<ImageData> {
    let (mime, w, h) = if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        let n = |at: usize| Some(u32::from_be_bytes(bytes.get(at..at + 4)?.try_into().ok()?));
        ("image/png", n(16)?, n(20)?)
    } else if bytes.starts_with(&[0xFF, 0xD8]) {
        let (w, h) = jpeg_size(&bytes)?;
        ("image/jpeg", w, h)
    } else {
        return None;
    };
    (w > 0 && h > 0).then(|| ImageData {
        bytes,
        mime: mime.into(),
        px_width: w,
        px_height: h,
    })
}

/// Walks a JPEG's segments to its frame header.
fn jpeg_size(b: &[u8]) -> Option<(u32, u32)> {
    let n = |at: usize| {
        Some(u32::from(u16::from_be_bytes([
            *b.get(at)?,
            *b.get(at + 1)?,
        ])))
    };
    let mut at = 2;
    loop {
        if *b.get(at)? != 0xFF {
            return None;
        }
        match *b.get(at + 1)? {
            // A fill byte, then markers without a length.
            0xFF => at += 1,
            0x01 | 0xD0..=0xD8 => at += 2,
            // Frame headers: every kind but the tables that share their range.
            0xC0..=0xC3 | 0xC5..=0xC7 | 0xC9..=0xCB | 0xCD..=0xCF => {
                return Some((n(at + 7)?, n(at + 5)?))
            }
            _ => at += 2 + n(at + 2)? as usize,
        }
    }
}

/// The properties of the picture `pic` in a `wp:inline` or `wp:anchor` `frame`. `grouped`
/// pictures have sizes in their group's units and no position of their own.
pub(crate) fn props(
    frame: Node,
    pic: Node,
    data: &ImageData,
    grouped: bool,
    column: Column,
    warnings: &Warnings,
) -> ImageProps {
    let xfrm = pic.child("spPr").and_then(|s| s.child("xfrm"));
    let extent = |n: Option<Node>| {
        let n = n?;
        Some((n.num("cx")? / EMU, n.num("cy")? / EMU)).filter(|(w, h)| *w > 0.0 && *h > 0.0)
    };
    let own = extent(xfrm.and_then(|x| x.child("ext")));
    let of_frame = extent(frame.child("extent"));
    let size = if grouped {
        let group = frame
            .all("grpSpPr")
            .next()
            .and_then(|g| extent(g.child("xfrm")?.child("chExt")));
        match (own, of_frame, group) {
            (Some(o), Some(f), Some(g)) => Some((o.0 * f.0 / g.0, o.1 * f.1 / g.1)),
            _ => own,
        }
    } else {
        of_frame.or(own)
    };
    let (w, h) = size.unwrap_or_else(|| natural_size(data));
    let mut p = ImageProps {
        width: w.clamp(1.0, 5000.0),
        height: h.clamp(1.0, 5000.0),
        rotation: xfrm
            .and_then(|x| x.num("rot"))
            .map_or(0.0, |r| (r / 60_000.0).rem_euclid(360.0)),
        alt: frame
            .child("docPr")
            .and_then(|d| d.attr("descr"))
            .unwrap_or_default()
            .to_owned(),
        ..Default::default()
    };
    let fill = pic.child("blipFill");
    if let Some(crop) = fill.and_then(|f| f.child("srcRect")) {
        // Thousandths of a percent cut off each side. The whole picture is shown instead, in
        // its own proportions.
        if ["l", "t", "r", "b"]
            .iter()
            .any(|s| crop.num(s).is_some_and(|v| v.abs() > 1000.0))
        {
            let ratio = data.px_height as f32 / data.px_width as f32;
            p.height = (p.width * ratio).clamp(1.0, 5000.0);
            warnings.add(Warning::PicturePlacement);
        }
    }
    if let Some(blip) = fill.and_then(|f| f.child("blip")) {
        for e in blip.kids() {
            match e.local() {
                "grayscl" => p.recolor = Recolor::Grayscale,
                "duotone" => p.recolor = Recolor::Sepia,
                "alphaModFix" => {
                    let opaque = e.num("amt").unwrap_or(100_000.0) / 1000.0;
                    p.transparency = (100.0 - opaque).clamp(0.0, 100.0);
                }
                "lum" => {
                    let v = |n: &str| (e.num(n).unwrap_or(0.0) / 1000.0).clamp(-100.0, 100.0);
                    p.brightness = v("bright");
                    p.contrast = v("contrast");
                }
                _ => {}
            }
        }
    }
    if frame.local() == "anchor" && !grouped {
        place(&mut p, frame, column, warnings);
    }
    p
}

/// As large as the picture is at 96 pixels an inch, for files that don't say.
pub(crate) fn natural_size(data: &ImageData) -> (f32, f32) {
    (data.px_width as f32 * 0.75, data.px_height as f32 * 0.75)
}

/// Wrapping and position of an anchored picture.
fn place(p: &mut ImageProps, anchor: Node, column: Column, warnings: &Warnings) {
    p.wrap = if anchor.child("wrapTopAndBottom").is_some() {
        Wrap::Break
    } else if anchor.child("wrapNone").is_some() {
        if matches!(anchor.attr("behindDoc"), Some("1" | "true")) {
            Wrap::Behind
        } else {
            Wrap::Front
        }
    } else {
        Wrap::Wrap
    };
    // The editor places the rotated picture's bounding box, Word the unrotated frame.
    let r = p.rotation.to_radians();
    let (s, c) = (r.sin().abs(), r.cos().abs());
    let (fw, fh) = (p.width * c + p.height * s, p.width * s + p.height * c);
    let (dx, dy) = ((fw - p.width) / 2.0, (fh - p.height) / 2.0);
    let offset = |pos: Node| {
        let v = pos.child("posOffset")?.text().and_then(number)?;
        Some(v / EMU)
    };

    if let Some(h) = anchor.child("positionH") {
        // The stretch the position is in, from the left margin.
        let (from, width) = match h.attr("relativeFrom") {
            Some("page") => (-column.margin_left, column.page_width),
            Some("leftMargin" | "insideMargin") => (-column.margin_left, column.margin_left),
            Some("rightMargin" | "outsideMargin") => (
                column.width,
                column.page_width - column.margin_left - column.width,
            ),
            _ => (0.0, column.width),
        };
        p.x = match h.child("align").and_then(|a| a.text()).map(str::trim) {
            Some("center") => from + (width - fw) / 2.0,
            Some("right" | "outside") => from + width - fw,
            Some(_) => from,
            None => from + offset(h).unwrap_or(0.0) - dx,
        };
    }
    // A picture that breaks the text has no vertical position in the editor.
    if let Some(v) = anchor.child("positionV").filter(|_| p.wrap != Wrap::Break) {
        match v.attr("relativeFrom") {
            Some("paragraph" | "line") | None => {
                p.y = offset(v).map_or(0.0, |y| y - dy);
            }
            // Where its paragraph ends up on the page isn't known here: it stays with the
            // paragraph.
            _ => warnings.add(Warning::PicturePlacement),
        }
    }
    let limit = |v: f32| v.clamp(-5000.0, 5000.0);
    (p.x, p.y) = (limit(p.x), limit(p.y));
}

/// The size in an old (VML) picture's CSS-like style.
pub(crate) fn vml_size(shape: Node) -> Option<(f32, f32)> {
    let style = shape.attr("style")?;
    let get = |name: &str| {
        style
            .split(';')
            .filter_map(|d| d.split_once(':'))
            .find(|(k, _)| k.trim().eq_ignore_ascii_case(name))
            .and_then(|(_, v)| length(v))
            .filter(|v| *v > 0.0)
    };
    Some((get("width")?, get("height")?))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sizes_from_headers() {
        let mut png = b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR".to_vec();
        png.extend([0, 0, 0, 7, 0, 0, 0, 9]);
        let p = picture(png).unwrap();
        assert_eq!((p.px_width, p.px_height), (7, 9));

        // An APP0 segment of 4 bytes, then a progressive frame header.
        let jpeg = [
            0xFF, 0xD8, 0xFF, 0xE0, 0, 4, 1, 2, 0xFF, 0xC2, 0, 11, 8, 0, 5, 0, 6, 1, 0, 0, 0,
        ];
        let p = picture(jpeg.to_vec()).unwrap();
        assert_eq!(
            (p.mime.as_str(), p.px_width, p.px_height),
            ("image/jpeg", 6, 5)
        );

        assert!(picture(b"GIF89a\x01\0\x01\0".to_vec()).is_none());
        assert!(picture(vec![0xFF, 0xD8, 0xFF, 0xE0]).is_none());
        assert!(picture(vec![0xFF, 0xD8, 0xFF, 0xE0, 0, 0]).is_none());
    }
}
