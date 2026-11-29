import { APIGatewayProxyEvent, APIGatewayProxyResult } from "aws-lambda";

export interface Route {
  method: string;
  /** e.g. "/disks/{diskId}/save" */
  template: string;
  handler: (
    event: APIGatewayProxyEvent,
    params: Record<string, string>
  ) => Promise<APIGatewayProxyResult>;
}

function toSegments(path: string): string[] {
  let p = path;
  if (p.startsWith("/")) p = p.slice(1);
  if (p.endsWith("/")) p = p.slice(0, -1);
  return p === "" ? [] : p.split("/");
}

/**
 * Strips at most one leading and one trailing slash, splits on "/", and matches
 * segment-by-segment. Any empty segment left in the path means no match.
 * Returns captured {name} values, or null when the path does not match.
 * Does not use event.pathParameters (never populated by the /{proxy+} resource).
 */
export function matchRoute(
  template: string,
  path: string
): Record<string, string> | null {
  const templateSegments = toSegments(template);
  const pathSegments = toSegments(path);

  if (templateSegments.length !== pathSegments.length) return null;
  if (pathSegments.some((s) => s === "")) return null;

  const params: Record<string, string> = {};
  for (let i = 0; i < templateSegments.length; i++) {
    const t = templateSegments[i];
    const p = pathSegments[i];
    if (t.length > 2 && t.startsWith("{") && t.endsWith("}")) {
      params[t.slice(1, -1)] = p;
    } else if (t !== p) {
      return null;
    }
  }
  return params;
}

export function findRoute(
  routes: Route[],
  method: string,
  path: string
): { route: Route; params: Record<string, string> } | null {
  for (const route of routes) {
    if (route.method !== method) continue;
    const params = matchRoute(route.template, path);
    if (params) return { route, params };
  }
  return null;
}
