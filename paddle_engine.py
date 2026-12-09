from threading import Lock

from paddleocr import TextRecognition

model_name = "en_PP-OCRv5_mobile_rec"
model = None
model_lock = Lock()


def recognize(image):
    global model

    with model_lock:
        if model is None:
            # Load the English handwriting model once and reuse it for all fields.
            model = TextRecognition(model_name=model_name, device="cpu")
        results = model.predict(input=image, batch_size=1)

    if not results:
        raise RuntimeError("PaddleOCR returned no recognition result")

    result = results[0].json.get("res", {})
    text = result.get("rec_text")
    confidence = result.get("rec_score")
    if not isinstance(text, str) or not isinstance(confidence, (int, float)):
        raise RuntimeError("PaddleOCR returned an invalid recognition result")

    return text, float(confidence)
