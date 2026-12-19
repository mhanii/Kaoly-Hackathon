import type { InvestigateStreamEvent } from "@/lib/agent/types";

/** POST streams can split a field, an accent or even the event boundary. */
export async function readInvestigation(
  response: Response,
  receive: (event: InvestigateStreamEvent) => void | Promise<void>,
) {
  if (
    !response.ok ||
    !response.body ||
    !response.headers.get("content-type")?.includes("text/event-stream")
  ) {
    throw new Error("Unavailable");
  }
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      buffer += done ? "\n\n" : value;
      if (buffer.length > 2_000_000) throw new Error("Oversized event");
      const blocks = buffer.split(/\r?\n\r?\n/);
      buffer = blocks.pop()!;
      for (const block of blocks) {
        const lines = block.split(/\r?\n/);
        const event = lines
          .find((l) => l.startsWith("event:"))
          ?.slice(6)
          .trim();
        if (
          event !== "start" &&
          event !== "step" &&
          event !== "result" &&
          event !== "error"
        )
          continue;
        const data = JSON.parse(
          lines
            .filter((l) => l.startsWith("data:"))
            .map((l) => l.slice(5))
            .join("\n"),
        );
        if (event === "step" && !Array.isArray(data?.rows))
          throw new Error("Invalid step");
        if (
          event === "result" &&
          (!Array.isArray(data?.claims) || !Array.isArray(data?.proposals))
        )
          throw new Error("Invalid result");
        await receive({ event, data });
        if (event === "result" || event === "error") return;
      }
      if (done) throw new Error("Interrupted");
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}
