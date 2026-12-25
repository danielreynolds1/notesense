type NamedLayer = Readonly<{ id: string; name: string }>;

type NameResult = { valid: true; name: string } | { valid: false; error: string };

function nameKey(name: string) {
  return name.trim().toLowerCase();
}

export function validateLayerName(
  layers: readonly NamedLayer[],
  id: string,
  draft: string,
): NameResult {
  const name = draft.trim();
  if (!name) return { valid: false, error: "Enter a layer name." };
  const key = nameKey(name);
  if (key === "background") return { valid: false, error: "Background is reserved." };
  if (layers.some((layer) => layer.id !== id && nameKey(layer.name) === key)) {
    return { valid: false, error: "A layer already uses this name." };
  }
  return { valid: true, name };
}

export function nextLayerName(layers: readonly NamedLayer[]): string {
  const used = new Set(layers.map((layer) => nameKey(layer.name)));
  let number = 1;
  while (used.has(nameKey(`Layer ${number}`))) number++;
  return `Layer ${number}`;
}
