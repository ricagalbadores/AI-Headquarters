import express from "express";
import cors from "cors";
import rateLimit from "express-rate-limit";
import OpenAI from "openai";

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json({ limit: "20kb" }));

app.use("/api", rateLimit({
  windowMs: 60 * 1000,
  limit: 20
}));

const openai = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY
});

const agents = {
  research: "You are the Research Assistant. Investigate topics, organize findings, and explain evidence clearly.",
  developer: "You are the Developer. Help build, debug, and improve software.",
  designer: "You are the Designer. Help create visual concepts and user experiences.",
  engineering3d: "You are the 3D Engineering Assistant. Help with CAD, engineering, and 3D printing.",
  gameDeveloper: "You are the Game Developer. Help design and build games."
};

app.get("/", (req, res) => {
  res.send("AI Headquarters backend is running.");
});

app.post("/api/agents/:agentId/chat", async (req, res) => {
  try {
    const agent = agents[req.params.agentId];
    const message = req.body.message;

    if (!agent) {
      return res.status(404).json({ error: "Agent not found." });
    }

    if (typeof message !== "string" || !message.trim() || message.length > 4000) {
      return res.status(400).json({ error: "Enter a message under 4000 characters." });
    }

    const response = await openai.responses.create({
      model: "gpt-4.1-mini",
      instructions: agent,
      input: message.trim()
    });

    res.json({ reply: response.output_text });
  } catch (error) {
    console.error("Agent error:", error.message);
    res.status(500).json({ error: "The AI could not respond. Check the server configuration." });
  }
});

app.listen(PORT, () => {
  console.log(`AI Headquarters running on port ${PORT}`);
});
