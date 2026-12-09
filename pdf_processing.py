import cv2
import numpy as np
import pypdfium2 as pdfium

render_scale = 4
blue_kernel = np.ones((2, 2), dtype=np.uint8)


def preprocess_pdf(pdf_bytes, selected_pages=None):
    """
    selected_pages uses actual PDF page numbers (1-based).
    Example: [2, 4, 5, 7]

    If selected_pages is None, process all pages.
    """

    document = pdfium.PdfDocument(pdf_bytes)

    try:
        total_pages = len(document)

        if selected_pages is None:
            page_numbers = list(range(1, total_pages + 1))
        else:
            page_numbers = sorted(set(selected_pages))

        # Validate selected page numbers
        for number in page_numbers:
            if number < 1 or number > total_pages:
                raise ValueError(
                    f"Invalid page number: {number}. PDF has {total_pages} pages."
                )

        for page_number in page_numbers:
            # Convert 1-based page number to PDFium's 0-based index
            page_index = page_number - 1

            page = document[page_index]
            bitmap = None

            try:
                bitmap = page.render(scale=render_scale)
                original = bitmap.to_numpy().copy()

                hsv = cv2.cvtColor(original, cv2.COLOR_BGR2HSV)

                blue_ink = (
                    (hsv[:, :, 0] >= 75)
                    & (hsv[:, :, 0] <= 145)
                    & (hsv[:, :, 1] > 120)
                    & (hsv[:, :, 2] > 25)
                )

                ink = np.where(blue_ink, 0, 255).astype(np.uint8)
                ink = cv2.erode(ink, blue_kernel)
                ink = cv2.cvtColor(ink, cv2.COLOR_GRAY2BGR)

                # Preserve rotation based on the ORIGINAL PDF page number
                if page_number >= 4:
                    original = cv2.rotate(original, cv2.ROTATE_90_COUNTERCLOCKWISE)
                    ink = cv2.rotate(ink, cv2.ROTATE_90_COUNTERCLOCKWISE)

                # Keep the existing two-image output format
                yield original, ink

            finally:
                if bitmap is not None:
                    bitmap.close()
                page.close()

    finally:
        document.close()
