import { glyph, type KkssGlyphId } from "../glyphs";

export function iconButton(icon: KkssGlyphId, label: string, click: () => void, style = "btn") {
  const b = button(label, click, style);
  b.insertAdjacentHTML("afterbegin", glyph(icon));
  return b;
}

export function node<K extends keyof HTMLElementTagNameMap>(tag: K, text = "", style = "") {
  const item = document.createElement(tag);
  item.textContent = text;
  item.className = style;
  return item;
}

export function button(label: string, click: () => void, style = "btn") {
  const b = node("button", label, style);
  b.type = "button";
  b.onclick = click;
  return b;
}

export function field(label: string, limit: number) {
  const input = node("input", "", "field");
  input.placeholder = label;
  input.setAttribute("aria-label", label);
  input.maxLength = limit;
  return input;
}
