import type { AIProvider, AISuggestion } from "../application/ai-assistant.ts";

// Deliberately no SDK, fetch, environment keys, or external provider selection.
export class MockAIProvider implements AIProvider {
  generate(prompt: string): Promise<string> {
    const text = prompt.toLowerCase();
    const category: AISuggestion["category"] = /отоплен|радиатор/.test(text)
      ? "HEATING"
      : /канализац|засор/.test(text)
      ? "SEWERAGE"
      : /смесител|унитаз/.test(text)
      ? "PLUMBING_FIXTURES"
      : /водоснаб|воды|водопровод/.test(text)
      ? "WATER_SUPPLY"
      : "UNKNOWN";
    return Promise.resolve(JSON.stringify({
      summary: "Клиент обратился по поводу сантехнических работ. Необходимо уточнить детали.",
      category,
      priority: /авари|затоп/.test(text) ? "URGENT" : "NORMAL",
      suggestedReply:
        "Здравствуйте! Уточните, пожалуйста, какие работы требуются и что сейчас происходит с системой. Сотрудник проверит детали и обсудит с вами дальнейшие действия.",
    }));
  }
}
