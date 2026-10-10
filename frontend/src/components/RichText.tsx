import { useEffect, useRef, useState, type ReactNode } from "react";

/** A tiny, safe renderer for model answers: paragraphs, bullet and numbered lists,
 *  **bold**, `code` and fenced code. It builds React elements only (never HTML),
 *  so nothing the model writes can inject markup. */

type Block =
  | { kind: "p"; text: string }
  | { kind: "ul" | "ol"; items: string[] }
  | { kind: "code"; text: string };

const BULLET = /^\s*[-*•]\s+(.*)$/;
const NUMBERED = /^\s*\d+[.)]\s+(.*)$/;

export function parseBlocks(text: string): Block[] {
  const blocks: Block[] = [];
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  let para: string[] = [];
  const flush = () => {
    if (para.length) blocks.push({ kind: "p", text: para.join("\n") });
    para = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (line.trimStart().startsWith("```")) {
      flush();
      const code: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i]!.trimStart().startsWith("```")) {
        code.push(lines[i]!);
        i += 1;
      }
      blocks.push({ kind: "code", text: code.join("\n") });
      continue;
    }
    const bullet = BULLET.exec(line);
    const numbered = bullet ? null : NUMBERED.exec(line);
    const match = bullet ?? numbered;
    if (match) {
      flush();
      const kind = bullet ? "ul" : "ol";
      const last = blocks[blocks.length - 1];
      if (last && last.kind === kind) last.items.push(match[1]!);
      else blocks.push({ kind, items: [match[1]!] });
      continue;
    }
    if (line.trim() === "") flush();
    else para.push(line);
  }
  flush();
  return blocks;
}

function inline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*\n]+\*\*|`[^`\n]+`)/g).map((part, i) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4)
      return <strong key={i}>{part.slice(2, -2)}</strong>;
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2)
      return <code key={i}>{part.slice(1, -1)}</code>;
    return part;
  });
}

/** A code block with its own Copy button. Copying is the only thing it does: BB4
 *  never runs code. */
function CodeBlock({ code }: { code: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);

  const copy = () => {
    const done = (s: "copied" | "failed") => {
      setState(s);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setState("idle"), 2000);
    };
    const clip = typeof navigator === "undefined" ? undefined : navigator.clipboard;
    if (!clip) return done("failed");
    clip.writeText(code).then(
      () => done("copied"),
      () => done("failed"),
    );
  };

  return (
    <div className="codeblock">
      <div className="codeblock-bar">
        <span className="muted">Code (not run by BB4)</span>
        <button type="button" className="link" onClick={copy}>
          {state === "copied" ? "Copied" : state === "failed" ? "Couldn't copy" : "Copy code"}
        </button>
      </div>
      <pre>
        <code>{code}</code>
      </pre>
    </div>
  );
}

export function RichText({ text }: { text: string }) {
  return (
    <div className="rich">
      {parseBlocks(text).map((b, i) => {
        if (b.kind === "code") return <CodeBlock key={i} code={b.text} />;
        if (b.kind === "p") return <p key={i}>{inline(b.text)}</p>;
        const items = b.items.map((t, j) => <li key={j}>{inline(t)}</li>);
        return b.kind === "ul" ? <ul key={i}>{items}</ul> : <ol key={i}>{items}</ol>;
      })}
    </div>
  );
}
