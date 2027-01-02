# Kratos applications this case needs; checked before anything is read or written.
import importlib.util as _kkss_find
import sys as _kkss_sys

_KKSS_REQUIRED_APPLICATIONS = ["StructuralMechanicsApplication"]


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
import time
import importlib
import json
import os
import math

import KratosMultiphysics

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
def CreateAnalysisStageWithFlushInstance(cls, global_model, parameters):
    class AnalysisStageWithFlush(cls):

        def __init__(self, model, project_parameters, flush_frequency=10.0):
            super().__init__(model, project_parameters)
            self.flush_frequency = flush_frequency
            self.last_flush = time.time()
            sys.stdout.flush()

        def SolveSolutionStep(self):
            try:
                solver_result = super().SolveSolutionStep()
            except Exception as error:
                self._kkss_write_convergence(None, None, error)
                raise
            solver = self._GetSolver()
            settings = solver.settings
            analysis_type = settings["analysis_type"].GetString() if settings.Has("analysis_type") else "unavailable"
            convergence = solver_result if analysis_type == "non_linear" and isinstance(solver_result, bool) else None
            self._kkss_write_convergence(convergence, solver_result if isinstance(solver_result, bool) else None)
            return solver_result

        def _kkss_monitor_record(self, record):
            record.update({"adapter": "kkss.structural-convergence", "version": 2})
            with open(os.path.join(os.path.dirname(__file__), "kkss-convergence-v2.jsonl"), "a", encoding="utf-8") as monitor:
                monitor.write(json.dumps(record, sort_keys=True, allow_nan=False) + "\n")
                monitor.flush()

        def _kkss_write_convergence(self, converged, solver_result, error=None):
            solver = self._GetSolver()
            info = solver.GetComputingModelPart().ProcessInfo
            settings = solver.settings
            analysis_type = settings["analysis_type"].GetString() if settings.Has("analysis_type") else "unavailable"
            criterion = settings["convergence_criterion"].GetString() if settings.Has("convergence_criterion") else "unavailable"
            record = {
                "event": "step",
                "iteration": int(info[KratosMultiphysics.STEP]),
                "time": float(info[KratosMultiphysics.TIME]),
                "converged": converged,
                "solverStepResult": solver_result,
                "analysisType": analysis_type,
                "criterion": criterion,
                "residualDefinition": "For residual_criterion: Kratos ResidualCriteria L2 norm of the free-DOF RHS divided by active DOF count; convergence_ratio is current/reference norm. Physical units are undeclared.",
                "runtime": {"kratosVersion": KratosMultiphysics.KratosGlobals.Kernel.Version(), "pythonVersion": sys.version.split()[0]},
            }
            for name in ["residual_relative_tolerance", "residual_absolute_tolerance", "displacement_relative_tolerance", "displacement_absolute_tolerance", "max_iteration"]:
                if settings.Has(name):
                    record.setdefault("criterionParameters", {})[name] = settings[name].GetDouble() if name != "max_iteration" else settings[name].GetInt()
            # Only ResidualCriteria owns these ProcessInfo values. Other
            # criteria may leave old values from a prior step in place.
            residual_criterion = analysis_type == "non_linear" and criterion.lower() == "residual_criterion"
            variables = [("nonlinearIteration", "NL_ITERATION_NUMBER")]
            if residual_criterion:
                variables = [("residual", "RESIDUAL_NORM"), ("convergenceRatio", "CONVERGENCE_RATIO")] + variables
            for key, name in variables:
                variable = getattr(KratosMultiphysics, name, None)
                if variable is not None and info.Has(variable):
                    value = float(info[variable])
                    if math.isfinite(value) and value >= 0:
                        record[key] = int(value) if key == "nonlinearIteration" else value
            if "residual" not in record:
                if analysis_type == "linear":
                    record["residualUnavailableReason"] = "The linear strategy completed without evaluating an iterative convergence criterion."
                elif criterion.lower() != "residual_criterion":
                    record["residualUnavailableReason"] = "The selected convergence criterion does not publish a residual norm."
                else:
                    record["residualUnavailableReason"] = "The solver did not publish RESIDUAL_NORM for this step."
            if error is not None:
                record["error"] = str(error)
            self._kkss_monitor_record(record)

        def Finalize(self):
            super().Finalize()
            self._kkss_monitor_record({"event": "end", "completed": True})

        def Initialize(self):
            super().Initialize()
            sys.stdout.flush()
            self._kkss_live_monitors = None
            try:
                _kkss_live_config = os.path.join(os.path.dirname(os.path.abspath(__file__)), "kkss-live-monitors.json")
                if os.path.exists(_kkss_live_config):
                    import kkss_live_monitors
                    self._kkss_live_monitors = kkss_live_monitors.KkssLiveMonitors(self)
            except Exception as _kkss_live_error:
                print("[live monitors unavailable] %s" % _kkss_live_error)
                sys.stdout.flush()

        def FinalizeSolutionStep(self):
            super().FinalizeSolutionStep()
            _kkss_live = getattr(self, "_kkss_live_monitors", None)
            if _kkss_live is not None:
                try:
                    _kkss_live.Write()
                except Exception as _kkss_live_error:
                    print("[live monitors unavailable] %s" % _kkss_live_error)
                    sys.stdout.flush()

            if self.parallel_type == "OpenMP":
                now = time.time()
                if now - self.last_flush > self.flush_frequency:
                    sys.stdout.flush()
                    self.last_flush = now

        def KeepAdvancingSolutionLoop(self):
            if not super().KeepAdvancingSolutionLoop():
                return False
            if StopRequested():
                # Leaving the loop here runs the normal Finalize, which closes
                # the last result file instead of truncating it.
                print("[stop requested - finalizing]")
                sys.stdout.flush()
                return False
            return True

    return AnalysisStageWithFlush(global_model, parameters)

if __name__ == "__main__":

    try:
        os.remove(os.path.join(os.path.dirname(__file__), "kkss-convergence-v2.jsonl"))
    except FileNotFoundError:
        pass

    with open("ProjectParameters.json", 'r') as parameter_file:
        parameters = KratosMultiphysics.Parameters(parameter_file.read())

    analysis_stage_module_name = parameters["analysis_stage"].GetString()
    analysis_stage_class_name = analysis_stage_module_name.split('.')[-1]
    # Acronym stages: title-casing gives RansAnalysis, but the class is RANSAnalysis.
    analysis_stage_class_name = {"rans_analysis": "RANSAnalysis"}.get(
        analysis_stage_class_name,
        ''.join(x.title() for x in analysis_stage_class_name.split('_')))

    analysis_stage_module = importlib.import_module(analysis_stage_module_name)
    analysis_stage_class = getattr(analysis_stage_module, analysis_stage_class_name)

    global_model = KratosMultiphysics.Model()
    simulation = CreateAnalysisStageWithFlushInstance(analysis_stage_class, global_model, parameters)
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
