(() => {
  const STORAGE_KEY = "xylora-ai-chats-v1";
  const $ = (selector) => document.querySelector(selector);
  const historyList = $("#historyList");
  const messageList = $("#messages");
  const welcome = $("#welcome");
  const conversation = $("#conversation");
  const prompt = $("#prompt");
  const sendButton = $("#sendButton");
  const setupNotice = $("#setupNotice");
  const userBackground = $("#userBackground");
  const mathKeyboard = $("#mathKeyboard");
  const mathToggle = $("#mathToggle");
  const app = $(".ai-app");
  const mathKeys = [
    { label: "≤", value: "≤" }, { label: "≥", value: "≥" }, { label: "≠", value: "≠" }, { label: "≈", value: "≈" },
    { label: "±", value: "±" }, { label: "∞", value: "∞" }, { label: "√", value: "√()", caret: -1 }, { label: "π", value: "π" },
    { label: "∑", value: "∑" }, { label: "∫", value: "∫" }, { label: "Δ", value: "Δ" }, { label: "θ", value: "θ" },
    { label: "x²", value: "x²" }, { label: "xⁿ", value: "xⁿ" }, { label: "xₙ", value: "xₙ" }, { label: "a⁄b", value: "( )⁄( )", caret: -5 },
    { label: "×", value: "×" }, { label: "÷", value: "÷" }, { label: "·", value: "·" }, { label: "∠", value: "∠" },
    { label: "∈", value: "∈" }, { label: "∉", value: "∉" }, { label: "∝", value: "∝" }, { label: "∴", value: "∴" },
  ];

  let chats = loadChats();
  let currentChatId = chats[0]?.id || null;
  let activeController = null;
  let isSending = false;
  let statusAvailable = false;

  function applyUserBackground(value) {
    if (value === undefined) {
      try {
        value = localStorage.getItem("customBg");
      } catch (error) {
        console.warn("Unable to read the selected background:", error);
        userBackground.hidden = true;
        return;
      }
    }

    if (typeof value !== "string" || !value.trim()) {
      userBackground.removeAttribute("src");
      userBackground.hidden = true;
      return;
    }

    try {
      const url = new URL(value.trim(), location.origin);
      if (!["http:", "https:", "data:"].includes(url.protocol)) {
        throw new TypeError("The selected background URL uses an unsupported protocol.");
      }
      userBackground.src = url.href;
      userBackground.hidden = false;
    } catch (error) {
      console.warn("Unable to apply the selected background:", error);
      userBackground.removeAttribute("src");
      userBackground.hidden = true;
    }
  }

  userBackground.addEventListener("error", () => {
    console.warn("The selected background image could not be loaded.");
    userBackground.hidden = true;
  });
  window.addEventListener("storage", (event) => {
    if (event.key === "customBg" || event.key === null) applyUserBackground(event.newValue);
  });
  applyUserBackground();

  function loadChats() {
    try {
      const value = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
      if (!Array.isArray(value)) return [];
      return value
        .filter((chat) => chat && typeof chat.id === "string" && Array.isArray(chat.messages))
        .map((chat) => ({
          id: chat.id,
          title: typeof chat.title === "string" ? chat.title.slice(0, 80) : "New chat",
          updatedAt: Number(chat.updatedAt) || Date.now(),
          messages: chat.messages
            .filter((message) => message && ["user", "assistant"].includes(message.role) && typeof message.text === "string")
            .map((message) => ({
              role: message.role,
              text: message.thinking && !message.text
                ? "The response ended before any text arrived. Please try again."
                : message.text.slice(0, 8000),
              error: Boolean(message.error || (message.thinking && !message.text)),
            }))
            .slice(-80),
        }))
        .sort((a, b) => b.updatedAt - a.updatedAt);
    } catch (error) {
      console.warn("Unable to load saved AI chats:", error);
      return [];
    }
  }

  function saveChats() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(chats));
    } catch (error) {
      console.error("Unable to save AI chat history:", error);
      setupNotice.hidden = false;
      setupNotice.querySelector("b").textContent = "Chat not saved";
      setupNotice.querySelector("span:not(.notice-dot)").textContent = "This browser is out of storage. Clear space and try again.";
    }
  }

  function currentChat() {
    return chats.find((chat) => chat.id === currentChatId) || null;
  }

  function createChat() {
    stopSending();
    const chat = { id: crypto.randomUUID(), title: "New chat", updatedAt: Date.now(), messages: [] };
    chats.unshift(chat);
    currentChatId = chat.id;
    saveChats();
    render();
    prompt.focus();
  }

  function switchChat(id) {
    if (!chats.some((chat) => chat.id === id)) return;
    stopSending();
    currentChatId = id;
    app.classList.add("history-closed");
    $("#historyToggle").setAttribute("aria-expanded", "false");
    render();
  }

  function removeChat(id) {
    stopSending();
    chats = chats.filter((chat) => chat.id !== id);
    if (currentChatId === id) currentChatId = chats[0]?.id || null;
    saveChats();
    render();
  }

  function renderHistory() {
    historyList.replaceChildren();
    if (!chats.length) {
      const empty = document.createElement("div");
      empty.className = "history-empty";
      empty.textContent = "Your conversations will show up here.";
      historyList.append(empty);
      return;
    }

    for (const chat of chats) {
      const row = document.createElement("div");
      row.className = `history-item${chat.id === currentChatId ? " active" : ""}`;
      const open = document.createElement("button");
      open.type = "button";
      open.className = "history-open";
      open.textContent = chat.title || "New chat";
      open.title = chat.title || "New chat";
      open.addEventListener("click", () => switchChat(chat.id));

      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "history-delete";
      remove.setAttribute("aria-label", `Delete ${chat.title || "chat"}`);
      remove.title = "Delete chat";
      remove.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M5 7l1 14h12l1-14M9 7V4h6v3"/></svg>';
      remove.addEventListener("click", () => removeChat(chat.id));
      row.append(open, remove);
      historyList.append(row);
    }
  }

  function makeThinking(status = "thinking") {
    const wrap = document.createElement("span");
    wrap.className = "thinking";
    wrap.textContent = `${status} `;
    const dots = document.createElement("span");
    dots.className = "thinking-dots";
    dots.setAttribute("aria-hidden", "true");
    dots.innerHTML = "<i></i><i></i><i></i>";
    wrap.append(dots);
    return wrap;
  }

  function createAssistantRenderer(body, animated = false) {
    let pending = "";
    let codeTicks = 0;
    let warnedAboutKatex = false;
    let textNode = null;

    function append(node) {
      if (body.querySelector(".thinking")) body.replaceChildren();
      if (animated) node.classList.add("stream-chunk");
      body.append(node);
      textNode = null;
    }

    function appendText(text) {
      if (!text) return;
      if (textNode && textNode.parentNode === body.lastChild) {
        textNode.appendData(text);
        return;
      }
      const span = document.createElement("span");
      const nextTextNode = document.createTextNode(text);
      span.append(nextTextNode);
      append(span);
      textNode = nextTextNode;
    }

    function findClose(text, start, close) {
      for (let i = start; i < text.length; i++) {
        if (text.startsWith(close, i)) return i;
        if (text[i] === "\\") i++;
      }
      return -1;
    }

    return {
      write(text, final = false) {
        pending += text;
        let i = 0;
        while (i < pending.length) {
          if (pending[i] === "`") {
            let end = i + 1;
            while (pending[end] === "`") end++;
            const count = end - i;
            if (!final && end === pending.length && count < 3) break;
            if (!codeTicks) codeTicks = count >= 3 ? count : 1;
            else if (count === codeTicks || (codeTicks >= 3 && count >= codeTicks)) codeTicks = 0;
            i = end;
            continue;
          }
          if (pending[i] === "\\" && i + 1 === pending.length && !final) break;

          let open = "";
          let close = "";
          let displayMode = false;
          if (!codeTicks && pending[i] === "$") {
            if (i + 1 === pending.length && !final) break;
            displayMode = pending[i + 1] === "$";
            open = close = displayMode ? "$$" : "$";
          } else if (!codeTicks && pending[i] === "\\" && ["(", "["].includes(pending[i + 1])) {
            displayMode = pending[i + 1] === "[";
            open = pending.slice(i, i + 2);
            close = displayMode ? "\\]" : "\\)";
          }

          if (!open) {
            i += pending[i] === "\\" && i + 1 < pending.length ? 2 : 1;
            continue;
          }

          appendText(pending.slice(0, i));
          pending = pending.slice(i);
          i = 0;
          const end = findClose(pending, open.length, close);
          if (end < 0) {
            if (!final && pending.length < 512 && (displayMode || !pending.includes("\n"))) break;
            appendText(open);
            pending = pending.slice(open.length);
            continue;
          }
          if (open === "$" && (pending.slice(1, end).includes("`")
            || (/^\d/.test(pending.slice(1)) && /\d/.test(pending[end + 1] || "")))) {
            appendText(open);
            pending = pending.slice(1);
            continue;
          }

          const source = pending.slice(open.length, end);
          if (window.katex) {
            const math = document.createElement(displayMode ? "div" : "span");
            window.katex.render(source.trim(), math, {
              displayMode,
              throwOnError: false,
              trust: false,
              maxExpand: 1000,
              maxSize: 10,
            });
            append(math);
          } else {
            if (!warnedAboutKatex) {
              console.error("Xylora AI math renderer could not be loaded.");
              warnedAboutKatex = true;
            }
            appendText(pending.slice(0, end + close.length));
          }
          pending = pending.slice(end + close.length);
        }
        appendText(pending.slice(0, i));
        pending = pending.slice(i);
      },
    };
  }

  function renderMessages() {
    const chat = currentChat();
    const messages = chat?.messages || [];
    welcome.hidden = messages.length > 0;
    messageList.replaceChildren();

    for (const message of messages) {
      const row = document.createElement("article");
      row.className = `message ${message.role}${message.error ? " error" : ""}`;
      if (message.role === "assistant") {
        const avatar = document.createElement("div");
        avatar.className = "message-avatar";
        avatar.textContent = "✦";
        row.append(avatar);
      }

      const body = document.createElement("div");
      body.className = "message-body";
      if (message.thinking) body.append(makeThinking(message.status));
      else if (message.role === "assistant" && !message.error) {
        createAssistantRenderer(body).write(message.text, true);
      }
      else body.textContent = message.text;
      row.append(body);
      messageList.append(row);
    }
    requestAnimationFrame(() => { conversation.scrollTop = conversation.scrollHeight; });
  }

  function render() {
    const chat = currentChat();
    $("#chatTitle").textContent = chat?.title || "New chat";
    renderHistory();
    renderMessages();
  }

  function showError(text) {
    const chat = currentChat();
    if (!chat) {
      createChat();
      return showError(text);
    }
    chat.messages.push({ role: "assistant", text, error: true });
    chat.updatedAt = Date.now();
    saveChats();
    render();
  }

  function setSending(value) {
    isSending = value;
    sendButton.disabled = value;
    sendButton.classList.toggle("loading", value);
    sendButton.title = value ? "Thinking…" : "Send message";
    sendButton.setAttribute("aria-label", value ? "Thinking" : "Send message");
    if (!value) {
      const chat = currentChat();
      const last = chat?.messages.at(-1);
      if (last?.thinking) {
        last.thinking = false;
        if (!last.text) last.text = "The response ended before any text arrived. Please try again.";
        last.error = last.text.startsWith("The response ended");
        saveChats();
        render();
      }
    }
  }

  function stopSending() {
    if (!activeController) return;
    activeController.abort();
    activeController = null;
    setSending(false);
    if (currentChat()?.messages.at(-1)?.text) saveChats();
  }

  function fitPrompt() {
    prompt.style.height = "auto";
    prompt.style.height = `${Math.min(prompt.scrollHeight, 150)}px`;
  }

  function insertMath(value, caretOffset = 0) {
    const start = prompt.selectionStart;
    const end = prompt.selectionEnd;
    const next = prompt.value.slice(0, start) + value + prompt.value.slice(end);
    if (next.length > prompt.maxLength) return;
    prompt.value = next;
    const caret = start + value.length + caretOffset;
    prompt.focus();
    prompt.setSelectionRange(caret, caret);
    fitPrompt();
  }

  function buildMathKeyboard() {
    mathKeyboard.replaceChildren();
    for (const key of mathKeys) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "math-key";
      button.textContent = key.label;
      button.setAttribute("aria-label", `Insert ${key.label}`);
      button.addEventListener("mousedown", (event) => event.preventDefault());
      button.addEventListener("click", () => insertMath(key.value, key.caret || 0));
      mathKeyboard.append(button);
    }
  }

  async function checkStatus() {
    try {
      const response = await fetch("/api/ai/status", { cache: "no-store" });
      if (!response.ok) throw new Error(`AI status request failed (${response.status}).`);
      const status = await response.json();
      statusAvailable = status.available === true;
      setupNotice.hidden = statusAvailable;
    } catch (error) {
      console.warn("Unable to check Xylora AI status:", error);
      setupNotice.hidden = false;
    }
    if (!statusAvailable) {
      setupNotice.querySelector("b").textContent = "Xylora AI is unavailable";
      setupNotice.querySelector("span:not(.notice-dot)").textContent = "Xylora AI is starting or under heavy load. Please try again shortly.";
    }
  }

  function parseSseEvent(block, message) {
    let eventName = "message";
    const data = [];
    for (const line of block.split(/\r?\n/)) {
      if (line.startsWith("event:")) eventName = line.slice(6).trim();
      else if (line.startsWith("data:")) data.push(line.slice(5).trim());
    }
    if (!data.length) return;
    let payload;
    try { payload = JSON.parse(data.join("\n")); }
    catch { throw new Error("The AI returned a response that could not be read."); }
    if (eventName === "error") throw new Error(payload.error || "The AI connection was interrupted.");
    if (eventName === "status" && message.thinking) {
      if (payload.status === "waiting") message.status = "Waiting for another conversation";
      else if (payload.status === "preparing") message.status = "Preparing your answer";
      return;
    }
    if (typeof payload.text === "string") {
      message.text += payload.text;
      message.thinking = false;
    }
  }

  async function streamReply(response, message) {
    if (!response.body) throw new Error("The AI returned an empty response.");
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let renderQueued = false;
    let renderedLength = 0;
    let renderer = null;
    let streaming = true;
    const renderNewText = (final = false) => {
      if (message !== currentChat()?.messages.at(-1)) return;
      const body = messageList.lastElementChild?.querySelector(".message-body");
      if (!body) return;
      const thinking = body.querySelector(".thinking");
      if (thinking && message.thinking && message.status) {
        thinking.firstChild.textContent = `${message.status} `;
      }
      const follow = conversation.scrollHeight - conversation.scrollTop - conversation.clientHeight < 80;
      if (!renderer) renderer = createAssistantRenderer(body, true);
      renderer.write(message.text.slice(renderedLength), final);
      renderedLength = message.text.length;
      if (follow) conversation.scrollTop = conversation.scrollHeight;
    };
    const queueRender = () => {
      if (renderQueued) return;
      renderQueued = true;
      requestAnimationFrame(() => {
        renderQueued = false;
        if (streaming) renderNewText();
      });
    };

    try {
      while (true) {
        const { value, done } = await reader.read();
        buffer += decoder.decode(value, { stream: !done });
        const blocks = buffer.split(/\r?\n\r?\n/);
        buffer = blocks.pop();
        for (const block of blocks) {
          parseSseEvent(block, message);
          queueRender();
        }
        if (done) break;
      }
      if (buffer.trim()) parseSseEvent(buffer, message);
      renderNewText(true);
    } finally {
      streaming = false;
      reader.releaseLock();
    }
    if (!message.text) throw new Error("Xylora AI didn’t return a response. Try rephrasing your message.");
  }

  async function sendMessage() {
    if (isSending) return;
    const text = prompt.value.trim();
    if (!text) return;

    if (!currentChat()) createChat();
    const chat = currentChat();
    prompt.value = "";
    fitPrompt();
    chat.messages.push({ role: "user", text });
    if (chat.title === "New chat") chat.title = text.replace(/\s+/g, " ").slice(0, 42) || "New chat";
    const assistant = { role: "assistant", text: "", thinking: true };
    chat.messages.push(assistant);
    chat.updatedAt = Date.now();
    chats.sort((a, b) => b.updatedAt - a.updatedAt);
    currentChatId = chat.id;
    saveChats();
    render();
    setSending(true);

    const messages = chat.messages
      .filter((message) => !message.thinking && message.text)
      .slice(-19)
      .map(({ role, text: messageText }) => ({ role, text: messageText }));
    let contextLength = messages.reduce((length, message) => length + message.text.length, 0);
    while (messages.length > 1 && contextLength > 6000) {
      contextLength -= messages.shift().text.length;
      if (messages[0]?.role === "assistant") {
        contextLength -= messages.shift().text.length;
      }
    }
    const sendController = new AbortController();
    activeController = sendController;

    try {
      const response = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "text/event-stream" },
        body: JSON.stringify({ messages }),
        signal: sendController.signal,
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.error || `The AI request failed (${response.status}).`);
      }
      await streamReply(response, assistant);
      assistant.thinking = false;
      chat.updatedAt = Date.now();
      chats.sort((a, b) => b.updatedAt - a.updatedAt);
      saveChats();
    } catch (error) {
      if (error.name !== "AbortError") {
        assistant.thinking = false;
        assistant.error = true;
        const notice = error.message || "The AI connection was interrupted. Please try again.";
        assistant.text = assistant.text ? `${assistant.text}\n\n${notice}` : notice;
        chat.updatedAt = Date.now();
        saveChats();
        if (currentChatId === chat.id) {
          const row = messageList.lastElementChild;
          row?.classList.add("error");
          const body = row?.querySelector(".message-body");
          if (body) {
            body.replaceChildren();
            createAssistantRenderer(body).write(assistant.text, true);
          }
        }
      }
    } finally {
      if (activeController === sendController) {
        activeController = null;
        setSending(false);
      }
    }
  }

  $("#newChat").addEventListener("click", createChat);
  $("#sendButton").addEventListener("click", sendMessage);
  prompt.addEventListener("input", fitPrompt);
  prompt.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      sendMessage();
    }
  });
  mathToggle.addEventListener("click", () => {
    const opening = mathKeyboard.hidden;
    mathKeyboard.hidden = !opening;
    mathToggle.setAttribute("aria-expanded", String(opening));
    mathToggle.setAttribute("aria-label", opening ? "Close math keyboard" : "Open math keyboard");
    if (opening) prompt.focus();
  });
  $("#historyToggle").addEventListener("click", () => {
    const closed = app.classList.toggle("history-closed");
    $("#historyToggle").setAttribute("aria-expanded", String(!closed));
  });
  document.querySelectorAll("[data-prompt]").forEach((button) => {
    button.addEventListener("click", () => {
      prompt.value = button.dataset.prompt || "";
      fitPrompt();
      prompt.focus();
    });
  });

  buildMathKeyboard();
  if (window.matchMedia?.("(max-width: 760px)").matches) {
    app.classList.add("history-closed");
    $("#historyToggle").setAttribute("aria-expanded", "false");
  }
  render();
  void checkStatus();
})();
