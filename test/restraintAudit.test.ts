import { describe, expect, it } from "vitest";
import {
  auditRestraints,
  restraintAuditTool,
  type RestraintAuditOptions,
  type RestraintNode,
} from "../app/main/services/workflows/restraintAudit";

function bottomFace(prefix: "a" | "b" = "a"): RestraintNode[] {
  const offset = prefix === "a" ? 0 : 10;
  return [
    { id: `${prefix}1`, x: offset, y: 0, z: 0, region: `${prefix}-base` },
    { id: `${prefix}2`, x: offset + 1, y: 0, z: 0, region: `${prefix}-base` },
    { id: `${prefix}3`, x: offset + 1, y: 1, z: 0, region: `${prefix}-base` },
    { id: `${prefix}4`, x: offset, y: 1, z: 0, region: `${prefix}-base` },
  ];
}

const block: RestraintAuditOptions = {
  nodes: bottomFace(),
  elements: [{ nodes: ["a1", "a2", "a3", "a4"], region: "plate" }],
};

describe("restraint and constraint audit", () => {
  it("leaves horizontal translations and vertical rotation free for a roller-supported base", () => {
    const report = auditRestraints({
      ...block,
      restraints: [{ id: "rollers", region: "a-base", directions: ["z"] }],
    });
    expect(report.components).toHaveLength(1);
    const component = report.components[0];
    expect(component).toMatchObject({
      id: "component-1", nodeCount: 4, elementCount: 1, regions: ["a-base", "plate"],
      rank: 3, nullity: 3, status: "under-constrained", contactUnresolved: false,
      freeDofs: ["Tx", "Ty", "Rz"], constrainedDofs: ["Tz", "Rx", "Ry"],
    });
    expect(component.coupledDofs).toEqual([]);
    expect(component.dofs.Tx).toMatchObject({ status: "free", projection: 1 });
    expect(component.dofs.Tz).toMatchObject({ status: "constrained", projection: 0 });
    expect(component.survivingModes).toHaveLength(3);
    expect(component.constraintIds).toEqual(["rollers"]);
    expect(component.findings.join(" ")).toMatch(/under-constrained/);
    expect(component.findings.join(" ")).toMatch(/regions a-base, plate/);
    expect(component.findings.join(" ")).toMatch(/Tx, Ty, Rz/);
    expect(report.formula).toMatch(/ρ_i × u/);
    expect(report.assumptions.join(" ")).toMatch(/Internal mechanism|internal mechanism/);
    expect(report.exclusions.join(" ")).toMatch(/No stiffness matrix/);
  });

  it("constrains all six rigid modes with three-dimensional clamps", () => {
    const report = auditRestraints({
      ...block,
      restraints: [{ id: "clamp", nodes: ["a1", "a2", "a3"], directions: ["x", "y", "z"] }],
    });
    const component = report.components[0];
    expect(component.rank).toBe(6);
    expect(component.nullity).toBe(0);
    expect(component.status).toBe("fully-constrained");
    expect(component.freeDofs).toEqual([]);
    expect(component.coupledDofs).toEqual([]);
    expect(component.constrainedDofs).toEqual(["Tx", "Ty", "Tz", "Rx", "Ry", "Rz"]);
    expect(component.survivingModes).toEqual([]);
    expect(component.findings.join(" ")).toMatch(/All six|all six rigid-body modes constrained/);
  });

  it("reports a floating disconnected body separately from the fixed component", () => {
    const nodes = [...bottomFace("a"), ...bottomFace("b")];
    const options: RestraintAuditOptions = {
      nodes,
      elements: [
        { nodes: ["a1", "a2", "a3", "a4"], region: "fixed-body" },
        { nodes: ["b1", "b2", "b3", "b4"], region: "floating-body" },
      ],
      restraints: [{ id: "fix-a", region: "a-base", directions: ["x", "y", "z"] }],
    };
    const report = auditRestraints(options);
    expect(report.components).toHaveLength(2);
    const fixed = report.components.find(component => component.id === "component-1")!;
    const floating = report.components.find(component => component.id === "component-2")!;
    expect(fixed.status).toBe("fully-constrained");
    expect(floating).toMatchObject({ status: "unconstrained", rank: 0, nullity: 6 });
    expect(floating.freeDofs).toEqual(["Tx", "Ty", "Tz", "Rx", "Ry", "Rz"]);
    expect(floating.regions).toEqual(["b-base", "floating-body"]);
    expect(floating.findings.join(" ")).toMatch(/floating\/unconstrained/);
    expect(floating.findings.join(" ")).toMatch(/floating-body/);

    const modal = auditRestraints({ ...options, analysisType: "modal" });
    const modalFloating = modal.components.find(component => component.id === "component-2")!;
    expect(modalFloating.status).toBe("unconstrained");
    expect(modalFloating.findings.join(" ")).toMatch(/free-free/);
    expect(modalFloating.findings.join(" ")).toMatch(/expected for a modal analysis/);
    expect(modal.findings.join(" ")).not.toMatch(/floating\/unconstrained/);
  });

  it("detects contradictory prescribed values over intersecting time intervals and folds direction signs", () => {
    const contradictory = auditRestraints({
      ...block,
      restraints: [
        { id: "a", nodes: ["a1"], directions: ["x"], value: 0, timeInterval: { start: 0, end: 1 } },
        { id: "b", nodes: ["a1"], directions: ["x"], value: 0.01, timeInterval: { start: 0.5, end: 2 } },
      ],
    });
    expect(contradictory.contradictions).toHaveLength(1);
    expect(contradictory.contradictions[0]).toMatchObject({
      componentId: "component-1", nodeId: "a1", valueA: 0, valueB: 0.01,
      restraintA: "a", restraintB: "b",
      intervalA: { start: 0, end: 1 }, intervalB: { start: 0.5, end: 2 },
      overlap: { start: 0.5, end: 1 },
    });
    expect(contradictory.components[0].status).toBe("contradictory");
    expect(contradictory.findings.join(" ")).toMatch(/Contradictory prescribed values on node a1/);

    const disjoint = auditRestraints({
      ...block,
      restraints: [
        { id: "a", nodes: ["a1"], directions: ["x"], value: 0, timeInterval: { start: 0, end: 1 } },
        { id: "b", nodes: ["a1"], directions: ["x"], value: 0.01, timeInterval: { start: 1.5, end: 2 } },
      ],
    });
    expect(disjoint.contradictions).toEqual([]);
    expect(disjoint.components[0].status).toBe("under-constrained");

    const oppositeSign = auditRestraints({
      ...block,
      restraints: [
        { id: "pos", nodes: ["a1"], directions: ["x"], value: 0.01 },
        { id: "neg", nodes: ["a1"], directions: [[-1, 0, 0]], value: -0.01 },
      ],
    });
    expect(oppositeSign.contradictions).toEqual([]);

    const oppositeConflict = auditRestraints({
      ...block,
      restraints: [
        { id: "pos", nodes: ["a1"], directions: ["x"], value: 0.01 },
        { id: "neg", nodes: ["a1"], directions: [[-1, 0, 0]], value: 0.02 },
      ],
    });
    expect(oppositeConflict.contradictions).toHaveLength(1);
    expect(oppositeConflict.contradictions[0]).toMatchObject({ valueA: 0.01, valueB: -0.02, direction: [1, 0, 0] });
  });

  it("keeps contact-dependent restraint unresolved and excluded from the rigid-body rank", () => {
    const contactOnly = auditRestraints({
      ...block,
      restraints: [{ id: "contact", kind: "contact", region: "a-base", directions: ["z"] }],
    });
    expect(contactOnly.contactRestraints).toEqual([{
      restraint: "contact", nodeCount: 4, components: ["component-1"], regions: ["a-base"],
      note: "Contact-dependent restraint is unresolved and excluded from rigid-body rank.",
    }]);
    expect(contactOnly.components[0]).toMatchObject({ rank: 0, nullity: 6, status: "unconstrained", contactUnresolved: true });
    expect(contactOnly.findings.join(" ")).toMatch(/Contact-dependent restraint "contact" .* is unresolved/);
    expect(contactOnly.components[0].findings.join(" ")).toMatch(/depends on contact restraint/);

    const mixed = auditRestraints({
      ...block,
      restraints: [
        { id: "clamp", nodes: ["a1", "a2", "a3"], directions: ["x", "y", "z"] },
        { id: "contact", kind: "contact", nodes: ["a4"] },
      ],
    });
    expect(mixed.components[0]).toMatchObject({ rank: 6, nullity: 0, status: "fully-constrained", contactUnresolved: true });
    expect(mixed.components[0].findings.join(" ")).toMatch(/counts only prescribed restraints/);
  });

  it("reports region targets that match no nodes and validates inputs", () => {
    const emptyTarget = auditRestraints({
      ...block,
      restraints: [{ id: "missing-region", region: "nope", directions: ["x"] }],
    });
    expect(emptyTarget.findings.join(" ")).toMatch(/targets region "nope" which matches no nodes/);
    expect(emptyTarget.components[0].rank).toBe(0);

    expect(() => auditRestraints({ ...block, nodes: [...block.nodes!, { id: "a1", x: 0, y: 0, z: 0 }] })).toThrow(/Duplicate node/);
    expect(() => auditRestraints({ ...block, elements: [{ nodes: ["a1", "missing"] }] })).toThrow(/unknown node/);
    expect(() => auditRestraints({ ...block, restraints: [{ nodes: ["a1"], region: "a-base", directions: ["x"] }] })).toThrow(/exactly one of nodes or region/);
    expect(() => auditRestraints({ ...block, restraints: [{ nodes: ["a1"] }] })).toThrow(/directions/);
    expect(() => auditRestraints({ ...block, restraints: [{ nodes: ["a1"], directions: [[0, 0, 0]] }] })).toThrow(/non-zero/);
    expect(() => auditRestraints({
      ...block,
      restraints: [{ nodes: ["a1"], directions: ["x"], timeInterval: { start: 2, end: 1 } }],
    })).toThrow(/must not exceed end/);
    expect(() => auditRestraints({
      ...block,
      restraints: [
        { id: "same", nodes: ["a1"], directions: ["x"] },
        { id: "same", nodes: ["a2"], directions: ["x"] },
      ],
    })).toThrow(/Duplicate restraint id/);
    expect(() => auditRestraints({ ...block, analysisType: "dynamic" as never })).toThrow(/analysisType/);
    expect(() => auditRestraints({ ...block, valueTolerance: -1 })).toThrow(/valueTolerance/);
    expect(() => auditRestraints({ ...block, rankTolerance: -1 })).toThrow(/rankTolerance/);

    const tool = restraintAuditTool();
    expect(tool.name).toBe("app__run_restraint_audit");
  });

  it("exposes an invokable tool returning the audit", async () => {
    const tool = restraintAuditTool();
    const result = await tool.invoke({
      ...block,
      restraints: [{ id: "rollers", region: "a-base", directions: ["z"] }],
    } as unknown as Record<string, unknown>) as { components: Array<{ freeDofs: string[] }> };
    expect(result.components[0].freeDofs).toEqual(["Tx", "Ty", "Rz"]);
  });
});
