import { BoundedAgentView } from "@/components/operations/LegacyViews";

export default function PredictiveAnalytics() {
  return (
    <BoundedAgentView
      name="Predictive Analytics"
      purpose="Forecasting and model accuracy are unavailable without a connected, validated model and authorised data. Internal reports describe servicing records only."
      tab="reports"
    />
  );
}
