import { assertEquals, assertRejects } from "@std/assert";
import { stub } from "@std/testing/mock";
import { MusicBrainzClient } from "./client.ts";

Deno.test("request submits a form and returns the raw response", async () => {
  const client = new MusicBrainzClient({ apiUrl: "https://example.org/ws/2/" });
  const body = new URLSearchParams({ name: "Example" });
  const response = new Response("Created", { status: 201 });
  using fetchStub = stub(globalThis, "fetch", (input, init) => {
    assertEquals(String(input), "https://example.org/work/create");
    assertEquals(init?.method, "POST");
    assertEquals(init?.body, body);
    const headers = new Headers(init?.headers);
    assertEquals(headers.get("Accept"), "text/html");
    assertEquals(headers.get("X-Test"), "example");
    return Promise.resolve(response);
  });
  assertEquals(
    await client.request("/work/create", {
      method: "POST",
      body,
      headers: { Accept: "text/html", "X-Test": "example" },
    }),
    response,
  );
  assertEquals(fetchStub.calls.length, 1);
});

Deno.test("lookup passes its signal to fetch", async () => {
  const client = new MusicBrainzClient();
  const controller = new AbortController();
  using fetchStub = stub(globalThis, "fetch", (_input, init) => {
    assertEquals(init?.signal, controller.signal);
    return Promise.resolve(Response.json({ id: "example" }));
  });
  await client.lookup("artist", "83d91898-7763-47d7-b03b-b92132375c47", {
    signal: controller.signal,
  });
  assertEquals(fetchStub.calls.length, 1);
});

Deno.test("get cancels an in-flight fetch", async () => {
  const client = new MusicBrainzClient();
  const controller = new AbortController();
  using fetchStub = stub(globalThis, "fetch", (_input, init) => {
    const pending = new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener(
        "abort",
        () => reject(init.signal?.reason),
        {
          once: true,
        },
      );
    });
    controller.abort();
    return pending;
  });
  await assertRejects(
    () =>
      client.get("artist", undefined, {
        signal: controller.signal,
      }),
    DOMException,
    "aborted",
  );
  assertEquals(fetchStub.calls.length, 1);
});

Deno.test("aborting a rate-limit wait releases the queue slot", async () => {
  const client = new MusicBrainzClient({ maxQueueSize: 1 });
  using fetchStub = stub(
    globalThis,
    "fetch",
    () => Promise.resolve(Response.json({ ok: true })),
  );
  await client.get("artist");
  const controller = new AbortController();
  const queued = client.request("work", { signal: controller.signal });
  controller.abort();
  await assertRejects(() => queued, DOMException, "aborted");
  assertEquals(fetchStub.calls.length, 1);
  await client.request("work");
  assertEquals(fetchStub.calls.length, 2);
});
