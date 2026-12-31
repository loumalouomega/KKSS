# Benchmark: heated wire

A current warms the wire it flows through. For a straight wire the temperature follows from a one-line formula, both with insulation and with cooled ends. FreeCAD's Joule heating example quotes the first case.

[Download the model and its cases](https://github.com/loumalouomega/KKSS-Examples/raw/master/benchmarks/heated-wire.zip). The steel wire has a radius of 2 mm and a length of 60 mm. There is one mesh (`wire.mdpa`, 8,640 tetrahedra) and one case for each question. The round section is a polygon with 24 sides and the same area as the circle. The project's live test solves these files.

## The expected answers

| Case | Formula | Expected | Run |
| --- | --- | --- | --- |
| Insulated, 30 A for 50 s (`wire-insulated`) | 300 K + *J*²*t* / (*σρc*) | 351.09 K | **351.09 K** |
| Ends held at 300 K, 0.02 V (`wire-cooled-ends`) | 300 K + *σV*² / 8*k* | 304.53 K | **304.53 K** in the middle |

The current density *J* is 2.387 A/mm². The steel has an electrical conductivity *σ* of 1.45 × 10⁶ S/m, a density *ρ* of 7850 kg/m³, a specific heat *c* of 490 J/(kg·K) and a thermal conductivity *k* of 16 W/(m·K). The resistance of the wire is *L* / *σA* = 3.29 mΩ in both cases.

## Solve it

Create a study from `wire.mdpa`, pick **Resistive (Joule) heating** and apply the settings of a case, or set them in the mesh sidebar. For the insulated wire:

1. Assign **Thermal body** to `Wire` with a **thermal** material and the values above, including the electrical conductivity.
2. Assign **Initial temperature** to `Wire` with 300 K.
3. Assign **Electric terminal** to `Bottom` at 0 V, and to `Top` with a current of 30 A.
4. Set a time step of 5 s and an end time of 50 s, then run.

The Problemtype panel shows the resistance, the heat and the highest temperature. The run review adds the current at each terminal, the energy and the largest current density.

A wire in open air loses heat through its surface. Add **Thermal face** with convection to `Side` to see it settle. For copper, also set the resistance temperature coefficient to 0.0039 per kelvin: the wire then gets hotter at a given current, because its resistance grows as it warms.
