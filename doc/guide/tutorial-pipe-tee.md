# Pipe tee on hexahedra

Two streams meet in a pipe tee. This study draws the tee, fills it with hexahedra, solves the flow in Kratos and asks two questions: does everything that flows in flow out again, and does a mesh of tetrahedra give the same pressure loss?

![Speed in the middle plane of the tee, on hexahedra of 2 mm. The blue sheet is the cutting plane of the viewer.](/screenshots/pipe-tee-hexahedra.png)

## Run the experiment

After `npm run build`, set `KKSS_TUTORIAL_PYTHON` to a Python with KratosMultiphysics and KratosFluidDynamicsApplication 10.4.3.

```sh
OMP_NUM_THREADS=2 node tools/tutorials/pipeTee.mjs --report pipe-tee.json --out tee-runs
```

The script uses the same CAD and mesh tools as the assistant. It takes five to ten minutes and keeps every project in `tee-runs`, where you can open the results in KKSS. Scheduled verification saves `pipe-tee.json` in the `tutorial-verification` artifact.

## Build it by hand

1. Choose **File ▸ New Blank Model…** and open **Edits ▸ GEOMETRY ▸ 3D ▸ Pipe network**.
2. Type this table. Set **Outer ⌀** to 24, **Wall** to 2, **Make** to **Fluid inside** and **Mesh** to **Hexahedra**, then press **Add**.

   ```csv
   node,Run,,-50,0,0
   node,Tee,,0,0,0
   node,Out,,120,0,0
   node,Branch,,0,50,0
   run,,,Run,Tee,Out
   run,,,Tee,Branch
   ```

3. In **FE Mesh**, set the size to 2 mm and press **Generate**. Every cell is a hexahedron.
4. Export a Kratos MDPA with elements in metres and choose the **Fluid Dynamics** problemtype.
5. Give `Fluid` a density of 1000 kg/m³ and a viscosity of 0.02 Pa·s, and `Fluid_wall` the no-slip condition. Set `Fluid_end_Out` to zero pressure.
6. Let the fluid in at the other two ends with the profile of a long pipe: `0.08*(1-10000*(y^2+z^2))` along x at `Fluid_end_Run`, and `-0.04*(1-10000*(x^2+z^2))` along y at `Fluid_end_Branch`.
7. Turn on **Orthogonal subscales**. Use a time step of 2 s and an end time of 18 s. The steps are long because only the steady flow matters.

The mean speeds are 0.04 m/s in the run and 0.02 m/s in the branch. Behind the tee that is a Reynolds number of 60, so the flow is laminar and becomes that of a straight pipe again before the outlet.

## Compare the meshes

The flow through each end is the integral of the velocity over its faces. The imbalance is the difference between what leaves and what enters, divided by what enters. The pressure loss is the mean pressure on an inlet, since the outlet is at zero.

| Mesh | Cells | In (g/s) | Imbalance | Loss, run (Pa) | Loss, branch (Pa) | Gradient error |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Hexahedra, 2 mm | 5,832 | 17.894 | 0.228% | 18.045 | 16.400 | +10.3% |
| Hexahedra, 1.4 mm | 19,870 | 18.430 | 0.138% | 17.667 | 16.058 | +5.0% |
| Tetrahedra, 2 mm | 40,306 | 18.516 | 0.227% | 17.550 | 15.928 | +3.6% |
| Tetrahedra, 1.4 mm | 113,029 | 18.670 | 0.157% | 17.362 | 15.784 | +1.6% |

These are results of Kratos 10.4.3 with quasi-static VMS elements. The number of tetrahedra can differ by about 1% between runs.

- **Mass.** All four runs stay below the limit of 0.5%.
- **Pressure loss.** The two kinds of cells are 3.0% apart at 2 mm and 1.8% at 1.4 mm. The script allows 2.5% on the finer meshes and requires that the gap shrinks.
- **Straight pipe.** From 80 to 110 mm behind the tee, the pressure has to fall as in a long pipe, by 8 μ Q / (π R⁴) per metre. The last column is the deviation. It has to shrink with the cells, to 6% at most.
- **Steady.** The losses change by less than 0.01% in the last step. The limit is 0.1%.

Most of the deviation is the shape of the wall, not the flow. Cells have flat faces, so they cut the circle short: the hexahedra of 1.4 mm fill only 98.3% of the bore, and the smaller tetrahedra at the wall 99.7%. A pipe that is 1.7% smaller needs about 3.5% more pressure for the same flow. So the tetrahedra are more accurate here at the same cell size, with about six times as many cells. Use a smaller size for hexahedra than you would for tetrahedra when the wall is round.

## Lose mass without noticing

The fifth run repeats the 2 mm hexahedra without **Orthogonal subscales**, which is the default. Kratos finishes without a warning, but 1.02% of the fluid is missing at the outlet. The script requires that the check catches it. If your own flow does not balance, turn the setting on before you refine the mesh.

## When a joint cannot be divided

Give the branch a diameter of 16 mm with `run,16,2,Tee,Branch`. CAD now refuses the hexahedra, names the node `Tee` and draws nothing, because the pipes at a joint need one size. Choose **Tetrahedra** under **Mesh** for such a tee. A mesh is never a silent mix of both: the script checks that each one holds a single kind of cell.
