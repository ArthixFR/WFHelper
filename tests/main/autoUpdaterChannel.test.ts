import { EventEmitter } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const updater = vi.hoisted(() => ({
  handlers: new Map<string, (payload: unknown) => void>(),
  setFeedURL: vi.fn(),
  checkForUpdates: vi.fn(async () => undefined),
  downloadUpdate: vi.fn(async () => undefined),
  on(event: string, handler: (payload: unknown) => void) {
    updater.handlers.set(event, handler);
  },
}));

vi.mock("electron", () => ({ app: { isPackaged: true, getPath: () => os.tmpdir() } }));
vi.mock("electron-updater", () => ({ autoUpdater: updater }));
vi.mock("../../services/appLifecycle", () => ({ markQuitting: vi.fn() }));
// The reachability probe of the public feed always answers 200 here.
vi.mock("node:https", () => ({
  default: {
    request: (_url: string, _options: unknown, onResponse: (response: unknown) => void) => {
      const request = Object.assign(new EventEmitter(), {
        setTimeout: () => undefined,
        end: () => {
          const response = Object.assign(new EventEmitter(), {
            statusCode: 200,
            resume: () => queueMicrotask(() => response.emit("end")),
          });
          onResponse(response);
        },
      });
      return request;
    },
  },
}));

const UPDATE_FILE = process.platform === "linux" ? "latest-linux.yml" : "latest.yml";
const STABLE_FEED = { provider: "github", owner: "ArthixFR", repo: "WFHelper" };

const fetchMock = vi.fn();
let resourcesPath = "";
let originalResourcesPath: PropertyDescriptor | undefined;

function publish(...tags: string[]): void {
  fetchMock.mockImplementation(
    async () =>
      new Response(
        JSON.stringify(
          tags.map((tag) => ({
            tag_name: tag,
            name: tag,
            body: `notes of ${tag}`,
            draft: false,
            assets: [{ name: UPDATE_FILE }],
          })),
        ),
      ),
  );
}

const downloadFeed = (tag: string) =>
  expect.objectContaining({
    provider: "generic",
    url: `https://github.com/ArthixFR/WFHelper/releases/download/${tag}`,
  });

async function startUpdater() {
  vi.resetModules();
  const service = await import("../../services/autoUpdater");
  const window = {
    isDestroyed: () => false,
    webContents: { once: vi.fn(), send: vi.fn() },
  } as unknown as import("electron").BrowserWindow;
  return { service, start: () => service.initialize(window) };
}

beforeEach(() => {
  resourcesPath = fs.mkdtempSync(path.join(os.tmpdir(), "wfh-updater-"));
  fs.writeFileSync(
    path.join(resourcesPath, "app-update.yml"),
    "owner: ArthixFR\nrepo: WFHelper\nprovider: github\n",
  );
  originalResourcesPath = Object.getOwnPropertyDescriptor(process, "resourcesPath");
  Object.defineProperty(process, "resourcesPath", { value: resourcesPath, configurable: true });
  vi.stubGlobal("fetch", fetchMock);
  vi.useFakeTimers({ toFake: ["setTimeout", "setInterval"] });
  updater.handlers.clear();
  updater.setFeedURL.mockClear();
  updater.checkForUpdates.mockReset().mockResolvedValue(undefined);
  fetchMock.mockReset();
  publish("v2.2.14-beta.1", "v2.2.13-fr");
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  if (originalResourcesPath) {
    Object.defineProperty(process, "resourcesPath", originalResourcesPath);
  } else {
    Reflect.deleteProperty(process, "resourcesPath");
  }
  fs.rmSync(resourcesPath, { recursive: true, force: true });
});

describe("update channels", () => {
  it("leaves the packaged feed alone on the stable channel", async () => {
    const { service, start } = await startUpdater();
    start();
    await expect(service.checkForUpdates()).resolves.toMatchObject({ ok: true });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(updater.setFeedURL).not.toHaveBeenCalled();
    expect(updater.checkForUpdates).toHaveBeenCalledOnce();
  });

  it("points the beta channel at the newest release and shows its notes", async () => {
    const { service, start } = await startUpdater();
    service.setUpdateChannel("beta");
    start();
    await service.checkForUpdates();
    expect(updater.setFeedURL).toHaveBeenCalledExactlyOnceWith(downloadFeed("v2.2.14-beta.1"));

    updater.handlers.get("update-available")?.({ version: "2.2.14-beta.1" });
    expect(service.getUpdateState()).toMatchObject({
      status: "available",
      version: "2.2.14-beta.1",
      releaseName: "v2.2.14-beta.1",
      releaseNotes: "notes of v2.2.14-beta.1",
    });
  });

  it("checks again on a switch and returns to the packaged feed", async () => {
    const { service, start } = await startUpdater();
    start();
    service.setUpdateChannel("beta");
    await vi.waitFor(() => expect(updater.checkForUpdates).toHaveBeenCalledTimes(1));
    service.setUpdateChannel("stable");
    await vi.waitFor(() => expect(updater.checkForUpdates).toHaveBeenCalledTimes(2));
    expect(updater.setFeedURL.mock.calls.map(([feed]) => feed)).toEqual([
      downloadFeed("v2.2.14-beta.1"),
      STABLE_FEED,
    ]);
  });

  it("repeats a check that was running on the previous channel", async () => {
    const { service, start } = await startUpdater();
    start();
    let finishFirst: () => void = () => undefined;
    updater.checkForUpdates.mockImplementationOnce(
      () => new Promise((resolve) => (finishFirst = () => resolve(undefined))),
    );
    const first = service.checkForUpdates();
    await vi.waitFor(() => expect(updater.checkForUpdates).toHaveBeenCalledTimes(1));
    service.setUpdateChannel("beta");
    expect(updater.setFeedURL).not.toHaveBeenCalled();
    finishFirst();
    await first;
    await vi.waitFor(() => expect(updater.checkForUpdates).toHaveBeenCalledTimes(2));
    expect(updater.setFeedURL).toHaveBeenCalledExactlyOnceWith(downloadFeed("v2.2.14-beta.1"));
  });

  it("does not interrupt a download when the channel changes", async () => {
    const { service, start } = await startUpdater();
    start();
    updater.handlers.get("download-progress")?.({ percent: 40 });
    service.setUpdateChannel("beta");
    await Promise.resolve();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(service.getUpdateState().status).toBe("downloading");
  });

  it("reports a refused GitHub request instead of calling the app up to date", async () => {
    fetchMock.mockImplementation(async () => new Response("{}", { status: 403 }));
    const { service, start } = await startUpdater();
    service.setUpdateChannel("beta");
    start();
    await expect(service.checkForUpdates()).resolves.toMatchObject({ ok: false });
    expect(service.getUpdateState()).toMatchObject({
      status: "error",
      message: "GitHub releases returned 403",
    });
    expect(updater.checkForUpdates).not.toHaveBeenCalled();
  });
});
