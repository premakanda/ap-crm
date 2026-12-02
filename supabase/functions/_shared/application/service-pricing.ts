export interface ServicePrice {
  code: string; label: string; aliases: readonly string[]; amount: number | null;
  unit: string; scope?: string; status: string;
}
const normal = (text: string) => text.toLowerCase().replace(/ё/gu, "е");
const words: Record<string, number> = { один: 1, одну: 1, одна: 1, два: 2, две: 2, три: 3, четыре: 4, пять: 5, шесть: 6, семь: 7, восемь: 8, девять: 9, десять: 10 };
export function servicePricing(messages: { direction: string; content: string }[], prices: readonly ServicePrice[]) {
  const items = [];
  for (const price of prices) {
    let latest: { quantity: number | null; specificity: number; text: string } | undefined;
    for (const row of messages.filter(row => row.direction === "INBOUND")) {
      let current: typeof latest;
      for (const alias of price.aliases) {
        const stems = normal(alias).split(/\s+/u).map(word => word.length > 4 ? word.slice(0, -1) : word);
        const pattern = stems.map(stem => stem.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "[а-яa-z]*").join("\\s+");
        const match = new RegExp(`(?<![а-яa-z])${pattern}`, "u").exec(normal(row.content));
        if (!match) continue;
        const before = normal(row.content).slice(0, match.index);
        const count = before.match(/(\d+(?:[.,]\d+)?|один|одну|одна|два|две|три|четыре|пять|шесть|семь|восемь|девять|десять)\s*$/u)?.[1];
        const quantity = count ? (words[count] ?? Number(count.replace(",", "."))) : latest?.quantity ?? (/^(шт\.|компл\.)$/u.test(price.unit) ? 1 : null);
        if (!current || alias.length > current.specificity) current = { quantity, specificity: alias.length, text: match[0] };
      }
      if (current) latest = current;
    }
    if (latest) items.push({ code: price.code, label: price.label, unit: price.unit, amount: price.status === "quote_required" ? null : price.amount, quantity: latest.quantity, scope: price.scope ?? "", specificity: latest.specificity, matchedText: latest.text });
  }
  // More specific work (e.g. radiator replacement) supersedes the generic installation alias.
  const selected = items.filter(item => !items.some(other => other !== item && other.matchedText.includes(item.matchedText) && other.specificity > item.specificity));
  return { currency: "BYN", preliminary: true, materialsIncluded: false, items: selected.map(({ specificity: _specificity, matchedText: _matchedText, ...item }) => ({ ...item, subtotal: item.amount !== null && item.quantity !== null ? Math.round(item.amount * item.quantity * 100) / 100 : null })), note: "Предварительные локальные ориентиры, не утверждённый коммерческий тариф. Неизвестные работы не включены в сумму. При неоднозначном названии уточни вид работ." };
}
