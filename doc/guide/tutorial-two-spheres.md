# Benchmark: two charged spheres

Two metal spheres with a voltage between them store charge, and the amount depends only on their size and distance. The method of image charges gives the exact value. FreeCAD's electrostatics example quotes the same number.

[Download the model and its case](https://github.com/loumalouomega/KKSS-Examples/raw/master/benchmarks/two-spheres.zip). The spheres have a radius of 100 mm and their centres are 600 mm apart, inside a ball of air of 3 m radius. The mesh covers a quarter of the space, cut along the two symmetry planes. There is a coarse and a fine mesh (`spheres-coarse.mdpa` and `spheres-fine.mdpa`) and one case for both (`spheres.kratoscase.json`). The project's live test solves these files.

## The expected answer

For spheres of radius *a* with centres *d* apart, the capacitance is 2π*ε*₀*a* sinh *β* · Σ 1 / sinh *nβ*, summed over *n* = 1, 2, 3, …, with cosh *β* = *d* / 2*a*. Here it is 6.68 pF.

| Mesh | Tetrahedra | Run result | Whole model (× 4) | Error |
| --- | --- | --- | --- | --- |
| Coarse | 14,706 | 1.705 pF | **6.82 pF** | 2.1 % |
| Fine | 64,941 | 1.682 pF | **6.73 pF** | 0.7 % |

A quarter of each sphere carries a quarter of the charge, so multiply the capacitance, charges and energy of the run by four. The voltage and the field need no correction.

## Solve it

Create a study from `spheres-fine.mdpa`, pick **Electrostatics** and apply the settings of the case, or set them in the mesh sidebar:

1. Assign **Insulating body** to `Air` with the material **Dielectric** and a relative permittivity of 1.
2. Assign **Electrode** to `SphereA` at 0.5 V and to `SphereB` at −0.5 V.
3. Run. The Problemtype panel shows the capacitance and the largest field. The run review adds the charge on each sphere and the stored energy.

The flat faces and the outer surface have no condition. The field cannot cross them, which is exact on the symmetry planes. On the outer surface it stands in for open space. In a full model with that surface 3 m away, insulating it or grounding it changed the capacitance by less than 0.3 %. At 1 m the two choices differ by 8 %, so keep the outer boundary well away from the parts.
