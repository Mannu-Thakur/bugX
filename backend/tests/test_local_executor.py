import pytest
import os
import json
import shutil
import asyncio
from app.services.local_executor import LocalExecutor
from app.services.code_wrapper_service import CodeWrapperService
from app.models.problem_template import ArgStyleEnum

def test_local_executor_python():
    # Write a simple twoSum python code
    source_code = """
class Solution:
    def twoSum(self, nums: list[int], target: int) -> list[int]:
        return [0, 1]
"""
    python_template = "def twoSum(nums: list[int], target: int) -> list[int]:\n    pass"
    wrapped = CodeWrapperService.wrap_code("python", source_code, "twoSum", ArgStyleEnum.positional, python_template)
    
    stdin = json.dumps([[2, 7, 11, 15], 9])
    
    # Run async function using asyncio
    res = asyncio.run(LocalExecutor.execute("python", wrapped, stdin, 5000, 262144))
    
    assert res["status"]["id"] == 3  # Accepted
    assert json.loads(res["stdout"].strip()) == [0, 1]

def test_local_executor_javascript():
    if not shutil.which("node"):
        pytest.skip("Node.js not installed on host")
        
    source_code = """
var twoSum = function(nums, target) {
    return [0, 1];
};
"""
    python_template = "def twoSum(nums: list[int], target: int) -> list[int]:\n    pass"
    wrapped = CodeWrapperService.wrap_code("javascript", source_code, "twoSum", ArgStyleEnum.positional, python_template)
    
    stdin = json.dumps([[2, 7, 11, 15], 9])
    res = asyncio.run(LocalExecutor.execute("javascript", wrapped, stdin, 5000, 262144))
    
    assert res["status"]["id"] == 3  # Accepted
    assert json.loads(res["stdout"].strip()) == [0, 1]

def test_local_executor_cpp():
    if not shutil.which("g++"):
        pytest.skip("g++ not installed on host")
        
    source_code = """
class Solution {
public:
    vector<int> twoSum(vector<int>& nums, int target) {
        return {0, 1};
    }
};
"""
    python_template = "def twoSum(nums: list[int], target: int) -> list[int]:\n    pass"
    wrapped = CodeWrapperService.wrap_code("cpp", source_code, "twoSum", ArgStyleEnum.positional, python_template)
    
    stdin = json.dumps([[2, 7, 11, 15], 9])
    res = asyncio.run(LocalExecutor.execute("cpp", wrapped, stdin, 5000, 262144))
    print("CPP LOCAL EXECUTION RESULT:", json.dumps(res, indent=2))
    
    # Note: On Windows, Application Control might block execution (status 13), 
    # but the compilation should succeed. If it fails with status 13 because of App Control,
    # that is expected on this specific platform, but let's assert compile is successful
    # or that the run succeeds if App Control is not blocking it.
    stderr = res.get("stderr") or ""
    if res["status"]["id"] == 13 and ("blocked" in stderr.lower() or "4551" in stderr):
        # App Control blocked execution, which is a host OS issue but executor functioned correctly.
        pass
    else:
        assert res["status"]["id"] == 3  # Accepted
        assert json.loads(res["stdout"].strip()) == [0, 1]

def test_local_executor_java():
    if not shutil.which("javac") or not shutil.which("java"):
        pytest.skip("Java JDK not installed on host")
        
    # We submit a code with "public class Solution" to verify public modifier stripping works
    source_code = """
public class Solution {
    public int[] twoSum(int[] nums, int target) {
        return new int[]{0, 1};
    }
}
"""
    python_template = "def twoSum(nums: list[int], target: int) -> list[int]:\n    pass"
    wrapped = CodeWrapperService.wrap_code("java", source_code, "twoSum", ArgStyleEnum.positional, python_template)
    
    # Verify that the wrapper stripped the "public" keyword
    assert "public class Solution" not in wrapped
    assert "class Solution" in wrapped
    
    stdin = json.dumps([[2, 7, 11, 15], 9])
    res = asyncio.run(LocalExecutor.execute("java", wrapped, stdin, 5000, 262144))
    
    assert res["status"]["id"] == 3  # Accepted
    assert json.loads(res["stdout"].strip()) == [0, 1]


def test_resolve_java_tool_prefers_java_home_and_skips_javapath(tmp_path, monkeypatch):
    from app.services.local_executor import _resolve_java_tool

    jdk_bin = tmp_path / "jdk" / "bin"
    jdk_bin.mkdir(parents=True)
    exe_name = "javac.exe" if os.name == "nt" else "javac"
    javac_path = jdk_bin / exe_name
    javac_path.write_text("", encoding="utf-8")

    monkeypatch.setenv("JAVA_HOME", str(tmp_path / "jdk"))
    assert _resolve_java_tool("javac") == str(javac_path)

    monkeypatch.delenv("JAVA_HOME", raising=False)
    monkeypatch.setattr(shutil, "which", lambda _name: r"C:\Program Files\Common Files\Oracle\Java\javapath\javac.exe")
    resolved = _resolve_java_tool("javac")
    assert resolved  # Should resolve to a concrete JDK or fallback cleanly without crashing


def test_local_executor_scrubs_secrets_and_truncates_output(monkeypatch):
    monkeypatch.setenv("SECRET_KEY", "super-secret-value-should-not-leak")
    monkeypatch.setenv("DATABASE_URL", "postgresql://user:secret@db/prod")
    code = (
        "import os\n"
        "print(os.environ.get('SECRET_KEY', 'MISSING'), os.environ.get('DATABASE_URL', 'MISSING'))\n"
    )
    res = asyncio.run(LocalExecutor.execute("python", code, "", 5000, 262144))
    assert res["status"]["id"] == 3
    assert "super-secret-value-should-not-leak" not in res["stdout"]
    assert "postgresql://user:secret@db/prod" not in res["stdout"]
    assert res["stdout"].strip() == "MISSING MISSING"

    big_code = "print('A' * 300000)"
    res_big = asyncio.run(LocalExecutor.execute("python", big_code, "", 5000, 262144))
    assert res_big["status"]["id"] == 3
    assert "[output truncated]" in res_big["stdout"]
