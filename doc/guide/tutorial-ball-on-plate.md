# Benchmark: ball on a plate

A steel ball hits a steel plate, the plate bends, and the ball comes back slower than it arrived. The force between them follows the Hertz law, and the plate moves in its vibration modes. Both together can be calculated without finite elements, which gives an answer to compare with.

[Download the model and its case](https://github.com/loumalouomega/KKSS-Examples/raw/master/benchmarks/ball-on-plate.zip). The plate (`Plate`) is 1 m × 1 m and 10 mm thick, with edges (`Edge`) that can turn but not move. The ball (`Ball`) has a radius of 50 mm and arrives at 2 m/s, just beside the middle. Its Young modulus is 2.1 GPa, a hundredth of steel's, so that the contact lasts long enough for a time step of 20 µs. The project's live test solves these files.

## The expected answers

| Quantity | Expected | Run |
| --- | --- | --- |
| Speed of the ball after the impact | 0.424 m/s | **0.420 m/s** |
| Largest contact force | 10.58 kN | **10.74 kN** |
| Largest deflection of the plate | 2.406 mm | **2.404 mm** |

The expected values come from a ball under the force *F* = 4/3 · *E*\* √*R* · *δ*<sup>1.5</sup>, where *δ* is how far it presses into the plate and *E*\* = 2.29 GPa combines both materials. The plate answers with its first 39 × 39 modes, whose frequencies are *π*/2 · (*m*² + *n*²) · √(*D* / *ρh*) for a side of 1 m. Without the plate's movement the ball would rebound at the full 2 m/s.

## Solve it

Create a study from `ball-on-plate.mdpa`, pick **Particles on a structure (DEM)** and apply the settings of the case, or set them in the mesh sidebar:

1. Assign **Particles** to `Ball` with an initial velocity of (0, 0, −2) m/s and a **sphere material** (7850 kg/m³, 2.1 GPa, 0.3).
2. Assign **Structure body** to `Plate` with the plane stress law for shells: steel, 10 mm thick. Choose the element **Thin shell (corotational)**.
3. Assign **Displacement** to `Edge` with all three directions fixed at 0.
4. Assign **Particle contact surface** to `Plate` too.
5. Set gravity and both frictions to 0 and the coefficient of restitution to 1.
6. Set a time step of 0.00002 s and an end time of 0.008 s, then run.

The run review shows the contact force, the movement of the plate and the impulse on it. The impulse is 9.95 N·s; divided by the ball's 4.11 kg it is the change of its speed, 2.42 m/s.

## When it goes wrong

- With a time step of 2 ms the ball is through the plate before the solver notices. The run ends as failed and says where.
- Move the ball to exactly (0.5, 0.5), over a mesh node. It then presses on all triangles around the node, Kratos adds a full force for each, and the peak rises to 37 kN. The review warns about it.
