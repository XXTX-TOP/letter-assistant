"""Single background HTTPS smoke test. Trust stays inside this process."""
import http.client
from pathlib import Path
import ssl
import subprocess
import sys
import tempfile
import threading
from xml.etree import ElementTree as ET
from urllib.parse import urlsplit

from candidate import ORIGIN, check
from serve import server


def probe(root):
    resources = check(root)
    manifest = resources["word/manifest.xml"]
    page = ET.fromstring(manifest).find(".//{*}Url[@id='Pane.Url']").get("DefaultValue")
    with tempfile.TemporaryDirectory(prefix="la-01-tls-") as td:
        cert, key, config = [Path(td) / name for name in ("test.crt", "test.key", "test.cnf")]
        config.write_text("[req]\nprompt=no\ndistinguished_name=dn\nx509_extensions=ext\n"
                          "[dn]\nCN=localhost\n[ext]\nsubjectAltName=DNS:localhost\n"
                          "basicConstraints=critical,CA:TRUE\nkeyUsage=digitalSignature,keyCertSign\n")
        subprocess.run(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes",
                        "-config", str(config), "-keyout", str(key), "-out", str(cert), "-days", "1"],
                       check=True, capture_output=True, timeout=30)
        trust = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
        trust.load_verify_locations(cafile=str(cert))
        with server(root, cert, key) as svc:
            thread = threading.Thread(target=svc.serve_forever, daemon=True)
            thread.start()
            try:
                origin = urlsplit(ORIGIN)
                def get(path, expected, method="GET", host=None):
                    connection = http.client.HTTPSConnection(origin.hostname, svc.server_port,
                                                             context=trust, timeout=5)
                    try:
                        connection.request(method, path, headers={"Host": host} if host else {})
                        response = connection.getresponse()
                        data = response.read()
                        if response.status != expected or expected == 200 and data != resources[path[1:].split("?")[0]]:
                            raise RuntimeError("Unexpected response to " + path)
                    finally:
                        connection.close()
                get("/word/manifest.xml", 200)
                address = urlsplit(page)
                get(address.path + '?' + address.query, 200)
                get("/word/confirm.js", 200)
                get("/word/engine.js", 200)
                for name in ("/", "/word/", "/samples/one-original.docx", "/word/../candidate.json",
                             "/word/%2e%2e/test.key"):
                    get(name, 404)
                get("/word/manifest.xml", 404, host="invalid.example")
                get("/word/taskpane.html", 501, "POST")
            finally:
                svc.shutdown()
                thread.join(3)
        print("Loopback HTTPS verified. Manifest, pane, guard and engine matched. Private paths, foreign Host and POST blocked.")


if __name__ == "__main__":
    probe(Path(sys.argv[1]))
