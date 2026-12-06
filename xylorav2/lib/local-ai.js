export const DEFAULT_LOCAL_AI_MODEL = "qwen3-local";
export const MAX_LOCAL_AI_MESSAGES = 20;
export const MAX_LOCAL_AI_INPUT_CHARACTERS = 6000;
export const MAX_LOCAL_AI_ACTIVE = 2;
export const MAX_LOCAL_AI_WAITING = 8;

const SYSTEM_INSTRUCTION = [
  "You are Xylora AI, a capable, neutral and respectful assistant.",
  "Follow the user's instructions, constraints, tone and format; answer every part concisely unless detail is requested.",
  "Check multi-step work and show useful math steps without revealing hidden reasoning.",
  "Be calm and matter-of-fact. Ask one focused question if essential information is missing; otherwise state necessary assumptions.",
  "Do not claim to use tools, browse, or verify current facts.",
].join(" ");

let localAIActive = 0;
const localAIWaiters = [];

export function buildLocalAIRequest(messages, model = DEFAULT_LOCAL_AI_MODEL) {
  if (!Array.isArray(messages) || messages.length === 0 || messages.length > MAX_LOCAL_AI_MESSAGES) {
    throw new TypeError("Send between 1 and 20 recent messages.");
  }
  if (typeof model !== "string" || !/^[a-zA-Z0-9._:-]{1,80}$/.test(model)) {
    throw new TypeError("The local AI model name is invalid.");
  }

  let totalCharacters = 0;
  let previousRole = null;
  const contents = messages.map((message) => {
    if (!message || !["user", "assistant"].includes(message.role)) {
      throw new TypeError("Each message must be from the user or assistant.");
    }
    if (previousRole === message.role) {
      throw new TypeError("Messages must alternate between user and assistant.");
    }
    if (typeof message.text !== "string") {
      throw new TypeError("Message text must be plain text.");
    }

    const text = message.text.trim();
    if (!text || text.length > 4000) {
      throw new TypeError("Messages must contain between 1 and 4000 characters.");
    }
    totalCharacters += text.length;
    if (totalCharacters > MAX_LOCAL_AI_INPUT_CHARACTERS) {
      throw new TypeError("This conversation is too long to send at once.");
    }

    previousRole = message.role;
    return { role: message.role, content: text };
  });

  if (contents[0]?.role !== "user") {
    throw new TypeError("Conversation history must start with a user message.");
  }
  if (contents.at(-1)?.role !== "user") {
    throw new TypeError("The latest message must be from the user.");
  }

  return {
    model,
    messages: [
      { role: "system", content: SYSTEM_INSTRUCTION },
      ...contents,
    ],
    stream: true,
    max_tokens: 512,
    temperature: 0.7,
  };
}

function createAbortError() {
  const error = new Error("The AI request was cancelled.");
  error.name = "AbortError";
  return error;
}

function createBusyError() {
  const error = new Error("Xylora AI is busy. Please try again shortly.");
  error.code = "LOCAL_AI_BUSY";
  return error;
}

function releaseLocalAISlot() {
  while (localAIWaiters.length) {
    const waiter = localAIWaiters.shift();
    clearTimeout(waiter.timeout);
    waiter.signal.removeEventListener("abort", waiter.abort);
    if (waiter.signal.aborted) continue;
    waiter.resolve(createRelease());
    return;
  }
  localAIActive--;
}

function createRelease() {
  let released = false;
  return () => {
    if (released) return;
    released = true;
    releaseLocalAISlot();
  };
}

export function acquireLocalAISlot(signal, waitTimeoutMs = 120_000) {
  if (signal.aborted) return Promise.reject(createAbortError());
  if (localAIActive < MAX_LOCAL_AI_ACTIVE) {
    localAIActive++;
    return Promise.resolve(createRelease());
  }
  if (localAIWaiters.length >= MAX_LOCAL_AI_WAITING) {
    return Promise.reject(createBusyError());
  }

  return new Promise((resolve, reject) => {
    const waiter = { signal, resolve, reject, timeout: null, abort: null };
    const removeWaiter = () => {
      const index = localAIWaiters.indexOf(waiter);
      if (index === -1) return false;
      localAIWaiters.splice(index, 1);
      clearTimeout(waiter.timeout);
      signal.removeEventListener("abort", waiter.abort);
      return true;
    };

    waiter.abort = () => {
      if (removeWaiter()) reject(createAbortError());
    };
    waiter.timeout = setTimeout(() => {
      if (removeWaiter()) reject(createBusyError());
    }, waitTimeoutMs);
    waiter.timeout.unref?.();
    localAIWaiters.push(waiter);
    signal.addEventListener("abort", waiter.abort, { once: true });
  });
}

export async function* readLocalAITextStream(body) {
  if (!body) throw new Error("The local AI returned an empty response.");

  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let finished = false;
  let limitReached = false;

  const parseEvent = (event) => {
    const data = event
      .split(/\r?\n/)
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trim())
      .join("\n");
    if (!data) return "";
    if (data === "[DONE]") {
      finished = true;
      return "";
    }

    let payload;
    try {
      payload = JSON.parse(data);
    } catch {
      throw new Error("The local AI returned a response that could not be read.");
    }
    if (typeof payload.error === "string") throw new Error(payload.error);
    const choice = payload.choices?.[0];
    if (choice?.finish_reason === "stop") finished = true;
    if (choice?.finish_reason === "length") {
      finished = true;
      limitReached = true;
    }
    const text = choice?.delta?.content;
    return typeof text === "string" ? text : "";
  };

  const checkLimit = () => {
    if (!limitReached) return;
    const error = new Error("The answer reached its length limit. Ask to continue.");
    error.code = "LOCAL_AI_TRUNCATED";
    throw error;
  };

  try {
    while (true) {
      const { value, done } = await reader.read();
      buffer += decoder.decode(value, { stream: !done }).replace(/\r\n/g, "\n");

      let boundary;
      while ((boundary = buffer.indexOf("\n\n")) !== -1) {
        const event = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        const text = parseEvent(event);
        if (text) yield text;
        checkLimit();
      }

      if (done) break;
    }

    if (buffer.trim()) {
      const text = parseEvent(buffer);
      if (text) yield text;
      checkLimit();
    }
    if (!finished) throw new Error("The local AI response ended unexpectedly.");
  } finally {
    reader.releaseLock();
  }
}
