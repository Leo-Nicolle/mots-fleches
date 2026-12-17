// Converts a rendered page to Markdown for AI agents. The prerender runs it
// inside each page with Playwright (`page.evaluate(domToMarkdown, …)`), so the
// Markdown comes from the same DOM as the prerendered HTML and can't drift.
//
// It must stay self-contained: Playwright serialises the function's source,
// so it can't use anything defined outside it.

/**
 * @param {string} rootSelector element holding the content (e.g. "main")
 * @param {string} siteUrl origin for absolute links (e.g. "https://motsflex.com")
 * @returns {string} Markdown
 */
export function domToMarkdown(rootSelector, siteUrl) {
  const SKIP = new Set([
    "SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "SVG", "svg", "IMG", "VIDEO", "CANVAS",
    "BUTTON", "INPUT", "SELECT", "TEXTAREA", "NAV", "IFRAME",
  ]);
  const BLOCK = new Set([
    "ADDRESS", "ARTICLE", "ASIDE", "BLOCKQUOTE", "DD", "DIV", "DL", "DT", "FIGCAPTION",
    "FIGURE", "FOOTER", "FORM", "H1", "H2", "H3", "H4", "H5", "H6", "HEADER", "HR", "LI",
    "MAIN", "OL", "P", "PRE", "SECTION", "TABLE", "TBODY", "THEAD", "TR", "UL",
  ]);
  const BREAK = "\u0001";
  const view = typeof window !== "undefined" ? window : null;

  function style(el) {
    return view && view.getComputedStyle ? view.getComputedStyle(el) : null;
  }

  function isHidden(el) {
    if (SKIP.has(el.tagName)) return true;
    if (el.getAttribute("aria-hidden") === "true") return true;
    if (el.getAttribute("role") === "img") return true;
    if (el.getAttribute("data-md") === "skip") return true;
    if (el.hidden) return true;
    const s = style(el);
    return !!s && (s.display === "none" || s.visibility === "hidden");
  }

  // Block by tag, or by layout: flex/grid items and `display: block` spans
  // must not run into their neighbours ("MITLogiciel libre").
  function isBlock(el) {
    if (BLOCK.has(el.tagName)) return true;
    // A card-like link stays one Markdown link unless it wraps real blocks.
    if (el.tagName === "A") return !!el.querySelector("h1, h2, h3, h4, h5, h6, p, ul, ol, table");
    const s = style(el);
    if (!s || !s.display) return false;
    return !(s.display.startsWith("inline") || s.display === "contents");
  }

  function absolute(href) {
    if (!href || href.startsWith("#") || href.startsWith("javascript:")) return null;
    if (/^[a-z]+:/i.test(href)) return href;
    return siteUrl + (href.startsWith("/") ? href : "/" + href);
  }

  function inline(node) {
    if (node.nodeType === 3) return node.textContent.replace(/\s+/g, " ");
    if (node.nodeType !== 1 || isHidden(node)) return "";
    const tag = node.tagName;
    if (tag === "BR") return "\n";
    const inner = Array.from(node.childNodes).map(inline).join("");
    const text = clean(inner);
    if (!text) return "";
    let md = inner;
    if (tag === "A") {
      const href = absolute(node.getAttribute("href"));
      md = href ? `[${text}](${href})` : inner;
    } else if (tag === "STRONG" || tag === "B") md = `**${text}**`;
    else if (tag === "EM" || tag === "I") md = `*${text}*`;
    else if (tag === "CODE" || tag === "KBD") md = "`" + text + "`";
    // Marks the edges of block pieces inside one line ("kicker" + title in a
    // heading, number + label in a card); clean() turns them into " — ".
    return isBlock(node) ? `${BREAK}${md}${BREAK}` : md;
  }

  function clean(text) {
    return text
      .replace(/[ \t]+/g, " ")
      .replace(/ *\n */g, "\n")
      .replace(new RegExp(`^[\\s${BREAK}]+|[\\s${BREAK}]+$`, "g"), "")
      .replace(new RegExp(`\\s*${BREAK}[\\s${BREAK}]*`, "g"), " — ")
      .trim();
  }

  // Each item's content is converted as blocks: the first one follows the
  // marker, the others (paragraphs, nested lists) are indented under it.
  function list(el, out) {
    const ordered = el.tagName === "OL";
    let n = 1;
    for (const li of el.children) {
      if (li.tagName !== "LI" || isHidden(li)) continue;
      const inner = [];
      blocks(li, inner);
      if (!inner.length) continue;
      const marker = ordered ? `${n++}. ` : "- ";
      const indent = " ".repeat(marker.length);
      // A nested list hugs the line above it; other blocks are paragraphs.
      const joined = inner.reduce(
        (acc, block) => acc + (/^(- |\d+\. )/.test(block) ? "\n" : "\n\n") + block
      );
      const body = joined.replace(/\n(?!\n|$)/g, `\n${indent}`);
      out.push(marker + body);
    }
  }

  function blocks(el, out) {
    let buffer = "";
    const flush = () => {
      const text = clean(buffer);
      if (text) out.push(text);
      buffer = "";
    };
    for (const child of el.childNodes) {
      if (child.nodeType === 3) {
        buffer += inline(child);
        continue;
      }
      if (child.nodeType !== 1 || isHidden(child)) continue;
      if (!isBlock(child)) {
        buffer += inline(child);
        continue;
      }
      flush();
      const tag = child.tagName;
      const heading = /^H([1-6])$/.exec(tag);
      if (heading) {
        const text = clean(inline(child));
        if (text) out.push(`${"#".repeat(Number(heading[1]))} ${text}`);
      } else if (tag === "P" || tag === "FIGCAPTION" || tag === "DT" || tag === "DD") {
        const text = clean(inline(child));
        if (text) out.push(text);
      } else if (tag === "UL" || tag === "OL") {
        const items = [];
        list(child, items);
        if (items.length) {
          const loose = items.some((item) => item.includes("\n\n"));
          out.push(items.join(loose ? "\n\n" : "\n"));
        }
      } else if (tag === "BLOCKQUOTE") {
        const inner = [];
        blocks(child, inner);
        if (inner.length) out.push(inner.join("\n\n").replace(/^/gm, "> "));
      } else if (tag === "PRE") {
        out.push("```\n" + child.textContent.replace(/\n$/, "") + "\n```");
      } else if (tag === "HR") {
        out.push("---");
      } else if (tag === "TABLE") {
        const rows = Array.from(child.querySelectorAll("tr")).map((tr) =>
          Array.from(tr.children).map((td) => clean(inline(td)).replace(/\|/g, "\\|"))
        );
        if (rows.length) {
          const width = Math.max(...rows.map((r) => r.length));
          const line = (r) => `| ${Array.from({ length: width }, (_, i) => r[i] || "").join(" | ")} |`;
          out.push([line(rows[0]), line(Array(width).fill("---")), ...rows.slice(1).map(line)].join("\n"));
        }
      } else {
        blocks(child, out);
      }
    }
    flush();
  }

  const root = document.querySelector(rootSelector) || document.body;
  const out = [];
  blocks(root, out);
  if (!out.some((b) => b.startsWith("# "))) out.unshift(`# ${document.title}`);
  return out.join("\n\n").replace(/\n{3,}/g, "\n\n") + "\n";
}
