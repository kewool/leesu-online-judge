type SseEventHandler = (data: any, event: string) => void | Promise<void>;

type SseHandlers = Record<string, SseEventHandler | undefined> & {
  message?: SseEventHandler;
  error?: SseEventHandler;
};

export function useSseStream() {
  const config = useRuntimeConfig();
  const { locale } = useLocale();

  function connectSse(path: string, handlers: SseHandlers) {
    const controller = new AbortController();
    let stopped = false;

    const run = async () => {
      while (!stopped) {
        try {
          await connectOnce(path, handlers, controller.signal, locale.value);
        } catch (error: any) {
          if (stopped || error?.name === "AbortError") {
            return;
          }
          await handlers.error?.(error, "error");
          await delay(1000);
        }
      }
    };

    void run();

    return () => {
      stopped = true;
      controller.abort();
    };
  }

  async function connectOnce(
    path: string,
    handlers: SseHandlers,
    signal: AbortSignal,
    language: string,
    attemptedRefresh = false,
  ) {
    let token = getAccessToken();
    if (!token) {
      await refreshAccessToken().catch(() => null);
      token = getAccessToken();
    }

    const headers = new Headers({
      Accept: "text/event-stream",
      "Accept-Language": language,
    });
    if (token) {
      headers.set("Authorization", `Bearer ${token}`);
    }

    const response = await fetch(`${config.public.apiBaseUrl}${path}`, {
      credentials: "include",
      headers,
      signal,
    });

    if (response.status === 401 && !attemptedRefresh) {
      await refreshAccessToken();
      return connectOnce(path, handlers, signal, language, true);
    }

    if (!response.ok || !response.body) {
      throw new Error(`SSE request failed with ${response.status}`);
    }

    await readSse(response.body, handlers, signal);
  }

  return {
    connectSse,
  };
}

async function readSse(
  body: ReadableStream<Uint8Array>,
  handlers: SseHandlers,
  signal: AbortSignal,
) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  try {
    while (!signal.aborted) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }

      buffer += decoder.decode(value, { stream: true });
      buffer = dispatchBufferedMessages(buffer, handlers);
    }
  } finally {
    reader.releaseLock();
  }
}

function dispatchBufferedMessages(buffer: string, handlers: SseHandlers) {
  let normalized = buffer.replace(/\r\n/g, "\n");
  let separatorIndex = normalized.indexOf("\n\n");

  while (separatorIndex >= 0) {
    const rawMessage = normalized.slice(0, separatorIndex);
    dispatchMessage(rawMessage, handlers);
    normalized = normalized.slice(separatorIndex + 2);
    separatorIndex = normalized.indexOf("\n\n");
  }

  return normalized;
}

function dispatchMessage(rawMessage: string, handlers: SseHandlers) {
  if (!rawMessage.trim() || rawMessage.startsWith(":")) {
    return;
  }

  let event = "message";
  const dataLines: string[] = [];

  for (const line of rawMessage.split("\n")) {
    if (!line || line.startsWith(":")) {
      continue;
    }

    const separatorIndex = line.indexOf(":");
    const field =
      separatorIndex >= 0 ? line.slice(0, separatorIndex) : line;
    const rawValue = separatorIndex >= 0 ? line.slice(separatorIndex + 1) : "";
    const value = rawValue.startsWith(" ") ? rawValue.slice(1) : rawValue;

    if (field === "event") {
      event = value || "message";
    } else if (field === "data") {
      dataLines.push(value);
    }
  }

  if (dataLines.length === 0) {
    return;
  }

  const dataText = dataLines.join("\n");
  let data: unknown = dataText;
  try {
    data = JSON.parse(dataText);
  } catch {
    data = dataText;
  }

  const handler = handlers[event] ?? handlers.message;
  void handler?.(data, event);
}

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
