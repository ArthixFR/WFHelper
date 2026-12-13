import { EventEmitter } from "node:events";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { spawnMock } = vi.hoisted(() => ({ spawnMock: vi.fn() }));

vi.mock("node:child_process", () => ({ spawn: spawnMock }));

async function load() {
  vi.resetModules();
  const ocr = await import("../../services/ocrServer");
  // Same module registry as the server just imported, so this is its locale.
  const locale = await import("../../services/gameLocale");
  return { ocr, locale };
}

const realPlatform = process.platform;

function setPlatform(platform: string): void {
  Object.defineProperty(process, "platform", { value: platform, configurable: true });
}

describe("game locale to Windows OCR language", () => {
  it("leaves English to the engine default and names every other locale", async () => {
    const { locale } = await load();
    expect(locale.getOcrLanguageTag()).toBeNull();
    locale.setGameLocale("fr");
    expect(locale.getOcrLanguageTag()).toBe("fr-FR");
    locale.setGameLocale("tc");
    expect(locale.getOcrLanguageTag()).toBe("zh-Hant-TW");
  });

  it("tells listeners about a change once", async () => {
    const { locale } = await load();
    const seen: string[] = [];
    const stop = locale.onGameLocaleChange((code) => seen.push(code));
    locale.setGameLocale("fr");
    locale.setGameLocale("fr");
    locale.setGameLocale("en");
    stop();
    locale.setGameLocale("de");
    expect(seen).toEqual(["fr", "en"]);
  });
});

describe("native OCR language", () => {
  it("reads with the game language's recognizer", async () => {
    const { ocr, locale } = await load();
    const langs: Array<string[] | null | undefined> = [];
    ocr.setNativeRecognizeForTest(async (_input, _accuracy, preferred) => {
      langs.push(preferred);
      return { text: "ok", confidence: 1 };
    });

    await ocr.nativeOcrFile("scan.png");
    locale.setGameLocale("fr");
    await ocr.nativeOcrFile("scan.png");

    expect(langs).toEqual([null, ["fr-FR"]]);
  });

  it("falls back to English without the pack, then stops asking for it", async () => {
    const { ocr, locale } = await load();
    locale.setGameLocale("de");
    const langs: Array<string[] | null | undefined> = [];
    ocr.setNativeRecognizeForTest(async (_input, _accuracy, preferred) => {
      langs.push(preferred);
      if (preferred) throw new Error("Windows error (0x00000000)");
      return { text: "english read", confidence: 1 };
    });

    await expect(ocr.nativeOcrFile("scan.png")).resolves.toBe("english read");
    await expect(ocr.nativeOcrFile("scan.png")).resolves.toBe("english read");

    expect(langs).toEqual([["de-DE"], null, null]);
  });

  it("still fails a read the English engine cannot do either", async () => {
    const { ocr, locale } = await load();
    locale.setGameLocale("fr");
    ocr.setNativeRecognizeForTest(async () => {
      throw new Error("bad image");
    });

    await expect(ocr.nativeOcrFile("scan.png")).rejects.toThrow(/bad image/);
  });
});

describe("OCR server language", () => {
  beforeEach(() => {
    spawnMock.mockReset();
    setPlatform("win32");
  });

  afterEach(() => {
    setPlatform(realPlatform);
  });

  it("names the game language on each request", async () => {
    const { ocr, locale } = await load();
    const requests: Array<Record<string, unknown>> = [];
    spawnMock.mockImplementation(() => {
      const proc = new EventEmitter() as EventEmitter & Record<string, unknown>;
      const stdout = Object.assign(new EventEmitter(), { setEncoding: () => {} });
      proc.stdout = stdout;
      proc.stderr = new EventEmitter();
      proc.killed = false;
      proc.kill = () => {};
      proc.stdin = {
        write: (chunk: string) => {
          const request = JSON.parse(chunk) as Record<string, unknown>;
          requests.push(request);
          queueMicrotask(() =>
            stdout.emit(
              "data",
              `${JSON.stringify({ id: request.id, ok: true, result: { text: "", lines: [] } })}\n`,
            ),
          );
        },
      };
      queueMicrotask(() => stdout.emit("data", "===OCR_SERVER_READY===\n"));
      return proc;
    });

    await ocr.ocrServer.runOCRStructured({ imageBase64: "eA==" }, 2000);
    locale.setGameLocale("fr");
    await ocr.ocrServer.runOCRStructured({ imageBase64: "eA==" }, 2000);

    expect(requests.map((request) => request.lang)).toEqual([undefined, "fr-FR"]);
    ocr.ocrServer.dispose();
  });
});
