const { spawn } = require("node:child_process");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const home = os.homedir();
const windows = process.platform === "win32";
// Apps opened from Finder get a bare PATH, so add where the CLIs and Node live.
if (!windows) {
  const nvm = path.join(home, ".nvm", "versions", "node");
  process.env.PATH = [
    process.env.PATH,
    "/opt/homebrew/bin",
    "/usr/local/bin",
    path.join(home, ".local", "bin"),
    path.join(home, ".npm-global", "bin"),
    path.join(home, ".volta", "bin"),
    path.join(home, ".bun", "bin"),
    ...(fs.existsSync(nvm)
      ? fs.readdirSync(nvm).map((v) => path.join(nvm, v, "bin"))
      : []),
  ]
    .filter(Boolean)
    .join(path.delimiter);
}
const parse = (text) => {
  try {
    return JSON.parse(text.slice(text.search(/[[{]/)));
  } catch {
    return null;
  }
};
const lines = (text) => text.split("\n").map(parse).filter(Boolean);
// The CLIs attach local files for "@path" before the model runs, even with tools
// off, so send a lookalike character and swap it back in the reply.
const disarm = (text) => text.replaceAll("@", "\uff20");
const rearm = (text) => text.replaceAll("\uff20", "@");
// Coding tools stay off: a pasted job description must not be able to touch files.
// Web search is only on for tools that send no resume, contacts or profile.
const providers = {
  "Claude Code": {
    bin: "claude",
    install: windows
      ? "irm https://claude.ai/install.ps1 | iex"
      : "curl -fsSL https://claude.ai/install.sh | bash",
    login: "claude auth login",
    args: (model, web) => [
      ...["-p", "--output-format", "json", "--tools", web ? "WebSearch" : ""],
      ...(web ? ["--allowedTools", "WebSearch"] : []),
      "--safe-mode",
      ...["--strict-mcp-config", "--no-session-persistence"],
      ...["--system-prompt-file", "system.md"],
      ...(model ? ["--model", model] : []),
    ],
    answer: ({ out }) => {
      const r = parse(out);
      return r?.is_error ? { error: r.result } : { text: r?.result };
    },
    signedIn: async (file) =>
      !!parse((await run(file, ["auth", "status"])).out)?.loggedIn,
    // The first model is the suggested one. Every plan includes Sonnet.
    models: async () =>
      ["Sonnet", "Opus", "Haiku", "Fable"].map((name) => ({
        id: name.toLowerCase(),
        name: name + " (latest)",
      })),
  },
  Codex: {
    bin: "codex",
    install: "npm install -g @openai/codex",
    login: "codex login",
    args: (model, web) => [
      ...["exec", "--json", "--ephemeral", "--skip-git-repo-check"],
      ...["--ignore-user-config", "--ignore-rules", "--sandbox", "read-only"],
      ...["-c", "web_search=" + (web ? "live" : "disabled")],
      ...["-c", "agents.enabled=false"],
      ...[
        "shell_tool",
        "unified_exec",
        "apps",
        "plugins",
        "multi_agent",
        "view_image",
      ].flatMap((f) => ["--disable", f]),
      ...(model ? ["--model", model] : []),
      "-",
    ],
    answer: ({ out }) => {
      const events = lines(out);
      const failed = events.find((e) => e.type === "turn.failed");
      return failed
        ? { error: failed.error?.message }
        : {
            text: events
              .filter((e) => e.item?.type === "agent_message" && e.item.text)
              .at(-1)?.item.text,
          };
    },
    signedIn: async (file) => (await run(file, ["login", "status"])).code === 0,
    models: async (file) =>
      parse((await run(file, ["debug", "models"])).out)
        ?.models.filter((m) => m.visibility === "list")
        .sort((a, b) => (a.priority ?? 0) - (b.priority ?? 0))
        .map((m) => ({ id: m.slug, name: m.display_name || m.slug })),
  },
  Gemini: {
    bin: "gemini",
    install: "npm install -g @google/gemini-cli",
    login: "gemini",
    args: (model) => [
      ...["-p", " ", "--output-format", "json", "--approval-mode", "plan"],
      ...["--skip-trust", "--extensions", "none"],
      ...["--allowed-mcp-server-names", "none", "--policy", "no-tools.toml"],
      ...(model ? ["--model", model] : []),
    ],
    answer: ({ out, err }) => {
      const r = parse(out) || parse(err);
      return r?.error ? { error: r.error.message } : { text: r?.response };
    },
    // Gemini CLI has no status command, so look for a configured auth method.
    signedIn: async () => {
      if (process.env.GEMINI_API_KEY || process.env.GOOGLE_GENAI_USE_VERTEXAI)
        return true;
      try {
        const file = path.join(home, ".gemini", "settings.json");
        return fs.readFileSync(file, "utf8").includes('"selectedType"');
      } catch {
        return false;
      }
    },
    models: async (file) =>
      parse((await run(file, ["models", "list", "-o", "json"])).out)?.map(
        (m) => ({ id: m.id, name: m.id }),
      ),
  },
};
function find(bin) {
  const t3 = path.join(home, ".t3", "tools", bin);
  const dirs = [
    ...(process.env.PATH || "").split(path.delimiter),
    path.join(home, ".local", "bin"),
    path.join(process.env.APPDATA || home, "npm"),
    ...(fs.existsSync(t3)
      ? fs.readdirSync(t3).map((v) => path.join(t3, v, "bin"))
      : []),
  ];
  // Skip relative PATH entries, which could pick up a program from any folder.
  for (const dir of dirs.filter(path.isAbsolute))
    for (const ext of windows ? [".exe", ".cmd"] : [""]) {
      const file = path.join(dir, bin + ext);
      if (fs.existsSync(file)) return file;
    }
}
// Pass only runtime settings and the selected provider's authentication.
function environment(file) {
  const bin = path.parse(file).name.toLowerCase();
  const auth = {
    claude: [
      "ANTHROPIC_API_KEY",
      "ANTHROPIC_AUTH_TOKEN",
      "CLAUDE_CODE_OAUTH_TOKEN",
      "CLAUDE_CONFIG_DIR",
    ],
    codex: ["OPENAI_API_KEY", "CODEX_API_KEY", "CODEX_HOME"],
    gemini: [
      "GEMINI_API_KEY",
      "GOOGLE_API_KEY",
      "GOOGLE_GENAI_USE_VERTEXAI",
      "GOOGLE_APPLICATION_CREDENTIALS",
      "GOOGLE_CLOUD_PROJECT",
      "GOOGLE_CLOUD_LOCATION",
    ],
  };
  const keys = new Set([
    "SYSTEMROOT",
    "WINDIR",
    "SYSTEMDRIVE",
    "COMSPEC",
    "PATH",
    "PATHEXT",
    "TEMP",
    "TMP",
    "USERPROFILE",
    "APPDATA",
    "LOCALAPPDATA",
    "HOME",
    "USER",
    "LOGNAME",
    "SHELL",
    "TMPDIR",
    "HOMEDRIVE",
    "HOMEPATH",
    "USERNAME",
    "USERDOMAIN",
    "PROGRAMFILES",
    "PROGRAMFILES(X86)",
    "PROGRAMDATA",
    "PROCESSOR_ARCHITECTURE",
    "LANG",
    "TERM",
    "NUMBER_OF_PROCESSORS",
    ...(auth[bin] || []),
  ]);
  return Object.fromEntries(
    Object.entries(process.env).filter(([k]) => keys.has(k.toUpperCase())),
  );
}
function run(
  file,
  args,
  { input = "", cwd = path.dirname(file), signal, timeout = 20000 } = {},
) {
  return new Promise((resolve, reject) => {
    const shim = file.endsWith(".cmd");
    const options = {
      cwd,
      env: environment(file),
      windowsHide: true,
      detached: !windows,
    };
    // Only fixed flags and validated model IDs go through npm's Windows shim.
    // Pass user content exclusively on stdin. Disable cmd AutoRun and expansion.
    if (shim && [file, ...args].some((a) => /["%\r\n]/.test(a)))
      throw Error("Invalid CLI path or flags.");
    const child = shim
      ? spawn(
          path.join(process.env.SystemRoot, "System32", "cmd.exe"),
          [
            "/d",
            "/v:off",
            "/s",
            "/c",
            '"' + [file, ...args].map((a) => '"' + a + '"').join(" ") + '"',
          ],
          { ...options, windowsVerbatimArguments: true },
        )
      : spawn(file, args, options);
    let out = "",
      err = "",
      reason;
    // The CLIs start helper processes, so stop the whole tree.
    const stop = (why) => {
      if (reason) return;
      reason = why;
      if (!windows) {
        try {
          process.kill(-child.pid, "SIGKILL");
        } catch {
          child.kill("SIGKILL");
        }
        return;
      }
      spawn(
        process.env.SystemRoot + "\\System32\\taskkill.exe",
        ["/pid", String(child.pid), "/T", "/F"],
        {
          windowsHide: true,
        },
      ).on("error", () => child.kill());
    };
    const abort = () => stop("Stopped");
    const timer = setTimeout(
      () => stop("Request timed out. Try again or pick a faster model."),
      timeout,
    );
    signal?.addEventListener("abort", abort);
    let received = 0;
    for (const stream of [child.stdout, child.stderr]) {
      stream.setEncoding("utf8").on("data", (chunk) => {
        if (reason) return;
        received += Buffer.byteLength(chunk);
        if (received > 4 * 1024 * 1024)
          return stop(
            "Agent output exceeded 4 MiB. Ask for a shorter response.",
          );
        if (stream === child.stdout) out += chunk;
        else err += chunk;
      });
    }
    child.stdin.on("error", () => {});
    child.on("error", reject);
    child.on("close", (code) => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
      if (reason) reject(Error(reason));
      else resolve({ code, out, err });
    });
    child.stdin.end(input);
  });
}
const status = () =>
  Promise.all(
    Object.entries(providers).map(async ([name, p]) => {
      const file = find(p.bin);
      const { install, login } = p;
      if (!file) return { name, install, login, installed: false, models: [] };
      const [signedIn, models] = await Promise.all([
        p.signedIn(file).catch(() => false),
        p.models(file).catch(() => []),
      ]);
      return {
        name,
        install,
        login,
        installed: true,
        signedIn,
        models: models || [],
      };
    }),
  );
// Every turn sends the full transcript, so the app never depends on CLI session files.
function transcript(messages) {
  const [first, ...rest] = messages.slice(1);
  if (!rest.length) return first.content;
  return (
    "Session context:\n" +
    first.content +
    "\n\nConversation so far:\n\n" +
    rest
      .map((m) => (m.role === "user" ? "User" : "Coach") + ": " + m.content)
      .join("\n\n") +
    "\n\nWrite only the coach's next reply."
  );
}
async function ask(config, messages, cwd, signal, web = false) {
  const p =
    Object.hasOwn(providers, config.provider) && providers[config.provider];
  if (!p) throw Error("Choose Claude Code, Codex or Gemini, then retry.");
  if (
    typeof config.model !== "string" ||
    (config.model && !/^[\w][\w.:/-]{0,199}$/.test(config.model))
  )
    throw Error("That model name is not valid.");
  if (
    !Array.isArray(messages) ||
    messages.length < 2 ||
    messages.length > 500 ||
    messages.some((m) => typeof m?.content !== "string") ||
    messages.reduce((sum, m) => sum + Buffer.byteLength(m.content), 0) >
      2 * 1024 * 1024
  )
    throw Error("Conversation too large. Start a shorter session.");
  const file = find(p.bin);
  if (!file)
    throw Error(config.provider + " is not installed. Run: " + p.install);
  fs.mkdirSync(cwd, { recursive: true });
  const system = disarm(
    messages[0].content +
      (web
        ? " Answer directly in chat. Use only web search. Do not read files or run commands."
        : " Answer directly in chat. Do not use tools or read files."),
  );
  fs.writeFileSync(path.join(cwd, "system.md"), system);
  fs.writeFileSync(
    path.join(cwd, "no-tools.toml"),
    (web
      ? '[[rule]]\ntoolName = "google_web_search"\ndecision = "allow"\npriority = 999\n\n'
      : "") +
      `[[rule]]\ntoolName = "*"\ndecision = "deny"\npriority = ${web ? 998 : 999}\n`,
  );
  const text = disarm(transcript(messages));
  const cleanup = config.provider === "Gemini" ? geminiCleanup(cwd) : null;
  const result = await run(file, p.args(config.model, web), {
    input: config.provider === "Claude Code" ? text : system + "\n\n" + text,
    cwd,
    signal,
    timeout: 600000,
  }).finally(() => {
    cleanup?.();
  });
  const answer = p.answer(result);
  if (answer.text?.trim()) return rearm(answer.text);
  throw Error(
    answer.error ||
      result.err.match(/^.*error.*$/im)?.[0].trim() ||
      config.provider + " returned no answer.",
  );
}
// Gemini names local project caches after the working directory. Only remove
// fresh, app-namespaced entries. Do not follow junctions or touch prior data.
function geminiCleanup(cwd) {
  const name = path.basename(cwd);
  if (!/^rayjobprep-[a-f0-9-]{36}-[a-zA-Z0-9]{6}$/.test(name))
    throw Error("Invalid temporary directory.");
  const root = path.join(home, ".gemini");
  const dirs = ["tmp", "history"].map((k) => path.join(root, k, name));
  const linked = (file) =>
    fs.lstatSync(file, { throwIfNoEntry: false })?.isSymbolicLink();
  const unsafe = (dir) =>
    linked(root) || linked(path.dirname(dir)) || linked(dir);
  if (dirs.some((dir) => unsafe(dir) || fs.existsSync(dir)))
    throw Error("Cannot safely prepare Gemini storage.");
  return () => {
    for (const dir of dirs) {
      if (unsafe(dir)) throw Error("Cannot safely clean up Gemini storage.");
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
    }
  };
}
module.exports = { status, ask, find, run, lines };
