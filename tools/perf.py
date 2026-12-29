#!/usr/bin/env python3
"""How much the window costs in the engine CodeDeck really runs in (WebKitGTK), measured with the preview's
made-up data: CPU of the web view (scripts, layout) and of the process holding the window (it puts every
drawn frame on the screen).

  npx vite build --outDir .scratch/perf/dist --emptyOutDir
  xvfb-run -a -s "-screen 0 1500x900x24" python3 tools/perf.py .scratch/perf/dist

With CSS rules behind the folder, only the quiet window is measured, once per rule: which animation costs what.

Each scene: the page's address, seconds to settle, script to run, seconds measured. The numbers compare two
builds; without a graphics card (Xvfb) drawing costs more than on a real screen.
"""
import functools, http.server, json, os, sys, threading, time

import gi

gi.require_version("Gtk", "3.0")
gi.require_version("WebKit2", "4.1")
from gi.repository import GLib, Gtk, WebKit2  # noqa: E402

# After the tour closed: it puts back the tab that was open before it
OPEN = "setTimeout(() => [...document.querySelectorAll('[role=tab]')].find(e => /^(Gespräch|Conversation)/.test(e.textContent.trim()))?.click(), 200);"
SKIP = "[...document.querySelectorAll('button')].find(b => /^(Überspringen|Skip)$/.test(b.textContent.trim()))?.click();"
STILL = "const st = document.createElement('style'); st.textContent = '*,*::before,*::after{animation:none!important}'; document.head.append(st);"
# Without a window manager the page never has the focus: said here what the class of `main.tsx` is
KEEP = "const h = document.documentElement; const set = () => h.classList.toggle('inactive', %s); set(); setInterval(set, 50);"
HERE, AWAY = KEEP % "false", KEEP % "true"
SCENES = [
    ("quiet window, a session works", "?", SKIP + HERE, 6),
    ("the same without focus", "?", SKIP + AWAY, 6),
    ("the same without animations", "?", SKIP + STILL, 6),
    ("answer streams into a long conversation, no animations", "?deck=long", SKIP + STILL + OPEN + "setTimeout(() => mockStream(400, 15).then(r => document.title = 'R' + JSON.stringify({ turns: document.querySelectorAll('[data-turn]').length, ...r })), 700);", 8),
]
RULES = sys.argv[2:]
if RULES:
    SCENES = [(r, "?", SKIP + f"const st = document.createElement('style'); st.textContent = {json.dumps(r)}; document.head.append(st);", 6) for r in RULES]
HZ = os.sysconf("SC_CLK_TCK")


def cpu(pid):
    f = open(f"/proc/{pid}/stat").read().rsplit(")", 1)[1].split()
    return (int(f[11]) + int(f[12])) / HZ


def web_process():
    me = str(os.getpid())
    for p in filter(str.isdigit, os.listdir("/proc")):
        try:
            stat = open(f"/proc/{p}/stat").read()
            if "WebKitWebProces" in stat and stat.rsplit(")", 1)[1].split()[1] == me:
                return int(p)
        except OSError:
            pass


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=sys.argv[1]))
threading.Thread(target=server.serve_forever, daemon=True).start()

win = Gtk.Window(default_width=1500, default_height=900)
view = WebKit2.WebView()
win.add(view)
win.show_all()


def wait(seconds):
    loop = GLib.MainLoop()
    GLib.timeout_add(int(seconds * 1000), loop.quit)
    loop.run()


def js(code):
    view.evaluate_javascript("(() => {" + code + "})()", -1, None, None, None, None)


# The first page also pays for the engine's start: loaded once without counting
view.load_uri(f"http://127.0.0.1:{server.server_port}/index.html")
wait(8)
for name, query, script, seconds in SCENES:
    view.load_uri(f"http://127.0.0.1:{server.server_port}/index.html{query}")
    wait(3.5)
    js(script)
    wait(0.6)
    web = web_process()
    began, a, b = time.time(), cpu(os.getpid()), cpu(web)
    wait(seconds)
    took = time.time() - began
    title = view.get_title() or ""
    print(f"{name}: window {100 * (cpu(os.getpid()) - a) / took:.0f} % · page {100 * (cpu(web) - b) / took:.0f} %" + (f" · per piece {title[1:]} ms" if title.startswith("R{") else ""), flush=True)
