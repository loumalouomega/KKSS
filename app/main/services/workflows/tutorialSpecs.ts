/** What each checked tutorial asks for; test/tutorialProgress.test.ts keeps it equal to tools/tutorials/cases.mjs. */
import type { Json } from "./contracts";

export interface TutorialSpec {
  title: string;
  problemtype: string;
  /** [condition, part, values] */
  assignments: [string, string, Record<string, Json>][];
  materials: [string, Record<string, Json>][];
  labels?: Record<string, string>;
}

export const TUTORIALS: Record<string, TutorialSpec> = {
  "structural": {
    title: "Structural cantilever", problemtype: "structural",
    assignments: [
      ["parts","Solid",{}],
      ["displacement","Support",{"value":[0,0,0],"constrained":true}],
      ["surfacePressure","Load",{"value":100000}],
    ],
    materials: [["Solid",{"DENSITY":7850,"YOUNG_MODULUS":210000000000,"POISSON_RATIO":0.3}]],
  },
  "fluid": {
    title: "Laminar flow around an obstacle", problemtype: "fluid",
    assignments: [
      ["parts","Domain",{}],
      ["inlet","Inlet",{"modulus":0.1,"direction":"x"}],
      ["outlet","Outlet",{"value":0}],
      ["slip","Walls",{}],
      ["noSlip","Obstacle",{}],
    ],
    materials: [["Domain",{"DENSITY":1000,"DYNAMIC_VISCOSITY":0.6}]],
  },
  "thermal": {
    title: "Stationary heat conduction", problemtype: "convectionDiffusion",
    assignments: [
      ["parts","Domain",{}],
      ["temperature","Cold",{"value":300}],
      ["temperature","Hot",{"value":400}],
    ],
    materials: [["Domain",{"DENSITY":1000,"CONDUCTIVITY":1,"SPECIFIC_HEAT":1000}]],
  },
  "thermal-convective": {
    title: "Heat conduction with a convective end", problemtype: "convectionDiffusion",
    assignments: [
      ["parts","Domain",{}],
      ["temperature","HotEnd",{"value":400}],
      ["thermalFace","ConvectiveEnd",{"ambientTemperature":300,"addConvection":true,"convectionCoefficient":50,"addRadiation":false}],
    ],
    materials: [["Domain",{"DENSITY":1000,"CONDUCTIVITY":1,"SPECIFIC_HEAT":1000}]],
  },
  "thermal-generation": {
    title: "Uniform heat generation between fixed ends", problemtype: "convectionDiffusion",
    assignments: [
      ["parts","Domain",{}],
      ["temperature","ColdEnd",{"value":300}],
      ["temperature","HotEnd",{"value":300}],
      ["heatFlux","Domain",{"value":800000}],
    ],
    materials: [["Domain",{"DENSITY":1000,"CONDUCTIVITY":1,"SPECIFIC_HEAT":1000}]],
  },
  "plate-hole": {
    title: "Plate with a hole (stress concentration)", problemtype: "structural",
    assignments: [
      ["parts","Domain",{}],
      ["displacement","SymLeft",{"value":[0,0,0],"constrained":[true,false,false]}],
      ["displacement","SymBottom",{"value":[0,0,0],"constrained":[false,true,false]}],
      ["surfacePressure","Load",{"value":-100000000}],
    ],
    materials: [["Domain",{"DENSITY":7850,"YOUNG_MODULUS":210000000000,"POISSON_RATIO":0.3}]],
  },
  "potential-flow": {
    title: "Uniform potential flow", problemtype: "potentialFlow",
    assignments: [
      ["parts","Domain",{}],
      ["farField","Boundary",{"angleOfAttack":0,"machInfinity":0.03,"speedOfSound":340}],
    ],
    materials: [],
  },
  "shallow-water": {
    title: "Still-water basin", problemtype: "shallowWater",
    assignments: [
      ["parts","Domain",{}],
      ["topography","Domain",{"value":"0.0"}],
      ["initialWaterLevel","Domain",{"variable":"HEIGHT","value":1}],
      ["slip","Boundary",{}],
    ],
    materials: [["Domain",{"MANNING":0.01}]],
  },
  "eigen": {
    title: "Structural eigenvalue (cantilever modes)", problemtype: "structural",
    assignments: [
      ["parts","Solid",{}],
      ["displacement","Support",{"value":[0,0,0],"constrained":true}],
    ],
    materials: [["Solid",{"DENSITY":7850,"YOUNG_MODULUS":210000000000,"POISSON_RATIO":0.3}]],
  },
};
