"""Serve the checked static candidate on loopback only. No Office integration."""
import argparse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import ssl
from urllib.parse import urlsplit

from candidate import ORIGIN, check

TYPES = {".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
         ".css": "text/css; charset=utf-8", ".png": "image/png", ".txt": "text/plain",
         ".xml": "application/xml", ".json": "application/json"}


def server(root, cert, key, port=None):
    # Never serve samples, evidence, the current directory, the key or a
    # directory listing. Assets are frozen before the server starts.
    assets = {"/"+name: body for name, body in check(root).items()}
    host = urlsplit(ORIGIN)
    tls = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    tls.minimum_version = ssl.TLSVersion.TLSv1_2
    tls.load_cert_chain(cert, key, password=lambda: b"")

    class Static(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def do_HEAD(self):
            self.do_GET()

        def do_GET(self):
            path = self.path.partition("?")[0]
            if (self.headers.get("Host") != f"{host.hostname}:{self.server.server_port}"
                    or path not in assets):
                self.send_error(404)
                return
            body = assets[path]
            self.send_response(200)
            self.send_header("Content-Type", TYPES[Path(path).suffix])
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.end_headers()
            if self.command == "GET":
                self.wfile.write(body)

    httpd = ThreadingHTTPServer(("127.0.0.1", host.port if port is None else port), Static)
    httpd.socket = tls.wrap_socket(httpd.socket, server_side=True)
    return httpd


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument("--cert", type=Path, required=True)
    parser.add_argument("--key", type=Path, required=True)
    args = parser.parse_args()
    with server(args.root, args.cert, args.key) as svc:
        print("LA-01 private site ready", ORIGIN + "/manifest.xml", flush=True)
        try:
            svc.serve_forever()
        except KeyboardInterrupt:
            pass
