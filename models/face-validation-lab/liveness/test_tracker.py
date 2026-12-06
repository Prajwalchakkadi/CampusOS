import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
import unittest
from tracker import TemporalFaceTracker


def face(x, y=100):
    return {
        "box": [x, y, 100, 120],
        "landmarks": [[x + 30, y + 35], [x + 70, y + 35],
                      [x + 50, y + 60], [x + 35, y + 90],
                      [x + 65, y + 90]],
        "score": 0.99,
    }


class TrackerTests(unittest.TestCase):

    def test_single_face(self):
        tracker = TemporalFaceTracker()
        result = tracker.update([face(100)])
        self.assertEqual(len(result), 1)
        self.assertEqual(result[0]["track_id"], 1)

    def test_same_face_continuity(self):
        tracker = TemporalFaceTracker()
        first = tracker.update([face(100)])
        second = tracker.update([face(110)])
        self.assertEqual(first[0]["track_id"], second[0]["track_id"])

    def test_multiple_faces(self):
        tracker = TemporalFaceTracker()
        result = tracker.update([face(100), face(400)])
        self.assertEqual(len(result), 2)
        self.assertNotEqual(result[0]["track_id"], result[1]["track_id"])

    def test_missed_frame_recovery(self):
        tracker = TemporalFaceTracker(max_missed=2)
        first = tracker.update([face(100)])
        tracker.update([])
        result = tracker.update([face(105)])
        self.assertEqual(first[0]["track_id"], result[0]["track_id"])

    def test_track_expiration(self):
        tracker = TemporalFaceTracker(max_missed=2)
        tracker.update([face(100)])
        tracker.update([])
        tracker.update([])
        tracker.update([])
        self.assertEqual(len(tracker.tracks), 0)


if __name__ == "__main__":
    unittest.main(verbosity=2)
