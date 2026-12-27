import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { administrator, publisher } from "./directory.mjs";

export const management = "/api/v2/management/analyses/";
export const etag = (value) => '"' + value + '"';
export function pipeline(app, analysis = "VIB-17", page = "bearing", origin = app.url) {
  const root = management + analysis,
    report = "/pages/" + page + "/report";
  async function request(
    role,
    path,
    { headers = {}, body, url = origin, token, status = 200, signal } = {},
  ) {
    const reply = await fetch(url + root + path, {
      method: body === undefined ? "GET" : "PUT",
      headers: { authorization: "Bearer " + (token ?? (await app.dir.machine(role))), ...headers },
      body,
      signal,
    });
    const text = await reply.text();
    if (Array.isArray(status)) {
      assert.ok(status.includes(reply.status), path + " " + text.slice(0, 220));
      status = reply.status;
    }
    assert.equal(reply.status, status, path + " " + text.slice(0, 220));
    assert.equal(reply.headers.get("cache-control"), "private, no-store");
    const data = JSON.parse(text);
    if (status >= 400) {
      assert.ok(data.code);
      assert.deepEqual(
        Object.keys(data).filter((k) => k !== "code" && k !== "field"),
        [],
      );
      assert.equal(reply.headers.get("etag"), null);
    }
    if (status < 300 && (path === report || path === "/grants"))
      assert.equal(reply.headers.get("etag"), etag(data.revision ?? data.grantVersion));
    return data;
  }
  const context = (role = publisher, opts) => request(role, "/context", opts);
  function submit({
    title = "Bearing",
    source = "<p>Dolphin</p>",
    type = "text/html",
    key = randomUUID(),
    epoch = app.env.NOTESENSE_EPOCH,
    grants = "absent",
    revision,
    headers = {},
    status = revision ? 200 : 201,
    form,
    role = publisher,
    ...opts
  } = {}) {
    const body = form ?? new FormData();
    if (!form) {
      body.append("title", title);
      body.append("file", new Blob([source], { type }), "report");
    }
    return request(role, report, {
      ...opts,
      body,
      status,
      headers: {
        "Repository-Epoch": epoch,
        "Idempotency-Key": key,
        "Grant-Version": grants,
        ...(revision ? { "If-Match": etag(revision) } : { "If-None-Match": "*" }),
        ...headers,
      },
    });
  }
  async function grant(
    groups,
    {
      key = randomUUID(),
      version,
      epoch = app.env.NOTESENSE_EPOCH,
      role = administrator,
      headers = {},
      ...opts
    } = {},
  ) {
    version ??= (await context(administrator)).grantVersion;
    return request(role, "/grants", {
      ...opts,
      body: JSON.stringify({ groups }),
      headers: {
        "content-type": "application/json",
        "Repository-Epoch": epoch,
        "Idempotency-Key": key,
        "If-Match": etag(version),
        ...headers,
      },
    });
  }
  return {
    root,
    report,
    request,
    context,
    submit,
    grant,
    metadata: (opts) => request(publisher, report, opts),
    revisions: (opts) => request(publisher, report.replace(/report$/, "revisions"), opts),
    grants: (opts) => request(administrator, "/grants", opts),
    audit: (opts) => request(administrator, "/audit", opts),
  };
}
