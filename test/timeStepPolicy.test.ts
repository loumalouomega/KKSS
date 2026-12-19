import { describe, expect, it } from "vitest";
import {
  planTimeSteps,
  timeStepPolicyTool,
  type TimeStepPolicyOptions,
} from "../app/main/services/workflows/timeStepPolicy";

describe("time-step selection and cutback policy", () => {
  it("lands exactly on a short load pulse between output times and names the selecting constraint", () => {
    const report = planTimeSteps({
      startTime: 0, endTime: 0.2, initialTimeStep: 0.05,
      outputTimes: [0.1, 0.2],
      discontinuities: [{ time: 0.03, label: "pulse on" }, { time: 0.04, label: "pulse off" }],
    });
    expect(report.status).toBe("completed");
    const landedTimes = report.acceptedSteps.map(step => Number(step.toTime.toPrecision(12)));
    expect(landedTimes).toEqual(expect.arrayContaining([0.03, 0.04, 0.1, 0.2]));
    expect(landedTimes.indexOf(0.03)).toBe(0);
    expect(landedTimes[1]).toBe(0.04);
    const first = report.acceptedSteps[0];
    expect(first.selectedBy).toMatchObject({ name: "load-discontinuity", kind: "accuracy", value: expect.closeTo(0.03, 12) });
    expect(first.tiedConstraints).toContain("load-discontinuity");
    const pulseOff = report.acceptedSteps[1];
    expect(pulseOff.selectedBy).toMatchObject({ name: "load-discontinuity", kind: "accuracy" });
    const output = report.acceptedSteps.find(step => Math.abs(step.toTime - 0.1) < 1e-12)!;
    expect(output.selectedBy.name).toBe("output-event");
    expect(output.fromTime).toBeLessThan(0.1);
    expect(output.toTime).toBeCloseTo(0.1, 12);
    expect(output.dt).toBeCloseTo(output.toTime - output.fromTime, 12);
    expect(report.discontinuities).toEqual([
      { time: 0.03, label: "pulse on", hit: true },
      { time: 0.04, label: "pulse off", hit: true },
    ]);
    expect(report.outputTimes).toEqual([{ time: 0.1, reached: true }, { time: 0.2, reached: true }]);
    const firstAttempt = report.attempts[0];
    expect(firstAttempt.constraints.map(constraint => constraint.name)).toEqual(
      expect.arrayContaining(["load-discontinuity", "step-size", "end-time"]),
    );
    expect(firstAttempt.constraints.filter(constraint => constraint.selected)).toHaveLength(1);
    expect(firstAttempt.constraints.find(constraint => constraint.name === "step-size")).toMatchObject({ kind: "accuracy", selected: false });
    expect(report.formula).toMatch(/minimum of active candidates/);
    expect(report.assumptions.join(" ")).toMatch(/landed on exactly/);
  });

  it("distinguishes a Courant stability limit from a temporal-accuracy maximum", () => {
    const stability = planTimeSteps({
      startTime: 0, endTime: 1, initialTimeStep: 0.5, maxTimeStep: 0.5,
      accuracyTimeStep: 0.1,
      cfl: { waveSpeed: 100, elementSize: 1, maxCourant: 0.5 },
    });
    const first = stability.acceptedSteps[0];
    expect(stability.settings.cflTimeStep).toBeCloseTo(0.005, 12);
    expect(first.selectedBy).toMatchObject({ name: "cfl-stability", kind: "stability", value: expect.closeTo(0.005, 12) });
    expect(stability.attempts[0].constraints.find(constraint => constraint.name === "accuracy-max")).toMatchObject({ kind: "accuracy", value: 0.1, selected: false });
    expect(stability.attempts[0].constraints.find(constraint => constraint.name === "step-size")).toMatchObject({ kind: "accuracy", selected: false });
    expect(first.dt).toBeCloseTo(0.005, 12);
    expect(stability.acceptedSteps).toHaveLength(200);
    expect(stability.acceptedSteps.at(-1)!.toTime).toBeCloseTo(1, 12);

    const accuracy = planTimeSteps({
      startTime: 0, endTime: 0.25, initialTimeStep: 0.2, accuracyTimeStep: 0.1, maxTimeStep: 0.2,
    });
    const accFirst = accuracy.acceptedSteps[0];
    expect(accFirst.selectedBy).toMatchObject({ name: "accuracy-max", kind: "accuracy" });
    expect(accuracy.attempts[0].constraints.find(constraint => constraint.name === "max-step")).toMatchObject({ kind: "bound", selected: false });
  });

  it("rolls back a rejected step to the last accepted state and applies a nonlinear iteration cap", () => {
    const initialState = { displacement: [0, 0] };
    const report = planTimeSteps({
      startTime: 0, endTime: 0.25, initialTimeStep: 0.1,
      nonlinear: { targetIterations: 4 },
      feedback: [
        { accepted: true, iterations: 3, state: { displacement: [0.1, 0] } },
        { accepted: false, iterations: 12, state: { displacement: [9, 9] } },
        { accepted: true, iterations: 2, state: { displacement: [0.15, 0] } },
        { accepted: true, iterations: 7, state: { displacement: [0.2, 0] } },
        { accepted: true, iterations: 2, state: { displacement: [0.225, 0] } },
        { accepted: true, iterations: 2, state: { displacement: [0.25, 0] } },
      ],
    });
    expect(report.status).toBe("completed");
    const accepted = report.attempts.filter(attempt => attempt.outcome === "accepted");
    const rejected = report.attempts.filter(attempt => attempt.outcome === "rejected");
    expect(rejected).toHaveLength(1);
    expect(rejected[0]).toMatchObject({
      fromTime: 0.1, proposedDt: 0.1, outcome: "rejected", iterations: 12,
      rolledBack: true, rollbackTo: { time: 0.1, state: { displacement: [0.1, 0] } },
    });
    expect(rejected[0].nextDt).toBeCloseTo(0.05, 12);
    expect(rejected[0].state).toBeNull();
    expect(accepted[0]).toMatchObject({
      outcome: "accepted", state: { displacement: [0.1, 0] }, nextDt: 0.1,
      nonlinearCutbackApplied: false,
    });
    // After rejection cut to 0.05, accepted; the 7-iteration step at 0.2 caps the next proposal to 0.025.
    expect(accepted[1]).toMatchObject({ fromTime: 0.1, proposedDt: 0.05, toTime: 0.15, nextDt: 0.05 });
    expect(accepted[1].state).toEqual({ displacement: [0.15, 0] });
    expect(accepted[2]).toMatchObject({ fromTime: 0.15, toTime: 0.2, proposedDt: 0.05, nonlinearCutbackApplied: true, nextDt: 0.025 });
    expect(accepted[3]).toMatchObject({ fromTime: 0.2, toTime: 0.225 });
    expect(accepted[4]).toMatchObject({ fromTime: 0.225, toTime: 0.25 });
    expect(report.lastAccepted.time).toBeCloseTo(0.25, 12);
    expect(report.lastAccepted.state).toEqual({ displacement: [0.25, 0] });
    expect(report.assumptions.join(" ")).toMatch(/rollbackTo/);
    expect(report.exclusions.join(" ")).toMatch(/No time integrator/);
  });

  it("caps the next step after an accepted step exceeding the nonlinear target", () => {
    const report = planTimeSteps({
      startTime: 0, endTime: 0.5, initialTimeStep: 0.1, maxTimeStep: 0.5,
      growthFactor: 2,
      nonlinear: { targetIterations: 4 },
      feedback: [
        { accepted: true, iterations: 7 },
        { accepted: true, iterations: 2 },
      ],
    });
    // Stop while awaiting third feedback since only two supplied.
    expect(report.status).toBe("awaiting-feedback");
    const first = report.acceptedSteps[0];
    expect(first.nonlinearCutbackApplied).toBe(true);
    expect(first.nextDt).toBeCloseTo(0.05, 12);
    expect(report.attempts[0].selectedBy.name).toBe("step-size");
    expect(report.acceptedSteps[1].fromTime).toBeCloseTo(0.1, 12);
    expect(report.acceptedSteps[1].dt).toBeCloseTo(0.05, 12);
    expect(report.acceptedSteps[1].nextDt).toBeCloseTo(0.1, 12);
    const pending = report.attempts.at(-1)!;
    expect(pending).toMatchObject({ outcome: "pending", fromTime: 0.15, proposedDt: 0.1, toTime: 0.25 });
    expect(report.findings.join(" ")).toMatch(/Awaiting solver feedback/);
    expect(report.findings.join(" ")).toMatch(/used 7 nonlinear iterations/);
    expect(report.lastAccepted.time).toBeCloseTo(0.15, 12);
  });

  it("stops at the retry limit and preserves the last accepted state", () => {
    const report = planTimeSteps({
      startTime: 0, endTime: 1, initialTimeStep: 0.1,
      retryLimit: 3, cutbackFactor: 0.5,
      initialState: { accepted: 0 },
      feedback: [
        { accepted: true, iterations: 1, state: { accepted: 1 } },
        { accepted: false, state: { accepted: 999 } },
        { accepted: false, state: { accepted: 998 } },
        { accepted: false, state: { accepted: 997 } },
        { accepted: true, state: { accepted: 2 } },
      ],
    });
    expect(report.status).toBe("stopped-retry-limit");
    expect(report.statusReason).toMatch(/Retry limit 3 reached/);
    expect(report.acceptedSteps).toHaveLength(1);
    expect(report.lastAccepted).toEqual({ time: 0.1, state: { accepted: 1 }, acceptedStepCount: 1 });
    const rejected = report.attempts.filter(attempt => attempt.outcome === "rejected");
    expect(rejected.map(attempt => attempt.proposedDt)).toEqual([0.1, 0.05, 0.025]);
    expect(rejected.every(attempt => attempt.rolledBack && attempt.rollbackTo?.time === 0.1)).toBe(true);
    expect(rejected.every(attempt => attempt.rollbackTo?.state && (attempt.rollbackTo.state as { accepted: number }).accepted === 1)).toBe(true);
    expect(report.findings.join(" ")).toMatch(/Retry limit/);
  });

  it("stops below minTimeStep and with a maxAttempts cap while keeping the last accepted state", () => {
    const minStop = planTimeSteps({
      startTime: 0, endTime: 1, initialTimeStep: 0.1, minTimeStep: 0.08,
      cutbackFactor: 0.5,
      feedback: [{ accepted: false }],
    });
    expect(minStop.status).toBe("stopped-min-time-step");
    expect(minStop.lastAccepted).toMatchObject({ time: 0, state: null, acceptedStepCount: 0 });
    expect(minStop.attempts.at(-1)).toMatchObject({ outcome: "pending", proposedDt: 0.05, fromTime: 0 });
    expect(minStop.statusReason).toMatch(/minTimeStep 0.08/);

    const capStop = planTimeSteps({
      startTime: 0, endTime: 1, initialTimeStep: 0.1, maxAttempts: 3, growthFactor: 1,
    });
    expect(capStop.status).toBe("max-attempts");
    expect(capStop.acceptedSteps).toHaveLength(3);
    expect(capStop.lastAccepted.time).toBeCloseTo(0.3, 12);
    expect(capStop.statusReason).toMatch(/maxAttempts limit \(3\)/);
  });

  it("validates arguments and exposes the read-class tool", async () => {
    expect(() => planTimeSteps(null as never)).toThrow(/must be an object/);
    expect(() => planTimeSteps({ endTime: 0, initialTimeStep: 0.1 })).toThrow(/endTime/);
    expect(() => planTimeSteps({ endTime: 1, startTime: 1, initialTimeStep: 0.1 })).toThrow(/greater than startTime/);
    expect(() => planTimeSteps({ endTime: 1, initialTimeStep: 0 })).toThrow(/initialTimeStep/);
    expect(() => planTimeSteps({ endTime: 1, initialTimeStep: 0.1, minTimeStep: 0 })).toThrow(/minTimeStep/);
    expect(() => planTimeSteps({ endTime: 1, initialTimeStep: 0.1, minTimeStep: 0.2, maxTimeStep: 0.1 })).toThrow(/must not be less/);
    expect(() => planTimeSteps({ endTime: 1, initialTimeStep: 0.1, cutbackFactor: 1 })).toThrow(/cutbackFactor/);
    expect(() => planTimeSteps({ endTime: 1, initialTimeStep: 0.1, growthFactor: 0.5 })).toThrow(/growthFactor/);
    expect(() => planTimeSteps({ endTime: 1, initialTimeStep: 0.1, retryLimit: 0 })).toThrow(/retryLimit/);
    expect(() => planTimeSteps({ endTime: 1, initialTimeStep: 0.1, outputTimes: [0, 1.5] })).toThrow(/outputTimes/);
    expect(() => planTimeSteps({ endTime: 1, initialTimeStep: 0.1, outputTimes: [0.5, 0.5] })).toThrow(/repeats/);
    expect(() => planTimeSteps({ endTime: 1, initialTimeStep: 0.1, discontinuities: [{ time: 0 }] })).toThrow(/discontinuities/);
    expect(() => planTimeSteps({ endTime: 1, initialTimeStep: 0.1, cfl: { waveSpeed: 0, elementSize: 1, maxCourant: 0.5 } })).toThrow(/waveSpeed/);
    expect(() => planTimeSteps({ endTime: 1, initialTimeStep: 0.1, nonlinear: { targetIterations: 0 } })).toThrow(/targetIterations/);
    expect(() => planTimeSteps({ endTime: 1, initialTimeStep: 0.1, feedback: [{ accepted: "yes" as never }] })).toThrow(/accepted/);
    expect(() => planTimeSteps({ endTime: 1, initialTimeStep: 0.1, initialState: { value: Number.NaN } })).toThrow(/non-finite/);

    const options: TimeStepPolicyOptions = { endTime: 0.2, initialTimeStep: 0.05, outputTimes: [0.2] };
    const tool = timeStepPolicyTool();
    expect(tool.name).toBe("app__run_time_step_policy");
    const result = await tool.invoke(options as unknown as Record<string, unknown>) as { status: string; acceptedSteps: unknown[] };
    expect(result.status).toBe("completed");
    expect(result.acceptedSteps).toHaveLength(4);
  });
});
