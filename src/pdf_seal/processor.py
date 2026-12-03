from __future__ import annotations

import io
import math
import os
from pathlib import Path
from typing import Iterable

import pymupdf as fitz
from PIL import Image, ImageDraw, ImageFont

from pdf_seal.models import (
    DetectionCandidate,
    StampPlacement,
    StraddleStampConfig,
    WatermarkConfig,
)
from pdf_seal.seal_store import SealStore, remove_white_background, trim_transparent_margins

MM_TO_PT = 72.0 / 25.4
PT_TO_MM = 25.4 / 72.0

CJK_FONT_CANDIDATES = [
    "/System/Library/Fonts/STHeiti Medium.ttc",
    "/System/Library/Fonts/STHeiti Light.ttc",
    "/System/Library/Fonts/Hiragino Sans GB.ttc",
    "/System/Library/Fonts/PingFang.ttc",
    "/System/Library/Fonts/Supplemental/Songti.ttc",
    "/System/Library/Fonts/Supplemental/Arial Unicode.ttf",
    "/Library/Fonts/Arial Unicode.ttf",
    "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",
    "/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc",
]


def find_cjk_font_path() -> str | None:
    env_font = os.environ.get("PDF_SEAL_FONT")
    if env_font and Path(env_font).is_file():
        return env_font
    for path in CJK_FONT_CANDIDATES:
        if Path(path).is_file():
            return path
    return None


def parse_hex_color(color_str: str) -> tuple[float, float, float]:
    s = color_str.strip().lstrip("#")
    if len(s) == 3:
        s = "".join(c * 2 for c in s)
    if len(s) != 6:
        return (0.39, 0.45, 0.55)
    try:
        r = int(s[0:2], 16) / 255.0
        g = int(s[2:4], 16) / 255.0
        b = int(s[4:6], 16) / 255.0
        return (r, g, b)
    except ValueError:
        return (0.39, 0.45, 0.55)


def parse_page_spec(spec: str, page_count: int) -> list[int]:
    """Parse 'all', 'first', 'last', or '1,3-5' into sorted 1-based page numbers."""
    if page_count <= 0:
        return []
    clean = (spec or "all").strip().lower()
    if clean in ("", "all", "*"):
        return list(range(1, page_count + 1))
    if clean == "first":
        return [1]
    if clean == "last":
        return [page_count]

    pages: set[int] = set()
    for part in clean.split(","):
        part = part.strip()
        if not part:
            continue
        if "-" in part:
            bounds = part.split("-", 1)
            try:
                start = int(bounds[0].strip())
                end = int(bounds[1].strip())
            except ValueError:
                continue
            if start > end:
                start, end = end, start
            for p in range(max(1, start), min(page_count, end) + 1):
                pages.add(p)
        else:
            try:
                p = int(part)
                if 1 <= p <= page_count:
                    pages.add(p)
            except ValueError:
                continue
    return sorted(pages)


def prepare_seal_png(
    image_path: Path,
    opacity: float = 0.9,
    rotation_deg: float = 0.0,
) -> tuple[bytes, int, int, int, int]:
    """Return (png_bytes, out_w, out_h, base_w, base_h) with transparency, opacity, and rotation."""
    opacity = max(0.05, min(1.0, float(opacity)))
    with Image.open(image_path) as raw:
        rgba = trim_transparent_margins(remove_white_background(raw))
        base_w, base_h = rgba.size
        if opacity < 0.999:
            r, g, b, a = rgba.split()
            a = a.point(lambda px: int(px * opacity))
            rgba = Image.merge("RGBA", (r, g, b, a))
        if abs(rotation_deg) > 0.01:
            # PIL rotate is counter-clockwise; negate for intuitive clockwise degrees
            rgba = rgba.rotate(-rotation_deg, resample=Image.Resampling.BICUBIC, expand=True)
        out_w, out_h = rgba.size
        buf = io.BytesIO()
        rgba.save(buf, format="PNG")
        return buf.getvalue(), out_w, out_h, base_w, base_h


def candidate_to_placement(
    candidate: DetectionCandidate,
    seal_id: str,
    diameter_mm: float = 42.0,
    opacity: float = 0.9,
    align: str = "center",
    offset_x_mm: float = 0.0,
    offset_y_mm: float = 0.0,
    placement_id: str | None = None,
) -> StampPlacement:
    x0, y0, x1, y1 = candidate.bbox
    cx = (x0 + x1) / 2.0
    cy = (y0 + y1) / 2.0
    radius_pt = (diameter_mm * MM_TO_PT) / 2.0

    if align == "right":
        cx = x1 + radius_pt * 0.75
    elif align == "left":
        cx = x0 - radius_pt * 0.75
    elif align == "below":
        cy = y1 + radius_pt * 0.75
    elif align == "above":
        cy = y0 - radius_pt * 0.75

    cx += offset_x_mm * MM_TO_PT
    cy += offset_y_mm * MM_TO_PT

    return StampPlacement(
        id=placement_id or f"stamp_{candidate.id}",
        seal_id=seal_id,
        page=candidate.page,
        x_pt=round(cx, 2),
        y_pt=round(cy, 2),
        diameter_mm=diameter_mm,
        opacity=opacity,
        rotation_deg=0.0,
        company_name=candidate.suggested_company_name or candidate.matched_text,
    )


def apply_stamps(
    doc: fitz.Document,
    seal_store: SealStore,
    stamps: Iterable[StampPlacement],
) -> int:
    """Stamp all placements onto the PDF document. Returns count of applied stamps."""
    cache: dict[tuple[str, float, float], tuple[bytes, int, int, int, int]] = {}
    applied = 0
    for stamp in stamps:
        if stamp.page < 1 or stamp.page > len(doc):
            continue
        found = seal_store.get_seal(stamp.seal_id)
        if not found:
            continue
        _, img_path = found
        key = (str(img_path), round(stamp.opacity, 3), round(stamp.rotation_deg, 2))
        if key not in cache:
            cache[key] = prepare_seal_png(img_path, opacity=stamp.opacity, rotation_deg=stamp.rotation_deg)
        png_bytes, out_w, out_h, base_w, base_h = cache[key]

        base_width_pt = stamp.diameter_mm * MM_TO_PT
        scale = base_width_pt / max(1, base_w)
        width_pt = out_w * scale
        height_pt = out_h * scale

        rect = fitz.Rect(
            stamp.x_pt - width_pt / 2.0,
            stamp.y_pt - height_pt / 2.0,
            stamp.x_pt + width_pt / 2.0,
            stamp.y_pt + height_pt / 2.0,
        )
        page = doc[stamp.page - 1]
        page.insert_image(rect, stream=png_bytes, overlay=True)
        applied += 1
    return applied


def apply_straddle_stamp(
    doc: fitz.Document,
    seal_store: SealStore,
    config: StraddleStampConfig,
) -> int:
    """Apply a cross-page straddle stamp (骑缝章) split evenly across selected pages."""
    if not config.enabled or not config.seal_id:
        return 0
    pages = parse_page_spec(config.pages, len(doc))
    if len(pages) < 2:
        return 0
    found = seal_store.get_seal(config.seal_id)
    if not found:
        return 0
    _, img_path = found

    opacity = max(0.05, min(1.0, float(config.opacity)))
    with Image.open(img_path) as raw:
        rgba = trim_transparent_margins(remove_white_background(raw))
        if opacity < 0.999:
            r, g, b, a = rgba.split()
            a = a.point(lambda px: int(px * opacity))
            rgba = Image.merge("RGBA", (r, g, b, a))

        img_w, img_h = rgba.size
        total_w_pt = config.diameter_mm * MM_TO_PT
        total_h_pt = total_w_pt * (img_h / max(1, img_w))
        n = len(pages)
        strip_w_pt = total_w_pt / n

        for idx, page_num in enumerate(pages):
            x0_px = int(round(idx * img_w / n))
            x1_px = int(round((idx + 1) * img_w / n))
            if x1_px <= x0_px:
                x1_px = min(img_w, x0_px + 1)
            strip = rgba.crop((x0_px, 0, x1_px, img_h))
            buf = io.BytesIO()
            strip.save(buf, format="PNG")

            page = doc[page_num - 1]
            pw, ph = page.rect.width, page.rect.height
            cy = max(total_h_pt / 2.0, min(ph - total_h_pt / 2.0, config.y_ratio * ph))
            if config.edge == "left":
                rect = fitz.Rect(0, cy - total_h_pt / 2.0, strip_w_pt, cy + total_h_pt / 2.0)
            else:
                rect = fitz.Rect(pw - strip_w_pt, cy - total_h_pt / 2.0, pw, cy + total_h_pt / 2.0)
            page.insert_image(rect, stream=buf.getvalue(), overlay=True)
    return len(pages)


def _render_watermark_png_fallback(
    text: str,
    font_size: float,
    angle_deg: float,
    opacity: float,
    color_hex: str,
    font_path: str | None,
) -> tuple[bytes, float, float]:
    """Fallback high-DPI PNG watermark tile if vector font embedding is unavailable."""
    scale = 2.0
    px_size = max(12, int(font_size * scale))
    try:
        font = ImageFont.truetype(font_path, px_size) if font_path else ImageFont.load_default()
    except Exception:
        font = ImageFont.load_default()

    dummy = Image.new("RGBA", (10, 10))
    draw = ImageDraw.Draw(dummy)
    bbox = draw.textbbox((0, 0), text, font=font)
    tw = max(10, bbox[2] - bbox[0] + 16)
    th = max(10, bbox[3] - bbox[1] + 16)

    r_f, g_f, b_f = parse_hex_color(color_hex)
    alpha_val = max(5, min(255, int(opacity * 255)))
    fill = (int(r_f * 255), int(g_f * 255), int(b_f * 255), alpha_val)

    tile = Image.new("RGBA", (tw, th), (0, 0, 0, 0))
    tdraw = ImageDraw.Draw(tile)
    tdraw.text((8 - bbox[0], 8 - bbox[1]), text, font=font, fill=fill)
    if abs(angle_deg) > 0.01:
        tile = tile.rotate(-angle_deg, resample=Image.Resampling.BICUBIC, expand=True)

    buf = io.BytesIO()
    tile.save(buf, format="PNG")
    return buf.getvalue(), tile.width / scale, tile.height / scale


def apply_watermark(doc: fitz.Document, config: WatermarkConfig) -> int:
    """Apply vector (with CJK font) or fallback image watermark to specified PDF pages."""
    if not config.enabled or not config.text.strip():
        return 0
    pages = parse_page_spec(config.pages, len(doc))
    if not pages:
        return 0

    text = config.text.strip()
    opacity = max(0.02, min(1.0, float(config.opacity)))
    color = parse_hex_color(config.color)
    font_size = max(8.0, min(160.0, float(config.font_size)))
    font_path = find_cjk_font_path()

    font_obj: fitz.Font | None = None
    if font_path:
        try:
            font_obj = fitz.Font(fontfile=font_path)
        except Exception:
            font_obj = None
    if font_obj is None:
        try:
            font_obj = fitz.Font("china-s")
        except Exception:
            font_obj = None

    fallback_tile: tuple[bytes, float, float] | None = None
    if font_obj is None:
        fallback_tile = _render_watermark_png_fallback(
            text=text,
            font_size=font_size,
            angle_deg=config.angle_deg,
            opacity=opacity,
            color_hex=config.color,
            font_path=font_path,
        )

    for page_num in pages:
        page = doc[page_num - 1]
        pw, ph = page.rect.width, page.rect.height

        if config.mode == "center":
            centers = [(pw / 2.0, ph / 2.0)]
        else:
            sx = max(80.0, float(config.spacing_x))
            sy = max(60.0, float(config.spacing_y))
            centers = []
            row = 0
            y = -sy * 0.2
            while y <= ph + sy * 0.5:
                x_offset = (sx / 2.0) if (row % 2 == 1) else 0.0
                x = -sx * 0.2 + x_offset
                while x <= pw + sx * 0.5:
                    centers.append((x, y))
                    x += sx
                y += sy
                row += 1

        if font_obj is not None:
            text_len = font_obj.text_length(text, fontsize=font_size)
            rot_matrix = fitz.Matrix(-config.angle_deg)
            for cx, cy in centers:
                single = fitz.TextWriter(page.rect)
                origin = fitz.Point(cx - text_len / 2.0, cy + font_size * 0.35)
                single.append(origin, text, font=font_obj, fontsize=font_size)
                single.write_text(
                    page,
                    color=color,
                    opacity=opacity,
                    overlay=True,
                    morph=(fitz.Point(cx, cy), rot_matrix),
                )
        elif fallback_tile is not None:
            png_bytes, tile_w, tile_h = fallback_tile
            for cx, cy in centers:
                rect = fitz.Rect(cx - tile_w / 2.0, cy - tile_h / 2.0, cx + tile_w / 2.0, cy + tile_h / 2.0)
                page.insert_image(rect, stream=png_bytes, overlay=True)

    return len(pages)


def process_pdf_bytes(
    pdf_bytes: bytes,
    seal_store: SealStore,
    stamps: Iterable[StampPlacement] = (),
    watermark: WatermarkConfig | None = None,
    straddle: StraddleStampConfig | None = None,
) -> bytes:
    """Apply stamps, straddle stamp, and watermark to PDF bytes and return new PDF bytes."""
    doc = fitz.open(stream=pdf_bytes, filetype="pdf")
    try:
        wm_applied = 0
        if watermark and watermark.enabled:
            wm_applied = apply_watermark(doc, watermark)
        if straddle and straddle.enabled:
            apply_straddle_stamp(doc, seal_store, straddle)
        apply_stamps(doc, seal_store, stamps)
        if wm_applied > 0:
            try:
                doc.subset_fonts()
            except Exception:
                pass
        return doc.tobytes(garbage=3, deflate=True)
    finally:
        doc.close()


def render_page_png(pdf_bytes: bytes, page_num: int, dpi: int = 144) -> bytes:
    """Render a 1-based page number to PNG bytes."""
    doc = fitz.open(stream=pdf_bytes, filetype="pdf")
    try:
        if page_num < 1 or page_num > len(doc):
            raise IndexError(f"Page {page_num} out of range (1..{len(doc)})")
        page = doc[page_num - 1]
        zoom = dpi / 72.0
        pix = page.get_pixmap(matrix=fitz.Matrix(zoom, zoom), alpha=False)
        return pix.tobytes("png")
    finally:
        doc.close()
