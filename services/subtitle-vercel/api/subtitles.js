import { timingSafeEqual } from "node:crypto";
import { fetchSubsource } from "../lib/subsource.js";

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET") return res.status(405).json({ error: "method not allowed" });
  const secret = process.env.SUBTITLE_SERVICE_TOKEN;
  if (!secret || secret.length < 32) return res.status(503).json({ error: "service not configured" });
  const supplied = (req.headers.authorization || "").replace(/^Bearer /i, "");
  const a = Buffer.from(secret), b = Buffer.from(supplied);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return res.status(401).json({ error: "unauthorized" });
  const { type, id, season, episode } = req.query;
  if (!["movie", "tv"].includes(type) || !/^\d{1,10}$/.test(id || "") || (type === "tv" && (!/^\d{1,3}$/.test(season || "") || !/^\d{1,4}$/.test(episode || "")))) return res.status(400).json({ error: "invalid parameters" });
  try { return res.status(200).json({ subtitles: await fetchSubsource(type, id, season, episode) }); }
  catch (error) { console.error("subtitle upstream error:", error?.name, String(error?.message || "").slice(0, 120)); return res.status(502).json({ error: "subtitle upstream unavailable" }); }
}
