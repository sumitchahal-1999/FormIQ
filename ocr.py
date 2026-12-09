from difflib import SequenceMatcher

from paddle_engine import recognize

image_scale = 4
# Coordinates map the handwritten boxes in the supplied application form.
page_fields = {
    1: [
        {
            "field": "customerId",
            "x": 315,
            "y": 118,
            "width": 95,
            "height": 20,
            "format": "digits",
        },
        {
            "field": "depositReceiptNumber",
            "x": 210,
            "y": 136,
            "width": 200,
            "height": 20,
            "format": "digits",
        },
        {
            "field": "maturityDate",
            "x": 475,
            "y": 130,
            "width": 85,
            "height": 20,
            "format": "dateDmy",
        },
        {
            "field": "branch",
            "x": 175,
            "y": 190,
            "width": 150,
            "height": 25,
            "format": "letters",
        },
        {
            "field": "tenureMonths",
            "x": 475,
            "y": 210,
            "width": 60,
            "height": 20,
            "format": "digits",
        },
        {"field": "applicantName", "x": 95, "y": 298, "width": 70, "height": 24},
        {
            "field": "dateOfBirth",
            "x": 470,
            "y": 298,
            "width": 90,
            "height": 24,
            "format": "dd MM yy",
        },
        {
            "field": "pan",
            "x": 305,
            "y": 390,
            "width": 125,
            "height": 25,
            "format": "alphanumeric",
        },
        {
            "field": "communicationAddress",
            "x": 158,
            "y": 598,
            "width": 552,
            "height": 65,
            "format": "text",
        },
        {
            "field": "mobileNumber",
            "x": 395,
            "y": 660,
            "width": 241,
            "height": 19,
            "format": "digits",
        },
    ]
}


def normalize_raw(field, raw):
    field_format = field.get("format")

    if field_format == "digits":
        return "".join(character for character in raw if character.isdigit())
    if field_format in {"accountNumber", "micr"}:
        digits = "".join(character for character in raw if character.isdigit())
        if field_format == "accountNumber" and 9 <= len(digits) <= 18:
            return digits
        if field_format == "micr" and len(digits) == 9:
            return digits
        return ""
    if field_format == "letters":
        return " ".join(
            "".join(
                character
                for character in raw
                if character.isalpha() or character == " "
            ).split()
        )
    if field_format == "alphanumeric":
        return "".join(character for character in raw if character.isalnum()).upper()
    if field_format == "ifsc":
        code = "".join(character for character in raw if character.isalnum()).upper()
        return code if len(code) == 11 and code[:4].isalpha() and code[4] == "0" else ""
    if field_format == "dateDmy":
        digits = "".join(character for character in raw if character.isdigit())
        if len(digits) == 6:
            return f"{digits[:2]} {digits[2:4]} {digits[4:]}"
        return ""
    if field_format == "dateDmyFull":
        digits = "".join(character for character in raw if character.isdigit())
        if len(digits) == 8:
            return f"{digits[:2]} {digits[2:4]} {digits[4:]}"
        return ""
    return raw.strip()


def similarity(first, second):
    left = "".join(character for character in first.upper() if character.isalnum())
    right = "".join(character for character in second.upper() if character.isalnum())
    return SequenceMatcher(None, left, right).ratio()


def choose_candidate(candidates):
    counts = {}
    for candidate in candidates:
        counts[candidate["raw"]] = counts.get(candidate["raw"], 0) + 1

    best_count = max(counts.values())
    best_candidates = [
        candidate for candidate in candidates if counts[candidate["raw"]] == best_count
    ]
    return next(
        (candidate for candidate in best_candidates if candidate["variant"] == "ink"),
        max(best_candidates, key=lambda candidate: candidate["score"]),
    )


def get_confidence(candidates):
    agreements = [
        similarity(candidates[first]["raw"], candidates[second]["raw"])
        for first in range(len(candidates))
        for second in range(first + 1, len(candidates))
    ]
    agreement = sum(agreements) / len(agreements) if agreements else 0
    recognition_score = sum(candidate["score"] for candidate in candidates) / len(
        candidates
    )
    return round(agreement * 0.8 + recognition_score * 0.2, 2)


def read_images(images):
    records = []

    for page_number, (original, ink) in enumerate(images, start=1):
        for field in page_fields.get(page_number, []):
            # Recognize the same field on both images and prefer agreement.
            left = field["x"] * image_scale
            top = field["y"] * image_scale
            width = field["width"] * image_scale
            height = field["height"] * image_scale
            candidates = []

            for variant, page_image in (("original", original), ("ink", ink)):
                crop = page_image[top : top + height, left : left + width]
                text, score = recognize(crop)
                raw = normalize_raw(field, text)
                if raw:
                    candidates.append(
                        {
                            "raw": raw,
                            "score": score,
                            "variant": variant,
                        }
                    )

            if candidates:
                best = choose_candidate(candidates)
                records.append(
                    {
                        "field": field["field"],
                        "raw": best["raw"],
                        "confidence": get_confidence(candidates),
                    }
                )

    return records
