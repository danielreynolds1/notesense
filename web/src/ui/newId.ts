// Unlike randomUUID, this works when a device opens the editor over local HTTP.
export function newId(): string {
  return crypto.getRandomValues(new Uint32Array(4)).join("-");
}
