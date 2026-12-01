import type { SupabaseClient } from "npm:@supabase/supabase-js@2.49.8";
import type { AIConversationReader } from "../application/ai-assistant.ts";
import { BackendError } from "../domain/errors.ts";
export class SupabaseAIReader implements AIConversationReader {
  constructor(private readonly client: SupabaseClient) {}
  async read(id: string) {
    const conversation = await this.client.from("conversations").select("id").eq("id", id)
      .maybeSingle();
    if (conversation.error) throw new BackendError("INTERNAL", "Conversation is unavailable");
    if (!conversation.data) return null;
    const messages = await this.client.from("messages").select("content,direction,created_at,id")
      .eq("conversation_id", id).order("created_at", { ascending: false }).order("id", {
        ascending: false,
      }).limit(10);
    if (messages.error) throw new BackendError("INTERNAL", "Messages are unavailable");
    return messages.data.reverse().map((row) => ({
      content: row.content as string,
      direction: row.direction as string,
    }));
  }
}
