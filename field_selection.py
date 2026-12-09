import json
from pathlib import Path

from fastapi import APIRouter
from pydantic import BaseModel, Field


router = APIRouter()

ROOT = Path(__file__).parent
TEMPLATE_DIR = ROOT / "data" / "templates"

TEMPLATE_DIR.mkdir(parents=True, exist_ok=True)


# Stores one selected field's name and PDF coordinates
class FieldBox(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    page: int = Field(ge=1)

    # Selected field position and dimensions
    x: float = Field(ge=0, le=1)
    y: float = Field(ge=0, le=1)
    width: float = Field(gt=0, le=1)
    height: float = Field(gt=0, le=1)


# referance points of the form
class ReferencePoint(BaseModel):
    page: int
    x: float
    y: float


# Complete template data received from React
class TemplatePayload(BaseModel):
    template_name: str
    pdf_filename: str
    reference_points: dict[str, ReferencePoint]
    fields: list[FieldBox]


# Save selected fields as a JSON template
@router.post("/api/templates")
def save_template(payload: TemplatePayload):

    # Create a safe filename from the template name
    safe_name = "".join(
        c for c in payload.template_name if c.isalnum() or c in ("-", "_")
    ).strip()

    if not safe_name:
        safe_name = "form_template"

    output = TEMPLATE_DIR / f"{safe_name}.json"

    # Convert Pydantic data into a Python dictionary
    data = payload.model_dump()

    # Save the template as a formatted JSON file
    output.write_text(json.dumps(data, indent=2), encoding="utf-8")

    return {"message": "Template saved", "filename": output.name, "path": str(output)}


# Return the names of all saved templates
@router.get("/api/templates")
def list_templates():

    return [{"filename": p.name} for p in TEMPLATE_DIR.glob("*.json")]
