from __future__ import annotations

import re
from dataclasses import dataclass

import pymupdf as fitz

from pdf_seal.models import DetectionCandidate, DetectionResult, PageDimension
from pdf_seal.seal_store import SealStore

PT_TO_MM = 25.4 / 72.0

DEFAULT_ANCHOR_KEYWORDS: list[str] = [
    "甲方（盖章）",
    "甲方(盖章)",
    "乙方（盖章）",
    "乙方(盖章)",
    "丙方（盖章）",
    "丙方(盖章)",
    "甲方（签章）",
    "甲方(签章)",
    "乙方（签章）",
    "乙方(签章)",
    "甲方（签字）",
    "甲方(签字)",
    "乙方（签字）",
    "乙方(签字)",
    "单位盖章",
    "公司盖章",
    "加盖公章",
    "法定代表人或授权代表（签章）",
    "盖章处",
    "签章处",
    "签字处",
    "签名处",
    "用章处",
    "（盖章）",
    "(盖章)",
    "（签章）",
    "(签章)",
    "（签字）",
    "(签字)",
    "（公章）",
    "(公章)",
    "签章",
    "签字",
    "签名",
    "盖章",
    "公章",
]

COMPANY_NAME_RE = re.compile(
    r"[\u4e00-\u9fa5A-Za-z0-9·()（）]{2,36}(?:有限责任公司|股份有限公司|集团有限公司|科技有限公司|有限公司|分公司)"
)

LEADING_ROLE_PREFIX_RE = re.compile(
    r"^(?:甲方|乙方|丙方|丁方|委托方|受托方|采购方|供应方|买方|卖方|发包人|承包人|出租方|承租方|承建方|建设方|"
    r"单位名称|公司名称|企业名称|开户名称|名称|单位|签章|盖章|公章|经办人|签署方|合作方)"
    r"(?:[（(][^）)]{1,12}[）)])?[：:\s]*"
)


@dataclass
class _LineEntry:
    page: int
    full_text: str
    compact_text: str
    compact_bboxes: list[tuple[float, float, float, float]]
    bbox: tuple[float, float, float, float]


def _union_bbox(boxes: list[tuple[float, float, float, float]]) -> tuple[float, float, float, float]:
    x0 = min(b[0] for b in boxes)
    y0 = min(b[1] for b in boxes)
    x1 = max(b[2] for b in boxes)
    y1 = max(b[3] for b in boxes)
    return (round(x0, 2), round(y0, 2), round(x1, 2), round(y1, 2))


def _boxes_overlap(
    a: tuple[float, float, float, float],
    b: tuple[float, float, float, float],
    iou_threshold: float = 0.4,
) -> bool:
    ix0 = max(a[0], b[0])
    iy0 = max(a[1], b[1])
    ix1 = min(a[2], b[2])
    iy1 = min(a[3], b[3])
    if ix1 <= ix0 or iy1 <= iy0:
        return False
    inter = (ix1 - ix0) * (iy1 - iy0)
    area_a = max(1.0, (a[2] - a[0]) * (a[3] - a[1]))
    area_b = max(1.0, (b[2] - b[0]) * (b[3] - b[1]))
    return inter / min(area_a, area_b) >= iou_threshold


def _clean_company_match(raw: str) -> str:
    cleaned = raw.strip(" ：:，,、；;|/\t（）()")
    # Remove leading role labels like "甲方：" or "甲方（盖章）："
    while True:
        next_val = LEADING_ROLE_PREFIX_RE.sub("", cleaned).strip(" ：:，,、；;|/\t")
        if next_val == cleaned:
            break
        cleaned = next_val
    # Balance unmatched leading parenthesis
    if cleaned.startswith(("（", "(")) and not cleaned.endswith(("）", ")")):
        cleaned = cleaned[1:]
    return cleaned.strip()


def _extract_lines(page: fitz.Page, page_num: int) -> list[_LineEntry]:
    entries: list[_LineEntry] = []
    raw_dict = page.get_text("rawdict")
    for block in raw_dict.get("blocks", []):
        if block.get("type") != 0:
            continue
        for line in block.get("lines", []):
            raw_chars: list[tuple[str, tuple[float, float, float, float]]] = []
            for span in line.get("spans", []):
                chars = span.get("chars")
                if chars:
                    for ch in chars:
                        c = ch.get("c", "")
                        if c:
                            raw_chars.append((c, tuple(ch["bbox"])))
                else:
                    txt = span.get("text", "")
                    if txt:
                        sb = tuple(span["bbox"])
                        n = max(1, len(txt))
                        step = (sb[2] - sb[0]) / n
                        for idx, c in enumerate(txt):
                            raw_chars.append((c, (sb[0] + idx * step, sb[1], sb[0] + (idx + 1) * step, sb[3])))
            if not raw_chars:
                continue
            full_text = "".join(c for c, _ in raw_chars)
            compact = [(c, box) for c, box in raw_chars if not c.isspace()]
            if not compact:
                continue
            compact_text = "".join(c for c, _ in compact)
            compact_bboxes = [box for _, box in compact]
            line_bbox = _union_bbox(compact_bboxes)
            entries.append(
                _LineEntry(
                    page=page_num,
                    full_text=full_text.strip(),
                    compact_text=compact_text,
                    compact_bboxes=compact_bboxes,
                    bbox=line_bbox,
                )
            )
    return entries


def _find_substrings(text: str, query: str) -> list[tuple[int, int]]:
    results: list[tuple[int, int]] = []
    if not query:
        return results
    start = 0
    while True:
        idx = text.find(query, start)
        if idx == -1:
            break
        results.append((idx, idx + len(query)))
        start = idx + len(query)
    return results


def detect_positions(
    doc: fitz.Document,
    seal_store: SealStore,
    target_companies: list[str] | None = None,
    keywords: list[str] | None = None,
    include_default_anchors: bool = True,
) -> DetectionResult:
    """Scan PDF pages for company names (auto + specified) and stamp/signature anchors."""
    seals = seal_store.list_seals()
    pages_meta: list[PageDimension] = []
    all_lines: list[_LineEntry] = []

    for idx in range(len(doc)):
        page = doc[idx]
        rect = page.rect
        pages_meta.append(
            PageDimension(
                page=idx + 1,
                width_pt=round(rect.width, 2),
                height_pt=round(rect.height, 2),
                width_mm=round(rect.width * PT_TO_MM, 2),
                height_mm=round(rect.height * PT_TO_MM, 2),
            )
        )
        all_lines.extend(_extract_lines(page, idx + 1))

    discovered_companies: list[str] = []
    seen_company_set: set[str] = set()
    candidates: list[DetectionCandidate] = []
    cand_seq = 0

    def next_id(prefix: str) -> str:
        nonlocal cand_seq
        cand_seq += 1
        return f"{prefix}_{cand_seq}"

    def register_company(name: str) -> None:
        if name and name not in seen_company_set:
            seen_company_set.add(name)
            discovered_companies.append(name)

    def add_candidate(cand: DetectionCandidate) -> None:
        for existing in candidates:
            if (
                existing.page == cand.page
                and existing.kind == cand.kind
                and _boxes_overlap(existing.bbox, cand.bbox, iou_threshold=0.55)
            ):
                # Keep longer / higher-score match
                if len(cand.matched_text) > len(existing.matched_text):
                    existing.matched_text = cand.matched_text
                    existing.bbox = cand.bbox
                    existing.suggested_seal_id = cand.suggested_seal_id or existing.suggested_seal_id
                    existing.suggested_company_name = cand.suggested_company_name or existing.suggested_company_name
                return
        candidates.append(cand)

    # 1. Explicit user-specified company names (highest priority)
    specified_clean = [re.sub(r"\s+", "", c) for c in (target_companies or []) if c and c.strip()]
    for line in all_lines:
        for query in specified_clean:
            for s_idx, e_idx in _find_substrings(line.compact_text, query):
                bbox = _union_bbox(line.compact_bboxes[s_idx:e_idx])
                matched_seal = seal_store.match_seal_for_text(query)
                register_company(query)
                add_candidate(
                    DetectionCandidate(
                        id=next_id("company"),
                        page=line.page,
                        kind="company",
                        matched_text=query,
                        context_text=line.full_text,
                        bbox=bbox,
                        suggested_seal_id=matched_seal.id if matched_seal else None,
                        suggested_company_name=query,
                        score=1.0,
                    )
                )

    # 2. Registered seal company names & aliases
    for line in all_lines:
        for seal in seals:
            terms = [seal.company_name, *seal.aliases]
            for term in terms:
                clean_term = re.sub(r"\s+", "", term)
                if len(clean_term) < 2:
                    continue
                for s_idx, e_idx in _find_substrings(line.compact_text, clean_term):
                    bbox = _union_bbox(line.compact_bboxes[s_idx:e_idx])
                    comp_name = seal.company_name or clean_term
                    register_company(comp_name)
                    add_candidate(
                        DetectionCandidate(
                            id=next_id("company"),
                            page=line.page,
                            kind="company",
                            matched_text=clean_term,
                            context_text=line.full_text,
                            bbox=bbox,
                            suggested_seal_id=seal.id,
                            suggested_company_name=comp_name,
                            score=0.98,
                        )
                    )

    # 3. Auto-discover any Chinese company names via regex across document
    for line in all_lines:
        segments = re.split(r"[：:、，,；;|\t]", line.compact_text)
        offset = 0
        for seg in segments:
            seg_start = line.compact_text.find(seg, offset)
            if seg_start == -1:
                continue
            offset = seg_start + len(seg)
            for m in COMPANY_NAME_RE.finditer(seg):
                cleaned = _clean_company_match(m.group(0))
                if len(cleaned) < 4:
                    continue
                rel_idx = m.group(0).find(cleaned)
                if rel_idx == -1:
                    continue
                abs_start = seg_start + m.start() + rel_idx
                abs_end = abs_start + len(cleaned)
                if abs_end > len(line.compact_bboxes):
                    continue
                bbox = _union_bbox(line.compact_bboxes[abs_start:abs_end])
                matched_seal = seal_store.match_seal_for_text(cleaned)
                register_company(cleaned)
                add_candidate(
                    DetectionCandidate(
                        id=next_id("company"),
                        page=line.page,
                        kind="company",
                        matched_text=cleaned,
                        context_text=line.full_text,
                        bbox=bbox,
                        suggested_seal_id=matched_seal.id if matched_seal else None,
                        suggested_company_name=cleaned,
                        score=0.92 if matched_seal else 0.85,
                    )
                )

    # 4. Anchor keywords & user custom keywords
    search_anchors: list[tuple[str, str]] = []
    for kw in (keywords or []):
        clean_kw = re.sub(r"\s+", "", kw)
        if clean_kw:
            search_anchors.append((clean_kw, "custom"))
    if include_default_anchors:
        for kw in DEFAULT_ANCHOR_KEYWORDS:
            search_anchors.append((kw, "anchor"))

    # Longer keywords first so "甲方（盖章）" beats "盖章"
    search_anchors.sort(key=lambda item: len(item[0]), reverse=True)

    for line_idx, line in enumerate(all_lines):
        matched_spans: list[tuple[int, int]] = []
        for kw, kind in search_anchors:
            for s_idx, e_idx in _find_substrings(line.compact_text, kw):
                if any(not (e_idx <= ms or s_idx >= me) for ms, me in matched_spans):
                    continue
                matched_spans.append((s_idx, e_idx))
                bbox = _union_bbox(line.compact_bboxes[s_idx:e_idx])

                # Check same line or nearby lines on same page for company/seal hint
                suggested_seal = seal_store.match_seal_for_text(line.compact_text)
                suggested_company = suggested_seal.company_name if suggested_seal else None
                if suggested_seal is None:
                    for neighbor in all_lines[max(0, line_idx - 2) : min(len(all_lines), line_idx + 3)]:
                        if neighbor.page != line.page:
                            continue
                        if abs(neighbor.bbox[0] - line.bbox[0]) < 220 and abs(neighbor.bbox[1] - line.bbox[1]) < 90:
                            s = seal_store.match_seal_for_text(neighbor.compact_text)
                            if s:
                                suggested_seal = s
                                suggested_company = s.company_name
                                break

                add_candidate(
                    DetectionCandidate(
                        id=next_id(kind),
                        page=line.page,
                        kind=kind,  # type: ignore[arg-type]
                        matched_text=kw,
                        context_text=line.full_text,
                        bbox=bbox,
                        suggested_seal_id=suggested_seal.id if suggested_seal else None,
                        suggested_company_name=suggested_company,
                        score=0.9 if kind == "custom" else 0.8,
                    )
                )

    candidates.sort(key=lambda c: (c.page, c.bbox[1], c.bbox[0]))
    return DetectionResult(
        page_count=len(doc),
        pages=pages_meta,
        detected_companies=discovered_companies,
        candidates=candidates,
    )
