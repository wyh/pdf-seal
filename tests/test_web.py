from __future__ import annotations

from pathlib import Path

import pymupdf as fitz
from fastapi.testclient import TestClient

from pdf_seal.processor import find_cjk_font_path
from pdf_seal.seal_store import SealStore
from pdf_seal.web.app import create_app


def _sample_pdf_bytes() -> bytes:
    doc = fitz.open()
    page = doc.new_page()
    font_path = find_cjk_font_path()
    font = fitz.Font(fontfile=font_path) if font_path else fitz.Font("china-s")
    tw = fitz.TextWriter(page.rect)
    tw.append((80, 120), "甲方：示例信息科技有限公司", font=font, fontsize=14)
    tw.append((80, 200), "乙方（盖章）：定制科技公司", font=font, fontsize=14)
    tw.write_text(page)
    doc.subset_fonts()
    data = doc.tobytes()
    doc.close()
    return data


def test_web_upload_detect_and_export(tmp_path: Path) -> None:
    app = create_app(SealStore(seals_dir=tmp_path, seed_defaults=True))
    client = TestClient(app)

    # Homepage & vendored client-side PDF libs & demo seal static asset
    home = client.get("/")
    assert home.status_code == 200
    assert "PDF 电子签章与水印工作台" in home.text
    assert client.get("/demo_seal.png").status_code == 200
    assert client.get("/vendor/pdf-lib.min.js").status_code == 200
    assert client.get("/vendor/pdf.min.js").status_code == 200
    assert client.get("/vendor/pdf.worker.min.js").status_code == 200

    # List seals
    seals_res = client.get("/api/seals")
    assert seals_res.status_code == 200
    seals = seals_res.json()
    assert len(seals) >= 1

    # Upload PDF
    pdf_bytes = _sample_pdf_bytes()
    up_res = client.post(
        "/api/pdfs/upload",
        files={"file": ("contract.pdf", pdf_bytes, "application/pdf")},
    )
    assert up_res.status_code == 200
    payload = up_res.json()
    doc_id = payload["doc_id"]
    assert "示例信息科技有限公司" in payload["detection"]["detected_companies"]

    # Re-detect with user-specified company name
    redetect = client.post(
        f"/api/pdfs/{doc_id}/detect",
        json={"target_companies": ["定制科技公司"], "keywords": [], "include_default_anchors": True},
    )
    assert redetect.status_code == 200
    cands = redetect.json()["candidates"]
    assert any(c["matched_text"] == "定制科技公司" for c in cands)

    # Render page image
    page_img = client.get(f"/api/pdfs/{doc_id}/pages/1?dpi=96")
    assert page_img.status_code == 200
    assert page_img.content.startswith(b"\x89PNG")

    # Export signed PDF with watermark
    export_res = client.post(
        f"/api/pdfs/{doc_id}/export",
        json={
            "stamps": [
                {
                    "id": "st1",
                    "seal_id": "demo_seal",
                    "page": 1,
                    "x_pt": 220,
                    "y_pt": 120,
                    "diameter_mm": 42,
                    "opacity": 0.9,
                    "rotation_deg": 0,
                }
            ],
            "watermark": {
                "enabled": True,
                "text": "测试水印",
                "mode": "tiled",
                "font_size": 24,
                "angle_deg": -30,
                "opacity": 0.15,
                "color": "#64748B",
                "pages": "all",
            },
            "output_filename": "contract_signed.pdf",
        },
    )
    assert export_res.status_code == 200
    assert export_res.headers["content-type"] == "application/pdf"
    assert export_res.content.startswith(b"%PDF")


def test_web_password_auth(tmp_path: Path) -> None:
    app = create_app(SealStore(seals_dir=tmp_path, seed_defaults=True), access_password="secret-pass-123")
    client = TestClient(app)

    # Health & auth status are accessible without login
    assert client.get("/api/health").status_code == 200
    st = client.get("/api/auth/status").json()
    assert st == {"auth_enabled": True, "authenticated": False}

    # Protected endpoints reject unauthenticated requests
    assert client.get("/api/seals").status_code == 401
    assert client.get("/api/seals/demo_seal/image").status_code == 401
    assert (
        client.post(
            "/api/pdfs/upload",
            files={"file": ("a.pdf", _sample_pdf_bytes(), "application/pdf")},
        ).status_code
        == 401
    )

    # Wrong password returns 401
    bad = client.post("/api/auth/login", json={"password": "wrong"})
    assert bad.status_code == 401

    # Correct password sets session cookie and unlocks API
    ok = client.post("/api/auth/login", json={"password": "secret-pass-123"})
    assert ok.status_code == 200
    assert ok.json()["authenticated"] is True
    assert client.get("/api/seals").status_code == 200
    assert client.get("/api/seals/demo_seal/image").status_code == 200

    # Logout locks again
    assert client.post("/api/auth/logout").status_code == 200
    assert client.get("/api/seals").status_code == 401

    # Rate-limits after 5 failed attempts
    for _ in range(5):
        client.post("/api/auth/login", json={"password": "bad"})
    throttled = client.post("/api/auth/login", json={"password": "secret-pass-123"})
    assert throttled.status_code == 429
