import copy
import unittest
from unittest.mock import patch

from scripts import odin_github_bridge as bridge
from scripts import odin_viewer_route as route


class ViewerRouteTests(unittest.TestCase):
    endpoint = "odin.example.ts.net:443"
    config = {"TCP": {"443": {"HTTPS": True}},
              "Web": {endpoint: {"Handlers": {"/": {"Proxy": "http://127.0.0.1:8780"}}}}}

    def test_private_viewer(self):
        self.assertEqual(route.private_origins(self.config, 8780), ["https://odin.example.ts.net"])
        self.assertEqual(route.private_origins(self.config, 9000), [])

    def test_funnel_and_plain_http_excluded(self):
        self.assertEqual(route.private_origins(dict(self.config, AllowFunnel={self.endpoint: True}), 8780), [])
        config = copy.deepcopy(self.config)
        config["TCP"]["443"] = {"HTTP": True}
        self.assertEqual(route.private_origins(config, 8780), [])

    def test_unknown_cli_preserves_local_result(self):
        with patch.object(route, "viewer_available", return_value=True), patch.object(
                route.subprocess, "run", side_effect=FileNotFoundError):
            result = route.inspect()
        self.assertTrue(result["viewer_responded"])
        self.assertEqual(result["serve_status"], "cli_unavailable")

    def test_private_action_only(self):
        self.assertIn("viewer_route", bridge.PRIVATE_ACTIONS)
        self.assertNotIn("viewer_route", bridge.ACTIONS)
        with patch.object(bridge, "private_mailbox", False), self.assertRaises(ValueError):
            bridge.status_action("viewer_route", {})
