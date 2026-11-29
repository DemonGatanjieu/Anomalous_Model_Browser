use base64::{Engine, engine::general_purpose::STANDARD};
use image::{ImageReader, Rgb, RgbImage, codecs::jpeg::JpegEncoder, imageops};
use serde::{Deserialize, Serialize};
use std::{error::Error, path::PathBuf};

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Query {
    paths: Vec<PathBuf>,
    region: [f64; 4],
    size: u32,
    grid: bool,
}

#[derive(Serialize)]
pub struct Sheet {
    data: String,
    panels: Vec<Panel>,
}

#[derive(Serialize)]
struct Panel {
    source_px: [u32; 2],
    crop_px: [u32; 4],
    sheet_xywh: [u32; 4],
}

type Result<T> = std::result::Result<T, Box<dyn Error>>;
const GUTTER: u32 = 22;
const DIGITS: [u16; 10] = [
    0o75557, 0o26227, 0o71747, 0o71717, 0o55711, 0o74717, 0o74757, 0o71111, 0o75757, 0o75717,
];

fn label(sheet: &mut RgbImage, mut x: u32, y: u32, number: u32) {
    for digit in number.to_string().bytes() {
        let bits = DIGITS[(digit - b'0') as usize];
        for row in 0..5 {
            for col in 0..3 {
                if bits & (1 << (14 - row * 3 - col)) != 0 {
                    sheet.put_pixel(x + col, y + row, Rgb([245; 3]));
                }
            }
        }
        x += 4;
    }
}

fn ruler(sheet: &mut RgbImage, panel: &Panel) {
    let [x, y, w, h] = panel.sheet_xywh;
    for axis in 0..2 {
        let left = panel.crop_px[axis];
        let right = panel.crop_px[axis + 2];
        let length = [w, h][axis];
        let mut previous = None;
        for pct in (0..=100).step_by(10) {
            let src = f64::from(panel.source_px[axis]) * f64::from(pct) / 100.;
            if src < left.into() || src >= right.into() {
                continue;
            }
            let at = ((src - f64::from(left)) * f64::from(length) / f64::from(right - left)) as u32;
            if previous.is_some_and(|last| at - last < 16) {
                continue;
            }
            previous = Some(at);
            if axis == 0 {
                label(sheet, (x + at).min(sheet.width() - 12), y - 10, pct);
            } else {
                label(sheet, x - 17, (y + at).min(sheet.height() - 5), pct);
            }
            for t in (0..[h, w][axis]).step_by(5) {
                let (px, py) = if axis == 0 {
                    (x + at, y + t)
                } else {
                    (x + t, y + at)
                };
                let p = sheet.get_pixel_mut(px, py);
                let v = if p.0.iter().map(|v| u32::from(*v)).sum::<u32>() > 384 {
                    35
                } else {
                    220
                };
                *p = Rgb([v; 3]);
            }
        }
    }
}

pub fn render(query: Query) -> Result<Sheet> {
    let count = query.paths.len() as u32;
    let [x, y, w, h] = query.region;
    if !(1..=4).contains(&count)
        || !(256..=1024).contains(&query.size)
        || !query.region.iter().all(|v| (0.0..=1.0).contains(v))
        || w == 0.
        || h == 0.
    {
        return Err("Expected 1-4 images, size 256-1024 and a positive fractional crop.".into());
    }
    let cols = count.min(2);
    let cell = query.size / cols;
    let pad = if query.grid { GUTTER } else { 0 };
    let mut sheet = RgbImage::from_pixel(cell * cols, cell * count.div_ceil(cols), Rgb([28; 3]));
    let mut panels = Vec::new();
    for (index, path) in query.paths.iter().enumerate() {
        let mut reader = ImageReader::open(path)?.with_guessed_format()?;
        let mut limits = image::Limits::default();
        limits.max_alloc = Some(192 << 20);
        reader.limits(limits);
        let decoder = reader.into_decoder()?;
        let (sw, sh) = image::ImageDecoder::dimensions(&decoder);
        if u64::from(sw) * u64::from(sh) > 32_000_000 {
            return Err("Image exceeds 32 megapixels.".into());
        }
        let (left, top) = (
            (x * f64::from(sw)).round() as u32,
            (y * f64::from(sh)).round() as u32,
        );
        let (right, bottom) = (
            ((x + w).min(1.) * f64::from(sw)).round() as u32,
            ((y + h).min(1.) * f64::from(sh)).round() as u32,
        );
        if right - left < 8 || bottom - top < 8 {
            return Err("Crop must be at least 8 pixels across.".into());
        }
        let image = image::DynamicImage::from_decoder(decoder)?;
        let part = image.crop_imm(left, top, right - left, bottom - top);
        drop(image);
        let limit = cell - pad;
        let tile = part
            .resize(
                limit.min((right - left) * 4),
                limit.min((bottom - top) * 4),
                imageops::FilterType::Triangle,
            )
            .into_rgb8();
        let ix = index as u32;
        let (tx, ty) = (cell * (ix % cols) + pad, cell * (ix / cols) + pad);
        imageops::replace(&mut sheet, &tile, i64::from(tx), i64::from(ty));
        let panel = Panel {
            source_px: [sw, sh],
            crop_px: [left, top, right, bottom],
            sheet_xywh: [tx, ty, tile.width(), tile.height()],
        };
        panels.push(panel);
    }
    let height = panels
        .iter()
        .map(|p| p.sheet_xywh[1] + p.sheet_xywh[3])
        .max()
        .unwrap();
    let width = panels
        .iter()
        .map(|p| p.sheet_xywh[0] + p.sheet_xywh[2])
        .max()
        .unwrap();
    let mut sheet = imageops::crop_imm(&sheet, 0, 0, width, height).to_image();
    if query.grid {
        for p in &panels {
            ruler(&mut sheet, p);
        }
    }
    let mut jpeg = Vec::new();
    JpegEncoder::new_with_quality(&mut jpeg, 86).encode_image(&sheet)?;
    Ok(Sheet {
        data: STANDARD.encode(jpeg),
        panels,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_cropped_grid_marks_original_percent_not_crop_percent() {
        let mut image = RgbImage::from_pixel(120, 120, Rgb([100; 3]));
        ruler(
            &mut image,
            &Panel {
                source_px: [800, 500],
                crop_px: [420, 250, 620, 350],
                sheet_xywh: [22, 22, 80, 80],
            },
        );
        // 60% of the 800px original is at x=480, 24 display px into this crop.
        assert_eq!(image.get_pixel(46, 27), &Rgb([220; 3]));
        assert_eq!(image.get_pixel(38, 27), &Rgb([100; 3]));
    }
}
