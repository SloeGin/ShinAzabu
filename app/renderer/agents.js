// Agent types, as the Herdr app knows them: name and icon (assets/agents/<id>.svg, copied from Herdr; notices and the
// two changes made here in assets/agents/LICENSES.md). tint: a one-colour icon, drawn in the text colour around it;
// otherwise it keeps its own colours. tile / color: Herdr's tile and icon colour, kept for reference (the office
// draws no tile). match: other app ids an agent reports for the same program (status.app).

export const AGENTS = Object.freeze({
  "claude": {"name": "Claude Code", "tint": false, "tile": "#1c1d21", "color": "#ffffff", "match": ["claude-code"]},
  "codex": {"name": "Codex", "tint": false, "tile": "#1c1d21", "color": "#ffffff"},
  "pi": {"name": "Pi", "tint": true, "tile": "#1c1d21", "color": "#ffffff"},
  "pig": {"name": "PiG", "tint": false, "tile": "#1c1d21", "color": "#ffffff"},
  "opencode": {"name": "OpenCode", "tint": true, "tile": "#1c1d21", "color": "#ffffff"},
  "cursor": {"name": "Cursor", "tint": true, "tile": "#1c1d21", "color": "#ffffff", "match": ["agent", "cursor-agent"]},
  "copilot": {"name": "Copilot", "tint": true, "tile": "#1c1d21", "color": "#ffffff", "match": ["github-copilot"]},
  "amp": {"name": "Amp", "tint": false, "tile": "#1c1d21", "color": "#ffffff"},
  "grok": {"name": "Grok", "tint": true, "tile": "#1c1d21", "color": "#ffffff", "match": ["grok-build"]},
  "dsh-tui": {"name": "DeepSeek Harness", "tint": true, "tile": "#1c1d21", "color": "#ffffff"},
  "goose": {"name": "goose", "tint": true, "tile": "#1c1d21", "color": "#ffffff"},
  "antigravity": {"name": "Antigravity", "tint": false, "tile": "#1c1d21", "color": "#ffffff", "match": ["agy"]},
  "kimi": {"name": "Kimi", "tint": false, "tile": "#1c1d21", "color": "#ffffff", "match": ["kimi-code", "kimicodecli"]},
  "kiro": {"name": "Kiro", "tint": false, "tile": "#1c1d21", "color": "#ffffff", "match": ["kiro-cli"]},
  "hermes": {"name": "Hermes", "tint": true, "tile": "#1c1d21", "color": "#ffffff"},
  "mastracode": {"name": "Mastra Code", "tint": true, "tile": "#1c1d21", "color": "#ffffff"},
  "qoder": {"name": "Qoder", "tint": true, "tile": "#1c1d21", "color": "#ffffff", "match": ["qodercli"]},
  "muse": {"name": "Muse", "tint": true, "tile": "#1c1d21", "color": "#ffffff"},
  "crush": {"name": "Crush", "tint": false, "tile": "#1c1d21", "color": "#ffffff"},
  "command-code": {"name": "Command Code", "tint": true, "tile": "#1c1d21", "color": "#ffffff"},
  "prime-agent": {"name": "Prime", "tint": true, "tile": "#1c1d21", "color": "#ffffff"},
  "gemini": {"name": "Gemini", "tint": true, "tile": "#8e75b2", "color": "#ffffff"},
  "ollama": {"name": "Ollama", "tint": true, "tile": "#1c1d21", "color": "#ffffff"},
  "omp": {"name": "oh-my-pi", "tint": true, "tile": "#1c1d21", "color": "#ffffff", "match": ["oh-my-pi"]},
  "agent": {"name": "Agent", "tint": true, "tile": "#1c1d21", "color": "#d6d8db"},
  "akemi": {"name": "Akemi Code", "tint": true, "tile": "#1c1d21", "color": "#ffffff", "match": ["akemi-code"]},
  "shell": {"name": "Shell", "tint": true, "tile": "#16241a", "color": "#4ec95f"},
});

const BY_APP = new Map();
for (const [id, a] of Object.entries(AGENTS)) { BY_APP.set(id, id); for (const m of a.match ?? []) if (!BY_APP.has(m)) BY_APP.set(m, id); }

/** An agent's app id (e.g. "claude-code", "codex") → { id, name, tint, tile, color, icon }; unknown → Herdr's generic "agent". */
export function agentFor(app) {
  const id = BY_APP.get(String(app ?? "").toLowerCase()) ?? "agent";
  return { id, ...AGENTS[id], icon: new URL(`./assets/agents/${id}.svg`, import.meta.url).href };
}
