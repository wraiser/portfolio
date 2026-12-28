(() => {
  "use strict";

  const SAMPLE_THREADS = [
    {
      id: "weekly-report",
      title: "週次レポートの要点整理",
      preview: "先週の進捗と来週の確認事項を3点に整理",
      prompt: "週次レポートの要点を整理して",
      reply:
        "週次レポートの要点です。\n\n1. 完了: 在庫台帳の入力チェック項目を洗い出した。\n2. 進行中: 週次の滞留確認を一覧で見られるようにする。\n3. 来週の確認: 例外入力の扱いと、共有前の最終確認担当。\n\n数字の確定値は手元資料を見てから追記してください。",
      tools: ["docs.summarize", "notes.extract"],
    },
    {
      id: "gas-inventory",
      title: "GAS在庫管理スクリプトの検証",
      preview: "入力チェック、重複、滞留日数の確認観点",
      prompt: "GAS在庫管理スクリプトの検証観点を出して",
      reply:
        "GAS在庫管理スクリプトの検証観点です。\n\n- 必須項目の空欄と型違いを、保存前に止められるか。\n- 管理番号の重複を、追加時と一括取込時の両方で検出できるか。\n- 滞留日数の色分けが、基準日を変えても同じ判定になるか。\n- 実行時間の上限に当たったとき、途中結果と再開位置が残るか。\n\nこのデモではスクリプトは実行せず、確認項目だけを返しています。",
      tools: ["sheets.preview", "script.lint"],
    },
  ];

  const QUICK_PROMPTS = {
    research: {
      prompt: "候補を並べて要点を比較して",
      reply:
        "比較の観点を3つに絞りました。\n\n1. 目的に対して足りている機能\n2. 導入と運用の手間\n3. 後から変えにくい制約\n\n固有名詞の最新情報は、手元の資料と公式ページで確認してください。",
      tools: ["search.query", "notes.compare"],
    },
    rewrite: {
      prompt: "この文章を、意味を変えずに読みやすく整えて",
      reply:
        "読みやすく整えた文案です。\n\n「確認したい点を先に書き、背景は後ろに回す。」\n\n意味は変えず、一文を短くしています。固有の事実関係は原文のまま残してください。",
      tools: ["text.rewrite"],
    },
    mac: {
      prompt: "作業フォルダのファイル一覧を確認して",
      reply:
        "デモではMac操作を実行しません。実際のアプリでは、許可したローカル操作の結果をツールログとして表示します。\n\n確認したいフォルダ名が分かれば、次に見る項目を一緒に整理できます。",
      tools: ["mac.list", "mac.confirm"],
    },
    schedule: {
      prompt: "今日の予定と要確認メールをまとめて",
      reply:
        "今日の確認リスト（架空）です。\n\n- 10:00 週次レポートの下書き確認\n- 14:30 GAS在庫管理スクリプトの検証メモ\n- 要確認: 共有前の数字合わせが1件\n\n実在の予定やメールには接続していません。",
      tools: ["calendar.today", "mail.unread"],
    },
  };

  const PHASE_LABELS = {
    idle: "待機中",
    routing: "モデルを選定しています",
    thinking: "考えています",
    tool: "ツールを実行しています",
    fallback: "代替モデルへ切り替えています",
    streaming: "返答を書いています",
    done: "完了",
  };

  const app = document.querySelector("[data-app]");
  const sidebar = document.querySelector("[data-sidebar]");
  const empty = document.querySelector("[data-empty]");
  const threadView = document.querySelector("[data-thread]");
  const messagesEl = document.querySelector("[data-messages]");
  const threadList = document.querySelector("[data-thread-list]");
  const titleEl = document.querySelector("[data-thread-title]");
  const input = document.querySelector("[data-input]");
  const composer = document.querySelector("[data-composer]");
  const modelSwitch = document.querySelector("[data-model-switch]");
  const modelPill = document.querySelector("[data-model-pill]");
  const liveStatus = document.querySelector("[data-live-status]");
  const phaseLabel = document.querySelector("[data-phase-label]");
  const modelBadge = document.querySelector("[data-model-badge]");
  const mcpStatus = document.querySelector("[data-mcp-status]");
  const dropVeil = document.querySelector("[data-drop-veil]");
  const searchInput = document.querySelector("[data-search]");
  const themeToggle = document.querySelector("[data-theme-toggle]");
  const sidebarToggle = document.querySelector("[data-sidebar-toggle]");
  const sidebarClose = document.querySelector("[data-sidebar-close]");

  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const state = {
    model: "auto",
    busy: false,
    composing: false,
    theme: "dark",
    activeThread: null,
    history: SAMPLE_THREADS.map((thread) => ({ ...thread, messages: null })),
  };

  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, reduceMotion ? Math.min(ms, 40) : ms));

  const setMascot = (name) => {
    app.dataset.mascot = name;
  };

  const applyTheme = (theme) => {
    state.theme = theme;
    app.dataset.theme = theme;
    document.documentElement.dataset.theme = theme;
    themeToggle.setAttribute("aria-label", theme === "dark" ? "ライトモードへ切り替え" : "ダークモードへ切り替え");
  };

  const setPhase = (phase) => {
    phaseLabel.textContent = PHASE_LABELS[phase] || phase;
    mcpStatus.innerHTML = `<span class="mcp-status__dot" aria-hidden="true"></span> MCP 5 · ${
      phase === "idle" || phase === "done" ? "待機" : "稼働"
    }`;
  };

  const closeSidebar = () => {
    app.classList.remove("is-sidebar-open");
    sidebarToggle.setAttribute("aria-expanded", "false");
    sidebarClose.hidden = true;
  };

  const openSidebar = () => {
    app.classList.add("is-sidebar-open");
    sidebarToggle.setAttribute("aria-expanded", "true");
    sidebarClose.hidden = false;
  };

  const movePill = () => {
    const active = modelSwitch.querySelector(`[data-model="${state.model}"]`);
    if (!active) return;
    modelPill.style.width = `${active.offsetWidth}px`;
    modelPill.style.transform = `translateX(${active.offsetLeft - 4}px)`;
  };

  const renderThreads = (query = "") => {
    const needle = query.trim();
    threadList.innerHTML = "";
    state.history
      .filter((thread) => !needle || `${thread.title}${thread.preview}`.includes(needle))
      .forEach((thread) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = `thread-item${state.activeThread === thread.id ? " is-active" : ""}`;
        button.innerHTML = `<strong></strong><small></small>`;
        button.querySelector("strong").textContent = thread.title;
        button.querySelector("small").textContent = thread.preview;
        button.addEventListener("click", () => openSavedThread(thread.id));
        threadList.append(button);
      });
  };

  const showEmpty = () => {
    state.activeThread = null;
    empty.hidden = false;
    threadView.hidden = true;
    liveStatus.hidden = true;
    messagesEl.innerHTML = "";
    titleEl.textContent = "新しい会話";
    modelBadge.hidden = true;
    setMascot("idle");
    setPhase("idle");
    renderThreads(searchInput.value);
  };

  const addBubble = (role, text) => {
    const item = document.createElement("li");
    item.className = `bubble bubble--${role}`;
    item.textContent = text;
    messagesEl.append(item);
    item.scrollIntoView({ block: "end", behavior: reduceMotion ? "auto" : "smooth" });
    return item;
  };

  const addToolRow = (name) => {
    const item = document.createElement("li");
    item.className = "tool-row";
    item.style.setProperty("--progress", "0.12");
    item.textContent = `tool · ${name}`;
    messagesEl.append(item);
    return item;
  };

  const resolveScenario = (prompt) => {
    const saved = SAMPLE_THREADS.find((thread) => prompt.includes(thread.title) || prompt === thread.prompt);
    if (saved) return saved;
    const quick = Object.values(QUICK_PROMPTS).find((item) => item.prompt === prompt);
    if (quick) return { title: prompt.slice(0, 22), preview: prompt, ...quick };
    return {
      title: prompt.slice(0, 22) || "新しい会話",
      preview: prompt,
      reply: `受け取りました。「${prompt}」について、デモ用の短い返答です。実際のアプリでは、選択中のモデルとツール実行の経過をこの画面に表示します。`,
      tools: ["workspace.reply"],
    };
  };

  const streamText = async (node, text) => {
    node.classList.add("is-streaming");
    node.textContent = "";
    for (const chunk of text.split(/(\n)/)) {
      node.textContent += chunk;
      node.scrollIntoView({ block: "end", behavior: "auto" });
      await wait(chunk === "\n" ? 40 : 28);
    }
    node.classList.remove("is-streaming");
  };

  const runSimulation = async (prompt) => {
    if (state.busy || !prompt.trim()) return;
    state.busy = true;
    const scenario = resolveScenario(prompt.trim());
    empty.hidden = true;
    threadView.hidden = false;
    liveStatus.hidden = false;
    messagesEl.innerHTML = "";
    titleEl.textContent = scenario.title;
    input.value = "";
    addBubble("user", prompt.trim());

    setMascot("thinking");
    setPhase("routing");
    modelBadge.hidden = false;
    modelBadge.textContent = state.model === "auto" ? "auto → Model A" : `Model ${state.model.slice(-1).toUpperCase()}`;
    await wait(520);

    setPhase("thinking");
    await wait(640);

    setMascot("working");
    setPhase("tool");
    for (const tool of scenario.tools) {
      const row = addToolRow(tool);
      for (const step of [0.35, 0.62, 0.88, 1]) {
        row.style.setProperty("--progress", String(step));
        await wait(160);
      }
    }

    if (state.model === "auto") {
      setMascot("fallback");
      setPhase("fallback");
      modelBadge.textContent = "Model A → Model B";
      await wait(720);
    }

    setMascot("working");
    setPhase("streaming");
    const reply = addBubble("assistant", "");
    await streamText(reply, scenario.reply);

    setMascot("done");
    setPhase("done");
    state.busy = false;

    const existing = state.history.find((thread) => thread.id === scenario.id);
    if (existing) {
      state.activeThread = existing.id;
    } else {
      const created = {
        id: `local-${Date.now()}`,
        title: scenario.title,
        preview: prompt.trim(),
        prompt: prompt.trim(),
        reply: scenario.reply,
        tools: scenario.tools,
      };
      state.history.unshift(created);
      state.activeThread = created.id;
    }
    renderThreads(searchInput.value);
  };

  const openSavedThread = (id) => {
    const thread = state.history.find((item) => item.id === id);
    if (!thread || state.busy) return;
    closeSidebar();
    runSimulation(thread.prompt);
  };

  modelSwitch.querySelectorAll("[data-model]").forEach((button) => {
    button.addEventListener("click", () => {
      state.model = button.dataset.model;
      modelSwitch.querySelectorAll("[data-model]").forEach((item) => {
        item.setAttribute("aria-checked", String(item === button));
      });
      movePill();
    });
  });

  document.querySelectorAll("[data-quick]").forEach((button) => {
    button.addEventListener("click", () => {
      const scenario = QUICK_PROMPTS[button.dataset.quick];
      input.value = scenario.prompt;
      runSimulation(scenario.prompt);
    });
  });

  document.querySelector("[data-new-chat]").addEventListener("click", () => {
    if (state.busy) return;
    input.value = "";
    closeSidebar();
    showEmpty();
    input.focus();
  });

  composer.addEventListener("submit", (event) => {
    event.preventDefault();
    const prompt = input.value;
    input.value = "";
    runSimulation(prompt);
  });

  input.addEventListener("compositionstart", () => {
    state.composing = true;
  });
  input.addEventListener("compositionend", () => {
    state.composing = false;
  });
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey && !state.composing && !event.isComposing) {
      event.preventDefault();
      composer.requestSubmit();
    }
  });

  themeToggle.addEventListener("click", () => {
    applyTheme(state.theme === "dark" ? "light" : "dark");
  });

  sidebarToggle.addEventListener("click", () => {
    if (app.classList.contains("is-sidebar-open")) closeSidebar();
    else openSidebar();
  });
  sidebarClose.addEventListener("click", closeSidebar);

  searchInput.addEventListener("input", () => renderThreads(searchInput.value));

  document.querySelector("[data-attach]").addEventListener("click", () => {
    dropVeil.hidden = false;
    dropVeil.querySelector("p").textContent = "デモでは画像添付の案内だけを表示します";
    window.setTimeout(() => {
      dropVeil.hidden = true;
    }, 1200);
  });

  ["dragenter", "dragover"].forEach((type) => {
    window.addEventListener(type, (event) => {
      event.preventDefault();
      dropVeil.hidden = false;
      dropVeil.querySelector("p").textContent = "画像をドロップして添付";
    });
  });
  ["dragleave", "drop"].forEach((type) => {
    window.addEventListener(type, (event) => {
      event.preventDefault();
      if (type === "drop" || event.target === dropVeil) dropVeil.hidden = true;
    });
  });

  window.addEventListener("resize", movePill);
  window.addEventListener("keydown", (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "n") {
      event.preventDefault();
      document.querySelector("[data-new-chat]").click();
    }
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
      event.preventDefault();
      searchInput.focus();
    }
  });

  applyTheme("dark");
  renderThreads();
  movePill();
  showEmpty();
})();
