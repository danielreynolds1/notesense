import type { Content, Style } from "./content";

const named = new Map(
  Object.entries({
    black: "#000000",
    white: "#ffffff",
    red: "#ff0000",
    blue: "#0000ff",
    green: "#008000",
    yellow: "#ffff00",
    gray: "#808080",
    grey: "#808080",
    silver: "#c0c0c0",
    navy: "#000080",
    maroon: "#800000",
    purple: "#800080",
    teal: "#008080",
    olive: "#808000",
    lime: "#00ff00",
    aqua: "#00ffff",
    fuchsia: "#ff00ff",
    orange: "#ffa500",
    transparent: "#00000000",
  }),
);
function colour(value: string) {
  if (/^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/.test(value)) return value;
  if (/^#[0-9a-f]{3}$/.test(value))
    return (
      "#" +
      value
        .slice(1)
        .split("")
        .map((x) => x + x)
        .join("")
    );
  const rgb = /^rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)$/.exec(value);
  if (rgb && rgb.slice(1).every((x) => Number(x) <= 255))
    return (
      "#" +
      rgb
        .slice(1)
        .map((x) => Number(x).toString(16).padStart(2, "0"))
        .join("")
    );
  return named.get(value);
}

function length(value: string, max = 16_384) {
  const size = /^(\d{1,6}(?:\.\d{1,6})?)(px|pt)?$/.exec(value);
  if (!size) return;
  const n = Number(size[1]) * (size[2] === "pt" ? 4 / 3 : 1);
  return n <= max ? n : undefined;
}

// Parse literal values only. Even a recognised property cannot carry an
// expression, URL, custom property, selector or unparsed CSS to the renderer.
function assign(style: Style, name: string, v: string, content: Content): boolean {
  switch (name) {
    case "color":
    case "background":
    case "background-color":
    case "border-color": {
      const c = colour(v);
      if (!c) return false;
      style[name === "color" ? "colour" : name === "border-color" ? "edge" : "fill"] = c;
      return true;
    }
    case "border":
    case "border-width": {
      if (v === "none") {
        style.border = 0;
        return true;
      }
      const parts = v.split(/\s+/);
      const n = length(parts[0] ?? "", 16);
      if (n === undefined) return false;
      style.border = n;
      const c = colour(parts.at(-1) ?? "");
      if (c) style.edge = c;
      return parts.length === 1 || (parts[1] === "solid" && (parts.length === 2 || !!c));
    }
    case "width": {
      if (/^\d{1,3}(?:\.\d+)?%$/.test(v)) {
        const percent = Number(v.slice(0, -1));
        if (percent > 0 && percent <= 100) {
          style.width = { percent };
          return true;
        }
      }
      const px = length(v);
      if (!px) return false;
      style.width = { px };
      return true;
    }
    case "height":
    case "min-height":
    case "padding":
    case "font-size": {
      const n = length(v, name === "padding" ? 128 : name === "font-size" ? 144 : 16384);
      if (n === undefined || (name === "font-size" && n < 4) || (name.includes("height") && !n))
        return false;
      style[name === "font-size" ? "size" : name === "padding" ? "padding" : "height"] = n;
      return true;
    }
    case "font-weight":
      if (!/^(normal|bold|[1-9]00)$/.test(v)) return false;
      style.bold = v === "bold" || Number(v) >= 600;
      return true;
    case "font-style":
      if (!/^(normal|italic|oblique)$/.test(v)) return false;
      style.italic = v !== "normal";
      return true;
    case "text-decoration":
    case "text-decoration-line":
      if (!/^(underline|line-through|none)( (underline|line-through))*$/.test(v)) return false;
      style.underline = v.includes("underline");
      style.strike = v.includes("line-through");
      return true;
    case "font-family": {
      const family = v.split(",")[0]?.trim().replace(/['"]/g, "");
      style.mono = ["monospace", "courier", "courier new", "consolas", "noto sans mono"].includes(
        family ?? "",
      );
      if (!["noto sans", "sans-serif", "monospace", "noto sans mono"].includes(family ?? ""))
        content.warn("Substituted a source typeface with a bundled Noto font.");
      return true;
    }
    case "text-align":
      if (v !== "left" && v !== "right" && v !== "center") return false;
      style.align = v;
      return true;
    case "vertical-align":
      if (v !== "super" && v !== "sub") return false;
      style.script = v === "super" ? "sup" : "sub";
      return true;
    case "white-space":
      if (!["pre", "pre-wrap", "normal"].includes(v)) return false;
      style.preserve = v !== "normal";
      return true;
    case "border-collapse":
      return v === "collapse";
    case "position":
    case "left":
    case "top":
    case "float":
      content.warn("Positioned content uses normal text flow.");
      return true;
    default:
      return false;
  }
}

export function sourceStyle(attrs: Map<string, string>, initial: Style, content: Content) {
  const style = { ...initial };
  const set = (name: string, value: string) => {
    const v = value.trim().toLowerCase();
    if (v.length > 512 || /url\s*\(|[\\{}@]/.test(v) || !assign(style, name, v, content))
      content.warn("Ignored an unsupported style or size: " + name.slice(0, 50) + ".");
  };
  for (const attr of ["width", "height", "align", "bgcolor", "border", "color"]) {
    const value = attrs.get(attr);
    if (value !== undefined)
      set(attr === "align" ? "text-align" : attr === "bgcolor" ? "background" : attr, value);
  }
  for (const declaration of (attrs.get("style") ?? "").split(";")) {
    if (!declaration.trim()) continue;
    const colon = declaration.indexOf(":");
    if (colon < 0) {
      content.warn("Ignored an invalid style.");
      continue;
    }
    set(declaration.slice(0, colon).trim().toLowerCase(), declaration.slice(colon + 1));
  }
  return style;
}
