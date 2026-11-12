"""Entry point of the installed app's backend (bb4-server.exe, built by PyInstaller).

The island starts it with the settings an installed copy needs (port, database and model
folders); everything else is the same as `python -m bb4`.
"""

import multiprocessing
import os
import sys
import threading


def _close_with_island(pid: int) -> None:
    """End this backend when the island that started it is gone (a crash, Task Manager):
    otherwise it would keep running, unseen, until the PC restarts."""
    import ctypes

    kernel32 = ctypes.windll.kernel32
    handle = kernel32.OpenProcess(0x00100000, False, pid)  # SYNCHRONIZE
    if not handle:
        return  # can't watch it: the island's own Quit still closes BB4

    def watch() -> None:
        kernel32.WaitForSingleObject(handle, 0xFFFFFFFF)  # until the island's process ends
        os._exit(0)

    threading.Thread(target=watch, daemon=True).start()

if __name__ == "__main__":
    multiprocessing.freeze_support()
    if os.environ.get("BB4_ISLAND_PID", "").isdigit():
        _close_with_island(int(os.environ["BB4_ISLAND_PID"]))
    from bb4.__main__ import _exit_anyway_after, main
    from bb4.api.shutdown import QUIT_EXIT_CODE

    code = main()
    if code == QUIT_EXIT_CODE:
        _exit_anyway_after(5, code)  # a worker thread still holding Python open doesn't keep it
    sys.exit(code)
