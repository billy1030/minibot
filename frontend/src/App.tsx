import { useState, useEffect, useRef } from "react";
import {
  Send,
  Cpu,
  Globe,
  Activity,
  Bot,
  ChevronDown,
  ChevronRight,
  Sparkles,
  CheckCircle2,
  RefreshCw,
  Search,
  Eye,
  EyeOff,
  Server,
  Info,
  Plus,
  PlusCircle,
  MessageSquare,
  Loader2,
  Trash2,
  Download,
  FileText,
  Paperclip,
  Edit2,
  Check,
  X,
  GitFork,
  PanelLeftClose,
  PanelLeft,
  Folder,
  FolderPlus,
  Layers,
  Bookmark,
  Tag,
  CheckSquare,
  Brain,
  Shield,
  Users,
  LogOut,
  KeyRound,
  Type,
  GripVertical,
  GitBranch,
  Palette,
  Sliders,
  Mic,
  MicOff,
  Copy,
  ClipboardCheck,
  ClipboardPaste,
  Volume2,
  Square,
  Play,
  Pause,
  RotateCcw,
  SkipBack,
  SkipForward,
  ArrowUp,
  ArrowDown,
  Save,
  BookmarkCheck,
  Image as ImageIcon,
  FileSpreadsheet,
  Languages,
  Minimize2,
  Maximize2,
} from "lucide-react";
import { MarkdownRenderer } from "./components/MarkdownRenderer";
import { generateStandaloneExportHtml, downloadHtmlFile } from "./utils/htmlExport";
import { exportToWord } from "./utils/wordExport";
import { AlertModal, type ModalAlertProps } from "./components/AlertModal";
import { UploadDocModal } from "./components/UploadDocModal";
import { SubConversationModal } from "./components/SubConversationModal";
import { ThoughtBlock } from "./components/ThoughtBlock";
import { ActiveSkillsBar } from "./components/ActiveSkillsBar";
import { useAuth } from "./contexts/AuthContext";
import { LoginPage } from "./pages/LoginPage";
import { TwoFactorSetupModal } from "./components/TwoFactorSetupModal";
import { UserManagementModal } from "./components/UserManagementModal";
import { ChangePasswordModal } from "./components/ChangePasswordModal";
import { ExportHtmlModal } from "./components/ExportHtmlModal";
import { GitSyncModal } from "./components/GitSyncModal";
import { ToolHubModal, type ToolItem, type SkillItem } from "./components/ToolHubModal";
import { SkillLearnModal } from "./components/SkillLearnModal";
import { ModelSelectorModal, type LLMProfile } from "./components/ModelSelectorModal";
import { Wrench, BookOpen } from "lucide-react";
import { sanitizeTextForTts } from "./utils/ttsSanitizer";

interface SubAgentEvent {
  type: "subagent_start" | "subagent_step" | "subagent_tool_call" | "subagent_tool_result" | "subagent_complete" | "subagent_error";
  role: string;
  instruction?: string;
  iteration?: number;
  toolName?: string;
  args?: any;
  result?: string;
  serverName?: string;
  answer?: string;
  iterations?: number;
  error?: string;
  timestamp: number;
}

interface ToolCallLog {
  id: string;
  toolName: string;
  serverName?: string;
  args: any;
  result?: string;
  timestamp: number;
  subAgentEvents?: SubAgentEvent[];
}

interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
  model?: string;
  toolCalls?: ToolCallLog[];
  activeSkills?: string[];
  isStreaming?: boolean;
  iterations?: number;
  duration?: number;
  tokensPerSec?: number;
  timestamp?: number;
  turnIndex?: number;
  limitReached?: boolean;
  images?: Array<{ id: string; name: string; dataUrl: string }>;
}

interface ConfigState {
  llm: {
    baseUrl: string;
    apiKey: string;
    model: string;
    temperature: number;
    maxTokens: number;
  };
  models?: LLMProfile[];
  activeModelId?: string;
  voice?: {
    baseUrl?: string;
    apiKey: string;
    model?: string;
    voiceId?: string;
    speed?: number;
    enabled?: boolean;
  };
  prompts: {
    systemPrompt: string;
    skillsPrompt: string;
    svgPrompt?: string;
  };
  mcpServers: Record<string, any>;
  maxLoopIterations: number;
  tools?: any[];
  discoveredTools?: {
    serverName: string;
    name: string;
    description?: string;
    inputSchema: any;
  }[];
}

interface WorkspaceInfo {
  name: string;
  sessionCount: number;
}

interface SessionCollection {
  id: string;
  name: string;
  color?: string;
  description?: string;
  sessionFiles: string[];
  createdAt: string;
  updatedAt: string;
}

export function App() {
  const { currentUser, isLoading: isAuthLoading, logout } = useAuth();
  const [show2FAModal, setShow2FAModal] = useState(false);
  const [showUserMgmtModal, setShowUserMgmtModal] = useState(false);
  const [showChangePasswordModal, setShowChangePasswordModal] = useState(false);
  const [isUserMenuOpen, setIsUserMenuOpen] = useState(false);
  const [fontPreference, setFontPreference] = useState<"segoe-ui" | "roboto">(() => {
    return (localStorage.getItem("font_preference") as "segoe-ui" | "roboto") || "roboto";
  });
  const userMenuRef = useRef<HTMLDivElement>(null);

  // Sync font preference to HTML root element
  useEffect(() => {
    document.documentElement.setAttribute("data-font", fontPreference);
    localStorage.setItem("font_preference", fontPreference);
  }, [fontPreference]);

  // Close dropdown on outside click
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (userMenuRef.current && !userMenuRef.current.contains(e.target as Node)) {
        setIsUserMenuOpen(false);
      }
      if (quickModelMenuRef.current && !quickModelMenuRef.current.contains(e.target as Node)) {
        setShowQuickModelMenu(false);
      }
      if (presetPromptsMenuRef.current && !presetPromptsMenuRef.current.contains(e.target as Node)) {
        setShowPresetPromptsMenu(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const [messages, setMessages] = useState<Message[]>([
    {
      id: "welcome",
      role: "assistant",
      content:
        "Hello! I am your Minibot. What would you like to research or build today?",
    },
  ]);
  const [inputPrompt, setInputPrompt] = useState("");
  const [pendingImages, setPendingImages] = useState<Array<{ id: string; name: string; dataUrl: string }>>([]);
  const imageFileInputRef = useRef<HTMLInputElement>(null);
  const [loading, setLoading] = useState(false);
  const [currentStep, setCurrentStep] = useState<number | null>(null);
  const [activeRunStartTime, setActiveRunStartTime] = useState<number | null>(null);
  const [liveElapsedSec, setLiveElapsedSec] = useState<number>(0);
  const [justFinishedMessageId, setJustFinishedMessageId] = useState<string | null>(null);
  const [isFlashingComplete, setIsFlashingComplete] = useState<boolean>(false);
  const flashTimerRef = useRef<any>(null);

  // 🟢/🔴 LLM Readiness Status (green/red indicator)
  const [llmReadyState, setLlmReadyState] = useState<{
    status: "ready" | "error" | "checking";
    message?: string;
    model?: string;
  }>({ status: "checking" });

  const checkLlmReady = async (targetModelId?: string) => {
    setLlmReadyState((prev) => ({ ...prev, status: "checking" }));
    try {
      const activeId = targetModelId || config?.activeModelId;
      const url = activeId ? `/api/llm/test?modelId=${encodeURIComponent(activeId)}` : "/api/llm/test";
      const res = await fetch(url, { credentials: "include" });
      const data = await res.json();
      if (res.ok && data.success) {
        setLlmReadyState({
          status: "ready",
          model: data.model || config?.llm?.model,
          message: data.message || "LLM connection healthy and ready",
        });
      } else {
        setLlmReadyState({
          status: "error",
          model: data.model || config?.llm?.model,
          message: data.error || `HTTP ${res.status} connection test failed`,
        });
      }
    } catch (err: any) {
      setLlmReadyState({
        status: "error",
        message: err.message || "Network error testing LLM",
      });
    }
  };

  const handleAddImageFile = (file: File) => {
    if (!file || !file.type.startsWith("image/")) return;
    const reader = new FileReader();
    reader.onload = (e) => {
      const dataUrl = e.target?.result as string;
      if (dataUrl) {
        setPendingImages((prev) => [
          ...prev,
          {
            id: "img-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6),
            name: file.name || `Pasted Image ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`,
            dataUrl,
          },
        ]);
      }
    };
    reader.readAsDataURL(file);
  };

  // Live timer tick during inference & tool execution
  useEffect(() => {
    let interval: any = null;
    if (loading && activeRunStartTime) {
      setLiveElapsedSec(Math.max(0, Math.floor((Date.now() - activeRunStartTime) / 1000)));
      interval = setInterval(() => {
        setLiveElapsedSec(Math.max(0, Math.floor((Date.now() - activeRunStartTime) / 1000)));
      }, 500);
    } else {
      setLiveElapsedSec(0);
    }
    return () => {
      if (interval) clearInterval(interval);
    };
  }, [loading, activeRunStartTime]);

  const [showConfig, setShowConfig] = useState(false);
  const [configActiveTab, setConfigActiveTab] = useState<"model" | "system_prompt" | "svg_palette" | "ai_skills" | "agents_rules">("model");
  const [agentsRulesContent, setAgentsRulesContent] = useState<string>("");
  const [isSavingAgentsRules, setIsSavingAgentsRules] = useState<boolean>(false);
  const [showApiKey, setShowApiKey] = useState(false);
  const [showVoiceApiKey, setShowVoiceApiKey] = useState(false);
  const [config, setConfig] = useState<ConfigState | null>(null);
  const [expandedTools, setExpandedTools] = useState<Record<string, boolean>>({});
  const [selectedToolDetail, setSelectedToolDetail] = useState<any | null>(null);
  const [workspaces, setWorkspaces] = useState<WorkspaceInfo[]>([]);
  const [currentWorkspace, setCurrentWorkspace] = useState<string>(() => {
    return localStorage.getItem("active_workspace") || "default";
  });
  const [isCreatingWs, setIsCreatingWs] = useState<boolean>(false);
  const [newWsName, setNewWsName] = useState<string>("");
  const [isRenamingWs, setIsRenamingWs] = useState<boolean>(false);
  const [renameWsInput, setRenameWsInput] = useState<string>("");
  const [savedSessions, setSavedSessions] = useState<any[]>([]);
  // 📁 Collections State & View Mode ("all" | "collections")
  const [collections, setCollections] = useState<SessionCollection[]>([]);
  const [sidebarViewMode, setSidebarViewMode] = useState<"all" | "collections">(() => {
    try {
      return (localStorage.getItem("minibot_sidebar_view_mode") as "all" | "collections") || "all";
    } catch {
      return "all";
    }
  });
  const [expandedCollections, setExpandedCollections] = useState<Record<string, boolean>>(() => {
    try {
      const raw = localStorage.getItem("minibot_expanded_collections");
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  });
  const [isCreatingCollection, setIsCreatingCollection] = useState<boolean>(false);
  const [newCollectionName, setNewCollectionName] = useState<string>("");
  const [newCollectionColor, setNewCollectionColor] = useState<string>("#0284c7");
  const [editingCollection, setEditingCollection] = useState<SessionCollection | null>(null);
  const [editCollectionName, setEditCollectionName] = useState<string>("");
  const [editCollectionColor, setEditCollectionColor] = useState<string>("#0284c7");
  const [manageCollectionModal, setManageCollectionModal] = useState<SessionCollection | null>(null);
  const [sessionAddToCollectionTarget, setSessionAddToCollectionTarget] = useState<string | null>(null);

  // ☑️ Multi-select Sessions State (Batch assign to Collection)
  const [isMultiSelectMode, setIsMultiSelectMode] = useState<boolean>(false);
  const [selectedSessionFiles, setSelectedSessionFiles] = useState<Set<string>>(new Set());
  const [showBatchAssignModal, setShowBatchAssignModal] = useState<boolean>(false);

  const [activeSessionFile, setActiveSessionFile] = useState<string | null>(() => {
    try {
      return localStorage.getItem("minibot_active_session") || null;
    } catch {
      return null;
    }
  });
  const [showModelPanel, setShowModelPanel] = useState<boolean>(false);
  const [showPastSessions, setShowPastSessions] = useState<boolean>(true);
  const [showSidebar, setShowSidebar] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem("minibot_show_sidebar");
      return saved !== null ? saved === "1" : true;
    } catch {
      return true;
    }
  });
  const [mcpViewMode, setMcpViewMode] = useState<"full" | "minimize" | "hide">("full");
  const [thinkingViewMode, setThinkingViewMode] = useState<"full" | "minimize" | "hide">("full");
  const [enableThinking, setEnableThinking] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem("minibot_enable_thinking");
      return saved === "1";
    } catch {
      return false;
    }
  });
  const [enableCompaction, setEnableCompaction] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem("minibot_enable_compaction");
      if (saved === null) return true; // Default ON
      return saved === "1";
    } catch {
      return true;
    }
  });
  const [showDocModal, setShowDocModal] = useState<boolean>(false);
  const [showExportModal, setShowExportModal] = useState<boolean>(false);
  const [showGitSyncModal, setShowGitSyncModal] = useState<boolean>(false);
  const [showToolHubModal, setShowToolHubModal] = useState<boolean>(false);
  const [showSkillLearnModal, setShowSkillLearnModal] = useState<boolean>(false);
  const [skillReviewedMsgCountMap, setSkillReviewedMsgCountMap] = useState<Record<string, number>>({});
  const currentLearnSessionKey = `${currentWorkspace}::${activeSessionFile || "__current__"}`;
  const shouldShowLearnSkillNudge =
    messages.length >= 6 && (skillReviewedMsgCountMap[currentLearnSessionKey] ?? 0) < messages.length;
  const openSkillLearnModal = () => {
    setSkillReviewedMsgCountMap((prev) => ({
      ...prev,
      [currentLearnSessionKey]: messages.length,
    }));
    setShowSkillLearnModal(true);
  };
  const [activeToolsList, setActiveToolsList] = useState<ToolItem[]>([]);
  const [activeSkillsList, setActiveSkillsList] = useState<SkillItem[]>([]);
  const [activeDocHashes, setActiveDocHashes] = useState<string[]>([]);
  const [alertPrompt, setAlertPrompt] = useState<Omit<ModalAlertProps, "onClose"> | null>(null);
  const [editingSessionFile, setEditingSessionFile] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState<string>("");
  const [subConvModalFile, setSubConvModalFile] = useState<string | null>(null);
  const [draggedSessionKey, setDraggedSessionKey] = useState<string | null>(null);
  const [dragOverSessionKey, setDragOverSessionKey] = useState<string | null>(null);
  const [deletingSessionFile, setDeletingSessionFile] = useState<string | null>(null);
  const [copiedSessionFilename, setCopiedSessionFilename] = useState<string | null>(null);
  const [isDeletingWs, setIsDeletingWs] = useState<boolean>(false);
  const [showModelSelectorModal, setShowModelSelectorModal] = useState<boolean>(false);
  const [showQuickModelMenu, setShowQuickModelMenu] = useState<boolean>(false);
  const quickModelMenuRef = useRef<HTMLDivElement>(null);
  const [showMermaidMenu, setShowMermaidMenu] = useState<boolean>(false);
  const [selectedDiagramMode, setSelectedDiagramMode] = useState<{
    id: string;
    label: string;
    prompt: string;
    icon: string;
    color: string;
  } | null>(null);
  const mermaidMenuRef = useRef<HTMLDivElement>(null);
  const [showPresetPromptsMenu, setShowPresetPromptsMenu] = useState<boolean>(false);
  const [presetPrompts, setPresetPrompts] = useState<{ id: string; title: string; prompt: string }[]>([]);
  const [draggedPresetId, setDraggedPresetId] = useState<string | null>(null);
  const [dragOverPresetId, setDragOverPresetId] = useState<string | null>(null);
  const [isAddingNewPreset, setIsAddingNewPreset] = useState<boolean>(false);
  const [editingPresetId, setEditingPresetId] = useState<string | null>(null);
  const [newPresetTitle, setNewPresetTitle] = useState<string>("");
  const [newPresetPrompt, setNewPresetPrompt] = useState<string>("");
  const presetPromptsMenuRef = useRef<HTMLDivElement>(null);
  const chatInputRef = useRef<HTMLTextAreaElement>(null);
  const slashMenuRef = useRef<HTMLDivElement>(null);
  const [copiedMessageId, setCopiedMessageId] = useState<string | null>(null);
  // 🎯 Track actively focused/selected conversation turn during navigation
  const [activeFocusedTurnId, setActiveFocusedTurnId] = useState<string | null>(null);

  // 🪄 Slash Commands ("/") for explicitly invoking Skills
  const [showSlashMenu, setShowSlashMenu] = useState<boolean>(false);
  const [slashFilter, setSlashFilter] = useState<string>("");
  const [slashSelectedIndex, setSlashSelectedIndex] = useState<number>(0);
  const [selectedSkillBadge, setSelectedSkillBadge] = useState<SkillItem | null>(null);

  // 🎨 是否顯示 Mermaid 圖表頂部操作列按鈕群組 (預設 false 隱藏，遵循 SLS hide-mermaid-tools 設計)
  const [showMermaidTools, setShowMermaidTools] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem("minibot_show_mermaid_tools");
      return saved === "1";
    } catch {
      return false;
    }
  });

  // 🐙 External Git CLI Synchronization State
  const [isGitSyncing, setIsGitSyncing] = useState<boolean>(false);

  // 🎙️ Voice-to-Text (STT) 狀態與參照（支援 zh-HK 粵語、zh-CN 國語、en-US 英語）
  const [isListening, setIsListening] = useState<boolean>(false);
  const [sttLang, setSttLang] = useState<"zh-HK" | "zh-CN" | "en-US">(() => {
    try {
      return (localStorage.getItem("minibot_stt_lang") as "zh-HK" | "zh-CN" | "en-US") || "zh-HK";
    } catch {
      return "zh-HK";
    }
  });
  const [sttStatusText, setSttStatusText] = useState<string>("");
  const recognitionRef = useRef<any>(null);
  const silenceTimerRef = useRef<any>(null);
  const isStoppingVoiceRef = useRef<boolean>(false);
  const speechBuffersRef = useRef<{
    previousFinal: string;
    currentFinal: string;
    currentInterim: string;
  }>({
    previousFinal: "",
    currentFinal: "",
    currentInterim: "",
  });
  const speechInsertBaseRef = useRef<{
    prefix: string;
    suffix: string;
    insertIndex: number;
  }>({
    prefix: "",
    suffix: "",
    insertIndex: 0,
  });

  // 🔊 Text-to-Speech (TTS) 狀態與音訊參照（廣東話 / Cantonese）
  // 1: local TTS (瀏覽器原生 Web Speech Synthesis - zh-HK)
  // 2: minimax (MiniMax Speech-2.8-HD 神經網絡語音 API)
  // 語言選擇：粵語 (cantonese) / 國語 (mandarin) / 英語 (english)
  const [ttsLang, setTtsLang] = useState<"cantonese" | "mandarin" | "english">(() => {
    try {
      return (localStorage.getItem("minibot_tts_lang") as "cantonese" | "mandarin" | "english") || "cantonese";
    } catch {
      return "cantonese";
    }
  });
  const [ttsEngine, setTtsEngine] = useState<"local" | "minimax">(() => {
    try {
      return (localStorage.getItem("minibot_tts_engine") as "local" | "minimax") || "local";
    } catch {
      return "local";
    }
  });
  const [ttsVoiceId, setTtsVoiceId] = useState<string>(() => {
    try {
      const saved = localStorage.getItem("minibot_tts_voice_id");
      const invalidVoices = [
        "Cantonese_LivelyYouth",
        "Cantonese_ProfessionalHost(F)",
        "Cantonese_ProfessionalHost",
        "English_Energetic_Female",
        "English_Warm_Friend",
        "English_Inspiring_Speaker",
      ];
      if (saved && !invalidVoices.includes(saved)) {
        return saved;
      }
      return "Cantonese_CuteGirl";
    } catch {
      return "Cantonese_CuteGirl";
    }
  });
  // Local TTS 專屬自選聲線 URI (例如系統中的男聲 Danny、女聲 Sin-ji / Tracy 等)
  const [localTtsVoiceURI, setLocalTtsVoiceURI] = useState<string>(() => {
    try {
      return localStorage.getItem("minibot_local_tts_voice_uri") || "";
    } catch {
      return "";
    }
  });
  // 語音朗讀速度 (0.75x ~ 1.75x，預設 1.0x)
  const [ttsSpeed, setTtsSpeed] = useState<number>(() => {
    try {
      const saved = localStorage.getItem("minibot_tts_speed");
      return saved ? parseFloat(saved) : 1.0;
    } catch {
      return 1.0;
    }
  });
  // MiniMax 大模型語音合成超時限制 (秒，預設 30s)
  const [ttsTimeout, setTtsTimeout] = useState<number>(() => {
    try {
      const saved = localStorage.getItem("minibot_tts_timeout");
      return saved ? parseInt(saved, 10) : 30;
    } catch {
      return 30;
    }
  });
  // 🌐 英文內容自動轉口語廣東話輸出（技術 Term、Code 保持英文）
  const [ttsTranslateEnglish, setTtsTranslateEnglish] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem("minibot_tts_translate_en");
      return saved !== null ? saved === "true" : true;
    } catch {
      return true;
    }
  });
  // 🔕 是否彈出全螢幕遮罩的轉譯進度視窗（預設 false，避免遮擋聊天畫面與視線）
  const [ttsShowTranslationAlert, setTtsShowTranslationAlert] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem("minibot_tts_show_trans_alert");
      return saved !== null ? saved === "true" : false;
    } catch {
      return false;
    }
  });
  // 📖 聖經經文讀法優化（如 1:12-15 自動讀成「一章 12 節至 15 節」）
  const [ttsBibleMode, setTtsBibleMode] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem("minibot_tts_bible_mode");
      return saved !== null ? saved === "true" : true;
    } catch {
      return true;
    }
  });
  // 🌐 粵語翻譯視覺化狀態（顯示對照卡片、段落切換、載入狀態）
  const [ttsTranslationState, setTtsTranslationState] = useState<{
    [messageId: string]: {
      originalText?: string;
      originalChunks?: string[];
      fullTranslatedText: string;
      activeChunkIndex: number;
      translatedChunks: string[];
      isTranslating?: boolean;
      showBox?: boolean;
      isOriginalChinese?: boolean;
    };
  }>({});
  // 📊 即時粵語轉譯百分比進度狀態 (Percentage Progress)
  const [ttsTranslationProgress, setTtsTranslationProgress] = useState<{
    messageId: string;
    percent: number;
    current: number;
    total: number;
  } | null>(null);
  // 📥 即時語音 MP3 匯出百分比進度狀態 (MP3 Export Percentage Progress)
  const [exportingAudioProgress, setExportingAudioProgress] = useState<{
    messageId: string;
    percent: number;
    current: number;
    total: number;
  } | null>(null);
  // 🪟 廣東話口語翻譯對照懸浮視窗 (Floating Window) 狀態
  const [showCantoneseFloatingWindow, setShowCantoneseFloatingWindow] = useState<boolean>(false);
  const [activeFloatingCantoneseMessageId, setActiveFloatingCantoneseMessageId] = useState<string | null>(null);
  const [isCantoneseFloatingMinimized, setIsCantoneseFloatingMinimized] = useState<boolean>(false);
  const [cantoneseFloatingPos, setCantoneseFloatingPos] = useState<{ x: number; y: number } | null>(null);
  const [isDraggingCantoneseWindow, setIsDraggingCantoneseWindow] = useState<boolean>(false);

  // 🖱️ 粵語對照懸浮視窗拖曳處理函數 (Draggable Floating Window)
  const handleFloatingHeaderMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest("button")) return;
    e.preventDefault();
    setIsDraggingCantoneseWindow(true);
    const windowEl = document.getElementById("cantonese-floating-window");
    const rect = windowEl ? windowEl.getBoundingClientRect() : { left: window.innerWidth - 524, top: window.innerHeight - 520, width: 500, height: 480 };
    const shiftX = e.clientX - rect.left;
    const shiftY = e.clientY - rect.top;

    const onMouseMove = (moveEvent: MouseEvent) => {
      const currentWidth = windowEl ? windowEl.offsetWidth : 480;
      const currentHeight = windowEl ? windowEl.offsetHeight : 44;
      const newX = Math.max(8, Math.min(window.innerWidth - currentWidth - 8, moveEvent.clientX - shiftX));
      const newY = Math.max(8, Math.min(window.innerHeight - currentHeight - 8, moveEvent.clientY - shiftY));
      setCantoneseFloatingPos({ x: newX, y: newY });
    };

    const onMouseUp = () => {
      setIsDraggingCantoneseWindow(false);
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
    };

    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
  };

  // 系統已安裝的中文/粵語可用語音清單
  const [availableLocalVoices, setAvailableLocalVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [playingMessageId, setPlayingMessageId] = useState<string | null>(null);
  const [isTtsPaused, setIsTtsPaused] = useState<boolean>(false);
  const [isTtsLoading, setIsTtsLoading] = useState<boolean>(false);
  const [showTtsMenu, setShowTtsMenu] = useState<boolean>(false);
  const ttsMenuRef = useRef<HTMLDivElement>(null);
  const ttsAudioRef = useRef<HTMLAudioElement | null>(null);
  const ttsAudioBlobUrlRef = useRef<string | null>(null);
  const ttsAbortControllerRef = useRef<AbortController | null>(null);
  const chatAbortControllerRef = useRef<AbortController | null>(null);
  const activeUtteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const activeUtteranceQueueRef = useRef<SpeechSynthesisUtterance[]>([]);
  const ttsSpeakingTimeoutRef = useRef<any>(null);
  // 🎙️ Local Browser TTS 佇列與狀態參照（免受 Chromium pause() 當機 bug 影響）
  const localTtsQueueRef = useRef<{
    messageId: string;
    textChunks: string[];
    currentIndex: number;
    totalExpectedChunks?: number;
    selectedVoice?: SpeechSynthesisVoice;
    targetLang: string;
  } | null>(null);
  const resumeLocalTtsRef = useRef<(() => void) | null>(null);
  // 快取最後一次合成/播放的音訊資訊，支援免重新生成立即重播 (Repeat without regeneration)
  const lastTtsPlaybackRef = useRef<{
    messageId: string;
    text: string;
    engine: "local" | "minimax";
    audioBlobUrl: string | null;
  } | null>(null);
  const [showVoiceKeyEditor, setShowVoiceKeyEditor] = useState<boolean>(false);
  const [customVoiceApiKey, setCustomVoiceApiKey] = useState<string>("");
  const [isSavingVoiceKey, setIsSavingVoiceKey] = useState<boolean>(false);
  const [ttsCurrentChunkInfo, setTtsCurrentChunkInfo] = useState<{ current: number; total: number } | null>(null);
  // 🎙️ 即時語音朗讀進度比例 (0.0 ~ 1.0)，支援卡拉OK式即時逐字發光聚焦
  const [ttsSpeakingProgressRatio, setTtsSpeakingProgressRatio] = useState<number | null>(null);
  const ttsProgressTimerRef = useRef<any>(null);
  const ttsAudioQueueRef = useRef<{
    chunks: string[];
    currentIndex: number;
    totalChunks?: number;
    audioBlobs: Map<number, string>; // index -> blobUrl
    isFetching: Set<number>;
    messageId: string;
    abortController: AbortController | null;
  } | null>(null);
  // ⚡ 支援動態跳段（jump to chunk）的函數引用 (MiniMax 與本機語音)
  const playChunkAtRef = useRef<((index: number) => Promise<void>) | null>(null);
  const playLocalChunkAtRef = useRef<((index: number) => void) | null>(null);
  // 🛡️ 單調遞增請求序號，徹底防止快速跳段時因非同步網路或音訊回調導致的重複聲音重疊 (Audio overlap prevention)
  const ttsPlaybackRequestIdRef = useRef<number>(0);
  // 🚫 記錄使用者是否關閉了轉譯進度彈窗（若關閉，後續百分比更新不再自動彈出遮擋畫面）
  const isTranslationAlertDismissedRef = useRef<boolean>(false);
  // 記憶每則訊息最後播放或中斷的段落進度
  const [_ttsMessageProgress, setTtsMessageProgress] = useState<
    Record<string, { chunkIndex: number; totalChunks: number; cleanText: string }>
  >({});

  // 載入瀏覽器原生語音庫 (Web Speech API)
  useEffect(() => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;

    const updateVoices = () => {
      const all = window.speechSynthesis.getVoices();
      // 篩選粵語 (zh-HK / yue)、國語 (zh-CN / zh-TW) 與英語 (en) 聲音
      const filtered = all.filter((v) => {
        const l = v.lang.toLowerCase();
        return l.startsWith("zh") || l.startsWith("yue") || l.startsWith("en");
      });
      setAvailableLocalVoices(filtered.length > 0 ? filtered : all);
    };

    updateVoices();
    window.speechSynthesis.onvoiceschanged = updateVoices;
    return () => {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.onvoiceschanged = null;
      }
    };
  }, []);

  useEffect(() => {
    if (typeof document !== "undefined") {
      document.body.classList.toggle("hide-mermaid-tools", !showMermaidTools);
    }
  }, [showMermaidTools]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (mermaidMenuRef.current && !mermaidMenuRef.current.contains(e.target as Node)) {
        setShowMermaidMenu(false);
      }
    };
    if (showMermaidMenu) {
      document.addEventListener("mousedown", handleClickOutside);
      return () => document.removeEventListener("mousedown", handleClickOutside);
    }
  }, [showMermaidMenu]);

  useEffect(() => {
    const handleClickOutsideTts = (e: MouseEvent) => {
      if (ttsMenuRef.current && !ttsMenuRef.current.contains(e.target as Node)) {
        setShowTtsMenu(false);
      }
    };
    if (showTtsMenu) {
      document.addEventListener("mousedown", handleClickOutsideTts);
      return () => document.removeEventListener("mousedown", handleClickOutsideTts);
    }
  }, [showTtsMenu]);

  useEffect(() => {
    const handleClickOutsideSlash = (e: MouseEvent) => {
      if (slashMenuRef.current && !slashMenuRef.current.contains(e.target as Node)) {
        setShowSlashMenu(false);
      }
    };
    if (showSlashMenu) {
      document.addEventListener("mousedown", handleClickOutsideSlash);
      return () => document.removeEventListener("mousedown", handleClickOutsideSlash);
    }
  }, [showSlashMenu]);

  const handleSelectSkillSlash = (item: { type: "skill"; item: SkillItem } | { type: "tool"; item: ToolItem }) => {
    setShowSlashMenu(false);
    if (item.type === "skill") {
      setSelectedSkillBadge(item.item);
      // Remove the leading "/" or "/keyword" from input
      setInputPrompt((prev) => {
        const clean = prev.replace(/^\/\S*\s*/, "");
        return clean;
      });
    } else {
      // MCP Tool: insert tool call intent tag or slash command into the prompt
      setInputPrompt((prev) => {
        const clean = prev.replace(/^\/\S*\s*/, "");
        const prefix = `[Use MCP Tool: ${item.item.serverName}/${item.item.name}] `;
        return clean ? `${prefix}${clean}` : prefix;
      });
    }
    setTimeout(() => chatInputRef.current?.focus(), 50);
  };

  const handleSelectDiagramMode = (item: { id: string; label: string; prompt: string; icon: string; color: string }) => {
    // Toggle off if already selected
    if (selectedDiagramMode?.id === item.id) {
      setSelectedDiagramMode(null);
    } else {
      setSelectedDiagramMode(item);
    }
    setShowMermaidMenu(false);
    setTimeout(() => {
      chatInputRef.current?.focus();
    }, 50);
  };

  const handleInsertMermaid = (snippet: string, isSnippetOnly?: boolean) => {
    if (isSnippetOnly) {
      setInputPrompt((prev) => (prev ? `${prev}\n\n${snippet}` : snippet));
    } else {
      if (inputPrompt.trim()) {
        setInputPrompt((prev) => `${prev}\n\n${snippet}`);
      } else {
        setInputPrompt(snippet);
      }
    }
    setShowMermaidMenu(false);
    setTimeout(() => {
      chatInputRef.current?.focus();
    }, 50);
  };

  // 📝 Load preset prompts from backend JSON file on local disk
  const loadPresetPrompts = async () => {
    try {
      const res = await fetch("/api/preset-prompts", { credentials: "include" });
      const data = await res.json();
      if (data.success && Array.isArray(data.prompts)) {
        setPresetPrompts(data.prompts);
      }
    } catch (err) {
      console.warn("Failed to load preset prompts from disk:", err);
    }
  };

  useEffect(() => {
    loadPresetPrompts();
  }, []);

  const handleSelectPresetPrompt = (promptText: string) => {
    if (inputPrompt.trim()) {
      setInputPrompt((prev) => `${prev}\n\n${promptText}`);
    } else {
      setInputPrompt(promptText);
    }
    setShowPresetPromptsMenu(false);
    setTimeout(() => {
      chatInputRef.current?.focus();
    }, 50);
  };

  const handleStartEditPresetPrompt = (item: { id: string; title: string; prompt: string }, e: React.MouseEvent) => {
    e.stopPropagation();
    setEditingPresetId(item.id);
    setNewPresetTitle(item.title);
    setNewPresetPrompt(item.prompt);
    setIsAddingNewPreset(true);
  };

  const handleSaveNewPresetPrompt = async () => {
    if (!newPresetTitle.trim() || !newPresetPrompt.trim()) {
      showAlert("Please enter both a title and prompt text.", "info", "Missing Fields");
      return;
    }

    let updated: { id: string; title: string; prompt: string }[];
    if (editingPresetId) {
      updated = presetPrompts.map((p) =>
        p.id === editingPresetId
          ? { ...p, title: newPresetTitle.trim(), prompt: newPresetPrompt.trim() }
          : p
      );
    } else {
      const newEntry = {
        id: `custom-${Date.now()}`,
        title: newPresetTitle.trim(),
        prompt: newPresetPrompt.trim(),
      };
      updated = [...presetPrompts, newEntry];
    }

    setPresetPrompts(updated);
    setIsAddingNewPreset(false);
    setEditingPresetId(null);
    setNewPresetTitle("");
    setNewPresetPrompt("");

    try {
      const res = await fetch("/api/preset-prompts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ prompts: updated }),
      });
      if (!res.ok) {
        let errMsg = `Server returned HTTP ${res.status}`;
        try {
          const contentType = res.headers.get("content-type");
          if (contentType && contentType.includes("application/json")) {
            const errData = await res.json();
            errMsg = errData.error || errMsg;
          } else {
            const text = await res.text();
            if (text && !text.includes("<!doctype html>")) {
              errMsg = text.slice(0, 150);
            } else {
              errMsg = `Backend endpoint /api/preset-prompts not reachable or server needs restart (HTTP ${res.status}).`;
            }
          }
        } catch (_) {}
        showAlert(errMsg, "error", "Save Failed");
        return;
      }
      const data = await res.json();
      if (!data.success) {
        showAlert(data.error || "Failed to save preset to disk.", "error", "Save Failed");
      }
    } catch (err: any) {
      console.error("Failed to save preset prompt to disk:", err);
      showAlert(err.message, "error", "Network Error");
    }
  };

  const handleReorderPresetPrompts = async (newOrdered: { id: string; title: string; prompt: string }[]) => {
    setPresetPrompts(newOrdered);
    try {
      const res = await fetch("/api/preset-prompts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ prompts: newOrdered }),
      });
      if (!res.ok) {
        console.warn(`Failed to save reordered preset prompts: HTTP ${res.status}`);
      }
    } catch (err) {
      console.error("Failed to reorder preset prompts on disk:", err);
    }
  };

  const handleDeletePresetPrompt = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const updated = presetPrompts.filter((p) => p.id !== id);
    setPresetPrompts(updated);
    try {
      const res = await fetch("/api/preset-prompts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ prompts: updated }),
      });
      if (!res.ok) {
        console.warn(`Failed to delete preset prompt: HTTP ${res.status}`);
      }
    } catch (err) {
      console.error("Failed to delete preset prompt from disk:", err);
    }
  };

  const handleReorderSessions = async (newOrderedSessions: any[]) => {
    setSavedSessions(newOrderedSessions);
    try {
      const orderedFilenames = newOrderedSessions.map((s) => s.filename);
      await fetch("/api/logs/reorder", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          orderedFilenames,
          workspace: currentWorkspace,
        }),
      });
    } catch (err) {
      console.error("Failed to save reordered sessions:", err);
    }
  };

  const fetchWorkspaces = async () => {
    try {
      const res = await fetch("/api/workspaces", {
        credentials: "include",
        signal: AbortSignal.timeout(6000),
      });
      const data = await res.json();
      if (data.workspaces) {
        setWorkspaces(data.workspaces);
      }
    } catch (err) {
      console.error("Failed to fetch workspaces:", err);
    }
  };

  const handleCreateWorkspace = async () => {
    const clean = newWsName.trim();
    if (!clean) return;
    try {
      const res = await fetch("/api/workspaces", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ name: clean }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setNewWsName("");
        setIsCreatingWs(false);
        await fetchWorkspaces();
        switchWorkspace(data.name);
        showAlert(`Workspace "${data.name}" created successfully!`, "success");
      } else {
        showAlert(`Failed to create workspace: ${data.error || "Unknown error"}`, "error");
      }
    } catch (err: any) {
      showAlert(`Error creating workspace: ${err.message || err}`, "error");
    }
  };

  const handleRenameWorkspace = async () => {
    const clean = renameWsInput.trim();
    if (!clean || clean === currentWorkspace) {
      setIsRenamingWs(false);
      return;
    }
    try {
      const res = await fetch(`/api/workspaces/${encodeURIComponent(currentWorkspace)}/rename`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ newName: clean }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setIsRenamingWs(false);
        await fetchWorkspaces();
        switchWorkspace(data.name);
        showAlert(`Workspace renamed to "${data.name}"!`, "success");
      } else {
        showAlert(`Failed to rename workspace: ${data.error || "Unknown error"}`, "error");
      }
    } catch (err: any) {
      showAlert(`Error renaming workspace: ${err.message || err}`, "error");
    }
  };

  const switchWorkspace = (wsName: string) => {
    setCurrentWorkspace(wsName);
    localStorage.setItem("active_workspace", wsName);
    startNewChat();
    fetchLogs(wsName);
    fetchCollections(wsName);
    fetchSkills(wsName);
  };

  const handleDeleteWorkspace = async (e: React.MouseEvent, wsName: string) => {
    e.stopPropagation();
    if (wsName === "default") {
      showAlert("The default workspace cannot be deleted.", "warning");
      return;
    }
    showConfirm(
      `Are you sure you want to delete workspace "${wsName}" and all its saved sessions?`,
      async () => {
        setIsDeletingWs(true);
        try {
          const res = await fetch(`/api/workspaces/${encodeURIComponent(wsName)}`, {
            method: "DELETE",
            credentials: "include",
          });
          const data = await res.json();
          if (res.ok && data.success) {
            await fetchWorkspaces();
            if (currentWorkspace === wsName) {
              switchWorkspace("default");
            }
          } else {
            showAlert(`Failed to delete workspace: ${data.error}`, "error");
          }
        } catch (err: any) {
          showAlert(`Error deleting workspace: ${err.message || err}`, "error");
        } finally {
          setIsDeletingWs(false);
        }
      },
      "Delete Workspace"
    );
  };

  const handleRenameSession = async (filename: string, newTitle: string) => {
    if (!newTitle.trim()) return;
    try {
      const res = await fetch(`/api/logs/${encodeURIComponent(filename)}/rename`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ newTitle: newTitle.trim(), workspace: currentWorkspace }),
      });
      if (res.ok) {
        setSavedSessions((prev) =>
          prev.map((s) => (s.filename === filename ? { ...s, customTitle: newTitle.trim() } : s))
        );
        setEditingSessionFile(null);
        await fetchLogs(currentWorkspace);
      } else {
        const data = await res.json();
        showAlert(`Rename failed: ${data.error || "Unknown error"}`, "error");
      }
    } catch (err: any) {
      showAlert(`Rename failed: ${err.message || err}`, "error");
    }
  };

  const addDocHash = (hash: string) => {
    setActiveDocHashes((prev) => (prev.includes(hash) ? prev : [...prev, hash]));
  };

  const removeDocHash = (hash: string) => {
    setActiveDocHashes((prev) => prev.filter((h) => h !== hash));
  };

  const showAlert = (message: string, type: "success" | "error" | "warning" | "info" = "info", title?: string) => {
    setAlertPrompt({
      message,
      type,
      title,
      isConfirm: false,
    });
  };

  const showConfirm = (
    message: string,
    onConfirm: () => void,
    title?: string,
    confirmLabel?: string
  ) => {
    setAlertPrompt({
      message,
      type: "warning",
      title: title || "Confirmation",
      isConfirm: true,
      confirmLabel: confirmLabel || "Confirm",
      onConfirm,
    });
  };

  const chatEndRef = useRef<HTMLDivElement>(null);
  const lastGeneratedTurnRef = useRef<HTMLDivElement>(null);
  const chatContainerRef = useRef<HTMLDivElement>(null);

  // 🧭 Multi-Turn Sequential Scroll Navigation (Jump up / Jump down strictly between MiniBot Responses)
  const navigateTurn = (direction: "up" | "down" = "up") => {
    // Only navigate MiniBot (assistant) responses; user prompts belong to the same sequence turn
    const assistantMessages = messages.filter((m) => m.role === "assistant" && m.id !== "welcome");
    if (assistantMessages.length === 0) {
      if (chatEndRef.current) {
        chatEndRef.current.scrollIntoView({ behavior: "smooth" });
      }
      return;
    }

    // Determine current index from activeFocusedTurnId
    const currentIndex = activeFocusedTurnId
      ? assistantMessages.findIndex((m) => m.id === activeFocusedTurnId)
      : -1;

    let targetIndex: number;

    if (direction === "up") {
      if (currentIndex === -1) {
        // First time clicking Up: step to the last assistant response
        targetIndex = assistantMessages.length - 1;
      } else if (currentIndex > 0) {
        // Step strictly 1 response turn up
        targetIndex = currentIndex - 1;
      } else {
        // Already at top: wrap to bottom response
        targetIndex = assistantMessages.length - 1;
      }
    } else {
      // Direction down
      if (currentIndex === -1) {
        // Jump to the latest response
        targetIndex = assistantMessages.length - 1;
      } else if (currentIndex < assistantMessages.length - 1) {
        // Step strictly 1 response turn down
        targetIndex = currentIndex + 1;
      } else {
        // Already at bottom: wrap to top response
        targetIndex = 0;
      }
    }

    const targetMsg = assistantMessages[targetIndex];
    if (targetMsg) {
      setActiveFocusedTurnId(targetMsg.id);
      const targetEl = document.getElementById(`msg-turn-${targetMsg.id}`);
      if (targetEl) {
        targetEl.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }
  };

  // 🧹 Dismiss card highlight immediately if user clicks anywhere or presses any key (except the up/down nav buttons)
  useEffect(() => {
    if (!activeFocusedTurnId) return;

    const handleGlobalClickOrKey = (e: Event) => {
      // If the event was triggered by clicking the up/down arrow buttons, do not dismiss
      const target = e.target as HTMLElement | null;
      if (target && target.closest(".nav-turn-btn")) {
        return;
      }
      setActiveFocusedTurnId(null);
    };

    window.addEventListener("mousedown", handleGlobalClickOrKey);
    window.addEventListener("keydown", handleGlobalClickOrKey);
    return () => {
      window.removeEventListener("mousedown", handleGlobalClickOrKey);
      window.removeEventListener("keydown", handleGlobalClickOrKey);
    };
  }, [activeFocusedTurnId]);

  // 🐙 Execute External Git CLI Synchronization (Full Sync, Push, or Pull with GitHub)
  const handleGitSync = async (
    action: "pull" | "push" | "sync" = "sync",
    message?: string
  ): Promise<{ success: boolean; output?: string; lastCommit?: string; error?: string }> => {
    if (isGitSyncing) return { success: false, error: "Sync already in progress." };
    setIsGitSyncing(true);
    try {
      const res = await fetch("/api/git/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ action, message }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        return {
          success: true,
          output: data.output || "Completed successfully.",
          lastCommit: data.lastCommit,
        };
      } else {
        return {
          success: false,
          error: data.error || "Unknown git execution error.",
        };
      }
    } catch (err: any) {
      return {
        success: false,
        error: `Network/API error during Git Sync: ${err.message || err}`,
      };
    } finally {
      setIsGitSyncing(false);
    }
  };

  // Fetch initial configuration, workspaces, collections, and active MCP tools
  useEffect(() => {
    fetchConfig();
    fetchWorkspaces();
    fetchLogs(currentWorkspace, true);
    fetchCollections(currentWorkspace);
    fetchSkills(currentWorkspace);
  }, []);

  const fetchCollections = async (wsName?: string) => {
    const ws = wsName || currentWorkspace;
    try {
      const res = await fetch(`/api/collections?workspace=${encodeURIComponent(ws)}`, {
        credentials: "include",
        signal: AbortSignal.timeout(6000),
      });
      const data = await res.json();
      if (data.collections) {
        setCollections(data.collections);
      }
    } catch (err) {
      console.error("Failed to load collections:", err);
    }
  };

  const handleCreateCollection = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const clean = newCollectionName.trim();
    if (!clean) return;
    try {
      const res = await fetch("/api/collections", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          name: clean,
          color: newCollectionColor,
          workspace: currentWorkspace,
        }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setCollections((prev) => [...prev, data.collection]);
        // Auto-expand newly created collection
        setExpandedCollections((prev) => {
          const next = { ...prev, [data.collection.id]: true };
          try {
            localStorage.setItem("minibot_expanded_collections", JSON.stringify(next));
          } catch {}
          return next;
        });
        setNewCollectionName("");
        setIsCreatingCollection(false);
        showAlert(`Collection "${data.collection.name}" created!`, "success");
      } else {
        showAlert(`Failed to create collection: ${data.error || "Unknown error"}`, "error");
      }
    } catch (err: any) {
      showAlert(`Error creating collection: ${err.message || err}`, "error");
    }
  };

  const handleUpdateCollection = async (id: string, updates: Partial<SessionCollection>) => {
    try {
      const res = await fetch(`/api/collections/${encodeURIComponent(id)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          ...updates,
          workspace: currentWorkspace,
        }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setCollections((prev) => prev.map((c) => (c.id === id ? data.collection : c)));
        if (editingCollection && editingCollection.id === id) {
          setEditingCollection(null);
        }
        if (manageCollectionModal && manageCollectionModal.id === id) {
          setManageCollectionModal(data.collection);
        }
        showAlert("Collection updated!", "success");
      } else {
        showAlert(`Failed to update collection: ${data.error || "Unknown error"}`, "error");
      }
    } catch (err: any) {
      showAlert(`Error updating collection: ${err.message || err}`, "error");
    }
  };

  const handleDeleteCollection = async (e: React.MouseEvent, col: SessionCollection) => {
    e.stopPropagation();
    showConfirm(
      `Are you sure you want to delete collection "${col.name}"? (Your session log files will NOT be deleted)`,
      async () => {
        try {
          const res = await fetch(
            `/api/collections/${encodeURIComponent(col.id)}?workspace=${encodeURIComponent(currentWorkspace)}`,
            {
              method: "DELETE",
              credentials: "include",
            }
          );
          if (res.ok) {
            setCollections((prev) => prev.filter((c) => c.id !== col.id));
            showAlert(`Collection "${col.name}" deleted.`, "info");
          } else {
            const data = await res.json();
            showAlert(`Failed to delete collection: ${data.error || "Unknown error"}`, "error");
          }
        } catch (err: any) {
          showAlert(`Error deleting collection: ${err.message || err}`, "error");
        }
      },
      "Delete Collection",
      "Confirm Delete"
    );
  };

  const handleToggleSessionInCollection = async (colId: string, sessionFile: string) => {
    try {
      const res = await fetch(`/api/collections/${encodeURIComponent(colId)}/toggle-session`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          sessionFile,
          workspace: currentWorkspace,
        }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setCollections((prev) => prev.map((c) => (c.id === colId ? data.collection : c)));
        if (manageCollectionModal && manageCollectionModal.id === colId) {
          setManageCollectionModal(data.collection);
        }
        // Refresh logs so parent-child relationships and clonedFrom metadata are immediately synced
        fetchLogs(currentWorkspace);
      } else {
        showAlert(`Failed to update collection: ${data.error || "Unknown error"}`, "error");
      }
    } catch (err: any) {
      showAlert(`Error toggling session in collection: ${err.message || err}`, "error");
    }
  };

  const handleBatchAddToCollection = async (colId: string) => {
    const targetCol = collections.find((c) => c.id === colId);
    if (!targetCol) return;

    const filesToAdd = Array.from(selectedSessionFiles);
    if (filesToAdd.length === 0) return;

    // Merge new files into collection sessionFiles without duplicates
    const updatedFiles = Array.from(new Set([...targetCol.sessionFiles, ...filesToAdd]));

    await handleUpdateCollection(colId, { sessionFiles: updatedFiles });
    // Refresh logs to guarantee hierarchical parent-child relationships render instantly
    fetchLogs(currentWorkspace);
    setSelectedSessionFiles(new Set());
    setIsMultiSelectMode(false);
    setShowBatchAssignModal(false);
    showAlert(`Added ${filesToAdd.length} cards to "${targetCol.name}"!`, "success");
  };

  const fetchLogs = async (wsName?: string, isInitialLoad?: boolean) => {
    const ws = wsName || currentWorkspace;
    try {
      const res = await fetch(`/api/logs?workspace=${encodeURIComponent(ws)}`, {
        credentials: "include",
        signal: AbortSignal.timeout(6000),
      });
      const data = await res.json();
      if (data.logs) {
        setSavedSessions(data.logs);
        // Auto-restore saved session on initial load or refresh if present in localStorage
        if (isInitialLoad) {
          try {
            const savedFile = localStorage.getItem("minibot_active_session");
            if (savedFile && data.logs.some((l: any) => l.filename === savedFile)) {
              loadSession(savedFile, ws);
            }
          } catch {}
        }
      }
    } catch (err) {
      console.error("Failed to load logs:", err);
    }
  };

  const startNewChat = () => {
    setMessages([
      {
        id: "welcome",
        role: "assistant",
        content:
          "Hello! I am your Minibot. What would you like to research or build today?",
      },
    ]);
    setActiveSessionFile(null);
    try {
      localStorage.removeItem("minibot_active_session");
    } catch {}
    setInputPrompt("");
    setCurrentStep(null);
    // Reset attachments strictly for new session
    setActiveDocHashes([]);
  };

  const loadSession = async (filename: string, wsName?: string) => {
    const ws = wsName || currentWorkspace;
    try {
      setLoading(true);
      const res = await fetch(`/api/logs/${encodeURIComponent(filename)}?workspace=${encodeURIComponent(ws)}`, {
        credentials: "include",
      });
      const data = await res.json();
      if (data.messages) {
        // Guarantee all loaded messages have isStreaming: false
        const sanitized = data.messages.map((m: any) => ({ ...m, isStreaming: false }));
        setMessages(sanitized);
        setActiveSessionFile(filename);
        try {
          localStorage.setItem("minibot_active_session", filename);
        } catch {}
        // Strictly restore only the attachments associated with this specific loaded session
        setActiveDocHashes(data.attachedDocHashes || []);
      }
    } catch (err: any) {
      showAlert(`Failed to load session:\n${err.message || err}`, "error", "Load Session Failed");
    } finally {
      setLoading(false);
    }
  };

  const deleteSession = async (e: React.MouseEvent, filename: string) => {
    e.stopPropagation(); // prevent triggering loadSession
    showConfirm(
      `Are you sure you want to permanently delete this conversation history?\nWorkspace: ${currentWorkspace}\nFilename: ${filename}\n\nThis action will remove it permanently from disk and cannot be undone!`,
      async () => {
        // Set deletion waiting state so the session card displays a spinner icon
        setDeletingSessionFile(filename);

        // If the deleted session is currently active on screen, clear it immediately
        if (activeSessionFile === filename) {
          startNewChat();
        }

        try {
          const res = await fetch(
            `/api/logs/${encodeURIComponent(filename)}?workspace=${encodeURIComponent(currentWorkspace)}`,
            { 
              method: "DELETE",
              credentials: "include",
              signal: AbortSignal.timeout(6000), // 🛡️ Prevent any hanging socket connections
            }
          );

          if (res.ok) {
            // Optimistically remove session from sidebar with 0 latency
            setSavedSessions((prev) => prev.filter((s) => s.filename !== filename));
            setCollections((prev) =>
              prev.map((col) => ({
                ...col,
                sessionFiles: col.sessionFiles.filter((f) => f !== filename),
              }))
            );

            // Re-sync logs, collections, and workspaces in parallel in the background
            await Promise.all([
              fetchLogs(currentWorkspace),
              fetchCollections(currentWorkspace),
              fetchWorkspaces(),
            ]);
          } else {
            const data = await res.json();
            // Revert list on failure
            await fetchLogs(currentWorkspace);
            showAlert(`Delete failed: ${data.error || "Unknown error"}`, "error", "Delete Failed");
          }
        } catch (err: any) {
          await fetchLogs(currentWorkspace);
          showAlert(`Delete request error: ${err.message}`, "error", "Request Error");
        } finally {
          setDeletingSessionFile(null);
        }
      },
      "Permanent Delete Confirmation",
      "Confirm Delete"
    );
  };

  /**
   * ⏪ Rollback / Reject previous output:
   * Reverts conversation to before this assistant response, restores the user's prompt
   * into the input textarea for editing/retrying, and updates the backend session file if active.
   */
  const handleRollbackTurn = (assistantMessageId: string) => {
    const assistantIndex = messages.findIndex((m) => m.id === assistantMessageId);
    if (assistantIndex === -1) return;

    const assistantMsg = messages[assistantIndex];
    // Find the corresponding user prompt directly preceding this assistant response
    let userMsgIndex = -1;
    for (let i = assistantIndex - 1; i >= 0; i--) {
      if (messages[i].role === "user") {
        userMsgIndex = i;
        break;
      }
    }

    const userPrompt = userMsgIndex !== -1 ? messages[userMsgIndex].content : "";
    const turnIndex = assistantMsg.turnIndex;

    showConfirm(
      `Roll back this conversation turn?\n\nThis will remove this response and restore your original prompt back into the input box for re-editing.`,
      async () => {
        // 1. If currently playing TTS, stop it
        if (playingMessageId === assistantMessageId) {
          stopTtsPlayback();
        }

        // 2. Restore user prompt into input field for editing
        if (userPrompt) {
          setInputPrompt(userPrompt);
        }

        // 3. Rollback local state: keep only messages before the user message (or before assistant if no user message)
        const cutoffIndex = userMsgIndex !== -1 ? userMsgIndex : assistantIndex;
        const newMessages = messages.slice(0, cutoffIndex);
        if (newMessages.length === 0) {
          setMessages([
            {
              id: "welcome",
              role: "assistant",
              content: "Hello! I am your Minibot. What would you like to research or build today?",
            },
          ]);
        } else {
          setMessages(newMessages);
        }

        // 4. Determine target session file and turnIndex to persist rollback to backend log
        const storedSession = (() => {
          try {
            return localStorage.getItem("minibot_active_session");
          } catch {
            return null;
          }
        })();
        const targetSessionFile = activeSessionFile || storedSession || (savedSessions.length > 0 ? savedSessions[0]?.filename : null);
        const targetTurn = turnIndex !== undefined ? turnIndex : Math.max(1, Math.ceil(assistantIndex / 2));

        if (targetSessionFile && targetTurn !== undefined) {
          try {
            const res = await fetch(`/api/logs/${encodeURIComponent(targetSessionFile)}/rollback-turn`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              credentials: "include",
              body: JSON.stringify({
                turnIndex: targetTurn,
                workspace: currentWorkspace,
              }),
            });
            const data = await res.json();
            if (res.ok && data.success) {
              if (data.fileDeleted) {
                setActiveSessionFile(null);
                try {
                  localStorage.removeItem("minibot_active_session");
                } catch {}
              } else {
                setActiveSessionFile(targetSessionFile);
                try {
                  localStorage.setItem("minibot_active_session", targetSessionFile);
                } catch {}
              }
              await fetchLogs(currentWorkspace);
              showAlert("Rolled back successfully. Your prompt has been restored to the input box.", "success", "Rollback Complete");
            } else {
              showAlert(`Rollback error: ${data.error || "Failed to update log file on disk"}`, "error", "Rollback Failed");
            }
          } catch (err: any) {
            console.error("Failed to sync rollback to server log:", err);
            showAlert(`Network error during rollback: ${err.message || err}`, "error", "Rollback Failed");
          }
        } else {
          showAlert("Rolled back locally. Your prompt has been restored to the input box.", "info", "Rollback Complete");
        }

        // 5. Focus input for immediate tweaking
        setTimeout(() => {
          chatInputRef.current?.focus();
        }, 100);
      },
      "Confirm Rollback",
      "Confirm Rollback"
    );
  };

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, currentStep]);

  const fetchConfig = async () => {
    try {
      const res = await fetch("/api/config", { credentials: "include" });
      const data = await res.json();
      setConfig(data);

      // If no valid LLM API key is configured yet, directly pop up the LLM setup screen
      const apiKey = data?.llm?.apiKey;
      const isConfigured = apiKey && apiKey.trim().length > 0 && !apiKey.startsWith("${");
      if (!isConfigured) {
        setShowConfig(true);
      }
      await fetchTools();
      await fetchAgentsRules();
      checkLlmReady(data.activeModelId);
    } catch (err) {
      console.error("Failed to load config:", err);
    }
  };

  const fetchTools = async (wsName?: string) => {
    try {
      const ws = wsName || currentWorkspace;
      const res = await fetch(`/api/tools?workspace=${encodeURIComponent(ws)}`, { credentials: "include" });
      const data = await res.json();
      if (data.discoveredTools) {
        setActiveToolsList(data.discoveredTools);
      }
    } catch (err) {
      console.error("Failed to fetch tools:", err);
    }
  };

  const fetchSkills = async (wsName?: string) => {
    try {
      const ws = wsName || currentWorkspace;
      const res = await fetch(`/api/skills?workspace=${encodeURIComponent(ws)}`, { credentials: "include" });
      const data = await res.json();
      if (data.skills) {
        setActiveSkillsList(data.skills);
      }
    } catch (err) {
      console.error("Failed to fetch skills:", err);
    }
  };

  const handleInstallMcpServer = async (serverData: {
    name: string;
    command?: string;
    args?: string[];
    url?: string;
    description?: string;
    scope?: "system" | "user" | "workspace";
    workspace?: string;
  }): Promise<{ success: boolean; error?: string }> => {
    try {
      const res = await fetch("/api/tools/install", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          ...serverData,
          workspace: serverData.workspace || currentWorkspace,
        }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        await fetchTools(currentWorkspace);
        await fetchConfig();
        return { success: true };
      }
      return { success: false, error: data.error || "Failed to install server" };
    } catch (err: any) {
      return { success: false, error: err.message || "Network error" };
    }
  };

  const handleDeleteMcpServer = async (serverName: string, scope: "system" | "user" | "workspace" = "system"): Promise<{ success: boolean; error?: string }> => {
    try {
      const res = await fetch(`/api/tools/${encodeURIComponent(serverName)}?scope=${encodeURIComponent(scope)}&workspace=${encodeURIComponent(currentWorkspace)}`, {
        method: "DELETE",
        credentials: "include",
      });
      const data = await res.json();
      if (res.ok && data.success) {
        await fetchTools(currentWorkspace);
        await fetchConfig();
        return { success: true };
      }
      return { success: false, error: data.error || "Failed to remove server" };
    } catch (err: any) {
      return { success: false, error: err.message || "Network error" };
    }
  };

  const handleDeleteSkill = async (skillName: string): Promise<{ success: boolean; error?: string }> => {
    try {
      const res = await fetch(`/api/skills/${encodeURIComponent(skillName)}?workspace=${encodeURIComponent(currentWorkspace)}`, {
        method: "DELETE",
        credentials: "include",
      });
      const data = await res.json();
      if (res.ok && data.success) {
        return { success: true };
      }
      return { success: false, error: data.error || "Failed to delete skill" };
    } catch (err: any) {
      return { success: false, error: err.message || "Network error" };
    }
  };

  const fetchAgentsRules = async () => {
    try {
      const res = await fetch("/api/agents-rules", { credentials: "include" });
      const data = await res.json();
      if (data.success && typeof data.content === "string") {
        setAgentsRulesContent(data.content);
      }
    } catch (err) {
      console.error("Failed to fetch AGENTS.md rules:", err);
    }
  };

  const saveAgentsRules = async () => {
    try {
      setIsSavingAgentsRules(true);
      const res = await fetch("/api/agents-rules", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ content: agentsRulesContent }),
      });
      const data = await res.json();
      if (data.success) {
        showAlert("AGENTS.md rules updated successfully!", "success", "Multi-Agent Rules Saved");
      } else {
        showAlert(data.error || "Failed to update AGENTS.md", "error", "Save Failed");
      }
    } catch (err: any) {
      showAlert(`Network error saving AGENTS.md: ${err.message}`, "error", "Save Failed");
    } finally {
      setIsSavingAgentsRules(false);
    }
  };

  const saveConfig = async () => {
    if (!config) return;

    const payload = {
      ...config,
    };

    try {
      const res = await fetch("/api/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(payload),
      });
      
      // Also persist AGENTS.md if on agents_rules tab or if content loaded
      if (agentsRulesContent) {
        await fetch("/api/agents-rules", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ content: agentsRulesContent }),
        });
      }

      if (res.ok) {
        setConfig(payload);
        showAlert("Configuration, MCP servers, and Multi-Agent rules saved successfully!", "success", "Configuration Saved");
        setShowConfig(false);
      }
    } catch (err: any) {
      showAlert(`Failed to save settings: ${err.message || "Network error"}`, "error", "Save Failed");
    }
  };

  const handleSelectActiveModel = async (modelId: string) => {
    if (!config) return;
    try {
      const matchedProfile = (config.models || []).find((m) => m.id === modelId);
      const updatedConfig: ConfigState = {
        ...config,
        activeModelId: modelId,
        llm: matchedProfile
          ? {
              baseUrl: matchedProfile.baseUrl,
              apiKey: matchedProfile.apiKey,
              model: matchedProfile.model,
              temperature: matchedProfile.temperature,
              maxTokens: matchedProfile.maxTokens ?? config.llm.maxTokens,
            }
          : config.llm,
      };
      setConfig(updatedConfig);

      const res = await fetch("/api/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          activeModelId: modelId,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.config) setConfig(data.config);
      }
      checkLlmReady(modelId);
    } catch (err) {
      console.error("Failed to switch active model:", err);
    }
  };

  const handleSaveProfiles = async (newModels: LLMProfile[], newActiveModelId?: string) => {
    if (!config) return;
    try {
      const activeId = newActiveModelId || config.activeModelId || newModels[0]?.id;
      const matchedProfile = newModels.find((m) => m.id === activeId);

      const payload = {
        models: newModels,
        activeModelId: activeId,
        llm: matchedProfile
          ? {
              baseUrl: matchedProfile.baseUrl,
              apiKey: matchedProfile.apiKey,
              model: matchedProfile.model,
              temperature: matchedProfile.temperature,
              maxTokens: matchedProfile.maxTokens ?? config.llm.maxTokens,
            }
          : config.llm,
      };

      const res = await fetch("/api/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.config) setConfig(data.config);
        showAlert("Model profiles saved successfully!", "success", "Models Updated");
      }
    } catch (err: any) {
      showAlert(`Failed to save model profiles: ${err.message}`, "error", "Save Failed");
    }
  };

  // 🎙️ Save Voice LLM API Key Only (Directly updates voice.apiKey without touching other settings)
  const saveVoiceApiKeyOnly = async (newKey: string) => {
    setIsSavingVoiceKey(true);
    try {
      const payload = {
        voice: {
          apiKey: newKey.trim(),
        },
      };
      const res = await fetch("/api/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        if (config) {
          setConfig({
            ...config,
            voice: {
              baseUrl: config.voice?.baseUrl || "https://api.minimaxi.com/v1",
              model: config.voice?.model || "speech-2.8-hd",
              voiceId: config.voice?.voiceId || "Cantonese_CuteGirl",
              speed: config.voice?.speed ?? 1.0,
              enabled: config.voice?.enabled ?? true,
              apiKey: newKey.trim() ? (newKey.trim().length > 8 ? `${newKey.trim().slice(0, 6)}...****` : "****") : "",
            },
          });
        }
        showAlert(
          ttsLang === "cantonese"
            ? "MiniMax 語音 API Key 已成功儲存！"
            : ttsLang === "mandarin"
            ? "MiniMax 語音 API Key 已成功保存！"
            : "Voice API Key saved successfully!",
          "success",
          ttsLang === "cantonese" || ttsLang === "mandarin" ? "設定已更新" : "Voice Settings Updated"
        );
        setShowVoiceKeyEditor(false);
        setCustomVoiceApiKey("");
      } else {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.error || `HTTP ${res.status}`);
      }
    } catch (err: any) {
      showAlert(
        `Failed to save Voice API Key: ${err.message || err}`,
        "error",
        "Save Failed"
      );
    } finally {
      setIsSavingVoiceKey(false);
    }
  };

  const toggleTool = (id: string) => {
    setExpandedTools((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  // 🎙️ voicemate 核心連接詞與語氣詞字典（用於延長未完句子的安靜檢測期）
  const isIncompleteSentence = (text: string): boolean => {
    if (!text) return false;
    const clean = text.trim();
    const cantoneseConnectives = [
      "同埋", "因為", "但係", "即係", "如果", "仲有", "咁樣", "然後", "或者", "諗緊",
      "所以", "其實", "即", "而", "而且", "仲未", "只要", "不過", "可能", "特別係",
      "另外", "跟住", "仲話", "先至", "咁", "呢", "啊", "呀", "喎", "嘅時候", "同"
    ];
    const mandarinConnectives = [
      "而且", "因為", "但是", "如果", "然後", "還有", "就是", "所以", "其實", "不過", "並且"
    ];
    const englishConnectives = [
      "and", "or", "because", "but", "so", "then", "if", "when", "while", "like",
      "um", "uh", "well", "although", "however", "also", "actually", "meanwhile"
    ];

    for (const c of [...cantoneseConnectives, ...mandarinConnectives]) {
      if (clean.endsWith(c)) return true;
    }
    const lower = clean.toLowerCase();
    for (const w of englishConnectives) {
      if (lower.endsWith(" " + w) || lower === w) return true;
    }
    return false;
  };

  const stopVoiceRecognition = (providedTranscript?: string) => {
    if (!recognitionRef.current && !isListening) return;
    isStoppingVoiceRef.current = true;
    setIsListening(false);

    if (silenceTimerRef.current) {
      clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }

    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {}
      recognitionRef.current = null;
    }

    const buffers = speechBuffersRef.current;
    const candidateText =
      (providedTranscript && typeof providedTranscript === "string" && providedTranscript.trim()) ||
      (buffers.previousFinal + " " + buffers.currentFinal + " " + buffers.currentInterim).trim();

    // 重設語音緩衝區
    speechBuffersRef.current = {
      previousFinal: "",
      currentFinal: "",
      currentInterim: "",
    };

    const { prefix, suffix } = speechInsertBaseRef.current;

    if (candidateText) {
      // 於游標位置插入錄音文字，不清除原有的內容
      let combined = prefix ? (prefix.endsWith(" ") ? prefix : prefix + " ") : "";
      combined += candidateText;
      if (suffix) {
        combined += (suffix.startsWith(" ") ? "" : " ") + suffix;
      }
      const newCursorPos = (prefix ? (prefix.endsWith(" ") ? prefix : prefix + " ") : "").length + candidateText.length;

      setInputPrompt(combined);
      setSttStatusText(`語音已插入：${candidateText.slice(0, 20)}${candidateText.length > 20 ? "..." : ""}`);
      setTimeout(() => setSttStatusText(""), 3500);
      setTimeout(() => {
        if (chatInputRef.current) {
          chatInputRef.current.focus();
          try {
            chatInputRef.current.setSelectionRange(newCursorPos, newCursorPos);
          } catch {}
        }
      }, 50);
    } else {
      setSttStatusText("未偵測到清晰語音");
      setTimeout(() => setSttStatusText(""), 2500);
      setTimeout(() => chatInputRef.current?.focus(), 50);
    }
    isStoppingVoiceRef.current = false;
  };

  const startVoiceRecognition = () => {
    // 檢查瀏覽器原生 SpeechRecognition 支援
    const SpeechRecognition =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

    if (!SpeechRecognition) {
      showAlert(
        "您的瀏覽器暫未支援 Web Speech API。請使用 Chrome 或 Edge 瀏覽器以使用語音轉文字功能。",
        "warning",
        "瀏覽器不支援語音輸入"
      );
      return;
    }

    // 若正在錄音中，點擊即為立即停止
    if (isListening) {
      stopVoiceRecognition();
      return;
    }

    try {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {}
      }

      speechBuffersRef.current = {
        previousFinal: "",
        currentFinal: "",
        currentInterim: "",
      };
      isStoppingVoiceRef.current = false;

      // 記下當前 inputPrompt 及游標位置，支援在 cursor 位置插入語音文字
      const currentInput = inputPrompt || "";
      let startPos = currentInput.length;
      let endPos = currentInput.length;
      if (chatInputRef.current) {
        if (typeof chatInputRef.current.selectionStart === "number") {
          startPos = chatInputRef.current.selectionStart;
          endPos = chatInputRef.current.selectionEnd ?? startPos;
        }
      }
      const prefix = currentInput.slice(0, startPos);
      const suffix = currentInput.slice(endPos);
      speechInsertBaseRef.current = {
        prefix,
        suffix,
        insertIndex: startPos,
      };

      const recognition = new SpeechRecognition();
      recognition.lang = sttLang;
      recognition.continuous = true;
      recognition.interimResults = true;

      recognition.onstart = () => {
        setIsListening(true);
        const langName = sttLang === "zh-HK" ? "🇭🇰 粵語" : sttLang === "zh-CN" ? "🇨🇳 國語" : "🇺🇸 English";
        setSttStatusText(`🎙️ 正在聆聽【${langName}】...`);
      };

      recognition.onresult = (event: any) => {
        let interim = "";
        let final = "";
        for (let i = 0; i < event.results.length; ++i) {
          if (event.results[i].isFinal) {
            final += event.results[i][0].transcript;
          } else {
            interim += event.results[i][0].transcript;
          }
        }
        speechBuffersRef.current.currentFinal = final;
        speechBuffersRef.current.currentInterim = interim;

        const spokenCandidate = (
          speechBuffersRef.current.previousFinal +
          " " +
          speechBuffersRef.current.currentFinal +
          " " +
          speechBuffersRef.current.currentInterim
        ).trim();

        if (spokenCandidate) {
          const { prefix: curPrefix, suffix: curSuffix } = speechInsertBaseRef.current;
          let previewText = curPrefix ? (curPrefix.endsWith(" ") ? curPrefix : curPrefix + " ") : "";
          previewText += spokenCandidate;
          if (curSuffix) {
            previewText += (curSuffix.startsWith(" ") ? "" : " ") + curSuffix;
          }
          // 即時同步顯示在輸入框內（在游標位置插入）
          setInputPrompt(previewText);

          const incomplete = isIncompleteSentence(spokenCandidate);
          const baseDelay = 2000; // 基礎安靜停頓 2 秒
          const effectiveDelay = incomplete ? baseDelay + 1200 : baseDelay; // 連接詞智能延長 +1.2s
          const suffixMsg = incomplete ? " (語氣未完，聆聽中...)" : ` (${(effectiveDelay / 1000).toFixed(1)}s 後自動停止)`;

          const preview = spokenCandidate.length > 25 ? "..." + spokenCandidate.slice(-25) : spokenCandidate;
          setSttStatusText(`🎙️ "${preview}"${suffixMsg}`);

          if (silenceTimerRef.current) clearTimeout(silenceTimerRef.current);
          silenceTimerRef.current = setTimeout(() => {
            stopVoiceRecognition(spokenCandidate);
          }, effectiveDelay);
        }
      };

      recognition.onerror = (e: any) => {
        console.warn("SpeechRecognition error:", e);
        if (e.error !== "no-speech") {
          setSttStatusText(`語音辨識提示: ${e.error}`);
        }
      };

      recognition.onend = () => {
        // 如果處於錄音狀態但非主動停止，則進行 keep-alive 自動續接重啟
        if (!isStoppingVoiceRef.current && isListening) {
          speechBuffersRef.current.previousFinal = (
            speechBuffersRef.current.previousFinal +
            " " +
            speechBuffersRef.current.currentFinal
          ).trim();
          speechBuffersRef.current.currentFinal = "";
          speechBuffersRef.current.currentInterim = "";
          try {
            recognition.start();
          } catch {}
        }
      };

      recognitionRef.current = recognition;
      recognition.start();
    } catch (err: any) {
      console.error("Failed to start speech recognition:", err);
      setIsListening(false);
      showAlert(`啟動語音辨識失敗: ${err.message || err}`, "error", "語音啟動失敗");
    }
  };

  // 🔊 Text-to-Speech (TTS) playback control (supports Local browser TTS and MiniMax Voice API)
  const stopTtsPlayback = (options?: { preserveProgress?: boolean }) => {
    // Abort pending TTS fetch request if still in flight
    if (ttsAbortControllerRef.current) {
      try {
        ttsAbortControllerRef.current.abort();
      } catch {}
      ttsAbortControllerRef.current = null;
    }

    // Preserve current chunk progress before tearing down queue if requested (default: true)
    if (options?.preserveProgress !== false && ttsAudioQueueRef.current && ttsAudioQueueRef.current.messageId) {
      const activeQueue = ttsAudioQueueRef.current;
      const msgId = activeQueue.messageId;
      const curIdx = activeQueue.currentIndex;
      const chunks = activeQueue.chunks || [];
      const total = chunks.length;
      if (curIdx > 0 && curIdx < total) {
        const remainingCleanText = chunks.slice(curIdx).join("\n\n");
        setTtsMessageProgress((prev) => ({
          ...prev,
          [msgId]: {
            chunkIndex: curIdx,
            totalChunks: total,
            cleanText: remainingCleanText,
          },
        }));
      }
    }

    // 🛡️ 立即失效所有待處理的非同步語音請求，徹底杜絕快速切換時舊語音重疊 (Overlap prevention)
    ttsPlaybackRequestIdRef.current++;

    // Abort and clear MiniMax chunk queue
    if (ttsAudioQueueRef.current) {
      if (ttsAudioQueueRef.current.abortController) {
        try {
          ttsAudioQueueRef.current.abortController.abort();
        } catch {}
      }
      // Revoke any preloaded blob URLs
      ttsAudioQueueRef.current.audioBlobs.forEach((url) => {
        try {
          URL.revokeObjectURL(url);
        } catch {}
      });
      ttsAudioQueueRef.current = null;
    }
    playChunkAtRef.current = null;
    playLocalChunkAtRef.current = null;
    setTtsCurrentChunkInfo(null);

    // Clear speaking keepalive interval if any
    if (ttsSpeakingTimeoutRef.current) {
      clearInterval(ttsSpeakingTimeoutRef.current);
      ttsSpeakingTimeoutRef.current = null;
    }
    if (ttsProgressTimerRef.current) {
      clearInterval(ttsProgressTimerRef.current);
      ttsProgressTimerRef.current = null;
    }
    setTtsSpeakingProgressRatio(null);
    // Clear active utterance ref and queue
    if (activeUtteranceRef.current) {
      activeUtteranceRef.current.onstart = null;
      activeUtteranceRef.current.onend = null;
      activeUtteranceRef.current.onerror = null;
      activeUtteranceRef.current.onboundary = null;
      activeUtteranceRef.current = null;
    }
    if (activeUtteranceQueueRef.current) {
      activeUtteranceQueueRef.current.forEach((u) => {
        u.onstart = null;
        u.onend = null;
        u.onerror = null;
        u.onboundary = null;
      });
      activeUtteranceQueueRef.current = [];
    }
    // Stop MiniMax audio element without triggering onerror
    if (ttsAudioRef.current) {
      try {
        ttsAudioRef.current.onerror = null;
        ttsAudioRef.current.onended = null;
        ttsAudioRef.current.ontimeupdate = null;
        ttsAudioRef.current.pause();
        ttsAudioRef.current.currentTime = 0;
        ttsAudioRef.current.removeAttribute("src");
        ttsAudioRef.current.load();
      } catch {}
      ttsAudioRef.current = null;
    }
    // Stop browser native speech synthesis
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {}
    }
    localTtsQueueRef.current = null;
    resumeLocalTtsRef.current = null;
    setPlayingMessageId(null);
    setIsTtsPaused(false);
    setIsTtsLoading(false);
  };

  // ⏭️ Skip to next chunk (Alt + → / Alt + ↓ / UI button)
  const jumpToNextChunk = () => {
    const queue = ttsAudioQueueRef.current;
    const localQueue = localTtsQueueRef.current;
    const targetMsgId = playingMessageId || activeFloatingCantoneseMessageId;

    if (queue && queue.chunks && playingMessageId) {
      const chunks = queue.chunks;
      const total = queue.totalChunks || chunks.length;
      const nextIdx = queue.currentIndex + 1;
      if (nextIdx < total) {
        // 1. 遞增序號讓進行中的非同步音訊請求立即無效
        ttsPlaybackRequestIdRef.current++;

        // 2. 徹底停止當前 HTML5 音訊
        if (ttsAudioRef.current) {
          try {
            ttsAudioRef.current.onended = null;
            ttsAudioRef.current.onerror = null;
            ttsAudioRef.current.ontimeupdate = null;
            ttsAudioRef.current.pause();
            ttsAudioRef.current.currentTime = 0;
            ttsAudioRef.current.removeAttribute("src");
            ttsAudioRef.current.load();
          } catch {}
          ttsAudioRef.current = null;
        }

        // 3. 清理進度計時器
        if (ttsProgressTimerRef.current) {
          clearInterval(ttsProgressTimerRef.current);
          ttsProgressTimerRef.current = null;
        }
        setTtsSpeakingProgressRatio(null);

        // 4. 同步更新狀態
        setTtsTranslationState((prev) => {
          if (!prev[playingMessageId]) return prev;
          return {
            ...prev,
            [playingMessageId]: {
              ...prev[playingMessageId],
              activeChunkIndex: nextIdx,
            },
          };
        });
        showAlert(`⏭️ 跳至第 ${nextIdx + 1}/${chunks.length} 段`, "info", "跳至下一段");

        // 5. 播放下一段
        playChunkAtRef.current?.(nextIdx);
      } else {
        showAlert("已經是最後一段", "info", "已到文末");
      }
    } else if (localQueue && localQueue.textChunks && playingMessageId) {
      const chunks = localQueue.textChunks;
      const nextIdx = localQueue.currentIndex + 1;
      if (nextIdx < chunks.length) {
        // 1. 遞增序號
        ttsPlaybackRequestIdRef.current++;

        // 2. 取消瀏覽器當前發音
        if (typeof window !== "undefined" && "speechSynthesis" in window) {
          try {
            window.speechSynthesis.cancel();
          } catch {}
        }
        if (activeUtteranceRef.current) {
          activeUtteranceRef.current.onstart = null;
          activeUtteranceRef.current.onend = null;
          activeUtteranceRef.current.onerror = null;
          activeUtteranceRef.current.onboundary = null;
          activeUtteranceRef.current = null;
        }
        if (activeUtteranceQueueRef.current) {
          activeUtteranceQueueRef.current.forEach((u) => {
            u.onstart = null;
            u.onend = null;
            u.onerror = null;
            u.onboundary = null;
          });
          activeUtteranceQueueRef.current = [];
        }
        if (ttsProgressTimerRef.current) {
          clearInterval(ttsProgressTimerRef.current);
          ttsProgressTimerRef.current = null;
        }
        setTtsSpeakingProgressRatio(null);

        // 3. 更新隊列索引與懸浮視窗活躍段落
        localQueue.currentIndex = nextIdx;
        setTtsTranslationState((prev) => {
          if (!prev[playingMessageId]) return prev;
          return {
            ...prev,
            [playingMessageId]: {
              ...prev[playingMessageId],
              activeChunkIndex: nextIdx,
            },
          };
        });
        showAlert(`⏭️ 跳至第 ${nextIdx + 1}/${chunks.length} 段`, "info", "跳至下一段");

        // 4. 立即從目標段落接續朗讀
        playLocalChunkAtRef.current?.(nextIdx);
      } else {
        showAlert("已經是最後一段", "info", "已到文末");
      }
    } else if (targetMsgId && ttsTranslationState[targetMsgId]) {
      const transData = ttsTranslationState[targetMsgId];
      const curIdx = transData.activeChunkIndex ?? 0;
      const total = transData.translatedChunks?.length || 1;
      const nextIdx = curIdx + 1;
      if (nextIdx < total) {
        setTtsTranslationState((prev) => ({
          ...prev,
          [targetMsgId]: {
            ...prev[targetMsgId],
            activeChunkIndex: nextIdx,
          },
        }));
        if (transData.fullTranslatedText) {
          playCantoneseTts(transData.fullTranslatedText, targetMsgId, {
            startChunkIndex: nextIdx,
            skipTranslation: true,
            customChunks: transData.translatedChunks,
          });
        }
      } else {
        showAlert("已經是最後一段", "info", "已到文末");
      }
    }
  };

  // ⏮️ Jump back to previous chunk (Alt + ← / Alt + ↑ / UI button)
  const jumpToPrevChunk = () => {
    const queue = ttsAudioQueueRef.current;
    const localQueue = localTtsQueueRef.current;
    const targetMsgId = playingMessageId || activeFloatingCantoneseMessageId;

    if (queue && queue.chunks && playingMessageId) {
      const chunks = queue.chunks;
      const prevIdx = queue.currentIndex - 1;
      if (prevIdx >= 0) {
        // 1. 遞增序號讓進行中的非同步音訊請求立即無效
        ttsPlaybackRequestIdRef.current++;

        // 2. 徹底停止當前 HTML5 音訊
        if (ttsAudioRef.current) {
          try {
            ttsAudioRef.current.onended = null;
            ttsAudioRef.current.onerror = null;
            ttsAudioRef.current.ontimeupdate = null;
            ttsAudioRef.current.pause();
            ttsAudioRef.current.currentTime = 0;
            ttsAudioRef.current.removeAttribute("src");
            ttsAudioRef.current.load();
          } catch {}
          ttsAudioRef.current = null;
        }

        // 3. 清理進度計時器
        if (ttsProgressTimerRef.current) {
          clearInterval(ttsProgressTimerRef.current);
          ttsProgressTimerRef.current = null;
        }
        setTtsSpeakingProgressRatio(null);

        // 4. 同步更新狀態
        setTtsTranslationState((prev) => {
          if (!prev[playingMessageId]) return prev;
          return {
            ...prev,
            [playingMessageId]: {
              ...prev[playingMessageId],
              activeChunkIndex: prevIdx,
            },
          };
        });
        showAlert(`⏮️ 返回第 ${prevIdx + 1}/${chunks.length} 段`, "info", "返回上一段");

        // 5. 播放上一段
        playChunkAtRef.current?.(prevIdx);
      } else {
        showAlert("已經是第一段", "info", "已在開頭");
      }
    } else if (localQueue && localQueue.textChunks && playingMessageId) {
      const chunks = localQueue.textChunks;
      const prevIdx = localQueue.currentIndex - 1;
      if (prevIdx >= 0) {
        // 1. 遞增序號
        ttsPlaybackRequestIdRef.current++;

        // 2. 取消瀏覽器當前發音
        if (typeof window !== "undefined" && "speechSynthesis" in window) {
          try {
            window.speechSynthesis.cancel();
          } catch {}
        }
        if (activeUtteranceRef.current) {
          activeUtteranceRef.current.onstart = null;
          activeUtteranceRef.current.onend = null;
          activeUtteranceRef.current.onerror = null;
          activeUtteranceRef.current.onboundary = null;
          activeUtteranceRef.current = null;
        }
        if (activeUtteranceQueueRef.current) {
          activeUtteranceQueueRef.current.forEach((u) => {
            u.onstart = null;
            u.onend = null;
            u.onerror = null;
            u.onboundary = null;
          });
          activeUtteranceQueueRef.current = [];
        }
        if (ttsProgressTimerRef.current) {
          clearInterval(ttsProgressTimerRef.current);
          ttsProgressTimerRef.current = null;
        }
        setTtsSpeakingProgressRatio(null);

        // 3. 更新隊列索引與懸浮視窗活躍段落
        localQueue.currentIndex = prevIdx;
        setTtsTranslationState((prev) => {
          if (!prev[playingMessageId]) return prev;
          return {
            ...prev,
            [playingMessageId]: {
              ...prev[playingMessageId],
              activeChunkIndex: prevIdx,
            },
          };
        });
        showAlert(`⏮️ 返回第 ${prevIdx + 1}/${chunks.length} 段`, "info", "返回上一段");

        // 4. 立即從目標段落接續朗讀
        playLocalChunkAtRef.current?.(prevIdx);
      } else {
        showAlert("已經是第一段", "info", "已在開頭");
      }
    } else if (targetMsgId && ttsTranslationState[targetMsgId]) {
      const transData = ttsTranslationState[targetMsgId];
      const curIdx = transData.activeChunkIndex ?? 0;
      const prevIdx = curIdx - 1;
      if (prevIdx >= 0) {
        setTtsTranslationState((prev) => ({
          ...prev,
          [targetMsgId]: {
            ...prev[targetMsgId],
            activeChunkIndex: prevIdx,
          },
        }));
        if (transData.fullTranslatedText) {
          playCantoneseTts(transData.fullTranslatedText, targetMsgId, {
            startChunkIndex: prevIdx,
            skipTranslation: true,
            customChunks: transData.translatedChunks,
          });
        }
      } else {
        showAlert("已經是第一段", "info", "已在開頭");
      }
    }
  };

  // ⌨️ Global keyboard shortcuts for TTS navigation (Alt + Arrow Left / Right / Up / Down)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const activeEl = document.activeElement;
      const tag = (activeEl?.tagName || "").toLowerCase();
      if (tag === "input" || tag === "textarea" || (activeEl as HTMLElement)?.isContentEditable) {
        return;
      }

      if (
        (e.altKey || e.metaKey) &&
        (e.key === "ArrowRight" || e.key === "ArrowLeft" || e.key === "ArrowDown" || e.key === "ArrowUp")
      ) {
        e.preventDefault();
        const isNext = e.key === "ArrowRight" || e.key === "ArrowDown";
        if (playingMessageId) {
          if (isNext) jumpToNextChunk();
          else jumpToPrevChunk();
        } else {
          // If not currently playing, check for open translation card to allow Alt+Arrow navigation
          const openEntry = Object.entries(ttsTranslationState).find(
            ([_, s]) => s.showBox && s.translatedChunks && s.translatedChunks.length > 0
          );
          if (openEntry) {
            const [targetMsgId, transData] = openEntry;
            const currentIdx = transData.activeChunkIndex ?? 0;
            const maxIdx = transData.translatedChunks.length - 1;
            const newIdx = isNext ? Math.min(maxIdx, currentIdx + 1) : Math.max(0, currentIdx - 1);
            setTtsTranslationState((prev) => ({
              ...prev,
              [targetMsgId]: { ...prev[targetMsgId], activeChunkIndex: newIdx },
            }));
            setTimeout(() => {
              const el = document.getElementById(`tts-chunk-${targetMsgId}-${newIdx}`);
              el?.scrollIntoView({ behavior: "smooth", block: "nearest" });
            }, 50);
            playCantoneseTts(transData.fullTranslatedText, targetMsgId, {
              startChunkIndex: newIdx,
              skipTranslation: true,
              customChunks: transData.translatedChunks,
            });
          }
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [playingMessageId, ttsTranslationState]);

  // ⏸️ Pause / On-Hold current TTS playback
  const pauseTtsPlayback = () => {
    // 1. Clear timers
    if (ttsProgressTimerRef.current) {
      clearInterval(ttsProgressTimerRef.current);
      ttsProgressTimerRef.current = null;
    }
    if (ttsSpeakingTimeoutRef.current) {
      clearInterval(ttsSpeakingTimeoutRef.current);
      ttsSpeakingTimeoutRef.current = null;
    }

    // 2. MiniMax HTML5 audio pause (smooth, non-blocking)
    if (ttsAudioRef.current) {
      try {
        ttsAudioRef.current.pause();
      } catch (err) {
        console.warn("Failed to pause HTML5 audio:", err);
      }
    }

    // 3. Local Browser SpeechSynthesis:
    // ⚠️ Chromium Windows SAPI Bug 徹底防護：在 Windows Chromium (Chrome/Edge) 環境下，
    // 調用 window.speechSynthesis.pause() 會直接鎖死音訊 IPC 執行緒，導致整頁完全白屏崩潰 (white screen freeze)。
    // 正確安全的做法：使用 window.speechSynthesis.cancel() 立即釋放執行緒，
    // 同時妥善保留 localTtsQueueRef 的當前段落進度，點擊「繼續」時直接無縫續播下一句，100% 杜絕死鎖白屏！
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      try {
        window.speechSynthesis.cancel();
      } catch (err) {
        console.warn("Failed to cancel speechSynthesis during pause:", err);
      }
    }

    setIsTtsPaused(true);
  };

  // ▶️ Resume current on-hold TTS playback
  const resumeTtsPlayback = async () => {
    // 1. MiniMax HTML5 audio resume
    if (ttsAudioRef.current && ttsAudioBlobUrlRef.current) {
      try {
        await ttsAudioRef.current.play();
        if (ttsProgressTimerRef.current) clearInterval(ttsProgressTimerRef.current);
        ttsProgressTimerRef.current = setInterval(() => {
          if (ttsAudioRef.current && !ttsAudioRef.current.paused && ttsAudioRef.current.duration > 0) {
            const r = Math.min(1, Math.max(0, ttsAudioRef.current.currentTime / ttsAudioRef.current.duration));
            setTtsSpeakingProgressRatio(r);
          }
        }, 50);
      } catch (err) {
        console.error("Failed to resume MiniMax audio:", err);
      }
    }

    // 2. Local browser speech synthesis resume (無死鎖無縫續播)
    if (resumeLocalTtsRef.current && localTtsQueueRef.current) {
      try {
        resumeLocalTtsRef.current();
      } catch (err) {
        console.error("Failed to resume Local TTS:", err);
      }
    }

    setIsTtsPaused(false);
  };

  // 🔁 Repeat last played voice without regeneration (免重新生成立即重播)
  const repeatTtsPlayback = async () => {
    const cached = lastTtsPlaybackRef.current;
    if (!cached) {
      // If nothing played yet, fall back to playing the latest assistant response
      const assistantMsgs = messages.filter((m) => m.role === "assistant" && m.content.trim());
      if (assistantMsgs.length > 0) {
        const lastMsg = assistantMsgs[assistantMsgs.length - 1];
        playCantoneseTts(lastMsg.content, lastMsg.id);
      }
      return;
    }

    // If currently playing, stop it first
    stopTtsPlayback();

    // Mode A: MiniMax with cached audio blob URL - replay instantly without re-generating!
    if (cached.engine === "minimax" && cached.audioBlobUrl) {
      try {
        setPlayingMessageId(cached.messageId);
        setIsTtsPaused(false);
        const audio = new Audio();
        ttsAudioRef.current = audio;
        ttsAudioBlobUrlRef.current = cached.audioBlobUrl;

        audio.onended = () => {
          setPlayingMessageId(null);
          setIsTtsPaused(false);
        };

        audio.onerror = (e) => {
          if (!ttsAudioRef.current) return;
          console.error("Audio playback error during repeat:", e);
          setPlayingMessageId(null);
          setIsTtsPaused(false);
        };

        audio.src = cached.audioBlobUrl;
        audio.currentTime = 0;
        await audio.play();
        return;
      } catch (err) {
        console.warn("Replay from cached blob failed, re-fetching:", err);
      }
    }

    // Mode B: Local Web Speech API or fallback - replay clean text directly without regeneration
    playCantoneseTts(cached.text, cached.messageId);
  };

  // 🎙️ 雙語對照句子資訊結構
  interface SentenceInfo {
    text: string;
    start: number;
    end: number;
    hasParagraphBreakBefore?: boolean;
  }

  // 斷句處理函數（支援英文防斷縮寫與中文標點）
  const getSentences = (text: string, isEnglish: boolean): SentenceInfo[] => {
    if (!text) return [];

    if (!isEnglish) {
      // 廣東話/中文：以中文標點（。！？；）、英文終止標點（.!? 後接空格或換行）或換行切分
      const regex = /([^。！？；\n]+?(?:[。！？；]+|\.(?=\s|$|\n)|[!?;]+|[\n]+["'」』）)]*|$))/g;
      const list: SentenceInfo[] = [];
      let m: RegExpExecArray | null;
      let lastEnd = 0;
      while ((m = regex.exec(text)) !== null) {
        const raw = m[0];
        const trimmed = raw.trim();
        if (trimmed.length > 0) {
          const gapBetween = text.slice(lastEnd, m.index);
          const hasBreak = /\n\s*\n/.test(gapBetween);
          list.push({
            text: trimmed,
            start: m.index,
            end: m.index + raw.length,
            hasParagraphBreakBefore: list.length > 0 && hasBreak,
          });
          lastEnd = m.index + raw.length;
        }
      }
      return list.length > 0 ? list : [{ text: text.trim(), start: 0, end: text.length }];
    }

    // 英文斷句：防止在 e.g., i.e., vs., etc., v1.2, 3.14, Next.js, app.ts 等技術術語的句號誤斷
    const list: SentenceInfo[] = [];
    let startIndex = 0;
    const len = text.length;

    for (let i = 0; i < len; i++) {
      const ch = text[i];
      const isNewline = ch === "\n";
      const isPunct = ch === "." || ch === "!" || ch === "?" || ch === ";";

      if (isNewline || isPunct) {
        let isSentenceEnd = false;

        if (isNewline) {
          isSentenceEnd = true;
        } else if (ch === "!" || ch === "?" || ch === ";") {
          const next = i + 1 < len ? text[i + 1] : "";
          if (!next || /\s|["')\]]/.test(next)) {
            isSentenceEnd = true;
          }
        } else if (ch === ".") {
          const next = i + 1 < len ? text[i + 1] : "";
          if (!next || /\s|["')\]]/.test(next)) {
            const prefix = text.slice(Math.max(0, i - 8), i).toLowerCase();
            const isAbbr = /\b(e\.g|i\.e|etc|vs|dr|mr|mrs|ms|inc|ltd|v|ver|no)$/i.test(prefix);
            const isInitial = /\b[a-z]$/i.test(prefix);
            const isNumber = /\d$/.test(prefix) && /^\d/.test(text.slice(i + 1, i + 3));

            if (!isAbbr && !isInitial && !isNumber) {
              isSentenceEnd = true;
            }
          }
        }

        if (isSentenceEnd) {
          let endPos = i + 1;
          while (endPos < len && /["')\]]/.test(text[endPos])) {
            endPos++;
          }
          const raw = text.slice(startIndex, endPos);
          const trimmed = raw.trim();
          if (trimmed.length > 0) {
            const rawStart = text.indexOf(trimmed, startIndex);
            const hasBreak = /\n\s*\n/.test(text.slice(Math.max(0, startIndex - 4), startIndex));
            list.push({
              text: trimmed,
              start: rawStart !== -1 ? rawStart : startIndex,
              end: endPos,
              hasParagraphBreakBefore: list.length > 0 && hasBreak,
            });
          }
          while (endPos < len && /\s/.test(text[endPos]) && text[endPos] !== "\n") {
            endPos++;
          }
          startIndex = endPos;
          i = endPos - 1;
        }
      }
    }

    if (startIndex < len) {
      const raw = text.slice(startIndex);
      const trimmed = raw.trim();
      if (trimmed.length > 0) {
        const rawStart = text.indexOf(trimmed, startIndex);
        list.push({
          text: trimmed,
          start: rawStart !== -1 ? rawStart : startIndex,
          end: len,
          hasParagraphBreakBefore: list.length > 0 && /\n\s*\n/.test(text.slice(0, rawStart)),
        });
      }
    }

    return list.length > 0 ? list : [{ text: text.trim(), start: 0, end: text.length }];
  };

  // 智能語意斷句（目標約 400 ~ 550 字/段，切在標點符號處，避免超長導致截斷）
  const splitForMiniMax = (str: string, targetLen = 450, hardMax = 650): string[] => {
    // 優先依據段落換行切分
    const paragraphs = str.split(/\n+/).map((p) => p.trim()).filter(Boolean);
    const chunks: string[] = [];
    let cur = "";

    for (const p of paragraphs) {
      if ((cur + " " + p).length <= targetLen) {
        cur += (cur ? "\n" : "") + p;
      } else {
        if (cur) {
          chunks.push(cur);
          cur = "";
        }

        if (p.length > hardMax) {
          const sentenceRegex = /[^。！？!?；;\n]+[。！？!?；;\n]+|[^。！？!?；;\n]+$/g;
          const sentences = p.match(sentenceRegex) || [p];
          let sub = "";
          for (const s of sentences) {
            if ((sub + s).length <= targetLen) {
              sub += s;
            } else {
              if (sub) chunks.push(sub.trim());
              if (s.length > hardMax) {
                const clauses = s.split(/([，,、])/);
                let clauseBuf = "";
                for (const c of clauses) {
                  if ((clauseBuf + c).length <= targetLen) {
                    clauseBuf += c;
                  } else {
                    if (clauseBuf) chunks.push(clauseBuf.trim());
                    clauseBuf = c;
                  }
                }
                sub = clauseBuf;
              } else {
                sub = s;
              }
            }
          }
          if (sub.trim()) chunks.push(sub.trim());
        } else {
          cur = p;
        }
      }
    }
    if (cur.trim()) chunks.push(cur.trim());
    return chunks.length > 0 ? chunks : [str];
  };

  // 智能語意段落切分（優先依據段落 \n\n 切分，超長段落於完整句子邊界切分，確保每段約 250 ~ 450 字，中英 1:1 對齊）
  const splitIntoSemanticSegments = (str: string, targetLen = 350, hardMax = 550): string[] => {
    const paragraphs = str.split(/\n+/).map((p) => p.trim()).filter(Boolean);
    const chunks: string[] = [];
    let cur = "";

    for (const p of paragraphs) {
      if ((cur + " " + p).length <= targetLen) {
        cur += (cur ? "\n\n" : "") + p;
      } else {
        if (cur) {
          chunks.push(cur);
          cur = "";
        }

        if (p.length > hardMax) {
          const sList = getSentences(p, true);
          let sub = "";
          for (const s of sList) {
            if ((sub + " " + s.text).length <= targetLen) {
              sub += (sub ? " " : "") + s.text;
            } else {
              if (sub.trim()) chunks.push(sub.trim());
              sub = s.text;
            }
          }
          if (sub.trim()) chunks.push(sub.trim());
        } else {
          cur = p;
        }
      }
    }
    if (cur.trim()) chunks.push(cur.trim());
    return chunks.length > 0 ? chunks : [str];
  };

  // 🌐 將訊息內容轉譯為道地香港廣東話口語，並同步更新視覺卡片狀態
  const translateMessageToCantonese = async (
    messageId: string,
    rawText: string,
    options?: { autoPlay?: boolean; targetStartChunkIndex?: number; forceShow?: boolean }
  ) => {
    const cleanText = sanitizeTextForTts(rawText, { bibleMode: ttsBibleMode, lang: ttsLang });

    if (!cleanText) return "";

    // 檢查快取中是否已有翻譯結果且分段完全對齊
    const cached = ttsTranslationState[messageId];
    const isCacheValid = Boolean(
      cached &&
      cached.fullTranslatedText &&
      Array.isArray(cached.translatedChunks) &&
      cached.translatedChunks.length > 0 &&
      (cached.isOriginalChinese || (
        Array.isArray(cached.originalChunks) &&
        cached.originalChunks.length > 0 &&
        cached.translatedChunks.length === cached.originalChunks.length
      ))
    );
    if (isCacheValid) {
      if (options?.forceShow !== false) {
        setTtsTranslationState((prev) => ({
          ...prev,
          [messageId]: {
            ...prev[messageId],
            showBox: true,
            activeChunkIndex: options?.targetStartChunkIndex ?? prev[messageId]?.activeChunkIndex ?? 0,
          },
        }));
      }
      if (options?.autoPlay) {
        playCantoneseTts(cached.fullTranslatedText, messageId, {
          startChunkIndex: options?.targetStartChunkIndex ?? 0,
          skipTranslation: true,
          customChunks: cached.translatedChunks,
        });
      }
      return cached.fullTranslatedText;
    }

    // 🇭🇰 檢查是否本身已經係純中文/廣東話：
    // 只有在中文字元比例壓倒性佔優，且英文字詞極少時，才視為無需翻譯。
    const chineseChars = cleanText.match(/[\u4e00-\u9fa5]/g) || [];
    const englishWords = cleanText.match(/[a-zA-Z]{2,}/g) || [];
    // 若英文字詞 >= 2 個，或包含任何英文且中文偏少，皆必須執行廣東話轉譯；
    // 只有中文 >= 10 字且英文字詞 < 2 個時，才視為已經係中文無需翻譯
    const isAlreadyChinese = chineseChars.length >= 10 && englishWords.length < 2;

    if (isAlreadyChinese) {
      setActiveFloatingCantoneseMessageId(messageId);
      setShowCantoneseFloatingWindow(true);
      setIsCantoneseFloatingMinimized(false);
      const chunks = splitForMiniMax(cleanText);
      setTtsTranslationState((prev) => ({
        ...prev,
        [messageId]: {
          originalText: cleanText,
          originalChunks: [], // 空陣列表示原文非英文，無需中英雙語對照
          fullTranslatedText: cleanText,
          activeChunkIndex: options?.targetStartChunkIndex ?? 0,
          translatedChunks: chunks,
          isTranslating: false,
          showBox: true,
          isOriginalChinese: true,
        },
      }));
      if (options?.autoPlay) {
        playCantoneseTts(cleanText, messageId, {
          startChunkIndex: options?.targetStartChunkIndex ?? 0,
          skipTranslation: true,
          customChunks: chunks,
        });
      }
      return cleanText;
    }

    // 🌐 英文原文：先依語意切分成英文段落，確保中英 Chunk 1:1 精準對齊
    const englishSegments = splitIntoSemanticSegments(cleanText);
    const totalSegments = englishSegments.length;

    // 在 UI 立即設定加載狀態，並開啟懸浮對照視窗
    setActiveFloatingCantoneseMessageId(messageId);
    setShowCantoneseFloatingWindow(true);
    setIsCantoneseFloatingMinimized(false);
    isTranslationAlertDismissedRef.current = false;
    setTtsTranslationProgress({
      messageId,
      percent: 0,
      current: 0,
      total: totalSegments,
    });
    setTtsTranslationState((prev) => ({
      ...prev,
      [messageId]: {
        originalText: cleanText,
        originalChunks: englishSegments,
        fullTranslatedText: "",
        activeChunkIndex: options?.targetStartChunkIndex ?? 0,
        translatedChunks: [],
        isTranslating: true,
        showBox: true,
      },
    }));

    // 僅在使用者開啟「顯示轉譯進度彈窗」選項時才彈出全螢幕遮罩視窗
    if (ttsShowTranslationAlert) {
      showAlert(
        `🌐 正在將英文內容轉為道地香港粵語口語 (0% - 共 ${totalSegments} 段)...`,
        "info",
        "粵語語音轉譯中 (Translating)"
      );
    }

    const translatedChunks: string[] = [];
    let hasStartedStreamingPlayback = false;

    try {
      if (totalSegments === 1) {
        // 單段直接快速轉譯
        const segController = new AbortController();
        const segTimeoutId = setTimeout(() => segController.abort(), 15000);
        const transRes = await fetch("/api/tts/translate-cantonese", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          signal: segController.signal,
          body: JSON.stringify({
            text: cleanText,
            segments: englishSegments,
          }),
        });
        clearTimeout(segTimeoutId);

        if (transRes.ok) {
          const transJson = await transRes.json();
          if (transJson.translatedChunks && Array.isArray(transJson.translatedChunks) && transJson.translatedChunks.length > 0) {
            translatedChunks.push(...transJson.translatedChunks);
          } else if (transJson.translatedText) {
            translatedChunks.push(transJson.translatedText);
          } else {
            translatedChunks.push(cleanText);
          }
        } else {
          translatedChunks.push(cleanText);
        }
        setTtsTranslationProgress({
          messageId,
          percent: 100,
          current: 1,
          total: 1,
        });
      } else {
        // 多段依序逐段轉譯並即時回報進度百分比，徹底杜絕長文轉譯卡死 (Progressive Translation with Percentage)

        for (let i = 0; i < totalSegments; i++) {
          const currentSeg = englishSegments[i];
          let translatedSeg = currentSeg;

          // 若該段落含有英文字詞，執行口語粵語轉譯
          const segEnglishWords = currentSeg.match(/[a-zA-Z]{2,}/g) || [];
          if (segEnglishWords.length >= 1) {
            try {
              const segController = new AbortController();
              const segTimeoutId = setTimeout(() => segController.abort(), 15000);
              const segRes = await fetch("/api/tts/translate-cantonese", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                credentials: "include",
                signal: segController.signal,
                body: JSON.stringify({
                  text: currentSeg,
                  segments: [currentSeg],
                }),
              });
              clearTimeout(segTimeoutId);

              if (segRes.ok) {
                const segJson = await segRes.json();
                if (segJson.translatedText && segJson.translatedText.trim()) {
                  translatedSeg = segJson.translatedText.trim();
                }
              }
            } catch (segErr) {
              console.warn(`Translation timed out on segment ${i + 1}/${totalSegments}, using original text:`, segErr);
            }
          }

          translatedChunks.push(translatedSeg);
          const currentPercent = Math.round(((i + 1) / totalSegments) * 100);

          setTtsTranslationProgress({
            messageId,
            percent: currentPercent,
            current: i + 1,
            total: totalSegments,
          });

          // 即時更新懸浮對照視窗，讓用戶看到各段落逐一轉譯完成
          setTtsTranslationState((prev) => ({
            ...prev,
            [messageId]: {
              ...prev[messageId],
              translatedChunks: [...translatedChunks],
              fullTranslatedText: translatedChunks.join("\n\n"),
            },
          }));

          // ⚡ 即時串流播放：第一段轉譯完畢立即啟動朗讀，後續段落邊播邊轉譯（Streaming Pipeline）
          if (options?.autoPlay && !hasStartedStreamingPlayback && i === (options.targetStartChunkIndex ?? 0)) {
            hasStartedStreamingPlayback = true;
            playCantoneseTts(translatedSeg, messageId, {
              startChunkIndex: options.targetStartChunkIndex ?? 0,
              skipTranslation: true,
              customChunks: translatedChunks,
              totalExpectedChunks: totalSegments,
            });
          }

          // 僅在使用者開啟「顯示轉譯進度彈窗」且未主動關閉時才更新彈窗
          if (ttsShowTranslationAlert && !isTranslationAlertDismissedRef.current) {
            showAlert(
              `🌐 正在將英文內容轉為道地香港粵語口語 (${currentPercent}% - 第 ${i + 1}/${totalSegments} 段)...`,
              "info",
              "粵語語音轉譯中 (Translating)"
            );
          }
        }
      }

      const fullTranslatedText = translatedChunks.join("\n\n");
      setTtsTranslationState((prev) => ({
        ...prev,
        [messageId]: {
          originalText: cleanText,
          originalChunks: englishSegments,
          fullTranslatedText,
          activeChunkIndex: options?.targetStartChunkIndex ?? 0,
          translatedChunks,
          isTranslating: false,
          showBox: true,
        },
      }));
      setTtsTranslationProgress(null);

      if (ttsShowTranslationAlert && !isTranslationAlertDismissedRef.current) {
        showAlert("✅ 粵語口語翻譯已完成 (100%)，已為您在懸浮視窗中展開對照！", "success", "轉譯完成");
      }

      if (options?.autoPlay && !hasStartedStreamingPlayback) {
        playCantoneseTts(fullTranslatedText, messageId, {
          startChunkIndex: options?.targetStartChunkIndex ?? 0,
          skipTranslation: true,
          customChunks: translatedChunks,
          totalExpectedChunks: totalSegments,
        });
      }

      return fullTranslatedText;
    } catch (err: any) {
      console.warn("TTS Cantonese translation failed:", err);
      showAlert(`粵語轉譯超時或出錯: ${err.message || err}，已自動切換為直接以原文朗讀。`, "warning", "轉譯備援");
      setTtsTranslationProgress(null);
      setTtsTranslationState((prev) => ({
        ...prev,
        [messageId]: {
          ...prev[messageId],
          isTranslating: false,
          showBox: false,
        },
      }));
      if (options?.autoPlay) {
        playCantoneseTts(cleanText, messageId, {
          startChunkIndex: options?.targetStartChunkIndex ?? 0,
          skipTranslation: true,
        });
      }
      return cleanText;
    }
  };

  // 📥 匯出語音為 MP3 音訊檔案 (Export Voice Output to MP3)
  const [exportingAudioMsgId, setExportingAudioMsgId] = useState<string | null>(null);

  const exportVoiceToMp3 = async (messageId: string, customText?: string) => {
    if (exportingAudioMsgId) return;
    try {
      setExportingAudioMsgId(messageId);
      showAlert("⏳ 正在合成與準備語音 MP3 檔案，請稍候...", "info", "語音匯出中");

      // 1. 取得朗讀文字
      let textToExport = customText;
      if (!textToExport) {
        const transState = ttsTranslationState[messageId];
        if (transState && transState.fullTranslatedText) {
          textToExport = transState.fullTranslatedText;
        } else {
          const msg = messages.find((m) => m.id === messageId);
          textToExport = msg?.content || "";
        }
      }

      // 2. 清理 HTML 與 Markdown 標記（並依設定格式化聖經經文）
      const cleanText = sanitizeTextForTts(textToExport, { bibleMode: ttsBibleMode, lang: ttsLang });

      if (!cleanText) {
        showAlert("此訊息沒有可供匯出的語音文字內容。", "warning", "無法匯出");
        setExportingAudioMsgId(null);
        setExportingAudioProgress(null);
        return;
      }

      // 3. 取得要合成的段落 chunks (與 MiniMax 播放完全一致)
      const cachedChunks = ttsTranslationState[messageId]?.translatedChunks;
      const currentQueue = ttsAudioQueueRef.current;
      const isCurrentQueueSameMsg = currentQueue && currentQueue.messageId === messageId;

      // 檢查是否所有分段皆已在播放時完整快取
      const hasAllCachedBlobs = Boolean(
        isCurrentQueueSameMsg &&
        cachedChunks &&
        cachedChunks.length > 0 &&
        cachedChunks.every((_, idx) => currentQueue.audioBlobs.has(idx))
      );

      // 若已完整快取，直接使用快取分段秒速拼裝；
      // 若尚未完全快取，為匯出特別採用較大段落（1600~2200 字），大幅減少請求次數，徹底杜絕 MiniMax RPM 頻率限制
      const chunks = (hasAllCachedBlobs && cachedChunks)
        ? cachedChunks
        : splitForMiniMax(cleanText, 1600, 2200);

      // 4. 逐段取得 MP3 音訊 Blob（優先使用已快取的分段，若未快取則向 /api/tts 請求並帶自動重試機制）
      const mp3Blobs: Blob[] = [];

      for (let i = 0; i < chunks.length; i++) {
        let chunkBlob: Blob | null = null;
        const currentPct = Math.round(((i + 1) / chunks.length) * 100);
        setExportingAudioProgress({
          messageId,
          percent: currentPct,
          current: i + 1,
          total: chunks.length,
        });
        showAlert(`⏳ 正在合成語音 MP3 (${currentPct}% - 第 ${i + 1}/${chunks.length} 段)...`, "info", "語音匯出中");

        // 若當前播放佇列中已持有該段 blob URL，直接 fetch 本地 blob 取得二進制資料
        if (hasAllCachedBlobs && isCurrentQueueSameMsg && currentQueue.audioBlobs.has(i)) {
          const blobUrl = currentQueue.audioBlobs.get(i)!;
          try {
            const r = await fetch(blobUrl);
            if (r.ok) {
              chunkBlob = await r.blob();
            }
          } catch {}
        }

        // 若無快取，向 /api/tts 請求合成，並加入請求間隔與自動重試防禦
        if (!chunkBlob) {
          // 多段請求之間緩衝 800ms，避免突發併發觸發 RPM
          if (i > 0) {
            await new Promise((r) => setTimeout(r, 800));
          }

          let attempt = 0;
          const maxRetries = 3;
          while (attempt < maxRetries && !chunkBlob) {
            attempt++;
            try {
              const res = await fetch("/api/tts", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                credentials: "include",
                body: JSON.stringify({
                  text: chunks[i],
                  voiceId: ttsVoiceId || "Cantonese_CuteGirl",
                  speed: ttsSpeed || 1.0,
                  vol: 1.0,
                  pitch: 0,
                  timeout: 60,
                }),
              });

              if (!res.ok) {
                const errJson = await res.json().catch(() => ({}));
                const errMsg = errJson.error || `HTTP ${res.status}`;
                const isRpm = errMsg.toLowerCase().includes("rate limit") || errMsg.toLowerCase().includes("rpm") || res.status === 429;
                if (isRpm && attempt < maxRetries) {
                  showAlert(`⏳ 遇到 API 頻率限制 (RPM)，正在自動等待重試 (第 ${attempt}/${maxRetries} 次)...`, "info", "等待頻率限制");
                  await new Promise((r) => setTimeout(r, attempt * 2500));
                  continue;
                }
                throw new Error(errMsg);
              }

              const blob = await res.blob();
              if (!blob || blob.size === 0) throw new Error("Empty audio response");
              chunkBlob = blob;
            } catch (fetchErr: any) {
              const errMsg = String(fetchErr?.message || "");
              const isRpm = errMsg.toLowerCase().includes("rate limit") || errMsg.toLowerCase().includes("rpm");
              if (isRpm && attempt < maxRetries) {
                showAlert(`⏳ 遇到 API 頻率限制 (RPM)，正在自動等待重試 (第 ${attempt}/${maxRetries} 次)...`, "info", "等待頻率限制");
                await new Promise((r) => setTimeout(r, attempt * 2500));
                continue;
              }
              throw fetchErr;
            }
          }
        }

        if (chunkBlob && chunkBlob.size > 0) {
          mp3Blobs.push(chunkBlob);
        }
      }

      if (mp3Blobs.length === 0) {
        throw new Error("未能獲取任何音訊數據");
      }

      // 5. 合併所有 MP3 Blobs 為單一完整 MP3 檔案
      // MP3 格式由獨立自包含音訊幀（MPEG Audio Frames）組成，二進制串接後即可被任何播放器完整無縫連播
      const finalMp3Blob = new Blob(mp3Blobs, { type: "audio/mpeg" });
      const downloadUrl = URL.createObjectURL(finalMp3Blob);

      const timestamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
      const filename = `minibot-voice-${messageId.slice(0, 8)}-${timestamp}.mp3`;

      const a = document.createElement("a");
      a.href = downloadUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);

      setTimeout(() => {
        URL.revokeObjectURL(downloadUrl);
      }, 10000);

      showAlert(`🎉 語音已成功匯出為 MP3 檔案 (100% - ${(finalMp3Blob.size / 1024).toFixed(1)} KB)！`, "success", "匯出成功");
    } catch (err: any) {
      console.error("Export MP3 failed:", err);
      showAlert(`匯出語音 MP3 失敗: ${err.message || err}`, "warning", "匯出失敗");
    } finally {
      setExportingAudioMsgId(null);
      setExportingAudioProgress(null);
    }
  };

  const playCantoneseTts = async (
    text: string,
    messageId: string,
    options?: {
      startChunkIndex?: number;
      skipTranslation?: boolean;
      customChunks?: string[];
      totalExpectedChunks?: number;
    }
  ) => {
    // If clicking on currently playing message without chunk jump request, toggle stop playback
    if (playingMessageId === messageId && options?.startChunkIndex === undefined) {
      stopTtsPlayback();
      return;
    }

    // Stop any previous playback completely
    stopTtsPlayback();

    // Clean markdown, HTML and thinking tags to extract clean readable text (plus optional Bible verse formatting)
    const cleanText = sanitizeTextForTts(text, { bibleMode: ttsBibleMode, lang: ttsLang });

    // If AI is still streaming, prompt user to wait
    const targetMsg = messages.find((m) => m.id === messageId);
    if ((targetMsg && targetMsg.isStreaming) || (loading && targetMsg && targetMsg.role === "assistant" && !targetMsg.content.trim())) {
      showAlert("Waiting for AI response to finish generating... Please wait a moment before reading aloud.", "info", "Waiting for AI response");
      return;
    }

    if (!cleanText) {
      if (loading || (targetMsg && targetMsg.isStreaming)) {
        showAlert("Waiting for AI to generate content... (Waiting for response)", "info", "Preparing Voice");
      } else {
        showAlert("This message does not contain readable text yet. (TTS composing)", "info", "TTS Queued");
      }
      return;
    }

    // 🌐 Optional Translation: If TTS language is Cantonese, user enabled translation, and text contains English
    let textToSpeak = cleanText;
    let customChunksToUse = options?.customChunks;

    if (!options?.skipTranslation && ttsTranslateEnglish && ttsLang === "cantonese") {
      const cached = ttsTranslationState[messageId];
      const isCacheValid = Boolean(
        cached &&
        cached.fullTranslatedText &&
        Array.isArray(cached.translatedChunks) &&
        cached.translatedChunks.length > 0 &&
        (cached.isOriginalChinese || (
          Array.isArray(cached.originalChunks) &&
          cached.originalChunks.length > 0 &&
          cached.translatedChunks.length === cached.originalChunks.length
        ))
      );
      if (isCacheValid) {
        textToSpeak = cached.fullTranslatedText;
        if (!customChunksToUse && cached.translatedChunks && cached.translatedChunks.length > 0) {
          customChunksToUse = cached.translatedChunks;
        }
      } else {
        const chineseChars = cleanText.match(/[\u4e00-\u9fa5]/g) || [];
        const englishWords = cleanText.match(/[a-zA-Z]{2,}/g) || [];
        // 若英文字詞 >= 2 個，或包含任何英文且中文偏少，皆必須執行廣東話轉譯
        const isAlreadyChinese = chineseChars.length >= 10 && englishWords.length < 2;
        const isEnglishDominant = !isAlreadyChinese && (englishWords.length >= 1 || cleanText.length > 0);

        if (isEnglishDominant) {
          await translateMessageToCantonese(messageId, cleanText, {
            autoPlay: true,
            targetStartChunkIndex: options?.startChunkIndex,
            forceShow: true,
          });
          return;
        } else {
          // 本身已為中文，直接初始化懸浮對照視窗狀態並直接朗讀
          const chunks = splitForMiniMax(cleanText);
          setActiveFloatingCantoneseMessageId(messageId);
          setTtsTranslationState((prev) => ({
            ...prev,
            [messageId]: {
              originalText: cleanText,
              originalChunks: [],
              fullTranslatedText: cleanText,
              activeChunkIndex: options?.startChunkIndex ?? 0,
              translatedChunks: chunks,
              isTranslating: false,
              showBox: true,
              isOriginalChinese: true,
            },
          }));
        }
      }
    }

    // Mode 1: Local Browser Native TTS (supports Cantonese / Mandarin / English / multi-voice / speed)
    if (ttsEngine === "local") {
      if (typeof window === "undefined" || !("speechSynthesis" in window)) {
        showAlert("Your browser does not support Web Speech Synthesis API.", "warning", "TTS Unavailable");
        return;
      }

      setPlayingMessageId(messageId);
      lastTtsPlaybackRef.current = {
        messageId,
        text: textToSpeak,
        engine: "local",
        audioBlobUrl: null,
      };

      const targetLang = ttsLang === "cantonese" ? "zh-HK" : ttsLang === "mandarin" ? "zh-CN" : "en-US";
      const voices = window.speechSynthesis.getVoices();

      // 1. If user explicitly picked a voice URI, apply it
      let selectedVoice: SpeechSynthesisVoice | undefined;
      if (localTtsVoiceURI) {
        selectedVoice = voices.find((v) => v.voiceURI === localTtsVoiceURI);
      }
      // 2. Otherwise find best match for current language
      if (!selectedVoice) {
        if (ttsLang === "cantonese") {
          selectedVoice =
            voices.find((v) => v.lang === "zh-HK" || v.lang === "yue-Hant-HK" || v.lang.startsWith("zh-HK")) ||
            voices.find((v) => v.lang === "zh-TW" || v.lang === "zh-CN");
        } else if (ttsLang === "mandarin") {
          selectedVoice =
            voices.find((v) => v.lang === "zh-CN" || v.lang === "zh-TW" || (v.lang.startsWith("zh") && !v.lang.includes("HK"))) ||
            voices.find((v) => v.lang.startsWith("zh"));
        } else {
          selectedVoice =
            voices.find((v) => v.lang.startsWith("en-US") || v.lang.startsWith("en-GB") || v.lang.startsWith("en"));
        }
      }

      // Split text into reasonable chunks (~120-180 characters) by punctuation to prevent
      // Google / Chromium network-based voices from failing or silently aborting on long text
      const splitIntoChunks = (str: string, maxLen = 140): string[] => {
        // Regex matches sentences ending with common Chinese or English punctuation
        const regex = /[^。！？!?；;\n]+[。！？!?；;\n]+|[^。！？!?；;\n]+$/g;
        const rawSentences = str.match(regex) || [str];
        const chunks: string[] = [];
        let currentChunk = "";

        for (const s of rawSentences) {
          const trimmed = s.trim();
          if (!trimmed) continue;
          if (currentChunk.length + trimmed.length <= maxLen) {
            currentChunk += (currentChunk ? " " : "") + trimmed;
          } else {
            if (currentChunk) chunks.push(currentChunk);
            if (trimmed.length > maxLen) {
              // Further split very long sentence by commas or pauses
              const subParts = trimmed.split(/([，,、])/);
              let subChunk = "";
              for (const part of subParts) {
                if (subChunk.length + part.length <= maxLen) {
                  subChunk += part;
                } else {
                  if (subChunk.trim()) chunks.push(subChunk.trim());
                  subChunk = part;
                }
              }
              currentChunk = subChunk.trim();
            } else {
              currentChunk = trimmed;
            }
          }
        }
        if (currentChunk.trim()) {
          chunks.push(currentChunk.trim());
        }
        return chunks.length > 0 ? chunks : [str];
      };

      const textChunks = customChunksToUse && customChunksToUse.length > 0 ? customChunksToUse : splitIntoChunks(textToSpeak);

      localTtsQueueRef.current = {
        messageId,
        textChunks,
        totalExpectedChunks: options?.totalExpectedChunks || textChunks.length,
        currentIndex: options?.startChunkIndex || 0,
        selectedVoice,
        targetLang,
      };

      const startLocalPlayback = (startIndex: number) => {
        if (!localTtsQueueRef.current) return;
        const currentReqId = ++ttsPlaybackRequestIdRef.current;
        localTtsQueueRef.current.currentIndex = startIndex;

        const cleanupUtterance = () => {
          if (currentReqId !== ttsPlaybackRequestIdRef.current) return;
          if (ttsProgressTimerRef.current) {
            clearInterval(ttsProgressTimerRef.current);
            ttsProgressTimerRef.current = null;
          }
          if (ttsSpeakingTimeoutRef.current) {
            clearInterval(ttsSpeakingTimeoutRef.current);
            ttsSpeakingTimeoutRef.current = null;
          }
          setTtsSpeakingProgressRatio(null);
          activeUtteranceRef.current = null;
          if (activeUtteranceQueueRef.current) {
            activeUtteranceQueueRef.current = [];
          }
          localTtsQueueRef.current = null;
          resumeLocalTtsRef.current = null;
          playLocalChunkAtRef.current = null;
          setPlayingMessageId(null);
          setIsTtsPaused(false);
        };

        const totalExpected = options?.totalExpectedChunks || localTtsQueueRef.current.textChunks.length;

        // ⚡ 支援邊轉譯邊朗讀的串流播放（Streaming Local TTS）
        if (options?.totalExpectedChunks && options.totalExpectedChunks > 1) {
          const playLocalChunk = async (chunkIdx: number) => {
            if (currentReqId !== ttsPlaybackRequestIdRef.current || !localTtsQueueRef.current) return;
            if (chunkIdx >= totalExpected) {
              cleanupUtterance();
              return;
            }

            // ⏳ 若該段落仍在串流轉譯中，等待轉譯產出
            while (!localTtsQueueRef.current.textChunks[chunkIdx] && currentReqId === ttsPlaybackRequestIdRef.current && localTtsQueueRef.current) {
              await new Promise((r) => setTimeout(r, 80));
            }
            if (currentReqId !== ttsPlaybackRequestIdRef.current || !localTtsQueueRef.current) return;
            const chunk = localTtsQueueRef.current.textChunks[chunkIdx];
            if (!chunk) {
              cleanupUtterance();
              return;
            }

            localTtsQueueRef.current.currentIndex = chunkIdx;
            setTtsTranslationState((prev) => {
              if (!prev[messageId]) return prev;
              return {
                ...prev,
                [messageId]: {
                  ...prev[messageId],
                  activeChunkIndex: chunkIdx,
                },
              };
            });

            const u = new SpeechSynthesisUtterance(chunk);
            u.rate = ttsSpeed || 1.0;
            u.pitch = 1.0;
            if (selectedVoice) {
              u.voice = selectedVoice;
              u.lang = selectedVoice.lang || targetLang;
            } else {
              u.lang = targetLang;
            }

            u.onstart = () => {
              if (currentReqId !== ttsPlaybackRequestIdRef.current) return;
              if (ttsProgressTimerRef.current) {
                clearInterval(ttsProgressTimerRef.current);
                ttsProgressTimerRef.current = null;
              }
              setTtsSpeakingProgressRatio(0);

              const startTime = Date.now();
              const isZh = targetLang.startsWith("zh") || targetLang.startsWith("yue");
              const charsPerSec = isZh ? 4.2 : 16;
              const currentSpeed = ttsSpeed || 1.0;
              const estimatedDurationMs = Math.max(600, (chunk.length / (charsPerSec * currentSpeed)) * 1000);

              ttsProgressTimerRef.current = setInterval(() => {
                if (currentReqId !== ttsPlaybackRequestIdRef.current) return;
                const elapsed = Date.now() - startTime;
                const ratio = Math.min(0.98, elapsed / estimatedDurationMs);
                setTtsSpeakingProgressRatio(ratio);
              }, 50);
            };

            u.onboundary = (e) => {
              if (currentReqId !== ttsPlaybackRequestIdRef.current) return;
              if (e.charIndex !== undefined && chunk.length > 0) {
                setTtsSpeakingProgressRatio(Math.min(1, Math.max(0, e.charIndex / chunk.length)));
              }
            };

            u.onend = () => {
              if (currentReqId !== ttsPlaybackRequestIdRef.current) return;
              if (ttsProgressTimerRef.current) {
                clearInterval(ttsProgressTimerRef.current);
                ttsProgressTimerRef.current = null;
              }
              setTtsSpeakingProgressRatio(1.0);
              playLocalChunk(chunkIdx + 1);
            };

            u.onerror = (e) => {
              if (currentReqId !== ttsPlaybackRequestIdRef.current) return;
              if (e.error === "canceled" || e.error === "interrupted") return;
              console.warn("Local TTS error on chunk", chunkIdx, e);
              cleanupUtterance();
            };

            activeUtteranceRef.current = u;
            activeUtteranceQueueRef.current = [u];
            try {
              window.speechSynthesis.cancel();
              window.speechSynthesis.speak(u);
            } catch (speakErr) {
              console.error("speechSynthesis.speak error:", speakErr);
              cleanupUtterance();
            }
          };

          playLocalChunk(startIndex);
          return;
        }

        const remainingChunks = localTtsQueueRef.current.textChunks.slice(startIndex);
        if (remainingChunks.length === 0) {
          cleanupUtterance();
          return;
        }

        const utterances: SpeechSynthesisUtterance[] = remainingChunks.map((chunk, relIdx) => {
          const absIdx = startIndex + relIdx;
          const u = new SpeechSynthesisUtterance(chunk);
          u.rate = ttsSpeed || 1.0;
          u.pitch = 1.0;
          if (selectedVoice) {
            u.voice = selectedVoice;
            u.lang = selectedVoice.lang || targetLang;
          } else {
            u.lang = targetLang;
          }

          u.onstart = () => {
            if (currentReqId !== ttsPlaybackRequestIdRef.current) return;
            if (localTtsQueueRef.current) {
              localTtsQueueRef.current.currentIndex = absIdx;
            }
            setTtsTranslationState((prev) => {
              if (!prev[messageId]) return prev;
              return {
                ...prev,
                [messageId]: {
                  ...prev[messageId],
                  activeChunkIndex: absIdx,
                },
              };
            });

            if (ttsProgressTimerRef.current) {
              clearInterval(ttsProgressTimerRef.current);
              ttsProgressTimerRef.current = null;
            }
            setTtsSpeakingProgressRatio(0);

            const startTime = Date.now();
            const isZh = targetLang.startsWith("zh") || targetLang.startsWith("yue");
            // Standard reading speed: ~4.2 Chinese chars/sec or ~16 English chars/sec
            const charsPerSec = isZh ? 4.2 : 16;
            const currentSpeed = ttsSpeed || 1.0;
            const estimatedDurationMs = Math.max(600, (chunk.length / (charsPerSec * currentSpeed)) * 1000);

            ttsProgressTimerRef.current = setInterval(() => {
              if (currentReqId !== ttsPlaybackRequestIdRef.current) return;
              const elapsed = Date.now() - startTime;
              const ratio = Math.min(0.98, elapsed / estimatedDurationMs);
              setTtsSpeakingProgressRatio(ratio);
            }, 50);
          };

          u.onboundary = (e) => {
            if (currentReqId !== ttsPlaybackRequestIdRef.current) return;
            if (e.charIndex !== undefined && chunk.length > 0) {
              setTtsSpeakingProgressRatio(Math.min(1, Math.max(0, e.charIndex / chunk.length)));
            }
          };

          // Only cleanup when the last sentence chunk completes
          if (relIdx === remainingChunks.length - 1) {
            u.onend = () => {
              if (currentReqId !== ttsPlaybackRequestIdRef.current) return;
              if (ttsProgressTimerRef.current) {
                clearInterval(ttsProgressTimerRef.current);
                ttsProgressTimerRef.current = null;
              }
              setTtsSpeakingProgressRatio(1.0);
              cleanupUtterance();
            };
          } else {
            u.onend = () => {
              if (currentReqId !== ttsPlaybackRequestIdRef.current) return;
              if (ttsProgressTimerRef.current) {
                clearInterval(ttsProgressTimerRef.current);
                ttsProgressTimerRef.current = null;
              }
              setTtsSpeakingProgressRatio(1.0);
              // Point activeUtteranceRef to next utterance in queue
              activeUtteranceRef.current = utterances[relIdx + 1] || null;
            };
          }

          u.onerror = (e) => {
            if (currentReqId !== ttsPlaybackRequestIdRef.current) return;
            // Cancel or interrupted caused by user pressing pause or stop is intentional
            if (e.error === "canceled" || e.error === "interrupted") {
              return;
            }
            console.warn("Local TTS error on chunk", absIdx, e);
            cleanupUtterance();
          };

          return u;
        });

        // Keep strong references in queue to prevent Chromium garbage collection bug
        activeUtteranceQueueRef.current = utterances;
        activeUtteranceRef.current = utterances[0] || null;

        // Chrome speech synthesis paused bug workaround: keep resume pulsing during playback
        if (ttsSpeakingTimeoutRef.current) {
          clearInterval(ttsSpeakingTimeoutRef.current);
        }
        ttsSpeakingTimeoutRef.current = setInterval(() => {
          if (currentReqId !== ttsPlaybackRequestIdRef.current) return;
          if (window.speechSynthesis.speaking) {
            window.speechSynthesis.pause();
            window.speechSynthesis.resume();
          } else if (!window.speechSynthesis.pending && !window.speechSynthesis.speaking) {
            if (ttsSpeakingTimeoutRef.current) {
              clearInterval(ttsSpeakingTimeoutRef.current);
              ttsSpeakingTimeoutRef.current = null;
            }
          }
        }, 10000);

        // In Chrome/Edge, cancel preceding utterance then speak queue with a safe delay
        try {
          window.speechSynthesis.cancel();
        } catch {}

        setTimeout(() => {
          if (currentReqId !== ttsPlaybackRequestIdRef.current) return;
          try {
            window.speechSynthesis.resume();
            utterances.forEach((u) => {
              window.speechSynthesis.speak(u);
            });
          } catch (err) {
            console.error("speechSynthesis.speak error:", err);
            cleanupUtterance();
          }
        }, 50);
      };

      playLocalChunkAtRef.current = (index: number) => startLocalPlayback(index);
      resumeLocalTtsRef.current = () => {
        const curIdx = localTtsQueueRef.current?.currentIndex ?? 0;
        startLocalPlayback(curIdx);
      };

      startLocalPlayback(options?.startChunkIndex || 0);
      return;
    }

    // Mode 2: MiniMax Speech-2.8-HD Neural Voice API
    const minimaxChunks = customChunksToUse && customChunksToUse.length > 0 ? customChunksToUse : splitForMiniMax(textToSpeak);
    const totalChunks = options?.totalExpectedChunks || minimaxChunks.length;

    const abortController = new AbortController();
    ttsAbortControllerRef.current = abortController;

    const queueState = {
      chunks: minimaxChunks,
      totalChunks,
      currentIndex: options?.startChunkIndex || 0,
      audioBlobs: new Map<number, string>(),
      isFetching: new Set<number>(),
      messageId,
      abortController,
    };
    ttsAudioQueueRef.current = queueState;
    setPlayingMessageId(messageId);
    setTtsCurrentChunkInfo({ current: (options?.startChunkIndex || 0) + 1, total: totalChunks });

    // 單段音訊請求輔助函數
    const fetchChunkAudio = async (index: number): Promise<string | null> => {
      if (index >= totalChunks || queueState.abortController?.signal.aborted) return null;
      if (queueState.audioBlobs.has(index)) {
        return queueState.audioBlobs.get(index)!;
      }
      if (queueState.isFetching.has(index)) {
        // 等待正在請求中的完成
        while (queueState.isFetching.has(index) && !queueState.abortController?.signal.aborted) {
          await new Promise((r) => setTimeout(r, 100));
        }
        return queueState.audioBlobs.get(index) || null;
      }

      // ⏳ 若該段落仍在串流轉譯中（Streaming Translation），等待文字轉譯產出
      while (!queueState.chunks[index] && !queueState.abortController?.signal.aborted) {
        await new Promise((r) => setTimeout(r, 80));
      }
      if (!queueState.chunks[index] || queueState.abortController?.signal.aborted) return null;

      queueState.isFetching.add(index);
      try {
        const res = await fetch("/api/tts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          signal: queueState.abortController?.signal,
          body: JSON.stringify({
            text: queueState.chunks[index],
            voiceId: ttsVoiceId || "Cantonese_CuteGirl",
            speed: ttsSpeed || 1.0,
            vol: 1.0,
            pitch: 0,
            timeout: ttsTimeout || 30,
          }),
        });

        if (queueState.abortController?.signal.aborted) return null;
        if (!res.ok) {
          const errJson = await res.json().catch(() => ({}));
          throw new Error(errJson.error || `HTTP ${res.status}`);
        }

        const blob = await res.blob();
        if (queueState.abortController?.signal.aborted) return null;
        if (!blob || blob.size === 0) throw new Error("Empty audio response");

        const blobUrl = URL.createObjectURL(blob);
        queueState.audioBlobs.set(index, blobUrl);
        return blobUrl;
      } catch (err: any) {
        if (queueState.abortController?.signal.aborted) return null;
        console.error(`Failed to fetch TTS chunk ${index + 1}/${totalChunks}:`, err);
        throw err;
      } finally {
        queueState.isFetching.delete(index);
      }
    };

    // 播放指定段落，並同時在背景預載下一段落（Pipeline Double Buffering）
    const playChunkAt = async (index: number) => {
      const currentReqId = ++ttsPlaybackRequestIdRef.current;
      playChunkAtRef.current = playChunkAt;
      if (queueState.abortController?.signal.aborted || currentReqId !== ttsPlaybackRequestIdRef.current) return;
      if (index >= totalChunks) {
        // 全文朗讀完成
        if (ttsProgressTimerRef.current) {
          clearInterval(ttsProgressTimerRef.current);
          ttsProgressTimerRef.current = null;
        }
        setTtsSpeakingProgressRatio(null);
        setPlayingMessageId(null);
        setIsTtsPaused(false);
        setTtsCurrentChunkInfo(null);
        playChunkAtRef.current = null;
        setTtsMessageProgress((prev) => {
          const cp = { ...prev };
          delete cp[messageId];
          return cp;
        });
        return;
      }

      queueState.currentIndex = index;
      setTtsCurrentChunkInfo({ current: index + 1, total: totalChunks });

      // ⏳ 若當前段落文字仍在串流轉譯中，在 UI 顯示等待並等待轉譯產出
      if (!queueState.chunks[index]) {
        setIsTtsLoading(true);
        while (!queueState.chunks[index] && !queueState.abortController?.signal.aborted && currentReqId === ttsPlaybackRequestIdRef.current) {
          await new Promise((r) => setTimeout(r, 80));
        }
        setIsTtsLoading(false);
      }
      if (!queueState.chunks[index] || queueState.abortController?.signal.aborted || currentReqId !== ttsPlaybackRequestIdRef.current) {
        return;
      }

      const cleanRemaining = queueState.chunks ? queueState.chunks.slice(index).join("\n\n") : "";
      setTtsMessageProgress((prev) => ({
        ...prev,
        [messageId]: {
          chunkIndex: index,
          totalChunks,
          cleanText: cleanRemaining,
        },
      }));

      // 🔄 同步更新粵語對照中的活躍段落，只在懸浮視窗內部滾動，絕不干擾主對話視窗捲動
      setTtsTranslationState((prev) => {
        if (!prev[messageId]) return prev;
        return {
          ...prev,
          [messageId]: {
            ...prev[messageId],
            activeChunkIndex: index,
          },
        };
      });
      setTimeout(() => {
        const container = document.getElementById("cantonese-floating-body");
        if (container) {
          container.scrollTo({ top: 0, behavior: "smooth" });
        }
      }, 50);

      try {
        let currentBlobUrl = queueState.audioBlobs.get(index);
        if (!currentBlobUrl) {
          setIsTtsLoading(true);
          currentBlobUrl = (await fetchChunkAudio(index)) || undefined;
          setIsTtsLoading(false);
        }

        // ⚠️ 關鍵防護：若在非同步抓取音訊期間用戶跳段或停止，直接放棄播放舊段落！
        if (
          queueState.abortController?.signal.aborted ||
          currentReqId !== ttsPlaybackRequestIdRef.current ||
          !currentBlobUrl
        ) {
          return;
        }

        // 徹底停止並卸載任何前一個正在播放的 HTML5 音訊實例
        if (ttsAudioRef.current) {
          try {
            ttsAudioRef.current.onended = null;
            ttsAudioRef.current.onerror = null;
            ttsAudioRef.current.ontimeupdate = null;
            ttsAudioRef.current.pause();
            ttsAudioRef.current.currentTime = 0;
            ttsAudioRef.current.removeAttribute("src");
            ttsAudioRef.current.load();
          } catch {}
          ttsAudioRef.current = null;
        }

        // 建立 Audio 實例
        const audio = new Audio();
        ttsAudioRef.current = audio;
        ttsAudioBlobUrlRef.current = currentBlobUrl;

        // 快取以支援立即重播
        lastTtsPlaybackRef.current = {
          messageId,
          text: textToSpeak,
          engine: "minimax",
          audioBlobUrl: currentBlobUrl,
        };

        // ⚡ 雙緩衝核心：當前段開始播放時，背景立即預載下一段 (index + 1)
        if (index + 1 < totalChunks && !queueState.audioBlobs.has(index + 1)) {
          fetchChunkAudio(index + 1).catch((preloadErr) => {
            console.warn(`Background preload chunk ${index + 2} error:`, preloadErr);
          });
        }

        if (ttsProgressTimerRef.current) clearInterval(ttsProgressTimerRef.current);
        setTtsSpeakingProgressRatio(0);
        ttsProgressTimerRef.current = setInterval(() => {
          if (currentReqId !== ttsPlaybackRequestIdRef.current) return;
          if (audio && !audio.paused && audio.duration > 0) {
            const r = Math.min(1, Math.max(0, audio.currentTime / audio.duration));
            setTtsSpeakingProgressRatio(r);
          }
        }, 50);

        audio.onended = () => {
          if (currentReqId !== ttsPlaybackRequestIdRef.current) return;
          if (ttsProgressTimerRef.current) {
            clearInterval(ttsProgressTimerRef.current);
            ttsProgressTimerRef.current = null;
          }
          setTtsSpeakingProgressRatio(null);
          if (queueState.abortController?.signal.aborted) return;
          // 無縫切換播放下一段
          playChunkAt(index + 1);
        };

        audio.onerror = (e) => {
          if (currentReqId !== ttsPlaybackRequestIdRef.current) return;
          if (ttsProgressTimerRef.current) {
            clearInterval(ttsProgressTimerRef.current);
            ttsProgressTimerRef.current = null;
          }
          setTtsSpeakingProgressRatio(null);
          if (queueState.abortController?.signal.aborted || !ttsAudioRef.current) return;
          console.error(`Audio playback error at chunk ${index + 1}:`, e);
          setPlayingMessageId(null);
          setIsTtsPaused(false);
          setTtsCurrentChunkInfo(null);
          showAlert(
            ttsLang === "english"
              ? "Voice playback error occurred. Please try again."
              : "語音播放發生錯誤，請稍後重試。",
            "warning",
            "Audio Playback Error"
          );
        };

        audio.src = currentBlobUrl;
        await audio.play();
      } catch (err: any) {
        // 如果是跳段或停止引發的 AbortError 或請求已被更新序號取代，安靜退出
        if (
          err?.name === "AbortError" ||
          queueState.abortController?.signal.aborted ||
          currentReqId !== ttsPlaybackRequestIdRef.current
        ) {
          return;
        }
        console.error(`Error in TTS playback at chunk ${index + 1}:`, err);
        setPlayingMessageId(null);
        setIsTtsLoading(false);
        setTtsCurrentChunkInfo(null);
        showAlert(
          ttsLang === "english"
            ? `Voice model timed out or generation failed (${err.message || err}).`
            : `語音合成失敗 (${err.message || err})。建議稍候再試。`,
          "warning",
          "Voice Generation Failed"
        );
      }
    };

    playChunkAtRef.current = playChunkAt;

    try {
      setIsTtsLoading(true);
      const startChunk = options?.startChunkIndex && options.startChunkIndex < totalChunks ? options.startChunkIndex : 0;
      showAlert(
        totalChunks > 1
          ? (ttsLang === "english"
              ? `Preparing voice audio (${startChunk + 1}/${totalChunks})... Total ${textToSpeak.length} chars.`
              : `長文智能分段朗讀 (第 ${startChunk + 1}/${totalChunks} 段，${textToSpeak.length} 字)，即將播放...`)
          : (ttsLang === "english"
              ? `Generating voice audio, please wait...`
              : `語音模型生成中，請稍候...`),
        "info",
        ttsLang === "english" ? "Generating Voice" : "生成語音中 (Generating Voice)"
      );

      // 開始播放指定段落
      await playChunkAt(startChunk);
    } catch (err: any) {
      if (abortController.signal.aborted) return;
      console.error("MiniMax TTS initiation error:", err);
      setPlayingMessageId(null);
      setIsTtsLoading(false);
      setTtsCurrentChunkInfo(null);
    } finally {
      setIsTtsLoading(false);
    }
  };

  // 🎯 Option 1: Alt + Click (or Option + Click on Mac) on any paragraph/text directly reads from that coordinate downwards
  const handleAltClickSpeak = (e: React.MouseEvent, fullRawContent: string, messageId: string) => {
    // Check if Alt (Windows/Linux) or Option/Meta (macOS) key was pressed
    if (!e.altKey && !e.metaKey) return;

    // Ignore interactive elements
    const target = e.target as HTMLElement;
    if (
      target.closest("button") ||
      target.closest("a") ||
      target.closest("pre") ||
      target.closest(".svg-diagram-wrapper") ||
      target.closest(".drawio-diagram-wrapper")
    ) {
      return;
    }

    e.preventDefault();
    e.stopPropagation();

    // 1. Get user selection or clicked block element text
    let clickedSnippet = "";
    const selection = window.getSelection()?.toString().trim();
    if (selection && selection.length >= 2) {
      clickedSnippet = selection;
    } else {
      const blockEl = (target.closest("p, li, h1, h2, h3, h4, h5, h6, blockquote, tr, td") as HTMLElement) || target;
      clickedSnippet = (blockEl.innerText || blockEl.textContent || "").trim();
    }

    if (!clickedSnippet || clickedSnippet.length < 2) return;

    // Extract readable text from fullRawContent (keep raw verse numbers here so coordinate matching stays exact;
    // playCantoneseTts will apply Bible verse formatting when speaking)
    const cleanFull = sanitizeTextForTts(fullRawContent, {
      bibleMode: false,
      lang: ttsLang,
      codeBlockReplacement: " ",
    }).replace(/\s+/g, " ").trim();

    // Find starting coordinate of clickedSnippet in cleanFull
    const targetQuery = clickedSnippet.replace(/[#*_\->~|]/g, " ").replace(/\s+/g, " ").trim().slice(0, 24);
    let startIdx = cleanFull.indexOf(targetQuery);
    if (startIdx === -1 && targetQuery.length > 8) {
      startIdx = cleanFull.indexOf(targetQuery.slice(0, 10));
    }

    let textToSpeak = cleanFull;
    if (startIdx > 0) {
      textToSpeak = cleanFull.slice(startIdx);
    }

    // Visual feedback: animate green highlight on clicked block
    const blockElement = (target.closest("p, li, h1, h2, h3, h4, h5, h6, blockquote, tr, td") as HTMLElement) || target;
    if (blockElement) {
      const origBg = blockElement.style.backgroundColor;
      const origShadow = blockElement.style.boxShadow;
      const origRadius = blockElement.style.borderRadius;
      const origTransition = blockElement.style.transition;
      blockElement.style.transition = "all 0.25s ease";
      blockElement.style.backgroundColor = "rgba(16, 185, 129, 0.22)";
      blockElement.style.boxShadow = "0 0 0 2px #10b981";
      blockElement.style.borderRadius = "4px";

      setTimeout(() => {
        blockElement.style.backgroundColor = origBg;
        blockElement.style.boxShadow = origShadow;
        blockElement.style.borderRadius = origRadius;
        setTimeout(() => {
          blockElement.style.transition = origTransition;
        }, 300);
      }, 1600);
    }

    showAlert(
      ttsLang === "english"
        ? `🔊 Reading aloud from selected coordinate (${textToSpeak.length} chars)...`
        : `🔊 已從點擊位置開始向下朗讀 (剩餘約 ${textToSpeak.length} 字)...`,
      "info",
      "從座標朗讀 (Read from Coordinate)"
    );

    // 🌐 若啟用了粵語翻譯且當前語言為粵語
    if (ttsTranslateEnglish && ttsLang === "cantonese") {
      const existingTrans = ttsTranslationState[messageId];
      if (existingTrans && existingTrans.translatedChunks && existingTrans.translatedChunks.length > 0) {
        const chunks = existingTrans.translatedChunks;
        const ratio = Math.max(0, startIdx) / Math.max(1, cleanFull.length);
        const targetChunkIdx = Math.min(chunks.length - 1, Math.max(0, Math.floor(ratio * chunks.length)));
        setTtsTranslationState((prev) => ({
          ...prev,
          [messageId]: { ...prev[messageId], showBox: true, activeChunkIndex: targetChunkIdx },
        }));
        setTimeout(() => {
          const el = document.getElementById(`tts-chunk-${messageId}-${targetChunkIdx}`);
          el?.scrollIntoView({ behavior: "smooth", block: "nearest" });
        }, 50);
        stopTtsPlayback({ preserveProgress: false });
        playCantoneseTts(existingTrans.fullTranslatedText, messageId, {
          startChunkIndex: targetChunkIdx,
          skipTranslation: true,
        });
        return;
      }
    }

    // Stop current audio and start reading from this coordinate downwards
    stopTtsPlayback({ preserveProgress: false });
    playCantoneseTts(textToSpeak, messageId);
  };

  const handleSend = async (textOverride?: string, extraIterationsOverride?: number) => {
    const rawQuery = textOverride !== undefined ? textOverride : inputPrompt;
    if ((!rawQuery.trim() && pendingImages.length === 0) || loading) return;

    // 若送出時仍在錄音，先行停止
    if (isListening) {
      stopVoiceRecognition();
    }

    const currentImages = [...pendingImages];
    const userMessageId = "user-" + Date.now();
    const assistantMessageId = "asst-" + Date.now();
    const baseQuery = rawQuery.trim() || (currentImages.length > 0 ? "Please analyze the attached image(s)." : "");

    // If an explicit skill is selected via "/" slash command, inject its direct instruction
    let finalQuery = baseQuery;
    if (selectedSkillBadge) {
      finalQuery = `${baseQuery}\n\n[Explicit User Skill Directive: Prioritize and strictly adopt the rules, protocols, and workflows of skill \`${selectedSkillBadge.name}\` (${selectedSkillBadge.description || ""}) for completing this task.]`;
    }

    // If a diagram mode badge is active, append instructions seamlessly behind the scenes
    if (selectedDiagramMode?.prompt) {
      finalQuery = `${finalQuery}\n\n[System Instruction: ${selectedDiagramMode.prompt}]`;
    }

    const now = Date.now();

    // Calculate next turn index based on existing assistant responses
    const nextTurn = messages.filter((m) => m.role === "assistant" && m.id !== "welcome").length + 1;

    setMessages((prev) => [
      ...prev,
      {
        id: userMessageId,
        role: "user",
        content: baseQuery,
        timestamp: now,
        turnIndex: nextTurn,
        images: currentImages.length > 0 ? currentImages : undefined,
      },
      {
        id: assistantMessageId,
        role: "assistant",
        content: "",
        toolCalls: [],
        isStreaming: true,
        timestamp: now,
        turnIndex: nextTurn,
      },
    ]);

    setInputPrompt("");
    setPendingImages([]);
    setSelectedDiagramMode(null);
    setSelectedSkillBadge(null);
    setLoading(true);
    setCurrentStep(1);

    // Format previous messages as multi-turn history (excluding welcome prompt)
    // 🛡️ Clean Guardrail interruption tags so LLM does not mistake them for session abort
    const history = messages
      .filter((m) => m.id !== "welcome" && m.content)
      .map((m) => {
        let cleanContent = m.content;
        if (m.limitReached) {
          cleanContent = cleanContent
            .replace(/\[Guardrail\]:\s*Loop reached maximum iterations limit \(\d+\)\.?/gi, "")
            .trim();
          if (!cleanContent) {
            cleanContent = "(Previous autonomous loop paused at iteration budget limit. Ready to resume next tool step.)";
          }
        }
        return {
          role: m.role,
          content: cleanContent,
        };
      });

    const requestStartTime = Date.now();
    setActiveRunStartTime(requestStartTime);

    const abortController = new AbortController();
    chatAbortControllerRef.current = abortController;

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        signal: abortController.signal,
        body: JSON.stringify({
          message: finalQuery,
          history,
          attachedDocHashes: activeDocHashes,
          sessionFile: activeSessionFile,
          workspace: currentWorkspace,
          enableThinking,
          enableCompaction,
          maxIterations: extraIterationsOverride,
          modelId: config?.activeModelId,
          model: config?.llm?.model,
          attachedImages: currentImages.map((img) => ({ dataUrl: img.dataUrl, name: img.name })),
        }),
      });

      if (!response.ok) {
        let errorDetail = `Server responded with ${response.status}: ${response.statusText}`;
        try {
          const errData = await response.json();
          if (errData?.error) errorDetail = errData.error;
        } catch {}
        throw new Error(errorDetail);
      }

      if (!response.body) throw new Error("No response body from server");

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      let activeTools: ToolCallLog[] = [];
      let activeSkills: string[] = [];

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n\n");
        buffer = lines.pop() || "";

        for (const line of lines) {
          if (!line.trim()) continue;
          const eventMatch = line.match(/^event:\s*(\w+)/m);
          const dataMatch = line.match(/^data:\s*(.*)/m);

          const event = eventMatch ? eventMatch[1] : "message";
          let data: any = {};
          if (dataMatch) {
            try {
              data = JSON.parse(dataMatch[1]);
            } catch {
              data = { raw: dataMatch[1] };
            }
          }

          if (event === "step_start") {
            setCurrentStep(data.iteration);
          } else if (event === "skills_activated") {
            if (Array.isArray(data.skills)) {
              activeSkills = data.skills;
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantMessageId
                    ? { ...m, activeSkills: [...data.skills] }
                    : m
                )
              );
            }
          } else if (event === "tool_call") {
            const toolId = `tool-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
            const newTool: ToolCallLog = {
              id: toolId,
              toolName: data.toolName,
              serverName: data.serverName,
              args: data.args,
              timestamp: data.timestamp || Date.now(),
            };
            activeTools.push(newTool);
            setExpandedTools((prev) => ({ ...prev, [toolId]: true }));
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMessageId
                  ? { ...m, toolCalls: [...activeTools] }
                  : m
              )
            );
          } else if (event === "tool_result") {
            activeTools = activeTools.map((t) =>
              t.toolName === data.toolName && !t.result
                ? { ...t, result: data.result, serverName: data.serverName || t.serverName }
                : t
            );
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMessageId
                  ? { ...m, toolCalls: [...activeTools] }
                  : m
              )
            );
          } else if (event === "subagent_event") {
            const subEvt = data as SubAgentEvent;
            // Append this subagent event to the most recent delegate_task tool call
            const targetIdx = [...activeTools].reverse().findIndex((t) => t.toolName === "delegate_task" && !t.result);
            if (targetIdx !== -1) {
              const actualIdx = activeTools.length - 1 - targetIdx;
              const currentEvents = activeTools[actualIdx].subAgentEvents || [];
              activeTools[actualIdx] = {
                ...activeTools[actualIdx],
                subAgentEvents: [...currentEvents, subEvt],
              };
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantMessageId
                    ? { ...m, toolCalls: [...activeTools] }
                    : m
                )
              );
            }
          } else if (event === "tool_installed") {
            console.log("[SSE] 🛠️ Tool dynamically installed by agent:", data);
            fetchTools();
            fetchConfig();
          } else if (event === "skill_installed") {
            console.log("[SSE] 📚 Skill dynamically installed by agent:", data);
            fetchTools();
            fetchSkills(currentWorkspace);
          } else if (event === "error") {
            const errorMsg = data.message || "An unexpected error occurred during execution.";
            setLlmReadyState({ status: "error", message: errorMsg });
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMessageId
                  ? {
                      ...m,
                      content: `[Loop Error]: ${errorMsg}`,
                      isStreaming: false,
                    }
                  : m
              )
            );
            try { reader.cancel(); } catch {}
            break;
          } else if (event === "complete") {
            setLlmReadyState({ status: "ready", model: data.model || config?.llm?.model, message: "LLM active" });
            const totalDurationSec = Math.max(0.1, (Date.now() - requestStartTime) / 1000);
            const estTokens = Math.round((data.answer?.length || 0) / 3.5);
            const tokensPerSec = Math.round(estTokens / totalDurationSec);

            if (data.sessionFile) {
              setActiveSessionFile(data.sessionFile);
              try {
                localStorage.setItem("minibot_active_session", data.sessionFile);
              } catch {}
            }

            const finalSkills = data.activeSkills || activeSkills;
            const isLimitHit = Boolean(data.limitReached) || (typeof data.answer === "string" && data.answer.includes("[Guardrail]: Loop reached maximum iterations limit"));

            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMessageId
                  ? {
                      ...m,
                      content: data.answer,
                      iterations: data.iterations,
                      duration: parseFloat(totalDurationSec.toFixed(1)),
                      tokensPerSec,
                      isStreaming: false,
                      activeSkills: finalSkills && finalSkills.length > 0 ? finalSkills : undefined,
                      limitReached: isLimitHit,
                      model: data.model || config?.llm?.model,
                    }
                  : m
              )
            );
            fetchLogs(currentWorkspace); // refresh saved logs list
            fetchWorkspaces();

            // ✨ Trigger flash animation on completion (send button & message bubble) - 10 times (5s total)
            setJustFinishedMessageId(assistantMessageId);
            setIsFlashingComplete(true);
            if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
            flashTimerRef.current = setTimeout(() => {
              setIsFlashingComplete(false);
              setJustFinishedMessageId(null);
            }, 5000);
          } else if (event === "end") {
            try { reader.cancel(); } catch {}
            break;
          }
        }
      }

      // Guarantee that if the stream completed without event: "complete", the assistant message is not left in a perpetual streaming state
      setMessages((prev) =>
        prev.map((m) => {
          if (m.id !== assistantMessageId) return m;
          if (m.isStreaming) {
            return {
              ...m,
              content: m.content || "(No response received from model)",
              isStreaming: false,
            };
          }
          return m;
        })
      );
    } catch (err: any) {
      if (err.name === "AbortError" || abortController.signal.aborted) {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantMessageId
              ? {
                  ...m,
                  content: m.content ? `${m.content}\n\n*(Stopped by user)*` : "*(Generation stopped by user)*",
                  isStreaming: false,
                }
              : m
          )
        );
      } else {
        setLlmReadyState({ status: "error", message: err.message });
        // If we already received a valid completed answer or tools, do not overwrite with transient socket close error
        setMessages((prev) =>
          prev.map((m) => {
            if (m.id !== assistantMessageId) return m;
            if (m.content && m.content !== "(No response content)") {
              return { ...m, isStreaming: false };
            }
            return {
              ...m,
              content: `[Loop Error]: ${err.message}`,
              isStreaming: false,
            };
          })
        );
      }
    } finally {
      if (chatAbortControllerRef.current === abortController) {
        chatAbortControllerRef.current = null;
      }
      setLoading(false);
      setCurrentStep(null);
      setActiveRunStartTime(null);
      // Failsafe: Ensure no message is ever left in isStreaming=true state after the run finishes
      setMessages((prev) =>
        prev.map((m) => (m.isStreaming ? { ...m, isStreaming: false, content: m.content || "(Request ended without response)" } : m))
      );
    }
  };

  const handleStopSend = () => {
    if (chatAbortControllerRef.current) {
      chatAbortControllerRef.current.abort();
      chatAbortControllerRef.current = null;
    }
    setLoading(false);
    setCurrentStep(null);
    setActiveRunStartTime(null);
  };

  if (isAuthLoading) {
    return (
      <div style={{ height: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: "var(--bg-primary, #0f172a)", color: "#fff" }}>
        <Loader2 size={32} className="animate-spin" color="var(--accent, #2563eb)" />
      </div>
    );
  }

  if (!currentUser) {
    return <LoginPage onLoginSuccess={() => {
      fetchWorkspaces();
      fetchLogs(currentWorkspace);
    }} />;
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", width: "100vw", height: "100vh", background: "var(--bg-primary)", overflow: "hidden" }}>
      {/* Row 1: Full-Width Persistent Top Navigation Bar */}
      <header
        style={{
          width: "100%",
          height: 48,
          flexShrink: 0,
          background: "var(--bg-secondary)",
          borderBottom: "1px solid var(--border-color)",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "0 10px",
          flexWrap: "nowrap",
          overflow: "visible",
          zIndex: 100,
          gap: 6,
          boxSizing: "border-box",
        }}
      >
        {/* Left Side: Brand Logo Area (Compact auto-width) */}
        <div style={{ display: "flex", alignItems: "center", flexShrink: 0 }}>
          {/* Brand Logo & Name */}
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <div
              style={{
                width: 28,
                height: 28,
                borderRadius: 7,
                background: "linear-gradient(135deg, var(--accent), var(--accent-purple))",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                flexShrink: 0,
              }}
            >
              <Cpu size={16} color="#fff" />
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 5 }}>
              <h2 style={{ fontSize: 14, fontWeight: 700, color: "var(--text-main)", margin: 0, letterSpacing: "-0.2px" }}>Minibot</h2>
              <span
                style={{
                  fontSize: 10,
                  fontWeight: 700,
                  padding: "1px 5px",
                  borderRadius: 9999,
                  background: "rgba(59, 130, 246, 0.12)",
                  color: "var(--accent, #2563eb)",
                  border: "1px solid rgba(59, 130, 246, 0.28)",
                  lineHeight: "13px",
                  letterSpacing: "0.2px",
                }}
              >
                v1.4.5
              </span>
            </div>
            <span
              style={{
                fontSize: 10,
                fontWeight: 600,
                padding: "1px 5px",
                borderRadius: 4,
                background: "var(--bg-card)",
                border: "1px solid var(--border-color)",
                color: "var(--accent)",
              }}
            >
              Port 7009
            </span>
          </div>
        </div>

        {/* Sidebar Boundary Vertical Line */}
        <div style={{ width: 1, height: 20, background: "var(--border-color)", flexShrink: 0, margin: "0 2px" }} />

        {/* Right side of boundary line: Collapse/Expand Icon, Status Indicators & Step Badge */}
        <div style={{ display: "flex", alignItems: "center", gap: 5, flexShrink: 0 }}>
          {/* Sidebar Toggle Button */}
          <button
            type="button"
            onClick={() => {
              const nextVal = !showSidebar;
              setShowSidebar(nextVal);
              try {
                localStorage.setItem("minibot_show_sidebar", nextVal ? "1" : "0");
              } catch {}
            }}
            title={showSidebar ? "Hide left sidebar (Collapse)" : "Show left sidebar (Expand)"}
            style={{
              width: 30,
              height: 30,
              padding: 0,
              background: "var(--bg-card)",
              border: "1px solid var(--border-color)",
              color: "var(--text-main)",
              borderRadius: 6,
              cursor: "pointer",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              transition: "all 0.15s ease",
              flexShrink: 0,
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.borderColor = "var(--accent)";
              e.currentTarget.style.color = "var(--accent)";
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.borderColor = "var(--border-color)";
              e.currentTarget.style.color = "var(--text-main)";
            }}
          >
            {showSidebar ? <PanelLeftClose size={15} /> : <PanelLeft size={15} />}
          </button>

          {/* Online Agent Engine Status Indicator */}
          <div
            style={{
              width: 7,
              height: 7,
              borderRadius: "50%",
              background: "var(--accent-emerald)",
              boxShadow: "0 0 6px rgba(22, 163, 74, 0.6)",
              flexShrink: 0,
            }}
            title="Agent Engine Online"
          />
          <Activity size={14} color="var(--accent-emerald)" style={{ flexShrink: 0 }} />

          {/* 🟢/🔴 LLM Readiness Status Indicator Pill */}
          <div
            onClick={() => checkLlmReady(config?.activeModelId)}
            title={`LLM Status: ${
              llmReadyState.status === "ready"
                ? "Ready (Online)"
                : llmReadyState.status === "error"
                ? `Error: ${llmReadyState.message || "Connection test failed"}`
                : "Testing LLM connectivity..."
            } · Model: ${config?.models?.find((m) => m.id === config?.activeModelId)?.name || config?.llm?.model || "LLM"} (Click to re-test)`}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 5,
              padding: "2px 8px",
              borderRadius: 12,
              background:
                llmReadyState.status === "ready"
                  ? "rgba(16, 185, 129, 0.12)"
                  : llmReadyState.status === "error"
                  ? "rgba(239, 68, 68, 0.12)"
                  : "rgba(245, 158, 11, 0.12)",
              border: `1px solid ${
                llmReadyState.status === "ready"
                  ? "rgba(16, 185, 129, 0.3)"
                  : llmReadyState.status === "error"
                  ? "rgba(239, 68, 68, 0.3)"
                  : "rgba(245, 158, 11, 0.3)"
              }`,
              color:
                llmReadyState.status === "ready"
                  ? "#10b981"
                  : llmReadyState.status === "error"
                  ? "#ef4444"
                  : "#f59e0b",
              fontSize: 10.5,
              fontWeight: 700,
              cursor: "pointer",
              userSelect: "none",
              transition: "all 0.15s ease",
            }}
          >
            <span
              style={{
                width: 7,
                height: 7,
                borderRadius: "50%",
                background:
                  llmReadyState.status === "ready"
                    ? "#10b981"
                    : llmReadyState.status === "error"
                    ? "#ef4444"
                    : "#f59e0b",
                boxShadow: `0 0 6px ${
                  llmReadyState.status === "ready"
                    ? "rgba(16, 185, 129, 0.8)"
                    : llmReadyState.status === "error"
                    ? "rgba(239, 68, 68, 0.8)"
                    : "rgba(245, 158, 11, 0.8)"
                }`,
              }}
            />
            <span>
              {llmReadyState.status === "ready"
                ? "LLM Ready"
                : llmReadyState.status === "error"
                ? "LLM Offline"
                : "Testing..."}
            </span>
          </div>

          {currentStep && (
            <span
              style={{
                background: "var(--accent)",
                color: "#fff",
                padding: "1px 6px",
                borderRadius: 10,
                fontSize: 10,
                fontWeight: 600,
                whiteSpace: "nowrap",
                flexShrink: 0,
              }}
            >
              Step {currentStep}
            </span>
          )}
        </div>

        {/* Second Vertical Divider separating sidebar toggle from Right-Hand Controls */}
        <div style={{ width: 1, height: 18, background: "var(--border-color)", flexShrink: 0, margin: "0 2px" }} />

        {/* Right-Hand Side Controls Container (All aligned to the right) */}
        <div style={{ display: "flex", alignItems: "center", gap: 6, marginLeft: "auto", flexShrink: 0 }}>
          {/* MCP & Thinking Response View Mode Controls (Group 1: View Modes) */}
          <div style={{ display: "flex", alignItems: "center", gap: 4, flexShrink: 0, background: "rgba(0, 0, 0, 0.03)", padding: "1px 3px", borderRadius: 8, border: "1px solid var(--border-color)" }}>
            {/* Thinking Response Segmented Switch */}
            <div
              style={{
                display: "inline-flex",
                alignItems: "center",
                background: "var(--bg-card)",
                padding: "2px",
                borderRadius: 8,
                border: "1px solid var(--border-color)",
                gap: 1,
              }}
            >
              <span
                style={{ fontSize: 11, fontWeight: 600, color: "var(--text-muted)", padding: "0 4px", display: "flex", alignItems: "center", gap: 3 }}
                title="Thinking View Mode"
              >
                <Brain size={12} color="#a855f7" />
                <span className="hidden-on-narrow">Think</span>
              </span>

              {/* 1. Hide */}
              <button
                type="button"
                onClick={() => setThinkingViewMode("hide")}
                title="Thinking: Hide completely"
                style={{
                  padding: "3px 6px",
                  borderRadius: 6,
                  border: "none",
                  cursor: "pointer",
                  fontSize: 10,
                  fontWeight: thinkingViewMode === "hide" ? 700 : 500,
                  background: thinkingViewMode === "hide" ? "var(--bg-secondary)" : "transparent",
                  color: thinkingViewMode === "hide" ? "var(--text-main)" : "var(--text-muted)",
                  boxShadow: thinkingViewMode === "hide" ? "0 1px 3px rgba(0,0,0,0.08)" : "none",
                  transition: "all 0.15s ease",
                  display: "flex",
                  alignItems: "center",
                  gap: 3,
                }}
              >
                <EyeOff size={11} />
                <span>Hide</span>
              </button>

              {/* 2. Minimize */}
              <button
                type="button"
                onClick={() => setThinkingViewMode("minimize")}
                title="Thinking: Minimize snippet"
                style={{
                  padding: "3px 6px",
                  borderRadius: 6,
                  border: "none",
                  cursor: "pointer",
                  fontSize: 10,
                  fontWeight: thinkingViewMode === "minimize" ? 700 : 500,
                  background: thinkingViewMode === "minimize" ? "var(--bg-secondary)" : "transparent",
                  color: thinkingViewMode === "minimize" ? "#a855f7" : "var(--text-muted)",
                  boxShadow: thinkingViewMode === "minimize" ? "0 1px 3px rgba(0,0,0,0.08)" : "none",
                  transition: "all 0.15s ease",
                  display: "flex",
                  alignItems: "center",
                  gap: 3,
                }}
              >
                <ChevronDown size={11} />
                <span>Min</span>
              </button>

              {/* 3. Full */}
              <button
                type="button"
                onClick={() => setThinkingViewMode("full")}
                title="Thinking: Full expanded block"
                style={{
                  padding: "3px 6px",
                  borderRadius: 6,
                  border: "none",
                  cursor: "pointer",
                  fontSize: 10,
                  fontWeight: thinkingViewMode === "full" ? 700 : 500,
                  background: thinkingViewMode === "full" ? "var(--bg-secondary)" : "transparent",
                  color: thinkingViewMode === "full" ? "#a855f7" : "var(--text-muted)",
                  boxShadow: thinkingViewMode === "full" ? "0 1px 3px rgba(0,0,0,0.08)" : "none",
                  transition: "all 0.15s ease",
                  display: "flex",
                  alignItems: "center",
                  gap: 3,
                }}
              >
                <Eye size={11} />
                <span>Full</span>
              </button>
            </div>

            {/* MCP Response View Mode Segmented Switch */}
            <div
              style={{
                display: "inline-flex",
                alignItems: "center",
                background: "var(--bg-card)",
                padding: "2px",
                borderRadius: 8,
                border: "1px solid var(--border-color)",
                gap: 1,
              }}
            >
              <span
                style={{ fontSize: 11, fontWeight: 600, color: "var(--text-muted)", padding: "0 4px" }}
                title="MCP Response View Mode"
              >
                <span className="hidden-on-narrow">MCP</span>
              </span>

              {/* 1. Hide */}
              <button
                type="button"
                onClick={() => setMcpViewMode("hide")}
                title="MCP: Hide all tool calls"
                style={{
                  padding: "3px 6px",
                  borderRadius: 6,
                  border: "none",
                  cursor: "pointer",
                  fontSize: 10,
                  fontWeight: mcpViewMode === "hide" ? 700 : 500,
                  background: mcpViewMode === "hide" ? "var(--bg-secondary)" : "transparent",
                  color: mcpViewMode === "hide" ? "var(--text-main)" : "var(--text-muted)",
                  boxShadow: mcpViewMode === "hide" ? "0 1px 3px rgba(0,0,0,0.08)" : "none",
                  transition: "all 0.15s ease",
                  display: "flex",
                  alignItems: "center",
                  gap: 3,
                }}
              >
                <EyeOff size={11} />
                <span>Hide</span>
              </button>

              {/* 2. Minimize */}
              <button
                type="button"
                onClick={() => setMcpViewMode("minimize")}
                title="MCP: Minimize to summary pill"
                style={{
                  padding: "3px 6px",
                  borderRadius: 6,
                  border: "none",
                  cursor: "pointer",
                  fontSize: 10,
                  fontWeight: mcpViewMode === "minimize" ? 700 : 500,
                  background: mcpViewMode === "minimize" ? "var(--bg-secondary)" : "transparent",
                  color: mcpViewMode === "minimize" ? "var(--accent-amber)" : "var(--text-muted)",
                  boxShadow: mcpViewMode === "minimize" ? "0 1px 3px rgba(0,0,0,0.08)" : "none",
                  transition: "all 0.15s ease",
                  display: "flex",
                  alignItems: "center",
                  gap: 3,
                }}
              >
                <ChevronDown size={11} />
                <span>Min</span>
              </button>

              {/* 3. Full */}
              <button
                type="button"
                onClick={() => setMcpViewMode("full")}
                title="MCP: Full detail view"
                style={{
                  padding: "3px 6px",
                  borderRadius: 6,
                  border: "none",
                  cursor: "pointer",
                  fontSize: 10,
                  fontWeight: mcpViewMode === "full" ? 700 : 500,
                  background: mcpViewMode === "full" ? "var(--bg-secondary)" : "transparent",
                  color: mcpViewMode === "full" ? "var(--accent)" : "var(--text-muted)",
                  boxShadow: mcpViewMode === "full" ? "0 1px 3px rgba(0,0,0,0.08)" : "none",
                  transition: "all 0.15s ease",
                  display: "flex",
                  alignItems: "center",
                  gap: 3,
                }}
              >
                <Eye size={11} />
                <span>Full</span>
              </button>
            </div>
          </div>

          {/* Group Divider 1 -> 2 */}
          <div style={{ width: 1, height: 18, background: "var(--border-color)", flexShrink: 0, margin: "0 2px" }} />

          {/* Group 2: Action & Inspection Tools (Sub-Convs, Mermaid, Git, Export, Tool Hub, Config) */}
          <div style={{ display: "flex", alignItems: "center", gap: 4, flexShrink: 0 }}>
            {/* Sub-Conversation / Turns Inspector Button */}
            {activeSessionFile && (
              <button
                onClick={() => setSubConvModalFile(activeSessionFile)}
                title="Inspect Sub-Conversations / Fork a turn from current session"
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 4,
                  padding: "4px 7px",
                  borderRadius: 6,
                  background: "rgba(37, 99, 235, 0.1)",
                  border: "1px solid var(--accent)",
                  color: "var(--accent)",
                  fontSize: 11,
                  fontWeight: 600,
                  cursor: "pointer",
                  transition: "all 0.15s ease",
                  whiteSpace: "nowrap",
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.background = "rgba(37, 99, 235, 0.18)";
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.background = "rgba(37, 99, 235, 0.1)";
                }}
              >
                <GitFork size={12} />
                <span>Sub-Convs</span>
              </button>
            )}

            {/* 🎨 Toggle Mermaid Diagram Buttons (SLS Parity: icon-only button, default hidden) */}
            <button
              onClick={() => {
                const nextVal = !showMermaidTools;
                setShowMermaidTools(nextVal);
                try {
                  localStorage.setItem("minibot_show_mermaid_tools", nextVal ? "1" : "0");
                } catch {}
              }}
              title={showMermaidTools ? "Hide Mermaid diagram toolbar buttons" : "Show Mermaid diagram toolbar buttons"}
              style={{
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                width: 30,
                height: 30,
                borderRadius: 6,
                background: showMermaidTools ? "rgba(2, 132, 199, 0.15)" : "var(--bg-card)",
                border: showMermaidTools ? "1px solid var(--accent, #0284c7)" : "1px solid var(--border-color)",
                color: showMermaidTools ? "var(--accent, #0284c7)" : "var(--text-muted)",
                cursor: "pointer",
                transition: "all 0.15s ease",
              }}
              onMouseEnter={(e) => {
                if (!showMermaidTools) {
                  e.currentTarget.style.borderColor = "var(--accent)";
                  e.currentTarget.style.color = "var(--accent)";
                }
              }}
              onMouseLeave={(e) => {
                if (!showMermaidTools) {
                  e.currentTarget.style.borderColor = "var(--border-color)";
                  e.currentTarget.style.color = "var(--text-muted)";
                }
              }}
            >
              <Palette size={14} />
            </button>

            {/* 🐙 Execute External Git CLI Sync (Sync update to/from GitHub repository) */}
            <button
              onClick={() => setShowGitSyncModal(true)}
              title="Sync current directory with GitHub (Full Sync, Push, or Pull)"
              style={{
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                width: 30,
                height: 30,
                borderRadius: 6,
                background: isGitSyncing ? "rgba(16, 185, 129, 0.15)" : "var(--bg-card)",
                border: isGitSyncing ? "1px solid #10b981" : "1px solid var(--border-color)",
                color: isGitSyncing ? "#10b981" : "var(--text-muted)",
                cursor: isGitSyncing ? "not-allowed" : "pointer",
                transition: "all 0.15s ease",
              }}
              onMouseEnter={(e) => {
                if (!isGitSyncing) {
                  e.currentTarget.style.borderColor = "var(--accent)";
                  e.currentTarget.style.color = "var(--accent)";
                }
              }}
              onMouseLeave={(e) => {
                if (!isGitSyncing) {
                  e.currentTarget.style.borderColor = "var(--border-color)";
                  e.currentTarget.style.color = "var(--text-muted)";
                }
              }}
            >
              {isGitSyncing ? (
                <Loader2 size={14} className="spin" color="#10b981" />
              ) : (
                <GitBranch size={14} />
              )}
            </button>

            {/* Export Entire Conversation as HTML / Word (Icon-Only, 30x30) */}
            <button
              onClick={() => setShowExportModal(true)}
              title="Export complete chat session as standalone HTML report or MS Word document (.docx)"
              style={{
                width: 30,
                height: 30,
                padding: 0,
                borderRadius: 6,
                background: "var(--bg-card)",
                border: "1px solid var(--border-color)",
                color: "var(--text-muted)",
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                cursor: "pointer",
                transition: "all 0.15s ease",
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.borderColor = "var(--accent)";
                e.currentTarget.style.color = "var(--accent)";
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.borderColor = "var(--border-color)";
                e.currentTarget.style.color = "var(--text-muted)";
              }}
            >
              <Download size={14} />
            </button>

            {/* 🛠️ Agentic Tools & Skills Hub Button */}
            <button
              onClick={() => {
                fetchTools();
                fetchSkills(currentWorkspace);
                setShowToolHubModal(true);
              }}
              title={`Agentic Tools & Skills Hub (${activeToolsList.length || 29} Tools, ${activeSkillsList.length} Skills)`}
              style={{
                height: 30,
                padding: "0 7px",
                borderRadius: 6,
                background: showToolHubModal ? "rgba(59, 130, 246, 0.15)" : "var(--bg-card)",
                border: showToolHubModal ? "1px solid #3b82f6" : "1px solid var(--border-color)",
                color: showToolHubModal ? "#60a5fa" : "var(--text-muted)",
                display: "inline-flex",
                alignItems: "center",
                gap: 4,
                cursor: "pointer",
                transition: "all 0.15s ease",
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.borderColor = "#3b82f6";
                e.currentTarget.style.color = "#60a5fa";
              }}
              onMouseLeave={(e) => {
                if (!showToolHubModal) {
                  e.currentTarget.style.borderColor = "var(--border-color)";
                  e.currentTarget.style.color = "var(--text-muted)";
                }
              }}
            >
              <Wrench size={13} />
              <span
                title={`${activeToolsList.length || 29} Active Tools`}
                style={{
                  fontSize: 10,
                  fontWeight: 700,
                  background: "rgba(59, 130, 246, 0.25)",
                  color: "#60a5fa",
                  padding: "1px 4px",
                  borderRadius: 8,
                }}
              >
                {activeToolsList.length || 29}
              </span>
              <span
                title={`${activeSkillsList.length} Active Skills`}
                style={{
                  fontSize: 10,
                  fontWeight: 700,
                  background: "rgba(168, 85, 247, 0.25)",
                  color: "#c084fc",
                  padding: "1px 4px",
                  borderRadius: 8,
                }}
              >
                {activeSkillsList.length}
              </span>
            </button>

            {/* ✨ Human-Triggered Skill Learning & Approval Button */}
            <button
              onClick={openSkillLearnModal}
              title={
                shouldShowLearnSkillNudge
                  ? "這段對話已有多輪互動，可能值得提煉成可重用 Skill（點擊審查，需人手批准）"
                  : "從對話提煉可重用 Skill 或規則（人手審批後生效）"
              }
              style={{
                position: "relative",
                height: 30,
                padding: "0 9px",
                borderRadius: 6,
                background: showSkillLearnModal ? "rgba(168, 85, 247, 0.18)" : "var(--bg-card)",
                border: showSkillLearnModal ? "1px solid #a855f7" : "1px solid var(--border-color)",
                color: showSkillLearnModal ? "#c084fc" : "var(--text-muted)",
                display: "inline-flex",
                alignItems: "center",
                gap: 5,
                cursor: "pointer",
                fontSize: 11,
                fontWeight: 600,
                transition: "all 0.15s ease",
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.borderColor = "#a855f7";
                e.currentTarget.style.color = "#c084fc";
              }}
              onMouseLeave={(e) => {
                if (!showSkillLearnModal) {
                  e.currentTarget.style.borderColor = "var(--border-color)";
                  e.currentTarget.style.color = "var(--text-muted)";
                }
              }}
            >
              <Sparkles size={13} />
              <span>Learn Skill</span>
              {shouldShowLearnSkillNudge && (
                <span
                  style={{
                    position: "absolute",
                    top: -3,
                    right: -3,
                    width: 8,
                    height: 8,
                    borderRadius: "50%",
                    background: "#a855f7",
                    boxShadow: "0 0 0 2px var(--bg-primary), 0 0 8px rgba(168, 85, 247, 0.8)",
                  }}
                />
              )}
            </button>

            {/* ⚙️ Parameters & AI Configuration Icon Button */}
            <button
              onClick={() => {
                fetchAgentsRules();
                setShowConfig(true);
              }}
              title="Parameters & AI Configuration (Max Loop Iterations, Temperature, Max Tokens, Model, MCP)"
              style={{
                width: 30,
                height: 30,
                padding: 0,
                borderRadius: 6,
                background: showConfig ? "rgba(2, 132, 199, 0.15)" : "var(--bg-card)",
                border: showConfig ? "1px solid var(--accent, #0284c7)" : "1px solid var(--border-color)",
                color: showConfig ? "var(--accent, #0284c7)" : "var(--text-muted)",
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                cursor: "pointer",
                transition: "all 0.15s ease",
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.borderColor = "var(--accent)";
                e.currentTarget.style.color = "var(--accent)";
              }}
              onMouseLeave={(e) => {
                if (!showConfig) {
                  e.currentTarget.style.borderColor = "var(--border-color)";
                  e.currentTarget.style.color = "var(--text-muted)";
                }
              }}
            >
              <Sliders size={14} />
            </button>
          </div>

          {/* Group Divider 2 -> 3 */}
          <div style={{ width: 1, height: 18, background: "var(--border-color)", flexShrink: 0, margin: "0 2px" }} />

          {/* Group 3: Voice Synthesis & Audio Controls */}
          <div style={{ display: "flex", alignItems: "center", flexShrink: 0 }}>
            {/* 🔊 Group of 4 Voice Controls: 1. Speak | 2. On-Hold/Resume | 3. Stop | 4. Setup */}
            <div style={{ position: "relative", display: "inline-flex", alignItems: "center" }} ref={ttsMenuRef}>
              <div
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  borderRadius: 6,
                  border: playingMessageId ? "1px solid #10b981" : "1px solid var(--border-color)",
                  background: "var(--bg-card)",
                  overflow: "hidden",
                }}
              >
                {/* 1. Speak Button */}
                <button
                  type="button"
                  onClick={() => {
                    if (playingMessageId) {
                      if (isTtsPaused) {
                        resumeTtsPlayback();
                      }
                    } else {
                      // Speak the latest assistant response
                      const assistantMsgs = messages.filter((m) => m.role === "assistant" && m.content.trim());
                      if (assistantMsgs.length > 0) {
                        const lastMsg = assistantMsgs[assistantMsgs.length - 1];
                        playCantoneseTts(lastMsg.content, lastMsg.id);
                      } else {
                        showAlert(
                          ttsLang === "cantonese"
                            ? "目前對話中尚無助理回答可供朗讀"
                            : ttsLang === "mandarin"
                            ? "目前對話中尚無助理回答可供朗讀"
                            : "No assistant response available in current conversation.",
                          "info",
                          ttsLang === "cantonese" || ttsLang === "mandarin" ? "無法朗讀" : "Nothing to Speak"
                        );
                      }
                    }
                  }}
                  title={
                    playingMessageId
                      ? isTtsPaused ? "Resume Playback" : "Currently Playing"
                      : `Play latest answer (${ttsLang === "cantonese" ? "Cantonese" : ttsLang === "mandarin" ? "Mandarin" : "English"} | ${ttsSpeed}x)`
                  }
                  style={{
                    height: 30,
                    padding: "0 8px",
                    background: playingMessageId && !isTtsPaused ? "rgba(16, 185, 129, 0.2)" : "transparent",
                    border: "none",
                    color: playingMessageId && !isTtsPaused ? "#10b981" : "var(--text-main)",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    cursor: "pointer",
                    transition: "all 0.15s ease",
                  }}
                >
                  {isTtsLoading ? (
                    <Loader2 size={14} className="spin" color="#10b981" />
                  ) : playingMessageId && !isTtsPaused ? (
                    <Volume2 size={14} color="#10b981" className="animate-pulse" />
                  ) : (
                    <Play size={14} color="var(--accent, #0284c7)" fill="var(--accent, #0284c7)" />
                  )}
                </button>

                {/* 2. On-Hold / Resume Button */}
                <button
                  type="button"
                  disabled={!playingMessageId}
                  onClick={() => {
                    if (!playingMessageId) return;
                    if (isTtsPaused) {
                      resumeTtsPlayback();
                    } else {
                      pauseTtsPlayback();
                    }
                  }}
                  title={
                    !playingMessageId
                      ? "No active audio playback"
                      : isTtsPaused
                      ? "Click to Resume"
                      : "Click to Pause (On-Hold)"
                  }
                  style={{
                    height: 30,
                    padding: "0 7px",
                    background: isTtsPaused ? "rgba(245, 158, 11, 0.2)" : "transparent",
                    border: "none",
                    borderLeft: "1px solid var(--border-color)",
                    color: !playingMessageId ? "var(--text-muted)" : isTtsPaused ? "#f59e0b" : "var(--text-main)",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    cursor: !playingMessageId ? "not-allowed" : "pointer",
                    opacity: !playingMessageId ? 0.45 : 1,
                    transition: "all 0.15s ease",
                  }}
                >
                  {isTtsPaused ? (
                    <Play size={13} color="#f59e0b" fill="#f59e0b" />
                  ) : (
                    <Pause size={13} color={playingMessageId ? "var(--text-main)" : "var(--text-muted)"} />
                  )}
                </button>

                {/* 3. Repeat Button (No re-generation) */}
                <button
                  type="button"
                  onClick={repeatTtsPlayback}
                  title="Repeat last speech (Instant zero-latency replay without regeneration)"
                  style={{
                    height: 30,
                    padding: "0 7px",
                    background: "transparent",
                    border: "none",
                    borderLeft: "1px solid var(--border-color)",
                    color: "var(--text-main)",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    cursor: "pointer",
                    transition: "all 0.15s ease",
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.color = "var(--accent, #0284c7)";
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.color = "var(--text-main)";
                  }}
                >
                  <RotateCcw size={13} color="var(--accent, #0284c7)" />
                </button>

                {/* 3.5. Multi-Chunk Skip Controls (Alt + Left/Right) */}
                {playingMessageId && ttsCurrentChunkInfo && ttsCurrentChunkInfo.total > 1 && (
                  <>
                    <button
                      type="button"
                      disabled={ttsCurrentChunkInfo.current <= 1}
                      onClick={() => jumpToPrevChunk()}
                      title="Previous chunk (Shortcut: Alt + ←)"
                      style={{
                        height: 30,
                        padding: "0 6px",
                        background: "transparent",
                        border: "none",
                        borderLeft: "1px solid var(--border-color)",
                        color: ttsCurrentChunkInfo.current <= 1 ? "var(--text-muted)" : "#10b981",
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        cursor: ttsCurrentChunkInfo.current <= 1 ? "not-allowed" : "pointer",
                        opacity: ttsCurrentChunkInfo.current <= 1 ? 0.4 : 1,
                        transition: "all 0.15s ease",
                      }}
                    >
                      <SkipBack size={12} />
                    </button>

                    <span
                      style={{
                        height: 30,
                        padding: "0 5px",
                        borderLeft: "1px solid var(--border-color)",
                        fontSize: 10,
                        fontWeight: 700,
                        color: "#10b981",
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        whiteSpace: "nowrap",
                      }}
                      title={`Reading chunk ${ttsCurrentChunkInfo.current} of ${ttsCurrentChunkInfo.total}. Press Alt + Left/Right to jump`}
                    >
                      {ttsCurrentChunkInfo.current}/{ttsCurrentChunkInfo.total}
                    </span>

                    <button
                      type="button"
                      disabled={ttsCurrentChunkInfo.current >= ttsCurrentChunkInfo.total}
                      onClick={() => jumpToNextChunk()}
                      title="Next chunk (Shortcut: Alt + →)"
                      style={{
                        height: 30,
                        padding: "0 6px",
                        background: "transparent",
                        border: "none",
                        borderLeft: "1px solid var(--border-color)",
                        color: ttsCurrentChunkInfo.current >= ttsCurrentChunkInfo.total ? "var(--text-muted)" : "#10b981",
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        cursor: ttsCurrentChunkInfo.current >= ttsCurrentChunkInfo.total ? "not-allowed" : "pointer",
                        opacity: ttsCurrentChunkInfo.current >= ttsCurrentChunkInfo.total ? 0.4 : 1,
                        transition: "all 0.15s ease",
                      }}
                    >
                      <SkipForward size={12} />
                    </button>
                  </>
                )}

                {/* 4. Stop Button */}
                <button
                  type="button"
                  disabled={!playingMessageId && !isTtsLoading}
                  onClick={() => stopTtsPlayback()}
                  title="Click to stop playback (Stop)"
                  style={{
                    height: 30,
                    padding: "0 7px",
                    background: "transparent",
                    border: "none",
                    borderLeft: "1px solid var(--border-color)",
                    color: playingMessageId || isTtsLoading ? "#ef4444" : "var(--text-muted)",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    cursor: !playingMessageId && !isTtsLoading ? "not-allowed" : "pointer",
                    opacity: !playingMessageId && !isTtsLoading ? 0.45 : 1,
                    transition: "all 0.15s ease",
                  }}
                >
                  <Square size={12} fill={playingMessageId || isTtsLoading ? "#ef4444" : "var(--text-muted)"} />
                </button>

                {/* 5. Setup Dropdown Trigger */}
                <button
                  type="button"
                  onClick={() => setShowTtsMenu(!showTtsMenu)}
                  title={`Voice Settings (Lang: ${ttsLang === "cantonese" ? "Cantonese" : ttsLang === "mandarin" ? "Mandarin" : "English"} | ${ttsEngine === "local" ? "Local" : "MiniMax"} | Timeout: ${ttsTimeout}s | ${ttsSpeed}x)`}
                  style={{
                    height: 30,
                    padding: "0 7px",
                    background: showTtsMenu ? "rgba(16, 185, 129, 0.15)" : "transparent",
                    border: "none",
                    borderLeft: "1px solid var(--border-color)",
                    color: showTtsMenu ? "#10b981" : "var(--text-muted)",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 3,
                    cursor: "pointer",
                    fontSize: 11,
                    fontWeight: 600,
                    transition: "all 0.15s ease",
                  }}
                >
                  <span>{ttsLang === "cantonese" ? "粵語" : ttsLang === "mandarin" ? "國語" : "English"}</span>
                  <ChevronDown
                    size={11}
                    style={{
                      transform: showTtsMenu ? "rotate(180deg)" : "rotate(0deg)",
                      transition: "transform 0.2s ease",
                    }}
                  />
                </button>
              </div>

              {/* TTS Voice Setup Dropdown Popover */}
              {showTtsMenu && (
                <div
                  style={{
                    position: "absolute",
                    right: 0,
                    top: "calc(100% + 8px)",
                    width: 320,
                    background: "var(--bg-secondary, #1e293b)",
                    border: "1px solid var(--border-color, #334155)",
                    borderRadius: 12,
                    boxShadow: "0 12px 30px rgba(0,0,0,0.45)",
                    zIndex: 1000,
                    padding: "12px",
                    display: "flex",
                    flexDirection: "column",
                    gap: 10,
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", borderBottom: "1px solid var(--border-color)", paddingBottom: 6 }}>
                    <span style={{ fontSize: 11, fontWeight: 700, color: "var(--text-muted)", letterSpacing: "0.5px" }}>
                      {ttsLang === "cantonese" ? "語音設定 (VOICE SETUP)" : ttsLang === "mandarin" ? "語音設定 (VOICE SETUP)" : "VOICE SETUP"}
                    </span>
                    {playingMessageId && (
                      <button
                        type="button"
                        onClick={() => stopTtsPlayback()}
                        style={{
                          background: "rgba(239, 68, 68, 0.15)",
                          border: "1px solid #ef4444",
                          color: "#ef4444",
                          borderRadius: 4,
                          padding: "1px 6px",
                          fontSize: 10,
                          fontWeight: 700,
                          cursor: "pointer",
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 3,
                        }}
                      >
                        <Square size={9} fill="#ef4444" /> {ttsLang === "cantonese" || ttsLang === "mandarin" ? "停止播放" : "Stop"}
                      </button>
                    )}
                  </div>

                  {/* Engine Selection: Option 1 vs Option 2 */}
                  <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                    {/* Option 1: Local Browser TTS */}
                    <div
                      onClick={() => {
                        setTtsEngine("local");
                        try {
                          localStorage.setItem("minibot_tts_engine", "local");
                        } catch {}
                      }}
                      style={{
                        padding: "8px 10px",
                        borderRadius: 8,
                        border: ttsEngine === "local" ? "1px solid #10b981" : "1px solid var(--border-color)",
                        background: ttsEngine === "local" ? "rgba(16, 185, 129, 0.12)" : "var(--bg-card)",
                        cursor: "pointer",
                        display: "flex",
                        flexDirection: "column",
                        gap: 2,
                        transition: "all 0.15s ease",
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                        <span style={{ fontSize: 12, fontWeight: 700, color: ttsEngine === "local" ? "#10b981" : "var(--text-main)" }}>
                          {ttsLang === "cantonese" ? "1. 本地瀏覽器語音 (Local Browser TTS)" : ttsLang === "mandarin" ? "1. 本地瀏覽器語音 (Local Browser TTS)" : "1. Local Browser TTS"}
                        </span>
                        {ttsEngine === "local" && <Check size={14} color="#10b981" />}
                      </div>
                      <span style={{ fontSize: 11, color: "var(--text-muted)" }}>
                        {ttsLang === "cantonese"
                          ? "本機 Web Speech API (支援系統聲線與 Google 聲線，離線零延遲)"
                          : ttsLang === "mandarin"
                          ? "本機 Web Speech API (支援系統聲線與 Google 聲線，離線零延遲)"
                          : "System Web Speech API (Local & Google voices, zero latency)"}
                      </span>
                    </div>

                    {/* Option 2: MiniMax Neural Voice API */}
                    <div
                      onClick={() => {
                        setTtsEngine("minimax");
                        try {
                          localStorage.setItem("minibot_tts_engine", "minimax");
                        } catch {}
                      }}
                      style={{
                        padding: "8px 10px",
                        borderRadius: 8,
                        border: ttsEngine === "minimax" ? "1px solid #10b981" : "1px solid var(--border-color)",
                        background: ttsEngine === "minimax" ? "rgba(16, 185, 129, 0.12)" : "var(--bg-card)",
                        cursor: "pointer",
                        display: "flex",
                        flexDirection: "column",
                        gap: 2,
                        transition: "all 0.15s ease",
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                        <span style={{ fontSize: 12, fontWeight: 700, color: ttsEngine === "minimax" ? "#10b981" : "var(--text-main)" }}>
                          {ttsLang === "cantonese" ? "2. MiniMax 雲端大模型語音 (Voice API)" : ttsLang === "mandarin" ? "2. MiniMax 雲端大模型語音 (Voice API)" : "2. MiniMax Voice API"}
                        </span>
                        {ttsEngine === "minimax" && <Check size={14} color="#10b981" />}
                      </div>
                      <span style={{ fontSize: 11, color: "var(--text-muted)" }}>
                        {ttsLang === "cantonese"
                          ? "MiniMax Speech-2.8-HD 超逼真磁性真人語音"
                          : ttsLang === "mandarin"
                          ? "MiniMax Speech-2.8-HD 超逼真磁性真人語音"
                          : "Speech-2.8-HD Neural AI voices with expressive tones"}
                      </span>
                    </div>
                  </div>

                  {/* Language Selector: Cantonese / Mandarin / English */}
                  <div style={{ display: "flex", flexDirection: "column", gap: 6, background: "var(--bg-card)", padding: 8, borderRadius: 8, border: "1px solid var(--border-color)" }}>
                    <span style={{ fontSize: 11, fontWeight: 600, color: "var(--text-muted)" }}>
                      {ttsLang === "cantonese" || ttsLang === "mandarin" ? "語音語言 (Voice Language):" : "Voice Language:"}
                    </span>
                    <div style={{ display: "flex", gap: 4 }}>
                      {[
                        { id: "cantonese", label: ttsLang === "cantonese" || ttsLang === "mandarin" ? "🇭🇰 粵語" : "🇭🇰 Cantonese", defaultVoice: "Cantonese_CuteGirl" },
                        { id: "mandarin", label: ttsLang === "cantonese" || ttsLang === "mandarin" ? "🇨🇳 國語" : "🇨🇳 Mandarin", defaultVoice: "female-yujie" },
                        { id: "english", label: ttsLang === "cantonese" || ttsLang === "mandarin" ? "🇬🇧 英語" : "🇬🇧 English", defaultVoice: "English_Trustworthy_Man" }
                      ].map((item) => {
                        const isSelected = ttsLang === item.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => {
                              const newLang = item.id as "cantonese" | "mandarin" | "english";
                              setTtsLang(newLang);
                              try {
                                localStorage.setItem("minibot_tts_lang", newLang);
                              } catch {}
                              setTtsVoiceId(item.defaultVoice);
                              try {
                                localStorage.setItem("minibot_tts_voice_id", item.defaultVoice);
                              } catch {}
                              setLocalTtsVoiceURI("");
                              try {
                                localStorage.removeItem("minibot_local_tts_voice_uri");
                              } catch {}
                            }}
                            style={{
                              flex: 1,
                              padding: "5px 2px",
                              borderRadius: 6,
                              border: isSelected ? "1px solid #10b981" : "1px solid var(--border-color)",
                              background: isSelected ? "rgba(16, 185, 129, 0.15)" : "var(--bg-secondary)",
                              color: isSelected ? "#10b981" : "var(--text-main)",
                              fontSize: 11,
                              fontWeight: isSelected ? 700 : 500,
                              cursor: "pointer",
                              transition: "all 0.15s ease",
                            }}
                          >
                            {item.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* 🌐 英文內容自動轉廣東話朗讀 (Auto English ➔ Cantonese Translation Toggle) */}
                  <div
                    onClick={() => {
                      const next = !ttsTranslateEnglish;
                      setTtsTranslateEnglish(next);
                      try {
                        localStorage.setItem("minibot_tts_translate_en", String(next));
                      } catch {}
                    }}
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      gap: 4,
                      background: ttsTranslateEnglish ? "rgba(16, 185, 129, 0.12)" : "var(--bg-card)",
                      padding: "8px 10px",
                      borderRadius: 8,
                      border: ttsTranslateEnglish ? "1px solid #10b981" : "1px solid var(--border-color)",
                      cursor: "pointer",
                      transition: "all 0.15s ease",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                        <Globe size={13} color={ttsTranslateEnglish ? "#10b981" : "var(--text-muted)"} />
                        <span style={{ fontSize: 11, fontWeight: 700, color: ttsTranslateEnglish ? "#10b981" : "var(--text-main)" }}>
                          {ttsLang === "cantonese" || ttsLang === "mandarin" ? "英文轉廣東話語音輸出" : "English to Cantonese Voice"}
                        </span>
                      </div>
                      <div
                        style={{
                          width: 30,
                          height: 16,
                          borderRadius: 9999,
                          background: ttsTranslateEnglish ? "#10b981" : "var(--border-color)",
                          position: "relative",
                          transition: "background 0.2s ease",
                        }}
                      >
                        <div
                          style={{
                            width: 12,
                            height: 12,
                            borderRadius: 9999,
                            background: "#ffffff",
                            position: "absolute",
                            top: 2,
                            left: ttsTranslateEnglish ? 16 : 2,
                            transition: "left 0.2s ease",
                            boxShadow: "0 1px 2px rgba(0,0,0,0.3)",
                          }}
                        />
                      </div>
                    </div>
                    <span style={{ fontSize: 10, color: "var(--text-muted)", lineHeight: 1.35 }}>
                      {ttsLang === "cantonese" || ttsLang === "mandarin"
                        ? "遇英文內容時自動轉為地道香港口語粵語朗讀，技術 Term、Code 與專有名詞維持英文"
                        : "Automatically converts English text into spoken Cantonese while keeping technical terms in English"}
                    </span>
                  </div>

                  {/* 🔕 顯示轉譯進度彈窗開關 (Show Translation Progress Modal Toggle) */}
                  <div
                    onClick={() => {
                      const next = !ttsShowTranslationAlert;
                      setTtsShowTranslationAlert(next);
                      try {
                        localStorage.setItem("minibot_tts_show_trans_alert", String(next));
                      } catch {}
                    }}
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      gap: 4,
                      background: ttsShowTranslationAlert ? "rgba(59, 130, 246, 0.12)" : "var(--bg-card)",
                      padding: "8px 10px",
                      borderRadius: 8,
                      border: ttsShowTranslationAlert ? "1px solid #3b82f6" : "1px solid var(--border-color)",
                      cursor: "pointer",
                      transition: "all 0.15s ease",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                        <Info size={13} color={ttsShowTranslationAlert ? "#3b82f6" : "var(--text-muted)"} />
                        <span style={{ fontSize: 11, fontWeight: 700, color: ttsShowTranslationAlert ? "#3b82f6" : "var(--text-main)" }}>
                          {ttsLang === "cantonese" || ttsLang === "mandarin" ? "顯示轉譯進度遮罩彈窗" : "Show Translation Progress Modal"}
                        </span>
                      </div>
                      <div
                        style={{
                          width: 30,
                          height: 16,
                          borderRadius: 9999,
                          background: ttsShowTranslationAlert ? "#3b82f6" : "var(--border-color)",
                          position: "relative",
                          transition: "background 0.2s ease",
                        }}
                      >
                        <div
                          style={{
                            width: 12,
                            height: 12,
                            borderRadius: 9999,
                            background: "#ffffff",
                            position: "absolute",
                            top: 2,
                            left: ttsShowTranslationAlert ? 16 : 2,
                            transition: "left 0.2s ease",
                            boxShadow: "0 1px 2px rgba(0,0,0,0.3)",
                          }}
                        />
                      </div>
                    </div>
                    <span style={{ fontSize: 10, color: "var(--text-muted)", lineHeight: 1.35 }}>
                      {ttsLang === "cantonese" || ttsLang === "mandarin"
                        ? "關閉後（建議）轉譯將在背景靜默處理，不彈出中央遮罩阻擋對話視線"
                        : "When disabled (recommended), translation runs quietly in background without obscuring chat view"}
                    </span>
                  </div>

                  {/* 📖 聖經經文讀法優化開關 (Bible Verse Reading Mode Toggle) */}
                  <div
                    onClick={() => {
                      const next = !ttsBibleMode;
                      setTtsBibleMode(next);
                      try {
                        localStorage.setItem("minibot_tts_bible_mode", String(next));
                      } catch {}
                    }}
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      gap: 4,
                      background: ttsBibleMode ? "rgba(139, 92, 246, 0.12)" : "var(--bg-card)",
                      padding: "8px 10px",
                      borderRadius: 8,
                      border: ttsBibleMode ? "1px solid #8b5cf6" : "1px solid var(--border-color)",
                      cursor: "pointer",
                      transition: "all 0.15s ease",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                        <BookOpen size={13} color={ttsBibleMode ? "#8b5cf6" : "var(--text-muted)"} />
                        <span style={{ fontSize: 11, fontWeight: 700, color: ttsBibleMode ? "#8b5cf6" : "var(--text-main)" }}>
                          {ttsLang === "cantonese" || ttsLang === "mandarin" ? "聖經經文讀法優化" : "Bible Verse Reading Mode"}
                        </span>
                      </div>
                      <div
                        style={{
                          width: 30,
                          height: 16,
                          borderRadius: 9999,
                          background: ttsBibleMode ? "#8b5cf6" : "var(--border-color)",
                          position: "relative",
                          transition: "background 0.2s ease",
                        }}
                      >
                        <div
                          style={{
                            width: 12,
                            height: 12,
                            borderRadius: 9999,
                            background: "#ffffff",
                            position: "absolute",
                            top: 2,
                            left: ttsBibleMode ? 16 : 2,
                            transition: "left 0.2s ease",
                            boxShadow: "0 1px 2px rgba(0,0,0,0.3)",
                          }}
                        />
                      </div>
                    </div>
                    <span style={{ fontSize: 10, color: "var(--text-muted)", lineHeight: 1.35 }}>
                      {ttsLang === "cantonese" || ttsLang === "mandarin"
                        ? "開啟後會將「1:12-15」讀成「一章 12 節至 15 節」，並自動避開時間與網址"
                        : "Reads references like 1:12-15 as 'chapter 1 verses 12 to 15' while ignoring times & URLs"}
                    </span>
                  </div>

                  {/* Local Voice Selector (When Local TTS is selected) */}
                  {ttsEngine === "local" && (
                    <div style={{ display: "flex", flexDirection: "column", gap: 4, background: "var(--bg-card)", padding: 8, borderRadius: 8, border: "1px solid var(--border-color)" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                        <span style={{ fontSize: 11, fontWeight: 600, color: "var(--text-muted)" }}>
                          {ttsLang === "cantonese"
                            ? "選擇本機聲音 (Voice Profile):"
                            : ttsLang === "mandarin"
                            ? "選擇本機聲音 (Voice Profile):"
                            : "Voice Profile (English):"}
                        </span>
                        <span style={{ fontSize: 10, color: "var(--text-muted)" }}>
                          {availableLocalVoices.length} {ttsLang === "cantonese" || ttsLang === "mandarin" ? "款可用" : "available"}
                        </span>
                      </div>
                      <select
                        value={localTtsVoiceURI}
                        onChange={(e) => {
                          const val = e.target.value;
                          setLocalTtsVoiceURI(val);
                          try {
                            localStorage.setItem("minibot_local_tts_voice_uri", val);
                          } catch {}
                        }}
                        style={{
                          width: "100%",
                          padding: "6px 8px",
                          borderRadius: 6,
                          background: "var(--bg-secondary)",
                          border: "1px solid var(--border-color)",
                          color: "var(--text-main)",
                          fontSize: 11,
                          outline: "none",
                          cursor: "pointer",
                        }}
                      >
                        <option value="">
                          {ttsLang === "cantonese"
                            ? "⚙️ 系統自動判定最佳粵語聲音"
                            : ttsLang === "mandarin"
                            ? "⚙️ 系統自動判定最佳國語聲音"
                            : "⚙️ Auto (Best match for English)"}
                        </option>
                        {(() => {
                          const filtered = availableLocalVoices.filter((v) => {
                            const l = v.lang.toLowerCase();
                            if (ttsLang === "cantonese") return l.includes("hk") || l.includes("yue");
                            if (ttsLang === "mandarin") return (l.startsWith("zh") && !l.includes("hk")) || l.includes("tw") || l.includes("cn");
                            return l.startsWith("en");
                          });
                          const listToShow = filtered.length > 0 ? filtered : availableLocalVoices;
                          return listToShow.map((v) => {
                            const isMale = v.name.toLowerCase().includes("danny") || v.name.toLowerCase().includes("male") || v.name.toLowerCase().includes("man") || v.name.toLowerCase().includes("david");
                            const isFemale = v.name.toLowerCase().includes("sin-ji") || v.name.toLowerCase().includes("tracy") || v.name.toLowerCase().includes("female") || v.name.toLowerCase().includes("zira") || v.name.toLowerCase().includes("woman");
                            const tag = isMale
                              ? (ttsLang === "cantonese" || ttsLang === "mandarin" ? " [男聲]" : " [Male]")
                              : isFemale
                              ? (ttsLang === "cantonese" || ttsLang === "mandarin" ? " [女聲]" : " [Female]")
                              : "";
                            return (
                              <option key={v.voiceURI} value={v.voiceURI}>
                                {v.name} ({v.lang}){tag}
                              </option>
                            );
                          });
                        })()}
                      </select>
                    </div>
                  )}

                  {/* MiniMax Persona Selector (When MiniMax is selected) */}
                  {ttsEngine === "minimax" && (
                    <div style={{ display: "flex", flexDirection: "column", gap: 4, background: "var(--bg-card)", padding: 8, borderRadius: 8, border: "1px solid var(--border-color)" }}>
                      <span style={{ fontSize: 11, fontWeight: 600, color: "var(--text-muted)" }}>
                        {ttsLang === "cantonese"
                          ? "人格聲線 (Voice Persona):"
                          : ttsLang === "mandarin"
                          ? "人格聲線 (Voice Persona):"
                          : "Voice Persona (English):"}
                      </span>
                      <select
                        value={ttsVoiceId}
                        onChange={(e) => {
                          const val = e.target.value;
                          setTtsVoiceId(val);
                          try {
                            localStorage.setItem("minibot_tts_voice_id", val);
                          } catch {}
                        }}
                        style={{
                          width: "100%",
                          padding: "6px 8px",
                          borderRadius: 6,
                          background: "var(--bg-secondary)",
                          border: "1px solid var(--border-color)",
                          color: "var(--text-main)",
                          fontSize: 11,
                          outline: "none",
                          cursor: "pointer",
                        }}
                      >
                        {ttsLang === "cantonese" && (
                          <>
                            <option value="Cantonese_CuteGirl">🌟 Cute Girl (元氣輕快女孩)</option>
                            <option value="Cantonese_KindWoman">🌸 Kind Woman (溫暖親切大姐姐)</option>
                            <option value="Cantonese_ProfessionalHost（F)">🎙️ Professional Host (知性幹練女主播)</option>
                            <option value="Cantonese_GentleLady">☕ Gentle Lady (溫柔磁性熟女)</option>
                            <option value="cantonese_male">👔 Cantonese Male (地道香港男聲)</option>
                            <option value="presenter_male">🎙️ Presenter Male (沉穩男主持)</option>
                          </>
                        )}
                        {ttsLang === "mandarin" && (
                          <>
                            <option value="female-yujie">🌟 Female Yujie (溫柔知性御姐)</option>
                            <option value="female-tianmei">🌸 Female Tianmei (甜美親切少女)</option>
                            <option value="sweet_girl">🍓 Sweet Girl (甜美萌妹)</option>
                            <option value="qiaopi_mengmei">✨ Qiaopi Mengmei (俏皮萌妹)</option>
                            <option value="presenter_male">🎙️ Presenter Male (沉穩專業播音員)</option>
                            <option value="presenter_female">📻 Presenter Female (專業新聞女主播)</option>
                            <option value="male-qn-qingse">⚡ Male Youth (陽光青澀少年)</option>
                            <option value="male-qn-jingying">👔 Elite Male (商務菁英男聲)</option>
                            <option value="audiobook_female_1">📖 Audiobook Female (故事女主播)</option>
                            <option value="audiobook_male_1">📚 Audiobook Male (故事男主播)</option>
                          </>
                        )}
                        {ttsLang === "english" && (
                          <>
                            <option value="English_Trustworthy_Man">💼 Trustworthy Man (商務穩重男聲)</option>
                            <option value="English_Graceful_Lady">🌸 Graceful Lady (優雅知性女聲)</option>
                            <option value="English_expressive_narrator">🎙️ Expressive Narrator (生動旁白男聲)</option>
                            <option value="English_captivating_female">✨ Captivating Female (魅力迷人女聲)</option>
                          </>
                        )}
                      </select>
                    </div>
                  )}

                  {/* Speed Adjustment Slider & Presets */}
                  <div style={{ display: "flex", flexDirection: "column", gap: 6, background: "var(--bg-card)", padding: 8, borderRadius: 8, border: "1px solid var(--border-color)" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <span style={{ fontSize: 11, fontWeight: 600, color: "var(--text-muted)" }}>
                        {ttsLang === "cantonese" || ttsLang === "mandarin" ? "播放速度 (Playback Speed):" : "Playback Speed:"}
                      </span>
                      <span style={{ fontSize: 11, fontWeight: 700, color: "var(--accent)" }}>
                        {ttsSpeed.toFixed(2)}x
                      </span>
                    </div>

                    <input
                      type="range"
                      min="0.5"
                      max="2.0"
                      step="0.05"
                      value={ttsSpeed}
                      onChange={(e) => {
                        const val = parseFloat(e.target.value);
                        setTtsSpeed(val);
                        try {
                          localStorage.setItem("minibot_tts_speed", String(val));
                        } catch {}
                      }}
                      style={{ width: "100%", cursor: "pointer" }}
                    />

                    {/* Quick Speed Pills */}
                    <div style={{ display: "flex", gap: 4, justifyContent: "space-between" }}>
                      {[0.8, 1.0, 1.25, 1.5].map((spd) => (
                        <button
                          key={spd}
                          type="button"
                          onClick={() => {
                            setTtsSpeed(spd);
                            try {
                              localStorage.setItem("minibot_tts_speed", String(spd));
                            } catch {}
                          }}
                          style={{
                            flex: 1,
                            padding: "3px 0",
                            borderRadius: 4,
                            border: ttsSpeed === spd ? "1px solid var(--accent)" : "1px solid var(--border-color)",
                            background: ttsSpeed === spd ? "rgba(2, 132, 199, 0.15)" : "var(--bg-secondary)",
                            color: ttsSpeed === spd ? "var(--accent)" : "var(--text-muted)",
                            fontSize: 10,
                            fontWeight: 600,
                            cursor: "pointer",
                          }}
                        >
                          {spd}x
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* ⏱️ TTS Timeout Setting */}
                  <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <span style={{ fontSize: 11, fontWeight: 700, color: "var(--text-muted)" }}>
                        {ttsLang === "cantonese" || ttsLang === "mandarin" ? "合成超時上限 (TIMEOUT)" : "TTS TIMEOUT LIMIT"}
                      </span>
                      <span style={{ fontSize: 11, fontWeight: 700, color: "var(--accent)" }}>
                        {ttsTimeout}s
                      </span>
                    </div>
                    <div style={{ display: "flex", gap: 5 }}>
                      {[5, 10, 15, 30, 60].map((sec) => (
                        <button
                          key={sec}
                          type="button"
                          onClick={() => {
                            setTtsTimeout(sec);
                            try {
                              localStorage.setItem("minibot_tts_timeout", String(sec));
                            } catch {}
                          }}
                          style={{
                            flex: 1,
                            padding: "3px 0",
                            borderRadius: 4,
                            border: ttsTimeout === sec ? "1px solid var(--accent)" : "1px solid var(--border-color)",
                            background: ttsTimeout === sec ? "rgba(2, 132, 199, 0.15)" : "var(--bg-secondary)",
                            color: ttsTimeout === sec ? "var(--accent)" : "var(--text-muted)",
                            fontSize: 10,
                            fontWeight: 600,
                            cursor: "pointer",
                          }}
                        >
                          {sec}s
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* 🔊 Test Voice Role / Persona Button */}
                  <div style={{ display: "flex", gap: 6 }}>
                    <button
                      type="button"
                      disabled={isTtsLoading && playingMessageId === "__tts_test_preview__"}
                      onClick={() => {
                        let testSampleText = "你好！呢個係本地瀏覽器粵語聲音測試，速度同聲線設定正常運作。";
                        if (ttsLang === "cantonese") {
                          testSampleText = ttsEngine === "local"
                            ? "你好！呢個係本地瀏覽器粵語聲音測試，速度同聲線設定正常運作。"
                            : "你好！我係你嘅 MiniMax 粵語語音助手，呢個係聲線角色測試。";
                        } else if (ttsLang === "mandarin") {
                          testSampleText = ttsEngine === "local"
                            ? "您好！這是本地瀏覽器國語聲音測試，語速與聲線設定正常運作。"
                            : "您好！我是您的 MiniMax 國語語音助手，這是聲線角色測試。";
                        } else {
                          testSampleText = ttsEngine === "local"
                            ? "Hello! This is a test of the local browser English voice synthesizer."
                            : "Hello! I am your MiniMax neural voice assistant. This is a voice persona test.";
                        }
                        playCantoneseTts(testSampleText, "__tts_test_preview__");
                      }}
                      style={{
                        flex: 1,
                        padding: "8px 12px",
                        borderRadius: 6,
                        background: playingMessageId === "__tts_test_preview__" ? "rgba(16, 185, 129, 0.15)" : "var(--bg-card)",
                        border: playingMessageId === "__tts_test_preview__" ? "1px solid #10b981" : "1px solid var(--border-color)",
                        color: playingMessageId === "__tts_test_preview__" ? "#10b981" : "var(--text-main)",
                        fontSize: 11,
                        fontWeight: 700,
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        gap: 6,
                        cursor: "pointer",
                        transition: "all 0.15s ease",
                      }}
                    >
                      {isTtsLoading && playingMessageId === "__tts_test_preview__" ? (
                        <>
                          <Loader2 size={12} className="spin" color="#10b981" />
                          <span>{ttsLang === "cantonese" || ttsLang === "mandarin" ? "合成音訊中..." : "Composing..."}</span>
                        </>
                      ) : playingMessageId === "__tts_test_preview__" ? (
                        <>
                          <Square size={11} fill="#10b981" />
                          <span>{ttsLang === "cantonese" || ttsLang === "mandarin" ? "正在測試 (點擊停止)" : "Testing (Click to stop)"}</span>
                        </>
                      ) : (
                        <>
                          <Play size={12} fill="currentColor" />
                          <span>{ttsLang === "cantonese" || ttsLang === "mandarin" ? "測試聲音角色" : "Test Voice"}</span>
                        </>
                      )}
                    </button>

                    {/* Quick Stop Button */}
                    {playingMessageId && (
                      <button
                        type="button"
                        onClick={() => stopTtsPlayback()}
                        title={ttsLang === "cantonese" || ttsLang === "mandarin" ? "停止播放" : "Stop playback"}
                        style={{
                          padding: "8px 12px",
                          borderRadius: 6,
                          background: "rgba(239, 68, 68, 0.15)",
                          border: "1px solid #ef4444",
                          color: "#ef4444",
                          fontSize: 11,
                          fontWeight: 700,
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          gap: 4,
                          cursor: "pointer",
                        }}
                      >
                        <Square size={11} fill="#ef4444" />
                        <span>{ttsLang === "cantonese" || ttsLang === "mandarin" ? "停止" : "Stop"}</span>
                      </button>
                    )}
                  </div>

                  {/* 🔑 Voice LLM Settings: Change API Key Only */}
                  <div style={{ marginTop: 2, paddingTop: 8, borderTop: "1px solid var(--border-color)", display: "flex", flexDirection: "column", gap: 6 }}>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                      <span style={{ fontSize: 11, fontWeight: 700, color: "#10b981", display: "flex", alignItems: "center", gap: 4 }}>
                        <Volume2 size={12} color="#10b981" />
                        {ttsLang === "cantonese"
                          ? "Voice LLM 設定 (金鑰變更)"
                          : ttsLang === "mandarin"
                          ? "Voice LLM 設定 (金鑰變更)"
                          : "Voice LLM Setting"}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setShowVoiceKeyEditor(!showVoiceKeyEditor);
                          if (!showVoiceKeyEditor && config?.voice?.apiKey) {
                            setCustomVoiceApiKey(config.voice.apiKey.includes("****") ? "" : config.voice.apiKey);
                          }
                        }}
                        style={{
                          background: "transparent",
                          border: "none",
                          color: showVoiceKeyEditor ? "#10b981" : "var(--accent)",
                          cursor: "pointer",
                          fontSize: 10.5,
                          fontWeight: 600,
                          padding: 0,
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 2,
                        }}
                      >
                        {showVoiceKeyEditor
                          ? (ttsLang === "cantonese" || ttsLang === "mandarin" ? "收起" : "Hide")
                          : (ttsLang === "cantonese" || ttsLang === "mandarin" ? "變更 API Key" : "Change API Key")}
                      </button>
                    </div>

                    {showVoiceKeyEditor && (
                      <div style={{ background: "var(--bg-card)", padding: 8, borderRadius: 8, border: "1px solid var(--border-color)", display: "flex", flexDirection: "column", gap: 6 }}>
                        <div style={{ fontSize: 10, color: "var(--text-muted)", lineHeight: 1.3 }}>
                          {ttsLang === "cantonese"
                            ? "輸入 MiniMax Voice API Key（若留空將自動沿用主 LLM 金鑰）："
                            : ttsLang === "mandarin"
                            ? "輸入 MiniMax Voice API Key（若留空將自動沿用主 LLM 金鑰）："
                            : "Enter MiniMax Voice API Key (leave empty to inherit main LLM key):"}
                        </div>
                        <div style={{ display: "flex", gap: 4 }}>
                          <input
                            type="password"
                            value={customVoiceApiKey}
                            onChange={(e) => setCustomVoiceApiKey(e.target.value)}
                            placeholder={config?.voice?.apiKey || "sk-cp-..."}
                            style={{
                              flex: 1,
                              background: "var(--bg-secondary)",
                              border: "1px solid var(--border-color)",
                              borderRadius: 4,
                              padding: "5px 8px",
                              fontSize: 11,
                              color: "var(--text-main)",
                              outline: "none",
                              fontFamily: "monospace",
                            }}
                          />
                          <button
                            type="button"
                            disabled={isSavingVoiceKey}
                            onClick={() => saveVoiceApiKeyOnly(customVoiceApiKey)}
                            style={{
                              padding: "5px 10px",
                              borderRadius: 4,
                              background: "#10b981",
                              border: "none",
                              color: "#ffffff",
                              fontSize: 11,
                              fontWeight: 700,
                              cursor: isSavingVoiceKey ? "not-allowed" : "pointer",
                              display: "inline-flex",
                              alignItems: "center",
                              gap: 4,
                              whiteSpace: "nowrap",
                            }}
                          >
                            {isSavingVoiceKey ? <Loader2 size={11} className="spin" /> : <Check size={11} />}
                            <span>{ttsLang === "cantonese" || ttsLang === "mandarin" ? "儲存" : "Save"}</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* 🇭🇰 粵語對照 Floating Window Nav Bar Trigger & Playback Controls */}
            {(() => {
              const activeMsgId =
                activeFloatingCantoneseMessageId ||
                playingMessageId ||
                Object.entries(ttsTranslationState).filter(([_, v]) => (v.translatedChunks && v.translatedChunks.length > 0) || v.isTranslating).pop()?.[0];
              const activeTranslationData = activeMsgId ? ttsTranslationState[activeMsgId] : null;
              const hasTranslation = Boolean(activeTranslationData && ((activeTranslationData.translatedChunks && activeTranslationData.translatedChunks.length > 0) || activeTranslationData.isTranslating));
              if (!hasTranslation) return null;

              return (
                <div style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                  <button
                    type="button"
                    onClick={() => {
                      if (activeMsgId && !activeFloatingCantoneseMessageId) {
                        setActiveFloatingCantoneseMessageId(activeMsgId);
                      }
                      setShowCantoneseFloatingWindow(!showCantoneseFloatingWindow);
                      setIsCantoneseFloatingMinimized(false);
                    }}
                    title="Toggle Cantonese/English Spoken Translation Window"
                    style={{
                      height: 30,
                      padding: "0 10px",
                      borderRadius: 6,
                      background: showCantoneseFloatingWindow
                        ? "rgba(16, 185, 129, 0.22)"
                        : "rgba(16, 185, 129, 0.1)",
                      border: showCantoneseFloatingWindow
                        ? "1px solid #10b981"
                        : "1px solid rgba(16, 185, 129, 0.35)",
                      color: "#10b981",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 5,
                      cursor: "pointer",
                      fontSize: 11,
                      fontWeight: 700,
                      transition: "all 0.15s ease",
                      boxShadow: showCantoneseFloatingWindow ? "0 0 10px rgba(16, 185, 129, 0.35)" : "none",
                    }}
                  >
                    <Languages size={13} color="#10b981" />
                    <span>Cantonese View</span>
                    {activeTranslationData?.translatedChunks?.length ? (
                      <span
                        style={{
                          fontSize: 10,
                          padding: "1px 5px",
                          borderRadius: 8,
                          background: "#10b981",
                          color: "#ffffff",
                          fontWeight: 700,
                        }}
                      >
                        {(activeTranslationData.activeChunkIndex ?? 0) + 1}/{activeTranslationData.translatedChunks.length}
                      </span>
                    ) : null}
                  </button>

                  {playingMessageId ? (
                    <button
                      type="button"
                      onClick={() => {
                        if (isTtsPaused) {
                          resumeTtsPlayback();
                        } else {
                          pauseTtsPlayback();
                        }
                      }}
                      title={isTtsPaused ? "Resume Voice Playback" : "Pause Voice Playback"}
                      style={{
                        height: 30,
                        padding: "0 8px",
                        borderRadius: 6,
                        background: isTtsPaused ? "rgba(16, 185, 129, 0.15)" : "rgba(245, 158, 11, 0.15)",
                        border: isTtsPaused ? "1px solid #10b981" : "1px solid #f59e0b",
                        color: isTtsPaused ? "#10b981" : "#f59e0b",
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 4,
                        cursor: "pointer",
                        fontSize: 10,
                        fontWeight: 700,
                      }}
                    >
                      {isTtsPaused ? <Play size={10} fill="#10b981" /> : <Pause size={10} fill="#f59e0b" />}
                      <span>{isTtsPaused ? "Resume" : "Pause"}</span>
                    </button>
                  ) : null}
                </div>
              );
            })()}

          {/* Group Divider 3 -> 4 */}
          <div style={{ width: 1, height: 18, background: "var(--border-color)", flexShrink: 0, margin: "0 2px" }} />

          {/* Group 4: User Profile & Session Controls */}
          <div style={{ display: "flex", alignItems: "center", flexShrink: 0 }}>
            {/* SLS-Style User Dropdown Menu */}
            <div style={{ position: "relative" }} ref={userMenuRef}>
              <button
                onClick={() => setIsUserMenuOpen(!isUserMenuOpen)}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 6,
                  padding: "3px 8px 3px 5px",
                  borderRadius: 20,
                  background: isUserMenuOpen ? "var(--bg-card)" : "var(--bg-card)",
                  border: isUserMenuOpen ? "1px solid var(--accent)" : "1px solid var(--border-color)",
                  color: "var(--text-main)",
                  fontSize: 12,
                  cursor: "pointer",
                  transition: "all 0.15s ease",
                  outline: "none",
                }}
                onMouseEnter={(e) => {
                  if (!isUserMenuOpen) e.currentTarget.style.borderColor = "var(--accent)";
                }}
                onMouseLeave={(e) => {
                  if (!isUserMenuOpen) e.currentTarget.style.borderColor = "var(--border-color)";
                }}
              >
                <div
                  style={{
                    width: 24,
                    height: 24,
                    borderRadius: "50%",
                    background: "linear-gradient(135deg, var(--accent, #2563eb), #7c3aed)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontSize: 11,
                    fontWeight: 700,
                    color: "#fff",
                    boxShadow: "0 2px 4px rgba(0,0,0,0.15)",
                  }}
                >
                  {currentUser?.username ? currentUser.username.slice(0, 1).toUpperCase() : "U"}
                </div>
                <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", lineHeight: 1.1 }}>
                  <span style={{ fontWeight: 600, fontSize: 12 }}>
                    {currentUser?.displayName || currentUser?.username}
                  </span>
                  <span style={{ fontSize: 10, color: "var(--text-muted)", fontFamily: "monospace" }}>
                    #{currentUser?.userNumber}
                  </span>
                </div>
                <ChevronDown
                  size={13}
                  color="var(--text-muted)"
                  style={{
                    transform: isUserMenuOpen ? "rotate(180deg)" : "rotate(0deg)",
                    transition: "transform 0.2s ease",
                  }}
                />
              </button>

              {/* Dropdown Popover Card */}
              {isUserMenuOpen && (
                <div
                  style={{
                    position: "absolute",
                    right: 0,
                    top: "calc(100% + 8px)",
                    width: 240,
                    background: "var(--bg-secondary, #1e293b)",
                    border: "1px solid var(--border-color, #334155)",
                    borderRadius: 12,
                    boxShadow: "0 12px 30px rgba(0,0,0,0.45)",
                    zIndex: 1000,
                    padding: "8px 0",
                    display: "flex",
                    flexDirection: "column",
                  }}
                >
                  {/* User Profile Header */}
                  <div style={{ padding: "8px 14px 10px", borderBottom: "1px solid var(--border-color)" }}>
                    <div style={{ fontWeight: 600, fontSize: 12, color: "var(--text-main)" }}>
                      {currentUser?.displayName || currentUser?.username}
                    </div>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginTop: 3 }}>
                      <span style={{ fontSize: 11, color: "var(--text-muted)" }}>@{currentUser?.username}</span>
                      <span
                        style={{
                          fontSize: 10,
                          fontWeight: 600,
                          padding: "1px 6px",
                          borderRadius: 4,
                          background: currentUser?.role === "admin" ? "rgba(124, 58, 237, 0.15)" : "rgba(37, 99, 235, 0.15)",
                          color: currentUser?.role === "admin" ? "#a78bfa" : "var(--accent)",
                          textTransform: "uppercase",
                        }}
                      >
                        {currentUser?.role}
                      </span>
                    </div>
                  </div>

                  {/* Admin Functions Section (if Admin) */}
                  {currentUser?.role === "admin" && (
                    <>
                      <div style={{ padding: "6px 14px 2px", fontSize: 10, fontWeight: 700, color: "var(--text-muted)", letterSpacing: "0.5px" }}>
                        ADMIN FUNCTIONS
                      </div>
                      <button
                        onClick={() => {
                          setIsUserMenuOpen(false);
                          setShowUserMgmtModal(true);
                        }}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 8,
                          padding: "7px 14px",
                          background: "transparent",
                          border: "none",
                          color: "var(--text-main)",
                          fontSize: 12,
                          fontWeight: 600,
                          cursor: "pointer",
                          textAlign: "left",
                          transition: "background 0.15s ease",
                        }}
                        onMouseEnter={(e) => (e.currentTarget.style.background = "var(--bg-card)")}
                        onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
                      >
                        <Users size={13} color="#a78bfa" />
                        <span>User Management</span>
                      </button>
                      <div style={{ height: 1, background: "var(--border-color)", margin: "4px 0" }} />
                    </>
                  )}

                  {/* User Functions Section */}
                  <div style={{ padding: "6px 14px 2px", fontSize: 10, fontWeight: 700, color: "var(--text-muted)", letterSpacing: "0.5px" }}>
                    USER FUNCTIONS
                  </div>

                  {/* 2FA Setup */}
                  <button
                    onClick={() => {
                      setIsUserMenuOpen(false);
                      setShow2FAModal(true);
                    }}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      padding: "7px 14px",
                      background: "transparent",
                      border: "none",
                      color: "var(--text-main)",
                      fontSize: 12,
                      fontWeight: 600,
                      cursor: "pointer",
                      textAlign: "left",
                      transition: "background 0.15s ease",
                    }}
                    onMouseEnter={(e) => (e.currentTarget.style.background = "var(--bg-card)")}
                    onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <Shield size={13} color={currentUser?.totpEnabled ? "#10b981" : "#f59e0b"} />
                      <span>2FA Authentication</span>
                    </div>
                    <span
                      style={{
                        fontSize: 10,
                        fontWeight: 700,
                        padding: "1px 5px",
                        borderRadius: 4,
                        background: currentUser?.totpEnabled ? "rgba(16, 185, 129, 0.15)" : "rgba(245, 158, 11, 0.15)",
                        color: currentUser?.totpEnabled ? "#10b981" : "#f59e0b",
                      }}
                    >
                      {currentUser?.totpEnabled ? "ON" : "OFF"}
                    </span>
                  </button>

                  {/* Change Password */}
                  <button
                    onClick={() => {
                      setIsUserMenuOpen(false);
                      setShowChangePasswordModal(true);
                    }}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 8,
                      padding: "7px 14px",
                      background: "transparent",
                      border: "none",
                      color: "var(--text-main)",
                      fontSize: 12,
                      fontWeight: 600,
                      cursor: "pointer",
                      textAlign: "left",
                      transition: "background 0.15s ease",
                    }}
                    onMouseEnter={(e) => (e.currentTarget.style.background = "var(--bg-card)")}
                    onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
                  >
                    <KeyRound size={13} color="var(--accent)" />
                    <span>Change Password</span>
                  </button>

                  {/* Font Selection (Segoe UI / Roboto) */}
                  <button
                    onClick={() => {
                      setFontPreference((prev) => (prev === "segoe-ui" ? "roboto" : "segoe-ui"));
                    }}
                    title="Toggle between Segoe UI (System) and Roboto (Google Font)"
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      padding: "7px 14px",
                      background: "transparent",
                      border: "none",
                      color: "var(--text-main)",
                      fontSize: 12,
                      fontWeight: 600,
                      cursor: "pointer",
                      textAlign: "left",
                      transition: "background 0.15s ease",
                    }}
                    onMouseEnter={(e) => (e.currentTarget.style.background = "var(--bg-card)")}
                    onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <Type size={13} color="#0284c7" />
                      <span>Font</span>
                    </div>
                    <span
                      style={{
                        fontSize: 10,
                        fontWeight: 700,
                        padding: "1px 6px",
                        borderRadius: 4,
                        background: fontPreference === "segoe-ui" ? "rgba(2, 132, 199, 0.12)" : "rgba(124, 58, 237, 0.12)",
                        color: fontPreference === "segoe-ui" ? "#0284c7" : "#7c3aed",
                      }}
                    >
                      {fontPreference === "segoe-ui" ? "Segoe UI" : "Roboto"}
                    </span>
                  </button>

                  <div style={{ height: 1, background: "var(--border-color)", margin: "4px 0" }} />

                  {/* Logout */}
                  <button
                    onClick={() => {
                      setIsUserMenuOpen(false);
                      logout();
                    }}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 8,
                      padding: "7px 14px",
                      background: "transparent",
                      border: "none",
                      color: "#ef4444",
                      fontSize: 12,
                      fontWeight: 600,
                      cursor: "pointer",
                      textAlign: "left",
                      transition: "background 0.15s ease",
                    }}
                    onMouseEnter={(e) => (e.currentTarget.style.background = "rgba(239, 68, 68, 0.1)")}
                    onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
                  >
                    <LogOut size={13} color="#ef4444" />
                    <span>Sign Out</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* Row 2: Lower Workspace & Main Content Area */}
      <div style={{ flex: 1, display: "flex", flexDirection: "row", width: "100%", height: "calc(100vh - 48px)", minHeight: 0, overflow: "hidden" }}>
      {/* Sidebar Navigation (Widened and optimized padding to show maximum title information) */}
      <div
        style={{
          width: showSidebar ? 370 : 0,
          minWidth: showSidebar ? 350 : 0,
          flexShrink: 0,
          background: "var(--bg-secondary)",
          borderRight: showSidebar ? "1px solid var(--border-color)" : "none",
          display: "flex",
          flexDirection: "column",
          padding: showSidebar ? "16px 8px" : "16px 0",
          overflow: "hidden",
          transition: "width 0.22s cubic-bezier(0.4, 0, 0.2, 1), min-width 0.22s cubic-bezier(0.4, 0, 0.2, 1), padding 0.22s ease",
          visibility: showSidebar ? "visible" : "hidden",
        }}
      >

        {/* Workspace Selector & Folder Management Card */}
        <div
          style={{
            background: "var(--bg-card)",
            borderRadius: 8,
            border: "1px solid var(--border-color)",
            padding: "10px 12px",
            marginBottom: 12,
            display: "flex",
            flexDirection: "column",
            gap: 8,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <Folder size={14} color="var(--accent)" />
              <span style={{ fontSize: 12, fontWeight: 700, color: "var(--text-main)" }}>
                Workspace
              </span>
            </div>
            <button
              onClick={() => setIsCreatingWs(!isCreatingWs)}
              title="Create new Workspace folder"
              style={{
                background: isCreatingWs ? "rgba(37, 99, 235, 0.15)" : "transparent",
                border: "1px solid var(--border-color)",
                color: "var(--text-main)",
                borderRadius: 4,
                padding: "2px 6px",
                cursor: "pointer",
                fontSize: 11,
                fontWeight: 600,
                display: "inline-flex",
                alignItems: "center",
                gap: 4,
                transition: "all 0.15s ease",
              }}
            >
              <FolderPlus size={12} color="var(--accent)" /> New
            </button>
          </div>

          {/* New Workspace Input Field */}
          {isCreatingWs && (
            <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
              <input
                type="text"
                placeholder="Folder name (e.g. BigFix-Audit)"
                value={newWsName}
                autoFocus
                onChange={(e) => setNewWsName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") handleCreateWorkspace();
                  else if (e.key === "Escape") setIsCreatingWs(false);
                }}
                style={{
                  flex: 1,
                  fontSize: 11,
                  padding: "4px 8px",
                  borderRadius: 4,
                  border: "1px solid var(--accent)",
                  background: "var(--bg-primary)",
                  color: "var(--text-main)",
                  outline: "none",
                }}
              />
              <button
                onClick={handleCreateWorkspace}
                title="Create"
                style={{
                  background: "rgba(16, 185, 129, 0.15)",
                  border: "1px solid rgba(16, 185, 129, 0.4)",
                  color: "#10b981",
                  borderRadius: 4,
                  padding: "4px 6px",
                  cursor: "pointer",
                  display: "inline-flex",
                  alignItems: "center",
                }}
              >
                <Check size={12} />
              </button>
              <button
                onClick={() => setIsCreatingWs(false)}
                title="Cancel"
                style={{
                  background: "transparent",
                  border: "1px solid var(--border-color)",
                  color: "var(--text-muted)",
                  borderRadius: 4,
                  padding: "4px 6px",
                  cursor: "pointer",
                  display: "inline-flex",
                  alignItems: "center",
                }}
              >
                <X size={12} />
              </button>
            </div>
          )}

          {/* Rename Workspace Input Field */}
          {isRenamingWs && (
            <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
              <input
                type="text"
                placeholder="New workspace name"
                value={renameWsInput}
                autoFocus
                onChange={(e) => setRenameWsInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") handleRenameWorkspace();
                  else if (e.key === "Escape") setIsRenamingWs(false);
                }}
                style={{
                  flex: 1,
                  fontSize: 11,
                  padding: "4px 8px",
                  borderRadius: 4,
                  border: "1px solid var(--accent)",
                  background: "var(--bg-primary)",
                  color: "var(--text-main)",
                  outline: "none",
                }}
              />
              <button
                onClick={handleRenameWorkspace}
                title="Save"
                style={{
                  background: "rgba(16, 185, 129, 0.15)",
                  border: "1px solid rgba(16, 185, 129, 0.4)",
                  color: "#10b981",
                  borderRadius: 4,
                  padding: "4px 6px",
                  cursor: "pointer",
                  display: "inline-flex",
                  alignItems: "center",
                }}
              >
                <Check size={12} />
              </button>
              <button
                onClick={() => setIsRenamingWs(false)}
                title="Cancel"
                style={{
                  background: "transparent",
                  border: "1px solid var(--border-color)",
                  color: "var(--text-muted)",
                  borderRadius: 4,
                  padding: "4px 6px",
                  cursor: "pointer",
                  display: "inline-flex",
                  alignItems: "center",
                }}
              >
                <X size={12} />
              </button>
            </div>
          )}

          {/* Workspace Dropdown Select */}
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <select
              value={currentWorkspace}
              onChange={(e) => switchWorkspace(e.target.value)}
              style={{
                flex: 1,
                fontSize: 11,
                fontWeight: 600,
                padding: "6px 8px",
                borderRadius: 6,
                border: "1px solid var(--border-color)",
                background: "var(--bg-secondary)",
                color: "var(--text-main)",
                outline: "none",
                cursor: "pointer",
              }}
            >
              {workspaces.map((ws) => (
                <option key={ws.name} value={ws.name}>
                  📁 {ws.name} ({ws.sessionCount} sessions)
                </option>
              ))}
            </select>

            {currentWorkspace !== "default" && (
              <>
                {/* Rename Workspace Icon Button */}
                <button
                  onClick={() => {
                    setIsRenamingWs(!isRenamingWs);
                    setRenameWsInput(currentWorkspace);
                    setIsCreatingWs(false);
                  }}
                  title="Rename current workspace"
                  style={{
                    background: "transparent",
                    border: "none",
                    color: "var(--text-muted)",
                    cursor: "pointer",
                    padding: "4px",
                    borderRadius: 4,
                    display: "inline-flex",
                    alignItems: "center",
                    transition: "color 0.15s",
                  }}
                  onMouseEnter={(e) => (e.currentTarget.style.color = "var(--accent)")}
                  onMouseLeave={(e) => (e.currentTarget.style.color = "var(--text-muted)")}
                >
                  <Edit2 size={13} />
                </button>

                {/* Delete Workspace Icon Button */}
                <button
                  onClick={(e) => handleDeleteWorkspace(e, currentWorkspace)}
                  disabled={isDeletingWs}
                  title={isDeletingWs ? "Deleting workspace..." : "Delete current workspace folder"}
                  style={{
                    background: "transparent",
                    border: "none",
                    color: isDeletingWs ? "#ef4444" : "var(--text-muted)",
                    cursor: isDeletingWs ? "not-allowed" : "pointer",
                    padding: "4px",
                    borderRadius: 4,
                    display: "inline-flex",
                    alignItems: "center",
                    transition: "color 0.15s",
                  }}
                  onMouseEnter={(e) => {
                    if (!isDeletingWs) e.currentTarget.style.color = "#ef4444";
                  }}
                  onMouseLeave={(e) => {
                    if (!isDeletingWs) e.currentTarget.style.color = "var(--text-muted)";
                  }}
                >
                  {isDeletingWs ? (
                    <Loader2 size={13} className="spin" color="#ef4444" />
                  ) : (
                    <Trash2 size={13} />
                  )}
                </button>
              </>
            )}
          </div>
        </div>

        {/* Collapsible Past Sessions Section (Matching Active Model Card Style) */}
        <div
          style={{
            background: "var(--bg-card)",
            borderRadius: 8,
            border: "1px solid var(--border-color)",
            marginBottom: 12,
            overflow: "hidden",
            display: "flex",
            flexDirection: "column",
            flex: 1,
            minHeight: showPastSessions ? 140 : "auto",
            transition: "flex 0.2s ease, min-height 0.2s ease",
          }}
        >
          {/* Header bar with compact New Chat button and controls */}
          <div
            onClick={() => setShowPastSessions(!showPastSessions)}
            style={{
              padding: "7px 10px",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              cursor: "pointer",
              background: showPastSessions ? "var(--bg-secondary)" : "transparent",
              userSelect: "none",
              borderBottom: showPastSessions ? "1px solid var(--border-color)" : "none",
            }}
            title="Click to collapse / expand past sessions"
          >
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              {/* Compact New Chat Button replacing the old large button & Past Sessions label */}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  startNewChat();
                }}
                title="Start a new chat session"
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 5,
                  padding: "4px 9px",
                  borderRadius: 6,
                  background: "var(--accent)",
                  color: "#ffffff",
                  border: "none",
                  cursor: "pointer",
                  fontSize: 12,
                  fontWeight: 600,
                  transition: "opacity 0.15s ease",
                  boxShadow: "0 1px 2px rgba(0,0,0,0.1)",
                }}
                onMouseEnter={(e) => (e.currentTarget.style.opacity = "0.9")}
                onMouseLeave={(e) => (e.currentTarget.style.opacity = "1")}
              >
                <PlusCircle size={13} />
                <span>New Chat</span>
              </button>
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              {/* Refresh icon button on the left of Logs badge */}
              <span
                style={{
                  cursor: "pointer",
                  display: "inline-flex",
                  alignItems: "center",
                  padding: "3px",
                  borderRadius: 4,
                  color: "var(--text-muted)",
                  transition: "color 0.15s",
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  fetchLogs();
                  fetchCollections();
                }}
                title="Refresh saved sessions and collections"
                onMouseEnter={(e) => (e.currentTarget.style.color = "var(--accent)")}
                onMouseLeave={(e) => (e.currentTarget.style.color = "var(--text-muted)")}
              >
                <RefreshCw size={11} />
              </span>

              <span
                style={{
                  fontSize: 10,
                  padding: "1px 6px",
                  borderRadius: 4,
                  background: "rgba(37, 99, 235, 0.1)",
                  color: "var(--accent)",
                  fontWeight: 600,
                }}
              >
                {savedSessions.length} Logs
              </span>

              {showPastSessions ? (
                <ChevronDown size={15} color="var(--text-muted)" />
              ) : (
                <ChevronRight size={15} color="var(--text-muted)" />
              )}
            </div>
          </div>

          {/* 🔀 Sub-Header: View Mode Switcher Pill (All Sessions vs Collections) */}
          {showPastSessions && (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                padding: "6px 10px",
                background: "var(--bg-main)",
                borderBottom: "1px solid var(--border-color)",
                gap: 6,
              }}
            >
              <div
                style={{
                  display: "inline-flex",
                  background: "var(--bg-card)",
                  padding: "2px",
                  borderRadius: 6,
                  border: "1px solid var(--border-color)",
                  gap: 2,
                }}
              >
                <button
                  type="button"
                  onClick={() => {
                    setSidebarViewMode("all");
                    try {
                      localStorage.setItem("minibot_sidebar_view_mode", "all");
                    } catch {}
                  }}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 4,
                    padding: "3px 8px",
                    borderRadius: 4,
                    fontSize: 11,
                    fontWeight: 600,
                    border: "none",
                    cursor: "pointer",
                    background: sidebarViewMode === "all" ? "var(--accent)" : "transparent",
                    color: sidebarViewMode === "all" ? "#ffffff" : "var(--text-muted)",
                    transition: "all 0.15s ease",
                  }}
                >
                  <FileText size={11} />
                  <span>All</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setSidebarViewMode("collections");
                    try {
                      localStorage.setItem("minibot_sidebar_view_mode", "collections");
                    } catch {}
                  }}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 4,
                    padding: "3px 8px",
                    borderRadius: 4,
                    fontSize: 11,
                    fontWeight: 600,
                    border: "none",
                    cursor: "pointer",
                    background: sidebarViewMode === "collections" ? "var(--accent)" : "transparent",
                    color: sidebarViewMode === "collections" ? "#ffffff" : "var(--text-muted)",
                    transition: "all 0.15s ease",
                  }}
                >
                  <Layers size={11} />
                  <span>Collections</span>
                  {collections.length > 0 && (
                    <span
                      style={{
                        fontSize: 9,
                        padding: "0 4px",
                        borderRadius: 10,
                        background: sidebarViewMode === "collections" ? "rgba(255,255,255,0.25)" : "rgba(37,99,235,0.12)",
                        color: sidebarViewMode === "collections" ? "#ffffff" : "var(--accent)",
                      }}
                    >
                      {collections.length}
                    </span>
                  )}
                </button>
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                {/* 🔘 Select Mode Trigger Button (Allow multi-selecting session cards) */}
                <button
                  type="button"
                  onClick={() => {
                    setIsMultiSelectMode(!isMultiSelectMode);
                    if (isMultiSelectMode) {
                      setSelectedSessionFiles(new Set());
                    }
                  }}
                  title={isMultiSelectMode ? "Exit Select Mode" : "Select cards to add to collection"}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 4,
                    padding: "3px 7px",
                    borderRadius: 5,
                    fontSize: 11,
                    fontWeight: 600,
                    border: isMultiSelectMode ? "1px solid var(--accent)" : "1px solid var(--border-color)",
                    background: isMultiSelectMode ? "var(--accent)" : "var(--bg-card)",
                    color: isMultiSelectMode ? "#ffffff" : "var(--text-muted)",
                    cursor: "pointer",
                    transition: "all 0.15s ease",
                  }}
                >
                  <CheckSquare size={12} />
                  <span>{isMultiSelectMode ? "Cancel" : "Select"}</span>
                </button>

                {sidebarViewMode === "collections" && !isMultiSelectMode && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsCreatingCollection(true);
                      setNewCollectionName("");
                    }}
                    title="Create new collection"
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 4,
                      padding: "3px 7px",
                      borderRadius: 5,
                      fontSize: 11,
                      fontWeight: 600,
                      border: "1px solid rgba(2, 132, 199, 0.3)",
                      background: "rgba(2, 132, 199, 0.08)",
                      color: "var(--accent)",
                      cursor: "pointer",
                      transition: "all 0.15s ease",
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.background = "var(--accent)";
                      e.currentTarget.style.color = "#ffffff";
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.background = "rgba(2, 132, 199, 0.08)";
                      e.currentTarget.style.color = "var(--accent)";
                    }}
                  >
                    <Plus size={12} />
                    <span>New</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* 🏷️ Multi-Select Active Action Banner */}
          {showPastSessions && isMultiSelectMode && (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                padding: "6px 10px",
                background: "rgba(2, 132, 199, 0.08)",
                borderBottom: "1px solid rgba(2, 132, 199, 0.2)",
                fontSize: 11,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <span style={{ fontWeight: 600, color: "var(--accent)" }}>
                  {selectedSessionFiles.size} selected
                </span>
                <span style={{ color: "var(--text-muted)" }}>•</span>
                <button
                  type="button"
                  onClick={() => {
                    if (selectedSessionFiles.size === savedSessions.length) {
                      setSelectedSessionFiles(new Set());
                    } else {
                      setSelectedSessionFiles(new Set(savedSessions.map((s) => s.filename)));
                    }
                  }}
                  style={{
                    background: "transparent",
                    border: "none",
                    color: "var(--accent)",
                    cursor: "pointer",
                    fontSize: 11,
                    padding: 0,
                    textDecoration: "underline",
                  }}
                >
                  {selectedSessionFiles.size === savedSessions.length ? "Deselect All" : "Select All"}
                </button>
              </div>

              <button
                type="button"
                disabled={selectedSessionFiles.size === 0}
                onClick={() => setShowBatchAssignModal(true)}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 4,
                  padding: "3px 8px",
                  borderRadius: 5,
                  fontSize: 11,
                  fontWeight: 600,
                  border: "none",
                  background: selectedSessionFiles.size > 0 ? "var(--accent)" : "rgba(100, 116, 139, 0.2)",
                  color: selectedSessionFiles.size > 0 ? "#ffffff" : "var(--text-muted)",
                  cursor: selectedSessionFiles.size > 0 ? "pointer" : "not-allowed",
                  transition: "all 0.15s ease",
                }}
              >
                <Bookmark size={11} />
                <span>Add to Collection</span>
              </button>
            </div>
          )}

          {/* Collapsible Sessions Body (Tree View Hierarchy) */}
          {showPastSessions && (
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: 5,
                overflowY: "auto",
                flex: 1,
                padding: "8px 5px",
              }}
            >
              {savedSessions.length === 0 ? (
                <div style={{ fontSize: 11, color: "var(--text-muted)", fontStyle: "italic", padding: "4px 0" }}>
                  No past logs yet.
                </div>
              ) : (() => {
                // Build Tree: Identify Root Sessions vs Sub-Conversations (Forks)
                const sessionMap = new Map<string, any>();
                const childrenMap = new Map<string, any[]>();
                const rootSessions: any[] = [];

                savedSessions.forEach((s) => {
                  sessionMap.set(s.filename, s);
                });

                savedSessions.forEach((s) => {
                  const parent = s.clonedFrom?.parentFilename;
                  if (parent && sessionMap.has(parent)) {
                    if (!childrenMap.has(parent)) {
                      childrenMap.set(parent, []);
                    }
                    childrenMap.get(parent)!.push(s);
                  } else {
                    rootSessions.push(s);
                  }
                });

                // Build Hierarchical Display Order Mapping (Root: #1, #2... Child: #32.1, #32.2... Grandchild: #32.1.1)
                const sessionIndexMap = new Map<string, string>();
                rootSessions.forEach((root, rootIdx) => {
                  const rootNum = (rootIdx + 1).toString();
                  sessionIndexMap.set(root.filename, rootNum);
                  const assignChildren = (parentFile: string, prefix: string) => {
                    const children = childrenMap.get(parentFile) || [];
                    children.forEach((child, cIdx) => {
                      const childNum = `${prefix}.${cIdx + 1}`;
                      sessionIndexMap.set(child.filename, childNum);
                      assignChildren(child.filename, childNum);
                    });
                  };
                  assignChildren(root.filename, rootNum);
                });

                // Render session card with multi-level depth support (Level 0: Root, Level 1: Sub, Level 2: Sub-sub/3rd level, etc.)
                const renderSessionCard = (
                  session: any,
                  depth: number = 0,
                  overrideIndex?: string | number,
                  customChildrenMap?: Map<string, any[]>,
                  customIndexMap?: Map<string, string>
                ) => {
                  const isActive = activeSessionFile === session.filename;
                  const itemIndex =
                    overrideIndex !== undefined
                      ? overrideIndex
                      : customIndexMap
                      ? customIndexMap.get(session.filename)
                      : sessionIndexMap.get(session.filename);
                  const children = (customChildrenMap ? customChildrenMap.get(session.filename) : childrenMap.get(session.filename)) || [];
                  const hasChildren = children.length > 0;
                  const isChild = depth > 0;

                  // Branch colors according to depth level (Max Level 5)
                  const branchColors = [
                    "var(--accent)",             // Root (0)
                    "rgba(168, 85, 247, 0.6)",   // Level 1 (Purple)
                    "rgba(236, 72, 153, 0.6)",   // Level 2 (Pink)
                    "rgba(20, 184, 166, 0.6)",   // Level 3 (Teal)
                    "rgba(245, 158, 11, 0.6)",   // Level 4 (Amber)
                    "rgba(239, 68, 68, 0.6)",    // Level 5 (Red / Max)
                  ];
                  const branchBorderColor = branchColors[Math.min(depth, 5)];

                  const isDraggingThis = draggedSessionKey === session.filename;
                  const isDragOverThis = dragOverSessionKey === session.filename;
                  const isDeletingThis = deletingSessionFile === session.filename;

                  return (
                    <div
                      key={session.filename}
                      draggable={!isMultiSelectMode && editingSessionFile !== session.filename && !isDeletingThis}
                      onDragStart={(e) => {
                        if (isMultiSelectMode || editingSessionFile === session.filename || isDeletingThis) {
                          e.preventDefault();
                          return;
                        }
                        setDraggedSessionKey(session.filename);
                        e.dataTransfer.effectAllowed = "move";
                        e.dataTransfer.setData("text/plain", session.filename);
                      }}
                      onDragOver={(e) => {
                        if (!draggedSessionKey || draggedSessionKey === session.filename || isDeletingThis) return;
                        e.preventDefault();
                        e.dataTransfer.dropEffect = "move";
                        if (dragOverSessionKey !== session.filename) {
                          setDragOverSessionKey(session.filename);
                        }
                      }}
                      onDragLeave={() => {
                        if (dragOverSessionKey === session.filename) {
                          setDragOverSessionKey(null);
                        }
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        if (!draggedSessionKey || draggedSessionKey === session.filename || isDeletingThis) {
                          setDraggedSessionKey(null);
                          setDragOverSessionKey(null);
                          return;
                        }

                        const currentList = [...savedSessions];
                        const sourceIdx = currentList.findIndex((s) => s.filename === draggedSessionKey);
                        const targetIdx = currentList.findIndex((s) => s.filename === session.filename);

                        if (sourceIdx !== -1 && targetIdx !== -1) {
                          const [movedItem] = currentList.splice(sourceIdx, 1);
                          currentList.splice(targetIdx, 0, movedItem);
                          handleReorderSessions(currentList);
                        }
                        setDraggedSessionKey(null);
                        setDragOverSessionKey(null);
                      }}
                      onDragEnd={() => {
                        setDraggedSessionKey(null);
                        setDragOverSessionKey(null);
                      }}
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        gap: 2,
                        opacity: isDeletingThis ? 0.45 : isDraggingThis ? 0.4 : 1,
                        pointerEvents: isDeletingThis ? "none" : "auto",
                        transition: "opacity 0.15s ease",
                      }}
                    >
                      <div
                        onClick={() => {
                          if (isMultiSelectMode) {
                            setSelectedSessionFiles((prev) => {
                              const next = new Set(prev);
                              if (next.has(session.filename)) {
                                next.delete(session.filename);
                              } else {
                                next.add(session.filename);
                              }
                              return next;
                            });
                          } else {
                            loadSession(session.filename);
                          }
                        }}
                        title={
                          isMultiSelectMode
                            ? "Click to select / deselect this card"
                            : `Click to load: ${session.filename}${depth > 0 ? ` (Fork Level ${depth} / 5)` : ""}`
                        }
                        style={{
                          padding: isChild ? "4px 6px" : "6px 8px",
                          borderRadius: 6,
                          fontSize: 11,
                          cursor: "pointer",
                          background: isMultiSelectMode && selectedSessionFiles.has(session.filename)
                            ? "rgba(2, 132, 199, 0.16)"
                            : isActive
                            ? "rgba(37, 99, 235, 0.14)"
                            : isChild
                            ? "var(--bg-primary)"
                            : "var(--bg-secondary)",
                          border: isMultiSelectMode && selectedSessionFiles.has(session.filename)
                            ? "1px solid var(--accent)"
                            : isDragOverThis
                            ? "2px dashed var(--accent)"
                            : isActive
                            ? "1px solid var(--accent)"
                            : "1px solid var(--border-color)",
                          transition: "all 0.15s ease",
                          position: "relative",
                          boxShadow: isActive ? "0 0 0 1px var(--accent)" : "none",
                        }}
                        onMouseEnter={(e) => {
                          if (!isActive && !isDragOverThis) e.currentTarget.style.borderColor = "var(--text-muted)";
                        }}
                        onMouseLeave={(e) => {
                          if (!isActive && !isDragOverThis) e.currentTarget.style.borderColor = "var(--border-color)";
                        }}
                      >
                        {/* First Line: Title Only (Full Width) */}
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 4 }}>
                          {editingSessionFile === session.filename ? (
                            <div
                              style={{ display: "flex", alignItems: "center", gap: 4, flex: 1 }}
                              onClick={(e) => e.stopPropagation()}
                            >
                              <input
                                type="text"
                                value={editingTitle}
                                autoFocus
                                onChange={(e) => setEditingTitle(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") {
                                    handleRenameSession(session.filename, editingTitle);
                                  } else if (e.key === "Escape") {
                                    setEditingSessionFile(null);
                                  }
                                }}
                                style={{
                                  flex: 1,
                                  fontSize: 11,
                                  padding: "2px 6px",
                                  borderRadius: 4,
                                  border: "1px solid var(--accent)",
                                  background: "var(--bg-card)",
                                  color: "var(--text-main)",
                                  outline: "none",
                                }}
                              />
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  e.preventDefault();
                                  handleRenameSession(session.filename, editingTitle);
                                }}
                                title="Save Title"
                                style={{
                                  background: "rgba(16, 185, 129, 0.15)",
                                  border: "1px solid rgba(16, 185, 129, 0.4)",
                                  color: "#10b981",
                                  borderRadius: 4,
                                  padding: "2px 4px",
                                  cursor: "pointer",
                                  display: "inline-flex",
                                  alignItems: "center",
                                }}
                              >
                                <Check size={12} />
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  e.preventDefault();
                                  setEditingSessionFile(null);
                                }}
                                title="Cancel"
                                style={{
                                  background: "transparent",
                                  border: "1px solid var(--border-color)",
                                  color: "var(--text-muted)",
                                  borderRadius: 4,
                                  padding: "2px 4px",
                                  cursor: "pointer",
                                  display: "inline-flex",
                                  alignItems: "center",
                                }}
                              >
                                <X size={12} />
                              </button>
                            </div>
                          ) : (
                            <div style={{ display: "flex", alignItems: "center", gap: 4, fontWeight: 600, color: "var(--text-main)", flex: 1, minWidth: 0 }}>
                              {/* Drag Handle Grip OR Checkbox when in Multi-Select Mode */}
                              {isMultiSelectMode ? (
                                <input
                                  type="checkbox"
                                  checked={selectedSessionFiles.has(session.filename)}
                                  onChange={(e) => {
                                    e.stopPropagation();
                                    setSelectedSessionFiles((prev) => {
                                      const next = new Set(prev);
                                      if (next.has(session.filename)) {
                                        next.delete(session.filename);
                                      } else {
                                        next.add(session.filename);
                                      }
                                      return next;
                                    });
                                  }}
                                  onClick={(e) => e.stopPropagation()}
                                  style={{
                                    cursor: "pointer",
                                    marginRight: 2,
                                    accentColor: "var(--accent)",
                                  }}
                                />
                              ) : (
                                <span
                                  style={{
                                    cursor: "grab",
                                    color: "var(--text-muted)",
                                    display: "inline-flex",
                                    alignItems: "center",
                                    opacity: 0.6,
                                    flexShrink: 0,
                                  }}
                                  title="Drag to reorder session"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <GripVertical size={11} />
                                </span>
                              )}
                              {depth === 0 ? (
                                <MessageSquare size={13} color="var(--accent)" style={{ flexShrink: 0 }} />
                              ) : depth === 1 ? (
                                <GitFork size={13} color="#a855f7" style={{ flexShrink: 0 }} />
                              ) : depth === 2 ? (
                                <GitFork size={13} color="#ec4899" style={{ flexShrink: 0 }} />
                              ) : depth === 3 ? (
                                <GitFork size={13} color="#14b8a6" style={{ flexShrink: 0 }} />
                              ) : depth === 4 ? (
                                <GitFork size={13} color="#f59e0b" style={{ flexShrink: 0 }} />
                              ) : (
                                <GitFork size={13} color="#ef4444" style={{ flexShrink: 0 }} />
                              )}
                              <span
                                style={{
                                  overflow: "hidden",
                                  textOverflow: "ellipsis",
                                  whiteSpace: "nowrap",
                                  fontSize: isChild ? 11.5 : 12.5,
                                  letterSpacing: "0.2px",
                                }}
                              >
                                {session.customTitle || session.preview || "Untitled Conversation"}
                              </span>
                            </div>
                          )}
                        </div>

                        {/* Second Line: Metadata (Numbering + Timestamp on Far Left, Badges & Action Icons on Far Right) */}
                        <div
                          style={{
                            fontSize: 9.5,
                            color: "var(--text-muted)",
                            marginTop: 4,
                            paddingLeft: 0,
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                            gap: 2,
                          }}
                        >
                          {/* Left Side: Numbering (#1 to #N) + Timestamp / Filename (Click to copy to clipboard) */}
                          <div style={{ display: "flex", alignItems: "center", gap: 4, minWidth: 0, overflow: "hidden" }}>
                            {itemIndex !== undefined && (
                              <span
                                style={{
                                  fontSize: 9,
                                  fontFamily: "ui-monospace, monospace",
                                  color: "var(--text-muted)",
                                  fontWeight: 700,
                                  padding: "0 3px",
                                  borderRadius: 3,
                                  backgroundColor: "rgba(100, 116, 139, 0.12)",
                                  flexShrink: 0,
                                  lineHeight: "13px",
                                }}
                                title={`Log #${itemIndex}`}
                              >
                                #{itemIndex}
                              </span>
                            )}
                            <span
                              onClick={async (e) => {
                                e.stopPropagation();
                                e.preventDefault();
                                try {
                                  await navigator.clipboard.writeText(session.filename);
                                  setCopiedSessionFilename(session.filename);
                                  setTimeout(() => {
                                    setCopiedSessionFilename((curr) => (curr === session.filename ? null : curr));
                                  }, 1800);
                                } catch (err) {
                                  console.error("Failed to copy filename:", err);
                                }
                              }}
                              title={copiedSessionFilename === session.filename ? "Copied to clipboard!" : `Click to copy filename (${session.filename})`}
                              style={{
                                fontFamily: "ui-monospace, monospace",
                                fontSize: 9.5,
                                whiteSpace: "nowrap",
                                color: copiedSessionFilename === session.filename ? "#10b981" : "var(--text-muted)",
                                letterSpacing: "-0.2px",
                                cursor: "pointer",
                                display: "inline-flex",
                                alignItems: "center",
                                gap: 3,
                                padding: "1px 3px",
                                borderRadius: 3,
                                transition: "all 0.15s ease",
                                backgroundColor: copiedSessionFilename === session.filename ? "rgba(16, 185, 129, 0.12)" : "transparent",
                              }}
                              onMouseEnter={(e) => {
                                if (copiedSessionFilename !== session.filename) {
                                  e.currentTarget.style.color = "var(--accent)";
                                  e.currentTarget.style.backgroundColor = "rgba(2, 132, 199, 0.08)";
                                }
                              }}
                              onMouseLeave={(e) => {
                                if (copiedSessionFilename !== session.filename) {
                                  e.currentTarget.style.color = "var(--text-muted)";
                                  e.currentTarget.style.backgroundColor = "transparent";
                                }
                              }}
                            >
                              {copiedSessionFilename === session.filename ? (
                                <>
                                  <Check size={9.5} style={{ color: "#10b981" }} />
                                  <span style={{ fontWeight: 600 }}>Copied!</span>
                                </>
                              ) : (
                                <>
                                  <Copy size={9} style={{ opacity: 0.6 }} />
                                  <span>{session.filename.replace(".md", "")}</span>
                                </>
                              )}
                            </span>
                          </div>

                          {/* Right Side: Attachment Badge & Action Icons */}
                          <div style={{ display: "flex", alignItems: "center", gap: 4, flexShrink: 0 }}>
                            {/* Attachment Badge if session has documents */}
                            {session.attachedDocCount && session.attachedDocCount > 0 ? (
                              <span
                                title={`${session.attachedDocCount} attached document(s)`}
                                style={{
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: 2,
                                  padding: "1px 4px",
                                  borderRadius: 4,
                                  fontSize: 9,
                                  fontWeight: 600,
                                  backgroundColor: "rgba(37, 99, 235, 0.12)",
                                  color: "var(--accent)",
                                  border: "1px solid rgba(37, 99, 235, 0.25)",
                                }}
                              >
                                <Paperclip size={9.5} />
                                {session.attachedDocCount}
                              </span>
                            ) : null}

                            {/* Action Icon Buttons Grouped on the Right */}
                            {editingSessionFile !== session.filename && (
                              <div style={{ display: "flex", alignItems: "center", gap: 1 }}>
                                {/* Sub-Conversation Inspector / Fork Icon Button (Dimmed & Disabled when max fork level 5+ reached) */}
                                <button
                                  disabled={depth >= 5}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    if (depth >= 5) return;
                                    setSubConvModalFile(session.filename);
                                  }}
                                  title={depth >= 5 ? "Max fork depth reached (Level 5) - cannot fork deeper" : "Inspect Sub-Conversations & Fork/Clone"}
                                  style={{
                                    background: "transparent",
                                    border: "none",
                                    cursor: depth >= 5 ? "not-allowed" : "pointer",
                                    opacity: depth >= 5 ? 0.3 : 1,
                                    padding: "2px 3px",
                                    borderRadius: 4,
                                    display: "inline-flex",
                                    alignItems: "center",
                                    justifyContent: "center",
                                    color: depth >= 5 ? "var(--text-muted)" : "var(--text-muted)",
                                    transition: "color 0.15s, background-color 0.15s, opacity 0.15s",
                                  }}
                                  onMouseEnter={(e) => {
                                    if (depth < 5) {
                                      e.currentTarget.style.color = "var(--accent)";
                                      e.currentTarget.style.backgroundColor = "rgba(37, 99, 235, 0.1)";
                                    }
                                  }}
                                  onMouseLeave={(e) => {
                                    if (depth < 5) {
                                      e.currentTarget.style.color = "var(--text-muted)";
                                      e.currentTarget.style.backgroundColor = "transparent";
                                    }
                                  }}
                                >
                                  <GitFork size={11.5} />
                                </button>

                                {/* Add / Assign to Collection Button */}
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSessionAddToCollectionTarget(session.filename);
                                  }}
                                  title="Add to Collection"
                                  style={{
                                    background: "transparent",
                                    border: "none",
                                    cursor: "pointer",
                                    padding: "2px 3px",
                                    borderRadius: 4,
                                    display: "inline-flex",
                                    alignItems: "center",
                                    justifyContent: "center",
                                    color: collections.some((c) => c.sessionFiles.includes(session.filename))
                                      ? "var(--accent)"
                                      : "var(--text-muted)",
                                    transition: "color 0.15s, background-color 0.15s",
                                  }}
                                  onMouseEnter={(e) => {
                                    e.currentTarget.style.color = "var(--accent)";
                                    e.currentTarget.style.backgroundColor = "rgba(37, 99, 235, 0.1)";
                                  }}
                                  onMouseLeave={(e) => {
                                    const isAssigned = collections.some((c) => c.sessionFiles.includes(session.filename));
                                    e.currentTarget.style.color = isAssigned ? "var(--accent)" : "var(--text-muted)";
                                    e.currentTarget.style.backgroundColor = "transparent";
                                  }}
                                >
                                  <Bookmark size={11.5} />
                                </button>

                                {/* Edit / Rename Icon Button */}
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setEditingSessionFile(session.filename);
                                    setEditingTitle(session.customTitle || session.preview || "");
                                  }}
                                  title="Rename this session"
                                  style={{
                                    background: "transparent",
                                    border: "none",
                                    cursor: "pointer",
                                    padding: "2px 3px",
                                    borderRadius: 4,
                                    display: "inline-flex",
                                    alignItems: "center",
                                    justifyContent: "center",
                                    color: "var(--text-muted)",
                                    transition: "color 0.15s, background-color 0.15s",
                                  }}
                                  onMouseEnter={(e) => {
                                    e.currentTarget.style.color = "var(--accent)";
                                    e.currentTarget.style.backgroundColor = "rgba(37, 99, 235, 0.1)";
                                  }}
                                  onMouseLeave={(e) => {
                                    e.currentTarget.style.color = "var(--text-muted)";
                                    e.currentTarget.style.backgroundColor = "transparent";
                                  }}
                                >
                                  <Edit2 size={11.5} />
                                </button>

                                {/* Delete Icon Button */}
                                <button
                                  onClick={(e) => deleteSession(e, session.filename)}
                                  disabled={isDeletingThis}
                                  title={isDeletingThis ? "Deleting session..." : "Delete this session"}
                                  style={{
                                    background: "transparent",
                                    border: "none",
                                    cursor: isDeletingThis ? "not-allowed" : "pointer",
                                    padding: "2px 3px",
                                    borderRadius: 4,
                                    display: "inline-flex",
                                    alignItems: "center",
                                    justifyContent: "center",
                                    color: isDeletingThis ? "#ef4444" : "var(--text-muted)",
                                    transition: "color 0.15s, background-color 0.15s",
                                  }}
                                  onMouseEnter={(e) => {
                                    if (!isDeletingThis) {
                                      e.currentTarget.style.color = "#ef4444";
                                      e.currentTarget.style.backgroundColor = "rgba(239, 68, 68, 0.1)";
                                    }
                                  }}
                                  onMouseLeave={(e) => {
                                    if (!isDeletingThis) {
                                      e.currentTarget.style.color = "var(--text-muted)";
                                      e.currentTarget.style.backgroundColor = "transparent";
                                    }
                                  }}
                                >
                                  {isDeletingThis ? (
                                    <Loader2 size={11.5} className="spin" color="#ef4444" />
                                  ) : (
                                    <Trash2 size={11.5} />
                                  )}
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Tree Branch Line & Sub-Conversations (Recursive for unlimited levels) */}
                      {hasChildren && (
                        <div
                          style={{
                            marginLeft: 6,
                            paddingLeft: 4,
                            borderLeft: `2px solid ${branchBorderColor}`,
                            display: "flex",
                            flexDirection: "column",
                            marginBottom: 3,
                          }}
                        >
                          {children.map((child) =>
                            renderSessionCard(child, depth + 1, undefined, customChildrenMap, customIndexMap)
                          )}
                        </div>
                      )}
                    </div>
                  );
                };

                // If in "collections" mode, render grouped Accordions
                if (sidebarViewMode === "collections") {
                  const assignedFileSet = new Set<string>();
                  collections.forEach((c) => {
                    c.sessionFiles.forEach((f) => assignedFileSet.add(f));
                  });

                  const unassignedSessions = savedSessions.filter((s) => !assignedFileSet.has(s.filename));

                  return (
                    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                      {/* List of Collections */}
                      {collections.length === 0 && unassignedSessions.length === 0 ? (
                        <div style={{ fontSize: 11, color: "var(--text-muted)", fontStyle: "italic", padding: "8px 4px" }}>
                          No collections or sessions yet.
                        </div>
                      ) : null}

                      {collections.map((col) => {
                        const isExpanded = !!expandedCollections[col.id]; // default collapsed unless explicitly expanded
                        const colSessions = col.sessionFiles
                          .map((f) => sessionMap.get(f))
                          .filter(Boolean);

                        // Build scoped tree for this collection so forks render hierarchically
                        const colScopedMap = new Map<string, any>();
                        const colScopedChildrenMap = new Map<string, any[]>();
                        const colScopedRoots: any[] = [];
                        colSessions.forEach((s) => colScopedMap.set(s.filename, s));
                        colSessions.forEach((s) => {
                          const parent = s.clonedFrom?.parentFilename;
                          if (parent && colScopedMap.has(parent)) {
                            if (!colScopedChildrenMap.has(parent)) colScopedChildrenMap.set(parent, []);
                            colScopedChildrenMap.get(parent)!.push(s);
                          } else {
                            colScopedRoots.push(s);
                          }
                        });

                        // Build Hierarchical numbering for collection cards (Root: #1, #2... Child: #1.1, etc.)
                        const colIndexMap = new Map<string, string>();
                        colScopedRoots.forEach((root, rootIdx) => {
                          const rootNum = (rootIdx + 1).toString();
                          colIndexMap.set(root.filename, rootNum);
                          const assignColChildren = (parentFile: string, prefix: string) => {
                            const children = colScopedChildrenMap.get(parentFile) || [];
                            children.forEach((child, cIdx) => {
                              const childNum = `${prefix}.${cIdx + 1}`;
                              colIndexMap.set(child.filename, childNum);
                              assignColChildren(child.filename, childNum);
                            });
                          };
                          assignColChildren(root.filename, rootNum);
                        });

                        const renderColCard = (session: any, depth: number = 0): React.ReactNode => {
                          return renderSessionCard(
                            session,
                            depth,
                            colIndexMap.get(session.filename),
                            colScopedChildrenMap,
                            colIndexMap
                          );
                        };

                        return (
                          <div
                            key={col.id}
                            style={{
                              borderRadius: 6,
                              border: "1px solid var(--border-color)",
                              background: "var(--bg-card)",
                              overflow: "hidden",
                            }}
                          >
                            {/* Collection Header Bar */}
                            <div
                              onClick={() => {
                                setExpandedCollections((prev) => {
                                  const next = { ...prev, [col.id]: !isExpanded };
                                  try {
                                    localStorage.setItem("minibot_expanded_collections", JSON.stringify(next));
                                  } catch {}
                                  return next;
                                });
                              }}
                              style={{
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "space-between",
                                padding: "6px 8px",
                                background: "var(--bg-secondary)",
                                cursor: "pointer",
                                userSelect: "none",
                                borderBottom: isExpanded ? "1px solid var(--border-color)" : "none",
                              }}
                            >
                              <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0, flex: 1 }}>
                                {isExpanded ? (
                                  <ChevronDown size={13} color="var(--text-muted)" />
                                ) : (
                                  <ChevronRight size={13} color="var(--text-muted)" />
                                )}
                                <span
                                  style={{
                                    width: 8,
                                    height: 8,
                                    borderRadius: "50%",
                                    background: col.color || "#0284c7",
                                    flexShrink: 0,
                                  }}
                                />
                                <span
                                  style={{
                                    fontSize: 12,
                                    fontWeight: 700,
                                    color: "var(--text-main)",
                                    overflow: "hidden",
                                    textOverflow: "ellipsis",
                                    whiteSpace: "nowrap",
                                  }}
                                >
                                  {col.name}
                                </span>
                                <span
                                  style={{
                                    fontSize: 9.5,
                                    padding: "0 5px",
                                    borderRadius: 4,
                                    background: "rgba(37, 99, 235, 0.1)",
                                    color: "var(--accent)",
                                    fontWeight: 600,
                                  }}
                                >
                                  {colSessions.length}
                                </span>
                              </div>

                              {/* Collection Action Icons */}
                              <div
                                style={{ display: "flex", alignItems: "center", gap: 2 }}
                                onClick={(e) => e.stopPropagation()}
                              >
                                {/* Manage / Pick Cards Button */}
                                <button
                                  type="button"
                                  onClick={() => setManageCollectionModal(col)}
                                  title="Manage cards in this collection"
                                  style={{
                                    background: "transparent",
                                    border: "none",
                                    cursor: "pointer",
                                    padding: "2px 4px",
                                    borderRadius: 4,
                                    color: "var(--text-muted)",
                                    display: "flex",
                                    alignItems: "center",
                                  }}
                                  onMouseEnter={(e) => (e.currentTarget.style.color = "var(--accent)")}
                                  onMouseLeave={(e) => (e.currentTarget.style.color = "var(--text-muted)")}
                                >
                                  <Tag size={11} />
                                </button>

                                {/* Edit / Rename Collection Button */}
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingCollection(col);
                                    setEditCollectionName(col.name);
                                    setEditCollectionColor(col.color || "#0284c7");
                                  }}
                                  title="Edit collection name / color"
                                  style={{
                                    background: "transparent",
                                    border: "none",
                                    cursor: "pointer",
                                    padding: "2px 4px",
                                    borderRadius: 4,
                                    color: "var(--text-muted)",
                                    display: "flex",
                                    alignItems: "center",
                                  }}
                                  onMouseEnter={(e) => (e.currentTarget.style.color = "var(--accent)")}
                                  onMouseLeave={(e) => (e.currentTarget.style.color = "var(--text-muted)")}
                                >
                                  <Edit2 size={11} />
                                </button>

                                {/* Delete Collection Button */}
                                <button
                                  type="button"
                                  onClick={(e) => handleDeleteCollection(e, col)}
                                  title="Delete collection (keeps sessions)"
                                  style={{
                                    background: "transparent",
                                    border: "none",
                                    cursor: "pointer",
                                    padding: "2px 4px",
                                    borderRadius: 4,
                                    color: "var(--text-muted)",
                                    display: "flex",
                                    alignItems: "center",
                                  }}
                                  onMouseEnter={(e) => (e.currentTarget.style.color = "#ef4444")}
                                  onMouseLeave={(e) => (e.currentTarget.style.color = "var(--text-muted)")}
                                >
                                  <Trash2 size={11} />
                                </button>
                              </div>
                            </div>

                            {/* Collection Children Body */}
                            {isExpanded && (
                              <div
                                style={{
                                  padding: "4px",
                                  display: "flex",
                                  flexDirection: "column",
                                  gap: 4,
                                }}
                              >
                                {colSessions.length === 0 ? (
                                  <div
                                    style={{
                                      fontSize: 10.5,
                                      color: "var(--text-muted)",
                                      fontStyle: "italic",
                                      padding: "8px 6px",
                                      textAlign: "center",
                                    }}
                                  >
                                    No cards yet. Click{" "}
                                    <span
                                      onClick={() => setManageCollectionModal(col)}
                                      style={{ color: "var(--accent)", cursor: "pointer", textDecoration: "underline" }}
                                    >
                                      Manage
                                    </span>{" "}
                                    or the bookmark icon on any card.
                                  </div>
                                ) : (
                                  colScopedRoots.map((root) => renderColCard(root, 0))
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}

                      {/* Uncategorized Section */}
                      {unassignedSessions.length > 0 && (() => {
                        const unScopedMap = new Map<string, any>();
                        const unScopedChildrenMap = new Map<string, any[]>();
                        const unScopedRoots: any[] = [];
                        unassignedSessions.forEach((s) => unScopedMap.set(s.filename, s));
                        unassignedSessions.forEach((s) => {
                          const parent = s.clonedFrom?.parentFilename;
                          if (parent && unScopedMap.has(parent)) {
                            if (!unScopedChildrenMap.has(parent)) unScopedChildrenMap.set(parent, []);
                            unScopedChildrenMap.get(parent)!.push(s);
                          } else {
                            unScopedRoots.push(s);
                          }
                        });

                        // Build Hierarchical numbering for uncategorized cards (Root: #1, #2... Child: #1.1, etc.)
                        const unIndexMap = new Map<string, string>();
                        unScopedRoots.forEach((root, rootIdx) => {
                          const rootNum = (rootIdx + 1).toString();
                          unIndexMap.set(root.filename, rootNum);
                          const assignUnChildren = (parentFile: string, prefix: string) => {
                            const children = unScopedChildrenMap.get(parentFile) || [];
                            children.forEach((child, cIdx) => {
                              const childNum = `${prefix}.${cIdx + 1}`;
                              unIndexMap.set(child.filename, childNum);
                              assignUnChildren(child.filename, childNum);
                            });
                          };
                          assignUnChildren(root.filename, rootNum);
                        });

                        const renderUnCard = (session: any, depth: number = 0): React.ReactNode => {
                          return renderSessionCard(
                            session,
                            depth,
                            unIndexMap.get(session.filename),
                            unScopedChildrenMap,
                            unIndexMap
                          );
                        };

                        return (
                          <div
                            style={{
                              borderRadius: 6,
                              border: "1px dashed var(--border-color)",
                              background: "transparent",
                              overflow: "hidden",
                              marginTop: 4,
                            }}
                          >
                            <div
                              onClick={() => {
                                const isUncatExpanded = !!expandedCollections.__uncategorized;
                                setExpandedCollections((prev) => {
                                  const next = { ...prev, __uncategorized: !isUncatExpanded };
                                  try {
                                    localStorage.setItem("minibot_expanded_collections", JSON.stringify(next));
                                  } catch {}
                                  return next;
                                });
                              }}
                              style={{
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "space-between",
                                padding: "6px 8px",
                                background: "rgba(0,0,0,0.03)",
                                cursor: "pointer",
                                userSelect: "none",
                                borderBottom:
                                  expandedCollections.__uncategorized
                                    ? "1px dashed var(--border-color)"
                                    : "none",
                              }}
                            >
                              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                                {expandedCollections.__uncategorized ? (
                                  <ChevronDown size={13} color="var(--text-muted)" />
                                ) : (
                                  <ChevronRight size={13} color="var(--text-muted)" />
                                )}
                                <span style={{ fontSize: 11.5, fontWeight: 600, color: "var(--text-muted)" }}>
                                  Uncategorized
                                </span>
                                <span
                                  style={{
                                    fontSize: 9.5,
                                    padding: "0 5px",
                                    borderRadius: 4,
                                    background: "rgba(100, 116, 139, 0.12)",
                                    color: "var(--text-muted)",
                                    fontWeight: 600,
                                  }}
                                >
                                  {unassignedSessions.length}
                                </span>
                              </div>
                            </div>

                            {expandedCollections.__uncategorized && (
                              <div
                                style={{
                                  padding: "4px",
                                  display: "flex",
                                  flexDirection: "column",
                                  gap: 4,
                                }}
                              >
                                {unScopedRoots.map((root) => renderUnCard(root, 0))}
                              </div>
                            )}
                          </div>
                        );
                      })()}
                    </div>
                  );
                }

                // Default "all" mode: render normal hierarchy tree
                return rootSessions.map((root) => renderSessionCard(root, 0));
              })()}
            </div>
          )}
        </div>

        {/* Collapsible Active Model & Tools Container at Bottom */}
        <div
          style={{
            background: "var(--bg-card)",
            borderRadius: 8,
            border: "1px solid var(--border-color)",
            marginBottom: 0,
            marginTop: "auto",
            overflow: "hidden",
            transition: "flex 0.2s ease",
            display: "flex",
            flexDirection: "column",
            flex: showModelPanel ? 1 : "0 0 auto",
          }}
        >
          {/* Collapsible Header bar: Shows 'Active Model' when collapsed */}
          <div
            onClick={() => setShowModelPanel(!showModelPanel)}
            style={{
              padding: "10px 14px",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              cursor: "pointer",
              background: showModelPanel ? "var(--bg-secondary)" : "transparent",
              userSelect: "none",
              gap: 8,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0, flex: 1 }}>
              <Sparkles size={14} color="var(--accent)" style={{ flexShrink: 0 }} />
              <span
                style={{
                  fontSize: 12,
                  fontWeight: 600,
                  color: "var(--text-main)",
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                }}
                title={config?.models?.find((m) => m.id === config?.activeModelId)?.name || config?.llm?.model}
              >
                Model {showModelPanel ? "" : `(${config?.models?.find((m) => m.id === config?.activeModelId)?.name || config?.llm?.model || "Loading..."})`}
              </span>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
              {!showModelPanel && (
                <span
                  style={{
                    fontSize: 10,
                    padding: "1px 6px",
                    borderRadius: 4,
                    background: "rgba(37, 99, 235, 0.1)",
                    color: "var(--accent)",
                    fontWeight: 600,
                    whiteSpace: "nowrap",
                  }}
                >
                  {config?.tools?.length || 0} Tools
                </span>
              )}
              {showModelPanel ? <ChevronDown size={15} color="var(--text-muted)" /> : <ChevronRight size={15} color="var(--text-muted)" />}
            </div>
          </div>

          {/* Expanded Content: Model Details + Active MCP Tools */}
          {showModelPanel && (
            <div style={{ padding: "12px 14px", borderTop: "1px solid var(--border-color)", display: "flex", flexDirection: "column", flex: 1, overflow: "hidden" }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 4 }}>
                <div style={{ fontSize: 11, color: "var(--text-muted)" }}>CURRENT LLM MODEL</div>
                <button
                  type="button"
                  onClick={() => setShowModelSelectorModal(true)}
                  style={{
                    background: "transparent",
                    border: "none",
                    color: "var(--accent, #0284c7)",
                    fontSize: 11,
                    fontWeight: 700,
                    cursor: "pointer",
                    padding: 0,
                  }}
                >
                  Manage ⚙️
                </button>
              </div>
              <div style={{ fontSize: 13, fontWeight: 600, color: "var(--accent)", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6, marginBottom: 12 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 6, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  <Cpu size={14} /> {config?.models?.find((m) => m.id === config?.activeModelId)?.name || config?.llm.model || "Loading..."}
                </div>
                <button
                  type="button"
                  onClick={() => setShowModelSelectorModal(true)}
                  style={{
                    fontSize: 10,
                    padding: "2px 7px",
                    borderRadius: 4,
                    background: "rgba(2, 132, 199, 0.12)",
                    color: "var(--accent, #0284c7)",
                    border: "1px solid rgba(2, 132, 199, 0.3)",
                    cursor: "pointer",
                    fontWeight: 700,
                    whiteSpace: "nowrap",
                  }}
                >
                  Switch
                </button>
              </div>

              <div style={{ fontSize: 11, color: "var(--text-muted)", marginBottom: 6, display: "flex", justifyContent: "space-between" }}>
                <span>ACTIVE MCP SERVERS</span>
                <span style={{ color: "var(--accent-emerald)", fontWeight: 600 }}>{config?.tools?.length || 0} Tools</span>
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: 8, overflowY: "auto", flex: 1 }}>
                {config?.mcpServers &&
                  Object.entries(config.mcpServers).map(([serverKey, serverDef]: [string, any]) => {
                    const serverTools = (config.discoveredTools || []).filter(
                      (t) => t.serverName === serverKey
                    );

                    return (
                      <div
                        key={serverKey}
                        style={{
                          background: "var(--bg-secondary)",
                          border: "1px solid var(--border-color)",
                          borderRadius: 6,
                          padding: "6px 8px",
                        }}
                      >
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                            marginBottom: 4,
                          }}
                        >
                          <div style={{ display: "flex", alignItems: "center", gap: 5 }}>
                            <Server size={12} color="var(--accent)" />
                            <span style={{ fontSize: 11, fontWeight: 600, color: "var(--text-main)" }}>
                              {serverKey}
                            </span>
                          </div>
                          <span
                            style={{
                              fontSize: 9,
                              padding: "1px 4px",
                              borderRadius: 3,
                              background: serverDef.enabled ? "rgba(22, 163, 74, 0.15)" : "var(--bg-card)",
                              color: serverDef.enabled ? "var(--accent-emerald)" : "var(--text-muted)",
                              fontWeight: 600,
                            }}
                          >
                            {serverDef.enabled ? "Active" : "Off"}
                          </span>
                        </div>

                        <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                          {serverTools.length > 0 ? (
                            serverTools.map((t) => (
                              <div
                                key={t.name}
                                onClick={() =>
                                  setSelectedToolDetail({
                                    ...t,
                                    serverDef,
                                  })
                                }
                                title="Click to view tool details"
                                style={{
                                  fontSize: 10,
                                  display: "flex",
                                  alignItems: "center",
                                  justifyContent: "space-between",
                                  gap: 4,
                                  color: "var(--text-main)",
                                  background: "var(--bg-card)",
                                  padding: "2px 5px",
                                  borderRadius: 4,
                                  cursor: "pointer",
                                }}
                              >
                                <span style={{ display: "flex", alignItems: "center", gap: 4 }}>
                                  <Globe size={10} color="var(--accent-emerald)" />
                                  <code>{t.name}</code>
                                </span>
                                <Info size={11} color="var(--text-muted)" />
                              </div>
                            ))
                          ) : (
                            <div style={{ fontSize: 10, color: "var(--text-muted)", fontStyle: "italic" }}>
                              No tools loaded
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Main Chat & Loop Trace Area */}
      <div style={{ flex: 1, display: "flex", flexDirection: "column", height: "100%", minWidth: 0, overflow: "hidden", position: "relative" }}>
        {/* Header */}

        {/* Message Thread */}
        <div
          ref={chatContainerRef}
          style={{
            flex: 1,
            overflowY: "auto",
            overflowX: "hidden",
            padding: "24px 20px",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            width: "100%",
            boxSizing: "border-box",
          }}
        >
          {/* Responsive Content Column: Expands to use available horizontal space comfortably */}
          <div
            style={{
              width: "100%",
              maxWidth: "1400px",
              display: "flex",
              flexDirection: "column",
              gap: 20,
              minWidth: 0,
              boxSizing: "border-box",
            }}
          >
            {messages.map((m, mIdx) => {
              const isUser = m.role === "user";
              // Identify if this is the last assistant response or thread end
              const lastAssistantIdx = messages.map((item) => item.role).lastIndexOf("assistant");
              const targetIdx = lastAssistantIdx !== -1 ? lastAssistantIdx : messages.length - 1;
              const isTargetTurn = mIdx === targetIdx;

              // Calculate a display turn index if not present
              const turnNumber = m.turnIndex || Math.floor(mIdx / 2) + 1;
              const timeString = m.timestamp
                ? new Date(m.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })
                : "";

              return (
                <div
                  key={m.id}
                  id={`msg-turn-${m.id}`}
                  ref={isTargetTurn ? lastGeneratedTurnRef : undefined}
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    alignItems: isUser ? "flex-end" : "flex-start",
                    width: "100%",
                    minWidth: 0,
                    scrollMarginTop: "24px",
                  }}
                >
                  {/* Header Tag: Turn Number & Time */}
                  {m.id !== "welcome" && (
                    <div
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 6,
                        fontSize: 11,
                        color: "var(--text-muted)",
                        marginBottom: 5,
                        padding: "0 4px",
                      }}
                    >
                      <span
                        style={{
                          padding: "1px 7px",
                          borderRadius: 10,
                          background: isUser ? "rgba(31, 111, 235, 0.15)" : "rgba(16, 185, 129, 0.15)",
                          color: isUser ? "var(--accent)" : "#10b981",
                          fontWeight: 700,
                          fontSize: 10,
                        }}
                      >
                        #{turnNumber} {isUser ? "User" : "Response"}
                      </span>
                      {timeString && <span>• {timeString}</span>}
                    </div>
                  )}

                  {isUser ? (
                    <div
                      style={{
                        background: "linear-gradient(135deg, #e0f2fe 0%, #f0f9ff 100%)",
                        color: "#0369a1",
                        border: "1px solid #bae6fd",
                        boxShadow: "0 2px 6px rgba(186, 230, 253, 0.35)",
                        padding: "10px 14px",
                        borderRadius: "16px 16px 2px 16px",
                        maxWidth: "85%",
                        fontSize: 14,
                        lineHeight: 1.5,
                        wordBreak: "break-word",
                        overflowWrap: "anywhere",
                        display: "flex",
                        alignItems: "flex-start",
                        gap: 10,
                      }}
                    >
                      <div style={{ flex: 1, minWidth: 0 }}>
                        {m.images && m.images.length > 0 && (
                          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: m.content ? 8 : 0 }}>
                            {m.images.map((img, idx) => (
                              <div
                                key={img.id || idx}
                                style={{
                                  position: "relative",
                                  borderRadius: 8,
                                  overflow: "hidden",
                                  border: "1px solid rgba(3, 105, 161, 0.25)",
                                  boxShadow: "0 2px 6px rgba(0, 0, 0, 0.08)",
                                  maxWidth: 320,
                                  maxHeight: 260,
                                  cursor: "pointer",
                                  background: "rgba(0,0,0,0.03)",
                                  display: "flex",
                                  alignItems: "center",
                                  justifyContent: "center",
                                }}
                                onClick={() => window.open(img.dataUrl, "_blank")}
                                title={`${img.name} (Click to open full size)`}
                              >
                                <img
                                  src={img.dataUrl}
                                  alt={img.name}
                                  style={{
                                    maxWidth: 320,
                                    maxHeight: 260,
                                    width: "auto",
                                    height: "auto",
                                    objectFit: "contain",
                                    display: "block",
                                  }}
                                />
                              </div>
                            ))}
                          </div>
                        )}
                        <MarkdownRenderer content={m.content} disableDiagrams />
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(m.content);
                            setCopiedMessageId(m.id);
                            setTimeout(() => setCopiedMessageId(null), 2000);
                          } catch (err) {
                            console.error("Failed to copy user message:", err);
                          }
                        }}
                        title="Copy message"
                        style={{
                          background: copiedMessageId === m.id ? "rgba(16, 185, 129, 0.15)" : "transparent",
                          border: "none",
                          borderRadius: 4,
                          padding: "4px",
                          color: copiedMessageId === m.id ? "#10b981" : "#0284c7",
                          cursor: "pointer",
                          display: "inline-flex",
                          alignItems: "center",
                          justifyContent: "center",
                          flexShrink: 0,
                          opacity: 0.75,
                          transition: "all 0.15s ease",
                        }}
                        onMouseEnter={(e) => {
                          e.currentTarget.style.opacity = "1";
                          e.currentTarget.style.background = "rgba(2, 132, 199, 0.12)";
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.opacity = "0.75";
                          e.currentTarget.style.background = copiedMessageId === m.id ? "rgba(16, 185, 129, 0.15)" : "transparent";
                        }}
                      >
                        {copiedMessageId === m.id ? (
                          <ClipboardCheck size={14} color="#10b981" />
                        ) : (
                          <Copy size={14} />
                        )}
                      </button>
                    </div>
                  ) : (
                    <div style={{ maxWidth: "100%", width: "100%", minWidth: 0 }}>
                      {/* Tool Invocations Section governed by mcpViewMode */}
                  {m.toolCalls && m.toolCalls.length > 0 && mcpViewMode !== "hide" && (
                    <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 12 }}>
                      {/* If Minimize mode: show a compact summary bar */}
                      {mcpViewMode === "minimize" ? (
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: 8,
                            padding: "6px 12px",
                            borderRadius: 20,
                            background: "var(--bg-card)",
                            border: "1px solid var(--border-color)",
                            fontSize: 11,
                            color: "var(--text-muted)",
                            width: "fit-content",
                          }}
                        >
                          <Activity size={12} color="var(--accent-amber)" />
                          <span style={{ fontWeight: 600, color: "var(--text-main)" }}>
                            {m.toolCalls.length} MCP Tool Call(s) Executed
                          </span>
                          <span style={{ color: "var(--text-muted)" }}>•</span>
                          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                            {m.toolCalls.map((t, idx) => (
                              <span
                                key={idx}
                                style={{
                                  padding: "1px 6px",
                                  borderRadius: 4,
                                  background: "var(--bg-secondary)",
                                  border: "1px solid var(--border-color)",
                                  fontSize: 10,
                                  fontFamily: "monospace",
                                  color: "var(--accent-amber)",
                                }}
                              >
                                {t.toolName}
                              </span>
                            ))}
                          </div>
                        </div>
                      ) : (
                        /* If Full mode: render interactive collapsible tool cards */
                        m.toolCalls.map((t) => {
                          const isExpanded = !!expandedTools[t.id];
                          return (
                            <div
                              key={t.id}
                              style={{
                                background: "var(--bg-card)",
                                border: "1px solid var(--border-color)",
                                borderRadius: 8,
                                overflow: "hidden",
                              }}
                            >
                              <div
                                onClick={() => toggleTool(t.id)}
                                style={{
                                  display: "flex",
                                  alignItems: "center",
                                  justifyContent: "space-between",
                                  padding: "10px 14px",
                                  cursor: "pointer",
                                  background: "var(--bg-secondary)",
                                  borderBottom: isExpanded ? "1px solid var(--border-color)" : "none",
                                }}
                              >
                                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                                  {t.toolName === "delegate_task" ? (
                                    <Bot size={15} color="#8b5cf6" />
                                  ) : (
                                    <Search size={15} color="var(--accent-amber)" />
                                  )}
                                  <span
                                    style={{
                                      fontSize: 13,
                                      fontWeight: 600,
                                      color: t.toolName === "delegate_task" ? "#8b5cf6" : "var(--accent-amber)",
                                    }}
                                  >
                                    {t.toolName === "delegate_task" ? "🤖 Sub-Agent Delegation" : `Tool Call: ${t.toolName}`}
                                  </span>
                                  {t.toolName === "delegate_task" && t.args?.role && (
                                    <span
                                      style={{
                                        fontSize: 11,
                                        fontWeight: 700,
                                        textTransform: "uppercase",
                                        padding: "1px 8px",
                                        borderRadius: 12,
                                        background: "rgba(139, 92, 246, 0.15)",
                                        color: "#8b5cf6",
                                        border: "1px solid rgba(139, 92, 246, 0.3)",
                                      }}
                                    >
                                      {t.args.role}
                                    </span>
                                  )}
                                  {t.serverName && t.toolName !== "delegate_task" && (
                                    <span
                                      style={{
                                        fontSize: 10,
                                        fontWeight: 600,
                                        padding: "1px 6px",
                                        borderRadius: 4,
                                        background: "rgba(2, 132, 199, 0.12)",
                                        color: "var(--accent)",
                                        border: "1px solid rgba(2, 132, 199, 0.25)",
                                        display: "flex",
                                        alignItems: "center",
                                        gap: 4,
                                      }}
                                    >
                                      <Server size={10} /> {t.serverName}
                                    </span>
                                  )}
                                  <span style={{ fontSize: 11, color: "var(--text-muted)" }}>
                                    {t.toolName === "delegate_task" ? `Goal: ${t.args?.taskInstruction?.slice(0, 75)}...` : `args: ${JSON.stringify(t.args)}`}
                                  </span>
                                </div>
                                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                                  {t.result ? (
                                    <span style={{ fontSize: 11, color: "var(--accent-emerald)", display: "flex", alignItems: "center", gap: 4 }}>
                                      <CheckCircle2 size={13} /> Completed
                                    </span>
                                  ) : (
                                    <span style={{ fontSize: 11, color: t.toolName === "delegate_task" ? "#8b5cf6" : "var(--accent)", display: "flex", alignItems: "center", gap: 4 }}>
                                      <RefreshCw size={12} className="spin" /> {t.toolName === "delegate_task" ? "Sub-Agent Working..." : "Executing..."}
                                    </span>
                                  )}
                                  {isExpanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                                </div>
                              </div>

                              {isExpanded && (
                                <div style={{ padding: "12px 14px", background: "var(--bg-card)" }}>
                                  {/* Render Real-Time Sub-Agent Activity Timeline if available */}
                                  {t.subAgentEvents && t.subAgentEvents.length > 0 && (
                                    <div style={{ marginBottom: 12 }}>
                                      <div style={{ fontSize: 11, fontWeight: 600, color: "#8b5cf6", marginBottom: 6, display: "flex", alignItems: "center", gap: 5 }}>
                                        <Activity size={12} /> SUB-AGENT EXECUTION TRACE:
                                      </div>
                                      <div style={{ display: "flex", flexDirection: "column", gap: 4, background: "var(--bg-primary)", padding: "8px 12px", borderRadius: 6, border: "1px solid var(--border-color)" }}>
                                        {t.subAgentEvents.map((evt, eIdx) => (
                                          <div key={eIdx} style={{ fontSize: 11, display: "flex", alignItems: "center", gap: 6, color: "var(--text-main)" }}>
                                            <span style={{ color: "#8b5cf6", fontWeight: 600 }}>[{(evt.role || "sub-agent").toUpperCase()}]</span>
                                            {evt.type === "subagent_start" && <span>🚀 Started task: {evt.instruction?.slice(0, 90)}</span>}
                                            {evt.type === "subagent_step" && <span style={{ color: "var(--text-muted)" }}>🔄 Iteration #{evt.iteration}</span>}
                                            {evt.type === "subagent_tool_call" && <span>🛠️ Invoked tool <code style={{ color: "var(--accent-amber)" }}>{evt.toolName}</code></span>}
                                            {evt.type === "subagent_tool_result" && <span style={{ color: "var(--accent-emerald)" }}>✅ Tool completed ({evt.result?.length || 0} chars)</span>}
                                            {evt.type === "subagent_complete" && <span style={{ color: "var(--accent-emerald)", fontWeight: 600 }}>🎉 Sub-Agent finished ({evt.iterations} steps)</span>}
                                            {evt.type === "subagent_error" && <span style={{ color: "var(--accent-red)" }}>❌ {evt.error}</span>}
                                          </div>
                                        ))}
                                      </div>
                                    </div>
                                  )}

                                  <div style={{ fontSize: 11, color: "var(--text-muted)", marginBottom: 4 }}>
                                    {t.toolName === "delegate_task" ? "TASK SPECIFICATION:" : "PARAMETERS:"}
                                  </div>
                                  <pre style={{ fontSize: 12, color: t.toolName === "delegate_task" ? "#8b5cf6" : "var(--accent)", marginBottom: 10, overflowX: "auto", background: "var(--bg-primary)", padding: 8, borderRadius: 6, border: "1px solid var(--border-color)" }}>
                                    {JSON.stringify(t.args, null, 2)}
                                  </pre>
                                  <div style={{ fontSize: 11, color: "var(--text-muted)", marginBottom: 4 }}>
                                    {t.toolName === "delegate_task" ? "SUB-AGENT SYNTHESIS REPORT:" : "OBSERVATION (MCP RESPONSE):"}
                                  </div>
                                  <pre
                                    style={{
                                      fontSize: 12,
                                      color: "var(--text-main)",
                                      maxHeight: 250,
                                      overflowY: "auto",
                                      whiteSpace: "pre-wrap",
                                      wordBreak: "break-word",
                                      background: "var(--bg-primary)",
                                      padding: 8,
                                      borderRadius: 6,
                                      border: "1px solid var(--border-color)",
                                    }}
                                  >
                                    {t.result || (t.toolName === "delegate_task" ? "Sub-Agent is executing tasks..." : "Awaiting MCP response...")}
                                  </pre>
                                </div>
                              )}
                            </div>
                          );
                        })
                      )}
                    </div>
                  )}

                  {/* Main Assistant Content */}
                  <div
                    className={justFinishedMessageId === m.id ? "complete-flash-bubble" : ""}
                    style={{
                      background: activeFocusedTurnId === m.id
                        ? "linear-gradient(180deg, #f1f5f9 0%, #e2e8f0 100%)"
                        : "var(--bg-secondary)",
                      border: activeFocusedTurnId === m.id
                        ? "2px solid var(--accent, #0284c7)"
                        : justFinishedMessageId === m.id
                        ? "1.5px solid #10b981"
                        : "1px solid var(--border-color)",
                      borderRadius: "16px 16px 16px 2px",
                      padding: "16px 20px",
                      color: "var(--text-main)",
                      boxShadow: activeFocusedTurnId === m.id
                        ? "0 4px 18px rgba(2, 132, 199, 0.25), 0 0 0 1px rgba(2, 132, 199, 0.15)"
                        : "0 1px 3px rgba(0,0,0,0.05)",
                      minWidth: 0,
                      maxWidth: "100%",
                      wordBreak: "break-word",
                      overflowWrap: "anywhere",
                      overflow: "hidden",
                      transition: "all 0.25s ease",
                    }}
                  >
                    {m.content ? (() => {
                      // Extract thinking process if wrapped in <think>...</think>
                      let thoughtText = "";
                      let mainText = m.content;

                      const thinkMatch = m.content.match(/<think>([\s\S]*?)<\/think>/i);
                      if (thinkMatch) {
                        thoughtText = thinkMatch[1].trim();
                        mainText = m.content.replace(/<think>[\s\S]*?<\/think>/i, "").trim();
                      } else if (m.content.startsWith("<think>")) {
                        // In-flight streaming thinking tag before closing
                        thoughtText = m.content.replace("<think>", "").trim();
                        mainText = "";
                      }

                      // 🛡️ Auto-Rescue Visual Diagrams trapped inside Thinking Process:
                      // Thinking models often draft the full SVG or Mermaid diagram before closing </think>.
                      // If an SVG or Mermaid block is trapped inside thoughtText, extract and hoist it to mainText
                      if (thoughtText) {
                        // Match SVG blocks (either inside ```xml/html/svg code fences or raw <svg>...</svg>)
                        const svgRegex = /(`{3,}(?:xml|html|svg)?\s*[\s\S]*?<\/svg>[\s\S]*?`{3,}|<svg[\s\S]*?<\/svg>)/gi;
                        // Match Mermaid diagram blocks
                        const mermaidRegex = /(`{3,}mermaid[\s\S]*?`{3,})/gi;

                        const extractedBlocks: string[] = [];
                        
                        let cleanThought = thoughtText.replace(svgRegex, (match) => {
                          extractedBlocks.push(match.trim());
                          return "\n[Diagram generated and presented in main response]\n";
                        });

                        cleanThought = cleanThought.replace(mermaidRegex, (match) => {
                          extractedBlocks.push(match.trim());
                          return "\n[Mermaid diagram presented in main response]\n";
                        });

                        if (extractedBlocks.length > 0) {
                          thoughtText = cleanThought.trim();
                          const hoistedVisuals = extractedBlocks.join("\n\n");
                          mainText = mainText ? `${mainText}\n\n${hoistedVisuals}` : hoistedVisuals;
                        }
                      }

                      // 📦 Auto-Detect Generated Deliverable Files in Message Content
                      // Matches patterns like:
                      // - File path: `.../workspace/.../filename.docx`
                      // - Deliverable: `filename.docx`
                      // - `workspace/00000/default/filename.docx` or `storage/...`
                      const deliverableFiles: Array<{ fileName: string; fullPath?: string; ext: string }> = [];
                      if (mainText && !m.isStreaming) {
                        const fileRegex = /(?:[A-Za-z]:[\\/][^\s`"'\n]+[\\/]([^\s`"'\n]+\.(?:docx|xlsx|pptx|pdf|csv|png|jpg|jpeg|svg|json|txt|zip|tar\.gz))|`?([a-zA-Z0-9_\-.\s]+\.(?:docx|xlsx|pptx|pdf|csv|zip|tar\.gz))`?)/gi;
                        let match: RegExpExecArray | null;
                        const seenNames = new Set<string>();

                        while ((match = fileRegex.exec(mainText)) !== null) {
                          const fullMatched = match[0];
                          const candidate = (match[1] || match[2] || "").replace(/[`'"]/g, "").trim();
                          if (candidate && !seenNames.has(candidate.toLowerCase())) {
                            // Filter out code filenames like .py, .ts, .js, .json schema
                            const ext = candidate.split(".").pop()?.toLowerCase() || "";
                            if (["docx", "xlsx", "pptx", "pdf", "csv", "zip", "tar.gz"].includes(ext)) {
                              seenNames.add(candidate.toLowerCase());
                              deliverableFiles.push({
                                fileName: candidate,
                                fullPath: fullMatched.includes("\\") || fullMatched.includes("/") ? fullMatched.replace(/[`'"]/g, "") : undefined,
                                ext,
                              });
                            }
                          }
                        }
                      }

                      return (
                        <>
                          {/* 📚 Active Skills Badge Bar (if skills were activated for this turn) */}
                          {m.activeSkills && m.activeSkills.length > 0 && (
                            <ActiveSkillsBar
                              skills={m.activeSkills}
                              workspace={currentWorkspace}
                              onOpenSkillHub={() => {
                                fetchSkills(currentWorkspace);
                                setShowToolHubModal(true);
                              }}
                            />
                          )}

                          {/* Dedicated Thinking Block */}
                          {thoughtText && (
                            <ThoughtBlock
                              thoughtText={thoughtText}
                              viewMode={thinkingViewMode}
                              defaultExpanded={thinkingViewMode === "full"}
                            />
                          )}

                          {/* 📥 Deliverable Download Actions Banner */}
                          {deliverableFiles.length > 0 && (
                            <div
                              style={{
                                margin: "10px 0 14px",
                                padding: "12px 16px",
                                borderRadius: 8,
                                background: "linear-gradient(135deg, rgba(2, 132, 199, 0.08), rgba(16, 185, 129, 0.08))",
                                border: "1px solid rgba(2, 132, 199, 0.25)",
                                display: "flex",
                                flexDirection: "column",
                                gap: 8,
                              }}
                            >
                              <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12.5, fontWeight: 700, color: "var(--accent, #0284c7)" }}>
                                <FileText size={16} />
                                <span>Generated Deliverables:</span>
                              </div>
                              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                                {deliverableFiles.map((f, idx) => {
                                  const downloadUrl = `/api/workspace/files/${encodeURIComponent(f.fileName)}?workspace=${encodeURIComponent(currentWorkspace)}`;
                                  return (
                                    <a
                                      key={idx}
                                      href={downloadUrl}
                                      download={f.fileName}
                                      style={{
                                        display: "inline-flex",
                                        alignItems: "center",
                                        gap: 8,
                                        padding: "7px 14px",
                                        borderRadius: 6,
                                        background: "linear-gradient(135deg, var(--accent, #0284c7), #0369a1)",
                                        color: "#ffffff",
                                        fontSize: 12.5,
                                        fontWeight: 600,
                                        textDecoration: "none",
                                        boxShadow: "0 2px 6px rgba(2, 132, 199, 0.3)",
                                        transition: "all 0.2s ease",
                                      }}
                                      onMouseEnter={(e) => {
                                        (e.currentTarget as HTMLElement).style.transform = "translateY(-1px)";
                                        (e.currentTarget as HTMLElement).style.boxShadow = "0 4px 10px rgba(2, 132, 199, 0.4)";
                                      }}
                                      onMouseLeave={(e) => {
                                        (e.currentTarget as HTMLElement).style.transform = "none";
                                        (e.currentTarget as HTMLElement).style.boxShadow = "0 2px 6px rgba(2, 132, 199, 0.3)";
                                      }}
                                    >
                                      <Download size={14} />
                                      <span>Download {f.fileName}</span>
                                    </a>
                                  );
                                })}
                              </div>
                            </div>
                          )}

                          {/* Synthesized Response Content - Alt+Click to read from clicked paragraph downwards */}
                          {mainText ? (
                            <div
                              className="selectable-response-content"
                              onClick={(e) => handleAltClickSpeak(e, mainText, m.id)}
                              title={
                                ttsLang === "english"
                                  ? "💡 Tip: Hold Alt (or Option on Mac) and click any paragraph to read aloud from that coordinate!"
                                  : "💡 提示：按住 Alt 鍵 (Mac 按 Option 鍵) 點選任意段落，立即從該位置向下朗讀！"
                              }
                              style={{ cursor: "text" }}
                            >
                              <MarkdownRenderer content={mainText} />
                            </div>
                          ) : thoughtText && (loading && m.isStreaming) ? (
                            <div style={{ display: "flex", alignItems: "center", gap: 8, color: "var(--text-muted)", fontSize: 13, fontStyle: "italic", padding: "4px 0" }}>
                              <Loader2 size={13} className="spin" color="#a855f7" />
                              <span>Thinking in progress...</span>
                              <span
                                style={{
                                  fontStyle: "normal",
                                  fontFamily: "ui-monospace, monospace",
                                  fontSize: 11,
                                  fontWeight: 700,
                                  padding: "1px 7px",
                                  borderRadius: 10,
                                  background: "rgba(168, 85, 247, 0.12)",
                                  color: "#a855f7",
                                  border: "1px solid rgba(168, 85, 247, 0.25)",
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: 5,
                                }}
                              >
                                <span
                                  style={{
                                    width: 6,
                                    height: 6,
                                    borderRadius: "50%",
                                    background: llmReadyState.status === "error" ? "#ef4444" : "#10b981",
                                    boxShadow: `0 0 6px ${llmReadyState.status === "error" ? "rgba(239, 68, 68, 0.8)" : "rgba(16, 185, 129, 0.8)"}`,
                                    display: "inline-block",
                                  }}
                                  title={llmReadyState.status === "error" ? "LLM Error" : "LLM Ready & Active"}
                                />
                                ⏱️ {liveElapsedSec}s
                              </span>
                            </div>
                          ) : null}

                          {/* ⚠️ Interactive Loop Limit Reached Banner with Extra Loop Allowance */}
                          {m.limitReached && !m.isStreaming && (
                            <div
                              style={{
                                marginTop: 14,
                                padding: "12px 14px",
                                borderRadius: 8,
                                background: "rgba(234, 179, 8, 0.08)",
                                border: "1px solid rgba(234, 179, 8, 0.3)",
                                display: "flex",
                                flexDirection: "column",
                                gap: 10,
                              }}
                            >
                              <div style={{ display: "flex", alignItems: "center", gap: 8, color: "#eab308", fontWeight: 700, fontSize: 13 }}>
                                <span>⚠️</span>
                                <span>已達到設定的推理迴圈上限 (Loop Limit reached: {m.iterations || config?.maxLoopIterations || 10} 次)</span>
                              </div>
                              <div style={{ fontSize: 12, color: "var(--text-main)", lineHeight: 1.5 }}>
                                MiniBot 尚未完成當前任務的所有工具推理。是否允許額外迴圈次數繼續執行？
                              </div>
                              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginTop: 2 }}>
                                <button
                                  type="button"
                                  disabled={loading}
                                  onClick={() => handleSend("請檢視剛才執行的工具狀態與未完成的步驟，若有報錯請修正程式碼或參數，並繼續調用相應工具執行到底，給出完整結果。", 5)}
                                  style={{
                                    display: "inline-flex",
                                    alignItems: "center",
                                    gap: 6,
                                    padding: "6px 14px",
                                    borderRadius: 6,
                                    background: "linear-gradient(135deg, #eab308 0%, #ca8a04 100%)",
                                    color: "#ffffff",
                                    border: "none",
                                    fontSize: 12,
                                    fontWeight: 700,
                                    cursor: loading ? "not-allowed" : "pointer",
                                    boxShadow: "0 2px 6px rgba(202, 138, 4, 0.3)",
                                  }}
                                >
                                  ⚡ 允許額外 +5 迴圈並繼續
                                </button>
                                <button
                                  type="button"
                                  disabled={loading}
                                  onClick={() => handleSend("請檢視剛才執行的工具狀態與未完成的步驟，若有報錯請修正程式碼或參數，並繼續調用相應工具執行到底，給出完整結果。", 10)}
                                  style={{
                                    display: "inline-flex",
                                    alignItems: "center",
                                    gap: 6,
                                    padding: "6px 14px",
                                    borderRadius: 6,
                                    background: "var(--bg-card)",
                                    color: "var(--text-main)",
                                    border: "1px solid rgba(234, 179, 8, 0.4)",
                                    fontSize: 12,
                                    fontWeight: 600,
                                    cursor: loading ? "not-allowed" : "pointer",
                                  }}
                                >
                                  🚀 允許額外 +10 迴圈
                                </button>
                              </div>
                            </div>
                          )}

                          <div
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: 12,
                              marginTop: 12,
                              paddingTop: 8,
                              borderTop: "1px solid var(--border-color)",
                              fontSize: 11,
                              color: "var(--text-muted)",
                              flexWrap: "wrap",
                            }}
                          >
                          {m.model && (
                            <span
                              style={{
                                display: "inline-flex",
                                alignItems: "center",
                                gap: 4,
                                padding: "1px 6px",
                                borderRadius: 4,
                                background: "rgba(2, 132, 199, 0.1)",
                                color: "var(--accent, #0284c7)",
                                fontWeight: 600,
                              }}
                              title={`Generated with model: ${m.model}`}
                            >
                              <Cpu size={12} />
                              {m.model}
                            </span>
                          )}
                          <span>Tokens: ~{Math.round(m.content.length / 3.5)}</span>
                          <span>Length: {m.content.length} chars</span>
                          {m.duration !== undefined && (
                            <span style={{ color: "var(--accent)", fontWeight: 600 }}>
                              ⏱️ Time: {m.duration}s
                            </span>
                          )}
                          {m.tokensPerSec !== undefined && (
                            <span style={{ color: "#8b5cf6", fontWeight: 600 }}>
                              ⚡ Speed: ~{m.tokensPerSec} T/s
                            </span>
                          )}
                          {m.iterations && (
                            <span style={{ color: m.limitReached ? "#eab308" : "var(--accent-emerald)", fontWeight: 600 }}>
                              {m.limitReached
                                ? `⚠️ Reached limit (${m.iterations} iteration${m.iterations > 1 ? "s" : ""})`
                                : `Resolved in ${m.iterations} iteration${m.iterations > 1 ? "s" : ""}`}
                            </span>
                          )}

                          <div style={{ marginLeft: "auto", display: "inline-flex", alignItems: "center", gap: 6 }}>
                            {/* 🔊 Clean Text-to-Speech Play / Stop (All detailed Cantonese/TTS controls moved to Nav Bar & Floating Window) */}
                            <button
                              type="button"
                              onClick={() => playCantoneseTts(m.content, m.id)}
                              disabled={(isTtsLoading && playingMessageId === m.id) || Boolean(ttsTranslationProgress && ttsTranslationProgress.messageId === m.id)}
                              title={
                                ttsTranslationProgress && ttsTranslationProgress.messageId === m.id
                                  ? `Translating (${ttsTranslationProgress.percent}%)`
                                  : playingMessageId === m.id
                                  ? "Stop Speech"
                                  : "Read this response aloud"
                              }
                              style={{
                                background: ttsTranslationProgress && ttsTranslationProgress.messageId === m.id
                                  ? "rgba(234, 179, 8, 0.15)"
                                  : playingMessageId === m.id
                                  ? "rgba(16, 185, 129, 0.15)"
                                  : "transparent",
                                border: ttsTranslationProgress && ttsTranslationProgress.messageId === m.id
                                  ? "1px solid #eab308"
                                  : playingMessageId === m.id
                                  ? "1px solid #10b981"
                                  : "1px solid var(--border-color)",
                                borderRadius: 4,
                                padding: "2px 8px",
                                fontSize: 10,
                                fontWeight: 600,
                                color: ttsTranslationProgress && ttsTranslationProgress.messageId === m.id
                                  ? "#eab308"
                                  : playingMessageId === m.id
                                  ? "#10b981"
                                  : "var(--text-muted)",
                                cursor: (isTtsLoading && playingMessageId === m.id) || Boolean(ttsTranslationProgress && ttsTranslationProgress.messageId === m.id)
                                  ? "wait"
                                  : "pointer",
                                display: "inline-flex",
                                alignItems: "center",
                                gap: 4,
                                transition: "all 0.15s ease",
                              }}
                              onMouseEnter={(e) => {
                                if (playingMessageId !== m.id && !(ttsTranslationProgress && ttsTranslationProgress.messageId === m.id)) {
                                  e.currentTarget.style.borderColor = "#10b981";
                                  e.currentTarget.style.color = "#10b981";
                                }
                              }}
                              onMouseLeave={(e) => {
                                if (playingMessageId !== m.id && !(ttsTranslationProgress && ttsTranslationProgress.messageId === m.id)) {
                                  e.currentTarget.style.borderColor = "var(--border-color)";
                                  e.currentTarget.style.color = "var(--text-muted)";
                                }
                              }}
                            >
                              {ttsTranslationProgress && ttsTranslationProgress.messageId === m.id ? (
                                <>
                                  <Loader2 size={11} className="spin" color="#eab308" />
                                  <span style={{ color: "#eab308" }}>Trans {ttsTranslationProgress.percent}%</span>
                                </>
                              ) : isTtsLoading && playingMessageId === m.id ? (
                                <>
                                  <Loader2 size={11} className="spin" color="#10b981" />
                                  <span style={{ color: "#10b981" }}>
                                    {ttsCurrentChunkInfo && ttsCurrentChunkInfo.total > 1
                                      ? `Synth ${Math.round((ttsCurrentChunkInfo.current / ttsCurrentChunkInfo.total) * 100)}%`
                                      : "Synth..."}
                                  </span>
                                </>
                              ) : playingMessageId === m.id ? (
                                <>
                                  <Square size={10} fill="#ef4444" color="#ef4444" />
                                  <span style={{ color: "#ef4444" }}>Stop</span>
                                </>
                              ) : (
                                <>
                                  <Volume2 size={11} />
                                  <span>Play</span>
                                </>
                              )}
                            </button>

                            {/* 📥 Export Voice MP3 */}
                            <button
                              type="button"
                              onClick={() => exportVoiceToMp3(m.id)}
                              disabled={exportingAudioMsgId === m.id}
                              title="匯出此回答語音為 MP3 音訊檔案"
                              style={{
                                background: exportingAudioMsgId === m.id ? "rgba(59, 130, 246, 0.15)" : "transparent",
                                border: exportingAudioMsgId === m.id ? "1px solid #3b82f6" : "1px solid var(--border-color)",
                                borderRadius: 4,
                                padding: "2px 8px",
                                fontSize: 10,
                                fontWeight: 600,
                                color: exportingAudioMsgId === m.id ? "#3b82f6" : "var(--text-muted)",
                                cursor: exportingAudioMsgId === m.id ? "wait" : "pointer",
                                display: "inline-flex",
                                alignItems: "center",
                                gap: 4,
                                transition: "all 0.15s ease",
                              }}
                              onMouseEnter={(e) => {
                                if (exportingAudioMsgId !== m.id) {
                                  e.currentTarget.style.borderColor = "#3b82f6";
                                  e.currentTarget.style.color = "#3b82f6";
                                }
                              }}
                              onMouseLeave={(e) => {
                                if (exportingAudioMsgId !== m.id) {
                                  e.currentTarget.style.borderColor = "var(--border-color)";
                                  e.currentTarget.style.color = "var(--text-muted)";
                                }
                              }}
                            >
                              {exportingAudioMsgId === m.id ? (
                                <>
                                  <Loader2 size={11} className="spin" color="#3b82f6" />
                                  <span style={{ color: "#3b82f6" }}>
                                    {ttsTranslationProgress && ttsTranslationProgress.messageId === m.id
                                      ? `轉譯 ${ttsTranslationProgress.percent}%`
                                      : exportingAudioProgress && exportingAudioProgress.messageId === m.id
                                      ? `匯出 ${exportingAudioProgress.percent}%`
                                      : "匯出中..."}
                                  </span>
                                </>
                              ) : (
                                <>
                                  <Download size={11} />
                                  <span>MP3</span>
                                </>
                              )}
                            </button>

                            <button
                              type="button"
                              onClick={async () => {
                                // Extract clean text content (stripping thought tag for clean output)
                                const cleanText = m.content.replace(/<think>[\s\S]*?<\/think>/i, "").trim() || m.content;
                                try {
                                  await navigator.clipboard.writeText(cleanText);
                                  setCopiedMessageId(m.id);
                                  setTimeout(() => setCopiedMessageId(null), 2000);
                                } catch (err) {
                                  console.error("Failed to copy output:", err);
                                }
                              }}
                              title="Copy full response text"
                              style={{
                                background: "transparent",
                                border: "1px solid var(--border-color)",
                                borderRadius: 4,
                                padding: "2px 8px",
                                fontSize: 10,
                                fontWeight: 600,
                                color: copiedMessageId === m.id ? "#10b981" : "var(--text-muted)",
                                cursor: "pointer",
                                display: "inline-flex",
                                alignItems: "center",
                                gap: 4,
                                transition: "all 0.15s ease",
                              }}
                              onMouseEnter={(e) => {
                                if (copiedMessageId !== m.id) {
                                  e.currentTarget.style.borderColor = "var(--accent)";
                                  e.currentTarget.style.color = "var(--accent)";
                                }
                              }}
                              onMouseLeave={(e) => {
                                if (copiedMessageId !== m.id) {
                                  e.currentTarget.style.borderColor = "var(--border-color)";
                                  e.currentTarget.style.color = "var(--text-muted)";
                                }
                              }}
                            >
                              {copiedMessageId === m.id ? (
                                <>
                                  <ClipboardCheck size={11} color="#10b981" />
                                  <span style={{ color: "#10b981" }}>Copied!</span>
                                </>
                              ) : (
                                <>
                                  <Copy size={11} />
                                  <span>Copy Output</span>
                                </>
                              )}
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                const cleanTitle = m.content
                                  .replace(/^[#\s\-_*>`~]+/, "")
                                  .slice(0, 45)
                                  .replace(/[^a-zA-Z0-9_\u4e00-\u9fa5]+/g, "_")
                                  .replace(/^_+|_+$/g, "") || "Answer";
                                const html = generateStandaloneExportHtml(m.content, cleanTitle);
                                downloadHtmlFile(html, `${cleanTitle}.html`);
                              }}
                              title="Export this specific answer as standalone HTML"
                              style={{
                                background: "transparent",
                                border: "1px solid var(--border-color)",
                                borderRadius: 4,
                                padding: "2px 8px",
                                fontSize: 10,
                                fontWeight: 600,
                                color: "var(--text-muted)",
                                cursor: "pointer",
                                display: "inline-flex",
                                alignItems: "center",
                                gap: 4,
                                transition: "all 0.15s ease",
                              }}
                              onMouseEnter={(e) => {
                                e.currentTarget.style.borderColor = "var(--accent)";
                                e.currentTarget.style.color = "var(--accent)";
                              }}
                              onMouseLeave={(e) => {
                                e.currentTarget.style.borderColor = "var(--border-color)";
                                e.currentTarget.style.color = "var(--text-muted)";
                              }}
                            >
                              <Download size={11} /> Export HTML
                            </button>

                            <button
                              type="button"
                              onClick={async () => {
                                const cleanTitle = m.content
                                  .replace(/^[#\s\-_*>`~]+/, "")
                                  .slice(0, 45)
                                  .replace(/[^a-zA-Z0-9_\u4e00-\u9fa5]+/g, "_")
                                  .replace(/^_+|_+$/g, "") || "Answer";
                                try {
                                  await exportToWord(m.content, `${cleanTitle}.docx`, cleanTitle);
                                } catch (err) {
                                  console.error("Word export failed:", err);
                                  alert(`Word export failed: ${err instanceof Error ? err.message : String(err)}`);
                                }
                              }}
                              title="Export this specific answer as MS Word Document (.docx)"
                              style={{
                                background: "transparent",
                                border: "1px solid var(--border-color)",
                                borderRadius: 4,
                                padding: "2px 8px",
                                fontSize: 10,
                                fontWeight: 600,
                                color: "var(--text-muted)",
                                cursor: "pointer",
                                display: "inline-flex",
                                alignItems: "center",
                                gap: 4,
                                transition: "all 0.15s ease",
                              }}
                              onMouseEnter={(e) => {
                                e.currentTarget.style.borderColor = "#2563eb";
                                e.currentTarget.style.color = "#2563eb";
                              }}
                              onMouseLeave={(e) => {
                                e.currentTarget.style.borderColor = "var(--border-color)";
                                e.currentTarget.style.color = "var(--text-muted)";
                              }}
                            >
                              <FileSpreadsheet size={11} /> Export Word
                            </button>

                            <button
                              type="button"
                              onClick={() => handleRollbackTurn(m.id)}
                              title="Reject this response and roll back to previous state, restoring your prompt to edit"
                              style={{
                                background: "rgba(239, 68, 68, 0.06)",
                                border: "1px solid rgba(239, 68, 68, 0.25)",
                                borderRadius: 4,
                                padding: "2px 8px",
                                fontSize: 10,
                                fontWeight: 600,
                                color: "#ef4444",
                                cursor: "pointer",
                                display: "inline-flex",
                                alignItems: "center",
                                gap: 4,
                                transition: "all 0.15s ease",
                              }}
                              onMouseEnter={(e) => {
                                e.currentTarget.style.borderColor = "#ef4444";
                                e.currentTarget.style.background = "rgba(239, 68, 68, 0.15)";
                                e.currentTarget.style.color = "#dc2626";
                              }}
                              onMouseLeave={(e) => {
                                e.currentTarget.style.borderColor = "rgba(239, 68, 68, 0.25)";
                                e.currentTarget.style.background = "rgba(239, 68, 68, 0.06)";
                                e.currentTarget.style.color = "#ef4444";
                              }}
                            >
                              <RotateCcw size={11} />
                              <span>Rollback</span>
                            </button>
                          </div>
                        </div>
                      </>
                    );
                  })() : (loading && m.isStreaming) ? (
                      <div style={{ display: "flex", alignItems: "center", gap: 10, color: "var(--text-muted)", fontStyle: "italic", fontSize: 13 }}>
                        <Loader2 size={16} className="spin" color="var(--accent)" />
                        <span>Reasoning through tool outputs...</span>
                        <span
                          style={{
                            fontStyle: "normal",
                            fontFamily: "ui-monospace, monospace",
                            fontSize: 11,
                            fontWeight: 700,
                            padding: "2px 8px",
                            borderRadius: 12,
                            background: "rgba(2, 132, 199, 0.12)",
                            color: "var(--accent, #0284c7)",
                            border: "1px solid rgba(2, 132, 199, 0.25)",
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 6,
                          }}
                        >
                          <span
                            style={{
                              width: 7,
                              height: 7,
                              borderRadius: "50%",
                              background: llmReadyState.status === "error" ? "#ef4444" : "#10b981",
                              boxShadow: `0 0 6px ${llmReadyState.status === "error" ? "rgba(239, 68, 68, 0.8)" : "rgba(16, 185, 129, 0.8)"}`,
                              display: "inline-block",
                            }}
                            title={llmReadyState.status === "error" ? "LLM Error" : "LLM Responding"}
                          />
                          ⏱️ {liveElapsedSec}s
                        </span>
                      </div>
                    ) : (
                      <div style={{ display: "flex", alignItems: "center", gap: 8, color: "var(--text-muted)", fontStyle: "italic", fontSize: 12.5, padding: "4px 0" }}>
                        <span>*(No response received)*</span>
                        <button
                          type="button"
                          onClick={() => handleRollbackTurn(m.id)}
                          style={{
                            background: "transparent",
                            border: "1px solid var(--border-color)",
                            borderRadius: 4,
                            padding: "1px 6px",
                            fontSize: 11,
                            color: "var(--text-muted)",
                            cursor: "pointer",
                          }}
                        >
                          Retry / Rollback
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          );
        })}
            <div ref={chatEndRef} />
          </div>
        </div>

        {/* Input Bar */}
        {/* Input Dock Bar */}
        <div
          style={{
            padding: "8px 12px",
            borderTop: isFlashingComplete ? "1.5px solid #10b981" : "1px solid var(--border-color)",
            boxShadow: isFlashingComplete ? "0 -2px 12px rgba(16, 185, 129, 0.2)" : "none",
            background: "var(--bg-secondary)",
            display: "flex",
            justifyContent: "flex-start",
            width: "100%",
            boxSizing: "border-box",
            transition: "border-color 0.3s ease, box-shadow 0.3s ease",
          }}
        >
          <div
            style={{
              width: "100%",
              maxWidth: "100%",
              display: "flex",
              gap: 6,
              alignItems: "flex-end",
              minWidth: 0,
              boxSizing: "border-box",
            }}
          >
          <button
            type="button"
            onClick={() => setShowDocModal(true)}
            title={activeDocHashes.length > 0 ? `${activeDocHashes.length} document(s) attached` : "Attach Multi-Tab Excel, PDF, Word, or Text Files"}
            style={{
              width: 30,
              height: 30,
              borderRadius: 6,
              background: activeDocHashes.length > 0 ? "rgba(16, 185, 129, 0.15)" : "var(--bg-card)",
              border: activeDocHashes.length > 0 ? "1.5px solid #10b981" : "1px solid var(--border-color)",
              color: activeDocHashes.length > 0 ? "#10b981" : "var(--text-muted)",
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              position: "relative",
              flexShrink: 0,
              transition: "all 0.15s ease",
            }}
            onMouseEnter={(e) => {
              if (activeDocHashes.length === 0) {
                e.currentTarget.style.borderColor = "var(--accent)";
                e.currentTarget.style.color = "var(--accent)";
              }
            }}
            onMouseLeave={(e) => {
              if (activeDocHashes.length === 0) {
                e.currentTarget.style.borderColor = "var(--border-color)";
                e.currentTarget.style.color = "var(--text-muted)";
              }
            }}
          >
            <Paperclip size={13} />
            {activeDocHashes.length > 0 && (
              <span
                style={{
                  position: "absolute",
                  top: -3,
                  right: -3,
                  background: "#10b981",
                  color: "#ffffff",
                  borderRadius: "8px",
                  padding: "0 4px",
                  fontSize: 8.5,
                  fontWeight: 800,
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  minWidth: 13,
                  height: 13,
                  lineHeight: 1,
                  boxShadow: "0 2px 4px rgba(0,0,0,0.2)",
                }}
              >
                {activeDocHashes.length}
              </span>
            )}
          </button>

          {/* 🖼️ Attach Image / Screenshot Button (Adjacent to Paperclip) */}
          <input
            ref={imageFileInputRef}
            type="file"
            accept="image/*"
            multiple
            style={{ display: "none" }}
            onChange={(e) => {
              const files = e.target.files;
              if (files && files.length > 0) {
                for (let i = 0; i < files.length; i++) {
                  handleAddImageFile(files[i]);
                }
                e.target.value = "";
              }
            }}
          />
          <button
            type="button"
            onClick={() => imageFileInputRef.current?.click()}
            disabled={loading}
            title="Attach Image / Screenshot (or paste directly into input with Ctrl+V)"
            style={{
              width: 30,
              height: 30,
              borderRadius: 6,
              background: pendingImages.length > 0 ? "rgba(139, 92, 246, 0.15)" : "var(--bg-card)",
              color: pendingImages.length > 0 ? "#8b5cf6" : "var(--text-main)",
              border: pendingImages.length > 0 ? "1px solid #8b5cf6" : "1px solid var(--border-color)",
              cursor: loading ? "not-allowed" : "pointer",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              transition: "all 0.2s ease",
              flexShrink: 0,
              position: "relative",
            }}
          >
            <ImageIcon size={13} />
            {pendingImages.length > 0 && (
              <span
                style={{
                  position: "absolute",
                  top: -4,
                  right: -4,
                  background: "#8b5cf6",
                  color: "#ffffff",
                  fontSize: 9,
                  fontWeight: 700,
                  width: 14,
                  height: 14,
                  borderRadius: "50%",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  lineHeight: 1,
                }}
              >
                {pendingImages.length}
              </span>
            )}
          </button>

          {/* 🧠 Thinking Mode Toggle Button (Compact Icon with ON/OFF badge) */}
          <button
            type="button"
            onClick={() => {
              const nextVal = !enableThinking;
              setEnableThinking(nextVal);
              try {
                localStorage.setItem("minibot_enable_thinking", nextVal ? "1" : "0");
              } catch {}
            }}
            title={
              enableThinking
                ? "Thinking is ON: Model performs chain-of-thought reasoning before answering. Click to turn OFF."
                : "Thinking is OFF: Model answers directly without internal thought scratchpad. Click to turn ON."
            }
            style={{
              width: 30,
              height: 30,
              borderRadius: 6,
              background: enableThinking ? "rgba(168, 85, 247, 0.15)" : "var(--bg-card)",
              border: enableThinking ? "1.5px solid #a855f7" : "1px solid var(--border-color)",
              color: enableThinking ? "#a855f7" : "var(--text-muted)",
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              position: "relative",
              flexShrink: 0,
              transition: "all 0.15s ease",
            }}
            onMouseEnter={(e) => {
              if (!enableThinking) {
                e.currentTarget.style.borderColor = "#a855f7";
                e.currentTarget.style.color = "#a855f7";
              }
            }}
            onMouseLeave={(e) => {
              if (!enableThinking) {
                e.currentTarget.style.borderColor = "var(--border-color)";
                e.currentTarget.style.color = "var(--text-muted)";
              }
            }}
          >
            <Brain size={13} color={enableThinking ? "#a855f7" : "var(--text-muted)"} />
            <span
              style={{
                position: "absolute",
                bottom: 1,
                right: 2,
                fontSize: 6.5,
                padding: "0 2px",
                borderRadius: 2,
                background: enableThinking ? "#a855f7" : "rgba(100, 116, 139, 0.3)",
                color: "#ffffff",
                fontWeight: 800,
                lineHeight: "8px",
              }}
            >
              {enableThinking ? "ON" : "OFF"}
            </span>
          </button>

          {/* ⚡ Quick LLM Model Switcher Dropdown Button (Icon-Only) */}
          <div style={{ position: "relative", flexShrink: 0 }}>
            <button
              type="button"
              onClick={() => setShowQuickModelMenu((v) => !v)}
              title={`LLM ${llmReadyState.status === "ready" ? "Ready" : llmReadyState.status === "error" ? `Error: ${llmReadyState.message || "Failed"}` : "Testing"} · Switch Model: ${config?.models?.find((m) => m.id === config?.activeModelId)?.name || config?.llm?.model || "Model"}`}
              style={{
                width: 30,
                height: 30,
                borderRadius: 6,
                background: showQuickModelMenu ? "rgba(2, 132, 199, 0.15)" : "var(--bg-card)",
                border: showQuickModelMenu ? "1.5px solid var(--accent, #0284c7)" : "1px solid var(--border-color)",
                color: "var(--accent, #0284c7)",
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                position: "relative",
                transition: "all 0.15s ease",
              }}
              onMouseEnter={(e) => {
                if (!showQuickModelMenu) {
                  e.currentTarget.style.borderColor = "var(--accent, #0284c7)";
                }
              }}
              onMouseLeave={(e) => {
                if (!showQuickModelMenu) {
                  e.currentTarget.style.borderColor = "var(--border-color)";
                }
              }}
            >
              <Cpu size={13} />
              {/* 🟢/🔴 Status Circle Indicator */}
              <span
                style={{
                  position: "absolute",
                  top: -2,
                  right: -2,
                  width: 8,
                  height: 8,
                  borderRadius: "50%",
                  background:
                    llmReadyState.status === "ready"
                      ? "#10b981"
                      : llmReadyState.status === "error"
                      ? "#ef4444"
                      : "#f59e0b",
                  boxShadow: `0 0 6px ${
                    llmReadyState.status === "ready"
                      ? "rgba(16, 185, 129, 0.9)"
                      : llmReadyState.status === "error"
                      ? "rgba(239, 68, 68, 0.9)"
                      : "rgba(245, 158, 11, 0.9)"
                  }`,
                  border: "1.5px solid var(--bg-secondary)",
                }}
                title={`LLM ${llmReadyState.status === "ready" ? "Ready" : llmReadyState.status === "error" ? `Error: ${llmReadyState.message || "Offline"}` : "Testing"}`}
              />
            </button>

            {showQuickModelMenu && (
              <div
                ref={quickModelMenuRef}
                style={{
                  position: "absolute",
                  bottom: "calc(100% + 8px)",
                  left: 0,
                  zIndex: 1200,
                  background: "var(--bg-secondary)",
                  border: "1px solid var(--border-color)",
                  borderRadius: 12,
                  padding: 8,
                  boxShadow: "0 12px 28px rgba(0,0,0,0.25)",
                  minWidth: 280,
                  display: "flex",
                  flexDirection: "column",
                  gap: 4,
                }}
              >
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "4px 8px", borderBottom: "1px solid var(--border-color)", marginBottom: 4 }}>
                  <span style={{ fontSize: 11, fontWeight: 700, color: "var(--accent, #0284c7)" }}>
                    SWITCH LLM MODEL
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setShowQuickModelMenu(false);
                      setShowModelSelectorModal(true);
                    }}
                    style={{
                      background: "transparent",
                      border: "none",
                      color: "var(--text-muted)",
                      fontSize: 11,
                      fontWeight: 600,
                      cursor: "pointer",
                      padding: "2px 4px",
                    }}
                    onMouseEnter={(e) => (e.currentTarget.style.color = "var(--accent, #0284c7)")}
                    onMouseLeave={(e) => (e.currentTarget.style.color = "var(--text-muted)")}
                  >
                    Manage Models ⚙️
                  </button>
                </div>

                {/* LLM Status Bar inside menu */}
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    padding: "5px 8px",
                    borderRadius: 6,
                    background:
                      llmReadyState.status === "ready"
                        ? "rgba(16, 185, 129, 0.08)"
                        : llmReadyState.status === "error"
                        ? "rgba(239, 68, 68, 0.08)"
                        : "rgba(245, 158, 11, 0.08)",
                    border: `1px solid ${
                      llmReadyState.status === "ready"
                        ? "rgba(16, 185, 129, 0.25)"
                        : llmReadyState.status === "error"
                        ? "rgba(239, 68, 68, 0.25)"
                        : "rgba(245, 158, 11, 0.25)"
                    }`,
                    marginBottom: 4,
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
                    <span
                      style={{
                        width: 7,
                        height: 7,
                        borderRadius: "50%",
                        background:
                          llmReadyState.status === "ready"
                            ? "#10b981"
                            : llmReadyState.status === "error"
                            ? "#ef4444"
                            : "#f59e0b",
                        boxShadow: `0 0 6px ${
                          llmReadyState.status === "ready"
                            ? "rgba(16, 185, 129, 0.8)"
                            : llmReadyState.status === "error"
                            ? "rgba(239, 68, 68, 0.8)"
                            : "rgba(245, 158, 11, 0.8)"
                        }`,
                        flexShrink: 0,
                      }}
                    />
                    <span
                      style={{
                        fontSize: 11,
                        fontWeight: 600,
                        color:
                          llmReadyState.status === "ready"
                            ? "#10b981"
                            : llmReadyState.status === "error"
                            ? "#ef4444"
                            : "#f59e0b",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {llmReadyState.status === "ready"
                        ? "LLM Ready"
                        : llmReadyState.status === "error"
                        ? `Error: ${llmReadyState.message || "Failed"}`
                        : "Testing..."}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => checkLlmReady(config?.activeModelId)}
                    style={{
                      background: "transparent",
                      border: "none",
                      color: "var(--accent, #0284c7)",
                      fontSize: 10.5,
                      fontWeight: 700,
                      cursor: "pointer",
                      padding: "1px 4px",
                      flexShrink: 0,
                    }}
                    title="Run connection test to verify LLM responsiveness"
                  >
                    Test ⚡
                  </button>
                </div>

                {(config?.models || []).map((profile) => {
                  const isActive = profile.id === config?.activeModelId || profile.model === config?.llm?.model;
                  return (
                    <button
                      key={profile.id}
                      type="button"
                      onClick={() => {
                        handleSelectActiveModel(profile.id);
                        setShowQuickModelMenu(false);
                      }}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        padding: "7px 10px",
                        background: isActive ? "rgba(2, 132, 199, 0.15)" : "transparent",
                        border: isActive ? "1px solid rgba(2, 132, 199, 0.4)" : "1px solid transparent",
                        borderRadius: 6,
                        cursor: "pointer",
                        color: "var(--text-main)",
                        fontSize: 12,
                        textAlign: "left",
                        transition: "background 0.15s",
                      }}
                      onMouseEnter={(e) => {
                        if (!isActive) e.currentTarget.style.background = "var(--bg-card)";
                      }}
                      onMouseLeave={(e) => {
                        if (!isActive) e.currentTarget.style.background = "transparent";
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
                        <Cpu size={13} color={isActive ? "var(--accent, #0284c7)" : "var(--text-muted)"} />
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 700, fontSize: 12.5, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                            {profile.name}
                          </div>
                          <div style={{ fontSize: 10.5, color: "var(--text-muted)" }}>
                            {profile.model}
                          </div>
                        </div>
                      </div>
                      {isActive && (
                        <span style={{ fontSize: 10, fontWeight: 700, color: "var(--accent, #0284c7)", background: "rgba(2, 132, 199, 0.2)", padding: "1px 5px", borderRadius: 4 }}>
                          ACTIVE
                        </span>
                      )}
                    </button>
                  );
                })}

                <button
                  type="button"
                  onClick={() => {
                    setShowQuickModelMenu(false);
                    setShowModelSelectorModal(true);
                  }}
                  style={{
                    marginTop: 4,
                    padding: "7px 10px",
                    borderRadius: 6,
                    background: "var(--bg-primary)",
                    border: "1px dashed var(--border-color)",
                    color: "var(--text-main)",
                    fontSize: 12,
                    fontWeight: 600,
                    cursor: "pointer",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 6,
                  }}
                >
                  <Plus size={13} /> Add / Configure Models
                </button>
              </div>
            )}
          </div>
          <div style={{ position: "relative", flexShrink: 0 }}>
            <button
              type="button"
              onClick={() => setShowMermaidMenu((v) => !v)}
              title={
                selectedDiagramMode
                  ? `Diagram Mode: ${selectedDiagramMode.label} (Click to change)`
                  : "Select Architecture / Diagram Mode"
              }
              style={{
                width: 30,
                height: 30,
                borderRadius: 6,
                background: selectedDiagramMode
                  ? selectedDiagramMode.id === "no-diagram"
                    ? "rgba(100, 116, 139, 0.18)"
                    : "rgba(235, 108, 54, 0.15)"
                  : showMermaidMenu
                  ? "rgba(16, 185, 129, 0.15)"
                  : "var(--bg-card)",
                border: selectedDiagramMode
                  ? `1.5px solid ${selectedDiagramMode.color}`
                  : showMermaidMenu
                  ? "1px solid #10b981"
                  : "1px solid var(--border-color)",
                color: selectedDiagramMode ? selectedDiagramMode.color : showMermaidMenu ? "#10b981" : "var(--text-muted)",
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                position: "relative",
                transition: "all 0.15s ease",
              }}
            >
              <GitBranch size={13} color={selectedDiagramMode ? selectedDiagramMode.color : "#10b981"} />
              {selectedDiagramMode && (
                <span
                  style={{
                    position: "absolute",
                    top: -3,
                    right: -3,
                    fontSize: 7.5,
                    borderRadius: "8px",
                    background: selectedDiagramMode.color,
                    color: "#fff",
                    width: 13,
                    height: 13,
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    boxShadow: "0 2px 4px rgba(0,0,0,0.2)",
                  }}
                >
                  {selectedDiagramMode.icon}
                </span>
              )}
            </button>

            {showMermaidMenu && (
              <div
                ref={mermaidMenuRef}
                style={{
                  position: "absolute",
                  bottom: "calc(100% + 8px)",
                  left: 0,
                  zIndex: 1100,
                  background: "var(--bg-secondary)",
                  border: "1px solid var(--border-color)",
                  borderRadius: 12,
                  padding: 8,
                  boxShadow: "0 12px 28px rgba(0,0,0,0.18)",
                  minWidth: 310,
                  display: "flex",
                  flexDirection: "column",
                  gap: 4,
                }}
              >
                {/* 🤖 AI Auto Mode (Default / Intelligent Decision) */}
                <button
                  type="button"
                  onClick={() =>
                    handleSelectDiagramMode({
                      id: "ai-auto",
                      label: "AI Auto",
                      icon: "🤖",
                      color: "#10b981",
                      prompt:
                        "Feel free to independently evaluate if this answer truly benefits from a visual diagram. Only generate an architecture diagram or flowchart if the explanation involves complex multi-component workflows, topologies, or sequences; otherwise, answer directly with clear text and tables without unnecessary diagrams.",
                    })
                  }
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                    padding: "8px 10px",
                    background: selectedDiagramMode?.id === "ai-auto" ? "rgba(16, 185, 129, 0.18)" : "transparent",
                    border: selectedDiagramMode?.id === "ai-auto" ? "1px solid rgba(16, 185, 129, 0.45)" : "1px solid transparent",
                    borderRadius: 6,
                    cursor: "pointer",
                    color: "var(--text-main)",
                    fontSize: 12.5,
                    textAlign: "left",
                    transition: "all 0.15s",
                    marginBottom: 2,
                  }}
                  onMouseEnter={(e) => (e.currentTarget.style.background = "rgba(16, 185, 129, 0.12)")}
                  onMouseLeave={(e) =>
                    (e.currentTarget.style.background =
                      selectedDiagramMode?.id === "ai-auto" ? "rgba(16, 185, 129, 0.18)" : "transparent")
                  }
                >
                  <span style={{ fontSize: 16 }}>🤖</span>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontWeight: 700, color: "#10b981", display: "flex", justifyContent: "space-between" }}>
                      <span>AI Auto Mode</span>
                      {selectedDiagramMode?.id === "ai-auto" && <span style={{ fontSize: 11 }}>✓ Active</span>}
                    </div>
                    <div style={{ fontSize: 11, color: "var(--text-muted)" }}>AI decides naturally whether a diagram is needed</div>
                  </div>
                </button>

                {/* 🚫 No Diagram / Text Only Mode */}
                <button
                  type="button"
                  onClick={() =>
                    handleSelectDiagramMode({
                      id: "no-diagram",
                      label: "No Diagram",
                      icon: "🚫",
                      color: "#64748b",
                      prompt:
                        "Please provide your response strictly using text, lists, and markdown tables. Do NOT generate or output any diagrams, flowchart code, Mermaid syntax, or SVG drawings for this question.",
                    })
                  }
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                    padding: "8px 10px",
                    background: selectedDiagramMode?.id === "no-diagram" ? "rgba(100, 116, 139, 0.18)" : "transparent",
                    border: selectedDiagramMode?.id === "no-diagram" ? "1px solid rgba(100, 116, 139, 0.45)" : "1px solid transparent",
                    borderRadius: 6,
                    cursor: "pointer",
                    color: "var(--text-main)",
                    fontSize: 12.5,
                    textAlign: "left",
                    transition: "all 0.15s",
                    marginBottom: 2,
                  }}
                  onMouseEnter={(e) => (e.currentTarget.style.background = "rgba(100, 116, 139, 0.14)")}
                  onMouseLeave={(e) =>
                    (e.currentTarget.style.background =
                      selectedDiagramMode?.id === "no-diagram" ? "rgba(100, 116, 139, 0.18)" : "transparent")
                  }
                >
                  <span style={{ fontSize: 16 }}>🚫</span>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontWeight: 700, color: "#64748b", display: "flex", justifyContent: "space-between" }}>
                      <span>No Diagram (Text Only)</span>
                      {selectedDiagramMode?.id === "no-diagram" && <span style={{ fontSize: 11 }}>✓ Active</span>}
                    </div>
                    <div style={{ fontSize: 11, color: "var(--text-muted)" }}>Strictly answer with markdown text/tables, no drawings</div>
                  </div>
                </button>

                {/* 🌟 Editorial SVG Section (Top Recommended & Default) */}
                <div
                  style={{
                    padding: "4px 8px 6px",
                    fontSize: 11,
                    fontWeight: 700,
                    color: "var(--text-muted)",
                    borderTop: "1px solid var(--border-color)",
                    borderBottom: "1px solid var(--border-color)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                  }}
                >
                  <span>🎨 Editorial SVG Architecture</span>
                  <span
                    style={{
                      fontSize: 10,
                      background: "rgba(235, 108, 54, 0.15)",
                      color: "#eb6c36",
                      padding: "1px 6px",
                      borderRadius: 4,
                      fontWeight: 700,
                    }}
                  >
                    Default & Recommended
                  </span>
                </div>

                {/* 1. Create Editorial SVG Diagram */}
                <button
                  type="button"
                  onClick={() =>
                    handleSelectDiagramMode({
                      id: "svg-create",
                      label: "Editorial SVG",
                      icon: "🎨",
                      color: "#eb6c36",
                      prompt:
                        "Please output a high-fidelity standalone Editorial SVG architecture diagram directly as raw ```xml or ```svg code following the `diagram-design` skill. DO NOT call any image generation tools (DO NOT call `minimax_generate_image`). Output the SVG code directly in your response text. Apply the flexible layout matrix with Top-Right Header Legend chips or Sidebar to prevent legend collision, clear focal hierarchy, orthogonal connectors, and opaque background badges behind connector labels.",
                    })
                  }
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                    padding: "8px 10px",
                    background: selectedDiagramMode?.id === "svg-create" ? "rgba(235, 108, 54, 0.18)" : "transparent",
                    border: selectedDiagramMode?.id === "svg-create" ? "1px solid rgba(235, 108, 54, 0.45)" : "1px solid transparent",
                    borderRadius: 6,
                    cursor: "pointer",
                    color: "var(--text-main)",
                    fontSize: 12.5,
                    textAlign: "left",
                    transition: "all 0.15s",
                  }}
                  onMouseEnter={(e) => (e.currentTarget.style.background = "rgba(235, 108, 54, 0.12)")}
                  onMouseLeave={(e) =>
                    (e.currentTarget.style.background =
                      selectedDiagramMode?.id === "svg-create" ? "rgba(235, 108, 54, 0.18)" : "transparent")
                  }
                >
                  <span style={{ fontSize: 16 }}>🎨</span>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontWeight: 700, color: "#eb6c36", display: "flex", justifyContent: "space-between" }}>
                      <span>Editorial SVG Diagram</span>
                      {selectedDiagramMode?.id === "svg-create" && <span style={{ fontSize: 11 }}>✓ Active</span>}
                    </div>
                    <div style={{ fontSize: 11, color: "var(--text-muted)" }}>Publication-grade standalone vector graphics (Zero sandbox, 100% vector SVG export)</div>
                  </div>
                </button>

                {/* 🌟 Draw.io Section */}
                <div
                  style={{
                    padding: "4px 8px 6px",
                    fontSize: 11,
                    fontWeight: 700,
                    color: "var(--text-muted)",
                    borderTop: "1px solid var(--border-color)",
                    borderBottom: "1px solid var(--border-color)",
                    marginTop: 2,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                  }}
                >
                  <span>📐 Draw.io Diagram</span>
                  <span
                    style={{
                      fontSize: 10,
                      background: "rgba(160, 185, 129, 0.15)",
                      color: "#10b981",
                      padding: "1px 6px",
                      borderRadius: 4,
                      fontWeight: 700,
                    }}
                  >
                    Interactive
                  </span>
                </div>

                {/* 2. Create Draw.io Diagram */}
                <button
                  type="button"
                  onClick={() =>
                    handleSelectDiagramMode({
                      id: "drawio-create",
                      label: "Draw.io",
                      icon: "📐",
                      color: "#10b981",
                      prompt:
                        "Please output a comprehensive, production-grade Draw.io architecture diagram directly as valid standard XML inside ```drawio or ```xml code blocks (`<mxfile host=\"Electron\" ...><diagram id=\"...\" name=\"...\"><mxGraphModel ...><root><mxCell id=\"0\"/><mxCell id=\"1\" parent=\"0\"/>...</root></mxGraphModel></diagram></mxfile>`). DO NOT call any image generation tools (DO NOT call `minimax_generate_image`). Strictly escape all XML attribute values (e.g., `value=\"&lt;b&gt;Text&lt;/b&gt;\"`, never raw unescaped `<` inside attributes). Use orthogonal edge connectors (`edgeStyle=orthogonalEdgeStyle;rounded=1`), distinct fill/stroke colors for layers/tiers, clear hierarchical layout, and informative node labels.",
                    })
                  }
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                    padding: "8px 10px",
                    background: selectedDiagramMode?.id === "drawio-create" ? "rgba(16, 185, 129, 0.18)" : "transparent",
                    border: selectedDiagramMode?.id === "drawio-create" ? "1px solid rgba(16, 185, 129, 0.45)" : "1px solid transparent",
                    borderRadius: 6,
                    cursor: "pointer",
                    color: "var(--text-main)",
                    fontSize: 12.5,
                    textAlign: "left",
                    transition: "all 0.15s",
                  }}
                  onMouseEnter={(e) => (e.currentTarget.style.background = "rgba(16, 185, 129, 0.12)")}
                  onMouseLeave={(e) =>
                    (e.currentTarget.style.background =
                      selectedDiagramMode?.id === "drawio-create" ? "rgba(16, 185, 129, 0.18)" : "transparent")
                  }
                >
                  <span style={{ fontSize: 16 }}>📐</span>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontWeight: 700, color: "#10b981", display: "flex", justifyContent: "space-between" }}>
                      <span>Draw.io Diagram</span>
                      {selectedDiagramMode?.id === "drawio-create" && <span style={{ fontSize: 11 }}>✓ Active</span>}
                    </div>
                    <div style={{ fontSize: 11, color: "var(--text-muted)" }}>Interactive & editable in diagrams.net (.drawio)</div>
                  </div>
                </button>

                {/* 3. Auto-Fix Diagram */}
                <button
                  type="button"
                  onClick={() =>
                    handleSelectDiagramMode({
                      id: "svg-autofix",
                      label: "Auto-Fix SVG",
                      icon: "🛠️",
                      color: "#10b981",
                      prompt:
                        "Please inspect and auto-fix the previous SVG diagram: eliminate the legend collision by relocating the legend to the Top-Right Header (x=800..1320, y=35) or expanding the canvas viewBox height dynamically (height >= 1050 for 4 tiers) with at least 40px clearance above the legend. DO NOT call `minimax_generate_image`. Output the updated SVG code directly as raw ```xml or ```svg code in text. Retain all servers, subnets, and connector styles.",
                    })
                  }
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                    padding: "8px 10px",
                    background: selectedDiagramMode?.id === "svg-autofix" ? "rgba(16, 185, 129, 0.15)" : "transparent",
                    border: selectedDiagramMode?.id === "svg-autofix" ? "1px solid rgba(16, 185, 129, 0.4)" : "1px solid transparent",
                    borderRadius: 6,
                    cursor: "pointer",
                    color: "var(--text-main)",
                    fontSize: 12.5,
                    textAlign: "left",
                    transition: "all 0.15s",
                  }}
                  onMouseEnter={(e) => (e.currentTarget.style.background = "rgba(16, 185, 129, 0.12)")}
                  onMouseLeave={(e) =>
                    (e.currentTarget.style.background =
                      selectedDiagramMode?.id === "svg-autofix" ? "rgba(16, 185, 129, 0.15)" : "transparent")
                  }
                >
                  <span style={{ fontSize: 16 }}>🛠️</span>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontWeight: 700, color: "#10b981", display: "flex", justifyContent: "space-between" }}>
                      <span>Auto-Fix Diagram (Legend Overlap)</span>
                      {selectedDiagramMode?.id === "svg-autofix" && <span style={{ fontSize: 11 }}>✓ Active</span>}
                    </div>
                    <div style={{ fontSize: 11, color: "var(--text-muted)" }}>Relocate legend to header or expand canvas clearance</div>
                  </div>
                </button>

                {/* 📊 Mermaid Charts Section */}
                <div
                  style={{
                    padding: "6px 8px 4px",
                    fontSize: 11,
                    fontWeight: 700,
                    color: "var(--text-muted)",
                    borderTop: "1px solid var(--border-color)",
                    borderBottom: "1px solid var(--border-color)",
                    marginTop: 4,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                  }}
                >
                  <span>📊 Mermaid Charts</span>
                  <span style={{ fontSize: 10, color: "var(--text-muted)" }}>Code-based</span>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    handleSelectDiagramMode({
                      id: "mermaid-flowchart",
                      label: "Mermaid Flowchart",
                      icon: "🔀",
                      color: "#3b82f6",
                      prompt:
                        "Please draw the system architecture using Mermaid flowchart syntax (flowchart TD), including detailed node branches, step descriptions, and processing logic.",
                    })
                  }
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                    padding: "8px 10px",
                    background: selectedDiagramMode?.id === "mermaid-flowchart" ? "rgba(59, 130, 246, 0.15)" : "transparent",
                    border: selectedDiagramMode?.id === "mermaid-flowchart" ? "1px solid rgba(59, 130, 246, 0.4)" : "1px solid transparent",
                    borderRadius: 6,
                    cursor: "pointer",
                    color: "var(--text-main)",
                    fontSize: 12.5,
                    textAlign: "left",
                    transition: "background 0.15s",
                  }}
                  onMouseEnter={(e) => (e.currentTarget.style.background = "var(--bg-card)")}
                  onMouseLeave={(e) =>
                    (e.currentTarget.style.background =
                      selectedDiagramMode?.id === "mermaid-flowchart" ? "rgba(59, 130, 246, 0.15)" : "transparent")
                  }
                >
                  <span style={{ fontSize: 16 }}>🔀</span>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontWeight: 600, display: "flex", justifyContent: "space-between" }}>
                      <span>Architecture Flowchart</span>
                      {selectedDiagramMode?.id === "mermaid-flowchart" && (
                        <span style={{ fontSize: 11, color: "#3b82f6" }}>✓ Active</span>
                      )}
                    </div>
                    <div style={{ fontSize: 11, color: "var(--text-muted)" }}>Node branching and logic flows</div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    handleSelectDiagramMode({
                      id: "mermaid-sequence",
                      label: "Mermaid Sequence",
                      icon: "⏱️",
                      color: "#8b5cf6",
                      prompt:
                        "Please draw the interaction flow using Mermaid sequence diagram syntax (sequenceDiagram), showing sequence handshakes and call chains between services.",
                    })
                  }
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                    padding: "8px 10px",
                    background: selectedDiagramMode?.id === "mermaid-sequence" ? "rgba(139, 92, 246, 0.15)" : "transparent",
                    border: selectedDiagramMode?.id === "mermaid-sequence" ? "1px solid rgba(139, 92, 246, 0.4)" : "1px solid transparent",
                    borderRadius: 6,
                    cursor: "pointer",
                    color: "var(--text-main)",
                    fontSize: 12.5,
                    textAlign: "left",
                    transition: "background 0.15s",
                  }}
                  onMouseEnter={(e) => (e.currentTarget.style.background = "var(--bg-card)")}
                  onMouseLeave={(e) =>
                    (e.currentTarget.style.background =
                      selectedDiagramMode?.id === "mermaid-sequence" ? "rgba(139, 92, 246, 0.15)" : "transparent")
                  }
                >
                  <span style={{ fontSize: 16 }}>⏱️</span>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontWeight: 600, display: "flex", justifyContent: "space-between" }}>
                      <span>Sequence Diagram</span>
                      {selectedDiagramMode?.id === "mermaid-sequence" && (
                        <span style={{ fontSize: 11, color: "#8b5cf6" }}>✓ Active</span>
                      )}
                    </div>
                    <div style={{ fontSize: 11, color: "var(--text-muted)" }}>Service handshakes and call chains</div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    handleSelectDiagramMode({
                      id: "mermaid-topology",
                      label: "Mermaid Topology",
                      icon: "🏛️",
                      color: "#06b6d4",
                      prompt:
                        "Please draw the cluster architecture using Mermaid syntax, including subgraph partition boundaries and data flows.",
                    })
                  }
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                    padding: "8px 10px",
                    background: selectedDiagramMode?.id === "mermaid-topology" ? "rgba(6, 182, 212, 0.15)" : "transparent",
                    border: selectedDiagramMode?.id === "mermaid-topology" ? "1px solid rgba(6, 182, 212, 0.4)" : "1px solid transparent",
                    borderRadius: 6,
                    cursor: "pointer",
                    color: "var(--text-main)",
                    fontSize: 12.5,
                    textAlign: "left",
                    transition: "background 0.15s",
                  }}
                  onMouseEnter={(e) => (e.currentTarget.style.background = "var(--bg-card)")}
                  onMouseLeave={(e) =>
                    (e.currentTarget.style.background =
                      selectedDiagramMode?.id === "mermaid-topology" ? "rgba(6, 182, 212, 0.15)" : "transparent")
                  }
                >
                  <span style={{ fontSize: 16 }}>🏛️</span>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontWeight: 600, display: "flex", justifyContent: "space-between" }}>
                      <span>Cluster Topology</span>
                      {selectedDiagramMode?.id === "mermaid-topology" && (
                        <span style={{ fontSize: 11, color: "#06b6d4" }}>✓ Active</span>
                      )}
                    </div>
                    <div style={{ fontSize: 11, color: "var(--text-muted)" }}>Subgraph boundaries and data flows</div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    handleSelectDiagramMode({
                      id: "mermaid-mindmap",
                      label: "Mermaid Mindmap",
                      icon: "🧠",
                      color: "#f59e0b",
                      prompt:
                        "Please break down core concepts, module responsibilities, and technical key points using Mermaid mindmap syntax.",
                    })
                  }
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                    padding: "8px 10px",
                    background: selectedDiagramMode?.id === "mermaid-mindmap" ? "rgba(245, 158, 11, 0.15)" : "transparent",
                    border: selectedDiagramMode?.id === "mermaid-mindmap" ? "1px solid rgba(245, 158, 11, 0.4)" : "1px solid transparent",
                    borderRadius: 6,
                    cursor: "pointer",
                    color: "var(--text-main)",
                    fontSize: 12.5,
                    textAlign: "left",
                    transition: "background 0.15s",
                  }}
                  onMouseEnter={(e) => (e.currentTarget.style.background = "var(--bg-card)")}
                  onMouseLeave={(e) =>
                    (e.currentTarget.style.background =
                      selectedDiagramMode?.id === "mermaid-mindmap" ? "rgba(245, 158, 11, 0.15)" : "transparent")
                  }
                >
                  <span style={{ fontSize: 16 }}>🧠</span>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontWeight: 600, display: "flex", justifyContent: "space-between" }}>
                      <span>Concept Mindmap</span>
                      {selectedDiagramMode?.id === "mermaid-mindmap" && (
                        <span style={{ fontSize: 11, color: "#f59e0b" }}>✓ Active</span>
                      )}
                    </div>
                    <div style={{ fontSize: 11, color: "var(--text-muted)" }}>Hierarchical technical structure</div>
                  </div>
                </button>

                <div style={{ borderTop: "1px solid var(--border-color)", margin: "3px 0" }} />

                <button
                  type="button"
                  onClick={() =>
                    handleInsertMermaid(
                      '```mermaid\nflowchart TD\n  Client["Client"] --> GW["API Gateway"]\n  GW --> S1["Service A"]\n  GW --> S2["Service B"]\n  S1 --> DB[("Database")]\n```\n',
                      true
                    )
                  }
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                    padding: "8px 10px",
                    background: "transparent",
                    border: "none",
                    borderRadius: 6,
                    cursor: "pointer",
                    color: "var(--text-main)",
                    fontSize: 12.5,
                    textAlign: "left",
                    transition: "background 0.15s",
                  }}
                  onMouseEnter={(e) => (e.currentTarget.style.background = "var(--bg-card)")}
                  onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
                >
                  <span style={{ fontSize: 16 }}>📋</span>
                  <div>
                    <div style={{ fontWeight: 600 }}>Insert Raw Code Template</div>
                    <div style={{ fontSize: 11, color: "var(--text-muted)" }}>Paste editable code directly into input</div>
                  </div>
                </button>
              </div>
            )}
          </div>

          {/* 🔖 Preset Prompts (Saved to Local Disk JSON) Button & Menu */}
          <div style={{ position: "relative", flexShrink: 0 }}>
            <button
              type="button"
              onClick={() => {
                setShowPresetPromptsMenu((v) => !v);
                setIsAddingNewPreset(false);
              }}
              title="Useful Prompt Presets (Saved to local disk config/preset-prompts.json)"
              style={{
                width: 30,
                height: 30,
                borderRadius: 6,
                background: showPresetPromptsMenu ? "rgba(2, 132, 199, 0.15)" : "var(--bg-card)",
                border: showPresetPromptsMenu ? "1.5px solid var(--accent, #0284c7)" : "1px solid var(--border-color)",
                color: showPresetPromptsMenu ? "var(--accent, #0284c7)" : "var(--text-muted)",
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                position: "relative",
                transition: "all 0.15s ease",
              }}
              onMouseEnter={(e) => {
                if (!showPresetPromptsMenu) {
                  e.currentTarget.style.borderColor = "var(--accent, #0284c7)";
                  e.currentTarget.style.color = "var(--accent, #0284c7)";
                }
              }}
              onMouseLeave={(e) => {
                if (!showPresetPromptsMenu) {
                  e.currentTarget.style.borderColor = "var(--border-color)";
                  e.currentTarget.style.color = "var(--text-muted)";
                }
              }}
            >
              <Bookmark size={15} color={showPresetPromptsMenu ? "var(--accent, #0284c7)" : "var(--text-muted)"} />
            </button>

            {showPresetPromptsMenu && (
              <div
                ref={presetPromptsMenuRef}
                style={{
                  position: "absolute",
                  bottom: "calc(100% + 8px)",
                  left: 0,
                  zIndex: 1150,
                  background: "var(--bg-secondary)",
                  border: "1px solid var(--border-color)",
                  borderRadius: 12,
                  padding: "10px 12px",
                  boxShadow: "0 14px 32px rgba(0,0,0,0.22)",
                  minWidth: 340,
                  maxWidth: "92vw",
                  display: "flex",
                  flexDirection: "column",
                  gap: 6,
                }}
              >
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", paddingBottom: 6, borderBottom: "1px solid var(--border-color)" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <BookmarkCheck size={14} color="var(--accent, #0284c7)" />
                    <span style={{ fontSize: 12, fontWeight: 700, color: "var(--text-main)" }}>Useful Prompts</span>
                    <span style={{ fontSize: 9.5, color: "var(--text-muted)", background: "rgba(2, 132, 199, 0.1)", padding: "1px 5px", borderRadius: 4 }}>
                      Disk JSON
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      if (isAddingNewPreset) {
                        setIsAddingNewPreset(false);
                        setEditingPresetId(null);
                        setNewPresetTitle("");
                        setNewPresetPrompt("");
                      } else {
                        setEditingPresetId(null);
                        setNewPresetTitle("");
                        setNewPresetPrompt("");
                        setIsAddingNewPreset(true);
                      }
                    }}
                    title={isAddingNewPreset ? "Cancel" : "Add custom prompt preset to local disk"}
                    style={{
                      background: isAddingNewPreset ? "rgba(239, 68, 68, 0.12)" : "rgba(2, 132, 199, 0.12)",
                      border: "none",
                      color: isAddingNewPreset ? "#ef4444" : "var(--accent, #0284c7)",
                      fontSize: 11,
                      fontWeight: 600,
                      cursor: "pointer",
                      padding: "2px 8px",
                      borderRadius: 4,
                      display: "flex",
                      alignItems: "center",
                      gap: 4,
                    }}
                  >
                    {isAddingNewPreset ? <X size={12} /> : <Plus size={12} />}
                    {isAddingNewPreset ? "Cancel" : "Add New"}
                  </button>
                </div>

                {isAddingNewPreset && (
                  <div style={{ display: "flex", flexDirection: "column", gap: 8, padding: 8, background: "var(--bg-card)", borderRadius: 8, border: "1px solid var(--border-color)", marginTop: 4 }}>
                    <div style={{ fontSize: 11, fontWeight: 600, color: "var(--accent, #0284c7)" }}>
                      {editingPresetId ? "✏️ Edit Preset Prompt" : "✨ Create New Preset Prompt"}
                    </div>
                    <input
                      type="text"
                      placeholder="Title (e.g. ⚡ Optimize Query)"
                      value={newPresetTitle}
                      onChange={(e) => setNewPresetTitle(e.target.value)}
                      style={{
                        padding: "6px 8px",
                        fontSize: 12,
                        background: "var(--bg-secondary)",
                        border: "1px solid var(--border-color)",
                        borderRadius: 6,
                        color: "var(--text-main)",
                        outline: "none",
                      }}
                    />
                    <textarea
                      placeholder="Enter preset prompt instructions..."
                      rows={3}
                      value={newPresetPrompt}
                      onChange={(e) => setNewPresetPrompt(e.target.value)}
                      style={{
                        padding: "6px 8px",
                        fontSize: 12,
                        background: "var(--bg-secondary)",
                        border: "1px solid var(--border-color)",
                        borderRadius: 6,
                        color: "var(--text-main)",
                        outline: "none",
                        resize: "vertical",
                      }}
                    />
                    <div style={{ display: "flex", justifyContent: "flex-end", gap: 6 }}>
                      <button
                        type="button"
                        onClick={() => {
                          setIsAddingNewPreset(false);
                          setEditingPresetId(null);
                          setNewPresetTitle("");
                          setNewPresetPrompt("");
                        }}
                        style={{
                          padding: "4px 10px",
                          fontSize: 11.5,
                          background: "transparent",
                          border: "1px solid var(--border-color)",
                          color: "var(--text-muted)",
                          borderRadius: 5,
                          cursor: "pointer",
                        }}
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={handleSaveNewPresetPrompt}
                        style={{
                          padding: "4px 10px",
                          fontSize: 11.5,
                          fontWeight: 600,
                          background: "var(--accent, #0284c7)",
                          border: "none",
                          color: "#ffffff",
                          borderRadius: 5,
                          cursor: "pointer",
                        }}
                      >
                        {editingPresetId ? "Update Preset" : "Save to Disk"}
                      </button>
                    </div>
                  </div>
                )}

                <div style={{ maxHeight: 260, overflowY: "auto", display: "flex", flexDirection: "column", gap: 4, marginTop: 2 }}>
                  {presetPrompts.length === 0 ? (
                    <div style={{ padding: "16px", textAlign: "center", fontSize: 11.5, color: "var(--text-muted)" }}>
                      No preset prompts found. Click "Add New" to create one.
                    </div>
                  ) : (
                    presetPrompts.map((item, idx) => {
                      const isDraggingThis = draggedPresetId === item.id;
                      const isDragOverThis = dragOverPresetId === item.id;

                      return (
                        <div
                          key={item.id}
                          draggable
                          onDragStart={(e) => {
                            setDraggedPresetId(item.id);
                            e.dataTransfer.effectAllowed = "move";
                            e.dataTransfer.setData("text/plain", item.id);
                          }}
                          onDragOver={(e) => {
                            if (!draggedPresetId || draggedPresetId === item.id) return;
                            e.preventDefault();
                            e.dataTransfer.dropEffect = "move";
                            if (dragOverPresetId !== item.id) {
                              setDragOverPresetId(item.id);
                            }
                          }}
                          onDragLeave={() => {
                            if (dragOverPresetId === item.id) {
                              setDragOverPresetId(null);
                            }
                          }}
                          onDrop={(e) => {
                            e.preventDefault();
                            if (!draggedPresetId || draggedPresetId === item.id) {
                              setDraggedPresetId(null);
                              setDragOverPresetId(null);
                              return;
                            }
                            const currentList = [...presetPrompts];
                            const sourceIdx = currentList.findIndex((p) => p.id === draggedPresetId);
                            const targetIdx = currentList.findIndex((p) => p.id === item.id);

                            if (sourceIdx !== -1 && targetIdx !== -1) {
                              const [movedItem] = currentList.splice(sourceIdx, 1);
                              currentList.splice(targetIdx, 0, movedItem);
                              handleReorderPresetPrompts(currentList);
                            }
                            setDraggedPresetId(null);
                            setDragOverPresetId(null);
                          }}
                          onClick={() => handleSelectPresetPrompt(item.prompt)}
                          style={{
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                            padding: "7px 10px",
                            borderRadius: 6,
                            cursor: "pointer",
                            background: isDragOverThis
                              ? "rgba(2, 132, 199, 0.12)"
                              : isDraggingThis
                              ? "var(--bg-secondary)"
                              : "transparent",
                            border: isDragOverThis
                              ? "1px dashed var(--accent, #0284c7)"
                              : "1px solid transparent",
                            opacity: isDraggingThis ? 0.45 : 1,
                            transition: "all 0.15s ease",
                          }}
                          onMouseEnter={(e) => {
                            if (!draggedPresetId) {
                              e.currentTarget.style.background = "var(--bg-card)";
                              e.currentTarget.style.borderColor = "var(--border-color)";
                            }
                          }}
                          onMouseLeave={(e) => {
                            if (!draggedPresetId) {
                              e.currentTarget.style.background = "transparent";
                              e.currentTarget.style.borderColor = "transparent";
                            }
                          }}
                        >
                          <div style={{ display: "flex", alignItems: "flex-start", gap: 7, minWidth: 0, flex: 1, marginRight: 8 }}>
                            <span
                              title="Drag to reorder"
                              style={{
                                cursor: "grab",
                                display: "inline-flex",
                                alignItems: "center",
                                color: "var(--text-muted)",
                                marginTop: 2,
                                opacity: 0.65,
                                flexShrink: 0,
                              }}
                              onMouseEnter={(e) => (e.currentTarget.style.opacity = "1")}
                              onMouseLeave={(e) => (e.currentTarget.style.opacity = "0.65")}
                            >
                              <GripVertical size={13} />
                            </span>
                            <span
                              style={{
                                fontSize: 10.5,
                                fontWeight: 700,
                                color: "var(--accent, #0284c7)",
                                background: "rgba(2, 132, 199, 0.1)",
                                padding: "1px 5px",
                                borderRadius: 4,
                                flexShrink: 0,
                                marginTop: 1,
                                lineHeight: "14px",
                              }}
                            >
                              #{idx + 1}
                            </span>
                            <div style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0, flex: 1 }}>
                              <span style={{ fontSize: 12.5, fontWeight: 600, color: "var(--text-main)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                                {item.title}
                              </span>
                              <span style={{ fontSize: 11, color: "var(--text-muted)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                                {item.prompt.split("\n")[0]}
                              </span>
                            </div>
                          </div>
                          <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
                            <button
                              type="button"
                              onClick={(e) => handleStartEditPresetPrompt(item, e)}
                              title="Edit this preset prompt"
                              style={{
                                background: "none",
                                border: "none",
                                color: "var(--text-muted)",
                                cursor: "pointer",
                                padding: 2,
                                borderRadius: 4,
                                display: "flex",
                                alignItems: "center",
                              }}
                              onMouseEnter={(e) => (e.currentTarget.style.color = "var(--accent, #0284c7)")}
                              onMouseLeave={(e) => (e.currentTarget.style.color = "var(--text-muted)")}
                            >
                              <Edit2 size={12} />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => handleDeletePresetPrompt(item.id, e)}
                              title="Delete this preset from disk"
                              style={{
                                background: "none",
                                border: "none",
                                color: "var(--text-muted)",
                                cursor: "pointer",
                                padding: 2,
                                borderRadius: 4,
                                display: "flex",
                                alignItems: "center",
                              }}
                              onMouseEnter={(e) => (e.currentTarget.style.color = "#ef4444")}
                              onMouseLeave={(e) => (e.currentTarget.style.color = "var(--text-muted)")}
                            >
                              <Trash2 size={12} />
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </div>

          {/* 🎙️ Voice Language Selector (Compact Flag-Only Icon) */}
          <div style={{ display: "flex", alignItems: "center", position: "relative", flexShrink: 0 }}>
            <select
              value={sttLang}
              onChange={(e) => {
                const val = e.target.value as "zh-HK" | "zh-CN" | "en-US";
                setSttLang(val);
                try {
                  localStorage.setItem("minibot_stt_lang", val);
                } catch {}
              }}
              title={`Voice-to-Text Language: ${sttLang === "zh-HK" ? "Cantonese (粵語)" : sttLang === "zh-CN" ? "Mandarin (國語)" : "English (英語)"}`}
              style={{
                height: 30,
                width: 42,
                padding: "0 2px",
                textAlign: "center",
                borderRadius: 6,
                background: "var(--bg-card)",
                border: "1px solid var(--border-color)",
                color: "var(--text-main)",
                fontSize: 12,
                cursor: "pointer",
                outline: "none",
              }}
            >
              <option value="zh-HK" title="Hong Kong Cantonese (粵語)">🇭🇰</option>
              <option value="zh-CN" title="Mandarin (國語)">🇨🇳</option>
              <option value="en-US" title="English (英語)">🇺🇸</option>
            </select>
          </div>

          <div style={{ flex: 1, position: "relative", display: "flex", flexDirection: "column" }}>
            {selectedDiagramMode && (
              <div
                style={{
                  position: "absolute",
                  bottom: "calc(100% + 8px)",
                  left: 0,
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                  padding: "4px 10px",
                  borderRadius: 16,
                  background: "var(--bg-secondary)",
                  border: `1px solid ${selectedDiagramMode.color}`,
                  color: selectedDiagramMode.color,
                  fontSize: 12,
                  fontWeight: 600,
                  boxShadow: "0 2px 8px rgba(0,0,0,0.12)",
                  zIndex: 20,
                  animation: "fadeIn 0.2s ease",
                }}
              >
                <span>{selectedDiagramMode.icon}</span>
                <span>Mode: {selectedDiagramMode.label}</span>
                <span style={{ fontSize: 10, opacity: 0.75 }}>(will attach to your prompt on send)</span>
                <button
                  type="button"
                  onClick={() => setSelectedDiagramMode(null)}
                  title="Remove diagram instruction modifier"
                  style={{
                    background: "none",
                    border: "none",
                    color: "var(--text-muted)",
                    cursor: "pointer",
                    padding: "0 2px",
                    display: "flex",
                    alignItems: "center",
                    fontSize: 14,
                    lineHeight: 1,
                  }}
                  onMouseEnter={(e) => (e.currentTarget.style.color = "#ef4444")}
                  onMouseLeave={(e) => (e.currentTarget.style.color = "var(--text-muted)")}
                >
                  ✕
                </button>
              </div>
            )}
            {/* 🌟 Active Explicit Skill Badge (Selected via "/" slash command) */}
            {selectedSkillBadge && (
              <div
                style={{
                  position: "absolute",
                  bottom: "calc(100% + 8px)",
                  left: selectedDiagramMode ? 260 : 0,
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                  padding: "4px 10px",
                  borderRadius: 16,
                  background: "var(--bg-secondary)",
                  border: "1px solid #10b981",
                  color: "#10b981",
                  fontSize: 12,
                  fontWeight: 600,
                  boxShadow: "0 2px 8px rgba(0,0,0,0.12)",
                  zIndex: 20,
                  animation: "fadeIn 0.2s ease",
                }}
              >
                <Sparkles size={13} color="#10b981" />
                <span>Skill: {selectedSkillBadge.name}</span>
                <span style={{ fontSize: 10, opacity: 0.8, background: "rgba(16, 185, 129, 0.15)", padding: "1px 5px", borderRadius: 4 }}>
                  {(selectedSkillBadge.scope || "global").toUpperCase()}
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedSkillBadge(null)}
                  title="Remove explicit skill modifier"
                  style={{
                    background: "none",
                    border: "none",
                    color: "var(--text-muted)",
                    cursor: "pointer",
                    padding: "0 2px",
                    display: "flex",
                    alignItems: "center",
                    fontSize: 14,
                    lineHeight: 1,
                  }}
                  onMouseEnter={(e) => (e.currentTarget.style.color = "#ef4444")}
                  onMouseLeave={(e) => (e.currentTarget.style.color = "var(--text-muted)")}
                >
                  ✕
                </button>
              </div>
            )}

            {/* 🪄 Slash Command ("/") Dropdown Menu for Skills and MCP Tools */}
            {showSlashMenu && (() => {
              type SlashEntry =
                | { type: "skill"; key: string; item: SkillItem; name: string; desc: string; badge: string; isWorkspace: boolean; score: number }
                | { type: "tool"; key: string; item: ToolItem; name: string; desc: string; badge: string; isWorkspace: boolean; score: number };

              const query = slashFilter.toLowerCase().trim();

              const skillEntries: SlashEntry[] = activeSkillsList
                .map((s) => {
                  if (!query) {
                    return {
                      type: "skill" as const,
                      key: `skill-${s.name}`,
                      item: s,
                      name: s.name,
                      desc: s.description || "",
                      badge: (s.scope || "global").toUpperCase(),
                      isWorkspace: s.scope === "workspace",
                      score: 0,
                    };
                  }
                  const nameLower = s.name.toLowerCase();
                  const descLower = (s.description || "").toLowerCase();
                  const triggersLower = (s.triggers || []).map((t) => t.toLowerCase());

                  let score = -1;
                  if (nameLower === query) score = 100;
                  else if (nameLower.startsWith(query)) score = 80;
                  else if (nameLower.includes(query)) score = 60;
                  else if (triggersLower.some((t) => t.startsWith(query))) score = 40;
                  else if (triggersLower.some((t) => t.includes(query))) score = 30;
                  else if (descLower.includes(query)) score = 10;
                  else if ((query.includes("arch") || query.includes("diagram")) && (nameLower.includes("diagram") || nameLower.includes("arch"))) score = 25;

                  return {
                    type: "skill" as const,
                    key: `skill-${s.name}`,
                    item: s,
                    name: s.name,
                    desc: s.description || "",
                    badge: (s.scope || "global").toUpperCase(),
                    isWorkspace: s.scope === "workspace",
                    score,
                  };
                })
                .filter((e) => e.score >= 0);

              const toolEntries: SlashEntry[] = activeToolsList
                .map((t) => {
                  if (!query) {
                    return {
                      type: "tool" as const,
                      key: `tool-${t.serverName}-${t.name}`,
                      item: t,
                      name: `${t.serverName}/${t.name}`,
                      desc: t.description || "",
                      badge: "MCP TOOL",
                      isWorkspace: false,
                      score: 0,
                    };
                  }
                  const nameLower = t.name.toLowerCase();
                  const serverLower = t.serverName.toLowerCase();
                  const fullLower = `${serverLower}/${nameLower}`;
                  const descLower = (t.description || "").toLowerCase();

                  let score = -1;
                  if (nameLower === query || fullLower === query) score = 90;
                  else if (nameLower.startsWith(query) || fullLower.startsWith(query)) score = 70;
                  else if (nameLower.includes(query) || serverLower.includes(query)) score = 50;
                  else if (descLower.includes(query)) score = 10;

                  return {
                    type: "tool" as const,
                    key: `tool-${t.serverName}-${t.name}`,
                    item: t,
                    name: `${t.serverName}/${t.name}`,
                    desc: t.description || "",
                    badge: "MCP TOOL",
                    isWorkspace: false,
                    score,
                  };
                })
                .filter((e) => e.score >= 0);

              // Sort highest relevance score first, then skills before tools, then alphabetically
              const allEntries: SlashEntry[] = [...skillEntries, ...toolEntries].sort((a, b) => {
                if (b.score !== a.score) return b.score - a.score;
                if (a.type !== b.type) return a.type === "skill" ? -1 : 1;
                return a.name.localeCompare(b.name);
              });

              return (
                <div
                  ref={slashMenuRef}
                  style={{
                    position: "absolute",
                    bottom: "calc(100% + 8px)",
                    left: 0,
                    width: "min(490px, 92vw)",
                    maxHeight: 300,
                    overflowY: "auto",
                    background: "var(--bg-secondary, #1e293b)",
                    border: "1px solid var(--border-color, #334155)",
                    borderRadius: 10,
                    boxShadow: "0 12px 30px rgba(0,0,0,0.4)",
                      No skills or tools matching "<strong>{slashFilter}</strong>"
                    </div>
                  ) : (
                    allEntries.map((entry, idx) => {
                      const isSelected = idx === slashSelectedIndex;
                      return (
                        <div
                          key={entry.key}
                          onClick={() => handleSelectSkillSlash(entry)}
                          onMouseEnter={() => setSlashSelectedIndex(idx)}
                          style={{
                            display: "flex",
                            flexDirection: "column",
                            gap: 2,
                            padding: "8px 12px",
                            borderRadius: 6,
                            background: isSelected ? "rgba(2, 132, 199, 0.15)" : "transparent",
                            border: isSelected ? "1px solid rgba(2, 132, 199, 0.35)" : "1px solid transparent",
                            cursor: "pointer",
                            transition: "all 0.1s ease",
                          }}
                        >
                          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                            <span style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, fontWeight: 700, color: isSelected ? "var(--accent, #0284c7)" : "var(--text-main)" }}>
                              {entry.type === "tool" ? <Wrench size={12} style={{ opacity: 0.8 }} /> : <Sparkles size={12} style={{ opacity: 0.8 }} />}
                              /{entry.name}
                            </span>
                            <span
                              style={{
                                fontSize: 9.5,
                                fontWeight: 700,
                                padding: "1px 5px",
                                borderRadius: 4,
                                background: entry.type === "tool"
                                  ? "rgba(168, 85, 247, 0.15)"
                                  : entry.isWorkspace
                                  ? "rgba(16, 185, 129, 0.15)"
                                  : "rgba(100, 116, 139, 0.15)",
                                color: entry.type === "tool"
                                  ? "#a855f7"
                                  : entry.isWorkspace
                                  ? "#10b981"
                                  : "var(--text-muted)",
                              }}
                            >
                              {entry.badge}
                            </span>
                          </div>
                          {entry.desc && (
                            <div style={{ fontSize: 11, color: "var(--text-muted)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                              {entry.desc}
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              );
            })()}

            {/* 🖼️ Attached Image Chips Preview */}
            {pendingImages.length > 0 && (
              <div
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  gap: 6,
                  padding: "6px 8px",
                  background: "rgba(139, 92, 246, 0.08)",
                  borderRadius: "6px 6px 0 0",
                  borderBottom: "1px dashed rgba(139, 92, 246, 0.25)",
                }}
              >
                {pendingImages.map((img) => (
                  <div
                    key={img.id}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 6,
                      padding: "2px 8px 2px 4px",
                      borderRadius: 6,
                      background: "var(--bg-primary)",
                      border: "1px solid rgba(139, 92, 246, 0.35)",
                      fontSize: 11,
                      color: "var(--text-main)",
                    }}
                  >
                    <img
                      src={img.dataUrl}
                      alt={img.name}
                      style={{ width: 22, height: 22, borderRadius: 4, objectFit: "cover" }}
                    />
                    <span style={{ maxWidth: 140, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontWeight: 600 }}>
                      {img.name}
                    </span>
                    <button
                      type="button"
                      onClick={() => setPendingImages((prev) => prev.filter((p) => p.id !== img.id))}
                      style={{ background: "transparent", border: "none", color: "var(--text-muted)", cursor: "pointer", padding: "1px", display: "flex" }}
                      title="Remove image"
                    >
                      <X size={12} />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <textarea
              ref={chatInputRef}
              rows={1}
              value={inputPrompt}
              onPaste={(e) => {
                const items = e.clipboardData?.items;
                if (items) {
                  for (let i = 0; i < items.length; i++) {
                    const item = items[i];
                    if (item.type.startsWith("image/")) {
                      e.preventDefault();
                      const file = item.getAsFile();
                      if (file) {
                        handleAddImageFile(file);
                      }
                    }
                  }
                }
              }}
              onChange={(e) => {
                const val = e.target.value;
                setInputPrompt(val);
                // Auto-adjust height to content (up to max-height 160px)
                e.target.style.height = "auto";
                e.target.style.height = `${Math.min(e.target.scrollHeight, 160)}px`;
                // Check if user is typing a slash command at the start
                if (val.startsWith("/")) {
                  if (activeSkillsList.length === 0) {
                    fetchSkills(currentWorkspace);
                  }
                  setShowSlashMenu(true);
                  setSlashFilter(val.slice(1));
                  setSlashSelectedIndex(0);
                } else if (showSlashMenu) {
                  setShowSlashMenu(false);
                }
              }}
              onKeyDown={(e) => {
                if (showSlashMenu) {
                  const query = slashFilter.toLowerCase().trim();
                  const skillEntries = activeSkillsList
                    .map((s) => {
                      if (!query) return { type: "skill" as const, item: s, score: 0, name: s.name };
                      const nameLower = s.name.toLowerCase();
                      const descLower = (s.description || "").toLowerCase();
                      const triggersLower = (s.triggers || []).map((t) => t.toLowerCase());

                      let score = -1;
                      if (nameLower === query) score = 100;
                      else if (nameLower.startsWith(query)) score = 80;
                      else if (nameLower.includes(query)) score = 60;
                      else if (triggersLower.some((t) => t.startsWith(query))) score = 40;
                      else if (triggersLower.some((t) => t.includes(query))) score = 30;
                      else if (descLower.includes(query)) score = 10;
                      else if ((query.includes("arch") || query.includes("diagram")) && (nameLower.includes("diagram") || nameLower.includes("arch"))) score = 25;

                      return { type: "skill" as const, item: s, score, name: s.name };
                    })
                    .filter((x) => x.score >= 0);

                  const toolEntries = activeToolsList
                    .map((t) => {
                      if (!query) return { type: "tool" as const, item: t, score: 0, name: `${t.serverName}/${t.name}` };
                      const nameLower = t.name.toLowerCase();
                      const serverLower = t.serverName.toLowerCase();
                      const fullLower = `${serverLower}/${nameLower}`;
                      const descLower = (t.description || "").toLowerCase();

                      let score = -1;
                      if (nameLower === query || fullLower === query) score = 90;
                      else if (nameLower.startsWith(query) || fullLower.startsWith(query)) score = 70;
                      else if (nameLower.includes(query) || serverLower.includes(query)) score = 50;
                      else if (descLower.includes(query)) score = 10;

                      return { type: "tool" as const, item: t, score, name: fullLower };
                    })
                    .filter((x) => x.score >= 0);

                  const allEntries = [...skillEntries, ...toolEntries].sort((a, b) => {
                    if (b.score !== a.score) return b.score - a.score;
                    if (a.type !== b.type) return a.type === "skill" ? -1 : 1;
                    return a.name.localeCompare(b.name);
                  });

                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    setSlashSelectedIndex((prev) => (prev + 1) % Math.max(1, allEntries.length));
                    return;
                  } else if (e.key === "ArrowUp") {
                    e.preventDefault();
                    setSlashSelectedIndex((prev) => (prev - 1 + allEntries.length) % Math.max(1, allEntries.length));
                    return;
                  } else if (e.key === "Enter" || e.key === "Tab") {
                    if (allEntries.length > 0 && allEntries[slashSelectedIndex]) {
                      e.preventDefault();
                      handleSelectSkillSlash(allEntries[slashSelectedIndex]);
                      return;
                    }
                  } else if (e.key === "Escape") {
                    e.preventDefault();
                    setShowSlashMenu(false);
                    return;
                  }
                }

                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  handleSend();
                  if (chatInputRef.current) {
                    chatInputRef.current.style.height = "30px";
                  }
                }
              }}
              placeholder={
                selectedSkillBadge
                  ? `[Skill /${selectedSkillBadge.name} attached] Type your prompt... (Shift+Enter for newline)`
                  : selectedDiagramMode
                  ? `[${selectedDiagramMode.label} mode active] Type your prompt... (Shift+Enter for newline)`
                  : "Ask anything, type \"/\" for skills, or query attached documents... (Shift+Enter for newline)"
              }
              disabled={loading}
              style={{
                width: "100%",
                minHeight: 30,
                maxHeight: 160,
                lineHeight: "18px",
                background: isListening
                  ? "rgba(239, 68, 68, 0.05)"
                  : selectedSkillBadge
                  ? "rgba(16, 185, 129, 0.03)"
                  : selectedDiagramMode
                  ? "rgba(235, 108, 54, 0.03)"
                  : "var(--bg-card)",
                border: isListening
                  ? "1.5px solid #ef4444"
                  : selectedSkillBadge
                  ? "1.5px solid #10b981"
                  : selectedDiagramMode
                  ? `1.5px solid ${selectedDiagramMode.color}`
                  : "1px solid var(--border-color)",
                borderRadius: 6,
                padding: "5px 32px 5px 10px",
                color: "var(--text-main)",
                fontSize: 12.5,
                outline: "none",
                resize: "none",
                overflowY: "auto",
                fontFamily: "inherit",
                transition: "border-color 0.2s, background-color 0.2s",
                boxSizing: "border-box",
              }}
            />
            {/* Quick Paste from Clipboard Action */}
            <button
              type="button"
              onClick={async () => {
                try {
                  const clipText = await navigator.clipboard.readText();
                  if (clipText) {
                    setInputPrompt((prev) => (prev ? prev + "\n" + clipText : clipText));
                    setTimeout(() => chatInputRef.current?.focus(), 50);
                  }
                } catch (err) {
                  console.warn("Clipboard paste failed or denied:", err);
                  chatInputRef.current?.focus();
                }
              }}
              title="Paste from clipboard into input"
              style={{
                position: "absolute",
                right: 6,
                top: "50%",
                transform: "translateY(-50%)",
                background: "transparent",
                border: "none",
                cursor: "pointer",
                padding: "2px",
                borderRadius: 4,
                color: "var(--text-muted)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                transition: "all 0.15s ease",
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.color = "var(--accent)";
                e.currentTarget.style.background = "var(--bg-secondary)";
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.color = "var(--text-muted)";
                e.currentTarget.style.background = "transparent";
              }}
            >
              <ClipboardPaste size={13} />
            </button>
            {sttStatusText && (
              <div
                style={{
                  position: "absolute",
                  bottom: "calc(100% + 8px)",
                  left: 0,
                  fontSize: 12,
                  fontWeight: 600,
                  color: isListening ? "#ef4444" : "var(--accent)",
                  background: isListening ? "rgba(239, 68, 68, 0.12)" : "var(--bg-secondary)",
                  border: isListening ? "1px solid rgba(239, 68, 68, 0.35)" : "1px solid var(--border-color)",
                  borderRadius: 6,
                  padding: "4px 10px",
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  maxWidth: "100%",
                  boxShadow: "0 2px 8px rgba(0,0,0,0.08)",
                  zIndex: 10,
                  pointerEvents: "none",
                  display: "flex",
                  alignItems: "center",
                  gap: 6,
                }}
              >
                {sttStatusText}
              </div>
            )}
          </div>


          {/* 🎙️ Voice-to-Text Microphone Trigger Button (Compact Icon) */}
          <button
            type="button"
            onClick={startVoiceRecognition}
            disabled={loading}
            title={isListening ? "Click to stop voice input (Listening...)" : "Voice Input (Click to speak)"}
            className={isListening ? "voice-recording-pulse" : ""}
            style={{
              width: 30,
              height: 30,
              borderRadius: 6,
              background: isListening ? "#ef4444" : "var(--bg-card)",
              color: isListening ? "#ffffff" : "var(--text-main)",
              border: isListening ? "1px solid #ef4444" : "1px solid var(--border-color)",
              cursor: loading ? "not-allowed" : "pointer",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              transition: "all 0.2s ease",
              flexShrink: 0,
            }}
          >
            {isListening ? <MicOff size={13} /> : <Mic size={13} />}
          </button>

          {/* 🚀 / ⏹️ Dynamic Send or Stop Button (Same Icon Position) */}
          {loading ? (
            <button
              type="button"
              onClick={handleStopSend}
              title="Stop sending / Cancel LLM response"
              style={{
                height: 30,
                padding: "0 10px",
                borderRadius: 6,
                background: "linear-gradient(135deg, #ef4444, #dc2626)",
                color: "#ffffff",
                border: "1px solid #b91c1c",
                cursor: "pointer",
                display: "inline-flex",
                alignItems: "center",
                gap: 5,
                fontSize: 12,
                fontWeight: 700,
                boxShadow: "0 2px 8px rgba(239, 68, 68, 0.45)",
                transition: "all 0.15s ease",
                flexShrink: 0,
                zIndex: 10,
                animation: "pulse 1.8s infinite",
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.background = "#b91c1c";
                e.currentTarget.style.transform = "scale(1.02)";
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.background = "linear-gradient(135deg, #ef4444, #dc2626)";
                e.currentTarget.style.transform = "none";
              }}
            >
              <Square size={11} fill="#ffffff" />
              <span>Stop</span>
            </button>
          ) : (
            <button
              onClick={() => handleSend()}
              disabled={!inputPrompt.trim() && pendingImages.length === 0}
              title={isFlashingComplete ? "Output Ready! (Enter to send next)" : "Send message (Enter)"}
              className={isFlashingComplete ? "complete-flash-btn" : ""}
              style={{
                width: 32,
                height: 30,
                borderRadius: 6,
                background: isFlashingComplete
                  ? "#10b981"
                  : (!inputPrompt.trim() && pendingImages.length === 0)
                  ? "#94a3b8"
                  : "#1f6feb",
                color: "#ffffff",
                border: isFlashingComplete ? "1.5px solid #059669" : "none",
                cursor: (!inputPrompt.trim() && pendingImages.length === 0) ? "not-allowed" : "pointer",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                boxShadow: isFlashingComplete
                  ? "0 0 14px rgba(16, 185, 129, 0.6)"
                  : !inputPrompt.trim()
                  ? "none"
                  : "0 2px 4px rgba(31, 111, 235, 0.25)",
                transition: "background 0.25s, box-shadow 0.25s, border 0.25s",
                flexShrink: 0,
              }}
            >
              {isFlashingComplete ? <Check size={14} strokeWidth={2.5} /> : <Send size={13} />}
            </button>
          )}

          {/* ⬆️ Upper Arrow Button: Step / Jump up to previous conversation turn */}
          <button
            type="button"
            className="nav-turn-btn"
            onClick={() => navigateTurn("up")}
            title="Jump to previous turn (click repeatedly to step up)"
            style={{
              width: 30,
              height: 30,
              borderRadius: 6,
              background: "var(--bg-card)",
              border: "1px solid var(--border-color)",
              color: "var(--text-main)",
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              flexShrink: 0,
              transition: "all 0.15s ease",
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.borderColor = "var(--accent)";
              e.currentTarget.style.color = "var(--accent)";
              e.currentTarget.style.background = "var(--bg-secondary)";
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.borderColor = "var(--border-color)";
              e.currentTarget.style.color = "var(--text-main)";
              e.currentTarget.style.background = "var(--bg-card)";
            }}
          >
            <ArrowUp size={13} />
          </button>

          {/* ⬇️ Down Arrow Button: Step / Jump down to next turn or bottom */}
          <button
            type="button"
            className="nav-turn-btn"
            onClick={() => navigateTurn("down")}
            title="Jump to next turn / bottom (click repeatedly to step down)"
            style={{
              width: 30,
              height: 30,
              borderRadius: 6,
              background: "var(--bg-card)",
              border: "1px solid var(--border-color)",
              color: "var(--text-main)",
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              flexShrink: 0,
              transition: "all 0.15s ease",
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.borderColor = "var(--accent)";
              e.currentTarget.style.color = "var(--accent)";
              e.currentTarget.style.background = "var(--bg-secondary)";
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.borderColor = "var(--border-color)";
              e.currentTarget.style.color = "var(--text-main)";
              e.currentTarget.style.background = "var(--bg-card)";
            }}
          >
            <ArrowDown size={13} />
          </button>
          </div>
        </div>
      </div>

      </div>

      {/* Configuration Modal */}
      {showConfig && config && (
        <div
          style={{
            position: "fixed",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            background: "rgba(0,0,0,0.5)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 1000,
          }}
        >
          <div
            style={{
              width: "min(1020px, 94vw)",
              height: "min(720px, 86vh)",
              maxHeight: "min(720px, 86vh)",
              minHeight: "min(600px, 80vh)",
              background: "var(--bg-secondary)",
              border: "1px solid var(--border-color)",
              borderRadius: 14,
              display: "flex",
              flexDirection: "column",
              boxShadow: "0 25px 50px -12px rgba(0, 0, 0, 0.28)",
              overflow: "hidden",
            }}
          >
            {/* Modal Header */}
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", borderBottom: "1px solid var(--border-color)", padding: "16px 24px 14px" }}>
              <div>
                <h3 style={{ fontSize: 17, fontWeight: 700, color: "var(--text-main)", margin: 0 }}>Configuration & AI Skills</h3>
                <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 2 }}>
                  Fine-tune Model parameters, system behavior, SVG palettes, and agent skill protocols.
                </div>
              </div>
              <button
                onClick={() => setShowConfig(false)}
                style={{
                  background: "transparent",
                  border: "none",
                  fontSize: 20,
                  color: "var(--text-muted)",
                  cursor: "pointer",
                }}
              >
                ✕
              </button>
            </div>

            {/* Navigation Tabs Bar */}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 4,
                padding: "0 28px",
                background: "var(--bg-card)",
                borderBottom: "1px solid var(--border-color)",
                userSelect: "none",
                overflowX: "auto",
              }}
            >
              {[
                { id: "model", label: "Model & Parameters", icon: Cpu },
                { id: "system_prompt", label: "System Prompt", icon: Brain },
                { id: "svg_palette", label: "SVG & Color Palette", icon: Palette },
                { id: "ai_skills", label: "AI Skills & Protocols", icon: Sparkles },
                { id: "agents_rules", label: "Multi-Agent (AGENTS.md)", icon: Bot },
              ].map((t) => {
                const IconComp = t.icon;
                const isActive = configActiveTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setConfigActiveTab(t.id as any)}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 7,
                      padding: "12px 16px",
                      fontSize: 13,
                      fontWeight: isActive ? 700 : 500,
                      color: isActive ? "var(--accent, #0284c7)" : "var(--text-muted)",
                      background: "transparent",
                      border: "none",
                      borderBottom: isActive ? "2px solid var(--accent, #0284c7)" : "2px solid transparent",
                      cursor: "pointer",
                      transition: "all 0.15s ease",
                      whiteSpace: "nowrap",
                    }}
                  >
                    <IconComp size={15} color={isActive ? "var(--accent, #0284c7)" : "currentColor"} />
                    <span>{t.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Scrollable Tab Content Body */}
            <div
              style={{
                flex: 1,
                overflowY: "auto",
                padding: "24px 28px",
                display: "flex",
                flexDirection: "column",
                gap: 16,
              }}
            >
              {/* TAB 1: Model & Parameters */}
              {configActiveTab === "model" && (
                <div style={{ display: "flex", flexDirection: "column", gap: 16, maxWidth: 880 }}>
                  
                  {/* Model Profiles Management Header Bar */}
                  <div
                    style={{
                      background: "rgba(2, 132, 199, 0.08)",
                      border: "1px solid rgba(2, 132, 199, 0.25)",
                      borderRadius: 10,
                      padding: "12px 16px",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 12,
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                      <div
                        style={{
                          width: 32,
                          height: 32,
                          borderRadius: 8,
                          background: "var(--accent, #0284c7)",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          color: "#ffffff",
                        }}
                      >
                        <Cpu size={18} />
                      </div>
                      <div>
                        <div style={{ fontSize: 13, fontWeight: 700, color: "var(--text-main)" }}>
                          Active Model: {config?.models?.find((m) => m.id === config?.activeModelId)?.name || config?.llm.model}
                        </div>
                        <div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
                          {(config?.models || []).length} Model Profiles Configured (Gemini, MiniMax, OpenAI, DeepSeek, Ollama)
                        </div>
                      </div>
                    </div>

                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <select
                        value={config.activeModelId || ""}
                        onChange={(e) => {
                          const selectedId = e.target.value;
                          const found = (config.models || []).find((m) => m.id === selectedId);
                          if (found) {
                            setConfig({
                              ...config,
                              activeModelId: selectedId,
                              llm: {
                                baseUrl: found.baseUrl,
                                apiKey: found.apiKey,
                                model: found.model,
                                temperature: found.temperature,
                                maxTokens: found.maxTokens ?? config.llm.maxTokens,
                              },
                            });
                          }
                        }}
                        style={{
                          padding: "6px 10px",
                          borderRadius: 6,
                          background: "var(--bg-card)",
                          border: "1px solid var(--border-color)",
                          color: "var(--text-main)",
                          fontSize: 12,
                          fontWeight: 600,
                        }}
                      >
                        {(config.models || []).map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.name} ({m.model})
                          </option>
                        ))}
                      </select>

                      <button
                        type="button"
                        onClick={() => setShowModelSelectorModal(true)}
                        style={{
                          padding: "6px 12px",
                          borderRadius: 6,
                          background: "linear-gradient(135deg, var(--accent, #0284c7), #0369a1)",
                          color: "#ffffff",
                          border: "none",
                          fontSize: 12,
                          fontWeight: 700,
                          cursor: "pointer",
                          whiteSpace: "nowrap",
                        }}
                      >
                        Manage All Models ⚙️
                      </button>
                    </div>
                  </div>

                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
                    <div>
                      <label style={{ fontSize: 12, fontWeight: 600, color: "var(--text-muted)", display: "block", marginBottom: 6 }}>
                        LLM Base URL
                      </label>
                      <input
                        type="text"
                        value={config.llm.baseUrl}
                        onChange={(e) =>
                          setConfig({ ...config, llm: { ...config.llm, baseUrl: e.target.value } })
                        }
                        style={{
                          width: "100%",
                          background: "var(--bg-card)",
                          border: "1px solid var(--border-color)",
                          padding: "9px 12px",
                          borderRadius: 6,
                          color: "var(--text-main)",
                          fontSize: 13,
                        }}
                      />
                    </div>

                    <div>
                      <label style={{ fontSize: 12, fontWeight: 600, color: "var(--text-muted)", display: "block", marginBottom: 6 }}>
                        LLM Model Name
                      </label>
                      <input
                        type="text"
                        value={config.llm.model}
                        onChange={(e) =>
                          setConfig({ ...config, llm: { ...config.llm, model: e.target.value } })
                        }
                        style={{
                          width: "100%",
                          background: "var(--bg-card)",
                          border: "1px solid var(--border-color)",
                          padding: "9px 12px",
                          borderRadius: 6,
                          color: "var(--text-main)",
                          fontSize: 13,
                        }}
                      />
                    </div>
                  </div>

                  {/* API Key Input with Eye Toggle */}
                  <div>
                    <label style={{ fontSize: 12, fontWeight: 600, color: "var(--text-muted)", display: "block", marginBottom: 6 }}>
                      API Key (MiniMax / LLM Secret)
                    </label>
                    <div style={{ position: "relative", display: "flex", alignItems: "center" }}>
                      <input
                        type={showApiKey ? "text" : "password"}
                        value={config.llm.apiKey || ""}
                        onChange={(e) =>
                          setConfig({ ...config, llm: { ...config.llm, apiKey: e.target.value } })
                        }
                        placeholder="sk-cp-..."
                        style={{
                          width: "100%",
                          background: "var(--bg-card)",
                          border: "1px solid var(--border-color)",
                          padding: "9px 40px 9px 12px",
                          borderRadius: 6,
                          color: "var(--text-main)",
                          fontSize: 13,
                          fontFamily: showApiKey ? "ui-monospace, monospace" : "inherit",
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => setShowApiKey((prev) => !prev)}
                        title={showApiKey ? "Hide API Key" : "Show API Key"}
                        style={{
                          position: "absolute",
                          right: 8,
                          background: "transparent",
                          border: "none",
                          cursor: "pointer",
                          color: "var(--text-muted)",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          padding: 4,
                          borderRadius: 4,
                        }}
                      >
                        {showApiKey ? <EyeOff size={16} color="var(--accent)" /> : <Eye size={16} />}
                      </button>
                    </div>
                  </div>

                  {/* 🎙️ MiniMax Voice API Key Configuration */}
                  <div style={{ background: "rgba(16, 185, 129, 0.05)", padding: "12px 14px", borderRadius: 8, border: "1px solid rgba(16, 185, 129, 0.25)" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                      <label style={{ fontSize: 12, fontWeight: 700, color: "#10b981", display: "flex", alignItems: "center", gap: 5 }}>
                        <Volume2 size={14} color="#10b981" /> MiniMax Voice API Key (TTS Dedicated Key)
                      </label>
                      <span style={{ fontSize: 10.5, color: "var(--text-muted)" }}>
                        Leave blank to inherit LLM main API Key
                      </span>
                    </div>
                    <div style={{ position: "relative", display: "flex", alignItems: "center" }}>
                      <input
                        type={showVoiceApiKey ? "text" : "password"}
                        value={config.voice?.apiKey || ""}
                        onChange={(e) =>
                          setConfig({
                            ...config,
                            voice: {
                              baseUrl: config.voice?.baseUrl || "https://api.minimaxi.com/v1",
                              apiKey: e.target.value,
                              model: config.voice?.model || "speech-2.8-hd",
                              voiceId: config.voice?.voiceId || "Cantonese_CuteGirl",
                              speed: config.voice?.speed ?? 1.0,
                              enabled: config.voice?.enabled ?? true,
                            },
                          })
                        }
                        placeholder="Leave blank to inherit LLM API Key (e.g. sk-cp-...)"
                        style={{
                          width: "100%",
                          background: "var(--bg-card)",
                          border: "1px solid var(--border-color)",
                          padding: "9px 40px 9px 12px",
                          borderRadius: 6,
                          color: "var(--text-main)",
                          fontSize: 13,
                          fontFamily: showVoiceApiKey ? "ui-monospace, monospace" : "inherit",
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => setShowVoiceApiKey((prev) => !prev)}
                        title={showVoiceApiKey ? "Hide Voice API Key" : "Show Voice API Key"}
                        style={{
                          position: "absolute",
                          right: 8,
                          background: "transparent",
                          border: "none",
                          cursor: "pointer",
                          color: "var(--text-muted)",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          padding: 4,
                          borderRadius: 4,
                        }}
                      >
                        {showVoiceApiKey ? <EyeOff size={16} color="#10b981" /> : <Eye size={16} />}
                      </button>
                    </div>
                  </div>

                  {/* Loop Execution & Model Parameters */}
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 12, background: "var(--bg-primary)", padding: "12px 14px", borderRadius: 8, border: "1px solid var(--border-color)" }}>
                    <div>
                      <label style={{ fontSize: 11.5, fontWeight: 700, color: "var(--accent)", display: "flex", alignItems: "center", gap: 4, marginBottom: 4 }}>
                        <Activity size={13} /> Max Loop Steps
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={100}
                        value={config.maxLoopIterations ?? 50}
                        onChange={(e) =>
                          setConfig({
                            ...config,
                            maxLoopIterations: Math.min(100, Math.max(1, parseInt(e.target.value, 10) || 50)),
                          })
                        }
                        style={{
                          width: "100%",
                          background: "var(--bg-card)",
                          border: "1px solid var(--border-color)",
                          padding: "7px 10px",
                          borderRadius: 6,
                          color: "var(--text-main)",
                          fontSize: 13,
                          fontWeight: 600,
                        }}
                      />
                      <div style={{ fontSize: 10.5, color: "var(--text-muted)", marginTop: 4 }}>
                        Guardrail limit (default: 50, max: 100).
                      </div>
                    </div>

                    <div>
                      <label style={{ fontSize: 11.5, fontWeight: 700, color: "var(--text-main)", display: "flex", alignItems: "center", gap: 4, marginBottom: 4 }}>
                        <Sparkles size={13} color="#a855f7" /> Temperature
                      </label>
                      <input
                        type="number"
                        step="0.05"
                        min={0}
                        max={2}
                        value={config.llm.temperature ?? 0.7}
                        onChange={(e) =>
                          setConfig({
                            ...config,
                            llm: { ...config.llm, temperature: parseFloat(e.target.value) || 0 },
                          })
                        }
                        style={{
                          width: "100%",
                          background: "var(--bg-card)",
                          border: "1px solid var(--border-color)",
                          padding: "7px 10px",
                          borderRadius: 6,
                          color: "var(--text-main)",
                          fontSize: 13,
                          fontWeight: 600,
                        }}
                      />
                      <div style={{ fontSize: 10.5, color: "var(--text-muted)", marginTop: 4 }}>
                        Creativity (0 = deterministic, 1 = creative).
                      </div>
                    </div>

                    <div>
                      <label style={{ fontSize: 11.5, fontWeight: 700, color: "var(--text-main)", display: "flex", alignItems: "center", gap: 4, marginBottom: 4 }}>
                        <Cpu size={13} color="#10b981" /> Max Tokens
                      </label>
                      <input
                        type="number"
                        step="512"
                        min={512}
                        max={65536}
                        value={config.llm.maxTokens ?? 4096}
                        onChange={(e) =>
                          setConfig({
                            ...config,
                            llm: { ...config.llm, maxTokens: parseInt(e.target.value, 10) || 4096 },
                          })
                        }
                        style={{
                          width: "100%",
                          background: "var(--bg-card)",
                          border: "1px solid var(--border-color)",
                          padding: "7px 10px",
                          borderRadius: 6,
                          color: "var(--text-main)",
                          fontSize: 13,
                          fontWeight: 600,
                        }}
                      />
                      <div style={{ fontSize: 10.5, color: "var(--text-muted)", marginTop: 4 }}>
                        Completion token limit per call.
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 2: System Prompt */}
              {configActiveTab === "system_prompt" && (
                <div style={{ display: "flex", flexDirection: "column", gap: 12, maxWidth: 1060 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <label style={{ fontSize: 13, fontWeight: 700, color: "var(--text-main)", display: "flex", alignItems: "center", gap: 6 }}>
                      <Brain size={16} color="var(--accent, #0284c7)" /> Base System Prompt
                    </label>
                    <span style={{ fontSize: 11, color: "var(--text-muted)" }}>
                      High-level identity, autonomous reasoning boundaries & core assistant persona
                    </span>
                  </div>
                  <textarea
                    rows={12}
                    value={config.prompts.systemPrompt}
                    onChange={(e) =>
                      setConfig({
                        ...config,
                        prompts: { ...config.prompts, systemPrompt: e.target.value },
                      })
                    }
                    placeholder="Enter base system persona and behavior instructions..."
                    style={{
                      width: "100%",
                      background: "var(--bg-card)",
                      border: "1px solid var(--border-color)",
                      padding: 14,
                      borderRadius: 8,
                      color: "var(--text-main)",
                      fontSize: 13,
                      lineHeight: 1.6,
                      resize: "vertical",
                      minHeight: 240,
                    }}
                  />
                  <div style={{ fontSize: 11.5, color: "var(--text-muted)", background: "rgba(2, 132, 199, 0.04)", padding: "10px 14px", borderRadius: 6, border: "1px solid rgba(2, 132, 199, 0.15)" }}>
                    💡 <strong>Tip:</strong> The System Prompt defines the AI's foundational role and tool inspection protocol. Workflow guidelines and diagram styling are modularly defined in the subsequent tabs.
                  </div>
                </div>
              )}

              {/* TAB 3: SVG & Color Palette */}
              {configActiveTab === "svg_palette" && (
                <div style={{ display: "flex", flexDirection: "column", gap: 14, maxWidth: 1060 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <div>
                      <label style={{ fontSize: 13, fontWeight: 700, color: "#0284c7", display: "flex", alignItems: "center", gap: 6 }}>
                        <Palette size={16} color="#0284c7" /> SVG Generation & Color System Prompt
                      </label>
                      <div style={{ fontSize: 11.5, color: "var(--text-muted)", marginTop: 2 }}>
                        Controls diagram themes, color palettes, XML entities escaping, and viewBox geometry standards.
                      </div>
                    </div>
                  </div>

                  {/* 5 Quick Palette Preset Chips */}
                  <div style={{ background: "var(--bg-primary)", padding: "10px 14px", borderRadius: 8, border: "1px solid var(--border-color)", display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <span style={{ fontSize: 11, fontWeight: 700, color: "var(--text-main)" }}>Select Palette Preset:</span>
                    
                    {/* 1. Clean Light (Default) */}
                    <button
                      type="button"
                      onClick={() => {
                        const modernCleanPreset = `### Standalone Editorial SVG Generation & Color System Guidelines:
1. Palette & Theming (Clean Light Minimalist - DEFAULT):
   - Canvas Background: Pure White #ffffff or Soft Off-White #f8fafc with subtle border stroke="#e2e8f0"
   - Primary Accents: Royal Ocean Blue #2563eb, Forest Emerald #059669, Vivid Violet #7c3aed, Amber Bronze #d97706, Ruby Crimson #e11d48
   - Neutral Card Containers: #f8fafc (cards), #f1f5f9 (active highlights), #ffffff (inner sub-cards), #e2e8f0 (card borders)
   - Typography: Title #0f172a (dark navy), Body #334155 (slate), Subtitle/Labels #64748b, Muted Badges #94a3b8
2. Quality Protocols:
   - Always escape XML entities in text nodes: use &amp; instead of & (e.g., lasers &amp; fiber).
   - Explicit viewBox with ample height padding (+60px to 80px) to prevent bottom cutoff.
   - Output format: Wrap raw SVG in \`\`\`xml or \`\`\`svg code blocks without markdown wrapping.`;
                        setConfig({
                          ...config,
                          prompts: { ...config.prompts, svgPrompt: modernCleanPreset },
                        });
                      }}
                      style={{
                        fontSize: 11,
                        padding: "4px 10px",
                        borderRadius: 5,
                        background: "#ffffff",
                        color: "#2563eb",
                        border: "1px solid #93c5fd",
                        cursor: "pointer",
                        fontWeight: 700,
                        boxShadow: "0 1px 2px rgba(37,99,235,0.1)",
                      }}
                    >
                      ☀️ Clean Light (Default)
                    </button>

                    {/* 2. Warm Editorial Paper */}
                    <button
                      type="button"
                      onClick={() => {
                        const warmPaperPreset = `### Standalone Editorial SVG Generation & Color System Guidelines:
1. Palette & Theming (Warm Editorial Paper & Cream):
   - Canvas Background: Warm Cream Ivory #fcfbf7 with earthy border stroke="#e7dec8"
   - Primary Accents: Terracotta Red #c2410c, Olive Botanical #4d7c0f, Warm Amber Gold #b45309, Indigo Slate #4338ca, Deep Teal #0f766e
   - Neutral Card Containers: #f6f1e5 (cards), #ede4d1 (active highlights), #ffffff (inner sub-cards), #dcd1ba (card borders)
   - Typography: Title #292524 (warm charcoal), Body #44403c (warm slate), Subtitle/Labels #78716c, Muted Badges #a8a29e
2. Quality Protocols:
   - Always escape XML entities in text nodes: use &amp; instead of & (e.g., lasers &amp; fiber).
   - Explicit viewBox with ample height padding (+60px to 80px) to prevent bottom cutoff.
   - Output format: Wrap raw SVG in \`\`\`xml or \`\`\`svg code blocks without markdown wrapping.`;
                        setConfig({
                          ...config,
                          prompts: { ...config.prompts, svgPrompt: warmPaperPreset },
                        });
                      }}
                      style={{
                        fontSize: 11,
                        padding: "4px 10px",
                        borderRadius: 5,
                        background: "#fcfbf7",
                        color: "#b45309",
                        border: "1px solid #e7dec8",
                        cursor: "pointer",
                        fontWeight: 600,
                      }}
                    >
                      📜 Warm Editorial
                    </button>

                    {/* 3. Corporate Navy Professional */}
                    <button
                      type="button"
                      onClick={() => {
                        const corporateNavyPreset = `### Standalone Editorial SVG Generation & Color System Guidelines:
1. Palette & Theming (Corporate Navy & Soft Ice Blue):
   - Canvas Background: Crisp White #ffffff with subtle tech grid border stroke="#cbd5e1"
   - Primary Accents: Executive Deep Navy #1e3a8a, Cyan Highlight #0284c7, Soft Sage #10b981, Cobalt Accent #3b82f6, Burgundy #9f1239
   - Neutral Card Containers: #f0f9ff (ice blue cards), #e0f2fe (active highlight cards), #ffffff (inner modules), #bfdbfe (accent borders)
   - Typography: Title #0c4a6e, Body #1e293b, Subtitle/Labels #475569, Muted Badges #64748b
2. Quality Protocols:
   - Always escape XML entities in text nodes: use &amp; instead of & (e.g., lasers &amp; fiber).
   - Explicit viewBox with ample height padding (+60px to 80px) to prevent bottom cutoff.
   - Output format: Wrap raw SVG in \`\`\`xml or \`\`\`svg code blocks without markdown wrapping.`;
                        setConfig({
                          ...config,
                          prompts: { ...config.prompts, svgPrompt: corporateNavyPreset },
                        });
                      }}
                      style={{
                        fontSize: 11,
                        padding: "4px 10px",
                        borderRadius: 5,
                        background: "#f0f9ff",
                        color: "#0284c7",
                        border: "1px solid #bae6fd",
                        cursor: "pointer",
                        fontWeight: 600,
                      }}
                    >
                      🏛️ Corporate Navy
                    </button>

                    {/* 4. Sleek Dark Slate */}
                    <button
                      type="button"
                      onClick={() => {
                        const darkSlatePreset = `### Standalone Editorial SVG Generation & Color System Guidelines:
1. Palette & Theming (Sleek Dark Slate Executive):
   - Canvas Background: Deep Tech #0b0f19 or #0f172a with subtle border stroke="#1e293b"
   - Primary Accents: Electric Blue #38bdf8, Emerald Green #34d399, Vivid Purple #a855f7, Warm Amber #fbbf24, Rose Crimson #f43f5e
   - Neutral Card Containers: #1e293b (cards), #0c1f2e (active highlights), #111827 (sidebars)
   - Typography: Title #ffffff, Body #cbd5e1, Subtitle/Labels #94a3b8, Muted Badges #64748b
2. Quality Protocols:
   - Always escape XML entities in text nodes: use &amp; instead of & (e.g., lasers &amp; fiber).
   - Explicit viewBox with ample height padding (+60px to 80px) to prevent bottom cutoff.
   - Output format: Wrap raw SVG in \`\`\`xml or \`\`\`svg code blocks without markdown wrapping.`;
                        setConfig({
                          ...config,
                          prompts: { ...config.prompts, svgPrompt: darkSlatePreset },
                        });
                      }}
                      style={{
                        fontSize: 11,
                        padding: "4px 10px",
                        borderRadius: 5,
                        background: "#0f172a",
                        color: "#38bdf8",
                        border: "1px solid #1e293b",
                        cursor: "pointer",
                        fontWeight: 600,
                      }}
                    >
                      🌙 Dark Slate
                    </button>

                    {/* 5. Cyber Neon */}
                    <button
                      type="button"
                      onClick={() => {
                        const cyberNeonPreset = `### Standalone Editorial SVG Generation & Color System Guidelines:
1. Palette & Theming (Cyberpunk Neon High-Contrast):
   - Canvas Background: Midnight Black #05070f with luminous border stroke="#3b82f6"
   - Primary Accents: Neon Cyan #00f0ff, Matrix Green #00ff88, Cyber Magenta #ff007f, Neon Yellow #ffe600, Solar Orange #ff6600
   - Neutral Card Containers: #0d1326 (cards), #141f3d (active highlights), #1c2b52 (glow containers)
   - Typography: Title #00f0ff, Body #e2e8f0, Subtitle/Labels #94a3b8, Glowing Highlights #ff007f
2. Quality Protocols:
   - Always escape XML entities in text nodes: use &amp; instead of & (e.g., lasers &amp; fiber).
   - Explicit viewBox with ample height padding (+60px to 80px) to prevent bottom cutoff.
   - Output format: Wrap raw SVG in \`\`\`xml or \`\`\`svg code blocks without markdown wrapping.`;
                        setConfig({
                          ...config,
                          prompts: { ...config.prompts, svgPrompt: cyberNeonPreset },
                        });
                      }}
                      style={{
                        fontSize: 11,
                        padding: "4px 10px",
                        borderRadius: 5,
                        background: "#05070f",
                        color: "#00f0ff",
                        border: "1px solid #00f0ff",
                        cursor: "pointer",
                        fontWeight: 600,
                      }}
                    >
                      ⚡ Cyber Neon
                    </button>
                  </div>

                  <textarea
                    rows={12}
                    value={config.prompts.svgPrompt || ""}
                    onChange={(e) =>
                      setConfig({
                        ...config,
                        prompts: { ...config.prompts, svgPrompt: e.target.value },
                      })
                    }
                    placeholder="Specify SVG palette rules (e.g. background hex, accent colors, node borders, XML escaping)..."
                    style={{
                      width: "100%",
                      background: "var(--bg-card)",
                      border: "1px solid var(--border-color)",
                      padding: 14,
                      borderRadius: 8,
                      color: "var(--text-main)",
                      fontFamily: "ui-monospace, monospace",
                      fontSize: 12.5,
                      lineHeight: 1.6,
                      resize: "vertical",
                      minHeight: 260,
                    }}
                  />
                </div>
              )}

              {/* TAB 4: AI Skills & Protocols */}
              {configActiveTab === "ai_skills" && (
                <div style={{ display: "flex", flexDirection: "column", gap: 14, maxWidth: 1060 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <div>
                      <label style={{ fontSize: 13, fontWeight: 700, color: "var(--accent, #0284c7)", display: "flex", alignItems: "center", gap: 6 }}>
                        <Sparkles size={16} /> AI Skills & Protocols Prompt
                      </label>
                      <div style={{ fontSize: 11.5, color: "var(--text-muted)", marginTop: 2 }}>
                        Autonomous tool discovery, document processing rules, and architectural standards
                      </div>
                    </div>
                  </div>

                  <textarea
                    rows={12}
                    value={config.prompts.skillsPrompt}
                    onChange={(e) =>
                      setConfig({
                        ...config,
                        prompts: { ...config.prompts, skillsPrompt: e.target.value },
                      })
                    }
                    placeholder="Enter skills and reasoning protocols..."
                    style={{
                      width: "100%",
                      background: "var(--bg-card)",
                      border: "1px solid var(--border-color)",
                      padding: 14,
                      borderRadius: 8,
                      color: "var(--text-main)",
                      fontFamily: "ui-monospace, monospace",
                      fontSize: 12.5,
                      lineHeight: 1.6,
                      resize: "vertical",
                      minHeight: 240,
                    }}
                  />

                  {/* MCP & Skill Hub Shortcut Box */}
                  <div style={{ border: "1px solid var(--border-color)", background: "var(--bg-primary)", borderRadius: 10, padding: 16, display: "flex", flexDirection: "column", gap: 12 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                      <div style={{ width: 34, height: 34, borderRadius: 8, background: "rgba(2, 132, 199, 0.15)", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--accent, #0284c7)" }}>
                        <Wrench size={18} />
                      </div>
                      <div>
                        <div style={{ fontSize: 13.5, fontWeight: 700, color: "var(--text-main)" }}>
                          Agentic Tools & Skills Hub
                        </div>
                        <div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
                          Unified Manager for MCP Servers & AI Workflows
                        </div>
                      </div>
                    </div>

                    <p style={{ fontSize: 12, color: "var(--text-muted)", lineHeight: 1.5, margin: 0 }}>
                      MCP Server registration and Skills management are centrally consolidated in the <strong>Agentic Tools & Skills Hub</strong>.
                    </p>

                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", background: "var(--bg-card)", padding: "10px 14px", borderRadius: 8, border: "1px solid var(--border-color)" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                        <CheckCircle2 size={16} color="#10b981" />
                        <span style={{ fontSize: 12.5, fontWeight: 600, color: "var(--text-main)" }}>
                          {activeToolsList.length} Active Tools Mounted
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setShowConfig(false);
                          setShowToolHubModal(true);
                        }}
                        style={{
                          padding: "7px 16px",
                          borderRadius: 6,
                          border: "none",
                          background: "linear-gradient(135deg, var(--accent, #0284c7), #0369a1)",
                          color: "#ffffff",
                          fontSize: 12,
                          fontWeight: 700,
                          cursor: "pointer",
                          boxShadow: "0 2px 4px rgba(2, 132, 199, 0.25)",
                        }}
                      >
                        Open Tool Hub →
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 5: Multi-Agent (AGENTS.md) */}
              {configActiveTab === "agents_rules" && (
                <div style={{ display: "flex", flexDirection: "column", gap: 14, maxWidth: 1060 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <div>
                      <label style={{ fontSize: 13, fontWeight: 700, color: "#8b5cf6", display: "flex", alignItems: "center", gap: 6 }}>
                        <Bot size={16} color="#8b5cf6" /> Multi-Agent Orchestration Rules (AGENTS.md)
                      </label>
                      <div style={{ fontSize: 11.5, color: "var(--text-muted)", marginTop: 2 }}>
                        Supervisor delegation boundaries, supported sub-agent roles (coder, researcher, designer, reviewer, general), and step budgets.
                      </div>
                    </div>
                    <div style={{ display: "flex", gap: 8 }}>
                      <button
                        type="button"
                        onClick={fetchAgentsRules}
                        style={{
                          padding: "6px 12px",
                          borderRadius: 6,
                          border: "1px solid var(--border-color)",
                          background: "var(--bg-card)",
                          color: "var(--text-main)",
                          fontSize: 12,
                          display: "flex",
                          alignItems: "center",
                          gap: 5,
                          cursor: "pointer",
                        }}
                      >
                        <RefreshCw size={13} /> Reload
                      </button>
                      <button
                        type="button"
                        onClick={saveAgentsRules}
                        disabled={isSavingAgentsRules}
                        style={{
                          padding: "6px 14px",
                          borderRadius: 6,
                          border: "none",
                          background: "linear-gradient(135deg, #8b5cf6, #6d28d9)",
                          color: "#fff",
                          fontSize: 12,
                          fontWeight: 600,
                          display: "flex",
                          alignItems: "center",
                          gap: 5,
                          cursor: isSavingAgentsRules ? "not-allowed" : "pointer",
                          opacity: isSavingAgentsRules ? 0.7 : 1,
                        }}
                      >
                        {isSavingAgentsRules ? <Loader2 size={13} className="spin" /> : <Save size={13} />} Save Rules
                      </button>
                    </div>
                  </div>

                  <div style={{ position: "relative" }}>
                    <textarea
                      rows={16}
                      value={agentsRulesContent}
                      onChange={(e) => setAgentsRulesContent(e.target.value)}
                      placeholder="Enter AGENTS.md rules and supervisor delegation instructions..."
                      style={{
                        width: "100%",
                        background: "var(--bg-card)",
                        border: "1px solid var(--border-color)",
                        padding: 14,
                        borderRadius: 8,
                        color: "var(--text-main)",
                        fontSize: 12.5,
                        fontFamily: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
                        lineHeight: 1.6,
                        resize: "vertical",
                        minHeight: 340,
                      }}
                    />
                  </div>

                  <div
                    style={{
                      background: "rgba(139, 92, 246, 0.06)",
                      border: "1px solid rgba(139, 92, 246, 0.2)",
                      borderRadius: 8,
                      padding: "12px 16px",
                      display: "flex",
                      flexDirection: "column",
                      gap: 6,
                    }}
                  >
                    <div style={{ fontSize: 12, fontWeight: 700, color: "#8b5cf6", display: "flex", alignItems: "center", gap: 6 }}>
                      🛡️ Supervisor & Sub-Agent Directives
                    </div>
                    <ul style={{ margin: 0, paddingLeft: 18, fontSize: 11.5, color: "var(--text-muted)", lineHeight: 1.5 }}>
                      <li><strong>Supervisor Delegation</strong>: MiniBot is instructed via AGENTS.md never to roleplay sub-agent execution, but to invoke the <code>delegate_task</code> tool.</li>
                      <li><strong>Default Iterations Budget</strong>: All sub-agent roles (<code>researcher</code>, <code>coder</code>, <code>designer</code>, <code>reviewer</code>, <code>general</code>) run with up to 20 autonomous iterations.</li>
                      <li><strong>File Location</strong>: Changes are saved directly to <code>AGENTS.md</code> in the project workspace root and injected automatically into the supervisor prompt.</li>
                    </ul>
                  </div>
                </div>
              )}
            </div>

            {/* Sticky Bottom Action Bar with Always Visible Save Button */}
            <div
              style={{
                display: "flex",
                justifyContent: "flex-end",
                alignItems: "center",
                gap: 12,
                borderTop: "1px solid var(--border-color)",
                padding: "14px 28px",
                background: "var(--bg-secondary)",
                boxShadow: "0 -4px 12px rgba(0,0,0,0.05)",
                zIndex: 10,
              }}
            >
              <button
                onClick={() => setShowConfig(false)}
                style={{
                  padding: "9px 18px",
                  borderRadius: 6,
                  background: "var(--bg-card)",
                  border: "1px solid var(--border-color)",
                  color: "var(--text-main)",
                  cursor: "pointer",
                  fontSize: 13,
                  fontWeight: 500,
                }}
              >
                Cancel
              </button>
              <button
                onClick={saveConfig}
                style={{
                  padding: "9px 24px",
                  borderRadius: 6,
                  background: "linear-gradient(135deg, var(--accent, #0284c7), #0369a1)",
                  border: "none",
                  color: "#fff",
                  cursor: "pointer",
                  fontWeight: 700,
                  fontSize: 13,
                  boxShadow: "0 2px 6px rgba(2, 132, 199, 0.35)",
                  display: "flex",
                  alignItems: "center",
                  gap: 6,
                }}
              >
                <Save size={15} />
                Save Changes
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Tool & Server Config Inspector Modal */}
      {selectedToolDetail && (
        <div
          style={{
            position: "fixed",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            background: "rgba(0,0,0,0.5)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 1100,
          }}
        >
          <div
            style={{
              width: "min(680px, 90vw)",
              background: "var(--bg-secondary)",
              border: "1px solid var(--border-color)",
              borderRadius: 12,
              padding: 24,
              maxHeight: "85vh",
              overflowY: "auto",
              boxShadow: "0 15px 35px rgba(0,0,0,0.2)",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <Globe size={18} color="var(--accent-emerald)" />
                <h3 style={{ fontSize: 16, fontWeight: 700, color: "var(--text-main)" }}>
                  {selectedToolDetail.name}
                </h3>
                <span
                  style={{
                    fontSize: 11,
                    padding: "2px 8px",
                    borderRadius: 12,
                    background: "rgba(2, 132, 199, 0.15)",
                    color: "var(--accent)",
                    fontWeight: 600,
                  }}
                >
                  Server: {selectedToolDetail.serverName}
                </span>
              </div>
              <button
                onClick={() => setSelectedToolDetail(null)}
                style={{
                  background: "transparent",
                  border: "none",
                  fontSize: 18,
                  color: "var(--text-muted)",
                  cursor: "pointer",
                }}
              >
                ✕
              </button>
            </div>

            <div style={{ marginBottom: 14 }}>
              <div style={{ fontSize: 12, fontWeight: 600, color: "var(--text-muted)", marginBottom: 4 }}>
                DESCRIPTION
              </div>
              <div style={{ fontSize: 13, color: "var(--text-main)", background: "var(--bg-card)", padding: "10px 12px", borderRadius: 6, border: "1px solid var(--border-color)" }}>
                {selectedToolDetail.description || "No description provided."}
              </div>
            </div>

            <div style={{ marginBottom: 14 }}>
              <div style={{ fontSize: 12, fontWeight: 600, color: "var(--text-muted)", marginBottom: 4 }}>
                HOST MCP SERVER CONFIGURATION
              </div>
              <pre
                style={{
                  background: "var(--bg-primary)",
                  border: "1px solid var(--border-color)",
                  borderRadius: 6,
                  padding: 10,
                  fontSize: 12,
                  color: "var(--accent)",
                  fontFamily: "ui-monospace, monospace",
                  overflowX: "auto",
                }}
              >
                {JSON.stringify(selectedToolDetail.serverDef, null, 2)}
              </pre>
            </div>

            <div>
              <div style={{ fontSize: 12, fontWeight: 600, color: "var(--text-muted)", marginBottom: 4 }}>
                INPUT SCHEMA (PARAMETERS DEFINITION)
              </div>
              <pre
                style={{
                  background: "var(--bg-primary)",
                  border: "1px solid var(--border-color)",
                  borderRadius: 6,
                  padding: 10,
                  fontSize: 12,
                  color: "var(--accent-emerald)",
                  fontFamily: "ui-monospace, monospace",
                  maxHeight: 220,
                  overflowY: "auto",
                }}
              >
                {JSON.stringify(selectedToolDetail.inputSchema, null, 2)}
              </pre>
            </div>

            <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 18 }}>
              <button
                onClick={() => setSelectedToolDetail(null)}
                style={{
                  padding: "7px 18px",
                  borderRadius: 6,
                  background: "#1f6feb",
                  color: "#fff",
                  border: "none",
                  cursor: "pointer",
                  fontSize: 13,
                  fontWeight: 600,
                }}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SLS Style Alert / Confirm Dialog */}
      {alertPrompt && (
        <AlertModal
          {...alertPrompt}
          onClose={() => {
            // 若關閉的是轉譯進度彈窗，標記為已關閉，避免後續段落轉譯時再度反覆彈出遮擋畫面
            if (alertPrompt.title === "粵語語音轉譯中 (Translating)") {
              isTranslationAlertDismissedRef.current = true;
            }
            setAlertPrompt(null);
          }}
        />
      )}

      {/* Multi-Tab Excel / PDF / Word Document Attachment Modal (Session Scoped) */}
      <UploadDocModal
        isOpen={showDocModal}
        onClose={() => setShowDocModal(false)}
        activeDocHashes={activeDocHashes}
        onAddDocHash={addDocHash}
        onRemoveDocHash={removeDocHash}
        showAlert={showAlert}
        showConfirm={showConfirm}
      />

      {/* Sub-Conversation / Turn Inspector & Clone Modal */}
      <SubConversationModal
        isOpen={!!subConvModalFile}
        onClose={() => setSubConvModalFile(null)}
        sessionFilename={subConvModalFile}
        workspace={currentWorkspace}
        onCloneSuccess={async (newFilename) => {
          await fetchLogs(currentWorkspace);
          await fetchWorkspaces();
          await loadSession(newFilename, currentWorkspace);
        }}
        showAlert={showAlert}
      />

      {/* Two-Factor Authentication Setup Modal */}
      <TwoFactorSetupModal
        isOpen={show2FAModal}
        onClose={() => setShow2FAModal(false)}
      />

      {/* User Management Modal (Admin Only) */}
      <UserManagementModal
        isOpen={showUserMgmtModal}
        currentUser={currentUser}
        onClose={() => setShowUserMgmtModal(false)}
      />

      {/* Change Password Modal */}
      <ChangePasswordModal
        isOpen={showChangePasswordModal}
        onClose={() => setShowChangePasswordModal(false)}
        showAlert={showAlert}
      />

      {/* Export HTML Modal with filtering options */}
      <ExportHtmlModal
        isOpen={showExportModal}
        onClose={() => setShowExportModal(false)}
        messages={messages}
        sessionFileName={activeSessionFile}
      />

      {/* GitHub Synchronization Modal */}
      <GitSyncModal
        isOpen={showGitSyncModal}
        onClose={() => setShowGitSyncModal(false)}
        onGitSync={handleGitSync}
        isSyncing={isGitSyncing}
      />

      {/* Agentic Tools & Skills Hub Modal */}
      <ToolHubModal
        isOpen={showToolHubModal}
        onClose={() => setShowToolHubModal(false)}
        tools={activeToolsList}
        onRefreshTools={fetchTools}
        onInstallServer={handleInstallMcpServer}
        onDeleteServer={handleDeleteMcpServer}
        onDeleteSkill={handleDeleteSkill}
        currentWorkspace={currentWorkspace}
        initialTab="installed"
        onSkillsLoaded={(skills) => setActiveSkillsList(skills)}
        onOpenSkillLearn={openSkillLearnModal}
      />

      {/* ✨ Human-Triggered Skill Extraction & Approval Modal */}
      <SkillLearnModal
        isOpen={showSkillLearnModal}
        onClose={() => setShowSkillLearnModal(false)}
        currentWorkspace={currentWorkspace}
        messages={messages.map((m) => ({ role: m.role, content: m.content }))}
        onSkillSaved={() => {
          fetchSkills(currentWorkspace);
          fetchAgentsRules();
        }}
      />

      {/* Multiple LLM Model Management & Switching Modal */}
      <ModelSelectorModal
        isOpen={showModelSelectorModal}
        onClose={() => setShowModelSelectorModal(false)}
        models={config?.models || []}
        activeModelId={config?.activeModelId}
        onSelectActiveModel={handleSelectActiveModel}
        onSaveProfiles={handleSaveProfiles}
        enableCompaction={enableCompaction}
        onToggleCompaction={(val) => setEnableCompaction(val)}
      />

      {/* 📁 Create / Edit Collection Modal */}
      {(isCreatingCollection || editingCollection) && (
        <div
          style={{
            position: "fixed",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: "rgba(0, 0, 0, 0.55)",
            backdropFilter: "blur(4px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 10000,
          }}
          onClick={() => {
            setIsCreatingCollection(false);
            setEditingCollection(null);
          }}
        >
          <div
            style={{
              background: "var(--bg-primary)",
              borderRadius: 12,
              border: "1px solid var(--border-color)",
              padding: 24,
              width: 420,
              maxWidth: "92vw",
              boxShadow: "0 20px 40px rgba(0,0,0,0.3)",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 18 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <Layers size={18} color="var(--accent)" />
                <h3 style={{ fontSize: 16, fontWeight: 700, color: "var(--text-main)", margin: 0 }}>
                  {editingCollection ? "Edit Collection" : "New Collection"}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsCreatingCollection(false);
                  setEditingCollection(null);
                }}
                style={{
                  background: "transparent",
                  border: "none",
                  cursor: "pointer",
                  color: "var(--text-muted)",
                }}
              >
                <X size={18} />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (editingCollection) {
                  const clean = editCollectionName.trim();
                  if (!clean) return;
                  handleUpdateCollection(editingCollection.id, {
                    name: clean,
                    color: editCollectionColor,
                  });
                } else {
                  handleCreateCollection();
                }
              }}
            >
              <div style={{ marginBottom: 16 }}>
                <label style={{ display: "block", fontSize: 12, fontWeight: 600, color: "var(--text-main)", marginBottom: 6 }}>
                  Collection Name
                </label>
                <input
                  type="text"
                  autoFocus
                  placeholder="e.g. Bible study, Work Projects, Research..."
                  value={editingCollection ? editCollectionName : newCollectionName}
                  onChange={(e) => {
                    if (editingCollection) setEditCollectionName(e.target.value);
                    else setNewCollectionName(e.target.value);
                  }}
                  style={{
                    width: "100%",
                    padding: "9px 12px",
                    borderRadius: 6,
                    border: "1px solid var(--border-color)",
                    background: "var(--bg-card)",
                    color: "var(--text-main)",
                    fontSize: 13,
                    boxSizing: "border-box",
                  }}
                />
              </div>

              <div style={{ marginBottom: 20 }}>
                <label style={{ display: "block", fontSize: 12, fontWeight: 600, color: "var(--text-main)", marginBottom: 8 }}>
                  Theme Color Badge
                </label>
                <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
                  {[
                    "#0284c7", // Blue
                    "#10b981", // Emerald
                    "#8b5cf6", // Purple
                    "#ec4899", // Pink
                    "#f59e0b", // Amber
                    "#ef4444", // Red
                    "#64748b", // Slate
                  ].map((c) => {
                    const activeColor = editingCollection ? editCollectionColor : newCollectionColor;
                    const isSelected = activeColor === c;
                    return (
                      <button
                        key={c}
                        type="button"
                        onClick={() => {
                          if (editingCollection) setEditCollectionColor(c);
                          else setNewCollectionColor(c);
                        }}
                        style={{
                          width: 26,
                          height: 26,
                          borderRadius: "50%",
                          background: c,
                          border: isSelected ? "3px solid #ffffff" : "2px solid transparent",
                          outline: isSelected ? `2px solid ${c}` : "none",
                          cursor: "pointer",
                          transition: "transform 0.15s ease",
                          transform: isSelected ? "scale(1.15)" : "scale(1)",
                        }}
                      />
                    );
                  })}
                </div>
              </div>

              <div style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
                <button
                  type="button"
                  onClick={() => {
                    setIsCreatingCollection(false);
                    setEditingCollection(null);
                  }}
                  style={{
                    padding: "7px 14px",
                    borderRadius: 6,
                    border: "1px solid var(--border-color)",
                    background: "transparent",
                    color: "var(--text-muted)",
                    fontSize: 13,
                    cursor: "pointer",
                  }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={editingCollection ? !editCollectionName.trim() : !newCollectionName.trim()}
                  style={{
                    padding: "7px 16px",
                    borderRadius: 6,
                    border: "none",
                    background: "var(--accent)",
                    color: "#ffffff",
                    fontSize: 13,
                    fontWeight: 600,
                    cursor: "pointer",
                    opacity: (editingCollection ? !editCollectionName.trim() : !newCollectionName.trim()) ? 0.5 : 1,
                  }}
                >
                  {editingCollection ? "Save Changes" : "Create Collection"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 🏷️ Manage Collection Cards Modal (Batch Selection & Grouping) */}
      {manageCollectionModal && (
        <div
          style={{
            position: "fixed",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: "rgba(0, 0, 0, 0.55)",
            backdropFilter: "blur(4px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 10000,
          }}
          onClick={() => setManageCollectionModal(null)}
        >
          <div
            style={{
              background: "var(--bg-primary)",
              borderRadius: 12,
              border: "1px solid var(--border-color)",
              padding: 22,
              width: 520,
              maxWidth: "92vw",
              maxHeight: "80vh",
              display: "flex",
              flexDirection: "column",
              boxShadow: "0 20px 40px rgba(0,0,0,0.3)",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span
                  style={{
                    width: 10,
                    height: 10,
                    borderRadius: "50%",
                    background: manageCollectionModal.color || "#0284c7",
                  }}
                />
                <h3 style={{ fontSize: 16, fontWeight: 700, color: "var(--text-main)", margin: 0 }}>
                  Manage Cards in "{manageCollectionModal.name}"
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setManageCollectionModal(null)}
                style={{
                  background: "transparent",
                  border: "none",
                  cursor: "pointer",
                  color: "var(--text-muted)",
                }}
              >
                <X size={18} />
              </button>
            </div>

            <p style={{ fontSize: 12, color: "var(--text-muted)", margin: "0 0 12px 0" }}>
              Check or uncheck conversation sessions to add or remove them from this collection:
            </p>

            <div
              style={{
                flex: 1,
                overflowY: "auto",
                border: "1px solid var(--border-color)",
                borderRadius: 8,
                padding: "8px",
                display: "flex",
                flexDirection: "column",
                gap: 6,
                background: "var(--bg-card)",
              }}
            >
              {savedSessions.length === 0 ? (
                <div style={{ fontSize: 12, color: "var(--text-muted)", padding: 12, textAlign: "center" }}>
                  No sessions found in this workspace.
                </div>
              ) : (
                savedSessions.map((s) => {
                  const isInCollection = manageCollectionModal.sessionFiles.includes(s.filename);
                  return (
                    <div
                      key={s.filename}
                      onClick={() => handleToggleSessionInCollection(manageCollectionModal.id, s.filename)}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 10,
                        padding: "8px 10px",
                        borderRadius: 6,
                        border: isInCollection ? "1px solid rgba(2, 132, 199, 0.4)" : "1px solid var(--border-color)",
                        background: isInCollection ? "rgba(2, 132, 199, 0.08)" : "var(--bg-primary)",
                        cursor: "pointer",
                        transition: "all 0.15s ease",
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={isInCollection}
                        onChange={() => {}} // handled by div click
                        style={{ cursor: "pointer" }}
                      />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div
                          style={{
                            fontSize: 12.5,
                            fontWeight: 600,
                            color: "var(--text-main)",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {s.customTitle || s.preview || "Untitled Conversation"}
                        </div>
                        <div style={{ fontSize: 10, color: "var(--text-muted)", fontFamily: "monospace" }}>
                          {s.filename.replace(".md", "")}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 16 }}>
              <button
                type="button"
                onClick={() => setManageCollectionModal(null)}
                style={{
                  padding: "7px 18px",
                  borderRadius: 6,
                  border: "none",
                  background: "var(--accent)",
                  color: "#ffffff",
                  fontSize: 13,
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 🔖 Quick Assign Single Card to Collection Modal */}
      {sessionAddToCollectionTarget && (
        <div
          style={{
            position: "fixed",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: "rgba(0, 0, 0, 0.55)",
            backdropFilter: "blur(4px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 10000,
          }}
          onClick={() => setSessionAddToCollectionTarget(null)}
        >
          <div
            style={{
              background: "var(--bg-primary)",
              borderRadius: 12,
              border: "1px solid var(--border-color)",
              padding: 22,
              width: 400,
              maxWidth: "92vw",
              boxShadow: "0 20px 40px rgba(0,0,0,0.3)",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <Bookmark size={18} color="var(--accent)" />
                <h3 style={{ fontSize: 16, fontWeight: 700, color: "var(--text-main)", margin: 0 }}>
                  Assign to Collection
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSessionAddToCollectionTarget(null)}
                style={{
                  background: "transparent",
                  border: "none",
                  cursor: "pointer",
                  color: "var(--text-muted)",
                }}
              >
                <X size={18} />
              </button>
            </div>

            <div style={{ fontSize: 11.5, color: "var(--text-muted)", marginBottom: 14 }}>
              Target Session:{" "}
              <code style={{ color: "var(--accent)", fontFamily: "monospace" }}>
                {sessionAddToCollectionTarget.replace(".md", "")}
              </code>
            </div>

            {collections.length === 0 ? (
              <div style={{ textAlign: "center", padding: "16px 8px" }}>
                <p style={{ fontSize: 12.5, color: "var(--text-muted)", marginBottom: 12 }}>
                  No collections yet in workspace "{currentWorkspace}".
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setSessionAddToCollectionTarget(null);
                    setIsCreatingCollection(true);
                  }}
                  style={{
                    padding: "6px 14px",
                    borderRadius: 6,
                    border: "none",
                    background: "var(--accent)",
                    color: "#ffffff",
                    fontSize: 12,
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  Create First Collection
                </button>
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 6, maxHeight: 260, overflowY: "auto" }}>
                {collections.map((col) => {
                  const isAssigned = col.sessionFiles.includes(sessionAddToCollectionTarget);
                  return (
                    <div
                      key={col.id}
                      onClick={() => handleToggleSessionInCollection(col.id, sessionAddToCollectionTarget)}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        padding: "8px 12px",
                        borderRadius: 6,
                        border: isAssigned ? "1px solid rgba(2, 132, 199, 0.4)" : "1px solid var(--border-color)",
                        background: isAssigned ? "rgba(2, 132, 199, 0.08)" : "var(--bg-card)",
                        cursor: "pointer",
                        transition: "all 0.15s ease",
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <span
                          style={{
                            width: 8,
                            height: 8,
                            borderRadius: "50%",
                            background: col.color || "#0284c7",
                          }}
                        />
                        <span style={{ fontSize: 13, fontWeight: 600, color: "var(--text-main)" }}>
                          {col.name}
                        </span>
                      </div>
                      <span
                        style={{
                          fontSize: 11,
                          padding: "2px 8px",
                          borderRadius: 4,
                          background: isAssigned ? "var(--accent)" : "rgba(100, 116, 139, 0.12)",
                          color: isAssigned ? "#ffffff" : "var(--text-muted)",
                          fontWeight: 600,
                        }}
                      >
                        {isAssigned ? "Added" : "Add"}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}

            <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 16 }}>
              <button
                type="button"
                onClick={() => setSessionAddToCollectionTarget(null)}
                style={{
                  padding: "6px 14px",
                  borderRadius: 6,
                  border: "1px solid var(--border-color)",
                  background: "transparent",
                  color: "var(--text-muted)",
                  fontSize: 12,
                  cursor: "pointer",
                }}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 📦 Batch Assign Multiple Cards to Collection Modal */}
      {showBatchAssignModal && (
        <div
          style={{
            position: "fixed",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: "rgba(0, 0, 0, 0.55)",
            backdropFilter: "blur(4px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 10000,
          }}
          onClick={() => setShowBatchAssignModal(false)}
        >
          <div
            style={{
              background: "var(--bg-primary)",
              borderRadius: 12,
              border: "1px solid var(--border-color)",
              padding: 24,
              width: 440,
              maxWidth: "92vw",
              boxShadow: "0 20px 40px rgba(0,0,0,0.3)",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <Layers size={18} color="var(--accent)" />
                <h3 style={{ fontSize: 16, fontWeight: 700, color: "var(--text-main)", margin: 0 }}>
                  Add {selectedSessionFiles.size} Cards to Collection
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowBatchAssignModal(false)}
                style={{
                  background: "transparent",
                  border: "none",
                  cursor: "pointer",
                  color: "var(--text-muted)",
                }}
              >
                <X size={18} />
              </button>
            </div>

            <p style={{ fontSize: 12, color: "var(--text-muted)", margin: "0 0 14px 0" }}>
              Select which collection you would like to add the {selectedSessionFiles.size} chosen conversation cards into:
            </p>

            {collections.length === 0 ? (
              <div style={{ textAlign: "center", padding: "16px 8px" }}>
                <p style={{ fontSize: 12.5, color: "var(--text-muted)", marginBottom: 12 }}>
                  No collections available yet. Create one first!
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setShowBatchAssignModal(false);
                    setIsCreatingCollection(true);
                  }}
                  style={{
                    padding: "6px 14px",
                    borderRadius: 6,
                    border: "none",
                    background: "var(--accent)",
                    color: "#ffffff",
                    fontSize: 12,
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  Create Collection
                </button>
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 6, maxHeight: 280, overflowY: "auto" }}>
                {collections.map((col) => {
                  return (
                    <div
                      key={col.id}
                      onClick={() => handleBatchAddToCollection(col.id)}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        padding: "9px 12px",
                        borderRadius: 6,
                        border: "1px solid var(--border-color)",
                        background: "var(--bg-card)",
                        cursor: "pointer",
                        transition: "all 0.15s ease",
                      }}
                      onMouseEnter={(e) => {
                        e.currentTarget.style.borderColor = "var(--accent)";
                        e.currentTarget.style.background = "rgba(2, 132, 199, 0.08)";
                      }}
                      onMouseLeave={(e) => {
                        e.currentTarget.style.borderColor = "var(--border-color)";
                        e.currentTarget.style.background = "var(--bg-card)";
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                        <span
                          style={{
                            width: 10,
                            height: 10,
                            borderRadius: "50%",
                            background: col.color || "#0284c7",
                          }}
                        />
                        <div>
                          <div style={{ fontSize: 13, fontWeight: 600, color: "var(--text-main)" }}>
                            {col.name}
                          </div>
                          <div style={{ fontSize: 10, color: "var(--text-muted)" }}>
                            Currently has {col.sessionFiles.length} cards
                          </div>
                        </div>
                      </div>

                      <span
                        style={{
                          fontSize: 11,
                          padding: "3px 9px",
                          borderRadius: 4,
                          background: "var(--accent)",
                          color: "#ffffff",
                          fontWeight: 600,
                        }}
                      >
                        Add Here
                      </span>
                    </div>
                  );
                })}
              </div>
            )}

            <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 18 }}>
              <button
                type="button"
                onClick={() => setShowBatchAssignModal(false)}
                style={{
                  padding: "7px 16px",
                  borderRadius: 6,
                  border: "1px solid var(--border-color)",
                  background: "transparent",
                  color: "var(--text-muted)",
                  fontSize: 12,
                  cursor: "pointer",
                }}
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 🪟 廣東話口語翻譯對照懸浮視窗 (Spoken Cantonese Floating Window) */}
      {(() => {
        const activeTranslationData =
          (activeFloatingCantoneseMessageId && ttsTranslationState[activeFloatingCantoneseMessageId]) ||
          (playingMessageId && ttsTranslationState[playingMessageId]) ||
          Object.entries(ttsTranslationState).filter(([_, v]) => (v.translatedChunks && v.translatedChunks.length > 0) || v.isTranslating).pop()?.[1];
        const activeFloatingMsgId = activeFloatingCantoneseMessageId || playingMessageId ||
          Object.entries(ttsTranslationState).filter(([_, v]) => (v.translatedChunks && v.translatedChunks.length > 0) || v.isTranslating).pop()?.[0] || null;

        if (!showCantoneseFloatingWindow || !activeTranslationData) return null;

        return (
          <div
            id="cantonese-floating-window"
            style={{
              position: "fixed",
              left: cantoneseFloatingPos ? cantoneseFloatingPos.x : "auto",
              top: cantoneseFloatingPos ? cantoneseFloatingPos.y : "auto",
              bottom: cantoneseFloatingPos ? "auto" : (isCantoneseFloatingMinimized ? 20 : 84),
              right: cantoneseFloatingPos ? "auto" : 24,
              width: isCantoneseFloatingMinimized ? 320 : 540,
              minWidth: isCantoneseFloatingMinimized ? 280 : 360,
              maxWidth: "calc(100vw - 32px)",
              height: isCantoneseFloatingMinimized ? 44 : "auto",
              minHeight: isCantoneseFloatingMinimized ? 44 : 260,
              maxHeight: isCantoneseFloatingMinimized ? 44 : "calc(100vh - 48px)",
              resize: isCantoneseFloatingMinimized ? "none" : "both",
              background: "rgba(15, 23, 42, 0.94)",
              border: "1px solid rgba(16, 185, 129, 0.45)",
              borderRadius: 12,
              boxShadow: "0 16px 40px rgba(0, 0, 0, 0.6), 0 0 24px rgba(16, 185, 129, 0.2)",
              backdropFilter: "blur(16px)",
              zIndex: 9999,
              display: "flex",
              flexDirection: "column",
              overflow: "hidden",
              transition: isDraggingCantoneseWindow ? "none" : "all 0.2s cubic-bezier(0.16, 1, 0.3, 1)",
            }}
          >
            {/* Header Bar */}
            <div
              onMouseDown={handleFloatingHeaderMouseDown}
              onDoubleClick={() => setCantoneseFloatingPos(null)}
              title="按住滑鼠左鍵可隨意拖曳移動視窗 (雙擊重設回右下角預設位置)"
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                padding: "10px 14px",
                background: "rgba(16, 185, 129, 0.14)",
                borderBottom: isCantoneseFloatingMinimized ? "none" : "1px solid rgba(16, 185, 129, 0.25)",
                userSelect: "none",
                cursor: isDraggingCantoneseWindow ? "grabbing" : "grab",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 7, flexWrap: "wrap", flex: 1, minWidth: 0 }}>
                <GripVertical size={14} color="#10b981" style={{ opacity: 0.65, cursor: "grab" }} />
                <Languages size={16} color="#10b981" />
                <span style={{ fontWeight: 700, fontSize: 13, color: "#10b981", whiteSpace: "nowrap" }}>
                  {activeTranslationData?.isOriginalChinese ? "Cantonese Voice" : "Cantonese / English View"}
                </span>
                <span
                  style={{
                    fontSize: 10,
                    padding: "1px 6px",
                    borderRadius: 10,
                    background: "rgba(16, 185, 129, 0.18)",
                    color: "#34d399",
                    fontWeight: 600,
                    border: "1px solid rgba(16, 185, 129, 0.3)",
                    whiteSpace: "nowrap",
                  }}
                >
                  {activeTranslationData?.isOriginalChinese ? "Direct Playback" : "Technical Terms in English"}
                </span>
                {activeTranslationData.isTranslating && (
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 11, color: "#eab308", fontWeight: 600 }}>
                    <Loader2 size={11} className="spin" />
                    {ttsTranslationProgress && ttsTranslationProgress.messageId === activeFloatingMsgId
                      ? `Translating ${ttsTranslationProgress.percent}% (${ttsTranslationProgress.current}/${ttsTranslationProgress.total})`
                      : "Translating..."}
                  </span>
                )}
                {exportingAudioProgress && exportingAudioProgress.messageId === activeFloatingMsgId && (
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 11, color: "#3b82f6", fontWeight: 600 }}>
                    <Loader2 size={11} className="spin" />
                    Exporting {exportingAudioProgress.percent}% ({exportingAudioProgress.current}/${exportingAudioProgress.total})
                  </span>
                )}
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                {activeTranslationData.translatedChunks?.length ? (
                  <span style={{ fontSize: 11, color: "var(--text-muted)", fontWeight: 600 }}>
                    {((activeTranslationData.activeChunkIndex ?? 0) + 1)} / {activeTranslationData.translatedChunks.length}
                  </span>
                ) : null}

                {/* Minimize / Expand Toggle */}
                <button
                  type="button"
                  onClick={() => setIsCantoneseFloatingMinimized(!isCantoneseFloatingMinimized)}
                  style={{
                    background: "transparent",
                    border: "none",
                    color: "var(--text-muted)",
                    cursor: "pointer",
                    padding: "3px 5px",
                    borderRadius: 4,
                    display: "inline-flex",
                    alignItems: "center",
                  }}
                  title={isCantoneseFloatingMinimized ? "Expand Window" : "Minimize to Bottom"}
                >
                  {isCantoneseFloatingMinimized ? <Maximize2 size={13} /> : <Minimize2 size={13} />}
                </button>

                {/* Close Button */}
                <button
                  type="button"
                  onClick={() => setShowCantoneseFloatingWindow(false)}
                  style={{
                    background: "transparent",
                    border: "none",
                    color: "var(--text-muted)",
                    cursor: "pointer",
                    padding: "3px 5px",
                    borderRadius: 4,
                    display: "inline-flex",
                    alignItems: "center",
                  }}
                  title="Close Window"
                >
                  <X size={14} />
                </button>
              </div>
            </div>

            {/* 📊 即時轉譯與匯出進度指示條 (Progress Bar) */}
            {activeTranslationData.isTranslating && ttsTranslationProgress && ttsTranslationProgress.messageId === activeFloatingMsgId ? (
              <div style={{ width: "100%", height: 3, background: "rgba(255,255,255,0.08)", overflow: "hidden" }}>
                <div
                  style={{
                    height: "100%",
                    width: `${ttsTranslationProgress.percent}%`,
                    background: "linear-gradient(90deg, #10b981, #eab308)",
                    transition: "width 0.25s ease",
                  }}
                />
              </div>
            ) : exportingAudioProgress && exportingAudioProgress.messageId === activeFloatingMsgId ? (
              <div style={{ width: "100%", height: 3, background: "rgba(255,255,255,0.08)", overflow: "hidden" }}>
                <div
                  style={{
                    height: "100%",
                    width: `${exportingAudioProgress.percent}%`,
                    background: "linear-gradient(90deg, #3b82f6, #06b6d4)",
                    transition: "width 0.25s ease",
                  }}
                />
              </div>
            ) : null}

            {/* Floating Body (Hidden if minimized) */}
            {!isCantoneseFloatingMinimized && (
              <>
                <div
                  id="cantonese-floating-body"
                  style={{
                    padding: "12px 14px",
                    display: "flex",
                    flexDirection: "column",
                    gap: 10,
                    flex: 1,
                    minHeight: 140,
                    overflowY: "auto",
                    overscrollBehavior: "contain",
                  }}
                >
                  {activeTranslationData.isTranslating && !activeTranslationData.fullTranslatedText ? (
                    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 10, padding: "32px 0", color: "var(--text-muted)", fontSize: 13, justifyContent: "center" }}>
                      <Loader2 size={22} className="spin" color="#10b981" />
                      <span style={{ color: "#10b981", fontWeight: 600 }}>正在轉譯為香港粵語口語...</span>
                      <span style={{ fontSize: 11, opacity: 0.8 }}>自動保留技術 Term、Code 與英文專有名詞</span>
                    </div>
                  ) : (() => {
                    const currIdx = activeTranslationData.activeChunkIndex ?? 0;
                    const total = activeTranslationData.translatedChunks?.length || 1;
                    const enChunks = activeTranslationData.originalChunks || [];
                    const isOriginallyEnglish = Boolean(
                      enChunks.length > 0 &&
                      !activeTranslationData.isOriginalChinese &&
                      enChunks.some((c) => c && c.trim().length > 0)
                    );
                    const enChunk = isOriginallyEnglish
                      ? (enChunks[currIdx] || (enChunks.length > 0 ? enChunks[Math.min(currIdx, enChunks.length - 1)] : ""))
                      : "";
                    const yueChunk = activeTranslationData.translatedChunks?.[currIdx] || activeTranslationData.fullTranslatedText || "";

                    const isPlayingCurrentMsg = playingMessageId === activeFloatingMsgId;
                    const currentActiveIdx = activeTranslationData.activeChunkIndex ?? 0;
                    const isPlayingCurrentChunk = isPlayingCurrentMsg && (
                      ttsAudioQueueRef.current
                        ? ttsAudioQueueRef.current.currentIndex === currIdx
                        : localTtsQueueRef.current
                        ? localTtsQueueRef.current.currentIndex === currIdx
                        : currentActiveIdx === currIdx
                    );

                    // 🎙️ 方案 B：讀到邊一句，成句淡色高亮浮起 (緊湊排版，上下段落緊湊不鬆散)
                    const yueSentences = getSentences(yueChunk, false);
                    const enSentences = getSentences(enChunk, true);

                    // 計算當前朗讀進度對應的粵語句子索引
                    let yueActiveIdx = -1;
                    if (isPlayingCurrentChunk && ttsSpeakingProgressRatio !== null) {
                      const charPos = Math.floor(ttsSpeakingProgressRatio * yueChunk.length);
                      yueActiveIdx = yueSentences.findIndex((s) => charPos >= s.start && charPos < s.end);
                      if (yueActiveIdx === -1 && yueSentences.length > 0) {
                        yueActiveIdx = charPos >= yueChunk.length ? yueSentences.length - 1 : 0;
                      }
                    }

                    // 英文句子索引同步精準對應（當句子數量一致時1:1同步，不一致時平滑時間比例投影）
                    let enActiveIdx = -1;
                    if (isPlayingCurrentChunk && ttsSpeakingProgressRatio !== null) {
                      if (enSentences.length === yueSentences.length && yueActiveIdx !== -1) {
                        enActiveIdx = yueActiveIdx;
                      } else if (enSentences.length > 0) {
                        const enCharPos = Math.floor(ttsSpeakingProgressRatio * enChunk.length);
                        enActiveIdx = enSentences.findIndex((s) => enCharPos >= s.start && enCharPos < s.end);
                        if (enActiveIdx === -1) {
                          enActiveIdx = Math.min(
                            enSentences.length - 1,
                            Math.max(0, Math.floor(ttsSpeakingProgressRatio * enSentences.length))
                          );
                        }
                      }
                    }

                    const renderSentenceHighlight = (
                      text: string,
                      isEnglish: boolean,
                      sentences: SentenceInfo[],
                      activeSentenceIdx: number
                    ) => {
                      if (!text) return null;

                      // 若未播放或無進度，呈現正常段落排版 (緊密行距 1.5)
                      if (!isPlayingCurrentChunk || ttsSpeakingProgressRatio === null || activeSentenceIdx === -1) {
                        return (
                          <div
                            style={{
                              color: isEnglish ? "#7dd3fc" : "#ffffff",
                              fontSize: isEnglish ? 12.5 : 13,
                              lineHeight: 1.5,
                              whiteSpace: "pre-wrap",
                              wordBreak: "break-word",
                              fontWeight: isEnglish ? 400 : 500,
                            }}
                          >
                            {text}
                          </div>
                        );
                      }

                      return (
                        <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                          {sentences.map((sent, sIdx) => {
                            const isActive = sIdx === activeSentenceIdx;
                            const isPast = activeSentenceIdx !== -1 && sIdx < activeSentenceIdx;

                            if (isEnglish) {
                              // 🇺🇸 英文原文：緊湊淡色粉藍微光高亮浮起
                              return (
                                <div
                                  key={sIdx}
                                  style={{
                                    padding: isActive ? "3px 8px" : "2px 8px",
                                    marginTop: sent.hasParagraphBreakBefore ? 6 : 0,
                                    borderRadius: 5,
                                    background: isActive ? "rgba(56, 189, 248, 0.16)" : "transparent",
                                    border: isActive ? "1px solid rgba(56, 189, 248, 0.45)" : "1px solid transparent",
                                    borderLeft: isActive ? "3px solid #38bdf8" : "3px solid transparent",
                                    boxShadow: isActive
                                      ? "0 3px 10px rgba(56, 189, 248, 0.2), 0 1px 2px rgba(0, 0, 0, 0.2)"
                                      : "none",
                                    transform: isActive ? "translateY(-1.5px)" : "translateY(0)",
                                    color: "#7dd3fc",
                                    opacity: isActive ? 1 : isPast ? 0.9 : 0.42,
                                    fontWeight: isActive ? 600 : 400,
                                    fontSize: 12.5,
                                    lineHeight: 1.48,
                                    wordBreak: "break-word",
                                    transition: "all 0.18s cubic-bezier(0.4, 0, 0.2, 1)",
                                  }}
                                >
                                  {sent.text}
                                </div>
                              );
                            }

                            // 🇭🇰 粵語口語：緊湊方案 B 成句淡綠高亮浮起，上下間距緊湊不鬆散
                            return (
                              <div
                                key={sIdx}
                                style={{
                                  padding: isActive ? "4px 9px" : "2px 9px",
                                  marginTop: sent.hasParagraphBreakBefore ? 6 : 0,
                                  borderRadius: 5,
                                  background: isActive ? "rgba(16, 185, 129, 0.18)" : "transparent",
                                  border: isActive ? "1px solid rgba(52, 211, 153, 0.45)" : "1px solid transparent",
                                  borderLeft: isActive ? "3.5px solid #34d399" : "3.5px solid transparent",
                                  boxShadow: isActive
                                    ? "0 3px 12px rgba(16, 185, 129, 0.22), 0 1px 2px rgba(0, 0, 0, 0.2)"
                                    : "none",
                                  transform: isActive ? "translateY(-1.5px)" : "translateY(0)",
                                  color: "#ffffff",
                                  opacity: isActive ? 1 : isPast ? 0.92 : 0.42,
                                  fontWeight: isActive ? 600 : 500,
                                  fontSize: 13,
                                  lineHeight: 1.52,
                                  wordBreak: "break-word",
                                  transition: "all 0.18s cubic-bezier(0.4, 0, 0.2, 1)",
                                }}
                              >
                                {sent.text}
                              </div>
                            );
                          })}
                        </div>
                      );
                    };

                    return (
                      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                        {/* 🇺🇸 上邊：英文原文 (粉藍色字) - 僅在原文為英文時顯示 */}
                        {isOriginallyEnglish && (
                          <div
                            style={{
                              background: "rgba(56, 189, 248, 0.08)",
                              border: "1px solid rgba(56, 189, 248, 0.28)",
                              borderRadius: 8,
                              padding: "10px 12px",
                              display: "flex",
                              flexDirection: "column",
                              gap: 5,
                            }}
                          >
                            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                              <span style={{ fontSize: 11, fontWeight: 700, color: "#38bdf8", display: "inline-flex", alignItems: "center", gap: 5 }}>
                                <span>🇺🇸 English Original</span>
                              </span>
                              <span style={{ fontSize: 10, color: "#38bdf8", opacity: 0.85, fontWeight: 600 }}>
                                第 {currIdx + 1} / {total} 段
                              </span>
                            </div>
                            {renderSentenceHighlight(enChunk || "(英文原文同步對照中...)", true, enSentences, enActiveIdx)}
                          </div>
                        )}

                        {/* 🇭🇰 下邊：粵語口語 (純白色字，方案 B 成句淡色高亮浮起，緊湊流暢) */}
                        <div
                          style={{
                            background: "rgba(16, 185, 129, 0.12)",
                            border: "1px solid rgba(16, 185, 129, 0.4)",
                            borderRadius: 8,
                            padding: "10px 12px",
                            display: "flex",
                            flexDirection: "column",
                            gap: 5,
                            boxShadow: "0 2px 10px rgba(16, 185, 129, 0.12)",
                            flex: 1,
                          }}
                        >
                          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                            <span style={{ fontSize: 11, fontWeight: 700, color: "#34d399", display: "inline-flex", alignItems: "center", gap: 5 }}>
                              <span>{isOriginallyEnglish ? "🇭🇰 粵語對照" : "🇭🇰 粵語朗讀"}</span>
                            </span>
                            <span style={{ fontSize: 10, color: "#34d399", fontWeight: 600 }}>
                              {yueChunk.length} 字 {!isOriginallyEnglish && `(第 ${currIdx + 1} / ${total} 段)`}
                            </span>
                          </div>
                          {renderSentenceHighlight(yueChunk, false, yueSentences, yueActiveIdx)}
                        </div>
                      </div>
                    );
                  })()}
                </div>

                {/* Floating Footer Controls */}
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    padding: "8px 14px",
                    background: "rgba(0, 0, 0, 0.35)",
                    borderTop: "1px solid rgba(255, 255, 255, 0.06)",
                    fontSize: 11,
                    color: "var(--text-muted)",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <button
                      type="button"
                      disabled={!activeFloatingMsgId || (activeTranslationData.activeChunkIndex ?? 0) <= 0}
                      onClick={() => jumpToPrevChunk()}
                      style={{
                        background: "rgba(255,255,255,0.06)",
                        border: "1px solid rgba(255,255,255,0.1)",
                        color: (activeTranslationData.activeChunkIndex ?? 0) <= 0 ? "var(--text-muted)" : "#10b981",
                        borderRadius: 4,
                        padding: "3px 8px",
                        cursor: (activeTranslationData.activeChunkIndex ?? 0) <= 0 ? "not-allowed" : "pointer",
                        fontSize: 10,
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 3,
                      }}
                    >
                      <SkipBack size={10} /> Prev
                    </button>

                    <button
                      type="button"
                      disabled={!activeFloatingMsgId || (activeTranslationData.activeChunkIndex ?? 0) >= (activeTranslationData.translatedChunks?.length ?? 1) - 1}
                      onClick={() => jumpToNextChunk()}
                      style={{
                        background: "rgba(255,255,255,0.06)",
                        border: "1px solid rgba(255,255,255,0.1)",
                        color: (activeTranslationData.activeChunkIndex ?? 0) >= (activeTranslationData.translatedChunks?.length ?? 1) - 1 ? "var(--text-muted)" : "#10b981",
                        borderRadius: 4,
                        padding: "3px 8px",
                        cursor: (activeTranslationData.activeChunkIndex ?? 0) >= (activeTranslationData.translatedChunks?.length ?? 1) - 1 ? "not-allowed" : "pointer",
                        fontSize: 10,
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 3,
                      }}
                    >
                      Next <SkipForward size={10} />
                    </button>

                    {playingMessageId ? (
                      <button
                        type="button"
                        onClick={() => { if (isTtsPaused) { resumeTtsPlayback(); } else { pauseTtsPlayback(); } }}
                        style={{
                          background: isTtsPaused ? "rgba(16, 185, 129, 0.15)" : "rgba(234, 179, 8, 0.15)",
                          border: isTtsPaused ? "1px solid #10b981" : "1px solid #eab308",
                          color: isTtsPaused ? "#10b981" : "#eab308",
                          borderRadius: 4,
                          padding: "3px 8px",
                          cursor: "pointer",
                          fontSize: 10,
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 3,
                        }}
                      >
                        {isTtsPaused ? <Play size={10} fill="#10b981" /> : <Pause size={10} fill="#eab308" />}
                        <span>{isTtsPaused ? "Resume" : "Pause"}</span>
                      </button>
                    ) : null}
                  </div>

                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <button
                      type="button"
                      disabled={!activeFloatingMsgId}
                      onClick={() => {
                        if (activeFloatingMsgId) {
                          setTtsTranslationState((prev) => ({
                            ...prev,
                            [activeFloatingMsgId]: {
                              ...prev[activeFloatingMsgId],
                              activeChunkIndex: 0,
                            },
                          }));
                          if (playingMessageId === activeFloatingMsgId) {
                            if (playChunkAtRef.current) {
                              playChunkAtRef.current(0);
                            } else if (playLocalChunkAtRef.current) {
                              playLocalChunkAtRef.current(0);
                            }
                          }
                        }
                      }}
                      title="Restart from beginning (Chunk 1)"
                      style={{
                        background: "transparent",
                        border: "1px solid rgba(255,255,255,0.1)",
                        color: "var(--text-muted)",
                        borderRadius: 4,
                        padding: "3px 7px",
                        cursor: "pointer",
                        fontSize: 10,
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 3,
                      }}
                    >
                      <RotateCcw size={10} /> Restart
                    </button>

                    {/* 📥 匯出語音 MP3 按鈕 */}
                    <button
                      type="button"
                      disabled={!activeFloatingMsgId || exportingAudioMsgId === activeFloatingMsgId}
                      onClick={() => {
                        if (activeFloatingMsgId) {
                          exportVoiceToMp3(activeFloatingMsgId);
                        }
                      }}
                      title="Export speech as full MP3 audio file"
                      style={{
                        background: "transparent",
                        border: "1px solid rgba(255,255,255,0.1)",
                        color: exportingAudioMsgId === activeFloatingMsgId ? "#3b82f6" : "var(--text-muted)",
                        borderRadius: 4,
                        padding: "3px 7px",
                        cursor: (!activeFloatingMsgId || exportingAudioMsgId === activeFloatingMsgId) ? "not-allowed" : "pointer",
                        fontSize: 10,
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 3,
                      }}
                    >
                      {exportingAudioMsgId === activeFloatingMsgId ? (
                        <>
                          <Loader2 size={10} className="spin" color="#3b82f6" />
                          <span>
                            {exportingAudioProgress && exportingAudioProgress.messageId === activeFloatingMsgId
                              ? `Exporting ${exportingAudioProgress.percent}%`
                              : "Exporting..."}
                          </span>
                        </>
                      ) : (
                        <>
                          <Download size={10} /> Export MP3
                        </>
                      )}
                    </button>

                    {/* 📐 視窗縮放把手提示 (Resize Grip Handle) */}
                    <div
                      title="可按住右下角自由拖曳調整視窗大小 (Drag to Resize Window)"
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        opacity: 0.45,
                        cursor: "nwse-resize",
                        padding: "1px 0 1px 2px",
                      }}
                    >
                      <svg width="10" height="10" viewBox="0 0 10 10" fill="none">
                        <path d="M9 1L1 9M9 5L5 9M9 9L9 9.01" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                      </svg>
                    </div>
                  </div>
                </div>
              </>
            )}
          </div>
        );
      })()}

    </div>
  );
}

export default App;
