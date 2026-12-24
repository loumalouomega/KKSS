/**
 * A message with a drawing or photo asks for a written read-back before anything
 * is built, so a misread dimension is caught in words rather than in geometry.
 */
import type { ChatEntry } from "./transcript";

const NOTE = "\n\n[This message carries a picture or document. Before creating or changing any geometry, mesh or case from it, write down what you read: shapes, dimensions with units (mark every estimated number with ~; numbers in the text win over numbers read from the picture) and open questions. Then wait for the user to confirm.]";

export const readBack = (entry: ChatEntry): string => entry.kind === "user" && entry.attachments?.length ? NOTE : "";
