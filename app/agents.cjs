const { spawn } = require("node:child_process");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const home = os.homedir();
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
const providers = {
  "Claude Code": {
    bin: "claude",
    install: "irm https://claude.ai/install.ps1 | iex",
    login: "claude auth login",
    args: (model) => [
      ...["-p", "--output-format", "json", "--tools", "", "--safe-mode"],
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
    models: async () => ["opus", "sonnet", "haiku", "fable"],
  },
  Codex: {
    bin: "codex",
    install: "npm install -g @openai/codex",
    login: "codex login",
    args: (model) => [
      ...["exec", "--json", "--ephemeral", "--skip-git-repo-check"],
      ...["--ignore-user-config", "--ignore-rules", "--sandbox", "read-only"],
      ...["-c", "web_search=disabled", "-c", "agents.enabled=false"],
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
        .map((m) => m.slug),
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
        (m) => m.id,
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
    for (const ext of [".exe", ".cmd"]) {
      const file = path.join(dir, bin + ext);
      if (fs.existsSync(file)) return file;
    }
}
function run(
  file,
  args,
  { input = "", cwd = path.dirname(file), signal, timeout = 20000 } = {},
) {
  return new Promise((resolve, reject) => {
    const shim = file.endsWith(".cmd");
    const child = shim
      ? spawn(
          `"${file}"`,
          args.map((a) => `"${a}"`),
          {
            cwd,
            shell: true,
            windowsHide: true,
          },
        )
      : spawn(file, args, { cwd, windowsHide: true });
    let out = "",
      err = "",
      reason;
    // The CLIs start helper processes, so stop the whole tree.
    const stop = (why) => {
      reason = why;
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
    child.stdout.setEncoding("utf8").on("data", (d) => (out += d));
    child.stderr.setEncoding("utf8").on("data", (d) => (err += d));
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
async function ask(config, messages, cwd, signal) {
  const p =
    Object.hasOwn(providers, config.provider) && providers[config.provider];
  if (!p) throw Error("Choose Claude Code, Codex or Gemini, then retry.");
  if (config.model && !/^[\w.:/-]+$/.test(config.model))
    throw Error("That model name is not valid.");
  const file = find(p.bin);
  if (!file)
    throw Error(config.provider + " is not installed. Run: " + p.install);
  fs.mkdirSync(cwd, { recursive: true });
  const system = disarm(
    messages[0].content +
      " Answer directly in chat. Do not use tools or read files.",
  );
  fs.writeFileSync(path.join(cwd, "system.md"), system);
  fs.writeFileSync(
    path.join(cwd, "no-tools.toml"),
    '[[rule]]\ntoolName = "*"\ndecision = "deny"\npriority = 999\n',
  );
  const text = disarm(transcript(messages));
  const result = await run(file, p.args(config.model), {
    input: config.provider === "Claude Code" ? text : system + "\n\n" + text,
    cwd,
    signal,
    timeout: 600000,
  }).finally(() => {
    if (config.provider !== "Gemini") return;
    // Gemini CLI keeps a copy of every chat, filed under the session folder's name.
    for (const dir of ["tmp", "history"])
      fs.rmSync(path.join(home, ".gemini", dir, path.basename(cwd)), {
        recursive: true,
        force: true,
        maxRetries: 5,
      });
  });
  const answer = p.answer(result);
  if (answer.text?.trim()) return rearm(answer.text);
  throw Error(
    answer.error ||
      result.err.match(/^.*error.*$/im)?.[0].trim() ||
      config.provider + " returned no answer.",
  );
}
module.exports = { status, ask };
