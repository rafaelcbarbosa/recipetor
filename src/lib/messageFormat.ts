/**
 * A small ICU message formatter for the interface text (DESIGN.md 2.9): `{name}`,
 * `{count, number}`, `{count, plural, =0 {…} one {# recipe} other {# recipes}}` and
 * `{n, selectordinal, one {#st} two {#nd} few {#rd} other {#th}}` and `{kind, select, a {…} other {…}}`. Values may be any value (React nodes too): `formatParts`
 * keeps them as they are, so a screen can put a bold or linked word inside a sentence.
 * No React or DOM here, so it is tested with `node --test`.
 */

type Node =
  | { type: "text"; value: string }
  | { type: "arg"; name: string; format?: "number" }
  | { type: "pound" }
  | { type: "plural"; name: string; offset: number; ordinal: boolean; options: Record<string, Node[]> }
  | { type: "select"; name: string; options: Record<string, Node[]> };

const cache = new Map<string, Node[]>();

function parse(message: string): Node[] {
  let index = 0;

  function parseNodes(inPlural: boolean, untilBrace: boolean): Node[] {
    const nodes: Node[] = [];
    let text = "";
    const flush = () => {
      if (text) nodes.push({ type: "text", value: text });
      text = "";
    };
    while (index < message.length) {
      const char = message[index];
      if (char === "'" && message[index + 1] === "'") {
        text += "'";
        index += 2;
      } else if (char === "'" && /[{}#]/.test(message[index + 1] ?? "")) {
        // Quoted literal: '{' or '#'.
        const end = message.indexOf("'", index + 1);
        text += message.slice(index + 1, end < 0 ? undefined : end);
        index = end < 0 ? message.length : end + 1;
      } else if (char === "{") {
        flush();
        index += 1;
        nodes.push(parseArgument(inPlural));
      } else if (char === "}") {
        if (!untilBrace) throw new Error(`Unexpected } in "${message}"`);
        break;
      } else if (char === "#" && inPlural) {
        flush();
        nodes.push({ type: "pound" });
        index += 1;
      } else {
        text += char;
        index += 1;
      }
    }
    flush();
    return nodes;
  }

  function readWord(): string {
    while (/\s/.test(message[index] ?? "")) index += 1;
    const start = index;
    while (index < message.length && !/[\s,{}]/.test(message[index])) index += 1;
    return message.slice(start, index);
  }

  function skipSpace() {
    while (/\s/.test(message[index] ?? "")) index += 1;
  }

  function expect(char: string) {
    skipSpace();
    if (message[index] !== char) throw new Error(`Expected ${char} at ${index} in "${message}"`);
    index += 1;
  }

  function parseArgument(inPlural: boolean): Node {
    const name = readWord();
    skipSpace();
    if (message[index] === "}") {
      index += 1;
      return { type: "arg", name };
    }
    expect(",");
    const kind = readWord();
    skipSpace();
    if (kind === "number") {
      expect("}");
      return { type: "arg", name, format: "number" };
    }
    if (kind !== "plural" && kind !== "selectordinal" && kind !== "select") throw new Error(`Unknown format ${kind} in "${message}"`);
    expect(",");
    let offset = 0;
    const options: Record<string, Node[]> = {};
    for (;;) {
      skipSpace();
      if (message[index] === "}") {
        index += 1;
        break;
      }
      const key = readWord();
      if (!key) throw new Error(`Bad option in "${message}"`);
      if (key.startsWith("offset:")) {
        offset = Number(key.slice(7));
        continue;
      }
      expect("{");
      options[key] = parseNodes(kind !== "select" || inPlural, true);
      expect("}");
    }
    if (!options.other) throw new Error(`Missing "other" in "${message}"`);
    return kind === "select" ? { type: "select", name, options } : { type: "plural", name, offset, ordinal: kind === "selectordinal", options };
  }

  const nodes = parseNodes(false, false);
  if (index < message.length) throw new Error(`Unexpected } in "${message}"`);
  return nodes;
}

function compiled(message: string): Node[] {
  let nodes = cache.get(message);
  if (!nodes) {
    nodes = parse(message);
    cache.set(message, nodes);
  }
  return nodes;
}

/** Throws when a message isn't valid ICU (used by the catalog test). */
export function checkMessage(message: string) {
  parse(message);
}

export type MessageValues = Record<string, unknown>;

const numberFormats = new Map<string, Intl.NumberFormat>();
const pluralRules = new Map<string, Intl.PluralRules>();

function numberFormat(locale: string) {
  let format = numberFormats.get(locale);
  if (!format) {
    format = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
    numberFormats.set(locale, format);
  }
  return format;
}

function pluralRule(locale: string, ordinal = false) {
  const id = `${locale}|${ordinal}`;
  let rule = pluralRules.get(id);
  if (!rule) {
    rule = new Intl.PluralRules(locale, { type: ordinal ? "ordinal" : "cardinal" });
    pluralRules.set(id, rule);
  }
  return rule;
}

function render(nodes: Node[], values: MessageValues, locale: string, out: unknown[], pound: number | null) {
  for (const node of nodes) {
    if (node.type === "text") out.push(node.value);
    else if (node.type === "pound") out.push(pound == null ? "#" : numberFormat(locale).format(pound));
    else if (node.type === "arg") {
      const value = values[node.name];
      if (node.format === "number" || typeof value === "number") out.push(numberFormat(locale).format(Number(value)));
      else out.push(value ?? "");
    } else if (node.type === "plural") {
      const count = Number(values[node.name] ?? 0) - node.offset;
      const exact = node.options[`=${count + node.offset}`];
      // CLDR puts 0 with "one" in Portuguese, but Brazilian usage is plural: "0 receitas".
      const category = !node.ordinal && count === 0 && locale.startsWith("pt") ? "other" : pluralRule(locale, node.ordinal).select(count);
      const branch = exact ?? node.options[category] ?? node.options.other;
      render(branch, values, locale, out, count);
    } else {
      const branch = node.options[String(values[node.name])] ?? node.options.other;
      render(branch, values, locale, out, pound);
    }
  }
}

/** The message with its values put in, as parts: strings, and any value that isn't text. */
export function formatParts(message: string, values: MessageValues = {}, locale = "en"): unknown[] {
  const out: unknown[] = [];
  render(compiled(message), values, locale, out, null);
  // Join neighbouring strings so React gets as few text nodes as possible.
  const parts: unknown[] = [];
  for (const part of out) {
    if (typeof part === "string" && typeof parts[parts.length - 1] === "string") parts[parts.length - 1] += part;
    else parts.push(part);
  }
  return parts;
}

/** The message with its values put in, as text. */
export function formatMessage(message: string, values: MessageValues = {}, locale = "en"): string {
  return formatParts(message, values, locale).map((part) => String(part ?? "")).join("");
}

/** The names of the values a message uses (the catalog test checks both languages use the same ones). */
export function messageArguments(message: string): string[] {
  const names = new Set<string>();
  const walk = (nodes: Node[]) => {
    for (const node of nodes) {
      if (node.type === "arg") names.add(node.name);
      else if (node.type === "plural" || node.type === "select") {
        names.add(node.name);
        Object.values(node.options).forEach(walk);
      }
    }
  };
  walk(parse(message));
  return [...names].sort();
}
