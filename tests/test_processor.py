from __future__ import annotations

from pathlib import Path

import pymupdf as fitz

from pdf_seal.models import StampPlacement, StraddleStampConfig, WatermarkConfig
from pdf_seal.processor import parse_page_spec, process_pdf_bytes, render_page_png
from pdf_seal.seal_store import SealStore


def _blank_two_page_pdf() -> bytes:
    doc = fitz.open()
    doc.new_page()
    doc.new_page()
    data = doc.tobytes()
    doc.close()
    return data


def test_parse_page_spec() -> None:
    assert parse_page_spec("all", 4) == [1, 2, 3, 4]
    assert parse_page_spec("first", 4) == [1]
    assert parse_page_spec("last", 4) == [4]
    assert parse_page_spec("1, 3-4", 5) == [1, 3, 4]


def test_stamp_straddle_and_watermark(tmp_path: Path) -> None:
    store = SealStore(seals_dir=tmp_path, seed_defaults=True)
    raw_pdf = _blank_two_page_pdf()
    stamps = [
        StampPlacement(
            id="s1",
            seal_id="demo_seal",
            page=1,
            x_pt=300,
            y_pt=500,
            diameter_mm=42,
            opacity=0.85,
            rotation_deg=10,
        )
    ]
    wm = WatermarkConfig(
        enabled=True,
        text="内部资料 严禁外传",
        mode="tiled",
        font_size=26,
        angle_deg=-30,
        opacity=0.18,
        pages="all",
    )
    straddle = StraddleStampConfig(
        enabled=True,
        seal_id="demo_seal",
        edge="right",
        y_ratio=0.5,
        diameter_mm=40,
    )
    out_bytes = process_pdf_bytes(raw_pdf, store, stamps=stamps, watermark=wm, straddle=straddle)
    assert len(out_bytes) > 0

    out_doc = fitz.open(stream=out_bytes, filetype="pdf")
    try:
        assert len(out_doc) == 2
        # Page 1 has main stamp + straddle strip (2 images), Page 2 has straddle strip (1 image)
        assert len(out_doc[0].get_images()) == 2
        assert len(out_doc[1].get_images()) == 1
        assert "内部资料" in out_doc[0].get_text()
        assert "内部资料" in out_doc[1].get_text()
    finally:
        out_doc.close()

    png = render_page_png(out_bytes, page_num=1, dpi=96)
    assert png.startswith(b"\x89PNG")
