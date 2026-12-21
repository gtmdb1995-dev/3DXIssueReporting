# Test build

Built copies of the widget pages, for testing without Node.js. Built with `npm run build` from the commit that last changed this folder. Each page starts with a map: its sections, the platform APIs it may call (and which source modules use them), the bundled libraries and every source module. The code is not minified; `MODULE src/…` comments mark where each source module starts.

- `index.html`: standalone, offline demo with synthetic data. Double-click to open.
- `widget.html`: the 3DDashboard entry. Serve it from a local web server (for example `python -m http.server 8000 --bind 127.0.0.1` in this folder) and load `http://127.0.0.1:8000/widget.html` in "Run Your App".

Inside 3DDashboard the widget writes its start-up steps to the browser console (F12), starting with `[Insight widget]`. In the console, switch the context dropdown ("top") to the widget's frame to see them.

`index.html` always shows synthetic data. `widget.html` does too until its settings in 3DDashboard (Edit preferences) have *Live connection* on, the 3DSpace address and every path filled in without `TODO_VERIFY`, and a security context (see `docs/platform-admin-brief.md`). These files are not updated automatically: rebuild and copy them again after changes.
