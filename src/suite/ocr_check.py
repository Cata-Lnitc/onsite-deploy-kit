"""Smoke test the isolated offline OCR stack using only synthetic pixels."""
import os
import sys

os.environ.update(OMP_NUM_THREADS="1", OPENBLAS_NUM_THREADS="1", MKL_NUM_THREADS="1")
try:
    from PIL import Image, ImageDraw, ImageFont
    from rapidocr_onnxruntime import RapidOCR
    import numpy as np

    picture = Image.new("RGB", (440, 110), "white")
    draw = ImageDraw.Draw(picture)
    draw.text((18, 10), "483726", fill="black", font=ImageFont.load_default(size=72))
    engine = RapidOCR(intra_op_num_threads=1, inter_op_num_threads=1)
    result, _ = engine(np.asarray(picture), use_det=False, use_cls=False, use_rec=True)
    if not result or "483726" not in "".join(str(line[0]) for line in result).replace(" ", ""):
        raise ValueError("OCR synthetic sample failed")
    print("OCR_READY")
except Exception as failure:
    print("OCR_UNAVAILABLE " + type(failure).__name__, file=sys.stderr)
    sys.exit(2)
