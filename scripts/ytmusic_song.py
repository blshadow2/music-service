import json
import sys
from contextlib import redirect_stdout


def read_song(video_id):
    try:
        from ytmusicapi import YTMusic
    except ImportError:
        return {"error": "unavailable"}

    song = YTMusic(language="ko").get_song(video_id)
    details = song.get("videoDetails") or {}
    if not details and song.get("playabilityStatus", {}).get("status") in {
        "ERROR", "UNPLAYABLE", "LOGIN_REQUIRED",
    }:
        return {"error": "not_found"}

    def read_text(key):
        for value in (details.get(key), song.get(key)):
            if isinstance(value, str) and value.strip():
                return value
        return ""

    keywords = []
    for fields in (details, song):
        values = fields.get("keywords")
        if isinstance(values, list):
            keywords.extend(word for word in values if isinstance(word, str) and word.strip())

    return {
        "title": read_text("title"),
        "author": read_text("author"),
        "description": read_text("shortDescription"),
        "keywords": list(dict.fromkeys(keywords)),
    }


def main():
    if len(sys.argv) != 2:
        result = {"error": "upstream"}
    else:
        with redirect_stdout(sys.stderr):
            try:
                result = read_song(sys.argv[1])
            except KeyError:
                result = {"error": "not_found"}
            except Exception:
                result = {"error": "upstream"}
    print(json.dumps(result))


if __name__ == "__main__":
    main()
