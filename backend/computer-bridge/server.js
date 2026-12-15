const express = require("express");
const cors = require("cors");
const crypto = require("crypto");
const http = require("http");
const WebSocket = require("ws");

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

app.use(cors());
app.use(express.json({ limit: "1mb" }));

const sessions = new Map();
const PAIRING_WINDOW = 5 * 60 * 1000;

const token = () => crypto.randomBytes(32).toString("hex");
const code = () => crypto.randomBytes(4).toString("hex");

function send(socket, data) {
  if (socket && socket.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify(data));
  }
}

app.get("/", (req, res) => {
  res.json({
    name: "AI Headquarters Computer Bridge",
    status: "online",
    supportedPlatforms: ["Windows", "macOS"],
    screenRelay: true,
    reconnect: true
  });
});

// Computer companion requests a new session after local approval.
app.post("/api/pair", (req, res) => {
  const pairingCode = code();
  const computerToken = token();

  sessions.set(pairingCode, {
    createdAt: Date.now(),
    paired: false,
    computerToken,
    controllerToken: null,
    computer: null,
    controller: null
  });

  res.json({
    pairingCode,
    computerToken,
    expiresIn: 300
  });
});

wss.on("connection", (socket) => {
  let session = null;
  let role = null;

  socket.on("message", (raw) => {
    try {
      const message = JSON.parse(raw.toString());

      if (message.type === "pair") {
        let found = null;

        if (message.role === "computer") {
          for (const item of sessions.values()) {
            if (item.computerToken === message.token) {
              found = item;
              break;
            }
          }
        }

        if (message.role === "controller") {
          found = sessions.get(message.code);

          if (found && found.paired) {
            found = null;
          }
        }

        if (message.type === "pair" && !found) {
          send(socket, {
            type: "error",
            message: "Invalid, expired, or unavailable session"
          });
          return;
        }

        if (message.role === "computer") {
          if (found.computer && found.computer.readyState === WebSocket.OPEN) {
            send(socket, { type: "error", message: "Computer already connected" });
            return;
          }
          role = "computer";
        } else if (message.role === "controller") {
          if (Date.now() - found.createdAt > PAIRING_WINDOW) {
            send(socket, { type: "error", message: "Pairing code expired" });
            return;
          }

          if (found.controller && found.controller.readyState === WebSocket.OPEN) {
            send(socket, { type: "error", message: "Controller already connected" });
            return;
          }

          role = "controller";
          found.paired = true;
          found.controllerToken = token();
        } else {
          send(socket, { type: "error", message: "Invalid role" });
          return;
        }

        session = found;

        if (role === "computer") {
          session.computer = socket;
        } else {
          session.controller = socket;
        }

        send(socket, {
          type: "paired",
          role,
          reconnectToken: role === "controller"
            ? session.controllerToken
            : session.computerToken
        });

        return;
      }

      if (!session || !role) {
        send(socket, { type: "error", message: "Pair first" });
        return;
      }

      if (message.type === "screen" && role === "computer") {
        if (
          typeof message.image === "string" &&
          message.image.length <= 5000000
        ) {
          send(session.controller, {
            type: "screen",
            image: message.image
          });
        }
        return;
      }

      if (message.type === "command" && role === "controller") {
        const allowed = ["click", "move", "press", "type"];

        if (allowed.includes(message.action)) {
          send(session.computer, {
            type: "command",
            action: message.action,
            x: message.x,
            y: message.y,
            key: message.key,
            text: message.text
          });
        }
        return;
      }

      if (message.type === "status") {
        send(socket, {
          type: "status",
          computerConnected: Boolean(
            session.computer &&
            session.computer.readyState === WebSocket.OPEN
          )
        });
      }
    } catch {
      send(socket, { type: "error", message: "Invalid message" });
    }
  });

  socket.on("close", () => {
    if (!session) return;

    if (role === "computer" && session.computer === socket) {
      session.computer = null;
      send(session.controller, { type: "computer_disconnected" });
    }

    if (role === "controller" && session.controller === socket) {
      session.controller = null;
    }
  });
});

const PORT = process.env.PORT || 3001;

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Computer bridge running on port ${PORT}`);
});
