# Odin public developer documentation reader (pilot)

This standalone, explicitly-invoked reader fetches one public Python or GitHub
documentation page. It is **not** installed in the Workstation, invoked by the
model, added to startup, exposed by the private mailbox, or run by a scheduler.
It uses only the standard library and needs no account, API key, or paid service.

```text
python -B scripts/odin_public_docs.py https://docs.python.org/3/library/ipaddress.html
python -B -m unittest discover -s tests -p test_odin_public_docs.py -v
```

The first command performs a single external GET and returns a JSON record with
the requested URL, UTC retrieval time, title, plain-text excerpt, truncation
indicator, and `untrusted_public_text` marker. It does not write a file, upload a
conversation, contact any model, run page content, or follow extracted links.
Review the text in context before using it in a change or sharing it. The URL
path itself is sent to the chosen site; use public documentation paths only.

The allowlist is fixed in reviewed source: `docs.python.org` and
`docs.github.com`. Input is HTTPS with the exact approved host and a canonical
path; explicitly specified ports, credentials, URL parameters, and fragments
are rejected. The worker rejects nonpublic IPv4 resolution, connects directly
to a checked numeric address, and uses normal certificate validation for the
approved hostname. The worker receives no environment proxy settings, does not
follow any redirects, and accepts only an uncompressed UTF-8 or ASCII HTML/text
response. The parent permits eight seconds of worker execution, including DNS
and response reading. The response cap is 512 KiB and the excerpt cap is
1,600 UTF-8 bytes. IPv6-only networks, proxy-only networks, redirects, longer
pages, and non-HTML/text resources are intentionally unsupported.

The tests are offline: use the actual lookup path for a separate public-source
smoke when direct HTTPS is permitted. This pilot supplies reference text only;
reviewed Workstation integration, declaring data destinations in its UI before
any sharing, and the independently tested coding workflow are later work under
[issue #188](https://github.com/shawnfra2013/Oden2-/issues/188).
