import { describe, expect, it } from 'vitest';
import {
  budgetRefusal, budgetSummary, budgetWarning, countFrames, estimateDisk,
  frameBytesFromMesh, frameBytesFromRun, mergePeakResources,
} from '../app/main/services/workflows/runBudgets';
import { parseWindowsProcessTree } from '../app/main/services/workflows/runOutputCore';

const state = (problem: Record<string, unknown>, output: Record<string, unknown> = { controlType: 'step', interval: 1 }) =>
  ({ problemtypeId: 'structural', values: { problem }, output });

describe('countFrames', () => {
  it('counts step-controlled frames', () => {
    const plan = countFrames(state({ solverType: 'dynamic', startTime: 0, endTime: 1, timeStep: 0.1 }, { controlType: 'step', interval: 2 }));
    expect(plan).toMatchObject({ frames: 5 });
  });
  it('counts time-controlled frames', () => {
    expect(countFrames(state({ solverType: 'dynamic', endTime: 10, timeStep: 0.1 }, { controlType: 'time', interval: 2 }))).toMatchObject({ frames: 5 });
  });
  it('writes one frame for a static case', () => {
    expect(countFrames(state({ solverType: 'static', endTime: 1, timeStep: 0.125 }))).toMatchObject({ frames: 1 });
  });
  it('is unavailable without a positive time step', () => {
    expect(countFrames(state({ solverType: 'dynamic', endTime: 1 }))).toHaveProperty('unavailable');
    expect(countFrames(null)).toHaveProperty('unavailable');
  });
  it('sums multi-stage cases', () => {
    const multi = { ...state({ solverType: 'dynamic', timeStep: 0.5 }), stages: [{ startTime: 0, endTime: 1 }, { startTime: 1, endTime: 3 }] };
    expect(countFrames(multi)).toMatchObject({ frames: 6 });
  });
});

describe('estimateDisk', () => {
  const frames = { frames: 10, controlNote: 'ten' };
  it('refuses above nine tenths and warns above half', () => {
    const big = estimateDisk(frames, frameBytesFromMesh(95), 1000);
    expect(big.available && budgetRefusal(big)).toMatch(/nine tenths/);
    const mid = estimateDisk(frames, frameBytesFromMesh(60), 1000);
    expect(mid.available && budgetRefusal(mid)).toBeUndefined();
    expect(mid.available && budgetWarning(mid)).toMatch(/half/);
    const small = estimateDisk(frames, frameBytesFromMesh(10), 1000);
    expect(small.available && budgetWarning(small)).toBeUndefined();
  });
  it('states every unavailability', () => {
    expect(estimateDisk(frames, undefined, 1000)).toMatchObject({ available: false });
    expect(estimateDisk(frames, frameBytesFromMesh(1), undefined)).toMatchObject({ available: false });
    expect(estimateDisk({ unavailable: 'no step' }, frameBytesFromMesh(1), 1)).toEqual({ available: false, reason: 'no step' });
    expect(budgetSummary({ available: false, reason: 'x' })).toMatch(/unavailable: x/);
  });
  it('measures from a previous run', () => {
    expect(frameBytesFromRun(1000, 10)).toMatchObject({ bytesPerFrame: 100, basis: 'previous-run' });
    expect(frameBytesFromRun(0, 10)).toBeUndefined();
  });
});

describe('peak memory', () => {
  it('merges onto an existing block or a frozen thread count, never inventing one', () => {
    expect(mergePeakResources({ requestedThreads: 2, effectiveThreads: 2 }, 100.4, undefined)).toEqual({ requestedThreads: 2, effectiveThreads: 2, peakRssBytes: 100 });
    expect(mergePeakResources(undefined, 5, 4)).toEqual({ requestedThreads: 4, peakRssBytes: 5 });
    expect(mergePeakResources(undefined, 5, undefined)).toBeUndefined();
    expect(mergePeakResources(undefined, -1, 4)).toBeUndefined();
  });
  it('parses the Windows tree and refuses a reused PID', () => {
    const start = 1_700_000_000_000;
    const json = JSON.stringify([
      { ProcessId: 10, ParentProcessId: 1, WorkingSetSize: 1000, KernelModeTime: 1e7, UserModeTime: 1e7, CreationDate: `/Date(${start})/` },
      { ProcessId: 11, ParentProcessId: 10, WorkingSetSize: 500, KernelModeTime: 0, UserModeTime: 0, CreationDate: `/Date(${start + 10})/` },
    ]);
    expect(parseWindowsProcessTree(json, 10, start)).toMatchObject({ processCount: 2, rssBytes: 1500, cpuSeconds: 2 });
    expect(parseWindowsProcessTree(json, 10, start - 600_000)).toBeUndefined();
    expect(parseWindowsProcessTree(json, 10, undefined)).toBeUndefined();
  });
});
