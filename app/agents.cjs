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
// Output arrives in pieces. Calls back with each whole line.
function eachLine(show) {
  let partial = "";
  return (chunk) => {
    const whole = (partial + chunk).split("\n");
    partial = whole.pop().slice(-8000000);
    for (const line of whole) show(line);
  };
}
// Tokens used, and what Claude estimates they cost at API prices.
const count = (input, output, cost) => {
  const [a, b, c] = [input, output, cost].map((v) => (v > 0 ? Number(v) : 0));
  return a + b ? { input: a, output: b, cost: c } : undefined;
};
const sum = (list, ...names) =>
  list.reduce((n, x) => n + names.reduce((m, k) => m + (+x?.[k] || 0), 0), 0);
// Claude counts from the start of its process, over every model it used.
function claudeUsage(e) {
  const models = Object.values(e?.modelUsage ?? {});
  return models.length
    ? count(
        sum(
          models,
          ...[
            "inputTokens",
            "cacheReadInputTokens",
            "cacheCreationInputTokens",
          ],
        ),
        sum(models, "outputTokens"),
        sum(models, "costUSD"),
      )
    : count(
        sum(
          [e?.usage],
          ...["input_tokens", "cache_read_input_tokens"],
          "cache_creation_input_tokens",
        ),
        sum([e?.usage], "output_tokens"),
        e?.total_cost_usd,
      );
}
// Whether an agent failed because of its plan's limit, and when that resets.
// Claude says so in an event. Codex writes its own local time in the message.
function limitOf(message, events = []) {
  const info = events.findLast(
    (e) => e.rate_limit_info?.status === "rejected",
  )?.rate_limit_info;
  const reached =
    /\b(usage|session|weekly|rate|request) limit|hit your .{0,40}limit|limit reached|\bquota\b|resource_exhausted|too many requests|\b429\b|overloaded|at capacity/i;
  if (!info && !reached.test(message)) return undefined;
  const [, date, time] =
    /try again at (?:(\w{3} \d{1,2})\w\w, (?=\d{4}))?((?:\d{4} )?\d{1,2}:\d\d [AP]M)/i.exec(
      message,
    ) ?? [];
  const at =
    info?.resetsAt * 1000 ||
    (time &&
      // The seconds are left out, so wait for the next minute.
      60000 +
        Date.parse(
          date ? `${date}, ${time}` : new Date().toDateString() + " " + time,
        ));
  return { resets: at > Date.now() ? at : 0 };
}
// The CLIs attach local files for "@path" before the model runs, even with tools
// off, so send a lookalike character and swap it back in the reply.
const disarm = (text) => text.replaceAll("@", "\uff20");
const rearm = (text) => text.replaceAll("\uff20", "@");
// Coding tools stay off: a pasted job description must not be able to touch files.
// Web search is only on for tools that send no resume, contacts or profile.
// Used when nobody chose a Claude model. Every paid plan includes Opus.
const claudeModel = "claude-opus-5-6";
// What Claude Code may use when a plan does not include the chosen model. It
// never falls back to Fable, which costs extra on some plans.
const claudeArgs = (model) => [
  ...["--model", model],
  "--fallback-model",
  [claudeModel, "claude-sonnet-5-6", "claude-haiku-5-5"]
    .filter((id) => id !== model)
    .join(","),
];
// The model that answered instead, when the chosen one was not available.
const replaced = (events) => {
  const id = events.findLast(
    (e) => e.type === "system" && e.subtype === "model_fallback",
  )?.fallback_model;
  return /^claude-[\w-]{1,80}$/.test(id) ? id : undefined;
};
// Puts the newest model of an agent's strongest family first.
function strongest(models, family) {
  const version = ({ id }) => family.exec(id)?.[1].split(".").map(Number);
  const [best] = models.filter(version).sort((a, b) => {
    const [x, y] = [version(a), version(b)];
    return y[0] - x[0] || (y[1] ?? 0) - (x[1] ?? 0);
  });
  return best ? [best, ...models.filter((m) => m !== best)] : models;
}
const providers = {
  "Claude Code": {
    bin: "claude",
    install: windows
      ? "irm https://claude.ai/install.ps1 | iex"
      : "curl -fsSL https://claude.ai/install.sh | bash",
    login: "claude auth login",
    args: (model, web) => [
      ...["-p", "--output-format", "stream-json", "--verbose"],
      ...["--include-partial-messages", "--tools", web ? "WebSearch" : ""],
      ...(web ? ["--allowedTools", "WebSearch"] : []),
      "--safe-mode",
      ...["--strict-mcp-config", "--no-session-persistence"],
      ...["--system-prompt-file", "system.md"],
      ...(model ? claudeArgs(model) : []),
    ],
    answer: ({ out }) => {
      const events = lines(out),
        r = events.findLast((e) => e.type === "result");
      return {
        ...(r?.is_error ? { error: r.result } : { text: r?.result }),
        usage: claudeUsage(r),
        model: replaced(events),
      };
    },
    progress: (e, now) => {
      const { type, content_block: block, delta } = e.event ?? {},
        content = Array.isArray(e.message?.content) ? e.message.content : [];
      // Each turn starts over, and only the last one is the answer.
      if (type === "message_start") return { text: "" };
      if (block?.type === "thinking") return { stage: "thinking" };
      if (delta?.type === "text_delta" && typeof delta.text === "string")
        return { stage: "writing", text: now.text + delta.text };
      const search = content.find(
        (c) => c?.type === "tool_use" && c.name === "WebSearch",
      );
      if (e.type === "assistant" && search)
        return {
          stage: "searching",
          query: search.input?.query,
          searches: now.searches + 1,
          text: "",
        };
      if (e.type === "user" && content.some((c) => c?.type === "tool_result"))
        return { stage: "reading" };
    },
    signedIn: async (file) =>
      !!parse((await run(file, ["auth", "status"])).out)?.loggedIn,
    // The first model is the one to start with. Exact versions, so people know
    // which one runs. Claude Code cannot list them, so update these when new
    // ones come out.
    models: async (file) => {
      const fable = { id: "claude-fable-5-2", name: "Claude Fable 5.2" },
        others = [
          { id: claudeModel, name: "Claude Opus 5.6" },
          { id: "claude-sonnet-5-6", name: "Claude Sonnet 5.6" },
          { id: "claude-haiku-5-5", name: "Claude Haiku 5.5" },
        ];
      const plan = parse((await run(file, ["auth", "status"])).out);
      // Fable is the strongest, but only these plans include it. On others
      // Claude Code bills it as extra usage without asking.
      // https://support.claude.com/en/articles/15424964
      return /^(max|ultra)$/i.test(plan?.subscriptionType)
        ? [fable, ...others]
        : [...others, { ...fable, name: fable.name + ", may cost extra" }];
    },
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
      const used = events.findLast((e) => e.type === "turn.completed")?.usage;
      const usage = count(used?.input_tokens, used?.output_tokens);
      return failed
        ? { error: failed.error?.message }
        : {
            usage,
            text: events
              .filter((e) => e.item?.type === "agent_message" && e.item.text)
              .at(-1)?.item.text,
          };
    },
    // Codex sends whole messages, and names a search only once it is done.
    progress: ({ type, item }, now) => {
      if (type === "item.completed" && item?.type === "agent_message")
        return { stage: "writing", text: item.text };
      if (item?.type !== "web_search") return;
      if (type === "item.started")
        return { stage: "searching", query: "", text: "" };
      if (type !== "item.completed") return;
      return item.action?.type === "search"
        ? { stage: "reading", query: item.query, searches: now.searches + 1 }
        : { stage: "reading", query: "" };
    },
    signedIn: async (file) => (await run(file, ["login", "status"])).code === 0,
    models: async (file) =>
      strongest(
        parse((await run(file, ["debug", "models"])).out)
          .models.filter((m) => m.visibility === "list")
          .sort((a, b) => (a.priority ?? 0) - (b.priority ?? 0))
          .map((m) => ({ id: m.slug, name: m.display_name || m.slug })),
        /^gpt-(\d+(?:\.\d+)?)-astra$/,
      ),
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
      const used = Object.values(r?.stats?.models ?? {}).map((m) => m.tokens);
      return {
        ...(r?.error ? { error: r.error.message } : { text: r?.response }),
        usage: count(sum(used, "prompt"), sum(used, "candidates", "thoughts")),
      };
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
      strongest(
        parse((await run(file, ["models", "list", "-o", "json"])).out).map(
          (m) => ({ id: m.id, name: m.id }),
        ),
        /^gemini-(\d+(?:\.\d+)?)-neon$/,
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
// Starts a command-line tool, and returns how to stop it with its helpers.
function launch(file, args, cwd) {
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
  // The CLIs start helper processes, so stop the whole tree.
  const stop = () => {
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
      { windowsHide: true },
    ).on("error", () => child.kill());
  };
  return { child, stop };
}
function run(
  file,
  args,
  {
    input = "",
    cwd = path.dirname(file),
    signal,
    timeout = 20000,
    online,
  } = {},
) {
  return new Promise((resolve, reject) => {
    const { child, stop: kill } = launch(file, args, cwd);
    let out = "",
      err = "",
      reason;
    const stop = (why) => {
      if (reason) return;
      reason = why;
      kill();
    };
    const abort = () => stop("Stopped");
    const timer = setTimeout(
      () => stop("Request timed out. Try again or pick a faster model."),
      timeout,
    );
    signal?.addEventListener("abort", abort);
    let received = 0;
    const show = online && eachLine(online);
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
        if (stream === child.stdout) show?.(chunk);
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
// What is left of a plan. The agent asks its own provider, with its own
// sign-in, and no model runs, so this uses none of the plan.
const claudeLimits = (r) => {
  const all = r?.rate_limits;
  const list = all?.limits ?? [
    { ...all?.five_hour, kind: "session" },
    { ...all?.seven_day, kind: "weekly_all" },
  ];
  return list.map((x) => ({
    week: x.kind !== "session",
    // Some models have a weekly limit of their own.
    model: x.scope?.model?.display_name ?? "",
    used: x.percent ?? x.utilization,
    resets: Date.parse(x.resets_at),
  }));
};
const codexLimits = (r) =>
  [r?.rateLimits?.primary, r?.rateLimits?.secondary]
    .filter(Boolean)
    .map((x) => ({
      week: x.windowDurationMins > 1440,
      model: "",
      used: x.usedPercent,
      resets: x.resetsAt * 1000,
    }));
const plans = {
  "Claude Code": {
    args: [
      ...["-p", "--input-format", "stream-json"],
      ...["--output-format", "stream-json", "--verbose", "--tools", ""],
      ...["--safe-mode", "--strict-mcp-config", "--no-session-persistence"],
    ],
    first: {
      type: "control_request",
      request_id: "usage",
      request: { subtype: "get_usage" },
    },
    next: (e) =>
      e.type === "control_response" && {
        done: claudeLimits(e.response?.response),
      },
  },
  Codex: {
    args: ["app-server"],
    first: {
      id: 1,
      method: "initialize",
      params: { clientInfo: { name: "rayjobprep", version: "1" } },
    },
    next: (e) =>
      e.id === 1
        ? {
            say: [
              { method: "initialized" },
              { id: 2, method: "account/rateLimits/read" },
            ],
          }
        : e.id === 2 && { done: codexLimits(e.result) },
  },
};
// Null when the agent does not say, such as with an API key or an old version.
function planLeft(name) {
  const plan = Object.hasOwn(plans, name) && plans[name],
    file = plan && find(providers[name].bin);
  if (!file) return Promise.resolve(null);
  return new Promise((resolve) => {
    const { child, stop } = launch(file, plan.args, path.dirname(file));
    let over = false;
    const finish = (list) => {
      if (over) return;
      over = true;
      clearTimeout(timer);
      stop();
      const good = list?.filter((x) => Number.isFinite(x.used)) ?? [];
      resolve(
        good.length
          ? good.slice(0, 8).map((x) => ({
              week: x.week,
              model: String(x.model).slice(0, 40),
              left: Math.min(100, Math.max(0, 100 - Math.round(x.used))),
              resets: x.resets > 0 ? x.resets : 0,
            }))
          : null,
      );
    };
    const timer = setTimeout(finish, 15000);
    const say = (v) => child.stdin.write(JSON.stringify(v) + "\n");
    child.stdin.on("error", () => {});
    child.stderr.resume();
    child.on("error", () => finish());
    child.on("close", () => finish());
    child.stdout.setEncoding("utf8").on(
      "data",
      eachLine((line) => {
        try {
          const step = plan.next(parse(line) ?? {});
          step?.say?.forEach(say);
          if (step?.done) finish(step.done);
        } catch {
          finish();
        }
      }),
    );
    say(plan.first);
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
// Turns an agent's own events into what it is doing now, a few times a second.
// This is only for the screen. The answer always comes from the full output.
function reporter(read, send) {
  let now = { stage: "", query: "", searches: 0, text: "" },
    timer;
  const text = (v, max) =>
    typeof v === "string" ? rearm(v.slice(0, max)) : "";
  return {
    line: (line) => {
      try {
        const next = read(parse(line), now);
        if (!next) return;
        now = { ...now, ...next };
        timer ??= setTimeout(() => {
          timer = undefined;
          send({
            ...now,
            query: text(now.query, 120)
              .replace(/[\p{C}\s]+/gu, " ")
              .trim(),
            text: text(now.text, 20000),
          });
        }, 250);
      } catch {
        // An event in an unknown shape says nothing about progress.
      }
    },
    stop: () => clearTimeout(timer),
  };
}
async function ask(config, messages, cwd, signal, web = false, send) {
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
  const report = send && p.progress && reporter(p.progress, send);
  // Ending the program takes a moment, and nothing may appear meanwhile.
  signal?.addEventListener("abort", () => report?.stop(), { once: true });
  const result = await run(file, p.args(config.model, web), {
    input: config.provider === "Claude Code" ? text : system + "\n\n" + text,
    cwd,
    signal,
    timeout: 600000,
    online: report?.line,
  }).finally(() => {
    report?.stop();
    cleanup?.();
  });
  const answer = p.answer(result);
  const { usage, model } = answer;
  if (answer.text?.trim()) return { text: rearm(answer.text), usage, model };
  const message =
    answer.error ||
    result.err.match(/^.*error.*$/im)?.[0].trim() ||
    config.provider + " returned no answer.";
  const limit = limitOf(message, lines(result.out));
  throw Object.assign(Error(message), { usage, limit });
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
module.exports = {
  claudeArgs,
  claudeModel,
  status,
  ask,
  environment,
  launch,
  find,
  run,
  lines,
  parse,
  eachLine,
  claudeUsage,
  limitOf,
  planLeft,
};
