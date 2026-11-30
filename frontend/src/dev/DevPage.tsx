import HealthCheck from "../components/HealthCheck";
import Screen from "../components/Screen";
import DisksDevTestPage from "./DisksDevTestPage";

/** Development-only test page, mounted at /dev by the router under import.meta.env.DEV. */
export default function DevPage() {
  return (
    <Screen title="Dev test page">
      <HealthCheck />
      <DisksDevTestPage />
    </Screen>
  );
}
