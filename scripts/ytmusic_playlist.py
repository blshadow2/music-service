import json
import sys
from contextlib import redirect_stdout


MAX_TRACKS = 500


def playlist_rows(value):
    if isinstance(value, dict):
        for key, child in value.items():
            if key == "musicResponsiveListItemRenderer":
                yield child
            else:
                yield from playlist_rows(child)
    elif isinstance(value, list):
        for child in value:
            yield from playlist_rows(child)


def read_playlist(playlist_id):
    try:
        from ytmusicapi import YTMusic
    except ImportError:
        return {"error": "unavailable"}

    class PlaylistClient(YTMusic):
        def __init__(self):
            super().__init__(language="ko")
            self.rows = []

        def _send_request(self, *args, **kwargs):
            response = super()._send_request(*args, **kwargs)
            self.rows.extend(playlist_rows(response))
            return response

    client = PlaylistClient()
    # 페이지 경계에서도 상한을 넘는 곡이 있는지 확인한다.
    playlist = client.get_playlist(playlist_id, limit=MAX_TRACKS + 1)
    tracks = playlist["tracks"]
    if len(client.rows) != len(tracks):
        return {"error": "upstream"}

    # 비로그인 응답에서는 원본 수록 행의 videoId가 필요하다.
    items = []
    for row, track in zip(client.rows[:MAX_TRACKS], tracks[:MAX_TRACKS]):
        artists = [artist.get("name") for artist in track.get("artists") or []]
        items.append({
            "videoId": (row.get("playlistItemData") or {}).get("videoId"),
            "title": track.get("title"),
            "artists": [name for name in artists if isinstance(name, str)],
        })

    return {
        "title": playlist["title"],
        "description": playlist.get("description"),
        "tracks": items,
        "truncated": len(tracks) > MAX_TRACKS,
    }


def main():
    if len(sys.argv) != 2:
        result = {"error": "upstream"}
    else:
        with redirect_stdout(sys.stderr):
            try:
                result = read_playlist(sys.argv[1])
            except KeyError:
                result = {"error": "not_found"}
            except Exception:
                result = {"error": "upstream"}
    print(json.dumps(result))


if __name__ == "__main__":
    main()
