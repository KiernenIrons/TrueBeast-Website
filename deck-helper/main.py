"""
TrueBeast Deck helper  (truebeast.io/deck)

A small tray app for the buttons a browser can't do: pressing keys, typing text, volume and
media keys, muting the microphone, opening apps and websites, and OBS (read from OBS's own
WebSocket settings, so there's nothing to fill in).

It connects OUT to the TrueBeast Deck relay, so there are no IP addresses, ports or firewall
prompts. First run: it opens truebeast.io/deck in your browser, which links it to that board.

Run from source:  pip install -r requirements.txt  then  python main.py
"""

import base64
import hashlib
import json
import logging
import os
import platform
import secrets
import socket
import struct
import subprocess
import sys
import threading
import time
import webbrowser
from concurrent.futures import ThreadPoolExecutor
from logging.handlers import RotatingFileHandler

import pyautogui
import pystray
import websocket  # websocket-client
from PIL import Image, ImageDraw

VERSION = "2.0.0"
RELAY = "wss://truebeast-deck.kiernens-account.workers.dev"
SITE = "https://truebeast.io/deck"
SYSTEM = platform.system()  # 'Windows' | 'Darwin' | 'Linux'
LOCK_PORT = 47474

pyautogui.FAILSAFE = False
pyautogui.PAUSE = 0.01

# ── Paths, config, log ────────────────────────────────────────────────────────

if SYSTEM == "Windows":
    CONF_DIR = os.path.join(os.environ.get("APPDATA", os.path.expanduser("~")), "TrueBeastDeck")
elif SYSTEM == "Darwin":
    CONF_DIR = os.path.expanduser("~/Library/Application Support/TrueBeastDeck")
else:
    CONF_DIR = os.path.expanduser("~/.config/truebeast-deck")
os.makedirs(CONF_DIR, exist_ok=True)
CONF_FILE = os.path.join(CONF_DIR, "config.json")

log = logging.getLogger("deck")
log.setLevel(logging.INFO)
_h = RotatingFileHandler(os.path.join(CONF_DIR, "helper.log"), maxBytes=300_000, backupCount=1, encoding="utf-8")
_h.setFormatter(logging.Formatter("%(asctime)s %(message)s"))
log.addHandler(_h)
if not getattr(sys, "frozen", False):
    log.addHandler(logging.StreamHandler())


def load_conf():
    try:
        with open(CONF_FILE, "r", encoding="utf-8") as f:
            c = json.load(f)
            return c if c.get("deck") and c.get("key") else {}
    except Exception:
        return {}


def save_conf(c):
    with open(CONF_FILE, "w", encoding="utf-8") as f:
        json.dump(c, f)


def exe_path():
    return sys.executable if getattr(sys, "frozen", False) else os.path.abspath(__file__)


# ── Start with the computer ───────────────────────────────────────────────────

MAC_PLIST = os.path.expanduser("~/Library/LaunchAgents/io.truebeast.deck.plist")


def autostart_get():
    if SYSTEM == "Windows":
        try:
            import winreg
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Software\Microsoft\Windows\CurrentVersion\Run") as k:
                winreg.QueryValueEx(k, "TrueBeastDeck")
                return True
        except OSError:
            return False
    if SYSTEM == "Darwin":
        return os.path.exists(MAC_PLIST)
    return False


def autostart_set(on):
    if not getattr(sys, "frozen", False):
        return  # running from source: don't register python itself
    try:
        if SYSTEM == "Windows":
            import winreg
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Software\Microsoft\Windows\CurrentVersion\Run", 0, winreg.KEY_SET_VALUE) as k:
                if on:
                    winreg.SetValueEx(k, "TrueBeastDeck", 0, winreg.REG_SZ, f'"{exe_path()}"')
                else:
                    try:
                        winreg.DeleteValue(k, "TrueBeastDeck")
                    except OSError:
                        pass
        elif SYSTEM == "Darwin":
            if on:
                os.makedirs(os.path.dirname(MAC_PLIST), exist_ok=True)
                with open(MAC_PLIST, "w") as f:
                    f.write(f"""<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>io.truebeast.deck</string>
<key>ProgramArguments</key><array><string>{exe_path()}</string></array>
<key>RunAtLoad</key><true/>
</dict></plist>""")
            elif os.path.exists(MAC_PLIST):
                os.remove(MAC_PLIST)
    except Exception as e:
        log.info(f"autostart: {e}")


# ── Actions ───────────────────────────────────────────────────────────────────

def _key(k):
    k = k.lower()
    if SYSTEM == "Darwin":
        return {"win": "command", "alt": "option"}.get(k, k)
    return {"win": "winleft"}.get(k, k)


def press_keys(keys):
    keys = [_key(k) for k in keys if k]
    if not keys:
        raise RuntimeError("Record the keys for this button first.")
    pyautogui.hotkey(*keys, interval=0.03)


if SYSTEM == "Windows":
    import ctypes
    from ctypes import wintypes

    class _KI(ctypes.Structure):
        _fields_ = [("wVk", wintypes.WORD), ("wScan", wintypes.WORD), ("dwFlags", wintypes.DWORD),
                    ("time", wintypes.DWORD), ("dwExtraInfo", ctypes.c_size_t)]

    class _MI(ctypes.Structure):
        _fields_ = [("dx", wintypes.LONG), ("dy", wintypes.LONG), ("mouseData", wintypes.DWORD),
                    ("dwFlags", wintypes.DWORD), ("time", wintypes.DWORD), ("dwExtraInfo", ctypes.c_size_t)]

    class _U(ctypes.Union):
        _fields_ = [("ki", _KI), ("mi", _MI)]

    class _INPUT(ctypes.Structure):
        _fields_ = [("type", wintypes.DWORD), ("u", _U)]

    def _type_unicode(s):
        data = s.encode("utf-16-le")
        units = struct.unpack(f"<{len(data) // 2}H", data)
        arr = (_INPUT * (len(units) * 2))()
        for i, u in enumerate(units):
            for j, up in enumerate((0, 2)):  # KEYEVENTF_KEYUP = 2
                arr[i * 2 + j].type = 1
                arr[i * 2 + j].u.ki = _KI(0, u, 4 | up, 0, 0)  # KEYEVENTF_UNICODE = 4
        ctypes.windll.user32.SendInput(len(arr), arr, ctypes.sizeof(_INPUT))


def type_text(text):
    lines = str(text or "").split("\n")
    for i, line in enumerate(lines):
        if line:
            if SYSTEM == "Windows":
                _type_unicode(line)
            else:
                pyautogui.write(line, interval=0.005)
        if i < len(lines) - 1:
            pyautogui.press("enter")


def osa(script):
    return subprocess.run(["osascript", "-e", script], capture_output=True, text=True, timeout=5).stdout.strip()


def media(key):
    if SYSTEM == "Darwin":
        if key in ("volup", "voldown"):
            osa(f"set volume output volume ((output volume of (get volume settings)) {'+' if key == 'volup' else '-'} 6)")
        elif key == "volmute":
            osa("set volume output muted (not (output muted of (get volume settings)))")
        else:
            cmd = {"playpause": "playpause", "next": "next track", "prev": "previous track"}[key]
            osa(f'if application "Spotify" is running then\ntell application "Spotify" to {cmd}\nelse if application "Music" is running then\ntell application "Music" to {cmd}\nend if')
        return
    name = {"playpause": "playpause", "next": "nexttrack", "prev": "prevtrack", "volup": "volumeup",
            "voldown": "volumedown", "volmute": "volumemute"}.get(key)
    if not name:
        raise RuntimeError("Unknown media key.")
    pyautogui.press(name, presses=2 if key in ("volup", "voldown") else 1, interval=0.02)


# Microphone (default recording device)
_mac_mic_restore = 75


def _win_mic():
    import comtypes
    from ctypes import POINTER, cast
    from comtypes import CLSCTX_ALL
    from pycaw.pycaw import AudioUtilities, IAudioEndpointVolume
    comtypes.CoInitialize()
    dev = AudioUtilities.GetMicrophone()
    if dev is None:
        raise RuntimeError("No microphone found.")
    if hasattr(dev, "EndpointVolume"):
        return dev.EndpointVolume
    iface = dev.Activate(IAudioEndpointVolume._iid_, CLSCTX_ALL, None)
    return cast(iface, POINTER(IAudioEndpointVolume))


def mic_get():
    if SYSTEM == "Windows":
        return bool(_win_mic().GetMute())
    if SYSTEM == "Darwin":
        return osa("input volume of (get volume settings)") == "0"
    return None


def mic_toggle():
    global _mac_mic_restore
    if SYSTEM == "Windows":
        v = _win_mic()
        v.SetMute(0 if v.GetMute() else 1, None)
        return
    if SYSTEM == "Darwin":
        cur = osa("input volume of (get volume settings)")
        if cur == "0":
            osa(f"set volume input volume {_mac_mic_restore}")
        else:
            try:
                _mac_mic_restore = max(10, int(cur))
            except ValueError:
                pass
            osa("set volume input volume 0")
        return
    raise RuntimeError("Mic mute isn't supported on this system yet.")


def open_url(url):
    url = str(url or "").strip()
    if not url:
        raise RuntimeError("Add a website to this button first.")
    if not url.lower().startswith(("http://", "https://")):
        url = "https://" + url
    webbrowser.open(url)


def open_app(path):
    p = str(path or "").strip().strip('"')
    if not p:
        raise RuntimeError("Pick an app for this button first.")
    if SYSTEM == "Windows":
        try:
            os.startfile(p)
        except OSError:
            # "spotify", "discord": let Windows look it up like the Run box does.
            subprocess.Popen(["cmd", "/c", "start", "", p], creationflags=0x08000000)
    elif SYSTEM == "Darwin":
        if os.path.exists(p):
            subprocess.Popen(["open", p])
        else:
            r = subprocess.run(["open", "-a", p], capture_output=True, text=True)
            if r.returncode:
                raise RuntimeError(f"Couldn't find the app “{p}”.")
    else:
        subprocess.Popen(["xdg-open", p])


# ── OBS (WebSocket v5, settings read from OBS itself) ─────────────────────────

def obs_settings():
    if SYSTEM == "Windows":
        base = os.path.join(os.environ.get("APPDATA", ""), "obs-studio")
    elif SYSTEM == "Darwin":
        base = os.path.expanduser("~/Library/Application Support/obs-studio")
    else:
        base = os.path.expanduser("~/.config/obs-studio")
    try:
        with open(os.path.join(base, "plugin_config", "obs-websocket", "config.json"), "r", encoding="utf-8") as f:
            c = json.load(f)
        if not c.get("server_enabled"):
            return None
        return {"port": int(c.get("server_port") or 4455), "password": c.get("server_password") if c.get("auth_required") else ""}
    except Exception:
        return None


def _b64sha(s):
    return base64.b64encode(hashlib.sha256(s.encode()).digest()).decode()


class Obs:
    def __init__(self, on_state):
        self.on_state = on_state
        self.ws = None
        self.state = {"connected": False}
        self.pending = {}
        self.seq = 0
        self.lock = threading.Lock()
        threading.Thread(target=self._loop, daemon=True).start()

    def _emit(self, **patch):
        self.state = {**self.state, **patch}
        self.on_state(dict(self.state))

    def _loop(self):
        while True:
            cfg = obs_settings()
            if cfg:
                try:
                    self._run(cfg)
                except Exception as e:
                    log.info(f"obs: {e}")
                if self.state.get("connected"):
                    self._emit(connected=False, streaming=False, recording=False)
            time.sleep(4)

    def _run(self, cfg):
        ws = websocket.create_connection(f"ws://127.0.0.1:{cfg['port']}", subprotocols=["obswebsocket.json"], timeout=5)
        ws.settimeout(None)
        self.ws = ws
        try:
            hello = json.loads(ws.recv())
            d = {"rpcVersion": 1, "eventSubscriptions": 1 | 4 | 8 | 64}
            auth = hello.get("d", {}).get("authentication")
            if auth:
                d["authentication"] = _b64sha(_b64sha((cfg["password"] or "") + auth["salt"]) + auth["challenge"])
            ws.send(json.dumps({"op": 1, "d": d}))
            msg = json.loads(ws.recv())
            if msg.get("op") != 2:
                raise RuntimeError("OBS refused the login")
            log.info("obs: connected")
            threading.Thread(target=self.refresh, daemon=True).start()
            while True:
                m = json.loads(ws.recv())
                op = m.get("op")
                if op == 7:
                    w = self.pending.pop(m["d"]["requestId"], None)
                    if w:
                        w["res"] = m["d"]
                        w["ev"].set()
                elif op == 5:
                    self._event(m["d"].get("eventType"), m["d"].get("eventData") or {})
        finally:
            self.ws = None
            for w in list(self.pending.values()):
                w["ev"].set()
            self.pending.clear()
            try:
                ws.close()
            except Exception:
                pass

    def call(self, rtype, data=None):
        ws = self.ws
        if not ws:
            raise RuntimeError("OBS isn't open (or its WebSocket server is off).")
        with self.lock:
            self.seq += 1
            rid = str(self.seq)
        w = {"ev": threading.Event(), "res": None}
        self.pending[rid] = w
        ws.send(json.dumps({"op": 6, "d": {"requestType": rtype, "requestId": rid, "requestData": data or {}}}))
        if not w["ev"].wait(5) or not w["res"]:
            self.pending.pop(rid, None)
            raise RuntimeError("OBS didn't answer.")
        st = w["res"].get("requestStatus", {})
        if not st.get("result"):
            raise RuntimeError(st.get("comment") or f"OBS refused ({st.get('code')})")
        return w["res"].get("responseData") or {}

    def refresh(self):
        try:
            def safe(rt, data=None, dflt=None):
                try:
                    return self.call(rt, data)
                except Exception:
                    return dflt if dflt is not None else {}
            scene = safe("GetCurrentProgramScene")
            scenes = [s["sceneName"] for s in safe("GetSceneList", dflt={"scenes": []}).get("scenes", [])][::-1]
            inputs = [i["inputName"] for i in safe("GetInputList", dflt={"inputs": []}).get("inputs", [])]
            muted = {}
            for n in inputs:
                r = safe("GetInputMute", {"inputName": n}, {"inputMuted": None})
                if r.get("inputMuted") is not None:
                    muted[n] = bool(r["inputMuted"])
            stream, rec = safe("GetStreamStatus"), safe("GetRecordStatus")
            now = int(time.time() * 1000)
            self._emit(connected=True, scene=scene.get("currentProgramSceneName") or scene.get("sceneName"), scenes=scenes,
                       inputs=inputs, muted=muted, streaming=bool(stream.get("outputActive")),
                       streamSince=now - int(stream.get("outputDuration") or 0) if stream.get("outputActive") else None,
                       recording=bool(rec.get("outputActive")),
                       recordSince=now - int(rec.get("outputDuration") or 0) if rec.get("outputActive") else None)
        except Exception as e:
            log.info(f"obs refresh: {e}")

    def _event(self, t, d):
        now = int(time.time() * 1000)
        if t == "CurrentProgramSceneChanged":
            self._emit(scene=d.get("sceneName"))
        elif t == "StreamStateChanged" and d.get("outputState") in ("OBS_WEBSOCKET_OUTPUT_STARTED", "OBS_WEBSOCKET_OUTPUT_STOPPED"):
            self._emit(streaming=bool(d.get("outputActive")), streamSince=now if d.get("outputActive") else None)
        elif t == "RecordStateChanged" and d.get("outputState") in ("OBS_WEBSOCKET_OUTPUT_STARTED", "OBS_WEBSOCKET_OUTPUT_STOPPED"):
            self._emit(recording=bool(d.get("outputActive")), recordSince=now if d.get("outputActive") else None)
        elif t == "InputMuteStateChanged":
            self._emit(muted={**(self.state.get("muted") or {}), d.get("inputName"): bool(d.get("inputMuted"))})
        elif t in ("SceneListChanged", "SceneCreated", "SceneRemoved", "SceneNameChanged", "InputCreated", "InputRemoved", "InputNameChanged"):
            threading.Thread(target=self.refresh, daemon=True).start()

    def run(self, a):
        k = a.get("kind")
        if k == "obs.scene":
            if not a.get("scene"):
                raise RuntimeError("Pick a scene for this button.")
            self.call("SetCurrentProgramScene", {"sceneName": a["scene"]})
        elif k == "obs.stream":
            self.call("ToggleStream")
        elif k == "obs.record":
            self.call("ToggleRecord")
        elif k == "obs.replay":
            try:
                self.call("SaveReplayBuffer")
            except RuntimeError:
                raise RuntimeError("Turn on the Replay Buffer in OBS first.")
        elif k == "obs.mute":
            if not a.get("input"):
                raise RuntimeError("Pick a source for this button.")
            self.call("ToggleInputMute", {"inputName": a["input"]})


# ── Relay connection ──────────────────────────────────────────────────────────

class Relay:
    def __init__(self):
        self.ws = None
        self.lock = threading.Lock()
        self.status = "Starting…"
        self.pool = ThreadPoolExecutor(max_workers=3)
        self.obs = Obs(self.on_obs)
        self.mic = None
        self.relink = threading.Event()
        threading.Thread(target=self.loop, daemon=True).start()
        threading.Thread(target=self.mic_watch, daemon=True).start()

    def send(self, obj):
        ws = self.ws
        if not ws:
            return
        try:
            with self.lock:
                ws.send(obj if isinstance(obj, str) else json.dumps(obj))
        except Exception:
            pass

    def caps(self):
        return {"keys": True, "text": True, "media": True, "mic": SYSTEM in ("Windows", "Darwin"), "url": True, "app": True,
                "obs": bool(self.obs.state.get("connected")), "os": SYSTEM, "version": VERSION}

    def on_obs(self, st):
        self.send({"t": "caps", "caps": self.caps(), "host": socket.gethostname()})
        self.send({"t": "state", "patch": {"obs": st if st.get("connected") else None}})

    def mic_watch(self):
        if SYSTEM not in ("Windows", "Darwin"):
            return
        while True:
            try:
                m = mic_get()
                if m is not None and m != self.mic:
                    self.mic = m
                    self.send({"t": "state", "patch": {"mic": {"muted": m}}})
            except Exception:
                pass
            time.sleep(1.5)

    def loop(self):
        while True:
            conf = load_conf()
            try:
                if conf:
                    self.connect(conf)
                else:
                    self.link()
            except websocket.WebSocketBadStatusException as e:
                if getattr(e, "status_code", 0) in (403, 404):
                    log.info("relay: this helper's board is gone; linking again")
                    save_conf({})
                    continue
                log.info(f"relay: {e}")
            except Exception as e:
                log.info(f"relay: {e}")
            self.ws = None
            self.status = "Reconnecting…"
            if self.relink.wait(3):
                self.relink.clear()

    def _pump(self, ws, on_msg):
        ws.settimeout(25)
        while not self.relink.is_set():
            try:
                raw = ws.recv()
            except websocket.WebSocketTimeoutException:
                with self.lock:
                    ws.send("ping")
                continue
            if not raw:
                raise RuntimeError("closed")
            if raw == "pong":
                continue
            on_msg(json.loads(raw))
        self.relink.clear()
        ws.close()

    def link(self):
        """First run: open truebeast.io/deck, which hands this helper its board."""
        hid, hs = secrets.token_urlsafe(9), secrets.token_urlsafe(24)
        self.status = "Waiting for you to link it in the browser…"
        ws = websocket.create_connection(f"{RELAY}/ws/helper-pending?hid={hid}&hs={hs}", timeout=15)
        webbrowser.open(f"{SITE}#helper={hid}.{hs}")
        self.ws = None
        done = {}

        def on_msg(m):
            if m.get("t") == "linked":
                done.update(deck=m["deck"], key=m["key"])
                raise StopIteration

        try:
            self._pump(ws, on_msg)
        except StopIteration:
            save_conf({"deck": done["deck"], "key": done["key"]})
            log.info("relay: linked")
            if not autostart_get():
                autostart_set(True)
        finally:
            try:
                ws.close()
            except Exception:
                pass

    def connect(self, conf):
        self.status = "Connecting…"
        url = f"{RELAY}/ws?deck={conf['deck']}&role=helper&key={conf['key']}&host={socket.gethostname()[:40]}"
        ws = websocket.create_connection(url, timeout=15)
        self.ws = ws
        self.status = "Connected"
        log.info("relay: connected")

        def on_msg(m):
            t = m.get("t")
            if t == "hello":
                self.send({"t": "caps", "caps": self.caps(), "host": socket.gethostname()})
                if self.obs.state.get("connected"):
                    self.send({"t": "state", "patch": {"obs": self.obs.state}})
                if self.mic is not None:
                    self.send({"t": "state", "patch": {"mic": {"muted": self.mic}}})
            elif t == "do":
                self.pool.submit(self.run, m)

        self._pump(ws, on_msg)

    def run(self, m):
        a = m.get("action") or {}
        k = a.get("kind", "")
        ok, err = True, None
        try:
            if k == "keys":
                press_keys(a.get("keys") or [])
            elif k == "text":
                type_text(a.get("text"))
            elif k == "media":
                media(a.get("key"))
            elif k == "mic":
                mic_toggle()
                time.sleep(0.05)
                self.mic = mic_get()
                self.send({"t": "state", "patch": {"mic": {"muted": self.mic}}})
            elif k == "url":
                open_url(a.get("url"))
            elif k == "app":
                open_app(a.get("path"))
            elif k.startswith("obs."):
                self.obs.run(a)
            else:
                raise RuntimeError("This helper doesn't know that button yet. Update it from truebeast.io/deck.")
        except Exception as e:
            ok, err = False, str(e) or "Failed."
            log.info(f"action {k}: {err}")
        if m.get("n") is not None:
            self.send({"t": "ack", "n": m["n"], "to": m.get("to"), "ok": ok, "err": err})


# ── Tray ──────────────────────────────────────────────────────────────────────

def make_icon():
    img = Image.new("RGBA", (64, 64), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle((2, 2, 62, 62), radius=14, fill=(27, 16, 25, 255))
    for r in range(3):
        for c in range(3):
            x, y = 10 + c * 16, 10 + r * 16
            d.rounded_rectangle((x, y, x + 12, y + 12), radius=3, fill=(251, 124, 55, 255) if (r + c) % 2 == 0 else (255, 214, 190, 255))
    return img


def single_instance():
    s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    try:
        s.bind(("127.0.0.1", LOCK_PORT))
        s.listen(1)
        return s
    except OSError:
        return None


def main():
    lock = single_instance()
    if lock is None:
        webbrowser.open(SITE)  # already running: just show the deck
        return
    relay = Relay()

    def relink(icon, item):
        save_conf({})
        relay.relink.set()
        try:
            if relay.ws:
                relay.ws.close()
        except Exception:
            pass

    def toggle_auto(icon, item):
        autostart_set(not autostart_get())

    menu = pystray.Menu(
        pystray.MenuItem(lambda item: f"TrueBeast Deck · {relay.status}", None, enabled=False),
        pystray.MenuItem("Open my deck", lambda icon, item: webbrowser.open(SITE), default=True),
        pystray.MenuItem("Start with my computer", toggle_auto, checked=lambda item: autostart_get(), visible=getattr(sys, "frozen", False)),
        pystray.MenuItem("Link to a different board", relink),
        pystray.Menu.SEPARATOR,
        pystray.MenuItem("Quit", lambda icon, item: (icon.stop(), os._exit(0))),
    )
    icon = pystray.Icon("TrueBeastDeck", make_icon(), "TrueBeast Deck", menu)

    def refresh_title():
        while True:
            icon.title = f"TrueBeast Deck · {relay.status}"
            try:
                icon.update_menu()
            except Exception:
                pass
            time.sleep(2)

    threading.Thread(target=refresh_title, daemon=True).start()
    log.info(f"TrueBeast Deck helper {VERSION} on {SYSTEM}")
    icon.run()


if __name__ == "__main__":
    main()
