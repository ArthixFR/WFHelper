<script lang="ts">
  import MissionLine from "./MissionLine.svelte";
  import MissionPhases from "./MissionPhases.svelte";
  import MissionRelics from "./MissionRelics.svelte";
  import SharedMark from "../SharedMark.svelte";
  import { formatClock } from "../../lib/arbi/arbiChartData.js";
  import { locale, tr, type MessageKey } from "../../lib/i18n.js";
  import { indexTicks, timeTicks } from "../../lib/lineChart.js";
  import {
    averageWaveSec,
    killsPerMinute,
    missionPhases,
    missionRatePoints,
    missionZones,
    playedSec,
    slowestWave,
    waveKills,
    waveTimeLabel,
  } from "../../lib/missionStats.js";
  import type {
    MissionObjectiveKey,
    MissionRunStats,
    MissionWaveStats,
  } from "../../../config/shared/missionStatsTypes.js";

  interface Props {
    stats: MissionRunStats;
    missionType: string | undefined;
  }

  const { stats, missionType }: Props = $props();

  const OBJECTIVE_KEYS: Record<MissionObjectiveKey, MessageKey> = {
    waves: "missions.stats.objective.waves",
    rounds: "missions.stats.objective.rounds",
    excavators: "missions.stats.objective.excavators",
    rotations: "missions.stats.objective.rotations",
    conduits: "missions.stats.objective.conduits",
    exolizers: "missions.stats.objective.exolizers",
    vaults: "missions.stats.objective.vaults",
    terminals: "missions.stats.objective.terminals",
    districts: "missions.stats.objective.districts",
    levels: "missions.stats.objective.levels",
    legacytes: "missions.stats.objective.legacytes",
    ruptures: "missions.stats.objective.ruptures",
    hacked: "missions.stats.objective.hacked",
    caches: "missions.stats.objective.caches",
    survivors: "missions.stats.objective.survivors",
    zones: "missions.stats.objective.zones",
    safes: "missions.stats.objective.safes",
    hives: "missions.stats.objective.hives",
  };
  const WAVE_KEYS = {
    average: "missions.stats.averageWave",
    slowest: "missions.stats.slowestWave",
    chart: "missions.stats.waveChart",
    detail: "missions.stats.waveDetail",
    detailKills: "missions.stats.waveDetailKills",
  } as const;
  const ROUND_KEYS = {
    average: "missions.stats.averageRound",
    slowest: "missions.stats.slowestRound",
    chart: "missions.stats.roundChart",
    detail: "missions.stats.roundDetail",
    detailKills: "missions.stats.roundDetailKills",
  } as const;

  const ROTATION_KEYS = {
    average: "missions.stats.averageRotation",
    slowest: "missions.stats.slowestRotation",
    chart: "missions.stats.rotationChart",
    detail: "missions.stats.rotationDetail",
    detailKills: "missions.stats.rotationDetailKills",
  } as const;

  const LEVEL_KEYS = {
    average: "missions.stats.averageLevel",
    slowest: "missions.stats.slowestLevel",
    chart: "missions.stats.levelChart",
    detail: "missions.stats.levelDetail",
    detailKills: "missions.stats.levelDetailKills",
  } as const;
  /** What the times are per, by the mission's main objective; a wave otherwise. */
  const TIME_KEYS = {
    rounds: ROUND_KEYS,
    districts: ROUND_KEYS,
    legacytes: ROUND_KEYS,
    rotations: ROTATION_KEYS,
    levels: LEVEL_KEYS,
    waves: WAVE_KEYS,
  };

  const perMinute = $derived(killsPerMinute(stats.kills, playedSec(stats, 0, stats.durationSec)));
  const rates = $derived(missionRatePoints(stats));
  const curve = $derived(stats.curve);
  const curveAverage = $derived(
    curve
      ? (killsPerMinute(
          curve.kills.reduce((sum, kills) => sum + kills, 0),
          playedSec(stats, curve.fromSec, curve.toSec),
        ) ?? 0)
      : 0,
  );
  // The game gives every Onslaught zone the same time, so its kills are what differs.
  const byZone = $derived(stats.objectives[0]?.key === "zones");
  const zones = $derived(byZone ? waveKills(stats.waves) : null);
  const zoneBands = $derived(
    missionZones(stats).map((zone) => ({
      from: zone.fromSec,
      to: zone.toSec,
      name: {
        full: $tr("missions.stats.zone", { index: zone.index }),
        short: String(zone.index),
      },
      value: {
        full: `${rate(zone.perMinute)} ${$tr("missions.stats.kpm")}`,
        short: rate(zone.perMinute),
      },
      strength: zone.share,
      detail: zoneDetail(zone),
    })),
  );
  const timed = $derived(byZone ? [] : stats.waves);
  const averageWave = $derived(averageWaveSec(timed));
  const slowest = $derived(slowestWave(timed));
  const phases = $derived(missionPhases(stats));
  const waveKeys = $derived(timeKeys(stats.objectives[0]?.key));

  const waveCharted = $derived(stats.waves.length > 1 && (zones ?? averageWave) !== null);
  const charts = $derived((rates.length > 1 ? 1 : 0) + (waveCharted ? 1 : 0));

  const tiles = $derived([
    { key: "duration", label: $tr("common.duration"), value: formatClock(stats.durationSec) },
    ...stats.objectives.map((objective) => ({
      key: objective.key,
      label: $tr(OBJECTIVE_KEYS[objective.key]),
      value: objective.count.toLocaleString($locale),
    })),
    ...(stats.kills === null || perMinute === null
      ? []
      : [
          {
            key: "kills",
            label: $tr("profile.kills"),
            value: `≈ ${stats.kills.toLocaleString($locale)}`,
            hint: $tr("missions.stats.killsHint"),
          },
          {
            key: "kpm",
            label: $tr("missions.stats.kpm"),
            value: `≈ ${rate(perMinute)}`,
            hint: $tr("missions.stats.kpmHint"),
          },
        ]),
    ...(averageWave === null
      ? []
      : [
          {
            key: "average-wave",
            label: $tr(waveKeys.average),
            value: waveTimeLabel(averageWave, $locale),
          },
        ]),
    // A single one is its own average.
    ...(slowest === null || timed.length < 2
      ? []
      : [
          {
            key: "slowest-wave",
            label: $tr(waveKeys.slowest, { index: slowest.index }),
            value: waveTimeLabel(slowest.durationSec, $locale),
          },
        ]),
    ...(zones === null || stats.waves.length < 2
      ? []
      : [
          {
            key: "average-zone",
            label: $tr("missions.stats.averageZone"),
            value: `≈ ${rate(zones.average)}`,
          },
          {
            key: "fewest-zone",
            label: $tr("missions.stats.fewestZone", { index: zones.fewest.index }),
            value: `≈ ${zones.fewest.kills.toLocaleString($locale)}`,
          },
        ]),
  ] satisfies { key: string; label: string; value: string; hint?: string }[]);

  function timeKeys(
    key: MissionObjectiveKey | undefined,
  ): (typeof TIME_KEYS)[keyof typeof TIME_KEYS] {
    return key && key in TIME_KEYS ? TIME_KEYS[key as keyof typeof TIME_KEYS] : WAVE_KEYS;
  }

  function zoneDetail(zone: Pick<MissionWaveStats, "index" | "durationSec" | "kills">): string {
    return $tr("missions.stats.zoneDetail", {
      index: zone.index,
      time: waveTimeLabel(zone.durationSec, $locale),
      count: zone.kills ?? 0,
      kpm: rate(killsPerMinute(zone.kills, zone.durationSec) ?? 0),
    });
  }

  function rate(value: number): string {
    return value.toLocaleString($locale, { maximumFractionDigits: value < 10 ? 1 : 0 });
  }
</script>

<section class="flex flex-col gap-3" data-mission-stats>
  <dl class="m-0 grid grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] items-end gap-2">
    {#each tiles as tile, i (i)}
      <div
        class="min-w-0"
        data-mission-stat={tile.key}
        title={"hint" in tile ? tile.hint : undefined}
      >
        <dt
          class="flex items-center gap-1.5 text-[0.68rem] uppercase tracking-[0.06em] text-text-muted"
        >
          {tile.label}
          {#if stats.sharedBy && tile.key === "kills"}
            <SharedMark name={stats.sharedBy} class="-my-1" />
          {/if}
        </dt>
        <dd class="m-0 font-display text-lg tabular-nums text-text-primary">{tile.value}</dd>
      </div>
    {/each}
  </dl>
  {#if stats.kills === null}
    <p class="m-0 text-xs text-text-muted" data-mission-stats-client>
      {$tr("missions.stats.notHost")}
    </p>
  {:else if curve && curve.fromSec > 0 && !stats.sharedBy}
    <p class="m-0 text-xs text-text-muted" data-mission-stats-migrated>
      {$tr("missions.stats.hostSince", { time: formatClock(curve.fromSec) })}
    </p>
  {/if}
  {#if stats.kills !== null && missionType === "MT_RAILJACK"}
    <p class="m-0 text-xs text-text-muted" data-mission-stats-crew>
      {$tr("missions.stats.railjackCrew")}
    </p>
  {/if}
  {#if phases.length > 0}
    <MissionPhases {phases} durationSec={stats.durationSec} />
  {/if}
  {#if charts > 0}
    <div class="grid grid-cols-1 gap-4 {charts > 1 ? 'lg:grid-cols-2' : ''}">
      {#if curve && rates.length > 1}
        <MissionLine
          title={$tr("missions.stats.kpmChart")}
          points={rates.map((span) => ({
            x: (span.fromSec + span.toSec) / 2,
            value: span.perMinute,
            detail: $tr("missions.stats.kpmDetail", {
              from: formatClock(span.fromSec),
              to: formatClock(span.toSec),
              kpm: rate(span.perMinute),
            }),
          }))}
          domain={[curve.fromSec, curve.toSec]}
          ticks={timeTicks(curve.fromSec, curve.toSec, formatClock)}
          bands={zoneBands}
          average={curveAverage}
          averageLabel={$tr("common.avg", { value: rate(curveAverage) })}
        />
      {/if}
      {#if zones && waveCharted}
        <MissionLine
          title={$tr("missions.stats.zoneChart")}
          points={stats.waves.map((wave, i) => ({
            x: i + 1,
            value: wave.kills ?? 0,
            detail: zoneDetail(wave),
          }))}
          ticks={indexTicks(stats.waves.map((wave) => wave.index))}
          average={zones.average}
          averageLabel={$tr("common.avg", { value: rate(zones.average) })}
        />
      {:else if waveCharted && averageWave !== null}
        <MissionLine
          title={$tr(waveKeys.chart)}
          points={stats.waves.map((wave, i) => ({
            x: i + 1,
            value: wave.durationSec,
            detail:
              wave.kills === null
                ? $tr(waveKeys.detail, {
                    index: wave.index,
                    time: waveTimeLabel(wave.durationSec, $locale),
                  })
                : $tr(waveKeys.detailKills, {
                    index: wave.index,
                    time: waveTimeLabel(wave.durationSec, $locale),
                    count: wave.kills,
                  }),
          }))}
          ticks={indexTicks(stats.waves.map((wave) => wave.index))}
          average={averageWave}
          averageLabel={$tr("common.avg", { value: waveTimeLabel(averageWave, $locale) })}
          valueLabel={formatClock}
        />
      {/if}
    </div>
  {/if}
  {#if stats.relics.length > 0}
    <MissionRelics relics={stats.relics} />
  {/if}
</section>
