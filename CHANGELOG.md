# Changelog

All notable changes to KKSS are documented in this file. Dates are UTC and
match the GitHub release timestamps. See the
[GitHub Releases](https://github.com/loumalouomega/KKSS/releases) page for
full auto-generated compare links.

## [Unreleased]

- **Will it still fit?** Give a variable a tolerance such as ±0.1 or an ISO 286 class such as H7, and **Advanced ▸ Analysis ▸ Design Rules** shows what it does to a gap, a mass or a volume: the worst case, the likely range, the parts expected outside your limits and the share of each dimension. See [Design rules and tolerances](doc/guide/cad-mode.md#design-rules-and-tolerances).
- **Design rules** stay with the model and say when an edit breaks one, for example a mass of at most 50 g or a gap of at least 0.2 mm. The assistant can set and check them too.
- **Assembly steps.** **Advanced ▸ Analysis ▸ Assembly Steps** says whether a part can be pulled out in a straight line, what is in the way, and in what order an assembly comes apart. Threads and press fits may overlap by an allowance you set. The steps play in the view, are saved with the model and can be drawn on a drawing sheet with trail lines and balloons.
- The explode slider and the previews of poses and joints now move the edges and points with their part. They stayed behind.
- **Redraw a flat face.** **Sketch ▸ From face** turns a flat face of the CAD model into lines, arcs and circles, with the constraints that already hold on it and its dimensions as variables. Extrude it with its holes and delete the original to get an imported part that you can change. See [Redraw an imported part](doc/guide/cad-mode.md#redraw-an-imported-part).
- **Sketches follow their variables.** Change a variable and every sketch dimension that uses it is solved again, also in sweeps, tolerances, design rules and configurations. Before, the sketch stayed as it was until you pressed **Solve**.
- **Sketch ▸ Use edge** adds edges of the model to a sketch. A hole dimensioned 10 mm from an edge stays 10 mm from it when the part changes. An edge that is gone keeps its last position and is reported. See [Dimension a sketch from the part](doc/guide/cad-mode.md#dimension-a-sketch-from-the-part).
- The variable sweep and **Find range** leave out the edits that the active configuration suppresses. They counted them before.
- **Delete solids** takes solids out of the model. Sketches and the other solids stay.
- **Surface from lines** could lose a hole or part of the outline without a word, depending on the order in which the edges were picked or when a hole touched the outline. It also refused round holes.
- Opening STEP files and exporting named Parts to STEP damaged the memory of the CAD kernel, which then crashed and did the work again. At times the export failed.
- **Colours of STEP files** show in the CAD window. They were switched off because reading them could crash the kernel. Turn them off in **Settings ▸ CAD Viewer ▸ Show STEP Face Colours**.
- STEP assemblies show their geometry first, and the tree of parts follows. Parts from the layers and materials of a STEP file are made for every file you open, not only the first.
- **Pipe networks.** **Edits ▸ GEOMETRY ▸ 3D ▸ Pipe network** builds pipes with bends and branches from a table that you type or load from CSV or SALOME's SHAPER: the pipe, the fluid inside, or both. Branches may be as wide as the run and leave at any angle. Faults are named with their line, and the walls and open ends become Parts for boundary conditions. See [Pipe networks](doc/guide/cad-mode.md#pipe-networks).
- **Hexahedra in pipe networks.** **Mesh ▸ Hexahedra** divides pipes and the fluid inside into blocks that share their faces, also at tees, crosses and angled branches of equal pipes. [Pipe tee on hexahedra](doc/guide/tutorial-pipe-tee.md) compares such a flow with one on tetrahedra.
- **Flow cases run on hexahedra** where Kratos has the element, and are cut into tetrahedra with the reason where it has not. Before, every such case stopped when Kratos read the mesh.
- **Slip walls gave wrong results in slow or viscous flow.** In our tests the speed was up to 24 % off, and the pressure more. A Kratos default loads such walls with the shear of the flow; it is now off. Run such cases again.
- **Flow leaked where two slip walls meet.** When the walls of a channel or tunnel were parts of their own, Kratos let the flow out along their common edge: in a test channel the speed was 11 % too low, and with a pressure at the outlet it ran backwards. Every virtual wind tunnel is set up that way, and the drag on a small test sphere changed from 4.38 to 3.41 N. Generate and run such cases again.
- **Forces on walls in flow.** The force read zero with the fractional step, and about half with Stokes, weakly compressible, axisymmetric, two-fluid and embedded flow. It is right now. Turbulent flow with the fractional step and P2-P1 flow give none, so forces, coefficients and y+ are refused there, and so are coupled cases that would load a structure with such a force. Run cases again that used one of them.
- **Fluids that load a structure.** In 3D, fluid-structure interaction put the load on the structure twice. CoSimulation with weak coupling used the load of the step before, and with strong coupling it damped the motion and let the fluid and the structure part. Run such cases again. Generate warns when weak coupling does not suit a fluid that is nearly as dense as the structure.
- **Pressure at an outlet.** A hydrostatic outlet no longer stops the default flow case. An outlet pressure is refused, with what to do instead, for the fractional step, the axisymmetric element and turbulent flow, where Kratos gives wrong speeds.
- **Two Fluids** cases run on Kratos as it is installed. You had to add a file to Kratos by hand before.
- **Flow runs that were not solved now stop.** Kratos reports success when the linear solver gives up early. Monolithic and Stokes runs check the forces that are left over inside the fluid and name the node.
- **Runs at once no longer slow each other down** on Linux. Two small Kratos runs on four cores took 23 s each and now take about 3 s. Idle threads go to sleep soon, with `GOMP_SPINCOUNT` at 1000. Set it or `OMP_WAIT_POLICY` in **Extra Environment** to choose for yourself. Solves on another computer over SSH are not changed.
- **Heat runs that were not solved now stop.** Kratos reports success when an iterative solver runs out of iterations: a conduction case cut off after ten iterations was 26 K off in a range of 84 K. Linear heat, resistive heating and electrostatic runs check that the heat or charge balances, as structural runs do, and name the node where it does not.
- **Electrostatic cases** with Conjugate gradients or BiCGStab returned 0 V everywhere. Generate and run such cases again.
- **Time scheme** in transient heat cases offers Backward Euler, which damps the swings that long steps leave after a sudden change. Generate warns when they can last until the end of the run and names a step that is short enough.
- **Eigenvalue solvers.** *Dense* and both *Power iteration* choices never gave a right result and are gone; a case that asks for one says what to choose. *Spectra shift-invert* started at 159 Hz and left out lower modes without a message. It starts at 0.16 Hz now, and Generate points parts without supports to it.
- **Formulas in cases** with `log`, `-x^2` or `a^b^c` meant something else in Kratos than in the form and its plot. `min`, `max` and `round` stopped the run.
- **Embedded Fluid** dropped its force, coefficient, y+ and pressure outputs without saying so. Weakly compressible, axisymmetric and P2-P1 flow stopped with the default time scheme.
- **Steel member checks.** Give beams a section and a steel grade, run the frame and choose **Steel check** in the Section Designer. Every member is coloured by how much of its resistance it uses under EN 1993-1-1, with the check that governs, its position and the load combination. It covers I, H, channel and hollow sections and bars. Lateral-torsional buckling is not checked yet and is listed as such.
- **Weld sizes.** The steel check also gives the throat of the fillet weld that each member end needs, and compares the weld symbols pinned on the CAD model with it.
- **Earthquake response.** Set **Analysis** to **Earthquake (response spectrum)** in a structural case to get the force on the ground, the largest movements and the peak forces in beams, from the spectra of EN 1998-1 or a table of your own. The review warns when the modes hold less than 90 % of the mass. The steel check combines the peaks with your other loads.
- **Refine part of a hexahedral mesh.** **Refine** accepts a selection of hexahedra, quadrilaterals or wedges and ties the new nodes at the border to the cells that stay whole. Static, vibration and implicit dynamic cases of solids and heat conduction solve on such meshes, and give a linear displacement or temperature exactly. The octree with hanging nodes from the FE Mesh panel solves the same way. Other case types say why they cannot. See [Refine](doc/guide/mesh-mode.md#what-you-can-do).
- **Rigid links and cyclic symmetry gave wrong results in some cases.** Vibration runs had wrong frequencies or crashed, explicit runs moved wrongly and are now refused, rigid links let beams and shells swing freely, and the force read at a single support was off. Run such cases again. Vibration results of flat models also open with their modes now.
- The run review lists the assumptions of the model again, such as a static analysis or buckling without imperfections. It did not find them in real cases.
- **Two loads of the same kind on one part now both act.** Only the last one in the list acted, without a warning: two forces at the same point, a pressure on a face and another on half of it, or gravity and a second acceleration on one body. Run such cases again.
- **Tilted Timoshenko beams in 3D are refused.** Kratos 10.4.3 gives wrong results for the straight small-displacement Timoshenko beam unless it runs along global X. The corotational beam is right in every direction tested.
- Load combinations read displacements and section forces from your beam runs, instead of typed numbers.
- I and H sections and channels can be chosen for beams, with their root radius, and a frame exported from the CAD view brings them along. Such an export stopped in Kratos as soon as it had a load.
- Sweeping a variable also moves the variables computed from it. They kept their old values, so the swept models were wrong.
- **Hexahedra for more shapes.** Circles and cylinders can be **divided** into blocks that take structured hexahedra, and **Swept** hexahedra run through a stack of solids, such as a layered plate or a pin in its hole. **Check** beside a Part's divisions in the FE Mesh panel says which solids take hexahedra and selects the faces at fault.
- **Frames fit at their joints.** **Fit ends** cuts members along the faces they meet, overlaps that remain are named with their volume, **Hinges** free member ends at joints you select, and **Frame ▸ Export beams…** writes the beam mesh for Kratos.
- **Drawing sheets open one settings form** instead of a row of questions. It adds stepped sections, breaks in long parts, hole dimensions, a parts list with balloons, hatch patterns from a `.pat` file and templates you can save. Right-click an edge or face to pin a **weld or finish symbol**, which sheets and technical drawings show.
- Drawings show the outline of round parts from the side, and a section no longer shows what lies behind it through the hatching.
- Recovered text that you restored and then chose not to save could be offered again at the next start, when you quit right after restoring it. It no longer is.
- Sketch constraints stay on their curves when you delete or move an edit. They pointed at the wrong curve afterwards.
- The Home screen shows the lips alone above its title. The application icon there repeated the name, in other colours and on a dark tile.
- **Look closer at a hot spot.** **Check and share ▸ Look closer at a hot spot** on the Home screen solves only the region around the highest stress again, with much smaller elements. The run review compares both stresses and warns when the region is too small or the peak lies in a sharp corner. See [Looking closer at a hot spot](./doc/guide/problemtypes.md#looking-closer-at-a-hot-spot).
- **Some linear cases with an iterative solver gave wrong results without a warning.** Kratos’s AMGCL settings often do not solve quadratic or curved solids, and it does not say so. Crack studies used this solver, and so did cases run with MPI. AMGCL now has settings that solve these cases, and is offered as **Multigrid (AMGCL)**. A linear structural run on one machine now stops when its forces do not balance. Run crack studies again, and linear structural cases solved with AMGCL, CG or BiCGStab. For MPI runs, check that the reactions balance the loads.
- **Meshes with 20-node hexahedra or 15-node prisms were solved with their nodes in the wrong order.** Kratos expects another order than the one KKSS wrote. Convert such a mesh to quadratic again and solve it again.
- Meshes refined with **Edit ▸ Refine** can now be solved. Kratos stopped at the refinement levels stored in them.
- Structural results now also hold the stress extended to the surface, `RECOVERED_STRESS`. Averaging over the elements made the peak on a surface too low: 68.6 instead of 92.7 MPa in the NAFEMS LE1 test, where the new value is 92.6 MPa.
- A transient study that starts from a solved one no longer stops when its mesh came from your own file. It looked for the earlier result in the wrong folder.
- **Supports whose value comes from a field were not held.** A temperature or displacement read from an earlier result was only the starting value, so a bar held at 300 K and 400 K ended at 300 K everywhere. Such supports now hold, and a support node outside the source field stops the case with its name. Generate and run again any case with a support taken from a field.
- **A surface pressure on a 2D body was wrong unless the body was 1 m thick, and could pull instead of push.** The thickness was left out, so a plate 0.1 m thick got ten times the load. The direction depended on the order of each edge's nodes. Both are corrected, and a positive pressure now pushes as it does in 3D. Generate and run again any 2D case with a pressure, and remove any thickness or minus sign you added to it. The plate with a hole tutorial now pulls with −100 MPa. 3D cases are not affected.
- Three more benchmarks with published answers: NAFEMS LE1 and LE10 and Cook's membrane. KKSS reads the stresses within 0.5 % and the deflection within 0.1 %.
- **Mesh edits are faster.** On a mesh of 180,000 tetrahedra, renumbering takes about half as long, and cropping, merging nodes, deleting and converting to linear about two thirds or less. The Mesh core also needs about 40% less memory at its peak. Results are unchanged.
- **Meshes from MED, Gmsh, Abaqus and UNV files can be solved directly.** Such a case stopped when Kratos read its mesh. Faces now become conditions, groups get their nodes, and spaces in group names become underscores. Your file stays unchanged. Check older results from a mesh whose support sits on a group that listed only faces, such as an Abaqus surface: that support held nothing.
- Exchange geometry with SALOME. A `.xao` file opens with its groups as Parts, and **File ▸ Export Model…** writes any B-rep model as `.xao` with its Parts as groups. **New simulation** reads the groups of a file you have not opened yet. See [Coming from Salome](doc/guide/from-salome.md).
- `.brep` files written by current CAD programs opened as an empty model. They now open.
- **File ▸ Export Model…** to STEP now keeps the names and colours of your Parts, as saving in place already did. Exporting to VRML works again.
- Plot shear, axial force and bending moment along beam members. Open a run's `beam-results.jsonl` in **Plots**, or ask the assistant for the member forces.
- Load or hold only part of a face. **Edits ▸ Modify ▸ Load area** draws a circle, rectangle or polygon on a flat face and makes it a face of its own. The solid keeps its shape, and a Part on the area follows when you change the size or place.
- When a fillet or chamfer is too large, KKSS looks for a size that works and offers it in the Edits history, for example **Use 9.96**. It also names the edges that fail. Nothing changes until you press the button.
- Keep your named Parts when a supplier sends a new version of a file. Open the new file and choose **Carry Parts from the previous revision…** in the Parts panel. Anything that moved, or has several candidates, is listed for you to decide.
- Import variables from a FreeCAD document, from its spreadsheets and variable sets, with **Import…** in the Variables section.
- **Pressure loads in linear analyses were wrong where the pressed face rotates.** Kratos let the pressure turn with the face, which a linear analysis must not do. A bracket bent 9.9 mm instead of 11.5 mm. Generate and run again any linear structural case with a pressure on a face that tilts. Non-linear and buckling analyses are unchanged.
- Start a study from a FreeCAD analysis. The supports, loads and materials in a `.FCStd` file become suggestions with their values, which you apply one at a time or all at once. What cannot be carried over is named, and a file with several analyses asks which one to use. See [Start from a FreeCAD analysis](./doc/guide/project-hub.md#start-from-a-freecad-analysis).
- Loads along an edge now work on solids and on meshes with curved (three-node) edges. Before, those edges counted as triangles of zero size.
- Open FreeCAD documents (`.FCStd`) in Pre-Processing. The parts their author left visible arrive in place, with their names and colours, and become Parts. The modelling history is not imported, and anything left out is listed.
- KKSS no longer closes when a geometry or mesh kernel hits a memory fault. The operation is tried once more on a fresh kernel, and if it fails again you get a message and keep your work.
- A model with a face the CAD kernel cannot process now opens. The face is left out of the view and named.
- Volumes, areas and centres of mass are now right for solids with an extruded or revolved spline profile. FreeCAD’s engine block example read 91 % too high.
- Find out whether a crack is safe with **Check and share ▸ Check a crack** on the Home screen: give a crack’s place, size and the material’s toughness. It copies the study with the crack in its mesh, and the run review says whether the crack grows. Without a toughness it gives the stress intensity and no verdict. See [Checking a crack](./doc/guide/problemtypes.md#checking-a-crack-in-kkss).
- Put a flat crack into a tetrahedral mesh with **Edit ▸ Insert crack**, and read the stress intensity along its edge with **Results ▸ Analysis ▸ Stress intensity…**.
- Warn before a large 3D structural run whose linear solver is left on automatic. Kratos then uses a direct solver: one case with 146,000 unknowns took 5 GB and had not finished a load step after three minutes, where AMGCL took two seconds.
- Keep round faces round when refining a mesh or making it quadratic: choose **follow round faces**, or give the CAD file, under **new nodes** in the Refine form. New nodes no longer sit on the straight chords of the old mesh.
- Join shells whose nodes do not match along their common edge with **Edit ▸ Sew open borders**. It lists and draws the borders it would join before you apply.
- Cut results around a hole, or with any cylinder, sphere or box, in **Results ▸ Field ▸ Round or box cut…**. Click a hole or shaft to take its axis and radius, and read the cut laid out flat as angle against length.
- Draw lines along the principal stress in **Streamlines**: tension in red, compression in light blue. They show how a load runs around a hole or into a support.
- Add **Particles on a structure (DEM)**: balls, rocks or grains that hit a shell or solid which bends. The run review shows the contact force, the movement and the impulse. A particle that gets through the structure fails the run instead of leaving a result that looks valid. A [ball on a plate](./doc/guide/tutorial-ball-on-plate.md) is published as a benchmark.
- Give particles an **Initial velocity**, also over rigid walls.
- Accept thin shells and flat beams in FSI, CoSimulation and thermo-mechanical cases. **Generate** refused the shells and gave the beams a wrong section law.
- Run 3D cases whose mesh contains edges. Line loads now act on them, for example along the rim of a shell. Such cases used to fail when Kratos read the mesh, heat and flow cases included.
- Find the buckling load and the loaded frequencies of flat beam frames. They were refused, because Kratos's own 2D beam overestimates the load up to 16 times.
- Warn about misspelt solver settings before a run. When **Additional solver settings** holds something, **Preflight** compares the case with the defaults of the installed Kratos and suggests the likely key. It covers contact, coupled and CoSimulation solvers and most processes.
- Keep the body in view when a mesh has conditions on part of its surface. One loaded face, line or node hid the whole solid.
- Open flat models face-on. A frame in the XZ plane opened as a single line.
- Show the fitted axis and the force of bearing, gear and belt loads with **Show conditions on model**, before the case is generated.
- Add **Hinged ends**: members of a beam frame can turn freely at one or both ends, about one bending axis or both. **Generate** refuses a frame that the hinges leave loose and names a node that can move.
- Apply line loads on axisymmetric bodies to the whole circumference. They left out the factor 2πr, so results of such cases were wrong. Generate and run them again. A [stepped shaft](./doc/guide/tutorial-stepped-shaft.md) is published as a benchmark.
- Optimise the undeformed part. Masses, energies and their derivatives were taken on the deformed shape: a small error in steel, but soft materials could make a run diverge. The [MBB beam](./doc/guide/tutorial-mbb-beam.md) is published as a benchmark.
- Fit the view when a result opens. Most models opened far off-centre until **Reset**.
- Show whole numbers in the colour-range and threshold fields. Long ones were cut off before their exponent.
- Solve electrostatic cases with the new Electrostatics problemtype. The Problemtype panel, run reviews and their exports show the capacitance, charge, energy and largest field. [Two charged spheres](./doc/guide/tutorial-two-spheres.md) are published as a benchmark.
- Compute how hot conductors get from their current with the new Resistive (Joule) heating problemtype. The resistance can depend on temperature. Run reviews show the resistance, currents, heat and highest temperature. A [heated wire](./doc/guide/tutorial-heated-wire.md) is published as a benchmark.

- Correct thermal cases on quadrilateral, hexahedral, wedge and pyramid meshes. Kratos could finish a steady one with meaningless temperatures, so the case mesh is now cut into triangles or tetrahedra.

- Keep the conductivity of each material where two materials touch in a thermal case. The mesh layer beside the interface used the value of only one of them. Run affected cases again.
- Conduct heat correctly in thermo-mechanical, buoyancy and conjugate heat transfer cases. Hexahedral meshes and touching materials gave errors of up to 2 K in a simple bar between 300 and 400 K. Run affected cases again.
- Add **Shorten failed load steps**: a static step that does not converge is solved again in shorter cuts. A run that still fails reports the share of the load it reached.
- Correct dynamic runs of beams and shells. A swinging beam gained energy at every swing because Kratos leaves the rotations out of its time steps. Timoshenko beams for small displacements have no mass in Kratos and are refused in dynamic, eigenvalue and harmonic cases. Run affected cases again.
- Add **Rests on**, a support that pushes but does not pull, with an optional gap. Run reviews show which nodes still touch and the force on each floor.
- Record the energy balance of a dynamic run. Run reviews warn when the total energy drifts because the time step is too large, and **File → Plot Energy Balance…** draws the curves.
- Offer materials for thick shells on quadrilaterals again. None of the listed ones could run.
- Keep regions of a topology design solid or empty, such as the rims of bolt holes and the room a tool needs.
- Correct optimisation with limits. A run stopped at the first iteration when its limits already held, and Kratos rejected any other stopping criterion. Run affected cases again.
- Repair the kinematic plasticity, damage, plastic damage and J2 materials, which could not run with Kratos 10.4.3.
- Stop offering element and material pairs that crash Kratos or give a wrong force. A saved case with such a pair is refused with the reason: choose another element or law.

- Allow a face heat flux in thermal cases. The pre-solve check still blocked it after the case generator had been fixed.

- Keep the newest mesh attached to a study that was meshed more than once. The queue kept switching back to an older one, and also replaced a mesh attached by hand.

- Record a finished run once. Two overlapping checks of the queue could list it twice.

- Compute still-air cooling from the size of the whole surface. It used the size of each mesh face, so a finer mesh cooled too fast. Run affected cases again.

- Stop marking a solve as uncertain when a status check lands just as the solver ends.

- Draw and check 4-node shells and membranes as quadrilaterals. They were read as flat tetrahedra and reported as bad elements.

- Find the load at which a part buckles, and its frequencies while loaded. The Problemtype panel, run reviews and their exports show the results, warn about a load factor under 1 and say why a run has none.

- Publish a [buckling column](./doc/guide/tutorial-buckling-column.md) and a [vibrating bar under load](./doc/guide/tutorial-loaded-bar.md), checked against Euler's formula and published frequencies.

- Export field comparisons as offline HTML with embedded JSON. Check aggregate norms from unrounded directional sums and distinguish unsampled overlap from zero difference.

- Trace the largest sampled field difference to both input triangles, their nodal values, interpolation weights and model revisions.

- Compare Mok wall stiffness and tip motion across mesh refinements. Correct the reported peak time from 8.5 s to 9.0 s in the example gallery.

- Check force, moment and virtual work on unequal fluid and solid interface meshes during scheduled verification.

- Check circular pipe startup, Darcy friction and mass conservation against analytical flow rates in scheduled verification.

- Verify transient wall cooling against the plane-wall solution with separate mesh and time refinements and an energy balance check.

- Add searchable GPU and OpenMP cavity projects to the example gallery and a command to compare all 121 nodes with the matching Kratos reference.
- Show the JavaScript problemtype warning only for downloads containing local problemtype files.

- Enable vectorized CFD case generation for GPU and OpenMP with the shared Fluid Dynamics problemtype.
- Include the spatial Timoshenko bending sign correction and explicit CrLinear bending release reporting.
- Update the VTK-wasm renderer to 9.7.20261227, and `ws`, which `pyodide` uses, for a high-severity advisory.

## [4.6.0] - 2026-12-30

- Plot static CrLinear beam forces and moments at quarter stations. Correct the 2D bending sign and identify missing Kratos outputs in Section Designer.
- Include solver-default preflight warnings, DXF section import checks and faster section analysis.
- Plan run separates linear and nonlinear solve histories, accounts for structural load steps and warns when smaller meshes mispredicted the largest measured solve. Sweep previews flag affected rows.

## [4.5.0] - 2026-12-29

- Bundle the merged CAD, Mesh and Problemtypes updates. CAD loop nesting and large Mesh section analyses now use KKSS-Common offline with scalar fallbacks.
- Check the Common runtime files before bundling and include the Wasm binary in the Flatpak probe.

- Add **Keep flat** for planar sections in 3D linear static cases, with automatic reference nodes and a measured planarity check.

- Share one top-level Problemtypes checkout between CAD and Mesh. Updating case definitions now requires a single submodule change.

- Assign inclined, radial or tangential roller supports in linear static cases and preview the blocked direction.

- Create and inspect linear multi-point constraints in Mesh mode, including weighted master components and constant offsets.

- Export local bending releases at shared frame joints and preserve the release lists and beam axes through Mesh saves.

- Add a king-post truss starter in CAD and review possible support locations by elevation with the assistant.

- Export a connected Kratos beam mesh from CAD frame skeletons with per-member sections, local axes and a handoff manifest.

- Select standard steel sections or import FreeCAD CSV profiles in CAD mode. Choose a through member at butt joints and ask the assistant to review open frame ends.

## [4.4.0] - 2026-12-27

- Set up a built-in simulation on named CAD Parts. Save the draft with the model and export a Mesh case alongside a single MDPA element mesh.
- Share the case editor and solver definitions through KKSS-Problemtypes. Preserve drafts when packing projects.

## [4.3.0] - 2026-12-27

- Pick project materials in CAD Parts or through the assistant. Preserve selections when packing and reopening studies.
- Use one up axis for newly opened CAD and Mesh views, including linked cameras.
- Preview affected region monitors alongside case settings before applying a Part rename. Refuse stale previews.
- Keep probe and selection fields readable in narrow windows.

- Mesh: **Show conditions on model** draws the point of a remote force and links it to the face; load-stepped results show the share of load on each step; the quality panel shows how a loose part can still move.
- CAD: the assistant’s drawing sheets take a parts list with balloons, hole dimensions and per-Part section hatching.
- Updated mesh to 6.12.0 and FlowGraph to 1.1.0, including companion file generation and preflight status.
- Fixed toolbar overflow at narrow widths in Spanish.

## [4.2.0] - 2026-12-26

- Added **Find command…** to locate and highlight toolbar and viewer controls without running commands.
- Integrated CAD-Preview 4.10.0 and mesh 6.11.0. The CAD Repair Mesh panel diagnoses defects and saves repaired STL copies. The assistant can use `diagnose_mesh` and `repair_mesh_surface`. The mesh build caches and retries VTK-wasm downloads.

- feat: the assistant can colour a mesh file open in Pre-Processing by one of its scalar fields (`app__view_field`).
- feat: **View ▸ CAD Beside This Mesh** shows a model beside the mesh exported from it, with the two cameras moving together.
- feat: **The pipe tee names its faces and takes thinner ends.** A tee added to a model with no Parts gets Parts for its wall, three ends and bore; **End wall**, **Tip wall** and **Taper** thin the ends for butt welding.
- feat: **3MF works with the CAD Pre-Processing panels.** Mesh Health, region fit, Promote to B-rep, Repair, Fit to CAD, draft and printability read the meshio++ boundary surface.
- feat: the Keyboard Shortcuts window lists the mesh viewer's keys beside CAD's.
- feat: the assistant can choose the field, component and colour range a mesh view shows.
- feat: **CAD-Preview 4.10.x and mesh 6.10.0 integrated.**
- feat: **Shorter ribbons in both viewers** (CAD-Preview#246, VSCode-MDPA-Preview#286). Each section shows its everyday commands; click its name for the rest, and pin the ones you use. The CAD Model tab goes from over 60 buttons to 18. No command was removed, and command search still finds them all.
- feat: **One bar at a time.** While the ribbon is shown, the floating toolbar steps aside and its menus move into the ribbon's lists. The View and Advanced menus fold into groups.
- feat: two settings, **Ribbon Commands (Pre-Processing)** and **(Post-Processing)**: everyday commands, or every command on the bar.
- feat: the FE Mesh panel starts with **Remesh (MMG)** closed, beside Advanced settings and Refinement sweep.
- fix: operation icons all carry the accent colour, and the last white and grey browser-default buttons in the viewers follow the theme.
- fix: secondary buttons (Compute, Add set, Run) have an outline again, problemtype value boxes stay readable at the default sidebar width, and hiding or compacting the CAD ribbon resizes the 3D view.
- docs: the roadmap gains items from a review of FreeCAD and its parts library; screenshots, tutorials and the README animation show the new bars.

## [4.1.0] - 2026-12-23

- feat: **CAD-Preview 4.9.x and mesh 6.9.x integrated.** CAD gains a read-only variable sweep (Variables panel and `cad__sweep_variables`), drawing-sheet detail views through the assistant, and batch exports and mesh sweeps that can run on several kernel processes (new **Settings ▸ CAD Viewer ▸ Parallel Kernel Jobs** applies to the assistant's CAD server). Mesh adds `mesh_mass_properties`, `mesh_geodesic_path`, `mesh_critical_points`, OpenFOAM Lagrangian clouds (`.foamcloud` marker) and multi-threaded streamline traces and series scans. Both pools' worker bundles ship with the app; VTK-wasm is re-pinned to 9.7.20261220.
- feat: the managed Kratos runtime and the Docker image include `KratosGeoMechanicsApplication` 10.4.3 for the GeoMechanics (U-Pw) problemtype.
- Large analyses and preflight checks run in background workers, so the app stays responsive and several can run at once.
- Faster analysis kernels: interface overlap, field differences, mode comparison, wake spectra, edge audits and sensor CSV parsing now do much less work at large sizes. Uncertainty statistics and manufactured-solution levels moved to the Rust core. Uncertainty studies rank each column once, and restraint audits reduce their matrix in place.
- Linked six Kratos 10.4.3 benchmark downloads in KKSS-Examples and three-mesh comparisons for transverse end loading and insulated slab heating. Scheduled verification now checks both families.
- Fixed the tetrahedral temperature gradient calculation. Incomplete equilibrium evidence now blocks benchmark publication and convergence estimates.

## [4.0.0] - 2026-12-21

- feat: **Pre-solve preflight** (`app__study_preflight`, read-only) — checks a study's case settings against its MDPA mesh for missing or empty regions, missing or non-positive materials, floating or under-constrained bodies, reversed pressure faces and suspected mixed units; a check that cannot run reads `incomplete`, never `ready`.
- feat: **Solver diagnosis and derived retry** (`app__run_diagnose`, `app__queue_derived_retry_preview`, Home's **Diagnose** and **Derived retry** buttons) — classifies a finished run from its receipt and convergence monitor and previews a retry as a new study with a settings diff; nothing is enqueued or retried automatically.
- feat: **Three-mesh analytical verification cases** with passed/failed/indeterminate status, stale-input and raw-result checks; the new static cantilever and heated-slab series are not yet solver-verified, so their convergence is withheld.
- feat: **Viewer sidebars** (cad/mesh submodules) — panel-tab navigation updates, a panel-tabs toggle in the menu bar, an eased orientation-cube camera, and hidden scrollbars with edge fades marking clipped content.
- fix: the mesh viewer's **Use panel tabs** button can be clicked; KKSS's floating menu bar let the click fall through to the ribbon tabs.
- feat: **Upstream Kratos examples imported** — 12 input-only cases from KratosMultiphysics/Examples, with CAD geometry reconstructed for the planar and beam cases; a standalone KKSS-Examples repository can be exported (`npm run examples:export`), tutorial pages and the index embed pre-run captures, and imported Kratos READMEs stay static with all case downloads listed in the guide.
- feat: **Unified viewer styling** — shared KKSS viewer styling with live interface palettes, both navigation-cube updates pinned, FE Mesh quality-gate and Variables toolbar styling refreshed (cad/mesh submodules updated); the Parts picker hides Part Role and 1D Axes by default and the mesh submodule points at the Python harmonic Rayleigh mirror.
- fix: Project Hub light gallery stage matches the simulation previews.
- docs: CAD geometry screenshots refreshed; roadmap reorganized around engineering outcomes, dependency gates and testable proposals, with tables readable on narrow screens.

## [3.18.0] - 2026-12-20

- feat: **CAD-Preview 4.5–4.8 and VSCode-MDPA-Preview 6.8–6.9 integrated** (both now declare meshio++ `^21.3.0`, closing the pin skew; staged 21.3.0 tree and format counts unchanged). Policy grows to 505 rows (141 CAD + 76 mesh + 4 mcp + 159 app + 113 kratos + 12 pdf) by classifying the six new CAD tools `list_frame_profiles` (read) and `cut_to_symmetry_half`, `frame_cut_list`, `import_dxf`, `shrinkwrap_mesh`, `sketch_dimension` (write, scoped path rows added).
- feat: **CAD host seams for the new release.** `cadPreview.frameProfileLibraryPaths` (new CAD Viewer setting) feeds the merged frame-profile table posted on viewer open; the Sketch panel's click-to-place creation, drag-to-move, reference-image underlay and Dimension tool are ported (`sketchCreateRequest`, `sketchUnderlayRequest`, `sketchDimensionRequest`, `sketchSolveRequest.drag`/variable values, `sketchState.canDraw`); mid-surface ops auto-create `thicknessMm` Parts into an empty Parts sidecar and post re-based `midSurfaceFacts`; Part `thicknessMm`/`symmetryFraction`, handoff sections/symmetry fraction, placement-aware STEP reads and deterministic named-Part STEP colours ride the submodule protocol. Upstream adds scan-cleanup Mesh Ops, mesh-format `show_preview`, expanded sketch constraints, expanded Rust/WASM cores (CAD `cad-core` and mesh `mdpa-core`) and the English/Spanish CAD webview string catalogue following the app language. Mesh 6.8–6.9 needs no host or markup change and fixes WASM parse-abort stream closing.
- docs: `cad-mode.md`, `getting-started.md`, `development.md`, `roadmap.md`, `README.md`, `doc/index.md`, configured settings reference and `AGENTS.md` updated for the integration.

## [3.17.0] - 2026-12-20

- feat: **Help ▸ Manual bound to `F1`, context help moved to `Shift+F1`.** The Help menu's manual entry is now labelled **Manual** (window title unchanged) and opens the documentation site index; reopening the manual window without a page navigates back to the index before focusing. **Help for This Screen** moves to `Shift+F1`, with the keybinding table, shortcut documentation, docs prose, e2e harness and task-state fixtures updated.

## [3.16.0] - 2026-12-20

- feat: **Workflow numeric kernels ported to Rust/Wasm** in `crates/kkss-core` and dispatched through `workflows/kkssCore.ts`: wake FFT/Hann-spectrum/autocorrelation statistics, fatigue turning-point/rainflow/S-N damage, periodic scalar-transport profile metrics, nonmatching-interface triangle-clipping overlap, field-differences overlap/interior-sample mapping, load-resultant closed-surface edge/winding/volume audit, mode-tracking mass-weighted MAC matrices and the experimental-alignment sensor CSV parser. Every caller keeps a TypeScript `*Ts` oracle/fallback, `test/workflowWasmParity.test.ts` pins Wasm-vs-TypeScript parity, and `npm run bench:wasm` adds `workflow-wasm-parity` benchmark rows; the committed `kkss_core.wasm` was rebuilt and documentation updated.

## [3.15.0] - 2026-12-19

- feat: **CAD-Preview 4.2–4.4 and VSCode-MDPA-Preview 6.5–6.7 integrated** (meshio++ 21.3.0 staged; cad pin skew reopened at `^21.2.0`, runtime parity tests remain the gate). New CAD settings/tools reach the app: `cadPreview.detailEdgeAreaRatio` (Hide detail edges), VRML export for B-reps, host-comparable Collada/AMF/USD/VRML/FBX (`.3mf` is the one remaining display-only Pre-Processing format), recommended/acoustic/physics size presets (`recommended_mesh_size`, narrow-region sizing, curvature elements, structured grading, Size map pick), 3-D `add_text` with the staged OFL Barlow font, sketch trim/extend with arc/circle constraints and solver drag, named poses and checking-only revolute/slider joints (`set_named_pose`/`delete_named_pose`/`set_joint`/`delete_joint`, `check_pose_sweep`, Parts-panel pickers), B-rep refit (`rebuild_brep_from_surface`), `find_interfaces`, `find_small_features`, `show_preview` and explode/configuration-sweep recordings; mesh adds `companion_mesh_convert`, `companion_export_dataset`, `companion_compare_prediction`, early/block-wise large-MDPA LOD previews, gap-aware `resample` plots, persistent plot-cache directory shortcut, `.kkss-legacy-evidence.json` run binding verification and native polyhedral exterior-boundary plotting. Tool policy now covers 499 tools (135 CAD, 76 mesh; 159 app-owned) with scoped path rows for the new sidecar-writing Tools.
- feat: **stable CAD Part identity and region carry-over closed.** Study simulation intent carries Part ids, former names and deleted Parts across re-exports (`simulationIntent`/`partIdentity`); region references now include saved monitors, view layers, earlier quantities, child variants and pending queued states, list non-MDPA regions through an adjacent handoff manifest or `mesh__mesh_info`, distinguish an id-backed rename from a delete+add while keeping name-only hints advisory, predict carry-over from the CAD Parts sidecar in a plan preview before an export replaces the mesh, and ask **Delete anyway / Cancel** before deleting a CAD Part any study still references.
- feat: **terminal launch mode for the mesh Problemtype Run action** (`kratos.run.launchMode: "terminal"`, default `"output"`). The shim implements `window.createTerminal` over the embedded node-pty terminal service with custom title, working directory and Kratos environment overlay; the run stays tracked through its sidecar and stop sentinel (progress/convergence/Stop, adoption of hand-started runs). `kratos.preview.autoSave` stays deliberately not applicable because KKSS never auto-saves.
- feat: **one canonical design layer in KKSS.** `design/ui-tokens.json` and `design/ui-recipes.json` are verbatim copies of both viewers' canonical files; `scripts/ui-tokens.mjs` (`npm run ui:tokens --write`) generates the token and all-eleven-recipe blocks of `kkss-ui.css`, and `test/styleTokens.test.ts` pins sibling equality, generator drift and the page token boundary. New `--vscode-*` variables from CAD 4.2–4.4 were added to `vscode-vars.css`.
- docs: **two-way thermo-mechanical verification closed** against mesh 6.4's real-solver acceptance (free/clamped expansion closed forms, plain-law refusal, steady staggered 300→400 K case within 0.04% of the analytic tip integral) and `problemtypes.md` now contrasts staggered feedback with sequential thermal loading. Roadmap items closed and renumbered to 13; `getting-started.md`, `cad-mode.md`, `mesh-mode.md`, `file-formats.md`, `known-limitations.md`, `development.md`, README, landing page, generated tool/settings references and `AGENTS.md` updated; configuration reference regenerated.

## [3.14.0] - 2026-12-19

- feat: **live MPI verification audit** (`app__run_mpi_verification_audit`, read): audits an MPI environment probe (`mpiAvailable`, Kratos/Trilinos/Metis modules), required 2/4-rank native live tutorial runs (`parallel_type: "MPI"`, succeeded matching receipts), threaded-baseline comparisons within tolerance with matching units, partition max/mean imbalance above 1.10 and up to four reducing weighted re-partition attempts, a partially-dead rank receipt that must read `uncertain`, and single-node-only multi-node scope; never launches MPI, solves, kills ranks or decomposes meshes.
- feat: **live scheduler verification audit** (`app__run_scheduler_verification_audit`, read): audits native live SLURM/PBS cluster solve and cancellation traces (expected `sbatch`/`qsub`/`scancel`/`qdel` commands, queued/running/terminal state mappings, checksum-verified outputs, succeeded exit 0, marker-before-signal trap-recorded cancellation), records unrecognized state spellings requiring `uncertain` mapping with no automatic retry, and never contacts a cluster or scheduler.
- feat: **accessibility acceptance audit** (`app__run_accessibility_acceptance_audit`, read): checks the 8-combination axe app theme×language matrix, both CAD and mesh viewer axe records (full language/theme coverage, zero violations, no upstream issue ids), per-platform manual screen-reader sessions with filed roadmap-linked findings, and implemented mesh forced-colours/CAD reduced-motion rules without running axe, browsers, viewers or screen readers.
- feat: **display-scaling and task-state acceptance** (`app__run_display_scaling_acceptance`, read): checks five task states across both themes/languages for long translated labels, keyboard traversal, reachable named/non-overlapping controls, canceled-dialog focus return, reviewed screenshots and semantic JSON digests, plus the eight device-scale×zoom matrix entries with terminal-toggle clicks; never launches Electron or writes review records.
- feat: **remote guided-workflow client acceptance** (`app__run_remote_client_acceptance`, read): audits a live native sshd record and native Windows/macOS clients across remote open/save, interactive tty shell, checksum-verified queued solve and cancellation flows, requires Windows OpenSSH connection sharing to be unsupported and not relied upon, records loopback hosts informationally and rejects claimed remote-UI port-forwarding/remote-WASM scope without opening ssh.
- feat: **macOS signing, notarization and hardened-runtime audit** (`app__run_macos_signing_audit`, read): checks workflow credential/notarization/hardened-runtime/unsigned-fallback records, DMG and ZIP Developer ID signature/hardened-runtime/notarization/staple/codesign/Gatekeeper records, and the enabled verified signed updater path with `releases-page` unsigned fallback without signing, verifying or contacting Apple.
- feat: **streamed-desktop sharing and resize acceptance** (`app__run_streamed_desktop_acceptance`, read): audits the x11vnc/TigerVNC native amd64/arm64 matrix (second-client rejection preserving the first connection, reconnect, CAD/mesh rendering, TigerVNC resize), verified Xvfb+SwiftShader defaults and required Electron flag agreement across entrypoint/smoke/e2eShared without starting VNC, containers or Electron.
- feat: **update-channel planner** (`app__plan_update_channels`, read): validates release tag/latest-linux.yml deb/rpm sha512 matches and About verification flags, previews review-only Homebrew cask, winget and AUR manifests from release metadata/checksums, records the signed apt+dnf repository decision (deferred signing key is a blocker) and checks Flatpak probe-only consistency without downloading, signing, publishing or writing.
- feat: **container and GPU acceptance audit** (`app__run_container_gpu_acceptance`, read): checks native live Docker and Intel/AMD GPU runner records (boot/login/stop/reconnect, offline Kratos import, MCP simulation, `/dev/dri` presence, eglinfo, supported iris/radeonsi/crocus driver, rendering/CAD/mesh/TigerVNC resize, clear absent-device wording), verified Xvfb+SwiftShader defaults and local type/unit/Go/YAML/docs checks without running Docker, GPU/EGL or test commands.
- feat: **Tauri host feasibility probe audit** (`app__run_tauri_feasibility_probe`, read): audits the `doc/tauri-migration.md` assessment reference, disposable `src-tauri/` prototype and working Electron comparison, Linux/macOS/Windows acceptance checks and measurement targets, and pass/partial/fail decisions, admitting a review-only phased plan only for a complete pass across all three platforms without building Tauri or Electron.
- docs: roadmap items closed and renumbered (16 remaining); getting-started engineering guide, known limitations, README, landing page, development guide, generated tool reference and `AGENTS.md` updated (484 policy rows, 159 app-owned tools).

## [3.13.0] - 2026-12-19

- feat: **runtime installer verification audit** (`app__run_runtime_installer_audit`, read): audits explicit native Windows/macOS/Linux x64/arm64 records for the managed Kratos runtime and uv bootstrap, accepts hash-locked `require-hashes` only on `linux/x64` and reports `weakerGuarantee` for `pinned-unhashed` targets elsewhere, flags mocked/emulated runners, failed imports/playback, unreported Python versions and unmatched runs, and never installs uv/packages or runs a solver.
- feat: **release-artifact self-test audit** (`app__run_release_self_test_audit`, read): checks per-target packaged self-test records (CAD/mesh fixtures, complete native menu with reasons, layout 720/1280/1920 px with injected off-page control, natural quit), required NSIS/DMG/deb/rpm/AppImage installers with cleared AppImage continue-on-error, and a `-kratos` tutorial solve; reports missing targets/installer records and blockers without launching packages/installers/containers.
- feat: **child-process environment audit** (`app__run_child_env_audit`, read): computes expected environments per launch kind from a declared parent environment using `externalProcessEnv` stripping rules (external programs, raw-environment Node MCP children with `ELECTRON_RUN_AS_NODE=1`, SDK-minimal hooks/project MCP), validates overrides and observed keys/values, rejects Windows `env-u` probes, requires `live-solve-receipt` with `liveSolve: true` for `localSolve`, and plans the per-platform packaged record path without spawning processes.
- feat: **Python/native debug session planner** (`app__plan_debug_session`, read): plans user-approved local attach, pending-load vs verified/mismatched module/buildId/symbols-digest identity, debugpy line and LLDB line/function/pending-library breakpoints with LCS source-edit remapping (moved/deleted/out-of-range conflicts), driver-first stop ordering/pid checks, explicitly shared native frames, approval-gated expressions and detach without killing user-owned processes; nothing attaches, sets, evaluates or detaches.
- feat: **trusted SSH development roots planner** (`app__plan_ssh_dev_roots`, read): maps local/remote roots by longest-prefix POSIX paths (unmapped/ambiguous reported), checks trust/fingerprint declarations and connected remote compiler/CMake/language-server/debug-adapter discovery, requires separate host-bound execution approval with `ssh -o BatchMode=yes` previews, compares root-redacted build identities and unit-matched reference results, and reconciles interrupted build processes before offering reviewed retries; nothing connects, builds, probes or retries.
- feat: **Git remotes and worktrees planner** (`app__plan_git_worktrees`, read): checks credential-helper usage for HTTP(S) with redacted embedded URL credentials, reports fetch history and incoming/outgoing commit previews, requires explicit per-remote confirmation for pushes (still never executing), guards branch changes against unsaved tabs/active runs/occupied or locked worktrees, previews worktree adds, runs line-based three-way merges with conflict markers and binary manual flags, checks large-file/LFS storage, and classifies interrupted pushes with retry only for reachable unchanged refs without a lock.
- feat: **authenticated team session audit** (`app__run_team_session_audit`, read): audits member roles and permissions, invitation expiry/revocation/role acceptance, device revocation authority and presence clearing, threaded messages linked to revisions, reconnect replay completeness vs duplicate/missing/unexpected/out-of-order/revoked-device delivery, reservation overlaps, sequential conflict-aware study edits, and reviewed handoffs with attribution; nothing sends, revokes, replays, reserves, edits or transfers.
- feat: **remote session companion planner** (`app__plan_remote_companion`, read): validates TLS-only self-hosted gateways and one-time pairing tokens, expiring scoped credentials (`read-progress`/`pause`/`cancel`/`approve`), read-only solver/agent progress visibility, reconnect and pending-decision notification plans, desktop-rule-aligned approval resolution with acting-device records, immediate revocation, stale-approval/replay/cross-project denial and hash-chained audit records; nothing pairs, connects, notifies, reads, acts, approves or revokes.
- feat: **figure and table recipe audit** (`app__run_figure_recipes`, read): validates source run digests, measurement metadata, ordered transformations (`convert-unit`/scale/offset/normalize/absolute/negate/filter/sort-x/moving-average), axis limits/scales, accessible palettes (contrast and simulated colorblind DeltaE) and annotations; previews inline SVG, JSON/CSV table and print-resolution raster dimensions, explains transformations and export choices, and compares relocated-project plotted values, units, paths and digests without writing or rasterizing anything.
- feat: **contact, friction and joint verification** (`app__run_contact_verification`, read): tracks initial gap/penetration/contact pressure/stick-slip/reactions/accumulated frictional dissipation across load steps, flags negative/open-leakage/pressure mismatch and tied/frictionless/frictional violations, reports normal/tangential balance residuals and affected contact pairs, computes inclined-plane Coulomb thresholds with cohesion, verifies block states around the threshold and compares repeated interface refinement levels without running a solver or meshing.
- docs: roadmap items closed and renumbered (26 remaining); getting-started engineering guide, known limitations, README, landing page, development guide, generated tool reference and `AGENTS.md` updated (474 policy rows, 149 app-owned tools).

## [3.12.0] - 2026-12-19

- feat: **case setting to implementation trace** (`app__run_case_implementation_trace`, read): resolves a ProjectParameters.json process or solver setting through its Python factory, binding and C++ source locations, compares registry and selected-build parameter schemas (added/removed/changed fields with enum/default details), reports required/type/enum/undeclared parameter issues and build-default completion, labels ambiguous duplicate class names and unavailable applications, and never runs Python or edits files.
- feat: **complete component registration planning** (`app__plan_component_registration`, read): previews CMake, application-registry, Python-binding and test insert-after-marker edits with contextual diffs and rollback base revisions, treats one already-registered component as an idempotent no-op, blocks missing/ambiguous markers and duplicate registrations, rejects stale expected revisions before apply, and evaluates supplied build/minimal-case/load validation evidence without editing or building.
- feat: **safe multi-file refactor planning** (`app__plan_multi_file_refactor`, read): previews language-server-style rename hunks across roots including closed, dirty and generated snapshot files, rejects invalid/overlapping ranges, expected-text mismatches and stale revisions, requires per-file accept/reject review, embeds original/proposed text and digests in a deterministic journal for undo after restart, and simulates interrupted writes with external edits to report rollback/resume guidance.
- feat: **cross-project Obsidian link repair** (`app__plan_link_repair`, read): previews wiki/embed and Markdown/image repairs when notes, directories or attachments move across projects, preserving aliases, heading/block anchors, labels, titles and fenced/inline code; reports duplicate-filename ambiguity and unresolved links as blockers requiring per-file review; never reads/writes vault files.
- feat: **paper library and citation reconciliation** (`app__run_paper_library_reconcile`, read): parses explicit BibTeX/Better BibTeX, CSL-JSON and Zotero JSON exports, retains stable/protected citation keys, groups preprints/accepted papers/corrections/retractions, reviews duplicate-DOI metadata conflicts and key collisions before merging, round-trips BibTeX with accented names and protected keys intact, and never performs external lookups without consent.
- feat: **PDF evidence anchoring and reading queue audit** (`app__run_pdf_evidence_audit`, read): anchors highlights to document digest/page/bbox/quoted blocks, handles rotated pages and optional local OCR text with confidence flags, links anchors to methods/equations/open questions/claims, flags moved/ambiguous/unresolved/out-of-bounds anchors and stale digests for review with re-anchor proposals, orders unfinished reading items and withholds quoted excerpts unless explicitly authorized.
- feat: **lab notebook and decision history** (`app__run_lab_notebook`, read): audits explicit hypothesis/experiment/decision/negative-result/weekly-review records (decisions with linked entries, rejected approaches, follow-ups with overdue flags and link issues), drafts editable dated experiment-note/weekly-review/negative-result Markdown preserving the original observation verbatim and linking the decision it changed, and reopens runs to recover original settings or report explicit missing/mismatched/unreported artifact inventories.
- feat: **cluster array and restart checkpoint planning** (`app__plan_cluster_arrays`, read): maps ordered campaign rows to SLURM/PBS array indices and per-row log paths, previews exact rows, resource requests and script directives, reconciles partially completed arrays after lost submission responses with duplicate-submission blockers and scheduler query hints, proposes restarts only for failed rows, and checks checkpoint checksums and mesh/solver/row compatibility while refusing incompatible checkpoints.
- feat: **reviewed vault and source patch preview** (`app__run_patch_review`, read): shows per-file unified-style hunks with paths, roots, base/current revisions and accept/reject decisions, keeps search grants separate from write approval, rechecks writeGrant approval/expiry/root scope, changed/missing files and out-of-root paths at apply time, simulates applying only the accepted conflict-free subset while leaving rejected/pending/conflicting files untouched, and returns accepted paths, conflicts and beforeText undo steps.
- feat: **isolated agent experiment planning** (`app__run_agent_experiments`, read): assigns each task a unique branch/worktree, output directory, model, tool allowlist and time/cost ceilings, checks usage and allowlist violations, compares tests and numeric quantities with a base revision (missing values stay null, unit mismatches are refused without conversion), detects overlapping changed files, records cancellation requests, gates integration to a completed fully reviewed non-cancelled patch with no active overlap (cancelled overlaps reported separately), and returns advisory cleanup steps without starting/cancelling agents or merging anything.
- docs: roadmap items closed and renumbered (36 remaining); getting-started engineering guide, known limitations, README, landing page, development guide, generated tool reference and `AGENTS.md` updated (464 policy rows, 139 app-owned tools).

## [3.11.0] - 2026-12-19

- feat: **dependency lock and offline replay audit** (`app__run_dependency_lock`, read): traces driver/JSON/material/mesh/sidecar/solver dependency edges, requires declared dynamic files and reports unresolved references, hashes canonical lock entries with SHA-256, verifies optional Ed25519 publisher signatures against trusted active/retired/revoked keys (rotation-compatible retired keys accepted, revoked/unknown/tampered refused), previews approval-required cache-repair/install entries by locked digest, and decides pinned/offline replay against upstream changes (ignoring changes only for intact cached pinned digests; refusing changed or uncached requirements); never fetches, installs, repairs or executes.
- feat: **selective result transfer planning** (`app__plan_selective_transfer`, read): selects a model, scalar history and chosen time steps (optionally full fields), reports unavailable selected artifacts and partial-availability behavior, transfer/disk/quota estimates, verifies received chunks for deterministic resume, rejects corrupt chunks and marks all stale chunks on source replacement so mixed revisions cannot open complete, checks destination conflicts, and previews atomic finalization steps plus temporary cleanup candidates; never transfers, writes, deletes or opens files.
- feat: **build identity and full checkout acceptance** (`app__run_build_identity_check`, read): hashes a canonical build record (source revision, local changes, compiler, CMake cache, enabled applications, Python ABI, platform, loaded library paths), compares expected values and reports mismatches with redacted paths, evaluates clean/incremental attempts per platform including custom-application and Windows MSVC-discovery evidence, detects a deliberately shadowed module before solving, and requests a confirmed rebuild when evidence is incomplete or mismatching; never builds, loads modules or solves.
- feat: **portable multi-root workspace profiles** (`app__run_workspace_profile_check`, read): exports a sanitized portable profile with root/build/application/launch/alias templates while keeping trust grants, credentials, private vault locations and machine paths local, reopens under a new home with root/application remappings, verifies markers/applications/launch programs against supplied files, flags relative references escaping roots and literal absolute-path portability warnings, and lists review-required mapping suggestions; never reads files, applies mappings or launches anything.
- feat: **test explorer and numerical regression bisection** (`app__run_regression_bisection`, read): groups CTest/Kratos-Python suites by application, resolves test selection and advisory lldb/debugpy debug templates, scans revision histories against combined absolute/relative tolerance for the first regression while tracking compile/unbuildable failures and flaky mixed outcomes separately, summarises good/bad intervals and unbuildable/flaky midpoints, and plans bounded confirmation-only bisection runs over sparse observations; never runs tests, builds or debuggers.
- feat: **storage retention by scientific value** (`app__run_storage_retention_audit`, read): classifies explicit checkpoints/raw fields/derived tables as protected (review/manuscript/running-job references or pinned evidence) or cleanup candidates with reclaimable bytes and a preview digest, evaluates cleanup selection against a prior preview to detect size/digest/reference/pin changes and block protected/stale selections while deletion stays a local user action, and verifies an archived run restored on a second machine by manifest digest/size; never deletes, archives or restores files.
- feat: **evidence-grounded literature review** (`app__run_literature_review`, read): builds a method/assumptions/datasets/error comparison table from explicitly selected papers or authorized-vault excerpts with populated cells linked to page excerpts, flags missing metrics/unlinked cells/conflicting definitions, detects and ignores instruction-like text embedded in excerpts as untrusted data, audits claims against populated/linked cells while preserving citations, and returns draft responses for author review; never searches, reads PDFs or submits anything.
- feat: **multi-file manuscript diagnostics** (`app__run_manuscript_diagnostics`, read): traverses explicit TeX include graphs for nested/missing includes and cycles, reports duplicate labels, undefined references, missing bibliography files/citations (BibTeX/Biber), missing figures and unreachable chapters, maps compiler errors/warnings and SyncTeX positions to source lines with proposed fixes, and flags failed/non-fresh builds whose older PDF is still visible; never compiles, reads files or edits anything.
- feat: **reviewer response workspace** (`app__run_reviewer_response`, read): preserves an immutable hashed submitted snapshot, maps reviewer comments to submitted/revised passages and page references, links commit/experiment evidence, validates draft passage/commit/experiment citations and author-confirmed resolution, flags unresolved comments after pagination changes or missing passages, and renders escaped Markdown/HTML response letters for author review; never edits files, creates commits or submits anything.
- feat: **archival research package and RO-Crate audit** (`app__run_archival_package`, read): builds RO-Crate 1.1 JSON-LD metadata with authors/ORCIDs, license, citation, file SHA-256 checksums, environment locks and figure recipes; previews private-note/credential/restricted-data/machine-path exclusions without leaking flagged content, audits completeness/rights metadata and offline recipe inputs, verifies clean-room replay records and computes a separate reviewed deposit plan requiring author confirmation; never reads/writes files, scans disk or publishes.
- docs: roadmap items closed and renumbered (46 remaining); getting-started engineering guide, known limitations, README, landing page, development guide, generated tool reference and `AGENTS.md` updated (454 policy rows, 129 app-owned tools).

## [3.10.0] - 2026-12-19

- feat: **uncertainty propagation and sensitivity** (`app__run_uncertainty_sensitivity`, read): generates deterministic seeded Latin-hypercube/Monte-Carlo designs from uniform/normal/lognormal/triangular marginals with optional Gaussian-copula/Iman-Conover rank correlations, reports cost/effective samples under maxSolves or budget truncation and reproducible sample digests for interrupted resume, excludes failed/null-output samples with reasons and pending indices, computes output means with normal-approximation confidence intervals, Spearman sensitivity rankings and binned first-order variance-based indices only for independent inputs.
- feat: **bounded calibration with held-out validation** (`app__run_calibration_validation`, read): fits linear-in-features material parameters by training-only weighted least squares with box bounds, reports training/held-out validation residuals/RMSE/MAE/max/R² and active bounds, exposes zero columns, eigenvalue rank/condition number, column and estimate correlations as non-identifiability, and never applies a material preset without separate approval.
- feat: **adaptive experiment selection** (`app__run_experiment_selection`, read): evaluates competing-objective surrogate candidates with error estimates and robust feasibility constraints, computes the Pareto front, ranks unsolved feasible Pareto candidates by a transparent performance-loss/uncertainty acquisition score, enforces hard maxSolves budget truncation/stop, and proposes confirmation-only batches (`confirmed: false`) with reason-bearing per-candidate records while starting no solve.
- feat: **reusable quantities of interest** (`app__run_quantity_interest`, read): replays stored region/frame/dimensions/field/unit/reduction/time-window/interpolation definitions across explicit datasets with differing entity ids, converts linear units and returns SI values, formulas/inputs/exclusions, and blocks comparisons with reasons for missing regions, dimension conflicts, incompatible units or missing exact-boundary frames.
- feat: **benchmark cards with independent replay** (`app__run_benchmark_card_check`, read): checks replay records against cards pinning solver name/version, reference calculation/value/unit, sampling rule, named point, load inputs and tolerances; detects solver/version mismatch, changed/added/missing load inputs invalidating old comparisons, location mismatch, unit conversion/incompatibility, missing observations and tolerance failures with raw-result references, and records reproduced-by/build provenance for passed checks.
- feat: **manuscript stale-evidence scan** (`app__run_manuscript_staleness`, read): scans Markdown tokens/links/images and LaTeX `\ref`/`\includegraphics`/`\input`/`\evid` references against declared tables/figures/scalars; distinguishes missing sources, changed recipes, superseded runs, deliberately frozen preserved results and unresolved targets, lists affected passages and review-required replacement suggestions, and preserves optional submitted snapshots as separate immutable digests.
- feat: **searchable simulation manifests** (`app__search_simulation_manifests`, read): normalizes schema-2 manifests and migrates legacy schema-1 flat records preserving single-file packages and older snapshots, returns bounded README previews, filters metadata plus memory/runtime limits, separates metadata-matching manifests with missing cost data into `missingCostData`, and flags measured/estimated/unknown cost sources with warnings.
- feat: **claims and contradictory evidence** (`app__run_claim_evidence`, read): requires reviewed links (only accepted links count; pending links require review; rejected links ignored), reports claim statuses and competing evidence, shows both results/sources for supporting-vs-conflicting pairs with converted/shared validity overlaps or outside-shared-range interpretations, and identifies claims depending on obsolete material curves with optional per-curve query answers.
- docs: roadmap items closed and renumbered (56 remaining); getting-started engineering guide, known limitations, README, landing page, development guide, generated tool reference and `AGENTS.md` updated (444 policy rows, 119 app-owned tools).

## [3.9.0] - 2026-12-19

- feat: **staged loading and prestress** (`app__run_staged_loading`, read): validates ordered gravity/preload/unloading/service stage chains with half-open restraint/load activation and expiry windows, per-stage deformation/stress/history-variable state snapshots, continue/restart transitions (checkpoint presence, mesh/solver revision equality, declared/carried/lost history variables and fields, unsupported transfer reasons), split elastic path versus continuous solve per response with unit/missing/near-zero handling and tolerance, and plastic-coupon irreversible plastic-strain retention/stress reduction through unloading; includes a preload sequence example with restart checks and limitations.
- feat: **fracture mechanics benchmark studies** (`app__run_fracture_benchmark`, read): evaluates explicit stationary edge-crack contour energy-release-rate values for a single-edge-cracked tension plate, recovers reference mode-I K_I using the declared plane-stress (`E`) or plane-strain (`E/(1−ν²)`) effective modulus, compares successive contours/refinement levels with spread/reference tolerances, rejects boundary/material-discontinuity/missing-output contours with reasons, renders an inline SVG convergence plot, and documents the cracked-plate reference table.
- feat: **free-surface and inundation benchmarks** (`app__run_free_surface_benchmark`, read): checks shallow-water/two-fluid lake-at-rest preservation, gauge front arrivals against the applicable analytical interval before reflected-wave cutoff with excluded post-reflection samples/times reported, dam-break wet-area/volume drift conservation, declared wetting thresholds/reconstruction methods, threshold-sensitivity rows and cross-case/formulation comparisons; documents lake/gauge/dam-break examples, gauge placement and mesh-dependence caveats.
- feat: **particle and large-deformation validation** (`app__run_particle_validation`, read): validates DEM drop/rebound restitution against declared rebound height, kinetic/potential energy balance with cumulative dissipation, unresolved particle loss and wall impulse histories; validates MPM material-point mass conservation, particle loss, energy balance and wall impulses across frames, normalized runout convergence over successive resolutions and optional reference runout; carries method-specific assumptions with each comparison and documents DEM/MPM reference setups and tolerances.
- feat: **reduced-order model validity maps** (`app__run_rom_validity`, read): partitions full-order snapshots by parameter region and trajectory before training, flags/excludes held-out trajectory leakage from training, reports training coverage envelopes, compares held-out field-norm/peak-response prediction errors with tolerance and missing-prediction summaries, computes speedup including offline cost plus break-even query count (and never-recovered case), detects queries outside parameters/loading-regime/mesh coverage and recommends a confirmed-only full-order fallback; documents coverage, break-even and failure cases.
- docs: roadmap items closed and renumbered (64 remaining); getting-started engineering guide, known limitations, README, landing page, development guide, generated tool reference and `AGENTS.md` updated (436 policy rows, 111 app-owned tools).

## [3.8.0] - 2026-12-19

- feat: **load cases, combinations and envelopes** (`app__run_load_combinations`, read): declares permanent/variable/accidental cases with signed factors, sign rules, exclusivity groups, stiffness revisions and response units; previews factors/exclusions/solve counts; superposes compatible linear responses Σ f_c R_c with missing/null/unit conflicts left null with reasons; requires dedicated solves for changing contact, plasticity or geometric nonlinearity and rejects mismatched-revision direct solves; compares matching direct solves against linear responses within tolerance; returns min/max governing combinations per response and a full table plus worked combination-table example.
- feat: **manufactured-solution verification suite** (`app__run_manufactured_solution`, read): generates analytic source terms, Dirichlet boundary values and end fluxes from declared polynomial/harmonic exact fields for 1D diffusion (-κu''=f) and axial elasticity (-(EA)u''=f), solves uniform P1 finite elements with Gauss source quadrature, reports integrated L2 and energy errors/observed rates against expected P1 orders 2/1, exposes opposite-sign solutions from a forcing sign flip with explicit sign-error findings, and documents the derivation and pinned 4/8/16/32-element example table.
- feat: **buckling and post-buckling paths** (`app__run_buckling_path`, read): separates linearized eigen critical load factors from nonlinear equilibrium paths, recovers Euler's pinned-column load π²EI/L² across refinements with error percents/rates and eulerRecovered, scales a selected imperfection shape to physical ±amplitude, compares positive/negative branch peaks and limit points, detects load limit points with converged-point traversal under arc-length/pseudo-arclength while warning load-control/unsupported methods, reports post-limit ranges and explains why eigenvalues alone never establish ultimate capacity.
- feat: **nonmatching interface verification** (`app__run_nonmatching_interface`, read): inspects source/target facets, normals/flipped facets, alignment, units, projected triangle-clipping overlap/covered fractions/uncovered areas and unmapped facets; checks explicit mapping weights for constant/linear coordinate reproduction and traction resultant force, moment about origin and interface work conservation; reports unavailable conservation reasons, failed targets/tolerances and compares consistent versus conservative transfer, including a coarsening and an offset-patch example.
- feat: **partitioned coupling convergence** (`app__run_partitioned_coupling`, read): compares fixed relaxation with Aitken/IQN-ILS/MVQN acceleration schemes at equal time-step grids, summarizing residual traces, subiterations, accepted/rejected/diverged/incomplete attempts, work totals/imbalance, rollback reconciliation of both participants to the last accepted time, first inconsistent exchange, reviewed retry proposals and subiteration/work comparisons, with an inline SVG plot of focus-step residuals, subiterations and work imbalance and documented termination rules/timeline.
- feat: **field differences on dissimilar meshes** (`app__run_field_differences`, read): compares scalar nodal fields on explicit 2D triangular P1 meshes at matched physical times in reference or deformed coordinate frames; reports triangle-clipping overlap/uncovered fractions, unmapped sample counts/fractions/area estimates/examples, separate gradient-jump interpolation-error estimates and RMS/mean/max field-difference norms with max difference location and per-direction stats; supports masking removed regions, recovers zero difference/interpolation for the same linear field on dissimilar triangulations, and quotes coverage alongside norms.
- docs: roadmap items closed and renumbered (69 remaining); getting-started engineering guide, known limitations, README, landing page, development guide, generated tool reference and `AGENTS.md` updated (431 policy rows, 106 app-owned tools).

## [3.7.0] - 2026-12-19

- feat: **material point test bench** (`app__run_material_point_bench`, read): runs explicit 1D strain/temperature histories through linear-elastic, bilinear-hardening (radial return with hardening modulus `H = E·Et/(E−Et)`) and elastic-perfectly-plastic laws with thermal strain, stress/plastic/internal-variable/energy states, stress/plastic/energy curves and inline SVG, measured elastic slope/post-yield tangent/yield stress/permanent strain with explicit null reasons, and a strain-controlled coupon interpretation example.
- feat: **nonlinear iteration inspector** (`app__run_nonlinear_iteration_inspector`, read): aligns residual norms, increment norms, line-search factors, tangent rebuilds and active contact counts by step/attempt/iteration with missing fields kept null and availability flags, classifies residual traces as decreasing/increasing/oscillating/stagnating/diverging/flat/unavailable under explicit tolerances, preserves every rejected/diverged/incomplete attempt, and replays cutbacks with recovery and preservation checks.
- feat: **time-step selection and cutback policy** (`app__run_time_step_policy`, read): combines user bounds, temporal-accuracy maximum, Courant stability, nonlinear-iteration targets, output times and load discontinuities, names every candidate's kind and selected constraint, lands exactly on events (short load pulse between outputs), consumes accepted/rejected feedback with state rollback, nonlinear caps, growth and retry-limit/min-step/awaiting-feedback/max-attempts stops preserving the last accepted state and attempt history.
- feat: **mode tracking and harmonic response** (`app__run_mode_tracking`, read): pairs modes across design changes by mass-weighted MAC on compatible DOFs, treats frequency-degenerate repeated modes as subspaces with principal cosines/subspace MAC and dimension-mismatch flags, detects frequency-order mode crossings, flags ambiguous pairings/unmatched modes, computes influence-vector participation/effective modal mass with truncated-modal-mass findings and inline SVG plots, and evaluates an analytical damped oscillator or modal receptance with Hz frequencies, amplitude, wrapped/unwrapped phase and explicit conventions.
- feat: **design limits and governing events** (`app__run_design_limits`, read): evaluates signed max/min, absMax, band, duration-excursion and conservative combined acceptance rules with units and applicability ranges, traces every verdict to sampled evidence (first crossing, worst margin, governing case/time/location/source, violating samples), marks missing fields/incomplete runs indeterminate unless a violation is sampled, and compares additional higher-frequency probe samples against saved frames with bracketing saved frames kept distinct.
- feat: **section cuts and free-body equilibrium** (`app__run_section_cuts`, read): integrates stress-facet traction (`σ·n`) and internal point forces across cuts, transforms force/moment about a reference point into right-handed local axes and axial/shear/torque/bending components, compares against explicit isolated-side applied/reaction/inertia terms with residual scales/tolerances, lists every included term and unresolved contribution, marks equilibrium indeterminate for unresolved/omitted external evidence, and checks cantilever shear/bending plus reversed-normal sign balance.
- docs: roadmap items closed and renumbered (75 remaining); getting-started engineering guide, known limitations, README, landing page, development guide, generated tool reference and `AGENTS.md` updated (425 policy rows, 100 app-owned tools).

## [3.6.0] - 2026-12-19

- feat: **restraint and constraint audit** (`app__run_restraint_audit`, read): projects prescribed displacement directions onto each connected component's six rigid-body modes about its centroid, reports free/coupled/constrained canonical DOFs (Tx,Ty,Tz,Rx,Ry,Rz), surviving mode basis, implicated regions and constraint ids, detects contradictory values on the same nodal direction over overlapping closed time intervals (with direction sign folding), reports contact-dependent restraint as unresolved and excluded from rank, and distinguishes free-free modal components from floating static ones; includes a roller-beam, disconnected-body and free-free modal worked guide.
- feat: **spatial and temporal error budget** (`app__run_error_budget`, read): isolates spatial sequences (fixed timeStep/tolerance), temporal sequences (fixed meshSize/tolerance) and iterative sequences (fixed mesh/time, varying tolerance), reuses Richardson/GCI for conservative error bands with oscillatory/non-asymptotic withholding, measures iterative error against the tightest supplied tolerance, builds a linear error budget at common physical times against an explicit absolute/relative-percent target (incomplete budgets never pass), identifies the dominant share, flags strong spatial-temporal interactions across timeSteps/meshSizes, and recommends the next refinement with predicted error and measured cost growth; includes a manufactured transient-field case.
- feat: **near-wall resolution and turbulence audit** (`app__run_near_wall_audit`, read): computes kinematic viscosity, friction velocity and y+ from wall distance with wall shear/friction velocity or explicit y+, classifies area-weighted below/in/above/unresolved y+ fractions by patch and overall against treatment ranges (low-re 0–1, wall-function 30–300) or user/patch yPlusRange, reports area-weighted mean/median/min/max distributions, missing wall shear/unresolved area, near-separation area and measured-basis wall-distance sizing suggestions (explicitly not pre-solve predictions), and compares successive meshes on outside-range fractions, mean-y+ ratio, unresolved/treatment fractions and patch-set changes.
- feat: **adjoint gradient verification** (`app__run_adjoint_gradient`, read): compares a supplied adjoint derivative with central finite differences across perturbation sizes, preserves design-variable scaling (scaled derivatives and relative steps), carries mesh-quality and convergence evidence per adjoint/perturbation, flags and excludes perturbations changing topology or contact state or degrading/failing convergence, recovers observed truncation-error orders against expectedOrder/orderTolerance, detects round-off cancellation at the smallest step, picks the best usable step and assesses explicit absolute/relative tolerances without dividing by a zero adjoint derivative.
- feat: **stress recovery and singularity checks** (`app__run_stress_recovery`, read): compares integration-point, extrapolated and nodally averaged stress values by point and stratified by material, reports maximum per recovery method and global maximum with its convention, flags and excludes mixed-material nodal averages (nodalAverageMaterials) to preserve discontinuities, and tracks peak/remote/path stress across mesh refinements with reported maximum convention, remote-stress stabilization, monotonic peak growth and growingPeakFlagged only while remote stress is stable, circular-hole convergence versus sharp re-entrant-corner singularity assessment, fixed-distance path convergence and optional reference Kt comparison.
- docs: roadmap items closed and renumbered; getting-started engineering guide, known limitations, README, development guide, generated tool reference and `AGENTS.md` updated (419 policy rows, 94 app-owned tools).

## [3.5.0] - 2026-12-19

- feat: **independent space and time refinement** (`app__run_refinement_study`, read): groups explicit sampled runs into fixed-mesh temporal sequences (`h = timeStep`) and fixed-timeStep spatial sequences (`h = meshSize`), matches physical sampling times across usable levels without interpolation, reuses the Richardson/GCI solver, withholds oscillatory/degenerate/non-asymptotic estimates with reasons, flags spatial steps coarser than the finest qualified temporal step, and reports qualified and excluded runs with a worked refinement table.
- feat: **engineering change review** (`app__run_change_review`, read): deep-diffs two explicit revision bundles (settings, materials, supports, region counts), compares geometry/mesh digests, solver revision and reference quantities (missing values stay null, mismatched units and near-zero references withhold deltas), links comments to changed paths or run ids, highlights a changed support condition even when both solves succeeded, separates changed inputs from changed outputs with a solver-revision caveat, and returns a Markdown draft review plus a two-clone exercise in the docs.
- feat: **load resultants and local frames** (`app__run_load_resultants`, read): integrates constant pressure/traction loads over explicit triangular/quad boundary facets into force and moment about a chosen origin globally and in a right-handed local frame, shows per-region contributions and pressure/side conventions, flags coverage mismatches, inverted faces relative to a normal reference and closed-surface inward orientation, with a hand-worked tilted plate and closed cube example.
- feat: **linear solver comparison bench** (`app__run_solver_comparison`, read): compares supplied direct/iterative solver records on one declared constrained system against explicit accuracy, observable and resource limits, ranks only passing candidates by total time with a fast-inaccurate solve failing accuracy, handles zero right-hand sides without dividing by zero, withholds ranking on singular systems and keeps missing metrics null, with an ill-conditioned diffusion example.
- feat: **scalar transport and numerical diffusion diagnostics** (`app__run_scalar_transport`, read): tracks injected/retained/discharged scalar mass and relative drift without near-zero division, bounds overshoot/undershoot, linear-interpolated front widths, circular-centroid phase error against wrapped advection, and amplitude retention/loss, comparing schemes only at matched physical times and Courant numbers while listing unmatched profiles, with a reproducible periodic Gaussian advection–diffusion case.
- docs: roadmap items closed and renumbered; getting-started engineering guide, known limitations, README, development guide, generated tool reference and `AGENTS.md` updated (414 policy rows, 89 app-owned tools).

## [3.4.0] - 2026-12-18

- feat: **experimental sensor alignment** (`app__run_experimental_alignment`, read): CSV time/value/uncertainty import with linear calibration, explicit value/time unit conversion and time origin, reviewed exclusion intervals, shared-support linear resampling inside `maxGap` with missing-interval reporting and suggested exclusions, probe rotation/translation and distance, and residual mean offset/RMSE/uncertainty statistics; includes a documented lab-data dictionary, downloadable synthetic CSV and residual plot.
- feat: **scaling and cost reports** (`app__run_scaling_report`, read): repeated timing medians and spread with warm-up exclusion, separate setup/solve/output phases, total-time/core-hour withholding when incomplete, strong/weak scaling efficiency, workUnits throughput speedup, partition imbalance, queue delay, peak memory, missing/partial metric reasons, bottleneck observations and an explicitly estimated next-size projection.
- feat: **dimensional audit** (`app__run_dimensional_audit`, read): converts explicit case inputs between `m-N-s` and `mm-N-s` systems and SI with explicit factors, flags untagged values for review, rejects unknown/incompatible units, and evaluates geometry/mesh scale checks including a thousandfold length-scale mismatch; includes a consistent-unit beam worksheet including density.
- feat: **hydraulic pressure-loss budget** (`app__run_flow_budget`, read): signed inlet/outlet flow, area-weighted pressure and mass-flow-weighted static/kinetic/elevation/total pressures, exact pressure-drop decomposition, pumping power, reversed/near-zero flux findings and an optional laminar Hagen-Poiseuille/Reynolds pipe check with complete pumping-power documentation.
- feat: **thermal resistance and hotspot budgets** (`app__run_thermal_budget`, read): signed generation/storage/conduction/convection/contact term balance by region and mechanism with area fluxes and contact jumps/resistance, temperature history hotspot location/time above a limit via linear interpolation, and layered/interface resistance networks including two-layer wall comparison and explicit interface resistance.
- docs: roadmap items closed and renumbered; getting-started engineering guide, known limitations, README, development guide, generated tool reference and `AGENTS.md` updated (409 policy rows, 84 app-owned tools).

## [3.3.0] - 2026-12-18

- feat: **engineering limits now include conservation balances** (`app__study_limits_set` `kind: "conservation"`): 2–12 signed saved-quantity and numeric case-setting terms with explicit origins, coefficients, shared units, sign convention, `maxAbsTerm`/`sumAbsTerms`/`fixed` normalization, tolerance and near-zero/absolute-tolerance handling; missing or null terms and mixed units stay not-assessed and a near-zero reference never divides by zero. Review verdicts carry every term's value, contribution and origin in the detail and JSON.
- feat: **uniaxial fatigue assessment** (`app__run_fatigue_assessment`, read): four-point rainflow counting with retained half cycles and sample indices, user-supplied stress-range S–N curves interpolated in log–log with no extrapolation, optional Goodman/Gerber mean-stress correction, Miner damage withheld when any cycle is out of range, and controlling cycles/formula/assumptions/exclusions/findings.
- feat: **unsteady wake statistics** (`app__run_wake_statistics`, read): inclusive time-window selection with discarded-sample reporting, irregular-sampling detection, equal-count block-mean stationarity, fluctuations, Hann-windowed zero-padded FFT peak frequency/resolution with near-Nyquist aliasing risk, normalized autocorrelation, and Strouhal number only from explicit positive length and velocity.
- feat: **incremental local vault index** for Studio Research: metadata-only cache of Markdown/BibTeX aliases, tags, front-matter properties, headings, backlinks and attachment references keyed by vault root digest, with mtime/size reuse, corrupt-cache rebuild, bounded walk limits, saved metadata queries in the UI/state store and metadata-filter search through `app__vault_search` under the existing session grant; deletion of the cache/saved queries on removing the vault and a 50,000-note benchmark (`npm run bench:vault-index`).
- feat: **session usage and reproducible record export** (`app__session_usage`, read; `app__session_record_export`, write preview/apply): per-turn provider/model/latency/tool time, persistent cumulative token/cache/cost totals and provider-reported quota windows from OpenAI-compatible/Anthropic headers (missing data stays unavailable, mixed providers disable pricing), sidebar and Session-panel readouts, and a redacted reviewed JSON record of models, inputs, actions and decisions with length/SHA-256 summaries only, written only after matching the preview digest.
- docs: roadmap items closed and renumbered; user/development guides, README, known limitations, tool reference and `AGENTS.md` updated (404 policy rows, 79 app-owned tools).

## [3.2.0] - 2026-12-18

- chore: update **CAD-Preview to 4.1.1** and **mesh to 6.2.0** (meshio++ 21.1.0 → 21.2.0, a runtime-only performance and memory bump with unchanged API and formats), both on their `kkss.dev` branches.

## [3.1.0] - 2026-12-17

- **Project Hub** adds simulation starters, versioned study snapshots, local Git controls, shared project files and team chat.
- **KKSS Studio** brings multiple Kratos source folders, interactive debugging and Markdown research vaults into one workspace.
- Drag tabs to reorder them or split the workspace to compare models side by side.
- Carry material choices and part roles from CAD into case setup. Reuse material presets from a project library.
- Set up two-way **Thermo-Mechanical** cases on a shared mesh. The generator still awaits end-to-end solver verification.
- Track an isovalue over time in Shape History, inspect constraint links and preserve polyhedral cells when exporting to VTU, MED, CGNS, Exodus, EnSight or OpenFOAM.
- Stream convergence reviews and use Rust/WASM kernels for live divergence checks, plot reduction, modal mass and Gauss-point probes.
- Rebuild all three WASM cores with Rust 1.100.1 in CI and check the packaged copies before publication. Update the Kratos MCP server to 0.10.0 and Manifold to 4.0.0.
- Fix a shutdown error dialog that could prevent KKSS from quitting.

## [3.0.0] - 2026-12-15

- chore: update **mesh to 6.1.0** — **VTK-wasm is now the default renderer** (9.7.20261206 re-pin, vtk.js retained as the legacy fallback; KKSS's registry row, menu radio and page rewrite follow upstream) — and **CAD-Preview to 4.1.0**, aligning cad's meshio++ pin to 21.1.0 so both submodules share the one staged tree. The mesh gitlink also carries KKSS's downstream fixes on `kkss.dev`: MDPA nodal vectors emitted per-component (Kratos 10.4.x segfaults on the tuple form), modal-harmonic eigen pre-stage composition, the buoyancy/CHT thermal model-part clone fixes, and wake conditions emitting no process.
- feat: **adaptive-refinement studies** — `app__queue_adaptive_preview` chains 1–10 adapt cycles as ordinary queue tasks over fresh studies (element-budget and lost-region refusals, quantity-tolerance stopping), with a Home **Plan adaptive refinement** form and a solver-verified L-bracket tutorial (tip deflection converging over three cycles); **warm-start sweep rows** chain through restart files.
- feat: guided solves can submit to a **batch scheduler** on the ssh host (`remote.scheduler`: slurm/pbs with partition/account/walltime/directives), captured onto the receipt and polled only when the on-host receipt is missing.
- feat: run review gains **model assumptions** (from recorded case settings + user notes) and **engineering verdicts** against user-entered limits (pass/marginal/fail, never worded as a safety claim); review/comparison exports render to **PDF** and can embed **report figures** from a saved report definition.
- feat: **Project panel** over the filtered project tree (`app__project_tree`): attach documents to the active study, inline rename/delete with sidecar and dependency handling, watcher-driven refresh. Layout grows up: **stacked right panels** on tall windows, **draggable persisted splitters**, persisted bounds/visibility and View ▸ Reset Layout.
- feat: the **command palette** (View ▸ Command Palette…, `Ctrl+K` outside viewers) searches the menu, settings (jumping to the row), tabs, recents, examples and the manual, lists and runs the focused viewer's presentation commands, and routes **F1** to the highlighted item's manual page; a **Keyboard Shortcuts** window lists menu accelerators and the CAD viewer's single-key commands, with validated `keybindings.json` overrides.
- feat: Jobs gains **one Runs surface** (MCP jobs, guided-queue runs and mesh RunManager runs merged with per-owner actions) and labels background MCP runs that carry no convergence record; the shell gains an **Alerts bell** and OS notices (settled plans, job outcomes, sync conflicts, updates, repeated view crashes).
- feat: viewer/host hardening — **3Dconnexion 3D mouse** over WebHID (node-pty remains the only native module), large-file guards (byte-size ask in CAD, header-count estimate in mesh), a renderer heap ceiling recorded in diagnostics, **WebGL context-loss** detection with a Restore-view offer, panel-aware **F1 help**, one **Navigation Preset** driving both viewers, and Pyodide staged so Python problemtypes load through the shipped servers.
- feat: the assistant sees more — focused-view **snapshots** and selection summaries in its context, presentation-only **view commands** (`app__view_commands`/`app__view_command`), and quantity-across-runs over saved definitions.
- feat: seven new **solver-verified tutorials** — thermal-stress trio (clamped/free/bimetal), plate-with-hole, eigen refinement levels + free-free bar, natural-convection cavity, conjugate heat-transfer channel, shake-table modal harmonic sweep, adaptive-L — with post-processing negative controls for all 16 cases, solver-side wrong-variant controls, and mesh-convergence evidence (observed orders + GCI) on the verification page.
- feat(web): the session gateway **serves workspace files itself** (`/files/`: list, download, CSRF-protected uploads); the File Browser companion is gone. About ▸ updates can now download and verify the deb/rpm package.
- refactor: the item-36 seam marathon — `cadHost.ts` 5,317 → 3,601 lines and `index.ts` 3,222 → 2,973, with every handler/flow/decision core extracted into pure, unit-tested modules (`cadExportText`, `cadPanels`, `cadLibraries`, `cadLoaders`, `tabRegistry`/`tabOrchestration`, `openPipeline`, `ipcDispatch`, `sessionRestore`, `settingsEffects`, `homeActions`, `focusedView`, `metaServerControl`, `tabCycle`, `recoveryPlan`) behind the existing interfaces — no behaviour change. A 2,000-line module ceiling (with the big three allow-listed) now keeps them from growing back; the task-state e2e corpus grew to 11 states and perf gained a tab-switch first-frame measure.

## [2.45.0] - 2026-12-15

- chore: update **CAD-Preview to 4.0.0** and **mesh to 6.0.0** (meshio++ stays 21.1.0 on the mesh side; CAD declares `^21.0.1` and resolves the same staged tree — the runtime parity tests remain the gate). 123 CAD + 73 mesh tools (380 policy rows).
- feat: CAD gains the **constrained-sketch** workflow (PlaneGCS via the newly staged `out/planegcs` tree, LGPL-2.0-or-later): `cad__solve_sketch` writes solved coordinates back into the edits sidecar, and the viewer grows Sketch/Curvature/Sheet Metal/Symmetry/Flow Volume panels plus a turntable export. New tools `cad__check_curvature`, `cad__find_symmetry`, `cad__inspect_step_pmi` (read), `cad__naca_section`, `cad__wing_from_sections`, `cad__create_wake_region`, `cad__extract_flow_volume`, `cad__unfold_sheet_metal` (write).
- feat: unedited STEP files now show their **PMI facts** read-only in the CAD viewer and auto-create Parts from **STEP layers/materials** when the Parts sidecar is still empty.
- feat: **kernel memory ceiling** setting (`cadPreview.kernelMemoryLimitPercent`, 0 off) also reaches the assistant's CAD tools as `CAD_PREVIEW_KERNEL_MEMORY_LIMIT_MB`.
- feat: mesh adds `mesh__mesh_adapt` (adaptive remeshing to a nodal field, optional CAD size map), `mesh__case_modes` (effective modal mass) and `mesh__mesh_frequency_response` (harmonic-sweep peaks), plus the `kratos.pythonCompanionPath` setting probed through `mesh_capabilities` (also wired to the assistant's mesh server as `MDPA_PYTHON_COMPANION`).
- docs: assistant prompt, CAD/mesh guides, format tables and `AGENTS.md` updated.

## [2.44.0] - 2026-12-13

- chore: update **CAD-Preview to 3.47.0** and **mesh to 5.45.0** (meshio++ 21.0.1 → 21.1.0), both on their `kkss.dev` branches.
- feat: the new **Rust/WASM compute cores** ship with the app: CAD's `cad-core` (compute worker, kernel/MCP worker and the viewer) and mesh's `mdpa-core` (viewer). The build fails if either is missing; TypeScript remains the runtime fallback.
- feat: the mesh page's security policy now always allows WebAssembly (as upstream does) and the host marks the page with `data-mdpa-core-base` when the core is staged; the VTK-wasm-only CSP rewrite is gone.
- feat: CAD **B-rep health** can run the sampled self-intersection check, and a new **Show STEP Face Colours** setting (`cadPreview.showStepColors`); the host's STEPCAF colour read is kept dormant for now because it crashed the kernel on the reload after a second File ▸ Save in CI, so colours are not yet shown in KKSS.
- feat: four **run guard** settings (`kratos.run.guard*`: wall-clock limit, divergence factor, plateau window and tolerance) for mesh-tracked runs.
- feat: Post-Processing now opens `.csg` (the active mode wins, like `.step`) plus Medit `.sol` / `.solb` solutions: 80 readable / 65 writable extended formats (114 / 74 suffixes, 138 routed associations).
- perf: guided-study review streams MDPA record counts through mesh's Rust scanner (text counter kept as fallback and oracle), and the diagnostics CRC uses Node's native `zlib.crc32`.
- docs: assistant prompt, guides, format tables and `AGENTS.md` updated; no new tool names (355 policy rows unchanged).

## [2.43.0] - 2026-12-11

- chore: update **CAD-Preview to 3.46.0** and **mesh to 5.44.0** (meshio++ 20.1.0 → 21.0.1). CAD fills prism layers into a full volume mesh. Mesh adds rule-defined SubModelParts that survive remeshing, headless `view_render`, shell/beam sections with local axes, MP4 recording, contact authoring, multi-stage analyses, time-dependent values and field-based initial conditions, plus 14 new readable and 11 new writable meshio++ formats (3MF reads natively and joins the active-mode overlap).
- feat: `cadPreview.ribbon` default stays on while upstream flips to off — the setting is now unmapped (`NOT_APPLICABLE`) like `kratos.preview.ribbon`, with no stored-value migration.
- feat: new assistant tool `mesh__view_render` (write, unscoped): headless PNG rendering of a saved view, served from the staged `out/media/` tree; without a Chromium it answers `supported: false`.
- feat: `<stem>.kratosrules.json` sidecar staged and synced like the view and monitor sidecars, so rule-defined parts survive cloud round-trips.
- feat: opening results lands on a multi-stage case's last stage (`lastStageOutputFolder`); guided contact solves ship `KratosContactStructuralMechanicsApplication` in the managed runtime.
- docs: format counts, routing and associations re-derived (79 readable / 65 writable, 113/74 suffixes, 138 routed); guides cover the new mesh and CAD capabilities.

## [2.42.0] - 2026-12-08

- chore: update **CAD-Preview to 3.45.0** and **mesh to 5.43.0** (meshio++ stays 20.1.0). CAD adds viewport-editable refinement regions, Part material/role/axes, cylindrical and spherical coordinate systems, several section planes and a section box, entity id labels, selection by id list, face grow/similar selection and simulation role glyphs. Mesh adds load-case combinations and envelopes, section resultants and stress linearisation, mode-shape animation, view templates, derived flow quantities, tensor invariants, temporal statistics and spectra, and pyramid quality metrics.
- feat: **Edit ▸ Undo / Redo now works on CAD tabs** (`Ctrl+Z` / `Ctrl+Shift+Z`), one edit-history step per request; a focused text field keeps its own undo.
- feat: **Single-Key Shortcut Overrides** setting (`cadPreview.keymap`).
- feat: four new assistant tools: `select_entities` (read), `mesh_section_resultant`, `mesh_linearize_stress` and `mesh_combine` (each asks first); 354 policy rows.
- chore: agent skills moved from `.claude/skills` to `.agents/skills`, and the submodule-integration skill updated.

## [2.41.0] - 2026-12-01

- feat: **live log, convergence and resource readout for queued solves.** Home's **Run output** panel displays a bounded 100 kB display-only tail of `stdout.log` (polled every 2 s while visible; remote solves read incrementally by byte offset over SSH via `remoteTailCommand`), the latest versioned convergence record (`step N, residual R`), and live solver process-tree CPU time and resident memory verified against the receipt's `startedAt` timestamp. Stdout remains display-only and never establishes convergence.
- feat: active queue tasks mirror into the bottom panel's **Progress** tab (`outputBus.progress`) with a cancel handler calling `app__queue_cancel` and guaranteed `finish` on every terminal or disappeared-task path.
- feat: `app__queue_inspect` accepts `tail: true` (with optional `taskId` and `maxBytes`) so the assistant can quote a failing or running solve's bounded tail, latest convergence step, and live resource usage.

## [2.40.0] - 2026-11-29

- chore: update **CAD-Preview to 3.44.0** and **mesh to 5.42.0** (meshio++ stays 20.1.0). CAD's Browser gives every unconsumed sketch its own row with per-helper Origin eyes, and the Document group shows the tessellation quality in use. Mesh adds per-case **Additional solver settings**, **Overridden** badges on shared-node condition cards, a dirty dot that follows the history, a Rust/WASM `mdpa-core`, and name completion in formula inputs.
- feat: **additional solver settings per case.** The Solution stage ends with one raw JSON box per solver document; the text is merged last with JSON Merge Patch rules (objects merge, other values replace, `null` removes), never touches materials or the driver, and refuses Generate by document and position when malformed. Preflight lists added paths and warns on overridden ones; `case_validate` reports `overrides`, `problemtype_describe` lists `solverDocuments`, and `case_write_state`/`case_generate` accept the `additionalSettings` map. Empty boxes leave generated files byte-identical (349 policy rows, unchanged).
- feat: **Rust/WASM MDPA core.** Parsing, writing, the mesh summary scan, element-quality metrics and boundary-skin extraction run in `mdpa-core` when staged (~2.2× faster metrics, ~5.4× skin extraction on a million cells), with the TypeScript implementations as fallback and test oracle. The build stages `out/mdpa-core/` and `mesh_capabilities.runtime.mdpaBackend` reports which backend loaded.
- fix: the mesh tab's unsaved dot now clears when undo returns the history to the save point — and with **Clear** — without dropping the redo tail or re-reading the file; a real **File ▸ Revert File** still reloads.
- fix: with the ribbon on, mesh mode's document chip now sits on the ribbon's tab row instead of a strip of its own above it, giving the viewport that row back.
- docs: the CAD and mesh guides cover sketch rows, tessellation quality, additional settings, the dirty-dot behaviour and the WASM core.

## [2.39.0] - 2026-11-16

- chore: update **CAD-Preview to 3.43.0** and **mesh to 5.40.0**, and **meshio++ to 20.1.0** on both sides. CAD gains the **meshio++ volume** FE engine: the exact B-rep surface (or a mesh source's own skin) is meshed, filled with octree tetrahedra and graded by meshio++'s `adaptVolume`. Mesh gains **Adapt tetrahedra (size field)** in Mesh Modification ▸ Remeshing, `adaptVolume` in the command line and `mesh_transform`, plus `computeNormals`, `decimateVolume`, the `findInterface`/`splitInterface`/`regionAdjacency` kernels and a contact-pairing tool.
- feat: **Adapt tetrahedra** remeshes a linear-tetrahedral mesh to a graded isotropic size field — edge collapse, split, swap and smoothing under a bound on boundary motion, keeping corners, ridges, regions and boundary tags. Tetrahedra inherit block, property, SubModelPart membership and element values from the nearest original one; the report lists tets/nodes before and after, edit counts, the least dihedral angle and the largest boundary movement.
- feat: the assistant gains **`mesh__mesh_contact_pairs`** (349 policy rows; 113 CAD + 66 mesh tools). It pairs a slave SubModelPart's nodes to a master SubModelPart's facets, names every unmatched node instead of inventing a zero gap, and writes all pairs to `.json`/`.csv` when given an `outputPath` — so it asks first.
- docs: the CAD and mesh guides cover the new engine, remesher, interface kernels and contact pairing, with screenshots of the meshio++ FE Mesh readout and the Adapt tetrahedra form.

## [2.38.0] - 2026-11-12

- chore: update **CAD-Preview to 3.42.0** and **mesh to 5.39.0**, and **meshio++ to 20.0.0** on both sides. CAD: sidebar Browser tree, Zebra display mode, mesh refinement regions, SVG/DXF import fixes, shortcuts sheet. Mesh: element/condition ID labels with a source selector, exploded view by SubModelPart, solver-oriented quality metrics, restart and MPI case options, `.sol` fields, tetrahedron check, and meshio++ 20 scan metrology and surface editing (sections, silhouette, clip, thicken/hollow, deviation, alignment, landmark registration).
- feat: **DXF** is now a readable and writable mesh format (65 readable / 54 writable extended formats) with a native file association.
- feat: the assistant gains 21 tools (`cad__check_tetrahedra`, `measure_mesh`, `analyze_deviation`, `mesh_sections`, `fit_cad_iterate`, `mesh__mesh_measure`, …; 348 policy rows). Tools that can write a file do so only to an `outputPath` and ask first.
- fix: the Post-Processing ribbon rendered unstyled with mesh 5.39.0 (its stylesheet misses one closing brace); the build now repairs it until upstream is fixed.
- docs: regenerated screenshots for the new viewer chrome.

## [2.37.0] - 2026-11-06

- fix: the embedded terminal no longer comes up empty when its shell fails to start. A throw from `pty.spawn` used to escape before the panel was sent its session list, so no terminal appeared (the macOS release self-test timed out waiting for it). The session is now shown as exited with the usual restart prompt, the error is logged, and node-pty's macOS `spawn-helper` is made executable if packaging dropped the bit.
- fix: the e2e process-tree cleanup uses a `ps` invocation that macOS accepts.

## [2.36.0] - 2026-11-06

- fix: the release self-test (`tools/e2e/packaged.mjs`) launches with the native Metal ANGLE backend on macOS instead of SwiftShader, whose Vulkan initialisation fails on the macOS arm64 runner and left both viewers without WebGL. No functional change to the app.

## [2.35.0] - 2026-11-06

- chore: update **CAD-Preview to 3.40.0** and **mesh to 5.37.0**. Both add the optional ribbon settings described below; no other upstream changes.
- feat: **ribbon in Post-Processing (mesh) mode**, on by default, plus a matching **Ribbon** setting for Pre-Processing. Settings ▸ Mesh Viewer ▸ *Ribbon (Post-Processing)* (`meshRibbon`) and CAD Viewer ▸ *Ribbon (Pre-Processing)* (`cadRibbon`, mapped to `cadPreview.ribbon`); both apply to documents opened afterwards. The mesh extension's own `kratos.preview.ribbon` is off by default in VS Code, so KKSS owns its default (listed in `NOT_APPLICABLE`) and injects `data-ribbon="1"` into the page.

## [2.34.0] - 2026-11-06

- chore: update **CAD-Preview to 3.39.0** and **mesh to 5.36.0** (meshio++ stays 18.3.0). CAD: edit history folders, drag (or Alt+↑/↓) reorder of unsaved ops, a Ribbon hide button and a dockable operation form. Mesh: **Advanced ▸ Recovered flux…** (a derived, never-saved traction field), **Quantity Across Runs…** (Kratos Runs tree, not available in KKSS), parent SubModelParts now include their descendants' entities, vtk.js 38. The assistant gains `move_edit_op` and the `folder`/`toIndex` options of `set_edit_op_state` (327 policy rows).
- fix: the local solve shell, the ssh client, the uv installer and the Claude Code/Codex launchers now start without the AppImage's loader and packager variables, as the terminal and Kratos children already did.

## [2.33.0] - 2026-11-05

- chore: **release self-test.** `tools/e2e/packaged.mjs` launches the packaged app on every release runner (both modes open a fixture, the native menu is complete, Home/shell/chat have no clipped or unnamed controls at three window widths, packager variables do not reach a shell, quit is clean) and now gates `publish`.
- chore: **verification workflow.** `.github/workflows/verification.yml` re-solves the single-physics tutorial cases on the hash-locked Kratos runtime; `verify.py` records the reason for every limit and proves each single-physics check fails on deliberately wrong data.
- feat: **Import Project Archive…** now also relocates a study's missing mesh, sweep base-source, handoff and run-artifact files through the new `app__study_relink_reference` assistant tool. Only a file with exactly the recorded bytes is accepted; anything else is refused with both revisions and changes nothing.

## [2.32.0] - 2026-11-05

- chore: update **CAD-Preview to 3.38.0** and **mesh to 5.33.0** (meshio++ stays 18.3.0). CAD: a configuration can suppress operations (replay skips them under that configuration; Save refuses while the active configuration suppresses an unsaved op), **File ▸ Report Issue…** / ⚠ row / kernel-crash **Report issue…** open a redacted draft for review before anything is sent, a *Touchpad* navigation preset, history-row hover tint, collapsible operation forms, a centre-of-mass marker, and a fix that kept rule-defined Parts' new faces after an edit. Mesh: Mirror re-winds quadratic cells and mirrors SubModelParts with a plane picker, contour level labels, crack-free hex/wedge isosurfaces, Nodal revolved integrals, and wavelength advice in `case_validate`. The assistant knows the new `set_configuration` and `case_validate` parameters.

## [2.31.0] - 2026-11-05

- feat: **bottom Output panel.** The terminal panel gains **Messages**, **Progress** and **Log** tabs and a memory footer (application and system RAM), and the Terminal tab now supports **several terminals** at once, VS Code style (a session list, `+`, kill, per-terminal restart; **View ▸ New Remote Shell…** opens a new terminal). Messages timestamps and filters what the app did (files opened, meshes generated, queue and solver outcomes, every notification); Progress lists CAD jobs, installs, downloads, queue tasks, Kratos jobs and assistant turns with elapsed time and Cancel where the work can stop; Log keeps console warnings/errors and solver output. New settings **Show Memory Usage** and **Open Messages on Errors**, and a read-only `app__messages_tail` assistant tool (325 policy rows).

## [2.30.0] - 2026-11-05

- feat: **CAD-Preview 3.37.0 and Mesh Preview 5.32.0** (meshio++ 18.3.0 on both sides). CAD gains navigation presets (new **Navigation Preset** setting: Default or Fusion), a 26-view orientation cube, Look at face, a pinned Apply row, and history suppress/rename with dependents-aware delete. Mesh gains exact level-set cuts (`cutLevelSet`/`cutQuadrature`), STEP/IGES `cadRead` controls, Mirror/Revolve/Sector views, an ALE mesh quality panel, revolved field integrals, expressions and a Parameters table in the Problemtype forms, and per-run quantity plots against a case parameter. Two new assistant tools, `diagnostics_report` (read) and `set_edit_op_state` (write, project-folder scoped): 324 policy rows.

## [2.29.0] - 2026-11-04

- feat: **CAD-Preview 3.36.0 and Mesh Preview 5.31.0** (meshio++ 18.1.0 on both sides). CAD gains a ribbon command strip, Ctrl+K command search with opt-in single-key commands (new **Single-Key Commands** setting), Configurations (design table), a Parameters table with CSV/JSON import and export, named materials and an f(s) Curve form. Configurations are now preserved by every sidecar save. Eleven new Mesh Ops operations and three assistant tools (`analyze_surface_geometry`, `mesh_adjacency`, `register_meshes`) arrive with meshio++ 18.1.0; mesh adds seven in-place forms (untangle, morph, rigid ICP, geodesic distance, surface eigenmodes, cylindrical/spherical components, MMG metric), five derived-mesh kinds, `mesh_graph`, compressed `.gz`/`.zip` input and recorded length units. The new tools are approval-gated except the read-only analysis (322 policy rows). The theme guard now defines the quick-input and suggest-widget variables the command palette uses.
- feat: **Study panel.** A **Study** toolbar button, **View ▸ Toggle Study Panel** and `Ctrl+Shift+Y` open a right-hand panel (shared with Chat and Jobs) that shows each study's geometry → mesh → case → run → results chain with its readiness and next step, and opens any stage in its viewer.
- feat: **Install Kratos solver…** on Home builds a private, verified Kratos runtime with `uv` from the same pinned requirements the `-kratos` image uses, and sets **Settings ▸ Kratos ▸ Python Interpreter** only after every application imports. Nothing on your PATH changes; a failed install is removed. Hash-verified on x86-64 Linux, unhashed pins elsewhere (verified on Linux only).
- feat: **`kkss --headless study run <project>`** resumes a study's already-persisted queue plan without a window and prints a JSON report; exit codes say failed, uncertain, refused, timed out or (with `--require-converged`) not converged. It never creates a plan and writes no `state.json`.
- feat: **Fit to CAD…** (CAD) and the **`.step` export / Export Optimized Geometry as CAD** (mesh) can **refine the patches before fitting**, which is what a rough or organic skin needs: on the 22k-triangle hook a Structural Optimization run ends with, the faceted area fell from 94.7 % to 41.9 % (analytic faces and B-splines for the rest) in about three minutes. The kernel defaults stay first in both picks; the freeform modes are MCP-only (8–12× slower, larger deviation). CAD's `fit_mesh_to_cad` gains `refineTolerance`, and the assistant's prompt and tool descriptions give the same advice.
- feat: review findings listed on Home carry a **Show** action that opens the mesh, case or results they refer to, and **Import Project Archive…** now offers to relink each study's missing geometry file.

## [2.28.0] - 2026-11-04

- feat: **Mesh Preview 5.30.0** (CAD-Preview stays 3.34.0). Saved monitors now follow a running case — the Kratos Runs row refreshes from the frames written so far and is re-evaluated when the run ends. Inspect gains an **Evaluation table** (a frame-labelled row per pick, with Copy, Export CSV and Clear), contours and isosurfaces follow 20-node hexahedra, 8-node quads and 15-node wedges, and `mesh_field_integrate` accepts an explicit `revolveAbout` for axisymmetric r-z meshes. No new assistant tools (315 policy rows); the assistant prompt names the new option.

## [2.27.1] - 2026-11-02

- Test-only fix for CI: the chat test that checks the saved transcript now waits for the file to be written instead of a fixed tick count, so slower runners no longer fail it. No app changes since 2.27.0.

## [2.27.0] - 2026-11-02

- feat: **CAD-Preview 3.34.0 and Mesh Preview 5.29.0** (meshio++ 18.0.0 on both sides; the full artifact now links MMG 5.8 and Netgen, both GPL-compatible, so the licence is unchanged). CAD gains three facts-only surface analyses for the assistant — `find_mesh_intersections`, `measure_mesh_thickness` (a ray that reaches nothing reports `null`, never 0) and `select_mesh_region` — and five Mesh Ops operations (`tetToPoly`, `polyToTet`, `optimizeVolume`, `adapt`, `discretizeLevelset`). Mesh gains **Select region** and **Wall thickness** in Mesh Modification, self-intersection reports in the Mesh-analysis panel (`mesh_intersections`), kernel `adapt`/`discretizeLevelset`/`meshDomain`/`metricFromHessian`/`tetToPoly` derives, Netgen-backed `tetrahedralize` that keeps the surface, and an `optimizeVolume` objective. All four new assistant tools are read-only and run without an approval prompt (315 policy rows). Tests cover the staged CAD and mesh MCP servers and the new sidebar forms.

## [2.26.0] - 2026-11-01

- feat: **CAD-Preview 3.33.0 and Mesh Preview 5.28.0.** CAD gains rule-defined Part membership (plane, box and surface-type rules re-evaluated after every edit, with a Rule… entry in the Parts panel), `addParametricCurve` and unit-suffixed expressions; legacy mesh-option fields are reported as status lines. Mesh gains axisymmetric (revolved) measures and flow balance, unit-suffixed case values, a polar plot family and new Field-panel controls. The assistant gets `mesh_recover_flux`, `mesh_ale_quality`, `mesh_fit_primitives` and `case_run_quantity` (approval-gated).

## [2.25.0] - 2026-10-30

- feat: **CAD-Preview 3.32.0 and Mesh Preview 5.27.0** (meshio++ 17.23.0 on both sides). CAD gains a **Surface Tools** panel (project a surface mesh onto exact CAD faces, grow prism layers), the kernel-free `meshcad` surface engine, all-hexahedra octrees with hanging-node multi-point constraints (drawn as links, kept only by MDPA export, with a warning on other formats) and partitioned MDPA export (one file per MPI rank plus a `.partition.json` manifest). Mesh gains Sweep/mirror/layers and Tessellate curved cells exports, hanging-node constraint operations, `projectToCad`, and polyhedral `.vtu` round trips. The assistant gets `project_to_cad`, `grow_prism_layers` (approval-gated writes) and `check_mesh_conformity`. The theme guard now defines `--vscode-contrastBorder`. Documentation screenshots were regenerated and a Surface Tools capture added.

## [2.24.0] - 2026-10-26

- feat: **CAD-Preview 3.30.0 and Mesh Preview 5.22.0.** CAD gains Fill Surface, Round Corner, open-profile sheet extrude/revolve, `splitFace` projection, B-rep Health free boundaries and signed volume, the `octreemesh` FE engine, keyboard view snaps and the Cut Plane/REAR labels; the assistant gets `mesh_cad_surface` (a kernel-free B-rep → watertight surface mesh, approval-gated as a write). Mesh gains Octree mesh, CAD surface and Generate mesh exports, `segment`/`refinePatches` operations, Curved quadratic cells, geometry-first VTK/edit delivery, large-mesh level of detail, field checkboxes for XDMF/Gmsh and coordinate/regional monitors. The mesh viewer's chrome and monitor prompts now follow the KKSS language (English/Español). meshio++ moves to 17.13.0 on both sides. **Help ▸ Examples** now lists the eleven tutorial cases: pick one, choose a folder, and KKSS unpacks the case (never silently overwriting) and opens its geometry; the zips ship in the app, so no download is needed. Fixes: SSH sessions no longer misread remote folders on non-English hosts (`stat` output is forced to the C locale); the FE Mesh panel keeps the octree statistics, and Fit to CAD no longer fails on a native-backend solid (`volume ratio n/a`).

## [2.23.0] - 2026-10-24

- feat: **lifecycle hooks for the assistant.** A `hooks.json` in your assistant folder (and in a trusted project folder's `.kkss/assistant/`) runs your own commands at four points: `PreToolUse` (before a tool call is approved), `PostToolUse` (after it returned), `UserPromptSubmit` (before a message is sent) and `TurnEnd`. A `PreToolUse` hook can **deny** a call (exit 2, stderr is the reason) or **force a prompt** (exit 3) — it can never approve one, so exit 0 on a write tool still asks. `PreToolUse` fails closed: a timeout, a crash or any other exit code denies the call. `UserPromptSubmit` can refuse a message and hands the draft back. A denial shows on the tool call, appends the `ok:false` result the gate already requires, and tells the model the block is final; a `PostToolUse` hook can opt in to adding labelled output to the result the model reads. Hooks run without a shell, with a minimal environment (never KKSS's own), a timeout of 10 s by default, and are killed by Stop, New chat, a conversation switch and quit. They guard the Codex and Claude Code runtimes through the same gate, and the external MCP endpoint runs `PreToolUse`/`PostToolUse` too (where an *ask* becomes a refusal, since nobody can answer). The panel lists what is loaded with parse errors; **Settings ▸ LLM Assistant ▸ Lifecycle Hooks** turns the feature off. See [Assistant extensions](doc/guide/assistant-extensions.md#lifecycle-hooks).
- docs: **documentation catch-up.** `configuration.md` gains the General, CAD Viewer, Mesh Viewer, Text editor, Terminal, External MCP endpoint and Advanced settings, the custom context-window and price rows, the cloud cache controls and the multi-file command line; `getting-started.md` gains the Help menu, the missing View items and shortcuts, a table of every Home action with its `app__*` tool, and the Kratos 0.9.0 capability families; `cad-mode.md` documents the Printability panel, the display-only scene formats, reference/clearance/`unifySameDomain` tools, drawing-sheet templates, `sizeField` and the B-rep save journal; `mesh-mode.md`, `problemtypes.md` and `scientific-plots.md` document Convert Results, selective field reads, partitioning, the plot presets, Plot distribution and Show on mesh. Stale claims are corrected (the two-fluid dam break is solved, 82 + 55 + 110 tool counts, the Electron/TypeScript badges, Node 20, twenty built-in problemtypes, and the CAD viewer no longer claims a source watcher it does not have).
- chore: the roadmap's assistant-extensibility tier is complete and removed; Kraty is now item 10 in the presentation tier.

## [2.22.0] - 2026-10-23

- feat: **display-only USD, VRML and FBX imports.** CAD mode opens `.usd`, `.usda`, `.usdc`, `.usdz`, `.wrl`, and `.fbx` through the same display-only three.js pipeline as 3MF, Collada, and AMF. Host operations that need source triangles continue to refuse these formats by name.
- feat: **selective mesh field reads and a timeline frame cache.** `mesh__mesh_info` and `mesh__mesh_convert` accept `fields` for meshio++ formats, reading only the named point/cell arrays. Large `.mdpa` models now arrive geometry-first with fields staged on demand, and the new Mesh Viewer **Timeline Frame Cache (MB)** setting controls the parsed-frame memory budget.
- chore: CAD-Preview 3.28.0 → 3.29.0 and Mesh-Preview 5.18.0 → 5.20.0. Additive only: MCP tool counts remain 82 CAD + 55 mesh, and the policy table remains at 296 rows.

## [2.21.0] - 2026-10-22

- feat: **draft and undercut analysis.** `cad__check_draft` and the Advanced ▸ Analysis **Draft** panel report, as facts along a pull direction, the walls below `minDraftDeg`, the walls tilted away from the pull (or each face against its own release side with `twoSided`) and the faces shadowed by an undercut, naming `face-N` on B-rep and `facet-N` on mesh sources. The panel colours the view by draft angle. The host routes `draftRequest` through the same kernel worker as the rest of the CAD pipeline, and the new tool is classified **read**.
- feat: **hole callouts on drawing sheets.** `export_drawing_sheet` takes `holeCallouts: true`: B-rep holes whose axis faces the view get a centre cross, and each hole group one leader (`4× Ø5 THRU`, `2× Ø5 ↧6`, plus the nearest standard designation). SVG gets a `CENTER` group per view, DXF a `CENTER` layer, and the result reports `holeMarkCount`. The native sheet export offers the same option as a quick-pick after the layer filter; mesh sources keep the plain sheet path.
- feat: **derived meshes and partitions leave the host thread.** Mesh's `derivedWorker.js` is staged beside `main.js` and configured in `meshHost`, so slice/isosurface/grid/decimate exports and `mesh__mesh_derive`/`mesh__mesh_split` run cancellably off the UI thread. KaHIP partitioning is available through the full meshio++ artifact (`method: "kahip"` / `"auto"`), with `mesh_capabilities.partitioning` naming the artifact that serves each method. The same revision adds Volume view for dense lattices, per-SubModelPart measures and transforms, formula selection seeds, variable-radius fillets, the octree mesher, and fitted-STEP skin deviation reporting.
- chore: CAD-Preview 3.26.0 → 3.28.0, Mesh-Preview 5.17.0 → 5.18.0, meshio++ 17.11.0 on both sides (additive only: still 64/53 routed formats, 82 CAD + 55 mesh MCP tools), and the VTK-wasm runtime re-pinned to 9.7.20261018. The policy table grows one read row (`cad__check_draft`, 296 total).

## [2.20.1] - 2026-10-21

- fix: **the Hono dependency is patched.** `GHSA-5r4p-p66f-jhc7` — Hono's `serveStatic` decoded the request path a second time, so middleware could be bypassed on static paths — affects every Hono below 4.13.11. The override now requires `^4.13.11` and the lockfile resolves 4.13.13.

## [2.20.0] - 2026-10-21

- fix: **the streamed-desktop image is clean again.** The Trivy scan that gates every branch and release stopped the build on a HIGH finding inside the Caddy binary the image ships: `github.com/klauspost/compress` v1.18.6 (CVE-2026-63209 — integer overflow in the dictionary processing). The pinned Caddy release still requires that vulnerable module, so the Dockerfile's Go module overrides now also require the patched `klauspost/compress` v1.18.7, the same treatment the other pinned modules already get. The Go builder image moves to 1.27.3 as well — the 1.27.2 toolchain carries the crypto/x509 advisory CVE-2026-111943 in every binary it builds, so both the Caddy binary and the web broker are built with the patched 1.27.3.
- fix: **the manual builds with a patched Vite.** The last open Dependabot alert was `vite` ≤ 8.2.3 in the manual's lockfile (GHSA-698v-4r3x-3vcv — `launch-editor` did not escape `%` when passing an argument to `cmd.exe` on Windows, so a crafted filename could run a command). `doc/package.json` overrides `vite` to ≥ 8.2.4 and the lockfile resolves the whole Vite tree to the patched release; `npm audit` in `doc/` is clean.

## [2.19.0] - 2026-10-20

- feat: **OpenSCAD with no install.** `.scad` sources are evaluated by a bundled OpenSCAD WebAssembly build (Manifold backend) inside the compute worker — opening, the Customizer panel, meshing, measuring and exporting a `.scad` file, plus the assistant's `list_scad_parameters`/`convert_scad`, all work with nothing on `PATH` (verified: the WASM output is byte-identical to the installed binary on the minimal fixture, and `convert_scad` answers `supported:true` with no `openscad` binary installed). The user-installed binary stays as the fallback for declined constructs (`import()`/`surface()`, a missing include, over the staging caps). New [OpenSCAD walkthrough](doc/guide/tutorial-openscad.md) with a committed `bracket.scad` example and two app captures; the OpenSCAD Binary setting now configures the fallback only.
- feat: **B-rep saves are recoverable.** STEP/IGES/BREP bakes run inside the same save journal as STL/OBJ/PLY (shared `saveRecovery` module), so an interrupted save is repaired on the next open instead of replaying edits twice; a recovered B-rep save warns that highlights may need re-checking.
- feat: **measured boundary layers, meshio facts, section views.** A 2-D generate reports achieved boundary-layer rows per wall Part (shown on the Part's Layer row, recorded in export manifests); mass properties, measurement and model comparison accept meshio-only sources as marked surface-derived facts; drawing sheets take section views with hatched cut loops. The `splitFace` edit op splits one face into two Part-addressable regions, and `generate_mesh` takes view-driven `sizeField` samples.
- feat: **compare study runs.** Home **Compare runs** renders a facts-only Markdown report for two runs of one study (verdict, identity table, setting diffs, changed/one-sided/unverified outputs) over the shared `compareRuns` core, also exposed as `app__run_compare` (read); incomparable pairs render their problems. OpenFOAM in-place save now covers multi-region cases (per-region rewrite), decomposed cases (native re-partition) and zone files; RANS cases write the wall y+ monitor as condition data on the wall part; the wind-tunnel estimate is refit on measured runs.
- chore: CAD-Preview 3.24.0 → 3.26.0, Mesh-Preview 5.16.0 → 5.17.0, meshio++ 17.8.0 on both sides (additive only, no format-key change).

## [2.18.0] - 2026-10-19

- docs: the tutorial figures are regenerated from the solver output that b9f83b1 stopped shipping. A capture pipeline in `tools/tutorials/` (results provider, screenshot catalog, viewer capture helpers, gallery) produces field and plot shots from the recovered frames and the restored plot recipes (each checked against its published CSV); setup cards, the exported mesh and the case's problemtype setup are captured by `manual.mjs` with no solver run.
- docs: the tutorial pages are rewritten around one skeleton (At a glance, the physical model, the setup, how to read the results, verification, troubleshooting), with a shared guide to reading a result in KKSS. The verification and glance sections are generated from each case's published record by `writeDocs.mjs`, which `test/tutorialDocs.test.ts` checks for currency, image references, alt text, the catalog and links.
- fix: the eigenmode verification reports each relative frequency error as the error (3.7 % and 0.5 %) rather than the frequency.
- docs: the two-fluid dam break is solved, not generation-only. It is a 1 m x 0.8 m water column against the wall of a 4 x 1 m tank, open at the top (an atmospheric outlet at zero pressure), under gravity. The level set is the exact signed distance to the column, set from its geometry, because measuring against the water face put zero on every water node. A one-file alias (`navier_stokes_two_fluid_solver.py`) lets the stock Kratos 10.4.3 serial wrapper start; the published README says how to create it. The record checks the water area (within 0.53 %), the front (1.15 m in 0.5 s), the outlet pressure (exactly zero) and finite fields over 20 frames.
- docs: the eigenmode tutorial solves once. The published case had repeated the identical solve eleven times; its time step is now one second, so the run writes one `EigenResults` file with the same three modes and frequencies.
- docs: the eigenmode figures come from the solver's raw eigenvector records, written as VTK by `tools/tutorials/eigenModes.py`. The viewer's GiD binary reader misreads those records in this build (most nodes come back as zero or another node's value); the reader fix belongs upstream, so the eigenmode page says so.
- docs: every tutorial shows its CAD window after FE Mesh Generate, the wind tunnel adds mid-plane velocity and pressure figures, and `results.mjs` can solve a missing case into a scratch folder (`KKSS_TUTORIAL_SOLVE=1`).
- docs: the two-fluid dam break and the virtual wind tunnel tutorials show their own figures from the app: the two-fluid velocity, DISTANCE and pressure fields with an animation, and the six wind tunnel wizard steps.
- fix: the FSI and CoSimulation verifier keeps the structure displacement minimum (a later assignment erased it), so both records carry the minimum and the maximum.
- fix: the tutorial publish step removes absolute machine paths from the published recipes, records and README files, and keeps the verification input hashes in step with the scrubbed bytes.
- docs: the tutorials are grouped in the sidebar; the RANS, wind-tunnel, two-fluid and eigenmode pages describe the physics, the setup choices and the results that the published records support.

## [2.17.0] - 2026-10-18

- feat: tutorial physics for the new problemtypes, solver-verified end to end where the stock solver allows: **turbulent obstacle flow (RANS k-epsilon)** — the laminar channel with a 16-sided obstacle at 1 m/s in air (Re 7917), log-law wall function (mean wall y+ 32.8, Cd 1.77, drag vs momentum balance 11.7%); **cantilever eigenmodes** — the laminar cantilever's first bending frequencies vs Euler–Bernoulli (3.7%/0.5%, 10% tolerance); **virtual wind tunnel** — the wizard's sphere tunnel as a pipeline case (steady k-omega SST, planned vs solved y+, recorded Cd); and the **two-fluid dam break** as generation-verified with its solver run blocked by the upstream Kratos bug it records (`navier_stokes_two_fluid_solver` doesn't ship; kept out of `tutorial-cases.zip`). New `tutorial-rans`, `tutorial-eigen`, `tutorial-wind-tunnel` and `tutorial-two-fluids` pages (geometry/setup/results captures via the manual flow), eleven rows on the landing page, and the RANS/LinearSolvers wheels in the Kratos lockfile, Dockerfile and license check.
- feat: Tier 0 integration for cad 3.22.0 + mesh 5.15.0: mmgs heal auto-decimate, remesh field adaptation, Manifold boolean kernel staged to all three runtimes (probed live: a headless mesh-hole bake closes at the analytic volume), the Materials table-preview command, and the `wind_tunnel_plan`/`wind_tunnel_generate` chat tools (292 policy rows).
- fix: mesh skin extraction no longer doubles triangles where boundary Conditions meet volume faces (opposite winding, zero-volume soup) — the wind-tunnel body carve and STEP fidelity measurement both depend on the single-covered skin.

## [2.16.0] - 2026-10-17

- feat: the **Help menu** gains the two windows it was missing: **KKSS Manual…**
  opens the full documentation site inside the app (`kkss://docs` — the built
  site staged to `out/docs/` by every build, its ~100 MB of downloadable
  examples left online with their links rewritten to the published site), and
  **License…** shows the repo's AGPL-3.0 license text beside the existing
  What's New and About dialogs (and the Online-documentation and submodule
  links). The manual window is a normal resizable singleton window; internal
  VitePress navigation stays in the window, example/outside links open in the
  OS browser; a dev checkout without `npm run docs:build` gets a one-command
  fallback page instead of an error. Pinned by `test/docsServe.test.ts`
  (path-traversal guard, example-link rewrite, site-base agreement with the
  built dist) and `test/helpMenu.test.ts` (menu order + i18n in en/es).
- fix: the release workflow installs the manual's dependencies (`npm ci --prefix doc`)
  before building the in-app manual. The v2.15.0 tag's release run failed at that
  step and published nothing, so this release is the first published build of the
  2.15.0 code, along with the Help menu above.

## [2.15.0] - 2026-10-17

- feat: **mesh → CAD** (the meshioplusplus 17.2.0/17.3.0 update, embedded at CAD
  Preview 3.20.0 and Mesh Preview 5.14.0). CAD mode's Mesh Health panel gains
  **Fit to CAD…**: a clean closed skin is segmented and each patch replaced with
  an exact analytic face (plane/sphere/cylinder/cone/torus, rolling-ball fillets
  and blends, chamfers, vertex blends, threads) or a freeform B-spline where
  nothing fits — sewn and B-rep-checked by OpenCASCADE and saved as a new AP214
  STEP, with the fit's own report on the status line. The `cad__fit_mesh_to_cad`
  MCP tool runs the same chain with the solid's `.cad.json` B-rep side channel,
  which the new `iga_sample`/`iga_refine`/`iga_evaluate` tools read and refine
  exactly. Mesh mode's `.step` export **auto-fits** the same way (with a
  `<stem>.cad.json` companion and a kernel-defaults/analytic-only/skip-fitting
  ask), optimization runs gain **Export Optimized Geometry as CAD…**, and a
  **mesh → CAD** walkthrough with downloadable example files ships in the docs.
- feat: expanded format surface on meshio++ 17.3.0 (64 readable / 53 writable
  extended formats; 108 packaged associations): STEP/IGES reads and a
  `.step`-with-fitting writer in Post-Processing, glTF/GLB reads, binary Medit
  `.meshb`, libMesh `.xda`/`.xdr` (+ gz/bz2) and Kratos CAD JSON in CAD mode,
  and the new solver-result pair — Marc `.t19`, FEBio `.xplt`, MAPDL `.rst`,
  Tecplot binary `.plt`, Abaqus `.fil`, LS-DYNA `.d3plot` — as both imports and
  FE-mesh export targets. Zstd/lz4-compressed `.vtu` files and bzip2 libMesh
  reads fall back to the full wasm artifact (staged beside the lean one) with a
  stated diagnostic; OpenFOAM exports keep their Nodal fields in time-zero.
- feat: a new [Mesh to CAD walkthrough](doc/guide/tutorial-mesh-to-cad.md) with
  `doc/public/examples/fit-cad/` example files (100,000-triangle sphere →
  one exact spherical face → refined NURBS), generated live through the
  bundled servers and linked from the mode guides; new README/Index feature
  rows, format counts updated across the guides.

## [2.14.0] - 2026-10-16

- feat: the FSI tutorial reproduces the **Mok benchmark** (Mok 2001, Valdés 2007;
  Kratos' `fsi_mok` validation case) through the app's own pipeline — CAD polyline
  channel with a 28-station convergent ramp sampled from the benchmark boundary,
  conformal two-face meshing, partitioned MVQN coupling — instead of the former
  channel-slab model. Wall-tip peak 7.79 cm at 8.5 s (published 8.3 cm at ~9.5 s)
  settling to 5.81 cm at 25 s (published 6.2 cm); inlet profile, outlet pressure
  and ALE area-balance checks all pass. The case runs Δt = 0.05 s (the published
  Δt = 0.1 s diverges the structure solve at t ≈ 4 s on Kratos 10.4.3).
- feat: fluid inlets accept a symbolic **modulus expression** and an activation
  window, so two inlet assignments write a two-phase inlet. Recorded cases
  regenerate byte-identical process blocks.
- feat: planar multi-face models mesh conformally (CAD): the surface fragment
  merges the coincident boundaries the STEP importer duplicates per face, so
  shared interface edges carry one node set and no orphan conditions.
- docs: the CoSimulation tutorial keeps the channel-slab case with a self-contained
  write-up (it no longer defers to the FSI page) and 200× display warp; both
  coupled tutorials gain fresh captures and wall-tip/pressure plot recipes.

- feat: CAD Preview 3.18.0's **Printability panel** (Advanced ▸ Analysis) and its
  `check_printability` tool: an overhang limit and build direction, a bundled process
  (fdm/sla/sls/mjf, each naming its source) and build plate, per-body sampled wall
  thickness, per-direction overhang area, plate contact and a support-volume upper
  bound, the overhang faces coloured in the view, and every rule it cannot measure
  under **Not checked** — facts against the numbers, never a verdict.
- feat: **AMF** (`.amf`, plain XML or the zipped container) joins 3MF and Collada as a
  display-only import: three's `AMFLoader` builds the scene, material and mesh colours
  arrive as native colours (a Part colour still wins) and the file's declared unit
  seeds the Units dropdown. It exports on to STL/OBJ/PLY/glTF/3MF, and every
  host-side triangle operation refuses it by name. Registered as a native file
  association.
- feat: mesh 5.12.0's **Convert Results to Other Formats…** — the File-menu item, the
  Problemtype form's Output ▸ also export as (saved as `output.exportFormats`) and the
  `case_export_results` tool convert a case's `vtk_output/` frames through meshio++
  (an XDMF/PVD packs the series into one file, other formats write one file per step
  under `converted/`), automatically when a run finishes. The quick-pick window gained
  a real multi-select mode for it (Space/click toggles, Enter confirms, Esc cancels).
- feat: mesh 5.12.0's `plot_run_resolve`: explicit ownership resolution for one result
  path — `verified` only through an execution receipt that still verifies, otherwise
  `unverified`/`unresolved` statuses that can never stand in as a run binding.
- feat: CAD Preview 3.18.0's **Copy reference** appends a stored query for faces
  produced by topology-changing edits (so a pasted reference survives renumbering), and
  curve ops take a `coincident: reuse|independent` choice when an endpoint lands on an
  existing point (Collapse shares the vertex). mesh 5.12.0's **Plot distribution** opens
  the Plots pane on a field's histogram (uncovered entities are excluded and reported,
  never counted as 0), **Show on mesh** colours the view by a plot quantity/component,
  and a persistent plot cache with streamed table import keeps large plots quick.
- chore: meshio++ **17.2.0** (mesh's `^16.42.0` → `^17.2.0`; CAD still declares
  `^16.42.0` and resolves the same staged tree, so the skew is back — the bundled
  CAD/mesh MCP runtime tests are the gate). The three new tools are classified
  (`cad__check_printability` and `mesh__plot_run_resolve` read, `mesh__case_export_results`
  write, path-scoped), and the bundled drawing-sheet templates the chat's
  `list_sheet_templates` reads are now staged alongside the starter process limits.

- feat: mesh 5.11.0's **new problemtype families** — four **ROM** reduced-order-model
  trainers (Structural Mechanics, Convection-diffusion, Fluid Dynamics, Potential Flow;
  RomApplication's `RomManager`: POD basis and optional HROM over a sampled parameter
  space) and **Structural Optimization** (OptimizationApplication: mass / strain-energy /
  centroid / discrete-value responses, material, shell-thickness, vertex-morphing shape
  and SIMP topology controls, with gradient, Nesterov, Adam and projection algorithms).
  Documented with worked examples in the new [Kratos Problemtypes](doc/guide/problemtypes.md)
  guide and live captures.
- feat: mesh 5.11.0's **coupling upgrades** — CoSimulation keeps weak coupling and gains
  **strong coupling** (iterated to a residual criterion with MVQN/IQN-ILS/Aitken
  acceleration), several **interface pairs** and optional **ALE mesh motion**; FSI and
  CoSimulation are available as Python-language (`coupled.py`) workspace problemtypes with
  per-step coupling records in the convergence history.
- feat: mesh 5.11.0's required-application preflight: every generated driver checks the
  Kratos applications it needs before running, **Run** asks the configured Python first
  and refuses naming the missing ones, and `case_validate` reports `applications` (with an
  optional import probe) without running anything.
- feat: KKSS's `openLatestResults` hook learned mesh 5.11.0's **`outputFolder`** option, so
  the Optimization progress panel's **Design fields** button opens the per-iteration design
  fields timeline in the folder the case's `optimization_parameters.json` names (instead of
  degrading to a "no results" toast for a `vtk_output/` that an optimization case never
  writes) — the same no-results toast now names the folder it looked at.
- feat: CAD Preview 3.17.0's **FE Mesh quality gate**: the panel grades the last
  generated mesh against caller-supplied meshio++ threshold clauses (scaled Jacobian,
  aspect ratio, skewness, angles…), reporting per-clause violations, fractions, worst
  value and cell — facts against your numbers, never a verdict. The CAD host keeps the
  last generated MSH text per document, as upstream does.
- feat: CAD Preview 3.17.0's per-**Part material density** (g/cm³) driving BOM/solid mass,
  mesh-source `render_snapshot` via meshio++'s software rasterizer, `segment_mesh_surface`
  (patch segmentation with primitive fits), and the **Geometry display mode** with its
  entity-type legend.
- feat: meshio++ 16.42.0 (both submodules — the earlier minor skew is closed): the
  isoparametric `tessellate` mesh operation, a new readable/writable **Kratos CAD JSON**
  `.cad.json` format (now a native file association), and Abaqus `.fil` / MSC Nastran
  `.op2` result-file writers — 61 readable / 49 writable extended formats.
- docs: a new **Kratos Problemtypes** guide documenting the whole catalog with the
  application preflight contract, setup collections (responses/controls/parameters), the
  FSI/CoSimulation pairing rules, and ROM/optimization workflows — with screenshots
  generated from the real app on an upstream example case.

## [2.13.0] - 2026-10-14

- feat: integrate **CAD Preview 3.16.0** and **Mesh Preview 5.10.0**. Pre-Processing
  opens and exports **3MF**, reads **Collada** (import-only, no writer), and gains a
  **clash clearance** (a minimum distance in mm beside the intersection), a
  `unifySameDomain` edit op, snapshot display modes with section clip, `tessellationQuality`
  on hit-testing and model comparison, opt-in **deterministic exports**, an optimistic
  revision guard on MCP sidecar writes, a Hausdorff cross-check on deviation maps, and
  inconsistent-winding reporting in mesh health. Both new formats are **display-only on
  the host** (Three.js loads them in the viewer; the kernel has no triangle parser), so
  every triangle-dependent operation refuses them by name instead of silently misreading
  them, and both are registered as native file associations.
- feat: an **OpenSCAD Customizer panel** in the CAD viewer: it parses a `.scad` source's
  parameters from text alone, validates the entered values against the live source,
  persists them in a new `<model>.scad-params.json` sidecar, and replays them as `-D`
  defines on every later conversion. The sidecar travels in the preprocess archive both
  ways and syncs with the document like every other CAD sidecar. The `.scad` source file
  itself is never written.
- feat: `color()` in an OpenSCAD source becomes real **Parts**, so colour groups are
  addressable for meshing and selection. It only happens when the document has an
  edit-free replay tail and no Parts yet — a user's own grouping always wins.
- feat: a **command line** in the mesh viewer (`/` to focus, `?` for help) runs every
  operation and UI action as text, with the same undo history as clicking, chaining with
  `;`, and an in-place explanation when it rejects an operation.
- feat: **OpenFOAM cases save in place**, writing back into the case rather than the
  0-byte marker — only the files it can own (just `points` for a coordinate change,
  the six polyMesh files for a topology change) and refusing by file name when anything
  else is keyed to the old numbering. Multi-region, decomposed and zone-bearing cases are
  now read as well, and the preview names the files it will write before it does.
- feat: **cancellable mesh reads.** Opening an extended-format file, moving through a
  timeline or probing metadata now runs in a dedicated worker (the **Cancel** button on
  the loading card appears), as do parsing and derived exports.
- feat: five **plot presets** — section comparison, volume total, tensor components,
  heat-flux balance and table relationship — plus a threshold check, a series diff and an
  exterior-boundary option for region operations, all reachable from the new
  `mesh__plot_preset` tool (classified `write`, like its `plot_dataset` twin).
- feat(settings): **Settings ▸ Mesh Viewer ▸ Plot Extraction Cache** keeps a bounded
  on-disk cache of disk-backed plot extractions, so reopening a plot after a restart does
  not reread its files.
- chore: bump meshio++ to **16.41**. mesh now locks a minor ahead of CAD's `^16.31.0`;
  KKSS stages one shared tree that both engines resolve, and the bundled CAD and mesh MCP
  runtime tests are what verify that pairing (both pass).

## [2.12.0] - 2026-10-13

- feat: update **Kratos MCP Server 0.5.0 → 0.9.0** across desktop launch, approval classification, Docker requirements and docs. The server grows 52 → 110 tools (MDPA mesh building/editing, geometry interchange, live `session_*` driving, `results_*` post-processing, `create_cosim/fsi_project` scaffolding), 13 → 19 resources and 5 → 8 prompts; all 58 new tools classified read/write with path-scoped approval where paths are determinate. `run_simulation` gains MPI launch (`mpi_ranks`/`omp_threads`, launcher discovery with a pre-creation MPI probe, process-group cancel, per-rank logs), supplying the upstream half of the MPI runner contract. The `mcp<2` constraint stays: the new server still imports `mcp.server.fastmcp`.

## [2.11.0] - 2026-10-12

- feat: integrate **CAD Preview 3.14.0** and **Mesh Preview 5.5.0**, sharing
  meshio++ 16.32.0. CAD mode gains Draco/meshopt-compressed glTF, OBJ `.mtl`
  materials and PLY vertex colours, `point-N` picked-point curve references, a
  typed command bar with Tab completion, and the STEP assembly tree read
  synchronously (cad 3.14's deferred read crashed the kernel on a post-save
  reload, so it is off until upstream fixes it); post
  mode gains the cancellable analysis/series-scan/oracle/meshio-write worker
  fleet, batch op queues with named `.kratos/recipes/` presets and
  companion-aware manifests, structured case preflight, saved convergence
  history and post-run monitors, linked previews, a flat SubModelPart list,
  and a cooperative stop file ahead of SIGINT → SIGTERM → SIGKILL.
- feat: classify the two new mesh MCP tools for approval
  (`mesh__case_convergence` and `mesh__case_monitors`, both write by the
  conservative `outputPath`/sidecar rule) and describe the cooperative stop,
  preflight, convergence/monitors, batch presets and coupled problemtypes to
  the assistant.
- feat(settings): one line-glyph per category in the Settings page nav menu
  and section headers, with a refreshed `settings.png` captured from the live
  app.
- feat(cloud): **companion files and trees now sync both ways.** A cloud
  `.foam` case downloads its `constant/polyMesh/` mesh with the marker (it used
  to open empty) and uploads changes to it, creating the remote folders through a
  new idempotent `ensureFolder` on Google Drive, Dropbox and OneDrive; XDMF's
  sibling `.h5` — documented as uploaded but never wired up — now travels too.
  Companions follow the document's per-file revision/conflict-copy rule, a failed
  companion download fails the open rather than staging a partial mesh, and an
  upload pass that fails midway no longer re-uploads files that already landed
  against their stale baseline.
- feat(mcp): gate the HTTP meta server with a **Settings ▸ MCP Server ▸ Allowed
  Tools** choice (read-only default for newly enabled servers, read + listed
  writes, or everything; existing configurations keep "everything"), classified
  through the same `toolPolicy.ts` table — refused calls return a clear MCP
  error rather than running un-gated on the bearer token alone.
- feat(chat): add path-scoped **"Always allow writes inside the project folder"**
  approval, keyed on the explicit project root with a fail-closed per-tool table
  of path arguments, and classify the pinned Kratos server's 52 tools into
  read/write rows reviewed against `KRATOS_MCP_VERSION` (a test fails when the
  pin moves without re-review, the same discipline the cad/mesh key set has).
- feat(chat): let the user enter input/output (and optional cache) prices and a
  context window for models the reviewed table doesn't list (`llm.custom*`
  Settings rows, labelled user-supplied in the readout), and put composer
  controls in the sidebar itself: paste/drop image attachments (persisted with
  the conversation, refused up front where the provider cannot take them), an
  in-chat model picker, and a thinking-level/output-budget selector. A
  preconfigured PDF reader MCP server (pinned `pdf-insight-mcp`) backs PDF
  attachments.
- docs: animated timeline GIFs for the fluid tutorial
  (`tools/tutorials/animations.mjs` with a dependency-free encoder, 1.5 MB
  budget per GIF, embedded beside — not instead of — the PNGs); shallow water
  stays a still capture by decision, since every frame is identical.
- feat(windows): offer a **Wait / Reload** choice when a view stays
  unresponsive. `unresponsive` still never triggers an automatic reload (a large
  mesh parse trips it legitimately); a pure `unresponsiveGuard` policy now asks
  after a generous 30 s delay, re-arming with a doubled delay on Wait (cap
  10 min) and reloading only through the click via the crash path's recovery
  replay. A view that recovers, reloads, closes or quits cancels the episode.
- feat(session): **re-download evicted cloud documents on session restore.**
  Restore stays synchronous, but a saved cloud document whose staging copy was
  evicted now keeps its tab as a placeholder (order and focus preserved) and is
  fetched in the background, one download at a time and only into a still-blank
  tab; one "not signed in" notice per provider, and a failure closes just that
  placeholder without blocking the rest.
- feat: add **OpenCode Zen** (pay-as-you-go) and **OpenCode Go** ($10/$40
  subscription) as first-class **Settings ▸ LLM Assistant** providers, sharing
  one OpenCode API key and reusing the OpenAI-compatible `chat/completions`
  path with a `KKSS/<version>` User-Agent and a stable per-conversation
  `x-opencode-session` id. Defaults are `glm-5.3-flash`;
  reviewed `modelInfo.ts` prices cover the Zen/Go ids with identical rates on
  both gateways, and per-model `/responses` and `/messages` endpoints remain a
  roadmap follow-up.
- docs: post-run checks and batch sections in all five physics tutorials,
  AI-walkthrough follow-ups for the new review tools, batch/preflight coverage
  in the worked-cases guide, preflight capture in the tutorial generation
  pipeline, and Draco fixture pointers in the CAD guide.

## [2.10.0] - 2026-10-09

- feat: integrate **CAD Preview 3.13.0** and **Mesh Preview 5.3.0**, sharing
  meshio++ 16.31.0. CAD mode gains persistent presentation layers
  (`<model>.layers.json`: visibility, lock, colour, entity membership) with
  layer-filtered SVG/DXF drawing and sheet exports, MMG remeshing of FE meshes
  into new `.med` files headless and from the Remesh panel, OpenSCAD
  backend/library-folder settings and Customizer parameter tools; post mode
  gains view-only user layers (`<stem>.kratosview.json`) promotable to real
  SubModelParts.
- feat: take cad 3.12.0's meshing behavior (conformal multi-body meshing
  default-on, `optimize` enum, per-Part structured meshing) and mesh 5.2.x's
  plot default (new curves follow the displayed field) through the existing
  imports, with the Remesh panel's Run button wired through the new
  `remeshRequest` host port.
- feat: sync layer structure (names, colours, visibility, lock — never
  membership) bidirectionally between pre and post: on mesh export and when a
  shared `.stl`/`.obj`/`.ply` file is opened or focused, last-writer-wins and
  union-only so repeats converge.
- feat: classify the six new CAD MCP tools for approval (`list_layers` and
  `list_scad_parameters` read; `set_layer`, `assign_layer`, `remesh_mesh` and
  `convert_scad` write) and describe the new capabilities to the assistant.
- fix: resolve open Dependabot security alerts and refresh dev dependencies.
- fix(e2e): the harness file picker clicks the option row, not its inner
  label, fixing cloud and mesh-feature scenario selection.
- fix: give the structural tutorial a physical steel density (7850 kg/m³) now
  that the mesh engine refuses non-positive material densities at generation.
- docs: document layers, layer sync, OpenSCAD settings, MMG remeshing and the
  new assistant tools across the CAD, mesh, development and getting-started
  guides, queue tutorial GIF captures and CoSimulation/FSI examples on the
  roadmap, with refreshed Electron screenshots (plot captures now show the
  result field in the 3D view beside each chart).

[3.2.0]: https://github.com/loumalouomega/KKSS/compare/v3.1.0...v3.2.0
[3.1.0]: https://github.com/loumalouomega/KKSS/compare/v3.0.0...v3.1.0
[3.0.0]: https://github.com/loumalouomega/KKSS/compare/v2.45.0...v3.0.0
[2.45.0]: https://github.com/loumalouomega/KKSS/compare/v2.44.0...v2.45.0
[2.44.0]: https://github.com/loumalouomega/KKSS/compare/v2.43.0...v2.44.0
[2.43.0]: https://github.com/loumalouomega/KKSS/compare/v2.42.0...v2.43.0
[2.42.0]: https://github.com/loumalouomega/KKSS/compare/v2.41.0...v2.42.0
[2.41.0]: https://github.com/loumalouomega/KKSS/compare/v2.40.0...v2.41.0
[2.40.0]: https://github.com/loumalouomega/KKSS/compare/v2.39.0...v2.40.0
[2.39.0]: https://github.com/loumalouomega/KKSS/compare/v2.38.0...v2.39.0
[2.38.0]: https://github.com/loumalouomega/KKSS/compare/v2.37.0...v2.38.0
[2.37.0]: https://github.com/loumalouomega/KKSS/compare/v2.36.0...v2.37.0
[2.36.0]: https://github.com/loumalouomega/KKSS/compare/v2.35.0...v2.36.0
[2.35.0]: https://github.com/loumalouomega/KKSS/compare/v2.34.0...v2.35.0
[2.34.0]: https://github.com/loumalouomega/KKSS/compare/v2.33.0...v2.34.0
[2.33.0]: https://github.com/loumalouomega/KKSS/compare/v2.32.0...v2.33.0
[2.32.0]: https://github.com/loumalouomega/KKSS/compare/v2.31.0...v2.32.0
[2.31.0]: https://github.com/loumalouomega/KKSS/compare/v2.30.0...v2.31.0
[2.30.0]: https://github.com/loumalouomega/KKSS/compare/v2.29.0...v2.30.0
[2.29.0]: https://github.com/loumalouomega/KKSS/compare/v2.28.0...v2.29.0
[2.28.0]: https://github.com/loumalouomega/KKSS/compare/v2.27.1...v2.28.0
[2.27.1]: https://github.com/loumalouomega/KKSS/compare/v2.27.0...v2.27.1
[2.27.0]: https://github.com/loumalouomega/KKSS/compare/v2.26.0...v2.27.0
[2.26.0]: https://github.com/loumalouomega/KKSS/compare/v2.25.0...v2.26.0
[2.25.0]: https://github.com/loumalouomega/KKSS/compare/v2.24.0...v2.25.0
[2.24.0]: https://github.com/loumalouomega/KKSS/compare/v2.23.0...v2.24.0
[2.23.0]: https://github.com/loumalouomega/KKSS/compare/v2.22.0...v2.23.0
[2.22.0]: https://github.com/loumalouomega/KKSS/compare/v2.21.0...v2.22.0
[2.21.0]: https://github.com/loumalouomega/KKSS/compare/v2.20.1...v2.21.0
[2.20.1]: https://github.com/loumalouomega/KKSS/compare/v2.20.0...v2.20.1
[2.20.0]: https://github.com/loumalouomega/KKSS/compare/v2.19.0...v2.20.0
[2.19.0]: https://github.com/loumalouomega/KKSS/compare/v2.18.0...v2.19.0
[2.18.0]: https://github.com/loumalouomega/KKSS/compare/v2.17.0...v2.18.0
[2.17.0]: https://github.com/loumalouomega/KKSS/compare/v2.16.0...v2.17.0
[2.16.0]: https://github.com/loumalouomega/KKSS/compare/v2.15.0...v2.16.0
[2.15.0]: https://github.com/loumalouomega/KKSS/compare/v2.14.0...v2.15.0
[2.14.0]: https://github.com/loumalouomega/KKSS/compare/v2.13.0...v2.14.0
[2.13.0]: https://github.com/loumalouomega/KKSS/compare/v2.12.0...v2.13.0
[2.12.0]: https://github.com/loumalouomega/KKSS/compare/v2.11.0...v2.12.0
[2.11.0]: https://github.com/loumalouomega/KKSS/compare/v2.10.0...v2.11.0
[2.10.0]: https://github.com/loumalouomega/KKSS/compare/v2.9.0...v2.10.0

## [2.9.0] - 2026-10-05

- feat: integrate Mesh Preview 5.1.0 scientific plotting: mesh-native dockable Plots pane, standalone builder, staged strict-CSP Plotly assets and cancellable worker, recipes and CSV/PNG/SVG provenance exports. Preserve exact owning-result open-beside navigation and classify six plotting MCP tools.
- docs: extend all five FEM tutorials with solver-derived plotting recipes, full-resolution CSV/provenance and refreshed archives; document cylinder pressure startup evolution, explicit fixed-step time reconstruction and boundary/association limits, with real Electron screenshots and acceptance tests.

- feat: integrate Mesh Preview 4.23.0: native multi-file Import Mesh in one undoable operation, grouped export submenus, worker-backed streamlines with progress/partial cancellation and tube styling, all-step flow balance, dimension-aware display units and density-field pressure conversion, and validated Fluid fixed/adaptive time stepping.
- feat: expose graphical export reports in the preview and script-free standalone packed-series reports. Update provenance settings and assistant guidance for native embedding, collection sidecars, measured fidelity and PVD packing.
- fix: stage the streamline worker beside the app bundle, allow packing numbered MDPA series as well as VTK, and correct upstream display-unit scaling for mm/km, mPa·s and dimensionally consistent mm²/s², with numerical and runtime regressions.
- fix: persist the transcript-compaction boundary immediately instead of on the 1s debounce, and harden the switch-away-and-back regression test to poll for both the reloaded conversation and its boundary, fixing the `chatService.test.ts` failure in CI run 37346361599 where `compactedResults` came back `undefined` under disk contention.

## [2.8.0] - 2026-09-30

- feat: add Home-guided, revision-aware simulation workflows: create and manage
  studies, attach geometry and meshes, plan mesh/case/run tasks, resume queued
  work, run bounded parameter sweeps, and compare results. Refinement metadata,
  resource checks and solver convergence evidence feed versioned JSON/HTML run
  reviews; quantity evaluations retain the exact result revision they came from.
- feat: integrate **CAD Preview 3.10.1** and **Kratos MDPA Preview 4.18.0**,
  sharing meshio++ 16.27.0. The app now routes the expanded CAE reader set,
  exposes CAD B-rep health, passage preflight and CAD-to-mesh deviation checks,
  and handles cancelled mesh sweeps as partial results. Mesh mode gains durable
  recording drafts, expanded timeline and resampling support, flow/curvature
  analysis, and export-fidelity reports with configurable provenance.
- feat: surface the updated mesh material presets, export reports and recording
  storage through KKSS settings and host shims. New CAD and mesh MCP tools have
  explicit read/write approval classifications; packaged associations and file
  format guides now cover 60 readable and 46 writable meshio++ formats.
- docs: expand the workflow and mesh guides with study/refinement behavior,
  timeline discovery, recording recovery, provenance, material libraries and
  supported CAE formats.

## [2.7.0] - 2026-09-29

- fix: patch the four open Dependabot advisories, all in transitive
  dependencies the app never imports directly — `ip-address` 10.4.0 → 10.7.2
  (SSRF and trust-boundary bypass: `Address6.isLinkLocal()` recognised
  `fe80::/64` rather than `fe80::/10`, and nothing classified the NAT64
  local-use range `64:ff9b:1::/48`), `undici` 7.29.0 → 7.30.0 and 6.28.0 →
  6.29.0 (DoS via an unhandled error in WebSocket permessage-deflate
  decompression), and `nanoid` 3.3.16 → 3.3.19 in the docs site (custom
  generators could loop indefinitely when `size` is zero). Each is pinned via
  `overrides` at its first patched version, matching the existing
  `fast-uri`/`js-yaml`/`qs`/`hono` entries; the second `undici` copy sits
  under `node-gyp`, so it stays on the 6.x line instead of being dragged
  across a major by the flat one. `npm audit` is now clean at the root and
  in `doc/`.
- test: quit the first app before the mesh scenario relaunches on a shared
  profile. Electron 44.4.4 began persisting Skia's GPU shader cache, so a
  second instance launched against a live app's `--user-data-dir` took the
  GPU process down at startup (exit code 133); the new renderer's first
  `getContext('webgl2')` then returned null and the mesh view stayed dead
  for good. KKSS is single-instance in production, so this only ever affected
  the test, but the relaunch assertion still needs a fresh process to read the
  saved property.
- chore: update Electron to 44.4.5, `@anthropic-ai/sdk` to 0.128.0,
  `@anthropic-ai/claude-agent-sdk` to 0.3.283, `@modelcontextprotocol/sdk` to
  1.30.1, `vitest` to 5.0.2 and `@types/node` to 26.6.3.
- chore: update `actions/upload-artifact` from 4 to 7.

## [2.6.0] - 2026-09-27

- feat: add **Settings ▸ Mesh Viewer ▸ 3D Renderer** (`kratos.preview.renderer`),
  an opt-in experimental VTK-wasm backend for mesh previews, with a matching
  **View ▸ 3D Renderer** quick radio beside the other viewer toggles, enabled
  only in Post-Processing. vtk.js remains the default and its page is unchanged;
  VTK-wasm needs WebAssembly JSPI and WebGL2 and falls back to vtk.js with a
  status line when either is missing. In a build without the runtime the menu
  marks VTK-wasm *unavailable in this build* and refuses it, so the fallback is
  explained before it is picked. Pin it for a shared deployment with
  `KKSS_MESH_RENDERER`.
- feat: read eleven more meshio++ formats — Abaqus `.fil`, ANSYS MAPDL
  `.rst`/`.rth`, LS-DYNA `.d3plot`, MSC Marc `.t19`, MSC Nastran `.op2`/`.h5`
  and FEBio `.xplt` — all read-only and all as filename series, since none of
  them reports its step count from a header. Extended readable formats go from
  42 to 49, and the new suffixes join the packaged file associations.
- fix: settle a CAD mesh save-in-place that another process left in flight
  before the document loads, so a file whose geometry was baked ahead of its
  edit history no longer replays the same edit over geometry that already
  contains it.
- chore: update CAD Preview to 3.7.1 and Kratos MDPA Preview to 4.9.0, and
  unify both engines on meshio++ 16.22.0 — which also corrects node ordering for
  20- and 27-node hexahedra, so Exodus files with those cells now load with the
  right nodes. CAD resolves meshio++ and fTetWild from the staged runtime trees
  KKSS already ships, replacing the two loader shims they needed.

## [2.5.0] - 2026-09-25

- feat: CAD meshing now replays pending model edits from supported source
  meshes in the compute worker, including meshio companions and external glTF
  buffers. Viewer-provided geometry remains authoritative to prevent replaying
  edits twice.
- fix: preserve CAD replay provenance and warnings when edits are partially
  applied or skipped, and keep raw-source fallback diagnostics visible.
- fix: refresh mesh selection counts and action availability after edits,
  undo/redo, reloads and timeline changes while preserving panel input/focus.
- fix: resolve CAD and mesh meshio++ from the shared packaged runtime despite
  independent version pins, and ignore late host callbacks after window close.

## [2.4.0] - 2026-09-25

- feat: integrate Mesh 4.6.0 selection sets, property editing, selection-based
  SubModelParts, entity deletion and undo, and interactive line probes with
  sampling and CSV export.
- feat: add CAD mesh sweep and hole-table workflows, and improve the fluid
  dynamics tutorial with obstacle flow and verification checks.
- feat: make KKSS controls and dialogs available in English and Spanish, with
  keyboard-accessible focus cycling, document tabs and chat approvals.
- chore: update Kratos MCP Server to 0.5.0 across desktop launch, environment
  probes and the bundled Docker runtime.
- chore: license KKSS under **AGPL-3.0-or-later**.

## [2.3.1] - 2026-09-24

- feat: simulation environment reports now expose verified runner capabilities
  independently for manual and MCP execution, including supported thread and
  MPI controls.
- feat: run reviews include versioned preparation provenance and solver-reported
  structural residuals, with verified convergence kept distinct from successful
  process exit or incomplete solver output.

## [2.3.0] - 2026-09-23

- feat: **guided simulation studies** connect environment checks, geometry,
  meshing, case setup, isolated runs and results while preserving portable
  project references and immutable run inputs.
- feat: a **persistent dependency-aware queue** resumes mesh and solve work
  from stable execution receipts, and controlled study variants can be
  previewed, retried and compared without overwriting completed runs.
- feat: **run reviews** export offline HTML and JSON with input provenance,
  mesh statistics, structural convergence evidence and explicitly selected
  scalar quantities; comparisons retain failed and unavailable results.
- feat: CAD and mesh handoffs now carry versioned workflow metadata and
  owner-scoped job receipts. CAD-Preview 3.2.0 and VSCode-MDPA-Preview 4.4.0
  are integrated, with package associations covering their routed formats.

## [2.2.0] - 2026-09-22

- feat: a **Settings page** (`Ctrl+,`) replaces most of the old Settings menu
  with a searchable, VS Code-style editor built on a single settings registry.
  It now surfaces every setting the CAD and mesh extensions expose in VS Code
  — previously only 1 of 11 mesh settings and 5 of 6 CAD settings were
  reachable — including the CAD background colour, the Kratos Python
  interpreter/install path/extra environment/problemtype folders, and the
  Flowgraph split orientation, with zero submodule modifications.
- feat: a full **UI theme** (Follow system / Dark / Light / High contrast
  dark / High contrast light), resolved from Electron's `nativeTheme` and
  applied via VS Code's own webview theme classes, so the CAD viewer's
  existing theme reactivity and the mesh viewer's chrome and "auto" 3D scene
  now follow it live. A new `KKSS_UI_THEME` managed-config variable locks it
  in streamed deployments.
- feat: the configured Kratos install path and extra environment now also
  reach the chat sidebar's Kratos MCP server on (re)start, with a "Restart
  with current environment" action on the Settings page.
- feat: Text Editor and Terminal settings (font size/family, tab size, word
  wrap, line numbers, scrollback, cursor style) apply live.
- fix: the opened document's path shows in the window title.
- fix: x11vnc's encrypted auth file is passed correctly in the streamed-web
  image.
- fix/ci: a round of Docker/CI hardening — patched Caddy and gateway Go
  dependencies for security scans, resolved Caddy module checksums, a
  numeric build-stage root user, and assorted CI tag/lint fixes.

## [2.1.0] - 2026-09-22

- feat: the AI chat gains **Claude and Codex subscription agents** — a new
  `agents/` runtime (environment management + RPC session/tool execution)
  wired into the chat service and transcript store, with menu entries, managed
  configuration support and tests.
- feat: **channel-aware in-app updates** — a persisted stable/prerelease
  channel, full SemVer comparison and clearer error handling — plus macOS
  entitlements for JIT/unsigned executable memory. The download docs now list
  `.rpm` alongside the other Linux packages.
- feat: **native file associations follow the routing tables** —
  `electron-builder.yml` declares every routed CAD/mesh suffix plus the `kkss`
  protocol and Linux MIME entries, guarded by `npm run check:packaging`, with
  external launch (CLI, Finder, second-instance, `kkss://open`) centralized in
  `app/main/launch.ts` and covered by tests. `npm run flatpak:probe` inspects
  Flatpak feasibility without publishing an artifact.
- feat: the streamed-desktop deployment grows a **Go gateway/broker** (login +
  desktop pages, session lifecycle, operator-provisioned managed config) with
  a Kubernetes pod reference, multi-user/TLS/proxy/GPU compose variants, and a
  **Kratos-enabled image variant on prebuilt wheels** with a locked
  requirements file.
- feat: streamed-desktop hardening — Xvfb `-noreset`, single-viewer VNC
  session policy, and entrypoint supervision fixes; the Docker CI image and
  lint checks are restored, with follow-up fixes for PR image tags, the smoke
  test's window-title match, and Go gateway builds (patched dependencies,
  direct module downloads).
- fix: bump `golang.org/x/crypto` and `go-jose` past their patched CVEs (17
  Dependabot alerts), and take the npm minor-and-patch group (Anthropic SDK,
  Electron 44.4.3, `@types/node`, `@types/vscode`, vitest).
- chore: sync the cad/mesh submodule references; roadmap updates (Magnusim
  review, guided simulation workflows, distribution metadata, deployment
  validation).

## [2.0.0] - 2026-09-21

- feat: **a redesigned window, shared by both viewers and the app around them.**
  This is a major version because nearly every control moved or changed look,
  not because of file compatibility — existing models and sidecars open as
  before. **CAD-Preview is updated to 3.0.0** and **VSCode-MDPA-Preview
  (4.0.7 plus its UI redesign) now follows the same design**, so switching
  between Pre- and Post-Processing no longer changes where things are: a
  **document chip** in the menubar (file name, format badge, and a dot with
  `N unsaved edits`), an icon on every sidebar section, a collapsed
  **Advanced** group for the read-only sections, a floating toolbar, a one-row
  **dock** along the bottom (reset/fit/zoom, display mode, clip plane,
  perspective, with the rest behind **⋯**) and a full-width **status bar**.
- feat: the CAD status bar shows which **kernels have loaded** (`OCCT ready ·
  Gmsh ready`), the entity counts, the generated FE mesh and the live cursor
  position in the units you chose. A document that needs no WebAssembly kernel,
  such as a plain STL, honestly reads `Kernels idle`. The Post-Processing
  status bar shows the meshio++ / MMG engine state, model counts, the timeline
  frame and your last Inspect pick.
- feat: the app's own screens use the same design — the toolbar and tab strip,
  home screen, AI chat, Kratos jobs panel, text editor, terminal and dialogs
  share one set of controls, spacing and icons. The **Terminal**, **Chat** and
  **Jobs** buttons now show as pressed while their panel is open, and the chat
  header's history, new-conversation and close controls are icon buttons.
- feat: Post-Processing's dock and dropdown menus are keyboard-navigable (arrow
  keys, `Esc` returns focus to the trigger), and the press-and-hold rotate and
  zoom buttons now respond to `Enter` and `Space`.
- fix: clicking the icon on a Post-Processing toolbar button did nothing; only
  the label responded. The quick-pick dialog's text field was also always
  visible because a content-security rule silently blocked the style that
  hid it.
- docs: an edited STEP, IGES, BREP, STL, OBJ or PLY keeps showing `N unsaved
  edits`. That is accurate: KKSS writes your edits to the `<model>.edits.json`
  sidecar (autosaved) and never into the source file, and **File ▸ Export…**
  is what produces a standalone one. A part's target mesh size is now edited in
  **FE Mesh ▸ Part sizes**, not in the Parts panel; the stored value is
  unchanged.

## [1.12.0] - 2026-09-20

- feat: **CAD-Preview updated to 2.7.0** (from 2.3.0) and **VSCode-MDPA-Preview
  to 4.0.7** (from 3.27.0). Pre-processing gains **saved view bookmarks** (name
  a camera orientation, projection, display mode and clip plane, and restore it
  from the View menu), **reusable meshing presets** (a *Saved presets* section
  in the FE Mesh panel with four bundled starters and a per-folder library the
  assistant shares), profiles that can be **sketched on a named construction
  plane**, **volume and point selection filters** plus **Zoom to selection**,
  per-band **operation-preview colouring**, **Standard Parts thumbnails**,
  **bounded assembly clash checks** (pairs past a budget are reported as
  unchecked, never as clash-free), a **resizable sidebar**, keyboard navigation
  for dropdown menus, and clip caps that follow part visibility. Post-processing
  gains a **Variables** sidebar section — named formulas, distances (to a file, a
  SubModelPart or the mesh's own exterior skin) and **global reductions**
  (min/max/mean/std/…) usable by name in any formula, including the remesh
  sizing formula — a **Boundary-layer remesh preset** that prepares those
  variables for you, remeshing that now **carries data fields** onto the new
  mesh, and header-only in-file **timelines for MED, CGNS and Tecplot** through
  meshio++ 12.0.0.
- fix: a profile authored on a named plane **no longer disappears when its model
  is reopened**. The viewer host resolved plane references only after the first
  tessellation, so the kernel skipped a plane-authored profile that carried no
  placement of its own.
- feat: the AI assistant sees the new tools — `save_mesh_preset`,
  `list_mesh_presets`, `apply_mesh_preset`, `compare_mesh_refinement` (which
  meshes one model at several sizes and compares cost against element quality)
  and `mesh_capabilities` — with the preset writers and the refinement sweep
  behind the usual approval prompt. Its description of which formats report a
  step count before a read is corrected: MED, CGNS and Tecplot now do too.

## [1.11.0] - 2026-09-17

- fix: pre-create `/tmp/.X11-unix` root-owned in the streamed-desktop Docker
  image, removing an intermittent Xvfb startup race that could make the
  container exit before noVNC came up (a non-root Xvfb is refused permission
  to create that directory itself). `v1.10.0`'s release build hit this once
  on the arm64 image and passed on retry — no functional change to the app
  itself.
- docs: expand the roadmap with a Web service tier — login, TLS, session
  lifecycle, operator-provisioned settings, file transfer, cloud accounts
  without a local browser, a Kratos-enabled image variant, GPU rendering, and
  a reference per-user orchestrator for the streamed-desktop Docker image.

## [1.10.0] - 2026-09-17

- feat: **CAD-Preview updated to 2.3.0** (from 1.13.0) and **VSCode-MDPA-Preview
  to 3.27.0** — the interactive CAD viewer gains a **Clash panel** (Part-vs-Part
  interference checks, single pair or all pairs at once), the Parts panel's
  **Copy BOM** button, a **Primitives panel** (recognize a B-rep's solids and
  export or save them as a reusable parametric macro), a **Mesh-operations
  panel** for meshio-imported sources (clean/decimate/smooth/subdivide/refine/
  agglomerate/convert-cells), an **Auto-decimate** opt-in when Mesh Health's
  healability check hits its triangle ceiling, a bundled **starter macro
  library** (three ready-to-run macros shipped with the app, shown read-only
  alongside your own), and **File ▸ Export Drawing Sheet…** (several
  orthographic/iso views on one scaled sheet with a title block). The
  interactive viewer also now correctly respects a model already **baked**
  in place by the assistant's `save_model` tool, instead of risking a
  double-applied edit on reopen.

## [1.9.0] - 2026-09-15

- feat: add a dedicated Kratos Jobs panel with active-job counts, progress,
  logs, cancellation, reconnect recovery, and server-owned background job
  tracking shared with the AI assistant.
- feat: replace the application icon with a tessellated teal kissing-lips mark
  inspired by the Kratos mesh aesthetic.

## [1.8.0] - 2026-09-09

- fix: refresh native menu availability when switching modes, restoring mesh
  actions such as time-series packing after opening a mesh from CAD mode.

- fix: bundle the CAD assistant kernel with KKSS runtime loaders so geometry
  and mesh tools work without the extension's external npm packages.

- feat: show readable Kratos startup errors with app-local uv installation and
  retry controls in chat. Recovery leaves CAD and mesh running; no PATH or
  shell-profile changes are needed.
- fix: constrain the pinned Kratos server to MCP Python 1.x, restoring startup
  after the incompatible MCP Python 2.x release.

- fix: keep the assistant's tool definitions stable throughout each user turn,
  including retries, so MCP servers connecting in the background do not
  invalidate the prompt-cache prefix. Newly ready tools join the next turn.

## [1.7.1] - 2026-09-08

- fix: the Docker image build now runs `apt-get upgrade` before installing
  its runtime libraries, so a rebuilt image picks up Debian security
  point-releases instead of reusing a stale cached apt layer indefinitely.
  `v1.7.0`'s release build failed the vulnerability scan on 6 already-fixed
  HIGH-severity CVEs in `libaom3`/`libssh2-1` for exactly this reason — no
  functional change to the app itself

[2.4.0]: https://github.com/loumalouomega/KKSS/compare/v2.3.1...v2.4.0
[2.3.1]: https://github.com/loumalouomega/KKSS/compare/v2.3.0...v2.3.1
[2.3.0]: https://github.com/loumalouomega/KKSS/compare/v2.2.0...v2.3.0
[2.2.0]: https://github.com/loumalouomega/KKSS/compare/v2.1.0...v2.2.0
[2.1.0]: https://github.com/loumalouomega/KKSS/compare/v2.0.0...v2.1.0
[2.0.0]: https://github.com/loumalouomega/KKSS/compare/v1.11.0...v2.0.0
[1.12.0]: https://github.com/loumalouomega/KKSS/compare/v1.11.0...v1.12.0
[1.11.0]: https://github.com/loumalouomega/KKSS/compare/v1.10.0...v1.11.0
[1.10.0]: https://github.com/loumalouomega/KKSS/compare/v1.9.0...v1.10.0
[1.9.0]: https://github.com/loumalouomega/KKSS/compare/v1.8.0...v1.9.0
[1.8.0]: https://github.com/loumalouomega/KKSS/compare/v1.7.1...v1.8.0
[1.7.1]: https://github.com/loumalouomega/KKSS/compare/v1.7.0...v1.7.1

## [1.7.0] - 2026-09-08

- feat: **both engines updated** — Pre-Processing to CAD-Preview 1.13.0 (from
  1.12.0) and Post-Processing to VSCode-MDPA-Preview 3.21.0 (from 3.15.1)
- feat: Pre-Processing gains **wrap** — develops a flat sketch face onto a
  cylinder/cone target (true surface development, not projection) as a new
  solid, or fused/cut into the target — and **loft guide rails**, steering a
  loft between two closed sections along an edge instead of a straight blend
- feat: Post-Processing now **reads OpenFOAM cases**, not just writes them —
  opening a `.foam` marker loads its `constant/polyMesh/` tree with named
  boundary SubModelParts recovered from `constant/polyMesh/boundary`, and the
  preview watches that tree so re-running `blockMesh`/`snappyHexMesh` refreshes
  it in place. `.foam` now opens in Post-Processing, not Pre-Processing, since
  post mode can finally read it; in-place save stays refused (the opened file
  is a 0-byte marker, so writing it would collapse every patch name)
- feat: **Refine is now selective** — the whole mesh as before, or just the
  cells a per-cell field marks (defaulting to the error estimator's own output)
  or a SubModelPart; the neighbours of a selected cell get the smallest partial
  split that keeps the mesh conforming, so the refined region has no hanging
  nodes (triangles and tetrahedra only)
- feat: **level-set splitting can keep your mesh's own structure** — Materials
  & base references puts each split cell back into its original block and
  SubModelParts instead of the generic `MMG_Domain_Inside`/`_Outside` pair, and
  can clean up parasitic components below a volume fraction or that don't
  touch a named boundary
- feat: **Pack Time Series Into One File…** (File menu) combines a finished
  run's hundreds of per-step files into a single XDMF time series, streamed
  one step at a time and cancellable; the packed file reopens as the same
  scrubbable timeline
- feat: **mesh edits are unsaved work KKSS now protects** — applying an
  operation marks a mesh tab dirty (a `●` in the tab strip), and closing that
  tab or quitting with one open prompts Save / Don't Save / Cancel, the same
  as the text editor already did. Edits are never auto-saved
- feat: **Undo / Redo Mesh Operation** on `Ctrl+Alt+Z` / `Ctrl+Alt+Shift+Z`
  (not the plain `Ctrl+Z` the sidebar buttons already answered to, which would
  otherwise steal the text editor's own undo)
- feat: a mesh over **Settings ▸ Mesh Viewer Defaults ▸ Large-Mesh Summary
  Threshold…** (default 250 MB) opens as a header summary — counts, blocks,
  field names, regions, time steps — instead of loading in full, with an
  **Open full mesh anyway** button
- feat: the AI assistant gained the **mesh_pack_series** tool (Pack Time
  Series, above), gated the same way as every other tool that writes a file
- fix: a `.foam`'s content watcher, and a GiD ascii `.post.msh`/`.post.res`
  pair's timeline watcher, now actually fire — both patterns fell through the
  file watcher's matcher unmatched

[1.7.0]: https://github.com/loumalouomega/KKSS/compare/v1.6.0...v1.7.0

## [1.6.0] - 2026-09-07

- fix: two flaky-test fixes in the chat service test suite (a real-fs-flush
  race in the "New chat while a tool approval is open" test, and a too-tight
  real-timer budget in the shared test helper that could be outrun under CI
  load) — no functional changes to the app itself

## [1.5.0] - 2026-09-06

- feat: **the assistant asks before it changes anything** — a tool call that
  writes files, starts a solve, or that KKSS has no policy for now appears in
  the chat with its full arguments and **Allow** / **Always allow in this chat**
  / **Deny** buttons, instead of running the moment the model asks for it.
  Read-only tools (inspect, measure, mesh info, render…) still run silently, so
  asking questions is unchanged. A denial is reported back to the assistant, so
  it explains what it wanted rather than retrying. Tune or disable it under
  **Settings ▸ LLM Assistant ▸ Tool Approval**; the default asks before writes.
  Note the **MCP Server** endpoint is not covered — an external client has no
  one to ask, so it stays protected by its bearer token alone
- feat: **open and save files directly from Google Drive, Dropbox and
  OneDrive** — **File ▸ Open from Cloud…** browses a connected account and
  downloads the model (and its sidecars) into a local staging cache, from which
  it behaves exactly like a local document; edits upload back on **File ▸ Save**
  and a few seconds after each autosave. Bring your own OAuth client under
  **Settings ▸ Cloud Accounts** — no KKSS-owned credentials are baked in. A file
  changed on the provider since KKSS last synced is never overwritten: your copy
  is kept and uploaded beside it as a `(conflict …)` copy. Quitting mid-upload
  holds the quit briefly to finish, and anything still unsent is reported on the
  next launch rather than lost
- fix: **CAD sidecars are written atomically** — `.parts.json`, `.edits.json`,
  `.annotations.json`, `.view.json`, `.planes.json`, `.mesh.json`, `.geo` and
  the macro library now use the same temp-file + fsync + rename path
  `state.json` already used, so a desktop sync client (Drive, Dropbox, OneDrive)
  watching your project folder can no longer upload a half-written sidecar or
  raise a spurious "conflicted copy"
- feat: **both engines updated** — Pre-Processing to CAD-Preview 1.12.0 (from
  1.8.0) and Post-Processing to VSCode-MDPA-Preview 3.15.1 (from 3.12.0)
- feat: Pre-Processing can **start from nothing** — **File ▸ New Blank Model…**
  creates an empty `.brep` and opens it, so the Edits panel's whole creation
  vocabulary (primitives, sketch profiles, wireframe modeling, booleans,
  fillets, patterns) works from scratch; it refuses to overwrite an existing
  model rather than leaving its edit history replaying against nothing
- feat: Pre-Processing reads **OpenSCAD** models — `.csg` directly, and `.scad`
  through a user-installed `openscad` binary configurable at **Settings ▸ CAD
  Viewer Defaults ▸ OpenSCAD Binary…**; both are import-only, and anything the
  importer approximates or skips is reported rather than silently dropped
- feat: an edit operand can be **pinned as a query** instead of a positional
  entity id — re-matched geometrically on every replay, so an op keeps naming
  the right face after the op list is spliced. Parts carry the same mechanism
  and are re-resolved when a document opens; a query that no longer derives
  freezes on its cached ids with a warning rather than resolving to the wrong
  entity
- feat: **collapsible sidebar sections** in Pre-Processing — all nine panels
  collapse to their header independently, remembered per document
- feat: new Pre-Processing edit ops — `rib` and `drill`, an `upToFace`
  terminator for extrude, region `pick` on extrude/revolve/sweep, and loft
  `smoothing`
- feat: Post-Processing remeshing gains an **anisotropic** mode (adapts the mesh
  to the curvature of a scalar field via its Hessian), **frozen** EntityBlocks
  and SubModelParts MMG must leave bit-identical, and per-block/per-part
  `hmin`/`hmax`/`hausd` **local size bounds**
- feat: a global **Edges** toggle in Post-Processing's View ▾ menu — faces and
  cell edges share one alpha, so a transparent mesh no longer has to read as a
  wire cage; and **isolated nodes** are now reported and drawn per SubModelPart,
  not only per whole model
- feat: **File ▸ Open Recent** lists the last ten meshes you opened, newest
  first, with Clear Recent; entries that have moved or been deleted drop off by
  themselves
- feat: the AI assistant learned the new surface — `resolve_selector` /
  `synthesize_selector`, the OpenSCAD routes, anisotropic/frozen/local-size
  remeshing, and `mesh_info`'s header-only `metadataOnly` fast path and
  `isolatedNodes` section
- note: SpaceMouse 6DOF input, added upstream in CAD-Preview 1.12.0, is
  deliberately **not** included — it needs a second native module (`node-hid`)
  and `node-pty` is intentionally the only one KKSS ships

## [1.4.0] - 2026-09-03

- feat: **both engines updated** — Pre-Processing to CAD-Preview 1.8.0 (from
  1.2.6) and Post-Processing to VSCode-MDPA-Preview 3.12.0 (from 3.0.0),
  twenty releases of viewer work between them
- feat: Post-Processing gains **split view** (1, 2 or 4 viewports, each with
  its own camera, field settings and clip plane), a **run manager** that
  starts a Kratos solve as a tracked process with a real exit code and live
  progress read from `vtk_output/`, **viewport recording** to WebM or a
  numbered PNG sequence, **beam rendering** (line elements drawn at their real
  cross-section from `Properties` `CROSS_AREA`), a **data table** with CSV and
  XLSX export, **field-value plots over time**, **field integrals**,
  watertightness reporting, an **operation queue**, and multi-point
  **constraints parsed as real entities** that every edit operation now
  maintains instead of dropping
- feat: Pre-Processing gains **split view with linked cameras across tabs**,
  **live operation preview** before Apply, a **macro library** of named
  parameterized scripts, **named construction planes**, **hover-explain** and
  query-based **selection groups**, **mesh repair** (fTetWild) and
  **promote-to-B-rep**, **primitive recognition** and **region fitting**,
  **2D drawing export** (silhouette SVG/DXF and hidden-line-removal technical
  drawings), **SVG/DXF import**, and **tolerance bands** on pinned measurements
- feat: **new native menu entries** for the mesh viewer's hidden File strip —
  *Reload from Disk* (`Ctrl+Alt+R`, which replays applied edits onto the
  re-read file rather than discarding them), *Export Data Table…* and
  *Stop Kratos Run*
- feat: solver runs are now **shared across every Post-Processing tab** and
  outlive the tab that started them; finished results open in a **new** tab
  jumped to the latest complete step
- feat: more importable formats — Pre-Processing reads OpenFOAM `.foam` cases
  and `.msh`/`.msh2`/`.inp`/`.unv`/`.su2`/`.mesh`, and both engines read GiD
  postprocess (`.post.msh`/`.post.res`/`.post.bin`/`.post.h5`) via meshio++
  10.20.2. File routing now resolves **compound extensions by longest suffix**,
  so `case.post.msh` is recognised as GiD rather than as a Gmsh `.msh`
- fix: colour-by-field in Pre-Processing now reports the actual reason a field
  cannot be used instead of guessing between three possible causes
- chore: the AI chat sidebar's tool descriptions cover the new surfaces —
  cad-preview grew from 23 to 44 tools and kratos-mdpa from 15 to 21

## [1.3.0] - 2026-08-05

- feat: **both modes now support several open documents at once**, each in
  its own tab. A new tab strip sits below the toolbar in Pre- and
  Post-Processing, with a **+** button and **File ▸ New CAD/Mesh Tab** to
  open a second document alongside the first — each tab keeps its own
  camera, edit history, and (in Post-Processing) its own Flowgraph session,
  fully independent of every other open tab. Close a tab with its **✕** or
  `Ctrl+W`; closing needs no confirmation, since neither viewer has an
  app-level "unsaved changes" concept (both autosave their sidecars).
  `Ctrl+O` keeps its existing behavior — it replaces the focused tab's
  document — so opening a *second* one is always an explicit action
- feat: a mesh exported from a Pre-Processing tab now opens in a **new**
  Post-Processing tab instead of replacing whatever the user currently has
  focused there
- chore: the AI chat sidebar's context now lists every open document per
  mode, marking which one is currently focused, instead of only the single
  file each mode used to have open

## [1.2.3] - 2026-08-04

- fix: **the multi-arch Docker image should now actually publish.** Both
  architectures have been building, booting and pushing cleanly since 1.2.2;
  what failed was the final step that merges them into one tag. The two
  registries were declared as two separate image exporters, and because each
  push carries its own provenance attestation naming that registry, the two
  manifest indexes hash differently — so the single digest the build reports
  was only ever valid in the second registry, and merging it into the first
  failed with "not found". Both registry names now ride on one exporter, which
  produces one digest valid in both

## [1.2.2] - 2026-08-04

- chore: **the Docker image still is not published for linux/arm64.** Its boot
  check fails on the native ARM runner while the same image, cross-packaged and
  run under emulation, starts cleanly — app process alive, X display up, window
  created, healthcheck green — so the cause is environmental rather than the
  arm64 artifact. The check used to dump the container's logs only *after* its
  assertions, so a failure reported nothing but `exit code 1`; it now always
  reports the container's state (including whether it was OOM-killed) and its
  last 100 log lines, and gives up as soon as the container exits rather than
  polling a dead container for two minutes. linux/amd64 builds, boots and
  scans cleanly

## [1.2.1] - 2026-08-04

- fix: **the 1.2.0 Docker image never reached the registries.** Its workflow
  referenced a `aquasecurity/trivy-action` version that does not exist, so both
  architecture jobs died during setup before building anything, and the
  Dockerfile tripped the new hadolint step (a pipe in a `RUN` without
  `pipefail`). The pipe is gone — GNU `find`'s `-print -quit` replaces
  `… | head -1` — and the scanner is pinned to a real release. The 1.2.0
  desktop installers were unaffected and published normally
- chore: the Dockerfile is now clean under hadolint at its strictest level:
  the `HEALTHCHECK` uses exec form, and `USER` is numeric (`1000:1000`) so a
  runtime that enforces non-root without reading `/etc/passwd` — Kubernetes'
  `runAsNonRoot`, for one — can still resolve it

## [1.2.0] - 2026-08-04

- feat: **the Docker image shrinks from 5.54 GB to 1.99 GB** (−64%, measured on
  linux/amd64). The Dockerfile is now multi-stage: one stage builds and
  packages the app with the project's own electron-builder config, and the
  final image carries only that packaged output plus the X/VNC stack — no npm,
  no source tree, and none of the ~730 MB of `cad/` + `mesh/` build-only
  dependencies
- feat: **images for linux/arm64 as well as linux/amd64**, published to
  **GHCR** (`ghcr.io/loumalouomega/kkss`) alongside Docker Hub. Each
  architecture builds on its own native runner and the two are merged into one
  multi-arch tag
- feat: **`docker-compose.ghcr.yml`** runs the published image with no
  checkout, no submodules and no build; both compose files now take
  `KKSS_PORT`, `KKSS_WORKSPACE` (a host path *or* a named volume) and
  `KKSS_TAG`, and `npm run docker:up:ghcr` / `docker:down` / `docker:logs`
  wrap them
- feat: the container **runs as the unprivileged `kkss` user** (uid 1000)
  instead of root, and the packaged app is root-owned and read-only to it.
  **Breaking:** settings moved from `/root/.config/kkss` to
  `/home/kkss/.config/kkss` — see the web-deployment guide for the one-command
  volume migration
- fix: the entrypoint now supervises every process it starts. Previously it
  waited only on Electron, so a dead Xvfb, x11vnc or websockify left the
  container "up" while serving nothing; it also forwards SIGTERM to its
  children, so `docker stop` returns promptly instead of waiting out the
  10-second SIGKILL timeout
- fix: install `x11-utils`. The entrypoint polls `xdpyinfo` to wait for the
  virtual display, but nothing provided it, so that readiness check was a
  silent no-op
- chore: the image's healthcheck now asserts the X display and the app process
  as well as the noVNC port; CI adds hadolint plus a Trivy scan, and checks the
  container is unprivileged and free of a leaked build toolchain

## [1.1.0] - 2026-08-04

- feat: bump the CAD submodule to 1.2.6 (from 1.0.5) and the mesh submodule to
  3.0.0 (from 2.8.3), bringing to **Pre-Processing** mode:
  - **Save / Load Preprocess…** — bundle a CAD file and its sidecars into one
    `.zip` and restore it later, now reachable from the native File menu. The
    archive carries a per-entry SHA-256 and a reader-version gate, and the
    reader rejects tampered entries, zip bombs and path-traversal names rather
    than half-restoring; KKSS also refuses to restore an archive to a
    destination whose extension doesn't match its source format
  - **Persistence that survives a reopen**: pinned measurements
    (`<model>.annotations.json`) and the camera / display mode / projection /
    clip plane (`<model>.view.json`), plus a real XCAF assembly structure in
    the Components tree and external-change reconciliation for the source and
    every sidecar
  - **Configurable B-rep tessellation** (Draft / Standard / Fine) and a cached
    parse: an interactive edit now replays against a cached base shape instead
    of re-reading the file — measured at ~14× faster on the bundled STEP
    fixture (1511 ms → 104 ms)
  - **Smooth-edge classification**, so patch seams can be hidden
  - **A new import route**: `.vtk`/`.vtu`/`.med`/`.cgns`/`.exo`/`.xdmf`/`.mdpa`
    open in CAD mode as boundary surfaces through meshio++, with named regions
    turned into Parts and any scalar point/cell field usable to colour the
    model. Opening one normally still lands in Post-Processing, which reads
    them natively — use Pre-Processing's own Open… dialog (or drag-and-drop)
    for the geometry-only import
  - **Unit conversion on export** (mm/cm/m/in/ft), for the model Export command
    and the FE Mesh panel alike — a real geometric scale, with STEP/IGES header
    units written to match — plus **MED, CGNS and XDMF** mesh targets Gmsh's
    own writers cannot produce
  - **Measurement, mass properties and markup**: distance/length/angle/radius
    with an ⟟ Exact button that recomputes against the true OCCT geometry,
    volume/area/centre-of-mass/inertia for the model or one entity, and a
    freehand/line/arrow/rectangle/circle annotation layer baked into
    screenshots
  - **Toolbar dropdowns and display modes**: Fit/Tree/FE Mesh plus View ▾ /
    Select ▾ / Measure ▾ / Markup ▾, five whole-model render modes, a capped
    clipping plane, exploded view, per-part isolate/hide with a tree filter,
    and an orthographic/perspective toggle
  - **Mesh quality statistics** with the worst elements highlighted through the
    model, hex-dominant meshing, and best-effort **entity-id rebinding** so a
    Part survives a topology-changing edit elsewhere in the model
  - **Screenshot to PNG** (`Ctrl+Alt+P`, shared with post mode)
- feat: and to **Post-Processing** mode:
  - **A unified interface** with the CAD viewer, built on a shared design-token
    layer: solid pill buttons, a distinct sidebar column, one dropdown recipe,
    a redesigned nav card and orientation cube, and one floating-panel chrome
  - **Inspect**: click any node/element/condition to read its id, block,
    SubModelPart membership and every field value at it, with a Measure
    sub-mode between two nodes
  - **Threshold** field mode, a component selector, lockable colour ranges, log
    scale, discrete bands, 12 colormaps and an in-scene scalar bar; per-layer
    opacity; **Lighting…** and **Camera Bookmarks…**; and an oblique **Free**
    clip normal
  - **meshio++ 9.9.0**: `.med` becomes a writable format, and SubModelParts now
    survive an export to MED (families), Abaqus (`*NSET`/`*ELSET`) and — block
    names — Exodus; CGNS and Exodus keep field data they used to drop
- feat: the native File menu gains **Save Problem…** (`Ctrl+Alt+S`), **Load
  Problem…** (`Ctrl+Alt+O`) and **Screenshot…** (`Ctrl+Alt+P`) — the mesh
  viewer's own in-view File menu moved into a menu bar that KKSS hides in
  favour of the native one, so those entries live here now
- feat: **Settings ▸ CAD Viewer Defaults** — up axis, default mesh-size preset,
  B-rep tessellation quality, and grid/axes on open, seeding each newly opened
  CAD document
- feat: the AI chat sidebar's system prompt describes CAD-Preview's 23 tools
  (from 13) — mass properties, inspect/measure/measure_exact, interference
  checks, model comparison, render snapshots, standard-part search, parametric
  scripts — and the mesh server's MED writer and time-step support
- fix: `check-theme-vars` now scans mesh's `design-system.css` and additionally
  guards `--ds-*` token closure, so the layer `style.css` depends on can't go
  missing silently
- chore: patch every open Dependabot advisory in both lockfiles (`undici`,
  `ip-address`, `fast-uri`, `postcss`, `hono`, `tar`, `brace-expansion`) — all
  dev/build-time except `fast-uri`, which ships bundled via the MCP SDK

## [1.0.8] - 2026-07-28

- feat: bump the mesh submodule to 2.8.3 (from 2.2.0) and the CAD submodule to
  1.0.5, bringing to Post-Processing mode:
  - **10 new mesh operations**, in six collapsible sidebar subcategories:
    smoothing (Taubin/Laplacian), RCM/Morton/Hilbert renumbering,
    space-filling-curve partitioning, uniform refinement, quadratic → linear,
    simplexify, box/plane crop, a safe formula field calculator with
    nodal ↔ elemental averaging, and mesh merging with an optional
    coincident-node weld — all undoable, saveable as recipes, and reachable
    from the `mesh_transform` MCP tool
  - **SPHERE / particle meshes**: one-node elements render as real sphere
    glyphs scaled in model space, with a suggested radius for the usual
    radius-less DEM/peridynamics file and an undoable **Set element radius**
    operation that creates or scales the field
  - **Face normals** for spotting inverted elements, and **Export skin…** —
    the boundary of a mesh's volume cells as a standalone surface mesh (also
    the new `mesh_extract_skin` MCP tool)
  - **Expression-driven remesh sizing**: MMG's new `size = ƒ(h)` mode sets each
    node's target size from a formula over the nodal size, the whole-mesh size
    statistics and the coordinates, with per-SubModelPart overrides
  - **New formats** via meshio++ 9.3.0 (from 6.6.1): Exodus II `.e`/`.exo`/
    `.ex2` (read + write, with the time steps stored *inside* the file driving
    the timeline), CGNS, MOAB `.h5m`, `.hmf`, and read-only Salome `.med` — 39
    read / ~35 write formats in total. Named groups (Gmsh physical groups,
    Abaqus sets, Exodus element blocks / node sets / side sets) now arrive as
    SubModelParts
  - **Toolbar cleanup**: Mesh Size moved into a new **Advanced** menu alongside
    Spheres…, Face normals and Export skin…
- feat: the vscode shim now implements `window.showQuickPick` (routed to the
  app's own modal picker), which is what the new Export skin… flow uses to
  choose its output format
- feat: the AI chat sidebar's system prompt describes the new formats,
  operations and Exodus time-step selection, so the assistant can use them
- fix: define the `--vscode-inputValidation-error{Border,Foreground}` theme
  variables the mesh viewer's expression-validation styling needs
- security: pin `fast-uri` ≥ 3.1.4 (GHSA-v2hh-gcrm-f6hx, host confusion via a
  literal backslash authority delimiter) and `@hono/node-server` ≥ 2.0.5
  (GHSA-frvp-7c67-39w9, `serve-static` path traversal on Windows via an encoded
  backslash) through npm `overrides`. Both arrive via
  `@modelcontextprotocol/sdk`, whose own ranges still admit the vulnerable
  versions, and both are bundled into `out/main.js` — so they shipped in the app

## [1.0.7] - 2026-07-18

- feat: show a "What's New" dialog automatically when the app is launched
  after a version upgrade, listing the CHANGELOG.md entries since the last
  version you ran; reopen the full history any time from **Help ▸ What's
  New…**

## [1.0.6] - 2026-07-18

- feat: bump the mesh submodule to meshio++ 6.6.1, adding read support for
  EnSight Gold (`.case`/`.geo`) and Triangle (`.poly`) meshes and export to
  the write-only SVG/TikZ figure formats (a new "Figures" export menu group)
- docs: format counts and lists updated across README.md, doc/, CLAUDE.md,
  and the AI chat sidebar's system prompt to reflect the 32 read / 29 write
  meshio++ formats

## [1.0.5] - 2026-07-18

- ci: publish the streamed-desktop Docker image to Docker Hub as
  [`vmataix/kkss`](https://hub.docker.com/r/vmataix/kkss) (`X.Y.Z` +
  `latest`, linux/amd64) on release tags, gated on the boot healthcheck (#22)
- docs: the web-deployment guide and README now lead with the prebuilt-image
  quickstart (`docker run vmataix/kkss:latest`)

## [1.0.4] - 2026-07-18

- feat: run KKSS in the browser via Docker — the unmodified desktop app runs
  headless (Xvfb + SwiftShader) and is streamed with x11vnc + noVNC on port
  6080 (`docker/Dockerfile`, `docker/entrypoint.sh`, `docker-compose.yml`,
  `npm run docker:build` / `docker:up`); single-user/demo scope
- ci: add a Docker workflow that builds the image and boot-checks it (noVNC
  answering + Electron process alive)
- docs: new web-deployment guide (`doc/guide/web-deployment.md`) covering
  quickstart, volumes, environment variables, and security caveats

## [1.0.3] - 2026-07-18

- ci: fix the smoke test's CAD case spuriously failing Playwright's own
  `electron.launch()` timeout — it was hardcoded to 60s, shorter than the
  case's own 90s deadline, so the heavier OCCT+WebGL boot could never use
  its full budget

## [1.0.2] - 2026-07-17

- ci: make the smoke test robust to the headless-GPU render crash

## [1.0.1] - 2026-07-17

- Version bump only; no functional changes since 1.0.0.

## [1.0.0] - 2026-07-17

- Sync cad/mesh submodules (v1.0.3 / v2.1.0) and add an interface-scale
  control (zoom presets, `Ctrl +`/`Ctrl -`/`Ctrl+Shift+0`) (#21)
- ci: force software WebGL (ANGLE+SwiftShader) for the smoke test and retry
  mesh smoke cases

## [0.9.1] - 2026-07-16

- chore: add Dependabot configuration and apply its first batch of dependency
  bumps (GitHub Actions, `@xterm/xterm`, `@xterm/addon-fit`, `chokidar`,
  TypeScript, `@types/node`) (#7-#17)

## [0.9.0] - 2026-07-16

- feat: add support for 25+ extended mesh formats via meshio++ integration
  (#18)
- chore: sync cad/mesh submodule references

## [0.8.0] - 2026-07-16

- chore: bump dependencies for the 0.8.0 release
- Add Ko-fi username for funding support

## [0.7.0] - 2026-07-14

- feat: introduce `McpHub` for shared MCP server management, and add an
  optional HTTP meta MCP server for external LLM clients
- feat: add OS glyphs for the download page; refactor and clarify
  documentation

## [0.6.0] - 2026-07-14

- feat: integrate the Flowgraph node-editor problemtype (#6)
- chore: relicense the project from GPL to AGPL-3.0-only (required by the
  AGPL-3.0 Flowgraph dependency)
- docs: add the end-to-end verification skill for the KKSS Electron app

## [0.5.0] - 2026-07-13

- feat: implement one-way sync of mesh exports from CAD/pre mode into post
  mode (#5)
- feat: add a `gmsh-wasm` alias for the CJS build to support top-level await
  in the ESM entry point

## [0.4.0] - 2026-07-13

- Add tests for chat services and update dependencies (#4)

## [0.3.3] - 2026-07-12

- fix: use system `fpm` for arm64 `.deb` packaging

## [0.3.2] - 2026-07-12

- fix: disable hard-link copying in the package installers step

## [0.3.1] - 2026-07-12

- feat: clean the release directory before packaging installers

## [0.3.0] - 2026-07-12

- feat: add an embedded terminal using node-pty and xterm.js, with a hide
  option
- feat: add a text editor with CodeMirror integration, and "open current file
  in text editor" support
- feat: add a config-driven home screen menu
- feat: add VS Code tasks for building and installing KKSS locally on Windows
- docs: enhance documentation, update icons, add logo and license/copyright
  information (#3)

## [0.2.0] - 2026-07-10

- feat: enhance the release workflow and documentation for multi-architecture
  support

## [0.1.0] - 2026-07-10

- Initial public release: CAD-Preview and VSCode-MDPA-Preview embedded as git
  submodules, icon assets, and base build scripts

[4.6.0]: https://github.com/loumalouomega/KKSS/compare/v4.5.0...v4.6.0
[4.5.0]: https://github.com/loumalouomega/KKSS/compare/v4.4.0...v4.5.0
[4.4.0]: https://github.com/loumalouomega/KKSS/compare/v4.3.0...v4.4.0
[4.3.0]: https://github.com/loumalouomega/KKSS/compare/v4.2.0...v4.3.0
[4.2.0]: https://github.com/loumalouomega/KKSS/compare/v4.1.0...v4.2.0
[4.1.0]: https://github.com/loumalouomega/KKSS/compare/v4.0.0...v4.1.0
[4.0.0]: https://github.com/loumalouomega/KKSS/compare/v3.18.0...v4.0.0
[3.18.0]: https://github.com/loumalouomega/KKSS/compare/v3.17.0...v3.18.0
[3.17.0]: https://github.com/loumalouomega/KKSS/compare/v3.16.0...v3.17.0
[3.16.0]: https://github.com/loumalouomega/KKSS/compare/v3.15.0...v3.16.0
[3.15.0]: https://github.com/loumalouomega/KKSS/compare/v3.14.0...v3.15.0
[3.14.0]: https://github.com/loumalouomega/KKSS/compare/v3.13.0...v3.14.0
[3.13.0]: https://github.com/loumalouomega/KKSS/compare/v3.12.0...v3.13.0
[3.12.0]: https://github.com/loumalouomega/KKSS/compare/v3.11.0...v3.12.0
[3.11.0]: https://github.com/loumalouomega/KKSS/compare/v3.10.0...v3.11.0
[3.10.0]: https://github.com/loumalouomega/KKSS/compare/v3.9.0...v3.10.0
[3.9.0]: https://github.com/loumalouomega/KKSS/compare/v3.8.0...v3.9.0
[3.8.0]: https://github.com/loumalouomega/KKSS/compare/v3.7.0...v3.8.0
[3.7.0]: https://github.com/loumalouomega/KKSS/compare/v3.6.0...v3.7.0
[3.6.0]: https://github.com/loumalouomega/KKSS/compare/v3.5.0...v3.6.0
[3.5.0]: https://github.com/loumalouomega/KKSS/compare/v3.4.0...v3.5.0
[3.4.0]: https://github.com/loumalouomega/KKSS/compare/v3.3.0...v3.4.0
[3.3.0]: https://github.com/loumalouomega/KKSS/compare/v3.2.0...v3.3.0
[1.6.0]: https://github.com/loumalouomega/KKSS/compare/v1.5.0...v1.6.0
[1.5.0]: https://github.com/loumalouomega/KKSS/compare/v1.4.0...v1.5.0
[1.4.0]: https://github.com/loumalouomega/KKSS/compare/v1.3.0...v1.4.0
[1.3.0]: https://github.com/loumalouomega/KKSS/compare/v1.2.3...v1.3.0
[1.2.3]: https://github.com/loumalouomega/KKSS/compare/v1.2.2...v1.2.3
[1.2.2]: https://github.com/loumalouomega/KKSS/compare/v1.2.1...v1.2.2
[1.2.1]: https://github.com/loumalouomega/KKSS/compare/v1.2.0...v1.2.1
[1.2.0]: https://github.com/loumalouomega/KKSS/compare/v1.1.0...v1.2.0
[1.1.0]: https://github.com/loumalouomega/KKSS/compare/v1.0.8...v1.1.0
[1.0.8]: https://github.com/loumalouomega/KKSS/compare/v1.0.7...v1.0.8
[1.0.7]: https://github.com/loumalouomega/KKSS/compare/v1.0.6...v1.0.7
[1.0.6]: https://github.com/loumalouomega/KKSS/compare/v1.0.5...v1.0.6
[1.0.5]: https://github.com/loumalouomega/KKSS/compare/v1.0.4...v1.0.5
[1.0.4]: https://github.com/loumalouomega/KKSS/compare/v1.0.3...v1.0.4
[1.0.3]: https://github.com/loumalouomega/KKSS/compare/v1.0.2...v1.0.3
[1.0.2]: https://github.com/loumalouomega/KKSS/compare/v1.0.1...v1.0.2
[1.0.1]: https://github.com/loumalouomega/KKSS/compare/v1.0.0...v1.0.1
[1.0.0]: https://github.com/loumalouomega/KKSS/compare/v0.9.1...v1.0.0
[0.9.1]: https://github.com/loumalouomega/KKSS/compare/v0.9.0...v0.9.1
[0.9.0]: https://github.com/loumalouomega/KKSS/compare/v0.8.0...v0.9.0
[0.8.0]: https://github.com/loumalouomega/KKSS/compare/v0.7.0...v0.8.0
[0.7.0]: https://github.com/loumalouomega/KKSS/compare/v0.6.0...v0.7.0
[0.6.0]: https://github.com/loumalouomega/KKSS/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/loumalouomega/KKSS/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/loumalouomega/KKSS/compare/v0.3.3...v0.4.0
[0.3.3]: https://github.com/loumalouomega/KKSS/compare/v0.3.2...v0.3.3
[0.3.2]: https://github.com/loumalouomega/KKSS/compare/v0.3.1...v0.3.2
[0.3.1]: https://github.com/loumalouomega/KKSS/compare/v0.3.0...v0.3.1
[0.3.0]: https://github.com/loumalouomega/KKSS/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/loumalouomega/KKSS/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/loumalouomega/KKSS/commits/v0.1.0
