import { randomUUID } from "node:crypto";
import { signIn } from "../web/tests/connected/reader.mjs";

export const create = (id, name = "Review", audience = "shared") => ({
  kind: "create",
  id,
  name,
  audience,
});
export const stroke = (layer, key = "ring", binding) => ({
  kind: "stroke",
  id: layer + "_" + key,
  brush: { tool: "pen", colour: "#123456", width: 3, opacity: 1 },
  points: [
    { x: 10, y: 20 },
    { x: 30, y: 18 },
  ],
  ...(binding && { binding }),
});
export const note = (layer, text, key = "text") => ({
  kind: "text",
  id: layer + "_" + key,
  version: 1,
  bounds: { left: 1, top: 1, right: 90, bottom: 20 },
  doc: {
    type: "doc",
    content: [{ type: "paragraph", attrs: { align: "left" }, content: [{ type: "text", text }] }],
  },
});
export const items = (id, base, put = [], remove = []) => ({
  kind: "items",
  id,
  base,
  put,
  remove,
});

export async function reviewer(app, name = "Sam", page = "bearing", target = app.url) {
  const user = await signIn(app, name, target);
  const path = "/pages/" + page;
  const layer = user.session.author.id + "_checks";
  const call = async (route, data, status = 200, url = target) =>
    (await user.read(route, data, status, {}, url)).json();
  const request = (edits, mutation = randomUUID()) => ({
    format: 2,
    epoch: user.session.epoch,
    edits,
    mutation,
  });
  const commit = (data, status, url) => call(path + "/commits", data, status, url);
  const save = async (...edits) => (await commit(request(edits))).versions[0][1];
  return {
    ...user,
    path,
    layer,
    call,
    request,
    commit,
    save,
    view: (url) => call(path, undefined, 200, url),
    find: (query, after, status, url) => call("/search", { query, after }, status, url),
  };
}
