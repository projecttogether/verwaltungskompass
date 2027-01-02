import { z } from "zod";

export interface Dokument { name: string; text: string }
export const MAX_DATEIEN = 3;
export const MAX_MIB = 5;
export const MAX_ZEICHEN = 24_000;
export const dokumentTexte = z.array(z.string().trim().min(1).max(MAX_ZEICHEN)
  .refine(text => text.isWellFormed() && !text.includes("\0"))).max(MAX_DATEIEN)
  .refine(texte => texte.reduce((n, text) => n + text.length, 0) <= MAX_ZEICHEN);
