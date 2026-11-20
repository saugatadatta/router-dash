import argparse
import threading
import webbrowser

from .app import create_app


def main() -> None:
    p = argparse.ArgumentParser(prog="routerdash", description="Local dashboard for Jio + TP-Link routers")
    p.add_argument("--port", type=int, default=8765)
    p.add_argument("--no-browser", action="store_true", help="don't open the browser")
    args = p.parse_args()

    app = create_app(args.port)
    url = f"http://127.0.0.1:{args.port}/"
    print(f"RouterDash running at {url}  (Ctrl+C to stop)")
    if not args.no_browser:
        threading.Timer(1.0, lambda: webbrowser.open(url)).start()
    # Bound to loopback only: the dashboard holds router admin access.
    app.run(host="127.0.0.1", port=args.port, threaded=True, debug=False)


if __name__ == "__main__":
    main()
