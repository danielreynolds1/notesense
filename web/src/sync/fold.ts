import { caseFold } from "unicode-case-folding";

export function fold(text: string) {
  return /^\p{ASCII}*$/u.test(text)
    ? text.toLowerCase()
    : caseFold(text.normalize("NFC")).normalize("NFC");
}
