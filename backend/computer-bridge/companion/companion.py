import os
import time
import json
import base64
import threading
import io
import ssl
import certifi
import urllib.request
import urllib.error
import tkinter as tk
from tkinter import messagebox

import mss
from PIL import Image
import websocket
import pyautogui

# Secure certificate verification
CA_BUNDLE = certifi.where()
SSL_CONTEXT = ssl.create_default_context(cafile=CA_BUNDLE)

# Bridge address. Override with AIHQ_BRIDGE if needed.
BRIDGE_URL = os.environ.get(
    "AIHQ_BRIDGE",
    "https://aihq-computer-bridge.onrender.com"
).rstrip("/")

HTTP_URL = BRIDGE_URL.replace("wss://", "https://").replace("ws://", "http://")
WS_URL = BRIDGE_URL.replace("https://", "wss://").replace("http://", "ws://")

running = False
approved = False
connection = None
send_lock = threading.Lock()


def update_status(message):
    root.after(0, lambda: status.config(text=message))


def capture_screen():
    with mss.mss() as screen:
        monitor = screen.monitors[1]
        shot = screen.grab(monitor)

        image = Image.frombytes(
            "RGB", shot.size, shot.rgb
        )
        image.thumbnail((1280, 720))

        output = io.BytesIO()
        image.save(output, format="JPEG", quality=55)

        return base64.b64encode(
            output.getvalue()
        ).decode("utf-8")


def send_message(data):
    with send_lock:
        if connection and connection.connected:
            connection.send(json.dumps(data))


def request_pairing():
    request = urllib.request.Request(
        HTTP_URL + "/api/pair",
        data=b"{}",
        headers={"Content-Type": "application/json"},
        method="POST"
    )

    with urllib.request.urlopen(
        request, timeout=30, context=SSL_CONTEXT
    ) as response:
        return json.loads(response.read().decode("utf-8"))


def execute_command(message):
    if not approved or not running:
        return

    action = message.get("action")

    try:
        screen_width, screen_height = pyautogui.size()

        if action in ("click", "move"):
            x = max(0, min(int(message.get("x", 0)), screen_width - 1))
            y = max(0, min(int(message.get("y", 0)), screen_height - 1))

            if action == "click":
                pyautogui.click(x, y)
            else:
                pyautogui.moveTo(x, y)

        elif action == "press":
            key = str(message.get("key", "")).lower()

            allowed_keys = {
                "enter", "tab", "esc", "escape", "space",
                "backspace", "delete", "up", "down", "left",
                "right", "home", "end", "pageup", "pagedown",
                "shift", "ctrl", "alt", "command",
                "a", "c", "v", "x", "z", "s", "w"
            }

            if key in allowed_keys:
                pyautogui.press(key)

        elif action == "type":
            text = str(message.get("text", ""))[:500]
            pyautogui.write(text, interval=0.01)

    except Exception as error:
        update_status("Control error: " + str(error)[:100])


def receive_loop():
    global running

    while running:
        try:
            raw = connection.recv()

            if not raw:
                break

            message = json.loads(raw)

            if message.get("type") == "command":
                execute_command(message)

            elif message.get("type") == "computer_disconnected":
                update_status("Controller disconnected")

            elif message.get("type") == "error":
                update_status(message.get("message", "Connection error"))

        except websocket.WebSocketTimeoutException:
            continue
        except Exception:
            break

    if running:
        running = False
        update_status("Disconnected")


def screen_loop():
    global running

    while running:
        try:
            send_message({
                "type": "screen",
                "image": capture_screen()
            })
            time.sleep(1)

        except Exception:
            running = False
            update_status("Screen sharing stopped")
            break


def connect():
    global connection, running, approved

    if running:
        return

    try:
        update_status("Creating pairing session...")

        pairing = request_pairing()

        pairing_code = pairing["pairingCode"]
        computer_token = pairing["computerToken"]

        connection = websocket.create_connection(
            WS_URL,
            timeout=30,
            sslopt={
                "ca_certs": CA_BUNDLE,
                "cert_reqs": ssl.CERT_REQUIRED
            }
        )

        connection.send(json.dumps({
            "type": "pair",
            "role": "computer",
            "token": computer_token
        }))

        response = json.loads(connection.recv())

        if response.get("type") != "paired":
            raise Exception(
                response.get("message", "Pairing failed")
            )

        connection.settimeout(1)

        approved = True
        running = True

        update_status("Connected — screen and control approved")

        root.after(
            0,
            lambda: pairing_label.config(
                text="Pairing code: " + pairing_code
            )
        )

        threading.Thread(
            target=receive_loop,
            daemon=True
        ).start()

        threading.Thread(
            target=screen_loop,
            daemon=True
        ).start()

    except Exception as error:
        approved = False
        running = False

        if connection:
            try:
                connection.close()
            except Exception:
                pass

        update_status("Connection failed")
        root.after(
            0,
            lambda error_message=str(error): messagebox.showerror(
                "Connection error", error_message
            )
        )


def approval_prompt():
    dialog = tk.Toplevel(root)
    dialog.title("AI Headquarters Permission")
    dialog.geometry("390x190")
    dialog.resizable(False, False)
    dialog.transient(root)
    dialog.grab_set()

    tk.Label(
        dialog,
        text="PAIR NOW?",
        wraplength=340,
        font=("Arial", 12),
        pady=22
    ).pack()

    buttons = tk.Frame(dialog)
    buttons.pack(pady=12)

    def approve():
        dialog.destroy()
        threading.Thread(
            target=connect,
            daemon=True
        ).start()

    tk.Button(
        buttons,
        text="Pair Now",
        width=14,
        command=approve
    ).pack(side="left", padx=8)

    tk.Button(
        buttons,
        text="Cancel",
        width=14,
        command=dialog.destroy
    ).pack(side="left", padx=8)


def stop():
    global running, approved, connection

    running = False
    approved = False

    if connection:
        try:
            connection.close()
        except Exception:
            pass

    connection = None
    pairing_label.config(text="No active pairing")
    status.config(text="Stopped")


def confirm_stop():
    if not running:
        return

    confirmed = messagebox.askyesno(
        "Stop pairing?",
        "Are you sure you want to stop pairing?",
        parent=root
    )

    if confirmed:
        stop()


def close_app():
    stop()
    root.destroy()


root = tk.Tk()
root.title("AI Headquarters — Computer Companion")
root.geometry("420x260")
root.resizable(False, False)

tk.Label(
    root,
    text="AI Headquarters",
    font=("Arial", 19, "bold")
).pack(pady=15)

tk.Label(
    root,
    text="Activate your AI Employees."
).pack(pady=4)

tk.Button(
    root,
    text="PAIR NOW",
    width=22,
    height=2,
    command=approval_prompt
).pack(pady=12)

pairing_label = tk.Label(
    root,
    text="No active pairing"
)
pairing_label.pack(pady=4)

status = tk.Label(
    root,
    text="Not connected"
)
status.pack(pady=5)

tk.Button(
    root,
    text="STOP PAIRING.",
    width=22,
    command=confirm_stop
).pack(pady=10)

root.protocol("WM_DELETE_WINDOW", close_app)
root.mainloop()
