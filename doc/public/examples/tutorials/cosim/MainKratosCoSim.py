# Kratos applications this case needs; checked before anything is read or written.
import importlib.util as _kkss_find
import sys as _kkss_sys

_KKSS_REQUIRED_APPLICATIONS = ["CoSimulationApplication","FluidDynamicsApplication","MappingApplication","MeshMovingApplication","StructuralMechanicsApplication"]


def _kkss_missing_applications():
    if _kkss_find.find_spec("KratosMultiphysics") is None:
        return ["KratosMultiphysics"]
    missing = []
    for name in _KKSS_REQUIRED_APPLICATIONS:
        try:
            found = _kkss_find.find_spec("KratosMultiphysics." + name) is not None
        except (ImportError, ValueError):
            found = False
        if not found:
            missing.append(name)
    return missing


_kkss_missing = _kkss_missing_applications()
if _kkss_missing:
    print("Missing Kratos applications: " + ", ".join(_kkss_missing), file=_kkss_sys.stderr)
    print("Install them (pip install Kratos<Name>, e.g. KratosFluidDynamicsApplication) or point kratos.installPath at a build that has them.", file=_kkss_sys.stderr)
    _kkss_sys.exit(3)

import sys
import os
import json
import math

import KratosMultiphysics
from KratosMultiphysics.CoSimulationApplication.co_simulation_analysis import CoSimulationAnalysis

def StopRequested():
    # Cooperative stop: the launcher names a file (KRATOS_PREVIEW_STOP_FILE) and
    # the run it addresses (KRATOS_PREVIEW_RUN_ID). Only a file holding THIS
    # run's id counts, so a leftover from an earlier run cannot stop this one.
    # Standalone launches set neither variable and this is a no-op.
    stop_file = os.environ.get("KRATOS_PREVIEW_STOP_FILE")
    run_id = os.environ.get("KRATOS_PREVIEW_RUN_ID")
    if not stop_file or not run_id:
        return False
    try:
        with open(stop_file, "r") as handle:
            return handle.read().strip() == run_id
    except OSError:
        return False

def KkssReadJsonFile(path):
    import json as _json
    try:
        with open(path, "r") as handle:
            value = _json.load(handle)
    except (OSError, ValueError):
        return None
    return value if isinstance(value, dict) else None


def KkssWriteJsonFile(path, record):
    import json as _json
    import os as _os
    tmp = "%s.%d.tmp" % (path, _os.getpid())
    try:
        with open(tmp, "w") as handle:
            _json.dump(record, handle, indent=2)
            handle.write("\n")
        _os.replace(tmp, path)
    except OSError:
        try:
            _os.remove(tmp)
        except OSError:
            pass


def KkssPidStartTicks(pid):
    try:
        with open("/proc/%d/stat" % pid, "r") as handle:
            text = handle.read()
        after = text.rsplit(")", 1)[1].split()
        ticks = int(after[19])
    except (OSError, ValueError, IndexError):
        return None
    return ticks if ticks >= 0 else None


def KkssPidAlive(pid):
    import os as _os
    try:
        _os.kill(pid, 0)
        return True
    except ProcessLookupError:
        return False
    except PermissionError:
        return True
    except OSError:
        return False


def KkssStopFileFor(sidecar_path):
    if sidecar_path.endswith(".kratosrun.json"):
        return sidecar_path[: -len(".kratosrun.json")] + ".kratosstop"
    return None


def KkssScriptHonoursStop():
    try:
        with open(__file__, "r") as handle:
            return "KRATOS_PREVIEW_STOP_FILE" in handle.read()
    except OSError:
        return False


def KkssTrackClaim():
    import glob as _glob
    import os as _os
    import uuid as _uuid
    launch = _os.path.join(_os.getcwd(), ".kratoslaunch.json")
    try:
        with open(launch, "r") as handle:
            import json as _json
            claim = _json.load(handle)
        try:
            _os.remove(launch)
        except OSError:
            pass
        if isinstance(claim, dict) and isinstance(claim.get("runId"), str) and claim["runId"]:
            sidecar = claim.get("sidecar")
            if isinstance(sidecar, str) and sidecar:
                return {
                    "sidecar": sidecar,
                    "runId": claim["runId"],
                    "stopFile": claim.get("stopFile") if isinstance(claim.get("stopFile"), str) else None,
                    "stem": claim.get("stem") if isinstance(claim.get("stem"), str) else "",
                    "argv": claim.get("argv") if isinstance(claim.get("argv"), list) else None,
                    "launchedBy": "extension",
                }
    except (OSError, ValueError):
        pass
    try:
        cands = sorted(_glob.glob(_os.path.join(_os.getcwd(), "*.kratosrun.json")))
    except OSError:
        return None
    if len(cands) != 1:
        return None
    existing = KkssReadJsonFile(cands[0])
    if not existing:
        return None
    # Hands off anything that might still belong to a live run: a record that
    # reads live with a live pid — or no pid to check, the detached maybe —
    # may still be owned, including a tracked terminal run whose driver has
    # not started yet. A live record with a dead pid is a corpse to take over.
    if existing.get("status") in ("running", "starting", "detached"):
        pid = existing.get("pid")
        if not isinstance(pid, int) or KkssPidAlive(pid):
            return None
    return {
        "sidecar": cands[0],
        "runId": "manual-%s" % _uuid.uuid4().hex[:12],
        "stopFile": None,
        "stem": existing.get("stem", ""),
        "argv": None,
        "launchedBy": "manual",
    }


def KkssTrackStart():
    import os as _os
    import time as _time
    claim = KkssTrackClaim()
    if claim is None:
        return None
    prev = KkssReadJsonFile(claim["sidecar"]) or {}
    pid = _os.getpid()
    stop = claim.get("stopFile")
    if not stop and KkssScriptHonoursStop():
        stop = KkssStopFileFor(claim["sidecar"])
    record = dict(prev)
    record.update({
        "version": 1,
        "runId": claim["runId"],
        "stem": claim.get("stem") or prev.get("stem", ""),
        "status": "running",
        "launchMode": "terminal",
        "argv": claim.get("argv") or prev.get("argv") or ["python", _os.path.basename(__file__)],
        "startedAt": int(_time.time() * 1000),
        "pid": pid,
        "selfReported": True,
        "launchedBy": claim.get("launchedBy", "manual"),
    })
    ticks = KkssPidStartTicks(pid)
    if ticks is not None:
        record["pidStartTicks"] = ticks
    if stop:
        record["stopSentinel"] = stop
        # The solver loop's own check reads these from the environment; a
        # terminal inherits nothing from the launcher, so the driver exports
        # what the launch file (or the sidecar-derived default) named. A stop
        # then finalizes at the step boundary instead of only at exit.
        _os.environ["KRATOS_PREVIEW_STOP_FILE"] = stop
        _os.environ["KRATOS_PREVIEW_RUN_ID"] = claim["runId"]
    for key in ("endedAt", "exitCode", "signal", "stopRung", "stopRequested"):
        record.pop(key, None)
    record["message"] = "Running in a terminal — tracked by its own driver."
    KkssWriteJsonFile(claim["sidecar"], record)
    return {"sidecar": claim["sidecar"], "runId": claim["runId"]}


def KkssTrackExit(ctx, outcome):
    import os as _os
    import time as _time
    # outcome is None when killed from outside (KeyboardInterrupt/SystemExit):
    # no terminal record, so the run reads orphaned rather than running.
    if ctx is None or outcome is None:
        return
    status, message, exitCode = outcome
    prev = KkssReadJsonFile(ctx["sidecar"])
    if not prev or prev.get("runId") != ctx["runId"]:
        return
    cancelled = False
    stop_file = prev.get("stopSentinel")
    if isinstance(stop_file, str) and stop_file:
        try:
            with open(stop_file, "r") as handle:
                wanted = handle.read().strip()
        except OSError:
            wanted = ""
        if wanted == ctx["runId"]:
            cancelled = True
            try:
                _os.remove(stop_file)
            except OSError:
                pass
    record = dict(prev)
    if cancelled:
        record["status"] = "cancelled"
        record["stopRung"] = "sentinel"
        record["message"] = "Stop requested — finalized at the step boundary."
        record.pop("exitCode", None)
        record.pop("signal", None)
    else:
        record["status"] = status
        record["exitCode"] = exitCode
        if message is not None:
            record["message"] = message
        else:
            record.pop("message", None)
    record["endedAt"] = int(_time.time() * 1000)
    KkssWriteJsonFile(ctx["sidecar"], record)
KKSS_CONVERGENCE_FILE = "kkss-convergence-v2.jsonl"


def KkssConvergencePath():
    return os.path.join(os.path.dirname(os.path.abspath(__file__)), KKSS_CONVERGENCE_FILE)


def KkssResetConvergence():
    try:
        os.remove(KkssConvergencePath())
    except FileNotFoundError:
        pass


def KkssFinite(value):
    try:
        value = float(value)
    except (TypeError, ValueError):
        return None
    return value if math.isfinite(value) and value >= 0 else None


def KkssRuntime():
    try:
        version = KratosMultiphysics.KratosGlobals.Kernel.Version()
    except Exception:
        version = "unavailable"
    return {"kratosVersion": version, "pythonVersion": sys.version.split()[0]}


def KkssWriteRecord(adapter, record):
    record.update({"adapter": adapter, "version": 2})
    with open(KkssConvergencePath(), "a", encoding="utf-8") as monitor:
        monitor.write(json.dumps(record, sort_keys=True, allow_nan=False) + "\n")
        monitor.flush()


def KkssCouplingRecord(step, time, converged, solver_result, criterion, residuals, iterations, parameters, definition, unavailable, error=None):
    # One coupled solve step. `converged` is the coupled solver's own answer
    # (None when no criterion was evaluated); `residuals` holds one value per
    # coupling iteration, None where it could not be read.
    record = {
        "event": "step",
        "iteration": int(step),
        "time": float(time),
        "converged": converged,
        "solverStepResult": solver_result,
        "analysisType": "coupled",
        "criterion": criterion,
        "residualDefinition": definition,
        "runtime": KkssRuntime(),
        "couplingResiduals": residuals,
    }
    if iterations is not None:
        record["nonlinearIteration"] = int(iterations)
    if parameters:
        record["criterionParameters"] = parameters
    last = residuals[-1] if residuals else None
    if last is not None:
        record["residual"] = last
    else:
        record["residualUnavailableReason"] = unavailable
    if error is not None:
        record["error"] = str(error)
    KkssWriteRecord(KKSS_ADAPTER, record)

KKSS_ADAPTER = "kkss.cosim-convergence"


class KkssCoSimObserver:
    def __init__(self, solver):
        self.solver = solver
        self.criteria = list(getattr(solver, "convergence_criteria_list", None) or [])
        self.strong = len(self.criteria) > 0
        self.begin()
        for index, wrapper in enumerate(self.criteria):
            outer = getattr(wrapper, "IsConverged", None)
            if callable(outer):
                def counted(*args, _index=index, _outer=outer, **kwargs):
                    if _index == 0:
                        self._close_iteration()
                        self.iterations += 1
                    return _outer(*args, **kwargs)
                wrapper.IsConverged = counted
            inner = getattr(wrapper, "conv_crit", None)
            original = getattr(inner, "IsConverged", None)
            if callable(original):
                def checked(residual, current_data, *args, _index=index, _original=original, **kwargs):
                    self._observe(_index, residual)
                    return _original(residual, current_data, *args, **kwargs)
                inner.IsConverged = checked

    def begin(self):
        self.iterations = 0
        self.residuals = []
        self.current = None

    def _observe(self, index, residual):
        try:
            import numpy
            values = numpy.asarray(residual, dtype=float)
            norm = KkssFinite(float(numpy.linalg.norm(values)) / math.sqrt(values.size)) if values.size else None
        except Exception:
            norm = None
        if norm is not None:
            self.current = norm if self.current is None else max(self.current, norm)

    def _close_iteration(self):
        if self.iterations > 0:
            self.residuals.append(self.current)
        self.current = None

    def collect(self):
        self._close_iteration()
        self.iterations, done = 0, self.iterations
        return done

    def parameters(self):
        out = {}
        count = getattr(self.solver, "num_coupling_iterations", None)
        if isinstance(count, int):
            out["num_coupling_iterations"] = count
        if self.criteria:
            inner = getattr(self.criteria[0], "conv_crit", None)
            for name in ("abs_tolerance", "rel_tolerance"):
                value = KkssFinite(getattr(inner, name, None))
                if value is not None:
                    out[name] = value
        return out

class CoSimulationAnalysisWithStop(CoSimulationAnalysis):

    def Initialize(self):
        super().Initialize()
        self._kkss_observer = KkssCoSimObserver(self._GetSolver())

    def SolveSolutionStep(self):
        observer = self._kkss_observer
        observer.begin()
        try:
            result = super().SolveSolutionStep()
        except Exception as error:
            self._kkss_write_step(observer, None, error)
            raise
        self._kkss_write_step(observer, result)
        return result

    def _kkss_write_step(self, observer, result, error=None):
        iterations = observer.collect()
        solver_result = result if isinstance(result, bool) else None
        if observer.strong:
            criterion = "relative_norm_previous_residual"
            converged = solver_result if error is None else None
            unavailable = "The coupled solver's criteria did not expose a readable residual."
        else:
            criterion = "none (weak coupling)"
            converged = None
            iterations = 1
            unavailable = "Weak coupling exchanges the interface data once per step and evaluates no convergence criterion."
        KkssCouplingRecord(self.step, self.time, converged, solver_result, criterion, observer.residuals, iterations,
                           observer.parameters(), "The largest |r|/sqrt(n) over the coupled solver's convergence criteria at each coupling iteration, r the change of the coupled interface data; residual is the last iteration. Physical units are undeclared.", unavailable, error)

    def Finalize(self):
        super().Finalize()
        KkssWriteRecord(KKSS_ADAPTER, {"event": "end", "completed": True})

    def KeepAdvancingSolutionLoop(self):
        if not super().KeepAdvancingSolutionLoop():
            return False
        if StopRequested():
            # Leaving the loop here runs the normal Finalize, which closes the
            # last result file instead of truncating it.
            print("[stop requested - finalizing]")
            sys.stdout.flush()
            return False
        return True

if __name__ == "__main__":

    KkssResetConvergence()

    with open("ProjectParametersCoSim.json", 'r') as parameter_file:
        parameters = KratosMultiphysics.Parameters(parameter_file.read())

    simulation = CoSimulationAnalysisWithStop(parameters)
    _kkss_track = KkssTrackStart()
    _kkss_outcome = None
    try:
        simulation.Run()
    except (KeyboardInterrupt, SystemExit):
        raise
    except Exception as _kkss_error:
        _kkss_outcome = ("failed", "%s: %s" % (type(_kkss_error).__name__, _kkss_error), 1)
        raise
    else:
        _kkss_outcome = ("finished", None, 0)
    finally:
        KkssTrackExit(_kkss_track, _kkss_outcome)
