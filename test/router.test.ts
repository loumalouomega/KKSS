import { describe, expect, it } from "vitest";
import { modeForFile, modeForViewType, unsupportedSuffix } from "../app/main/router";
import { routeFile } from "../cad/src/fileRouter";

describe("modeForFile", () => {
  it("routes formats mesh never claims to cad regardless of active mode", () => {
    // Only sources that cannot open in mesh mode stay unconditional: the
    // B-rep/parametric formats (since mesh 5.13.0 STEP/IGES/glTF joined its
    // reader set, .brep/.csg/.scad are left) and 17.3.0's Tecplot binary,
    // whose reader meshio++ only reaches through cad's importer.
    for (const f of ["a.brep", "a.scad", "a.plt"]) {
      expect(modeForFile(f, "cad")).toBe("cad");
      expect(modeForFile(f, "mesh")).toBe("cad");
    }
  });

  it("lets the active mode decide the overlap cad routes with its own pipeline", () => {
    // mesh 5.13.0: STEP/IGES reads (the full artifact's OpenCASCADE returning
    // the solid's own triangulation) and glTF/GLB reads joined the mesh
    // registry, so these no longer act like CAD-only formats. cad still
    // reaches them with its OWN pipeline (occt for the B-reps, three.js for
    // glTF), which per the overlap rule means the active mode wins — an OS
    // launch (activeMode always "cad") keeps STEP opening in CAD, while a
    // mesh-mode tab opening one reads its skin instead. The cad routes that
    // go through its meshio++ BRIDGE (geometry-only boundary) still lose to
    // mesh (the .t19/.plt/… test below).
    for (const f of ["a.step", "a.stp", "a.iges", "a.igs", "a.gltf", "a.glb"]) {
      expect(modeForFile(f, "cad")).toBe("cad");
      expect(modeForFile(f, "mesh")).toBe("mesh");
    }
    // meshio++ 20.0.0's DXF reader/writer: mesh claims it, cad only exports it.
    expect(modeForFile("a.dxf", "mesh")).toBe("mesh");
  });

  it("routes mesh-only formats to mesh regardless of active mode", () => {
    for (const f of ["a.mdpa", "a.vtk", "a.vtu", "a.vtp", "a.vtm", "a.vti", "a.vts", "a.vtr"]) {
      expect(modeForFile(f, "cad")).toBe("mesh");
      expect(modeForFile(f, "mesh")).toBe("mesh");
    }
  });

  it("keeps the meshio-strategy formats in mesh mode even though cad claims them too", () => {
    // CAD-Preview 1.2 imports these through meshio++ as a geometry-only
    // boundary surface, so routeFile() now resolves them — but they are
    // post-processing formats here, and mesh mode reads them natively (fields,
    // blocks, SubModelParts). Without the strategy check they would fall into
    // the "active mode wins" branch and .mdpa would open in CAD mode.
    for (const f of ["a.mdpa", "a.vtk", "a.vtu", "a.med", "a.cgns", "a.exo", "a.e", "a.xdmf"]) {
      expect(routeFile(f)?.strategy).toBe("meshio"); // cad really does claim it
      expect(modeForFile(f, "cad")).toBe("mesh");
      expect(modeForFile(f, "mesh")).toBe("mesh");
    }
  });

  it("routes meshio++ 17.3.0's solver-result formats to mesh even though cad claims them", () => {
    // cad 3.20.0 routed the remaining meshio++ 17.3.0 writers as imports
    // (.plt/.xplt/.meshb/.t19/.fil/.rst/.d3plot) — strategy "meshio", the
    // geometry-only bridge, so they belong to the post-processing mode that
    // reads fields and SubModelParts, exactly like .mdpa above. cad 3.24.0
    // adds meshio++ 17.4.0's Nastran OP2 result writer (.op2) the same way.
    for (const f of ["a.xplt", "a.meshb", "a.t19", "a.fil", "a.rst", "a.d3plot", "a.op2"]) {
      expect(routeFile(f)?.strategy).toBe("meshio"); // cad really does claim it
      expect(modeForFile(f, "cad")).toBe("mesh");
      expect(modeForFile(f, "mesh")).toBe("mesh");
    }
  });

  it("routes the extended meshio++ formats to mesh regardless of active mode", () => {
    // Gmsh, Abaqus, Nastran, I-deas UNV, Netgen, SU2, Medit, EnSight Gold,
    // Triangle, Exodus II, CGNS, MOAB, HMF, Salome MED — read via
    // @meshioplusplus/wasm; cad's router claims none of these extensions.
    for (const f of [
      "a.msh", "a.inp", "a.bdf", "a.unv", "a.vol", "a.su2", "a.mesh", "a.case", "a.geo", "a.poly",
      "a.e", "a.exo", "a.ex2", "a.cgns", "a.h5m", "a.hmf", "a.med",
    ]) {
      expect(modeForFile(f, "cad")).toBe("mesh");
      expect(modeForFile(f, "mesh")).toBe("mesh");
    }
  });

  it("routes the expanded CAE reader suffixes to mesh mode", () => {
    // mesh 4.18.0 / meshio++ 16.27 adds Code_Aster, FEBio, Femap, libMesh,
    // COMSOL binary, Patran, Radioss, Z88, Elmer, MFEM partition and result
    // readers. Compound compressed libMesh suffixes must use longest-match
    // routing rather than being mistaken for plain .gz/.bz2 files.
    for (const f of [
      "a.mail", "a.feb", "a.neu", "a.xda", "a.xdr", "a.xda.gz", "a.xda.bz2",
      "a.xdr.gz", "a.xdr.bz2", "a.mphbin", "a.pat", "a.out", "a.rad",
      "a.z88", "a.elmer", "a.mfem-rank", "a.fil",
    ]) {
      expect(modeForFile(f, "cad")).toBe("mesh");
      expect(modeForFile(f, "mesh")).toBe("mesh");
    }
  });

  it("keeps mesh mode for the extensions cad 1.5.1 newly claimed", () => {
    // These used to be mesh-only (cad's router did not resolve them at all),
    // so they took the `meshOk`-only branch. cad 1.5.1 added them as meshio++
    // imports, which moves them into the cad-and-mesh branch — the strategy
    // check is now the only thing keeping them in mesh mode.
    for (const f of ["a.msh", "a.inp", "a.unv", "a.su2", "a.mesh"]) {
      expect(routeFile(f)?.strategy).toBe("meshio"); // cad really does claim it
      expect(modeForFile(f, "cad")).toBe("mesh");
      expect(modeForFile(f, "mesh")).toBe("mesh");
    }
  });

  it("routes the one format only cad can read to cad mode", () => {
    // cad 1.5.x reads .msh2, and mesh never registered it at all, so cad mode
    // is the only one that can open it and wins outright rather than by
    // active-mode preference.
    for (const f of ["a.msh2"]) {
      expect(routeFile(f)?.strategy).toBe("meshio");
      expect(modeForFile(f, "cad")).toBe("cad");
      expect(modeForFile(f, "mesh")).toBe("cad");
    }
  });

  it("routes the .foamcloud marker (mesh 6.9.x) to mesh mode", () => {
    expect(routeFile("case/spray.foamcloud")).toBeUndefined();
    expect(modeForFile("spray.foamcloud", "cad")).toBe("mesh");
  });

  it("routes .foam to mesh mode now that mesh 3.17.0 can read a case", () => {
    // Used to be cad-only, for the same reason .msh2 still is: a `.foam`
    // marker's real mesh lives in a sibling `constant/polyMesh/` TREE, and
    // mesh's staging used to only ever hand the reader a single file. mesh
    // 3.17.0 taught its staging to hold that tree (openfoamCase.ts), so .foam
    // moved from the cad-only branch into the cad-and-mesh one — mesh mode
    // wins there because it reads OpenFOAM natively (named boundary
    // SubModelParts recovered from constant/polyMesh/boundary), same as every
    // other meshio-strategy format above.
    expect(routeFile("a.foam")?.strategy).toBe("meshio");
    expect(modeForFile("a.foam", "cad")).toBe("mesh");
    expect(modeForFile("a.foam", "mesh")).toBe("mesh");
  });

  it("routes .amf to cad mode as a three-strategy mesh", () => {
    // cad 3.18.0 adds AMF beside 3MF/Collada; since cad 4.2 the host runs
    // Three.js's own loaders under Node so the five scene formats are
    // host-comparable like STL (only .3mf remains display-only). mesh never
    // claims the extension, so cad mode wins outright.
    expect(routeFile("a.amf")?.strategy).toBe("three");
    expect(modeForFile("a.amf", "cad")).toBe("cad");
    expect(modeForFile("a.amf", "mesh")).toBe("cad");
  });

  it("routes the cad 3.29.0 scene formats to cad mode", () => {
    // USD, VRML and FBX join the three.js preview set with the same routing
    // contract as 3MF/Collada/AMF; since cad 4.2 they are host-comparable
    // mesh sources (host Three.js loaders), leaving only .3mf display-only.
    // Mesh never claims these extensions.
    for (const f of ["a.usd", "a.usda", "a.usdc", "a.usdz", "a.wrl", "a.fbx"]) {
      expect(routeFile(f)?.strategy).toBe("three");
      expect(modeForFile(f, "cad")).toBe("cad");
      expect(modeForFile(f, "mesh")).toBe("cad");
    }
  });

  it("routes the OpenSCAD formats on the occt strategy, with .csg shared since mesh 5.45.0", () => {
    // cad 1.12.0. `.csg` is OpenSCAD's fully evaluated form, built kernel-side
    // into an opaque base shape; `.scad` is converted to it on open by the WASM
    // port or a user-installed openscad binary. The strategy matters as much as
    // the mode: "meshio" would send them to post mode, which cannot read a
    // `.scad` script at all.
    for (const f of ["a.scad", "A.SCAD"]) {
      expect(routeFile(f)?.strategy).toBe("occt");
      expect(modeForFile(f, "cad")).toBe("cad");
      expect(modeForFile(f, "mesh")).toBe("cad");
    }
    // meshio++ 21.1.0 (mesh 5.45.0) reads `.csg` through the full artifact, so
    // it is now a shared format like .step: cad keeps the occt strategy, which
    // lets the ACTIVE mode win — a mesh tab opens it as a skin, CAD as a solid.
    for (const f of ["a.csg", "A.CSG"]) {
      expect(routeFile(f)?.strategy).toBe("occt");
      expect(modeForFile(f, "cad")).toBe("cad");
      expect(modeForFile(f, "mesh")).toBe("mesh");
    }
    expect(routeFile("a.csg")?.format).toBe("csg");
    expect(routeFile("a.scad")?.format).toBe("scad");
  });

  it("opens SALOME XAO files in Pre-Processing from either mode", () => {
    expect(routeFile("a.xao")).toMatchObject({ strategy: "occt", format: "xao" });
    expect(modeForFile("a.xao", "cad")).toBe("cad");
    expect(modeForFile("a.xao", "mesh")).toBe("cad");
  });

  it("opens FreeCAD documents in Pre-Processing from either mode", () => {
    for (const f of ["a.FCStd", "a.fcstd"]) {
      expect(routeFile(f)).toMatchObject({ strategy: "occt", format: "fcstd" });
      expect(modeForFile(f, "cad")).toBe("cad");
      expect(modeForFile(f, "mesh")).toBe("cad");
    }
  });

  it("routes Medit solution files to mesh mode (they attach to a sibling mesh)", () => {
    // mesh 5.45.0 (roadmap item 75): `.sol`/`.solb` hold values, not geometry,
    // and only mesh reads them (through their sibling .mesh/.meshb).
    for (const f of ["a.sol", "a.solb", "A.SOL"]) {
      expect(routeFile(f)).toBeUndefined();
      expect(modeForFile(f, "cad")).toBe("mesh");
      expect(modeForFile(f, "mesh")).toBe("mesh");
    }
  });

  it("resolves compound extensions by longest suffix, not by the last dot", () => {
    // GiD postprocess (mesh 3.6.0 / cad 1.5.1). `path.extname` sees ".msh" for
    // all three of these, which maps to Gmsh — a different reader entirely. The
    // router asks meshExtname instead, so `case.post.msh` is recognised as its
    // own format rather than as a Gmsh file that happens to end in .msh.
    expect(routeFile("case.post.msh")?.format).toBe("gid");
    expect(routeFile("case.msh")?.format).toBe("gmsh");
    for (const f of ["case.post.msh", "case.post.res", "case.post.bin", "case.post.h5"]) {
      expect(modeForFile(f, "cad")).toBe("mesh");
      expect(modeForFile(f, "mesh")).toBe("mesh");
    }
  });

  it("lets the active mode win for overlapping formats", () => {
    for (const f of ["a.stl", "a.obj", "a.ply", "a.gltf", "a.glb"]) {
      expect(modeForFile(f, "cad")).toBe("cad");
      expect(modeForFile(f, "mesh")).toBe("mesh");
    }
    // meshio++ 21.0.0: .3mf joins the mesh registry (native read) while cad
    // keeps its three.js display-only route — same overlap shape as STEP/glTF.
    expect(routeFile("a.3mf")?.strategy).toBe("three");
    expect(modeForFile("a.3mf", "cad")).toBe("cad");
    expect(modeForFile("a.3mf", "mesh")).toBe("mesh");
  });

  it("routes meshio++ 21.0.0's new readers to mesh regardless of active mode", () => {
    // ADCIRC, ANSYS, FreeSurfer, GIFTI, LAS, Nek5000, OpenVDB, Plot3D, PyFR,
    // SELAFIN, UGRID NetCDF and the parallel VTK XML siblings. Cad's router
    // claims none of these (its fileRouter diff is empty across the bump).
    for (const f of [
      "a.grd", "a.14", "a.cas", "a.fld", "a.gii", "a.las", "a.re2",
      "a.pyfrm", "a.slf", "a.srf", "a.nc", "a.p3d", "a.p3dfmt",
      "a.pial", "a.white", "a.inflated", "a.orig", "a.smoothwm", "a.sphere",
      "a.vdb", "a.pvti", "a.pvtr", "a.pvts",
    ]) {
      expect(modeForFile(f, "cad")).toBe("mesh");
      expect(modeForFile(f, "mesh")).toBe("mesh");
    }
  });

  it("returns undefined for unsupported files", () => {
    expect(modeForFile("a.txt", "cad")).toBeUndefined();
    expect(modeForFile("a", "mesh")).toBeUndefined();
  });

  it("is case-insensitive", () => {
    expect(modeForFile("A.STEP", "cad")).toBe("cad");
    expect(modeForFile("A.STEP", "mesh")).toBe("mesh");
    expect(modeForFile("A.MDPA", "cad")).toBe("mesh");
  });
});

describe("modeForViewType", () => {
  it("maps the extensions' view types", () => {
    expect(modeForViewType("kratos.mdpaPreview")).toBe("mesh");
    expect(modeForViewType("kratos.vtkPreview")).toBe("mesh");
    expect(modeForViewType("cad-preview.mesh")).toBe("cad");
    expect(modeForViewType("other.editor")).toBeUndefined();
  });
});

describe("unsupportedSuffix", () => {
  it("names the suffix an unroutable file is reported by", () => {
    expect(unsupportedSuffix("notes.txt")).toBe(".txt");
    expect(unsupportedSuffix("/tmp/Report.PDF")).toBe(".pdf");
    expect(unsupportedSuffix("noextension")).toBe("");
  });

  it("uses the longest-suffix rule rather than the last dot", () => {
    expect(unsupportedSuffix("case.post.msh")).toBe(".post.msh");
  });

  it("only reports files neither mode claims", () => {
    for (const f of ["notes.txt", "noextension", "a.docx"]) {
      expect(modeForFile(f, "cad")).toBeUndefined();
      expect(modeForFile(f, "mesh")).toBeUndefined();
    }
  });
});
