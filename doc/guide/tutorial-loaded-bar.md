# Benchmark: a vibrating bar under load

A pinned steel bar vibrates faster when it is pulled and slower when it is pressed, like a guitar string. ElmerStudio's documentation gives the three frequencies, and the closed formula below confirms them, so the answer does not come from KKSS.

[Download the model and its cases](https://github.com/loumalouomega/KKSS-Examples/raw/master/benchmarks/loaded-bar.zip). It holds a bar of 48 shells (`bar.mdpa`), 1 m long, 100 mm wide and 20 mm deep, and one case for each load (`bar-tension.kratoscase.json` and `bar-compression.kratoscase.json`). The project's live test solves these files.

## The expected answer

The bar has *E* = 200 GPa and density *ρ* = 7850 kg/m³. Without load, its first frequency is *f*₀ = (π / 2*L*²) √(*EI* / *ρA*). An axial force *N* changes it to *f*₀ √(1 + *N* / *N*ₑ), where *N*ₑ = π²*EI* / *L*² is the buckling load and compression is negative.

| Load | Published | Formula | KKSS |
| --- | --- | --- | --- |
| None | 45.8 Hz | 45.8 Hz | **45.8 Hz** |
| 30 MPa of tension | 55.2 Hz | 55.2 Hz | **55.3 Hz** |
| 30 MPa of compression | 33.8 Hz | 33.8 Hz | **33.8 Hz** |

## Solve it

Create a study from `bar.mdpa`, apply the settings of one case (or set them in the mesh sidebar: **Analysis** → **Eigenvalues**, **Include the effect of the loads** on, element **Shell thick corotational (MITC)**, material **Shell** with thickness 0.02 and Poisson's ratio 0, displacement fixed on `Start` and fixed in Y and Z on `End`, point load of 20,000 N along X on `End`) and run.

The Problemtype panel and the run review show the frequencies with and without the load, so one run answers both. The three nodes of `End` take 60 kN together, which is 30 MPa on this section.

If the compression is higher than the buckling load, the bar cannot stand and has no frequencies. The run then stops with that reason.
