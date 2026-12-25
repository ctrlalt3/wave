"""Which SoundCloud results are safe to download. No network: the search is faked."""
import unittest
from unittest import mock

from appenv import wave_app  # noqa: F401  (sets up the throwaway base directory first)
import link_downloads
import soundcloud_match
from spotify_beatport import _song
from test_spotify_beatport import sc

SONG = _song("Night Drive", ["Lumen"], 200000)


class MatchTests(unittest.TestCase):
    def accepted(self, result, song=SONG):
        return soundcloud_match.score(song, result) >= soundcloud_match.MIN_SCORE

    def test_the_same_song_is_accepted(self):
        for result in (sc("Lumen - Night Drive", "Some Label"), sc("Night Drive", "Lumen", 204),
                       sc("Lumen - Night Drive (Original Mix)", "x", 196)):
            self.assertTrue(self.accepted(result), result["title"])

    def test_other_versions_are_rejected(self):
        for extra in ("(Kato Remix)", "(Kato Edit)", "(Sped Up)", "sped-up", "(Slowed + Reverb)", "(Live)",
                      "- Instrumental", "(Cover)", "[Bootleg]", "(Nightcore)", "(Karaoke)", "VIP"):
            self.assertFalse(self.accepted(sc(f"Lumen - Night Drive {extra}", "Lumen")), extra)

    def test_a_requested_version_must_be_that_one(self):
        remix = _song("Night Drive - Kato Remix", ["Lumen"], 200000)
        self.assertTrue(self.accepted(sc("Lumen - Night Drive (Kato Remix)"), remix))
        self.assertFalse(self.accepted(sc("Lumen - Night Drive (Other Remix)"), remix))
        self.assertFalse(self.accepted(sc("Lumen - Night Drive"), remix))
        sped = _song("Night Drive - Sped Up", ["Lumen"], 200000)
        self.assertFalse(self.accepted(sc("Lumen - Night Drive"), sped))

    def test_other_artist_preview_or_length_are_rejected(self):
        for result in (sc("Night Drive", "Someone Else"), sc("Other - Night Drive", "Someone"),
                       sc("Lumen - Night Drive", seconds=30), sc("Lumen - Night Drive", seconds=206),
                       sc("Lumen - Night Drive", seconds=3600), sc("Lumen - Night Drive", policy="SNIP"),
                       sc("Lumen - Night Drive", policy="BLOCK"), sc("Lumen - Morning Walk", "Lumen")):
            self.assertFalse(self.accepted(result), result)

    def test_half_an_artist_or_half_a_title_is_rejected(self):
        snake = _song("Night Drive", ["DJ Snake"], 200000)
        self.assertFalse(self.accepted(sc("DJ Shadow - Night Drive", "DJ Shadow"), snake))
        longer = _song("Hold On Tight", ["Lumen"], 200000)
        self.assertFalse(self.accepted(sc("Lumen - Hold On", "Lumen"), longer))

    def test_without_spotify_duration_nothing_is_searched(self):
        with mock.patch.object(soundcloud_match.soundcloud_stream, "_api") as api:
            self.assertIsNone(soundcloud_match.find(_song("Night Drive", ["Lumen"])))
        api.assert_not_called()

    def test_find_returns_the_best_accepted_url(self):
        results = [sc("Lumen - Night Drive (Kato Remix)"), sc("Lumen - Night Drive"),
                   {**sc("Lumen - Night Drive"), "permalink_url": "https://evil.example/x"}]
        with mock.patch.object(soundcloud_match.soundcloud_stream, "_api", return_value={"collection": results}):
            self.assertEqual(soundcloud_match.find(SONG), results[1]["permalink_url"])
        with mock.patch.object(soundcloud_match.soundcloud_stream, "_api", side_effect=OSError), \
                self.assertRaises(link_downloads.LinkError):
            soundcloud_match.find(SONG)

    def test_a_missing_article_or_the_artists_own_remix_tag_is_the_same_song(self):
        airbender = _song("The Last Airbender (VIP)", ["SLVL"], 150500)
        self.assertTrue(self.accepted(sc("SLVL - Last Airbender (VIP)", "slvlmusic", 150.5), airbender))
        shogun = _song("CAN YOU FEEL MY HEART", ["Shogun"], 246000)
        own = sc("CAN YOU FEEL MY HEART (SHOGUN REMIX) [FREE DL]", "SHOGUN", 246)
        self.assertTrue(self.accepted(own, shogun))
        self.assertFalse(self.accepted({**own, "duration": 249000}, shogun))  # own remix of another length
        self.assertFalse(self.accepted(sc("CAN YOU FEEL MY HEART (KATO REMIX)", "SHOGUN", 246), shogun))

    def test_drm_copies_are_skipped_and_named(self):
        def drm(result):
            return {**result, "media": {"transcodings": [{"format": {"protocol": "ctr-encrypted-hls"}},
                                                         {"format": {"protocol": "cbc-encrypted-hls"}}]}}
        locked, free = drm(sc("Lumen - Night Drive")), {**sc("Night Drive", "Lumen"),
                                                        "media": {"transcodings": [{"format": {"protocol": "hls"}}]}}
        with mock.patch.object(soundcloud_match.soundcloud_stream, "_api", return_value={"collection": [locked, free]}):
            self.assertEqual(soundcloud_match.find(SONG), free["permalink_url"])
        with mock.patch.object(soundcloud_match.soundcloud_stream, "_api", return_value={"collection": [locked]}), \
                self.assertRaisesRegex(link_downloads.LinkError, "DRM"):
            soundcloud_match.find(SONG)


if __name__ == "__main__":
    unittest.main()
