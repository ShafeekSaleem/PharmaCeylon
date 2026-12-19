import { createApiClient } from "./client";
import { CurrentSessionError, fetchMySessions, signOutSessions } from "./sessions";

const ME = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const THIRD = "33333333-3333-4333-8333-333333333333";

function client(route: (url: URL, init: RequestInit) => Response) {
  const calls: { url: URL; init: RequestInit }[] = [];
  const api = createApiClient({
    baseUrl: "https://api.example.lk/api/v1",
    fetch: (async (input: string, init: RequestInit) => {
      const url = new URL(input);
      calls.push({ url, init });
      return route(url, init);
    }) as unknown as typeof fetch,
  });
  return { api, calls };
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("sessions on the profile page (phone phase 2)", () => {
  it("reads the caller's own sessions with this phone's id", async () => {
    const { api, calls } = client(() => json(200, [{ id: ME }, { id: OTHER }]));
    const result = await fetchMySessions(api, async () => ME);
    expect(result.currentId).toBe(ME);
    expect(result.sessions).toHaveLength(2);
    expect(calls[0]!.url.pathname).toBe("/api/v1/auth/me/sessions");
  });

  it("reads again when a refresh rotated the session in between, and marks none if it keeps moving", async () => {
    const { api, calls } = client(() => json(200, [{ id: ME }]));
    const ids = ["a", "b", "b", "b"];
    const settled = await fetchMySessions(api, async () => ids.shift() ?? null);
    expect(settled.currentId).toBe("b");
    expect(calls).toHaveLength(2);

    let n = 0;
    const moving = await fetchMySessions(api, async () => String(n++));
    expect(moving.currentId).toBeNull();
  });

  it("signs out each other session, one at a time, and reports the ones that failed", async () => {
    const { api, calls } = client((url) =>
      url.pathname.endsWith(THIRD) ? json(400, { message: "Already signed out" }) : new Response(null, { status: 204 }),
    );
    const result = await signOutSessions(api, [OTHER, THIRD], async () => ME);
    expect(result).toEqual({ done: [OTHER], failed: [THIRD] });
    expect(calls.map((call) => [call.init.method, call.url.pathname])).toEqual([
      ["DELETE", `/api/v1/auth/me/sessions/${OTHER}`],
      ["DELETE", `/api/v1/auth/me/sessions/${THIRD}`],
    ]);
  });

  it("never sends this phone's own session, or anything when it can't tell which that is", async () => {
    const { api, calls } = client(() => new Response(null, { status: 204 }));
    await expect(signOutSessions(api, [OTHER, ME], async () => ME)).rejects.toBeInstanceOf(
      CurrentSessionError,
    );
    await expect(signOutSessions(api, [OTHER], async () => null)).rejects.toBeInstanceOf(
      CurrentSessionError,
    );
    expect(calls).toHaveLength(0);
  });
});
