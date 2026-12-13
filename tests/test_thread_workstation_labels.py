import unittest

from scripts.thread_workstation_labels import APP_LABELS, INDEX_LABELS, patch_labels


class WorkstationLabelsTests(unittest.TestCase):
    def test_only_display_text_changes(self):
        ids = '<header class="top-bar"><div id="chatThread"><input id="message">'
        storage = 'const storageKey="odin-stage5-conversation"; "X-Odin-Request";'
        index, app = patch_labels(ids + "\n" + "\n".join(INDEX_LABELS),
                                  storage + "\n" + "\n".join(APP_LABELS))
        self.assertTrue(index.startswith(ids))
        self.assertTrue(app.startswith(storage))
        self.assertIn("<title>Thread Workstation</title>", index)
        self.assertIn("Turn Odin 2 Wi-Fi", app)
        self.assertNotIn("Message Odin", index)
        self.assertNotIn("on Odin.", app)

    def test_refuses_partial_legacy_match_or_duplicate_application(self):
        with self.assertRaises(ValueError):
            patch_labels("<title>Odin AI Workstation</title>", "")
        pair = patch_labels('<header class="top-bar"><div id="chatThread">\n'+
                            "\n".join(INDEX_LABELS),"\n".join(APP_LABELS))
        with self.assertRaises(ValueError):
            patch_labels(*pair)


if __name__ == "__main__":
    unittest.main()
