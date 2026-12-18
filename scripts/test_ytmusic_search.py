import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path


SCRIPT = Path(__file__).with_name("ytmusic_search.py")
FAKE_MODULE = """
print("import log")

class YTMusic:
    def __init__(self, *, language):
        assert language == "ko"

    def search(self, query, *, filter, limit):
        assert filter == "songs"
        assert limit == 5
        print("search log")
        if query == "failure":
            raise RuntimeError("upstream")
        assert query == "ケセラセラ"
        return [
            {"title": "ケセラセラ", "artists": [{"name": "Mrs. GREEN APPLE"}, {"name": "두 번째"}], "videoId": "abc"},
            {"title": "no artists", "artists": [{"id": "missing-name"}]},
            {"artists": [{"name": "missing title"}]},
        ]
"""


class YouTubeMusicSearchTest(unittest.TestCase):
    def run_search(self, query):
        with tempfile.TemporaryDirectory() as directory:
            Path(directory, "ytmusicapi.py").write_text(FAKE_MODULE, encoding="utf-8")
            return subprocess.run(
                [sys.executable, "-B", str(SCRIPT), query],
                env={"PYTHONPATH": directory}, capture_output=True, text=True, check=True,
            )

    def test_outputs_only_song_titles_and_artist_names_on_stdout(self):
        result = self.run_search("ケセラセラ")
        self.assertEqual(len(result.stdout.splitlines()), 1)
        self.assertEqual(json.loads(result.stdout), [
            {"title": "ケセラセラ", "artists": ["Mrs. GREEN APPLE", "두 번째"]},
        ])
        self.assertEqual(result.stderr.splitlines(), ["import log", "search log"])

    def test_outputs_upstream_error(self):
        result = self.run_search("failure")
        self.assertEqual(result.stdout.splitlines(), ['{"error": "upstream"}'])


if __name__ == "__main__":
    unittest.main()
