export const nameQuestion = "Как я могу к вам обращаться?";
export const callbackOffer = /(?:обратн[а-я]*\s+звон|(?:пере)?звонить|(?:остав|укаж|сообщ)[а-я]*[^.!?]{0,60}(?:телефон|номер))/iu;
const phonePattern = /(?<![\p{L}\d])(?:\+|00)?\d[\d ()-]{5,}\d(?![\p{L}\d])/gu;

export function withoutPhones(text: string): string {
  return text.replace(phonePattern, "[контакт скрыт]");
}

export function callbackContact(messages: { direction: string; content: string }[]) {
  const inbound = messages.filter(row => row.direction === "INBOUND");
  const current = inbound.at(-1)?.content ?? "";
  const previousReply = messages.filter(row => row.direction === "OUTBOUND").at(-1)?.content ?? "";
  const candidates = Array.from(current.matchAll(phonePattern), match => match[0]);
  const supplied = candidates.length > 0;
  const normalize = (raw: string): string | null => {
    let phone = raw.replace(/[ ()-]/gu, "");
    if (phone.startsWith("00")) phone = "+" + phone.slice(2);
    if (/^375\d{9}$/u.test(phone)) phone = "+" + phone;
    if (/^80\d{9}$/u.test(phone)) phone = "+375" + phone.slice(2);
    if (/^(?:25|29|33|44)\d{7}$/u.test(phone)) phone = "+375" + phone;
    return /^\+[1-9]\d{7,14}$/u.test(phone) ? phone : null;
  };
  const callbackConfirmation = "Позвонить вам по указанному номеру? Подтвердите, пожалуйста, что хотите обратный звонок.";
  const previousPhone = previousReply.startsWith(callbackConfirmation)
    ? Array.from((inbound.at(-2)?.content ?? "").matchAll(phonePattern), match => match[0]) : [];
  const numbers = supplied ? candidates : previousPhone;
  const phone = numbers.length === 1 ? normalize(numbers[0]) : null;
  const declined = /(?:не\s+(?:надо|нужно|хочу|соглас|звон|перезван)|без\s+звон|отмен[а-я]*\s+звон)/iu.test(current);
  const explicit = /(?:^|[.!]\s*|(?:да|хорошо|пожалуйста)[,\s]+)(?:пере)?звоните(?=\s|[,.!]|$)|(?:хочу|прошу|согласен|согласна)[^.!?]{0,30}(?:обратн[а-я]*\s+звон|(?:пере)?звонить)/iu.test(current);
  const withoutNumber = candidates.length === 1 ? current.replace(candidates[0], "").trim() : current.trim();
  const phoneAnswer = supplied && /^(?:(?:да)[,.!\s]*)?(?:мой номер|мой телефон|номер|телефон)?[\s:;,.!]*$/iu.test(withoutNumber);
  const affirmative = /^(?:да|согласен|согласна|хорошо|конечно)[.!]?$/iu.test(current.trim());
  const offerAnswered = callbackOffer.test(previousReply) && (phoneAnswer || (previousPhone.length === 1 && affirmative));
  return { phone, supplied, confirmed: !declined && (explicit || offerAnswered) };
}

export function clientReply(text: string, alreadyOffered: boolean): string {
  let reply = text.replace(/(?:Как(?: я могу| можно)? к вам обращаться|Как вас зовут)\s*\?/giu, "")
    .replace(/^(?:здравствуйте|добрый (?:день|вечер)|доброе утро|привет)[!,.\s]*/iu, "").trim();
  reply = reply.split(/(?<=[.!?])\s+|\n+/u).filter(sentence =>
    !/заявк[а-я]*[^.!?]{0,35}(?:принят|зарегистрирован|создан|оформлен)/iu.test(sentence) &&
    (!alreadyOffered || !callbackOffer.test(sentence))).join(" ");
  return reply || "Какие детали по вашей задаче ещё нужно уточнить?";
}

export function volunteeredName(text: string, asked: boolean): string | null {
  const explicit = text.match(/(?:меня зовут|мо[её] имя|обращайтесь ко мне)\s+([А-ЯЁA-Z][а-яёa-z-]{1,39})(?=[\s,.!?]|$)/iu);
  const bare = asked && /^[А-ЯЁA-Z][а-яёa-z-]{1,39}[.!]?$/u.test(text.trim())
    ? text.trim().replace(/[.!]$/u, "") : null;
  const name = explicit?.[1] ?? bare;
  if (!name || /^(да|нет|спасибо|здравствуйте|привет|хорошо|нужно|хочу|радиатор[а-я]*|батаре[а-я]*|душ[а-я]*|отоплен[а-я]*|сантехник[а-я]*|вод[а-я]*|сколько|отказ|позже|ладно|окей)$/iu.test(name)) return null;
  return name[0].toUpperCase() + name.slice(1);
}

export function withoutName<T extends { content: string }>(rows: T[], name: string | null): T[] {
  if (!name) return rows;
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return rows.map(row => ({ ...row, content: row.content.replace(new RegExp(`(?<![\\p{L}])${escaped}(?![\\p{L}])`, "giu"), "[имя скрыто]") }));
}
