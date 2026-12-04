"""HTTP API for the Telegraphese keep/drop compressor."""
from __future__ import annotations

import os
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from compressor import KeepDropModel

MODEL_ID = os.environ.get("MODEL_ID", "1DevanshBuilds/telegraphese-keepdrop-small")
MIN_RATE, MAX_RATE, DEFAULT_RATE = 0.3, 0.95, 0.6
MAX_SEGMENTS = 200
MAX_CHARS = 20_000

state: dict[str, KeepDropModel] = {}


@asynccontextmanager
async def lifespan(_app: FastAPI):
    state["model"] = KeepDropModel(MODEL_ID)
    yield
    state.clear()


app = FastAPI(title="Telegraphese Compressor", lifespan=lifespan)


class SegmentIn(BaseModel):
    id: int
    text: str


class CompressRequest(BaseModel):
    segments: list[SegmentIn]
    rate: float = Field(default=DEFAULT_RATE, ge=MIN_RATE, le=MAX_RATE)


def error(status: int, message: str) -> JSONResponse:
    return JSONResponse(status_code=status, content={"error": message})


@app.exception_handler(RequestValidationError)
async def on_invalid(_request: Request, exc: RequestValidationError) -> JSONResponse:
    first = exc.errors()[0] if exc.errors() else {}
    where = ".".join(str(p) for p in first.get("loc", ()) if p != "body")
    message = first.get("msg", "invalid request")
    return error(422, f"{where}: {message}" if where else message)


@app.get("/")
@app.get("/health")
def health() -> dict:
    return {"ok": True, "model": MODEL_ID}


@app.post("/compress")
def compress(req: CompressRequest):
    if len(req.segments) > MAX_SEGMENTS:
        return error(413, f"too many segments: {len(req.segments)} (max {MAX_SEGMENTS})")
    chars = sum(len(s.text) for s in req.segments)
    if chars > MAX_CHARS:
        return error(413, f"input too long: {chars} characters (max {MAX_CHARS})")

    model = state.get("model")
    if model is None:
        return error(503, "model is not loaded")
    results = model.compress([s.text for s in req.segments], req.rate)
    return {
        "model": MODEL_ID,
        "rate": req.rate,
        "segments": [
            {"id": s.id, "compressed": r.compressed, "kept": r.kept, "total": r.total}
            for s, r in zip(req.segments, results)
        ],
    }
