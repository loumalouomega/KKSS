# NAFEMS heat benchmarks

Three heat-conduction cases whose answers were published by NAFEMS, not by KKSS. Solve them to see that your installation reproduces a value somebody else obtained.

[Download the three models](https://github.com/loumalouomega/KKSS-Examples/raw/master/benchmarks/nafems-heat.zip). Each is a CAD file (`.stp`) with its edits and named Parts beside it, so keep the files of a case together. These are the files the project's own live test solves.

| Case | What it tests | Published | KKSS | Difference |
|---|---|---|---|---|
| T2 | Radiation to ambient at one end of a bar | 927 K | 927.008 K | 0.008 K |
| T3 | An end temperature that varies in time | 36.60 °C | 36.68 °C | 0.08 °C (0.2 %) |
| T4 | Convection on two edges of a plate | 18.3 °C | 18.27 °C | 0.03 °C (0.2 %) |

The KKSS values come from Kratos 10.4.3 with the meshes given below. The published values are rounded, and these meshes are not refined until the value stops changing, except in T2, where three sizes (0.03, 0.02 and 0.012) give the same number.

## For every case

1. Open the `.stp` file with **File ▸ Open…**.
2. In **FE Mesh**, set 3D, first-order simplex elements, and **Size min** and **Size max** to the case's size. Click **Generate**.
3. Export as **Kratos MDPA — Elements + Conditions**, leaving **Export unit** at **mm**. The models are drawn with the benchmark's metres as their numbers, and mm writes the numbers unchanged.
4. Open the mesh in **Post-Processing** and select **Convection-Diffusion (thermal)**. Put **Thermal body** on `Solid` and give it the case's material. Add only the conditions listed: a face without one is insulated.
5. Click **Generate case files**, then **Run case**, and open the results with the `TEMPERATURE` field.

The solver reads temperatures as plain numbers. T2 is stated in kelvin. T3 and T4 are stated in degrees Celsius and have no radiation, so enter the Celsius values as they are.

## T2: radiation at one end

A bar 0.1 m long. One end is held at 1000 K and the other radiates to surroundings at 300 K.

- Size 0.02. **Analysis** Stationary, **Linearity** Non-linear, **Max iterations** 30.
- Density 7850, conductivity 55.6, specific heat 460.
- **Fixed temperature** 1000 on `Hot`.
- **Thermal face** on `Radiating`: ambient temperature 300, ambient radiation on, emissivity 0.98, convection off.

**Read** the lowest temperature in the model, which is at the radiating end. **Expect** 927 K.

## T3: a temperature that varies in time

A rod 0.1 m long, at 0 at the start. The left end stays at 0 while the right end follows `100 sin(πt/40)`.

- Size 0.0025. **Analysis** Transient, start 0, time step 0.25 s, end 32 s.
- Density 7200, conductivity 35, specific heat 440.5.
- **Initial temperature** 0 on `Solid`.
- **Fixed temperature** 0 on `Left`, and `100*sin(pi*t/40)` on `Right`.

**Read** the last frame (t = 32 s) at 0.08 m from the left end. The model is centred, so that is x = 0.03. Sample along a long edge of the rod with **Inspect ▸ Probe line**. **Expect** 36.60 °C.

## T4: convection on two edges

A plate 0.6 m wide and 1.0 m high. The bottom edge is held at 100, the left edge is insulated, and the right and top edges lose heat to surroundings at 0.

- Size 0.012. **Analysis** Stationary.
- Density 7850, conductivity 52, specific heat 460.
- **Fixed temperature** 100 on `Bottom`.
- **Thermal face** on `Right` and on `Top`: ambient temperature 0, convection on, coefficient 750, radiation off.

**Read** the temperature on the right edge 0.2 m above the bottom. The model is centred, so that is x = 0.3, y = −0.3. **Expect** 18.3 °C.

## If a value misses

Check that each Part is on the face named above, that no other face carries a condition, and that the export unit was mm. A mesh much coarser than the one listed moves the T3 and T4 values. A difference from a benchmark is a reason to check the set-up, not to widen what you accept.
