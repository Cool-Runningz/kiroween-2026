import HealthCheck from "./components/HealthCheck";
import DisksDevTestPage from "./dev/DisksDevTestPage";

export default function App() {
  return (
    <main>
      <h1>Floppygram</h1>
      <HealthCheck />
      {import.meta.env.DEV && <DisksDevTestPage />}
    </main>
  );
}
