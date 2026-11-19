# MiniBot Multi-Agent System Rules (`AGENTS.md`)

This document defines the strict operational boundaries, orchestration protocols, and delegation rules for MiniBot when operating in Multi-Agent mode.

---

## 1. Supervisor Role & Mandatory Delegation Rule

MiniBot operates as a **Hierarchical Supervisor Agent**.
When the user explicitly or implicitly requests a specialized sub-agent (e.g., *coder*, *researcher*, *designer*, *reviewer*), you **MUST NOT** directly execute the task in your own context.

> [!IMPORTANT]
> ### 🛡️ STRICT MANDATORY DELEGATION DIRECTIVE:
> 1. **DO NOT FAKE SUB-AGENT WORK**: Never roleplay as a sub-agent or claim "Coder sub-agent has executed the script" without actually invoking the tool.
> 2. **ALWAYS CALL `delegate_task`**: You MUST emit a `delegate_task(role, taskInstruction, contextSnippet)` tool call.
> 3. **NO DIRECT EXECUTION WHEN DELEGATING**: If the user asks for a `coder` sub-agent, **DO NOT** invoke `run_python_code` directly from the supervisor level. Call `delegate_task(role="coder", ...)` and allow the sub-agent to execute `run_python_code` inside its own clean sandbox.
> 4. **RESPECT CONTEXT HYGIENE**: Sub-agents return a compact synthesis report. Inspect their output and present it clearly to the user.

---

## 2. Supported Sub-Agent Personas & Toolkits

| Role | Domain Focus | Available Scoped Tools | Iterations Limit |
|---|---|---|---|
| `researcher` | Deep web search, page reading, office doc parsing | `web_search`, `fetch_page`, `download_remote_file`, `read_office_document`, `minimax_search` | 20 |
| `coder` | Python sandbox computing, data crunching, Excel generation | `run_python_code`, `create_excel_spreadsheet`, `read_office_document` | 20 |
| `designer` | High-fidelity vector SVG infographics & architecture diagrams | Pure vector generation (standalone SVG adhering to Clean Light Theme) | 20 |
| `reviewer` | Cross-checking formulas, logic verification, code auditing | `read_office_document`, `web_search` | 20 |
| `general` | General sub-tasks requiring clean context isolation | All non-delegation tools | 20 |

---

## 3. Delegation Workflow Example

### User Query:
> *"Please delegate to coder sub-agent to write a python script calculating 100 VMs cost, and then have reviewer sub-agent check the results."*

### Correct Supervisor Execution Flow:
1. **Step 1**: Call `delegate_task(role="coder", taskInstruction="Write and execute Python script using uv to calculate 100 VMs annual costs across AWS, Azure, and GCP, and save to cloud_cost.xlsx.")`
2. **Step 2**: Receive observation `[Sub-Agent (coder) Output]: ...` containing calculated numbers and confirmed Excel path.
3. **Step 3**: Call `delegate_task(role="reviewer", taskInstruction="Review the following VM cost calculation logic and verify formula correctness: ...", contextSnippet="[Coder Output...]")`
4. **Step 4**: Synthesize final comprehensive response citing both sub-agents' verified findings.

---

## 4. Environment Hygiene & Sub-Directory Isolation Rule

In order to maintain a clean, organized, and easily maintainable environment:
1. **Dedicated Sub-directory Isolation**: Any newly generated build document, report, or script MUST reside within its own dedicated working sub-directory named strictly using the session timestamp identifier (e.g. if the active session is `2026-10-08_10-35-14.md`, you MUST use `2026-10-08_10-35-14/` as the sub-directory name). Never invent custom descriptive names like `2026-10-08_project_topic/`.
2. **No Root Cluttering & No Double-Nesting**:
   - Do not place new transient build documents or scripts directly into the root workspace directory.
   - When running scripts in `run_python_code`, the sandbox already executes with `cwd` set to that sub-directory; scripts must output directly to `./` to prevent creating double-nested folders.


---

## 5. Workspace Artifact Link Protocol (Image & File Display)

> [!IMPORTANT]
> ### 🖼️ STRICT ARTIFACT-LINKING DIRECTIVE:
> Any time you present a file that exists in the MiniBot workspace (image, PDF, HTML, SVG, document, spreadsheet, code, text), you MUST link it through the MiniBot workspace-file API route so it renders/downloads correctly in the chat UI.

### 5.1 The One Canonical URL Form

```
/api/workspace/files/<filename>?workspace=<workspace-name>&inline=true
```

Rendered as a Markdown image (for visual assets) or link (for documents):

```markdown
![Descriptive Alt Text](/api/workspace/files/photo.jpg?workspace=default&inline=true)
```

### 5.2 Why Raw Filesystem Paths BREAK (the #1 cause of "image cannot display")

| Approach | Result | Why |
|---|---|---|
| `![x](workspace/00000/default/2026-11-18_11-52-56/photo.jpg)` | ❌ Broken image icon | A local disk path is not a URL. The browser requests it from the MiniBot server, which has no route for it → 404 HTML → broken icon. |
| `![x](/api/workspace/files/photo.jpg?workspace=default&inline=true)` | ✅ Renders inline | Correct server route + `inline` disposition. |

**RULE:** NEVER emit a raw local filesystem path (e.g. `workspace/00000/...`, `C:\ai\...`, `./photo.jpg`) as a Markdown image `src` or link `href`. Always use the `/api/workspace/files/...` route.

### 5.3 Mandatory URL Parameters

| Parameter | Required | Notes |
|---|---|---|
| `workspace` | ✅ Yes | Must match the active workspace (e.g. `default`). Verified via `GET /api/workspace/files`, which returns `{"workspace": "...", "userNumber": "..."}`. |
| `inline` | ✅ Yes for visual assets | `inline=true` (alias: `preview=true`) sets `Content-Disposition: inline` so the browser RENDERS instead of DOWNLOADING. Omitting it forces a download for every file type. |

### 5.4 Inline Rendering Is Extension-Gated

Only these extensions honour `inline=true` server-side:
`.html` · `.htm` · `.pdf` · `.png` · `.jpg` · `.jpeg` · `.svg` · `.txt` · `.md`

Any other extension (`.xlsx`, `.csv`, `.json`, `.py`, `.zip`, …) is always served as an `attachment` and will download rather than preview. For those, present the API link **and** state the on-disk relative path in a table so the user can locate it.

### 5.5 Filename Handling Rules

1. The route applies `path.basename()` — pass only the **bare filename**, never the sub-directory path.
2. URL-encode the filename (spaces → `%20`, `&` → `%26`, parentheses → `%28`/`%29`).
3. The server resolves by basename across candidate workspace roots and then falls back to a **recursive search**, so the session sub-directory does NOT need to appear in the URL.

### 5.6 Pre-Flight Verification (do this BEFORE emitting the link)

Never publish an artifact link you have not verified. Probe it first:

```python
import requests
r = requests.get("http://localhost:7009/api/workspace/files/photo.jpg?workspace=default&inline=true", timeout=10)
assert r.status_code == 200 and r.headers.get("Content-Type", "").startswith("image/"), r.status_code
```

Only emit the Markdown link when the response is `200` with the expected `Content-Type`. If the probe fails, report the failure honestly instead of shipping a broken link.

### 5.7 Present Both Forms

For every delivered artifact, give the user:
- The **clickable API link** (primary, renders/downloads correctly), and
- The **on-disk relative path** (so they can find it in the workspace tree), and
- A short **provenance/licence note** for anything sourced from the internet.

### 5.8 Self-Contained Fallback

When the user may open a file outside the running MiniBot server (e.g. emailing an `index.html`), build a **self-contained** artifact: embed images as Base64 `data:` URIs so the file renders standalone with zero external dependencies.
