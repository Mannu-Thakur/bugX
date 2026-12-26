import asyncio
import math
import os
import shutil
import signal
import subprocess
import sys
import tempfile
import time
import uuid
from pathlib import Path
from typing import Any, Dict, Optional

# Prefer a project-local sandbox dir to avoid Windows WDAC/Defender App Control
# blocking compiled executables from system %TEMP% directories (WinError 4551).
_SANDBOX_BASE = Path(__file__).resolve().parents[2] / ".sandbox"
_SANDBOX_BASE.mkdir(exist_ok=True)
_MAX_OUTPUT_CHARS = 256 * 1024
_MAX_FILE_BYTES = 8 * 1024 * 1024


def _safe_subprocess_env(temp_dir: str) -> dict[str, str]:
    """Build a minimal environment for untrusted code execution (strips all app secrets)."""
    env: dict[str, str] = {
        "PATH": os.environ.get("PATH", ""),
        "HOME": temp_dir,
        "TMPDIR": temp_dir,
        "TEMP": temp_dir,
        "TMP": temp_dir,
        "LANG": "C.UTF-8",
        "LC_ALL": "C.UTF-8",
        "PYTHONUTF8": "1",
        "PYTHONDONTWRITEBYTECODE": "1",
    }
    if os.name == "nt":
        for key in ("SYSTEMROOT", "WINDIR", "COMSPEC", "PATHEXT"):
            val = os.environ.get(key)
            if val:
                env[key] = val
    java_home = os.environ.get("JAVA_HOME")
    if java_home:
        env["JAVA_HOME"] = java_home
    return env


def _truncate_output(value: Optional[str]) -> Optional[str]:
    if value is None:
        return None
    if len(value) > _MAX_OUTPUT_CHARS:
        return value[:_MAX_OUTPUT_CHARS] + "\n... [output truncated]"
    return value


def _make_posix_preexec(timeout_sec: float, memory_limit_kb: int, apply_as_limit: bool):
    if os.name == "nt":
        return None

    def _apply_limits() -> None:
        import resource

        cpu_sec = max(2, math.ceil(timeout_sec) + 1)
        try:
            resource.setrlimit(resource.RLIMIT_CPU, (cpu_sec, cpu_sec))
        except Exception:
            pass
        try:
            resource.setrlimit(resource.RLIMIT_FSIZE, (_MAX_FILE_BYTES, _MAX_FILE_BYTES))
        except Exception:
            pass
        if apply_as_limit:
            mem_bytes = max(int(memory_limit_kb or 0), 262144) * 1024
            try:
                resource.setrlimit(resource.RLIMIT_AS, (mem_bytes, mem_bytes))
            except Exception:
                pass

    return _apply_limits


def _resolve_java_tool(tool_name: str) -> str:
    """Resolve javac/java executable, bypassing Windows Oracle javapath shims that hang."""
    exe_name = f"{tool_name}.exe" if os.name == "nt" else tool_name

    java_home = os.environ.get("JAVA_HOME")
    if java_home:
        candidate = Path(java_home) / "bin" / exe_name
        if candidate.is_file():
            return str(candidate)

    which_path = shutil.which(tool_name)
    if which_path and "javapath" not in which_path.lower():
        return which_path

    if os.name == "nt":
        roots = [
            Path(os.environ.get("ProgramFiles", r"C:\Program Files")) / "Microsoft",
            Path(os.environ.get("ProgramFiles", r"C:\Program Files")) / "Eclipse Adoptium",
            Path(os.environ.get("ProgramFiles", r"C:\Program Files")) / "Java",
            Path(os.environ.get("ProgramFiles", r"C:\Program Files")) / "AdoptOpenJDK",
            Path(os.environ.get("ProgramFiles", r"C:\Program Files")) / "Zulu",
            Path(os.environ.get("ProgramFiles", r"C:\Program Files")) / "BellSoft",
        ]
        for root in roots:
            if not root.is_dir():
                continue
            for jdk_dir in sorted(root.iterdir(), reverse=True):
                candidate = jdk_dir / "bin" / exe_name
                if candidate.is_file():
                    return str(candidate)

    return which_path or tool_name


class LocalExecutor:
    @staticmethod
    async def execute(
        language: str,
        source_code: str,
        stdin: str,
        time_limit_ms: int,
        memory_limit_kb: int
    ) -> Dict[str, Any]:
        """
        Executes code locally using subprocess.
        Mimics the Judge0 API response format.
        """
        lang = language.lower().strip()
        timeout_sec = time_limit_ms / 1000.0

        # Use a project-local sandbox directory to avoid Windows App Control (WDAC)
        # blocking compiled binaries from system %TEMP% dirs (WinError 4551).
        # Fall back to system temp if the sandbox path contains non-ASCII characters
        # (e.g. project lives under a path with Korean/Unicode chars like '문서').
        _sandbox_path = str(_SANDBOX_BASE)
        _use_sandbox = all(ord(c) < 128 for c in _sandbox_path)
        if _use_sandbox:
            temp_dir = str(_SANDBOX_BASE / str(uuid.uuid4()))
            os.makedirs(temp_dir, exist_ok=True)
            _cleanup = lambda: shutil.rmtree(temp_dir, ignore_errors=True)
        else:
            _tmp_ctx = tempfile.TemporaryDirectory()
            temp_dir = _tmp_ctx.name
            _cleanup = _tmp_ctx.cleanup

        try:
            return await asyncio.to_thread(
                LocalExecutor._execute_sync,
                lang,
                source_code,
                stdin,
                timeout_sec,
                memory_limit_kb,
                temp_dir,
            )
        finally:
            _cleanup()

    @staticmethod
    def _execute_sync(
        lang: str,
        source_code: str,
        stdin: str,
        timeout_sec: float,
        memory_limit_kb: int,
        temp_dir: str,
    ) -> Dict[str, Any]:
        safe_env = _safe_subprocess_env(temp_dir)
        popen_session_kwargs = {"start_new_session": True} if os.name != "nt" else {}

        if "python" in lang:
            with open(os.path.join(temp_dir, "script.py"), "w", encoding="utf-8") as f:
                f.write(source_code)
            cmd = [sys.executable, "-I", "script.py"]
            return LocalExecutor._run_process(
                cmd, stdin, timeout_sec, cwd=temp_dir, language="python", env=safe_env, memory_limit_kb=memory_limit_kb
            )

        elif "javascript" in lang or "js" in lang:
            with open(os.path.join(temp_dir, "script.js"), "w", encoding="utf-8") as f:
                f.write(source_code)
            cmd = ["node", "--max-old-space-size=128", "script.js"]
            return LocalExecutor._run_process(
                cmd, stdin, timeout_sec, cwd=temp_dir, language="javascript", env=safe_env, memory_limit_kb=memory_limit_kb
            )

        elif "c++" in lang or "cpp" in lang:
            with open(os.path.join(temp_dir, "solution.cpp"), "w", encoding="utf-8") as f:
                f.write(source_code)

            exe_name = "solution.exe" if os.name == "nt" else "solution"
            compile_cmd = ["g++", "-O0", "-fno-diagnostics-color", "solution.cpp", "-o", exe_name]
            compile_proc = None
            try:
                compile_proc = subprocess.Popen(
                    compile_cmd,
                    stdout=subprocess.PIPE,
                    stderr=subprocess.PIPE,
                    text=True,
                    encoding="utf-8",
                    errors="replace",
                    cwd=temp_dir,
                    env=safe_env,
                    **popen_session_kwargs,
                )
                _, compile_stderr = compile_proc.communicate(timeout=30.0)
                if compile_proc.returncode != 0:
                    return {
                        "status": {"id": 6, "description": "Compilation Error"},
                        "compile_output": _truncate_output(compile_stderr),
                        "stdout": None,
                        "stderr": _truncate_output(compile_stderr),
                        "time": "0",
                        "memory": 0
                    }
            except subprocess.TimeoutExpired:
                if compile_proc is not None:
                    LocalExecutor._kill_process_tree(compile_proc)
                return {
                    "status": {"id": 6, "description": "Compilation Error"},
                    "compile_output": "Compilation timed out.",
                    "stdout": None,
                    "stderr": "Compilation timed out.",
                    "time": "0",
                    "memory": 0
                }
            except Exception as e:
                return {
                    "status": {"id": 6, "description": "Compilation Error"},
                    "compile_output": f"Compiler launch failed: {str(e)}",
                    "stdout": None,
                    "stderr": f"Compiler launch failed: {str(e)}",
                    "time": "0",
                    "memory": 0
                }

            exe_path = os.path.join(temp_dir, exe_name)
            return LocalExecutor._run_process(
                [exe_path], stdin, timeout_sec, cwd=temp_dir, language="cpp", env=safe_env, memory_limit_kb=memory_limit_kb
            )

        elif "java" in lang:
            # Java requires class name to match file name.
            with open(os.path.join(temp_dir, "Main.java"), "w", encoding="utf-8") as f:
                f.write(source_code)

            javac_bin = _resolve_java_tool("javac")
            compile_cmd = [javac_bin, "-J-Xmx128m", "Main.java"]
            compile_proc = None
            try:
                compile_proc = subprocess.Popen(
                    compile_cmd,
                    stdout=subprocess.PIPE,
                    stderr=subprocess.PIPE,
                    text=True,
                    encoding="utf-8",
                    errors="replace",
                    cwd=temp_dir,
                    env=safe_env,
                    **popen_session_kwargs,
                )
                _, compile_stderr = compile_proc.communicate(timeout=30.0)
                if compile_proc.returncode != 0:
                    return {
                        "status": {"id": 6, "description": "Compilation Error"},
                        "compile_output": _truncate_output(compile_stderr),
                        "stdout": None,
                        "stderr": _truncate_output(compile_stderr),
                        "time": "0",
                        "memory": 0
                    }
            except subprocess.TimeoutExpired:
                if compile_proc is not None:
                    LocalExecutor._kill_process_tree(compile_proc)
                return {
                    "status": {"id": 6, "description": "Compilation Error"},
                    "compile_output": "Java compilation timed out.",
                    "stdout": None,
                    "stderr": "Java compilation timed out.",
                    "time": "0",
                    "memory": 0
                }
            except FileNotFoundError:
                return {
                    "status": {"id": 6, "description": "Compilation Error"},
                    "compile_output": "Java compiler (javac) is not installed or not found in PATH. Please install a JDK (e.g., OpenJDK 17+) and ensure 'javac' is available.",
                    "stdout": None,
                    "stderr": "Java compiler (javac) is not installed or not found in PATH. Please install a JDK (e.g., OpenJDK 17+) and ensure 'javac' is available.",
                    "time": "0",
                    "memory": 0
                }
            except Exception as e:
                return {
                    "status": {"id": 6, "description": "Compilation Error"},
                    "compile_output": f"Java compiler launch failed: {str(e)}",
                    "stdout": None,
                    "stderr": f"Java compiler launch failed: {str(e)}",
                    "time": "0",
                    "memory": 0
                }

            java_bin = _resolve_java_tool("java")
            cmd = [java_bin, "-Xmx128m", "-XX:CompressedClassSpaceSize=64m", "Main"]
            return LocalExecutor._run_process(
                cmd, stdin, timeout_sec, cwd=temp_dir, language="java", env=safe_env, memory_limit_kb=memory_limit_kb
            )

        else:
            return {
                "status": {"id": 13, "description": "Internal Error"},
                "stdout": None,
                "stderr": f"Unsupported language locally: {lang}",
                "time": "0",
                "memory": 0
            }

    @staticmethod
    def _kill_process_tree(proc: subprocess.Popen) -> None:
        try:
            if os.name != "nt":
                os.killpg(proc.pid, signal.SIGKILL)
            else:
                proc.kill()
        except Exception:
            try:
                proc.kill()
            except Exception:
                pass
        try:
            proc.wait(timeout=1.0)
        except Exception:
            pass

    @staticmethod
    def _run_process(
        cmd: list[str],
        stdin: str,
        timeout: float,
        cwd: Optional[str] = None,
        language: str = "",
        env: Optional[dict[str, str]] = None,
        memory_limit_kb: int = 262144,
    ) -> Dict[str, Any]:
        start_time = time.perf_counter()
        proc = None
        apply_as_limit = language in ("python", "cpp")
        extra_kwargs: dict[str, Any] = {}
        if os.name != "nt":
            extra_kwargs["start_new_session"] = True
            extra_kwargs["preexec_fn"] = _make_posix_preexec(timeout, memory_limit_kb, apply_as_limit)

        try:
            proc = subprocess.Popen(
                cmd,
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                text=True,
                encoding="utf-8",
                errors="replace",
                cwd=cwd,
                env=env,
                **extra_kwargs,
            )

            stdout, stderr = proc.communicate(input=stdin, timeout=timeout)
            stdout = _truncate_output(stdout) or ""
            stderr = _truncate_output(stderr) or ""
            end_time = time.perf_counter()
            duration = end_time - start_time

            if proc.returncode == 0:
                return {
                    "status": {"id": 3, "description": "Accepted"},
                    "stdout": stdout,
                    "stderr": stderr,
                    "time": f"{duration:.3f}",
                    "memory": 0  # Local memory measurement omitted for simplicity
                }
            else:
                status_id = 11  # Default: Runtime Error
                status_desc = "Runtime Error"
                if language in ("python",):
                    for marker in ("SyntaxError:", "IndentationError:", "TabError:"):
                        if marker in stderr:
                            status_id = 6
                            status_desc = "Compilation Error"
                            break
                elif language in ("javascript", "js"):
                    if "SyntaxError:" in stderr:
                        status_id = 6
                        status_desc = "Compilation Error"

                return {
                    "status": {"id": status_id, "description": status_desc},
                    "stdout": stdout,
                    "stderr": stderr,
                    "time": f"{duration:.3f}",
                    "memory": 0
                }

        except subprocess.TimeoutExpired:
            if proc is not None:
                LocalExecutor._kill_process_tree(proc)
            return {
                "status": {"id": 5, "description": "Time Limit Exceeded"},
                "stdout": "",
                "stderr": "Time Limit Exceeded",
                "time": f"{timeout:.3f}",
                "memory": 0
            }
        except Exception as e:
            return {
                "status": {"id": 13, "description": "Internal Error"},
                "stdout": None,
                "stderr": f"Local run failed: {str(e)}",
                "time": "0",
                "memory": 0
            }
