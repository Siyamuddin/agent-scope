import { DEFAULT_MODEL } from '../lib/live-agent.mjs';

export default function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed.' });
  }
  return res.status(200).json({
    liveAvailable: Boolean(process.env.OPENAI_API_KEY && process.env.AGENTSCOPE_DEMO_TOKEN),
    tokenRequired: true,
    model: process.env.OPENAI_MODEL || DEFAULT_MODEL,
    mode: 'bounded-project-agent',
  });
}
