import math
from collections import deque


def box_center(box):
    x, y, width, height = box
    return x + width / 2, y + height / 2


def box_iou(a, b):
    ax, ay, aw, ah = a
    bx, by, bw, bh = b

    left = max(ax, bx)
    top = max(ay, by)
    right = min(ax + aw, bx + bw)
    bottom = min(ay + ah, by + bh)

    intersection = max(0, right - left) * max(0, bottom - top)
    union = aw * ah + bw * bh - intersection

    return intersection / union if union > 0 else 0.0


class TemporalFaceTracker:
    """Temporary geometric tracking; not identity or liveness verification."""

    def __init__(self, max_missed=5, history_size=30):
        self.max_missed = max_missed
        self.history_size = history_size
        self.tracks = {}
        self.next_id = 1
        self.frame_index = 0

    def update(self, detections):
        self.frame_index += 1

        candidates = []

        for track_id, track in self.tracks.items():
            for index, detection in enumerate(detections):
                old_box = track["box"]
                new_box = detection["box"]

                old_center = box_center(old_box)
                new_center = box_center(new_box)

                distance = math.dist(old_center, new_center)
                scale = max(old_box[2], old_box[3], 1.0)

                overlap = box_iou(old_box, new_box)

                if overlap >= 0.05 or distance <= scale * 0.75:
                    cost = distance / scale + (1.0 - overlap)
                    candidates.append((cost, track_id, index))

        candidates.sort()
        matched_tracks = set()
        matched_detections = set()

        for _, track_id, index in candidates:
            if track_id in matched_tracks or index in matched_detections:
                continue

            track = self.tracks[track_id]
            detection = detections[index]

            track["box"] = list(detection["box"])
            track["landmarks"] = detection["landmarks"]
            track["score"] = float(detection["score"])
            track["missed"] = 0
            track["last_frame"] = self.frame_index
            track["history"].append(box_center(detection["box"]))

            matched_tracks.add(track_id)
            matched_detections.add(index)

        for track_id in list(self.tracks):
            if track_id not in matched_tracks:
                self.tracks[track_id]["missed"] += 1

                if self.tracks[track_id]["missed"] > self.max_missed:
                    del self.tracks[track_id]

        for index, detection in enumerate(detections):
            if index in matched_detections:
                continue

            track_id = self.next_id
            self.next_id += 1

            history = deque(maxlen=self.history_size)
            history.append(box_center(detection["box"]))

            self.tracks[track_id] = {
                "box": list(detection["box"]),
                "landmarks": detection["landmarks"],
                "score": float(detection["score"]),
                "missed": 0,
                "last_frame": self.frame_index,
                "history": history,
            }

        return [
            {
                "track_id": track_id,
                "box": track["box"],
                "landmarks": track["landmarks"],
                "score": track["score"],
                "missed_frames": track["missed"],
                "frames_observed": len(track["history"]),
                "center": box_center(track["box"]),
                "motion_pixels": self.motion_distance(track),
            }
            for track_id, track in self.tracks.items()
            if track["missed"] == 0
        ]

    @staticmethod
    def motion_distance(track):
        history = list(track["history"])

        if len(history) < 2:
            return 0.0

        first = history[0]
        last = history[-1]

        return round(math.dist(first, last), 2)
