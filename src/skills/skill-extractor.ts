import fs from "node:fs";
import path from "node:path";
import { getWorkspaceDir } from "../logger/conversation-logger.js";
import { LLMClient } from "../llm/client.js";
import { LoopConfig } from "../config/schema.js";
import { globalSkillManager } from "./skill-manager.js";

export type SkillScope = "workspace" | "user" | "global";
export type ProposalKind = "skill" | "update_skill" | "rule";

export interface SkillProposal {
  id: string;
  kind: ProposalKind;
  name: string;
  title: string;
  description: string;
  recommendedScope: SkillScope;
  triggers: string[];
  rationale: string;
  content: string;
  existingContent?: string;
  existingScope?: SkillScope;
}

export interface ReviewHistoryEntry {
  id: string;
  name: string;
  title: string;
  kind: ProposalKind;
  scope?: SkillScope;
  decision: "accepted" | "rejected";
  rationale?: string;
  timestamp: string;
}

export interface ReviewHistoryStore {
  lastReviewedAt?: string;
  accepted: ReviewHistoryEntry[];
  rejected: ReviewHistoryEntry[];
}

export interface ChatTurnInput {
  role: string;
  content: string;
}

export interface ExtractSkillOptions {
  workspace: string;
  userNumber: string;
  mode: "current" | "workspace_recent";
  userOnly?: boolean;
  messages?: ChatTurnInput[];
  userHint?: string;
  config: LoopConfig;
}

export interface ExtractSkillResult {
  hasValue: boolean;
  summary: string;
  proposals: SkillProposal[];
  analyzedSources: number;
}

const MAX_ACCEPTED_HISTORY = 50;
const MAX_REJECTED_HISTORY = 20;

/**
 * Path to the per-workspace skill learning review history JSON
 */
export function getReviewHistoryPath(workspace: string = "default", userNumber: string = "00000"): string {
  const wsDir = getWorkspaceDir(workspace, "logs", userNumber);
  return path.join(wsDir, ".skills", "review-history.json");
}

/**
 * Read persisted review history (accepted + last 20 rejected ideas)
 */
export function readReviewHistory(workspace: string = "default", userNumber: string = "00000"): ReviewHistoryStore {
  const p = getReviewHistoryPath(workspace, userNumber);
  if (!fs.existsSync(p)) {
    return { accepted: [], rejected: [] };
  }
  try {
    let raw = fs.readFileSync(p, "utf-8");
    if (raw.charCodeAt(0) === 0xfeff) raw = raw.slice(1);
    const parsed = JSON.parse(raw);
    return {
      lastReviewedAt: typeof parsed.lastReviewedAt === "string" ? parsed.lastReviewedAt : undefined,
      accepted: Array.isArray(parsed.accepted) ? parsed.accepted : [],
      rejected: Array.isArray(parsed.rejected) ? parsed.rejected : [],
    };
  } catch {
    return { accepted: [], rejected: [] };
  }
}

/**
 * Save review history back to disk
 */
export function saveReviewHistory(
  workspace: string,
  userNumber: string,
  store: ReviewHistoryStore
): void {
  const p = getReviewHistoryPath(workspace, userNumber);
  const dir = path.dirname(p);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  fs.writeFileSync(p, JSON.stringify(store, null, 2), "utf-8");
}

/**
 * Record a human approval or rejection decision
 */
export function recordReviewDecision(
  workspace: string,
  userNumber: string,
  entry: Omit<ReviewHistoryEntry, "timestamp">
): ReviewHistoryStore {
  const store = readReviewHistory(workspace, userNumber);
  const fullEntry: ReviewHistoryEntry = {
    ...entry,
    timestamp: new Date().toISOString(),
  };

  if (entry.decision === "accepted") {
    store.accepted = [fullEntry, ...store.accepted.filter((e) => e.name !== entry.name)].slice(0, MAX_ACCEPTED_HISTORY);
    // If previously rejected, remove from rejected list
    store.rejected = store.rejected.filter((e) => e.name !== entry.name);
  } else {
    store.rejected = [fullEntry, ...store.rejected.filter((e) => e.name !== entry.name)].slice(0, MAX_REJECTED_HISTORY);
  }
  store.lastReviewedAt = fullEntry.timestamp;
  saveReviewHistory(workspace, userNumber, store);
  return store;
}

/**
 * Remove a specific rejected entry (or all if id omitted)
 */
export function removeRejectedEntry(
  workspace: string,
  userNumber: string,
  id?: string
): ReviewHistoryStore {
  const store = readReviewHistory(workspace, userNumber);
  if (id) {
    store.rejected = store.rejected.filter((e) => e.id !== id && e.name !== id);
  } else {
    store.rejected = [];
  }
  saveReviewHistory(workspace, userNumber, store);
  return store;
}

/**
 * Redact common credentials/tokens before sending transcript to the skill extractor LLM
 */
export function redactSensitiveText(text: string): string {
  return text
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/\b(?:sk|ark|ghp|gho|xoxb|AIza)[-_A-Za-z0-9]{12,}\b/g, "[REDACTED_KEY]")
    .replace(/(Bearer\s+)[A-Za-z0-9._\-]{16,}/gi, "$1[REDACTED_TOKEN]")
    .replace(/(postgres(?:ql)?:\/\/[^:\s]+:)[^@\s]+(@)/gi, "$1[REDACTED_PASSWORD]$2");
}

/**
 * Extract only user turns from a saved markdown conversation log (prompt-injection safe mode)
 */
function extractUserTurnsFromMarkdown(raw: string): string {
  const sections = raw.split(/(?=^#{2,3}\s+(?:User|Assistant|System|👤|🤖))/im);
  const userParts: string[] = [];
  for (const sec of sections) {
    if (/^#{2,3}\s+(?:User|👤)/i.test(sec.trim())) {
      userParts.push(sec.trim());
    }
  }
  return userParts.length > 0 ? userParts.join("\n\n") : raw.slice(0, 2000);
}

/**
 * Gather recent conversation markdown logs from the workspace directory
 */
function loadRecentWorkspaceTranscripts(
  workspace: string,
  userNumber: string,
  sinceIso?: string,
  maxFiles: number = 5,
  userOnly: boolean = false
): { transcript: string; count: number } {
  const wsDir = getWorkspaceDir(workspace, "logs", userNumber);
  if (!fs.existsSync(wsDir)) return { transcript: "", count: 0 };

  const sinceMs = sinceIso ? Date.parse(sinceIso) : 0;
  const files = fs
    .readdirSync(wsDir, { withFileTypes: true })
    .filter((d) => d.isFile() && d.name.endsWith(".md"))
    .map((d) => {
      const fullPath = path.join(wsDir, d.name);
      const stat = fs.statSync(fullPath);
      return { name: d.name, fullPath, mtimeMs: stat.mtimeMs };
    })
    .sort((a, b) => b.mtimeMs - a.mtimeMs);

  // Prefer files updated since last review; fallback to latest files if none are newer
  let selected = sinceMs > 0 ? files.filter((f) => f.mtimeMs > sinceMs) : files;
  if (selected.length === 0) {
    selected = files.slice(0, Math.min(3, maxFiles));
  } else {
    selected = selected.slice(0, maxFiles);
  }

  const chunks: string[] = [];
  for (const f of selected) {
    try {
      const raw = fs.readFileSync(f.fullPath, "utf-8");
      const filtered = userOnly ? extractUserTurnsFromMarkdown(raw) : raw;
      const cleaned = redactSensitiveText(filtered).slice(0, 4500);
      chunks.push(`=== Session File: ${f.name} ===\n${cleaned}`);
    } catch {}
  }

  return {
    transcript: chunks.join("\n\n").slice(0, 18000),
    count: selected.length,
  };
}

/**
 * Format current active conversation messages into a clean transcript
 */
function formatCurrentMessagesTranscript(messages: ChatTurnInput[], userOnly: boolean = false): string {
  const parts: string[] = [];
  for (const m of messages) {
    if (!m || !m.content) continue;
    const isUser = m.role === "user";
    const cleaned = redactSensitiveText(String(m.content)).trim();
    if (!cleaned) continue;

    if (userOnly && !isUser) {
      // In user-only safe mode, include only a brief 1-line assistant outcome marker to prevent injection/noise
      const firstLine = cleaned.replace(/\s+/g, " ").slice(0, 160);
      parts.push(`[ASSISTANT brief outcome]: ${firstLine}${cleaned.length > 160 ? "..." : ""}`);
      continue;
    }

    const roleLabel = isUser ? "USER" : "ASSISTANT";
    const truncated = cleaned.length > 2500 ? cleaned.slice(0, 2500) + "\n...[truncated]" : cleaned;
    parts.push(`[${roleLabel}]\n${truncated}`);
  }
  const joined = parts.join("\n\n");
  return joined.length > 18000 ? joined.slice(joined.length - 18000) : joined;
}

/**
 * Repair common LLM JSON glitches: unescaped newlines/tabs inside string literals and trailing commas.
 */
function repairLlmJson(input: string): string {
  // 1. Escape raw newlines/carriage returns/tabs inside double-quoted JSON strings
  let out = "";
  let inString = false;
  let escaped = false;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (inString) {
      if (escaped) {
        out += ch;
        escaped = false;
      } else if (ch === "\\") {
        out += ch;
        escaped = true;
      } else if (ch === '"') {
        out += ch;
        inString = false;
      } else if (ch === "\n") {
        out += "\\n";
      } else if (ch === "\r") {
        out += "\\r";
      } else if (ch === "\t") {
        out += "\\t";
      } else {
        out += ch;
      }
    } else {
      if (ch === '"') {
        inString = true;
      }
      out += ch;
    }
  }
  // 2. Remove trailing commas before } or ]
  return out.replace(/,\s*([}\]])/g, "$1");
}

/**
 * Extract JSON object from LLM response robustly:
 * - Strips <think>...</think> reasoning blocks
 * - Strips only outer ```json ... ``` fences (never truncated by inner markdown code blocks)
 * - Falls back to outermost { ... } slice and JSON repair for unescaped newlines/trailing commas
 */
export function parseJsonFromLlm(raw: string): any {
  const withoutThink = raw
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/^[\s\S]*?<\/think>/i, "")
    .trim();

  // Strip only outer leading/trailing code fence so inner ``` blocks inside SKILL.md don't truncate the JSON
  let candidate = withoutThink;
  if (/^```(?:json)?\s*\r?\n/i.test(candidate)) {
    candidate = candidate.replace(/^```(?:json)?\s*\r?\n/i, "");
    candidate = candidate.replace(/\r?\n```\s*$/, "").trim();
  }

  const attempts: string[] = [candidate];
  const firstBrace = candidate.indexOf("{");
  const lastBrace = candidate.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    const sliced = candidate.slice(firstBrace, lastBrace + 1);
    if (sliced !== candidate) attempts.push(sliced);
  }

  for (const text of attempts) {
    try {
      return JSON.parse(text);
    } catch {
      try {
        return JSON.parse(repairLlmJson(text));
      } catch {}
    }
  }

  console.warn("[SkillExtractor] Failed to parse LLM JSON output. Raw preview:", raw.slice(0, 600));
  throw new Error("LLM did not return valid JSON for skill extraction.");
}

/**
 * Analyze conversation(s) with LLM and propose reusable skills or AGENTS.md rules
 */
export async function extractSkillProposals(options: ExtractSkillOptions): Promise<ExtractSkillResult> {
  const { workspace, userNumber, mode, userOnly = false, messages = [], userHint, config } = options;

  let transcript = "";
  let analyzedSources = 0;

  const history = readReviewHistory(workspace, userNumber);

  if (mode === "workspace_recent") {
    const loaded = loadRecentWorkspaceTranscripts(workspace, userNumber, history.lastReviewedAt, 5, userOnly);
    transcript = loaded.transcript;
    analyzedSources = loaded.count;
  } else {
    transcript = formatCurrentMessagesTranscript(messages, userOnly);
    analyzedSources = messages.length > 0 ? 1 : 0;
  }

  if (!transcript.trim()) {
    return {
      hasValue: false,
      summary: "目前沒有可供分析的對話內容，請先進行對話後再試。",
      proposals: [],
      analyzedSources: 0,
    };
  }

  const existingSkills = globalSkillManager.listAvailableSkills(workspace, userNumber);
  const existingSkillMap = new Map(existingSkills.map((s) => [s.name.toLowerCase(), s]));
  const existingSkillSummary = existingSkills
    .map((s) => `- ${s.name} (${s.scope}): ${s.description || "(no description)"}`)
    .join("\n");

  const rejectedSummary = history.rejected
    .map((r) => `- ${r.name} (${r.title}): rejected on ${r.timestamp.slice(0, 10)}`)
    .join("\n");

  const systemPrompt = `You are MiniBot's Skill & Rule Learning Reviewer.
Your job is to inspect the provided conversation transcript and decide whether there is genuinely reusable procedural knowledge worth saving as:
1. A new reusable Skill ("kind": "skill") -> a structured SKILL.md with YAML frontmatter (name, description, triggers) and clear step-by-step instructions, pitfalls, and examples.
2. An upgrade to an existing installed Skill ("kind": "update_skill") -> when the conversation uncovered important improvements, fixes, or new workflows for an ALREADY installed skill. Use the EXACT existing skill name and provide the complete updated SKILL.md content.
3. A concise Long-Term Project Rule ("kind": "rule") -> a short behavioral directive (<= 400 characters) to append to AGENTS.md.

STRICT QUALITY & SAFETY RULES:
- Quality bar: Be selective! If the conversation is just casual Q&A, one-off lookup, or has no reusable workflow/pattern/correction, set "hasValue": false and "proposals": [].
- Never duplicate an already installed skill as a brand-new skill; if improving an existing one, use "kind": "update_skill" with its exact name.
- Never suggest a previously rejected idea.
- Never include API keys, passwords, tokens, or personal credentials in any proposal.
- Recommend the best scope for each skill:
  - "workspace": specific to this workspace/project ("${workspace}")
  - "user": personal workflow useful across all of this user's workspaces
  - "global": broadly reusable utility skill for all users
- Propose at most 2 high-value items (prefer 1 strong proposal over 2 weak ones).
- Write "summary", "title", "description", "rationale" in Traditional Chinese (matching the user's language if Chinese, or English if purely English).
- For "kind": "skill" or "update_skill", the "content" field MUST be a complete SKILL.md starting with YAML frontmatter:
---
name: kebab-case-skill-name
description: Clear trigger-oriented description
triggers:
  - keyword1
  - keyword2
---

# Skill Title
...clear instructions, steps, pitfalls...

- Return ONLY valid JSON matching this exact schema (no extra commentary):
{
  "hasValue": boolean,
  "summary": "string",
  "proposals": [
    {
      "kind": "skill" | "update_skill" | "rule",
      "name": "kebab-case-name",
      "title": "Human-readable title",
      "description": "Concise 1-sentence description",
      "recommendedScope": "workspace" | "user" | "global",
      "triggers": ["kw1", "kw2"],
      "rationale": "Why this is valuable and reusable",
      "content": "Full SKILL.md markdown OR concise rule text (<=400 chars)"
    }
  ]
}`;

  const userPromptParts = [
    `Current Workspace: ${workspace}`,
    existingSkillSummary ? `\nAlready Installed Skills (DO NOT DUPLICATE; use "update_skill" only if genuinely improving one):\n${existingSkillSummary}` : "",
    rejectedSummary ? `\nPreviously Rejected Ideas (DO NOT PROPOSE AGAIN):\n${rejectedSummary}` : "",
    userHint && userHint.trim() ? `\nUser Focus Hint:\n${userHint.trim()}` : "",
    `\nConversation Transcript to Analyze:\n${transcript}`,
  ].filter(Boolean);

  const client = new LLMClient(config.llm);
  const result = await client.createChatCompletion(
    [
      { role: "system", content: systemPrompt },
      { role: "user", content: userPromptParts.join("\n") },
    ],
    undefined,
    { timeout: 60000 }
  );

  const rawContent = result.choices[0]?.message?.content?.trim() || "";
  const parsed = parseJsonFromLlm(rawContent);

  const rawProposals: any[] = Array.isArray(parsed.proposals) ? parsed.proposals : [];
  const proposals: SkillProposal[] = rawProposals
    .filter((p) => p && typeof p.name === "string" && typeof p.content === "string" && p.content.trim())
    .slice(0, 3)
    .map((p, idx) => {
      const cleanName = String(p.name)
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, "-")
        .replace(/^-+|-+$/g, "") || `learned-skill-${Date.now()}-${idx}`;

      const existingMeta = existingSkillMap.get(cleanName);
      let kind: ProposalKind =
        p.kind === "rule" ? "rule" : p.kind === "update_skill" || (p.kind !== "rule" && existingMeta) ? "update_skill" : "skill";

      let existingContent: string | undefined;
      let existingScope: SkillScope | undefined;
      if (kind === "update_skill") {
        const fetched = globalSkillManager.getSkillContent(cleanName, workspace, userNumber);
        if (fetched) {
          existingContent = fetched;
          existingScope = existingMeta?.scope;
        } else {
          // If target skill doesn't actually exist, treat as a new skill
          kind = "skill";
        }
      }

      const scope: SkillScope =
        existingScope ||
        (p.recommendedScope === "global" || p.recommendedScope === "user" || p.recommendedScope === "workspace"
          ? p.recommendedScope
          : "workspace");

      return {
        id: `prop-${Date.now()}-${idx}`,
        kind,
        name: cleanName,
        title: String(p.title || cleanName).trim(),
        description: String(p.description || "").trim(),
        recommendedScope: scope,
        triggers: Array.isArray(p.triggers) ? p.triggers.map((t: any) => String(t).trim()).filter(Boolean) : [],
        rationale: String(p.rationale || "").trim(),
        content: String(p.content).trim(),
        existingContent,
        existingScope,
      };
    });

  return {
    hasValue: Boolean(parsed.hasValue) && proposals.length > 0,
    summary: String(parsed.summary || (proposals.length > 0 ? "已從對話中提煉出可重用的技能提案。" : "此段對話暫無需沉澱為新技能或長期規則。")),
    proposals,
    analyzedSources,
  };
}

/**
 * Append an approved rule into AGENTS.md
 */
export function appendRuleToAgentsMd(title: string, ruleContent: string): { success: boolean; filePath: string; error?: string } {
  try {
    const agentsMdPath = path.resolve(process.cwd(), "AGENTS.md");
    const existing = fs.existsSync(agentsMdPath) ? fs.readFileSync(agentsMdPath, "utf-8") : "# AGENTS.md\n";
    const sectionHeader = "## Learned Rules";
    const dateTag = new Date().toISOString().slice(0, 10);
    const formattedRule = `\n### ${title} (${dateTag})\n${ruleContent.trim()}\n`;

    let updated: string;
    if (existing.includes(sectionHeader)) {
      updated = existing.trimEnd() + "\n" + formattedRule;
    } else {
      updated = existing.trimEnd() + `\n\n---\n\n${sectionHeader}\n` + formattedRule;
    }

    fs.writeFileSync(agentsMdPath, updated, "utf-8");
    return { success: true, filePath: agentsMdPath };
  } catch (err: any) {
    return { success: false, filePath: path.resolve(process.cwd(), "AGENTS.md"), error: err.message };
  }
}
