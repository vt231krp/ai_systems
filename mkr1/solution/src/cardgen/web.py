"""FastAPI web UI: upload a photo, get a product card."""

from __future__ import annotations

import shutil
import tempfile
from pathlib import Path

import base64

from fastapi import FastAPI, File, Request, UploadFile
from fastapi.responses import HTMLResponse, JSONResponse
from fastapi.templating import Jinja2Templates

from . import config, pipeline
from .models import CardResult

app = FastAPI(title="CardGen", version="0.1.0")
TEMPLATES = Jinja2Templates(directory=str(Path(__file__).parent / "templates"))


DEMO_STEMS = [
    "white_sneakers_03", "black_sneakers_03", "backpack_02",
    "cap_01", "hoodie_04", "puffer_jacket_04",
]


def _demo_photos() -> list[dict]:
    photos = [config.FIXTURES / "photos" / f"{stem}.jpg" for stem in DEMO_STEMS]
    return [{"name": p.name, "stem": p.stem, "url": f"/photo/{p.name}"} for p in photos if p.exists()]


def _render(
    request: Request,
    result: CardResult | None,
    error: str | None = None,
    photo_src: str | None = None,
) -> HTMLResponse:
    return TEMPLATES.TemplateResponse(
        request,
        "result.html",
        {
            "result": result,
            "error": error,
            "photo_src": photo_src,
            "photo_url": f"/photo/{Path(result.photo).name}" if result else None,
            "model": config.MODEL,
            "unknown": result.attributes.unknown_fields() if result else [],
            "errors": [v for v in result.validation if v.severity == "error"] if result else [],
            "warnings": [v for v in result.validation if v.severity == "warning"] if result else [],
        },
    )


@app.get("/", response_class=HTMLResponse)
async def index(request: Request) -> HTMLResponse:
    return TEMPLATES.TemplateResponse(request, "index.html", {"demos": _demo_photos()})


@app.get("/photo/{name}")
async def photo(name: str):
    from fastapi.responses import FileResponse

    path = config.FIXTURES / "photos" / name
    if not path.exists() or path.suffix.lower() not in {".jpg", ".jpeg", ".png", ".webp"}:
        return JSONResponse({"error": "not found"}, status_code=404)
    return FileResponse(path)


@app.post("/generate", response_class=HTMLResponse)
async def generate(request: Request, file: UploadFile = File(...)) -> HTMLResponse:
    suffix = Path(file.filename or "upload.jpg").suffix or ".jpg"
    tmp = Path(tempfile.mkstemp(suffix=suffix, dir=tempfile.gettempdir())[1])
    try:
        with tmp.open("wb") as fh:
            shutil.copyfileobj(file.file, fh)
        data = tmp.read_bytes()
        suffix_mime = "image/png" if suffix.lower() == ".png" else "image/jpeg"
        data_uri = f"data:{suffix_mime};base64,{base64.b64encode(data).decode('ascii')}"
        result = await pipeline.generate(tmp)
        return _render(request, result, photo_src=data_uri)
    except Exception as exc:  # noqa: BLE001 - show the error in UI
        return _render(request, None, error=str(exc))
    finally:
        tmp.unlink(missing_ok=True)


@app.get("/demo/{stem}", response_class=HTMLResponse)
async def demo(request: Request, stem: str) -> HTMLResponse:
    photo = config.FIXTURES / "photos" / f"{stem}.jpg"
    if not photo.exists():
        return _render(request, None, error=f"немає демо-фото {stem}")
    try:
        cached = pipeline.load_result(photo)
        result = cached or await pipeline.generate(photo, save=True)
        if cached is None:
            pipeline.save_result(result)
        return _render(request, result)
    except Exception as exc:  # noqa: BLE001
        return _render(request, None, error=str(exc))


@app.get("/api/one")
async def api_one(photo: str) -> JSONResponse:
    path = config.FIXTURES / "photos" / photo
    if not path.exists():
        return JSONResponse({"error": "not found"}, status_code=404)
    result = await pipeline.generate(path)
    return JSONResponse(result.model_dump(mode="json"))
