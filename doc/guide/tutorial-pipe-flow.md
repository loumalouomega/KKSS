# Circular pipe flow

Can a pipe conserve mass and still predict the wrong flow rate? In this benchmark, doubling the viscosity leaves the inlet and outlet flows within 0.005% of one another, yet the flow rate is 52% below the intended value. Check the flow against an independent solution as well as comparing the two ends.

## Run the experiment

From the KKSS source checkout, use Python 3.12 with KratosMultiphysics and KratosFluidDynamicsApplication 10.4.3 installed.

```sh
OMP_NUM_THREADS=1 python tools/tutorials/verifyPipe.py --report pipe.json
```

The script generates seven temporary models using the [fluid channel tutorial](./tutorial-fluid.md) material and monolithic VMS solver with Bossak time integration. It switches to a three-dimensional Newtonian law, replaces the channel with a circular pipe and applies a pressure difference instead of prescribing the flow. The source project stays unchanged. Scheduled verification saves `pipe.json` in the `tutorial-verification` artifact.

## Predict the flow

The pipe has radius R = 0.03 m and length L = 0.06 m. A fluid of density ρ = 1000 kg/m³ and dynamic viscosity μ = 0.6 Pa·s starts from rest. The inlet and outlet pressures are 1 Pa and 0 Pa. Both ends have zero transverse velocity and free axial velocity. The cylindrical wall has no slip. This is a short segment of fully developed laminar flow. It does not model entrance losses.

For a constant pressure difference Δp, the Hagen–Poiseuille volume flow rate at steady state is

```text
Q∞ = π R⁴ Δp / (8 μ L)
```

This predicts 8.83573 g/s. During startup the fluid accelerates over the viscous diffusion time τ = ρR²/μ = 1.5 s. Integrating the transient axial velocity over the disk gives

```text
Q(t) / Q∞ = 1 − 32 Σ exp(−λ² t/τ) / λ⁴
```

The sum runs over the positive zeros λ of the Bessel function J₀. The script uses five roots and limits the approximation to t ≥ 0.1τ. At 0.6 s the reference mass flow is 7.99932 g/s. At 3 s it is 8.83565 g/s, within 0.001% of steady flow.

For each end, integrate the mean axial velocity of each triangle's three vertices times its area. Both sections use the downstream direction. Multiply by density to obtain mass flow. Use the mean of the inlet and outlet volume rates to calculate the bulk speed U over the nominal disk area. At 3 s check the Darcy friction factor against the laminar relation

```text
D = 2 R
Re = ρ U D / μ
f = 2 Δp D / (ρ L U²)
friction error = |f Re / 64 − 1|
```

The pressure drop is an input. The friction check reformulates the computed flow in engineering units and shares its dependence on U.

## Separate space and time errors

N is the number of radial divisions. Each cross-section has 8N perimeter edges. Extruding the triangles through the listed axial layers and splitting each prism into three tetrahedra refines the wall shape and the flow field together. The first three runs end at 3 s with a fixed time step. The next three keep one mesh and halve the time step to resolve startup at 0.6 s.

| N | Layers | Step (s) | Inlet (g/s) | Outlet (g/s) | Flow error | Peak imbalance | Friction error |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 2 | 2 | 0.15 | 7.35743 | 7.36312 | 16.698% | 0.0773% | 20.046% |
| 4 | 4 | 0.15 | 8.43038 | 8.43176 | 4.579% | 0.0163% | 4.800% |
| 8 | 8 | 0.15 | 8.73187 | 8.73207 | 1.173% | 0.0023% | 1.188% |
| 8 | 4 | 0.075 | 7.76555 | 7.76577 | 2.921% | 0.0029% | — |
| 8 | 4 | 0.0375 | 7.83187 | 7.83209 | 2.092% | 0.0028% | — |
| 8 | 4 | 0.01875 | 7.86270 | 7.86291 | 1.707% | 0.0026% | — |

These are single-threaded Kratos 10.4.3 results. Flow errors in both sweeps and friction errors in the mesh sweep must decrease at every refinement and finish at or below 2%. The limit admits remaining error from the polygonal wall and the discretisation held fixed. The mass balance has a tighter 0.2% limit because the rigid pipe cannot accumulate incompressible fluid. The script checks the largest absolute inlet–outlet difference divided by inlet flow over **every step**, including startup.

## Test a wrong material

The seventh run repeats N = 4 with four layers and a 0.15 s step, doubling viscosity to 1.2 Pa·s. The comparison keeps the original fluid as its reference. Peak imbalance is 0.0042%, but flow misses by 52.3% and the friction check misses by 109.6%. The script requires this run to conserve mass and fail both comparisons. If your balance passes but the flow is wrong, check viscosity units, the imposed pressure difference and the pipe radius first.
