
import os
import sys
import time
import json
import base64
import threading
import io
import tkinter as tk
from tkinter import messagebox

import mss
from PIL import Image
import websocket

BRIDGE_URL = os.environ.get(
    "AIHQ_BRIDGE",
    "wss://aihq-computer-bridge.onrender.com"
)

running = False
allow_control = False
connection = None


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


def connect():
    global connection, running

    code = pairing_code.get().strip()

    if not code:
        messagebox.showerror(
            "Missing code",
            "Enter the pairing code first."
        )
        return

    try:
        connection = websocket.create_connection(
            BRIDGE_URL,
            timeout=10
        )

        connection.send(json.dumps({
            "type": "pair",
            "role": "computer",
            "code": code
        }))

        response = json.loads(connection.recv())

        if response.get("type") != "paired":
            raise Exception(
                response.get("message", "Pairing failed")
            )

        running = True
        status.config(text="Connected")
        threading.Thread(
            target=screen_loop,
            daemon=True
        ).start()

    except Exception as error:
        messagebox.showerror(
            "Connection error", str(error)
        )


def screen_loop():
    global running

    while running:
        try:
            connection.send(json.dumps({
                "type": "screen",
                "image": capture_screen()
            }))
            time.sleep(1)
        except Exception:
            running = False
            status.config(text="Disconnected")
            break


def stop():
    global running, allow_control

    running = False
    allow_control = False

    if connection:
        try:
            connection.close()
        except Exception:
            pass

    status.config(text="Stopped")


def toggle_control():
    global allow_control

    allow_control = not allow_control

    control_button.config(
        text=(
            "Control enabled"
            if allow_control
            else "Control disabled"
        )
    )


root = tk.Tk()
root.title("AI Headquarters — Computer Companion")
root.geometry("380x260")

tk.Label(
    root,
    text="AI Headquarters",
    font=("Arial", 18, "bold")
).pack(pady=12)

tk.Label(
    root,
    text="Enter your pairing code"
).pack()

pairing_code = tk.Entry(root, width=25)
pairing_code.pack(pady=8)

tk.Button(
    root,
    text="Connect computer",
    command=connect
).pack(pady=6)

status = tk.Label(
    root,
    text="Not connected"
)
status.pack(pady=8)

control_button = tk.Button(
    root,
    text="Control disabled",
    command=toggle_control
)
control_button.pack(pady=6)

tk.Button(
    root,
    text="STOP CONNECTION",
    command=stop
).pack(pady=8)

root.protocol("WM_DELETE_WINDOW", stop)
root.mainloop()
