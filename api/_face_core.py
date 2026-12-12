"""YuNet/SFace face embeddings shared by the local worker script and the Vercel function.

YuNet scores large faces poorly at full resolution: a close-up selfie scored 0.87 at 1122 px wide and
0.94 at 640 px. Detection therefore runs at the input size (small faces in crowds) and on a copy whose
longest side is 640 px (large faces). Boxes are mapped back to the input and duplicates removed (IoU).
Embeddings are always computed on the full-resolution image.

Files whose name starts with "_" are not exposed as Vercel functions.
"""
import os

import cv2
import numpy as np

SCORE_THRESHOLD = 0.9
SMALL_SIDE = 640
MIN_FACE_PX = 40
IOU_DUPLICATE = 0.3

MODELS_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "_models")
YUNET_MODEL = os.path.join(MODELS_DIR, "face_detection_yunet_2023mar.onnx")
SFACE_MODEL = os.path.join(MODELS_DIR, "face_recognition_sface_2021dec.onnx")


def _detect(image, model, scale):
    height, width = image.shape[:2]
    resized = image
    if scale != 1:
        resized = cv2.resize(image, (round(width * scale), round(height * scale)), interpolation=cv2.INTER_AREA)
    detector = cv2.FaceDetectorYN.create(model, "", (resized.shape[1], resized.shape[0]), SCORE_THRESHOLD)
    _, faces = detector.detect(resized)
    if faces is None:
        return []
    faces = faces.copy()
    faces[:, :14] /= scale  # box (x, y, w, h) and 5 landmarks back to input coordinates
    return list(faces)


def _iou(a, b):
    ax2, ay2, bx2, by2 = a[0] + a[2], a[1] + a[3], b[0] + b[2], b[1] + b[3]
    inter = max(0.0, min(ax2, bx2) - max(a[0], b[0])) * max(0.0, min(ay2, by2) - max(a[1], b[1]))
    union = a[2] * a[3] + b[2] * b[3] - inter
    return inter / union if union > 0 else 0.0


def embed(data, detector_model=YUNET_MODEL, recognizer_model=SFACE_MODEL):
    """Return {"count": faces detected, "vectors": 128-d embeddings of faces large enough to match}."""
    image = cv2.imdecode(np.frombuffer(data, dtype=np.uint8), cv2.IMREAD_COLOR)
    if image is None:
        raise ValueError("Invalid image")
    longest = max(image.shape[:2])
    scales = [1.0] + ([SMALL_SIDE / longest] if longest > SMALL_SIDE else [])
    candidates = sorted((f for s in scales for f in _detect(image, detector_model, s)), key=lambda f: -f[14])
    faces = []
    for face in candidates:
        if all(_iou(face, kept) < IOU_DUPLICATE for kept in faces):
            faces.append(face)

    recognizer = cv2.FaceRecognizerSF.create(recognizer_model, "")
    vectors = [
        recognizer.feature(recognizer.alignCrop(image, face)).flatten().tolist()
        for face in faces
        if min(face[2:4]) >= MIN_FACE_PX
    ]
    return {"count": len(faces), "vectors": vectors}
