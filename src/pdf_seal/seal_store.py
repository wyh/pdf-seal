from __future__ import annotations

import io
import json
import os
import re
import shutil
import uuid
from pathlib import Path

from PIL import Image

from pdf_seal.models import SealInfo

DEFAULTS_DIR = Path(__file__).resolve().parent / "defaults"


def default_seals_dir() -> Path:
    env_dir = os.environ.get("PDF_SEAL_DIR")
    if env_dir:
        return Path(env_dir).expanduser().resolve()
    pkg_root = Path(__file__).resolve().parents[2]
    if (pkg_root / "pyproject.toml").is_file():
        return pkg_root / "data" / "seals"
    return (Path.home() / ".pdf-seal" / "seals").resolve()


def remove_white_background(img: Image.Image, threshold: int = 232) -> Image.Image:
    """Convert white/near-white background to transparent alpha while preserving red/ink pixels."""
    rgba = img.convert("RGBA")
    # Fast alpha histogram check: if >15% pixels already transparent, preserve existing alpha
    alpha_hist = rgba.getchannel("A").histogram()
    total_px = rgba.width * rgba.height
    transparent_count = sum(alpha_hist[:200])
    if total_px > 0 and transparent_count > total_px * 0.15:
        return rgba

    try:
        import numpy as np

        arr = np.array(rgba, dtype=np.uint8)
        rgb = arr[:, :, :3].astype(np.int16)
        a = arr[:, :, 3].astype(np.float32)
        brightness = rgb.min(axis=2)
        chroma = rgb.max(axis=2) - brightness

        hard_bg = (brightness >= threshold) & (chroma < 30)
        soft_bg = (~hard_bg) & (brightness >= threshold - 25) & (chroma < 35)

        a = np.where(hard_bg, 0.0, a)
        if np.any(soft_bg):
            factor = np.clip((threshold - brightness) / 25.0, 0.0, 1.0)
            a = np.where(soft_bg, a * factor, a)

        arr[:, :, 3] = np.clip(a, 0, 255).astype(np.uint8)
        return Image.fromarray(arr, mode="RGBA")
    except ImportError:
        pixels = list(rgba.tobytes())
        new_bytes = bytearray(len(pixels))
        for i in range(0, len(pixels), 4):
            r, g, b, a = pixels[i], pixels[i + 1], pixels[i + 2], pixels[i + 3]
            if a == 0:
                new_bytes[i : i + 4] = (r, g, b, 0)
                continue
            brightness = min(r, g, b)
            chroma = max(r, g, b) - min(r, g, b)
            if brightness >= threshold and chroma < 30:
                new_bytes[i : i + 4] = (r, g, b, 0)
            elif brightness >= threshold - 25 and chroma < 35:
                factor = max(0.0, min(1.0, (threshold - brightness) / 25.0))
                new_bytes[i : i + 4] = (r, g, b, int(a * factor))
            else:
                new_bytes[i : i + 4] = (r, g, b, a)
        return Image.frombytes("RGBA", rgba.size, bytes(new_bytes))


def trim_transparent_margins(img: Image.Image, alpha_threshold: int = 10) -> Image.Image:
    """Crop transparent margins around the seal so configured diameter matches visible ink."""
    rgba = img.convert("RGBA")
    alpha = rgba.getchannel("A")
    mask = alpha.point(lambda a: 255 if a > alpha_threshold else 0)
    bbox = mask.getbbox()
    if not bbox:
        return rgba
    return rgba.crop(bbox)


class SealStore:
    def __init__(self, seals_dir: Path | None = None, seed_defaults: bool | None = None) -> None:
        should_seed = (seals_dir is None) if seed_defaults is None else seed_defaults
        self.seals_dir = (seals_dir or default_seals_dir()).resolve()
        self.seals_dir.mkdir(parents=True, exist_ok=True)
        self.index_path = self.seals_dir / "seals.json"
        if not self.index_path.exists():
            if should_seed and (DEFAULTS_DIR / "seals.json").is_file():
                self._seed_defaults()
            else:
                self._write_raw([])

    def _seed_defaults(self) -> None:
        for item in DEFAULTS_DIR.iterdir():
            if item.is_file():
                shutil.copy2(item, self.seals_dir / item.name)

    def _read_raw(self) -> list[dict]:
        try:
            data = json.loads(self.index_path.read_text(encoding="utf-8"))
            return data.get("seals", [])
        except Exception:
            return []

    def _write_raw(self, seals: list[dict]) -> None:
        self.index_path.write_text(
            json.dumps({"seals": seals}, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )

    def _enrich_dimensions(self, seal: SealInfo) -> SealInfo:
        img_path = self.seals_dir / seal.filename
        if img_path.exists():
            try:
                with Image.open(img_path) as im:
                    seal.image_width, seal.image_height = im.size
            except Exception:
                pass
        return seal

    def list_seals(self) -> list[SealInfo]:
        raw = self._read_raw()
        result = []
        for item in raw:
            info = SealInfo(**item)
            result.append(self._enrich_dimensions(info))
        return result

    def get_seal(self, seal_id_or_path: str) -> tuple[SealInfo, Path] | None:
        for seal in self.list_seals():
            if seal.id == seal_id_or_path or seal.name == seal_id_or_path or seal.company_name == seal_id_or_path:
                path = self.seals_dir / seal.filename
                if path.exists():
                    return seal, path
        # Fallback: direct file path
        candidate = Path(seal_id_or_path).expanduser()
        if candidate.is_file():
            info = SealInfo(
                id=candidate.stem,
                name=candidate.stem,
                company_name="",
                filename=candidate.name,
            )
            try:
                with Image.open(candidate) as im:
                    info.image_width, info.image_height = im.size
            except Exception:
                pass
            return info, candidate.resolve()
        return None

    def get_seal_image_path(self, seal_id: str) -> Path | None:
        found = self.get_seal(seal_id)
        return found[1] if found else None

    def match_seal_for_text(self, text: str) -> SealInfo | None:
        """Find best matching seal for a company name or text snippet."""
        clean = re.sub(r"\s+", "", text)
        if not clean:
            return None
        best_seal: SealInfo | None = None
        best_score = 0
        for seal in self.list_seals():
            candidates = [seal.company_name, *seal.aliases, seal.name]
            for cand in candidates:
                cand_clean = re.sub(r"\s+", "", cand)
                if not cand_clean:
                    continue
                if cand_clean == clean:
                    return seal
                if cand_clean in clean or clean in cand_clean:
                    score = len(cand_clean)
                    if score > best_score:
                        best_score = score
                        best_seal = seal
        return best_seal

    def add_seal(
        self,
        name: str,
        company_name: str,
        image_bytes: bytes,
        original_filename: str = "seal.png",
        aliases: list[str] | None = None,
        clean_background: bool = True,
        default_diameter_mm: float = 42.0,
    ) -> SealInfo:
        seal_id = f"seal_{uuid.uuid4().hex[:8]}"
        safe_stem = re.sub(r"[^a-zA-Z0-9_-]+", "_", Path(original_filename).stem).strip("_") or "custom"
        filename = f"{seal_id}_{safe_stem}.png"
        out_path = self.seals_dir / filename

        with Image.open(io.BytesIO(image_bytes)) as im:
            if max(im.size) > 1200:
                im.thumbnail((1200, 1200), Image.Resampling.LANCZOS)
            processed = remove_white_background(im) if clean_background else im.convert("RGBA")
            processed = trim_transparent_margins(processed)
            processed.save(out_path, format="PNG", optimize=True)
            w, h = processed.size

        seal = SealInfo(
            id=seal_id,
            name=name.strip() or company_name.strip() or safe_stem,
            company_name=company_name.strip(),
            aliases=[a.strip() for a in (aliases or []) if a.strip()],
            filename=filename,
            default_diameter_mm=default_diameter_mm,
            image_width=w,
            image_height=h,
        )
        raw = self._read_raw()
        raw.append(seal.model_dump(exclude={"image_width", "image_height"}))
        self._write_raw(raw)
        return seal

    def update_seal(
        self,
        seal_id: str,
        name: str | None = None,
        company_name: str | None = None,
        aliases: list[str] | None = None,
        default_diameter_mm: float | None = None,
    ) -> SealInfo | None:
        raw = self._read_raw()
        updated: SealInfo | None = None
        for item in raw:
            if item["id"] == seal_id:
                if name is not None:
                    item["name"] = name.strip()
                if company_name is not None:
                    item["company_name"] = company_name.strip()
                if aliases is not None:
                    item["aliases"] = [a.strip() for a in aliases if a.strip()]
                if default_diameter_mm is not None:
                    item["default_diameter_mm"] = float(default_diameter_mm)
                updated = self._enrich_dimensions(SealInfo(**item))
                break
        if updated is not None:
            self._write_raw(raw)
        return updated

    def delete_seal(self, seal_id: str) -> bool:
        raw = self._read_raw()
        remaining = []
        removed_file: str | None = None
        for item in raw:
            if item["id"] == seal_id:
                removed_file = item.get("filename")
            else:
                remaining.append(item)
        if len(remaining) == len(raw):
            return False
        self._write_raw(remaining)
        if removed_file:
            p = self.seals_dir / removed_file
            if p.exists():
                p.unlink()
        return True
