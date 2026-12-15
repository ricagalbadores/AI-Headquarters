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

const devices = new Map();

app.get("/", (req, res) => {
  res.json({
    name: "AI Headquarters Computer Bridge",
    status: "online",
    supportedPlatforms: ["Windows", "macOS"],
    phoneConnection: true
  });
});

app.post("/api/pair", (req, res) => {
  const code = crypto.randomBytes(4).toString("hex");

  devices.set(code, {
    connected: false,
    createdAt: Date.now()
  });

  res.json({
    pairingCode: code,
    expiresIn: 300
  });
});

app.get("/api/devices", (req, res) => {
  res.json({
    devices: Array.from(devices.entries()).map(([id, device]) => ({
      id,
      connected: device.connected
    }))
  });
});

wss.on("connection", (socket) => {
  socket.on("message", (data) => {
    try {
      const message = JSON.parse(data.toString());

      if (message.type === "pair") {
        const device = devices.get(message.code);

        if (!device || Date.now() - device.createdAt > 300000) {
          socket.send(JSON.stringify({
            type: "error",
            message: "Invalid or expired pairing code"
          }));
          return;
        }

        device.connected = true;
        device.socket = socket;

        socket.send(JSON.stringify({
          type: "paired",
          message: "Computer connected"
        }));
      }

      if (message.type === "status") {
        socket.send(JSON.stringify({
          type: "status",
          connected: true
        }));
      }
    } catch {
      socket.send(JSON.stringify({
        type: "error",
        message: "Invalid message"
      }));
    }
  });

  socket.on("close", () => {
    for (const device of devices.values()) {
      if (device.socket === socket) {
        device.connected = false;
        delete device.socket;
      }
    }
  });
});

const PORT = process.env.PORT || 3001;

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Computer bridge running on port ${PORT}`);
});
