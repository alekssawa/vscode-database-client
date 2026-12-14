declare function acquireVsCodeApi(): { postMessage(message: unknown): void };

const api = typeof acquireVsCodeApi === "function" ? acquireVsCodeApi() : null;

/** Sends an event to the extension (handled in src/service/result/query.ts). */
export function emit(type: string, content?: unknown): void {
    api?.postMessage({ type, content });
}

export function onMessage(handler: (type: string, content: any) => void): () => void {
    const listener = (event: MessageEvent) => {
        if (event.data && event.data.type) handler(event.data.type, event.data.content);
    };
    window.addEventListener("message", listener);
    return () => window.removeEventListener("message", listener);
}
