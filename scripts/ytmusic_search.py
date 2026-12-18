import json
import sys
from contextlib import redirect_stdout


def search_songs(query):
    try:
        from ytmusicapi import YTMusic
    except ImportError:
        return {"error": "unavailable"}

    results = YTMusic(language="ko").search(query, filter="songs", limit=5)
    songs = []
    for result in results:
        title = result.get("title")
        if not isinstance(title, str) or not title.strip():
            continue
        artists = []
        for artist in result.get("artists") or []:
            name = artist.get("name") if isinstance(artist, dict) else None
            if isinstance(name, str) and name.strip():
                artists.append(name.strip())
        if artists:
            songs.append({"title": title.strip(), "artists": artists})
    return songs


def main():
    if len(sys.argv) != 2:
        result = {"error": "upstream"}
    else:
        with redirect_stdout(sys.stderr):
            try:
                result = search_songs(sys.argv[1])
            except Exception:
                result = {"error": "upstream"}
    print(json.dumps(result))


if __name__ == "__main__":
    main()
