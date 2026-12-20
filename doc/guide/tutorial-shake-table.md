# Shake-table sweep of a cantilever

This tutorial shakes the eigen tutorial's cantilever at its fixed end — a 1 g sinusoidal base excitation swept through its first vertical-bending mode — and reads the response peak against the two numbers every vibration engineer reaches for first: the resonance sits at the eigenfrequency, and its height is `1/(2ζ)`.

## At a glance

<!-- tutorial:glance:begin -->
| | |
|---|---|
| Mesh | 1048 nodes, 3896 cells |
| Run | 29 frames |
| Kratos packages | Kratos core only |
| Download | [shake-table case with its verification record](/examples/tutorials/shake-table.zip) |
| Open in KKSS | [Open the shake-table example in KKSS](kkss://open?example=shake-table) |
<!-- tutorial:glance:end -->

## What you will learn

- How a shake table is authored as an equivalent inertial load: every node's lumped mass times the support acceleration, in the relative frame.
- Why a modal harmonic run needs an eigenvalue run *first*, on the same model part — the strategy superposes modes it does not compute itself.
- How the sweep is laid out in angular frequency, and how to read peak frequency, dynamic amplification and the low-frequency static limit off one response curve.

## The physical model

The same 18 × 4 × 5 mm steel cantilever as the eigen tutorial, fixed at one end face. Instead of a tip load, the fixed end is shaken along Z at 1 g (9.80665 m/s²). In the relative frame that is a body force: each node carries `−mᵢ·a` with its lumped mass `mᵢ`. The sweep runs from 1070 Hz to 16 049 Hz in 30 points, through the vertical-bending mode at 12 831 Hz (the lateral bending mode at 10 699 Hz is not excited by a Z shake).

Damping is stiffness-proportional Rayleigh (`β = 4.961×10⁻⁷ s`), chosen for a modal damping ratio of ζ = 2 % at that mode: `ζ = β·ω/2`. The dynamic amplification at resonance should be `1/(2ζ) = 25`.

## Create the geometry

Identical to the eigen tutorial: scale `block.stp` (3 × 4 × 5 mm) by 6 in X to get the 18 × 4 × 5 mm cantilever (`cantilever-shake.stp` in the downloaded case).

![The 18 × 4 × 5 mm cantilever in CAD](/screenshots/tutorial-shake-table-geometry.png)

*The scaled cantilever in CAD with the Parts panel open: Solid and Support.*

## Name the Parts

- **Solid**: the whole beam volume.
- **Support**: the fixed end face.

## Mesh

The same mesh settings as the eigen tutorial: 3D, size min/max 0.8 mm, exported in metres. That mesh's eigenvalues are the reference (see Verify).

![The tetrahedral cantilever mesh in Post-Processing](/screenshots/tutorial-shake-table-mesh.png)

*The exported 0.8 mm tetrahedral mesh of the cantilever.*

## Configure the problemtype

Open the mesh in **Post-Processing**, select **Structural Mechanics**, and set:

- **Analysis type**: Harmonic, **Modal (superposition)**.
- **Displacement on Support**: `[0, 0, 0]`, all components constrained — this is the shaken end; the equivalent inertial load replaces actually moving it.
- **Base excitation on Support**: axis **Z**, amplitude **1 g**, frequency range **1070–16049 Hz**, **30 points**. A density is required for the lumped masses: the mesh's Properties carry none, so set the density override to 7850 kg/m³ (or rely on the material's density — see the troubleshooting note).
- **Damping**: stiffness-proportional Rayleigh β for ζ = 2 % at the mode you are sweeping through — the form's α/β helper computes it from two frequencies and a damping ratio.
- **Materials**: linear elastic 3D on **Solid**, `E = 210 GPa`, `ν = 0.3`, density 7850 kg/m³.

![The Parts and Materials cards for the case](/screenshots/tutorial-shake-table-setup.png)

*The Parts and Materials cards with the case configured.*

![The Conditions card for the shake-table case](/screenshots/tutorial-shake-table-setup-conditions.png)

*The Conditions card: fixed Displacement on Support and a 1 g Base excitation along Z from 1070 to 16049 Hz at 30 points.*

![The Problem data card for the shake-table case](/screenshots/tutorial-shake-table-setup-solver.png)

*The Problem data card for the modal harmonic sweep, showing the Rayleigh β damping, harmonic options and preflight.*

## Generate and inspect the case files

Click **Generate case files** and look at `ProjectParameters.json`: a modal harmonic case is written as a **two-stage orchestrator project**. Stage `eigen` computes the modes on the shared model part; stage `harmonic` then superposes them. The sweep's time stepping is the angular frequency `ω = 2πf` (the modal strategy compares `λ − TIME²` against eigenvalues `λ = ω²`), so TIME runs over roughly 6723…100 846 rad/s. The materials file also carries the Rayleigh β as a material property — that is where the modal strategy reads its damping from, not from the solver settings.

## Run

Set **Settings ▸ Kratos ▸ Python Interpreter** to an environment with Kratos 10.4.3 and `KratosStructuralMechanicsApplication`, click **Check environment** on the Home screen, then click **Run case**. The eigen stage prints its eigenvalues to the log; the harmonic stage then writes one result frame per sweep step under `vtk_output_harmonic`.

## Inspect the results

Open the results and plot the peak displacement magnitude per frame (the frequency-response reading of `DISPLACEMENT`, or **Quantity across runs** over the frames). Three things to read off:

- the response is flat and small far below the mode, then rises steeply into a peak at the vertical-bending frequency;
- the peak height is about twenty-five times the low-frequency response;
- past the mode the response falls again toward the static line.

## Verify

The verifier recomputes everything from the generated outputs:

- the eigen stage's second eigenvalue against the eigen tutorial's vertical-bending frequency (within 5 %);
- the response peak's frequency against that eigenfrequency (within 5 % — one sweep step is 517 Hz, about 4 %);
- the peak amplification over the static deflection under the same 1 g against `1/(2ζ)` (within 35 % — the sampled peak misses the exact resonance by up to half a step);
- the lowest-frequency response against the static deflection `qL⁴/(8EI)` under the uniform inertial load (within 35 % — modal truncation bounds the residual-flexibility error; measured within 0.4 %).

<!-- tutorial:verified:begin -->
Verified with Python 3.12.14, Kratos 10.4.3, 2 OpenMP threads: 1048 nodes and 3896 cells, 29 frames.

| Check | Measured | Limit |
|---|---|---|
| `eigenfrequency_2_relative_error` | 0 | ≤ 0.05 |
| `eigenfrequency_2_Hz` | 12831.11 |  |
| `peak_frequency_relative_error` | 0.009257962 | ≤ 0.05 |
| `amplification_ratio_error` | 0.09133218 | ≤ 0.35 |
| `low_frequency_static_ratio_error` | 0.003972858 | ≤ 0.35 |
| `peak_frequency_Hz` | 12949.9 |  |
| `peak_amplitude_m` | 5.24571e-8 |  |
| `static_deflection_m` | 2.308938e-9 |  |
| `amplification_over_static` | 22.71914 |  |
| `expected_amplification` | 25.00269 |  |
| `damping_ratio_at_mode_2` | 0.01999785 |  |

These are tutorial checks with the tolerances shown, not formal solver certification.
<!-- tutorial:verified:end -->

If a re-run misses the amplification, check the damping path first (Rayleigh β in the materials file, and ζ at the *excited* mode — β gives a different ζ at every mode), then the sweep mapping (TIME is ω, not Hz).

## Troubleshooting

- **The response is identically zero.** The eigen pre-stage did not run or its modes did not reach the harmonic stage: open `ProjectParameters.json` and confirm the two-stage orchestrator shape with the `eigen` stage first.
- **Generation refuses the base excitation (no density).** The mesh Properties are empty and no override was set: give the condition a density override, or a material with density on the domain part.
- **The peak sits at the wrong frequency by a factor of about 6.28.** TIME is angular frequency: a sweep authored in Hz must be mapped through `ω = 2πf` — the generator does this; check you did not hand-edit it back.
- **The peak is far too tall (no damping bound).** Rayleigh β/α are both zero, or only one of the pair reached the materials file: the strategy reads damping only when *both* RAYLEIGH_ALPHA and RAYLEIGH_BETA properties are present.

## Variations to try

- **Shake along Y instead**: now the 10 699 Hz lateral mode answers, with the same β giving ζ ≈ 1.7 % there — predict the new amplification before you run.
- **Halve the damping** and confirm the peak roughly doubles while its frequency does not move.
- **Widen the sweep past the second mode's neighbour** and watch the response settle back to the static line — the picture every shake-table report leads with.

## Reproduce and download

Download [the shake-table case](/examples/tutorials/shake-table.zip). It holds the CAD source, the generated two-stage case and the verification record, with SHA-256 hashes. To reproduce, unpack it into an empty folder and run `MainKratos.py` with Kratos 10.4.3 and `KratosStructuralMechanicsApplication`, using `OMP_NUM_THREADS=2`. Downloaded cases are starting points: rerunning overwrites their generated outputs.
