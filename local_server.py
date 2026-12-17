from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent


class ChessLyticsHandler(SimpleHTTPRequestHandler):
    extensions_map = {
        **SimpleHTTPRequestHandler.extensions_map,
        ".js": "text/javascript",
        ".mjs": "text/javascript",
        ".wasm": "application/wasm",
    }

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)


if __name__ == "__main__":
    address = ("127.0.0.1", 8000)
    print("ChessLytics disponível em http://127.0.0.1:8000")
    print("MIME configurado: .wasm = application/wasm")
    ThreadingHTTPServer(address, ChessLyticsHandler).serve_forever()
