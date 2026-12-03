import "./polyfills.js";
import express from "express";
import cors from "cors";
import path from "node:path";
import fs from "node:fs";
import https from "node:https";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

// 🛡️ Global crash guards: prevent unhandled exceptions or rejected promises from killing the server
process.on("uncaughtException", (err) => {
  console.error("[CRITICAL UNCAUGHT EXCEPTION]:", err?.stack || err);
});

process.on("unhandledRejection", (reason: any) => {
  console.error("[CRITICAL UNHANDLED REJECTION]:", reason?.stack || reason);
});
import { loadConfig, saveConfigToDisk } from "./config/index.js";
import { LoopConfig, MCPServerDef } from "./config/schema.js";
import { MCPClientManager } from "./mcp/client-manager.js";
import { ScopedMCPManager, MCPScope } from "./mcp/scoped-mcp-manager.js";
import { LoopOrchestrator } from "./engine/loop-orchestrator.js";
import { LLMClient } from "./llm/client.js";
import { getSandboxDir } from "./mcp/inprocess-tools.js";
import {
  saveConversationLog,
  listConversationLogs,
  parseConversationLog,
  renameConversationLog,
  deleteConversationLog,
  cloneConversationTurn,
  rollbackConversationTurn,
  saveConversationOrder,
  listWorkspaces,
  createWorkspace,
  deleteWorkspace,
  renameWorkspace,
  listCollections,
  createCollection,
  updateCollection,
  deleteCollection,
  toggleSessionInCollection,
  formatDateForFilename,
} from "./logger/conversation-logger.js";
import { DocumentManager } from "./documents/document-manager.js";
import { globalSkillManager } from "./skills/skill-manager.js";
import {
  extractSkillProposals,
  readReviewHistory,
  recordReviewDecision,
  removeRejectedEntry,
  appendRuleToAgentsMd,
} from "./skills/skill-extractor.js";
import {
  getUsers,
  saveUsers,
  toSafeUser,
  hashPassword,
  verifyPassword,
  checkRateLimit,
  recordFailedAttempt,
  resetFailedAttempts,
  generatePreAuthToken,
  verifyPreAuthToken,
  createSession,
  getSessions,
  saveSessions,
  parseCookies,
  getAuthenticatedUserFromCookie,
  generateTotpSetup,
  generateQrCodeDataUrl,
  verifyTotpToken,
  hashRecoveryCode,
  getUserDirs,
  SESSION_MAX_AGE_SECONDS,
} from "./auth/user-manager.js";
import { SafeUser } from "./auth/types.js";
import { EMBEDDED_FRONTEND } from "./server-embedded-assets.js";

const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 7009;

const app = express();

// 🛡️ 1. Security Headers & HSTS Middleware
app.use((req, res, next) => {
  // Prevent MIME type sniffing
  res.setHeader("X-Content-Type-Options", "nosniff");
  // Prevent Clickjacking (allow only sameorigin if embedded in trusted frame)
  res.setHeader("X-Frame-Options", "SAMEORIGIN");
  // Cross-Site Scripting filter
  res.setHeader("X-XSS-Protection", "1; mode=block");
  // Referrer Policy
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");

  // HSTS: Enforce HTTPS when running on secure connection or behind an SSL-terminating reverse proxy
  const isHttps = req.secure || req.headers["x-forwarded-proto"] === "https";
  if (isHttps) {
    res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains; preload");
  }
  next();
});

// 🛡️ 2. Controlled CORS policy & Preflight Handling
app.use(
  cors({
    origin: (origin, callback) => {
      // Allow requests with no origin (e.g., same-origin mobile apps, curl, server-side fetch)
      if (!origin) return callback(null, true);

      // Allow all origins (returning true dynamically reflects the requesting origin with credentials)
      return callback(null, true);
    },
    credentials: true,
    methods: ["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS", "HEAD"],
    allowedHeaders: ["Content-Type", "Authorization", "X-Requested-With", "Range", "Accept"],
    exposedHeaders: ["Content-Range", "X-Content-Range"],
    maxAge: 86400, // 24 hours preflight cache
  })
);
app.options(/(.*)/, cors());

app.use(express.json({ limit: "100mb" }));
app.use(express.urlencoded({ limit: "100mb", extended: true }));

// 1. Serve static frontend files from disk if folder exists (development mode)
const clientDistPath = path.resolve(process.cwd(), "frontend/dist");
if (fs.existsSync(clientDistPath)) {
  app.use(
    express.static(clientDistPath, {
      etag: false,
      lastModified: false,
      setHeaders: (res) => {
        res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
        res.setHeader("Pragma", "no-cache");
        res.setHeader("Expires", "0");
      },
    })
  );
}

// 2. Serve static files from embedded memory if available (standalone single binary fallback)
app.use((req, res, next) => {
  if (req.method !== "GET" && req.method !== "HEAD") return next();
  const urlPath = req.path;
  const asset = EMBEDDED_FRONTEND[urlPath];
  if (asset && asset.content) {
    res.setHeader("Content-Type", asset.contentType);
    return res.send(asset.content);
  }
  next();
});

let config: LoopConfig = loadConfig();
let mcpManager = new MCPClientManager();
let scopedMcpManager = new ScopedMCPManager(mcpManager);
let isInitialized = false;

// Initialize default users and directories
getUsers();

async function initMCP() {
  // 🛡️ Always close previous connections across all scopes first to prevent duplicate orphan processes
  await scopedMcpManager.closeAll();

  const servers: Record<string, MCPServerDef> = {};
  for (const [key, def] of Object.entries(config.mcpServers)) {
    if (def.args?.[0]?.startsWith("dist/") && def.args[0].endsWith(".js")) {
      const jsPath = path.resolve(process.cwd(), def.args[0]);
      const tsPath = def.args[0].replace(/^dist\//, "src/").replace(/\.js$/, ".ts");
      const fullTsPath = path.resolve(process.cwd(), tsPath);

      if (fs.existsSync(jsPath)) {
        // Built JS exists
        servers[key] = {
          ...def,
          command: "node",
          args: [jsPath, ...(def.args.slice(1) || [])],
        };
      } else if (fs.existsSync(fullTsPath)) {
        // Fall back to tsx in development mode
        servers[key] = {
          ...def,
          command: "npx",
          args: ["tsx", tsPath, ...(def.args.slice(1) || [])],
        };
      } else {
        // Standalone mode without dist/ folder: omit command so it activates in-process tools directly
        servers[key] = {
          ...def,
          command: "",
          args: [],
        };
      }
    } else {
      servers[key] = { ...def };
    }
  }
  await mcpManager.initialize(servers);
  isInitialized = true;
}

// Auth Helper Middleware
function getAuthContext(req: express.Request): { user: SafeUser | null; userNumber: string } {
  const user = getAuthenticatedUserFromCookie(req.headers.cookie);
  const userNumber = user?.userNumber || "00000";
  return { user, userNumber };
}

function requireAuth(req: express.Request, res: express.Response, next: express.NextFunction) {
  const { user } = getAuthContext(req);
  if (!user) {
    return res.status(401).json({ success: false, error: "Authentication required" });
  }
  next();
}

function requireAdmin(req: express.Request, res: express.Response, next: express.NextFunction) {
  const { user } = getAuthContext(req);
  if (!user || user.role !== "admin") {
    return res.status(403).json({ success: false, error: "Admin access required" });
  }
  next();
}

// ==========================================
// AUTHENTICATION & 2FA TOTP ENDPOINTS
// ==========================================

// 1. POST /api/auth/login (Step 1: Username & Password)
app.post("/api/auth/login", (req, res) => {
  try {
    const { username, password } = req.body;
    if (!username || !password) {
      return res.status(400).json({ success: false, error: "Username and password required." });
    }

    const cleanUsername = username.trim().toLowerCase();
    const rateCheck = checkRateLimit(cleanUsername);
    if (rateCheck.locked) {
      return res.status(429).json({
        success: false,
        error: `Too many failed attempts. Account locked for ${rateCheck.waitSeconds} seconds.`,
      });
    }

    const users = getUsers();
    const user = users.find((u) => u.username.toLowerCase() === cleanUsername && u.isActive);

    if (!user || !verifyPassword(password, user.passwordHash)) {
      recordFailedAttempt(cleanUsername);
      return res.status(401).json({ success: false, error: "Invalid username or password." });
    }

    resetFailedAttempts(cleanUsername);

    // If TOTP is enabled on this account -> Return Step 2 Challenge
    if (user.totpEnabled && user.totpSecret) {
      const preAuthToken = generatePreAuthToken(user.id, user.passwordHash);
      return res.json({
        success: true,
        step: "totp_required",
        userId: user.id,
        preAuthToken,
      });
    }

    // Direct Login (TOTP not active)
    user.lastLoginAt = new Date().toISOString();
    saveUsers(users);

    const sessionId = createSession(user);
    const isSecure = req.secure || req.headers["x-forwarded-proto"] === "https";
    res.setHeader(
      "Set-Cookie",
      `loop_session=${sessionId}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_MAX_AGE_SECONDS}${isSecure ? "; Secure" : ""}`
    );
    return res.json({
      success: true,
      user: toSafeUser(user),
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 2. POST /api/auth/2fa/challenge (Step 2: TOTP Code / Recovery Code verification)
app.post("/api/auth/2fa/challenge", (req, res) => {
  try {
    const { userId, code, preAuthToken } = req.body;
    if (!userId || !code || !preAuthToken) {
      return res.status(400).json({ success: false, error: "Missing 2FA verification parameters." });
    }

    const users = getUsers();
    const user = users.find((u) => u.id === Number(userId) && u.isActive);
    if (!user || !user.totpEnabled || !user.totpSecret) {
      return res.status(401).json({ success: false, error: "Invalid user or 2FA not configured." });
    }

    const isTokenValid = verifyPreAuthToken(preAuthToken, user.id, user.passwordHash);
    if (!isTokenValid) {
      return res.status(401).json({ success: false, error: "2FA session expired. Please log in again." });
    }

    const cleanCode = code.trim();
    let isVerified = false;

    // Check TOTP 6-digit code
    if (cleanCode.length === 6 && /^\d+$/.test(cleanCode)) {
      isVerified = verifyTotpToken(cleanCode, user.totpSecret);
    }

    // Check Emergency Recovery Code (e.g. "a1b2-c3d4")
    if (!isVerified && user.recoveryCodesHashed && user.recoveryCodesHashed.length > 0) {
      const codeHash = hashRecoveryCode(cleanCode);
      const codeIndex = user.recoveryCodesHashed.indexOf(codeHash);
      if (codeIndex !== -1) {
        // Consume one-time recovery code
        user.recoveryCodesHashed.splice(codeIndex, 1);
        isVerified = true;
      }
    }

    if (!isVerified) {
      return res.status(401).json({ success: false, error: "Invalid 2FA code or Recovery Code." });
    }

    user.lastLoginAt = new Date().toISOString();
    saveUsers(users);

    const sessionId = createSession(user);
    const isSecure = req.secure || req.headers["x-forwarded-proto"] === "https";
    res.setHeader(
      "Set-Cookie",
      `loop_session=${sessionId}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_MAX_AGE_SECONDS}${isSecure ? "; Secure" : ""}`
    );
    return res.json({
      success: true,
      user: toSafeUser(user),
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 3. GET /api/auth/me (Check current session)
app.get("/api/auth/me", (req, res) => {
  const { user } = getAuthContext(req);
  if (user) {
    res.json({ success: true, user });
  } else {
    res.json({ success: false, user: null });
  }
});

// 4. POST /api/auth/logout
app.post("/api/auth/logout", (req, res) => {
  const cookies = parseCookies(req.headers.cookie);
  const sessionId = cookies["loop_session"];
  if (sessionId) {
    const sessions = getSessions();
    delete sessions[sessionId];
    saveSessions(sessions);
  }
  res.setHeader("Set-Cookie", "loop_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0");
  res.json({ success: true, message: "Logged out successfully." });
});

// 5. POST /api/auth/change-password
app.post("/api/auth/change-password", requireAuth, (req, res) => {
  try {
    const { user: safeUser } = getAuthContext(req);
    const { currentPassword, newPassword } = req.body;
    if (!currentPassword || !newPassword || newPassword.length < 6) {
      return res.status(400).json({ success: false, error: "Password must be at least 6 characters." });
    }

    const users = getUsers();
    const user = users.find((u) => u.id === safeUser!.id);
    if (!user || !verifyPassword(currentPassword, user.passwordHash)) {
      return res.status(400).json({ success: false, error: "Current password is incorrect." });
    }

    user.passwordHash = hashPassword(newPassword);
    saveUsers(users);
    res.json({ success: true, message: "Password updated successfully." });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 6. GET /api/auth/2fa/status
app.get("/api/auth/2fa/status", requireAuth, (req, res) => {
  const { user: safeUser } = getAuthContext(req);
  const users = getUsers();
  const user = users.find((u) => u.id === safeUser!.id);
  res.json({
    success: true,
    enabled: !!user?.totpEnabled,
    remainingRecoveryCodes: user?.recoveryCodesHashed?.length || 0,
  });
});

// 7. POST /api/auth/2fa/setup (Generate secret, otpauth URL, QR code, and 10 recovery codes)
app.post("/api/auth/2fa/setup", requireAuth, async (req, res) => {
  try {
    const { user: safeUser } = getAuthContext(req);
    const users = getUsers();
    const user = users.find((u) => u.id === safeUser!.id);
    if (!user) return res.status(404).json({ success: false, error: "User not found." });

    const { secret, otpauthUrl, recoveryCodes } = generateTotpSetup(user.username);
    const qrCodeDataUrl = await generateQrCodeDataUrl(otpauthUrl);

    user.pendingTotpSecret = secret;
    user.pendingRecoveryCodesHashed = recoveryCodes.map((code) => hashRecoveryCode(code));
    saveUsers(users);

    res.json({
      success: true,
      secret,
      otpauthUrl,
      qrCode: qrCodeDataUrl,
      recoveryCodes,
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 8. POST /api/auth/2fa/verify (Activate 2FA after scanning)
app.post("/api/auth/2fa/verify", requireAuth, (req, res) => {
  try {
    const { user: safeUser } = getAuthContext(req);
    const { code } = req.body;
    if (!code) return res.status(400).json({ success: false, error: "Verification code required." });

    const users = getUsers();
    const user = users.find((u) => u.id === safeUser!.id);
    if (!user || !user.pendingTotpSecret) {
      return res.status(400).json({ success: false, error: "No pending 2FA setup found." });
    }

    const isValid = verifyTotpToken(code, user.pendingTotpSecret);
    if (!isValid) {
      return res.status(400).json({ success: false, error: "Invalid code. Please check your authenticator app." });
    }

    user.totpSecret = user.pendingTotpSecret;
    user.totpEnabled = true;
    user.recoveryCodesHashed = user.pendingRecoveryCodesHashed || [];
    delete user.pendingTotpSecret;
    delete user.pendingRecoveryCodesHashed;
    saveUsers(users);

    res.json({ success: true, message: "Two-factor authentication successfully enabled!" });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 9. POST /api/auth/2fa/disable
app.post("/api/auth/2fa/disable", requireAuth, (req, res) => {
  try {
    const { user: safeUser } = getAuthContext(req);
    const { code } = req.body;
    if (!code) return res.status(400).json({ success: false, error: "2FA code required to disable." });

    const users = getUsers();
    const user = users.find((u) => u.id === safeUser!.id);
    if (!user || !user.totpEnabled || !user.totpSecret) {
      return res.status(400).json({ success: false, error: "2FA is not enabled." });
    }

    const isValid = verifyTotpToken(code, user.totpSecret);
    if (!isValid) {
      return res.status(400).json({ success: false, error: "Invalid 2FA code." });
    }

    user.totpEnabled = false;
    user.totpSecret = null;
    user.recoveryCodesHashed = [];
    saveUsers(users);

    res.json({ success: true, message: "Two-factor authentication disabled." });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ==========================================
// USER MANAGEMENT ENDPOINTS (Admin Only)
// ==========================================

// 10. GET /api/users
app.get("/api/users", requireAdmin, (req, res) => {
  const users = getUsers().map(toSafeUser);
  res.json({ success: true, users });
});

// 11. POST /api/users (Create User with 5-digit userNumber)
app.post("/api/users", requireAdmin, (req, res) => {
  try {
    const { username, displayName, password, role } = req.body;
    if (!username || !password || password.length < 6) {
      return res.status(400).json({ success: false, error: "Username and password (min 6 chars) required." });
    }

    const cleanUsername = username.trim().toLowerCase();
    const users = getUsers();
    if (users.some((u) => u.username.toLowerCase() === cleanUsername)) {
      return res.status(400).json({ success: false, error: `Username "${cleanUsername}" already exists.` });
    }

    const nextId = users.reduce((max, u) => Math.max(max, u.id), 0) + 1;
    const assignedUserNumber = String(nextId - 1).padStart(5, "0");

    const newUser: any = {
      id: nextId,
      userNumber: assignedUserNumber,
      username: cleanUsername,
      displayName: displayName?.trim() || cleanUsername,
      passwordHash: hashPassword(password),
      role: role === "admin" ? "admin" : "user",
      isActive: true,
      totpSecret: null,
      totpEnabled: false,
      recoveryCodesHashed: [],
      usedTotpHashes: [],
      createdAt: new Date().toISOString(),
      lastLoginAt: null,
    };

    getUserDirs(assignedUserNumber);
    users.push(newUser);
    saveUsers(users);

    res.status(201).json({ success: true, user: toSafeUser(newUser) });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 12. PATCH /api/users/:id
app.patch("/api/users/:id", requireAdmin, (req, res) => {
  try {
    const userId = parseInt(req.params.id as string, 10);
    const { displayName, role, isActive } = req.body;

    const users = getUsers();
    const user = users.find((u) => u.id === userId);
    if (!user) return res.status(404).json({ success: false, error: "User not found." });

    if (user.id === 1 && isActive === false) {
      return res.status(400).json({ success: false, error: "Cannot deactivate primary admin." });
    }

    if (displayName !== undefined) user.displayName = displayName.trim();
    if (role !== undefined && ["admin", "user"].includes(role)) user.role = role;
    if (isActive !== undefined) user.isActive = !!isActive;

    saveUsers(users);
    res.json({ success: true, user: toSafeUser(user) });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 13. POST /api/users/:id/reset-password
app.post("/api/users/:id/reset-password", requireAdmin, (req, res) => {
  try {
    const userId = parseInt(req.params.id as string, 10);
    const { newPassword } = req.body;
    if (!newPassword || newPassword.length < 6) {
      return res.status(400).json({ success: false, error: "Password must be at least 6 characters." });
    }

    const users = getUsers();
    const user = users.find((u) => u.id === userId);
    if (!user) return res.status(404).json({ success: false, error: "User not found." });

    user.passwordHash = hashPassword(newPassword);
    saveUsers(users);
    res.json({ success: true, message: `Password reset successfully for ${user.username}.` });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 14. POST /api/users/:id/reset-2fa
app.post("/api/users/:id/reset-2fa", requireAdmin, (req, res) => {
  try {
    const userId = parseInt(req.params.id as string, 10);
    const users = getUsers();
    const user = users.find((u) => u.id === userId);
    if (!user) return res.status(404).json({ success: false, error: "User not found." });

    user.totpEnabled = false;
    user.totpSecret = null;
    user.recoveryCodesHashed = [];
    delete user.pendingTotpSecret;
    delete user.pendingRecoveryCodesHashed;
    saveUsers(users);

    res.json({ success: true, message: `2FA reset for ${user.username}.` });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 15. DELETE /api/users/:id (Delete User - Admin Only)
app.delete("/api/users/:id", requireAdmin, (req, res) => {
  try {
    const { user: authUser } = getAuthContext(req);
    const targetId = parseInt(req.params.id as string, 10);
    if (isNaN(targetId)) return res.status(400).json({ success: false, error: "Invalid user ID." });

    if (targetId === authUser?.id) {
      return res.status(400).json({ success: false, error: "Cannot delete your own admin account." });
    }

    const users = getUsers();
    const userIndex = users.findIndex((u) => u.id === targetId);
    if (userIndex === -1) return res.status(404).json({ success: false, error: "User not found." });

    const deletedUser = users.splice(userIndex, 1)[0];
    saveUsers(users);

    // Clean active sessions for this user
    const sessions = getSessions();
    for (const [sid, sess] of Object.entries(sessions)) {
      if (sess.userId === targetId) {
        delete sessions[sid];
      }
    }
    saveSessions(sessions);

    res.json({ success: true, message: `User @${deletedUser.username} deleted successfully.` });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ==========================================
// CORE SYSTEM CONFIG & MCP ENDPOINTS
// ==========================================

// 1. Get Configuration & Status
app.get("/api/config", (req, res) => {
  config = loadConfig();
  const maskedKey = config.llm.apiKey
    ? (config.llm.apiKey.length > 8 ? `${config.llm.apiKey.slice(0, 6)}...****` : "****")
    : "";

  const maskedVoiceKey = config.voice?.apiKey
    ? (config.voice.apiKey.length > 8 ? `${config.voice.apiKey.slice(0, 6)}...****` : "****")
    : "";

  const safeModels = (config.models || []).map((m) => ({
    ...m,
    apiKey: m.apiKey
      ? (m.apiKey.length > 8 ? `${m.apiKey.slice(0, 6)}...****` : "****")
      : "",
  }));

  const safeConfig = {
    ...config,
    llm: {
      ...config.llm,
      apiKey: maskedKey,
    },
    models: safeModels,
    activeModelId: config.activeModelId,
    voice: {
      baseUrl: config.voice?.baseUrl || "https://api.minimaxi.com/v1",
      apiKey: maskedVoiceKey,
      model: config.voice?.model || "speech-2.8-hd",
      voiceId: config.voice?.voiceId || "Cantonese_CuteGirl",
      speed: config.voice?.speed ?? 1.0,
      enabled: config.voice?.enabled ?? true,
    },
    tools: mcpManager.getOpenAITools(),
    discoveredTools: mcpManager.getDiscoveredTools(),
  };
  res.json(safeConfig);
});

// 2. Update Configuration, Persist to Disk, and Hot-Reload MCP Servers
app.post("/api/config", requireAuth, async (req, res) => {
  try {
    const updates = req.body;

    if (updates.models && Array.isArray(updates.models)) {
      const existingModelsMap = new Map<string, any>(
        (config.models || []).map((m) => [m.id, m])
      );
      config.models = updates.models.map((m: any) => {
        const existing = existingModelsMap.get(m.id);
        const isMasked = m.apiKey?.includes("...****") || m.apiKey === "****";
        return {
          ...m,
          apiKey: isMasked ? (existing?.apiKey || "") : (m.apiKey ?? ""),
        };
      });
    }

    if (updates.activeModelId) {
      config.activeModelId = updates.activeModelId;
      const matchedProfile = (config.models || []).find((m) => m.id === updates.activeModelId);
      if (matchedProfile) {
        config.llm = {
          baseUrl: matchedProfile.baseUrl || config.llm.baseUrl,
          apiKey: matchedProfile.apiKey || config.llm.apiKey,
          model: matchedProfile.model || config.llm.model,
          temperature: matchedProfile.temperature ?? config.llm.temperature,
          maxTokens: matchedProfile.maxTokens ?? config.llm.maxTokens,
          supportsVision: matchedProfile.supportsVision ?? config.llm.supportsVision ?? true,
        };
      }
    }

    if (updates.llm) {
      const isMasked = updates.llm.apiKey?.includes("...****") || updates.llm.apiKey === "****";
      const newApiKey = isMasked ? config.llm.apiKey : updates.llm.apiKey;

      config.llm = {
        ...config.llm,
        ...updates.llm,
        apiKey: newApiKey || config.llm.apiKey,
      };

      // Also update currently active model profile in models array if present
      if (config.activeModelId && config.models) {
        const idx = config.models.findIndex((m) => m.id === config.activeModelId);
        if (idx !== -1) {
          config.models[idx] = {
            ...config.models[idx],
            baseUrl: config.llm.baseUrl,
            apiKey: config.llm.apiKey,
            model: config.llm.model,
            temperature: config.llm.temperature,
            maxTokens: config.llm.maxTokens,
            supportsVision: config.llm.supportsVision ?? true,
          };
        }
      }
    }
    if (updates.voice) {
      const isMasked = updates.voice.apiKey?.includes("...****") || updates.voice.apiKey === "****";
      const newVoiceKey = isMasked ? (config.voice?.apiKey || "") : updates.voice.apiKey;

      config.voice = {
        baseUrl: updates.voice.baseUrl || config.voice?.baseUrl || "https://api.minimaxi.com/v1",
        apiKey: newVoiceKey !== undefined ? newVoiceKey : (config.voice?.apiKey || ""),
        model: updates.voice.model || config.voice?.model || "speech-2.8-hd",
        voiceId: updates.voice.voiceId || config.voice?.voiceId || "Cantonese_CuteGirl",
        speed: updates.voice.speed ?? config.voice?.speed ?? 1.0,
        enabled: updates.voice.enabled ?? config.voice?.enabled ?? true,
      };
    }
    if (updates.prompts) {
      config.prompts = { ...config.prompts, ...updates.prompts };
    }
    if (updates.maxLoopIterations) {
      config.maxLoopIterations = updates.maxLoopIterations;
    }
    if (updates.mcpServers) {
      config.mcpServers = updates.mcpServers;
      await initMCP();
    }

    // Persist changes directly to minibot.config.json
    saveConfigToDisk(config);

    const maskedKey = config.llm.apiKey
      ? (config.llm.apiKey.length > 8 ? `${config.llm.apiKey.slice(0, 6)}...****` : "****")
      : "";

    const maskedVoiceKey = config.voice?.apiKey
      ? (config.voice.apiKey.length > 8 ? `${config.voice.apiKey.slice(0, 6)}...****` : "****")
      : "";

    const safeModels = (config.models || []).map((m) => ({
      ...m,
      apiKey: m.apiKey
        ? (m.apiKey.length > 8 ? `${m.apiKey.slice(0, 6)}...****` : "****")
        : "",
    }));

    res.json({
      success: true,
      config: {
        ...config,
        llm: {
          ...config.llm,
          apiKey: maskedKey,
        },
        models: safeModels,
        activeModelId: config.activeModelId,
        voice: {
          ...config.voice,
          apiKey: maskedVoiceKey,
        },
        tools: mcpManager.getOpenAITools(),
        discoveredTools: mcpManager.getDiscoveredTools(),
      },
    });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// 3. List Discovered MCP Tools (Scoped to Current Context)
app.get("/api/tools", async (req, res) => {
  try {
    const { userNumber } = getAuthContext(req);
    const workspace = (req.query.workspace as string) || "default";

    const tools = await scopedMcpManager.getOpenAIToolsForContext(workspace, userNumber);
    const discoveredTools = await scopedMcpManager.getDiscoveredToolsForContext(workspace, userNumber);

    res.json({ tools, discoveredTools });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 3.0. List Configured MCP Servers across System, User Global, and User Workspace Local
app.get("/api/mcp/servers", requireAuth, async (req, res) => {
  try {
    const { userNumber } = getAuthContext(req);
    const workspace = (req.query.workspace as string) || "default";

    const systemServers = config.mcpServers || {};
    const userServers = scopedMcpManager.readUserServers(userNumber);
    const workspaceServers = scopedMcpManager.readWorkspaceServers(workspace, userNumber);

    res.json({
      success: true,
      workspace,
      userNumber,
      servers: {
        system: systemServers,
        user: userServers,
        workspace: workspaceServers,
      },
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 3a. Dynamically Install / Register an MCP Server at Runtime with Scope (system | user | workspace)
app.post("/api/tools/install", requireAuth, async (req, res) => {
  try {
    const { user, userNumber } = getAuthContext(req);
    const {
      name,
      command,
      args = [],
      url,
      headers,
      env,
      description,
      scope = "system",
      workspace = "default",
    } = req.body;

    if (!name || typeof name !== "string") {
      return res.status(400).json({ success: false, error: "Server name is required." });
    }

    const serverDef: MCPServerDef = {
      type: url ? "streamable-http" : "stdio",
      command: command || undefined,
      args: Array.isArray(args) ? args : [],
      url: url || undefined,
      headers: headers || undefined,
      env: env || undefined,
      description: description || undefined,
      enabled: true,
      strictSSL: false,
    };

    if (scope === "workspace") {
      // 1. Workspace Local Scope
      const current = scopedMcpManager.readWorkspaceServers(workspace, userNumber);
      current[name] = serverDef;
      scopedMcpManager.saveWorkspaceServers(current, workspace, userNumber);
      await scopedMcpManager.reloadScope("workspace", workspace, userNumber);
    } else if (scope === "user") {
      // 2. User Global Scope
      const current = scopedMcpManager.readUserServers(userNumber);
      current[name] = serverDef;
      scopedMcpManager.saveUserServers(current, userNumber);
      await scopedMcpManager.reloadScope("user", workspace, userNumber);
    } else {
      // 3. System Global Scope (Requires admin or default user)
      if (user && user.role !== "admin" && user.userNumber !== "00000") {
        return res.status(403).json({ success: false, error: "Admin role required to configure System Global MCP servers." });
      }

      const result = await mcpManager.registerServerDynamically(name, serverDef);
      if (!result.success) {
        return res.status(500).json({ success: false, error: result.error || "Failed to register MCP server." });
      }

      config.mcpServers[name] = serverDef;
      try {
        saveConfigToDisk(config);
      } catch (saveErr: any) {
        console.warn("[Config] Note: Could not persist new server to disk:", saveErr.message);
      }
    }

    const contextTools = await scopedMcpManager.getDiscoveredToolsForContext(workspace, userNumber);

    res.json({
      success: true,
      serverName: name,
      scope,
      workspace,
      totalTools: contextTools.length,
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 3b. Dynamically Unregister an MCP Server from a specific Scope
app.delete("/api/tools/:serverName", requireAuth, async (req, res) => {
  try {
    const { user, userNumber } = getAuthContext(req);
    const serverName = String(req.params.serverName);
    const scope = (req.query.scope as MCPScope) || "system";
    const workspace = (req.query.workspace as string) || "default";

    if (scope === "workspace") {
      const current = scopedMcpManager.readWorkspaceServers(workspace, userNumber);
      if (current[serverName]) {
        delete current[serverName];
        scopedMcpManager.saveWorkspaceServers(current, workspace, userNumber);
        await scopedMcpManager.reloadScope("workspace", workspace, userNumber);
      }
    } else if (scope === "user") {
      const current = scopedMcpManager.readUserServers(userNumber);
      if (current[serverName]) {
        delete current[serverName];
        scopedMcpManager.saveUserServers(current, userNumber);
        await scopedMcpManager.reloadScope("user", workspace, userNumber);
      }
    } else {
      if (user && user.role !== "admin" && user.userNumber !== "00000") {
        return res.status(403).json({ success: false, error: "Admin role required to delete System Global MCP servers." });
      }
      await mcpManager.unregisterServer(serverName);
      if (config.mcpServers[serverName]) {
        delete config.mcpServers[serverName];
        try {
          saveConfigToDisk(config);
        } catch {}
      }
    }

    const contextTools = await scopedMcpManager.getDiscoveredToolsForContext(workspace, userNumber);

    res.json({
      success: true,
      serverName,
      scope,
      totalTools: contextTools.length,
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 3c. Change / Migrate MCP Server Scope (Workspace <-> User <-> System)
app.post("/api/mcp/servers/change-scope", requireAuth, async (req, res) => {
  try {
    const { user, userNumber } = getAuthContext(req);
    const { serverName, fromScope, toScope, workspace = "default" } = req.body;

    if (!serverName || !fromScope || !toScope) {
      return res.status(400).json({ success: false, error: "serverName, fromScope, and toScope are required." });
    }

    if (fromScope === toScope) {
      return res.json({ success: true, message: "Server is already in target scope." });
    }

    // Role check for System Global scope
    if ((fromScope === "system" || toScope === "system") && user && user.role !== "admin" && userNumber !== "00000") {
      return res.status(403).json({ success: false, error: "Admin role required to modify System Global MCP servers." });
    }

    // 1. Extract and remove from fromScope (or find across scopes if fromScope is "disabled")
    let targetDef: MCPServerDef | null = null;
    let actualFromScope = fromScope;

    if (fromScope === "workspace") {
      const current = scopedMcpManager.readWorkspaceServers(workspace, userNumber);
      targetDef = current[serverName] || null;
      if (targetDef) {
        delete current[serverName];
        scopedMcpManager.saveWorkspaceServers(current, workspace, userNumber);
        await scopedMcpManager.reloadScope("workspace", workspace, userNumber);
      }
    } else if (fromScope === "user") {
      const current = scopedMcpManager.readUserServers(userNumber);
      targetDef = current[serverName] || null;
      if (targetDef) {
        delete current[serverName];
        scopedMcpManager.saveUserServers(current, userNumber);
        await scopedMcpManager.reloadScope("user", workspace, userNumber);
      }
    } else if (fromScope === "system") {
      targetDef = config.mcpServers[serverName] || null;
      if (targetDef) {
        delete config.mcpServers[serverName];
        try {
          saveConfigToDisk(config);
        } catch {}
        await mcpManager.unregisterServer(serverName);
      }
    } else if (fromScope === "disabled") {
      // Find server in workspace, user, or system scopes
      const wsServers = scopedMcpManager.readWorkspaceServers(workspace, userNumber);
      if (wsServers[serverName]) {
        targetDef = wsServers[serverName];
        actualFromScope = "workspace";
        delete wsServers[serverName];
        scopedMcpManager.saveWorkspaceServers(wsServers, workspace, userNumber);
        await scopedMcpManager.reloadScope("workspace", workspace, userNumber);
      } else {
        const uServers = scopedMcpManager.readUserServers(userNumber);
        if (uServers[serverName]) {
          targetDef = uServers[serverName];
          actualFromScope = "user";
          delete uServers[serverName];
          scopedMcpManager.saveUserServers(uServers, userNumber);
          await scopedMcpManager.reloadScope("user", workspace, userNumber);
        } else if (config.mcpServers[serverName]) {
          targetDef = config.mcpServers[serverName];
          actualFromScope = "system";
          delete config.mcpServers[serverName];
          try {
            saveConfigToDisk(config);
          } catch {}
          await mcpManager.unregisterServer(serverName);
        }
      }
    }

    if (!targetDef) {
      return res.status(404).json({ success: false, error: `Server "${serverName}" not found.` });
    }

    // Role check for System Global scope if moving to or from system
    if ((actualFromScope === "system" || toScope === "system") && user && user.role !== "admin" && userNumber !== "00000") {
      return res.status(403).json({ success: false, error: "Admin role required to modify System Global MCP servers." });
    }

    // 2. Insert into toScope or handle disabled
    if (toScope === "disabled") {
      targetDef.enabled = false;
      const saveScope = actualFromScope === "disabled" ? "workspace" : actualFromScope;
      if (saveScope === "workspace") {
        const current = scopedMcpManager.readWorkspaceServers(workspace, userNumber);
        current[serverName] = targetDef;
        scopedMcpManager.saveWorkspaceServers(current, workspace, userNumber);
        await scopedMcpManager.reloadScope("workspace", workspace, userNumber);
      } else if (saveScope === "user") {
        const current = scopedMcpManager.readUserServers(userNumber);
        current[serverName] = targetDef;
        scopedMcpManager.saveUserServers(current, userNumber);
        await scopedMcpManager.reloadScope("user", workspace, userNumber);
      } else {
        config.mcpServers[serverName] = targetDef;
        try {
          saveConfigToDisk(config);
        } catch {}
        await mcpManager.unregisterServer(serverName);
      }
    } else if (toScope === "workspace") {
      targetDef.enabled = true;
      const current = scopedMcpManager.readWorkspaceServers(workspace, userNumber);
      current[serverName] = targetDef;
      scopedMcpManager.saveWorkspaceServers(current, workspace, userNumber);
      await scopedMcpManager.reloadScope("workspace", workspace, userNumber);
    } else if (toScope === "user") {
      targetDef.enabled = true;
      const current = scopedMcpManager.readUserServers(userNumber);
      current[serverName] = targetDef;
      scopedMcpManager.saveUserServers(current, userNumber);
      await scopedMcpManager.reloadScope("user", workspace, userNumber);
    } else if (toScope === "system") {
      targetDef.enabled = true;
      config.mcpServers[serverName] = targetDef;
      try {
        saveConfigToDisk(config);
      } catch {}
      await mcpManager.registerServerDynamically(serverName, targetDef);
    }

    const contextTools = await scopedMcpManager.getDiscoveredToolsForContext(workspace, userNumber);

    res.json({
      success: true,
      serverName,
      fromScope,
      toScope,
      workspace,
      totalTools: contextTools.length,
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ==========================================
// 3c. Dual-Scope Skills Endpoints (Global & Per-Workspace)
// ==========================================
app.get("/api/skills", requireAuth, (req, res) => {
  try {
    const { userNumber } = getAuthContext(req);
    const workspace = String(req.query.workspace || "default");
    const skills = globalSkillManager.listAvailableSkills(workspace, userNumber);
    res.json({ success: true, skills, workspace });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get("/api/skills/content", requireAuth, (req, res) => {
  try {
    const { userNumber } = getAuthContext(req);
    const skillName = String(req.query.name || "");
    const workspace = String(req.query.workspace || "default");
    if (!skillName) return res.status(400).json({ success: false, error: "Skill name required." });

    const content = globalSkillManager.getSkillContent(skillName, workspace, userNumber);
    if (!content) return res.status(404).json({ success: false, error: "Skill not found." });

    res.json({ success: true, name: skillName, content });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post("/api/skills", requireAuth, (req, res) => {
  try {
    const { userNumber } = getAuthContext(req);
    const { name, content, scope = "global", workspace = "default" } = req.body;
    if (!name || !content) {
      return res.status(400).json({ success: false, error: "Name and content are required." });
    }

    const result = globalSkillManager.saveSkill(name, content, scope, workspace, userNumber);
    if (!result.success) {
      return res.status(400).json({ success: false, error: result.error });
    }

    res.json({ success: true, name, scope, workspace, filePath: result.filePath });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.delete("/api/skills/:name", requireAuth, (req, res) => {
  try {
    const { userNumber } = getAuthContext(req);
    const skillName = String(req.params.name || "");
    const workspace = String(req.query.workspace || "default");
    if (!skillName) return res.status(400).json({ success: false, error: "Skill name required." });

    const result = globalSkillManager.deleteSkill(skillName, workspace, userNumber);
    if (!result.success) {
      return res.status(400).json({ success: false, error: result.error });
    }

    res.json({ success: true, name: skillName, workspace });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post("/api/skills/toggle", requireAuth, (req, res) => {
  try {
    const { userNumber } = getAuthContext(req);
    const { name, enabled = true, workspace = "default" } = req.body;
    if (!name) return res.status(400).json({ success: false, error: "Skill name required." });

    const result = globalSkillManager.toggleSkill(String(name), Boolean(enabled), workspace, userNumber);
    res.json({ success: result.success, name, disabled: result.disabled, workspace });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post("/api/skills/scope", requireAuth, (req, res) => {
  try {
    const { userNumber } = getAuthContext(req);
    const { name, targetScope, workspace = "default" } = req.body;
    if (!name || !targetScope) {
      return res.status(400).json({ success: false, error: "Name and targetScope ('global' | 'user' | 'workspace') are required." });
    }

    if (!["global", "user", "workspace"].includes(targetScope)) {
      return res.status(400).json({ success: false, error: `Invalid targetScope "${targetScope}". Must be 'global', 'user', or 'workspace'.` });
    }

    const result = globalSkillManager.moveSkillScope(String(name), targetScope as any, workspace, userNumber);
    if (!result.success) {
      return res.status(400).json({ success: false, error: result.error });
    }

    res.json({
      success: true,
      name,
      oldScope: result.oldScope,
      newScope: result.newScope,
      filePath: result.filePath,
      workspace,
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 3c-2. Human-Triggered Skill Extraction & Approval Endpoints
app.post("/api/skills/extract", requireAuth, async (req, res) => {
  try {
    const { userNumber } = getAuthContext(req);
    const {
      workspace = "default",
      mode = "current",
      userOnly = false,
      messages = [],
      userHint = "",
    } = req.body || {};

    const result = await extractSkillProposals({
      workspace: String(workspace),
      userNumber,
      mode: mode === "workspace_recent" ? "workspace_recent" : "current",
      userOnly: Boolean(userOnly),
      messages: Array.isArray(messages) ? messages : [],
      userHint: typeof userHint === "string" ? userHint : "",
      config,
    });

    const history = readReviewHistory(String(workspace), userNumber);
    res.json({
      success: true,
      ...result,
      history,
    });
  } catch (err: any) {
    console.error("[SkillExtractor] Failed to extract skills:", err);
    res.status(500).json({ success: false, error: err.message || "Skill extraction failed." });
  }
});

app.get("/api/skills/review-history", requireAuth, (req, res) => {
  try {
    const { userNumber } = getAuthContext(req);
    const workspace = String(req.query.workspace || "default");
    const history = readReviewHistory(workspace, userNumber);
    res.json({ success: true, history, workspace });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post("/api/skills/review-decision", requireAuth, (req, res) => {
  try {
    const { userNumber } = getAuthContext(req);
    const {
      workspace = "default",
      id = `prop-${Date.now()}`,
      kind = "skill",
      name,
      title,
      scope = "workspace",
      content = "",
      rationale = "",
      decision,
    } = req.body || {};

    if (!name || !["accepted", "rejected"].includes(decision)) {
      return res.status(400).json({
        success: false,
        error: "Name and valid decision ('accepted' | 'rejected') are required.",
      });
    }

    const validScope: "workspace" | "user" | "global" =
      scope === "global" || scope === "user" || scope === "workspace" ? scope : "workspace";
    const validKind: "skill" | "update_skill" | "rule" =
      kind === "rule" ? "rule" : kind === "update_skill" ? "update_skill" : "skill";

    let filePath: string | undefined;

    if (decision === "accepted") {
      if (!content || !String(content).trim()) {
        return res.status(400).json({ success: false, error: "Content is required to approve and save." });
      }
      if (validKind === "rule") {
        const ruleRes = appendRuleToAgentsMd(String(title || name), String(content));
        if (!ruleRes.success) {
          return res.status(500).json({ success: false, error: ruleRes.error || "Failed to append rule to AGENTS.md" });
        }
        filePath = ruleRes.filePath;
      } else {
        const saveRes = globalSkillManager.saveSkill(
          String(name),
          String(content),
          validScope,
          String(workspace),
          userNumber
        );
        if (!saveRes.success) {
          return res.status(400).json({ success: false, error: saveRes.error || "Failed to save skill" });
        }
        filePath = saveRes.filePath;
      }
    }

    const history = recordReviewDecision(String(workspace), userNumber, {
      id: String(id),
      name: String(name),
      title: String(title || name),
      kind: validKind,
      scope: validKind === "rule" ? undefined : validScope,
      decision,
      rationale: rationale ? String(rationale) : undefined,
    });

    res.json({
      success: true,
      decision,
      kind: validKind,
      name,
      scope: validScope,
      filePath,
      history,
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post("/api/skills/review-history/clear-rejected", requireAuth, (req, res) => {
  try {
    const { userNumber } = getAuthContext(req);
    const { workspace = "default", id } = req.body || {};
    const history = removeRejectedEntry(String(workspace), userNumber, id ? String(id) : undefined);
    res.json({ success: true, history });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ==========================================
// 3d. AGENTS.md Multi-Agent Rules Endpoints
// ==========================================
app.get("/api/agents-rules", requireAuth, (req, res) => {
  try {
    const agentsMdPath = path.resolve(process.cwd(), "AGENTS.md");
    let content = "";
    if (fs.existsSync(agentsMdPath)) {
      content = fs.readFileSync(agentsMdPath, "utf-8");
    }
    res.json({ success: true, content });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post("/api/agents-rules", requireAuth, (req, res) => {
  try {
    const { content } = req.body;
    if (typeof content !== "string") {
      return res.status(400).json({ success: false, error: "Content must be a string." });
    }
    const agentsMdPath = path.resolve(process.cwd(), "AGENTS.md");
    fs.writeFileSync(agentsMdPath, content, "utf-8");
    res.json({ success: true, message: "AGENTS.md rules updated successfully." });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ==========================================
// 3e. Preset Prompts Local Disk JSON Storage
// ==========================================
const PRESET_PROMPTS_FILE = path.resolve(process.cwd(), "config", "preset-prompts.json");

app.get("/api/preset-prompts", requireAuth, (req, res) => {
  try {
    if (!fs.existsSync(PRESET_PROMPTS_FILE)) {
      const defaultPresets = [
        {
          id: "code-review",
          title: "🔍 Code Review & Refactor",
          prompt: "Please perform a comprehensive code review on the provided code/files. Focus on:\n1. Potential bugs, edge cases, and concurrency risks\n2. Performance bottlenecks and memory leaks\n3. Code readability, idiomatic style, and maintainability\n4. Specific refactoring suggestions with diff/code examples"
        },
        {
          id: "debug-fix",
          title: "🐞 Debug & Root Cause Analysis",
          prompt: "Please help diagnose and fix the following issue:\n1. Analyze the root cause and failure chain based on logs/error stack\n2. Pinpoint the exact faulty files and lines\n3. Provide the minimal, cleanest fix without breaking existing functionality\n4. Recommend preventive checks or regression tests"
        },
        {
          id: "arch-diagram",
          title: "🏗️ System Architecture & Diagram",
          prompt: "Please break down the system architecture for this feature/service. Detail:\n1. Core components and their specific responsibilities\n2. Data flow and inter-service communication protocols\n3. An Editorial SVG architecture diagram or Mermaid flowchart visualizing the topology\n4. Key scalability and high-availability considerations"
        },
        {
          id: "tech-spec",
          title: "📝 Technical Design Specification",
          prompt: "Please draft a structured Technical Design Spec (RFC) for this project:\n- Background & Business Objective\n- Non-Goals\n- Architecture & Component Design\n- Data Schema / API Contracts\n- Security, 2FA, and Audit Considerations\n- Rollout, Migration, and Rollback Plan"
        },
        {
          id: "unit-tests",
          title: "⚡ Generate Unit & Integration Tests",
          prompt: "Please write high-coverage unit and edge-case integration tests for this implementation:\n1. Happy path scenarios\n2. Edge cases (null/undefined, boundary values, network timeouts)\n3. Error handling and fail-fast behaviors\n4. Clear assertions and mock setups"
        }
      ];
      fs.mkdirSync(path.dirname(PRESET_PROMPTS_FILE), { recursive: true });
      fs.writeFileSync(PRESET_PROMPTS_FILE, JSON.stringify(defaultPresets, null, 2), "utf-8");
      return res.json({ success: true, prompts: defaultPresets });
    }
    const raw = fs.readFileSync(PRESET_PROMPTS_FILE, "utf-8");
    const prompts = JSON.parse(raw);
    res.json({ success: true, prompts });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post("/api/preset-prompts", requireAuth, (req, res) => {
  try {
    const { prompts } = req.body;
    if (!Array.isArray(prompts)) {
      return res.status(400).json({ success: false, error: "Prompts must be an array." });
    }
    fs.mkdirSync(path.dirname(PRESET_PROMPTS_FILE), { recursive: true });
    fs.writeFileSync(PRESET_PROMPTS_FILE, JSON.stringify(prompts, null, 2), "utf-8");
    res.json({ success: true, message: "Preset prompts saved successfully to local disk." });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});




// 3b. Server-side LLM Proxy & Health Test (Bypasses all client-side CORS and protects API keys)
app.post("/api/llm/completions", requireAuth, async (req, res) => {
  try {
    const { messages, tools, model, temperature, maxTokens } = req.body;
    if (!messages || !Array.isArray(messages)) {
      return res.status(400).json({ error: "messages array is required" });
    }
    const client = new LLMClient({
      ...config.llm,
      model: model || config.llm.model,
      temperature: temperature ?? config.llm.temperature,
      maxTokens: maxTokens ?? config.llm.maxTokens,
    });
    const completion = await client.createChatCompletion(messages, tools);
    res.json(completion);
  } catch (err: any) {
    console.error("[LLM Proxy Error]:", err.message);
    res.status(500).json({ error: err.message });
  }
});

app.all("/api/llm/test", async (req, res) => {
  try {
    const payload = req.method === "POST" ? req.body : req.query;
    let targetLLM = { ...config.llm };

    if (payload?.modelId && Array.isArray(config.models)) {
      const profile = config.models.find((m) => m.id === payload.modelId);
      if (profile) {
        targetLLM = {
          baseUrl: profile.baseUrl || targetLLM.baseUrl,
          apiKey: profile.apiKey || targetLLM.apiKey,
          model: profile.model || targetLLM.model,
          temperature: profile.temperature ?? targetLLM.temperature,
          maxTokens: profile.maxTokens ?? targetLLM.maxTokens,
          supportsVision: profile.supportsVision ?? targetLLM.supportsVision ?? true,
        };
      }
    } else if (payload?.baseUrl || payload?.model) {
      targetLLM = {
        baseUrl: payload.baseUrl || targetLLM.baseUrl,
        apiKey: payload.apiKey && !payload.apiKey.includes("...****") && payload.apiKey !== "****" ? payload.apiKey : targetLLM.apiKey,
        model: payload.model || targetLLM.model,
        temperature: parseFloat(payload.temperature) || targetLLM.temperature,
        maxTokens: parseInt(payload.maxTokens, 10) || targetLLM.maxTokens,
        supportsVision: payload.supportsVision !== undefined ? Boolean(payload.supportsVision) : (targetLLM.supportsVision ?? true),
      };
    }

    const client = new LLMClient(targetLLM);
    const result = await client.createChatCompletion([
      { role: "user", content: "Reply with 'LLM connection successful'" },
    ]);
    const message = result.choices[0]?.message?.content || "";
    res.json({ success: true, message, model: targetLLM.model, baseUrl: targetLLM.baseUrl });
  } catch (err: any) {
    console.error("[LLM Test Connection Error]:", err?.message || err);
    res.status(500).json({
      success: false,
      error: err?.message || "Failed to establish LLM connection",
      details: err?.error || err?.status || undefined,
    });
  }
});

// 3c. Text-to-Speech (TTS) via MiniMax Speech-2.8-HD (Cantonese & multilingual neural voice)
app.post("/api/tts", requireAuth, async (req, res) => {
  try {
    const { text, voiceId = "Cantonese_CuteGirl", speed = 1.0, pitch = 0, vol = 1.0, timeout = 30 } = req.body;
    if (!text || typeof text !== "string" || !text.trim()) {
      return res.status(400).json({ success: false, error: "Text is required for TTS synthesis" });
    }

    // Dynamic timeout limit: between 5 and 120 seconds (default 30s)
    const timeoutSec = Math.max(5, Math.min(120, Number(timeout) || 30));

    // Use dedicated voice.apiKey if configured, otherwise fallback to llm.apiKey
    const apiKey = (config.voice?.apiKey && config.voice.apiKey.trim()) || config.llm.apiKey;
    if (!apiKey) {
      return res.status(500).json({ success: false, error: "MiniMax Voice API key not configured on server" });
    }

    const requestT2A = (targetVoiceId: string): Promise<Buffer> => {
      return new Promise((resolve, reject) => {
        const postData = JSON.stringify({
          model: "speech-2.8-hd",
          text: text.trim(),
          stream: false,
          voice_setting: {
            voice_id: targetVoiceId,
            speed: Number(speed) || 1.0,
            vol: Number(vol) || 1.0,
            pitch: Math.round(Number(pitch)) || 0,
          },
          audio_setting: {
            sample_rate: 24000,
            bitrate: 64000,
            format: "mp3",
            channel: 1,
          },
        });

        const ttsReq = https.request(
          "https://api.minimaxi.com/v1/t2a_v2",
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${apiKey}`,
              "Content-Length": Buffer.byteLength(postData),
            },
          },
          (ttsRes) => {
            let rawBody = "";
            ttsRes.on("data", (chunk) => {
              rawBody += chunk;
            });

            ttsRes.on("end", () => {
              try {
                const parsed = JSON.parse(rawBody);
                if (parsed.base_resp && parsed.base_resp.status_code !== 0) {
                  const err: any = new Error(parsed.base_resp.status_msg || "MiniMax TTS failed");
                  err.statusCode = parsed.base_resp.status_code;
                  return reject(err);
                }

                if (parsed.data && parsed.data.audio) {
                  const audioBuffer = Buffer.from(parsed.data.audio, "hex");
                  return resolve(audioBuffer);
                }

                return reject(new Error("No audio data received from MiniMax"));
              } catch (parseErr: any) {
                return reject(new Error(`Invalid response from MiniMax: ${parseErr.message}`));
              }
            });
          }
        );

        ttsReq.on("error", (err) => {
          reject(err);
        });

        ttsReq.setTimeout(timeoutSec * 1000, () => {
          ttsReq.destroy(new Error(`MiniMax Voice API request timed out after ${timeoutSec} seconds`));
        });

        ttsReq.write(postData);
        ttsReq.end();
      });
    };

    // 🛡️ Automatic Rate-Limit Retry (MiniMax RPM backoff)
    const requestT2AWithRetry = async (targetVoiceId: string, maxRetries = 3): Promise<Buffer> => {
      let attempt = 0;
      while (true) {
        attempt++;
        try {
          return await requestT2A(targetVoiceId);
        } catch (err: any) {
          const errMsg = String(err?.message || "");
          const isRateLimit =
            errMsg.toLowerCase().includes("rate limit") ||
            errMsg.toLowerCase().includes("rpm") ||
            err?.statusCode === 1004 ||
            err?.statusCode === 1002 ||
            err?.statusCode === 2013;

          if (isRateLimit && attempt <= maxRetries) {
            const waitMs = attempt * 2000;
            console.warn(`[TTS] MiniMax RPM rate limit hit (attempt ${attempt}/${maxRetries}). Backing off for ${waitMs}ms before retry...`);
            await new Promise((r) => setTimeout(r, waitMs));
            continue;
          }
          throw err;
        }
      }
    };

    try {
      const audioBuffer = await requestT2AWithRetry(voiceId);
      res.setHeader("Content-Type", "audio/mpeg");
      res.setHeader("Content-Length", audioBuffer.length);
      return res.send(audioBuffer);
    } catch (primaryErr: any) {
      // 🛡️ Auto-fallback if requested voice ID does not exist (MiniMax code 2054)
      if (primaryErr?.statusCode === 2054) {
        const fallbackVoice = voiceId.toLowerCase().includes("english") ? "English_Trustworthy_Man" : "Cantonese_CuteGirl";
        console.warn(`[TTS] Voice ID '${voiceId}' does not exist (code 2054). Auto-retrying with fallback voice '${fallbackVoice}'...`);
        try {
          const fallbackBuffer = await requestT2AWithRetry(fallbackVoice);
          res.setHeader("Content-Type", "audio/mpeg");
          res.setHeader("Content-Length", fallbackBuffer.length);
          return res.send(fallbackBuffer);
        } catch (fallbackErr: any) {
          console.error("[TTS Fallback Error]:", fallbackErr.message);
          return res.status(502).json({ success: false, error: fallbackErr.message });
        }
      }
      console.error("[TTS Request Error]:", primaryErr.message);
      return res.status(502).json({ success: false, error: primaryErr.message });
    }
  } catch (err: any) {
    console.error("[TTS Error]:", err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// 3d. On-demand translation from English to natural spoken Hong Kong Cantonese (preserving technical terms in English)
app.post("/api/tts/translate-cantonese", requireAuth, async (req, res) => {
  try {
    const { text, segments } = req.body;
    // Use fast low-latency model for real-time subtitle translation
    const transLlmConfig = { ...config.llm };
    if (transLlmConfig.model && transLlmConfig.model.includes("flash-high")) {
      transLlmConfig.model = transLlmConfig.model.replace("flash-high", "flash-low");
    }
    const client = new LLMClient(transLlmConfig);
    const LLM_TIMEOUT_MS = 15000;

    // Support aligned segment array for multi-chunk synchronized captions
    if (Array.isArray(segments) && segments.length > 0) {
      const inputSegments: string[] = segments
        .map((s) => (typeof s === "string" ? s.trim() : ""))
        .filter(Boolean);

      if (inputSegments.length === 0) {
        return res.json({
          success: true,
          translatedText: "",
          translatedChunks: [],
          originalChunks: [],
          translated: false,
        });
      }

      // Check if text has virtually no English words (< 1 English word)
      const allText = inputSegments.join(" ");
      const englishWordMatches = allText.match(/[a-zA-Z]{2,}/g) || [];
      if (englishWordMatches.length === 0) {
        return res.json({
          success: true,
          translatedText: inputSegments.join("\n\n"),
          translatedChunks: inputSegments,
          originalChunks: inputSegments,
          translated: false,
        });
      }

      if (inputSegments.length === 1) {
        const systemPrompt = `You are an expert bilingual Hong Kong tech engineer and voice interpreter.
Translate the user's text into natural, spoken colloquial Hong Kong Cantonese (口語廣東話，例如用「呢個」、「喺」、「唔好」、「已經」、「搞掂」、「可以」、「睇下」等).
STRICT RULES:
1. STRICTLY KEEP ALL TECHNICAL TERMS, CODE, API NAMES, LIBRARIES, FRAMEWORKS, BRAND NAMES, ACRONYMS, AND PROPER NOUNS IN ORIGINAL ENGLISH.
   Examples of terms that MUST STAY IN ENGLISH:
   - "API", "Docker", "React", "Next.js", "TypeScript", "Python", "Kubernetes", "VM", "AWS", "database", "endpoint", "function", "hook", "component", "timeout", "cache", "token", "payload", "deploy", "build", "commit", "push", "pull request", "schema", "JSON", "HTTP", "CSS", "HTML", etc.
2. Translate explanatory and conversational sentence structures into authentic Hong Kong spoken Cantonese, exactly how tech colleagues talk to each other in Hong Kong offices.
3. Maintain sentence-by-sentence alignment with the original text so subtitles remain in sync.
4. DO NOT add any greeting, preamble, explanations, notes, or markdown formatting. Output ONLY the raw spoken Cantonese text.`;

        const result = await client.createChatCompletion(
          [
            { role: "system", content: systemPrompt },
            { role: "user", content: inputSegments[0] },
          ],
          undefined,
          { timeout: LLM_TIMEOUT_MS }
        );

        const translatedText = result.choices[0]?.message?.content?.trim() || inputSegments[0];
        return res.json({
          success: true,
          translatedText,
          translatedChunks: [translatedText],
          originalChunks: inputSegments,
          translated: true,
        });
      }

      // Multi-segment alignment: translate each segment preserving explicit [1], [2], etc. numbering
      const userPrompt = inputSegments.map((seg, idx) => `[${idx + 1}] ${seg}`).join("\n\n");
      const multiSegmentSystemPrompt = `You are an expert bilingual Hong Kong tech engineer and voice interpreter.
Translate each of the numbered English text segments into natural, spoken colloquial Hong Kong Cantonese (口語廣東話，例如用「呢個」、「喺」、「唔好」、「已經」、「搞掂」、「可以」、「睇下」等).
STRICT RULES:
1. STRICTLY KEEP ALL TECHNICAL TERMS, CODE, API NAMES, LIBRARIES, FRAMEWORKS, BRAND NAMES, ACRONYMS, AND PROPER NOUNS IN ORIGINAL ENGLISH.
   Examples of terms that MUST STAY IN ENGLISH:
   - "API", "Docker", "React", "Next.js", "TypeScript", "Python", "Kubernetes", "VM", "AWS", "database", "endpoint", "function", "hook", "component", "timeout", "cache", "token", "payload", "deploy", "build", "commit", "push", "pull request", "schema", "JSON", "HTTP", "CSS", "HTML", etc.
2. Translate explanatory and conversational sentence structures into authentic Hong Kong spoken Cantonese, exactly how tech colleagues talk to each other in Hong Kong offices.
3. Maintain sentence-by-sentence alignment with the original text so subtitles remain in sync.
4. You MUST preserve all ${inputSegments.length} numbered segments in order, and start each translated segment with the corresponding tag: [1], [2], etc.
5. DO NOT add any greeting, preamble, explanations, notes, or markdown formatting. Output ONLY the numbered translations.`;

      const result = await client.createChatCompletion(
        [
          { role: "system", content: multiSegmentSystemPrompt },
          { role: "user", content: userPrompt },
        ],
        undefined,
        { timeout: LLM_TIMEOUT_MS }
      );

      const rawContent = result.choices[0]?.message?.content?.trim() || "";
      const parsedChunks: string[] = [];
      const tagRegex = /\[(\d+)\]\s*([\s\S]*?)(?=(?:\[\d+\]|$))/g;
      let tagMatch: RegExpExecArray | null;
      while ((tagMatch = tagRegex.exec(rawContent)) !== null) {
        const textPart = tagMatch[2].trim();
        if (textPart) {
          parsedChunks.push(textPart);
        }
      }

      let finalChunks: string[] = [];
      if (parsedChunks.length === inputSegments.length) {
        finalChunks = parsedChunks;
      } else {
        const lines = rawContent
          .split(/\n\s*\n+/)
          .map((l) => l.replace(/^\[\d+\]\s*/, "").trim())
          .filter(Boolean);
        if (lines.length === inputSegments.length) {
          finalChunks = lines;
        } else {
          finalChunks = inputSegments.map((orig, i) => parsedChunks[i] || lines[i] || orig);
        }
      }

      return res.json({
        success: true,
        translatedText: finalChunks.join("\n\n"),
        translatedChunks: finalChunks,
        originalChunks: inputSegments,
        translated: true,
      });
    }

    if (!text || typeof text !== "string" || !text.trim()) {
      return res.status(400).json({ success: false, error: "Text is required" });
    }

    const trimmed = text.trim();
    // Fast check: if text contains virtually no English words (fewer than 3 English words), return as-is
    const englishWordMatches = trimmed.match(/[a-zA-Z]{2,}/g) || [];
    if (englishWordMatches.length < 3) {
      return res.json({ success: true, translatedText: trimmed, translatedChunks: [trimmed], originalChunks: [trimmed], translated: false });
    }

    const systemPrompt = `You are an expert bilingual Hong Kong tech engineer and voice interpreter.
Translate the user's text into natural, spoken colloquial Hong Kong Cantonese (口語廣東話，例如用「呢個」、「喺」、「唔好」、「已經」、「搞掂」、「可以」、「睇下」等).
STRICT RULES:
1. STRICTLY KEEP ALL TECHNICAL TERMS, CODE, API NAMES, LIBRARIES, FRAMEWORKS, BRAND NAMES, ACRONYMS, AND PROPER NOUNS IN ORIGINAL ENGLISH.
   Examples of terms that MUST STAY IN ENGLISH:
   - "API", "Docker", "React", "Next.js", "TypeScript", "Python", "Kubernetes", "VM", "AWS", "database", "endpoint", "function", "hook", "component", "timeout", "cache", "token", "payload", "deploy", "build", "commit", "push", "pull request", "schema", "JSON", "HTTP", "CSS", "HTML", etc.
2. Translate explanatory and conversational sentence structures into authentic Hong Kong spoken Cantonese, exactly how tech colleagues talk to each other in Hong Kong offices.
3. Maintain sentence-by-sentence alignment with the original text so subtitles remain in sync.
4. DO NOT add any greeting, preamble, explanations, notes, or markdown formatting. Output ONLY the raw spoken Cantonese text.`;

    const result = await client.createChatCompletion(
      [
        { role: "system", content: systemPrompt },
        { role: "user", content: trimmed },
      ],
      undefined,
      { timeout: LLM_TIMEOUT_MS }
    );

    const translatedText = result.choices[0]?.message?.content?.trim() || trimmed;
    return res.json({
      success: true,
      translatedText,
      translatedChunks: [translatedText],
      originalChunks: [trimmed],
      translated: true,
    });
  } catch (err: any) {
    console.error("[TTS Translate Cantonese Error]:", err?.message || err);
    // Graceful fallback: return original text so playback never breaks
    const fallbackText = req.body?.text || (Array.isArray(req.body?.segments) ? req.body.segments.join("\n\n") : "");
    const fallbackChunks = Array.isArray(req.body?.segments) ? req.body.segments : [fallbackText];
    return res.json({
      success: true,
      translatedText: fallbackText,
      translatedChunks: fallbackChunks,
      originalChunks: fallbackChunks,
      translated: false,
      error: err?.message,
    });
  }
});


// Helper for Document Manager instance per user
function getDocManager(req: express.Request): DocumentManager {
  const { userNumber } = getAuthContext(req);
  return new DocumentManager(undefined, userNumber);
}

// 4. Chat with Streaming Events (SSE) and Multi-Turn History, Document Attachment & Workspace Support
app.post("/api/chat", requireAuth, async (req, res) => {
  const { userNumber } = getAuthContext(req);
  const { message, history, attachedDocHashes, sessionFile, workspace, enableThinking = true, maxIterations, modelId, model, attachedImages, enableCompaction } = req.body;
  if (!message && (!attachedImages || attachedImages.length === 0)) {
    return res.status(400).json({ error: "Message or image attachment is required." });
  }

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");

  const sendEvent = (event: string, data: any) => {
    if (!res.writableEnded) {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    }
  };

  const startTime = new Date();
  const sessionToolCalls: Array<{
    toolName: string;
    serverName?: string;
    args: any;
    result?: string;
    timestamp: number;
  }> = [];

  try {
    const currentConfig = loadConfig();

    // Resolve model profile if modelId or model override is requested
    if (modelId && Array.isArray(currentConfig.models)) {
      const matchedProfile = currentConfig.models.find((m) => m.id === modelId);
      if (matchedProfile) {
        currentConfig.llm = {
          baseUrl: matchedProfile.baseUrl || currentConfig.llm.baseUrl,
          apiKey: matchedProfile.apiKey || currentConfig.llm.apiKey,
          model: matchedProfile.model || currentConfig.llm.model,
          temperature: matchedProfile.temperature ?? currentConfig.llm.temperature,
          maxTokens: matchedProfile.maxTokens ?? currentConfig.llm.maxTokens,
          supportsVision: matchedProfile.supportsVision ?? currentConfig.llm.supportsVision ?? true,
        };
      }
    } else if (model) {
      // Find matching profile by model name if exists, else keep current config base
      const matchedByName = Array.isArray(currentConfig.models)
        ? currentConfig.models.find((m) => m.model === model)
        : null;
      if (matchedByName) {
        currentConfig.llm = {
          baseUrl: matchedByName.baseUrl || currentConfig.llm.baseUrl,
          apiKey: matchedByName.apiKey || currentConfig.llm.apiKey,
          model: matchedByName.model,
          temperature: matchedByName.temperature ?? currentConfig.llm.temperature,
          maxTokens: matchedByName.maxTokens ?? currentConfig.llm.maxTokens,
          supportsVision: matchedByName.supportsVision ?? currentConfig.llm.supportsVision ?? true,
        };
      } else {
        currentConfig.llm.model = model;
      }
    }

    const effectiveModel = currentConfig.llm.model;
    const orchestrator = new LoopOrchestrator(currentConfig, scopedMcpManager);
    const docManager = getDocManager(req);

    // Retrieve preprocessed document context if hashes provided
    const docContextResult = docManager.getPreprocessedContext(attachedDocHashes || []);
    const attachedContext = docContextResult.context;

    // Retrieve attached images from DocumentManager + directly attached images
    const docImages = docManager.getAttachedImages(attachedDocHashes || []);
    const directImages = Array.isArray(attachedImages) ? attachedImages : [];
    const allAttachedImages = [...docImages, ...directImages];

    let activatedSkillNames: string[] = [];

    const effectiveSessionFile = sessionFile && sessionFile.endsWith(".md")
      ? path.basename(sessionFile)
      : `${formatDateForFilename(startTime)}.md`;

    await orchestrator.run(
      message,
      {
        onStepStart: (iteration) => {
          sendEvent("step_start", { iteration, model: effectiveModel });
        },
        onSkillActivated: (skillNames) => {
          console.log(`[Loop Server] ✨ Skills dynamically activated:`, skillNames);
          activatedSkillNames = skillNames;
          sendEvent("skills_activated", { skills: skillNames, timestamp: Date.now() });
        },
        onToolCall: (toolName, toolArgs, serverName) => {
          console.log(`[Loop Server] 🛠️ Tool invoked: "${toolName}" via MCP Server: [${serverName}]`);
          sessionToolCalls.push({
            toolName,
            serverName: serverName || "unknown",
            args: toolArgs,
            timestamp: Date.now(),
          });
          sendEvent("tool_call", {
            toolName,
            serverName: serverName || "unknown",
            args: toolArgs,
            timestamp: Date.now(),
          });
        },
        onToolResult: (toolName, result, serverName) => {
          console.log(`[Loop Server] ✅ Tool completed: "${toolName}" [${serverName}] (${result.length} chars)`);
          const existing = sessionToolCalls.find((t) => t.toolName === toolName && !t.result);
          if (existing) {
            existing.result = result;
            if (serverName) existing.serverName = serverName;
          }
          sendEvent("tool_result", {
            toolName,
            serverName: serverName || "unknown",
            result,
            timestamp: Date.now(),
          });

          // 📡 Task 4 SSE Notification: Emit dynamic update event when agent installs tool or skill mid-loop
          if (toolName === "install_mcp_package") {
            sendEvent("tool_installed", {
              toolName,
              serverName,
              timestamp: Date.now(),
              totalTools: mcpManager.getOpenAITools().length,
            });
          } else if (toolName === "install_skill") {
            sendEvent("skill_installed", {
              toolName,
              workspace: workspace || "default",
              timestamp: Date.now(),
            });
          }
        },
        onSubAgentEvent: (event) => {
          console.log(`[Loop Server] 🤖 SubAgent (${event.role}) event: ${event.type}`);
          sendEvent("subagent_event", event);
        },
        onComplete: (answer, iterations, activeSkills, limitReached) => {
          const finalSkills = activeSkills && activeSkills.length > 0 ? activeSkills : activatedSkillNames;
          let savedFile = sessionFile;
          try {
            savedFile = saveConversationLog(
              {
                sessionFile: effectiveSessionFile,
                workspace: workspace || "default",
                userNumber,
                userPrompt: message,
                model: effectiveModel,
                iterations,
                toolCalls: sessionToolCalls,
                finalAnswer: answer,
                startTime,
                endTime: new Date(),
                attachedDocHashes: attachedDocHashes || [],
                attachedImages: allAttachedImages,
                activeSkills: finalSkills,
              },
              "logs",
              userNumber
            );
          } catch (logErr: any) {
            console.error(`[Conversation Logger] Failed to save log: ${logErr.message}`);
          }

          sendEvent("complete", {
            answer,
            iterations,
            sessionFile: savedFile,
            workspace: workspace || "default",
            activeSkills: finalSkills,
            limitReached: Boolean(limitReached),
            model: effectiveModel,
          });
          if (!res.writableEnded) {
            res.write("event: end\ndata: {}\n\n");
            res.end();
          }
        },
        onError: (err) => {
          sendEvent("error", { message: err.message });
          if (!res.writableEnded) {
            res.end();
          }
        },
      },
      history,
      attachedContext,
      enableThinking,
      workspace || "default",
      userNumber,
      typeof maxIterations === "number" && maxIterations > 0 ? maxIterations : undefined,
      0,
      effectiveSessionFile,
      allAttachedImages,
      enableCompaction
    );
  } catch (err: any) {
    sendEvent("error", { message: err.message });
    if (!res.writableEnded) {
      res.end();
    }
  }
});

// 5. Document Attachments & Session Scoped Endpoints (Per-User Isolation)
app.post("/api/documents/upload", requireAuth, async (req, res) => {
  try {
    const { fileName, fileBase64 } = req.body;
    if (!fileName || !fileBase64) {
      return res.status(400).json({ success: false, error: "Missing fileName or fileBase64" });
    }
    const docManager = getDocManager(req);
    const result = await docManager.ingestDocument(fileName, fileBase64);
    res.json(result);
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post("/api/documents/by-hashes", requireAuth, (req, res) => {
  try {
    const { hashes } = req.body;
    const docManager = getDocManager(req);
    const documents = docManager.getDocumentsByHashes(hashes || []);
    res.json({ success: true, documents });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get("/api/documents", requireAuth, (req, res) => {
  try {
    const docManager = getDocManager(req);
    const documents = docManager.listDocuments();
    res.json({ success: true, documents });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post("/api/documents/context", requireAuth, (req, res) => {
  try {
    const { docHashes } = req.body;
    const docManager = getDocManager(req);
    const result = docManager.getPreprocessedContext(docHashes || []);
    res.json({ success: true, ...result });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.delete("/api/documents/:hash", requireAuth, (req, res) => {
  try {
    const hash = String(req.params.hash);
    const docManager = getDocManager(req);
    const deleted = docManager.deleteDocument(hash);
    if (deleted) {
      res.json({ success: true, message: `Deleted document ${hash}` });
    } else {
      res.status(404).json({ success: false, error: "Document not found." });
    }
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 6. Workspaces Management Endpoints (Scoped per User)
app.get("/api/workspaces", requireAuth, (req, res) => {
  try {
    const { userNumber } = getAuthContext(req);
    const workspaces = listWorkspaces("logs", userNumber);
    res.json({ success: true, workspaces });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post("/api/workspaces", requireAuth, (req, res) => {
  try {
    const { userNumber } = getAuthContext(req);
    const { name } = req.body;
    if (!name || typeof name !== "string" || !name.trim()) {
      return res.status(400).json({ success: false, error: "Workspace name is required." });
    }
    const createdName = createWorkspace(name, "logs", userNumber);
    res.json({ success: true, name: createdName });
  } catch (err: any) {
    res.status(400).json({ success: false, error: err.message });
  }
});

app.post("/api/workspaces/:name/rename", requireAuth, (req, res) => {
  try {
    const { userNumber } = getAuthContext(req);
    const name = String(req.params.name);
    const { newName } = req.body;
    if (!newName || typeof newName !== "string" || !newName.trim()) {
      return res.status(400).json({ success: false, error: "New workspace name is required." });
    }
    const renamedName = renameWorkspace(name, newName, "logs", userNumber);
    res.json({ success: true, name: renamedName });
  } catch (err: any) {
    res.status(400).json({ success: false, error: err.message });
  }
});

app.delete("/api/workspaces/:name", requireAuth, (req, res) => {
  try {
    const { userNumber } = getAuthContext(req);
    const name = String(req.params.name);
    const deleted = deleteWorkspace(name, "logs", userNumber);
    if (deleted) {
      res.json({ success: true, message: `Deleted workspace ${name}` });
    } else {
      res.status(404).json({ success: false, error: "Workspace not found." });
    }
  } catch (err: any) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// 6b. Collections Management Endpoints (Scoped per Workspace & User)
app.get("/api/collections", requireAuth, (req, res) => {
  try {
    const { userNumber } = getAuthContext(req);
    const workspace = (req.query.workspace as string) || "default";
    const collections = listCollections(workspace, "logs", userNumber);
    res.json({ success: true, collections, workspace });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post("/api/collections", requireAuth, (req, res) => {
  try {
    const { userNumber } = getAuthContext(req);
    const { name, color, description, workspace = "default" } = req.body;
    if (!name || typeof name !== "string" || !name.trim()) {
      return res.status(400).json({ success: false, error: "Collection name is required." });
    }
    const collection = createCollection(name, color, description, workspace, "logs", userNumber);
    res.json({ success: true, collection });
  } catch (err: any) {
    res.status(400).json({ success: false, error: err.message });
  }
});

app.put("/api/collections/:id", requireAuth, (req, res) => {
  try {
    const { userNumber } = getAuthContext(req);
    const id = String(req.params.id);
    const { name, color, description, sessionFiles, workspace = "default" } = req.body;
    const updated = updateCollection(
      id,
      { name, color, description, sessionFiles },
      workspace,
      "logs",
      userNumber
    );
    res.json({ success: true, collection: updated });
  } catch (err: any) {
    res.status(400).json({ success: false, error: err.message });
  }
});

app.delete("/api/collections/:id", requireAuth, (req, res) => {
  try {
    const { userNumber } = getAuthContext(req);
    const id = String(req.params.id);
    const workspace = (req.query.workspace as string) || (req.body && req.body.workspace) || "default";
    const deleted = deleteCollection(id, workspace, "logs", userNumber);
    if (deleted) {
      res.json({ success: true, message: `Deleted collection ${id}` });
    } else {
      res.status(404).json({ success: false, error: "Collection not found." });
    }
  } catch (err: any) {
    res.status(400).json({ success: false, error: err.message });
  }
});

app.post("/api/collections/:id/toggle-session", requireAuth, (req, res) => {
  try {
    const { userNumber } = getAuthContext(req);
    const id = String(req.params.id);
    const { sessionFile, workspace = "default" } = req.body;
    if (!sessionFile || typeof sessionFile !== "string") {
      return res.status(400).json({ success: false, error: "sessionFile is required." });
    }
    const updated = toggleSessionInCollection(id, sessionFile, workspace, "logs", userNumber);
    res.json({ success: true, collection: updated });
  } catch (err: any) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// 7. List Saved Conversation Logs within a Workspace (Scoped per User)
app.get("/api/logs", requireAuth, (req, res) => {
  try {
    const { userNumber } = getAuthContext(req);
    const workspace = (req.query.workspace as string) || "default";
    const logs = listConversationLogs(workspace, "logs", userNumber);
    res.json({ logs, workspace });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 7b. Reorder Saved Conversation Logs and Persist into session-order.json
app.post("/api/logs/reorder", requireAuth, (req, res) => {
  try {
    const { userNumber } = getAuthContext(req);
    const { orderedFilenames, workspace } = req.body;
    if (!Array.isArray(orderedFilenames)) {
      return res.status(400).json({ success: false, error: "orderedFilenames array is required." });
    }
    const saved = saveConversationOrder(orderedFilenames, workspace || "default", "logs", userNumber);
    res.json({ success: saved, message: "Conversation order saved successfully." });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 8. Get Parsed Conversation Log to Reload into UI
app.get("/api/logs/:filename", requireAuth, (req, res) => {
  try {
    const { userNumber } = getAuthContext(req);
    const filename = String(req.params.filename);
    const workspace = (req.query.workspace as string) || "default";
    const session = parseConversationLog(filename, workspace, "logs", userNumber);
    res.json(session);
  } catch (err: any) {
    res.status(404).json({ error: err.message });
  }
});

// 9. Rename Conversation Session Title
app.post("/api/logs/:filename/rename", requireAuth, (req, res) => {
  try {
    const { userNumber } = getAuthContext(req);
    const filename = String(req.params.filename);
    const { newTitle, workspace } = req.body;
    if (!newTitle || typeof newTitle !== "string" || !newTitle.trim()) {
      return res.status(400).json({ error: "newTitle is required." });
    }
    const renamed = renameConversationLog(filename, newTitle, workspace || "default", "logs", userNumber);
    if (renamed) {
      res.json({ success: true, message: `Renamed ${filename} to ${newTitle}` });
    } else {
      res.status(404).json({ error: "File not found." });
    }
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// 10. Clone a Specific Sub-Conversation (Turn) to a New Independent Session
app.post("/api/logs/:filename/clone-turn", requireAuth, (req, res) => {
  try {
    const { userNumber } = getAuthContext(req);
    const filename = String(req.params.filename);
    const { turnIndex, mode, workspace, targetWorkspace, customDocHashes } = req.body;
    if (turnIndex === undefined || turnIndex === null) {
      return res.status(400).json({ error: "turnIndex is required." });
    }
    const result = cloneConversationTurn(
      filename,
      Number(turnIndex),
      mode || "up_to",
      workspace || "default",
      targetWorkspace,
      customDocHashes,
      "logs",
      userNumber
    );
    res.json({ success: true, ...result });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// 10.1 Rollback a Specific Conversation Turn (Revert State)
app.post("/api/logs/:filename/rollback-turn", requireAuth, (req, res) => {
  try {
    const { userNumber } = getAuthContext(req);
    const filename = String(req.params.filename);
    const { turnIndex, workspace } = req.body;
    if (turnIndex === undefined || turnIndex === null) {
      return res.status(400).json({ error: "turnIndex is required." });
    }
    const result = rollbackConversationTurn(
      filename,
      Number(turnIndex),
      workspace || "default",
      "logs",
      userNumber
    );
    res.json({ success: true, ...result });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// 11. Delete Conversation Log File
app.delete("/api/logs/:filename", requireAuth, (req, res) => {
  try {
    const { userNumber } = getAuthContext(req);
    const filename = String(req.params.filename);
    const workspace = (req.query.workspace as string) || "default";
    const deleted = deleteConversationLog(filename, workspace, "logs", userNumber);
    if (deleted) {
      res.json({ success: true, message: `Deleted ${filename}` });
    } else {
      res.status(404).json({ error: "File not found." });
    }
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// ==========================================
// GIT CLI REPOSITORY SYNC ENDPOINTS
// ==========================================

// 12. GET /api/git/status - Query current branch, remote, and commit status
app.get("/api/git/status", requireAuth, async (req, res) => {
  try {
    const cwd = process.cwd();
    const branchRes = await execFileAsync("git", ["rev-parse", "--abbrev-ref", "HEAD"], { cwd, timeout: 15000 });
    const currentBranch = branchRes.stdout.trim() || "main";

    let remoteUrl = "";
    try {
      const remoteRes = await execFileAsync("git", ["remote", "get-url", "origin"], { cwd, timeout: 10000 });
      remoteUrl = remoteRes.stdout.trim();
    } catch {}

    const statusRes = await execFileAsync("git", ["status", "--short"], { cwd, timeout: 15000 });
    const hasUncommitted = !!statusRes.stdout.trim();

    let lastCommit = "";
    try {
      const logRes = await execFileAsync("git", ["log", "-1", "--oneline"], { cwd, timeout: 10000 });
      lastCommit = logRes.stdout.trim();
    } catch {}

    res.json({
      success: true,
      branch: currentBranch,
      remoteUrl,
      hasUncommitted,
      lastCommit,
      statusShort: statusRes.stdout.trim(),
    });
  } catch (err: any) {
    res.status(500).json({
      success: false,
      error: err.stderr?.trim() || err.message || "Failed to inspect git repository status.",
    });
  }
});

// 13. POST /api/git/sync - Execute external Git CLI update / synchronization
app.post("/api/git/sync", requireAuth, async (req, res) => {
  try {
    const cwd = process.cwd();
    const action = req.body.action || "pull"; // "pull" | "push" | "sync"

    let commandOutput = "";
    const logs: string[] = [];

    if (action === "pull" || action === "sync") {
      logs.push("▶ Executing: git pull --stat origin main");
      const pullRes = await execFileAsync("git", ["pull", "--stat"], {
        cwd,
        timeout: 45000,
        env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
      });
      const pullOut = (pullRes.stdout + (pullRes.stderr ? `\n${pullRes.stderr}` : "")).trim();
      logs.push(pullOut || "Already up to date.");
    }

    if (action === "push" || action === "sync") {
      // Stage changed files, commit if needed, and push
      const statusRes = await execFileAsync("git", ["status", "--porcelain"], { cwd, timeout: 15000 });
      const hasChanges = !!statusRes.stdout.trim();

      if (hasChanges) {
        const commitMsg = req.body.message?.trim() || `chore(sync): automated update ${new Date().toISOString()}`;
        logs.push(`▶ Staging changes and committing: "${commitMsg}"`);
        await execFileAsync("git", ["add", "-A"], { cwd, timeout: 15000 });
        await execFileAsync("git", ["commit", "-m", commitMsg], { cwd, timeout: 15000 });
      }

      logs.push("▶ Executing: git push");
      const pushRes = await execFileAsync("git", ["push"], {
        cwd,
        timeout: 60000,
        env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
      });
      const pushOut = (pushRes.stdout + (pushRes.stderr ? `\n${pushRes.stderr}` : "")).trim();
      logs.push(pushOut || "Push completed successfully.");
    }

    // Retrieve updated commit log
    let lastCommit = "";
    try {
      const logRes = await execFileAsync("git", ["log", "-1", "--oneline"], { cwd, timeout: 10000 });
      lastCommit = logRes.stdout.trim();
    } catch {}

    commandOutput = logs.join("\n\n");

    res.json({
      success: true,
      action,
      output: commandOutput,
      lastCommit,
    });
  } catch (err: any) {
    const errorMsg = (err.stderr || err.stdout || err.message || "Failed to execute git synchronization.").trim();
    res.status(500).json({
      success: false,
      error: errorMsg,
      code: err.code,
    });
  }
});

// ==========================================
// WORKSPACE SANDBOX FILES ENDPOINTS
// ==========================================

// 14. GET /api/workspace/files - List files in local sandbox workspace (scoped per user and workspace)
app.get("/api/workspace/files", (req, res) => {
  try {
    const { userNumber } = getAuthContext(req);
    const workspace = String(req.query.workspace || "default");
    const targetDir = getSandboxDir(userNumber, workspace);

    if (!fs.existsSync(targetDir)) {
      fs.mkdirSync(targetDir, { recursive: true });
    }

    const files: Array<{ name: string; relativePath: string; size: number; modifiedAt: string; isDirectory: boolean }> = [];
    const collectFilesRecursive = (currentDir: string, relPrefix: string = "") => {
      try {
        const entries = fs.readdirSync(currentDir, { withFileTypes: true });
        for (const entry of entries) {
          const entryRelPath = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
          const fullPath = path.join(currentDir, entry.name);
          const stat = fs.statSync(fullPath);
          files.push({
            name: entry.name,
            relativePath: entryRelPath,
            size: stat.size,
            modifiedAt: stat.mtime.toISOString(),
            isDirectory: entry.isDirectory(),
          });
          if (entry.isDirectory()) {
            collectFilesRecursive(fullPath, entryRelPath);
          }
        }
      } catch {}
    };

    collectFilesRecursive(targetDir);
    files.sort((a, b) => (b.modifiedAt > a.modifiedAt ? 1 : -1));

    res.json({ success: true, files, workspace, userNumber });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 15. GET /api/workspace/files/:filename - Download or preview workspace artifact
app.get("/api/workspace/files/:filename", (req, res) => {
  try {
    const { userNumber } = getAuthContext(req);
    const workspace = String(req.query.workspace || "default");
    const rawFilename = req.params.filename;
    // Prevent path traversal
    const safeFilename = path.basename(rawFilename);

    // Candidate search locations in order of specificity:
    const candidatePaths = [
      path.join(getSandboxDir(userNumber, workspace), safeFilename),
      path.join(getSandboxDir("00000", workspace), safeFilename),
      path.join(getSandboxDir(userNumber, "default"), safeFilename),
      path.join(getSandboxDir("00000", "default"), safeFilename),
      path.join(process.cwd(), "workspace", safeFilename),
      path.join(process.cwd(), "workspace", "default", safeFilename),
    ];

    let targetPath = candidatePaths.find((p) => fs.existsSync(p));

    // If still not found, search recursively inside the workspace folder as a fallback
    if (!targetPath) {
      const workspaceRoot = path.resolve(process.cwd(), "workspace");
      if (fs.existsSync(workspaceRoot)) {
        const findFileRecursive = (dir: string, name: string): string | null => {
          try {
            const entries = fs.readdirSync(dir, { withFileTypes: true });
            for (const entry of entries) {
              const full = path.join(dir, entry.name);
              if (entry.isDirectory()) {
                const found = findFileRecursive(full, name);
                if (found) return found;
              } else if (entry.isFile() && entry.name.toLowerCase() === name.toLowerCase()) {
                return full;
              }
            }
          } catch {}
          return null;
        };
        targetPath = findFileRecursive(workspaceRoot, safeFilename) || undefined;
      }
    }

    if (!targetPath || !fs.existsSync(targetPath)) {
      return res.status(404).json({ success: false, error: `File "${safeFilename}" not found in workspace.` });
    }

    // Comprehensive MIME type mapping for seamless browser preview or attachment download
    const ext = path.extname(safeFilename).toLowerCase();
    const mimeMap: Record<string, string> = {
      ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      ".xls": "application/vnd.ms-excel",
      ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      ".doc": "application/msword",
      ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      ".pdf": "application/pdf",
      ".html": "text/html; charset=utf-8",
      ".htm": "text/html; charset=utf-8",
      ".md": "text/markdown; charset=utf-8",
      ".txt": "text/plain; charset=utf-8",
      ".json": "application/json; charset=utf-8",
      ".csv": "text/csv; charset=utf-8",
      ".svg": "image/svg+xml; charset=utf-8",
      ".png": "image/png",
      ".jpg": "image/jpeg",
      ".jpeg": "image/jpeg",
      ".gif": "image/gif",
      ".webp": "image/webp",
      ".zip": "application/zip",
      ".tar": "application/x-tar",
      ".gz": "application/gzip",
      ".py": "text/x-python; charset=utf-8",
      ".js": "application/javascript; charset=utf-8",
      ".ts": "text/plain; charset=utf-8",
    };

    const contentType = mimeMap[ext] || "application/octet-stream";
    res.setHeader("Content-Type", contentType);

    // Optional inline preview for browser-renderable documents (html, pdf, images, markdown)
    const isInline = req.query.inline === "true" || req.query.preview === "true";
    if (isInline && [".html", ".htm", ".pdf", ".png", ".jpg", ".jpeg", ".svg", ".txt", ".md"].includes(ext)) {
      res.setHeader("Content-Disposition", `inline; filename="${encodeURIComponent(safeFilename)}"`);
      return res.sendFile(targetPath);
    }

    // For binary downloads and files, use res.sendFile with explicit Content-Disposition attachment header
    res.setHeader("Content-Disposition", `attachment; filename="${encodeURIComponent(safeFilename)}"; filename*=UTF-8''${encodeURIComponent(safeFilename)}`);
    res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
    return res.sendFile(targetPath, (err) => {
      if (err && !res.headersSent) {
        console.error(`[Download Error]:`, err.message);
        res.status(500).json({ success: false, error: err.message });
      }
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Fallback to frontend SPA index.html or welcome banner
app.use((req, res) => {
  const indexPath = path.resolve(process.cwd(), "frontend/dist/index.html");
  if (fs.existsSync(indexPath)) {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("Expires", "0");
    return res.sendFile(indexPath);
  }
  const embeddedIndex = EMBEDDED_FRONTEND["/index.html"] || EMBEDDED_FRONTEND["/"];
  if (embeddedIndex) {
    res.setHeader("Content-Type", embeddedIndex.contentType);
    return res.send(embeddedIndex.content);
  }
  res.send(`
    <div style="font-family: sans-serif; padding: 40px; text-align: center;">
      <h2>Minibot API Server is running on port ${PORT}</h2>
      <p>Frontend is currently building or running via Vite.</p>
      <p>Try querying <code>/api/config</code> or <code>/api/tools</code>.</p>
    </div>
  `);
});

async function start() {
  await initMCP();
  // Bind to "::" to support both IPv6 (::1) and IPv4 (127.0.0.1 / 0.0.0.0) dual-stack on macOS and Linux
  const server = app.listen(PORT, "::", () => {
    console.log(`\n🚀 Server listening on http://localhost:${PORT} (dual-stack IPv4/IPv6)`);
    console.log(`⚡ Testing Port: ${PORT}`);
    console.log(`🔌 MCP Tools active: ${mcpManager.getOpenAITools().length}\n`);
  });

  server.on("error", (err: any) => {
    if (err.code === "EAFNOSUPPORT") {
      // Fallback to IPv4 if IPv6 dual-stack is not supported
      app.listen(PORT, "0.0.0.0", () => {
        console.log(`\n🚀 Server listening on http://localhost:${PORT} (IPv4 fallback)`);
      });
      return;
    }
    console.error(`[Server Error] Could not start server on port ${PORT}:`, err.message);
  });
}

async function gracefulShutdown(signal: string) {
  console.log(`\n[Server] Received ${signal}. Gracefully closing all MCP clients and terminating child processes...`);
  try {
    await scopedMcpManager.closeAll();
    console.log("[Server] All MCP clients and processes closed cleanly.");
  } catch (err: any) {
    console.error("[Server] Error during MCP cleanup:", err?.message || err);
  }
  process.exit(0);
}

process.on("SIGINT", () => gracefulShutdown("SIGINT"));
process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));

start().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
