"""Inspect the local viewer and private Tailscale Serve configuration."""
import http.client
import json
import os
import re
import subprocess


def viewer_available(port):
    connection = http.client.HTTPConnection("127.0.0.1", port, timeout=2)
    try:
        connection.request("GET", "/api/capabilities")
        response = connection.getresponse()
        if response.status != 200:
            return False
        data = json.loads(response.read(8193))
        return isinstance(data, dict) and data.get("source") == "odin-control-server"
    except (OSError, http.client.HTTPException, ValueError):
        return False
    finally:
        connection.close()


def private_origins(config, port):
    if not isinstance(config, dict):
        raise ValueError("Invalid serve configuration")
    web, tcp, funnel = (config.get(key) or {} for key in ("Web", "TCP", "AllowFunnel"))
    if not all(isinstance(value, dict) for value in (web, tcp, funnel)):
        raise ValueError("Invalid serve configuration")
    targets = {f"http://{host}:{port}" for host in ("localhost", "127.0.0.1")}
    origins = []
    for endpoint, server in web.items():
        match = re.fullmatch(r"([a-z0-9-]+(?:\.[a-z0-9-]+)*\.ts\.net):([1-9][0-9]{0,4})", endpoint)
        if not match or funnel.get(endpoint) or not isinstance(server, dict):
            continue
        host, number = match.groups()
        listener = tcp.get(number)
        if int(number) > 65535 or not isinstance(listener, dict) or listener.get("HTTPS") is not True:
            continue
        handlers = server.get("Handlers")
        root = handlers.get("/") if isinstance(handlers, dict) else None
        target = root.get("Proxy") if isinstance(root, dict) else None
        if isinstance(target, str) and target.removesuffix("/") in targets:
            origins.append("https://" + (host if number == "443" else endpoint))
    return sorted(origins)


def inspect():
    try:
        port = int(os.environ.get("ODIN_MOBILE_PORT") or "8780")
        if not 1 <= port <= 65535:
            raise ValueError
    except ValueError:
        return {"probe_status": "invalid_viewer_port"}
    result = {"loopback_port_checked": port, "viewer_responded": viewer_available(port)}
    try:
        proc = subprocess.run(["tailscale", "serve", "status", "--json"], capture_output=True,
                              timeout=4, check=True)
        origins = private_origins(json.loads(proc.stdout), port)
    except FileNotFoundError:
        result["serve_status"] = "cli_unavailable"
    except (OSError, ValueError, subprocess.SubprocessError):
        result["serve_status"] = "unverified"
    else:
        result.update(serve_status="inspected", configured_private_origins=origins)
    return result


if __name__ == "__main__":
    print(json.dumps(inspect(), indent=2))
