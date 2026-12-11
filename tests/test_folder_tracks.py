import shutil
import unittest

from appenv import wave_app, LIBRARY

FOLDER = "FolderTracksSplit"


class FolderTracksSplitTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        folder = LIBRARY / FOLDER
        folder.mkdir(parents=True, exist_ok=True)
        (folder / "Art - Song.mp3").write_bytes(b"")
        (folder / "Plain.mp3").write_bytes(b"")
        cls.client = wave_app.app.test_client()

    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(LIBRARY / FOLDER, ignore_errors=True)

    def test_stem_with_separator_splits_artist_and_title(self):
        tracks = {t["filename"]: t for t in self.client.get(f"/api/folder/{FOLDER}/tracks").get_json()}
        self.assertEqual((tracks["Art - Song.mp3"]["artist"], tracks["Art - Song.mp3"]["name"]),
                         ("Art", "Song"))

    def test_stem_without_separator_keeps_folder_artist(self):
        tracks = {t["filename"]: t for t in self.client.get(f"/api/folder/{FOLDER}/tracks").get_json()}
        self.assertEqual((tracks["Plain.mp3"]["artist"], tracks["Plain.mp3"]["name"]),
                         (FOLDER, "Plain"))


if __name__ == "__main__":
    unittest.main()
