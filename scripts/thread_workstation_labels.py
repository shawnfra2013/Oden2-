"""Stage label-only changes for the Samsung Thread Workstation overlay."""
import argparse
from pathlib import Path

INDEX_LABELS = {
    "<title>Odin AI Workstation</title>": "<title>Thread Workstation</title>",
    "<h1>Odin</h1>": "<h1>Thread</h1>",
    'aria-label="Odin menu"': 'aria-label="Thread menu"',
    'aria-label="Odin conversation"': 'aria-label="Thread conversation"',
    "Completed turns are saved on Odin.": "Completed turns are saved in this Workstation.",
    "Message Odin": "Message Thread",
    "an excerpt for Odin": "an excerpt for Thread",
    "Clip for Odin": "Clip for Thread",
    "Look up Odin code": "Look up Thread code",
    "Odin readiness job": "Local readiness job",
}
APP_LABELS = {
    "AI is disabled on Odin.": "AI is disabled in Thread Workstation.",
    "needs a credential on Odin.": "needs a credential in Thread Workstation.",
    "needs configuration on Odin.": "needs configuration in Thread Workstation.",
    "private Odin Device Inbox": "private Odin 2 device inbox",
    "Turn Odin Wi-Fi": "Turn Odin 2 Wi-Fi",
}


def patch_labels(index, app):
    if 'class="top-bar"' not in index or 'id="chatThread"' not in index:
        raise ValueError("Only the Samsung chat-first overlay is supported")
    if any(old not in index for old in INDEX_LABELS) or any(old not in app for old in APP_LABELS):
        raise ValueError("Some expected legacy labels do not match the overlay")
    for old, new in INDEX_LABELS.items():
        index = index.replace(old, new)
    for old, new in APP_LABELS.items():
        app = app.replace(old, new)
    return index, app


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("candidate", type=Path, help="New directory only")
    a = parser.parse_args()
    names = ("index.html", "app.js")
    staged = patch_labels(*(a.source.joinpath(n).read_text(encoding="utf-8") for n in names))
    a.candidate.mkdir(exist_ok=False)
    for name, content in zip(names, staged, strict=True):
        a.candidate.joinpath(name).write_text(content,encoding="utf-8",newline="\n")


if __name__ == "__main__":
    main()
