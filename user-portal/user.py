import os
import logging

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pymongo import MongoClient

# MongoDB connection (same database as Admin Portal)
MONGO_URI = os.getenv("MONGO_URI", "mongodb://localhost:27017/")

mongo_client = MongoClient(MONGO_URI, serverSelectionTimeoutMS=5000)

db = mongo_client["banking_ai"]
templates_collection = db["form_templates"]

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

app = FastAPI(title="Banking AI - User Portal", version="1.0.0")

# React User Portal
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5174", "http://127.0.0.1:5174"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/user")
def home():
    return {"message": "user Banking AI User Portal API is running"}


# Get all available form templates
@app.get("/user/api/templates")
def get_templates():
    try:
        templates = list(
            templates_collection.find(
                {},
                {
                    "_id": 0,
                    "template_id": 1,
                    "template_name": 1,
                    "total_pages": 1,
                    "required_pages": 1,
                },
            )
        )

        return {"count": len(templates), "templates": templates}

    except Exception as error:
        logger.exception("Could not fetch templates")
        raise HTTPException(
            status_code=500, detail="Could not fetch form templates"
        ) from error


# Get one selected template
@app.get("/user/api/templates/{template_id}")
def get_template(template_id: str):
    try:
        template = templates_collection.find_one(
            {"template_id": template_id}, {"_id": 0}
        )

        if not template:
            raise HTTPException(status_code=404, detail="Template not found")

        return template

    except HTTPException:
        raise

    except Exception as error:
        logger.exception("Could not fetch template")
        raise HTTPException(
            status_code=500, detail="Could not fetch selected template"
        ) from error
