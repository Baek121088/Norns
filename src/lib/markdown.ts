/**
 * Live WYSIWYG Markdown engine for Norns memo cards:
 *  - Renders Markdown + safe inline text color / highlight marks to clean HTML
 *  - Applies Bold, Italic, Strike, Headings, Lists, Checklists, Quotes, Code,
 *    Text Color, and Highlighter immediately in contentEditable (zero raw `**text**`)
 *  - Guarantees checklists (`ul.md-check-list`) NEVER overlap numbered/bullet lists
 *    and always keep a visible blinking caret
 *  - Serializes cleanly back to portable Markdown for `.norns` storage
 */

export type MdCommand =
  | "h1"
  | "h2"
  | "h3"
  | "bold"
  | "italic"
  | "strike"
  | "code"
  | "ul"
  | "ol"
  | "check"
  | "quote"
  | "hr";

export const MEMO_TEXT_COLORS = [
  { label: "기본색", value: "" },
  { label: "소프트 블루", value: "#5B8DEF" },
  { label: "앰버", value: "#F2B866" },
  { label: "코랄", value: "#EF7070" },
  { label: "민트", value: "#6BD69B" },
  { label: "라벤더", value: "#B693F6" },
  { label: "그레이", value: "#9BA1AE" },
] as const;

export const MEMO_HIGHLIGHT_COLORS = [
  { label: "형광펜 없음", value: "" },
  { label: "노랑 형광펜", value: "rgba(242, 184, 102, 0.34)" },
  { label: "블루 형광펜", value: "rgba(91, 141, 239, 0.34)" },
  { label: "민트 형광펜", value: "rgba(107, 214, 155, 0.30)" },
  { label: "코랄 형광펜", value: "rgba(239, 112, 112, 0.32)" },
  { label: "퍼플 형광펜", value: "rgba(182, 147, 246, 0.32)" },
] as const;

export function renderMarkdownHtml(raw: string, forEditor = false): string {
  const src = raw.replace(/\r\n/g, "\n");
  if (!src.trim()) {
    return forEditor
      ? "<p><br/></p>"
      : `<div class="md-empty-placeholder">더블클릭하거나 [편집]을 눌러 메모를 작성하세요.</div>`;
  }

  const lines = src.split("\n");
  const out: string[] = [];
  let inCode = false;
  let codeLines: string[] = [];
  let listMode: "ul" | "ol" | "check" | null = null;
  let checkIdx = 0;

  const closeList = () => {
    if (listMode === "ul" || listMode === "check") out.push("</ul>");
    else if (listMode === "ol") out.push("</ol>");
    listMode = null;
  };

  for (const line of lines) {
    if (line.trimStart().startsWith("```")) {
      closeList();
      if (!inCode) {
        inCode = true;
        codeLines = [];
      } else {
        out.push(`<pre><code>${escapeHtml(codeLines.join("\n"))}</code></pre>`);
        inCode = false;
      }
      continue;
    }

    if (inCode) {
      codeLines.push(line);
      continue;
    }

    const trimmed = line.trim();
    if (!trimmed) {
      closeList();
      continue;
    }

    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      closeList();
      out.push("<hr/>");
      continue;
    }

    const hMatch = line.match(/^(#{1,3})\s+(.*)$/);
    if (hMatch) {
      closeList();
      const level = hMatch[1].length;
      out.push(`<h${level}>${renderInline(hMatch[2])}</h${level}>`);
      continue;
    }

    const qMatch = line.match(/^>\s?(.*)$/);
    if (qMatch) {
      closeList();
      out.push(`<blockquote>${renderInline(qMatch[1])}</blockquote>`);
      continue;
    }

    const chkMatch = line.match(/^\s*[-*]\s+\[([ xX])\]\s*(.*)$/);
    if (chkMatch) {
      if (listMode !== "check") {
        closeList();
        listMode = "check";
        out.push('<ul class="md-check-list">');
      }
      const checked = chkMatch[1].toLowerCase() === "x";
      const idx = checkIdx++;
      const bodyHtml = renderInline(chkMatch[2]);
      out.push(
        `<li class="md-check-item${checked ? " checked" : ""}"><input type="checkbox" contenteditable="false" data-check-idx="${idx}"${
          checked ? " checked" : ""
        }/><span>${bodyHtml || (forEditor ? "\u200B" : "")}</span></li>`,
      );
      continue;
    }

    const ulMatch = line.match(/^\s*[-*+]\s+(.*)$/);
    if (ulMatch) {
      if (listMode !== "ul") {
        closeList();
        listMode = "ul";
        out.push("<ul>");
      }
      out.push(`<li>${renderInline(ulMatch[1])}</li>`);
      continue;
    }

    const olMatch = line.match(/^\s*\d+\.\s+(.*)$/);
    if (olMatch) {
      if (listMode !== "ol") {
        closeList();
        listMode = "ol";
        out.push("<ol>");
      }
      out.push(`<li>${renderInline(olMatch[1])}</li>`);
      continue;
    }

    closeList();
    out.push(`<p>${renderInline(line)}</p>`);
  }

  if (inCode) {
    out.push(`<pre><code>${escapeHtml(codeLines.join("\n"))}</code></pre>`);
  }
  closeList();
  return out.join("");
}

/** Toggles the N-th checklist item directly in raw Markdown (view mode). */
export function toggleChecklistItem(raw: string, targetIdx: number): string {
  let idx = 0;
  return raw
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => {
      const m = line.match(/^(\s*[-*]\s+\[)([ xX])(\]\s*.*)$/);
      if (!m) return line;
      if (idx++ === targetIdx) {
        const nextMark = m[2].toLowerCase() === "x" ? " " : "x";
        return `${m[1]}${nextMark}${m[3]}`;
      }
      return line;
    })
    .join("\n");
}

/** Extracts a clean plain-text title from Markdown for the Layers panel. */
export function extractMarkdownTitle(raw: string): string {
  for (const line of raw.split(/\r?\n/)) {
    const cleaned = line
      .replace(/<[^>]+>/g, "")
      .replace(/^#+\s*/, "")
      .replace(/^[-*+]\s+(\[[ xX]\]\s*)?/, "")
      .replace(/^\d+\.\s+/, "")
      .replace(/^>\s*/, "")
      .replace(/[*_~`]/g, "")
      .trim();
    if (cleaned) return cleaned.slice(0, 32);
  }
  return "마크다운 메모";
}

/** Applies a rich formatting command immediately in the WYSIWYG editor. */
export function applyRichCommand(editor: HTMLElement, cmd: MdCommand): void {
  editor.focus();
  const sel = window.getSelection();
  if (!sel) return;

  switch (cmd) {
    case "bold":
      document.execCommand("bold");
      return;
    case "italic":
      document.execCommand("italic");
      return;
    case "strike":
      document.execCommand("strikeThrough");
      return;
    case "ul":
    case "ol": {
      convertToStandardList(editor, cmd);
      return;
    }
    case "check": {
      toggleChecklistAtCaret(editor);
      return;
    }
    case "h1":
    case "h2":
    case "h3": {
      unwrapChecklistIfInside(editor);
      const target = cmd.toUpperCase();
      const cur = findAncestorBlock(sel.anchorNode, editor);
      if (cur && cur.tagName === target) {
        document.execCommand("formatBlock", false, "P");
      } else {
        document.execCommand("formatBlock", false, target);
      }
      return;
    }
    case "quote": {
      unwrapChecklistIfInside(editor);
      const cur = findAncestorBlock(sel.anchorNode, editor);
      if (cur && cur.tagName === "BLOCKQUOTE") {
        document.execCommand("formatBlock", false, "P");
      } else {
        document.execCommand("formatBlock", false, "BLOCKQUOTE");
      }
      return;
    }
    case "code": {
      if (sel.rangeCount === 0) return;
      const range = sel.getRangeAt(0);
      const existingCode = findAncestorTag(sel.anchorNode, "CODE", editor);
      if (existingCode) {
        const txt = document.createTextNode(existingCode.textContent ?? "");
        existingCode.replaceWith(txt);
        placeCaretAtEnd(txt);
        return;
      }
      const text = range.toString() || "code";
      const codeEl = document.createElement("code");
      codeEl.textContent = text;
      range.deleteContents();
      range.insertNode(codeEl);
      const space = document.createTextNode("\u00A0");
      codeEl.after(space);
      placeCaretAtEnd(space);
      return;
    }
    case "hr": {
      unwrapChecklistIfInside(editor);
      document.execCommand("insertHTML", false, "<hr/><p><br/></p>");
      return;
    }
  }
}

/** Applies inline text color immediately to the current selection (or clears it when empty). */
export function applyTextColor(editor: HTMLElement, color: string): void {
  editor.focus();
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return;

  if (!color) {
    const existing = findAncestorWithStyle(sel.anchorNode, "color", editor);
    if (existing && existing.tagName === "SPAN") {
      existing.style.color = "";
      if (!existing.getAttribute("style")) unwrapElement(existing);
      return;
    }
    document.execCommand("foreColor", false, "#EAECEF");
    return;
  }

  if (sel.isCollapsed) {
    const span = document.createElement("span");
    span.style.color = color;
    const zw = document.createTextNode("\u200B");
    span.appendChild(zw);
    const range = sel.getRangeAt(0);
    range.insertNode(span);
    placeCaretAtEnd(zw);
    return;
  }

  document.execCommand("styleWithCSS", false, "true");
  document.execCommand("foreColor", false, color);
}

/** Applies a highlighter background immediately to the current selection (or clears when empty). */
export function applyHighlightColor(editor: HTMLElement, bg: string): void {
  editor.focus();
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return;

  const existingMark = findAncestorTag(sel.anchorNode, "MARK", editor);
  if (!bg) {
    if (existingMark) {
      unwrapElement(existingMark);
    } else {
      document.execCommand("hiliteColor", false, "transparent");
    }
    return;
  }

  if (sel.isCollapsed) {
    if (existingMark) {
      existingMark.style.background = bg;
      return;
    }
    const mark = document.createElement("mark");
    mark.style.background = bg;
    const zw = document.createTextNode("\u200B");
    mark.appendChild(zw);
    const range = sel.getRangeAt(0);
    range.insertNode(mark);
    placeCaretAtEnd(zw);
    return;
  }

  const range = sel.getRangeAt(0);
  const frag = range.extractContents();
  // Remove nested marks cleanly
  frag.querySelectorAll("mark").forEach((m) => unwrapElement(m));
  const mark = document.createElement("mark");
  mark.style.background = bg;
  mark.appendChild(frag);
  range.insertNode(mark);
  sel.removeAllRanges();
  const nextRange = document.createRange();
  nextRange.selectNodeContents(mark);
  sel.addRange(nextRange);
}

/**
 * Live Markdown input shortcuts while typing (`# `, `## `, `### `, `- `, `1. `, `[] `, `> `, `---`).
 */
export function handleRichEditorInput(editor: HTMLElement): void {
  const sel = window.getSelection();
  if (!sel || !sel.isCollapsed || !sel.anchorNode) return;
  const node = sel.anchorNode;
  if (node.nodeType !== Node.TEXT_NODE) return;

  const block = findAncestorBlock(node, editor);
  if (!block || (block.tagName !== "P" && block.tagName !== "DIV")) return;

  const text = (block.textContent ?? "").replace(/\u200B/g, "");
  const headingMatch = text.match(/^(#{1,3})\s(.*)$/);
  if (headingMatch) {
    const h = document.createElement(`h${headingMatch[1].length}`);
    h.textContent = headingMatch[2] || "";
    if (!h.textContent) h.appendChild(document.createElement("br"));
    block.replaceWith(h);
    placeCaretAtEnd(h);
    return;
  }

  const chkMatch = text.match(/^(?:-\s+)?\[\s?\]\s(.*)$/);
  if (chkMatch) {
    const ul = document.createElement("ul");
    ul.className = "md-check-list";
    const li = createChecklistLi(chkMatch[1], false);
    ul.appendChild(li);
    block.replaceWith(ul);
    focusChecklistSpan(li);
    return;
  }

  const ulMatch = text.match(/^[-*]\s(.*)$/);
  if (ulMatch) {
    const ul = document.createElement("ul");
    const li = document.createElement("li");
    li.textContent = ulMatch[1];
    if (!li.textContent) li.appendChild(document.createElement("br"));
    ul.appendChild(li);
    block.replaceWith(ul);
    placeCaretAtEnd(li);
    return;
  }

  const olMatch = text.match(/^1\.\s(.*)$/);
  if (olMatch) {
    const ol = document.createElement("ol");
    const li = document.createElement("li");
    li.textContent = olMatch[1];
    if (!li.textContent) li.appendChild(document.createElement("br"));
    ol.appendChild(li);
    block.replaceWith(ol);
    placeCaretAtEnd(li);
    return;
  }

  const quoteMatch = text.match(/^>\s(.*)$/);
  if (quoteMatch) {
    const bq = document.createElement("blockquote");
    bq.textContent = quoteMatch[1];
    if (!bq.textContent) bq.appendChild(document.createElement("br"));
    block.replaceWith(bq);
    placeCaretAtEnd(bq);
    return;
  }

  if (text.trim() === "---") {
    const hr = document.createElement("hr");
    const nextP = document.createElement("p");
    nextP.appendChild(document.createElement("br"));
    block.replaceWith(hr);
    hr.after(nextP);
    placeCaretAtEnd(nextP);
  }
}

/** Handles keyboard shortcuts (`Ctrl+B`, `Ctrl+I`, checklist Enter & Backspace) inside WYSIWYG editor. */
export function handleRichEditorKeydown(editor: HTMLElement, e: KeyboardEvent): boolean {
  const mod = e.ctrlKey || e.metaKey;
  if (mod && e.key.toLowerCase() === "b") {
    e.preventDefault();
    applyRichCommand(editor, "bold");
    return true;
  }
  if (mod && e.key.toLowerCase() === "i") {
    e.preventDefault();
    applyRichCommand(editor, "italic");
    return true;
  }
  if (mod && e.shiftKey && e.key.toLowerCase() === "x") {
    e.preventDefault();
    applyRichCommand(editor, "strike");
    return true;
  }

  const sel = window.getSelection();
  if (sel?.anchorNode) {
    const checkLi = findAncestorCheckLi(sel.anchorNode, editor);
    if (checkLi) {
      const span = checkLi.querySelector("span");
      const cleanText = (span?.textContent ?? "").replace(/\u200B/g, "");

      if (e.key === "Enter" && !e.shiftKey && !mod) {
        e.preventDefault();
        if (!cleanText.trim()) {
          // Exit checklist cleanly into a new paragraph
          const p = document.createElement("p");
          p.appendChild(document.createElement("br"));
          const ul = checkLi.parentElement;
          checkLi.remove();
          if (ul && ul.children.length === 0) {
            ul.replaceWith(p);
          } else if (ul) {
            ul.after(p);
          } else {
            editor.appendChild(p);
          }
          placeCaretAtEnd(p);
        } else {
          const nextLi = createChecklistLi("", false);
          checkLi.after(nextLi);
          focusChecklistSpan(nextLi);
        }
        return true;
      }

      if (e.key === "Backspace" && cleanText.length === 0) {
        e.preventDefault();
        const prev = checkLi.previousElementSibling as HTMLLIElement | null;
        const p = document.createElement("p");
        p.appendChild(document.createElement("br"));
        const ul = checkLi.parentElement;
        if (prev && prev.classList.contains("md-check-item")) {
          checkLi.remove();
          focusChecklistSpan(prev);
        } else if (ul && ul.children.length === 1) {
          ul.replaceWith(p);
          placeCaretAtEnd(p);
        } else {
          checkLi.replaceWith(p);
          placeCaretAtEnd(p);
        }
        return true;
      }
    }
  }
  return false;
}

/** Queries active formatting states for highlighting buttons in the Markdown toolbar. */
export function queryActiveMdStates(editor: HTMLElement): Set<MdCommand> {
  const active = new Set<MdCommand>();
  try {
    if (document.queryCommandState("bold")) active.add("bold");
    if (document.queryCommandState("italic")) active.add("italic");
    if (document.queryCommandState("strikeThrough")) active.add("strike");
  } catch {
    // Ignore
  }

  const sel = window.getSelection();
  if (sel?.anchorNode && editor.contains(sel.anchorNode)) {
    if (findAncestorTag(sel.anchorNode, "CODE", editor)) active.add("code");
    const chk = findAncestorCheckLi(sel.anchorNode, editor);
    if (chk) {
      active.add("check");
    } else if (findAncestorTag(sel.anchorNode, "OL", editor)) {
      active.add("ol");
    } else if (findAncestorTag(sel.anchorNode, "UL", editor)) {
      active.add("ul");
    }
    const block = findAncestorBlock(sel.anchorNode, editor);
    if (block) {
      if (block.tagName === "H1") active.add("h1");
      else if (block.tagName === "H2") active.add("h2");
      else if (block.tagName === "H3") active.add("h3");
      else if (block.tagName === "BLOCKQUOTE") active.add("quote");
    }
  }
  return active;
}

/** Converts the WYSIWYG `contentEditable` DOM cleanly back to portable Markdown text. */
export function htmlToMarkdown(root: HTMLElement): string {
  const lines: string[] = [];

  const walkBlock = (node: Node): void => {
    if (node.nodeType === Node.TEXT_NODE) {
      const txt = cleanZeroWidth(node.textContent ?? "").trim();
      if (txt) lines.push(txt);
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as HTMLElement;
    const tag = el.tagName;

    if (tag === "H1") {
      const t = serializeInline(el).trim();
      if (t) lines.push(`# ${t}`);
      return;
    }
    if (tag === "H2") {
      const t = serializeInline(el).trim();
      if (t) lines.push(`## ${t}`);
      return;
    }
    if (tag === "H3") {
      const t = serializeInline(el).trim();
      if (t) lines.push(`### ${t}`);
      return;
    }
    if (tag === "BLOCKQUOTE") {
      const t = serializeInline(el).trim();
      if (t) lines.push(`> ${t}`);
      return;
    }
    if (tag === "HR") {
      lines.push("---");
      return;
    }
    if (tag === "PRE") {
      const code = cleanZeroWidth(el.textContent ?? "").replace(/\n$/, "");
      lines.push("```", code, "```");
      return;
    }
    if (tag === "UL") {
      for (const child of Array.from(el.children)) {
        if (child.tagName !== "LI") continue;
        const li = child as HTMLElement;
        const chk = li.querySelector<HTMLInputElement>("input[type='checkbox']");
        if (chk || li.classList.contains("md-check-item")) {
          const span = li.querySelector("span");
          const body = serializeInline(span ?? li).trim();
          lines.push(`- [${chk?.checked ? "x" : " "}] ${body}`);
        } else {
          const body = serializeInline(li).trim();
          if (body) lines.push(`- ${body}`);
        }
      }
      return;
    }
    if (tag === "OL") {
      let idx = 1;
      for (const child of Array.from(el.children)) {
        if (child.tagName !== "LI") continue;
        const li = child as HTMLElement;
        const body = serializeInline(li).trim();
        if (body) lines.push(`${idx++}. ${body}`);
      }
      return;
    }
    if (tag === "P" || tag === "DIV") {
      const hasBlockChild = Array.from(el.children).some((c) =>
        ["P", "DIV", "H1", "H2", "H3", "UL", "OL", "BLOCKQUOTE", "PRE", "HR"].includes(c.tagName),
      );
      if (hasBlockChild) {
        Array.from(el.childNodes).forEach(walkBlock);
      } else {
        const t = serializeInline(el).trim();
        if (t) lines.push(t);
      }
      return;
    }
    const fallback = serializeInline(el).trim();
    if (fallback) lines.push(fallback);
  };

  Array.from(root.childNodes).forEach(walkBlock);
  return lines.join("\n");
}

function serializeInline(el: Node): string {
  let out = "";
  for (const child of Array.from(el.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE) {
      out += cleanZeroWidth(child.textContent ?? "");
      continue;
    }
    if (child.nodeType !== Node.ELEMENT_NODE) continue;
    const ce = child as HTMLElement;
    const tag = ce.tagName;
    if (tag === "INPUT" || tag === "BR") continue;

    const inner = serializeInline(ce);
    if (!inner) continue;

    if (tag === "STRONG" || tag === "B") {
      out += `**${inner}**`;
    } else if (tag === "EM" || tag === "I") {
      out += `*${inner}*`;
    } else if (tag === "DEL" || tag === "S" || tag === "STRIKE") {
      out += `~~${inner}~~`;
    } else if (tag === "CODE") {
      out += `\`${inner}\``;
    } else if (tag === "MARK") {
      const bg = ce.style.background || ce.style.backgroundColor;
      out += bg ? `<mark style="background:${bg}">${inner}</mark>` : `<mark>${inner}</mark>`;
    } else if (tag === "FONT") {
      const col = ce.getAttribute("color");
      out += col ? `<span style="color:${col}">${inner}</span>` : inner;
    } else if (tag === "SPAN") {
      const col = ce.style.color;
      const bg = ce.style.backgroundColor;
      let res = inner;
      if (col && col !== "rgb(234, 236, 239)" && col.toLowerCase() !== "#eaecef") {
        res = `<span style="color:${col}">${res}</span>`;
      }
      if (bg && bg !== "transparent" && bg !== "rgba(0, 0, 0, 0)") {
        res = `<mark style="background:${bg}">${res}</mark>`;
      }
      out += res;
    } else {
      out += inner;
    }
  }
  return out;
}

// =========================================================================
// Clean List & Checklist Conversion (Prevents `1.` overlapping `☐`)
// =========================================================================

function convertToStandardList(editor: HTMLElement, mode: "ul" | "ol"): void {
  const sel = window.getSelection();
  if (!sel) return;

  // If currently inside a checklist item, cleanly convert it to a standard list item first!
  const checkLi = sel.anchorNode ? findAncestorCheckLi(sel.anchorNode, editor) : null;
  if (checkLi) {
    const span = checkLi.querySelector("span");
    const html = span ? span.innerHTML.replace(/\u200B/g, "") : "";
    const newList = document.createElement(mode);
    const newLi = document.createElement("li");
    newLi.innerHTML = html || "<br/>";
    newList.appendChild(newLi);

    const parentList = checkLi.parentElement;
    if (parentList && parentList.children.length === 1) {
      parentList.replaceWith(newList);
    } else if (parentList) {
      checkLi.remove();
      parentList.after(newList);
    } else {
      checkLi.replaceWith(newList);
    }
    placeCaretAtEnd(newLi);
    return;
  }

  // If switching directly between OL and UL, cleanly swap container tag instead of nesting!
  const existingLi = sel.anchorNode ? findAncestorTag(sel.anchorNode, "LI", editor) : null;
  if (existingLi && existingLi.parentElement) {
    const parentTag = existingLi.parentElement.tagName.toLowerCase();
    if ((parentTag === "ul" && mode === "ol") || (parentTag === "ol" && mode === "ul")) {
      const parentList = existingLi.parentElement;
      const swapped = document.createElement(mode);
      while (parentList.firstChild) {
        swapped.appendChild(parentList.firstChild);
      }
      parentList.replaceWith(swapped);
      placeCaretAtEnd(existingLi);
      return;
    }
  }

  document.execCommand(mode === "ul" ? "insertUnorderedList" : "insertOrderedList");
  // Scrub any stray checklist classes or checkboxes that execCommand might touch
  editor.querySelectorAll("ol > li.md-check-item").forEach((li) => {
    li.classList.remove("md-check-item", "checked");
    li.querySelector("input[type='checkbox']")?.remove();
  });
}

function toggleChecklistAtCaret(editor: HTMLElement): void {
  const sel = window.getSelection();
  if (!sel) return;

  // 1. Already inside a checklist -> toggle off to a plain paragraph
  const existingCheck = sel.anchorNode ? findAncestorCheckLi(sel.anchorNode, editor) : null;
  if (existingCheck) {
    const span = existingCheck.querySelector("span");
    const p = document.createElement("p");
    p.innerHTML = (span?.innerHTML ?? "").replace(/\u200B/g, "") || "<br/>";
    const ul = existingCheck.parentElement;
    if (ul && ul.children.length === 1) {
      ul.replaceWith(p);
    } else if (ul) {
      existingCheck.remove();
      ul.after(p);
    } else {
      existingCheck.replaceWith(p);
    }
    placeCaretAtEnd(p);
    return;
  }

  // 2. Inside a normal <ul> or <ol> -> convert that item cleanly to a checklist block
  const existingLi = sel.anchorNode ? findAncestorTag(sel.anchorNode, "LI", editor) : null;
  if (existingLi && existingLi.parentElement) {
    const text = cleanZeroWidth(existingLi.textContent ?? "").trim();
    const ul = document.createElement("ul");
    ul.className = "md-check-list";
    const li = createChecklistLi(text, false);
    ul.appendChild(li);

    const parentList = existingLi.parentElement;
    if (parentList.children.length === 1) {
      parentList.replaceWith(ul);
    } else {
      existingLi.remove();
      parentList.after(ul);
    }
    focusChecklistSpan(li);
    return;
  }

  // 3. Regular paragraph / block -> replace with clean checklist
  const curBlock = sel.anchorNode ? findAncestorBlock(sel.anchorNode, editor) : null;
  const existingText = curBlock ? cleanZeroWidth(curBlock.textContent ?? "").trim() : "";
  const ul = document.createElement("ul");
  ul.className = "md-check-list";
  const li = createChecklistLi(existingText, false);
  ul.appendChild(li);

  if (curBlock && curBlock !== editor) {
    curBlock.replaceWith(ul);
  } else {
    editor.appendChild(ul);
  }
  focusChecklistSpan(li);
}

function unwrapChecklistIfInside(editor: HTMLElement): void {
  const sel = window.getSelection();
  const existingCheck = sel?.anchorNode ? findAncestorCheckLi(sel.anchorNode, editor) : null;
  if (!existingCheck) return;
  const span = existingCheck.querySelector("span");
  const p = document.createElement("p");
  p.innerHTML = (span?.innerHTML ?? "").replace(/\u200B/g, "") || "<br/>";
  const ul = existingCheck.parentElement;
  if (ul && ul.children.length === 1) ul.replaceWith(p);
  else if (ul) {
    existingCheck.remove();
    ul.after(p);
  } else {
    existingCheck.replaceWith(p);
  }
  placeCaretAtEnd(p);
}

function createChecklistLi(text: string, checked: boolean): HTMLLIElement {
  const li = document.createElement("li");
  li.className = `md-check-item${checked ? " checked" : ""}`;
  const cb = document.createElement("input");
  cb.type = "checkbox";
  cb.contentEditable = "false";
  cb.checked = checked;
  const span = document.createElement("span");
  // Zero-width space guarantees Chromium renders a visible blinking caret immediately!
  span.textContent = text || "\u200B";
  li.append(cb, span);
  return li;
}

function focusChecklistSpan(li: HTMLLIElement): void {
  const span = li.querySelector("span");
  if (!span) return;
  if (!span.firstChild) {
    span.appendChild(document.createTextNode("\u200B"));
  }
  placeCaretAtEnd(span);
}

function findAncestorBlock(node: Node | null, stopAt: HTMLElement): HTMLElement | null {
  let cur: Node | null = node;
  while (cur && cur !== stopAt) {
    if (cur.nodeType === Node.ELEMENT_NODE) {
      const tag = (cur as HTMLElement).tagName;
      if (["P", "DIV", "H1", "H2", "H3", "BLOCKQUOTE", "LI", "PRE"].includes(tag)) {
        return cur as HTMLElement;
      }
    }
    cur = cur.parentNode;
  }
  return null;
}

function findAncestorTag(
  node: Node | null,
  tagName: string,
  stopAt: HTMLElement,
): HTMLElement | null {
  let cur: Node | null = node;
  while (cur && cur !== stopAt) {
    if (cur.nodeType === Node.ELEMENT_NODE && (cur as HTMLElement).tagName === tagName) {
      return cur as HTMLElement;
    }
    cur = cur.parentNode;
  }
  return null;
}

function findAncestorWithStyle(
  node: Node | null,
  prop: "color" | "background",
  stopAt: HTMLElement,
): HTMLElement | null {
  let cur: Node | null = node;
  while (cur && cur !== stopAt) {
    if (cur.nodeType === Node.ELEMENT_NODE) {
      const el = cur as HTMLElement;
      if (el.style[prop]) return el;
    }
    cur = cur.parentNode;
  }
  return null;
}

function findAncestorCheckLi(node: Node | null, stopAt: HTMLElement): HTMLLIElement | null {
  let cur: Node | null = node;
  while (cur && cur !== stopAt) {
    if (
      cur.nodeType === Node.ELEMENT_NODE &&
      (cur as HTMLElement).tagName === "LI" &&
      (cur as HTMLElement).classList.contains("md-check-item")
    ) {
      return cur as HTMLLIElement;
    }
    cur = cur.parentNode;
  }
  return null;
}

function unwrapElement(el: HTMLElement): void {
  const parent = el.parentNode;
  if (!parent) return;
  while (el.firstChild) parent.insertBefore(el.firstChild, el);
  el.remove();
}

function placeCaretAtEnd(target: Node): void {
  const sel = window.getSelection();
  if (!sel) return;
  const range = document.createRange();
  if (target.nodeType === Node.TEXT_NODE) {
    const len = (target.textContent ?? "").length;
    range.setStart(target, len);
    range.collapse(true);
  } else {
    range.selectNodeContents(target);
    range.collapse(false);
  }
  sel.removeAllRanges();
  sel.addRange(range);
}

function cleanZeroWidth(s: string): string {
  return s.replace(/\u200B/g, "").replace(/\u00A0/g, " ");
}

function renderInline(text: string): string {
  // Preserve safe inline color spans and highlight marks before escaping HTML (strict hex / rgb / rgba only)
  const safeTags: string[] = [];
  let work = text.replace(
    /<span style="color:(#[0-9a-fA-F]{3,8}|rgba?\([0-9.,\s]+\))">([\s\S]*?)<\/span>/g,
    (_, color: string, inner: string) => {
      const idx = safeTags.length;
      safeTags.push(`<span style="color:${color.trim()}">${renderInline(inner)}</span>`);
      return `\u0000S${idx}\u0000`;
    },
  );
  work = work.replace(
    /<mark(?: style="background:(#[0-9a-fA-F]{3,8}|rgba?\([0-9.,\s]+\))")?>([\s\S]*?)<\/mark>/g,
    (_, bg: string | undefined, inner: string) => {
      const idx = safeTags.length;
      const style = bg ? ` style="background:${bg.trim()}"` : "";
      safeTags.push(`<mark${style}>${renderInline(inner)}</mark>`);
      return `\u0000S${idx}\u0000`;
    },
  );

  let s = escapeHtml(work);

  const codeTokens: string[] = [];
  s = s.replace(/`([^`]+)`/g, (_, code: string) => {
    const token = `\u0000C${codeTokens.length}\u0000`;
    codeTokens.push(`<code>${code}</code>`);
    return token;
  });

  s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  s = s.replace(/__([^_]+)__/g, "<strong>$1</strong>");
  s = s.replace(/~~([^~]+)~~/g, "<del>$1</del>");
  s = s.replace(/(^|[^*])\*([^*]+)\*(?!\*)/g, "$1<em>$2</em>");

  for (let i = 0; i < codeTokens.length; i++) {
    s = s.replace(`\u0000C${i}\u0000`, codeTokens[i]);
  }
  for (let i = 0; i < safeTags.length; i++) {
    s = s.replace(`\u0000S${i}\u0000`, safeTags[i]);
  }
  return s;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
