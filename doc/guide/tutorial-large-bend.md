# Large-bend cantilever benchmark

A thin cantilever bent far by a load at its tip has a published answer (the elastica), so a large-movement solve can be checked against it.

[Download the model and its case](https://github.com/loumalouomega/KKSS-Examples/raw/master/benchmarks/large-bend.zip). It holds a beam of length 1 in 20 elements (`cantilever.mdpa`) and the case setup (`cantilever.kratoscase.json`). The project's live test solves these files.

## The expected answer

The beam has a 10 mm square section and Young's modulus 2.1×10¹¹, so EI = 175. The 350 N tip load gives PL²/EI = 2, where the tip moves **0.4935 L** sideways and **0.1606 L** back. The solve gives 0.4935 and 0.1606.

## Solve it

1. Unpack into an empty folder and open `cantilever.mdpa` in **Post-Processing**. The sidebar reads `cantilever.kratoscase.json` from beside it.
2. Click **Generate case files**, then **Run case**.
3. Choose `DISPLACEMENT` in the **Field** panel: Y is the sideways movement and X the movement back.

## Bend it further

Set the tip load to 1750 N (PL²/EI = 10) and the single step fails to converge, although the run finishes. In a study, **Diagnose** and then **Derived retry** raise the load in ten steps, and the tip ends at 0.555 back and 0.811 sideways, the published values. See [raising a load in steps](./getting-started.md).
