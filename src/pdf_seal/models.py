from __future__ import annotations

from typing import Literal
from pydantic import BaseModel, Field


class SealInfo(BaseModel):
    id: str
    name: str
    company_name: str = ""
    aliases: list[str] = Field(default_factory=list)
    filename: str
    default_diameter_mm: float = 42.0
    image_width: int | None = None
    image_height: int | None = None


class PageDimension(BaseModel):
    page: int
    width_pt: float
    height_pt: float
    width_mm: float
    height_mm: float


class DetectionCandidate(BaseModel):
    id: str
    page: int
    kind: Literal["company", "anchor", "custom"]
    matched_text: str
    context_text: str = ""
    bbox: tuple[float, float, float, float]
    suggested_seal_id: str | None = None
    suggested_company_name: str | None = None
    score: float = 1.0


class DetectionResult(BaseModel):
    page_count: int
    pages: list[PageDimension]
    detected_companies: list[str]
    candidates: list[DetectionCandidate]


class StampPlacement(BaseModel):
    id: str = "stamp"
    seal_id: str
    page: int = 1
    x_pt: float
    y_pt: float
    diameter_mm: float = 42.0
    opacity: float = 0.9
    rotation_deg: float = 0.0
    company_name: str | None = None


class StraddleStampConfig(BaseModel):
    enabled: bool = False
    seal_id: str = ""
    y_ratio: float = 0.55
    diameter_mm: float = 42.0
    opacity: float = 0.9
    edge: Literal["right", "left"] = "right"
    pages: str = "all"


class WatermarkConfig(BaseModel):
    enabled: bool = False
    text: str = ""
    mode: Literal["tiled", "center"] = "tiled"
    font_size: float = 28.0
    angle_deg: float = -30.0
    opacity: float = 0.14
    color: str = "#64748B"
    spacing_x: float = 220.0
    spacing_y: float = 160.0
    pages: str = "all"


class ExportRequest(BaseModel):
    stamps: list[StampPlacement] = Field(default_factory=list)
    watermark: WatermarkConfig = Field(default_factory=WatermarkConfig)
    straddle: StraddleStampConfig = Field(default_factory=StraddleStampConfig)
    output_filename: str | None = None
