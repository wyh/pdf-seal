from __future__ import annotations

import json
from pathlib import Path
from typing import Optional

import pymupdf as fitz
import typer
from rich.console import Console
from rich.table import Table

from pdf_seal.detector import detect_positions
from pdf_seal.models import StampPlacement, StraddleStampConfig, WatermarkConfig
from pdf_seal.processor import (
    MM_TO_PT,
    candidate_to_placement,
    parse_page_spec,
    process_pdf_bytes,
)
from pdf_seal.seal_store import SealStore

app = typer.Typer(
    name="pdf-seal",
    help="PDF 电子签章、公司/签章位置识别与中文水印工具 (CLI + Web UI)",
    no_args_is_help=True,
)
seals_app = typer.Typer(help="管理印章库")
app.add_typer(seals_app, name="seals")

console = Console()


def _parse_pos(pos_str: str) -> tuple[int, float, float]:
    """Parse 'page:x_mm:y_mm' -> (page, x_pt, y_pt)."""
    parts = pos_str.split(":")
    if len(parts) != 3:
        raise typer.BadParameter(f"位置格式应为 page:x_mm:y_mm，例如 1:150:220，当前为: {pos_str}")
    try:
        page = int(parts[0])
        x_pt = float(parts[1]) * MM_TO_PT
        y_pt = float(parts[2]) * MM_TO_PT
    except ValueError as exc:
        raise typer.BadParameter(f"无效坐标值: {pos_str}") from exc
    if page < 1:
        raise typer.BadParameter(f"页码必须 >= 1: {pos_str}")
    return page, x_pt, y_pt


@seals_app.command("list")
def seals_list() -> None:
    """列出已配置的印章"""
    store = SealStore()
    seals = store.list_seals()
    table = Table(title=f"印章列表 ({store.seals_dir})")
    table.add_column("ID", style="cyan")
    table.add_column("名称", style="bold")
    table.add_column("公司名称", style="green")
    table.add_column("别名")
    table.add_column("默认直径(mm)", justify="right")
    table.add_column("像素尺寸", justify="right")
    for s in seals:
        dims = f"{s.image_width}x{s.image_height}" if s.image_width else "-"
        table.add_row(s.id, s.name, s.company_name or "-", ", ".join(s.aliases) or "-", f"{s.default_diameter_mm}", dims)
    console.print(table)


@seals_app.command("add")
def seals_add(
    image: Path = typer.Argument(..., exists=True, help="印章 PNG/JPG 图片路径"),
    name: str = typer.Option(..., "--name", "-n", help="印章显示名称"),
    company: str = typer.Option("", "--company", "-c", help="关联的公司名称"),
    aliases: Optional[str] = typer.Option(None, "--aliases", help="逗号分隔的匹配别名"),
    diameter: float = typer.Option(42.0, "--diameter", "-d", help="默认直径 (mm)"),
    keep_bg: bool = typer.Option(False, "--keep-bg", help="保留白色背景，不自动透明化"),
) -> None:
    """添加新印章到印章库"""
    store = SealStore()
    alias_list = [a.strip() for a in aliases.split(",")] if aliases else []
    seal = store.add_seal(
        name=name,
        company_name=company,
        image_bytes=image.read_bytes(),
        original_filename=image.name,
        aliases=alias_list,
        clean_background=not keep_bg,
        default_diameter_mm=diameter,
    )
    console.print(f"[green]已添加印章:[/green] id={seal.id}, name={seal.name}, company={seal.company_name}")


@seals_app.command("update")
def seals_update(
    seal_id: str = typer.Argument(..., help="印章 ID"),
    name: Optional[str] = typer.Option(None, "--name", "-n", help="新的显示名称"),
    company: Optional[str] = typer.Option(None, "--company", "-c", help="新的公司名称"),
    aliases: Optional[str] = typer.Option(None, "--aliases", help="逗号分隔的新别名列表"),
    diameter: Optional[float] = typer.Option(None, "--diameter", "-d", help="默认直径 (mm)"),
) -> None:
    """更新印章的公司名称或属性"""
    store = SealStore()
    alias_list = [a.strip() for a in aliases.split(",")] if aliases is not None else None
    updated = store.update_seal(
        seal_id=seal_id,
        name=name,
        company_name=company,
        aliases=alias_list,
        default_diameter_mm=diameter,
    )
    if not updated:
        console.print(f"[red]未找到印章: {seal_id}[/red]")
        raise typer.Exit(1)
    console.print(f"[green]已更新印章:[/green] {updated.id} ({updated.company_name})")


@app.command("inspect")
def inspect_pdf(
    pdf_path: Path = typer.Argument(..., exists=True, help="待识别的 PDF 文件"),
    company: list[str] = typer.Option([], "--company", "-c", help="指定查找的公司名称（可多次传入）"),
    keyword: list[str] = typer.Option([], "--keyword", "-k", help="自定义查找的签章关键词（可多次传入）"),
    as_json: bool = typer.Option(False, "--json", help="输出 JSON 格式"),
) -> None:
    """扫描 PDF 中的公司名称和签章锚点位置"""
    store = SealStore()
    doc = fitz.open(pdf_path)
    try:
        result = detect_positions(doc, store, target_companies=company, keywords=keyword)
    finally:
        doc.close()

    if as_json:
        console.print_json(result.model_dump_json())
        return

    console.print(f"[bold]PDF 页数:[/bold] {result.page_count}")
    if result.detected_companies:
        console.print(f"[bold]识别到的公司:[/bold] {', '.join(result.detected_companies)}")
    else:
        console.print("[yellow]未自动识别到公司名称，可使用 --company 指定查找[/yellow]")

    table = Table(title="识别到的签章候选位置")
    table.add_column("ID", style="dim")
    table.add_column("页码", justify="right")
    table.add_column("类型")
    table.add_column("匹配文本", style="cyan")
    table.add_column("位置(mm)", justify="right")
    table.add_column("推荐印章", style="green")
    table.add_column("上下文")
    for c in result.candidates:
        cx_mm = ((c.bbox[0] + c.bbox[2]) / 2.0) * 25.4 / 72.0
        cy_mm = ((c.bbox[1] + c.bbox[3]) / 2.0) * 25.4 / 72.0
        table.add_row(
            c.id,
            str(c.page),
            c.kind,
            c.matched_text,
            f"({cx_mm:.1f}, {cy_mm:.1f})",
            c.suggested_seal_id or "-",
            c.context_text[:45],
        )
    console.print(table)


@app.command("stamp")
def stamp_pdf(
    pdf_path: Path = typer.Argument(..., exists=True, help="输入 PDF 文件"),
    output: Optional[Path] = typer.Option(None, "--output", "-o", help="输出 PDF 路径（默认 *_signed.pdf）"),
    seal: Optional[str] = typer.Option(None, "--seal", "-s", help="印章 ID、名称或图片路径"),
    company: list[str] = typer.Option([], "--company", "-c", help="按公司名称定位并盖章（可多次传入）"),
    keyword: list[str] = typer.Option([], "--keyword", "-k", help="按关键词定位并盖章（可多次传入）"),
    pos: list[str] = typer.Option([], "--pos", "-p", help="手动坐标盖章，格式 page:x_mm:y_mm（可多次传入）"),
    auto: bool = typer.Option(False, "--auto", help="自动匹配文档中的公司/签章位置并加盖对应印章"),
    align: str = typer.Option("center", "--align", help="相对命中文本对齐方式: center/right/left/below/above"),
    offset_x: float = typer.Option(0.0, "--offset-x", help="水平偏移 (mm)"),
    offset_y: float = typer.Option(0.0, "--offset-y", help="垂直偏移 (mm)"),
    diameter: float = typer.Option(42.0, "--diameter", "-d", help="印章直径 (mm)"),
    opacity: float = typer.Option(0.9, "--opacity", help="印章不透明度 (0.05~1.0)"),
    rotation: float = typer.Option(0.0, "--rotation", help="印章旋转角度 (度)"),
    pages: str = typer.Option("all", "--pages", help="盖章目标页码（如 all, first, last, 1,3-5）"),
    watermark: Optional[str] = typer.Option(None, "--watermark", "-w", help="水印文本（例如：内部资料 严禁外传）"),
    watermark_mode: str = typer.Option("tiled", "--watermark-mode", help="水印模式: tiled(平铺) 或 center(居中)"),
    watermark_size: float = typer.Option(28.0, "--watermark-size", help="水印字体大小 (pt)"),
    watermark_angle: float = typer.Option(-30.0, "--watermark-angle", help="水印旋转角度 (度)"),
    watermark_opacity: float = typer.Option(0.14, "--watermark-opacity", help="水印不透明度 (0.02~1.0)"),
    watermark_color: str = typer.Option("#64748B", "--watermark-color", help="水印颜色 Hex"),
    watermark_pages: str = typer.Option("all", "--watermark-pages", help="水印应用页码，如 all 或 1,3-5"),
    straddle_seal: Optional[str] = typer.Option(None, "--straddle-seal", help="骑缝章印章 ID 或路径"),
    straddle_edge: str = typer.Option("right", "--straddle-edge", help="骑缝章边缘: right 或 left"),
) -> None:
    """为 PDF 添加电子签章和/或中文水印，并导出新文件"""
    store = SealStore()
    pdf_bytes = pdf_path.read_bytes()
    placements: list[StampPlacement] = []

    # 1. Explicit coordinate placements
    if pos:
        if not seal:
            seals = store.list_seals()
            if not seals:
                console.print("[red]请通过 --seal 指定印章[/red]")
                raise typer.Exit(1)
            seal_ref = seals[0].id
        else:
            seal_ref = seal
        for idx, p_str in enumerate(pos, start=1):
            page, x_pt, y_pt = _parse_pos(p_str)
            placements.append(
                StampPlacement(
                    id=f"manual_{idx}",
                    seal_id=seal_ref,
                    page=page,
                    x_pt=x_pt,
                    y_pt=y_pt,
                    diameter_mm=diameter,
                    opacity=opacity,
                    rotation_deg=rotation,
                )
            )

    # 2. Company / keyword / auto detection placements
    should_detect = bool(company or keyword or auto or (not pos and not watermark and not straddle_seal))
    if should_detect:
        doc = fitz.open(stream=pdf_bytes, filetype="pdf")
        try:
            allowed_pages = set(parse_page_spec(pages, len(doc)))
            det = detect_positions(
                doc,
                store,
                target_companies=company,
                keywords=keyword,
                include_default_anchors=auto or (not company and not keyword),
            )
        finally:
            doc.close()

        # Prefer company/custom matches over anchor matches when both appear on the same line
        ordered_cands = sorted(
            det.candidates,
            key=lambda c: (0 if c.kind in ("company", "custom") else 1, c.page, c.bbox[1], c.bbox[0]),
        )
        placed_keys: list[tuple[int, str, float]] = []
        for cand in ordered_cands:
            if cand.page not in allowed_pages:
                continue
            target_seal = seal or cand.suggested_seal_id
            if not target_seal and (company or keyword):
                if cand.kind in ("company", "custom"):
                    matched = store.match_seal_for_text(cand.matched_text)
                    if matched:
                        target_seal = matched.id
            if not target_seal:
                continue
            if company and cand.kind != "company":
                continue
            if keyword and not company and cand.kind not in ("custom", "anchor"):
                continue

            cy = (cand.bbox[1] + cand.bbox[3]) / 2.0
            if any(p_page == cand.page and p_seal == target_seal and abs(p_cy - cy) < 20.0 for p_page, p_seal, p_cy in placed_keys):
                continue

            placement = candidate_to_placement(
                cand,
                seal_id=target_seal,
                diameter_mm=diameter,
                opacity=opacity,
                align=align,
                offset_x_mm=offset_x,
                offset_y_mm=offset_y,
            )
            placement.rotation_deg = rotation
            placements.append(placement)
            placed_keys.append((cand.page, target_seal, cy))

    wm_cfg = WatermarkConfig(
        enabled=bool(watermark and watermark.strip()),
        text=watermark or "",
        mode="center" if watermark_mode == "center" else "tiled",
        font_size=watermark_size,
        angle_deg=watermark_angle,
        opacity=watermark_opacity,
        color=watermark_color,
        pages=watermark_pages,
    )

    straddle_cfg = StraddleStampConfig(
        enabled=bool(straddle_seal),
        seal_id=straddle_seal or "",
        edge="left" if straddle_edge == "left" else "right",
        diameter_mm=diameter,
        opacity=opacity,
    )

    out_bytes = process_pdf_bytes(
        pdf_bytes,
        store,
        stamps=placements,
        watermark=wm_cfg,
        straddle=straddle_cfg,
    )
    out_path = output or pdf_path.with_name(f"{pdf_path.stem}_signed.pdf")
    out_path.write_bytes(out_bytes)
    console.print(
        f"[green]导出成功:[/green] {out_path} "
        f"(盖章 {len(placements)} 处, 水印={'是' if wm_cfg.enabled else '否'}, "
        f"骑缝章={'是' if straddle_cfg.enabled else '否'})"
    )


@app.command("serve")
def serve(
    host: str = typer.Option("127.0.0.1", "--host", help="监听地址"),
    port: int = typer.Option(8765, "--port", "-p", help="监听端口"),
    password: Optional[str] = typer.Option(
        None, "--password", envvar="PDF_SEAL_PASSWORD", help="网页访问密码（也可通过 PDF_SEAL_PASSWORD 设置）"
    ),
    open_browser: bool = typer.Option(False, "--open", help="自动打开浏览器"),
) -> None:
    """启动网页端服务"""
    import threading
    import webbrowser
    import uvicorn
    from pdf_seal.web.app import create_app

    url = f"http://{host}:{port}"
    auth_hint = "（已开启访问密码保护）" if password else "（未设置访问密码，仅建议本机访问）"
    console.print(f"[bold green]PDF 签章网页端已启动:[/bold green] {url} {auth_hint}")
    if open_browser:
        threading.Timer(1.0, lambda: webbrowser.open(url)).start()
    uvicorn.run(create_app(access_password=password or ""), host=host, port=port, workers=1)


def main() -> None:
    app()
