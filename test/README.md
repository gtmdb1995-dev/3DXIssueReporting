# Test build

Built copies of the widget pages, for testing without Node.js. Built from commit 0181d5e with `npm run build`.

- `index.html`: standalone, offline demo with synthetic data. Double-click to open.
- `widget.html`: the 3DDashboard entry. Serve it from a local web server (for example `python -m http.server 8000 --bind 127.0.0.1` in this folder) and load `http://127.0.0.1:8000/widget.html` in "Run Your App".

The live connection is off (`liveTransportEnabled: false`), so both pages show synthetic data. These files are not updated automatically: rebuild and copy them again after changes.
