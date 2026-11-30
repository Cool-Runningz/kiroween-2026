/** Accessible-name builders for desk objects and upload rows. Shapes follow the Creator desk frame. */

export type ObjectKind = "photo" | "note" | "link";

export const NOTE_TITLE_MAX = 60;

/** First line of the note, trimmed and capped at 60 characters; "Note" when that line is empty. */
export function noteTitle(text: string | undefined | null): string {
  const firstLine = (text ?? "").split(/\r\n|\r|\n/)[0]?.trim() ?? "";
  if (firstLine === "") return "Note";
  return Array.from(firstLine).slice(0, NOTE_TITLE_MAX).join("").trim();
}

/** Notes are called letters in the UI. */
export function kindNoun(kind: ObjectKind): "photo" | "letter" | "link" {
  return kind === "note" ? "letter" : kind;
}

export function openPhotoName(fileName: string): string {
  return `Open photo: ${fileName}`;
}

export function openLetterName(text: string | undefined | null): string {
  return `Open letter: ${noteTitle(text)}`;
}

export function openLinkName(label: string, host: string): string {
  return `Open link: ${label}, ${host}, in a new tab`;
}

/** Edit applies to notes and links only. */
export function editName(kind: "note" | "link", title: string): string {
  return `Edit ${kindNoun(kind)}: ${title}`;
}

export function removeName(kind: ObjectKind, title: string): string {
  return `Remove ${kindNoun(kind)}: ${title}`;
}

export function cancelUploadName(fileName: string): string {
  return `Cancel upload: ${fileName}`;
}

export function tryAgainName(fileName: string): string {
  return `Try again: ${fileName}`;
}

export function removeUploadName(fileName: string): string {
  return `Remove: ${fileName}`;
}

export function uploadingName(fileName: string): string {
  return `Uploading ${fileName}`;
}
