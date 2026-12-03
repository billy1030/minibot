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
} from "lucide-react";

export type SkillScope = "workspace" | "user" | "global";
export type ProposalKind = "skill" | "rule";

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
  status: "pending" | "saving" | "accepted" | "rejected";
  savedPath?: string;
  errorMsg?: string;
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
      const data = await res.json();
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
          messages: mode === "current" ? simplifiedMessages : [],
          userHint: userHint.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "技能提煉失敗，請檢查模型連線狀態。");
      }

      setSummary(data.summary || "");
      setHasExtracted(true);
      if (data.history) setHistory(data.history);

      const list: EditableProposal[] = (data.proposals || []).map((p: SkillProposal) => ({
        ...p,
        selectedScope: p.recommendedScope || "workspace",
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
      const data = await res.json();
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
      const data = await res.json();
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
          width: "min(860px, 95vw)",
          maxHeight: "90vh",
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
                從對話提煉可重用 Skill 或 AGENTS.md 規則 — 需經由你審批才會寫入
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
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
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
                  placeholder="（可選）指定你想提煉的重點，例如：把剛剛的流程整理成 Global Skill..."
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
                  <AlertCircle size={15} />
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

              {/* Empty state when no value found */}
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
                proposals.map((prop) => (
                  <div
                    key={prop.id}
                    style={{
                      background: "var(--bg-card)",
                      border:
                        prop.status === "accepted"
                          ? "1px solid #10b981"
                          : prop.status === "rejected"
                          ? "1px solid rgba(239, 68, 68, 0.4)"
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
                      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <span
                          style={{
                            fontSize: 10,
                            fontWeight: 700,
                            padding: "2px 8px",
                            borderRadius: 999,
                            background: prop.kind === "rule" ? "rgba(245, 158, 11, 0.18)" : "rgba(168, 85, 247, 0.18)",
                            color: prop.kind === "rule" ? "#fbbf24" : "#c084fc",
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 4,
                          }}
                        >
                          <BookOpen size={11} />
                          {prop.kind === "rule" ? "AGENTS.md 規則" : "SKILL.md 技能"}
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
                    <div style={{ display: "grid", gridTemplateColumns: prop.kind === "skill" ? "1fr 1.4fr" : "1fr", gap: 10 }}>
                      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                        <label style={{ fontSize: 11, fontWeight: 600, color: "var(--text-muted)" }}>
                          {prop.kind === "rule" ? "規則標題" : "Skill 名稱 (kebab-case)"}
                        </label>
                        <input
                          type="text"
                          value={prop.kind === "rule" ? prop.title : prop.name}
                          disabled={prop.status !== "pending"}
                          onChange={(e) =>
                            updateProposal(
                              prop.id,
                              prop.kind === "rule" ? { title: e.target.value } : { name: e.target.value }
                            )
                          }
                          style={{
                            padding: "6px 9px",
                            borderRadius: 6,
                            border: "1px solid var(--border-color)",
                            background: "var(--bg-secondary)",
                            color: "var(--text-main)",
                            fontSize: 12,
                            fontFamily: prop.kind === "skill" ? "monospace" : "inherit",
                          }}
                        />
                      </div>

                      {prop.kind === "skill" && (
                        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                          <label style={{ fontSize: 11, fontWeight: 600, color: "var(--text-muted)" }}>
                            套用層級 (Scope) — AI 推薦：<strong>{prop.recommendedScope}</strong>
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

                    {/* Editable Content */}
                    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                      <label style={{ fontSize: 11, fontWeight: 600, color: "var(--text-muted)" }}>
                        {prop.kind === "rule" ? "規則內容（將附加至 AGENTS.md，可先修改）" : "SKILL.md 內容（可直接修改後批准）"}
                      </label>
                      <textarea
                        value={prop.content}
                        disabled={prop.status !== "pending"}
                        onChange={(e) => updateProposal(prop.id, { content: e.target.value })}
                        rows={prop.kind === "rule" ? 5 : 12}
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
                    {prop.status === "pending" || prop.status === "saving" ? (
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
                            background: "#10b981",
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
                          批准並加入
                        </button>
                      </div>
                    ) : null}
                  </div>
                ))}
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
                            {item.kind === "skill" ? (
                              <span style={{ fontSize: 10, padding: "1px 6px", borderRadius: 6, background: badge.bg, color: badge.color }}>
                                {badge.label}
                              </span>
                            ) : (
                              <span style={{ fontSize: 10, padding: "1px 6px", borderRadius: 6, background: "rgba(245, 158, 11, 0.15)", color: "#fbbf24" }}>
                                AGENTS.md
                              </span>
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
