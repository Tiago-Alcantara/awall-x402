import { useEffect, useRef, type ReactNode } from "react";
import { typeOnScroll } from "./typing.js";

type Language = "json" | "yaml" | "bash" | "ts" | "env" | "text";

function highlightJsonLine(line: string, lineIndex: number): ReactNode {
  const keyMatch = /^(\s*)("[^"]+")(:)(.*)$/.exec(line);
  if (keyMatch) {
    const [, indent, key, colon, rest = ""] = keyMatch;
    return (
      <span key={lineIndex}>
        {indent}
        <span className="syn-key">{key}</span>
        <span className="syn-punc">{colon}</span>
        {highlightJsonValue(rest)}
        {"\n"}
      </span>
    );
  }
  return (
    <span key={lineIndex}>
      {highlightJsonValue(line)}
      {"\n"}
    </span>
  );
}

function highlightJsonValue(value: string): ReactNode {
  const tokens: ReactNode[] = [];
  const pattern = /("[^"]*"|\btrue\b|\bfalse\b|\bnull\b|-?\d+(?:\.\d+)?)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let part = 0;

  while ((match = pattern.exec(value)) !== null) {
    if (match.index > lastIndex) {
      tokens.push(value.slice(lastIndex, match.index));
    }
    const token = match[0];
    const cls = token.startsWith('"')
      ? "syn-str"
      : token === "true" || token === "false" || token === "null"
        ? "syn-kw"
        : "syn-num";
    tokens.push(
      <span key={part++} className={cls}>
        {token}
      </span>,
    );
    lastIndex = pattern.lastIndex;
  }
  if (lastIndex < value.length) {
    tokens.push(value.slice(lastIndex));
  }
  return tokens;
}

function highlightYamlLine(line: string, lineIndex: number): ReactNode {
  if (/^\s*#/.test(line)) {
    return (
      <span key={lineIndex} className="syn-com">
        {line}
        {"\n"}
      </span>
    );
  }
  const kvMatch = /^(\s*(?:-\s+)?)([a-zA-Z0-9_]+)(:)(.*)$/.exec(line);
  if (kvMatch) {
    const [, prefix, key, colon, rest = ""] = kvMatch;
    const trimmed = rest.trim();
    const valClass =
      trimmed.startsWith('"') || trimmed.startsWith("http")
        ? "syn-str"
        : trimmed === "true" || trimmed === "false" || trimmed === "deny"
          ? "syn-kw"
          : /^\d+(?:\.\d+)?$/.test(trimmed)
            ? "syn-num"
            : "syn-val";
    return (
      <span key={lineIndex}>
        <span className="syn-punc">{prefix}</span>
        <span className="syn-key">{key}</span>
        <span className="syn-punc">{colon}</span>
        <span className={valClass}>{rest}</span>
        {"\n"}
      </span>
    );
  }
  return (
    <span key={lineIndex}>
      {line}
      {"\n"}
    </span>
  );
}

function highlightBashLine(line: string, lineIndex: number): ReactNode {
  if (/^\s*#/.test(line)) {
    return (
      <span key={lineIndex} className="syn-com">
        {line}
        {"\n"}
      </span>
    );
  }
  if (!line.trim()) {
    return <span key={lineIndex}>{"\n"}</span>;
  }
  const cmdMatch = /^(\s*)([^\s]+)(.*)$/.exec(line);
  if (cmdMatch) {
    const [, indent, cmd, rest = ""] = cmdMatch;
    return (
      <span key={lineIndex}>
        {indent}
        <span className="syn-punc">$ </span>
        <span className="syn-key">{cmd}</span>
        <span className="syn-str">{rest}</span>
        {"\n"}
      </span>
    );
  }
  return (
    <span key={lineIndex}>
      {line}
      {"\n"}
    </span>
  );
}

function highlightEnvLine(line: string, lineIndex: number): ReactNode {
  if (/^\s*#/.test(line)) {
    return (
      <span key={lineIndex} className="syn-com">
        {line}
        {"\n"}
      </span>
    );
  }
  const eq = /^([A-Z0-9_]+)(=)(.*)$/.exec(line);
  if (eq) {
    const [, key, sep, val = ""] = eq;
    return (
      <span key={lineIndex}>
        <span className="syn-key">{key}</span>
        <span className="syn-punc">{sep}</span>
        <span className="syn-str">{val}</span>
        {"\n"}
      </span>
    );
  }
  return (
    <span key={lineIndex}>
      {line}
      {"\n"}
    </span>
  );
}

function highlightTsLine(line: string, lineIndex: number): ReactNode {
  if (/^\s*\/\//.test(line)) {
    return (
      <span key={lineIndex} className="syn-com">
        {line}
        {"\n"}
      </span>
    );
  }
  const tokens: ReactNode[] = [];
  const pattern =
    /("(?:\\.|[^"])*"|`(?:\\.|[^`])*`|\b(?:import|from|type|const|let|function|async|await|return|if|throw|new|for)\b|\b\d+(?:\.\d+)?\b)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let part = 0;
  while ((match = pattern.exec(line)) !== null) {
    if (match.index > lastIndex) {
      tokens.push(line.slice(lastIndex, match.index));
    }
    const token = match[0];
    const cls =
      token.startsWith('"') || token.startsWith("`")
        ? "syn-str"
        : /^\d/.test(token)
          ? "syn-num"
          : "syn-kw";
    tokens.push(
      <span key={part++} className={cls}>
        {token}
      </span>,
    );
    lastIndex = pattern.lastIndex;
  }
  if (lastIndex < line.length) {
    tokens.push(line.slice(lastIndex));
  }
  return (
    <span key={lineIndex}>
      {tokens}
      {"\n"}
    </span>
  );
}

export function CodeBlock({
  code,
  lang,
  type = false,
}: {
  code: string;
  lang: Language;
  type?: boolean;
}) {
  const ref = useRef<HTMLPreElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!type || !el) return;
    return typeOnScroll(el);
  }, [type]);
  const lines = code.split("\n");
  return (
    <pre className="code-pre" ref={ref}>
      <code>
        {lines.map((line, idx) =>
          lang === "text" ? (
            <span key={idx}>
              {line}
              {"\n"}
            </span>
          ) : lang === "json"
            ? highlightJsonLine(line, idx)
            : lang === "yaml"
              ? highlightYamlLine(line, idx)
              : lang === "env"
                ? highlightEnvLine(line, idx)
                : lang === "ts"
                  ? highlightTsLine(line, idx)
                  : highlightBashLine(line, idx),
        )}
      </code>
    </pre>
  );
}
