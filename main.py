import logging
from pathlib import Path
from uuid import uuid4
import shutil
from fastapi import FastAPI, UploadFile, File, HTTPException, Form, Body
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from ocr import read_images
from pdf_processing import preprocess_pdf
from field_selection import router as field_selection_router
import os
from datetime import datetime, timezone
from pymongo import MongoClient


ROOT = Path(__file__).parent
UPLOAD_DIR = ROOT / "data" / "uploads"
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)

MAX_UPLOAD_SIZE = 5 * 1024 * 1024  # 5 MB
logger = logging.getLogger(__name__)
MONGO_URI = os.getenv("MONGO_URI", "mongodb://localhost:27017/")

mongo_client = MongoClient(MONGO_URI, serverSelectionTimeoutMS=5000)

db = mongo_client["banking_ai"]
templates_collection = db["form_templates"]
app = FastAPI(title="Banking AI", version="1.1.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.mount("/uploads", StaticFiles(directory=UPLOAD_DIR), name="uploads")
app.include_router(field_selection_router)


@app.get("/")
def health_check():
    return {"message": "Banking AI API is running"}


@app.post("/api/templates/save")
async def saveTemplate(template: dict = Body(...)):

    if not template.get("template_name"):
        raise HTTPException(status_code=400, detail="Template name is required")

    if not isinstance(template.get("pages"), dict):
        raise HTTPException(status_code=400, detail="Invalid template pages structure")

    try:
        template_document = template.copy()

        template_document["template_id"] = uuid4().hex
        template_document["created_at"] = datetime.now(timezone.utc)

        result = templates_collection.insert_one(template_document)

        return {
            "message": "Template saved successfully",
            "template_id": template_document["template_id"],
            "database_id": str(result.inserted_id),
        }

    except Exception as error:
        logger.exception("Template saving failed")

        raise HTTPException(
            status_code=500, detail="Could not save template to MongoDB"
        ) from error


@app.post("/api/upload")
async def upload_template_pdf(file: UploadFile = File(...)):
    if not file.filename or Path(file.filename).suffix.lower() != ".pdf":
        raise HTTPException(status_code=400, detail="Please upload a PDF file.")

    # Enforce the same upload limit for template PDFs.
    pdf_bytes = await file.read(MAX_UPLOAD_SIZE + 1)
    if len(pdf_bytes) > MAX_UPLOAD_SIZE:
        raise HTTPException(status_code=413, detail="PDF exceeds the 5 MB upload limit")
    if not pdf_bytes.startswith(b"%PDF-"):
        raise HTTPException(status_code=400, detail="Invalid PDF file")

    safe_name = f"{uuid4().hex}_{Path(file.filename).name}"
    destination = UPLOAD_DIR / safe_name
    destination.write_bytes(pdf_bytes)

    return {
        "filename": safe_name,
        "original_filename": file.filename,
        "url": f"http://localhost:8000/uploads/{safe_name}",
        "size": len(pdf_bytes),
    }


@app.post("/upload")
async def process_pdf_with_ocr(
    pdf: UploadFile = File(...), selected_pages: str = Form(default="")
):
    if not pdf.filename or Path(pdf.filename).suffix.lower() != ".pdf":
        raise HTTPException(status_code=400, detail="Only PDF files are allowed")

    if pdf.content_type != "application/pdf":
        raise HTTPException(status_code=400, detail="Only PDF files are allowed")

    pdf_bytes = await pdf.read(MAX_UPLOAD_SIZE + 1)

    if len(pdf_bytes) > MAX_UPLOAD_SIZE:
        raise HTTPException(status_code=413, detail="PDF exceeds the 5 MB upload limit")

    if not pdf_bytes.startswith(b"%PDF-"):
        raise HTTPException(status_code=400, detail="Invalid PDF file")

    try:
        # Convert "2,4,5,7" into [2, 4, 5, 7]
        pages = None

        if selected_pages.strip():
            pages = [
                int(number.strip())
                for number in selected_pages.split(",")
                if number.strip()
            ]

        data = read_images(preprocess_pdf(pdf_bytes, selected_pages=pages))

    except (ValueError, Exception) as error:
        logger.exception("PDF processing failed")
        raise HTTPException(
            status_code=422, detail="Could not process selected PDF pages"
        ) from error

    return {
        "message": "PDF processed",
        "selected_pages": pages,
        "file": {
            "name": pdf.filename,
            "type": pdf.content_type,
            "size": len(pdf_bytes),
        },
        "data": data,
    }
