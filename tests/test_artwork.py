import struct
import unittest
import wave
from types import SimpleNamespace
from unittest import mock

from mutagen.flac import FLAC, Picture
from mutagen.id3 import APIC
from mutagen.mp4 import MP4Cover
from mutagen.wave import WAVE

from appenv import wave_app, LIBRARY

IMG = b"\x89PNG\r\n\x1a\nfake"


def make_flac(path, art=True):
    # Minimal STREAMINFO: 44.1 kHz, stereo, 16 bit, no frames.
    info = struct.pack(">HH3x3xQ16x", 4096, 4096, (44100 << 44) | (1 << 41) | (15 << 36))
    path.write_bytes(b"fLaC\x80\x00\x00\x22" + info)
    if art:
        audio, picture = FLAC(path), Picture()
        picture.type, picture.mime, picture.data = 3, "image/png", IMG
        audio.add_picture(picture)
        audio.save()


def make_wav(path):
    with wave.open(str(path), "wb") as w:
        w.setparams((1, 2, 44100, 0, "NONE", ""))
        w.writeframes(b"\0\0" * 100)
    audio = WAVE(path)
    audio.add_tags()
    audio.tags.add(APIC(encoding=3, mime="image/png", type=3, data=IMG))
    audio.save()


class ArtworkTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        folder = LIBRARY / "Arte"
        folder.mkdir(parents=True, exist_ok=True)
        make_flac(folder / "a.flac")
        make_flac(folder / "plain.flac", art=False)
        make_wav(folder / "b.wav")
        cls.client = wave_app.app.test_client()

    def test_endpoint_serves_flac_and_wav_covers(self):
        for name in ("a.flac", "b.wav"):
            r = self.client.get(f"/api/artwork/Arte/{name}")
            self.assertEqual((r.status_code, r.mimetype, r.data), (200, "image/png", IMG), name)
        self.assertEqual(self.client.get("/api/artwork/Arte/plain.flac").status_code, 404)

    def test_m4a_cover_from_mp4_tags(self):
        fake = SimpleNamespace(tags={"covr": [MP4Cover(IMG, imageformat=MP4Cover.FORMAT_JPEG)]})
        with mock.patch.object(wave_app.mutagen, "File", return_value=fake):
            self.assertEqual(wave_app._embedded_art(LIBRARY / "Arte" / "x.m4a"), (IMG, "image/jpeg"))

    def test_scan_reports_covers(self):
        tracks = self.client.get("/api/folder/Arte/tracks").get_json()
        self.assertEqual({t["filename"]: t["has_art"] for t in tracks},
                         {"a.flac": True, "b.wav": True, "plain.flac": False})
        source = next(s for s in self.client.get("/api/sources").get_json() if s["folder"] == "Arte")
        self.assertEqual(source["coverUrl"], "/api/artwork/Arte/a.flac")


if __name__ == "__main__":
    unittest.main()
