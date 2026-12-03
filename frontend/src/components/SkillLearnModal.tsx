import React, { useState, useEffect } from "react";
import {
  X,
  Sparkles,
  Check,
  XCircle,
  Loader2,
  Globe,
  Folder,
  User,
  BookOpen,
  History,
  Trash2,
  RefreshCw,
  AlertCircle,
  CheckCircle2,
  Shield,
  Eye,
  Edit3,
  GitCompare,
  Tag,
  Plus,
} from "lucide-react";
import { MarkdownRenderer } from "./MarkdownRenderer";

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

interface SkillLearnModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentWorkspace: string;
  messages: Array<{ role: string; content: string }>;
  onSkillSaved?: () => void;
}

interface EditableProposal extends SkillProposal {
  selectedScope: SkillScope;
  viewMode: "edit" | "preview" | "diff";
  newTriggerInput: string;
  status: "pending" | "saving" | "accepted" | "rejected";
  savedPath?: string;
  errorMsg?: string;
}

/**
 * Safely parse fetch responses and provide a friendly error if HTML (e.g. 404 before backend restart) is returned.
 */
async function parseApiJson(res: Response): Promise<any> {
  const ct = res.headers.get("content-type") || "";
  if (!ct.includes("application/json")) {
    const text = await res.text();
    if (res.status === 404 || text.trim().toLowerCase().startsWith("<!doctype")) {
      throw new Error(
        "後端伺服器尚未載入此 API（請關閉舊終端機並重新執行 startup.bat 重啟 MiniBot 後端後再試）。"
      );
    }
    throw new Error(`伺服器回傳非 JSON 格式 (HTTP ${res.status})`);
  }
  return res.json();
}

/**
 * Sync edited triggers array back into SKILL.md YAML frontmatter
 */
function syncTriggersIntoFrontmatter(content: string, triggers: string[]): string {
  const fmMatch = content.match(/^---\r?\n([\s\S]*?)\r?\n---(\r?\n[\s\S]*)?$/);
  if (!fmMatch) return content;

  const rawYaml = fmMatch[1];
  const rest = fmMatch[2] || "";
  const yamlBlock =
    triggers.length > 0
      ? `triggers:\n${triggers.map((t) => `  - ${t}`).join("\n")}`
      : `triggers: []`;

  let updatedYaml: string;
  if (/^triggers:\s*\[.*?\]/m.test(rawYaml)) {
    updatedYaml = rawYaml.replace(/^triggers:\s*\[.*?\]/m, yamlBlock);
  } else if (/^triggers:\s*\r?\n(?:\s*-[^\r\n]*(?:\r?\n|$))*/m.test(rawYaml)) {
    updatedYaml = rawYaml.replace(/^triggers:\s*\r?\n(?:\s*-[^\r\n]*(?:\r?\n|$))*/m, yamlBlock + "\n").trimEnd();
  } else {
    updatedYaml = rawYaml.trimEnd() + "\n" + yamlBlock;
  }

  return `---\n${updatedYaml}\n---${rest}`;
}

interface DiffLine {
  type: "same" | "added" | "removed";
  text: string;
}

/**
 * Lightweight LCS line-by-line diff for Before vs After skill updates
 */
function computeLineDiff(beforeText: string, afterText: string): DiffLine[] {
  const a = beforeText.replace(/\r\n/g, "\n").split("\n");
  const b = afterText.replace(/\r\n/g, "\n").split("\n");

  // Cap matrix size for very large files to keep UI snappy
  if (a.length * b.length > 160000) {
    return [
      ...a.map((text): DiffLine => ({ type: "removed", text })),
      ...b.map((text): DiffLine => ({ type: "added", text })),
    ];
  }

  const m = a.length;
  const n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (a[i] === b[j]) dp[i][j] = dp[i + 1][j + 1] + 1;
      else dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }

  const result: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      result.push({ type: "same", text: a[i] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      result.push({ type: "removed", text: a[i] });
      i++;
    } else {
      result.push({ type: "added", text: b[j] });
      j++;
    }
  }
  while (i < m) result.push({ type: "removed", text: a[i++] });
  while (j < n) result.push({ type: "added", text: b[j++] });
  return result;
}

export const SkillLearnModal: React.FC<SkillLearnModalProps> = ({
  isOpen,
  onClose,
  currentWorkspace,
  messages,
  onSkillSaved,
}) => {
  const [activeTab, setActiveTab] = useState<"extract" | "history">("extract");
  const [mode, setMode] = useState<"current" | "workspace_recent">("current");
  const [userOnly, setUserOnly] = useState<boolean>(false);
  const [userHint, setUserHint] = useState("");
  const [isExtracting, setIsExtracting] = useState(false);
  const [extractError, setExtractError] = useState<string | null>(null);
  const [summary, setSummary] = useState<string | null>(null);
  const [hasExtracted, setHasExtracted] = useState(false);
  const [proposals, setProposals] = useState<EditableProposal[]>([]);
  const [history, setHistory] = useState<ReviewHistoryStore>({ accepted: [], rejected: [] });
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);

  const loadHistory = async () => {
    setIsLoadingHistory(true);
    try {
      const res = await fetch(
        `/api/skills/review-history?workspace=${encodeURIComponent(currentWorkspace)}`,
        { credentials: "include" }
      );
      const data = await parseApiJson(res);
      if (data.success && data.history) {
        setHistory(data.history);
      }
    } catch (err) {
      console.error("Failed to load skill review history:", err);
    } finally {
      setIsLoadingHistory(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      loadHistory();
      setExtractError(null);
    }
  }, [isOpen, currentWorkspace]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleExtract = async () => {
    setIsExtracting(true);
    setExtractError(null);
    setSummary(null);
    setProposals([]);
    setHasExtracted(false);

    try {
      const simplifiedMessages = messages
        .filter((m) => (m.role === "user" || m.role === "assistant") && m.content?.trim())
        .map((m) => ({ role: m.role, content: m.content }));

      const res = await fetch("/api/skills/extract", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          workspace: currentWorkspace,
          mode,
          userOnly,
          messages: mode === "current" ? simplifiedMessages : [],
          userHint: userHint.trim(),
        }),
      });
      const data = await parseApiJson(res);
      if (!res.ok || !data.success) {
        throw new Error(data.error || "技能提煉失敗，請檢查模型連線狀態。");
      }

      setSummary(data.summary || "");
      setHasExtracted(true);
      if (data.history) setHistory(data.history);

      const list: EditableProposal[] = (data.proposals || []).map((p: SkillProposal) => ({
        ...p,
        selectedScope: p.existingScope || p.recommendedScope || "workspace",
        viewMode: p.kind === "update_skill" && p.existingContent ? "diff" : "edit",
        newTriggerInput: "",
        status: "pending",
      }));
      setProposals(list);
    } catch (err: any) {
      setExtractError(err.message || "技能提煉時發生錯誤");
    } finally {
      setIsExtracting(false);
    }
  };

  const updateProposal = (id: string, patch: Partial<EditableProposal>) => {
    setProposals((prev) => prev.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  };

  const handleAddTrigger = (prop: EditableProposal) => {
    const val = prop.newTriggerInput.trim();
    if (!val) return;
    if (prop.triggers.includes(val)) {
      updateProposal(prop.id, { newTriggerInput: "" });
      return;
    }
    const nextTriggers = [...prop.triggers, val];
    updateProposal(prop.id, {
      triggers: nextTriggers,
      content: syncTriggersIntoFrontmatter(prop.content, nextTriggers),
      newTriggerInput: "",
    });
  };

  const handleRemoveTrigger = (prop: EditableProposal, trigger: string) => {
    const nextTriggers = prop.triggers.filter((t) => t !== trigger);
    updateProposal(prop.id, {
      triggers: nextTriggers,
      content: syncTriggersIntoFrontmatter(prop.content, nextTriggers),
    });
  };

  const handleDecision = async (proposal: EditableProposal, decision: "accepted" | "rejected") => {
    updateProposal(proposal.id, { status: "saving", errorMsg: undefined });
    try {
      const res = await fetch("/api/skills/review-decision", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          workspace: currentWorkspace,
          id: proposal.id,
          kind: proposal.kind,
          name: proposal.name,
          title: proposal.title,
          scope: proposal.selectedScope,
          content: proposal.content,
          rationale: proposal.rationale,
          decision,
        }),
      });
      const data = await parseApiJson(res);
      if (!res.ok || !data.success) {
        throw new Error(data.error || "處理審批失敗");
      }

      if (data.history) setHistory(data.history);
      updateProposal(proposal.id, {
        status: decision,
        savedPath: data.filePath,
      });

      if (decision === "accepted") {
        onSkillSaved?.();
      }
    } catch (err: any) {
      updateProposal(proposal.id, {
        status: "pending",
        errorMsg: err.message || "儲存失敗",
      });
    }
  };

  const handleClearRejected = async (id?: string) => {
    try {
      const res = await fetch("/api/skills/review-history/clear-rejected", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ workspace: currentWorkspace, id }),
      });
      const data = await parseApiJson(res);
      if (data.success && data.history) {
        setHistory(data.history);
      }
    } catch (err) {
      console.error("Failed to clear rejected entry:", err);
    }
  };

  const scopeBadgeStyle = (scope?: SkillScope) => {
    if (scope === "global") {
      return { bg: "rgba(59, 130, 246, 0.15)", color: "#60a5fa", label: "Global 全系統" };
    }
    if (scope === "user") {
      return { bg: "rgba(16, 185, 129, 0.15)", color: "#34d399", label: "User 個人跨區" };
    }
    return { bg: "rgba(168, 85, 247, 0.15)", color: "#c084fc", label: `Workspace (${currentWorkspace})` };
  };

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        backgroundColor: "rgba(0, 0, 0, 0.6)",
        backdropFilter: "blur(4px)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 10000,
        padding: 16,
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        style={{
          width: "min(920px, 96vw)",
          maxHeight: "92vh",
          background: "var(--bg-primary)",
          border: "1px solid var(--border-color)",
          borderRadius: 14,
          boxShadow: "0 20px 50px rgba(0, 0, 0, 0.45)",
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
          color: "var(--text-main)",
        }}
      >
        {/* Header */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "14px 18px",
            borderBottom: "1px solid var(--border-color)",
            background: "var(--bg-secondary)",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <div
              style={{
                width: 30,
                height: 30,
                borderRadius: 8,
                background: "rgba(168, 85, 247, 0.18)",
                border: "1px solid rgba(168, 85, 247, 0.4)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                color: "#c084fc",
              }}
            >
              <Sparkles size={16} />
            </div>
            <div>
              <div style={{ fontSize: 15, fontWeight: 700 }}>
                提煉技能與審批 (Skill Learning Review)
              </div>
              <div style={{ fontSize: 11, color: "var(--text-muted)" }}>
                從對話提煉新 Skill、升級現有 Skill（含 Diff 對比）或 AGENTS.md 規則 — 需經由你審批才會寫入
              </div>
            </div>
          </div>

          <button
            onClick={onClose}
            style={{
              background: "transparent",
              border: "none",
              color: "var(--text-muted)",
              cursor: "pointer",
              padding: 4,
              borderRadius: 6,
            }}
            title="關閉"
          >
            <X size={18} />
          </button>
        </div>

        {/* Sub-tabs */}
        <div
          style={{
            display: "flex",
            gap: 8,
            padding: "10px 18px",
            borderBottom: "1px solid var(--border-color)",
            background: "var(--bg-card)",
          }}
        >
          <button
            onClick={() => setActiveTab("extract")}
            style={{
              padding: "6px 12px",
              borderRadius: 8,
              border: activeTab === "extract" ? "1px solid #a855f7" : "1px solid var(--border-color)",
              background: activeTab === "extract" ? "rgba(168, 85, 247, 0.15)" : "transparent",
              color: activeTab === "extract" ? "#c084fc" : "var(--text-muted)",
              fontSize: 12,
              fontWeight: 600,
              cursor: "pointer",
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
            }}
          >
            <Sparkles size={13} />
            分析與審批
          </button>

          <button
            onClick={() => {
              setActiveTab("history");
              loadHistory();
            }}
            style={{
              padding: "6px 12px",
              borderRadius: 8,
              border: activeTab === "history" ? "1px solid #3b82f6" : "1px solid var(--border-color)",
              background: activeTab === "history" ? "rgba(59, 130, 246, 0.15)" : "transparent",
              color: activeTab === "history" ? "#60a5fa" : "var(--text-muted)",
              fontSize: 12,
              fontWeight: 600,
              cursor: "pointer",
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
            }}
          >
            <History size={13} />
            審批紀錄
            <span
              style={{
                fontSize: 10,
                padding: "1px 5px",
                borderRadius: 10,
                background: "rgba(16, 185, 129, 0.2)",
                color: "#34d399",
              }}
            >
              ✓ {history.accepted.length}
            </span>
            <span
              style={{
                fontSize: 10,
                padding: "1px 5px",
                borderRadius: 10,
                background: "rgba(239, 68, 68, 0.2)",
                color: "#f87171",
              }}
            >
              ✕ {history.rejected.length}
            </span>
          </button>
        </div>

        {/* Body */}
        <div style={{ flex: 1, overflowY: "auto", padding: 18, display: "flex", flexDirection: "column", gap: 14 }}>
          {activeTab === "extract" ? (
            <>
              {/* Extraction Controls */}
              <div
                style={{
                  background: "var(--bg-card)",
                  border: "1px solid var(--border-color)",
                  borderRadius: 10,
                  padding: 14,
                  display: "flex",
                  flexDirection: "column",
                  gap: 10,
                }}
              >
                <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <span style={{ fontSize: 12, fontWeight: 600, color: "var(--text-muted)" }}>分析範圍：</span>
                    <button
                      onClick={() => setMode("current")}
                      style={{
                        padding: "5px 10px",
                        borderRadius: 6,
                        fontSize: 12,
                        fontWeight: 600,
                        cursor: "pointer",
                        border: mode === "current" ? "1px solid #a855f7" : "1px solid var(--border-color)",
                        background: mode === "current" ? "rgba(168, 85, 247, 0.15)" : "var(--bg-secondary)",
                        color: mode === "current" ? "#c084fc" : "var(--text-muted)",
                      }}
                    >
                      當前對話 ({messages.length} 則訊息)
                    </button>
                    <button
                      onClick={() => setMode("workspace_recent")}
                      style={{
                        padding: "5px 10px",
                        borderRadius: 6,
                        fontSize: 12,
                        fontWeight: 600,
                        cursor: "pointer",
                        border: mode === "workspace_recent" ? "1px solid #a855f7" : "1px solid var(--border-color)",
                        background: mode === "workspace_recent" ? "rgba(168, 85, 247, 0.15)" : "var(--bg-secondary)",
                        color: mode === "workspace_recent" ? "#c084fc" : "var(--text-muted)",
                      }}
                    >
                      本 Workspace 最近對話 ({currentWorkspace})
                    </button>

                    {/* 🔒 User-Only Safe Filter Toggle */}
                    <button
                      type="button"
                      onClick={() => setUserOnly((v) => !v)}
                      title="開啟後只重點分析你的提問與修正，過濾冗長回覆與外部貼文（省 Token 並防注入）"
                      style={{
                        padding: "5px 10px",
                        borderRadius: 6,
                        fontSize: 11.5,
                        fontWeight: 600,
                        cursor: "pointer",
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 5,
                        border: userOnly ? "1px solid #10b981" : "1px solid var(--border-color)",
                        background: userOnly ? "rgba(16, 185, 129, 0.14)" : "var(--bg-secondary)",
                        color: userOnly ? "#34d399" : "var(--text-muted)",
                      }}
                    >
                      <Shield size={12} />
                      僅重點分析我的提問與修正
                    </button>
                  </div>

                  <button
                    onClick={handleExtract}
                    disabled={isExtracting || (mode === "current" && messages.length === 0)}
                    style={{
                      padding: "7px 14px",
                      borderRadius: 8,
                      border: "none",
                      background: isExtracting ? "var(--border-color)" : "linear-gradient(135deg, #9333ea, #6366f1)",
                      color: "#ffffff",
                      fontSize: 12,
                      fontWeight: 700,
                      cursor: isExtracting ? "not-allowed" : "pointer",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 6,
                      boxShadow: isExtracting ? "none" : "0 4px 12px rgba(147, 51, 234, 0.3)",
                    }}
                  >
                    {isExtracting ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
                    {isExtracting ? "正在分析對話..." : hasExtracted ? "重新分析提煉" : "開始分析提煉"}
                  </button>
                </div>

                <input
                  type="text"
                  value={userHint}
                  onChange={(e) => setUserHint(e.target.value)}
                  placeholder="（可選）指定你想提煉的重點，例如：把剛剛的流程整理成 Global Skill，或更新現有的 f5-config-audit..."
                  style={{
                    width: "100%",
                    padding: "8px 10px",
                    borderRadius: 7,
                    border: "1px solid var(--border-color)",
                    background: "var(--bg-secondary)",
                    color: "var(--text-main)",
                    fontSize: 12,
                    outline: "none",
                  }}
                />
              </div>

              {/* Error Banner */}
              {extractError && (
                <div
                  style={{
                    padding: "10px 14px",
                    borderRadius: 8,
                    background: "rgba(239, 68, 68, 0.12)",
                    border: "1px solid rgba(239, 68, 68, 0.4)",
                    color: "#f87171",
                    fontSize: 12,
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                  }}
                >
                  <AlertCircle size={15} style={{ flexShrink: 0 }} />
                  <span>{extractError}</span>
                </div>
              )}

              {/* Loading Placeholder */}
              {isExtracting && (
                <div
                  style={{
                    padding: 36,
                    textAlign: "center",
                    color: "var(--text-muted)",
                    fontSize: 13,
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    gap: 10,
                  }}
                >
                  <Loader2 size={26} className="animate-spin" style={{ color: "#c084fc" }} />
                  <div>正在審查對話內容、比對現有 Skills 及最近 20 筆拒絕紀錄...</div>
                </div>
              )}

              {/* Summary Banner */}
              {!isExtracting && hasExtracted && summary && (
                <div
                  style={{
                    padding: "10px 14px",
                    borderRadius: 8,
                    background: proposals.length > 0 ? "rgba(168, 85, 247, 0.1)" : "var(--bg-card)",
                    border: proposals.length > 0 ? "1px solid rgba(168, 85, 247, 0.35)" : "1px solid var(--border-color)",
                    fontSize: 12.5,
                    lineHeight: 1.5,
                  }}
                >
                  <strong>審查摘要：</strong> {summary}
                </div>
              )}

              {/* Empty state */}
              {!isExtracting && hasExtracted && proposals.length === 0 && (
                <div
                  style={{
                    padding: 28,
                    textAlign: "center",
                    borderRadius: 10,
                    border: "1px dashed var(--border-color)",
                    color: "var(--text-muted)",
                    fontSize: 13,
                  }}
                >
                  這段對話暫時沒有發現值得沉澱為新 Skill 或長期規則的可重用模式。
                  <br />
                  <span style={{ fontSize: 11 }}>
                    （若你有特定想保留的步驟，可以在上方輸入提示詞再點擊「重新分析提煉」。）
                  </span>
                </div>
              )}

              {/* Proposal Review Cards */}
              {!isExtracting &&
                proposals.map((prop) => {
                  const isUpdate = prop.kind === "update_skill";
                  const isRule = prop.kind === "rule";
                  const diffLines =
                    prop.viewMode === "diff" && prop.existingContent
                      ? computeLineDiff(prop.existingContent, prop.content)
                      : [];

                  return (
                    <div
                      key={prop.id}
                      style={{
                        background: "var(--bg-card)",
                        border:
                          prop.status === "accepted"
                            ? "1px solid #10b981"
                            : prop.status === "rejected"
                            ? "1px solid rgba(239, 68, 68, 0.4)"
                            : isUpdate
                            ? "1px solid rgba(6, 182, 212, 0.45)"
                            : "1px solid var(--border-color)",
                        borderRadius: 10,
                        padding: 16,
                        display: "flex",
                        flexDirection: "column",
                        gap: 12,
                        opacity: prop.status === "rejected" ? 0.65 : 1,
                      }}
                    >
                      {/* Card Header */}
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                          <span
                            style={{
                              fontSize: 10,
                              fontWeight: 700,
                              padding: "2px 8px",
                              borderRadius: 999,
                              background: isRule
                                ? "rgba(245, 158, 11, 0.18)"
                                : isUpdate
                                ? "rgba(6, 182, 212, 0.18)"
                                : "rgba(168, 85, 247, 0.18)",
                              color: isRule ? "#fbbf24" : isUpdate ? "#22d3ee" : "#c084fc",
                              display: "inline-flex",
                              alignItems: "center",
                              gap: 4,
                            }}
                          >
                            {isUpdate ? <GitCompare size={11} /> : <BookOpen size={11} />}
                            {isRule ? "AGENTS.md 規則" : isUpdate ? "更新現有 Skill" : "新建 SKILL.md"}
                          </span>
                          <span style={{ fontSize: 14, fontWeight: 700 }}>{prop.title}</span>
                        </div>

                        {prop.status === "accepted" && (
                          <span style={{ fontSize: 12, fontWeight: 700, color: "#10b981", display: "inline-flex", alignItems: "center", gap: 4 }}>
                            <CheckCircle2 size={14} /> 已批准並寫入
                          </span>
                        )}
                        {prop.status === "rejected" && (
                          <span style={{ fontSize: 12, fontWeight: 700, color: "#f87171", display: "inline-flex", alignItems: "center", gap: 4 }}>
                            <XCircle size={14} /> 已拒絕（不再重複提議）
                          </span>
                        )}
                      </div>

                      {/* Rationale */}
                      {prop.rationale && (
                        <div
                          style={{
                            fontSize: 12,
                            color: "var(--text-muted)",
                            background: "var(--bg-secondary)",
                            padding: "8px 10px",
                            borderRadius: 7,
                            lineHeight: 1.5,
                          }}
                        >
                          <strong>提煉理由：</strong> {prop.rationale}
                        </div>
                      )}

                      {/* Name & Scope Controls */}
                      <div style={{ display: "grid", gridTemplateColumns: !isRule ? "1fr 1.4fr" : "1fr", gap: 10 }}>
                        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                          <label style={{ fontSize: 11, fontWeight: 600, color: "var(--text-muted)" }}>
                            {isRule ? "規則標題" : "Skill 名稱 (kebab-case)"}
                          </label>
                          <input
                            type="text"
                            value={isRule ? prop.title : prop.name}
                            disabled={prop.status !== "pending"}
                            onChange={(e) =>
                              updateProposal(
                                prop.id,
                                isRule ? { title: e.target.value } : { name: e.target.value }
                              )
                            }
                            style={{
                              padding: "6px 9px",
                              borderRadius: 6,
                              border: "1px solid var(--border-color)",
                              background: "var(--bg-secondary)",
                              color: "var(--text-main)",
                              fontSize: 12,
                              fontFamily: !isRule ? "monospace" : "inherit",
                            }}
                          />
                        </div>

                        {!isRule && (
                          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                            <label style={{ fontSize: 11, fontWeight: 600, color: "var(--text-muted)" }}>
                              套用層級 (Scope) — {isUpdate && prop.existingScope ? `原層級：${prop.existingScope}` : `AI 推薦：${prop.recommendedScope}`}
                            </label>
                            <div style={{ display: "flex", gap: 6 }}>
                              {(
                                [
                                  { value: "workspace", label: "Workspace", icon: Folder },
                                  { value: "user", label: "User", icon: User },
                                  { value: "global", label: "Global", icon: Globe },
                                ] as const
                              ).map(({ value, label, icon: Icon }) => {
                                const active = prop.selectedScope === value;
                                return (
                                  <button
                                    key={value}
                                    type="button"
                                    disabled={prop.status !== "pending"}
                                    onClick={() => updateProposal(prop.id, { selectedScope: value })}
                                    style={{
                                      flex: 1,
                                      padding: "6px 8px",
                                      borderRadius: 6,
                                      fontSize: 11,
                                      fontWeight: 600,
                                      cursor: prop.status === "pending" ? "pointer" : "default",
                                      display: "inline-flex",
                                      alignItems: "center",
                                      justifyContent: "center",
                                      gap: 4,
                                      border: active ? "1px solid #a855f7" : "1px solid var(--border-color)",
                                      background: active ? "rgba(168, 85, 247, 0.16)" : "var(--bg-secondary)",
                                      color: active ? "#c084fc" : "var(--text-muted)",
                                    }}
                                  >
                                    <Icon size={12} />
                                    {label}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Triggers Tag Chips (for Skill & Update Skill) */}
                      {!isRule && (
                        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                          <label style={{ fontSize: 11, fontWeight: 600, color: "var(--text-muted)", display: "inline-flex", alignItems: "center", gap: 5 }}>
                            <Tag size={11} /> 觸發關鍵字 (Triggers — 自動同步至 YAML)
                          </label>
                          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
                            {prop.triggers.map((t) => (
                              <span
                                key={t}
                                style={{
                                  fontSize: 11,
                                  padding: "3px 8px",
                                  borderRadius: 999,
                                  background: "rgba(168, 85, 247, 0.14)",
                                  border: "1px solid rgba(168, 85, 247, 0.35)",
                                  color: "#c084fc",
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: 5,
                                }}
                              >
                                {t}
                                {prop.status === "pending" && (
                                  <button
                                    type="button"
                                    onClick={() => handleRemoveTrigger(prop, t)}
                                    style={{
                                      background: "transparent",
                                      border: "none",
                                      color: "inherit",
                                      cursor: "pointer",
                                      padding: 0,
                                      display: "inline-flex",
                                    }}
                                    title="移除此觸發詞"
                                  >
                                    <X size={11} />
                                  </button>
                                )}
                              </span>
                            ))}
                            {prop.status === "pending" && (
                              <div style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                                <input
                                  type="text"
                                  value={prop.newTriggerInput}
                                  onChange={(e) => updateProposal(prop.id, { newTriggerInput: e.target.value })}
                                  onKeyDown={(e) => {
                                    if (e.key === "Enter") {
                                      e.preventDefault();
                                      handleAddTrigger(prop);
                                    }
                                  }}
                                  placeholder="+ 新增觸發詞 (Enter)"
                                  style={{
                                    width: 150,
                                    padding: "3px 8px",
                                    borderRadius: 999,
                                    border: "1px dashed var(--border-color)",
                                    background: "var(--bg-secondary)",
                                    color: "var(--text-main)",
                                    fontSize: 11,
                                    outline: "none",
                                  }}
                                />
                                {prop.newTriggerInput.trim() && (
                                  <button
                                    type="button"
                                    onClick={() => handleAddTrigger(prop)}
                                    style={{
                                      padding: "3px 6px",
                                      borderRadius: 999,
                                      border: "1px solid #a855f7",
                                      background: "rgba(168, 85, 247, 0.15)",
                                      color: "#c084fc",
                                      cursor: "pointer",
                                      display: "inline-flex",
                                      alignItems: "center",
                                    }}
                                  >
                                    <Plus size={11} />
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                      )}

                      {/* Content Header with Edit / Preview / Diff Switch */}
                      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
                          <label style={{ fontSize: 11, fontWeight: 600, color: "var(--text-muted)" }}>
                            {isRule ? "規則內容（將附加至 AGENTS.md）" : "SKILL.md 內容"}
                          </label>
                          <div style={{ display: "inline-flex", gap: 4 }}>
                            <button
                              type="button"
                              onClick={() => updateProposal(prop.id, { viewMode: "edit" })}
                              style={{
                                padding: "3px 9px",
                                borderRadius: 6,
                                fontSize: 11,
                                fontWeight: 600,
                                cursor: "pointer",
                                display: "inline-flex",
                                alignItems: "center",
                                gap: 4,
                                border: prop.viewMode === "edit" ? "1px solid #a855f7" : "1px solid var(--border-color)",
                                background: prop.viewMode === "edit" ? "rgba(168, 85, 247, 0.15)" : "var(--bg-secondary)",
                                color: prop.viewMode === "edit" ? "#c084fc" : "var(--text-muted)",
                              }}
                            >
                              <Edit3 size={11} /> 編輯
                            </button>
                            <button
                              type="button"
                              onClick={() => updateProposal(prop.id, { viewMode: "preview" })}
                              style={{
                                padding: "3px 9px",
                                borderRadius: 6,
                                fontSize: 11,
                                fontWeight: 600,
                                cursor: "pointer",
                                display: "inline-flex",
                                alignItems: "center",
                                gap: 4,
                                border: prop.viewMode === "preview" ? "1px solid #3b82f6" : "1px solid var(--border-color)",
                                background: prop.viewMode === "preview" ? "rgba(59, 130, 246, 0.15)" : "var(--bg-secondary)",
                                color: prop.viewMode === "preview" ? "#60a5fa" : "var(--text-muted)",
                              }}
                            >
                              <Eye size={11} /> 預覽
                            </button>
                            {prop.existingContent && (
                              <button
                                type="button"
                                onClick={() => updateProposal(prop.id, { viewMode: "diff" })}
                                style={{
                                  padding: "3px 9px",
                                  borderRadius: 6,
                                  fontSize: 11,
                                  fontWeight: 600,
                                  cursor: "pointer",
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: 4,
                                  border: prop.viewMode === "diff" ? "1px solid #06b6d4" : "1px solid var(--border-color)",
                                  background: prop.viewMode === "diff" ? "rgba(6, 182, 212, 0.15)" : "var(--bg-secondary)",
                                  color: prop.viewMode === "diff" ? "#22d3ee" : "var(--text-muted)",
                                }}
                              >
                                <GitCompare size={11} /> 差異對比 (Diff)
                              </button>
                            )}
                          </div>
                        </div>

                        {prop.viewMode === "edit" && (
                          <textarea
                            value={prop.content}
                            disabled={prop.status !== "pending"}
                            onChange={(e) => updateProposal(prop.id, { content: e.target.value })}
                            rows={isRule ? 5 : 12}
                            style={{
                              width: "100%",
                              padding: 10,
                              borderRadius: 7,
                              border: "1px solid var(--border-color)",
                              background: "var(--bg-secondary)",
                              color: "var(--text-main)",
                              fontSize: 12,
                              fontFamily: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
                              lineHeight: 1.5,
                              resize: "vertical",
                            }}
                          />
                        )}

                        {prop.viewMode === "preview" && (
                          <div
                            style={{
                              padding: 14,
                              borderRadius: 7,
                              border: "1px solid var(--border-color)",
                              background: "var(--bg-secondary)",
                              maxHeight: 340,
                              overflowY: "auto",
                              fontSize: 12.5,
                            }}
                          >
                            <MarkdownRenderer content={prop.content} disableDiagrams />
                          </div>
                        )}

                        {prop.viewMode === "diff" && prop.existingContent && (
                          <div
                            style={{
                              borderRadius: 7,
                              border: "1px solid var(--border-color)",
                              background: "var(--bg-secondary)",
                              maxHeight: 340,
                              overflowY: "auto",
                              fontFamily: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
                              fontSize: 11.5,
                              lineHeight: 1.55,
                            }}
                          >
                            {diffLines.map((line, idx) => (
                              <div
                                key={idx}
                                style={{
                                  padding: "1px 10px",
                                  whiteSpace: "pre-wrap",
                                  wordBreak: "break-word",
                                  background:
                                    line.type === "added"
                                      ? "rgba(16, 185, 129, 0.16)"
                                      : line.type === "removed"
                                      ? "rgba(239, 68, 68, 0.16)"
                                      : "transparent",
                                  color:
                                    line.type === "added"
                                      ? "#34d399"
                                      : line.type === "removed"
                                      ? "#f87171"
                                      : "var(--text-muted)",
                                }}
                              >
                                <span style={{ display: "inline-block", width: 16, userSelect: "none", opacity: 0.75 }}>
                                  {line.type === "added" ? "+" : line.type === "removed" ? "-" : " "}
                                </span>
                                {line.text || " "}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* Saved Path or Error */}
                      {prop.savedPath && (
                        <div style={{ fontSize: 11, color: "#10b981", fontFamily: "monospace" }}>
                          已儲存至：{prop.savedPath}
                        </div>
                      )}
                      {prop.errorMsg && (
                        <div style={{ fontSize: 11, color: "#f87171" }}>錯誤：{prop.errorMsg}</div>
                      )}

                      {/* Action Buttons */}
                      {(prop.status === "pending" || prop.status === "saving") && (
                        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
                          <button
                            onClick={() => handleDecision(prop, "rejected")}
                            disabled={prop.status === "saving"}
                            style={{
                              padding: "7px 14px",
                              borderRadius: 7,
                              border: "1px solid rgba(239, 68, 68, 0.45)",
                              background: "rgba(239, 68, 68, 0.1)",
                              color: "#f87171",
                              fontSize: 12,
                              fontWeight: 600,
                              cursor: "pointer",
                              display: "inline-flex",
                              alignItems: "center",
                              gap: 5,
                            }}
                          >
                            <XCircle size={14} />
                            拒絕（不再提議）
                          </button>

                          <button
                            onClick={() => handleDecision(prop, "accepted")}
                            disabled={prop.status === "saving"}
                            style={{
                              padding: "7px 16px",
                              borderRadius: 7,
                              border: "none",
                              background: isUpdate ? "#0891b2" : "#10b981",
                              color: "#ffffff",
                              fontSize: 12,
                              fontWeight: 700,
                              cursor: "pointer",
                              display: "inline-flex",
                              alignItems: "center",
                              gap: 5,
                            }}
                          >
                            {prop.status === "saving" ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
                            {isUpdate ? "批准並更新 Skill" : "批准並加入"}
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
            </>
          ) : (
            /* History Tab */
            <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
                  Workspace：<strong>{currentWorkspace}</strong>
                  {history.lastReviewedAt && ` ・ 上次審查：${new Date(history.lastReviewedAt).toLocaleString()}`}
                </div>
                <button
                  onClick={loadHistory}
                  disabled={isLoadingHistory}
                  style={{
                    padding: "4px 10px",
                    borderRadius: 6,
                    border: "1px solid var(--border-color)",
                    background: "var(--bg-card)",
                    color: "var(--text-muted)",
                    fontSize: 11,
                    cursor: "pointer",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 4,
                  }}
                >
                  <RefreshCw size={11} /> 重新整理
                </button>
              </div>

              {/* Accepted List */}
              <div>
                <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 8, color: "#34d399" }}>
                  ✅ 已批准 ({history.accepted.length})
                </div>
                {history.accepted.length === 0 ? (
                  <div style={{ fontSize: 12, color: "var(--text-muted)", padding: 12, borderRadius: 8, background: "var(--bg-card)" }}>
                    尚無已批准的紀錄。
                  </div>
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                    {history.accepted.map((item) => {
                      const badge = scopeBadgeStyle(item.scope);
                      return (
                        <div
                          key={`${item.id}-${item.timestamp}`}
                          style={{
                            padding: "8px 12px",
                            borderRadius: 8,
                            background: "var(--bg-card)",
                            border: "1px solid var(--border-color)",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                            gap: 8,
                            fontSize: 12,
                          }}
                        >
                          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                            <strong style={{ fontFamily: "monospace" }}>{item.name}</strong>
                            <span style={{ color: "var(--text-muted)" }}>{item.title}</span>
                            {item.kind === "rule" ? (
                              <span style={{ fontSize: 10, padding: "1px 6px", borderRadius: 6, background: "rgba(245, 158, 11, 0.15)", color: "#fbbf24" }}>
                                AGENTS.md
                              </span>
                            ) : (
                              <>
                                <span style={{ fontSize: 10, padding: "1px 6px", borderRadius: 6, background: badge.bg, color: badge.color }}>
                                  {badge.label}
                                </span>
                                {item.kind === "update_skill" && (
                                  <span style={{ fontSize: 10, padding: "1px 6px", borderRadius: 6, background: "rgba(6, 182, 212, 0.15)", color: "#22d3ee" }}>
                                    更新
                                  </span>
                                )}
                              </>
                            )}
                          </div>
                          <span style={{ fontSize: 11, color: "var(--text-muted)", whiteSpace: "nowrap" }}>
                            {new Date(item.timestamp).toLocaleDateString()}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Rejected List (Last 20) */}
              <div>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
                  <div style={{ fontSize: 13, fontWeight: 700, color: "#f87171" }}>
                    ❌ 已拒絕 — 不再重複提議 ({history.rejected.length}/20)
                  </div>
                  {history.rejected.length > 0 && (
                    <button
                      onClick={() => handleClearRejected()}
                      style={{
                        padding: "3px 8px",
                        borderRadius: 6,
                        border: "1px solid rgba(239, 68, 68, 0.35)",
                        background: "transparent",
                        color: "#f87171",
                        fontSize: 11,
                        cursor: "pointer",
                      }}
                    >
                      清空全部拒絕紀錄
                    </button>
                  )}
                </div>
                {history.rejected.length === 0 ? (
                  <div style={{ fontSize: 12, color: "var(--text-muted)", padding: 12, borderRadius: 8, background: "var(--bg-card)" }}>
                    尚無拒絕紀錄。
                  </div>
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                    {history.rejected.map((item) => (
                      <div
                        key={`${item.id}-${item.timestamp}`}
                        style={{
                          padding: "8px 12px",
                          borderRadius: 8,
                          background: "var(--bg-card)",
                          border: "1px solid var(--border-color)",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: 8,
                          fontSize: 12,
                        }}
                      >
                        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                          <strong style={{ fontFamily: "monospace" }}>{item.name}</strong>
                          <span style={{ color: "var(--text-muted)" }}>{item.title}</span>
                        </div>
                        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                          <span style={{ fontSize: 11, color: "var(--text-muted)" }}>
                            {new Date(item.timestamp).toLocaleDateString()}
                          </span>
                          <button
                            onClick={() => handleClearRejected(item.id)}
                            title="移除此拒絕紀錄（允許未來重新提議）"
                            style={{
                              background: "transparent",
                              border: "none",
                              color: "var(--text-muted)",
                              cursor: "pointer",
                              padding: 2,
                            }}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
