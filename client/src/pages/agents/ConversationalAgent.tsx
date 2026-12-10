import { BoundedAgentView } from "@/components/operations/LegacyViews";

export default function ConversationalAgent() {
  return (
    <BoundedAgentView
      name="Conversational"
      purpose="Unbounded staff chat and generic language-model fallback are unavailable. Use internal support for persisted operational questions; the customer banking composer remains separately bounded."
      tab="support"
    />
  );
}
