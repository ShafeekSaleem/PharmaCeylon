import type { ApiClient } from "../api/client";
import {
  createPushDevice,
  PUSH_CHANNEL_ID,
  PUSH_CHANNELS,
  pushNotificationId,
  type PushNative,
} from "./device";

const TOKEN = "ExponentPushToken[abcdefgh12345678]";

function setup(over: Partial<PushNative> = {}, permission = "granted" as const) {
  const native = {
    platform: "android",
    projectId: "project-1",
    createChannel: jest.fn(async () => {}),
    permission: jest.fn(async () => ({ status: permission, canAskAgain: true })),
    askPermission: jest.fn(async () => "granted" as const),
    expoToken: jest.fn(async () => TOKEN),
    ...over,
  } satisfies PushNative;
  const client = {
    post: jest.fn(async () => ({ registered: true })),
    request: jest.fn(async () => ({ removed: true })),
  };
  return { native, client, api: client as unknown as ApiClient, device: createPushDevice(native) };
}

describe("push device (M2 #398 Phase 3 part 2)", () => {
  it("creates the alerts channel, then registers this phone's token", async () => {
    const { device, native, client, api } = setup();
    await expect(device.register(api)).resolves.toEqual({ state: "on", token: TOKEN });
    expect(native.createChannel).toHaveBeenCalled();
    expect(native.askPermission).not.toHaveBeenCalled();
    expect(native.expoToken).toHaveBeenCalledWith("project-1");
    expect(client.post).toHaveBeenCalledWith("/notifications/devices", {
      token: TOKEN,
      platform: "android",
    });
    expect(device.currentToken()).toBe(TOKEN);
    expect(device.lastSetup()).toEqual({ state: "on", token: TOKEN });
  });

  it("asks for permission the first time, and stops when it is refused", async () => {
    const { device, native, client, api } = setup(
      { askPermission: jest.fn(async () => "denied" as const) },
      "undetermined" as never,
    );
    await expect(device.register(api)).resolves.toEqual({ state: "blocked" });
    expect(native.askPermission).toHaveBeenCalled();
    expect(client.post).not.toHaveBeenCalled();
  });

  it("does nothing on iPhone yet, or in a build with no project", async () => {
    await expect(setup({ platform: "ios" }).device.register(setup().api)).resolves.toEqual({
      state: "unsupported",
    });
    const noProject = setup({ projectId: null });
    await expect(noProject.device.register(noProject.api)).resolves.toEqual({ state: "notBuilt" });
    expect(noProject.native.expoToken).not.toHaveBeenCalled();
  });

  it("reports a failure instead of throwing", async () => {
    const { device, client, api } = setup();
    client.post.mockRejectedValueOnce(new Error("offline"));
    await expect(device.register(api)).resolves.toMatchObject({ state: "failed" });
    expect(device.currentToken()).toBeNull();
  });

  it("takes the token back at sign-out with the access token given", async () => {
    const { device, client, api } = setup();
    await device.register(api);
    await device.forget(api, "access-1");
    expect(client.request).toHaveBeenCalledWith("/notifications/devices", {
      method: "DELETE",
      body: { token: TOKEN },
      branchId: null,
      headers: { Authorization: "Bearer access-1" },
    });
    expect(device.currentToken()).toBeNull();
  });

  it("finds the token again after a restart, without asking for permission", async () => {
    const { device, native, client, api } = setup();
    await device.forget(api, "access-1");
    expect(native.askPermission).not.toHaveBeenCalled();
    expect(client.request).toHaveBeenCalledWith(
      "/notifications/devices",
      expect.objectContaining({ body: { token: TOKEN } }),
    );
  });

  it("never throws at sign-out", async () => {
    const { device, client, api } = setup();
    client.request.mockRejectedValueOnce(new Error("offline"));
    await expect(device.forget(api, "access-1")).resolves.toBeUndefined();
  });
});

describe("pushNotificationId", () => {
  it("takes only a notification id", () => {
    const id = "0b9f3c1e-2a4d-4c5e-9f00-123456789abc";
    expect(pushNotificationId({ notificationId: id })).toBe(id);
    expect(pushNotificationId({ notificationId: "../x" })).toBeNull();
    expect(pushNotificationId(null)).toBeNull();
    expect(pushNotificationId("x")).toBeNull();
  });
});

describe("push channels (phone app review, Phase 1)", () => {
  it("keeps the first channel's id and makes one channel for each kind the API sends", () => {
    expect(PUSH_CHANNELS.map((channel) => channel.id)).toEqual([
      "alerts",
      "stock",
      "general",
      "quiet",
    ]);
    expect(PUSH_CHANNELS[0]!.id).toBe(PUSH_CHANNEL_ID);
    expect(PUSH_CHANNELS.find((channel) => channel.id === "quiet")!.importance).toBe("LOW");
  });
});
