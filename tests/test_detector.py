from __future__ import annotations

from pathlib import Path

import pymupdf as fitz

from pdf_seal.detector import detect_positions
from pdf_seal.processor import find_cjk_font_path
from pdf_seal.seal_store import SealStore


def _make_sample_contract_pdf() -> bytes:
    doc = fitz.open()
    page = doc.new_page()
    font_path = find_cjk_font_path()
    font = fitz.Font(fontfile=font_path) if font_path else fitz.Font("china-s")
    tw = fitz.TextWriter(page.rect)
    lines = [
        (72, 100, "合作协议书"),
        (72, 160, "甲方：示例信息科技有限公司"),
        (72, 200, "乙方：星辰数字科技有限责任公司"),
        (72, 250, "丙方：苏州示例智能制造有限公司"),
        (72, 620, "甲方（盖章）：示例信息科技有限公司"),
        (72, 680, "乙方（盖章）："),
    ]
    for x, y, text in lines:
        tw.append((x, y), text, font=font, fontsize=14)
    tw.write_text(page)
    doc.subset_fonts()
    data = doc.tobytes()
    doc.close()
    return data


def test_detect_companies_and_anchors(tmp_path: Path) -> None:
    store = SealStore(seals_dir=tmp_path, seed_defaults=True)
    pdf_bytes = _make_sample_contract_pdf()
    doc = fitz.open(stream=pdf_bytes, filetype="pdf")
    try:
        res = detect_positions(
            doc,
            store,
            target_companies=["苏州示例智能制造有限公司"],
            keywords=["丙方"],
        )
    finally:
        doc.close()

    assert res.page_count == 1
    assert "示例信息科技有限公司" in res.detected_companies
    assert "星辰数字科技有限责任公司" in res.detected_companies
    assert "苏州示例智能制造有限公司" in res.detected_companies

    demo_matches = [c for c in res.candidates if c.suggested_seal_id == "demo_seal"]
    assert len(demo_matches) >= 1
    assert any(c.kind == "anchor" and "盖章" in c.matched_text for c in res.candidates)
    assert any(c.kind == "custom" and c.matched_text == "丙方" for c in res.candidates)
