"""BB4 keeps numpy's math library to one thread (bb4/__init__.py): with one per CPU thread it
set aside ~500 MB at start on a 16-thread PC."""

import os
import subprocess
import sys


def test_openblas_is_kept_to_one_thread():
    assert os.environ.get("OPENBLAS_NUM_THREADS") == "1"


def test_it_is_set_before_numpy_loads_and_yours_wins():
    code = "import bb4, os, numpy; print(os.environ['OPENBLAS_NUM_THREADS'])"
    env = {k: v for k, v in os.environ.items() if k != "OPENBLAS_NUM_THREADS"}
    assert subprocess.run([sys.executable, "-c", code], env=env, capture_output=True, text=True).stdout.strip() == "1"
    env["OPENBLAS_NUM_THREADS"] = "4"
    assert subprocess.run([sys.executable, "-c", code], env=env, capture_output=True, text=True).stdout.strip() == "4"
