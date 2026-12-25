import { page } from "vitest/browser";

export function actionsFor(name: string) {
  return page.getByRole("button", { name: `Actions for ${name}`, exact: true });
}

export function command(name: string) {
  return page.getByRole("menuitem", { name, exact: true });
}

export async function choose(layer: string, action: string) {
  await actionsFor(layer).click();
  await command(action).click();
}

export function rowNames() {
  return page
    .getByRole("listitem")
    .elements()
    .map((row) => row.querySelector("[aria-pressed]")?.getAttribute("aria-label") ?? "Background");
}
