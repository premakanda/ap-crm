import { BackendError, requireText } from "../domain/errors.ts";

export interface WebsiteLeadInput {
  name: string;
  phone: string;
  comment: string;
}
export function websiteInput(value: Record<string, unknown>): WebsiteLeadInput {
  if (Object.keys(value).some((key) => !["name", "phone", "comment"].includes(key))) {
    throw new BackendError("VALIDATION", "Unknown request field");
  }
  const name = requireText(value.name, "name", 120);
  const rawPhone = requireText(value.phone, "phone", 40);
  const comment = requireText(value.comment, "comment", 2000);
  if (
    !/^[\p{L}\p{M}][\p{L}\p{M}\p{N} .'’\-]*$/u.test(name) || !/^[+0-9 ()-]+$/.test(rawPhone) ||
    /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(comment)
  ) {
    throw new BackendError("VALIDATION", "Invalid website input");
  }
  const phone = rawPhone.replace(/[ ()-]/g, "");
  if (!/^\+[1-9][0-9]{7,14}$/.test(phone)) throw new BackendError("VALIDATION", "Invalid phone");
  return { name, phone, comment };
}
