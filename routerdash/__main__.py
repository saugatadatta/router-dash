import argparse
import os
import threading
import webbrowser

from . import runtime
from .app import create_app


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
        serve(app, host=args.host, port=args.port, threads=24, ident="RouterDash", channel_timeout=120, send_bytes=1)
        return
    url = f"http://127.0.0.1:{args.port}/"
    print(f"RouterDash running at {url}  (Ctrl+C to stop)")
    if not args.no_browser:
        threading.Timer(1.0, lambda: webbrowser.open(url)).start()
    # Bound to loopback only by default: the dashboard holds router admin access.
    app.run(host=args.host, port=args.port, threaded=True, debug=False)


if __name__ == "__main__":
    main()
