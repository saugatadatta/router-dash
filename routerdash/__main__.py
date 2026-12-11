import argparse
import os
import threading
import webbrowser

from . import runtime
from .app import create_app


def _access_log(wsgi):
    """Waitress logs no requests; print one line per request in the same form as the desktop's server, e.g.
    127.0.0.1 - - [12/Dec/2026 01:42:41] "GET /api/vpn HTTP/1.1" 200 -  (written when the reply starts)."""
    import sys
    import time

    def app(environ, start_response):
        def start(status, headers, exc_info=None):
            qs = environ.get("QUERY_STRING")
            line = (f'{environ.get("REMOTE_ADDR", "-")} - - [{time.strftime("%d/%b/%Y %H:%M:%S")}] '
                    f'"{environ.get("REQUEST_METHOD")} {environ.get("PATH_INFO", "")}{"?" + qs if qs else ""} '
                    f'{environ.get("SERVER_PROTOCOL", "HTTP/1.1")}" {status.split(" ", 1)[0]} -')
            sys.stdout.write(line + "\n")
            sys.stdout.flush()
            return start_response(status, headers, exc_info) if exc_info else start_response(status, headers)
        return wsgi(environ, start)
    return app


def main() -> None:
    p = argparse.ArgumentParser(prog="routerdash", description="Local dashboard for Jio + TP-Link routers")
    p.add_argument("--port", type=int, default=int(os.environ.get("ROUTERDASH_PORT", 8765)))
    p.add_argument("--host", default=os.environ.get("ROUTERDASH_HOST", "0.0.0.0" if runtime.SERVER else "127.0.0.1"),
                   help="address to listen on (desktop default: 127.0.0.1 only; server mode: all interfaces)")
    p.add_argument("--no-browser", action="store_true", help="don't open the browser")
    args = p.parse_args()

    app = create_app(args.port)
    if runtime.SERVER:
        # Server mode (Docker): a production WSGI server; collection has already started inside create_app.
        from waitress import serve
        print(f"RouterDash (server mode) listening on {args.host}:{args.port} - data in {runtime.DATA_DIR}", flush=True)
        # send_bytes=1: send each write at once instead of holding ~18 KB back (the live query-log stream sends small
        # lines one by one); threads cover the long-lived stream connections plus normal requests.
        serve(_access_log(app.wsgi_app), host=args.host, port=args.port, threads=24, ident="RouterDash",
              channel_timeout=120, send_bytes=1)
        return
    url = f"http://127.0.0.1:{args.port}/"
    print(f"RouterDash running at {url}  (Ctrl+C to stop)")
    if not args.no_browser:
        threading.Timer(1.0, lambda: webbrowser.open(url)).start()
    # Bound to loopback only by default: the dashboard holds router admin access.
    app.run(host=args.host, port=args.port, threaded=True, debug=False)


if __name__ == "__main__":
    main()
