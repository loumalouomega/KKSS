# Benchmark: Cook's membrane

A tapered panel, clamped at one end and loaded upwards along the other. It bends and shears at once, and its elements are skewed, so elements that are too stiff in bending show up at once. R. D. Cook introduced it in 1974, and it has been used to compare elements ever since.

[Download the model and its case](https://github.com/loumalouomega/KKSS-Examples/raw/master/benchmarks/cooks-membrane.zip). It holds the mesh (`membrane.mdpa`, 16 × 16 quadratic elements) and the case setup (`membrane.kratoscase.json`). The project's live test solves these files.

## The expected answer

The corners are (0, 0), (48, 44), (48, 60) and (0, 44). The problem has no units: *E* = 1, *ν* = 1/3, thickness 1, plane stress, and a total force of 1 spread evenly along the right edge.

The published deflection is **23.96**, upwards, at the middle of the right edge (48, 52). Some texts give it for the upper corner, but there it is larger: an independent program of ours gives 23.965 at the middle and 25.16 at the corner.

## Solve it

Create a study from `membrane.mdpa` and apply the settings of `membrane.kratoscase.json`: **Linear elastic plane stress** on `Membrane`, **Displacement** fixed on `Clamped`, and a **Line load** of 0.0625 along Y on `Loaded`, which is 16 long.

Read the Y component of `DISPLACEMENT` at the part `Middle`. KKSS with Kratos 10.4.3 gives 23.935, which is 0.1 % below the published value.

Linear triangles show why the benchmark matters. In the same 16 × 16 grid they give 21.6, which is 10 % too little, and 64 × 64 squares cut into triangles still give only 23.77.
