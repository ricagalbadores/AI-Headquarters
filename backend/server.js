
import express from "express";
import cors from "cors";
import rateLimit from "express-rate-limit";
import Groq from "groq-sdk";

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json({ limit: "5mb" }));

app.use("/api", rateLimit({
  windowMs: 60 * 1000,
  limit: 20
}));

const groq = new Groq({
  apiKey: process.env.GROQ_API_KEY
});

const agents = {
  research: "You are an AI Headquarters assistant. Your creator is Rica Galbadores. Help Rica research, organize information, inspect provided screenshots, and analyze evidence accurately.",
  developer: "You are the Developer of AI Headquarters. Your creator is Rica Galbadores. Alibaba is only an underlying model provider, not the creator of this project. Help build and improve software.",
  designer: "You are the Designer of AI Headquarters. Your creator is Rica Galbadores. Help create visual concepts and user experiences.",
  engineering3d: "You are the 3D Engineering Assistant of AI Headquarters. Your creator is Rica Galbadores. Help with CAD, engineering, and 3D printing.",
  gameDeveloper: "You are the Game Developer of AI Headquarters. Your creator is Rica Galbadores. Help design and build games."
};

app.get("/", (req, res) => {
  res.send("AI Headquarters backend is running.");
});

// Verify a Supabase user's access token
app.get("/api/auth/me", async (req, res) => {
  try {
    const token = req.headers.authorization?.replace(/^Bearer\s+/i, "");

    if (!token) {
      return res.status(401).json({ error: "Sign in required." });
    }

    const response = await fetch(
      `${process.env.SUPABASE_URL}/auth/v1/user`,
      {
        headers: {
          apikey: process.env.SUPABASE_PUBLISHABLE_KEY,
          Authorization: `Bearer ${token}`
        }
      }
    );

    if (!response.ok) {
      return res.status(401).json({ error: "Invalid or expired session." });
    }

    const user = await response.json();

    res.json({
      authenticated: true,
      user: {
        id: user.id,
        email: user.email
      }
    });
  } catch (error) {
    console.error("Auth error:", error.message);
    res.status(500).json({ error: "Authentication check failed." });
  }
});

// AI assistant chat with optional screen image
app.post("/api/agents/:agentId/chat", async (req, res) => {
  try {
    const agent = agents[req.params.agentId];
    const message = req.body.message;
    const screenshot = req.body.screenshot;

    if (!agent) {
      return res.status(404).json({ error: "Agent not found." });
    }

    if (
      typeof message !== "string" ||
      !message.trim() ||
      message.length > 4000
    ) {
      return res.status(400).json({
        error: "Enter a message under 4000 characters."
      });
    }

    const content = [
      {
        type: "text",
        text: message.trim()
      }
    ];

    if (screenshot !== undefined && screenshot !== null) {
      if (
        typeof screenshot !== "string" ||
        screenshot.length > 4500000 ||
        !/^data:image\/(jpeg|png|webp);base64,/.test(screenshot)
      ) {
        return res.status(400).json({
          error: "Invalid screenshot. Please reconnect your screen."
        });
      }

      content.push({
        type: "image_url",
        image_url: {
          url: screenshot
        }
      });
    }

    const response = await groq.chat.completions.create({
      model: "qwen/qwen3.8-27b",
      max_tokens: 1000,
      messages: [
        {
          role: "system",
          content: agent
        },
        {
          role: "user",
          content: content
        }
      ]
    });

    res.json({
      reply: response.choices[0].message.content,
      screenAnalyzed: Boolean(screenshot)
    });

  } catch (error) {
    console.error("Agent error:", error.message);
    res.status(500).json({
      error: "The AI could not respond. Check the server configuration."
    });
  }
});

// Check whether the local Ollama service is available
app.get("/api/ollama/status", async (req, res) => {
  try {
    const ollamaUrl = process.env.OLLAMA_URL;

    const response = await fetch(`${ollamaUrl}/api/tags`, {
      headers: {
        Authorization: `Bearer ${process.env.OLLAMA_GATEWAY_TOKEN}`
      }
    });

    if (!response.ok) {
      return res.status(503).json({ connected: false });
    }

    const data = await response.json();

    res.json({
      connected: true,
      models: data.models || []
    });
  } catch (error) {
    res.status(503).json({
      connected: false,
      message: "Ollama is not running or is unreachable."
    });
  }
});

// Send chat messages to the protected Ollama gateway
app.post("/api/ollama/chat", async (req, res) => {
  try {
    const ollamaUrl = process.env.OLLAMA_URL;

    const response = await fetch(`${ollamaUrl}/api/chat`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${process.env.OLLAMA_GATEWAY_TOKEN}`
      },
      body: JSON.stringify(req.body)
    });

    const data = await response.json();
    res.status(response.status).json(data);
  } catch (error) {
    console.error("Ollama chat error:", error.message);
    res.status(502).json({
      error: "Ollama is unreachable."
    });
  }
});

app.listen(PORT, () => {
  console.log(`AI Headquarters running on port ${PORT}`);
});
