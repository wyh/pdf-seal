from __future__ import annotations

import hashlib
import hmac
import os
import secrets
import time
import urllib.parse
import uuid
from collections import OrderedDict, defaultdict
from dataclasses import dataclass
from pathlib import Path

import pymupdf as fitz
from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from pdf_seal.detector import detect_positions
from pdf_seal.models import DetectionResult, ExportRequest, SealInfo
from pdf_seal.processor import process_pdf_bytes, render_page_png
from pdf_seal.seal_store import SealStore

STATIC_DIR = Path(__file__).resolve().parent / "static"
MAX_CACHED_DOCS = 20


@dataclass
class _StoredPdf:
    doc_id: str
    filename: str
    pdf_bytes: bytes


class DetectParams(BaseModel):
    target_companies: list[str] = Field(default_factory=list)
    keywords: list[str] = Field(default_factory=list)
    include_default_anchors: bool = True


class SealUpdateParams(BaseModel):
    name: str | None = None
    company_name: str | None = None
    aliases: list[str] | None = None
    default_diameter_mm: float | None = None


class LoginParams(BaseModel):
    password: str


SESSION_COOKIE_NAME = "pdf_seal_session"
SESSION_TTL_SECONDS = 7 * 86400
LOGIN_WINDOW_SECONDS = 60
LOGIN_MAX_ATTEMPTS = 5


def create_app(seal_store: SealStore | None = None, access_password: str | None = None) -> FastAPI:
    app = FastAPI(title="PDF 电子签章与水印工具", version="0.1.0")
    app.add_middleware(GZipMiddleware, minimum_size=500)
    store = seal_store or SealStore()
    docs_cache: OrderedDict[str, _StoredPdf] = OrderedDict()

    configured_password = access_password if access_password is not None else os.environ.get("PDF_SEAL_PASSWORD", "")
    auth_enabled = bool(configured_password)
    env_secret = os.environ.get("PDF_SEAL_SESSION_SECRET", "")
    signing_secret = env_secret.encode("utf-8") if env_secret else secrets.token_bytes(32)
    failed_attempts: dict[str, list[float]] = defaultdict(list)

    def _sign_token(exp_ts: int, nonce: str) -> str:
        msg = f"{exp_ts}.{nonce}".encode("utf-8")
        return hmac.new(signing_secret, msg, hashlib.sha256).hexdigest()

    def _issue_session_cookie() -> str:
        exp_ts = int(time.time()) + SESSION_TTL_SECONDS
        nonce = secrets.token_hex(12)
        sig = _sign_token(exp_ts, nonce)
        return f"{exp_ts}.{nonce}.{sig}"

    def _verify_session_cookie(token: str | None) -> bool:
        if not token:
            return False
        parts = token.split(".")
        if len(parts) != 3:
            return False
        exp_str, nonce, sig = parts
        try:
            exp_ts = int(exp_str)
        except ValueError:
            return False
        if exp_ts <= int(time.time()):
            return False
        expected = _sign_token(exp_ts, nonce)
        return hmac.compare_digest(sig, expected)

    def _is_authenticated(request: Request) -> bool:
        if not auth_enabled:
            return True
        header_pw = request.headers.get("x-access-password", "")
        if header_pw and hmac.compare_digest(header_pw, configured_password):
            return True
        auth_header = request.headers.get("authorization", "")
        if auth_header.lower().startswith("bearer "):
            bearer_token = auth_header[7:].strip()
            if bearer_token and hmac.compare_digest(bearer_token, configured_password):
                return True
        return _verify_session_cookie(request.cookies.get(SESSION_COOKIE_NAME))

    @app.middleware("http")
    async def auth_and_cache_middleware(request: Request, call_next):
        path = request.url.path
        if auth_enabled and path.startswith("/api/"):
            public_api = {"/api/health", "/api/auth/status", "/api/auth/login", "/api/auth/logout"}
            if path not in public_api and not _is_authenticated(request):
                return JSONResponse(status_code=401, content={"detail": "未登录或访问密码无效"})
        response = await call_next(request)
        if path in ("/", "/index.html", "/app.js", "/styles.css"):
            response.headers["Cache-Control"] = "no-cache, must-revalidate"
        elif path.startswith("/vendor/"):
            response.headers["Cache-Control"] = "public, max-age=604800, immutable"
        return response

    def get_doc(doc_id: str) -> _StoredPdf:
        item = docs_cache.get(doc_id)
        if not item:
            raise HTTPException(status_code=404, detail="PDF 会话不存在或已过期，请重新上传")
        docs_cache.move_to_end(doc_id)
        return item

    @app.get("/api/health")
    def health() -> dict:
        return {"status": "ok"}

    @app.get("/api/auth/status")
    def auth_status(request: Request) -> dict:
        return {
            "auth_enabled": auth_enabled,
            "authenticated": _is_authenticated(request),
        }

    @app.post("/api/auth/login")
    def auth_login(params: LoginParams, request: Request, response: Response) -> dict:
        if not auth_enabled:
            return {"auth_enabled": False, "authenticated": True}
        client_ip = request.client.host if request.client else "unknown"
        now = time.time()
        recent = [ts for ts in failed_attempts[client_ip] if now - ts < LOGIN_WINDOW_SECONDS]
        failed_attempts[client_ip] = recent
        if len(recent) >= LOGIN_MAX_ATTEMPTS:
            raise HTTPException(status_code=429, detail="密码错误次数过多，请 1 分钟后再试")

        if not hmac.compare_digest(params.password, configured_password):
            failed_attempts[client_ip].append(now)
            raise HTTPException(status_code=401, detail="访问密码错误")

        failed_attempts.pop(client_ip, None)
        token = _issue_session_cookie()
        response.set_cookie(
            key=SESSION_COOKIE_NAME,
            value=token,
            max_age=SESSION_TTL_SECONDS,
            httponly=True,
            samesite="lax",
            path="/",
        )
        return {"auth_enabled": True, "authenticated": True}

    @app.post("/api/auth/logout")
    def auth_logout(response: Response) -> dict:
        response.delete_cookie(key=SESSION_COOKIE_NAME, path="/")
        return {"auth_enabled": auth_enabled, "authenticated": False}

    # --- Seals API ---
    @app.get("/api/seals", response_model=list[SealInfo])
    def list_seals() -> list[SealInfo]:
        return store.list_seals()

    @app.get("/api/seals/{seal_id}/image")
    def get_seal_image(seal_id: str) -> FileResponse:
        found = store.get_seal(seal_id)
        if not found:
            raise HTTPException(status_code=404, detail="未找到指定印章")
        _, path = found
        return FileResponse(
            path,
            media_type="image/png",
            headers={"Cache-Control": "private, max-age=3600"},
        )

    @app.post("/api/seals", response_model=SealInfo)
    async def upload_seal(
        file: UploadFile = File(...),
        name: str = Form(...),
        company_name: str = Form(""),
        aliases: str = Form(""),
        default_diameter_mm: float = Form(42.0),
        clean_background: bool = Form(True),
    ) -> SealInfo:
        raw = await file.read()
        if not raw:
            raise HTTPException(status_code=400, detail="印章图片为空")
        alias_list = [a.strip() for a in aliases.replace("，", ",").split(",") if a.strip()]
        try:
            return store.add_seal(
                name=name,
                company_name=company_name,
                image_bytes=raw,
                original_filename=file.filename or "seal.png",
                aliases=alias_list,
                clean_background=clean_background,
                default_diameter_mm=default_diameter_mm,
            )
        except Exception as exc:
            raise HTTPException(status_code=400, detail=f"无法解析印章图片: {exc}") from exc

    @app.patch("/api/seals/{seal_id}", response_model=SealInfo)
    def update_seal(seal_id: str, params: SealUpdateParams) -> SealInfo:
        updated = store.update_seal(
            seal_id=seal_id,
            name=params.name,
            company_name=params.company_name,
            aliases=params.aliases,
            default_diameter_mm=params.default_diameter_mm,
        )
        if not updated:
            raise HTTPException(status_code=404, detail="未找到指定印章")
        return updated

    @app.delete("/api/seals/{seal_id}")
    def delete_seal(seal_id: str) -> dict:
        if not store.delete_seal(seal_id):
            raise HTTPException(status_code=404, detail="未找到指定印章")
        return {"deleted": True}

    # --- PDF API ---
    @app.post("/api/pdfs/upload")
    async def upload_pdf(file: UploadFile = File(...)) -> dict:
        raw = await file.read()
        if not raw:
            raise HTTPException(status_code=400, detail="上传的 PDF 文件为空")
        try:
            pdf_doc = fitz.open(stream=raw, filetype="pdf")
            detection = detect_positions(pdf_doc, store)
            pdf_doc.close()
        except Exception as exc:
            raise HTTPException(status_code=400, detail=f"PDF 解析失败: {exc}") from exc

        doc_id = uuid.uuid4().hex[:12]
        docs_cache[doc_id] = _StoredPdf(
            doc_id=doc_id,
            filename=file.filename or "document.pdf",
            pdf_bytes=raw,
        )
        while len(docs_cache) > MAX_CACHED_DOCS:
            docs_cache.popitem(last=False)

        return {
            "doc_id": doc_id,
            "filename": docs_cache[doc_id].filename,
            "detection": detection.model_dump(),
        }

    @app.post("/api/pdfs/{doc_id}/detect", response_model=DetectionResult)
    def re_detect_pdf(doc_id: str, params: DetectParams) -> DetectionResult:
        stored = get_doc(doc_id)
        pdf_doc = fitz.open(stream=stored.pdf_bytes, filetype="pdf")
        try:
            return detect_positions(
                pdf_doc,
                store,
                target_companies=params.target_companies,
                keywords=params.keywords,
                include_default_anchors=params.include_default_anchors,
            )
        finally:
            pdf_doc.close()

    @app.get("/api/pdfs/{doc_id}/pages/{page_num}")
    def get_page_image(doc_id: str, page_num: int, dpi: int = 144) -> Response:
        stored = get_doc(doc_id)
        dpi = max(72, min(288, dpi))
        try:
            png_bytes = render_page_png(stored.pdf_bytes, page_num=page_num, dpi=dpi)
        except IndexError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        return Response(content=png_bytes, media_type="image/png")

    @app.post("/api/pdfs/{doc_id}/export")
    def export_pdf(doc_id: str, req: ExportRequest) -> Response:
        stored = get_doc(doc_id)
        out_bytes = process_pdf_bytes(
            stored.pdf_bytes,
            store,
            stamps=req.stamps,
            watermark=req.watermark,
            straddle=req.straddle,
        )
        base_stem = Path(stored.filename).stem
        out_name = req.output_filename or f"{base_stem}_signed.pdf"
        if not out_name.lower().endswith(".pdf"):
            out_name += ".pdf"
        encoded = urllib.parse.quote(out_name)
        return Response(
            content=out_bytes,
            media_type="application/pdf",
            headers={"Content-Disposition": f"attachment; filename*=UTF-8''{encoded}"},
        )

    @app.post("/api/pdfs/{doc_id}/preview-page/{page_num}")
    def preview_processed_page(doc_id: str, page_num: int, req: ExportRequest, dpi: int = 144) -> Response:
        stored = get_doc(doc_id)
        out_bytes = process_pdf_bytes(
            stored.pdf_bytes,
            store,
            stamps=[s for s in req.stamps if s.page == page_num],
            watermark=req.watermark,
            straddle=req.straddle if req.straddle.enabled else None,
        )
        dpi = max(72, min(216, dpi))
        try:
            png_bytes = render_page_png(out_bytes, page_num=page_num, dpi=dpi)
        except IndexError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        return Response(content=png_bytes, media_type="image/png")

    app.mount("/", StaticFiles(directory=str(STATIC_DIR), html=True), name="static")
    return app


app = create_app()
