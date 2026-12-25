import type { Literal } from "mdast";
import type { Extension as Tree } from "mdast-util-from-markdown";
import type { Extension, State, Tokenizer } from "micromark-util-types";

interface Marker extends Literal {
  type: "worksheetAnchor";
  value: string;
}
declare module "mdast" {
  interface RootContentMap {
    worksheetAnchor: Marker;
  }
  interface BlockContentMap {
    worksheetAnchor: Marker;
  }
}
declare module "micromark-util-types" {
  interface TokenTypeMap {
    worksheetAnchor: "worksheetAnchor";
  }
}

// A flow construct runs at block boundaries, before paragraph collection.
// Backslash escapes, code and raw HTML have their own tokenisers.
const tokenize: Tokenizer = function (effects, ok, nok) {
  const end: State = (code) => {
    if (code === 32 || code === -1 || code === -2) {
      effects.consume(code);
      return end;
    }
    if (code !== null && code >= 0) return nok(code);
    effects.exit("worksheetAnchor");
    return ok(code);
  };
  const key: State = (code) => {
    if (code === null || code < 0 || code === 123) return nok(code);
    effects.consume(code);
    return code === 125 ? end : key;
  };
  const hash: State = (code) => {
    if (code !== 35) return nok(code);
    effects.consume(code);
    return key;
  };
  return (code) => {
    if (code !== 123) return nok(code);
    effects.enter("worksheetAnchor");
    effects.consume(code);
    return hash;
  };
};
export const markerSyntax: Extension = { flow: { 123: { tokenize } } };
export const markerTree: Tree = {
  enter: {
    worksheetAnchor(token) {
      this.enter(
        { type: "worksheetAnchor", value: this.sliceSerialize(token).trimEnd().slice(2, -1) },
        token,
      );
    },
  },
  exit: {
    worksheetAnchor(token) {
      this.exit(token);
    },
  },
};
