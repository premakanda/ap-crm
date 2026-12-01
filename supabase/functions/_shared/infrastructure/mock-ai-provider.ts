import type { AIProvider, AISuggestion } from "../application/ai-assistant.ts";

// Deliberately no SDK, fetch, environment keys, or external provider selection.
export class MockAIProvider implements AIProvider {
  generate(prompt: string): Promise<string> {
    const marker = "\nDATA_JSON:\n";
    const offset = prompt.indexOf(marker);
    const context = offset < 0
      ? { messages: [], knowledge: [] }
      : JSON.parse(prompt.slice(offset + marker.length));
    if (context.mode === "agent-plan") {
      const query: string = context.query;
      const calls: unknown[] = [{ name: "searchKnowledge", arguments: { query } }];
      if (/заявк/iu.test(query)) {
        calls.push({
          name: "suggestLead",
          arguments: {
            description:
              "Учебный черновик: уточнить состав работ по обращению и согласовать детали с клиентом.",
            priority: "NORMAL",
          },
        });
      }
      return Promise.resolve(JSON.stringify({ calls }));
    }
    const text = context.messages.map((row: { content: string }) => row.content).join(" ")
      .toLowerCase();
    const excerpt = context.knowledge[0]?.content?.slice(0, 500);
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
      summary: excerpt
        ? "Для обращения найден синтетический справочный фрагмент. Детали нужно уточнить."
        : "Обращение требует уточнения.",
      category,
      priority: /авари|затоп/.test(text) ? "URGENT" : "NORMAL",
      suggestedReply: excerpt
        ? `В учебной базе знаний найден фрагмент: «${excerpt}». Уточните, пожалуйста, детали задачи. Цены и условия работ необходимо подтвердить у сотрудника.`
        : "Подходящих сведений нет. Уточните, пожалуйста, задачу; цены и условия необходимо подтвердить у сотрудника.",
    }));
  }
}
