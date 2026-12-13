import unittest

from scripts.thread_workstation_frame import patch_frame, patch_sprite_server


INDEX = """<!doctype html>
<link rel="stylesheet" href="/style.css">
<body>
 <div class="chat-thread" id="chatThread">
 <div class="sidebar-title">Activity</div>
 <section id="readinessCard"></section>
 <script src="/readiness.js"></script>
"""
READINESS = """
 function render(s){
  assertSnapshot(s);
  snapshot=s;
 }
 try {} catch(error) {
   snapshot=null;
   node("readinessStatus").textContent=error.message;
 }
  if(!enabled){clearTimeout(timer);snapshot=null;buttons();return;}
"""


class ThreadFrameTests(unittest.TestCase):
    def test_fixed_frame_and_compact_progress_keep_original_controls(self):
        index, css, js = patch_frame(INDEX, "body{display:grid}", READINESS)
        self.assertIn('class="thread-framed"', index)
        self.assertEqual(index.count('id="chatThread"'), 1)
        self.assertIn('style.css?frame=12', index)
        self.assertIn("height:100dvh", css)
        self.assertIn("minmax(0,1fr)", css)
        self.assertIn("prefers-reduced-motion:no-preference", css)
        self.assertIn("thread-portal", css)
        self.assertIn("thread-nervous", css)
        self.assertIn("thread-wobble", css)
        self.assertIn("character.dataset.mood!==mood", js)
        self.assertLess(index.index('id="threadBuddy"'), index.index('id="chatThread"'))
        self.assertIn('for="threadReadinessBar"', index)
        self.assertIn('href="#readinessCard"', index)
        self.assertIn('id="readinessCard" tabindex="-1"', index)
        self.assertNotIn('href="#threadQueueHeading"', index)
        self.assertIn("assertSnapshot(s);\n  snapshot=s;\n  showFramedProgress(s);", js)
        self.assertIn('s.receipts.filter(r=>r.state==="passed")', js)
        self.assertEqual(js.count("showFramedProgress(null);"), 2)

    def test_classic_duplicate_or_half_applied_overlay_is_rejected(self):
        for index, css, js in (
            ("<body>Classic</body>", "", READINESS),
            (INDEX + "<body>", "", READINESS),
            (INDEX, ".thread-framed{}", READINESS),
            (INDEX, "", READINESS.replace("assertSnapshot","changed")),
        ):
            with self.subTest(index=index, css=css, js=js), self.assertRaises(ValueError):
                patch_frame(index, css, js)

    def test_sprite_must_be_small_transparent_still_webp(self):
        data = bytearray(b"RIFF" + (22).to_bytes(4, "little") + b"WEBPVP8X"
                         + (10).to_bytes(4, "little") + bytes((16, 0, 0, 0))
                         + (127).to_bytes(3, "little") * 2)
        index, css, js = patch_frame(INDEX, "", READINESS, sprite=bytes(data))
        self.assertIn('aria-label="Nado and Tato: Thread status"', index)
        self.assertNotIn("<strong>Nado &amp; Tato</strong>", index)
        self.assertEqual(index.count('id="threadBuddyZoom"'), 1)
        self.assertIn('popover role="dialog" aria-labelledby="threadBuddyZoomTitle"', index)
        self.assertIn('popovertargetaction="hide"', index)
        self.assertIn("height:min(254px,60dvh)", css)
        self.assertEqual(index.count('id="threadBuddyBubble"'), 1)
        self.assertIn("tato-ready .28s ease-out 1", css)
        self.assertIn("nado-nod .26s ease-out 1", css)
        self.assertIn("radial-gradient(ellipse closest-side", css)
        self.assertIn("const reaction=readinessReaction(s,labels)", js)
        self.assertIn('id="threadNadoAction"', index)
        self.assertIn('id="threadTatoLayer"', index)
        self.assertIn('nadoAction?.addEventListener("click"', js)
        self.assertIn('matchMedia("(prefers-reduced-motion: reduce)").matches', js)
        self.assertIn('translateX(8px) rotate(5deg)', js)
        self.assertIn('.thread-duo-layer{position:absolute', css)
        self.assertIn("background:var(--thread-sprite) center/contain no-repeat", css)
        self.assertNotIn("Rick and Morty", index)
        self.assertIn("width:88px;height:76px", css)
        self.assertIn("@media(min-width:900px) and (min-height:680px)", css)
        self.assertIn("width:168px;height:144px", css)
        self.assertIn('id="threadBuddyLocalSummary"', index)
        self.assertIn('id="threadBuddyBridgeSummary"', index)
        self.assertIn("Local: 3 of 3 checks passed", js)
        self.assertIn("max-height:clamp(7.125rem,23dvh,9rem)", css)
        self.assertIn('/thread-duo.webp?frame=5', css)
        self.assertNotIn("data:image", css)
        sample = '        elif path in {"/app.js", "/readiness.js"}:\\n            pass\\n'
        patched = patch_sprite_server(sample, bytes(data))
        self.assertIn('elif path == "/thread-duo.webp":', patched)
        self.assertIn('"image/webp"', patched)
        self.assertIn(sample, patched)
        with self.assertRaises(ValueError):
            patch_sprite_server(patched, bytes(data))
        for flags in (0, 18):
            data[20] = flags
            with self.assertRaises(ValueError):
                patch_frame(INDEX, "", READINESS, sprite=bytes(data))

    def test_paired_art_is_optional_and_never_splits_the_linked_pose(self):
        sprite = b"RIFF" + (22).to_bytes(4, "little") + b"WEBPVP8X" + (10).to_bytes(4, "little")
        sprite += bytes((16, 0, 0, 0)) + (127).to_bytes(3, "little") * 2
        index, css, js = patch_frame(INDEX, "", READINESS, sprite=sprite, flinch=sprite)
        self.assertIn('id="threadDuoNeutral"', index)
        self.assertIn('observePairedReadiness(s,character)', js)
        self.assertIn('pairedDoneJob===s.job_id', js)
        self.assertIn('s.receipts.every(r=>r.state==="passed")', js)
        self.assertIn('[data-linked-sprite][data-beat="active"]', css)
        self.assertIn('thread-pair-working 800ms', css)
        self.assertIn('id="threadDuoFlinch"', index)
        self.assertNotIn('id="threadTatoLayer"', index)
        self.assertIn("data-linked-sprite", css)
        self.assertIn("!pose?.complete||!pose.naturalWidth", js)
        self.assertIn("iterations:1", js)
        self.assertNotIn("threadNadoFlash", js)
        server = '        elif path in {"/app.js", "/readiness.js"}:\n            pass\n'
        self.assertIn('elif path == "/thread-duo-flinch.webp":',
                      patch_sprite_server(server, sprite, sprite))
        with self.assertRaises(ValueError):
            patch_frame(INDEX, "", READINESS, flinch=sprite)
        with self.assertRaises(ValueError):
            patch_sprite_server(server, sprite, b"invalid")

    def test_running_twice_does_not_duplicate_progress(self):
        once = patch_frame(INDEX, "", READINESS)
        with self.assertRaises(ValueError):
            patch_frame(*once)


if __name__ == "__main__":
    unittest.main()
