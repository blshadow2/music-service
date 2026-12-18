import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path


SCRIPT = Path(__file__).with_name("ytmusic_song.py")


class VideoInfoTest(unittest.TestCase):
    def run_with_module(self, module):
        with tempfile.TemporaryDirectory() as directory:
            Path(directory, "ytmusicapi.py").write_text(module, encoding="utf-8")
            result = subprocess.run(
                [sys.executable, "-B", str(SCRIPT), "abcdefghijk"],
                env={**os.environ, "PYTHONPATH": directory},
                capture_output=True,
                text=True,
                check=True,
            )
        self.assertEqual(len(result.stdout.splitlines()), 1)
        return json.loads(result.stdout)

    def test_top_level_and_video_details(self):
        fields = {
            "title": "창귀",
            "author": "채널",
            "shortDescription": "원곡: 안예은 - 창귀",
            "keywords": ["아카네 리제", None, "안예은"],
        }
        for payload in [fields, {"videoDetails": fields}]:
            with self.subTest(payload=payload):
                result = self.run_with_module(
                    "class YTMusic:\n"
                    "    def __init__(self, language): pass\n"
                    "    def get_song(self, video_id):\n"
                    "        assert video_id == 'abcdefghijk'\n"
                    "        print('mock output')\n"
                    f"        return {payload!r}\n"
                )
                self.assertEqual(result, {
                    "title": "창귀",
                    "author": "채널",
                    "description": "원곡: 안예은 - 창귀",
                    "keywords": ["아카네 리제", "안예은"],
                })

    def test_missing_metadata_and_import_failure(self):
        self.assertEqual(self.run_with_module(
            "class YTMusic:\n"
            "    def __init__(self, language): pass\n"
            "    def get_song(self, video_id): return {'videoDetails': {'title': '창귀'}}\n"
        ), {"title": "창귀", "author": "", "description": "", "keywords": []})
        self.assertEqual(self.run_with_module("raise ImportError"), {"error": "unavailable"})


if __name__ == "__main__":
    unittest.main()
