import React, { useState, useEffect, useMemo } from "react";
import { Wrench, X, RefreshCw, Plus, Trash2, CheckCircle2, AlertCircle, Box, BookOpen, Code, Search, ChevronDown, ChevronRight, ToggleLeft, ToggleRight, Sparkles } from "lucide-react";

export interface ToolItem {
  serverName: string;
  name: string;
  description?: string;
  inputSchema?: any;
  scope?: "system" | "user" | "workspace" | "disabled";
  workspace?: string;
  userNumber?: string;
}

export interface SkillItem {
  name: string;
  description: string;
  scope: "global" | "user" | "workspace";
  workspace?: string;
  dirPath: string;
  filePath: string;
  triggers?: string[];
  disabled?: boolean;
}

interface ToolHubModalProps {
  isOpen: boolean;
  onClose: () => void;
  tools: ToolItem[];
  onRefreshTools: () => Promise<void>;
  onInstallServer: (serverData: {
    name: string;
    command?: string;
    args?: string[];
    url?: string;
    description?: string;
    scope?: "system" | "user" | "workspace";
    workspace?: string;
  }) => Promise<{ success: boolean; error?: string }>;
  onDeleteServer: (serverName: string, scope?: "system" | "user" | "workspace") => Promise<{ success: boolean; error?: string }>;
  currentWorkspace?: string;
  onDeleteSkill?: (skillName: string) => Promise<{ success: boolean; error?: string }>;
  initialTab?: "installed" | "disabled_mcp" | "skills" | "install";
  onSkillsLoaded?: (skills: SkillItem[]) => void;
  onOpenSkillLearn?: () => void;
}

export const ToolHubModal: React.FC<ToolHubModalProps> = ({
  isOpen,
  onClose,
  tools,
  onRefreshTools,
  onInstallServer,
  onDeleteServer,
  currentWorkspace = "default",
  onDeleteSkill,
  initialTab = "installed",
  onSkillsLoaded,
  onOpenSkillLearn,
}) => {
  const [activeTab, setActiveTab] = useState<"installed" | "disabled_mcp" | "skills" | "install">(initialTab);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [message, setMessage] = useState<{ text: string; isError: boolean } | null>(null);

  // Skills state
  const [skills, setSkills] = useState<SkillItem[]>([]);
  const [selectedSkillContent, setSelectedSkillContent] = useState<{ name: string; content: string } | null>(null);
  const [isLoadingSkills, setIsLoadingSkills] = useState<boolean>(false);
  const [isCreatingSkill, setIsCreatingSkill] = useState<boolean>(false);
  const [newSkillName, setNewSkillName] = useState("");
  const [newSkillScope, setNewSkillScope] = useState<"global" | "user" | "workspace">("workspace");
  const [newSkillContent, setNewSkillContent] = useState("");

  // Connect tab: switch between GUI form and Raw JSON paste
  const [connectMode, setConnectMode] = useState<"form" | "json">("form");
  const [rawJsonText, setRawJsonText] = useState("");
  const [rawJsonError, setRawJsonError] = useState<string | null>(null);

  // Search query state for filtering MCP tools and Skills
  const [searchQuery, setSearchQuery] = useState("");

  // Collapsed MCP servers state (keys are serverName: boolean)
  const [collapsedServers, setCollapsedServers] = useState<Record<string, boolean>>({});

  const toggleServerCollapse = (sName: string) => {
    setCollapsedServers((prev) => ({
      ...prev,
      [sName]: !prev[sName],
    }));
  };

  const collapseAllServers = () => {
    const next: Record<string, boolean> = {};
    for (const sName of Object.keys(groupedTools)) {
      next[sName] = true;
    }
    setCollapsedServers(next);
  };

  const expandAllServers = () => {
    setCollapsedServers({});
  };

  // Form states for installing an MCP server
  const [serverName, setServerName] = useState("");
  const [installScope, setInstallScope] = useState<"system" | "user" | "workspace">("workspace");
  const [installType, setInstallType] = useState<"stdio" | "url">("stdio");
  const [command, setCommand] = useState("npx");
  const [argsText, setArgsText] = useState("");
  const [url, setUrl] = useState("");
  const [description, setDescription] = useState("");

  const fetchSkills = async () => {
    setIsLoadingSkills(true);
    try {
      const res = await fetch(`/api/skills?workspace=${encodeURIComponent(currentWorkspace)}`, {
        credentials: "include",
      });
      const data = await res.json();
      if (data.skills) {
        setSkills(data.skills);
        onSkillsLoaded?.(data.skills);
      }
    } catch (e) {
      console.error("Failed to load skills:", e);
    } finally {
      setIsLoadingSkills(false);
    }
  };

  const loadSkillContent = async (skillName: string) => {
    if (selectedSkillContent?.name === skillName) {
      setSelectedSkillContent(null);
      return;
    }
    try {
      const res = await fetch(
        `/api/skills/content?name=${encodeURIComponent(skillName)}&workspace=${encodeURIComponent(currentWorkspace)}`,
        { credentials: "include" }
      );
      const data = await res.json();
      if (data.success && data.content) {
        setSelectedSkillContent({ name: skillName, content: data.content });
      }
    } catch (err: any) {
      alert("Failed to fetch skill content: " + err.message);
    }
  };

  const handleSaveSkill = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSkillName.trim() || !newSkillContent.trim()) {
      setMessage({ text: "Skill name and markdown content are required", isError: true });
      return;
    }
    setIsSubmitting(true);
    try {
      const res = await fetch("/api/skills", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          name: newSkillName.trim(),
          content: newSkillContent.trim(),
          scope: newSkillScope,
          workspace: currentWorkspace,
        }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setMessage({ text: `Skill "${newSkillName}" created successfully!`, isError: false });
        setIsCreatingSkill(false);
        setNewSkillName("");
        setNewSkillContent("");
        await fetchSkills();
      } else {
        setMessage({ text: data.error || "Failed to save skill", isError: true });
      }
    } catch (err: any) {
      setMessage({ text: err.message || "Network error", isError: true });
    } finally {
      setIsSubmitting(false);
    }
  };

  const [configuredServers, setConfiguredServers] = useState<{
    system: Record<string, any>;
    user: Record<string, any>;
    workspace: Record<string, any>;
  }>({ system: {}, user: {}, workspace: {} });

  const fetchConfiguredServers = async () => {
    try {
      const res = await fetch(`/api/mcp/servers?workspace=${encodeURIComponent(currentWorkspace)}`, {
        credentials: "include",
      });
      const data = await res.json();
      if (data?.success && data?.servers) {
        setConfiguredServers(data.servers);
      }
    } catch (e) {
      console.warn("Could not fetch configured servers:", e);
    }
  };

  const fetchCurrentMcpConfig = async () => {
    try {
      const res = await fetch("/api/config", { credentials: "include" });
      const data = await res.json();
      if (data?.mcpServers) {
        setRawJsonText(JSON.stringify(data.mcpServers, null, 2));
      }
    } catch (e) {
      console.warn("Could not fetch current MCP config:", e);
    }
  };

  useEffect(() => {
    if (isOpen) {
      setMessage(null);
      if (initialTab) {
        setActiveTab(initialTab);
      }
      fetchSkills();
      fetchCurrentMcpConfig();
      fetchConfiguredServers();
    }
  }, [isOpen, currentWorkspace, initialTab]);

  // Filter tools based on search query (matches tool name, description, or serverName; supports leading '/')
  const filteredTools = useMemo(() => {
    let q = searchQuery.trim().toLowerCase();
    if (q.startsWith("/")) q = q.slice(1).trim();
    if (!q) return tools;
    return tools.filter(
      (tool) =>
        tool.name.toLowerCase().includes(q) ||
        (tool.description && tool.description.toLowerCase().includes(q)) ||
        (tool.serverName && tool.serverName.toLowerCase().includes(q))
    );
  }, [tools, searchQuery]);

  // Group filtered tools by serverName and include disabled servers
  const groupedTools = useMemo(() => {
    const acc = filteredTools.reduce((res, tool) => {
      const sName = tool.serverName || "built-in";
      if (!res[sName]) res[sName] = [];
      res[sName].push(tool);
      return res;
    }, {} as Record<string, ToolItem[]>);

    let q = searchQuery.trim().toLowerCase();
    if (q.startsWith("/")) q = q.slice(1).trim();

    // Check configured servers for:
    // 1. disabled ones (enabled === false)
    // 2. connecting/active ones that have not returned tools yet (enabled === true but not in acc)
    const allScopes: Array<{ scope: "system" | "user" | "workspace"; map: Record<string, any> }> = [
      { scope: "workspace", map: configuredServers.workspace || {} },
      { scope: "user", map: configuredServers.user || {} },
      { scope: "system", map: configuredServers.system || {} },
    ];

    for (const { scope, map } of allScopes) {
      for (const [sName, def] of Object.entries(map)) {
        if (!acc[sName]) {
          if (!q || sName.toLowerCase().includes(q) || (def?.description && def.description.toLowerCase().includes(q))) {
            if (def && def.enabled === false) {
              acc[sName] = [
                {
                  serverName: sName,
                  name: `(Server Disabled)`,
                  description: def.description || `Configured in ${scope.toUpperCase()} scope but currently deactivated.`,
                  scope: "disabled",
                  workspace: scope === "workspace" ? currentWorkspace : undefined,
                },
              ];
            } else if (def && def.enabled !== false) {
              // Server is enabled but 0 tools returned yet (connecting / initializing)
              acc[sName] = [
                {
                  serverName: sName,
                  name: `(Connecting / 0 tools)`,
                  description: def.description || `Starting up ${scope.toUpperCase()} scope MCP server...`,
                  scope: scope,
                  workspace: scope === "workspace" ? currentWorkspace : undefined,
                },
              ];
            }
          }
        }
      }
    }

    return acc;
  }, [filteredTools, configuredServers, searchQuery, currentWorkspace]);

  // Separate active vs disabled MCP servers
  const { activeGroupedTools, disabledGroupedTools } = useMemo(() => {
    const active: Record<string, ToolItem[]> = {};
    const disabled: Record<string, ToolItem[]> = {};

    for (const [sName, sTools] of Object.entries(groupedTools)) {
      // If server is marked disabled in configuredServers or its first tool has scope "disabled"
      const isConfDisabled =
        configuredServers.workspace?.[sName]?.enabled === false ||
        configuredServers.user?.[sName]?.enabled === false ||
        configuredServers.system?.[sName]?.enabled === false;
      const isToolDisabled = sTools[0]?.scope === "disabled";

      if (isConfDisabled || isToolDisabled) {
        disabled[sName] = sTools;
      } else {
        active[sName] = sTools;
      }
    }
    return { activeGroupedTools: active, disabledGroupedTools: disabled };
  }, [groupedTools, configuredServers]);

  // Filter skills based on search query (matches skill name, description, or triggers; supports leading '/')
  const filteredSkills = useMemo(() => {
    let q = searchQuery.trim().toLowerCase();
    if (q.startsWith("/")) q = q.slice(1).trim();
    if (!q) return skills;
    return skills.filter(
      (skill) =>
        skill.name.toLowerCase().includes(q) ||
        (skill.description && skill.description.toLowerCase().includes(q)) ||
        (skill.triggers && skill.triggers.some((t) => t.toLowerCase().includes(q)))
    );
  }, [skills, searchQuery]);

  // Separate active vs disabled skills
  const { activeSkills, disabledSkills } = useMemo(() => {
    const active: SkillItem[] = [];
    const disabled: SkillItem[] = [];
    for (const skill of filteredSkills) {
      if (skill.disabled) {
        disabled.push(skill);
      } else {
        active.push(skill);
      }
    }
    return { activeSkills: active, disabledSkills: disabled };
  }, [filteredSkills]);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    setMessage(null);
    try {
      await Promise.all([onRefreshTools(), fetchSkills(), fetchCurrentMcpConfig(), fetchConfiguredServers()]);
      setMessage({ text: "Tools and Skills refreshed successfully!", isError: false });
    } catch (err: any) {
      setMessage({ text: err.message || "Failed to refresh", isError: true });
    } finally {
      setIsRefreshing(false);
    }
  };

  const handleInstall = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!serverName.trim()) {
      setMessage({ text: "Server name is required", isError: true });
      return;
    }

    setIsSubmitting(true);
    setMessage(null);

    const parsedArgs = argsText.trim()
      ? argsText.split("\n").map((s) => s.trim()).filter(Boolean)
      : [];

    const res = await onInstallServer({
      name: serverName.trim(),
      command: installType === "stdio" ? command.trim() : undefined,
      args: installType === "stdio" ? parsedArgs : undefined,
      url: installType === "url" ? url.trim() : undefined,
      description: description.trim() || undefined,
      scope: installScope,
      workspace: currentWorkspace,
    });

    setIsSubmitting(false);
    if (res.success) {
      setMessage({ text: `Server "${serverName}" registered successfully!`, isError: false });
      setServerName("");
      setArgsText("");
      setUrl("");
      setDescription("");
      await onRefreshTools();
      setActiveTab("installed");
    } else {
      setMessage({ text: res.error || "Installation failed", isError: true });
    }
  };

  const handleInstallJson = async (e: React.FormEvent) => {
    e.preventDefault();
    setRawJsonError(null);
    let parsed: Record<string, any>;
    try {
      parsed = JSON.parse(rawJsonText);
    } catch (err: any) {
      setRawJsonError("Invalid JSON: " + err.message);
      return;
    }

    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      setRawJsonError("JSON must be an object with server definitions, e.g. {\"my-server\": { \"command\": \"node\", \"args\": [...] }}");
      return;
    }

    const entries = Object.entries(parsed);
    if (entries.length === 0) {
      setRawJsonError("Please provide at least one server definition in the JSON object.");
      return;
    }

    setIsSubmitting(true);
    setMessage(null);
    let successCount = 0;
    const errors: string[] = [];

    for (const [name, def] of entries) {
      const serverDef = def as any;
      const res = await onInstallServer({
        name,
        command: serverDef.command,
        args: Array.isArray(serverDef.args) ? serverDef.args : undefined,
        url: serverDef.url,
        description: serverDef.description,
      });
      if (res.success) {
        successCount++;
      } else {
        errors.push(`${name}: ${res.error || "Failed"}`);
      }
    }

    setIsSubmitting(false);
    if (errors.length === 0) {
      setMessage({ text: `Successfully registered ${successCount} server(s) via JSON!`, isError: false });
      await Promise.all([onRefreshTools(), fetchCurrentMcpConfig()]);
      setActiveTab("installed");
    } else {
      setMessage({
        text: `Registered ${successCount} server(s). Failed (${errors.length}): ${errors.join("; ")}`,
        isError: successCount === 0,
      });
      await Promise.all([onRefreshTools(), fetchCurrentMcpConfig()]);
    }
  };

  const handleChangeScope = async (serverName: string, fromScope: string, toScope: string) => {
    if (fromScope === toScope) return;
    setIsSubmitting(true);
    setMessage(null);
    try {
      const res = await fetch("/api/mcp/servers/change-scope", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          serverName,
          fromScope,
          toScope,
          workspace: currentWorkspace,
        }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setMessage({
          text: `Moved "${serverName}" from ${fromScope.toUpperCase()} to ${toScope.toUpperCase()} successfully!`,
          isError: false,
        });
        await Promise.all([onRefreshTools(), fetchCurrentMcpConfig(), fetchConfiguredServers()]);
      } else {
        setMessage({ text: data.error || "Failed to change scope", isError: true });
      }
    } catch (err: any) {
      setMessage({ text: err.message || "Network error", isError: true });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDelete = async (sName: string, scope?: "system" | "user" | "workspace") => {
    if (confirm(`Are you sure you want to unregister server "${sName}"?`)) {
      const res = await onDeleteServer(sName, scope);
      if (res.success) {
        await onRefreshTools();
      } else {
        alert(res.error || "Failed to remove server");
      }
    }
  };

  const handleDeleteSkillItem = async (skillName: string) => {
    if (!confirm(`Are you sure you want to delete skill "${skillName}"?`)) return;
    try {
      if (onDeleteSkill) {
        const res = await onDeleteSkill(skillName);
        if (!res.success) {
          alert(res.error || "Failed to delete skill");
          return;
        }
      } else {
        const res = await fetch(`/api/skills/${encodeURIComponent(skillName)}?workspace=${encodeURIComponent(currentWorkspace)}`, {
          method: "DELETE",
          credentials: "include",
        });
        const data = await res.json();
        if (!data.success) {
          alert(data.error || "Failed to delete skill");
          return;
        }
      }
      if (selectedSkillContent?.name === skillName) {
        setSelectedSkillContent(null);
      }
      await fetchSkills();
    } catch (err: any) {
      alert("Error deleting skill: " + err.message);
    }
  };

  const handleToggleSkill = async (skillName: string, currentlyDisabled: boolean) => {
    try {
      const nextEnabled = currentlyDisabled; // If currently disabled, enable it
      const res = await fetch("/api/skills/toggle", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          name: skillName,
          enabled: nextEnabled,
          workspace: currentWorkspace,
        }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setMessage({
          text: `Skill "${skillName}" ${nextEnabled ? "activated" : "deactivated"} successfully!`,
          isError: false,
        });
        await fetchSkills();
      } else {
        setMessage({ text: data.error || "Failed to toggle skill state", isError: true });
      }
    } catch (err: any) {
      setMessage({ text: err.message || "Network error", isError: true });
    }
  };

  const handleChangeSkillScope = async (skillName: string, targetScope: "global" | "user" | "workspace") => {
    try {
      const res = await fetch("/api/skills/scope", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          name: skillName,
          targetScope,
          workspace: currentWorkspace,
        }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setMessage({
          text: `Skill "${skillName}" scope changed to ${targetScope.toUpperCase()}!`,
          isError: false,
        });
        await fetchSkills();
      } else {
        alert(data.error || "Failed to change skill scope");
      }
    } catch (err: any) {
      alert("Error changing skill scope: " + err.message);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      style={{
        position: "fixed",
        top: 0,
        left: 0,
        width: "100vw",
        height: "100vh",
        backgroundColor: "rgba(0, 0, 0, 0.65)",
        backdropFilter: "blur(4px)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 9999,
        padding: 20,
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        style={{
          width: "min(1240px, 94vw)",
          maxWidth: "min(1240px, 94vw)",
          minWidth: "min(1240px, 94vw)",
          height: "min(860px, 88vh)",
          maxHeight: "min(860px, 88vh)",
          minHeight: "min(860px, 88vh)",
          backgroundColor: "var(--bg-secondary, #ffffff)",
          color: "var(--text-main, #0f172a)",
          borderRadius: 14,
          border: "1px solid var(--border-color, #cbd5e1)",
          boxShadow: "0 25px 50px -12px rgba(0, 0, 0, 0.25)",
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: "16px 24px",
            borderBottom: "1px solid var(--border-color, #e2e8f0)",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            background: "var(--bg-card, #f8fafc)",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <div
              style={{
                width: 34,
                height: 34,
                borderRadius: 8,
                background: "linear-gradient(135deg, var(--accent, #0284c7), #0369a1)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Wrench size={18} color="#fff" />
            </div>
            <div>
              <div style={{ fontSize: 16, fontWeight: 700, display: "flex", alignItems: "center", gap: 8 }}>
                Agentic Tools & Skills Hub
                <span
                  style={{
                    fontSize: 11,
                    background: "rgba(2, 132, 199, 0.15)",
                    color: "var(--accent, #0284c7)",
                    padding: "2px 8px",
                    borderRadius: 999,
                    fontWeight: 700,
                  }}
                >
                  {tools.length} Tools Active • {activeSkills.length} Active / {disabledSkills.length} Disabled Skills
                </span>
              </div>
              <div style={{ fontSize: 11, color: "var(--text-muted, #64748b)", marginTop: 2 }}>
                Dual-Scope MCP Hot-Reloading & Persistent Agent Skills (Workspace: <code>{currentWorkspace}</code>)
              </div>
            </div>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <button
              onClick={handleRefresh}
              disabled={isRefreshing}
              title="Refresh tools and skills"
              style={{
                background: "transparent",
                border: "1px solid var(--border-color, #e2e8f0)",
                color: "var(--text-main)",
                borderRadius: 7,
                padding: "6px 12px",
                fontSize: 12,
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                gap: 6,
              }}
            >
              <RefreshCw size={13} className={isRefreshing ? "spin" : ""} />
              Refresh
            </button>
            <button
              onClick={onClose}
              style={{
                background: "none",
                border: "none",
                color: "var(--text-muted, #64748b)",
                cursor: "pointer",
                padding: 4,
              }}
            >
              <X size={20} />
            </button>
          </div>
        </div>

        {/* Tab switcher & Search Bar */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "4px 24px 0 24px",
            borderBottom: "1px solid var(--border-color, #e2e8f0)",
            background: "var(--bg-secondary, #ffffff)",
            gap: 12,
          }}
        >
          <div style={{ display: "flex", gap: 8 }}>
            <button
              onClick={() => setActiveTab("installed")}
              style={{
                background: "none",
                border: "none",
                borderBottom: activeTab === "installed" ? "2px solid #16a34a" : "2px solid transparent",
                color: activeTab === "installed" ? "#16a34a" : "var(--text-muted, #64748b)",
                padding: "10px 14px",
                fontSize: 13,
                fontWeight: 700,
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                gap: 6,
              }}
            >
              <span style={{ display: "inline-block", width: 8, height: 8, borderRadius: "50%", background: "#22c55e" }} />
              Active MCP ({Object.keys(activeGroupedTools).length})
            </button>
            <button
              onClick={() => setActiveTab("disabled_mcp")}
              style={{
                background: "none",
                border: "none",
                borderBottom: activeTab === "disabled_mcp" ? "2px solid #ef4444" : "2px solid transparent",
                color: activeTab === "disabled_mcp" ? "#ef4444" : "var(--text-muted, #64748b)",
                padding: "10px 14px",
                fontSize: 13,
                fontWeight: 700,
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                gap: 6,
              }}
            >
              <span style={{ display: "inline-block", width: 8, height: 8, borderRadius: "50%", background: "#ef4444" }} />
              Disabled MCP ({Object.keys(disabledGroupedTools).length})
            </button>
            <button
              onClick={() => setActiveTab("skills")}
              style={{
                background: "none",
                border: "none",
                borderBottom: activeTab === "skills" ? "2px solid var(--accent, #0284c7)" : "2px solid transparent",
                color: activeTab === "skills" ? "var(--accent, #0284c7)" : "var(--text-muted, #64748b)",
                padding: "10px 14px",
                fontSize: 13,
                fontWeight: 700,
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                gap: 6,
              }}
            >
              <BookOpen size={15} /> Skills Library ({filteredSkills.length})
            </button>
            <button
              onClick={() => setActiveTab("install")}
              style={{
                background: "none",
                border: "none",
                borderBottom: activeTab === "install" ? "2px solid var(--accent, #0284c7)" : "2px solid transparent",
                color: activeTab === "install" ? "var(--accent, #0284c7)" : "var(--text-muted, #64748b)",
                padding: "10px 14px",
                fontSize: 13,
                fontWeight: 700,
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                gap: 6,
              }}
            >
              <Plus size={15} /> Connect MCP Server
            </button>
          </div>

          {/* 🔍 Search Bar for MCP Tools & Skills */}
          {activeTab !== "install" && (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                background: "var(--bg-card, #f8fafc)",
                border: "1px solid var(--border-color, #cbd5e1)",
                borderRadius: 8,
                padding: "5px 10px",
                width: "min(320px, 35vw)",
                marginBottom: 4,
              }}
            >
              <Search size={14} color="var(--text-muted, #64748b)" />
              <input
                type="text"
                placeholder={activeTab === "skills" ? "Search skills or triggers..." : "Search MCP servers or tools..."}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                style={{
                  border: "none",
                  outline: "none",
                  background: "transparent",
                  fontSize: 12.5,
                  color: "var(--text-main, #0f172a)",
                  width: "100%",
                }}
              />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery("")}
                  title="Clear search"
                  style={{
                    background: "none",
                    border: "none",
                    padding: 0,
                    cursor: "pointer",
                    color: "var(--text-muted, #64748b)",
                    display: "flex",
                    alignItems: "center",
                  }}
                >
                  <X size={13} />
                </button>
              )}
            </div>
          )}
        </div>

        {/* Notification / Feedback Bar */}
        {message && (
          <div
            style={{
              margin: "12px 20px 0 20px",
              padding: "10px 14px",
              borderRadius: 8,
              fontSize: 12.5,
              display: "flex",
              alignItems: "center",
              gap: 8,
              background: message.isError ? "rgba(239, 68, 68, 0.15)" : "rgba(34, 197, 94, 0.15)",
              color: message.isError ? "#f87171" : "#4ade80",
              border: `1px solid ${message.isError ? "rgba(239, 68, 68, 0.3)" : "rgba(34, 197, 94, 0.3)"}`,
            }}
          >
            {message.isError ? <AlertCircle size={16} /> : <CheckCircle2 size={16} />}
            {message.text}
          </div>
        )}

        {/* Modal Body */}
        <div style={{ padding: 20, overflowY: "auto", flex: 1 }}>
          {/* Active MCP Tab */}
          {activeTab === "installed" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              {/* Quick Expand / Collapse All Bar */}
              {Object.keys(activeGroupedTools).length > 0 && (
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    padding: "4px 4px",
                    fontSize: 12,
                    color: "var(--text-muted, #64748b)",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <span style={{ display: "inline-block", width: 8, height: 8, borderRadius: "50%", background: "#22c55e" }} />
                    <span style={{ fontWeight: 600, color: "#16a34a" }}>
                      {Object.keys(activeGroupedTools).length} Active MCP Server{Object.keys(activeGroupedTools).length !== 1 ? "s" : ""}
                    </span>
                    <span>({Object.values(activeGroupedTools).reduce((acc, curr) => acc + curr.length, 0)} Active Tools)</span>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <button
                      onClick={collapseAllServers}
                      style={{
                        background: "var(--bg-card, #f8fafc)",
                        border: "1px solid var(--border-color, #cbd5e1)",
                        borderRadius: 6,
                        padding: "4px 9px",
                        fontSize: 11.5,
                        fontWeight: 600,
                        color: "var(--text-main, #334155)",
                        cursor: "pointer",
                      }}
                    >
                      Collapse All
                    </button>
                    <button
                      onClick={expandAllServers}
                      style={{
                        background: "var(--bg-card, #f8fafc)",
                        border: "1px solid var(--border-color, #cbd5e1)",
                        borderRadius: 6,
                        padding: "4px 9px",
                        fontSize: 11.5,
                        fontWeight: 600,
                        color: "var(--text-main, #334155)",
                        cursor: "pointer",
                      }}
                    >
                      Expand All
                    </button>
                  </div>
                </div>
              )}

              {Object.keys(activeGroupedTools).length === 0 ? (
                <div style={{ textAlign: "center", padding: "40px 0", color: "var(--text-muted)" }}>
                  {searchQuery ? `No active MCP servers matching "${searchQuery}".` : "No active MCP servers mounted."}
                </div>
              ) : (
                Object.entries(activeGroupedTools).map(([sName, sTools]) => {
                  const isCollapsed = Boolean(collapsedServers[sName]);
                  return (
                    <div
                      key={sName}
                      style={{
                        borderRadius: 10,
                        border: "1px solid var(--border-color, #e2e8f0)",
                        background: "var(--bg-secondary, #ffffff)",
                        overflow: "hidden",
                        boxShadow: "0 1px 3px rgba(0,0,0,0.04)",
                      }}
                    >
                    <div
                      onClick={() => toggleServerCollapse(sName)}
                      style={{
                        padding: "12px 18px",
                        background: "var(--bg-card, #f8fafc)",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        borderBottom: isCollapsed ? "none" : "1px solid var(--border-color, #e2e8f0)",
                        cursor: "pointer",
                        userSelect: "none",
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleServerCollapse(sName);
                          }}
                          style={{
                            background: "transparent",
                            border: "none",
                            padding: 2,
                            display: "flex",
                            alignItems: "center",
                            cursor: "pointer",
                            color: "var(--text-muted, #64748b)",
                          }}
                          title={isCollapsed ? "Expand server tools" : "Collapse server tools"}
                        >
                          {isCollapsed ? <ChevronRight size={16} /> : <ChevronDown size={16} />}
                        </button>

                        <Box size={18} color="#1d4ed8" />
                        <span style={{ fontWeight: 700, fontSize: 15, color: "var(--text-main, #0f172a)" }}>{sName}</span>
                        {/* Interactive Scope Dropdown */}
                        {(() => {
                          let resolvedScope: "system" | "user" | "workspace" | "disabled" = "system";
                          if (configuredServers.workspace?.[sName]) {
                            resolvedScope = configuredServers.workspace[sName].enabled === false ? "disabled" : "workspace";
                          } else if (configuredServers.user?.[sName]) {
                            resolvedScope = configuredServers.user[sName].enabled === false ? "disabled" : "user";
                          } else if (configuredServers.system?.[sName]) {
                            resolvedScope = configuredServers.system[sName].enabled === false ? "disabled" : "system";
                          } else if (sTools[0]?.scope) {
                            resolvedScope = sTools[0].scope;
                          }
                          const currentScope = resolvedScope;
                          const isDisabled = currentScope === "disabled";
                          return (
                            <div
                              style={{ display: "inline-flex", alignItems: "center" }}
                              onClick={(e) => e.stopPropagation()}
                            >
                              <select
                                value={currentScope}
                                onChange={(e) => handleChangeScope(sName, currentScope, e.target.value)}
                                title="Change deployment scope or enable/disable this MCP server"
                                style={{
                                  fontSize: 11,
                                  fontWeight: 700,
                                  padding: "3px 8px",
                                  borderRadius: 6,
                                  background:
                                    isDisabled
                                      ? "rgba(100, 116, 139, 0.15)"
                                      : currentScope === "workspace"
                                      ? "rgba(2, 132, 199, 0.12)"
                                      : currentScope === "user"
                                      ? "rgba(124, 58, 237, 0.12)"
                                      : "rgba(22, 163, 74, 0.12)",
                                  color:
                                    isDisabled
                                      ? "#64748b"
                                      : currentScope === "workspace"
                                      ? "#0284c7"
                                      : currentScope === "user"
                                      ? "#7c3aed"
                                      : "#15803d",
                                  border: `1px solid ${
                                    isDisabled
                                      ? "rgba(100, 116, 139, 0.35)"
                                      : currentScope === "workspace"
                                      ? "rgba(2, 132, 199, 0.3)"
                                      : currentScope === "user"
                                      ? "rgba(124, 58, 237, 0.3)"
                                      : "rgba(22, 163, 74, 0.3)"
                                  }`,
                                  outline: "none",
                                  cursor: "pointer",
                                }}
                              >
                                <option value="workspace">📁 Workspace Local ({sTools[0]?.workspace || currentWorkspace})</option>
                                <option value="user">👤 User Global (All Workspaces)</option>
                                <option value="system">🌐 System Global (Instance-wide)</option>
                                <option value="disabled">🚫 Disabled (Deactivated)</option>
                              </select>
                            </div>
                          );
                        })()}
                        <span
                          style={{
                            fontSize: 11,
                            padding: "2px 8px",
                            borderRadius: 6,
                            background: "rgba(34, 197, 94, 0.12)",
                            color: "#16a34a",
                            border: "1px solid rgba(34, 197, 94, 0.25)",
                            fontWeight: 700,
                          }}
                        >
                          {sTools.length} active tools
                        </span>
                      </div>

                      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        {sName !== "web-search" && sName !== "minimax-multimodal" && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDelete(sName);
                            }}
                            title="Unregister this server"
                            style={{
                              background: "transparent",
                              border: "none",
                              color: "#dc2626",
                              cursor: "pointer",
                              padding: 6,
                              borderRadius: 6,
                            }}
                          >
                            <Trash2 size={15} />
                          </button>
                        )}
                      </div>
                    </div>

                    {!isCollapsed && (
                      <div style={{ padding: "14px 18px", display: "flex", flexDirection: "column", gap: 10 }}>
                        {sTools.map((tool) => (
                          <div
                            key={tool.name}
                            style={{
                              display: "flex",
                              flexDirection: "column",
                              gap: 6,
                              padding: "12px 16px",
                              borderRadius: 8,
                              background: "var(--bg-card, #f8fafc)",
                              border: "1px solid var(--border-color, #e2e8f0)",
                              boxShadow: "0 1px 2px rgba(0,0,0,0.03)",
                            }}
                          >
                            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                              <code
                                style={{
                                  fontSize: 13.5,
                                  color: "#0f172a",
                                  fontWeight: 800,
                                  background: "rgba(2, 132, 199, 0.12)",
                                  padding: "2px 8px",
                                  borderRadius: 5,
                                  border: "1px solid rgba(2, 132, 199, 0.25)",
                                  letterSpacing: "0.2px",
                                }}
                              >
                                {tool.name}
                              </code>
                            </div>
                            {tool.description && (
                              <div
                                style={{
                                  fontSize: 13,
                                  color: "var(--text-main, #1e293b)",
                                  lineHeight: 1.6,
                                  whiteSpace: "pre-wrap",
                                  wordBreak: "break-word",
                                  marginTop: 2,
                                }}
                              >
                                {tool.description}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })
              )}
            </div>
          )}

          {/* Disabled MCP Tab */}
          {activeTab === "disabled_mcp" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  padding: "4px 4px",
                  fontSize: 12,
                  color: "var(--text-muted, #64748b)",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <span style={{ display: "inline-block", width: 8, height: 8, borderRadius: "50%", background: "#ef4444" }} />
                  <span style={{ fontWeight: 600, color: "#dc2626" }}>
                    {Object.keys(disabledGroupedTools).length} Deactivated MCP Server{Object.keys(disabledGroupedTools).length !== 1 ? "s" : ""}
                  </span>
                  <span>(Servers in this list do not consume system resources on boot)</span>
                </div>
              </div>

              {Object.keys(disabledGroupedTools).length === 0 ? (
                <div style={{ textAlign: "center", padding: "40px 0", color: "var(--text-muted)" }}>
                  No deactivated MCP servers. All configured servers are currently active!
                </div>
              ) : (
                Object.entries(disabledGroupedTools).map(([sName, sTools]) => {
                  return (
                    <div
                      key={sName}
                      style={{
                        borderRadius: 10,
                        border: "1px solid rgba(239, 68, 68, 0.25)",
                        background: "var(--bg-secondary, #ffffff)",
                        overflow: "hidden",
                        boxShadow: "0 1px 3px rgba(0,0,0,0.04)",
                      }}
                    >
                      <div
                        style={{
                          padding: "14px 18px",
                          background: "rgba(239, 68, 68, 0.04)",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          borderBottom: "1px solid rgba(239, 68, 68, 0.15)",
                        }}
                      >
                        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                          <Box size={18} color="#94a3b8" />
                          <span style={{ fontWeight: 700, fontSize: 15, color: "#475569" }}>{sName}</span>
                          <span
                            style={{
                              fontSize: 11,
                              padding: "2px 8px",
                              borderRadius: 6,
                              background: "rgba(239, 68, 68, 0.12)",
                              color: "#ef4444",
                              border: "1px solid rgba(239, 68, 68, 0.25)",
                              fontWeight: 700,
                            }}
                          >
                            DISABLED
                          </span>
                          <span style={{ fontSize: 12, color: "#64748b" }}>
                            Reactivate to:
                          </span>
                          <div style={{ display: "inline-flex", alignItems: "center" }}>
                            <select
                              value="disabled"
                              onChange={(e) => handleChangeScope(sName, "disabled", e.target.value)}
                              title="Reactivate this MCP server into a target scope"
                              style={{
                                fontSize: 11.5,
                                fontWeight: 700,
                                padding: "4px 10px",
                                borderRadius: 6,
                                background: "#ffffff",
                                color: "#0284c7",
                                border: "1px solid #0284c7",
                                outline: "none",
                                cursor: "pointer",
                              }}
                            >
                              <option value="disabled" disabled>Select Scope to Activate...</option>
                              <option value="workspace">📁 Workspace Local ({currentWorkspace})</option>
                              <option value="user">👤 User Global (All Workspaces)</option>
                              <option value="system">🌐 System Global (Instance-wide)</option>
                            </select>
                          </div>
                        </div>

                        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                          <button
                            onClick={() => handleDelete(sName)}
                            title="Unregister this server completely"
                            style={{
                              background: "transparent",
                              border: "none",
                              color: "#dc2626",
                              cursor: "pointer",
                              padding: 6,
                              borderRadius: 6,
                            }}
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
                      </div>

                      <div style={{ padding: "14px 18px", color: "var(--text-muted, #64748b)", fontSize: 12.5 }}>
                        {sTools[0]?.description || "Currently disabled in configuration. Does not initialize process or Docker on startup."}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}

          {activeTab === "skills" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span style={{ display: "inline-block", width: 8, height: 8, borderRadius: "50%", background: "#22c55e" }} />
                  <span style={{ fontSize: 13, fontWeight: 700, color: "#16a34a" }}>
                    {activeSkills.length} Active Skills
                  </span>
                  <span style={{ fontSize: 12, color: "var(--text-muted, #64748b)" }}>
                    • {disabledSkills.length} Deactivated Skills • Injected dynamically when relevant user prompts match
                  </span>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  {onOpenSkillLearn && (
                    <button
                      onClick={() => {
                        onClose();
                        onOpenSkillLearn();
                      }}
                      title="從對話內容自動提煉可重用 Skill（需人手審批）"
                      style={{
                        padding: "6px 12px",
                        borderRadius: 6,
                        border: "none",
                        background: "linear-gradient(135deg, #9333ea, #6366f1)",
                        color: "#fff",
                        fontSize: 12,
                        fontWeight: 600,
                        cursor: "pointer",
                        display: "flex",
                        alignItems: "center",
                        gap: 6,
                      }}
                    >
                      <Sparkles size={13} /> 從對話提煉
                    </button>
                  )}
                  <button
                    onClick={() => setIsCreatingSkill(!isCreatingSkill)}
                    style={{
                      padding: "6px 12px",
                      borderRadius: 6,
                      border: "none",
                      background: "var(--accent, #2563eb)",
                      color: "#fff",
                      fontSize: 12,
                      fontWeight: 600,
                      cursor: "pointer",
                      display: "flex",
                      alignItems: "center",
                      gap: 6,
                    }}
                  >
                    <Plus size={13} /> {isCreatingSkill ? "Cancel" : "Add New Skill"}
                  </button>
                </div>
              </div>

              {isCreatingSkill && (
                <form
                  onSubmit={handleSaveSkill}
                  style={{
                    padding: 18,
                    borderRadius: 10,
                    background: "#fff1f2",
                    border: "1px solid #fecdd3",
                    boxShadow: "0 2px 6px rgba(244, 63, 94, 0.06)",
                    display: "flex",
                    flexDirection: "column",
                    gap: 14,
                  }}
                >
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
                    <div>
                      <label style={{ display: "block", fontSize: 13, fontWeight: 700, color: "#881337", marginBottom: 6 }}>
                        Skill Name:
                      </label>
                      <input
                        type="text"
                        placeholder="e.g. data-analyst, code-reviewer"
                        value={newSkillName}
                        onChange={(e) => setNewSkillName(e.target.value)}
                        style={{
                          width: "100%",
                          padding: "9px 12px",
                          borderRadius: 7,
                          border: "1px solid #fda4af",
                          background: "#ffffff",
                          color: "#0f172a",
                          fontSize: 13,
                          outline: "none",
                        }}
                        required
                      />
                    </div>
                    <div>
                      <label style={{ display: "block", fontSize: 13, fontWeight: 700, color: "#881337", marginBottom: 6 }}>
                        Scope:
                      </label>
                      <select
                        value={newSkillScope}
                        onChange={(e) => setNewSkillScope(e.target.value as any)}
                        style={{
                          width: "100%",
                          padding: "9px 12px",
                          borderRadius: 7,
                          border: "1px solid #fda4af",
                          background: "#ffffff",
                          color: "#0f172a",
                          fontSize: 13,
                          fontWeight: 600,
                          outline: "none",
                        }}
                      >
                        <option value="workspace">📁 Workspace ({currentWorkspace})</option>
                        <option value="user">👤 User (All My Workspaces)</option>
                        <option value="global">🌍 Global (System Wide)</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label style={{ display: "block", fontSize: 13, fontWeight: 700, color: "#881337", marginBottom: 6 }}>
                      Markdown Recipe / SKILL.md Content:
                    </label>
                    <textarea
                      rows={8}
                      placeholder={`---\nname: my-skill\ndescription: How to accomplish task X\ntriggers: ["analyze", "review"]\n---\n\n## Instructions\nWhen the user asks...`}
                      value={newSkillContent}
                      onChange={(e) => setNewSkillContent(e.target.value)}
                      style={{
                        width: "100%",
                        padding: "10px 12px",
                        borderRadius: 7,
                        border: "1px solid #fda4af",
                        background: "#ffffff",
                        color: "#0f172a",
                        fontSize: 12.5,
                        fontFamily: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
                        outline: "none",
                        lineHeight: 1.5,
                      }}
                      required
                    />
                  </div>

                  <div style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
                    <button
                      type="button"
                      onClick={() => setIsCreatingSkill(false)}
                      style={{
                        padding: "7px 14px",
                        borderRadius: 6,
                        border: "1px solid #fda4af",
                        background: "#ffffff",
                        color: "#881337",
                        fontSize: 12.5,
                        fontWeight: 600,
                        cursor: "pointer",
                      }}
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={isSubmitting}
                      style={{
                        padding: "7px 18px",
                        borderRadius: 6,
                        border: "none",
                        background: "linear-gradient(135deg, #e11d48, #be123c)",
                        color: "#fff",
                        fontSize: 12.5,
                        fontWeight: 700,
                        cursor: "pointer",
                        boxShadow: "0 2px 4px rgba(225, 29, 72, 0.25)",
                      }}
                    >
                      {isSubmitting ? "Saving..." : "Save Skill"}
                    </button>
                  </div>
                </form>
              )}

              {isLoadingSkills ? (
                <div style={{ textAlign: "center", padding: 20, color: "var(--text-muted)" }}>Loading skills...</div>
              ) : skills.length === 0 ? (
                <div style={{ textAlign: "center", padding: 30, color: "var(--text-muted)" }}>No skills discovered.</div>
              ) : filteredSkills.length === 0 ? (
                <div style={{ textAlign: "center", padding: "36px 0", color: "var(--text-muted)" }}>
                  No skills found matching "{searchQuery}".
                </div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
                  {/* Active Skills List */}
                  {filteredSkills.filter((s) => !s.disabled).length > 0 && (
                    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                      <div style={{ fontSize: 13, fontWeight: 700, color: "#16a34a", display: "flex", alignItems: "center", gap: 6 }}>
                        <span style={{ display: "inline-block", width: 6, height: 6, borderRadius: "50%", background: "#22c55e" }} />
                        Active Skills ({filteredSkills.filter((s) => !s.disabled).length})
                      </div>
                      {filteredSkills
                        .filter((s) => !s.disabled)
                        .map((skill) => {
                          const isExpanded = selectedSkillContent?.name === skill.name;
                          return (
                            <div
                              key={skill.name}
                              style={{
                                borderRadius: 10,
                                background: "var(--bg-card, #f8fafc)",
                                border: isExpanded ? "1px solid #16a34a" : "1px solid var(--border-color, #e2e8f0)",
                                boxShadow: "0 1px 3px rgba(0,0,0,0.04)",
                                overflow: "hidden",
                                transition: "border-color 0.2s ease",
                              }}
                            >
                              <div
                                style={{
                                  padding: "16px 20px",
                                  display: "flex",
                                  justifyContent: "space-between",
                                  alignItems: "flex-start",
                                  gap: 16,
                                }}
                              >
                                <div style={{ flex: 1, minWidth: 0 }}>
                                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                                    <span
                                      style={{
                                        fontSize: 14,
                                        fontWeight: 800,
                                        color: "#0f172a",
                                        background: "rgba(2, 132, 199, 0.12)",
                                        padding: "2px 8px",
                                        borderRadius: 5,
                                        border: "1px solid rgba(2, 132, 199, 0.25)",
                                      }}
                                    >
                                      {skill.name}
                                    </span>
                                    <div style={{ display: "inline-flex", alignItems: "center" }} onClick={(e) => e.stopPropagation()}>
                                      <select
                                        value={skill.scope}
                                        onChange={(e) => handleChangeSkillScope(skill.name, e.target.value as any)}
                                        title="Change or revert skill scope"
                                        style={{
                                          fontSize: 11,
                                          fontWeight: 700,
                                          padding: "2px 7px",
                                          borderRadius: 4,
                                          cursor: "pointer",
                                          outline: "none",
                                          background:
                                            skill.scope === "global"
                                              ? "rgba(37, 99, 235, 0.12)"
                                              : skill.scope === "user"
                                              ? "rgba(16, 185, 129, 0.12)"
                                              : "rgba(124, 58, 237, 0.12)",
                                          color:
                                            skill.scope === "global"
                                              ? "#1d4ed8"
                                              : skill.scope === "user"
                                              ? "#059669"
                                              : "#6d28d9",
                                          border: `1px solid ${
                                            skill.scope === "global"
                                              ? "rgba(37, 99, 235, 0.25)"
                                              : skill.scope === "user"
                                              ? "rgba(16, 185, 129, 0.25)"
                                              : "rgba(124, 58, 237, 0.25)"
                                          }`,
                                        }}
                                      >
                                        <option value="workspace">📁 Workspace ({skill.workspace || currentWorkspace})</option>
                                        <option value="user">👤 User Scope</option>
                                        <option value="global">🌍 Global</option>
                                      </select>
                                    </div>
                                  </div>
                                  <div
                                    style={{
                                      fontSize: 13,
                                      color: "var(--text-main, #1e293b)",
                                      marginTop: 8,
                                      lineHeight: 1.6,
                                      whiteSpace: "pre-wrap",
                                      wordBreak: "break-word",
                                    }}
                                  >
                                    {skill.description || "No description provided."}
                                  </div>
                                  {skill.triggers && skill.triggers.length > 0 && (
                                    <div style={{ display: "flex", gap: 6, marginTop: 8, flexWrap: "wrap" }}>
                                      {skill.triggers.map((trig) => (
                                        <span
                                          key={trig}
                                          style={{
                                            fontSize: 11,
                                            fontWeight: 600,
                                            padding: "2px 6px",
                                            borderRadius: 4,
                                            background: "rgba(0,0,0,0.06)",
                                            color: "var(--text-main, #334155)",
                                            border: "1px solid rgba(0,0,0,0.08)",
                                          }}
                                        >
                                          #{trig}
                                        </span>
                                      ))}
                                    </div>
                                  )}
                                </div>

                                <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                                  <button
                                    onClick={() => handleToggleSkill(skill.name, false)}
                                    title="Deactivate this skill for current workspace"
                                    style={{
                                      padding: "7px 12px",
                                      borderRadius: 7,
                                      border: "1px solid #cbd5e1",
                                      background: "#f8fafc",
                                      color: "#64748b",
                                      fontSize: 12,
                                      fontWeight: 600,
                                      cursor: "pointer",
                                      display: "flex",
                                      alignItems: "center",
                                      gap: 5,
                                    }}
                                  >
                                    <ToggleRight size={14} color="#16a34a" /> Deactivate
                                  </button>
                                  <button
                                    onClick={() => loadSkillContent(skill.name)}
                                    style={{
                                      padding: "7px 14px",
                                      borderRadius: 7,
                                      border: isExpanded ? "1px solid #16a34a" : "1px solid var(--border-color, #cbd5e1)",
                                      background: isExpanded ? "rgba(22, 163, 74, 0.12)" : "var(--bg-secondary, #ffffff)",
                                      color: isExpanded ? "#15803d" : "var(--text-main, #0f172a)",
                                      fontSize: 12.5,
                                      fontWeight: 700,
                                      cursor: "pointer",
                                      display: "flex",
                                      alignItems: "center",
                                      gap: 6,
                                      flexShrink: 0,
                                    }}
                                  >
                                    <Code size={14} /> {isExpanded ? "Hide Recipe" : "View Recipe"}
                                  </button>
                                  <button
                                    onClick={() => handleDeleteSkillItem(skill.name)}
                                    title={`Delete skill ${skill.name}`}
                                    style={{
                                      padding: "7px 10px",
                                      borderRadius: 7,
                                      border: "1px solid var(--border-color, #cbd5e1)",
                                      background: "var(--bg-secondary, #ffffff)",
                                      color: "#ef4444",
                                      cursor: "pointer",
                                      display: "flex",
                                      alignItems: "center",
                                      justifyContent: "center",
                                    }}
                                  >
                                    <Trash2 size={14} />
                                  </button>
                                </div>
                              </div>

                              {isExpanded && (
                                <div
                                  style={{
                                    borderTop: "1px solid #bbf7d0",
                                    background: "#f0fdf4",
                                    padding: "16px 20px",
                                  }}
                                >
                                  <div
                                    style={{
                                      display: "flex",
                                      justifyContent: "space-between",
                                      alignItems: "center",
                                      marginBottom: 10,
                                    }}
                                  >
                                    <span style={{ fontWeight: 800, fontSize: 13, color: "#166534" }}>
                                      📄 {selectedSkillContent.name} (SKILL.md Recipe Preview)
                                    </span>
                                    <button
                                      onClick={() => setSelectedSkillContent(null)}
                                      title="Close Recipe"
                                      style={{
                                        background: "transparent",
                                        border: "none",
                                        color: "#166534",
                                        cursor: "pointer",
                                        padding: 4,
                                        borderRadius: 4,
                                      }}
                                    >
                                      <X size={16} />
                                    </button>
                                  </div>
                                  <pre
                                    style={{
                                      fontSize: 12.5,
                                      color: "#09090b",
                                      background: "#ffffff",
                                      border: "1px solid #bbf7d0",
                                      borderRadius: 8,
                                      padding: 14,
                                      maxHeight: 280,
                                      overflowY: "auto",
                                      whiteSpace: "pre-wrap",
                                      fontFamily: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
                                      margin: 0,
                                      lineHeight: 1.6,
                                      boxShadow: "inset 0 1px 2px rgba(0,0,0,0.03)",
                                    }}
                                  >
                                    {selectedSkillContent.content}
                                  </pre>
                                </div>
                              )}
                            </div>
                          );
                        })}
                    </div>
                  )}

                  {/* Deactivated Skills List */}
                  {filteredSkills.filter((s) => s.disabled).length > 0 && (
                    <div style={{ display: "flex", flexDirection: "column", gap: 12, marginTop: 10 }}>
                      <div style={{ fontSize: 13, fontWeight: 700, color: "#64748b", display: "flex", alignItems: "center", gap: 6 }}>
                        <span style={{ display: "inline-block", width: 6, height: 6, borderRadius: "50%", background: "#94a3b8" }} />
                        Deactivated Skills ({filteredSkills.filter((s) => s.disabled).length})
                      </div>
                      {filteredSkills
                        .filter((s) => s.disabled)
                        .map((skill) => {
                          return (
                            <div
                              key={skill.name}
                              style={{
                                borderRadius: 10,
                                background: "#f8fafc",
                                border: "1px dashed #cbd5e1",
                                opacity: 0.82,
                                overflow: "hidden",
                              }}
                            >
                              <div
                                style={{
                                  padding: "14px 20px",
                                  display: "flex",
                                  justifyContent: "space-between",
                                  alignItems: "center",
                                  gap: 16,
                                }}
                              >
                                <div style={{ flex: 1, minWidth: 0 }}>
                                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                                    <span
                                      style={{
                                        fontSize: 13.5,
                                        fontWeight: 700,
                                        color: "#475569",
                                        background: "#e2e8f0",
                                        padding: "2px 8px",
                                        borderRadius: 5,
                                      }}
                                    >
                                      {skill.name}
                                    </span>
                                    <span style={{ fontSize: 11, color: "#64748b", background: "#f1f5f9", padding: "2px 6px", borderRadius: 4 }}>
                                      Deactivated
                                    </span>
                                    <div style={{ display: "inline-flex", alignItems: "center" }} onClick={(e) => e.stopPropagation()}>
                                      <select
                                        value={skill.scope}
                                        onChange={(e) => handleChangeSkillScope(skill.name, e.target.value as any)}
                                        title="Change or revert skill scope"
                                        style={{
                                          fontSize: 10.5,
                                          fontWeight: 700,
                                          padding: "2px 6px",
                                          borderRadius: 4,
                                          cursor: "pointer",
                                          outline: "none",
                                          background: "rgba(100, 116, 139, 0.12)",
                                          color: "#475569",
                                          border: "1px solid rgba(100, 116, 139, 0.25)",
                                        }}
                                      >
                                        <option value="workspace">📁 Workspace ({skill.workspace || currentWorkspace})</option>
                                        <option value="user">👤 User Scope</option>
                                        <option value="global">🌍 Global</option>
                                      </select>
                                    </div>
                                  </div>
                                  <div style={{ fontSize: 12.5, color: "#64748b", marginTop: 6, whiteSpace: "pre-wrap" }}>
                                    {skill.description || "No description provided."}
                                  </div>
                                </div>

                                <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                                  <button
                                    onClick={() => handleToggleSkill(skill.name, true)}
                                    title="Reactivate this skill"
                                    style={{
                                      padding: "6px 14px",
                                      borderRadius: 6,
                                      border: "1px solid #16a34a",
                                      background: "#f0fdf4",
                                      color: "#16a34a",
                                      fontSize: 12,
                                      fontWeight: 700,
                                      cursor: "pointer",
                                      display: "flex",
                                      alignItems: "center",
                                      gap: 5,
                                    }}
                                  >
                                    <ToggleLeft size={14} /> Reactivate
                                  </button>
                                  <button
                                    onClick={() => handleDeleteSkillItem(skill.name)}
                                    title={`Delete skill ${skill.name}`}
                                    style={{
                                      padding: "6px 9px",
                                      borderRadius: 6,
                                      border: "1px solid #e2e8f0",
                                      background: "#fff",
                                      color: "#ef4444",
                                      cursor: "pointer",
                                    }}
                                  >
                                    <Trash2 size={13} />
                                  </button>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {activeTab === "install" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              {/* Mode Switcher: GUI Form vs Raw JSON Paste */}
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", borderBottom: "1px solid var(--border-color, #cbd5e1)", paddingBottom: 12 }}>
                <div>
                  <div style={{ fontSize: 13, fontWeight: 800, color: "var(--text-main, #0f172a)" }}>
                    Add MCP Server Configuration
                  </div>
                  <div style={{ fontSize: 11.5, color: "var(--text-muted, #64748b)", marginTop: 2 }}>
                    Configure a new tool server via intuitive GUI fields or paste raw JSON directly.
                  </div>
                </div>
                <div style={{ display: "flex", background: "rgba(0,0,0,0.06)", padding: 3, borderRadius: 8, border: "1px solid var(--border-color, #cbd5e1)" }}>
                  <button
                    type="button"
                    onClick={() => setConnectMode("form")}
                    style={{
                      padding: "5px 12px",
                      borderRadius: 6,
                      border: "none",
                      fontSize: 12,
                      fontWeight: connectMode === "form" ? 700 : 500,
                      background: connectMode === "form" ? "#ffffff" : "transparent",
                      color: connectMode === "form" ? "var(--accent, #0284c7)" : "var(--text-muted, #64748b)",
                      boxShadow: connectMode === "form" ? "0 1px 3px rgba(0,0,0,0.1)" : "none",
                      cursor: "pointer",
                      transition: "all 0.15s ease",
                    }}
                  >
                    GUI Form Mode
                  </button>
                  <button
                    type="button"
                    onClick={() => setConnectMode("json")}
                    style={{
                      padding: "5px 12px",
                      borderRadius: 6,
                      border: "none",
                      fontSize: 12,
                      fontWeight: connectMode === "json" ? 700 : 500,
                      background: connectMode === "json" ? "#ffffff" : "transparent",
                      color: connectMode === "json" ? "var(--accent, #0284c7)" : "var(--text-muted, #64748b)",
                      boxShadow: connectMode === "json" ? "0 1px 3px rgba(0,0,0,0.1)" : "none",
                      cursor: "pointer",
                      transition: "all 0.15s ease",
                    }}
                  >
                    Raw JSON Paste Mode
                  </button>
                </div>
              </div>

              {connectMode === "json" ? (
                <form onSubmit={handleInstallJson} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                  <div>
                    <label style={{ display: "block", fontSize: 13, fontWeight: 700, color: "var(--text-main, #0f172a)", marginBottom: 6 }}>
                      JSON Definition:
                    </label>
                    <textarea
                      rows={12}
                      spellCheck={false}
                      placeholder={`{\n  "my-sqlite-db": {\n    "command": "npx",\n    "args": ["-y", "@modelcontextprotocol/server-sqlite", "--db-path", "data.db"],\n    "description": "Local SQLite query server"\n  }\n}`}
                      value={rawJsonText}
                      onChange={(e) => {
                        setRawJsonText(e.target.value);
                        setRawJsonError(null);
                      }}
                      style={{
                        width: "100%",
                        padding: "12px 14px",
                        borderRadius: 8,
                        border: rawJsonError ? "1px solid #ef4444" : "1px solid var(--border-color, #cbd5e1)",
                        background: "var(--bg-card, #f8fafc)",
                        color: "var(--text-main, #0f172a)",
                        fontSize: 13,
                        fontFamily: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
                        outline: "none",
                        lineHeight: 1.55,
                      }}
                      required
                    />
                    {rawJsonError && (
                      <div style={{ color: "#ef4444", fontSize: 12, marginTop: 6, fontWeight: 600 }}>
                        ⚠️ {rawJsonError}
                      </div>
                    )}
                    <div style={{ fontSize: 11.5, color: "var(--text-muted, #64748b)", marginTop: 6 }}>
                      💡 Paste any standard MCP server definition dictionary. Newly configured servers will be immediately tested, mounted, and hot-reloaded into the running system.
                    </div>
                  </div>

                  <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 10 }}>
                    <button
                      type="button"
                      onClick={() => setActiveTab("installed")}
                      style={{
                        padding: "9px 18px",
                        borderRadius: 8,
                        border: "1px solid var(--border-color, #cbd5e1)",
                        background: "var(--bg-card, #f8fafc)",
                        color: "var(--text-main, #0f172a)",
                        fontSize: 13,
                        fontWeight: 600,
                        cursor: "pointer",
                      }}
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={isSubmitting}
                      style={{
                        padding: "9px 22px",
                        borderRadius: 8,
                        border: "none",
                        background: "linear-gradient(135deg, var(--accent, #0284c7), #0369a1)",
                        color: "#fff",
                        fontWeight: 700,
                        fontSize: 13,
                        cursor: "pointer",
                        display: "flex",
                        alignItems: "center",
                        gap: 6,
                        boxShadow: "0 2px 4px rgba(2, 132, 199, 0.25)",
                      }}
                    >
                      {isSubmitting ? <RefreshCw size={15} className="spin" /> : <Plus size={15} />}
                      Install JSON Server(s)
                    </button>
                  </div>
                </form>
              ) : (
                <form onSubmit={handleInstall} style={{ display: "flex", flexDirection: "column", gap: 16 }}>
                  {/* Scope Selector */}
                  <div>
                    <label style={{ display: "block", fontSize: 13, fontWeight: 700, color: "var(--text-main, #0f172a)", marginBottom: 6 }}>
                      Deployment Scope:
                    </label>
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 10 }}>
                      <label
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 8,
                          fontSize: 12.5,
                          fontWeight: 600,
                          cursor: "pointer",
                          padding: "8px 12px",
                          borderRadius: 8,
                          border: installScope === "workspace" ? "1.5px solid var(--accent, #0284c7)" : "1px solid var(--border-color, #cbd5e1)",
                          background: installScope === "workspace" ? "rgba(2, 132, 199, 0.08)" : "var(--bg-card, #f8fafc)",
                          color: installScope === "workspace" ? "var(--accent, #0284c7)" : "var(--text-main, #0f172a)",
                          transition: "all 0.15s ease",
                        }}
                      >
                        <input
                          type="radio"
                          name="installScope"
                          checked={installScope === "workspace"}
                          onChange={() => setInstallScope("workspace")}
                        />
                        <div>
                          <div>Workspace Local</div>
                          <div style={{ fontSize: 11, fontWeight: 400, color: "var(--text-muted, #64748b)" }}>
                            Only in "{currentWorkspace}"
                          </div>
                        </div>
                      </label>

                      <label
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 8,
                          fontSize: 12.5,
                          fontWeight: 600,
                          cursor: "pointer",
                          padding: "8px 12px",
                          borderRadius: 8,
                          border: installScope === "user" ? "1.5px solid #7c3aed" : "1px solid var(--border-color, #cbd5e1)",
                          background: installScope === "user" ? "rgba(124, 58, 237, 0.08)" : "var(--bg-card, #f8fafc)",
                          color: installScope === "user" ? "#7c3aed" : "var(--text-main, #0f172a)",
                          transition: "all 0.15s ease",
                        }}
                      >
                        <input
                          type="radio"
                          name="installScope"
                          checked={installScope === "user"}
                          onChange={() => setInstallScope("user")}
                        />
                        <div>
                          <div>User Global</div>
                          <div style={{ fontSize: 11, fontWeight: 400, color: "var(--text-muted, #64748b)" }}>
                            Across all your workspaces
                          </div>
                        </div>
                      </label>

                      <label
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 8,
                          fontSize: 12.5,
                          fontWeight: 600,
                          cursor: "pointer",
                          padding: "8px 12px",
                          borderRadius: 8,
                          border: installScope === "system" ? "1.5px solid #16a34a" : "1px solid var(--border-color, #cbd5e1)",
                          background: installScope === "system" ? "rgba(22, 163, 74, 0.08)" : "var(--bg-card, #f8fafc)",
                          color: installScope === "system" ? "#16a34a" : "var(--text-main, #0f172a)",
                          transition: "all 0.15s ease",
                        }}
                      >
                        <input
                          type="radio"
                          name="installScope"
                          checked={installScope === "system"}
                          onChange={() => setInstallScope("system")}
                        />
                        <div>
                          <div>System Global</div>
                          <div style={{ fontSize: 11, fontWeight: 400, color: "var(--text-muted, #64748b)" }}>
                            All users & workspaces
                          </div>
                        </div>
                      </label>
                    </div>
                  </div>

                  <div>
                <label style={{ display: "block", fontSize: 13, fontWeight: 700, color: "var(--text-main, #0f172a)", marginBottom: 6 }}>
                  Server Identifier / Name:
                </label>
                <input
                  type="text"
                  placeholder="e.g. sqlite-db, github-tools, weather-mcp"
                  value={serverName}
                  onChange={(e) => setServerName(e.target.value)}
                  style={{
                    width: "100%",
                    padding: "10px 14px",
                    borderRadius: 8,
                    border: "1px solid var(--border-color, #cbd5e1)",
                    background: "var(--bg-card, #f8fafc)",
                    color: "var(--text-main, #0f172a)",
                    fontSize: 13,
                    outline: "none",
                  }}
                  required
                />
              </div>

              <div>
                <label style={{ display: "block", fontSize: 13, fontWeight: 700, color: "var(--text-main, #0f172a)", marginBottom: 6 }}>
                  Transport Type:
                </label>
                <div style={{ display: "flex", gap: 20 }}>
                  <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: "var(--text-main, #1e293b)", cursor: "pointer", fontWeight: 600 }}>
                    <input
                      type="radio"
                      name="transportType"
                      checked={installType === "stdio"}
                      onChange={() => setInstallType("stdio")}
                    />
                    Stdio (Local Process / npx / python)
                  </label>
                  <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: "var(--text-main, #1e293b)", cursor: "pointer", fontWeight: 600 }}>
                    <input
                      type="radio"
                      name="transportType"
                      checked={installType === "url"}
                      onChange={() => setInstallType("url")}
                    />
                    Remote HTTP / SSE
                  </label>
                </div>
              </div>

              {installType === "stdio" ? (
                <>
                  <div>
                    <label style={{ display: "block", fontSize: 13, fontWeight: 700, color: "var(--text-main, #0f172a)", marginBottom: 6 }}>
                      Command / Executable:
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. npx, node, python, uvx"
                      value={command}
                      onChange={(e) => setCommand(e.target.value)}
                      style={{
                        width: "100%",
                        padding: "10px 14px",
                        borderRadius: 8,
                        border: "1px solid var(--border-color, #cbd5e1)",
                        background: "var(--bg-card, #f8fafc)",
                        color: "var(--text-main, #0f172a)",
                        fontSize: 13,
                        outline: "none",
                      }}
                      required
                    />
                  </div>

                  <div>
                    <label style={{ display: "block", fontSize: 13, fontWeight: 700, color: "var(--text-main, #0f172a)", marginBottom: 6 }}>
                      Command Arguments (one per line):
                    </label>
                    <textarea
                      rows={3}
                      placeholder={`-y\n@modelcontextprotocol/server-sqlite\n--db-path\nstorage/mydata.db`}
                      value={argsText}
                      onChange={(e) => setArgsText(e.target.value)}
                      style={{
                        width: "100%",
                        padding: "10px 14px",
                        borderRadius: 8,
                        border: "1px solid var(--border-color, #cbd5e1)",
                        background: "var(--bg-card, #f8fafc)",
                        color: "var(--text-main, #0f172a)",
                        fontSize: 13,
                        fontFamily: "monospace",
                        outline: "none",
                        lineHeight: 1.5,
                      }}
                    />
                  </div>
                </>
              ) : (
                <div>
                  <label style={{ display: "block", fontSize: 13, fontWeight: 700, color: "var(--text-main, #0f172a)", marginBottom: 6 }}>
                    Server URL (HTTP/SSE):
                  </label>
                  <input
                    type="url"
                    placeholder="https://my-mcp-server.com/sse"
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                    style={{
                      width: "100%",
                      padding: "10px 14px",
                      borderRadius: 8,
                      border: "1px solid var(--border-color, #cbd5e1)",
                      background: "var(--bg-card, #f8fafc)",
                      color: "var(--text-main, #0f172a)",
                      fontSize: 13,
                      outline: "none",
                    }}
                    required
                  />
                </div>
              )}

              <div>
                <label style={{ display: "block", fontSize: 13, fontWeight: 700, color: "var(--text-main, #0f172a)", marginBottom: 6 }}>
                  Description (optional):
                </label>
                <input
                  type="text"
                  placeholder="Optional brief description of what this server provides"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  style={{
                    width: "100%",
                    padding: "10px 14px",
                    borderRadius: 8,
                    border: "1px solid var(--border-color, #cbd5e1)",
                    background: "var(--bg-card, #f8fafc)",
                    color: "var(--text-main, #0f172a)",
                    fontSize: 13,
                    outline: "none",
                  }}
                />
              </div>

              <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 10 }}>
                <button
                  type="button"
                  onClick={() => setActiveTab("installed")}
                  style={{
                    padding: "9px 18px",
                    borderRadius: 8,
                    border: "1px solid var(--border-color, #cbd5e1)",
                    background: "var(--bg-card, #f8fafc)",
                    color: "var(--text-main, #0f172a)",
                    fontSize: 13,
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  style={{
                    padding: "9px 22px",
                    borderRadius: 8,
                    border: "none",
                    background: "linear-gradient(135deg, var(--accent, #0284c7), #0369a1)",
                    color: "#fff",
                    fontWeight: 700,
                    fontSize: 13,
                    cursor: "pointer",
                    display: "flex",
                    alignItems: "center",
                    gap: 6,
                    boxShadow: "0 2px 4px rgba(2, 132, 199, 0.25)",
                  }}
                >
                  {isSubmitting ? <RefreshCw size={15} className="spin" /> : <Plus size={15} />}
                  Connect & Hot-Reload
                </button>
              </div>
                </form>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
