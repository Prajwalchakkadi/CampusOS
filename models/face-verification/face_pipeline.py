import math
from pathlib import Path

import numpy as np
import onnxruntime as ort
from PIL import Image


MODEL_PATH = Path(__file__).with_name("face_detection_yunet_2023mar.onnx")

INPUT_SIZE = 640
STRIDES = (8, 16, 32)
CONFIDENCE_THRESHOLD = 0.60
NMS_THRESHOLD = 0.30
TOP_K = 5000


def nms(boxes, scores, threshold=NMS_THRESHOLD):
    if len(boxes) == 0:
        return []

    order = np.argsort(scores)[::-1][:TOP_K]
    keep = []

    while len(order):
        current = int(order[0])
        keep.append(current)

        if len(order) == 1:
            break

        remaining = order[1:]

        x1 = np.maximum(boxes[current, 0], boxes[remaining, 0])
        y1 = np.maximum(boxes[current, 1], boxes[remaining, 1])
        x2 = np.minimum(
            boxes[current, 0] + boxes[current, 2],
            boxes[remaining, 0] + boxes[remaining, 2]
        )
        y2 = np.minimum(
            boxes[current, 1] + boxes[current, 3],
            boxes[remaining, 1] + boxes[remaining, 3]
        )

        intersection = (
            np.maximum(0, x2 - x1) *
            np.maximum(0, y2 - y1)
        )

        area_current = boxes[current, 2] * boxes[current, 3]
        area_remaining = boxes[remaining, 2] * boxes[remaining, 3]

        union = area_current + area_remaining - intersection
        iou = intersection / np.maximum(union, 1e-12)

        order = remaining[iou <= threshold]

    return keep


class YuNetDetector:

    def __init__(self, model_path=MODEL_PATH):
        self.session = ort.InferenceSession(
            str(model_path),
            providers=["CPUExecutionProvider"]
        )

        self.input_name = self.session.get_inputs()[0].name

        expected = self.session.get_inputs()[0].shape
        if expected != [1, 3, INPUT_SIZE, INPUT_SIZE]:
            raise ValueError(f"Unexpected YuNet input shape: {expected}")

    @staticmethod
    def preprocess(image):
        if isinstance(image, Image.Image):
            image = image.convert("RGB")
            image = np.asarray(image)

        if not isinstance(image, np.ndarray):
            raise TypeError("Expected a PIL image or NumPy array")

        if image.ndim != 3 or image.shape[2] != 3:
            raise ValueError("Expected a three-channel RGB image")

        if image.dtype != np.uint8:
            raise TypeError("Expected an RGB image with uint8 pixel values")

        height, width = image.shape[:2]
        if width < 1 or height < 1:
            raise ValueError("Image dimensions must be positive")

        scale = min(INPUT_SIZE / width, INPUT_SIZE / height)
        resized_w = max(1, min(INPUT_SIZE, round(width * scale)))
        resized_h = max(1, min(INPUT_SIZE, round(height * scale)))

        resized = Image.fromarray(image).resize(
            (resized_w, resized_h),
            Image.Resampling.BILINEAR
        )
        resized = np.asarray(resized)

        pad_x = (INPUT_SIZE - resized_w) // 2
        pad_y = (INPUT_SIZE - resized_h) // 2

        padded = np.zeros(
            (INPUT_SIZE, INPUT_SIZE, 3),
            dtype=np.uint8
        )
        padded[
            pad_y:pad_y + resized_h,
            pad_x:pad_x + resized_w
        ] = resized[:, :, ::-1]

        tensor = padded.astype(np.float32).transpose(2, 0, 1)
        tensor = np.expand_dims(tensor, axis=0)

        transform = {
            "original_width": width,
            "original_height": height,
            "scale_x": resized_w / width,
            "scale_y": resized_h / height,
            "pad_x": pad_x,
            "pad_y": pad_y
        }

        return tensor, transform

    def decode(self, outputs, transform):
        all_boxes = []
        all_scores = []
        all_landmarks = []

        for scale, stride in enumerate(STRIDES):
            cls = outputs[scale][0, :, 0]
            obj = outputs[scale + 3][0, :, 0]
            bbox = outputs[scale + 6][0]
            kps = outputs[scale + 9][0]

            rows = INPUT_SIZE // stride
            cols = INPUT_SIZE // stride

            for r in range(rows):
                for c in range(cols):
                    idx = r * cols + c

                    cls_score = float(np.clip(cls[idx], 0.0, 1.0))
                    obj_score = float(np.clip(obj[idx], 0.0, 1.0))
                    score = math.sqrt(cls_score * obj_score)

                    if score < CONFIDENCE_THRESHOLD:
                        continue

                    cx = (c + float(bbox[idx, 0])) * stride
                    cy = (r + float(bbox[idx, 1])) * stride

                    try:
                        w = math.exp(float(bbox[idx, 2])) * stride
                        h = math.exp(float(bbox[idx, 3])) * stride
                    except OverflowError:
                        continue

                    if not all(math.isfinite(v) for v in (cx, cy, w, h)):
                        continue

                    x1 = cx - w / 2.0
                    y1 = cy - h / 2.0

                    landmarks = []
                    for n in range(5):
                        lx = (float(kps[idx, 2 * n]) + c) * stride
                        ly = (float(kps[idx, 2 * n + 1]) + r) * stride
                        landmarks.extend([lx, ly])

                    all_boxes.append([x1, y1, w, h])
                    all_scores.append(score)
                    all_landmarks.append(landmarks)

        if not all_boxes:
            return []

        boxes = np.asarray(all_boxes, dtype=np.float32)
        scores = np.asarray(all_scores, dtype=np.float32)

        nms_boxes = boxes.astype(np.int32)
        keep = nms(nms_boxes, scores)

        sx = transform["scale_x"]
        sy = transform["scale_y"]
        px = transform["pad_x"]
        py = transform["pad_y"]
        original_w = transform["original_width"]
        original_h = transform["original_height"]

        results = []

        for i in keep:
            x1, y1, w, h = boxes[i]

            x1 = (float(x1) - px) / sx
            y1 = (float(y1) - py) / sy
            x2 = (float(x1 * sx + px + w) - px) / sx
            y2 = (float(y1 * sy + py + h) - py) / sy

            left = max(0.0, min(float(original_w), x1))
            top = max(0.0, min(float(original_h), y1))
            right = max(0.0, min(float(original_w), x2))
            bottom = max(0.0, min(float(original_h), y2))

            points = np.asarray(
                all_landmarks[i],
                dtype=np.float32
            ).reshape(5, 2)

            points[:, 0] = (points[:, 0] - px) / sx
            points[:, 1] = (points[:, 1] - py) / sy
            points[:, 0] = np.clip(points[:, 0], 0, original_w)
            points[:, 1] = np.clip(points[:, 1], 0, original_h)

            results.append({
                "box": [
                    left,
                    top,
                    max(0.0, right - left),
                    max(0.0, bottom - top)
                ],
                "landmarks": points.tolist(),
                "score": float(scores[i])
            })

        return results

    def detect(self, image):
        tensor, transform = self.preprocess(image)
        outputs = self.session.run(
            None,
            {self.input_name: tensor}
        )
        return self.decode(outputs, transform)


if __name__ == "__main__":
    detector = YuNetDetector()
    print("YuNet model loaded successfully.")
    print("Input size:", INPUT_SIZE, "x", INPUT_SIZE)
    print("Detection strides:", STRIDES)
    print("Provider:", detector.session.get_providers())
    print("No face image has been processed in this test.")


SFACE_MODEL_PATH = Path(__file__).with_name(
    "face_recognition_sface_2021dec.onnx"
)

SFACE_TEMPLATE = np.array([
    [38.2946, 51.6963],
    [73.5318, 51.5014],
    [56.0252, 71.7366],
    [41.5493, 92.3655],
    [70.7299, 92.2041]
], dtype=np.float64)


def align_face(image, landmarks):
    """Align an RGB image using the official SFace five-point template."""

    if not isinstance(image, Image.Image):
        raise TypeError("Expected a PIL image")

    src = np.asarray(landmarks, dtype=np.float64)

    if src.shape != (5, 2) or not np.isfinite(src).all():
        raise ValueError("Expected five valid facial landmarks")

    src_mean = src.mean(axis=0)
    dst_mean = SFACE_TEMPLATE.mean(axis=0)

    src_centered = src - src_mean
    dst_centered = SFACE_TEMPLATE - dst_mean

    covariance = (dst_centered.T @ src_centered) / 5.0

    u, singular_values, vt = np.linalg.svd(covariance)

    sign = np.ones(2, dtype=np.float64)

    if np.linalg.det(covariance) < 0:
        sign[1] = -1.0

    rotation = u @ np.diag(sign) @ vt

    variance = np.mean(np.sum(src_centered ** 2, axis=1))

    if variance < 1e-12:
        raise ValueError("Facial landmarks are too close together")

    scale = np.sum(singular_values * sign) / variance

    if not np.isfinite(scale) or scale <= 0:
        raise ValueError("Invalid facial alignment scale")

    forward = scale * rotation

    translation = dst_mean - forward @ src_mean

    transform = np.column_stack((forward, translation))

    # Pillow expects destination-to-source coordinates.
    inverse = np.linalg.inv(transform[:, :2])
    inverse_offset = -inverse @ transform[:, 2]

    affine = (
        inverse[0, 0],
        inverse[0, 1],
        inverse_offset[0],
        inverse[1, 0],
        inverse[1, 1],
        inverse_offset[1]
    )

    aligned = image.convert("RGB").transform(
        (112, 112),
        Image.Transform.AFFINE,
        affine,
        resample=Image.Resampling.BILINEAR
    )

    return aligned


class SFaceRecognizer:

    def __init__(self, model_path=SFACE_MODEL_PATH):
        self.session = ort.InferenceSession(
            str(model_path),
            providers=["CPUExecutionProvider"]
        )

        self.input_name = self.session.get_inputs()[0].name
        self.output_name = self.session.get_outputs()[0].name

        expected = self.session.get_inputs()[0].shape

        if expected != [1, 3, 112, 112]:
            raise ValueError(f"Unexpected SFace input shape: {expected}")

    def embedding(self, aligned_image):
        if not isinstance(aligned_image, Image.Image):
            raise TypeError("Expected an aligned PIL image")

        if aligned_image.size != (112, 112):
            raise ValueError("SFace requires a 112x112 aligned image")

        # Input is RGB, matching OpenCV's BGR-to-RGB swapRB preprocessing.
        pixels = np.asarray(
            aligned_image.convert("RGB"),
            dtype=np.float32
        )

        tensor = pixels.transpose(2, 0, 1)[None, ...]

        result = self.session.run(
            [self.output_name],
            {self.input_name: tensor}
        )[0][0]

        if result.shape != (128,) or not np.isfinite(result).all():
            raise ValueError("Invalid SFace embedding")

        norm = np.linalg.norm(result)

        if norm < 1e-12:
            raise ValueError("SFace returned a zero embedding")

        return (result / norm).astype(np.float32)

    @staticmethod
    def cosine_similarity(embedding_a, embedding_b):
        a = np.asarray(embedding_a, dtype=np.float32)
        b = np.asarray(embedding_b, dtype=np.float32)

        if a.shape != (128,) or b.shape != (128,):
            raise ValueError("Expected two 128-dimensional embeddings")

        if not np.isfinite(a).all() or not np.isfinite(b).all():
            raise ValueError("Embedding contains invalid values")

        norm_a = np.linalg.norm(a)
        norm_b = np.linalg.norm(b)

        if norm_a < 1e-12 or norm_b < 1e-12:
            raise ValueError("Cannot compare zero embeddings")

        return float(np.dot(a, b) / (norm_a * norm_b))
