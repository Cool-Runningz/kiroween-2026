import { useEffect, useState } from "react";
import { ApiError, getHealth, type HealthResponse } from "../api/client";

type State =
  | { phase: "loading" }
  | { phase: "success"; data: HealthResponse }
  | { phase: "error"; message: string };

export default function HealthCheck() {
  const [state, setState] = useState<State>({ phase: "loading" });

  useEffect(() => {
    let cancelled = false;
    getHealth()
      .then((data) => {
        if (!cancelled) setState({ phase: "success", data });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const message =
          err instanceof ApiError
            ? `${err.message} (${err.status} ${err.code})`
            : err instanceof Error
              ? err.message
              : "Unknown error";
        setState({ phase: "error", message });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <section aria-labelledby="health-heading">
      <h2 id="health-heading">API health</h2>
      <div role="status" aria-live="polite">
        {state.phase === "loading" && <p>Checking API health…</p>}
        {state.phase === "error" && <p>API health check failed: {state.message}</p>}
        {state.phase === "success" && <p>API is healthy.</p>}
      </div>
      {state.phase === "success" && (
        <dl>
          <dt>Status</dt>
          <dd>{state.data.status}</dd>
          <dt>Timestamp</dt>
          <dd>{state.data.timestamp}</dd>
          <dt>Version</dt>
          <dd>{state.data.version}</dd>
        </dl>
      )}
    </section>
  );
}
