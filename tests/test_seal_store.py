from __future__ import annotations

import io
from pathlib import Path

from PIL import Image

from pdf_seal.seal_store import SealStore, remove_white_background


def test_default_seals_present(tmp_path: Path) -> None:
    store = SealStore(seals_dir=tmp_path, seed_defaults=True)
    seals = store.list_seals()
    ids = {s.id for s in seals}
    assert "demo_seal" in ids
    demo = store.match_seal_for_text("甲方：示例信息科技有限公司")
    assert demo is not None and demo.id == "demo_seal"


def test_remove_white_bg_and_crud(tmp_path: Path) -> None:
    store = SealStore(seals_dir=tmp_path)
    img = Image.new("RGB", (80, 80), (255, 255, 255))
    for x in range(25, 55):
        for y in range(25, 55):
            img.putpixel((x, y), (220, 20, 20))
    bg_cleaned = remove_white_background(img)
    assert bg_cleaned.getpixel((0, 0))[3] == 0
    assert bg_cleaned.getpixel((40, 40))[3] > 200

    buf = io.BytesIO()
    img.save(buf, format="PNG")

    added = store.add_seal(
        name="测试公章",
        company_name="测试科技有限公司",
        image_bytes=buf.getvalue(),
        original_filename="test_seal.png",
        aliases=["测试科技"],
    )
    # Tightly trimmed around the 30x30 red region
    assert added.image_width == 30
    assert added.image_height == 30
    _, img_path = store.get_seal(added.id)  # type: ignore[misc]
    cleaned = Image.open(img_path).convert("RGBA")
    assert cleaned.getpixel((15, 15))[3] > 200

    updated = store.update_seal(added.id, company_name="新测试有限公司")
    assert updated is not None and updated.company_name == "新测试有限公司"
    assert store.delete_seal(added.id) is True
    assert store.get_seal(added.id) is None
