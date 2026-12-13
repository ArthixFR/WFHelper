import { beforeEach, describe, expect, it, vi } from "vitest";

const holder = vi.hoisted(() => ({ png: Buffer.alloc(0) }));
const recognizeStatAreaMock = vi.fn();
const lowConfidenceMock = vi.fn((_result: { minConfidence: number }) => false);

vi.mock("../../services/rivenOcrOnnx", () => ({
  rivenOcrOnnxAvailable: () => true,
  recognizeStatArea: (...args: unknown[]) => recognizeStatAreaMock(...args),
  hasLowConfidenceLine: (result: { minConfidence: number }) => lowConfidenceMock(result),
  LOW_CONFIDENCE_THRESHOLD: 0.8,
}));

vi.mock("../../services/rewardScanDebug", () => ({
  areOcrDebugDumpsEnabled: () => false,
}));

vi.mock("../../ipc/overlay/rivenScanImage", () => {
  const crop = () => ({
    getSize: () => ({ width: 64, height: 48 }),
    toPNG: () => holder.png,
  });
  return {
    cropRivenStatImage: () => ({ cardCrop: crop(), statCrop: crop() }),
    cropRivenStatAreaFallback: () => null,
    statCropUpscaleFactor: (height: number) => Math.min(3, Math.max(1, Math.ceil(320 / height))),
  };
});

import {
  hasGarbledLeadLine,
  isIncompleteRivenRead,
  mergeOverlappingReads,
  recognizeRivenCardStats,
  reconcileCurseSigns,
} from "../../ipc/overlay/rivenScanOcr";
import { setGameLocale } from "../../services/gameLocale";

describe("recognizeRivenCardStats", () => {
  // A test that pins its own confidence rule or queues reads with Once must not
  // decide what the next one sees. mockReset puts the vi.fn factory impl back.
  beforeEach(() => {
    recognizeStatAreaMock.mockReset();
    lowConfidenceMock.mockReset();
  });

  it("refuses a read that recovered fewer than two stats", async () => {
    const sharp = (await import("sharp")).default;
    holder.png = await sharp({
      create: { width: 64, height: 48, channels: 3, background: { r: 10, g: 10, b: 18 } },
    })
      .png()
      .toBuffer();

    // A degraded frame that only ever yields one stat line.
    recognizeStatAreaMock.mockResolvedValue({
      lines: [{ text: "-66.2% Weapon Recoil", confidence: 0.9 }],
      text: "-66.2% Weapon Recoil",
      minConfidence: 0.9,
      yoloBoxCount: 3,
    });

    const result = await recognizeRivenCardStats(
      {} as never,
      { x: 0, y: 0, width: 1, height: 1 },
      { generation: 1, isStale: () => false, label: "test" },
    );

    expect(result.stats).toEqual([]);
    expect(result.lowConfidence).toBe(true);
  });

  // Live read, French Cedo card at 90%: the stat band cut the first stat line
  // ("+101,2% de Chances de") into a sign-less fragment that passed as a title.
  it("retries the wider crop when the first line is a garbled fragment", async () => {
    const sharp = (await import("sharp")).default;
    holder.png = await sharp({
      create: { width: 64, height: 48, channels: 3, background: { r: 10, g: 10, b: 18 } },
    })
      .png()
      .toBuffer();
    setGameLocale("fr");
    const read = (lines: Array<[string, number]>) => ({
      lines: lines.map(([text, confidence]) => ({ text, confidence })),
      text: lines.map(([text]) => text).join("\n"),
      minConfidence: Math.min(...lines.map(([, confidence]) => confidence)),
      yoloBoxCount: lines.length,
    });
    const tail: Array<[string, number]> = [
      ["+106% de Durée de", 0.964],
      ["Statut", 0.948],
      ["-101,1% de Recul de", 0.955],
      ["I'Arme", 0.852],
      ["-85,1% de Cadence de Tir", 0.91],
      ["(x2 pour les Arcs)", 0.951],
    ];
    recognizeStatAreaMock
      .mockResolvedValueOnce(read([["To,Z% ue clalices ue", 0.728], ["Critique", 0.958], ...tail]))
      .mockResolvedValue(
        read([
          ["Cedo Crita-zetides", 0.969],
          ["+101,2% de Chances de", 0.944],
          ["Critiquere", 0.839],
          ...tail,
        ]),
      );

    try {
      const result = await recognizeRivenCardStats(
        {} as never,
        { x: 0, y: 0, width: 1, height: 1 },
        { generation: 1, isStale: () => false, label: "test" },
      );
      expect(recognizeStatAreaMock).toHaveBeenCalledTimes(2);
      expect(result.stats.map((stat) => [stat.name, stat.positive, stat.value])).toEqual([
        ["Critical Chance", true, 101.2],
        ["Status Duration", true, 106],
        ["Weapon Recoil", true, 101.1],
        ["Fire Rate", false, 85.1],
      ]);
    } finally {
      setGameLocale("en");
    }
  });

  it("takes a retry that ties on stat count but reads with more confidence", async () => {
    const sharp = (await import("sharp")).default;
    holder.png = await sharp({
      create: { width: 64, height: 48, channels: 3, background: { r: 10, g: 10, b: 18 } },
    })
      .png()
      .toBuffer();

    lowConfidenceMock.mockImplementation((result) => result.minConfidence < 0.8);
    const read = (minConfidence: number) => ({
      lines: [
        { text: "Skana Acritor", confidence: 0.95 },
        { text: "+104.6% Critical Damage", confidence: minConfidence },
        { text: "+2.3 Range", confidence: minConfidence },
      ],
      text: "Skana Acritor\n+104.6% Critical Damage\n+2.3 Range",
      minConfidence,
      yoloBoxCount: 4,
    });
    recognizeStatAreaMock
      .mockResolvedValueOnce(read(0.714))
      .mockResolvedValueOnce(read(0.87))
      .mockResolvedValue(read(0.87));

    const result = await recognizeRivenCardStats(
      {} as never,
      { x: 0, y: 0, width: 1, height: 1 },
      { generation: 1, isStale: () => false, label: "test" },
    );

    expect(result.lowConfidence).toBe(false);
    expect(result.stats).toHaveLength(2);
  });
});

describe("isIncompleteRivenRead", () => {
  const stat = (name: string, positive: boolean) => ({ name, positive, value: 10 });

  it("accepts the shapes a riven can actually roll", () => {
    expect(isIncompleteRivenRead([stat("Damage", true), stat("Multishot", true)])).toBe(false);
    expect(
      isIncompleteRivenRead([
        stat("Damage", true),
        stat("Multishot", true),
        stat("Critical Chance", false),
      ]),
    ).toBe(false);
  });

  // Field log, 2560x1440 with Legacy menu scale: the retry crop spanned both roll cards.
  it("rejects five stats, which no riven has", () => {
    expect(
      isIncompleteRivenRead([
        { name: "Electricity", positive: true, value: 102 },
        { name: "Attack Speed", positive: true, value: 4.1 },
        { name: "Critical Damage", positive: true, value: 132.1 },
        { name: "Damage to Infested", positive: true, value: 3, multiplier: true },
        { name: "Damage to Corpus", positive: true, value: 1.65, multiplier: true },
      ]),
    ).toBe(true);
  });

  it("rejects a read that kept a curse but lost a buff", () => {
    expect(isIncompleteRivenRead([stat("Damage", true), stat("Zoom", false)])).toBe(true);
    expect(isIncompleteRivenRead([stat("Damage", true)])).toBe(true);
  });

  it("rejects the field repro: one buff plus a faction curse", () => {
    expect(
      isIncompleteRivenRead([
        { name: "Reload Speed", positive: true, value: 72.5 },
        { name: "Damage to Corpus", positive: false, value: 0.75, multiplier: true },
      ]),
    ).toBe(true);
  });

  it("rejects two curses, which no riven rolls", () => {
    expect(
      isIncompleteRivenRead([
        stat("Critical Chance", true),
        stat("Status Duration", false),
        stat("Weapon Recoil", true),
        stat("Fire Rate", false),
      ]),
    ).toBe(true);
  });

  it("leaves an empty read to the empty-scan path", () => {
    expect(isIncompleteRivenRead([])).toBe(false);
  });

  it("rejects two buffs when a third stat-shaped line went unread", () => {
    const twoBuffs = [
      { name: "Damage to Corpus", positive: true, value: 1.36, multiplier: true },
      { name: "Critical Chance for Slide Attack", positive: true, value: 108 },
    ];
    expect(isIncompleteRivenRead(twoBuffs, true)).toBe(true);
    expect(isIncompleteRivenRead(twoBuffs, false)).toBe(false);
  });

  // Field log: "-32.4% Status Char" went unread under three parsed stats.
  it("rejects three stats when a fourth stat line went unread", () => {
    const three = [stat("Damage", true), stat("Multishot", true), stat("Zoom", false)];
    expect(isIncompleteRivenRead(three, true)).toBe(true);
    expect(isIncompleteRivenRead([...three, stat("Toxin", true)], true)).toBe(false);
  });

  // Mid-reveal roll captures lose the title and the top stat line together.
  it("rejects a read below four stats with no title above it", () => {
    const three = [stat("Damage", true), stat("Multishot", true), stat("Zoom", false)];
    expect(isIncompleteRivenRead(three, false, false)).toBe(true);
    expect(isIncompleteRivenRead(three, false, true)).toBe(false);
    expect(isIncompleteRivenRead([...three, stat("Toxin", true)], false, false)).toBe(false);
  });
});

describe("recognizeRivenCardStats completeness gate", () => {
  beforeEach(() => {
    recognizeStatAreaMock.mockReset();
    lowConfidenceMock.mockReset();
    lowConfidenceMock.mockImplementation(() => false);
  });

  it("returns an error instead of a card missing one of its buffs", async () => {
    const read = {
      lines: [
        { text: "+120.5% Damage", confidence: 0.99 },
        { text: "-72.3% Critical Chance", confidence: 0.99 },
      ],
      text: "+120.5% Damage\n-72.3% Critical Chance",
      minConfidence: 0.99,
      yoloBoxCount: 4,
    };
    recognizeStatAreaMock.mockResolvedValue(read);

    const result = await recognizeRivenCardStats(
      {} as never,
      { x: 0, y: 0, width: 1, height: 1 },
      { generation: 1, isStale: () => false, label: "test" },
    );

    expect(result.stats).toEqual([]);
    expect(result.lowConfidence).toBe(true);
  });

  it("keeps a curse-free two-buff card when the crop caught a signed fragment", async () => {
    recognizeStatAreaMock.mockResolvedValue({
      lines: [
        { text: "Skana Acritor", confidence: 0.99 },
        { text: "+104.6% Critical Damage", confidence: 0.99 },
        { text: "+2.3 Range", confidence: 0.99 },
        { text: "+1 5%", confidence: 0.99 },
      ],
      text: "Skana Acritor\n+104.6% Critical Damage\n+2.3 Range\n+1 5%",
      minConfidence: 0.99,
      yoloBoxCount: 5,
    });

    const result = await recognizeRivenCardStats(
      {} as never,
      { x: 0, y: 0, width: 1, height: 1 },
      { generation: 1, isStale: () => false, label: "test" },
    );

    expect(result.stats).toHaveLength(2);
    expect(result.lowConfidence).toBe(false);
  });

  const read = (...lines: string[]) => ({
    lines: lines.map((text) => ({ text, confidence: 0.99 })),
    text: lines.join("\n"),
    minConfidence: 0.99,
    yoloBoxCount: lines.length + 2,
  });
  const recognize = (rollReveal?: boolean) =>
    recognizeRivenCardStats(
      {} as never,
      { x: 0, y: 0, width: 1, height: 1 },
      { generation: 1, isStale: () => false, label: "test", ...(rollReveal && { rollReveal }) },
    );

  // A still card retries a crop of the supplied frame on a missed title but must not
  // fail on it: the caller skips a recapture of a still card as the same frame.
  it("needs the title only on a roll capture, which can land mid-reveal", async () => {
    recognizeStatAreaMock.mockResolvedValue(
      read("+104.6% Critical Damage", "+2.3 Range", "-20.1% Zoom"),
    );

    expect((await recognize()).stats).toHaveLength(3);
    const roll = await recognize(true);
    expect(roll.stats).toEqual([]);
    expect(roll.lowConfidence).toBe(true);
  });

  it("lets a retry complete a roll read that only lacked its title", async () => {
    recognizeStatAreaMock
      .mockResolvedValueOnce(read("+104.6% Critical Damage", "+2.3 Range", "-20.1% Zoom"))
      .mockResolvedValueOnce(
        read("Skana Acritor", "+104.6% Critical Damage", "+2.3 Range", "-20.1% Zoom"),
      );

    expect((await recognize(true)).stats).toHaveLength(3);
  });

  it("lets a clean four-stat retry replace a read over both roll cards", async () => {
    const title = "Skana Acritor";
    const four = ["+104.6% Critical Damage", "+2.3 Range", "+50.2% Multishot", "-20.1% Zoom"];
    recognizeStatAreaMock
      .mockResolvedValueOnce(read(title, ...four, "+102% Electricity"))
      .mockResolvedValueOnce(read(title, ...four));

    const result = await recognize();
    expect(result.stats).toHaveLength(4);
    expect(result.lowConfidence).toBe(false);
  });

  // Chat-card Angstrum at native scale: the curse went unsigned and so unflagged.
  it("keeps the error when the retry silently lost the line the first read flagged", async () => {
    const title = "Angstrum Sati-";
    const buffs = ["+159% Multishot", "+276.2% Damage", "+93.2% Fire Rate"];
    recognizeStatAreaMock
      .mockResolvedValueOnce(read(title, ...buffs, "-90.9% Pjrcteee Sp"))
      .mockResolvedValueOnce(read(title, ...buffs, "90% Projectleee"));

    const lost = await recognize();
    expect(lost.stats).toEqual([]);
    expect(lost.lowConfidence).toBe(true);

    recognizeStatAreaMock
      .mockResolvedValueOnce(read(title, ...buffs, "-90.9% Pjrcteee Sp"))
      .mockResolvedValueOnce(read(title, ...buffs, "-90.9% Projectile Speed"));
    expect((await recognize()).stats).toHaveLength(4);
  });

  // Live roll of a French Sancti Magistar card, four stats on three lines each:
  // the band lost the top stat and the text-bounds retry the bottom curse.
  it("joins a band read that lost the top stat with a retry that lost the bottom one", async () => {
    setGameLocale("fr");
    recognizeStatAreaMock
      .mockResolvedValueOnce(
        read(
          "Additionnels",
          "+214,6% de Chances de",
          "Critique (x2 pour les",
          "Attaques Lourdes)",
          "+126,5% de Chances de",
          "Critique pour I'Attaque",
          "Glissée",
          "-67,7% d'Efficacité des",
          "Attaques Lourdes",
        ),
      )
      .mockResolvedValueOnce(
        read(
          "Magistar Laci-",
          "critanent",
          "+72,1% de Chances de",
          "Points de Combo",
          "Additionnels",
          "+214,6% de Chances de",
          "Critique (x2 pour les",
          "Attaques Lourdes)",
          "+126,5% de Chances de",
          "Critique pour l'Attacue.",
        ),
      );

    try {
      const result = await recognize(true);
      expect(result.lowConfidence).toBe(false);
      expect(result.stats.map((stat) => [stat.name, stat.positive, stat.value])).toEqual([
        ["Additional Combo Count Chance", true, 72.1],
        ["Critical Chance", true, 214.6],
        ["Critical Chance for Slide Attack", true, 126.5],
        ["Heavy Attack Efficiency", false, 67.7],
      ]);
    } finally {
      setGameLocale("en");
    }
  });

  it("retries two buffs when the unread line carried a stat name too", async () => {
    recognizeStatAreaMock.mockResolvedValue({
      lines: [
        { text: "+104.6% Critical Damage", confidence: 0.99 },
        { text: "+2.3 Range", confidence: 0.99 },
        { text: "x1.36 Dmagt Grneea", confidence: 0.99 },
      ],
      text: "+104.6% Critical Damage\n+2.3 Range\nx1.36 Dmagt Grneea",
      minConfidence: 0.99,
      yoloBoxCount: 6,
    });

    const result = await recognizeRivenCardStats(
      {} as never,
      { x: 0, y: 0, width: 1, height: 1 },
      { generation: 1, isStale: () => false, label: "test" },
    );

    expect(result.stats).toEqual([]);
    expect(result.lowConfidence).toBe(true);
  });
});

describe("mergeOverlappingReads", () => {
  const stat = (name: string, value: number, positive = true) => ({ name, value, positive });
  const combo = stat("Additional Combo Count Chance", 72.1);
  const crit = stat("Critical Chance", 214.6);
  const slide = stat("Critical Chance for Slide Attack", 126.5);
  const curse = stat("Heavy Attack Efficiency", 67.7, false);

  it("joins two ends of a card on the stats both read, in either order", () => {
    const whole = [combo, crit, slide, curse];
    expect(mergeOverlappingReads([crit, slide, curse], [combo, crit, slide])).toEqual(whole);
    expect(mergeOverlappingReads([combo, crit, slide], [crit, slide, curse])).toEqual(whole);
  });

  it("leaves reads that add nothing to each other or disagree on a value", () => {
    expect(mergeOverlappingReads([combo, crit, slide], [combo, crit, slide])).toBeNull();
    expect(mergeOverlappingReads([combo, crit], [crit])).toBeNull();
    expect(
      mergeOverlappingReads([combo, crit], [stat("Critical Chance", 214.7), slide]),
    ).toBeNull();
  });

  it("refuses a join no riven could roll", () => {
    // Five stats.
    expect(
      mergeOverlappingReads(
        [stat("Damage", 100), combo, crit],
        [combo, crit, slide, stat("Multishot", 90)],
      ),
    ).toBeNull();
    // Two curses.
    expect(mergeOverlappingReads([stat("Zoom", 30, false), crit], [crit, curse])).toBeNull();
  });
});

describe("reconcileCurseSigns", () => {
  const read = (name: string, value: number, positive: boolean) => ({ name, value, positive });

  // Field read, French Cedo card: the retry crop read "+106%" as "-106%".
  it("takes a buff another attempt read at the same value", () => {
    const earlier = new Map([["Status Duration|106", read("Status Duration", 106, true)]]);
    const stats = [
      read("Critical Chance", 101.2, true),
      read("Status Duration", 106, false),
      read("Fire Rate", 85.1, false),
    ];
    expect(reconcileCurseSigns(stats, earlier).map((stat) => stat.positive)).toEqual([
      true,
      true,
      false,
    ]);
  });

  it("leaves a single curse alone whatever other attempts read", () => {
    const earlier = new Map([["Fire Rate|85.1", read("Fire Rate", 85.1, true)]]);
    const stats = [read("Critical Chance", 101.2, true), read("Fire Rate", 85.1, false)];
    expect(reconcileCurseSigns(stats, earlier)).toBe(stats);
  });

  it("flips nothing no other attempt read as a buff", () => {
    const stats = [read("Damage", 90, true), read("Zoom", 40, false), read("Toxin", 60, false)];
    expect(reconcileCurseSigns(stats, new Map())).toEqual(stats);
  });
});

describe("hasGarbledLeadLine", () => {
  const lines = (...entries: Array<[string, number]>) =>
    entries.map(([text, confidence]) => ({ text, confidence }));

  it("flags a low-confidence first line that opens no stat", () => {
    expect(hasGarbledLeadLine(lines(["To,Z% ue clalices ue", 0.728], ["Critique", 0.96]))).toBe(
      true,
    );
  });

  it("leaves a clean title or a stat line alone", () => {
    expect(hasGarbledLeadLine(lines(["Cedo Crita-zetides", 0.969]))).toBe(false);
    expect(hasGarbledLeadLine(lines(["+101,2% de Chances de", 0.7]))).toBe(false);
    expect(hasGarbledLeadLine([])).toBe(false);
  });
});
