"""Keep the reversible mascot pause scoped and independent of reply counts."""
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[1]


class MascotPauseTests(unittest.TestCase):
    def test_pause_gates_render_and_keeps_prompt_counters(self):
        html = (ROOT / "stage5/index.html").read_text(encoding="utf-8")
        js = (ROOT / "stage5/app.js").read_text(encoding="utf-8")
        css = (ROOT / "stage5/style.css").read_text(encoding="utf-8")
        self.assertIn('data-thread-mascot-motion="off"', html)
        self.assertIn('id="threadPromptTicker"', html)
        self.assertIn('threadMascotMotion==="off"||phase!=="reply"', js)
        self.assertIn('html[data-thread-mascot-motion="off"] .thread-buddy', css)
        self.assertIn("animation:none!important;transition:none!important", css)
        self.assertIn('threadPromptTracker.finish(promptTurn,"reply")', js)
