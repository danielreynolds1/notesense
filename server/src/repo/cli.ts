import { randomUUID } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import { basename } from "node:path";
import { check, id, name } from "./contract";
import { privateFile, sendOperator } from "./socket";
import { approvalFor } from "./reports";
import type { inspect } from "./operators";

type Staging = { approval: string; epoch: string };
type Review = {
  report: unknown;
  confirm: (stage: Staging) => Promise<boolean>;
  close: () => Promise<void>;
};
type Converter = (source: { name: string; base64: string }) => Promise<Review>;
async function preview(source: Parameters<Converter>[0]): Promise<Review> {
  const { openReview } = await import(
    new URL("../../../web/operator/review.mjs", import.meta.url).href
  );
  return openReview(source);
}
export async function operatorCommand(
  args: string[],
  env = process.env,
  convert: Converter = preview,
) {
  const socket = env.NOTESENSE_SOCKET,
    credential = env.NOTESENSE_OPERATOR_FILE;
  check(socket && credential);
  const credentials = privateFile(credential);
  const [operation, ...rest] = args;
  const send = <T = unknown>(command: object) => sendOperator<T>(socket, credentials, command);
  if (operation === "inspect" && rest.length === 1)
    return send({ operation, analysis: id(rest[0]) });
  if (operation === "grants" && rest.length >= 4) {
    const [analysis, epoch, expected, mutation, ...groups] = rest;
    return send({ operation, analysis, epoch, expected, mutation, groups });
  }
  if (operation === "retry" && rest.length === 3) {
    const [epoch, mutation, approval] = rest;
    return send({ operation: "publish", epoch, mutation, approval });
  }
  check(operation === "publish" && rest.length === 5);
  const analysis = id(rest[0]),
    page = id(rest[1]),
    head = rest[2] === "new" ? null : id(rest[2]),
    title = name(rest[3]),
    file = rest[4]!;
  const scope = await send<Awaited<ReturnType<typeof inspect>>>({ operation: "inspect", analysis });
  const target = { analysis, page, title, head, grantVersion: scope.expected };
  check(statSync(file).size <= 16 * 1024 * 1024);
  const review = await convert({
    name: basename(file),
    base64: readFileSync(file).toString("base64"),
  });
  try {
    const { report } = review;
    const approval = approvalFor(target, report);
    const staged = await send<Staging>({ operation: "stage", target, report, approval });
    check(approval === staged.approval);
    const confirmation = { epoch: staged.epoch, mutation: randomUUID(), approval };
    const approved = await review.confirm(staged).catch(() => false);
    if (!approved) return send({ operation: "cancel", ...confirmation });
    if (convert === preview)
      console.log(
        "Retry arguments if the response is lost",
        confirmation.epoch,
        confirmation.mutation,
        approval,
      );
    return send({ operation: "publish", ...confirmation });
  } finally {
    await review.close();
  }
}
